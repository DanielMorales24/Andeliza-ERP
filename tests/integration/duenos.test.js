// Foco: ALERTAS DE VENTAS A LOS ADMINISTRADORES POR TELEGRAM (Semana 9, ADR-005), contra la aplicación real.
//   - Solo el administrador ve la sección en Mi perfil y puede generar el enlace (el servidor lo exige: 403).
//   - El enlace lleva un código de un solo uso que vence en 15 minutos. El bot acepta al administrador y rechaza a
//     cualquier otro rol; un id de usuario adivinado («/start dueno_1»), un código vencido o ya usado no vinculan.
//   - Cada venta NUEVA avisa a los administradores vigentes con Telegram: nunca a un vendedor, ni a quien dejó de
//     ser administrador, ni dos veces por un cobro repetido.
//   - /stop, bloquear el bot o «Desvincular» dejan de enviar las alertas.
//   - La alerta de base caída sin cron: una consulta real que no alcanza la base, confirmada, avisa una vez.
// Telegram se simula espiando fetch: ninguna prueba sale a internet.
const B = require('../soporte/base');
const H = require('../soporte/http');
const db = require('../../db');
const Alertas = require('../../services/alertasService');
const { huellaHex } = require('../../utils/secretos');
const { dinero } = require('../../utils/formato');

const ENTORNO = {
  TELEGRAM_BOT_TOKEN: '123456:token-de-prueba',
  TELEGRAM_BOT_USUARIO: 'BotDePrueba_bot',
  TELEGRAM_WEBHOOK_SECRET: 'secreto-del-webhook-de-prueba',
  TELEGRAM_CHAT_ID_ALERTAS: '424242',
};
const CHAT_DUENO = 91001;

let admin; let vendedor; let supervisor; let ids; let espiaFetch; let espiaError; let respuestaTelegram;

const enviados = () => espiaFetch.mock.calls
  .filter(([url]) => String(url).endsWith('/sendMessage'))
  .map(([, opciones]) => JSON.parse(opciones.body));
const esperarEnvios = async (cuantos, ms = 2000) => {
  for (let i = 0; i < ms / 20 && enviados().length < cuantos; i++) await new Promise((r) => setTimeout(r, 20));
  return enviados();
};
const pausa = (ms) => new Promise((r) => setTimeout(r, ms));

let numero = 0;
const start = (chatId, carga) => H.request(H.app).post('/api/telegram/webhook')
  .set('X-Telegram-Bot-Api-Secret-Token', ENTORNO.TELEGRAM_WEBHOOK_SECRET)
  .send({ update_id: ++numero, message: { message_id: numero, date: 1797000000, chat: { id: chatId, type: 'private' }, from: { id: chatId, is_bot: false, first_name: 'Prueba' }, text: carga ? `/start ${carga}` : '/start' } });
const texto = (chatId, t) => H.request(H.app).post('/api/telegram/webhook')
  .set('X-Telegram-Bot-Api-Secret-Token', ENTORNO.TELEGRAM_WEBHOOK_SECRET)
  .send({ update_id: ++numero, message: { message_id: numero, date: 1797000000, chat: { id: chatId, type: 'private' }, from: { id: chatId, is_bot: false, first_name: 'Prueba' }, text: t } });

const telegramDe = (id) => B.consulta('SELECT telegram_chat_id AS chat, telegram_codigo_hash AS hash, telegram_codigo_expira AS expira FROM usuarios WHERE id = $1', [id]).then((f) => f[0]);
const generarEnlace = (agente) => H.json.post(agente, '/perfil/telegram/enlace');
const codigoDe = (enlace) => /start=dueno_([A-Za-z0-9_-]+)$/.exec(enlace)[1];
const vincularAdmin = async () => {
  const r = await generarEnlace(admin);
  await start(CHAT_DUENO, 'dueno_' + codigoDe(r.body.enlace));
  espiaFetch.mockClear();
};
const ultimaAuditoria = (accion) => B.consulta('SELECT usuario_id, descripcion FROM auditoria WHERE accion = $1 ORDER BY id DESC LIMIT 1', [accion]).then((f) => f[0]);
const cobrarComo = async (agente, extra = {}) => H.json.post(agente, '/pos/cobrar', {
  items: [{ producto_id: await B.idProducto('PRU-MED'), cantidad: 1 }], pendiente: false, metodo_pago: 'efectivo', clave: H.claveCobro(), ...extra,
});
const cobrar = (extra) => cobrarComo(admin, extra);

beforeAll(async () => {
  await B.prepararBase();
  admin = await H.entrar('admin');
  vendedor = await H.entrar('vendedor');
  supervisor = await H.entrar('supervisor');
  ids = {
    admin: await B.idUsuario('admin'), vendedor: await B.idUsuario('vendedor'), supervisor: await B.idUsuario('supervisor'),
    rolAdmin: Number(await B.valor("SELECT id FROM roles WHERE nombre = 'admin' AND es_sistema")),
    rolVendedor: Number(await B.valor("SELECT id FROM roles WHERE nombre = 'vendedor' AND es_sistema")),
  };
});
afterAll(async () => {
  await B.cerrar();
  await H.cerrarApp();
});

beforeEach(async () => {
  Object.assign(process.env, ENTORNO);
  Alertas._reiniciar();
  respuestaTelegram = () => ({ ok: true, status: 200, json: async () => ({ ok: true, result: { message_id: 1 } }) });
  espiaFetch = jest.spyOn(global, 'fetch').mockImplementation(async () => respuestaTelegram());
  espiaError = jest.spyOn(console, 'error').mockImplementation(() => {});
  await B.consulta('UPDATE usuarios SET telegram_chat_id = NULL, telegram_vinculado_en = NULL, telegram_codigo_hash = NULL, telegram_codigo_expira = NULL, rol_id = CASE WHEN usuario = $1 THEN $2::bigint ELSE rol_id END, activo = TRUE', ['admin', ids.rolAdmin]);
  admin = await H.entrar('admin');   // una sesión nueva: una prueba que desactiva al administrador cierra la suya
});
afterEach(() => {
  for (const v of Object.keys(ENTORNO)) delete process.env[v];
  jest.restoreAllMocks();
});

describe('Mi perfil: solo el administrador vincula su Telegram', () => {
  test('el administrador ve la sección; el vendedor, el supervisor y el contador no', async () => {
    expect((await admin.get('/perfil')).text).toContain('id="alertas-telegram"');
    for (const agente of [vendedor, supervisor, await H.entrar('contador')]) {
      const r = await agente.get('/perfil');
      expect(r.status).toBe(200);
      expect(r.text).not.toContain('id="alertas-telegram"');
      expect(r.text).not.toContain('/js/perfil.js');
    }
  });

  test('sin el bot configurado, ni el administrador ve la sección', async () => {
    delete process.env.TELEGRAM_BOT_TOKEN;
    expect((await admin.get('/perfil')).text).not.toContain('id="alertas-telegram"');
  });

  test('un vendedor o un supervisor que llama directo a la ruta recibe 403, queda en la auditoría y no se guarda ningún código', async () => {
    for (const [agente, id] of [[vendedor, ids.vendedor], [supervisor, ids.supervisor]]) {
      const r = await generarEnlace(agente);
      expect(r.status).toBe(403);
      expect(r.body.enlace).toBeUndefined();
      expect((await telegramDe(id)).hash).toBeNull();
      expect(await ultimaAuditoria('acceso_denegado')).toEqual({ usuario_id: id, descripcion: expect.stringContaining('/perfil/telegram/enlace') });
    }
    expect((await H.json.post(vendedor, '/perfil/telegram/desvincular')).status).toBe(403);
  });

  test('el administrador recibe un enlace de un solo uso: el código no se guarda, solo su huella, y vence en 15 minutos', async () => {
    const antes = Date.now();
    const r = await generarEnlace(admin);
    expect(r.status).toBe(200);
    expect(r.headers['cache-control']).toBe('no-store');
    expect(r.body.enlace).toMatch(/^https:\/\/t\.me\/BotDePrueba_bot\?start=dueno_[A-Za-z0-9_-]{32}$/);
    expect(r.body.minutos).toBe(15);
    const codigo = codigoDe(r.body.enlace);
    const fila = await telegramDe(ids.admin);
    expect(fila.hash).toBe(huellaHex(codigo));
    expect(JSON.stringify(fila)).not.toContain(codigo);
    const minutos = (new Date(fila.expira).getTime() - antes) / 60000;
    expect(minutos).toBeGreaterThan(14.9);
    expect(minutos).toBeLessThan(15.1);
    expect(await ultimaAuditoria('generar_enlace_telegram')).toEqual({ usuario_id: ids.admin, descripcion: expect.stringContaining('15 minutos') });
    expect(espiaFetch).not.toHaveBeenCalled();   // generar el enlace no habla con Telegram
  });

  test('sin el bot configurado, la ruta del enlace no existe (404)', async () => {
    delete process.env.TELEGRAM_BOT_USUARIO;
    expect((await generarEnlace(admin)).status).toBe(404);
  });
});

describe('el bot: /start dueno_<código>', () => {
  test('ADMINISTRADOR ACEPTADO: con su código, el chat queda vinculado, el código se gasta y el bot lo confirma', async () => {
    const r = await generarEnlace(admin);
    const respuesta = await start(CHAT_DUENO, 'dueno_' + codigoDe(r.body.enlace));
    expect(respuesta.status).toBe(200);
    expect(await telegramDe(ids.admin)).toEqual({ chat: String(CHAT_DUENO), hash: null, expira: null });
    const [m] = await esperarEnvios(1);
    expect(m.chat_id).toBe(String(CHAT_DUENO));
    expect(m.text).toContain('¡Listo! Recibirás alertas de ventas aquí.');
    expect(await ultimaAuditoria('vincular_telegram')).toEqual({ usuario_id: ids.admin, descripcion: expect.stringContaining('alertas de ventas') });
    expect((await admin.get('/perfil')).text).toContain('"vinculado":true');
  });

  test('VENDEDOR RECHAZADO: aunque tenga un código válido, el bot responde que no tiene permisos y no vincula nada', async () => {
    const codigo = 'codigoDelVendedorDePrueba_0123456789';
    await B.consulta("UPDATE usuarios SET telegram_codigo_hash = $1, telegram_codigo_expira = NOW() + INTERVAL '15 minutes' WHERE id = $2", [huellaHex(codigo), ids.vendedor]);
    await start(91002, 'dueno_' + codigo);
    expect(await telegramDe(ids.vendedor)).toEqual({ chat: null, hash: null, expira: null });   // el código igual se gasta
    expect((await esperarEnvios(1))[0].text).toBe('No tienes permisos para recibir alertas de ventas.');
    expect(await ultimaAuditoria('vincular_telegram_rechazado')).toEqual({ usuario_id: ids.vendedor, descripcion: expect.stringContaining('sin ser administrador') });
  });

  test('quien dejó de ser administrador después de generar el enlace también es rechazado', async () => {
    const r = await generarEnlace(admin);
    await B.consulta('UPDATE usuarios SET rol_id = $1 WHERE id = $2', [ids.rolVendedor, ids.admin]);
    await start(CHAT_DUENO, 'dueno_' + codigoDe(r.body.enlace));
    expect((await telegramDe(ids.admin)).chat).toBeNull();
    expect((await esperarEnvios(1))[0].text).toBe('No tienes permisos para recibir alertas de ventas.');
  });

  test('un administrador desactivado tampoco se vincula', async () => {
    const r = await generarEnlace(admin);
    await B.consulta('UPDATE usuarios SET activo = FALSE WHERE id = $1', [ids.admin]);
    await start(CHAT_DUENO, 'dueno_' + codigoDe(r.body.enlace));
    expect((await telegramDe(ids.admin)).chat).toBeNull();
  });

  test('el id del usuario no sirve de código: «/start dueno_<id>» (adivinable) no vincula a nadie', async () => {
    for (const intento of [String(ids.admin), '1', '2', '0', 'admin', `${ids.admin}_x`]) {
      await start(91003, 'dueno_' + intento);
    }
    expect(Number(await B.valor('SELECT COUNT(*)::int FROM usuarios WHERE telegram_chat_id IS NOT NULL'))).toBe(0);
    const textos = (await esperarEnvios(6)).map((m) => m.text);
    expect(textos).toHaveLength(6);
    for (const t of textos) expect(t).toContain('Este enlace no es válido o ya venció');
  });

  test('un código ya usado no sirve otra vez: el segundo chat no se lleva las alertas', async () => {
    const r = await generarEnlace(admin);
    const codigo = codigoDe(r.body.enlace);
    await start(CHAT_DUENO, 'dueno_' + codigo);
    await start(91004, 'dueno_' + codigo);
    expect((await telegramDe(ids.admin)).chat).toBe(String(CHAT_DUENO));
    expect((await esperarEnvios(2))[1].text).toContain('Este enlace no es válido o ya venció');
  });

  test('un código vencido no sirve, y uno nuevo reemplaza al anterior', async () => {
    const viejo = codigoDe((await generarEnlace(admin)).body.enlace);
    const nuevo = codigoDe((await generarEnlace(admin)).body.enlace);
    await start(CHAT_DUENO, 'dueno_' + viejo);
    expect((await telegramDe(ids.admin)).chat).toBeNull();
    await B.consulta("UPDATE usuarios SET telegram_codigo_expira = NOW() - INTERVAL '1 second' WHERE id = $1", [ids.admin]);
    await start(CHAT_DUENO, 'dueno_' + nuevo);
    expect((await telegramDe(ids.admin)).chat).toBeNull();
  });

  test('si el mismo chat se vincula a otra cuenta de administrador, la primera lo suelta (un chat, una cuenta)', async () => {
    await vincularAdmin();
    const otro = Number(await B.valor("INSERT INTO usuarios (nombre, usuario, contrasena, rol_id) VALUES ('Otro Administrador', 'admin2', hash_contrasena('Pruebas.2026'), $1) ON CONFLICT (usuario) DO UPDATE SET activo = TRUE RETURNING id", [ids.rolAdmin]));
    const codigo = 'codigoDelOtroAdministrador_0123456789';
    await B.consulta("UPDATE usuarios SET telegram_codigo_hash = $1, telegram_codigo_expira = NOW() + INTERVAL '15 minutes' WHERE id = $2", [huellaHex(codigo), otro]);
    await start(CHAT_DUENO, 'dueno_' + codigo);
    expect((await telegramDe(otro)).chat).toBe(String(CHAT_DUENO));
    expect((await telegramDe(ids.admin)).chat).toBeNull();
    expect((await esperarEnvios(1))[0].text).toContain('¡Listo! Recibirás alertas de ventas aquí.');
  });

  test('un /start sin «dueno_» sigue siendo el saludo de los clientes', async () => {
    await start(91005, '');
    expect((await esperarEnvios(1))[0].reply_markup.keyboard[0][0].request_contact).toBe(true);
  });
});

describe('alerta de cada venta a los administradores', () => {
  test('una venta nueva avisa al administrador vinculado: «💰 Nueva venta: <comprobante> - <total>», sin el cliente', async () => {
    await vincularAdmin();
    const cliente = await B.valor("SELECT id FROM clientes WHERE nombre = 'Cliente de Pruebas'");
    const r = await cobrar({ cliente_id: cliente });
    expect(r.status).toBe(201);
    const [m] = await esperarEnvios(1);
    expect(m.chat_id).toBe(String(CHAT_DUENO));
    expect(m.text).toBe(`💰 Nueva venta: ${r.body.venta.numero_factura} - ${dinero(r.body.venta.total)}`);
    expect(m.text).not.toContain('Cliente de Pruebas');
  });

  test('una venta a crédito también avisa; el mismo cobro reintentado no avisa otra vez', async () => {
    await vincularAdmin();
    const clave = H.claveCobro();
    const cliente = await B.valor("SELECT id FROM clientes WHERE nombre = 'Cliente de Pruebas'");
    await cobrar({ clave, pendiente: true, metodo_pago: null, cliente_id: cliente });
    await esperarEnvios(1);
    const repetido = await cobrar({ clave, pendiente: true, metodo_pago: null, cliente_id: cliente });
    expect(repetido.body.repetida).toBe(true);
    await pausa(300);
    expect(enviados()).toHaveLength(1);
  });

  test('NUNCA a un vendedor, aunque tenga un chat guardado; ni a quien dejó de ser administrador o está inactivo', async () => {
    await B.consulta("UPDATE usuarios SET telegram_chat_id = '91010' WHERE id = $1", [ids.vendedor]);
    await vincularAdmin();
    // Las ventas las cobra el vendedor: así la sesión del administrador no influye en la prueba
    await B.consulta('UPDATE usuarios SET rol_id = $1 WHERE id = $2', [ids.rolVendedor, ids.admin]);
    expect((await cobrarComo(vendedor)).status).toBe(201);
    await pausa(400);
    expect(espiaFetch).not.toHaveBeenCalled();
    await B.consulta('UPDATE usuarios SET rol_id = $1, activo = FALSE WHERE id = $2', [ids.rolAdmin, ids.admin]);
    expect((await cobrarComo(vendedor)).status).toBe(201);
    await pausa(400);
    expect(espiaFetch).not.toHaveBeenCalled();
    // Y de vuelta activo: la misma venta del vendedor sí le avisa (la prueba distingue los dos casos)
    await B.consulta('UPDATE usuarios SET activo = TRUE WHERE id = $1', [ids.admin]);
    expect((await cobrarComo(vendedor)).status).toBe(201);
    expect((await esperarEnvios(1))[0].chat_id).toBe(String(CHAT_DUENO));
  });

  test('sin administradores vinculados, o sin el bot, no se habla con Telegram', async () => {
    expect((await cobrar()).status).toBe(201);
    await pausa(300);
    expect(espiaFetch).not.toHaveBeenCalled();
    await vincularAdmin();
    delete process.env.TELEGRAM_BOT_TOKEN;
    expect((await cobrar()).status).toBe(201);
    await pausa(300);
    expect(espiaFetch).not.toHaveBeenCalled();
  });

  test('si Telegram responde 403 (el dueño bloqueó el bot), se desvincula; si falla de otra forma, la venta queda igual', async () => {
    await vincularAdmin();
    respuestaTelegram = () => { throw new TypeError('fetch failed'); };
    expect((await cobrar()).status).toBe(201);
    await pausa(300);
    expect((await telegramDe(ids.admin)).chat).toBe(String(CHAT_DUENO));
    respuestaTelegram = () => ({ ok: false, status: 403, json: async () => ({ ok: false, error_code: 403, description: 'Forbidden: bot was blocked by the user' }) });
    expect((await cobrar()).status).toBe(201);
    for (let i = 0; i < 50 && (await telegramDe(ids.admin)).chat; i++) await pausa(20);
    expect((await telegramDe(ids.admin)).chat).toBeNull();
  });
});

describe('dejar de recibir las alertas', () => {
  test('/stop desde el chat del dueño lo desvincula', async () => {
    await vincularAdmin();
    await texto(CHAT_DUENO, '/stop');
    expect((await telegramDe(ids.admin)).chat).toBeNull();
    expect((await esperarEnvios(1))[0].text).toContain('ya no recibirás avisos');
  });

  test('bloquear el bot (my_chat_member: kicked) lo desvincula', async () => {
    await vincularAdmin();
    await H.request(H.app).post('/api/telegram/webhook').set('X-Telegram-Bot-Api-Secret-Token', ENTORNO.TELEGRAM_WEBHOOK_SECRET).send({
      update_id: ++numero,
      my_chat_member: { chat: { id: CHAT_DUENO, type: 'private' }, from: { id: CHAT_DUENO, is_bot: false }, date: 1797000000, old_chat_member: { status: 'member' }, new_chat_member: { status: 'kicked' } },
    });
    expect((await telegramDe(ids.admin)).chat).toBeNull();
  });

  test('«Desvincular» en Mi perfil lo desvincula, queda en la auditoría y la venta siguiente ya no avisa', async () => {
    await vincularAdmin();
    const r = await H.json.post(admin, '/perfil/telegram/desvincular');
    expect(r.status).toBe(200);
    expect(r.body).toEqual({ ok: true, vinculado: false, estaba: true });
    expect((await telegramDe(ids.admin)).chat).toBeNull();
    expect(await ultimaAuditoria('desvincular_telegram')).toEqual({ usuario_id: ids.admin, descripcion: expect.stringContaining('Desvinculó') });
    expect((await cobrar()).status).toBe(201);
    await pausa(300);
    expect(espiaFetch).not.toHaveBeenCalled();
  });
});

describe('alerta de base caída SIN cron', () => {
  test('una petición real que no alcanza la base: se confirma a los 2 s y llega UNA alerta al chat de alertas', async () => {
    // Preparar: toda consulta falla como con la base caída (la de la petición y la de la confirmación)
    const consulta = jest.spyOn(db.pool, 'query').mockRejectedValue(Object.assign(new AggregateError([], ''), { code: 'ECONNREFUSED' }));
    // Actuar: dos visitas normales (el negocio se lee en cada una)
    await H.request(H.app).get('/privacidad');
    await H.request(H.app).get('/login');
    const mensajes = await esperarEnvios(1, Alertas.ESPERA_ANTES_DE_CONFIRMAR_MS + 1500);
    // Comprobar
    expect(mensajes).toHaveLength(1);
    expect(mensajes[0].chat_id).toBe('424242');
    expect(mensajes[0].text).toContain('ha perdido conexión con la base de datos');
    expect(consulta).toHaveBeenCalledWith('SELECT 1', undefined);
  });

  test('si la base vuelve antes de confirmar (falla pasajera), no alerta', async () => {
    jest.spyOn(db.pool, 'query').mockRejectedValueOnce(Object.assign(new Error('connect ECONNREFUSED'), { code: 'ECONNREFUSED' }));
    await H.request(H.app).get('/privacidad');
    await pausa(Alertas.ESPERA_ANTES_DE_CONFIRMAR_MS + 500);
    expect(espiaFetch).not.toHaveBeenCalled();
  });

  test('un error que no es de conexión (por ejemplo, un dato duplicado) no alerta ni comprueba la base', async () => {
    const vigilar = jest.spyOn(Alertas, 'vigilarFalla');
    await expect(db.query("INSERT INTO roles (nombre, descripcion) VALUES ('admin', 'duplicado')")).rejects.toThrow(/duplicate|unique/i);
    await pausa(100);
    expect(vigilar).not.toHaveBeenCalled();
  });
});

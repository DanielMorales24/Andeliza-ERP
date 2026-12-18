// Foco: AVISOS POR TELEGRAM Y MONITOREO (Semana 9, ADR-004), contra la aplicación real y la base de pruebas.
//   - La migración 10, sola, deja la tabla cerrada para la Data API de Supabase.
//   - El webhook del bot: el secreto de Telegram, /start, el botón «Compartir mi número» (solo el número propio
//     vincula; uno escrito o el contacto de otra persona no), /stop, el bloqueo del bot y una base caída.
//   - La página /suscripcion y el párrafo de la política de privacidad, solo con el bot configurado.
//   - El cobro con «Notificar por Telegram»: avisa solo una venta nueva, de un cliente suscrito, con lo mínimo,
//     después de responder; un cobro repetido no vuelve a avisar y una falla de Telegram no toca la venta.
//   - GET /api/cron/salud: el secreto, la base caída o colgada, la alerta y la espera de 30 min entre alertas.
// Telegram se simula espiando fetch: ninguna prueba sale a internet.
const fs = require('fs');
const path = require('path');
const B = require('../soporte/base');
const H = require('../soporte/http');
const db = require('../../db');
const Suscriptores = require('../../models/telegram');
const Monitoreo = require('../../controllers/monitoreo');
const { dinero } = require('../../utils/formato');

const MIGRACION = fs.readFileSync(path.join(__dirname, '../../db/migrations/10_migracion_semana9_telegram.sql'), 'utf8');
const ENTORNO = {
  TELEGRAM_BOT_TOKEN: '123456:token-de-prueba',
  TELEGRAM_BOT_USUARIO: 'BotDePrueba_bot',
  TELEGRAM_WEBHOOK_SECRET: 'secreto-del-webhook-de-prueba',
  TELEGRAM_CHAT_ID_ALERTAS: '424242',
  CRON_SECRET: 'secreto-del-cron-de-prueba',
};

let admin; let negocio; let espiaFetch; let espiaError; let respuestaTelegram;

// Lo que la aplicación le pidió a Telegram (solo sendMessage)
const enviados = () => espiaFetch.mock.calls
  .filter(([url]) => String(url).endsWith('/sendMessage'))
  .map(([url, opciones]) => ({ url, ...JSON.parse(opciones.body) }));
const esperarEnvios = async (cuantos) => {
  for (let i = 0; i < 100 && enviados().length < cuantos; i++) await new Promise((r) => setTimeout(r, 20));
  return enviados();
};

// Una actualización como las que Telegram entrega al webhook
let numeroActualizacion = 0;
const deChat = (chatId, mensaje, tipo = 'private') => ({
  update_id: ++numeroActualizacion,
  message: { message_id: numeroActualizacion, date: 1796959194, chat: { id: chatId, type: tipo }, from: { id: chatId, is_bot: false, first_name: 'Prueba' }, ...mensaje },
});
const webhook = (cuerpo, secreto = ENTORNO.TELEGRAM_WEBHOOK_SECRET) => {
  const peticion = H.request(H.app).post('/api/telegram/webhook').set('Content-Type', 'application/json');
  if (secreto !== null) peticion.set('X-Telegram-Bot-Api-Secret-Token', secreto);
  return peticion.send(cuerpo);
};
const suscriptor = (chatId) => B.consulta('SELECT telefono, chat_id, activo FROM telegram_suscriptores WHERE chat_id = $1', [String(chatId)]).then((f) => f[0] || null);
const nuevoCliente = (nombre, telefono) => B.valor('INSERT INTO clientes (nombre, tipo, telefono) VALUES ($1, $2, $3) RETURNING id', [nombre, 'natural', telefono]).then(Number);

const cobrar = async (extra = {}) => H.json.post(admin, '/pos/cobrar', {
  items: [{ producto_id: await B.idProducto('PRU-MED'), cantidad: 1 }], pendiente: false, metodo_pago: 'efectivo', clave: H.claveCobro(), ...extra,
});

beforeAll(async () => {
  await B.prepararBase();
  admin = await H.entrar('admin');
  negocio = await B.valor('SELECT nombre FROM configuracion_negocio LIMIT 1');
});
afterAll(async () => {
  await B.cerrar();
  await H.cerrarApp();
});

beforeEach(() => {
  Object.assign(process.env, ENTORNO);
  Monitoreo._reiniciar();
  respuestaTelegram = () => ({ ok: true, status: 200, json: async () => ({ ok: true, result: { message_id: 1 } }) });
  espiaFetch = jest.spyOn(global, 'fetch').mockImplementation(async () => respuestaTelegram());
  espiaError = jest.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
  for (const variable of Object.keys(ENTORNO)) delete process.env[variable];
  delete process.env.URL_PUBLICA;
  jest.restoreAllMocks();
});

describe('migración 10', () => {
  test('sola (sin repetir seguridad.sql) deja la tabla con RLS y sin permisos para el rol anon de Supabase, y se puede repetir', async () => {
    const existia = Number(await B.valor("SELECT COUNT(*)::int FROM pg_roles WHERE rolname = 'anon'")) > 0;
    if (!existia) await B.consulta('CREATE ROLE anon NOLOGIN');
    try {
      // Preparar: la tabla como la deja SOLO la migración
      await B.consulta('DROP TABLE telegram_suscriptores');
      await B.consulta(MIGRACION);
      expect(await B.valor("SELECT rowsecurity FROM pg_tables WHERE tablename = 'telegram_suscriptores'")).toBe(true);
      // Supabase le da todo a anon por defecto; la migración, repetida, se lo quita
      await B.consulta('GRANT ALL ON telegram_suscriptores TO anon; GRANT ALL ON SEQUENCE telegram_suscriptores_id_seq TO anon');
      await B.consulta(MIGRACION);
      for (const permiso of ['SELECT', 'INSERT', 'UPDATE', 'DELETE']) {
        expect([permiso, await B.valor("SELECT has_table_privilege('anon', 'telegram_suscriptores', $1)", [permiso])]).toEqual([permiso, false]);
      }
    } finally {
      if (!existia) await B.consulta('DROP OWNED BY anon; DROP ROLE anon');
    }
  });

  test('el teléfono se guarda solo en dígitos (8 a 15), y un número y un chat aparecen una sola vez', async () => {
    await expect(B.consulta("INSERT INTO telegram_suscriptores (telefono, chat_id) VALUES ('+504 9876', '1')")).rejects.toThrow(/check/i);
    await B.consulta("INSERT INTO telegram_suscriptores (telefono, chat_id) VALUES ('50411112222', '1')");
    await expect(B.consulta("INSERT INTO telegram_suscriptores (telefono, chat_id) VALUES ('50411112222', '2')")).rejects.toThrow(/duplicate|unique/i);
    await expect(B.consulta("INSERT INTO telegram_suscriptores (telefono, chat_id) VALUES ('50433334444', '1')")).rejects.toThrow(/duplicate|unique/i);
    await B.consulta("DELETE FROM telegram_suscriptores WHERE chat_id = '1'");
  });
});

describe('webhook del bot', () => {
  const CHAT = 70001;
  let cliente;
  beforeAll(async () => { cliente = await nuevoCliente('Cliente con Telegram', '9876-5432'); });

  test('sin el bot configurado la ruta no existe (404), y sin el secreto correcto responde 401 sin hablar con Telegram', async () => {
    delete process.env.TELEGRAM_WEBHOOK_SECRET;
    expect((await webhook(deChat(CHAT, { text: '/start' }))).status).toBe(404);
    process.env.TELEGRAM_WEBHOOK_SECRET = ENTORNO.TELEGRAM_WEBHOOK_SECRET;
    delete process.env.TELEGRAM_BOT_TOKEN;
    expect((await webhook(deChat(CHAT, { text: '/start' }))).status).toBe(404);
    process.env.TELEGRAM_BOT_TOKEN = ENTORNO.TELEGRAM_BOT_TOKEN;
    expect((await webhook(deChat(CHAT, { text: '/start' }), null)).status).toBe(401);
    expect((await webhook(deChat(CHAT, { text: '/start' }), 'otro-secreto')).status).toBe(401);
    expect(espiaFetch).not.toHaveBeenCalled();
  });

  test('/start: saluda con el nombre del negocio y muestra el botón «Compartir mi número» (request_contact)', async () => {
    const r = await webhook(deChat(CHAT, { text: '/start' }));
    expect(r.status).toBe(200);
    const [m] = await esperarEnvios(1);
    expect(m.url).toBe(`https://api.telegram.org/bot${ENTORNO.TELEGRAM_BOT_TOKEN}/sendMessage`);
    expect(m.chat_id).toBe(String(CHAT));
    expect(m.text).toContain(`Soy el asistente de avisos de ${negocio}`);
    expect(m.reply_markup.keyboard).toEqual([[{ text: 'Compartir mi número', request_contact: true }]]);
  });

  test('/start@NombreDelBot también cuenta como /start', async () => {
    await webhook(deChat(CHAT, { text: '/start@BotDePrueba_bot' }));
    expect((await esperarEnvios(1))[0].text).toContain('Soy el asistente de avisos');
  });

  test.each(['9876-5432', '98765432', '+50498765432', '504 9876 5432'])('un número ESCRITO (%s) no vincula nada, aunque sea el de un cliente: responde con la explicación y el botón', async (escrito) => {
    await webhook(deChat(CHAT, { text: escrito }));
    const [m] = await esperarEnvios(1);
    expect(m.text).toContain('toca el botón «Compartir mi número»');
    expect(m.reply_markup.keyboard[0][0].request_contact).toBe(true);
    expect(await suscriptor(CHAT)).toBeNull();
  });

  test('el contacto de OTRA persona (otro user_id, o sin user_id) no vincula', async () => {
    await webhook(deChat(CHAT, { contact: { phone_number: '+50498765432', first_name: 'Otra', user_id: CHAT + 1 } }));
    await webhook(deChat(CHAT, { contact: { phone_number: '+50498765432', first_name: 'Sin cuenta' } }));
    const mensajes = await esperarEnvios(2);
    expect(mensajes.map((m) => m.text)).toEqual([expect.stringContaining('solo se puede vincular el número de tu propia cuenta'), expect.stringContaining('solo se puede vincular')]);
    expect(await suscriptor(CHAT)).toBeNull();
  });

  test('el contacto propio con un número que no es de ningún cliente: no vincula y lo dice', async () => {
    await webhook(deChat(CHAT, { contact: { phone_number: '+50499990000', first_name: 'Prueba', user_id: CHAT } }));
    expect((await esperarEnvios(1))[0].text).toContain(`No encontramos este número entre los clientes de ${negocio}`);
    expect(await suscriptor(CHAT)).toBeNull();
  });

  test('el contacto propio con el número de un cliente (escrito «9876-5432» en su ficha): lo vincula normalizado y quita el teclado', async () => {
    // Actuar: Telegram entrega el número con el código del país
    const r = await webhook(deChat(CHAT, { contact: { phone_number: '+50498765432', first_name: 'Prueba', user_id: CHAT } }));
    // Comprobar
    expect(r.status).toBe(200);
    expect(await suscriptor(CHAT)).toEqual({ telefono: '50498765432', chat_id: String(CHAT), activo: true });
    const [m] = await esperarEnvios(1);
    expect(m.text).toContain('¡Listo!');
    expect(m.reply_markup).toEqual({ remove_keyboard: true });
    expect(cliente).toBeGreaterThan(0);
  });

  test('un cliente inactivo no se puede vincular', async () => {
    const inactivo = await nuevoCliente('Cliente dado de baja', '3344-5566');
    await B.consulta('UPDATE clientes SET activo = FALSE WHERE id = $1', [inactivo]);
    await webhook(deChat(70009, { contact: { phone_number: '50433445566', first_name: 'X', user_id: 70009 } }));
    expect(await suscriptor(70009)).toBeNull();
  });

  test('si el mismo número llega desde otra cuenta de Telegram, el número pasa a esa cuenta (nunca queda en dos chats)', async () => {
    const OTRA_CUENTA = 70002;
    await webhook(deChat(OTRA_CUENTA, { contact: { phone_number: '50498765432', first_name: 'Prueba', user_id: OTRA_CUENTA } }));
    expect(await suscriptor(OTRA_CUENTA)).toEqual({ telefono: '50498765432', chat_id: String(OTRA_CUENTA), activo: true });
    expect(await suscriptor(CHAT)).toBeNull();
    // Y vuelve a la primera
    await webhook(deChat(CHAT, { contact: { phone_number: '50498765432', first_name: 'Prueba', user_id: CHAT } }));
    expect(Number(await B.valor("SELECT COUNT(*)::int FROM telegram_suscriptores WHERE telefono = '50498765432'"))).toBe(1);
    expect((await suscriptor(CHAT)).activo).toBe(true);
  });

  test('/stop: deja de recibir avisos (la fila queda inactiva) y el bot lo confirma; /start y el botón lo reactivan', async () => {
    await webhook(deChat(CHAT, { text: '/stop' }));
    expect((await suscriptor(CHAT)).activo).toBe(false);
    const [m] = await esperarEnvios(1);
    expect(m.text).toContain(`ya no recibirás avisos de ${negocio}`);
    expect(m.reply_markup).toEqual({ remove_keyboard: true });
    await webhook(deChat(CHAT, { contact: { phone_number: '+50498765432', first_name: 'Prueba', user_id: CHAT } }));
    expect((await suscriptor(CHAT)).activo).toBe(true);
  });

  test('si la persona bloquea el bot (my_chat_member: kicked), deja de estar suscrita', async () => {
    const r = await webhook({
      update_id: ++numeroActualizacion,
      my_chat_member: { chat: { id: CHAT, type: 'private' }, from: { id: CHAT, is_bot: false }, date: 1796959194, old_chat_member: { status: 'member' }, new_chat_member: { status: 'kicked' } },
    });
    expect(r.status).toBe(200);
    expect((await suscriptor(CHAT)).activo).toBe(false);
    expect(espiaFetch).not.toHaveBeenCalled();   // a quien bloqueó el bot no se le escribe
  });

  test('mensajes de grupos, de otros bots o sin mensaje se ignoran (200, sin responder)', async () => {
    expect((await webhook(deChat(-100123, { text: '/start' }, 'group'))).status).toBe(200);
    const deBot = deChat(70003, { text: '/start' }); deBot.message.from.is_bot = true;
    expect((await webhook(deBot)).status).toBe(200);
    expect((await webhook({ update_id: ++numeroActualizacion, edited_message: {} })).status).toBe(200);
    expect((await webhook([])).status).toBe(200);   // JSON válido pero no es una actualización
    expect(espiaFetch).not.toHaveBeenCalled();
  });

  test('con la base caída al vincular: el bot pide intentarlo más tarde y Telegram recibe 200 (no reintenta sin fin)', async () => {
    jest.spyOn(Suscriptores, 'clientesConTelefono').mockRejectedValueOnce(new Error('se cayó la base'));
    const r = await webhook(deChat(CHAT, { contact: { phone_number: '+50498765432', first_name: 'Prueba', user_id: CHAT } }));
    expect(r.status).toBe(200);
    expect((await esperarEnvios(1))[0].text).toContain('No pudimos registrar tu número en este momento');
    expect(espiaError.mock.calls).toContainEqual(['[telegram] no se pudo vincular un número:', 'se cayó la base']);
  });

  test('una falla inesperada (la base caída justo cuando alguien bloquea el bot) también responde 200, con el log', async () => {
    jest.spyOn(Suscriptores, 'desactivar').mockRejectedValueOnce(new Error('se cayó la base'));
    const r = await webhook({
      update_id: ++numeroActualizacion,
      my_chat_member: { chat: { id: CHAT, type: 'private' }, from: { id: CHAT, is_bot: false }, date: 1796959194, old_chat_member: { status: 'member' }, new_chat_member: { status: 'kicked' } },
    });
    expect(r.status).toBe(200);
    expect(r.body).toEqual({ ok: true });
    expect(espiaError.mock.calls).toContainEqual(['[telegram] no se pudo atender una actualización:', 'se cayó la base']);
  });

  test('si Telegram no acepta la respuesta del bot, el webhook igual responde 200', async () => {
    respuestaTelegram = () => { throw new TypeError('fetch failed'); };
    expect((await webhook(deChat(CHAT, { text: '/start' }))).status).toBe(200);
  });
});

describe('página /suscripcion y política de privacidad', () => {
  test('con el bot configurado: el QR y el botón llevan al enlace https://t.me/<bot>, con los tres pasos', async () => {
    const r = await H.request(H.app).get('/suscripcion');
    expect(r.status).toBe(200);
    expect(r.text).toContain('src="https://api.qrserver.com/v1/create-qr-code/?size=260x260&amp;margin=10&amp;data=' + encodeURIComponent('https://t.me/BotDePrueba_bot') + '"');
    expect(r.text).toContain('href="https://t.me/BotDePrueba_bot"');
    expect(r.text).toContain('Toca <strong>Compartir mi número</strong>');
    expect(r.text).toContain(negocio);
  });

  test('sin el bot (token o usuario), o con un usuario que no es de Telegram, la página no existe', async () => {
    delete process.env.TELEGRAM_BOT_TOKEN;
    expect((await H.request(H.app).get('/suscripcion')).status).toBe(404);
    process.env.TELEGRAM_BOT_TOKEN = ENTORNO.TELEGRAM_BOT_TOKEN;
    process.env.TELEGRAM_BOT_USUARIO = 'javascript:alert(1)';
    expect((await H.request(H.app).get('/suscripcion')).status).toBe(404);
    delete process.env.TELEGRAM_BOT_USUARIO;
    expect((await H.request(H.app).get('/suscripcion')).status).toBe(404);
  });

  test('la política de privacidad declara los avisos por Telegram solo en la instancia que los usa', async () => {
    expect((await H.request(H.app).get('/privacidad')).text).toContain('id="privacidad-telegram"');
    delete process.env.TELEGRAM_BOT_TOKEN;
    expect((await H.request(H.app).get('/privacidad')).text).not.toContain('id="privacidad-telegram"');
  });
});

describe('cobro con «Notificar por Telegram»', () => {
  const CHAT = 80001;
  let suscrito; let sinSuscripcion; let telefonoInvalido;
  beforeAll(async () => {
    suscrito = await nuevoCliente('Cliente Suscrito', '(504) 3311-2233');
    sinSuscripcion = await nuevoCliente('Cliente sin Telegram', '3311-0000');
    telefonoInvalido = await nuevoCliente('Cliente con teléfono incompleto', '2233');
    await B.consulta("INSERT INTO telegram_suscriptores (telefono, chat_id) VALUES ('50433112233', $1)", [String(CHAT)]);
  });

  // Semana 10: la pregunta pasó de una casilla del carrito a un paso del asistente de cobro
  test('el paso «¿Avisar al cliente por Telegram?» del asistente de cobro existe solo si la instancia tiene bot', async () => {
    expect((await admin.get('/pos')).text).toContain('id="cobro-paso-telegram"');
    delete process.env.TELEGRAM_BOT_TOKEN;
    expect((await admin.get('/pos')).text).not.toContain('id="cobro-paso-telegram"');
  });

  test('marcada, con un cliente suscrito: 201 «en_camino» y el aviso llega con lo mínimo (sin productos ni vendedor)', async () => {
    // Actuar
    const r = await cobrar({ cliente_id: suscrito, notificar_telegram: true });
    // Comprobar
    expect(r.status).toBe(201);
    expect(r.body.telegram).toBe('en_camino');
    const [m] = await esperarEnvios(1);
    expect(m.chat_id).toBe(String(CHAT));
    expect(m.text).toContain(`${negocio}: registramos tu compra.`);
    expect(m.text).toContain(`Comprobante: ${r.body.venta.numero_factura}`);
    expect(m.text).toContain(`Total: ${dinero(r.body.venta.total)}`);
    expect(m.text).toContain('escribe /stop');
    expect(m.text).not.toContain('Medias de prueba');
    expect(m.text).not.toContain('Admin de Pruebas');
    expect(m.text).not.toContain('pendiente');
  });

  test('el mismo cobro reintentado (repetida): 200 y NO vuelve a avisar', async () => {
    const clave = H.claveCobro();
    await cobrar({ cliente_id: suscrito, notificar_telegram: true, clave });
    await esperarEnvios(1);
    const repetido = await cobrar({ cliente_id: suscrito, notificar_telegram: true, clave });
    expect(repetido.status).toBe(200);
    expect(repetido.body.repetida).toBe(true);
    expect(repetido.body.telegram).toBeNull();
    await new Promise((r) => setTimeout(r, 200));
    expect(enviados()).toHaveLength(1);
  });

  test('desmarcada: no avisa (telegram null) ni consulta a Telegram', async () => {
    const r = await cobrar({ cliente_id: suscrito, notificar_telegram: false });
    expect(r.status).toBe(201);
    expect(r.body.telegram).toBeNull();
    const sinCampo = await cobrar({ cliente_id: suscrito });   // una pestaña con la versión anterior no manda el campo
    expect(sinCampo.body.telegram).toBeNull();
    await new Promise((r2) => setTimeout(r2, 200));
    expect(espiaFetch).not.toHaveBeenCalled();
  });

  test('una venta a crédito dice que queda pendiente de pago', async () => {
    const r = await cobrar({ cliente_id: suscrito, notificar_telegram: true, pendiente: true, metodo_pago: null });
    expect(r.status).toBe(201);
    expect((await esperarEnvios(1))[0].text).toContain('Queda pendiente de pago');
  });

  test.each([
    { caso: 'sin cliente (Consumidor Final)', datos: () => ({}), esperado: 'sin_telefono' },
    { caso: 'un cliente con un teléfono incompleto', datos: () => ({ cliente_id: telefonoInvalido }), esperado: 'sin_telefono' },
    { caso: 'un cliente que no se suscribió', datos: () => ({ cliente_id: sinSuscripcion }), esperado: 'sin_suscripcion' },
  ])('$caso: la venta se registra y no se avisa ($esperado)', async ({ datos, esperado }) => {
    const r = await cobrar({ ...datos(), notificar_telegram: true });
    expect(r.status).toBe(201);
    expect(r.body.telegram).toBe(esperado);
    await new Promise((r2) => setTimeout(r2, 200));
    expect(espiaFetch).not.toHaveBeenCalled();
  });

  test('un cliente que escribió /stop (suscripción inactiva) ya no recibe avisos: «sin_suscripcion»', async () => {
    await B.consulta('UPDATE telegram_suscriptores SET activo = FALSE WHERE chat_id = $1', [String(CHAT)]);
    try {
      const r = await cobrar({ cliente_id: suscrito, notificar_telegram: true });
      expect(r.status).toBe(201);
      expect(r.body.telegram).toBe('sin_suscripcion');
      await new Promise((r2) => setTimeout(r2, 200));
      expect(espiaFetch).not.toHaveBeenCalled();
    } finally {
      await B.consulta('UPDATE telegram_suscriptores SET activo = TRUE WHERE chat_id = $1', [String(CHAT)]);
    }
  });

  test('sin el bot configurado: «no_disponible», sin consultar a Telegram', async () => {
    delete process.env.TELEGRAM_BOT_TOKEN;
    const r = await cobrar({ cliente_id: suscrito, notificar_telegram: true });
    expect(r.status).toBe(201);
    expect(r.body.telegram).toBe('no_disponible');
    expect(espiaFetch).not.toHaveBeenCalled();
  });

  test('si la base falla al buscar la suscripción, la venta se registra igual («no_disponible»)', async () => {
    jest.spyOn(Suscriptores, 'chatDe').mockRejectedValueOnce(new Error('se cayó la base'));
    const r = await cobrar({ cliente_id: suscrito, notificar_telegram: true });
    expect(r.status).toBe(201);
    expect(r.body.telegram).toBe('no_disponible');
    expect(Number(await B.valor('SELECT COUNT(*)::int FROM ventas WHERE id = $1', [r.body.venta.id]))).toBe(1);
  });

  test('si Telegram falla después de responder, la venta queda igual; si la persona bloqueó el bot (403), deja de estar suscrita', async () => {
    respuestaTelegram = () => ({ ok: false, status: 403, json: async () => ({ ok: false, error_code: 403, description: 'Forbidden: bot was blocked by the user' }) });
    const r = await cobrar({ cliente_id: suscrito, notificar_telegram: true });
    expect(r.status).toBe(201);
    expect(r.body.telegram).toBe('en_camino');
    await esperarEnvios(1);
    for (let i = 0; i < 50 && (await suscriptor(CHAT)).activo; i++) await new Promise((r2) => setTimeout(r2, 20));
    expect((await suscriptor(CHAT)).activo).toBe(false);
    expect(Number(await B.valor('SELECT COUNT(*)::int FROM ventas WHERE id = $1 AND NOT anulada', [r.body.venta.id]))).toBe(1);
  });
});

describe('GET /api/cron/salud', () => {
  const cron = (secreto, como = 'bearer') => {
    const peticion = H.request(H.app).get('/api/cron/salud' + (como === 'query' && secreto ? '?token=' + encodeURIComponent(secreto) : ''));
    if (como === 'bearer' && secreto) peticion.set('Authorization', 'Bearer ' + secreto);
    return peticion;
  };
  const baseCaida = () => jest.spyOn(db, 'query').mockRejectedValue(Object.assign(new AggregateError([], ''), { code: 'ECONNREFUSED' }));

  test('sin CRON_SECRET configurado la ruta no existe (404): nunca queda abierta por olvido', async () => {
    delete process.env.CRON_SECRET;
    expect((await cron('')).status).toBe(404);
    expect((await cron('cualquier-cosa')).status).toBe(404);
  });

  test('sin el secreto, o con otro, responde 401 y no consulta la base', async () => {
    const espiaBase = jest.spyOn(db, 'query');
    expect((await cron(null)).status).toBe(401);
    expect((await cron('otro-secreto')).status).toBe(401);
    expect((await cron('otro-secreto', 'query')).status).toBe(401);
    expect((await H.request(H.app).get('/api/cron/salud').set('Authorization', ENTORNO.CRON_SECRET)).status).toBe(401);   // sin «Bearer»
    expect(espiaBase).not.toHaveBeenCalled();
  });

  test('con la base bien: 200 { ok: true } (con la cabecera Bearer o con ?token=) y sin guardar en caché', async () => {
    const r = await cron(ENTORNO.CRON_SECRET);
    expect(r.status).toBe(200);
    expect(r.body).toEqual({ ok: true });
    expect(r.headers['cache-control']).toBe('no-store');
    expect((await cron(ENTORNO.CRON_SECRET, 'query')).status).toBe(200);
    expect(espiaFetch).not.toHaveBeenCalled();
  });

  test('con la base caída: 503, la alerta llega al chat de alertas con la instancia y el log queda en una línea', async () => {
    // Preparar
    process.env.URL_PUBLICA = 'https://andeliza-prueba.vercel.app';
    baseCaida();
    // Actuar
    const r = await cron(ENTORNO.CRON_SECRET);
    // Comprobar
    expect(r.status).toBe(503);
    expect(r.body).toEqual({ ok: false, base_de_datos: 'sin conexión', alerta: 'enviada' });
    const [m] = enviados();
    expect(m.chat_id).toBe(ENTORNO.TELEGRAM_CHAT_ID_ALERTAS);
    expect(m.text).toContain('⚠️ ALERTA: Andeliza ERP en andeliza-prueba.vercel.app ha perdido conexión con la base de datos. Revisa Vercel/Supabase.');
    expect(espiaError.mock.calls).toContainEqual(['[monitoreo] sin conexión a la base de datos:', 'ECONNREFUSED']);
  });

  test('sin URL_PUBLICA, la instancia se nombra por el dominio de la petición', async () => {
    baseCaida();
    await cron(ENTORNO.CRON_SECRET).set('Host', 'mi-instancia.example');
    expect(enviados()[0].text).toContain('Andeliza ERP en mi-instancia.example ha perdido conexión');
  });

  test('mientras dura la caída, una alerta cada 30 minutos como máximo (no una cada 5)', async () => {
    baseCaida();
    const inicio = Date.UTC(2026, 11, 11, 15, 0, 0);
    const reloj = jest.spyOn(Date, 'now');
    const alertaA = async (minutos) => { reloj.mockReturnValue(inicio + minutos * 60 * 1000); return (await cron(ENTORNO.CRON_SECRET)).body.alerta; };
    expect(await alertaA(0)).toBe('enviada');
    expect(await alertaA(5)).toBe('en espera');
    expect(await alertaA(29)).toBe('en espera');
    expect(await alertaA(30)).toBe('enviada');
    expect(enviados()).toHaveLength(2);
  });

  test('si Telegram falla, la alerta no cuenta como enviada y se reintenta en la llamada siguiente', async () => {
    baseCaida();
    respuestaTelegram = () => { throw new TypeError('fetch failed'); };
    expect((await cron(ENTORNO.CRON_SECRET)).body.alerta).toBe('no enviada');
    respuestaTelegram = () => ({ ok: true, status: 200, json: async () => ({ ok: true, result: {} }) });
    expect((await cron(ENTORNO.CRON_SECRET)).body.alerta).toBe('enviada');
  });

  test('sin el chat de alertas o sin el bot: 503 igual, con «sin configurar»', async () => {
    baseCaida();
    delete process.env.TELEGRAM_CHAT_ID_ALERTAS;
    expect((await cron(ENTORNO.CRON_SECRET)).body).toEqual({ ok: false, base_de_datos: 'sin conexión', alerta: 'sin configurar' });
    process.env.TELEGRAM_CHAT_ID_ALERTAS = ENTORNO.TELEGRAM_CHAT_ID_ALERTAS;
    delete process.env.TELEGRAM_BOT_TOKEN;
    expect((await cron(ENTORNO.CRON_SECRET)).body.alerta).toBe('sin configurar');
    expect(espiaFetch).not.toHaveBeenCalled();
  });

  test('con la base colgada (no responde ni falla), a los 5 s responde 503 y alerta', async () => {
    jest.spyOn(db, 'query').mockImplementation(() => new Promise(() => {}));
    const inicio = Date.now();
    const r = await cron(ENTORNO.CRON_SECRET);
    expect(r.status).toBe(503);
    expect(r.body.alerta).toBe('enviada');
    expect(Date.now() - inicio).toBeGreaterThanOrEqual(4900);
    expect(Date.now() - inicio).toBeLessThan(9000);
    expect(espiaError.mock.calls).toContainEqual(['[monitoreo] sin conexión a la base de datos:', 'no respondió en 5 s']);
  });
});

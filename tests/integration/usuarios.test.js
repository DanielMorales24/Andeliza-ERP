// Foco: PERMISOS / ACCESO (Semana 8, quinto flujo completo). El administrador da de alta a una persona con un rol
// y una contraseña provisional; ella está obligada a cambiarla antes de usar el sistema, solo ve lo de su rol,
// y si la desactivan su sesión abierta se cierra en la siguiente petición.
const B = require('../soporte/base');
const H = require('../soporte/http');

const PROVISIONAL = 'Provisional.2026';
const PROPIA = 'MiClaveNueva.2026';

let admin;
let rolVendedor;
let cajera;          // agente con la sesión de la persona nueva
let cajeraId;

beforeAll(async () => {
  await B.prepararBase();
  admin = await H.entrar('admin');
  rolVendedor = await B.valor("SELECT id FROM roles WHERE nombre = 'vendedor' AND es_sistema");
});
afterAll(async () => { await B.cerrar(); await H.cerrarApp(); });

test('una contraseña débil no se acepta al crear la cuenta', async () => {
  for (const [clave, mensaje] of [['corta1', 'al menos 8'], ['solamenteletras', 'letras y números'], ['cajera2026', 'igual al usuario']]) {
    const usuario = clave === 'cajera2026' ? 'cajera2026' : 'debil';
    const r = await H.json.post(admin, '/configuracion/usuarios', { nombre: 'Débil', usuario, contrasena: clave, rol_id: rolVendedor });
    expect([clave, r.status]).toEqual([clave, 422]);
    expect(r.body.error).toMatch(mensaje);
  }
});

test('el administrador crea la cuenta con rol Vendedor y contraseña provisional, y queda en la auditoría', async () => {
  const r = await H.json.post(admin, '/configuracion/usuarios', {
    nombre: 'Cajera Nueva', usuario: 'cajera', contrasena: PROVISIONAL, rol_id: rolVendedor, debe_cambiar: true,
  });
  expect(r.status).toBe(201);
  cajeraId = r.body.usuario.id;
  expect(await B.valor('SELECT contrasena <> $1 FROM usuarios WHERE id = $2', [PROVISIONAL, cajeraId])).toBe(true);   // guardada cifrada
  expect(await B.valor("SELECT COUNT(*)::int FROM auditoria WHERE accion = 'crear_usuario' AND entidad_id = $1", [cajeraId])).toBe(1);
});

test('al entrar con la provisional, solo puede cambiarla: cualquier otra pantalla la devuelve al cambio', async () => {
  cajera = H.request.agent(H.app);
  const entrada = await cajera.post('/login').type('form').send({ usuario: 'cajera', contrasena: PROVISIONAL });
  expect(entrada.status).toBe(302);
  expect(entrada.headers.location).toBe('/cambiar-contrasena');

  const pos = await cajera.get('/pos');
  expect(pos.status).toBe(302);
  expect(pos.headers.location).toBe('/cambiar-contrasena');
  const datos = await H.json.get(cajera, '/facturas/datos');
  expect(datos.status).toBe(403);
  expect(datos.body.cambiarContrasena).toBe(true);
});

test('cambia la contraseña y desde entonces usa el sistema con los permisos de su rol', async () => {
  const cambio = await cajera.post('/cambiar-contrasena').type('form').send({ actual: PROVISIONAL, nueva: PROPIA, confirmar: PROPIA });
  expect(cambio.status).toBe(302);

  expect((await cajera.get('/pos')).status).toBe(200);
  expect((await cajera.get('/configuracion')).status).toBe(403);   // no es administradora
  expect((await cajera.get('/finanzas')).status).toBe(403);

  // La provisional ya no sirve; la nueva sí
  const vieja = await H.request(H.app).post('/login').type('form').send({ usuario: 'cajera', contrasena: PROVISIONAL });
  expect(vieja.status).toBe(401);
  await H.entrar('cajera', PROPIA);
});

test('si el administrador la desactiva, su sesión abierta se cierra en la siguiente petición', async () => {
  const r = await H.json.patch(admin, `/configuracion/usuarios/${cajeraId}/activo`, { activo: false });
  expect(r.status).toBe(200);

  const despues = await cajera.get('/pos');
  expect(despues.status).toBe(302);
  expect(despues.headers.location).toBe('/login');
  const intento = await H.request(H.app).post('/login').type('form').send({ usuario: 'cajera', contrasena: PROPIA });
  expect(intento.status).not.toBe(302);   // una cuenta inactiva no entra
});

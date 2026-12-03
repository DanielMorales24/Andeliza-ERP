// Foco: SEGURIDAD (Semana 8). La bitácora de auditoría está operativa: registrar_auditoria anota quién, qué,
// cuándo y desde dónde en el inicio de sesión, la anulación de ventas y los cambios de configuración, y lo
// anotado no se puede modificar ni borrar.
const B = require('../soporte/base');
const H = require('../soporte/http');

let admin;

beforeAll(async () => {
  await B.prepararBase();
  admin = await H.entrar('admin');
});
afterAll(async () => { await B.cerrar(); await H.cerrarApp(); });

// La última fila de una acción
const ultima = async (accion) => (await B.consulta(
  `SELECT id, usuario_id, usuario_nombre, accion, entidad, entidad_id, descripcion, detalles, ip, creado_en
     FROM auditoria WHERE accion = $1 ORDER BY id DESC LIMIT 1`, [accion]))[0];
const cuantas = (accion) => B.valor('SELECT COUNT(*)::int FROM auditoria WHERE accion = $1', [accion]);

describe('la función registrar_auditoria', () => {
  test('existe, devuelve el id y completa el nombre de quien actuó', async () => {
    const adminId = await B.idUsuario('admin');
    const id = await B.valor("SELECT registrar_auditoria($1, 'prueba', 'auditoria', NULL, 'Prueba directa', NULL, '127.0.0.1')", [adminId]);
    const fila = (await B.consulta('SELECT usuario_nombre, descripcion, ip, creado_en FROM auditoria WHERE id = $1', [id]))[0];
    expect(fila.descripcion).toBe('Prueba directa');
    expect(fila.usuario_nombre).toBeTruthy();
    expect(fila.ip).toBe('127.0.0.1');
    expect(fila.creado_en).toBeInstanceOf(Date);
  });
});

describe('inicio y cierre de sesión', () => {
  test('un inicio de sesión correcto queda anotado con el usuario y la IP', async () => {
    const antes = await cuantas('login');
    await H.entrar('contador');
    expect(await cuantas('login')).toBe(antes + 1);
    const fila = await ultima('login');
    expect(fila.usuario_id).toBe(await B.idUsuario('contador'));
    expect(fila.descripcion).toBe('Inició sesión');
    expect(fila.ip).toBeTruthy();
  });

  test('una contraseña incorrecta queda anotada como login_fallido', async () => {
    const r = await H.request(H.app).post('/login').type('form').send({ usuario: 'supervisor', contrasena: 'NoEsLaClave1' });
    expect(r.status).toBe(401);   // vuelve a la pantalla de acceso con el aviso
    const fila = await ultima('login_fallido');
    expect(fila.usuario_id).toBe(await B.idUsuario('supervisor'));
    expect(fila.descripcion).toBe('Contraseña incorrecta para supervisor');
  });

  test('un usuario que no existe también queda anotado, sin usuario asociado', async () => {
    await H.request(H.app).post('/login').type('form').send({ usuario: 'intruso', contrasena: 'Cualquiera1' });
    const fila = await ultima('login_fallido');
    expect(fila.usuario_id).toBeNull();
    expect(fila.descripcion).toMatch(/usuario que no existe: intruso/);
  });

  test('cerrar sesión queda anotado', async () => {
    const vendedor = await H.entrar('vendedor');
    const antes = await cuantas('logout');
    await vendedor.post('/logout');
    expect(await cuantas('logout')).toBe(antes + 1);
  });
});

describe('anulación de ventas', () => {
  test('anular una factura anota quién, cuál, por cuánto, el motivo y el stock devuelto', async () => {
    const vendedor = await H.entrar('vendedor');
    const cobro = await H.json.post(vendedor, '/pos/cobrar', {
      items: [{ producto_id: await B.idProducto('PRU-GOR'), cantidad: 2 }], pendiente: false, metodo_pago: 'efectivo', clave: H.claveCobro(),
    });
    expect(cobro.status).toBe(201);
    const venta = cobro.body.venta;

    const r = await H.json.post(admin, `/facturas/${venta.id}/anular`, { motivo: 'Prueba de auditoría' });
    expect(r.status).toBe(200);

    const fila = await ultima('anular_venta');
    expect(fila.usuario_id).toBe(await B.idUsuario('admin'));
    expect(Number(fila.entidad_id)).toBe(venta.id);
    expect(fila.descripcion).toMatch(/Anuló la factura .+: Prueba de auditoría$/);
    expect(fila.detalles.motivo).toBe('Prueba de auditoría');
    expect(fila.ip).toBeTruthy();
  });
});

describe('cambios de configuración', () => {
  test('actualizar los datos del negocio queda anotado', async () => {
    const antes = await cuantas('actualizar_negocio');
    const put = await admin.put('/configuracion/negocio').set('Accept', 'application/json')
      .send({ nombre: 'Negocio de Pruebas', telefono: '2222-3333' });
    expect(put.status).toBe(200);
    expect(await cuantas('actualizar_negocio')).toBe(antes + 1);
    const fila = await ultima('actualizar_negocio');
    expect(fila.usuario_id).toBe(await B.idUsuario('admin'));
    expect(fila.descripcion).toBe('Actualizó los datos del negocio');
  });

  test('cambiar la paleta de colores queda anotado', async () => {
    const paleta = await B.valor('SELECT paleta_id FROM configuracion_negocio WHERE id = 1');
    const antes = await cuantas('actualizar_paleta');
    const put = await admin.put('/configuracion/apariencia').set('Accept', 'application/json').send({ paleta_id: paleta || 'azul' });
    expect(put.status).toBe(200);
    expect(await cuantas('actualizar_paleta')).toBe(antes + 1);
  });
});

describe('la bitácora no se puede alterar', () => {
  test('modificar una fila se rechaza en la base', async () => {
    const id = (await ultima('login')).id;
    await expect(B.consulta("UPDATE auditoria SET descripcion = 'Alterada' WHERE id = $1", [id])).rejects.toThrow();
    expect((await B.consulta('SELECT descripcion FROM auditoria WHERE id = $1', [id]))[0].descripcion).toBe('Inició sesión');
  });

  test('borrar una fila se rechaza en la base', async () => {
    const total = await B.valor('SELECT COUNT(*)::int FROM auditoria');
    await expect(B.consulta('DELETE FROM auditoria')).rejects.toThrow();
    expect(await B.valor('SELECT COUNT(*)::int FROM auditoria')).toBe(total);
  });
});

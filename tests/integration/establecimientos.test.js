// Establecimientos y puntos de emisión (Fase B1, arts. 10 y 41 del Acuerdo 481-2017): los dos primeros grupos
// del número de factura. Primero las reglas en la base y después la pantalla con sus permisos.
// Cada prueba dice qué se rompe si falla.
const B = require('../soporte/base');
const H = require('../soporte/http');

let admin;
let supervisor;

const establecimiento = (codigo) => B.consulta('SELECT * FROM establecimientos WHERE codigo = $1', [codigo]).then((f) => f[0]);
const punto = (est, codigo) => B.consulta(
  'SELECT p.* FROM puntos_emision p JOIN establecimientos e ON e.id = p.establecimiento_id WHERE e.codigo = $1 AND p.codigo = $2', [est, codigo]
).then((f) => f[0]);
const predeterminado = () => B.valor(
  `SELECT e.codigo || '-' || p.codigo FROM configuracion_negocio n
     JOIN puntos_emision p ON p.id = n.punto_emision_id JOIN establecimientos e ON e.id = p.establecimiento_id`
);
const crearSucursal = (codigo = '001', nombre = 'Sucursal de prueba') => B.valor(
  "INSERT INTO establecimientos (codigo, nombre, direccion) VALUES ($1, $2, 'Barrio de prueba, calle 1') RETURNING id", [codigo, nombre]
).then(Number);
const crearPunto = (establecimientoId, codigo = '001') => B.valor(
  "INSERT INTO puntos_emision (establecimiento_id, codigo, nombre) VALUES ($1, $2, 'Caja de prueba') RETURNING id", [establecimientoId, codigo]
).then(Number);

beforeAll(async () => {
  await B.prepararBase();
  [admin, supervisor] = [await H.entrar('admin'), await H.entrar('supervisor')];
});
beforeEach(async () => {
  // Cada prueba parte de lo que deja la migración: 000 Casa matriz con el punto 001
  await B.consulta('UPDATE configuracion_negocio SET punto_emision_id = (SELECT MIN(id) FROM puntos_emision) WHERE id = 1');
  await B.consulta('DELETE FROM puntos_emision WHERE id > (SELECT MIN(id) FROM puntos_emision)');
  await B.consulta('DELETE FROM establecimientos WHERE id > (SELECT MIN(id) FROM establecimientos)');
});
afterAll(async () => { await B.cerrar(); await H.cerrarApp(); });

describe('lo que trae una instancia', () => {
  // Si falla: una instancia recién migrada no podría numerar ninguna factura.
  test('nace con la casa matriz 000 y su punto 001, que es el predeterminado', async () => {
    expect(await B.consulta('SELECT codigo, nombre, activo FROM establecimientos')).toEqual([{ codigo: '000', nombre: 'Casa matriz', activo: true }]);
    expect(await B.consulta('SELECT codigo, activo FROM puntos_emision')).toEqual([{ codigo: '001', activo: true }]);
    expect(await predeterminado()).toBe('000-001');
  });
});

describe('reglas en la base', () => {
  // Si falla: el número de factura no tendría 16 dígitos.
  test('los códigos son de tres dígitos exactos', async () => {
    for (const malo of ['1', '0001', 'A01', '']) {
      await expect(crearSucursal(malo)).rejects.toThrow(/establecimientos_codigo|too long|demasiado largo/);
    }
    const id = await crearSucursal('001');
    await expect(crearPunto(id, '1')).rejects.toThrow(/puntos_emision_codigo/);
  });

  // Si falla: dos sucursales con el mismo código emitirían el mismo número de factura.
  test('el código no se repite: ni entre establecimientos ni dentro de uno', async () => {
    const id = await crearSucursal('001');
    await expect(crearSucursal('001', 'Otra')).rejects.toThrow(/establecimientos_codigo_key/);
    await crearPunto(id, '001');                                               // el 001 de otra sucursal sí se puede
    await expect(crearPunto(id, '001')).rejects.toThrow(/puntos_emision_establecimiento_id_codigo_key/);
  });

  // Si falla: la factura de una sucursal saldría sin su dirección (art. 10.1), o la casa matriz tendría dos direcciones.
  test('una sucursal exige su dirección; la casa matriz usa la del negocio', async () => {
    await expect(B.consulta("INSERT INTO establecimientos (codigo, nombre) VALUES ('002', 'Sin dirección')")).rejects.toThrow(/necesita su dirección/);
    await expect(B.consulta("UPDATE establecimientos SET direccion = 'Otra dirección' WHERE codigo = '000'")).rejects.toThrow(/Datos del negocio/);
  });

  // Si falla: el negocio se queda sin punto con el cual facturar.
  test('el punto predeterminado y su establecimiento no se desactivan', async () => {
    await expect(B.consulta("UPDATE puntos_emision SET activo = FALSE WHERE codigo = '001'")).rejects.toThrow(/predeterminado/);
    await expect(B.consulta("UPDATE establecimientos SET activo = FALSE WHERE codigo = '000'")).rejects.toThrow(/predeterminado/);
  });

  // Si falla: se podría facturar desde un punto cerrado.
  test('solo un punto activo de un establecimiento activo puede ser el predeterminado', async () => {
    const id = await crearSucursal('001');
    const caja = await crearPunto(id, '001');
    const elegir = () => B.consulta('UPDATE configuracion_negocio SET punto_emision_id = $1 WHERE id = 1', [caja]);
    await B.consulta('UPDATE puntos_emision SET activo = FALSE WHERE id = $1', [caja]);
    await expect(elegir()).rejects.toThrow(/está inactivo/);
    await B.consulta('UPDATE puntos_emision SET activo = TRUE WHERE id = $1', [caja]);
    await B.consulta('UPDATE establecimientos SET activo = FALSE WHERE id = $1', [id]);
    await expect(elegir()).rejects.toThrow(/está inactivo/);
    await B.consulta('UPDATE establecimientos SET activo = TRUE WHERE id = $1', [id]);
    await elegir();
    expect(await predeterminado()).toBe('001-001');
  });

  // Si falla: dos personas a la vez dejarían como predeterminado un punto que se está desactivando.
  test('elegir el predeterminado espera a quien está desactivando ese punto', async () => {
    const { Client } = require('pg');
    const caja = await crearPunto(await crearSucursal('001'), '001');
    const [a, b] = [new Client({ connectionString: process.env.DATABASE_URL }), new Client({ connectionString: process.env.DATABASE_URL })];
    await a.connect(); await b.connect();
    try {
      await a.query('BEGIN');
      await a.query('UPDATE puntos_emision SET activo = FALSE WHERE id = $1', [caja]);
      const eleccion = b.query('UPDATE configuracion_negocio SET punto_emision_id = $1 WHERE id = 1', [caja]).then(() => 'elegido', (e) => e.message);
      await new Promise((r) => { setTimeout(r, 150); });
      await a.query('COMMIT');
      expect(await eleccion).toMatch(/está inactivo/);
    } finally {
      await a.end(); await b.end();
    }
    expect(await predeterminado()).toBe('000-001');
  });
});

describe('la pantalla Configuración, Facturación', () => {
  // Si falla: la dueña no encuentra dónde está la facturación, o la ve quien no administra.
  test('la abre el administrador, y nadie más', async () => {
    const r = await admin.get('/configuracion/facturacion');
    expect(r.status).toBe(200);
    expect(r.text).toMatch(/Casa matriz/);
    expect(r.text).toMatch(/Facturar con CAI del SAR/);
    expect((await admin.get('/configuracion')).text).not.toMatch(/Facturar con CAI del SAR/);   // se mudó, no se duplicó
    expect((await supervisor.get('/configuracion/facturacion')).status).toBe(403);
    expect((await H.json.post(supervisor, '/configuracion/establecimientos', { codigo: '001', nombre: 'X', direccion: 'Y' })).status).toBe(403);
    expect((await H.json.post(supervisor, '/configuracion/puntos-emision', { establecimiento_id: 1, codigo: '002', nombre: 'X' })).status).toBe(403);
  });

  // Si falla: no se puede registrar la segunda sucursal, o no queda rastro de quién la creó.
  test('crea una sucursal con su punto y la elige como predeterminada; todo queda en la auditoría', async () => {
    let r = await H.json.post(admin, '/configuracion/establecimientos', { codigo: '001', nombre: 'Sucursal Centro', direccion: 'Barrio El Centro' });
    expect([r.status, r.body.error]).toEqual([200, undefined]);
    const sucursal = r.body.establecimientos.find((e) => e.codigo === '001');
    r = await H.json.post(admin, '/configuracion/puntos-emision', { establecimiento_id: sucursal.id, codigo: '002', nombre: 'Caja 2' });
    expect([r.status, r.body.error]).toEqual([200, undefined]);
    const caja = r.body.establecimientos.find((e) => e.codigo === '001').puntos[0];
    expect(caja).toMatchObject({ codigo: '002', nombre: 'Caja 2', activo: true, predeterminado: false, prefijo: '001-002' });
    r = await H.json.put(admin, `/configuracion/puntos-emision/${caja.id}/predeterminado`);
    expect(r.status).toBe(200);
    expect(await predeterminado()).toBe('001-002');
    expect((await B.consulta("SELECT accion FROM auditoria WHERE accion IN ('crear_establecimiento', 'crear_punto_emision', 'elegir_punto_emision') ORDER BY id")).map((f) => f.accion))
      .toEqual(['crear_establecimiento', 'crear_punto_emision', 'elegir_punto_emision']);
  });

  // Si falla: no se podría corregir un código mal escrito antes de facturar.
  test('edita códigos, nombres y estado', async () => {
    const id = await crearSucursal('001');
    const caja = await crearPunto(id, '001');
    expect((await H.json.put(admin, `/configuracion/establecimientos/${id}`, { codigo: '003', nombre: 'Sucursal Sur', direccion: 'Colonia Sur', activo: true })).status).toBe(200);
    expect((await H.json.put(admin, `/configuracion/puntos-emision/${caja}`, { codigo: '004', nombre: 'Caja 4', activo: false })).status).toBe(200);
    expect(await establecimiento('003')).toMatchObject({ nombre: 'Sucursal Sur', direccion: 'Colonia Sur', activo: true });
    expect(await punto('003', '004')).toMatchObject({ nombre: 'Caja 4', activo: false });
  });

  // Si falla: el error técnico de PostgreSQL llegaría a la persona, o se guardaría un dato inválido.
  test('explica cada error en palabras de la persona', async () => {
    const pedir = (cuerpo) => H.json.post(admin, '/configuracion/establecimientos', { codigo: '001', nombre: 'Sucursal', direccion: 'Calle 1', ...cuerpo });
    expect((await pedir({ codigo: '1' })).body.error).toMatch(/tres dígitos/);
    expect((await pedir({ direccion: '' })).body.error).toMatch(/necesita su dirección/);
    expect((await pedir({ codigo: '000', direccion: '' })).body.error).toBe('Ya existe un establecimiento con ese código.');
    const matriz = await establecimiento('000');
    const repetido = await H.json.post(admin, '/configuracion/puntos-emision', { establecimiento_id: Number(matriz.id), codigo: '001', nombre: 'Otra' });
    expect(repetido.body.error).toBe('Ese establecimiento ya tiene un punto de emisión con ese código.');
    const apagar = await H.json.put(admin, `/configuracion/establecimientos/${matriz.id}`, { codigo: '000', nombre: 'Casa matriz', activo: false });
    expect([apagar.status, apagar.body.error]).toEqual([422, expect.stringMatching(/predeterminado/)]);
    expect((await H.json.put(admin, '/configuracion/establecimientos/999999', { codigo: '009', nombre: 'X', direccion: 'Y', activo: true })).status).toBe(404);
  });

  // Si falla: un establecimiento creado por error se queda para siempre, o se borra el que está en uso.
  test('borra lo que nunca se usó, y rechaza lo que está en uso', async () => {
    const id = await crearSucursal('001');
    const caja = await crearPunto(id, '001');
    const conPuntos = await admin.delete(`/configuracion/establecimientos/${id}`).set('Accept', 'application/json');
    expect([conPuntos.status, conPuntos.body.error]).toEqual([422, expect.stringMatching(/tiene puntos de emisión/)]);
    expect((await admin.delete(`/configuracion/puntos-emision/${caja}`).set('Accept', 'application/json')).status).toBe(200);
    expect((await admin.delete(`/configuracion/establecimientos/${id}`).set('Accept', 'application/json')).status).toBe(200);
    expect(await establecimiento('001')).toBeUndefined();
    const principal = await punto('000', '001');
    const enUso = await admin.delete(`/configuracion/puntos-emision/${principal.id}`).set('Accept', 'application/json');
    expect([enUso.status, enUso.body.error]).toEqual([422, expect.stringMatching(/predeterminado/)]);
  });
});

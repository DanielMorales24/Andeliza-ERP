// Semana 8: db/exportar-esquema.js exporta la estructura de la base a docs/db-export.json sin un solo dato.
const { Client } = require('pg');
const B = require('../soporte/base');
const { leerEsquema } = require('../../db/exportar-esquema');

let esquema;

beforeAll(async () => {
  await B.prepararBase();   // herramienta de migraciones (db/migrar.js) y los datos de prueba
  const cliente = new Client({ connectionString: process.env.DATABASE_URL });
  await cliente.connect();
  try {
    await cliente.query('BEGIN TRANSACTION READ ONLY');
    esquema = await leerEsquema(cliente);
    await cliente.query('ROLLBACK');
  } finally {
    await cliente.end();
  }
});
afterAll(async () => { await B.cerrar(); });

test('tiene más de 20 tablas, cada una con llave primaria y columnas', () => {
  expect(esquema.resumen.tablas).toBeGreaterThanOrEqual(20);
  for (const t of esquema.tablas) {
    expect([t.nombre, t.llave_primaria.length > 0]).toEqual([t.nombre, true]);
    expect(t.columnas.length).toBeGreaterThan(0);
    expect([t.nombre, t.seguridad_por_filas]).toEqual([t.nombre, true]);   // db/seguridad.sql
  }
});

test('incluye las tablas, vistas y funciones de las que depende la seguridad', () => {
  const tablas = esquema.tablas.map((t) => t.nombre);
  expect(tablas).toEqual(expect.arrayContaining(['usuarios', 'roles', 'permisos', 'roles_permisos', 'auditoria', 'ventas', 'partidas']));
  expect(esquema.vistas.map((v) => v.nombre)).toEqual(['v_cxc', 'v_cxp']);
  const funciones = esquema.funciones.map((f) => f.nombre);
  expect(funciones).toEqual(expect.arrayContaining(['registrar_auditoria', 'autenticar_usuario', 'anular_venta', 'registrar_gasto']));
  const auditoria = esquema.tablas.find((t) => t.nombre === 'auditoria');
  expect(auditoria.disparadores.map((d) => d.nombre)).toEqual(expect.arrayContaining(['trg_auditoria_inmutable']));
});

test('las llaves foráneas dicen a qué tabla apuntan', () => {
  const detalle = esquema.tablas.find((t) => t.nombre === 'detalle_venta');
  expect(detalle.llaves_foraneas).toEqual(expect.arrayContaining([
    expect.objectContaining({ columnas: ['venta_id'], referencia: { tabla: 'ventas', columnas: ['id'] } }),
  ]));
});

test('no trae ningún dato: ni el negocio, ni los productos, ni los usuarios, ni las contraseñas', () => {
  const texto = JSON.stringify(esquema);
  for (const dato of ['Negocio de Pruebas', 'Camiseta de prueba', 'PRU-CAM', 'Cliente de Pruebas', '$2a$', '$2b$']) {
    expect([dato, texto.includes(dato)]).toEqual([dato, false]);
  }
});

test('omite las funciones de extensiones como pgcrypto', () => {
  expect(esquema.funciones.map((f) => f.nombre)).not.toContain('crypt');
});

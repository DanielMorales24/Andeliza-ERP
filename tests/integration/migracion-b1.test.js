// Migrar una base que YA trabaja (Fase B1): cada prueba arma una base como la de un negocio que viene de la
// Fase A (migraciones 01 a 12), le pone ventas y la lleva hasta el código actual. Los datos son ficticios.
// Lo que se protege: que ningún negocio cobre distinto por el solo hecho de migrar, y que ninguna venta cambie.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { Client } = require('pg');
const M = require('../../db/migrar');
const B = require('../soporte/base');

const DB = path.join(__dirname, '..', '..', 'db');
let cx;
let raizA;   // la carpeta db como estaba en la Fase A: solo las migraciones 01 a 12
const q = async (sql, p) => (await cx.query(sql, p)).rows;

// Un negocio con una venta de un producto y otra de tres líneas, a la tasa que ya cobraba
async function negocioDeLaFaseA({ tasa, cai = false, kit = false }) {
  await q('DROP SCHEMA IF EXISTS public CASCADE; CREATE SCHEMA public;');
  await M.aplicar({ cliente: cx, raiz: raizA, autor: 'prueba' });
  await q('UPDATE configuracion_negocio SET tasa_impuesto = $1, numero_factura_interna = 2', [tasa]);
  await q("INSERT INTO productos (sku, nombre, precio_venta, stock) VALUES ('A', 'Producto A', 33.33, 100), ('B', 'Producto B', 0.10, 100), ('C', 'Producto C', 250, 100)");
  if (kit) await q("UPDATE productos SET es_compuesto = TRUE WHERE sku = 'C'; INSERT INTO componentes_producto (producto_padre_id, producto_hijo_id, cantidad) SELECT c.id, a.id, 2 FROM productos c, productos a WHERE c.sku = 'C' AND a.sku = 'A'");
  if (cai) await q("INSERT INTO configuracion_fiscal (cai, rango_inicio, rango_fin, numero_actual, fecha_limite) VALUES ('AAAAAA-BBBBBB-CCCCCC-DDDDDD-EEEEEE-FF', 1, 500, 2, CURRENT_DATE + 60)");
  const venta = async (numero, lineas) => {
    const subtotal = lineas.reduce((s, l) => s + Math.round(l[1] * l[2] * 100), 0) / 100;
    const impuesto = Math.round(subtotal * tasa * 100 + 1e-6) / 100;
    const [{ id }] = await q("INSERT INTO ventas (subtotal, impuesto, total, estado, numero_factura, tipo_documento) VALUES ($1, $2, $1::numeric + $2::numeric, 'C', $3, $4) RETURNING id",
      [subtotal, impuesto, numero, cai ? 'fiscal' : 'interno']);
    for (const [sku, precio, cantidad] of lineas) {
      await q('INSERT INTO detalle_venta (venta_id, producto_id, cantidad, precio_unitario, subtotal) SELECT $1, id, $3, $4::numeric, ROUND($3 * $4::numeric, 2) FROM productos WHERE sku = $2', [id, sku, cantidad, precio]);
    }
  };
  const numero = (n) => (cai ? `AAAAAA-BBBBBB-CCCCCC-DDDDDD-EEEEEE-FF-${String(n).padStart(8, '0')}` : `INT-${String(n).padStart(6, '0')}`);
  await venta(numero(1), [['A', 33.33, 3]]);
  await venta(numero(2), [['A', 33.33, 1], ['B', 0.10, 3], ['C', 250, 1]]);
  await q("WITH c AS (INSERT INTO compras (total) VALUES (230) RETURNING id) INSERT INTO detalle_compra (compra_id, producto_id, cantidad, precio_unitario, subtotal) SELECT c.id, p.id, 10, 23, 230 FROM c, productos p WHERE p.sku = 'A'");
}
const huella = () => q('SELECT id, numero_factura, tipo_documento, subtotal, impuesto, total, estado, creado_en FROM ventas ORDER BY id');
const detalle = () => q('SELECT id, venta_id, producto_id, cantidad, precio_unitario, subtotal FROM detalle_venta ORDER BY id');
const migrar = () => M.aplicar({ cliente: cx, raiz: DB, autor: 'prueba' });
const regimen = async () => (await q('SELECT n.regimen_fiscal, (SELECT string_agg(DISTINCT i.clave, \',\') FROM productos p JOIN impuestos i ON i.id = p.impuesto_id) AS impuestos FROM configuracion_negocio n'))[0];
const desglose = () => q('SELECT i.clave, v.tasa::float, SUM(v.base)::float AS base, SUM(v.monto)::float AS monto FROM venta_impuestos v JOIN impuestos i ON i.id = v.impuesto_id GROUP BY 1, 2 ORDER BY 1');
const incluyenISV = async () => (await q("SELECT parametro_vigente('ventas.precios_incluyen_isv') AS v"))[0].v;
const vender = async (subtotal, impuesto, opciones) => (await q(
  "SELECT crear_venta(NULL, NULL, (SELECT jsonb_build_array(jsonb_build_object('producto_id', id, 'cantidad', 1)) FROM productos WHERE sku = 'A'), $1, $2, $1::numeric + $2::numeric, NULL, 'C', NULL, $3::jsonb) AS r",
  [subtotal, impuesto, opciones]))[0].r;

beforeAll(async () => {
  raizA = fs.mkdtempSync(path.join(os.tmpdir(), 'andeliza-fase-a-'));
  fs.mkdirSync(path.join(raizA, 'migrations'));
  fs.readdirSync(path.join(DB, 'migrations')).filter((n) => Number(n.split('_')[0]) <= 12)
    .forEach((n) => fs.copyFileSync(path.join(DB, 'migrations', n), path.join(raizA, 'migrations', n)));
  cx = new Client({ connectionString: process.env.DATABASE_URL });
  await cx.connect();
});
afterAll(async () => { await cx.end(); fs.rmSync(raizA, { recursive: true, force: true }); await B.cerrar(); });

// Si falla: un negocio que no es contribuyente empezaría a cobrar ISV, o quedaría como «exento».
test('un negocio que nunca cobró ISV ni tuvo CAI queda no registrado y sigue cobrando lo mismo', async () => {
  await negocioDeLaFaseA({ tasa: 0 });
  const antes = [await huella(), await detalle()];
  await migrar();
  expect([await huella(), await detalle()]).toEqual(antes);
  expect(await regimen()).toEqual({ regimen_fiscal: 'no_registrado', impuestos: 'no_gravado' });
  expect(await desglose()).toEqual([{ clave: 'no_gravado', tasa: 0, base: 383.62, monto: 0 }]);
  expect(await incluyenISV()).toBe(false);
  await vender(33.33, 0, '{}');           // el código nuevo
  await vender(33.33, 0, null);           // el código publicado
});

// Si falla: se inventaría un crédito fiscal que nadie declaró, o cambiaría lo que se debe a un proveedor.
test('las compras anteriores conservan su total, sin ISV y sin crédito fiscal', async () => {
  await negocioDeLaFaseA({ tasa: 0.15 });
  await migrar();
  expect(await q('SELECT subtotal::float, impuesto::float, total::float, acredita_isv, anulada FROM compras')).toEqual([{ subtotal: 230, impuesto: 0, total: 230, acredita_isv: false, anulada: false }]);
  expect(await q('SELECT impuesto_id, base::float, impuesto::float FROM detalle_compra')).toEqual([{ impuesto_id: null, base: 230, impuesto: 0 }]);
});

// Si falla: un negocio registrado cambiaría lo que cobra, o su historial de ISV no sumaría lo declarado.
test('un negocio al 15 % con comprobantes internos queda registrado, con todo en la tasa general', async () => {
  await negocioDeLaFaseA({ tasa: 0.15, kit: true });
  const antes = [await huella(), await detalle()];
  await migrar();
  expect([await huella(), await detalle()]).toEqual(antes);
  expect(await regimen()).toEqual({ regimen_fiscal: 'registrado', impuestos: 'gravado_isv_general' });
  expect(await desglose()).toEqual([{ clave: 'gravado_isv_general', tasa: 0.15, base: 383.62, monto: 57.54 }]);
  expect(await incluyenISV()).toBe(false);
  await vender(33.33, 5, '{}');
  await vender(33.33, 5, null);
});

// Si falla: el CAI de un negocio que ya factura se perdería, o repetiría números.
test('un negocio que ya factura con CAI sigue desde su próximo número, con el formato del SAR', async () => {
  await negocioDeLaFaseA({ tasa: 0.15, cai: true });
  const antes = await huella();
  await migrar();
  expect(await huella()).toEqual(antes);
  expect((await vender(33.33, 5, '{}')).numero_factura).toBe('000-001-01-00000003');
});

test('un negocio con CAI y tasa 0 queda registrado y sus productos, exentos', async () => {
  await negocioDeLaFaseA({ tasa: 0, cai: true });
  await migrar();
  expect(await regimen()).toEqual({ regimen_fiscal: 'registrado', impuestos: 'exento' });
});

// Si falla: una tasa que no existe en la ley se convertiría en silencio en otra.
test('con una tasa que no es la general ni la especial, la migración se detiene y no deja nada', async () => {
  await negocioDeLaFaseA({ tasa: 0.12 });
  await expect(migrar()).rejects.toThrow(/no es la general ni la especial/);
  expect((await q("SELECT to_regclass('documentos_fiscales') IS NULL AS nada"))[0].nada).toBe(true);
});

test('una instalación nueva empieza sin régimen elegido y con precios que incluyen el ISV', async () => {
  await q('DROP SCHEMA IF EXISTS public CASCADE; CREATE SCHEMA public;');
  await migrar();
  expect((await regimen()).regimen_fiscal).toBe('no_registrado');
  expect(await incluyenISV()).toBe(true);
});

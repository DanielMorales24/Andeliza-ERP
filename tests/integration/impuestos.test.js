// Impuestos por línea, régimen fiscal y facturación dual (Fase B1, arts. 10 y 11 del Acuerdo 481-2017).
// Lo que se protege: que el ISV se cobre, se guarde y se contabilice por tasa al centavo, y que cambiar una
// tasa, un impuesto o el régimen nunca toque una factura ya emitida. Cada prueba dice qué se rompe si falla.
const { Client } = require('pg');
const B = require('../soporte/base');
const { calcularTotales } = require('../../utils/totales');

const VENTA = 'SELECT crear_venta($1, NULL, $2::jsonb, $3, $4, $5, NULL, $6, NULL, $7::jsonb) AS r';
const EXONERACION = { orden_compra: 'OCE-2026-15' };
let cx;            // cada prueba corre en su transacción y se deshace: ninguna deja ventas, tasas ni régimen cambiados
let impuestos;     // clave -> { id, tasa }
let general; let especial; let exento;      // productos: 100 al 15 %, 50 al 18 %, 200 exento
let clienteRtn; let clienteSinRtn;

const q = async (sql, p) => (await cx.query(sql, p)).rows;
const uno = async (sql, p) => (await q(sql, p))[0];
const falla = async (sql, p, mensaje) => {
  await cx.query('SAVEPOINT f');
  await expect(cx.query(sql, p)).rejects.toThrow(mensaje);
  await cx.query('ROLLBACK TO SAVEPOINT f');
};
// Las reglas que se revisan al confirmar se fuerzan aquí: la transacción de la prueba nunca se confirma
const confirmar = 'SET CONSTRAINTS ALL IMMEDIATE';

const linea = (p, cantidad = 1) => ({ producto_id: p.id, cantidad, precio: p.precio, tasa: impuestos[p.impuesto].tasa, impuestoId: impuestos[p.impuesto].id });
// Los totales que mandaría el servidor (utils/totales.js): si la base calcula otros, la venta se rechaza
function parametrosDeVenta(lineas, { tipo = 'fiscal', clienteId = null, exoneracion = null, incluido = false, cobrarISV = true, totales = null } = {}) {
  const t = totales || calcularTotales(lineas, { incluido, cobrarISV: cobrarISV && !exoneracion, exoneradoId: exoneracion ? impuestos.exonerado.id : null });
  return [clienteId, JSON.stringify(lineas.map((l) => ({ producto_id: l.producto_id, cantidad: l.cantidad }))), t.subtotal, t.impuesto, t.total, 'C',
    JSON.stringify({ tipo_documento: tipo, ...(exoneracion ? { exoneracion } : {}) })];
}
async function vender(lineas, opciones) {
  const { r } = await uno(VENTA, parametrosDeVenta(lineas, opciones));
  return r.venta_id;
}
const ventaDe = (id) => uno('SELECT subtotal::float, impuesto::float, total::float, precios_incluyen_isv FROM ventas WHERE id = $1', [id]);
const detalleDe = (id) => q(
  `SELECT i.clave, d.tasa::float, d.precio_unitario::float AS precio, d.subtotal::float AS importe, d.base::float, d.impuesto::float
     FROM detalle_venta d JOIN impuestos i ON i.id = d.impuesto_id WHERE d.venta_id = $1 ORDER BY d.id`, [id]);
const desgloseDe = (id) => q(
  'SELECT i.clave, v.tasa::float, v.base::float, v.monto::float FROM venta_impuestos v JOIN impuestos i ON i.id = v.impuesto_id WHERE v.venta_id = $1 ORDER BY i.orden', [id]);
const partidaDe = (id) => q(
  `SELECT c.clave, l.debe::float, l.haber::float FROM partidas p JOIN partida_lineas l ON l.partida_id = p.id JOIN plan_cuentas c ON c.id = l.cuenta_id
    WHERE p.origen_tipo = 'venta' AND p.origen_id = $1 AND p.reversa_de IS NULL AND c.clave IN ('ventas', 'isv_por_pagar', 'isv_por_pagar_especial') ORDER BY c.codigo`, [id]);
const parametro = (clave, valor) => q("SELECT registrar_parametro($1, $2::jsonb, hoy_negocio(), 'Fuente de prueba', NULL, NULL)", [clave, JSON.stringify(valor)]);
const regimen = (r, clave = null) => q('SELECT cambiar_regimen_fiscal($1, $2, NULL, NULL)', [r, clave]);

beforeAll(async () => {
  await B.prepararBase();
  cx = new Client({ connectionString: process.env.DATABASE_URL });
  await cx.connect();
  impuestos = Object.fromEntries((await q('SELECT clave, id::int, tasa_de_impuesto(id)::float AS tasa FROM impuestos')).map((i) => [i.clave, { id: i.id, tasa: i.tasa }]));
  await q("INSERT INTO configuracion_fiscal (cai, punto_emision_id, rango_inicio, rango_fin, primer_numero, numero_actual, fecha_limite) SELECT 'CAI-FICTICIO', punto_emision_id, 1, 90000, 1, 0, hoy_negocio() + 60 FROM configuracion_negocio");
  const producto = async (sku, precio, impuesto) => ({
    id: (await uno('INSERT INTO productos (sku, nombre, precio_compra, precio_venta, stock, impuesto_id) VALUES ($1, $1, 10, $2, 1000000, $3) RETURNING id::int', [sku, precio, impuestos[impuesto].id])).id, precio, impuesto,
  });
  general = await producto('IMP-GEN', 100, 'gravado_isv_general');
  especial = await producto('IMP-ESP', 50, 'gravado_isv_especial');
  exento = await producto('IMP-EXE', 200, 'exento');
  const cliente = async (nombre, rtn) => (await uno("INSERT INTO clientes (nombre, tipo, rtn) VALUES ($1, 'empresa', $2) RETURNING id::int", [nombre, rtn])).id;
  clienteRtn = await cliente('Empresa con RTN', '08011999000003');
  clienteSinRtn = await cliente('Persona sin identificar', null);
});
beforeEach(() => cx.query('BEGIN'));
afterEach(() => cx.query('ROLLBACK'));
afterAll(async () => { await cx.end(); await B.cerrar(); });

describe('el catálogo de impuestos y el régimen del negocio', () => {
  // Si falla: una tasa quedaría escrita en el catálogo y no cambiaría con la ley (ADR 007).
  test('la tasa de cada impuesto sale de los parámetros vigentes', async () => {
    expect(Object.fromEntries(Object.entries(impuestos).map(([k, v]) => [k, v.tasa]))).toEqual({
      gravado_isv_general: 0.15, gravado_isv_especial: 0.18, exento: 0, exonerado: 0, alicuota_cero: 0, no_gravado: 0,
    });
    await parametro('impuestos.isv_general', 0.12);
    expect((await uno('SELECT tasa_de_impuesto($1)::float AS t', [impuestos.gravado_isv_general.id])).t).toBe(0.12);
  });

  // Si falla: un producto creado sin elegir impuesto se vendería sin ISV y nadie lo notaría.
  test('un producto nuevo toma el impuesto por defecto del negocio', async () => {
    const nuevo = async (sku) => (await uno("WITH p AS (INSERT INTO productos (sku, nombre) VALUES ($1, 'Nuevo') RETURNING impuesto_id) SELECT i.clave FROM p JOIN impuestos i ON i.id = p.impuesto_id", [sku])).clave;
    expect(await nuevo('N1')).toBe('gravado_isv_general');
    await q('UPDATE configuracion_negocio SET impuesto_defecto_id = $1', [impuestos.exento.id]);
    expect(await nuevo('N2')).toBe('exento');
  });

  // Si falla: un negocio registrado vendería sin declarar, o uno no registrado cobraría un ISV que no puede cobrar.
  test('«no gravado» es solo del negocio no registrado, y es lo único que ese negocio usa', async () => {
    const poner = 'UPDATE productos SET impuesto_id = $1 WHERE id = $2';
    await falla(poner, [impuestos.no_gravado.id, general.id], /registrado/);
    await q('UPDATE configuracion_fiscal SET activo = FALSE');
    await regimen('no_registrado');
    expect(await q('SELECT DISTINCT i.clave FROM productos p JOIN impuestos i ON i.id = p.impuesto_id')).toEqual([{ clave: 'no_gravado' }]);
    await falla(poner, [impuestos.exento.id, general.id], /no está registrado/);
    await q(confirmar);
  });

  // Si falla: el negocio podría dejar de ser contribuyente con facturas del SAR por emitir.
  test('no se deja de estar registrado con un CAI activo, ni se cambia el régimen por fuera de su operación', async () => {
    await falla("SELECT cambiar_regimen_fiscal('no_registrado', NULL, NULL, NULL)", [], /CAI activo/);
    await q('UPDATE configuracion_fiscal SET activo = FALSE');
    await q("UPDATE configuracion_negocio SET regimen_fiscal = 'no_registrado'");
    await falla(confirmar, [], /régimen fiscal/);
  });

  // Si falla: al registrarse, los productos seguirían sin ISV.
  test('al registrarse, todos los productos quedan con el impuesto elegido y el cambio queda en la auditoría', async () => {
    await q('UPDATE configuracion_fiscal SET activo = FALSE');
    await regimen('no_registrado');
    await falla("SELECT cambiar_regimen_fiscal('registrado', NULL, NULL, NULL)", [], /impuesto/);
    await falla("SELECT cambiar_regimen_fiscal('registrado', 'no_gravado', NULL, NULL)", [], /impuesto/);
    await regimen('registrado', 'gravado_isv_especial');
    expect(await q('SELECT DISTINCT i.clave FROM productos p JOIN impuestos i ON i.id = p.impuesto_id')).toEqual([{ clave: 'gravado_isv_especial' }]);
    expect((await uno('SELECT impuesto_por_defecto()::int AS id')).id).toBe(impuestos.gravado_isv_especial.id);
    expect((await uno("SELECT COUNT(*)::int AS n FROM auditoria WHERE accion = 'cambiar_regimen_fiscal'")).n).toBe(2);
    await q(confirmar);
  });
});

describe('la venta por tasa', () => {
  // Si falla: la factura no separa lo exento de lo gravado (art. 11) y el ISV cae en la cuenta equivocada.
  test('una venta mixta guarda base e ISV por línea y por tasa, y los contabiliza por cuenta', async () => {
    const id = await vender([linea(general, 2), linea(especial, 1), linea(exento, 1)]);
    expect(await ventaDe(id)).toEqual({ subtotal: 450, impuesto: 39, total: 489, precios_incluyen_isv: false });
    expect(await detalleDe(id)).toEqual([
      { clave: 'gravado_isv_general', tasa: 0.15, precio: 100, importe: 200, base: 200, impuesto: 30 },
      { clave: 'gravado_isv_especial', tasa: 0.18, precio: 50, importe: 50, base: 50, impuesto: 9 },
      { clave: 'exento', tasa: 0, precio: 200, importe: 200, base: 200, impuesto: 0 },
    ]);
    expect(await desgloseDe(id)).toEqual([
      { clave: 'gravado_isv_general', tasa: 0.15, base: 200, monto: 30 },
      { clave: 'gravado_isv_especial', tasa: 0.18, base: 50, monto: 9 },
      { clave: 'exento', tasa: 0, base: 200, monto: 0 },
    ]);
    expect(await partidaDe(id)).toEqual([
      { clave: 'isv_por_pagar', debe: 0, haber: 30 }, { clave: 'isv_por_pagar_especial', debe: 0, haber: 9 }, { clave: 'ventas', debe: 0, haber: 450 },
    ]);
  });

  // Si falla: redondear por línea cobraría hasta varios centavos de más, y el detalle no sumaría la factura.
  test('el ISV se redondea por tasa y se reparte entre las líneas sin perder un centavo', async () => {
    await q('UPDATE productos SET precio_venta = 0.10 WHERE id = $1', [general.id]);
    const barato = { ...general, precio: 0.10 };
    // Tres líneas del mismo producto: 0.30 al 15 % = 0.045, que redondea a 0.05 (por línea serían 0.02 x 3 = 0.06)
    const id = await vender([linea(barato), linea(barato), linea(barato)]);
    expect((await ventaDe(id)).impuesto).toBe(0.05);
    expect((await detalleDe(id)).map((d) => d.impuesto)).toEqual([0.02, 0.02, 0.01]);
  });

  // Si falla: se cobraría un total distinto al que dicen los productos.
  test('la base recalcula: un total que no corresponde se rechaza y no queda nada', async () => {
    const antes = (await uno('SELECT stock::float FROM productos WHERE id = $1', [general.id])).stock;
    await falla(VENTA, parametrosDeVenta([linea(general)], { totales: { subtotal: 100, impuesto: 14.99, total: 114.99 } }), /115\.00/);
    await falla(VENTA, parametrosDeVenta([linea(general)], { totales: { subtotal: 90, impuesto: 13.5, total: 103.5 } }), /115\.00/);
    expect((await uno('SELECT stock::float FROM productos WHERE id = $1', [general.id])).stock).toBe(antes);
  });

  // Si falla: subir una tasa cambiaría las facturas ya emitidas y lo ya declarado.
  test('cambiar la tasa o el impuesto del producto no toca lo emitido; la venta siguiente usa lo nuevo', async () => {
    const vieja = await vender([linea(general)]);
    const antes = [await ventaDe(vieja), await detalleDe(vieja), await desgloseDe(vieja), await partidaDe(vieja)];
    await parametro('impuestos.isv_general', 0.16);
    const nueva = await vender([{ ...linea(general), tasa: 0.16 }]);
    expect((await detalleDe(nueva))[0]).toMatchObject({ tasa: 0.16, impuesto: 16 });
    await q('UPDATE productos SET impuesto_id = $1 WHERE id = $2', [impuestos.exento.id, general.id]);
    expect([await ventaDe(vieja), await detalleDe(vieja), await desgloseDe(vieja), await partidaDe(vieja)]).toEqual(antes);
  });

  // Si falla: alguien podría dejar una factura cuyo desglose no suma lo que se cobró.
  test('al confirmar, el detalle, el desglose y la venta tienen que coincidir', async () => {
    const id = await vender([linea(general)]);
    await q(confirmar);
    await falla('UPDATE venta_impuestos SET monto = 14 WHERE venta_id = $1', [id], /desglose/);
    await falla('UPDATE ventas SET impuesto = 14, total = 114 WHERE id = $1', [id], /desglose/);
    await falla('DELETE FROM venta_impuestos WHERE venta_id = $1', [id], /desglose/);
    await falla('UPDATE detalle_venta SET impuesto = 14 WHERE venta_id = $1', [id], /desglose/);
  });

  // Si falla: anular una factura mixta dejaría ISV de una tasa sin revertir.
  test('anular revierte cada cuenta de ISV', async () => {
    const id = await vender([linea(general), linea(especial)]);
    await q("SELECT anular_venta($1, NULL, 'Prueba de anulación')", [id]);
    const saldos = await q(
      `SELECT c.clave, SUM(l.debe - l.haber)::float AS saldo FROM partidas p JOIN partida_lineas l ON l.partida_id = p.id JOIN plan_cuentas c ON c.id = l.cuenta_id
        WHERE (p.origen_tipo = 'venta' AND p.origen_id = $1) OR p.reversa_de IN (SELECT id FROM partidas WHERE origen_tipo = 'venta' AND origen_id = $1) GROUP BY 1`, [id]);
    expect(saldos.length).toBeGreaterThanOrEqual(4);
    expect(saldos.every((s) => s.saldo === 0)).toBe(true);
  });
});

describe('precios con el ISV incluido', () => {
  // Si falla: el cliente paga más de lo que dice la etiqueta, o el margen de las estadísticas sale inflado.
  test('el ISV se separa del precio, la venta recuerda el modo y las estadísticas usan la base', async () => {
    await q('UPDATE productos SET precio_venta = 115 WHERE id = $1', [general.id]);
    const conIsv = { ...general, precio: 115 };
    await parametro('ventas.precios_incluyen_isv', true);
    const id = await vender([linea(conIsv), linea(exento)], { incluido: true });
    expect(await ventaDe(id)).toEqual({ subtotal: 300, impuesto: 15, total: 315, precios_incluyen_isv: true });
    expect((await detalleDe(id))[0]).toMatchObject({ precio: 115, importe: 115, base: 100, impuesto: 15 });
    const e = await uno('SELECT SUM(neto)::float AS neto, SUM(bruto)::float AS bruto FROM estadisticas_lineas(hoy_negocio(), hoy_negocio()) WHERE venta_id = $1', [id]);
    expect(e).toEqual({ neto: 300, bruto: 315 });
  });
});

describe('facturación dual: la interna con o sin ISV', () => {
  // Si falla: el negocio que eligió no cobrar ISV en sus internas lo cobraría, o la fiscal saldría sin él.
  test('con «no incluir», la interna no cobra ISV y la fiscal sí', async () => {
    await q("UPDATE configuracion_negocio SET isv_en_facturas_internas = 'no_incluir'");
    const interna = await vender([linea(general)], { tipo: 'interno', cobrarISV: false });
    expect(await ventaDe(interna)).toMatchObject({ subtotal: 100, impuesto: 0, total: 100 });
    // conserva el impuesto del producto con tasa 0: así el reporte puede decir cuánto se cobró sin ISV
    expect(await detalleDe(interna)).toEqual([{ clave: 'gravado_isv_general', tasa: 0, precio: 100, importe: 100, base: 100, impuesto: 0 }]);
    expect((await ventaDe(await vender([linea(general)]))).impuesto).toBe(15);
  });

  test('con «incluir» (de fábrica), la interna cobra el ISV igual que la fiscal', async () => {
    expect((await ventaDe(await vender([linea(general)], { tipo: 'interno' }))).impuesto).toBe(15);
  });

  // Si falla: con precios que ya incluyen ISV, la interna sin ISV se quedaría con el ISV del cliente.
  test('si los precios incluyen ISV, la interna sin ISV cobra el precio sin él', async () => {
    await q('UPDATE productos SET precio_venta = 99.99 WHERE id = $1', [general.id]);
    await q("UPDATE configuracion_negocio SET isv_en_facturas_internas = 'no_incluir'");
    await parametro('ventas.precios_incluyen_isv', true);
    const id = await vender([linea({ ...general, precio: 99.99 }, 3)], { tipo: 'interno', cobrarISV: false, incluido: true });
    expect(await detalleDe(id)).toEqual([{ clave: 'gravado_isv_general', tasa: 0, precio: 86.95, importe: 260.85, base: 260.85, impuesto: 0 }]);
  });
});

describe('comprador exonerado y consumidor final (art. 11)', () => {
  // Si falla: una venta exonerada cobraría ISV, o saldría sin los datos que la justifican ante el SAR.
  test('la venta exonerada no cobra ISV y su factura guarda los datos de la exoneración', async () => {
    const id = await vender([linea(general), linea(exento)], { clienteId: clienteRtn, exoneracion: EXONERACION });
    expect(await desgloseDe(id)).toEqual([{ clave: 'exento', tasa: 0, base: 200, monto: 0 }, { clave: 'exonerado', tasa: 0, base: 100, monto: 0 }]);
    expect((await uno('SELECT exoneracion FROM documentos_fiscales WHERE venta_id = $1', [id])).exoneracion).toEqual(EXONERACION);
  });

  test('exige factura fiscal, un cliente con RTN y al menos uno de los tres datos', async () => {
    const con = (o) => parametrosDeVenta([linea(general)], { clienteId: clienteRtn, exoneracion: EXONERACION, ...o });
    await falla(VENTA, con({ tipo: 'interno' }), /factura fiscal/);
    await falla(VENTA, con({ clienteId: clienteSinRtn }), /RTN/);
    await falla(VENTA, con({ exoneracion: { orden_compra: '  ' } }), /orden de compra exenta/);
  });

  // Si falla: un producto marcado como exonerado se facturaría sin justificar por qué no lleva ISV.
  test('un producto exonerado en una factura fiscal también pide los datos', async () => {
    await q('UPDATE productos SET impuesto_id = $1 WHERE id = $2', [impuestos.exonerado.id, general.id]);
    const l = [{ ...linea(general), tasa: 0, impuestoId: impuestos.exonerado.id }];
    await falla(VENTA, parametrosDeVenta(l, { clienteId: clienteRtn }), /exonerado/);
    await vender(l, { tipo: 'interno' });
  });

  // Si falla: saldría una factura de más de L 10 000 sin decir a quién, que el art. 11 no permite.
  test('más de L 10 000 a consumidor final exige identificar al cliente, solo en la factura fiscal', async () => {
    await q('UPDATE productos SET precio_venta = 10000 WHERE id = $1', [exento.id]);
    const justo = [linea({ ...exento, precio: 10000 })];
    await vender(justo);                                                         // L 10 000 exactos: todavía no
    await q('UPDATE productos SET precio_venta = 10000.01 WHERE id = $1', [exento.id]);
    const pasado = [linea({ ...exento, precio: 10000.01 })];
    await falla(VENTA, parametrosDeVenta(pasado), /10,000\.00/);
    await falla(VENTA, parametrosDeVenta(pasado, { clienteId: clienteSinRtn }), /10,000\.00/);
    await vender(pasado, { clienteId: clienteRtn });
    await vender(pasado, { tipo: 'interno' });
  });
});

describe('la fórmula de JavaScript y la de la base', () => {
  // Si falla: la caja mostraría un total y la base cobraría otro, así que la venta se rechazaría.
  test('coinciden al centavo en ventas al azar, con los cuatro modos de precio', async () => {
    let semilla = 20261230;                                                      // al azar, pero siempre igual
    const azar = (n) => { semilla = (semilla * 1103515245 + 12345) % 2147483648; return semilla % n; };
    const productos = [general, especial, exento];
    for (const incluido of [false, true]) {
      if (incluido) await parametro('ventas.precios_incluyen_isv', true);
      for (const cobrarISV of [true, false]) {
        await q('UPDATE configuracion_negocio SET isv_en_facturas_internas = $1', [cobrarISV ? 'incluir' : 'no_incluir']);
        for (let i = 0; i < 40; i++) {
          for (const p of productos) { p.azar = (1 + azar(99999)) / 100; await q('UPDATE productos SET precio_venta = $1 WHERE id = $2', [p.azar, p.id]); }
          const lineas = Array.from({ length: 1 + azar(6) }, () => { const p = productos[azar(3)]; return linea({ ...p, precio: p.azar }, (1 + azar(900)) / 100); });
          const esperado = calcularTotales(lineas, { incluido, cobrarISV });
          const id = await vender(lineas, { tipo: 'interno', incluido, cobrarISV });      // si no coincide, la base rechaza
          expect(await q('SELECT impuesto_id::int AS "impuestoId", tasa::float, base::float, monto::float FROM venta_impuestos WHERE venta_id = $1 ORDER BY 1', [id]))
            .toEqual([...esperado.impuestos].sort((a, b) => a.impuestoId - b.impuestoId));
        }
      }
    }
    await q(confirmar);
  });
});

describe('el código publicado, durante un despliegue', () => {
  // Si falla: entre migrar la base y publicar el código, la caja se quedaría sin vender.
  test('una venta sin opciones reparte el ISV que recibe', async () => {
    const items = JSON.stringify([{ producto_id: general.id, cantidad: 1 }, { producto_id: exento.id, cantidad: 1 }]);
    const sql = "SELECT crear_venta(NULL, NULL, $1::jsonb, $2, $3, $4, NULL, 'C') AS r";
    const { r } = await uno(sql, [items, 300, 45, 345]);
    expect(await desgloseDe(r.venta_id)).toEqual([{ clave: 'gravado_isv_general', tasa: 0.15, base: 300, monto: 45 }]);
    const sin = await uno(sql, [items, 300, 0, 300]);
    expect((await detalleDe(sin.r.venta_id)).map((d) => [d.clave, d.tasa])).toEqual([['gravado_isv_general', 0], ['exento', 0]]);
    await q(confirmar);
  });
});

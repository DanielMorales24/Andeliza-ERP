// Compras con su ISV y anulación de compras (Fase B1). Lo que se protege: que el ISV del proveedor vaya a crédito
// fiscal solo cuando la ley lo permite, que el inventario valga lo que de verdad costó, y que anular una compra
// deje las existencias, los costos y los libros como si no hubiera existido. Cada prueba dice qué se rompe si falla.
const { Client } = require('pg');
const B = require('../soporte/base');
const H = require('../soporte/http');

const CAI = 'ABCDEF-123456-ABCDEF-123456-ABCDEF-12';
let admin; let vendedor; let usuario;
let camiseta; let gorra; let medias; let proveedor; let otro;
let doc = 0;
const imp = {};
const numero = () => `000-001-01-${String(++doc).padStart(8, '0')}`;

const linea = (producto_id, cantidad, precio_unitario, impuesto = 'gravado_isv_general') => ({ producto_id, cantidad, precio_unitario, impuesto_id: imp[impuesto] });
const registrar = async (items, { opciones = {}, estado = 'P', prov = proveedor } = {}, cx = null) => {
  const sql = "SELECT registrar_compra($1, $2::jsonb, hoy_negocio(), NULL, $3, $4, NULL, $5, $6::jsonb) AS r";
  const p = [prov, JSON.stringify(items), estado, estado === 'C' ? 'caja' : null, usuario, opciones === null ? null : JSON.stringify(opciones)];
  return cx ? (await cx.query(sql, p)).rows[0].r : B.valor(sql, p);
};
const fiscal = (extra = {}) => ({ numero_documento: numero(), cai: CAI, ...extra });
const anular = (id, motivo = 'Se registró dos veces') => B.valor('SELECT anular_compra($1, $2, $3, NULL)', [id, usuario, motivo]);
const producto = async (id) => (await B.consulta('SELECT stock::float, precio_compra::float AS costo FROM productos WHERE id = $1', [id]))[0];
const fijar = (id, stock, costo) => B.consulta('UPDATE productos SET stock = $2, precio_compra = $3 WHERE id = $1', [id, stock, costo]);
const saldo = async (clave) => Number(await B.valor('SELECT saldo_cuenta($1)', [clave]));
const asiento = async (partidaId) => Object.fromEntries((await B.consulta(
  'SELECT c.clave, SUM(l.debe - l.haber)::float AS neto FROM partida_lineas l JOIN plan_cuentas c ON c.id = l.cuenta_id WHERE l.partida_id = $1 GROUP BY 1', [partidaId])).map((x) => [x.clave, x.neto]));
const compra = async (id) => (await B.consulta('SELECT subtotal::float, impuesto::float, total::float, acredita_isv, anulada, estado_pago FROM compras WHERE id = $1', [id]))[0];

beforeAll(async () => {
  await B.prepararBase();
  [admin, vendedor] = [await H.entrar('admin'), await H.entrar('vendedor')];
  usuario = await B.idUsuario('admin');
  [camiseta, gorra, medias] = [await B.idProducto('PRU-CAM'), await B.idProducto('PRU-GOR'), await B.idProducto('PRU-MED')];
  (await B.consulta('SELECT clave, id::int FROM impuestos')).forEach((i) => { imp[i.clave] = i.id; });
  [proveedor, otro] = (await B.consulta("INSERT INTO proveedores (nombre) VALUES ('Proveedor Uno'), ('Proveedor Dos') RETURNING id")).map((x) => Number(x.id));
});
beforeEach(async () => { await fijar(camiseta, 10, 100); await fijar(gorra, 10, 60); await fijar(medias, 0, 20); });
afterAll(async () => { await B.cerrar(); await H.cerrarApp(); });

describe('el ISV de una compra', () => {
  // Si falla: el negocio pierde el crédito fiscal o infla el costo de su inventario con un impuesto que recupera.
  test('con número y CAI del proveedor, la base va al inventario y el ISV al crédito fiscal', async () => {
    const r = await registrar([linea(camiseta, 10, 200)], { opciones: fiscal() });
    expect(await compra(r.compra_id)).toMatchObject({ subtotal: 2000, impuesto: 300, total: 2300, acredita_isv: true });
    expect(await asiento(r.partida_id)).toEqual({ inventario: 2000, isv_credito: 300, cxp: -2300 });
    expect(await producto(camiseta)).toEqual({ stock: 20, costo: 150 });
  });

  // Si falla: se declararía un crédito fiscal que el SAR rechaza.
  test('sin CAI del proveedor, el ISV es parte del costo', async () => {
    const r = await registrar([linea(camiseta, 10, 200)], { opciones: { numero_documento: 'Recibo 15' }, estado: 'C' });
    expect(await compra(r.compra_id)).toMatchObject({ subtotal: 2000, impuesto: 300, total: 2300, acredita_isv: false });
    expect(await asiento(r.partida_id)).toEqual({ inventario: 2300, caja: -2300 });
    expect(await producto(camiseta)).toEqual({ stock: 20, costo: 165 });      // (10 × 100 + 2300) / 20
  });

  // Si falla: un negocio que no es contribuyente tendría crédito fiscal.
  test('un negocio no registrado nunca acredita ISV, aunque la factura traiga CAI', async () => {
    await B.consulta("SELECT cambiar_regimen_fiscal('no_registrado', NULL, $1, NULL)", [usuario]);
    const r = await registrar([linea(camiseta, 10, 200)], { opciones: fiscal() });
    await B.consulta("SELECT cambiar_regimen_fiscal('registrado', 'gravado_isv_general', $1, NULL)", [usuario]);
    expect(await asiento(r.partida_id)).toEqual({ inventario: 2300, cxp: -2300 });
    expect((await compra(r.compra_id)).acredita_isv).toBe(false);
  });

  // Si falla: durante un despliegue, el código publicado no podría registrar compras o cambiaría lo que registra.
  test('la llamada del código anterior registra lo mismo que antes: sin ISV y al costo escrito', async () => {
    const r = await registrar([{ producto_id: camiseta, cantidad: 10, precio_unitario: 200 }], { opciones: null });
    expect(await compra(r.compra_id)).toMatchObject({ subtotal: 2000, impuesto: 0, total: 2000, acredita_isv: false });
    expect(await asiento(r.partida_id)).toEqual({ inventario: 2000, cxp: -2000 });
    expect(await producto(camiseta)).toEqual({ stock: 20, costo: 150 });
  });

  // Si falla: la compra no calzaría con la factura del proveedor, que redondea a su manera.
  test('separa las tasas, redondea una vez por tasa y admite ajustar centavos hasta la tolerancia', async () => {
    const items = [linea(camiseta, 3, 0.33), linea(gorra, 10, 1.5), linea(medias, 1, 10, 'exento'), linea(medias, 1, 100, 'gravado_isv_especial')];
    const r = await registrar(items, { opciones: fiscal() });
    expect(await compra(r.compra_id)).toMatchObject({ subtotal: 125.99, impuesto: 20.4, total: 146.39 });   // 15 % de 15.99 y 18 % de 100
    const isv = await B.consulta('SELECT impuesto_id::int, SUM(d.impuesto)::float AS isv, SUM(base)::float AS base FROM detalle_compra d JOIN impuestos i ON i.id = impuesto_id WHERE compra_id = $1 GROUP BY 1, i.orden ORDER BY i.orden', [r.compra_id]);
    expect(isv).toEqual([{ impuesto_id: imp.gravado_isv_general, isv: 2.4, base: 15.99 }, { impuesto_id: imp.gravado_isv_especial, isv: 18, base: 100 }, { impuesto_id: imp.exento, isv: 0, base: 10 }]);

    const conAjuste = (monto) => registrar([linea(camiseta, 1, 100)], { opciones: fiscal({ impuestos: [{ impuesto_id: imp.gravado_isv_general, monto }] }) });
    expect((await conAjuste(15.99)).total).toBe(115.99);
    await expect(conAjuste(16.01)).rejects.toThrow(/L 15\.00.*L 1\.00/);
    await expect(conAjuste(-1)).rejects.toThrow();
  });

  // Si falla: la persona registraría un total distinto al que vio en la pantalla.
  test('si el total que se vio no es el que resulta, no registra nada', async () => {
    await expect(registrar([linea(camiseta, 1, 100)], { opciones: fiscal({ total: 100 }) })).rejects.toThrow(/L 115\.00/);
    expect((await producto(camiseta)).stock).toBe(10);
  });
});

describe('la factura del proveedor', () => {
  // Si falla: la misma factura se registraría dos veces y el crédito fiscal se declararía doble.
  test('una factura no se registra dos veces; anulada, se puede registrar bien', async () => {
    const opciones = fiscal();
    const r = await registrar([linea(camiseta, 1, 100)], { opciones });
    await expect(registrar([linea(camiseta, 1, 100)], { opciones })).rejects.toThrow(new RegExp(`compra #${r.compra_id}`));
    await registrar([linea(camiseta, 1, 100)], { opciones, prov: otro });          // el mismo número, de otro proveedor
    await anular(r.compra_id);
    await registrar([linea(camiseta, 1, 100)], { opciones });
  });

  // Si falla: habría crédito fiscal sin los datos que lo sustentan.
  test('el CAI necesita el número de 16 dígitos, y la factura, un proveedor', async () => {
    const con = (opciones, extra) => registrar([linea(camiseta, 1, 100)], { opciones, ...extra });
    await expect(con({ cai: CAI })).rejects.toThrow(/número/);
    await expect(con({ cai: CAI, numero_documento: '123' })).rejects.toThrow(/16 dígitos/);
    await expect(con({ cai: 'no es un CAI', numero_documento: numero() })).rejects.toThrow(/CAI/);
    await expect(con(fiscal(), { prov: null })).rejects.toThrow(/proveedor/);
    await expect(con(fiscal({ fecha_documento: '2099-01-01' }))).rejects.toThrow(/fecha/);
  });
});

describe('anular una compra', () => {
  // Si falla: las existencias, el costo o los libros no volverían a donde estaban.
  test('devuelve existencias, costo, deuda y crédito fiscal con una contrapartida, y queda en la auditoría', async () => {
    const antes = { inv: await saldo('inventario'), isv: await saldo('isv_credito'), cxp: await saldo('cxp'), p: await producto(camiseta) };
    const r = await registrar([linea(camiseta, 5, 200), linea(camiseta, 5, 300), linea(gorra, 1, 60)], { opciones: fiscal() });
    const a = await anular(r.compra_id);
    expect({ inv: await saldo('inventario'), isv: await saldo('isv_credito'), cxp: await saldo('cxp'), p: await producto(camiseta) }).toEqual(antes);
    expect(await asiento(a.partida_anulacion_id)).toEqual({ inventario: -2560, isv_credito: -384, cxp: 2944 });
    expect(await compra(r.compra_id)).toMatchObject({ anulada: true });
    expect(await B.valor("SELECT detalles->>'motivo' FROM auditoria WHERE accion = 'anular_compra' AND entidad_id = $1", [r.compra_id])).toMatch(/Se registró dos veces/);
    await expect(anular(r.compra_id)).rejects.toThrow(/ya está anulada/);
    expect(await B.valor("SELECT COUNT(*)::int FROM v_cxp WHERE origen = 'compra' AND doc_id = $1", [r.compra_id])).toBe(0);
    await expect(B.valor('SELECT registrar_pago_proveedor($1, NULL, 10, NULL, $2, NULL, $3)', [r.compra_id, 'caja', usuario])).rejects.toThrow(/anulada/);
  });

  // Si falla: el proveedor quedaría pagado por una compra que no existe.
  test('con pagos vigentes no se anula: primero se anula el pago', async () => {
    const r = await registrar([linea(camiseta, 1, 100)], { opciones: fiscal() });
    const p = await B.valor('SELECT registrar_pago_proveedor($1, NULL, 115, NULL, $2, NULL, $3)', [r.compra_id, 'caja', usuario]);
    await expect(anular(r.compra_id)).rejects.toThrow(/pagos/);
    await B.consulta('SELECT anular_pago_proveedor($1, $2, NULL)', [p.pago_id, usuario]);
    await anular(r.compra_id);
  });

  // Si falla: se devolverían al proveedor unidades que ya se vendieron, o el inventario valdría menos que cero.
  test('no se anula si ya no están las unidades o si su costo ya salió con lo vendido', async () => {
    const r = await registrar([linea(camiseta, 5, 200)], { opciones: fiscal() });
    await B.consulta('UPDATE productos SET stock = 4 WHERE id = $1', [camiseta]);
    await expect(anular(r.compra_id)).rejects.toThrow(/quedan 4/);
    // 10 a 100 + 5 a 1000 = 400 de promedio; con 6 vendidas quedan 9 que valen 3600 y se quitarían 5000
    await fijar(camiseta, 10, 100);
    const cara = await registrar([linea(camiseta, 5, 1000)], { opciones: fiscal() });
    await B.consulta('UPDATE productos SET stock = 9 WHERE id = $1', [camiseta]);
    await expect(anular(cara.compra_id)).rejects.toThrow(/costo/);
    expect((await compra(cara.compra_id)).anulada).toBe(false);
  });

  // Si falla: por un centavo de redondeo del costo promedio no se podría anular una compra normal.
  test('los centavos de redondeo del costo promedio no impiden anular', async () => {
    await fijar(medias, 3, 10);
    const r = await registrar([linea(medias, 1, 10.01, 'exento')], { opciones: fiscal() });
    await B.consulta('UPDATE productos SET stock = 1 WHERE id = $1', [medias]);
    await anular(r.compra_id);
    expect((await producto(medias)).stock).toBe(0);
  });

  test('pide un motivo', async () => {
    const r = await registrar([linea(camiseta, 1, 100)], { opciones: fiscal() });
    await expect(anular(r.compra_id, 'no')).rejects.toThrow(/motivo/);
  });
});

// Si falla: dos personas registrando compras con los mismos productos se bloquearían entre sí y una perdería la suya.
test('compras simultáneas con los mismos productos en distinto orden: ninguna se pierde', async () => {
  const cajas = await Promise.all(Array.from({ length: 6 }, async () => { const c = new Client({ connectionString: process.env.DATABASE_URL }); await c.connect(); return c; }));
  try {
    await Promise.all(cajas.flatMap((c, i) => [0, 1, 2, 3].map(() => {
      const items = [linea(camiseta, 1, 100), linea(gorra, 1, 60)];
      return registrar(i % 2 ? items : items.reverse(), { opciones: fiscal() }, c);
    })));
  } finally { await Promise.all(cajas.map((c) => c.end())); }
  expect([(await producto(camiseta)).stock, (await producto(gorra)).stock]).toEqual([34, 34]);
});

describe('en la pantalla de Movimientos', () => {
  const cuerpo = (extra = {}) => ({ proveedor_id: proveedor, estado: 'P', items: [{ producto_id: camiseta, cantidad: 2, precio_unitario: 100, impuesto_id: imp.gravado_isv_general }], numero_documento: numero(), cai: CAI.toLowerCase(), total: 230, ...extra });

  // Si falla: la compra se guardaría sin la factura del proveedor y sin su ISV.
  test('registra la factura del proveedor con su ISV, la busca por número y la anula', async () => {
    const c = cuerpo();
    const r = await H.json.post(admin, '/finanzas/compras', c);
    expect(r.status).toBe(201);
    const fila = async (q) => (await H.json.get(admin, `/finanzas/movimientos/datos?tipo=compras&${q}`)).body.filas.find((x) => x.id === r.body.compra_id);
    expect(await fila(`q=${c.numero_documento}`)).toMatchObject({ documento: c.numero_documento, impuesto: 30, monto: 230, anulado: false });
    expect((await H.json.post(admin, '/finanzas/compras', { ...c, total: 200 })).status).toBe(422);

    expect((await H.json.post(vendedor, `/finanzas/compras/${r.body.compra_id}/anular`, { motivo: 'Prueba de permiso' })).status).toBe(403);
    expect((await H.json.post(admin, `/finanzas/compras/${r.body.compra_id}/anular`, { motivo: 'Error de captura' })).status).toBe(200);
    expect(await fila('estado=anulado')).toMatchObject({ anulado: true });
    expect(await fila('estado=P')).toBeUndefined();
  });

  // Si falla: el formulario no sabría qué ISV proponer.
  test('la página trae las reglas del ISV y el impuesto de cada producto', async () => {
    const d = JSON.parse(/id="datos-pagina">([\s\S]*?)<\/script>/.exec((await admin.get('/finanzas/movimientos')).text)[1]);
    expect(d.isv).toMatchObject({ regimen: 'registrado' });
    expect(d.catalogos.productos.find((p) => p.id === camiseta).impuesto_id).toBe(imp.gravado_isv_general);
  });
});

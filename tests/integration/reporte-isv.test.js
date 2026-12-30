// El reporte mensual de ISV (Fase B1): lo que el negocio cobró, lo que puede descontar y lo que debe al SAR.
// Lo que se protege: que cada documento cuente en su mes, que un mes ya declarado no cambie y que el reporte
// cuadre con el libro. Cada prueba dice qué se rompe si falla.
const B = require('../soporte/base');
const H = require('../soporte/http');
const { textoDe } = require('../soporte/pdf');
const Isv = require('../../models/reporteIsv');

let admin; let vendedor; let usuario; let contador;
let camiseta; let gorra; let bebida; let proveedor;
const imp = {};
let doc = 0;
const CAI = 'ABCDEF-123456-ABCDEF-123456-ABCDEF-12';

// Un mes sin nada, en el pasado, para cada prueba: así ninguna depende de lo que hizo otra
let turno = 0;
const mesNuevo = async () => B.valor("SELECT to_char(date_trunc('month', hoy_negocio()) - make_interval(months => $1), 'YYYY-MM')", [++turno * 2]);
const siguiente = (mes) => B.valor("SELECT to_char(($1 || '-01')::date + interval '1 month', 'YYYY-MM')", [mes]);

// Mueve un documento y su asiento a una fecha, por fuera de las reglas (en el sistema real no se puede)
const mover = async (tabla, id, fecha, hora = '12:00') => {
  const columna = tabla === 'ventas' ? "creado_en = ($2 || ' ' || $3)::timestamp AT TIME ZONE 'America/Tegucigalpa'" : 'fecha = $2::date + ($3::time - $3::time)';
  await B.consulta('SET session_replication_role = replica');
  await B.consulta(`UPDATE ${tabla} SET ${columna} WHERE id = $1`, [id, fecha, hora]);
  await B.consulta("UPDATE partidas SET fecha = $2::date WHERE origen_tipo = $3 AND origen_id = $1", [id, fecha, tabla === 'ventas' ? 'venta' : 'compra']);
  await B.consulta('SET session_replication_role = origin');
};
const moverAnulacion = async (tabla, id, fecha) => {
  await B.consulta('SET session_replication_role = replica');
  await B.consulta(`UPDATE ${tabla} SET anulada_en = ($2 || ' 12:00')::timestamp AT TIME ZONE 'America/Tegucigalpa' WHERE id = $1`, [id, fecha]);
  await B.consulta(`UPDATE partidas r SET fecha = $2::date FROM partidas p WHERE r.reversa_de = p.id AND p.origen_tipo = $3 AND p.origen_id = $1`, [id, fecha, tabla === 'ventas' ? 'venta' : 'compra']);
  await B.consulta('SET session_replication_role = origin');
};
const vender = async (fecha, items, extra = {}, hora) => {
  const r = await H.json.post(vendedor, '/pos/cobrar', { items: items.map(([producto_id, cantidad]) => ({ producto_id, cantidad })), pendiente: false, metodo_pago: 'efectivo', clave: H.claveCobro(), ...extra });
  expect(r.status).toBe(201);
  await mover('ventas', r.body.venta.id, fecha, hora);
  return r.body.venta.id;
};
const comprar = async (fecha, precio, cai = CAI) => {
  const r = await B.valor("SELECT registrar_compra($1, $2::jsonb, hoy_negocio(), NULL, 'P', NULL, NULL, $3, $4::jsonb)", [proveedor,
    JSON.stringify([{ producto_id: camiseta, cantidad: 1, precio_unitario: precio, impuesto_id: imp.gravado_isv_general }]), usuario,
    JSON.stringify({ cai, numero_documento: `000-001-01-${String(++doc).padStart(8, '0')}` })]);
  await mover('compras', r.compra_id, fecha);
  return r.compra_id;
};
const filas = (lista) => Object.fromEntries(lista.map((x) => [x.clave, [x.base, x.isv]]));
const descuadre = (r) => r.cuadre.map((c) => c.diferencia).filter((d) => d !== 0);

beforeAll(async () => {
  await B.prepararBase();
  [admin, vendedor, contador] = [await H.entrar('admin'), await H.entrar('vendedor'), await H.entrar('contador')];
  usuario = await B.idUsuario('admin');
  [camiseta, gorra, bebida] = [await B.idProducto('PRU-CAM'), await B.idProducto('PRU-GOR'), await B.idProducto('PRU-MED')];
  (await B.consulta('SELECT clave, id::int FROM impuestos')).forEach((i) => { imp[i.clave] = i.id; });
  await B.consulta('UPDATE productos SET stock = 1000');
  await B.consulta('UPDATE productos SET impuesto_id = CASE sku WHEN $1 THEN $2::bigint ELSE $3::bigint END WHERE sku IN ($1, $4)', ['PRU-GOR', imp.exento, imp.gravado_isv_especial, 'PRU-MED']);
  proveedor = Number(await B.valor("INSERT INTO proveedores (nombre, rtn) VALUES ('Proveedor Fiscal', '08011999000005') RETURNING id"));
  await B.consulta('UPDATE configuracion_negocio SET contabilidad_inicio = hoy_negocio() - 1500');
});
afterAll(async () => { await B.cerrar(); await H.cerrarApp(); });

// Si falla: el negocio declararía una base o un ISV que no es el que cobró.
test('separa ventas y compras por tasa, calcula lo que se debe y cuadra con el libro', async () => {
  const mes = await mesNuevo();
  await vender(`${mes}-01`, [[camiseta, 1], [gorra, 2], [bebida, 4]]);        // 200 al 15 %, 200 exento, 200 al 18 %
  await vender(`${mes}-15`, [[camiseta, 1]]);
  await comprar(`${mes}-10`, 100);
  const r = await Isv.reporte(mes);
  expect(filas(r.ventas)).toEqual({ gravado_isv_general: [400, 60], gravado_isv_especial: [200, 36], exento: [200, 0] });
  expect(filas(r.compras)).toEqual({ gravado_isv_general: [100, 15] });
  expect(r.totales).toEqual({ ventas: 96, compras: 15, neto: 81 });
  expect(r.cuadre.map((c) => [c.codigo, c.documentos, c.asientos, c.diferencia])).toEqual([['1401', 15, 15, 0], ['2201', 60, 60, 0], ['2202', 36, 36, 0]]);
});

// Si falla: la última venta del día 31 aparecería en la declaración del mes siguiente.
test('una venta a las 23:30 del último día cuenta en ese mes, no en el siguiente', async () => {
  const mes = await mesNuevo();
  const ultimo = await B.valor("SELECT to_char(($1 || '-01')::date + interval '1 month' - interval '1 day', 'YYYY-MM-DD')", [mes]);
  await vender(ultimo, [[camiseta, 1]], {}, '23:30');
  expect((await Isv.reporte(mes)).totales.ventas).toBe(30);
  expect((await Isv.reporte(await siguiente(mes))).totales.ventas).toBe(0);
});

// Si falla: un mes ya declarado cambiaría por una anulación posterior.
test('una anulación resta en el mes en que se anula y no toca el mes de la venta o la compra', async () => {
  const mes = await mesNuevo(); const otro = await siguiente(mes);
  const v = await vender(`${mes}-20`, [[camiseta, 1]]);
  const c = await comprar(`${mes}-20`, 100);
  await H.json.post(admin, `/facturas/${v}/anular`, { motivo: 'Devolución del cliente' });
  await B.consulta('SELECT anular_compra($1, $2, $3)', [c, usuario, 'Devolución al proveedor']);
  await moverAnulacion('ventas', v, `${otro}-05`);
  await moverAnulacion('compras', c, `${otro}-05`);
  const [r1, r2] = [await Isv.reporte(mes), await Isv.reporte(otro)];
  expect(r1.totales).toEqual({ ventas: 30, compras: 15, neto: 15 });
  expect(r2.totales).toEqual({ ventas: -30, compras: -15, neto: -15 });
  expect([...descuadre(r1), ...descuadre(r2)]).toEqual([]);
});

// Si falla: subir la tasa cambiaría lo declarado en los meses anteriores.
test('cambiar la tasa no cambia el reporte de lo ya vendido', async () => {
  const mes = await mesNuevo();
  await vender(`${mes}-10`, [[camiseta, 1]]);
  const antes = await Isv.reporte(mes);
  const p = await B.valor("SELECT registrar_parametro('impuestos.isv_general', '0.16', hoy_negocio(), 'Fuente de prueba', NULL, $1)", [usuario]);
  const despues = await Isv.reporte(mes);
  await B.consulta('SELECT anular_parametro($1, $2, $3)', [p, 'Fin de la prueba', usuario]);
  expect(antes.totales.ventas).toBe(30);
  expect(despues).toEqual(antes);
});

// Si falla: el contador no sabría que hay ventas gravables sin ISV, o se declararían como si lo hubieran cobrado.
test('las internas cobradas sin ISV no suman y se informan aparte; las que lo cobraron sí suman', async () => {
  const mes = await mesNuevo();
  await vender(`${mes}-02`, [[camiseta, 1]]);                                  // interna con ISV
  await B.consulta("UPDATE configuracion_negocio SET isv_en_facturas_internas = 'no_incluir'");
  await vender(`${mes}-03`, [[camiseta, 1], [gorra, 1]]);
  await vender(`${mes}-04`, [[gorra, 1]]);                                     // solo exento: es una venta exenta normal
  await B.consulta("UPDATE configuracion_negocio SET isv_en_facturas_internas = 'incluir'");
  const r = await Isv.reporte(mes);
  expect(filas(r.ventas)).toEqual({ gravado_isv_general: [200, 30], exento: [100, 0] });
  expect(r.internasSinISV).toEqual({ cantidad: 1, total: 300 });
  expect(descuadre(r)).toEqual([]);
});

// Si falla: se descontaría un ISV que el SAR no reconoce.
test('una compra sin CAI no da crédito fiscal', async () => {
  const mes = await mesNuevo();
  await comprar(`${mes}-10`, 100, null);
  expect((await Isv.reporte(mes)).totales).toEqual({ ventas: 0, compras: 0, neto: 0 });
});

// Si falla: pagar el ISV al SAR haría parecer que el reporte no cuadra.
test('el pago al SAR se ve como otro movimiento de la cuenta, no como un descuadre', async () => {
  const mes = await mesNuevo();
  await vender(`${mes}-02`, [[camiseta, 1]]);
  const p = await B.valor(`SELECT registrar_partida_manual(hoy_negocio(), 'Pago del ISV al SAR', '[{"clave":"isv_por_pagar","debe":20},{"clave":"caja","haber":20}]', $1)`, [usuario]);
  await B.consulta('SET session_replication_role = replica');
  await B.consulta('UPDATE partidas SET fecha = $2::date WHERE id = $1', [p, `${mes}-20`]);
  await B.consulta('SET session_replication_role = origin');
  const r = await Isv.reporte(mes);
  expect(r.cuadre.find((c) => c.codigo === '2201')).toMatchObject({ documentos: 30, asientos: 30, diferencia: 0, otros: -20 });
});

// Si falla: el primer mes de cada negocio diría que no cuadra, porque sus primeras ventas no tienen asiento.
test('las ventas anteriores al inicio de la contabilidad suman en el reporte y no descuadran el libro', async () => {
  const mes = await mesNuevo();
  const inicio = (fecha) => B.consulta('UPDATE configuracion_negocio SET contabilidad_inicio = $1::date', [fecha]);
  const antes = await B.valor('SELECT contabilidad_inicio FROM configuracion_negocio');
  await inicio(null);
  await vender(`${mes}-02`, [[camiseta, 1]]);
  await inicio(`${mes}-10`);
  await vender(`${mes}-15`, [[camiseta, 1]]);
  const r = await Isv.reporte(mes);
  await inicio(antes);
  expect(r.totales.ventas).toBe(60);
  expect(r.cuadre.find((c) => c.codigo === '2201')).toMatchObject({ documentos: 30, asientos: 30, diferencia: 0 });
});

describe('en Finanzas, Reportes', () => {
  const pdf = (agente, mes) => agente.get(`/finanzas/reportes/isv.pdf?mes=${mes}`).buffer().parse((res, listo) => { const t = []; res.on('data', (x) => t.push(x)); res.on('end', () => listo(null, Buffer.concat(t))); });

  // Si falla: el contador recibiría un archivo que no suma lo mismo que el PDF.
  test('el PDF y el CSV dicen lo mismo, y el contador puede abrirlos', async () => {
    const mes = await mesNuevo();
    await vender(`${mes}-01`, [[camiseta, 1], [gorra, 1]]);
    await comprar(`${mes}-10`, 100);
    const t = textoDe((await pdf(contador, mes)).body);
    for (const x of ['L 200.00', 'L 30.00', 'L 100.00', 'L 15.00', 'ISV por pagar']) expect(t).toContain(x);
    const r = await contador.get(`/finanzas/reportes/isv.csv?mes=${mes}`);
    expect(r.headers['content-disposition']).toBe(`attachment; filename="isv-${mes}.csv"`);
    const lineas = r.text.trim().split('\r\n').slice(1).map((l) => l.split(','));
    expect(lineas).toHaveLength(3);
    expect(lineas.find((l) => l[1] === 'Compra')).toEqual(expect.arrayContaining(['Proveedor Fiscal', '08011999000005', CAI, '100.00', '15.00']));
    expect((await vendedor.get(`/finanzas/reportes/isv.csv?mes=${mes}`)).status).toBe(403);
    expect((await admin.get('/finanzas/reportes/isv.csv?mes=2026-13')).status).toBe(422);
  });

  // Si falla: la advertencia existiría en los datos y nadie la leería.
  test('el PDF avisa de las internas gravadas que se cobraron sin ISV', async () => {
    const mes = await mesNuevo();
    await B.consulta("UPDATE configuracion_negocio SET isv_en_facturas_internas = 'no_incluir'");
    await vender(`${mes}-03`, [[camiseta, 1]]);
    await B.consulta("UPDATE configuracion_negocio SET isv_en_facturas_internas = 'incluir'");
    const t = textoDe((await pdf(admin, mes)).body).replace(/\n/g, ' ');
    expect(t).toContain('1 comprobante interno lleva productos gravados y se cobró sin ISV, por L 200.00');
    expect(t).toContain('Sin ventas en el mes');
  });

  // Si falla: un negocio que no es contribuyente vería un reporte en cero y pensaría que debe declararlo.
  test('para un negocio no registrado que nunca cobró ISV, no aplica y lo dice', async () => {
    const datos = async () => JSON.parse(/id="datos-pagina">([\s\S]*?)<\/script>/.exec((await admin.get('/finanzas/reportes')).text)[1]);
    expect((await datos()).isvAplica).toBe(true);
    await B.consulta("SELECT cambiar_regimen_fiscal('no_registrado', NULL, $1, NULL)", [usuario]);
    expect((await datos()).isvAplica).toBe(true);                               // lo estuvo: sus meses anteriores se pueden consultar
    await B.consulta('SET session_replication_role = replica; UPDATE venta_impuestos SET monto = 0; UPDATE compras SET acredita_isv = FALSE; SET session_replication_role = origin');
    expect((await datos()).isvAplica).toBe(false);
    const r = await admin.get('/finanzas/reportes/isv.pdf');
    expect(r.status).toBe(422);
  });
});

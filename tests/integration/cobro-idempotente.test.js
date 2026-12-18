// Foco: COBRO SIN DUPLICADOS (idempotencia) en el servidor, directo contra POST /pos/cobrar.
// Con cada cobro el POS manda una clave (se guarda en ventas.clave_cliente, con índice único). Si el servidor
// ya registró una venta con esa clave, devuelve ESA venta (200, repetida) en lugar de crear otra. Se comprueba
// en la base: una sola venta, el stock descontado una vez, una sola partida y ningún número de factura saltado.
//   1. Dos cobros seguidos con el mismo contenido y la misma clave.
//   2. El reintento con otro método de pago (el POS conserva la clave si solo cambia el método).
//   3. El reintento cuando ya no queda stock para cobrarla otra vez.
//   4. Dos cobros con la misma clave AL MISMO TIEMPO: la base deja pasar uno y el otro devuelve esa venta.
const { Client } = require('pg');
const B = require('../soporte/base');
const H = require('../soporte/http');

let vendedor;

beforeAll(async () => {
  await B.prepararBase();
  vendedor = await H.entrar('vendedor');
});
afterAll(async () => { await B.cerrar(); await H.cerrarApp(); });

const cobrar = (cuerpo) => H.json.post(vendedor, '/pos/cobrar', cuerpo);
const contarVentas = () => B.valor('SELECT COUNT(*)::int FROM ventas');
const ventasConClave = (clave) => B.valor('SELECT COUNT(*)::int FROM ventas WHERE clave_cliente = $1', [clave]);
const lineasDeVenta = (id) => B.valor('SELECT COUNT(*)::int FROM detalle_venta WHERE venta_id = $1', [id]);
const partidasDeVenta = (id) => B.valor("SELECT COUNT(*)::int FROM partidas WHERE origen_tipo = 'venta' AND origen_id = $1", [id]);
// El correlativo del número de factura, la parte final: INT-000012 → 12, 000-001-01-00000012 → 12
const correlativo = (numero) => Number(String(numero).match(/(\d+)$/)[1]);

// Mantiene bloqueada la fila de un producto desde una conexión aparte mientras corre fn, y la suelta al final
// pase lo que pase (así ningún cobro se queda colgado si la prueba falla).
async function conProductoBloqueado(productoId, fn) {
  const bloqueo = new Client({ connectionString: process.env.DATABASE_URL });
  await bloqueo.connect();
  try {
    await bloqueo.query('BEGIN');
    await bloqueo.query('SELECT id FROM productos WHERE id = $1 FOR UPDATE', [productoId]);
    return await fn();
  } finally {
    await bloqueo.query('COMMIT').catch(() => {});
    await bloqueo.end();
  }
}

// Espera, hasta 10 segundos, a que n conexiones estén detenidas dentro de crear_venta esperando un bloqueo
async function esperarCobrosDetenidos(n) {
  const limite = Date.now() + 10000;
  for (;;) {
    const detenidos = await B.valor(
      `SELECT COUNT(*)::int FROM pg_stat_activity
        WHERE datname = current_database() AND wait_event_type = 'Lock' AND query LIKE '%crear_venta(%'`
    );
    if (detenidos >= n) return;
    if (Date.now() > limite) throw new Error(`Solo ${detenidos} de ${n} cobros llegaron a esperar el bloqueo.`);
    await new Promise((listo) => setTimeout(listo, 25));
  }
}

describe('POST /pos/cobrar con una clave repetida', () => {
  test('dos cobros seguidos con el mismo contenido y la misma clave: los dos responden bien y queda UNA venta', async () => {
    // Preparar
    const [camiseta, medias] = [await B.idProducto('PRU-CAM'), await B.idProducto('PRU-MED')];
    const cuerpo = {
      items: [{ producto_id: camiseta, cantidad: 2 }, { producto_id: medias, cantidad: 3 }],
      pendiente: false, metodo_pago: 'efectivo', clave: H.claveCobro(),
    };
    const [ventasAntes, camisetasAntes, mediasAntes] = [await contarVentas(), await B.stockProducto('PRU-CAM'), await B.stockProducto('PRU-MED')];

    // Actuar
    const r1 = await cobrar(cuerpo);
    const r2 = await cobrar(cuerpo);

    // Comprobar: el primero crea la venta (201) y el segundo devuelve esa misma (200, repetida)
    expect(r1.status).toBe(201);
    expect(r1.body).toMatchObject({ ok: true, repetida: false });
    expect(r2.status).toBe(200);
    expect(r2.body).toMatchObject({ ok: true, repetida: true });
    expect(r2.body.venta).toEqual(r1.body.venta);
    // En la base: una sola venta, con sus líneas y su partida una sola vez, y el stock bajó una sola vez
    const id = r1.body.venta.id;
    expect(await ventasConClave(cuerpo.clave)).toBe(1);
    expect(await contarVentas()).toBe(ventasAntes + 1);
    expect(await lineasDeVenta(id)).toBe(2);
    expect(await partidasDeVenta(id)).toBe(1);
    expect(await B.stockProducto('PRU-CAM')).toBe(camisetasAntes - 2);
    expect(await B.stockProducto('PRU-MED')).toBe(mediasAntes - 3);
  });

  test('el reintento con otro método de pago devuelve la venta original sin cambiarla', async () => {
    // Preparar
    const gorra = await B.idProducto('PRU-GOR');
    const [items, clave] = [[{ producto_id: gorra, cantidad: 1 }], H.claveCobro()];
    const ventasAntes = await contarVentas();

    // Actuar: se cobró en efectivo; el reintento llega con tarjeta
    const r1 = await cobrar({ items, pendiente: false, metodo_pago: 'efectivo', clave });
    const r2 = await cobrar({ items, pendiente: false, metodo_pago: 'tarjeta', clave });

    // Comprobar: la venta que vuelve es la del primer cobro, en efectivo, y el dinero sigue en Caja
    expect(r1.status).toBe(201);
    expect(r2.status).toBe(200);
    expect(r2.body.repetida).toBe(true);
    expect(r2.body.venta).toMatchObject({ id: r1.body.venta.id, metodo_pago: 'efectivo', metodo_nombre: 'Efectivo' });
    expect(await contarVentas()).toBe(ventasAntes + 1);
    expect(await B.valor('SELECT metodo_pago FROM ventas WHERE id = $1', [r1.body.venta.id])).toBe('efectivo');
    const lineas = await B.lineasDePartida("p.origen_tipo = 'venta' AND p.origen_id = $1", [r1.body.venta.id]);
    expect(lineas.filter((l) => l.clave === 'caja').reduce((s, l) => s + l.debe, 0)).toBe(r1.body.venta.total);
    expect(lineas.some((l) => l.clave === 'bancos')).toBe(false);
  });

  test('el reintento devuelve la venta aunque ya no quede stock para cobrarla otra vez (no un error de stock)', async () => {
    // Preparar: el cobro se lleva todas las medias que quedan
    const medias = await B.idProducto('PRU-MED');
    const todas = await B.stockProducto('PRU-MED');
    const cuerpo = { items: [{ producto_id: medias, cantidad: todas }], pendiente: false, metodo_pago: 'efectivo', clave: H.claveCobro() };

    // Actuar
    const r1 = await cobrar(cuerpo);
    expect(r1.status).toBe(201);
    expect(await B.stockProducto('PRU-MED')).toBe(0);
    const r2 = await cobrar(cuerpo);

    // Comprobar: el reintento no se evalúa como un cobro nuevo (que fallaría por stock): devuelve la venta
    expect(r2.status).toBe(200);
    expect(r2.body.repetida).toBe(true);
    expect(r2.body.venta.id).toBe(r1.body.venta.id);
    expect(await ventasConClave(cuerpo.clave)).toBe(1);
    expect(await B.stockProducto('PRU-MED')).toBe(0);
  });

  test('dos cobros con la misma clave al mismo tiempo: uno registra la venta, el otro devuelve esa misma y no se salta un número de factura', async () => {
    // Preparar: la fila de la camiseta queda bloqueada desde otra conexión. Los dos cobros pasan la búsqueda de
    // la clave (ninguno la encuentra) y se detienen DENTRO de su transacción; al soltarla compiten de verdad y
    // el índice único de clave_cliente deja pasar solo a uno.
    const camiseta = await B.idProducto('PRU-CAM');
    const cuerpo = { items: [{ producto_id: camiseta, cantidad: 1 }], pendiente: false, metodo_pago: 'efectivo', clave: H.claveCobro() };
    const [ventasAntes, stockAntes] = [await contarVentas(), await B.stockProducto('PRU-CAM')];

    // Actuar: los dos cobros salen a la vez
    let enCurso;
    await conProductoBloqueado(camiseta, async () => {
      enCurso = Promise.all([cobrar(cuerpo), cobrar(cuerpo)]);
      await esperarCobrosDetenidos(2);
    });
    const respuestas = await enCurso;

    // Comprobar: los dos responden bien, uno creó la venta y el otro devolvió esa misma
    expect(respuestas.map((r) => r.status).sort()).toEqual([200, 201]);
    const [nueva, repetida] = respuestas[0].status === 201 ? respuestas : [respuestas[1], respuestas[0]];
    expect(nueva.body.repetida).toBe(false);
    expect(repetida.body.repetida).toBe(true);
    expect(repetida.body.venta.id).toBe(nueva.body.venta.id);
    // En la base: una venta, una partida, el stock bajó una vez
    expect(await ventasConClave(cuerpo.clave)).toBe(1);
    expect(await contarVentas()).toBe(ventasAntes + 1);
    expect(await partidasDeVenta(nueva.body.venta.id)).toBe(1);
    expect(await B.stockProducto('PRU-CAM')).toBe(stockAntes - 1);

    // El cobro que perdió deshizo todo, también el número de factura que había tomado: la venta siguiente
    // lleva el número consecutivo, sin hueco en la numeración
    const siguiente = await cobrar({ ...cuerpo, clave: H.claveCobro() });
    expect(siguiente.status).toBe(201);
    expect(correlativo(siguiente.body.venta.numero_factura)).toBe(correlativo(nueva.body.venta.numero_factura) + 1);
    expect(await B.balanzaCuadra()).toBe(true);
  });
});

// Semana 10: el carrito ya no muestra estas opciones; las pregunta el asistente de cobro, un paso a la vez. El cuerpo
// que llega a POST /pos/cobrar es el mismo de antes (public/js/pos.js → cobrar): estos son los cuatro caminos del
// asistente, con los campos tal como los arma el navegador, y cada uno reintentado con su clave.
describe('POST /pos/cobrar con lo que envía el asistente de cobro', () => {
  const { hoyISO, sumarDias } = require('../../utils/formato');
  const vence = sumarDias(hoyISO(), 30);
  const CAMINOS = [
    ['Contado → Efectivo → sin aviso', { cliente: false, pendiente: false, metodo_pago: 'efectivo', fecha_vencimiento: null, notificar_telegram: false }, { estado: 'C', metodo_pago: 'efectivo', cuenta: 'caja' }],
    ['Contado → Tarjeta → con aviso', { cliente: true, pendiente: false, metodo_pago: 'tarjeta', fecha_vencimiento: null, notificar_telegram: true }, { estado: 'C', metodo_pago: 'tarjeta', cuenta: 'bancos' }],
    ['Crédito → vence en 30 días → con aviso', { cliente: true, pendiente: true, metodo_pago: null, fecha_vencimiento: vence, notificar_telegram: true }, { estado: 'P', metodo_pago: null, cuenta: null }],
    ['Crédito → sin fecha → sin aviso', { cliente: false, pendiente: true, metodo_pago: null, fecha_vencimiento: null, notificar_telegram: false }, { estado: 'P', metodo_pago: null, cuenta: null }],
  ];

  test.each(CAMINOS)('%s: se registra como corresponde y el reintento con la misma clave no duplica', async (_camino, eleccion, esperado) => {
    // Preparar: el cuerpo exacto que arma el navegador (datosVenta + lo que eligió el asistente)
    const cliente = Number(await B.valor("SELECT id FROM clientes WHERE nombre = 'Cliente de Pruebas'"));
    const cuerpo = {
      cliente_id: eleccion.cliente ? cliente : null,
      fecha_vencimiento: eleccion.fecha_vencimiento,
      items: [{ producto_id: await B.idProducto('PRU-GOR'), variante_id: null, cantidad: 1 }],
      pendiente: eleccion.pendiente,
      clave: H.claveCobro(),
      metodo_pago: eleccion.metodo_pago,
      notificar_telegram: eleccion.notificar_telegram,
    };
    const ventasAntes = await contarVentas();

    // Actuar
    const r1 = await cobrar(cuerpo);
    const r2 = await cobrar(cuerpo);

    // Comprobar: la venta nueva (201) quedó como se eligió; el reintento (200) devuelve esa misma
    expect(r1.status).toBe(201);
    expect(r1.body.venta).toMatchObject({ estado: esperado.estado, metodo_pago: esperado.metodo_pago, fecha_vencimiento: eleccion.fecha_vencimiento });
    expect(r1.body.venta.cliente).toBe(eleccion.cliente ? 'Cliente de Pruebas' : 'Consumidor Final');
    // Sin bot en esta prueba: el aviso pedido responde «no_disponible» y el que no se pidió, null (la venta igual se registra)
    expect(r1.body.telegram).toBe(eleccion.notificar_telegram ? 'no_disponible' : null);
    expect(r2.status).toBe(200);
    expect(r2.body).toMatchObject({ repetida: true, venta: { id: r1.body.venta.id } });
    expect(await ventasConClave(cuerpo.clave)).toBe(1);
    expect(await contarVentas()).toBe(ventasAntes + 1);
    // El dinero de contado entra a la cuenta del método (Caja o Bancos); el crédito no toca ninguna de las dos
    const lineas = await B.lineasDePartida("p.origen_tipo = 'venta' AND p.origen_id = $1", [r1.body.venta.id]);
    const efectivo = lineas.filter((l) => l.clave === 'caja' || l.clave === 'bancos').map((l) => l.clave);
    expect(efectivo).toEqual(esperado.cuenta ? [esperado.cuenta] : []);
  });
});

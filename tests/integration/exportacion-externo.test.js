// Foco: EXPORTACIÓN CSV E INTEGRACIÓN EXTERNA (Semana 9, issue 3).
//   - GET /estadisticas/exportar: una fila por venta con los mismos filtros de la pantalla o de un año fiscal
//     completo, la suma cuadra con «Ventas totales», las anuladas no salen, un archivo demasiado pesado se rechaza
//     con un mensaje claro, el permiso se exige, queda en la auditoría y una celda escrita por una persona nunca se
//     ejecuta como fórmula.
//   - Tipo de cambio en el panel de inicio: con el proveedor simulado aparece; caído o lento, el panel responde igual.
const B = require('../soporte/base');
const H = require('../soporte/http');
const Externo = require('../../services/externoService');
const Est = require('../../models/estadisticas');

const NOMBRE_MALICIOSO = '=HYPERLINK("http://malo.example","clic")';
const ENCABEZADOS = ['Fecha', 'Hora', 'Número', 'Tipo', 'Estado', 'Método de pago', 'Cliente', 'Vendedor', 'Unidades',
  'Subtotal sin impuesto (L)', 'Impuesto (L)', 'Total (L)', 'Costo (L)', 'Margen bruto (L)'];
const COL = Object.fromEntries(ENCABEZADOS.map((e, i) => [e, i]));

// El cuerpo tal cual llega (bytes), para ver el BOM y los fines de línea sin que nada los cambie
const descargar = (agente, ruta) => agente.get(ruta).buffer(true).parse((res, listo) => {
  const partes = [];
  res.on('data', (p) => partes.push(p));
  res.on('end', () => listo(null, Buffer.concat(partes)));
});

// Lector RFC 4180 mínimo (comillas, comillas dobles, comas y saltos dentro de comillas)
function leerCsv(texto) {
  const filas = []; let fila = []; let celda = ''; let entreComillas = false;
  for (let i = 0; i < texto.length; i++) {
    const c = texto[i];
    if (entreComillas) {
      if (c === '"' && texto[i + 1] === '"') { celda += '"'; i++; } else if (c === '"') entreComillas = false; else celda += c;
    } else if (c === '"') entreComillas = true;
    else if (c === ',') { fila.push(celda); celda = ''; }
    else if (c === '\r' && texto[i + 1] === '\n') { fila.push(celda); filas.push(fila); fila = []; celda = ''; i++; }
    else celda += c;
  }
  return filas;
}

const cobrar = (agente, items, extra = {}) =>
  H.json.post(agente, '/pos/cobrar', { items, pendiente: false, metodo_pago: 'efectivo', clave: H.claveCobro(), ...extra });

let admin; let vendedor; const ventas = {};

beforeAll(async () => {
  await B.prepararBase();
  admin = await H.entrar('admin');
  vendedor = await H.entrar('vendedor');

  // Preparar: un cliente con un nombre que en Excel sería una fórmula, y cuatro ventas de hoy
  const cliente = await H.json.post(admin, '/pos/clientes', { nombre: NOMBRE_MALICIOSO });
  expect(cliente.status).toBe(201);
  const item = async (sku, cantidad) => ({ producto_id: await B.idProducto(sku), cantidad });

  ventas.pagada = (await cobrar(admin, [await item('PRU-CAM', 2)])).body.venta;
  ventas.credito = (await cobrar(admin, [await item('PRU-MED', 1)], { pendiente: true, cliente_id: cliente.body.cliente.id })).body.venta;
  ventas.delVendedor = (await cobrar(vendedor, [await item('PRU-GOR', 1)], { metodo_pago: 'tarjeta' })).body.venta;
  ventas.anulada = (await cobrar(admin, [await item('PRU-MED', 3)], { metodo_pago: 'transferencia' })).body.venta;
  const anulacion = await H.json.post(admin, `/facturas/${ventas.anulada.id}/anular`, { motivo: 'Prueba de exportación CSV' });
  expect(anulacion.status).toBe(200);
});
afterAll(async () => { await B.cerrar(); await H.cerrarApp(); });

describe('GET /estadisticas/exportar', () => {
  let r; let texto; let filas;
  beforeAll(async () => {
    r = await descargar(admin, '/estadisticas/exportar?periodo=todo');
    texto = r.body.toString('utf8');
    filas = leerCsv(texto.slice(1));
  });

  test('se descarga como archivo CSV adjunto, sin caché', () => {
    expect(r.status).toBe(200);
    expect(r.headers['content-type']).toBe('text/csv; charset=utf-8');
    expect(r.headers['content-disposition']).toMatch(/^attachment; filename="ventas-\d{4}-\d{2}-\d{2}-a-\d{4}-\d{2}-\d{2}\.csv"$/);
    expect(r.headers['cache-control']).toBe('private, no-store');
    expect(Number(r.headers['content-length'])).toBe(r.body.length);
    expect(r.headers['x-content-type-options']).toBe('nosniff');
  });

  test('empieza con el BOM de UTF-8 y cada línea termina en CRLF', () => {
    expect([...r.body.subarray(0, 3)]).toEqual([0xEF, 0xBB, 0xBF]);
    expect(texto.endsWith('\r\n')).toBe(true);
    expect(texto.replace(/\r\n/g, '').includes('\n')).toBe(false);
  });

  test('la primera fila son los encabezados, con la moneda del negocio', () => {
    expect(filas[0]).toEqual(ENCABEZADOS);
  });

  test('una fila por venta, sin la anulada; la suma del Total es igual a «Ventas totales» de la pantalla', async () => {
    const datos = (await H.json.get(admin, '/estadisticas/datos?periodo=todo')).body;
    const cuerpo = filas.slice(1);
    expect(cuerpo.length).toBe(3);
    expect(cuerpo.length).toBe(datos.kpis.facturas.valor);
    const numeros = cuerpo.map((f) => f[COL['Número']]);
    expect(numeros).not.toContain(ventas.anulada.numero_factura);
    const suma = cuerpo.reduce((s, f) => s + Math.round(Number(f[COL['Total (L)']]) * 100), 0) / 100;
    expect(suma).toBe(datos.kpis.ventasTotales.valor);
  });

  test('cada venta con su número, estado, método, cliente y vendedor; los montos cuadran fila por fila', async () => {
    const porNumero = Object.fromEntries(filas.slice(1).map((f) => [f[COL['Número']], f]));
    const pagada = porNumero[ventas.pagada.numero_factura];
    expect(pagada[COL.Estado]).toBe('Pagada');
    expect(pagada[COL['Método de pago']]).toBe('Efectivo');
    expect(pagada[COL.Cliente]).toBe('Consumidor Final');
    expect(pagada[COL.Vendedor]).toBe('Admin de Pruebas');
    expect(pagada[COL.Tipo]).toBe('Interno');
    expect(pagada[COL.Unidades]).toBe('2');
    expect(pagada[COL['Total (L)']]).toBe(ventas.pagada.total.toFixed(2));
    const centavos = (col) => Math.round(Number(pagada[COL[col]]) * 100);
    expect(centavos('Subtotal sin impuesto (L)') + centavos('Impuesto (L)')).toBe(centavos('Total (L)'));
    expect(centavos('Subtotal sin impuesto (L)') - centavos('Costo (L)')).toBe(centavos('Margen bruto (L)'));
    expect(pagada[COL['Costo (L)']]).toBe('240.00');   // 2 camisetas de costo 120.00
    expect(pagada[COL.Fecha]).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(pagada[COL.Hora]).toMatch(/^\d{2}:\d{2}$/);

    const credito = porNumero[ventas.credito.numero_factura];
    expect([credito[COL.Estado], credito[COL['Método de pago']]]).toEqual(['Pendiente de pago', '']);
    expect(porNumero[ventas.delVendedor.numero_factura][COL['Método de pago']]).toBe('Tarjeta');
  });

  test('un cliente llamado =HYPERLINK(...) sale como texto: nunca se ejecuta como fórmula', () => {
    expect(texto).toContain('"\'=HYPERLINK(""http://malo.example"",""clic"")"');
    const credito = filas.find((f) => f[COL['Número']] === ventas.credito.numero_factura);
    expect(credito[COL.Cliente]).toBe(`'${NOMBRE_MALICIOSO}`);
    expect(texto).not.toMatch(/(^|,)=HYPERLINK/m);
  });

  test('respeta el filtro de vendedor', async () => {
    const id = await B.idUsuario('vendedor');
    const filasVendedor = leerCsv((await descargar(admin, `/estadisticas/exportar?periodo=todo&vendedor=${id}`)).body.toString('utf8').slice(1)).slice(1);
    expect(filasVendedor.map((f) => f[COL['Número']])).toEqual([ventas.delVendedor.numero_factura]);
  });

  test('un rango sin ventas da un archivo con solo los encabezados y el rango en el nombre', async () => {
    const vacio = await descargar(admin, '/estadisticas/exportar?desde=2001-01-01&hasta=2001-01-31');
    expect(vacio.status).toBe(200);
    expect(vacio.headers['content-disposition']).toBe('attachment; filename="ventas-2001-01-01-a-2001-01-31.csv"');
    expect(leerCsv(vacio.body.toString('utf8').slice(1))).toEqual([ENCABEZADOS]);
  });

  test('por año fiscal (?anio=): todo el año, del 1 de enero hasta hoy si es el año en curso', async () => {
    const anio = await B.valor('SELECT EXTRACT(YEAR FROM hoy_negocio())::int');
    const hoy = await B.valor('SELECT hoy_negocio()::text');
    const r = await descargar(admin, `/estadisticas/exportar?anio=${anio}`);
    expect(r.status).toBe(200);
    expect(r.headers['content-disposition']).toBe(`attachment; filename="ventas-anio-fiscal-${anio}.csv"`);
    const cuerpo = leerCsv(r.body.toString('utf8').slice(1)).slice(1);
    expect(cuerpo.length).toBe(3);   // las tres ventas vigentes de hoy, sin la anulada
    const datos = (await H.json.get(admin, `/estadisticas/datos?desde=${anio}-01-01&hasta=${hoy}`)).body;
    expect(cuerpo.reduce((s, f) => s + Math.round(Number(f[COL['Total (L)']]) * 100), 0) / 100).toBe(datos.kpis.ventasTotales.valor);
    // El año en curso termina HOY (no el 31 de diciembre): no hay ventas en el futuro
    const [a, m, d] = hoy.split('-');
    const ultima = await B.valor("SELECT descripcion FROM auditoria WHERE accion = 'exportar_estadisticas_csv' ORDER BY id DESC LIMIT 1");
    expect(ultima).toBe(`Exportó a CSV 3 ventas del año fiscal ${anio} (del 01/01/${anio} al ${d}/${m}/${a})`);
  });

  test('un año fiscal anterior sin ventas da solo los encabezados; el año manda sobre el período', async () => {
    const r = await descargar(admin, '/estadisticas/exportar?anio=2001&periodo=todo');
    expect(r.status).toBe(200);
    expect(r.headers['content-disposition']).toBe('attachment; filename="ventas-anio-fiscal-2001.csv"');
    expect(leerCsv(r.body.toString('utf8').slice(1))).toEqual([ENCABEZADOS]);
  });

  test('el año fiscal con el filtro de vendedor', async () => {
    const anio = await B.valor('SELECT EXTRACT(YEAR FROM hoy_negocio())::int');
    const id = await B.idUsuario('vendedor');
    const filas = leerCsv((await descargar(admin, `/estadisticas/exportar?anio=${anio}&vendedor=${id}`)).body.toString('utf8').slice(1)).slice(1);
    expect(filas.map((f) => f[COL['Número']])).toEqual([ventas.delVendedor.numero_factura]);
  });

  test.each([
    ['abc', 'El año fiscal no es válido.'],
    ['1999', 'El año fiscal no es válido.'],
    ['20260', 'El año fiscal no es válido.'],
  ])('un año fiscal inválido (%s) responde 422', async (anio, mensaje) => {
    const r = await H.json.get(admin, `/estadisticas/exportar?anio=${anio}`);
    expect([r.status, r.body.error]).toEqual([422, mensaje]);
  });

  test('un año fiscal futuro responde 422', async () => {
    const siguiente = (await B.valor('SELECT EXTRACT(YEAR FROM hoy_negocio())::int')) + 1;
    const r = await H.json.get(admin, `/estadisticas/exportar?anio=${siguiente}`);
    expect([r.status, r.body.error]).toEqual([422, 'El año fiscal no puede ser posterior al actual.']);
  });

  test('si el archivo pasa del peso que deja responder Vercel, pide exportar por año fiscal o con un rango más corto', async () => {
    // Preparar: en lugar de crear miles de ventas, se baja el límite por debajo del peso de estas tres
    const limite = Est.LIMITE_CSV_BYTES;
    const antes = await B.valor("SELECT COUNT(*)::int FROM auditoria WHERE accion = 'exportar_estadisticas_csv'");
    Est.LIMITE_CSV_BYTES = 300;
    try {
      // Actuar
      const r = await H.json.get(admin, '/estadisticas/exportar?periodo=todo');
      // Comprobar: el mensaje exacto, sin archivo a medias y sin rastro de una exportación que no ocurrió
      expect(r.status).toBe(422);
      expect(r.body.error).toBe('El período seleccionado es muy grande. Por favor, exporta por año fiscal o reduce el rango de fechas.');
      expect(r.headers['content-disposition']).toBeUndefined();
      expect(await B.valor("SELECT COUNT(*)::int FROM auditoria WHERE accion = 'exportar_estadisticas_csv'")).toBe(antes);
      // Un período más corto que sí cabe se descarga
      Est.LIMITE_CSV_BYTES = 100000;
      expect((await descargar(admin, '/estadisticas/exportar?periodo=hoy')).status).toBe(200);
    } finally {
      Est.LIMITE_CSV_BYTES = limite;
    }
  });

  test('el límite real queda por debajo de los 4.5 MB de Vercel', () => {
    expect(Est.LIMITE_CSV_BYTES).toBeLessThan(4.5 * 1000 * 1000);
    expect(Est.LIMITE_CSV_BYTES).toBeGreaterThanOrEqual(3.5 * 1000 * 1000);
  });

  test('cada exportación queda en la auditoría con quién y qué rango', async () => {
    const antes = await B.valor("SELECT COUNT(*)::int FROM auditoria WHERE accion = 'exportar_estadisticas_csv'");
    await descargar(admin, '/estadisticas/exportar?periodo=hoy');
    const ultima = (await B.consulta(
      "SELECT usuario_id, entidad, descripcion FROM auditoria WHERE accion = 'exportar_estadisticas_csv' ORDER BY id DESC LIMIT 1"
    ))[0];
    expect(await B.valor("SELECT COUNT(*)::int FROM auditoria WHERE accion = 'exportar_estadisticas_csv'")).toBe(antes + 1);
    expect(ultima.usuario_id).toBe(await B.idUsuario('admin'));
    expect(ultima.entidad).toBe('estadisticas');
    expect(ultima.descripcion).toMatch(/^Exportó a CSV 3 ventas del \d{2}\/\d{2}\/\d{4} al \d{2}\/\d{2}\/\d{4}$/);
  });

  test('un filtro inválido responde 422 con el mensaje (y no se descarga nada)', async () => {
    const malo = await H.json.get(admin, '/estadisticas/exportar?desde=2026-13-45');
    expect(malo.status).toBe(422);
    expect(malo.body.error).toBe('La fecha inicial no es una fecha válida.');
    expect(malo.headers['content-disposition']).toBeUndefined();
  });

  test('sin el permiso estadisticas.ver (vendedor) responde 403', async () => {
    const json = await H.json.get(vendedor, '/estadisticas/exportar?periodo=todo');
    expect(json.status).toBe(403);
    expect(json.headers['content-type']).not.toMatch(/csv/);
    expect((await vendedor.get('/estadisticas/exportar')).status).toBe(403);
  });

  test('sin sesión manda al acceso', async () => {
    const r2 = await H.request(H.app).get('/estadisticas/exportar');
    expect(r2.status).toBe(302);
    expect(r2.headers.location).toBe('/login');
  });

  test('la pantalla de estadísticas tiene el botón «Exportar CSV» y el selector de año fiscal con su etiqueta', async () => {
    const r = await admin.get('/estadisticas');
    expect(r.text).toMatch(/<a id="btn-csv"[^>]*>Exportar CSV<\/a>/);
    expect(r.text).toContain('<label for="csv-anio" class="etiqueta">Período del CSV</label>');
    const datos = JSON.parse(/<script type="application\/json" id="datos-pagina">([\s\S]*?)<\/script>/.exec(r.text)[1]);
    expect(datos.aniosFiscales).toEqual([await B.valor('SELECT EXTRACT(YEAR FROM hoy_negocio())::int')]);
  });
});

describe('tipo de cambio en el panel de inicio', () => {
  const respuestaProveedor = () => ({
    ok: true, status: 200,
    json: async () => ({ result: 'success', time_last_update_unix: 1796601751, rates: { USD: 1, HNL: 26.876138 } }),
  });
  let espiaFetch; let espiaError;

  beforeEach(() => {
    Externo.reiniciar();
    process.env.TIPO_CAMBIO_DESACTIVADO = '';
    espiaError = jest.spyOn(console, 'error').mockImplementation(() => {});
  });
  afterEach(() => {
    if (espiaFetch) espiaFetch.mockRestore();
    espiaFetch = null;
    espiaError.mockRestore();
    process.env.TIPO_CAMBIO_DESACTIVADO = '1';
    Externo.reiniciar();
  });

  test('con el proveedor respondiendo, el panel muestra la tasa, que es referencial, y la atribución', async () => {
    espiaFetch = jest.spyOn(global, 'fetch').mockResolvedValue(respuestaProveedor());
    const r = await admin.get('/');
    expect(r.status).toBe(200);
    expect(r.text).toContain('id="tipo-cambio"');
    expect(r.text).toContain('US$ 1 = L 26.8761');
    expect(r.text).toContain('Referencial, no es la tasa oficial del banco central');
    expect(r.text).toMatch(/<a href="https:\/\/www\.exchangerate-api\.com"[^>]*>Tasas de ExchangeRate-API<\/a>/);
    expect(espiaFetch).toHaveBeenCalledWith(Externo.URL_API, expect.objectContaining({ signal: expect.anything() }));
  });

  test('con el proveedor caído, el panel responde igual, sin la tarjeta', async () => {
    espiaFetch = jest.spyOn(global, 'fetch').mockRejectedValue(new TypeError('fetch failed'));
    const r = await admin.get('/');
    expect(r.status).toBe(200);
    expect(r.text).toContain('id="saludo"');
    expect(r.text).not.toContain('id="tipo-cambio"');
  });

  test('con el proveedor colgado, el panel no espera más de 3 s', async () => {
    espiaFetch = jest.spyOn(global, 'fetch').mockImplementation((url, { signal }) => new Promise((_, rechazar) => {
      signal.addEventListener('abort', () => rechazar(Object.assign(new Error('aborted'), { name: 'AbortError' })));
    }));
    const inicio = Date.now();
    const r = await admin.get('/');
    expect(r.status).toBe(200);
    expect(r.text).not.toContain('id="tipo-cambio"');
    expect(Date.now() - inicio).toBeLessThan(Externo.TIEMPO_LIMITE_MS + 2000);
  });

  test('desactivado (como en el resto de las pruebas), ni se consulta', async () => {
    process.env.TIPO_CAMBIO_DESACTIVADO = '1';
    espiaFetch = jest.spyOn(global, 'fetch');
    const r = await admin.get('/');
    expect(r.status).toBe(200);
    expect(r.text).not.toContain('id="tipo-cambio"');
    expect(espiaFetch).not.toHaveBeenCalled();
  });
});

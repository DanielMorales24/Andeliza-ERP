// Los impuestos en las pantallas (Fase B1): la caja, el formulario de producto, Configuración y el asistente
// inicial. Las reglas y la aritmética se prueban en impuestos.test.js; aquí, que cada pantalla las use y que
// nadie pueda cobrar un total distinto al que vio. Cada prueba dice qué se rompe si falla.
const B = require('../soporte/base');
const H = require('../soporte/http');

let admin; let vendedor;
let camiseta; let gorra; let cliente;
const imp = {};   // clave -> id

const datosDe = async (agente, ruta) => JSON.parse(/id="datos-pagina">([\s\S]*?)<\/script>/.exec((await agente.get(ruta)).text)[1]);
const cobrar = (agente, items, extra = {}) => H.json.post(agente, '/pos/cobrar', { items, pendiente: false, metodo_pago: 'efectivo', clave: H.claveCobro(), ...extra });
const ventas = async () => Number(await B.valor('SELECT COUNT(*) FROM ventas'));

beforeAll(async () => {
  await B.prepararBase();
  [admin, vendedor] = [await H.entrar('admin'), await H.entrar('vendedor')];
  [camiseta, gorra] = [await B.idProducto('PRU-CAM'), await B.idProducto('PRU-GOR')];
  (await B.consulta('SELECT clave, id::int FROM impuestos')).forEach((i) => { imp[i.clave] = i.id; });
  await B.consulta('UPDATE productos SET impuesto_id = $1 WHERE id = $2', [imp.exento, gorra]);
  cliente = Number(await B.valor("INSERT INTO clientes (nombre, tipo, rtn) VALUES ('Escuela exonerada', 'empresa', '08011999000004') RETURNING id"));
});
afterAll(async () => { await B.cerrar(); await H.cerrarApp(); });

describe('la caja', () => {
  // Si falla: la caja calcularía con una tasa vieja o sin saber qué lleva ISV.
  test('recibe el impuesto de cada producto y las reglas vigentes, también al refrescar', async () => {
    const d = await datosDe(vendedor, '/pos');
    expect(d.isv).toMatchObject({ regimen: 'registrado', incluidos: false, enInternas: 'incluir', tope: 10000 });
    expect(d.isv.impuestos.find((i) => i.clave === 'gravado_isv_general')).toMatchObject({ id: imp.gravado_isv_general, tasa: 0.15 });
    expect(d.productos.find((p) => p.id === gorra).impuesto_id).toBe(imp.exento);
    expect((await H.json.get(vendedor, '/pos/catalogo')).body.isv).toEqual(d.isv);
  });

  // Si falla: se cobraría ISV sobre lo exento, o no se cobraría sobre lo gravado.
  test('cobra el ISV solo de lo gravado', async () => {
    const r = await cobrar(vendedor, [{ producto_id: camiseta, cantidad: 1 }, { producto_id: gorra, cantidad: 1 }], { total: 330 });
    expect(r.status).toBe(201);
    expect(r.body.venta).toMatchObject({ subtotal: 300, impuesto: 30, total: 330 });
  });

  // Si falla: con la pantalla abierta desde antes de un cambio de precio o de tasa, se cobraría un total que
  // nadie vio.
  test('si el total que vio la persona ya no es el que corresponde, no cobra y dice el nuevo', async () => {
    const antes = await ventas();
    const r = await cobrar(vendedor, [{ producto_id: camiseta, cantidad: 1 }], { total: 200 });
    expect(r.status).toBe(422);
    expect(r.body.error).toMatch(/L 230\.00/);
    expect(await ventas()).toBe(antes);
  });

  // Si falla: una venta exonerada cobraría ISV, o se aceptaría sin su respaldo.
  test('la venta exonerada llega completa a la factura', async () => {
    await B.consulta("INSERT INTO configuracion_fiscal (cai, punto_emision_id, rango_inicio, rango_fin, primer_numero, numero_actual, fecha_limite) SELECT 'CAI-FICTICIO', punto_emision_id, 1, 100, 1, 0, hoy_negocio() + 60 FROM configuracion_negocio");
    const items = [{ producto_id: camiseta, cantidad: 1 }];
    expect((await cobrar(vendedor, items, { cliente_id: cliente, exoneracion: { orden_compra: '' } })).status).toBe(422);
    const r = await cobrar(vendedor, items, { cliente_id: cliente, exoneracion: { orden_compra: 'OCE-1', constancia: 'C-9' }, total: 200 });
    expect(r.body.venta).toMatchObject({ impuesto: 0, total: 200, tipo_documento: 'fiscal' });
    expect(await B.valor('SELECT exoneracion FROM documentos_fiscales WHERE venta_id = $1', [r.body.venta.id])).toEqual({ orden_compra: 'OCE-1', constancia: 'C-9' });
    await B.consulta('UPDATE configuracion_fiscal SET activo = FALSE');
  });
});

describe('Configuración, Facturación: el régimen y el ISV', () => {
  const opciones = (cuerpo) => H.json.put(admin, '/configuracion/isv', { impuesto_defecto: 'gravado_isv_general', internas: 'incluir', ...cuerpo });

  // Si falla: el dueño elegiría «no cobrar ISV en las internas» y la caja lo seguiría cobrando.
  test('elige el impuesto de los productos nuevos y si las internas cobran ISV', async () => {
    expect((await opciones({ internas: 'no_incluir' })).status).toBe(200);
    expect((await cobrar(vendedor, [{ producto_id: camiseta, cantidad: 1 }], { total: 200 })).body.venta).toMatchObject({ impuesto: 0, total: 200 });
    expect((await datosDe(admin, '/configuracion/facturacion')).isv).toMatchObject({ enInternas: 'no_incluir', porDefecto: 'gravado_isv_general' });
    expect((await opciones({ impuesto_defecto: 'no_gravado' })).status).toBe(422);
    expect((await opciones({ internas: 'a veces' })).status).toBe(422);
    expect((await opciones({ impuesto_defecto: 'exento' })).status).toBe(200);
    expect((await datosDe(admin, '/inventario/nuevo')).producto.impuesto_id).toBe(imp.exento);
    expect((await opciones({})).status).toBe(200);
  });

  // Si falla: cualquiera con acceso a la caja podría cambiar si el negocio cobra ISV.
  test('solo el administrador lo cambia', async () => {
    expect((await H.json.put(vendedor, '/configuracion/isv', { impuesto_defecto: 'exento', internas: 'incluir' })).status).toBe(403);
    expect((await H.json.put(vendedor, '/configuracion/regimen', { regimen: 'no_registrado' })).status).toBe(403);
  });

  // Si falla: un negocio que se registra seguiría vendiendo sin ISV, o uno que deja de serlo lo seguiría cobrando.
  test('cambiar el régimen cambia lo que cobra la caja y lo que ofrece el producto', async () => {
    const r = await H.json.put(admin, '/configuracion/regimen', { regimen: 'no_registrado' });
    expect(r.status).toBe(200);
    expect((await cobrar(vendedor, [{ producto_id: camiseta, cantidad: 1 }], { total: 200 })).body.venta).toMatchObject({ impuesto: 0, total: 200 });
    expect((await datosDe(admin, '/inventario/nuevo')).impuestos).toEqual([]);

    expect((await H.json.put(admin, '/configuracion/regimen', { regimen: 'registrado' })).status).toBe(422);   // falta el impuesto
    expect((await H.json.put(admin, '/configuracion/regimen', { regimen: 'registrado', impuesto: 'gravado_isv_general' })).status).toBe(200);
    expect((await cobrar(vendedor, [{ producto_id: camiseta, cantidad: 1 }], { total: 230 })).status).toBe(201);
    expect((await datosDe(admin, '/inventario/nuevo')).impuestos.map((i) => i.clave)).toEqual(['gravado_isv_general', 'gravado_isv_especial', 'exento', 'exonerado', 'alicuota_cero']);
  });
});

describe('el formulario de producto', () => {
  const cuerpo = { nombre: 'Bebida de prueba', precio_compra: 10, precio_venta: 50, unidad: 'unidad', stock: 5, stock_minimo: 0, variantes: '[]', componentes: '[]' };
  const impuestoDe = (id) => B.valor('SELECT i.clave FROM productos p JOIN impuestos i ON i.id = p.impuesto_id WHERE p.id = $1', [id]);

  // Si falla: al editar un producto exento volvería a cobrar ISV sin que nadie lo pidiera.
  test('guarda el impuesto elegido; si no llega, conserva el que tenía', async () => {
    const r = await H.json.post(admin, '/inventario', { ...cuerpo, impuesto_id: imp.gravado_isv_especial });
    expect(r.status).toBe(201);
    expect(await impuestoDe(r.body.id)).toBe('gravado_isv_especial');
    expect((await H.json.post(admin, `/inventario/${r.body.id}`, { ...cuerpo, nombre: 'Otro nombre' })).status).toBe(200);
    expect(await impuestoDe(r.body.id)).toBe('gravado_isv_especial');
    const mal = await H.json.post(admin, `/inventario/${r.body.id}`, { ...cuerpo, impuesto_id: imp.no_gravado });
    expect(mal.status).toBe(422);
    expect(mal.body.error).toMatch(/registrado/);
  });
});

describe('el asistente inicial', () => {
  // Si falla: un cliente nuevo que es contribuyente arrancaría vendiendo sin ISV y nadie lo notaría.
  test('pregunta si el negocio está registrado en el SAR y no deja seguir sin responder', async () => {
    await B.consulta("UPDATE configuracion_negocio SET onboarding_completado = FALSE, onboarding_paso = 2; UPDATE usuarios SET onboarding_pendiente = TRUE WHERE usuario = 'admin'");
    await H.json.put(admin, '/configuracion/regimen', { regimen: 'no_registrado' });
    const datos = { rtn: '08011999000001', direccion: 'Calle de prueba 1', telefono: '22220000', correo: 'pruebas@example.com' };
    const enviar = (extra) => admin.post('/onboarding/2').type('form').send({ ...datos, ...extra });
    const sin = await enviar({});
    expect(sin.status).toBe(422);
    expect(sin.text).toMatch(/registrado en el SAR/);
    expect((await enviar({ regimen: 'registrado' })).status).toBe(302);
    expect(await B.valor('SELECT regimen_fiscal FROM configuracion_negocio')).toBe('registrado');
    expect((await enviar({ regimen: 'registrado' })).status).toBe(302);                    // volver atrás y repetir no falla
    await B.consulta('UPDATE configuracion_negocio SET onboarding_completado = TRUE; UPDATE usuarios SET onboarding_pendiente = FALSE');
  });
});

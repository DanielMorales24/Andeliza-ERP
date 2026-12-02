// Foco: SEGURIDAD (Semana 8). Cabeceras en todas las respuestas, token de propiedad en cada página,
// política de privacidad pública y subida de imágenes con validación estricta, todo por HTTP como lo ve el navegador.
const B = require('../soporte/base');
const H = require('../soporte/http');

const TOKEN = '<meta name="verification" content="LEARN-CAP-0F81B0C6">';
// PNG real de 1 × 1 píxel
const PNG_VALIDO = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');

let admin;

beforeAll(async () => {
  await B.prepararBase();
  admin = await H.entrar('admin');
});
afterAll(async () => { await B.cerrar(); await H.cerrarApp(); });

function comprobarCabeceras(r) {
  expect(r.headers['x-content-type-options']).toBe('nosniff');
  expect(r.headers['x-frame-options']).toBe('DENY');
  expect(r.headers['content-security-policy']).toContain("frame-ancestors 'none'");
  expect(r.headers['referrer-policy']).toBe('strict-origin-when-cross-origin');
  expect(r.headers['permissions-policy']).toContain('camera=()');
  expect(r.headers['x-powered-by']).toBeUndefined();
}

describe('cabeceras de seguridad en todas las respuestas', () => {
  test.each([
    ['la pantalla de acceso', '/login', 200],
    ['la política de privacidad', '/privacidad', 200],
    ['un archivo estático', '/css/app.css', 200],
    ['la comprobación del despliegue', '/salud', 200],
    ['una página que no existe', '/no-existe', 404],
    ['una página protegida sin sesión (redirige al acceso)', '/facturas', 302],
  ])('%s (%s)', async (_caso, ruta, estado) => {
    const r = await H.request(H.app).get(ruta);
    expect(r.status).toBe(estado);
    comprobarCabeceras(r);
  });

  test('también en las respuestas JSON con sesión y en los errores de permiso', async () => {
    const vendedor = await H.entrar('vendedor');
    const r = await H.json.get(vendedor, '/finanzas/partidas/datos');
    expect(r.status).toBe(403);
    comprobarCabeceras(r);
  });

  test('HSTS solo cuando la petición llegó por HTTPS (en Vercel, detrás de su proxy)', async () => {
    const segura = await H.request(H.app).get('/login').set('X-Forwarded-Proto', 'https');
    expect(segura.headers['strict-transport-security']).toBe('max-age=31536000');
    const local = await H.request(H.app).get('/login');
    expect(local.headers['strict-transport-security']).toBeUndefined();
  });

  test('con la sesión abierta, las páginas no se guardan en la caché del navegador', async () => {
    const r = await admin.get('/facturas');
    expect(r.status).toBe(200);
    expect(r.headers['cache-control']).toBe('no-store');
  });
});

describe('token de propiedad de la aplicación', () => {
  test('está en la pantalla de acceso, que es lo primero que ve cualquiera', async () => {
    const r = await H.request(H.app).get('/login');
    expect(r.text).toContain(TOKEN);
  });

  test('está en las páginas con sesión y en las públicas', async () => {
    expect((await admin.get('/facturas')).text).toContain(TOKEN);
    expect((await H.request(H.app).get('/privacidad')).text).toContain(TOKEN);
    expect((await H.request(H.app).get('/no-existe')).text).toContain(TOKEN);
  });
});

describe('política de privacidad', () => {
  test('/privacidad es pública y nombra al negocio como responsable', async () => {
    const r = await H.request(H.app).get('/privacidad');
    expect(r.status).toBe(200);
    expect(r.text).toContain('<h1 class="font-titulo text-4xl font-semibold text-tinta">Política de Privacidad</h1>');
    expect(r.text).toContain('Negocio de Pruebas');
    expect(r.text).toContain('Volver a iniciar sesión');
    for (const seccion of ['Responsable de los datos', 'Datos que se registran', 'Para qué se usan', 'Con quién se comparten',
      'Cómo se protegen', 'Cookies', 'Cuánto tiempo se conservan', 'Derechos de las personas']) {
      expect(r.text).toContain(seccion);
    }
  });

  test('la pantalla de acceso la enlaza', async () => {
    const r = await H.request(H.app).get('/login');
    expect(r.text).toMatch(/<a href="\/privacidad"[^>]*>Política de Privacidad<\/a>/);
  });

  test('el pie de página de las pantallas con sesión la enlaza', async () => {
    const r = await admin.get('/facturas');
    expect(r.text).toMatch(/<footer[\s\S]*<a href="\/privacidad"[^>]*>Política de Privacidad<\/a>[\s\S]*<\/footer>/);
  });

  test('con la sesión abierta ofrece volver al sistema', async () => {
    const r = await admin.get('/privacidad');
    expect(r.status).toBe(200);
    expect(r.text).toContain('Volver al sistema');
  });
});

describe('acceso roto: nadie descarga el comprobante de una venta ajena cambiando el número en la dirección', () => {
  let ventaAjena;
  beforeAll(async () => {
    const supervisor = await H.entrar('supervisor');
    const r = await H.json.post(supervisor, '/pos/cobrar', {
      items: [{ producto_id: await B.idProducto('PRU-MED'), cantidad: 1 }], pendiente: false, metodo_pago: 'efectivo', clave: H.claveCobro(),
    });
    expect(r.status).toBe(201);
    ventaAjena = r.body.venta.id;
  });

  test('el vendedor (solo ve lo propio) recibe 404, sin confirmar que la venta existe', async () => {
    const vendedor = await H.entrar('vendedor');
    const r = await vendedor.get(`/facturas/${ventaAjena}/pdf`);
    expect(r.status).toBe(404);
    expect(r.headers['content-type']).not.toMatch(/pdf/);
  });

  test('quien sí puede ver todas las facturas lo descarga, y el PDF también lleva las cabeceras', async () => {
    const r = await admin.get(`/facturas/${ventaAjena}/pdf`);
    expect(r.status).toBe(200);
    expect(r.headers['content-type']).toMatch(/application\/pdf/);
    comprobarCabeceras(r);
  });
});

describe('inyección: lo que escribe la persona viaja como dato, nunca como SQL', () => {
  const ATAQUES = ["' OR 1=1 --", "'; DROP TABLE ventas; --", "%' UNION SELECT usuario, contrasena FROM usuarios --"];
  const tablas = () => B.valor("SELECT COUNT(*)::int FROM information_schema.tables WHERE table_schema = 'public'");

  test.each(ATAQUES)('la búsqueda de facturas trata %p como texto y no encuentra nada', async (ataque) => {
    const antes = { tablas: await tablas(), ventas: await B.valor('SELECT COUNT(*)::int FROM ventas') };
    const r = await H.json.get(admin, `/facturas/datos?desde=2000-01-01&q=${encodeURIComponent(ataque)}`);
    expect(r.status).toBe(200);
    expect(r.body.filas).toEqual([]);
    expect(await tablas()).toBe(antes.tablas);
    expect(await B.valor('SELECT COUNT(*)::int FROM ventas')).toBe(antes.ventas);
  });

  test.each(ATAQUES)('el libro diario trata %p como texto', async (ataque) => {
    const r = await H.json.get(admin, `/finanzas/partidas/datos?q=${encodeURIComponent(ataque)}&orden=${encodeURIComponent('asc; DROP TABLE partidas')}`);
    expect(r.status).toBe(200);
    expect(r.body.partidas).toEqual([]);
  });

  test('un tipo de documento que no está en la lista fija se rechaza (antes "constructor" daba error 500)', async () => {
    for (const origen of ['constructor', 'toString', 'gasto_id', "gasto; DROP TABLE gastos"]) {
      const r = await H.json.get(admin, `/finanzas/cxp/${encodeURIComponent(origen)}/1`);
      expect([origen, r.status, r.body.error]).toEqual([origen, 422, 'El tipo de documento no es válido.']);
    }
    const pago = await H.json.post(admin, '/finanzas/cxp/pagos', { origen: 'constructor', doc_id: 1, monto: 10, cuenta: 'caja' });
    expect(pago.status).toBe(422);
    expect(pago.body.error).toBe('El tipo de documento no es válido.');
  });
});

describe('subida del logo: validación estricta antes de llegar a Supabase', () => {
  const logoActual = () => B.valor('SELECT logo_url FROM configuracion_negocio WHERE id = 1');
  const cambiosDeNegocio = () => B.valor("SELECT COUNT(*)::int FROM auditoria WHERE accion = 'actualizar_negocio'");
  const subir = (contenido, nombre, tipo) => admin.put('/configuracion/negocio').set('Accept', 'application/json')
    .field('nombre', 'Negocio de Pruebas').attach('logo', contenido, { filename: nombre, contentType: tipo });

  let antes;
  beforeEach(async () => { antes = { logo: await logoActual(), cambios: await cambiosDeNegocio() }; });

  async function nadaCambio() {
    expect(await logoActual()).toBe(antes.logo);
    expect(await cambiosDeNegocio()).toBe(antes.cambios);
  }

  test('un SVG (puede llevar scripts) se rechaza por su tipo', async () => {
    const r = await subir(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"/>'), 'logo.svg', 'image/svg+xml');
    expect(r.status).toBe(422);
    expect(r.body.error).toMatch(/PNG o JPG/);
    await nadaCambio();
  });

  test('un HTML con script disfrazado de PNG se rechaza por su contenido', async () => {
    const r = await subir(Buffer.from('<html><script>alert(document.cookie)</script></html>'), 'logo.png', 'image/png');
    expect(r.status).toBe(422);
    expect(r.body.error).toMatch(/no es una imagen PNG válida/);
    await nadaCambio();
  });

  test('un archivo de exactamente 3000000 bytes se rechaza (debe pesar menos de 3 MB)', async () => {
    const r = await subir(Buffer.concat([PNG_VALIDO, Buffer.alloc(3000000 - PNG_VALIDO.length)]), 'logo.png', 'image/png');
    expect(r.status).toBe(422);
    expect(r.body.error).toBe('La imagen debe pesar menos de 3 MB.');
    await nadaCambio();
  });

  test('un archivo más grande lo corta multer antes de leerlo completo (413)', async () => {
    const r = await subir(Buffer.concat([PNG_VALIDO, Buffer.alloc(3000001 - PNG_VALIDO.length)]), 'logo.png', 'image/png');
    expect(r.status).toBe(413);
    expect(r.body.error).toBe('La imagen debe pesar menos de 3 MB.');
    await nadaCambio();
  });

  test('un PNG válido pasa la validación y recién entonces se intenta usar el almacenamiento', async () => {
    // En las pruebas no hay credenciales de Supabase: que falle en ESE paso demuestra que la validación se cumplió
    const r = await subir(PNG_VALIDO, 'logo.png', 'image/png');
    expect(r.status).toBe(422);
    expect(r.body.error).toMatch(/falta configurar SUPABASE_URL/);
    await nadaCambio();
  });
});

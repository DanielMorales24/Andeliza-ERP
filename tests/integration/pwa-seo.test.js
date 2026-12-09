// Foco: LISTO PARA EL MERCADO (Semana 9, issues 1 y 2). Aplicación instalable (manifiesto dinámico, íconos,
// Service Worker y pantalla sin conexión), metadatos para buscadores y redes, robots.txt, la página 404 propia
// (en HTML y en JSON) y /salud, todo por HTTP como lo ve el navegador.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const B = require('../soporte/base');
const H = require('../soporte/http');
const { dimensiones } = require('../../utils/imagen');

const TOKEN = '<meta name="verification" content="LEARN-CAP-0F81B0C6">';
const meta = (html, atributo, nombre) => {
  const m = new RegExp(`<meta ${atributo}="${nombre}" content="([^"]*)"`).exec(html);
  return m ? m[1] : null;
};
const enlace = (html, rel) => {
  const m = new RegExp(`<link rel="${rel}"[^>]*href="([^"]*)"`).exec(html);
  return m ? m[1] : null;
};
const publico = (ruta) => fs.readFileSync(path.join(__dirname, '..', '..', 'public', ruta));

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
}

describe('manifiesto dinámico (/manifest.json)', () => {
  test('lleva el nombre y el color del negocio de esta instancia', async () => {
    // Actuar
    const r = await H.request(H.app).get('/manifest.json');
    // Comprobar
    expect(r.status).toBe(200);
    expect(r.headers['content-type']).toMatch(/^application\/manifest\+json/);
    expect(r.headers['cache-control']).toBe('no-cache');
    comprobarCabeceras(r);
    const m = JSON.parse(r.text);
    expect(m.name).toBe('Negocio de Pruebas');
    expect(m.short_name.length).toBeLessThanOrEqual(12);
    expect(m.theme_color).toBe(await B.valor("SELECT COALESCE(color_primario, '#1E40AF') FROM configuracion_negocio WHERE id = 1"));
    expect(m).toMatchObject({ start_url: '/', scope: '/', display: 'standalone' });
  });

  test('si el negocio cambia de nombre, el manifiesto cambia sin volver a desplegar', async () => {
    await B.consulta("UPDATE configuracion_negocio SET nombre = 'JCL Sport' WHERE id = 1");
    try {
      const m = JSON.parse((await H.request(H.app).get('/manifest.json')).text);
      expect([m.name, m.short_name]).toEqual(['JCL Sport', 'JCL Sport']);
    } finally {
      await B.consulta("UPDATE configuracion_negocio SET nombre = 'Negocio de Pruebas' WHERE id = 1");
    }
  });

  test('cada ícono existe, es PNG y mide exactamente lo que declara', async () => {
    const m = JSON.parse((await H.request(H.app).get('/manifest.json')).text);
    expect(m.icons.length).toBe(3);
    for (const icono of m.icons) {
      const r = await H.request(H.app).get(icono.src).buffer(true);
      expect([icono.src, r.status, r.headers['content-type']]).toEqual([icono.src, 200, 'image/png']);
      const d = dimensiones(r.body);
      expect(`${d.ancho}x${d.alto}`).toBe(icono.sizes);
    }
  });
});

describe('Service Worker y pantalla sin conexión', () => {
  test('/sw.js se sirve como JavaScript, con las cabeceras de seguridad y sin caché larga', async () => {
    const r = await H.request(H.app).get('/sw.js');
    expect(r.status).toBe(200);
    expect(r.headers['content-type']).toMatch(/javascript/);
    expect(r.headers['cache-control']).toBe('public, max-age=0');
    comprobarCabeceras(r);
    expect(r.text).toContain("RUTAS_PRIVADAS");
  });

  test('/offline es pública, no depende de ningún CDN y lleva el token de propiedad', async () => {
    const r = await H.request(H.app).get('/offline');
    expect(r.status).toBe(200);
    comprobarCabeceras(r);
    expect(r.text).toContain('Sin conexión a internet');
    expect(r.text).toContain('Negocio de Pruebas');
    expect(r.text).toContain(TOKEN);
    expect(r.text).toContain('<meta name="robots" content="noindex">');
    for (const cdn of ['cdn.tailwindcss.com', 'cdn.jsdelivr.net', 'fonts.googleapis.com']) expect(r.text).not.toContain(cdn);
  });

  test('con sesión abierta /offline se puede guardar (no-cache), a diferencia de las páginas privadas (no-store)', async () => {
    expect((await admin.get('/offline')).headers['cache-control']).toBe('no-cache');
    expect((await admin.get('/pos')).headers['cache-control']).toBe('no-store');
  });

  test('cada página registra el Service Worker y enlaza el manifiesto', async () => {
    for (const r of [await H.request(H.app).get('/login'), await admin.get('/pos')]) {
      expect(r.text).toContain("navigator.serviceWorker.register('/sw.js')");
      expect(enlace(r.text, 'manifest')).toBe('/manifest.json');
    }
  });
});

describe('recursos versionados por la huella de su contenido', () => {
  test('todo el CSS y el JavaScript propios de una página llevan ?v=<huella>', async () => {
    const html = (await admin.get('/pos')).text;
    const locales = [...html.matchAll(/(?:src|href)="(\/(?:js|css)\/[^"]+)"/g)].map((m) => m[1]);
    expect(locales.length).toBeGreaterThanOrEqual(3);   // app.css, ui.js y pos.js
    expect(locales.filter((u) => !/\?v=[0-9a-f]{10}$/.test(u))).toEqual([]);
  });

  test('la huella es la del contenido real del archivo', async () => {
    const html = (await H.request(H.app).get('/login')).text;
    const huella = crypto.createHash('sha256').update(publico('css/app.css')).digest('hex').slice(0, 10);
    expect(html).toContain(`href="/css/app.css?v=${huella}"`);
  });

  test('la dirección con versión sirve el mismo archivo', async () => {
    const r = await H.request(H.app).get('/js/ui.js?v=0123456789');
    expect(r.status).toBe(200);
    expect(r.text).toBe(publico('js/ui.js').toString('utf8'));
  });
});

describe('SEO: metadatos para buscadores y redes sociales', () => {
  test('la pantalla de acceso tiene su descripción y la vista previa de Open Graph', async () => {
    const html = (await H.request(H.app).get('/login')).text;
    expect(meta(html, 'name', 'description')).toMatch(/^Acceso al sistema de gestión de Negocio de Pruebas/);
    expect(meta(html, 'property', 'og:title')).toBe('Iniciar sesión | Negocio de Pruebas');
    expect(meta(html, 'property', 'og:description')).toBe(meta(html, 'name', 'description'));
    expect(meta(html, 'property', 'og:site_name')).toBe('Negocio de Pruebas');
    expect(meta(html, 'property', 'og:type')).toBe('website');
    expect(meta(html, 'property', 'og:locale')).toBe('es_HN');
    expect(meta(html, 'name', 'twitter:card')).toBe('summary_large_image');
    expect(meta(html, 'name', 'robots')).toBeNull();   // la de acceso sí se puede indexar
  });

  test('og:image y og:url son direcciones absolutas (WhatsApp y Facebook no aceptan relativas)', async () => {
    const html = (await H.request(H.app).get('/login')).text;
    expect(meta(html, 'property', 'og:url')).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/login$/);
    expect(meta(html, 'property', 'og:image')).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/icons\/og-image\.png\?v=[0-9a-f]{10}$/);
    const d = dimensiones(publico('icons/og-image.png'));
    expect([d.ancho, d.alto]).toEqual([1200, 630]);
  });

  test('detrás del proxy de Vercel (HTTPS) las direcciones salen con https', async () => {
    const html = (await H.request(H.app).get('/login').set('X-Forwarded-Proto', 'https')).text;
    expect(meta(html, 'property', 'og:image')).toMatch(/^https:\/\//);
  });

  test('la política de privacidad tiene su propia descripción', async () => {
    const html = (await H.request(H.app).get('/privacidad')).text;
    expect(meta(html, 'name', 'description')).toMatch(/^Política de privacidad de Negocio de Pruebas/);
  });

  test('favicon, ícono de Apple y color del navegador con la paleta del negocio', async () => {
    const html = (await H.request(H.app).get('/login')).text;
    expect(enlace(html, 'icon')).toMatch(/^\/favicon\.ico\?v=[0-9a-f]{10}$/);
    expect(enlace(html, 'apple-touch-icon')).toMatch(/^\/icons\/apple-touch-icon\.png\?v=/);
    expect(meta(html, 'name', 'theme-color')).toBe('#1E40AF');
    const r = await H.request(H.app).get('/favicon.ico');
    expect([r.status, r.headers['content-type']]).toEqual([200, 'image/x-icon']);
  });

  test('robots.txt deja ver solo lo público', async () => {
    const r = await H.request(H.app).get('/robots.txt');
    expect(r.status).toBe(200);
    expect(r.headers['content-type']).toMatch(/^text\/plain/);
    expect(r.text).toMatch(/^User-agent: \*$/m);
    expect(r.text).toMatch(/^Allow: \/login$/m);
    expect(r.text).toMatch(/^Allow: \/privacidad$/m);
    expect(r.text).toMatch(/^Disallow: \/$/m);
  });
});

describe('página 404 propia', () => {
  test('sin sesión: explica, muestra la dirección pedida, ofrece iniciar sesión y pide no indexarse', async () => {
    const r = await H.request(H.app).get('/no-existe?x=1');
    expect(r.status).toBe(404);
    comprobarCabeceras(r);
    expect(r.text).toContain('Esta página no existe');
    expect(r.text).toMatch(/id="ruta-pedida">\/no-existe<\/p>/);   // sin la consulta (?x=1)
    expect(r.text).toContain('>Iniciar sesión</a>');
    expect(r.text).not.toContain('>Ir al inicio</a>');
    expect(meta(r.text, 'name', 'robots')).toBe('noindex');
    expect(r.text).toContain(TOKEN);
  });

  test('con sesión: ofrece ir al inicio', async () => {
    const r = await admin.get('/no-existe');
    expect(r.status).toBe(404);
    expect(r.text).toContain('>Ir al inicio</a>');
  });

  test('a un fetch le responde JSON, no una página', async () => {
    const r = await H.request(H.app).get('/api/no-existe').set('Accept', 'application/json');
    expect(r.status).toBe(404);
    expect(r.headers['content-type']).toMatch(/^application\/json/);
    expect(r.body).toEqual({ error: 'No se encontró lo que buscas.' });
  });

  test('un producto que no existe usa la misma página (y JSON si lo pide un fetch)', async () => {
    const html = await admin.get('/inventario/999999/editar');
    expect(html.status).toBe(404);
    expect(html.text).toContain('Esta página no existe');
    const json = await H.json.get(admin, '/inventario/999999/editar');
    expect([json.status, json.body]).toEqual([404, { error: 'No se encontró el producto.' }]);
  });

  test('la dirección pedida se muestra escapada (no se puede inyectar HTML)', async () => {
    const r = await H.request(H.app).get('/"><b>hola</b>');
    expect(r.status).toBe(404);
    expect(r.text).not.toContain('<b>hola</b>');
  });
});

describe('/salud se mantiene', () => {
  test('responde ok con la base conectada', async () => {
    const r = await H.request(H.app).get('/salud');
    expect(r.status).toBe(200);
    expect(r.body).toEqual({ ok: true, base_de_datos: 'conectada' });
  });
});

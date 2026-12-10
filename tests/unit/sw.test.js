// Foco: SERVICE WORKER (Semana 9). La regla de oro: nada privado termina en la caché del dispositivo.
// public/sw.js decide qué hacer con cada petición en funciones puras; aquí se prueban sin navegador.
const SW = require('../../public/sw');
const { modulos } = require('../../modulos');

const ORIGEN = 'https://andeliza-jcl-sport.vercel.app';
const decidir = (ruta, metodo = 'GET', origen = ORIGEN) => SW.estrategia(new URL(ruta, origen), metodo, ORIGEN);

describe('rutas privadas: siempre al servidor y jamás a la caché', () => {
  test.each([
    '/pos', '/pos/catalogo', '/finanzas', '/finanzas/cxc/datos', '/api', '/api/lo-que-sea',
    '/facturas', '/facturas/12/pdf', '/facturas/12/pdf?descargar=1', '/estadisticas/exportar?periodo=mes',
    '/estadisticas/datos', '/inventario/3/editar', '/configuracion/usuarios', '/perfil/actividad',
    '/onboarding', '/cambiar-contrasena', '/clientes', '/proveedores', '/categorias', '/',
  ])('%s es privada', (ruta) => {
    expect(decidir(ruta)).toBe('privada');
  });

  test('cada módulo del menú (modulos.js) está en la lista negra: un módulo nuevo no se puede olvidar', () => {
    const fuera = modulos.map((m) => m.ruta).filter((ruta) => decidir(ruta) !== 'privada');
    expect(fuera).toEqual([]);
  });

  test('se compara por segmento: "/posventa" no es "/pos"', () => {
    expect(decidir('/posventa')).toBe('solo-red');
    expect(decidir('/finanzas-publicas')).toBe('solo-red');
  });

  test('la lista negra manda sobre todo lo demás (aunque la dirección parezca un recurso)', () => {
    expect(decidir('/pos/js/algo.js')).toBe('privada');
  });
});

describe('recursos estáticos: cache-primero', () => {
  test.each(['/css/app.css?v=af5e5d2d54', '/js/pos.js?v=0123456789', '/js/ui.js', '/img/logo.png', '/icons/icon-192.png', '/favicon.ico'])('%s', (ruta) => {
    expect(decidir(ruta)).toBe('cache-primero');
  });
});

describe('páginas públicas y el resto', () => {
  test('la lista blanca (offline y privacidad) va con red-primero', () => {
    expect(SW.PAGINAS_PUBLICAS).toEqual(['/offline', '/privacidad']);
    expect(decidir('/offline')).toBe('red-primero');
    expect(decidir('/privacidad')).toBe('red-primero');
  });

  test('el acceso, la recuperación y el manifiesto van a la red sin guardarse', () => {
    for (const ruta of ['/login', '/recuperar', '/manifest.json', '/robots.txt', '/salud']) expect(decidir(ruta)).toBe('solo-red');
  });

  test('ninguna página pública es a la vez privada', () => {
    expect(SW.PAGINAS_PUBLICAS.filter(SW.esPrivada)).toEqual([]);
  });
});

describe('lo que el Service Worker no toca', () => {
  test.each([['POST', '/pos/cobrar'], ['POST', '/login'], ['PUT', '/configuracion/negocio'], ['PATCH', '/facturas/1/pagada'], ['POST', '/logout']])('%s %s', (metodo, ruta) => {
    expect(decidir(ruta, metodo)).toBe('ignorar');
  });

  test('lo de otros dominios (CDN, Supabase) lo maneja el navegador como siempre', () => {
    expect(decidir('https://cdn.jsdelivr.net/npm/alpinejs@3.17.5/dist/cdn.min.js', 'GET', 'https://cdn.jsdelivr.net')).toBe('ignorar');
    expect(decidir('https://abc.supabase.co/storage/v1/object/public/productos/x.jpg', 'GET', 'https://abc.supabase.co')).toBe('ignorar');
  });

  test('el propio sw.js no pasa por la caché', () => {
    expect(decidir('/sw.js')).toBe('ignorar');
  });
});

describe('tercer candado: qué respuesta se puede guardar', () => {
  const respuesta = ({ status = 200, type = 'basic', redirected = false, cacheControl = 'public, max-age=0' } = {}) => ({
    status, type, redirected, headers: { get: (n) => (n.toLowerCase() === 'cache-control' ? cacheControl : null) },
  });

  test('un recurso público normal sí', () => {
    expect(SW.sePuedeGuardar(respuesta())).toBe(true);
    expect(SW.sePuedeGuardar(respuesta({ cacheControl: 'no-cache' }))).toBe(true);
    expect(SW.sePuedeGuardar(respuesta({ cacheControl: null }))).toBe(true);
  });

  test.each([
    ['con sesión (no-store)', { cacheControl: 'no-store' }],
    ['un PDF o un CSV (private, no-store)', { cacheControl: 'private, no-store' }],
    ['marcada private', { cacheControl: 'Private' }],
    ['un error 404', { status: 404 }],
    ['un error 500', { status: 500 }],
    ['opaca (de otro dominio)', { type: 'opaque' }],
    ['redirigida (p. ej. al acceso)', { redirected: true }],
  ])('%s, no', (_caso, datos) => {
    expect(SW.sePuedeGuardar(respuesta(datos))).toBe(false);
  });

  test('sin respuesta, no', () => {
    expect(SW.sePuedeGuardar(null)).toBe(false);
  });
});

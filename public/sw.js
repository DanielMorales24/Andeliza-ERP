// Service Worker de Andeliza ERP (Semana 9): hace la aplicación instalable y, sin conexión, muestra una
// pantalla propia (/offline) en lugar del error del navegador.
//
// REGLA DE ORO: nunca se guarda en este dispositivo una página ni un dato privado. Las ventas, los clientes y
// las cuentas solo viven en el servidor (la Semana 8 ya impide que el navegador guarde las páginas con sesión).
//
// Estrategia según la dirección (función estrategia, más abajo):
//   cache-primero  /css, /js, /img, /icons y /favicon.ico. Los de /css y /js llegan con ?v=<huella del contenido>
//                  (asset() de utils/assets.js): una versión nueva es otra dirección, así que nunca se sirve JavaScript viejo,
//                  y al guardar una versión se borran las anteriores del mismo archivo. Los que no traen versión
//                  se sirven de la caché y se actualizan en segundo plano.
//   red-primero    las páginas públicas de la lista blanca (/offline y /privacidad): primero el servidor y, sin red, la copia.
//   privada        /pos, /finanzas, /api y los demás módulos: siempre el servidor y jamás se guardan.
//   solo-red       el resto (acceso, recuperación, manifiesto...): el servidor, sin guardar nada.
//   ignorar        lo que no es GET o es de otro dominio (CDN, Supabase): el navegador lo maneja como siempre.
// Una navegación privada o solo-red que falla por falta de red recibe la pantalla /offline.
//
// Tres candados para que nada privado termine en la caché:
//   1. Solo se guardan los recursos estáticos y las páginas de la lista blanca.
//   2. Las rutas privadas están además en una lista negra explícita que manda sobre todo lo demás.
//   3. Nunca se guarda una respuesta con Cache-Control no-store o private, redirigida, distinta de 200 u opaca.
// Si se agrega un módulo nuevo, queda fuera de la caché por el candado 1 aunque nadie lo agregue a la lista negra
// (tests/unit/sw.test.js comprueba además que cada módulo de modulos.js esté en ella).

const VERSION = 'semana9-v1';
const CACHE_RECURSOS = 'andeliza-recursos-' + VERSION;
const CACHE_PAGINAS = 'andeliza-paginas-' + VERSION;
const PAGINA_OFFLINE = '/offline';

const PAGINAS_PUBLICAS = ['/offline', '/privacidad'];
const RUTAS_PRIVADAS = [
  '/pos', '/finanzas', '/api', '/facturas', '/inventario', '/categorias', '/clientes', '/proveedores',
  '/configuracion', '/estadisticas', '/perfil', '/onboarding', '/cambiar-contrasena', '/logout',
];
const PREFIJOS_RECURSOS = ['/css/', '/js/', '/img/', '/icons/'];
const RECURSOS_SUELTOS = ['/favicon.ico'];
// Lo que hace falta para mostrar la pantalla sin conexión (offline.ejs usa estas direcciones sin versión)
const PRECARGA_RECURSOS = ['/icons/icon-192.png', '/favicon.ico'];

// ¿Es de una ruta privada? "/" es el panel de inicio. "/posventa" no es "/pos": se compara por segmento.
function esPrivada(ruta) {
  if (ruta === '/') return true;
  return RUTAS_PRIVADAS.some(function (p) { return ruta === p || ruta.indexOf(p + '/') === 0; });
}

function esRecurso(ruta) {
  return RECURSOS_SUELTOS.indexOf(ruta) !== -1 || PREFIJOS_RECURSOS.some(function (p) { return ruta.indexOf(p) === 0; });
}

// Qué hacer con una petición: 'ignorar', 'privada', 'cache-primero', 'red-primero' o 'solo-red'
function estrategia(url, metodo, origenPropio) {
  if (metodo !== 'GET' || url.origin !== origenPropio) return 'ignorar';
  const ruta = url.pathname;
  if (ruta === '/sw.js') return 'ignorar';
  if (esPrivada(ruta)) return 'privada';                 // la lista negra manda sobre todo lo demás
  if (esRecurso(ruta)) return 'cache-primero';
  if (PAGINAS_PUBLICAS.indexOf(ruta) !== -1) return 'red-primero';
  return 'solo-red';
}

// ¿Se puede guardar esta respuesta? (tercer candado)
function sePuedeGuardar(respuesta) {
  if (!respuesta || respuesta.status !== 200 || respuesta.type !== 'basic' || respuesta.redirected) return false;
  const control = String(respuesta.headers.get('Cache-Control') || '').toLowerCase();
  return !/no-store|private/.test(control);
}

// ---------------------------------------------------------------------------------------------
// Lo que sigue solo corre dentro del navegador (en Node, las pruebas importan las funciones de arriba)
// ---------------------------------------------------------------------------------------------
async function paginaOffline() {
  return (await caches.match(PAGINA_OFFLINE, { ignoreVary: true }))
    || new Response('<!doctype html><meta charset="utf-8"><title>Sin conexión</title><p>No hay conexión a internet. Intenta de nuevo en un momento.</p>',
      { status: 503, headers: { 'Content-Type': 'text/html; charset=utf-8' } });
}

// Guarda un recurso y borra las otras versiones del mismo archivo (?v= distinto)
async function guardarRecurso(peticion, respuesta) {
  const cache = await caches.open(CACHE_RECURSOS);
  const url = new URL(peticion.url);
  const claves = await cache.keys();
  await Promise.all(claves
    .filter(function (k) { const u = new URL(k.url); return u.pathname === url.pathname && u.search !== url.search; })
    .map(function (k) { return cache.delete(k); }));
  await cache.put(peticion, respuesta);
}

async function cachePrimero(evento) {
  const peticion = evento.request;
  const guardada = await caches.match(peticion, { ignoreVary: true });
  const versionado = new URL(peticion.url).searchParams.has('v');
  if (guardada && versionado) return guardada;   // con huella: el contenido de esa dirección nunca cambia

  const deLaRed = fetch(peticion).then(async function (respuesta) {
    if (sePuedeGuardar(respuesta)) await guardarRecurso(peticion, respuesta.clone());
    return respuesta;
  });
  if (guardada) {
    evento.waitUntil(deLaRed.catch(function () { /* sin red: se queda la copia */ }));
    return guardada;
  }
  return deLaRed;
}

async function redPrimero(peticion) {
  try {
    const respuesta = await fetch(peticion);
    if (sePuedeGuardar(respuesta)) {
      const cache = await caches.open(CACHE_PAGINAS);
      await cache.put(peticion, respuesta.clone());
    }
    return respuesta;
  } catch (_) {
    return (await caches.match(peticion, { ignoreVary: true })) || paginaOffline();
  }
}

async function soloRed(peticion) {
  try {
    return await fetch(peticion);
  } catch (_) {
    return paginaOffline();
  }
}

if (typeof self !== 'undefined' && typeof self.addEventListener === 'function' && typeof caches !== 'undefined') {
  self.addEventListener('install', function (evento) {
    evento.waitUntil(
      caches.open(CACHE_PAGINAS)
        .then(function (cache) { return cache.add(new Request(PAGINA_OFFLINE, { cache: 'reload' })); })
        .then(function () { return caches.open(CACHE_RECURSOS); })
        .then(function (cache) { return cache.addAll(PRECARGA_RECURSOS); })
        .then(function () { return self.skipWaiting(); })
    );
  });

  // Al activarse una versión nueva se borran las cachés de las anteriores
  self.addEventListener('activate', function (evento) {
    evento.waitUntil(
      caches.keys()
        .then(function (nombres) {
          return Promise.all(nombres
            .filter(function (n) { return n.indexOf('andeliza-') === 0 && n !== CACHE_RECURSOS && n !== CACHE_PAGINAS; })
            .map(function (n) { return caches.delete(n); }));
        })
        .then(function () { return self.clients.claim(); })
    );
  });

  self.addEventListener('fetch', function (evento) {
    const peticion = evento.request;
    const tipo = estrategia(new URL(peticion.url), peticion.method, self.location.origin);
    if (tipo === 'ignorar') return;
    if (tipo === 'cache-primero') { evento.respondWith(cachePrimero(evento)); return; }
    if (tipo === 'red-primero') { evento.respondWith(redPrimero(peticion)); return; }
    // privada y solo-red: directo al servidor. Solo una navegación sin red recibe la pantalla offline;
    // las llamadas de datos (fetch de JSON, PDF) ni se tocan: la pantalla ya muestra su propio error de red.
    if (peticion.mode === 'navigate') evento.respondWith(soloRed(peticion));
  });
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    estrategia, esPrivada, esRecurso, sePuedeGuardar,
    PAGINAS_PUBLICAS, RUTAS_PRIVADAS, PREFIJOS_RECURSOS, PAGINA_OFFLINE, VERSION,
  };
}

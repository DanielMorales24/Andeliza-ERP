// Trabajo que sigue DESPUÉS de responder (Semana 9): el aviso por Telegram de una venta no hace esperar a la caja.
//
// En un servidor normal, una promesa sin await simplemente termina después. En Vercel, la función puede
// congelarse en cuanto se envía la respuesta y la promesa quedaría a medias. Vercel ofrece waitUntil para
// eso: lo publica en un contexto global (Symbol.for('@vercel/request-context')), que es lo mismo que lee el
// paquete @vercel/functions. Se usa directamente, sin agregar ese paquete (regla de la semana: cero
// dependencias nuevas). Fuera de Vercel (local y pruebas) ese contexto no existe y la promesa corre sola.
//
// Nunca lanza: un error del trabajo queda en los logs con el prefijo [segundo-plano].
const { motivo } = require('./errores');

const CONTEXTO_VERCEL = Symbol.for('@vercel/request-context');

function enSegundoPlano(trabajo) {
  const promesa = Promise.resolve()
    .then(() => (typeof trabajo === 'function' ? trabajo() : trabajo))
    .catch((err) => console.error('[segundo-plano] falló una tarea después de responder:', motivo(err)));
  try {
    const contexto = globalThis[CONTEXTO_VERCEL];
    const peticion = contexto && typeof contexto.get === 'function' ? contexto.get() : null;
    if (peticion && typeof peticion.waitUntil === 'function') peticion.waitUntil(promesa);
  } catch (_) { /* sin el contexto de Vercel: la promesa sigue igual */ }
  return promesa;
}

module.exports = { enSegundoPlano };

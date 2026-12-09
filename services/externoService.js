// Integración externa (Semana 9): tipo de cambio de referencia del dólar a la moneda del negocio.
//
// Proveedor: ExchangeRate-API, acceso abierto (https://www.exchangerate-api.com/docs/free). No pide llave,
// actualiza una vez al día y sus términos piden mostrar la atribución (la muestra el panel de inicio).
// Es un dato de REFERENCIA: la tasa oficial en Honduras la publica el Banco Central (BCH).
//
// Reglas, para que un servicio ajeno nunca tumbe la aplicación:
//   - fetch nativo de Node con un tiempo límite (3 s): si el proveedor no responde, la página no espera más.
//   - try/catch en todo el camino: ante cualquier falla se devuelve null y el panel simplemente no muestra la tarjeta.
//   - Caché en memoria de 6 h: una consulta sirve a todas las monedas y a todas las visitas. Si la consulta
//     falla, se reintenta en 10 min (no se insiste en cada visita) y, mientras, se sigue mostrando el último
//     dato bueno con su fecha. Dos visitas al mismo tiempo comparten la misma consulta.
//   - La consulta no lleva ningún dato del negocio ni de las personas: es un GET a una dirección fija.
//   - Con TIPO_CAMBIO_DESACTIVADO=1 no se consulta nada (las pruebas lo usan para no depender de internet).
const URL_API = process.env.TIPO_CAMBIO_URL || 'https://open.er-api.com/v6/latest/USD';
const TIEMPO_LIMITE_MS = 3000;
const VIGENCIA_MS = 6 * 60 * 60 * 1000;
const REINTENTO_MS = 10 * 60 * 1000;

// Moneda del negocio (clave del catálogo maestro, client.config.js) -> código ISO 4217.
// El dólar no tiene tarjeta: sería 1 = 1.
const CODIGOS = { L: 'HNL', Q: 'GTQ', '₡': 'CRC', 'C$': 'NIO' };

const FUENTE = { nombre: 'ExchangeRate-API', url: 'https://www.exchangerate-api.com' };

let cache = { datos: null, hasta: 0 };   // datos: { tasas, actualizado } de la última consulta buena
let enCurso = null;                      // la consulta que está corriendo (para no repetirla)

const desactivado = () => process.env.TIPO_CAMBIO_DESACTIVADO === '1';

// Una consulta al proveedor. Lanza si algo sale mal; quien la llama decide qué hacer.
async function consultar(fetchFn) {
  const control = new AbortController();
  const temporizador = setTimeout(() => control.abort(), TIEMPO_LIMITE_MS);
  try {
    const respuesta = await fetchFn(URL_API, { signal: control.signal, headers: { Accept: 'application/json' } });
    if (!respuesta.ok) throw new Error(`respondió ${respuesta.status}`);
    const cuerpo = await respuesta.json();
    if (!cuerpo || cuerpo.result !== 'success' || !cuerpo.rates || typeof cuerpo.rates !== 'object') {
      throw new Error('la respuesta no tiene el formato esperado');
    }
    const segundos = Number(cuerpo.time_last_update_unix);
    return { tasas: cuerpo.rates, actualizado: Number.isFinite(segundos) && segundos > 0 ? new Date(segundos * 1000) : null };
  } finally {
    clearTimeout(temporizador);
  }
}

// Pone al día la caché si venció. Nunca lanza.
async function refrescar(fetchFn, ahora) {
  if (cache.hasta > ahora) return;
  if (!enCurso) {
    enCurso = consultar(fetchFn)
      .then((datos) => { cache = { datos, hasta: ahora + VIGENCIA_MS }; })
      .catch((err) => {
        const motivo = err && err.name === 'AbortError' ? `no respondió en ${TIEMPO_LIMITE_MS / 1000} s` : (err && err.message) || 'error desconocido';
        console.error('[externo] no se pudo consultar el tipo de cambio:', motivo);
        cache = { datos: cache.datos, hasta: ahora + REINTENTO_MS };   // se conserva el último dato bueno
      })
      .finally(() => { enCurso = null; });
  }
  await enCurso;
}

// Tipo de cambio del dólar a la moneda del negocio, o null si no aplica o no está disponible.
//   { de: 'USD', a: 'HNL', moneda: 'L', tasa: 26.8761, actualizado: Date, fuente: { nombre, url } }
// opciones.fetch y opciones.ahora existen para las pruebas (simulan el proveedor y el reloj).
async function tipoCambio(moneda, opciones = {}) {
  try {
    const codigo = CODIGOS[moneda];
    if (!codigo || desactivado()) return null;
    const fetchFn = opciones.fetch || globalThis.fetch;
    if (typeof fetchFn !== 'function') return null;
    await refrescar(fetchFn, opciones.ahora || Date.now());
    const datos = cache.datos;
    if (!datos) return null;
    const tasa = Number(datos.tasas[codigo]);
    if (!Number.isFinite(tasa) || tasa <= 0) return null;
    return { de: 'USD', a: codigo, moneda, tasa: Math.round(tasa * 10000) / 10000, actualizado: datos.actualizado, fuente: FUENTE };
  } catch (err) {
    console.error('[externo] error inesperado con el tipo de cambio:', err && err.message);
    return null;
  }
}

// Solo para las pruebas: vacía la caché
function reiniciar() {
  cache = { datos: null, hasta: 0 };
  enCurso = null;
}

module.exports = { tipoCambio, reiniciar, CODIGOS, FUENTE, VIGENCIA_MS, REINTENTO_MS, TIEMPO_LIMITE_MS, URL_API };

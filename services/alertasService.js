// Alerta de base caída por Telegram (Semana 9). Llega por dos caminos y comparte una sola espera entre alertas:
//
//   1. Sin cron (vigilarFalla): db.js avisa cuando una consulta real NO PUDO ALCANZAR la base (utils/errores.js →
//      esFallaDeConexion). No hace falta ningún servicio externo ni configurar nada más que el bot. Para no alertar
//      por una falla pasajera (un corte de un segundo), espera 2 s y vuelve a probar la base; solo si sigue sin
//      responder, alerta. Si llegan muchas fallas a la vez (todas las peticiones fallan), se comprueba una sola vez.
//      Límite: solo se entera si alguien está usando el sistema. Si nadie lo usa, la caída no afecta a nadie todavía.
//   2. Con cron (controllers/monitoreo.js, GET /api/cron/salud): GitHub Actions la llama cada 5 minutos
//      (.github/workflows/cron-salud.yml) y se entera aunque nadie esté usando el sistema.
//
// La alerta va a TELEGRAM_CHAT_ID_ALERTAS. Con la base caída no se puede leer a quién más avisar, así que ese chat
// se configura en Vercel. Entre una alerta y la siguiente pasan al menos 30 minutos (en la memoria de la instancia:
// si Vercel atiende con otra, puede llegar alguna de más). Nunca lanza.
const db = require('../db');
const Telegram = require('./telegramService');
const { fechaHora } = require('../utils/formato');
const { motivo } = require('../utils/errores');

const ESPERA_ENTRE_ALERTAS_MS = 30 * 60 * 1000;
const ESPERA_ANTES_DE_CONFIRMAR_MS = 2000;
const LIMITE_BASE_MS = 5000;

let ultimaAlerta = 0;    // cuándo se envió la última alerta (en esta instancia)
let confirmando = null;  // la comprobación en curso del camino sin cron
let enviando = null;     // la alerta que está saliendo (los dos caminos pueden detectar la misma caída a la vez)

const chatDeAlertas = () => String(process.env.TELEGRAM_CHAT_ID_ALERTAS || '').trim();
const configurada = () => Telegram.configurado() && chatDeAlertas() !== '';
const enEspera = (ahora) => Boolean(ultimaAlerta) && ahora - ultimaAlerta < ESPERA_ENTRE_ALERTAS_MS;

// Con la base caída no se puede leer el nombre del negocio: la instancia se nombra por su dirección.
// URL_PUBLICA si existe; si no, el dominio de la petición (el cron) o el de producción que pone Vercel.
function nombreInstancia(host) {
  const publica = String(process.env.URL_PUBLICA || '').trim();
  try {
    if (publica) return new URL(publica).host;
  } catch (_) { /* URL_PUBLICA mal escrita: se sigue con lo demás */ }
  const vercel = String(process.env.VERCEL_PROJECT_PRODUCTION_URL || process.env.VERCEL_URL || '').trim();
  return host || vercel || 'una instancia sin nombre';
}

// La base responde, o lanza. Con límite: una base colgada no deja la petición abierta.
async function comprobarBase() {
  let temporizador;
  const limite = new Promise((_, rechazar) => {
    temporizador = setTimeout(() => rechazar(new Error(`no respondió en ${LIMITE_BASE_MS / 1000} s`)), LIMITE_BASE_MS);
  });
  try {
    await Promise.race([db.query('SELECT 1'), limite]);
  } finally {
    clearTimeout(temporizador);
  }
}

// 'enviada', 'en espera' (hubo una hace menos de 30 min), 'no enviada' (Telegram falló) o 'sin configurar'
async function alertarBaseCaida(instancia, ahora = Date.now()) {
  try {
    if (!configurada()) return 'sin configurar';
    if (enviando) { await enviando; return 'en espera'; }
    if (enEspera(ahora)) return 'en espera';
    const texto = `⚠️ ALERTA: Andeliza ERP en ${instancia} ha perdido conexión con la base de datos. Revisa Vercel/Supabase.\n\nDetectado: ${fechaHora(new Date(ahora))}`;
    enviando = Telegram.enviarMensaje(chatDeAlertas(), texto);
    const enviada = await enviando;
    if (enviada) ultimaAlerta = ahora;
    return enviada ? 'enviada' : 'no enviada';
  } catch (err) {
    console.error('[monitoreo] no se pudo alertar:', motivo(err));
    return 'no enviada';
  } finally {
    enviando = null;
  }
}

// Camino sin cron: db.js avisó que una consulta no alcanzó la base. Devuelve la promesa de la comprobación (o null
// si no hay nada que hacer): 'pasajera' si la base volvió a responder, o el resultado de alertarBaseCaida.
function vigilarFalla() {
  if (!configurada() || enEspera(Date.now()) || confirmando) return null;
  confirmando = (async () => {
    await new Promise((r) => setTimeout(r, ESPERA_ANTES_DE_CONFIRMAR_MS));
    try {
      await comprobarBase();
      return 'pasajera';
    } catch (err) {
      console.error('[monitoreo] la base no responde (detectado en una petición):', motivo(err));
      return alertarBaseCaida(nombreInstancia(), Date.now());
    }
  })().finally(() => { confirmando = null; });
  return confirmando;
}

// Solo para las pruebas: olvidar la última alerta
function _reiniciar() { ultimaAlerta = 0; confirmando = null; enviando = null; }

module.exports = {
  alertarBaseCaida, comprobarBase, vigilarFalla, nombreInstancia, configurada, _reiniciar,
  ESPERA_ENTRE_ALERTAS_MS, ESPERA_ANTES_DE_CONFIRMAR_MS, LIMITE_BASE_MS,
};

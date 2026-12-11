// Monitoreo proactivo (Semana 9): GET /api/cron/salud.
//
// Un servicio externo (UptimeRobot o cron-job.org, docs/operacion.md) la llama cada 5 minutos. Comprueba la
// base igual que /salud (SELECT 1) y, si no responde, avisa al administrador por Telegram.
//   - Protegida por CRON_SECRET: en la cabecera «Authorization: Bearer <secreto>» (la recomendada; es la misma
//     que manda Vercel Cron) o en ?token=<secreto> para los servicios que no permiten cabeceras. La dirección
//     con ?token= queda en los logs de Vercel: por eso se recomienda la cabecera.
//   - Sin CRON_SECRET configurado, la ruta no existe (404): nunca queda abierta por olvido.
//   - Base bien: 200 { ok: true }. Base caída: 503, para que el servicio externo también la marque caída.
//   - Entre una alerta y la siguiente pasan al menos 30 minutos, para no mandar un mensaje cada 5 minutos
//     mientras dure la caída. La espera vive en la memoria de la instancia de Vercel: si Vercel atiende con
//     otra instancia, puede llegar alguna alerta de más. Si el envío falla, se reintenta en la llamada siguiente.
//   - Se registra ANTES del middleware del negocio (app.js): con la base caída no se consulta nada más.
const db = require('../db');
const Telegram = require('../services/telegramService');
const { coincide } = require('../utils/secretos');
const { fechaHora } = require('../utils/formato');
const { motivo } = require('../utils/errores');

const LIMITE_BASE_MS = 5000;
const ESPERA_ENTRE_ALERTAS_MS = 30 * 60 * 1000;

let ultimaAlerta = 0;   // cuándo se envió la última alerta (en esta instancia)

function secretoRecibido(req) {
  const cabecera = String(req.get('Authorization') || '');
  const bearer = /^Bearer\s+(.+)$/i.exec(cabecera);
  if (bearer) return bearer[1].trim();
  return typeof req.query.token === 'string' ? req.query.token : '';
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

// Con la base caída no se puede leer el nombre del negocio: la instancia se nombra por su dirección
function instancia(req) {
  const publica = String(process.env.URL_PUBLICA || '').trim();
  try {
    if (publica) return new URL(publica).host;
  } catch (_) { /* URL_PUBLICA mal escrita: se usa la de la petición */ }
  return req.get('host') || 'una instancia sin nombre';
}

// 'enviada', 'en espera' (hubo una hace menos de 30 min), 'no enviada' (Telegram falló) o 'sin configurar'
async function alertar(req, ahora) {
  const chatAlertas = String(process.env.TELEGRAM_CHAT_ID_ALERTAS || '').trim();
  if (!Telegram.configurado() || !chatAlertas) return 'sin configurar';
  if (ultimaAlerta && ahora - ultimaAlerta < ESPERA_ENTRE_ALERTAS_MS) return 'en espera';
  const texto = `⚠️ ALERTA: Andeliza ERP en ${instancia(req)} ha perdido conexión con la base de datos. Revisa Vercel/Supabase.\n\nDetectado: ${fechaHora(new Date(ahora))}`;
  const enviada = await Telegram.enviarMensaje(chatAlertas, texto);
  if (enviada) ultimaAlerta = ahora;
  return enviada ? 'enviada' : 'no enviada';
}

// GET /api/cron/salud
async function salud(req, res) {
  const secreto = String(process.env.CRON_SECRET || '');
  if (!secreto) return res.status(404).json({ error: 'No se encontró lo que buscas.' });
  if (!coincide(secretoRecibido(req), secreto)) return res.status(401).json({ ok: false, error: 'No autorizado.' });
  res.setHeader('Cache-Control', 'no-store');
  try {
    await comprobarBase();
    return res.json({ ok: true });
  } catch (err) {
    console.error('[monitoreo] sin conexión a la base de datos:', motivo(err));
    const alerta = await alertar(req, Date.now());
    return res.status(503).json({ ok: false, base_de_datos: 'sin conexión', alerta });
  }
}

// Solo para las pruebas: olvidar la última alerta
function _reiniciar() { ultimaAlerta = 0; }

module.exports = { salud, _reiniciar, ESPERA_ENTRE_ALERTAS_MS };

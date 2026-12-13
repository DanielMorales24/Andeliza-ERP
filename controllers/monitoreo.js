// Monitoreo proactivo (Semana 9): GET /api/cron/salud.
//
// Un servicio externo (cron-job.org, docs/operacion.md) la llama cada minuto. Comprueba la base igual que /salud
// (SELECT 1) y, si no responde, avisa al administrador por Telegram (services/alertasService.js, la misma alerta
// y la misma espera de 30 minutos que el camino sin cron).
//   - Protegida por CRON_SECRET: en la cabecera «Authorization: Bearer <secreto>» (la recomendada; es la misma
//     que manda Vercel Cron) o en ?token=<secreto> para los servicios que no permiten cabeceras. La dirección
//     con ?token= queda en los logs de Vercel: por eso se recomienda la cabecera.
//   - Sin CRON_SECRET configurado, la ruta no existe (404): nunca queda abierta por olvido.
//   - Base bien: 200 { ok: true }. Base caída o colgada más de 5 s: 503, para que el servicio externo también la
//     marque caída.
//   - Se registra ANTES del middleware del negocio (app.js): con la base caída no se consulta nada más.
const Alertas = require('../services/alertasService');
const { coincide } = require('../utils/secretos');
const { motivo } = require('../utils/errores');

function secretoRecibido(req) {
  const cabecera = String(req.get('Authorization') || '');
  const bearer = /^Bearer\s+(.+)$/i.exec(cabecera);
  if (bearer) return bearer[1].trim();
  return typeof req.query.token === 'string' ? req.query.token : '';
}

// GET /api/cron/salud
async function salud(req, res) {
  const secreto = String(process.env.CRON_SECRET || '');
  if (!secreto) return res.status(404).json({ error: 'No se encontró lo que buscas.' });
  if (!coincide(secretoRecibido(req), secreto)) return res.status(401).json({ ok: false, error: 'No autorizado.' });
  res.setHeader('Cache-Control', 'no-store');
  try {
    await Alertas.comprobarBase();
    return res.json({ ok: true });
  } catch (err) {
    console.error('[monitoreo] sin conexión a la base de datos:', motivo(err));
    const alerta = await Alertas.alertarBaseCaida(Alertas.nombreInstancia(req.get('host')), Date.now());
    return res.status(503).json({ ok: false, base_de_datos: 'sin conexión', alerta });
  }
}

// Solo para las pruebas: olvidar la última alerta (la espera vive en services/alertasService.js)
const _reiniciar = () => Alertas._reiniciar();

module.exports = { salud, _reiniciar, ESPERA_ENTRE_ALERTAS_MS: Alertas.ESPERA_ENTRE_ALERTAS_MS };

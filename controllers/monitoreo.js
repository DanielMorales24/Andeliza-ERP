// Monitoreo proactivo (Semana 9): GET /api/cron/salud.
//
// El workflow .github/workflows/cron-salud.yml de GitHub Actions la llama cada 5 minutos en cada instancia de
// producción (docs/operacion.md, sección 12). Comprueba la base igual que /salud
// (SELECT 1) y, si no responde, avisa al administrador por Telegram (services/alertasService.js, la misma alerta
// y la misma espera de 30 minutos que el camino sin cron).
//   - Protegida por CRON_SECRET: en la cabecera «Authorization: Bearer <secreto>» (la que usa el workflow) o en
//     ?token=<secreto> si no se puede mandar una cabecera. La dirección con ?token= queda en los logs de Vercel:
//     por eso se usa la cabecera.
//   - Sin CRON_SECRET configurado, la ruta no existe (404): nunca queda abierta por olvido.
//   - Base bien: 200 { ok: true }. Base caída o colgada más de 5 s: 503, y el workflow queda en rojo en GitHub.
//   - Fase A: base conectada pero sin una migración que el código necesita (se desplegó antes de migrar):
//     503 { ok: false, base_de_datos: 'conectada', esquema, pendientes }. Sin alerta de Telegram: la base no
//     está caída; el workflow en rojo es el aviso.
//   - Se registra ANTES del middleware del negocio (app.js): con la base caída no se consulta nada más.
const Alertas = require('../services/alertasService');
const Esquema = require('../services/esquemaService');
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
  } catch (err) {
    console.error('[monitoreo] sin conexión a la base de datos:', motivo(err));
    const alerta = await Alertas.alertarBaseCaida(Alertas.nombreInstancia(req.get('host')), Date.now());
    return res.status(503).json({ ok: false, base_de_datos: 'sin conexión', alerta });
  }
  const esquema = await Esquema.estado();
  if (esquema.estado !== 'al_dia') {
    console.error(`[monitoreo] esquema ${esquema.estado}: ${esquema.pendientes} pendientes, ${esquema.alteradas} alteradas`);
    return res.status(503).json({ ok: false, base_de_datos: 'conectada', esquema: esquema.texto, pendientes: esquema.pendientes });
  }
  return res.json({ ok: true });
}

// Solo para las pruebas: olvidar la última alerta (la espera vive en services/alertasService.js)
const _reiniciar = () => Alertas._reiniciar();

module.exports = { salud, _reiniciar, ESPERA_ENTRE_ALERTAS_MS: Alertas.ESPERA_ENTRE_ALERTAS_MS };

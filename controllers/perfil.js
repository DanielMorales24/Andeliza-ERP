// Mi perfil y Mi actividad: la información de la propia persona. Solo exigen sesión iniciada.
const Perfil = require('../models/perfil');
const { modulosVisibles } = require('../modulos');
const { ACCIONES } = require('../utils/permisos');
const Telegram = require('../services/telegramService');
const Duenos = require('../models/duenos');
const Auditoria = require('../models/auditoria');
const { codigoAleatorio, huellaHex } = require('../utils/secretos');
const { noEncontrada, motivo } = require('../utils/errores');

// Alertas de ventas por Telegram (Semana 9, ADR-005): el enlace de un administrador sirve una sola vez, 15 minutos
const VIGENCIA_CODIGO_MS = 15 * 60 * 1000;

// El estado de las alertas para la sección de Mi perfil: solo para el administrador y si la instancia tiene bot.
// Si la base no responde (o falta la migración 11), la página sale igual y la sección lo dice.
async function alertasTelegram(u) {
  if (!u.esAdmin || !Telegram.configurado() || !Telegram.usuarioBot()) return null;
  try {
    return await Duenos.estado(u.id);
  } catch (err) {
    console.error('[telegram] no se pudo leer el estado de las alertas de ventas:', motivo(err));
    return { error: true };
  }
}

async function index(req, res, next) {
  try {
    const u = req.user;
    const [perfil, anterior, matriz, telegram] = await Promise.all([Perfil.obtener(u.id), Perfil.accesoAnterior(u.id), Perfil.matrizDelRol(u.rolId, u.esAdmin), alertasTelegram(u)]);
    res.render('perfil/index', {
      titulo: 'Mi perfil',
      perfil, anterior, matriz, acciones: ACCIONES,
      modulos: modulosVisibles(u),
      permisosActivos: matriz.reduce((t, m) => t + Object.values(m.acciones).filter(Boolean).length, 0),
      permisosTotales: matriz.reduce((t, m) => t + Object.keys(m.acciones).length, 0),
      telegram,
    });
  } catch (err) { next(err); }
}

async function actividad(req, res, next) {
  try {
    res.render('perfil/actividad', { titulo: 'Mi actividad', filas: await Perfil.actividad(req.user.id, 20) });
  } catch (err) { next(err); }
}

// POST /perfil/telegram/enlace (solo administrador): un código nuevo, de un solo uso, que reemplaza al anterior.
// En la base queda solo su huella. La respuesta no se guarda en ninguna caché.
async function enlaceTelegram(req, res, next) {
  try {
    const usuario = Telegram.usuarioBot();
    if (!Telegram.configurado() || !usuario) return noEncontrada(req, res, 'Las alertas por Telegram no están activas en esta instancia.');
    const codigo = codigoAleatorio();
    const expira = new Date(Date.now() + VIGENCIA_CODIGO_MS);
    await Duenos.guardarCodigo(req.user.id, huellaHex(codigo), expira);
    await Auditoria.registrar({
      usuarioId: req.user.id, accion: 'generar_enlace_telegram', entidad: 'usuarios', entidadId: req.user.id,
      descripcion: 'Generó un enlace para vincular su Telegram a las alertas de ventas (sirve una vez, 15 minutos)', ip: req.ip,
    });
    res.setHeader('Cache-Control', 'no-store');
    res.json({ enlace: `https://t.me/${usuario}?start=dueno_${codigo}`, expira: expira.toISOString(), minutos: VIGENCIA_CODIGO_MS / 60000 });
  } catch (err) { next(err); }
}

// POST /perfil/telegram/desvincular (solo administrador): deja de recibir las alertas en Telegram
async function desvincularTelegram(req, res, next) {
  try {
    if (!Telegram.configurado()) return noEncontrada(req, res, 'Las alertas por Telegram no están activas en esta instancia.');
    const estaba = await Duenos.desvincularUsuario(req.user.id);
    if (estaba) {
      await Auditoria.registrar({
        usuarioId: req.user.id, accion: 'desvincular_telegram', entidad: 'usuarios', entidadId: req.user.id,
        descripcion: 'Desvinculó su Telegram de las alertas de ventas', ip: req.ip,
      });
    }
    res.json({ ok: true, vinculado: false, estaba });
  } catch (err) { next(err); }
}

module.exports = { index, actividad, enlaceTelegram, desvincularTelegram, VIGENCIA_CODIGO_MS };

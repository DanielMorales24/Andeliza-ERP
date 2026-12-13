// Avisos por Telegram (Semana 9, ADR-004): el bot del negocio y la página para suscribirse.
//
// Cómo se suscribe un cliente (sin pedirle un «chat ID»):
//   1. Escanea el QR de /suscripcion (o toca «Abrir en Telegram») y presiona Iniciar: el bot recibe /start.
//   2. El bot le responde con un botón «Compartir mi número» (request_contact).
//   3. Al tocarlo, Telegram envía el número de SU cuenta, que Telegram ya verificó al crearla. El bot
//      comprueba que el contacto es el de quien escribe (contact.user_id = from.id), busca ese número entre
//      los clientes y, si está, lo une a su chat en telegram_suscriptores.
//
// Por qué el botón y no el número escrito: cualquiera podría escribir el número de otra persona y recibir
// los avisos de sus compras (y de paso averiguar quién es cliente del negocio). Con el botón, solo se vincula
// el número propio. Un número escrito recibe la explicación y el botón otra vez.
//
// Seguridad del webhook: Telegram manda en cada llamada el secreto que se le dio al registrar el webhook
// (setWebhook secret_token) en la cabecera X-Telegram-Bot-Api-Secret-Token. Sin ese secreto, 401. Sin
// TELEGRAM_BOT_TOKEN o TELEGRAM_WEBHOOK_SECRET, la ruta no existe (404).
//
// Alertas de ventas a los administradores (ADR-005): el enlace https://t.me/<bot>?start=dueno_<código> llega como
// «/start dueno_<código>». El código lo genera un administrador en Mi perfil: es aleatorio, sirve UNA vez y vence
// en 15 minutos. No es el id del usuario, que es un número consecutivo: con «/start dueno_1» cualquiera recibiría
// las ventas. Al vincular se comprueba otra vez que la cuenta siga siendo administradora (models/duenos.js).
const Telegram = require('../services/telegramService');
const Suscriptores = require('../models/telegram');
const Duenos = require('../models/duenos');
const Auditoria = require('../models/auditoria');
const { normalizarTelefono } = require('../utils/telefono');
const { coincide, huellaHex } = require('../utils/secretos');
const { noEncontrada, motivo } = require('../utils/errores');

// Usuario público del bot (sin @): services/telegramService.js
const { usuarioBot } = Telegram;

// ---------- Lo que dice el bot ----------
const TECLADO_NUMERO = {
  keyboard: [[{ text: 'Compartir mi número', request_contact: true }]],
  resize_keyboard: true,
  one_time_keyboard: true,
  input_field_placeholder: 'Toca «Compartir mi número»',
};
const SIN_TECLADO = { remove_keyboard: true };

const MENSAJES = {
  bienvenida: (n) => `¡Hola! Soy el asistente de avisos de ${n}.\n\nPara recibir aquí el aviso de tus compras en ${n}, toca el botón «Compartir mi número» de abajo. Solo lo usamos para reconocerte como cliente.`,
  ayuda: (n) => `Para recibir los avisos de ${n}, toca el botón «Compartir mi número» de abajo: así Telegram confirma que el número es tuyo.\n\nSi ya no quieres recibirlos, escribe /stop.`,
  soloPropio: () => 'Por seguridad, solo se puede vincular el número de tu propia cuenta de Telegram. Toca el botón «Compartir mi número».',
  noEncontrado: (n) => `No encontramos este número entre los clientes de ${n}. Pide en la caja que lo registren en tu ficha de cliente y vuelve a tocar «Compartir mi número».`,
  listo: (n) => `¡Listo! Desde ahora, cuando compres en ${n}, la caja podrá enviarte aquí el aviso de tu compra.\n\nPara dejar de recibir avisos, escribe /stop.`,
  baja: (n) => `Listo, ya no recibirás avisos de ${n}. Si cambias de opinión, escribe /start.`,
  error: () => 'No pudimos registrar tu número en este momento. Inténtalo de nuevo en unos minutos.',
  duenoListo: () => '¡Listo! Recibirás alertas de ventas aquí.\n\nPara dejar de recibirlas, escribe /stop o desvincula tu Telegram en Mi perfil.',
  sinPermiso: () => 'No tienes permisos para recibir alertas de ventas.',
  enlaceInvalido: () => 'Este enlace no es válido o ya venció. Genera uno nuevo en Mi perfil, dentro del sistema: sirve una sola vez y por 15 minutos.',
};

const responder = (chatId, texto, teclado) => Telegram.enviarMensaje(chatId, texto, { teclado });

// El contacto que compartió la persona
async function vincularContacto(mensaje, chatId, negocio) {
  const contacto = mensaje.contact;
  // Solo el contacto propio: Telegram pone en user_id la cuenta dueña del número. Un contacto de la agenda
  // (de otra persona) trae otro user_id o ninguno.
  if (!contacto.user_id || contacto.user_id !== mensaje.from.id) return responder(chatId, MENSAJES.soloPropio(), TECLADO_NUMERO);

  const telefono = normalizarTelefono(contacto.phone_number);
  if (!telefono) return responder(chatId, MENSAJES.noEncontrado(negocio), TECLADO_NUMERO);
  try {
    const clientes = await Suscriptores.clientesConTelefono(telefono);
    if (!clientes.length) return responder(chatId, MENSAJES.noEncontrado(negocio), TECLADO_NUMERO);
    await Suscriptores.vincular(telefono, chatId);
  } catch (err) {
    console.error('[telegram] no se pudo vincular un número:', motivo(err));
    return responder(chatId, MENSAJES.error(), TECLADO_NUMERO);
  }
  return responder(chatId, MENSAJES.listo(negocio), SIN_TECLADO);
}

// Deja constancia en la auditoría sin que una falla de la auditoría cambie la respuesta del bot
async function anotar(datos) {
  try {
    await Auditoria.registrar(datos);
  } catch (err) {
    console.error('[auditoria] no se pudo registrar:', motivo(err));
  }
}

// «/start dueno_<código>»: el enlace que un administrador generó en Mi perfil
async function vincularDueno(codigo, chatId) {
  if (!/^[A-Za-z0-9_-]{20,64}$/.test(codigo)) return responder(chatId, MENSAJES.enlaceInvalido(), SIN_TECLADO);
  let r;
  try {
    r = await Duenos.vincularConCodigo(huellaHex(codigo), chatId);
  } catch (err) {
    console.error('[telegram] no se pudo vincular a un administrador:', motivo(err));
    return responder(chatId, MENSAJES.error(), SIN_TECLADO);
  }
  if (r.estado === 'vinculado') {
    await anotar({ usuarioId: r.usuarioId, accion: 'vincular_telegram', entidad: 'usuarios', entidadId: r.usuarioId, descripcion: 'Vinculó su Telegram para recibir las alertas de ventas' });
    return responder(chatId, MENSAJES.duenoListo(), SIN_TECLADO);
  }
  if (r.estado === 'sin_permiso') {
    await anotar({ usuarioId: r.usuarioId, accion: 'vincular_telegram_rechazado', entidad: 'usuarios', entidadId: r.usuarioId, descripcion: 'Intentó vincular Telegram a las alertas de ventas sin ser administrador' });
    return responder(chatId, MENSAJES.sinPermiso(), SIN_TECLADO);
  }
  return responder(chatId, MENSAJES.enlaceInvalido(), SIN_TECLADO);
}

// Un chat deja de recibir todo: los avisos de compras (cliente) y las alertas de ventas (administrador).
// Se intentan las dos bajas aunque una falle; si alguna falla, lanza.
async function darDeBaja(chatId) {
  const resultados = await Promise.allSettled([Suscriptores.desactivar(chatId), Duenos.desvincularChat(chatId)]);
  const falla = resultados.find((r) => r.status === 'rejected');
  if (falla) throw falla.reason;
}

// Una actualización de Telegram (https://core.telegram.org/bots/api#update). Solo chats privados.
async function atender(actualizacion, negocio) {
  if (!actualizacion || typeof actualizacion !== 'object') return;

  // La persona bloqueó el bot: deja de estar suscrita y, si era administrador, de recibir las alertas
  const miembro = actualizacion.my_chat_member;
  if (miembro && miembro.chat && miembro.chat.type === 'private' && miembro.new_chat_member && miembro.new_chat_member.status === 'kicked') {
    await darDeBaja(miembro.chat.id);
    return;
  }

  const mensaje = actualizacion.message;
  if (!mensaje || !mensaje.chat || mensaje.chat.type !== 'private' || !mensaje.from || mensaje.from.is_bot) return;
  const chatId = mensaje.chat.id;

  if (mensaje.contact) return vincularContacto(mensaje, chatId, negocio);

  const texto = typeof mensaje.text === 'string' ? mensaje.text.trim() : '';
  const comando = texto.split(/\s+/)[0].toLowerCase().replace(/@.*$/, '');   // "/start@MiBot" -> "/start"
  if (comando === '/start') {
    const carga = texto.split(/\s+/)[1] || '';   // el parámetro del enlace t.me/<bot>?start=<carga>
    if (carga.startsWith('dueno_')) return vincularDueno(carga.slice('dueno_'.length), chatId);
    return responder(chatId, MENSAJES.bienvenida(negocio), TECLADO_NUMERO);
  }
  if (comando === '/stop') {
    try {
      await darDeBaja(chatId);
    } catch (err) {
      console.error('[telegram] no se pudo dar de baja un chat:', motivo(err));
      return responder(chatId, MENSAJES.error(), SIN_TECLADO);
    }
    return responder(chatId, MENSAJES.baja(negocio), SIN_TECLADO);
  }
  // Un número escrito a mano, o cualquier otra cosa: la explicación y el botón
  return responder(chatId, MENSAJES.ayuda(negocio), TECLADO_NUMERO);
}

// POST /api/telegram/webhook
async function webhook(req, res) {
  const secreto = String(process.env.TELEGRAM_WEBHOOK_SECRET || '');
  if (!Telegram.configurado() || !secreto) return res.status(404).json({ error: 'No se encontró lo que buscas.' });
  if (!coincide(req.get('X-Telegram-Bot-Api-Secret-Token') || '', secreto)) return res.status(401).json({ ok: false });
  try {
    await atender(req.body, res.locals.negocioActual.nombre);
  } catch (err) {
    console.error('[telegram] no se pudo atender una actualización:', motivo(err));
  }
  // Siempre 200 a Telegram: con otro código reintentaría la misma actualización una y otra vez
  res.json({ ok: true });
}

// GET /suscripcion: la página con el QR, para imprimir en la caja o compartir el enlace
function suscripcion(req, res) {
  const usuario = usuarioBot();
  if (!Telegram.configurado() || !usuario) return noEncontrada(req, res);
  const enlace = `https://t.me/${usuario}`;
  res.render('suscripcion', {
    layout: 'layouts/auth',
    titulo: 'Avisos por Telegram',
    descripcion: `Recibe en Telegram el aviso de tus compras en ${res.locals.negocioActual.nombre}.`,
    conSesion: Boolean(req.session && req.session.usuarioId),
    usuario,
    enlace,
    qr: 'https://api.qrserver.com/v1/create-qr-code/?size=260x260&margin=10&data=' + encodeURIComponent(enlace),
  });
}

module.exports = { webhook, suscripcion, atender, usuarioBot, MENSAJES };

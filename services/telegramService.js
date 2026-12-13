// Avisos por Telegram (Semana 9, ADR-004): el transporte hacia la Bot API de Telegram.
//
// Cada instancia tiene su propio bot (TELEGRAM_BOT_TOKEN): Telegram entrega las actualizaciones de un bot a
// UNA sola dirección (webhook), y cada negocio vive en su propia instancia y su propia base.
//
// Reglas, las mismas del tipo de cambio (services/externoService.js), para que un servicio ajeno nunca tumbe
// la aplicación:
//   - fetch nativo de Node con un tiempo límite de 3 s.
//   - try/catch en todo el camino: nunca lanza. Ante cualquier falla devuelve false (o { ok: false }).
//   - Sin TELEGRAM_BOT_TOKEN no se envía nada y no se escribe nada: falla en silencio (local, pruebas y las
//     instancias que no usan Telegram).
//   - El token va dentro de la dirección de la API: ningún mensaje de error ni log incluye esa dirección.
//   - Los mensajes van como texto plano (sin parse_mode): un nombre con * o _ no cambia el formato ni
//     puede inyectar enlaces.
const API = 'https://api.telegram.org';
const TIEMPO_LIMITE_MS = 3000;
const LARGO_MAXIMO = 4096;   // límite de Telegram para el texto de un mensaje

const token = () => String(process.env.TELEGRAM_BOT_TOKEN || '').trim();
const configurado = () => token() !== '';

// Usuario público del bot (sin @), para los enlaces https://t.me/<usuario>: el QR de /suscripcion y el enlace del
// dueño en Mi perfil. Formato de Telegram: 5 a 32 letras, números o guion bajo. Cualquier otra cosa se ignora.
function usuarioBot() {
  const u = String(process.env.TELEGRAM_BOT_USUARIO || '').trim().replace(/^@/, '');
  return /^[A-Za-z0-9_]{5,32}$/.test(u) ? u : null;
}

// Por qué falló una llamada, sin la dirección (lleva el token)
function motivoDe(err) {
  if (err && err.name === 'AbortError') return `no respondió en ${TIEMPO_LIMITE_MS / 1000} s`;
  const codigo = err && err.cause && err.cause.code;
  return 'no se pudo conectar' + (codigo ? ` (${codigo})` : '');
}

// Llama a un método de la Bot API: { ok: true, resultado } o { ok: false, codigo, motivo }. Nunca lanza.
// opciones.fetch existe para las pruebas (simula a Telegram sin internet).
async function llamar(metodo, datos, opciones = {}) {
  if (!configurado()) return { ok: false, codigo: null, motivo: 'sin token' };
  const fetchFn = opciones.fetch || globalThis.fetch;
  if (typeof fetchFn !== 'function') return { ok: false, codigo: null, motivo: 'fetch no disponible' };

  const control = new AbortController();
  const temporizador = setTimeout(() => control.abort(), TIEMPO_LIMITE_MS);
  try {
    const respuesta = await fetchFn(`${API}/bot${token()}/${metodo}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify(datos || {}),
      signal: control.signal,
    });
    let cuerpo = null;
    try { cuerpo = await respuesta.json(); } catch (_) { /* sin JSON: se informa el estado HTTP */ }
    if (!respuesta.ok || !cuerpo || cuerpo.ok !== true) {
      const codigo = (cuerpo && cuerpo.error_code) || respuesta.status;
      const descripcion = cuerpo && typeof cuerpo.description === 'string' ? cuerpo.description.slice(0, 200) : '';
      return { ok: false, codigo, motivo: descripcion || `respondió ${respuesta.status}` };
    }
    return { ok: true, resultado: cuerpo.result };
  } catch (err) {
    return { ok: false, codigo: null, motivo: motivoDe(err) };
  } finally {
    clearTimeout(temporizador);
  }
}

// Envía un mensaje de texto a un chat. Devuelve true si Telegram lo aceptó y false en cualquier otro caso.
//   opciones.teclado: reply_markup de Telegram (el botón «Compartir mi número» o quitar el teclado)
//   opciones.fetch:   para las pruebas
//   opciones.detalle: true devuelve { ok, codigo, motivo } en vez de true/false (403 = la persona bloqueó el bot)
async function enviarMensaje(chatId, mensaje, opciones = {}) {
  try {
    if (!configurado()) return opciones.detalle ? { ok: false, codigo: null, motivo: 'sin token' } : false;
    const texto = String(mensaje || '').slice(0, LARGO_MAXIMO);
    if (chatId === null || chatId === undefined || String(chatId).trim() === '' || !texto.trim()) {
      return opciones.detalle ? { ok: false, codigo: null, motivo: 'sin chat o sin texto' } : false;
    }
    const datos = { chat_id: String(chatId).trim(), text: texto, link_preview_options: { is_disabled: true } };
    if (opciones.teclado) datos.reply_markup = opciones.teclado;
    const r = await llamar('sendMessage', datos, opciones);
    if (!r.ok) console.error('[telegram] no se envió el mensaje:', r.motivo);
    return opciones.detalle ? { ok: r.ok, codigo: r.codigo || null, motivo: r.motivo || '' } : r.ok;
  } catch (err) {
    console.error('[telegram] no se envió el mensaje:', motivoDe(err));
    return opciones.detalle ? { ok: false, codigo: null, motivo: motivoDe(err) } : false;
  }
}

module.exports = { enviarMensaje, llamar, configurado, usuarioBot, TIEMPO_LIMITE_MS };

// Telegram simulado para el servidor E2E (Semana 10). No es una prueba (playwright.config.js solo corre *.spec.js).
//
// El servidor de pruebas (tests/e2e/servidor.js) llama a instalar() antes de arrancar la aplicación: desde ahí, toda
// llamada a la Bot API (https://api.telegram.org/...) la contesta este módulo como si Telegram la hubiera aceptado,
// sin salir a internet, y la anota en un archivo. Las pruebas, que corren en otro proceso, leen ese archivo con
// enviados() para comprobar qué mensaje salió y a qué chat. Nunca se anota la dirección (lleva el token).
const fs = require('fs');
const os = require('os');
const path = require('path');

const PUERTO = Number(process.env.PUERTO_E2E || 3100);
const ARCHIVO = path.join(os.tmpdir(), `andeliza-e2e-telegram-${PUERTO}.jsonl`);

function instalar() {
  fs.writeFileSync(ARCHIVO, '');   // cada arranque del servidor empieza sin mensajes
  const original = globalThis.fetch;
  globalThis.fetch = async function telegramSimulado(url, opciones) {
    const direccion = typeof url === 'string' ? url : String((url && url.url) || url);
    if (!direccion.startsWith('https://api.telegram.org/')) return original(url, opciones);
    let cuerpo = {};
    try { cuerpo = JSON.parse((opciones && opciones.body) || '{}'); } catch (_) { /* sin cuerpo JSON */ }
    fs.appendFileSync(ARCHIVO, JSON.stringify({ metodo: direccion.split('/').pop(), chat_id: cuerpo.chat_id, text: cuerpo.text }) + '\n');
    return new Response(JSON.stringify({ ok: true, result: { message_id: 1 } }), {
      status: 200, headers: { 'Content-Type': 'application/json' },
    });
  };
}

// Lo que la aplicación le pidió a Telegram desde que arrancó el servidor: [{ metodo, chat_id, text }]
function enviados() {
  if (!fs.existsSync(ARCHIVO)) return [];
  return fs.readFileSync(ARCHIVO, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
}

module.exports = { instalar, enviados, ARCHIVO };

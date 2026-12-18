// Servidor de la prueba de extremo a extremo. Playwright lo arranca solo (playwright.config.js → webServer):
// 1) comprueba que la base sea local y de pruebas, 2) la reconstruye desde las migraciones con los datos
// de prueba y 3) levanta la aplicación real en el puerto PUERTO_E2E (3100 por defecto).
require('../soporte/entorno');
const { prepararBase } = require('../soporte/base');

// Un bot FICTICIO (Semana 10), para que el POS muestre el paso «¿Avisar al cliente por Telegram?» y exista /suscripcion.
// Siempre se reemplaza lo que hubiera, y Telegram está simulado (tests/e2e/telegram-simulado.js): cada llamada a la
// Bot API se contesta aquí mismo y se anota, sin salir a internet. Así una prueba puede suscribir a un cliente y
// comprobar el aviso que le llega. Sin chat de alertas ni secreto del webhook: esas rutas no se usan aquí.
process.env.TELEGRAM_BOT_TOKEN = '000000:token-ficticio-de-las-pruebas-e2e';
process.env.TELEGRAM_BOT_USUARIO = 'BotFicticioE2E_bot';
delete process.env.TELEGRAM_CHAT_ID_ALERTAS;
delete process.env.TELEGRAM_WEBHOOK_SECRET;
require('./telegram-simulado').instalar();

(async () => {
  await prepararBase();
  const app = require('../../app');
  const puerto = Number(process.env.PUERTO_E2E || 3100);
  app.listen(puerto, '127.0.0.1', () => console.log(`Servidor de pruebas E2E en http://127.0.0.1:${puerto}`));
})().catch((err) => {
  console.error('No se pudo preparar el servidor de pruebas:', err.message);
  process.exit(1);
});

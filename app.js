// Las pruebas (NODE_ENV=test) nunca leen .env: ahí puede estar la base de producción. Sus variables
// salen de .env.test o del pipeline, y tests/soporte/entorno.js comprueba que apunten a una base local de pruebas.
if (process.env.NODE_ENV !== 'test') require('dotenv').config();

const path = require('path');
const express = require('express');
const cookieSession = require('cookie-session');
const expressLayouts = require('express-ejs-layouts');

const config = require('./client.config');
const db = require('./db');
const formato = require('./utils/formato');
const { asset } = require('./utils/assets');
const { manejarErrores, noEncontrada } = require('./utils/errores');
const { modulosVisibles, rutaInicial } = require('./modulos');
const pwa = require('./controllers/pwa');

const enProduccion = process.env.NODE_ENV === 'production';
if (enProduccion && !process.env.SESSION_SECRET) {
  throw new Error('Falta la variable de entorno SESSION_SECRET');
}

// Dirección pública de la instancia (Semana 9): las etiquetas Open Graph exigen direcciones absolutas.
// Sin URL_PUBLICA se arma con la petición; en Vercel, req.protocol ya es https porque se confía en su proxy.
const URL_PUBLICA = String(process.env.URL_PUBLICA || '').trim().replace(/\/+$/, '');

const app = express();

app.set('trust proxy', 1); // Vercel va detrás de un proxy (necesario para la cookie secure)
app.disable('x-powered-by'); // no anunciar que el servidor es Express

// Cabeceras de seguridad en TODAS las respuestas (Semana 8, docs/seguridad.md). Va antes de express.static
// para que también las lleven los archivos de public/.
//   X-Content-Type-Options    el navegador respeta el tipo declarado y no ejecuta como script lo que no lo es
//   X-Frame-Options           ningún sitio puede mostrar la aplicación dentro de un marco (clickjacking); la app no usa marcos
//   Content-Security-Policy   lo mismo para navegadores modernos (frame-ancestors) y sin <base>, <object> ni formularios
//                             hacia otros dominios. No limita los scripts: Tailwind y Alpine llegan de un CDN (deuda declarada)
//   Referrer-Policy           a otros sitios solo se envía el dominio, nunca la ruta (que puede llevar un número de factura)
//   Permissions-Policy        la aplicación no usa cámara, micrófono, ubicación ni pagos del navegador
//   Strict-Transport-Security solo cuando la petición llegó por HTTPS (Vercel): el navegador recuerda un año usar HTTPS
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Content-Security-Policy', "frame-ancestors 'none'; base-uri 'self'; object-src 'none'; form-action 'self'");
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=(), usb=()');
  if (req.secure) res.setHeader('Strict-Transport-Security', 'max-age=31536000');
  next();
});

app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, 'views'));

app.use(expressLayouts);
app.set('layout', 'layouts/main');
app.set('layout extractScripts', true);
app.set('layout extractStyles', true);

// Manifiesto de la aplicación instalable (Semana 9): con el nombre y el color de ESTE negocio. Va antes de
// express.static para que public/manifest.json sirva solo de base (controllers/pwa.js).
app.get('/manifest.json', pwa.manifiesto);

// public/ también trae sw.js (Service Worker), robots.txt, favicon.ico e icons/ (Semana 9)
app.use(express.static(path.join(__dirname, 'public')));
app.use(express.urlencoded({ extended: true }));
app.use(express.json());

// Sesión en cookie firmada: funciona en serverless (MemoryStore no)
app.use(cookieSession({
  name: 'sesion',
  keys: [process.env.SESSION_SECRET || 'solo-para-desarrollo-local'],
  maxAge: 12 * 60 * 60 * 1000, // 12 horas
  httpOnly: true,
  sameSite: 'lax',
  secure: enProduccion,
}));

// Con la sesión abierta, ninguna página se guarda en la caché del navegador: en una computadora compartida,
// el botón «Atrás» después de salir no vuelve a mostrar ventas, clientes ni cuentas.
app.use((req, res, next) => {
  if (req.session && req.session.usuarioId) res.setHeader('Cache-Control', 'no-store');
  next();
});

// Disponible en todas las vistas
app.locals.config = config;
app.locals.dinero = formato.dinero;
app.locals.fecha = formato.fecha;
app.locals.fechaHora = formato.fechaHora;
app.locals.icono = require('./public/js/iconos').icono;   // íconos de línea compartidos con el navegador
app.locals.modulosVisibles = modulosVisibles;
app.locals.rutaInicial = rutaInicial;
app.locals.asset = asset;                     // /js/pos.js -> /js/pos.js?v=<huella>: el Service Worker nunca sirve JS viejo
app.locals.nombreCorto = pwa.nombreCorto;     // el nombre del negocio que cabe bajo el ícono instalado

app.use((req, res, next) => {
  res.locals.rutaActual = req.path;
  res.locals.titulo = '';
  res.locals.descripcion = '';                // meta description propia de la página (si no, la general)
  res.locals.noindex = false;                 // las páginas de error piden no aparecer en buscadores
  res.locals.urlBase = URL_PUBLICA || `${req.protocol}://${req.get('host') || 'localhost'}`;
  next();
});

// Para comprobar el despliegue: GET /salud  (y GET /salud?pdf=1 también prueba la generación de PDF)
app.get('/salud', async (req, res) => {
  try {
    await db.query('SELECT 1');
    const respuesta = { ok: true, base_de_datos: 'conectada' };
    // Fase A: si a la base le falta una migración que este código necesita, se dice aquí (y la respuesta es 500).
    // Con la base al día, la respuesta no cambia.
    const esquema = await require('./services/esquemaService').estado();
    if (esquema.estado !== 'al_dia') {
      respuesta.ok = false;
      respuesta.esquema = esquema.texto;
    }
    if (req.query.pdf === '1') {
      try {
        const buffer = await require('./services/pdfService').generar({
          tipo: 'interno', negocio: { nombre: 'Prueba' }, logo: null, color: config.catalogo.paletas[0].primario, fecha: new Date(),
          tasaPct: 0, numero: 'PRUEBA', estado: 'C', cliente: null, items: [], subtotal: 0, impuesto: 0, total: 0,
        });
        respuesta.pdf = `ok (${buffer.length} bytes)`;
      } catch (err) {
        console.error('[salud] el PDF falló:', err);
        respuesta.pdf = 'error: ' + err.message;
        respuesta.ok = false;
      }
    }
    res.status(respuesta.ok ? 200 : 500).json(respuesta);
  } catch (err) {
    console.error('[salud] sin conexión a la base de datos:', err.message);
    res.status(500).json({ ok: false, base_de_datos: 'sin conexión' });
  }
});

// Alerta de base caída SIN cron (Semana 9): cuando una consulta real no alcanza la base, se confirma a los 2 s y se
// avisa por Telegram a TELEGRAM_CHAT_ID_ALERTAS (services/alertasService.js). Sin el bot configurado, no hace nada.
const Alertas = require('./services/alertasService');
const { enSegundoPlano } = require('./utils/segundoPlano');
db.alFallarConexion(() => { if (Alertas.configurada()) enSegundoPlano(() => Alertas.vigilarFalla()); });

// Monitoreo proactivo (Semana 9): GET /api/cron/salud, con CRON_SECRET. Antes del middleware del negocio:
// con la base caída no se consulta nada más y la alerta sale por Telegram (controllers/monitoreo.js).
app.use('/api/cron', require('./routes/monitoreo'));

// El negocio de esta instancia (nombre, logo, colores, catálogo activo) disponible en todas las vistas, con sesión o sin ella
app.use(require('./middlewares/negocio'));

// Política de privacidad (Semana 8): pública, sin sesión. Se enlaza desde la pantalla de acceso y desde el pie de página.
app.get('/privacidad', (req, res) => {
  res.render('privacidad', {
    layout: 'layouts/auth', titulo: 'Política de Privacidad', conSesion: Boolean(req.session && req.session.usuarioId),
    telegram: require('./services/telegramService').configurado(),   // el párrafo de los avisos por Telegram
    descripcion: `Política de privacidad de ${res.locals.negocioActual.nombre}: qué datos registra el sistema, para qué se usan y cómo se protegen.`,
  });
});

// Pantalla sin conexión (Semana 9): pública. El Service Worker la guarda al instalarse y la muestra cuando no hay red.
app.get('/offline', pwa.offline);

// Avisos por Telegram (Semana 9, ADR-004): la página pública con el QR y el webhook del bot. Sin las
// variables TELEGRAM_* las dos responden 404 (controllers/telegram.js).
const telegram = require('./controllers/telegram');
app.get('/suscripcion', telegram.suscripcion);
app.use('/api/telegram', require('./routes/telegram'));

app.use('/', require('./routes/auth'));
app.use('/onboarding', require('./routes/onboarding'));         // asistente de configuración inicial (Fase 6.5)
app.use('/', require('./routes/dashboard'));
app.use('/finanzas', require('./routes/finanzas'));
app.use('/pos', require('./routes/pos'));
app.use('/facturas', require('./routes/facturas'));
app.use('/inventario', require('./routes/inventario'));
app.use('/categorias', require('./routes/categorias'));
app.use('/clientes', require('./routes/clientes'));
app.use('/proveedores', require('./routes/proveedores'));
app.use('/configuracion', require('./routes/configuracion'));   // Fase 7 (antes que las Estadísticas: ver docs/bitacora/semana-4.md)
app.use('/estadisticas', require('./routes/estadisticas'));   // Fase 6 (HU-27)
app.use('/perfil', require('./routes/perfil'));               // Mi perfil y Mi actividad
// Rutas de módulos pendientes. Cada fase pone su router real ANTES de esta línea.
app.use('/', require('./routes/modulos'));

// Nada respondió: 404 propio en HTML, o JSON si lo pidió un fetch (Semana 9, utils/errores.js)
app.use((req, res) => noEncontrada(req, res));

// Todo error termina aquí: los esperados vuelven con su mensaje, el resto queda en los logs de Vercel
app.use(manejarErrores(enProduccion));

// Solo escucha cuando se ejecuta directamente (npm run dev / npm start). En Vercel (api/index.js) y en las
// pruebas (Supertest) la app se importa y quien la importa decide.
if (require.main === module && process.env.NODE_ENV !== 'production') {
  const puerto = process.env.PORT || 3000;
  app.listen(puerto, () => console.log(`http://localhost:${puerto}`));
}

module.exports = app;

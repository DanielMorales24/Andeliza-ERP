const { ErrorValidacion } = require('./validar');

// ¿El cliente espera JSON? (las llamadas fetch de la interfaz mandan Accept: application/json)
function pideJSON(req) {
  return (req.headers.accept || '').includes('application/json');
}

// Respuesta 404 de todo el sistema (Semana 9): a un fetch le llega JSON con el mensaje; al navegador, la
// página propia, marcada noindex y con las acciones que correspondan según haya sesión o no.
function noEncontrada(req, res, mensaje = 'No se encontró lo que buscas.') {
  res.status(404);
  if (pideJSON(req)) return res.json({ error: mensaje });
  return res.render('errores/404', {
    layout: 'layouts/auth',
    titulo: 'No encontrada',
    noindex: true,
    conSesion: Boolean(req.session && req.session.usuarioId),
    rutaPedida: String(req.originalUrl || '').split('?')[0].slice(0, 120),
  });
}

// Traduce errores de Postgres a mensajes entendibles. Devuelve null si no sabe cuál es.
function traducirErrorDB(err) {
  if (!err || !err.code) return null;
  if (err.code === '23505') {
    const c = err.constraint || '';
    if (c === 'productos_sku_key') return 'Ya existe un producto con ese SKU.';
    if (c === 'variantes_producto_sku_key') return 'Ya existe una variante con ese SKU.';
    if (c.startsWith('variantes_producto_producto_id_nombre')) return 'Ya existe una variante con ese nombre en este producto.';
    if (c === 'categorias_nombre_key') return 'Ya existe una categoría con ese nombre.';
    if (c === 'establecimientos_codigo_key') return 'Ya existe un establecimiento con ese código.';
    if (c === 'uq_configuracion_fiscal_activo') return 'Ese punto de emisión ya tiene un CAI activo: apágalo antes de activar otro.';
    if (c === 'puntos_emision_establecimiento_id_codigo_key') return 'Ese establecimiento ya tiene un punto de emisión con ese código.';
    return 'Ya existe un registro con esos datos.';
  }
  if (err.code === '23503') return 'Uno de los datos elegidos (categoría, proveedor o producto) ya no existe.';
  if (err.code === '23P01' && err.constraint === 'exc_configuracion_fiscal_numeros') {
    return 'Ese rango repite números que otro CAI de este punto ya usó: el próximo número a emitir tiene que ser posterior al último usado.';
  }
  if (err.code === '22003') return 'Un número es demasiado grande.';
  return null;
}

// La base rechazó una factura fiscal porque falta un dato (o el CAI ya no sirve): a quien puede completarlo se le
// manda el enlace, y a los demás se les dice a quién avisar (Fase B1, ADR 014)
const FALTA_FACTURACION = 'configurar_facturacion';

// Manejador final de Express: los errores esperados vuelven como JSON con su mensaje,
// el resto queda en los logs (Vercel) y se muestra una página de error.
function manejarErrores(enProduccion) {
  return (err, req, res, next) => {
    if (res.headersSent) return next(err);

    let estado = null;
    let mensaje = null;
    let extra = {};
    if (err instanceof ErrorValidacion) {
      estado = 422; mensaje = err.message;
    } else if (err && err.code === 'P0001') {
      // RAISE EXCEPTION de nuestras funciones SQL: el mensaje ya está escrito para la persona
      estado = 422; mensaje = err.message;
      if (err.hint === FALTA_FACTURACION) {
        if (req.user && req.user.tiene('configuracion', 'ver')) extra = { enlace: { href: '/configuracion/facturacion', texto: 'Completar la configuración fiscal' } };
        else mensaje += ' Avísale a quien administra el sistema.';
      }
    } else if (err && err.code === 'LIMIT_FILE_SIZE') {
      estado = 413; mensaje = 'La imagen debe pesar menos de 3 MB.';
    } else if (err && err.name === 'MulterError') {
      estado = 422; mensaje = 'No se pudo leer el archivo enviado.';
    } else if (traducirErrorDB(err)) {
      estado = 422; mensaje = traducirErrorDB(err);
    }

    if (estado) {
      if (pideJSON(req)) return res.status(estado).json({ error: mensaje, ...extra });
      return res.status(estado).render('errores/500', { layout: 'layouts/auth', titulo: 'Error', mensaje, noindex: true });
    }

    console.error(`[error] ${req.method} ${req.originalUrl}`, err);
    if (pideJSON(req)) {
      return res.status(500).json({ error: 'Ocurrió un error inesperado. Quedó registrado; intenta de nuevo.' });
    }
    res.status(500).render('errores/500', {
      layout: 'layouts/auth',
      titulo: 'Error',
      noindex: true,
      mensaje: enProduccion ? null : err.message,
    });
  };
}

// Una línea para los logs: el mensaje del error o, si viene vacío, su código. Con la base caída, pg lanza un
// AggregateError sin mensaje (un intento por IPv4 y otro por IPv6): sin esto, el log mostraría la traza completa.
function motivo(err) {
  if (!err) return 'error desconocido';
  if (err.message) return err.message;
  if (err.code) return err.code;
  const primero = Array.isArray(err.errors) && err.errors[0];
  if (primero) return primero.code || primero.message || String(primero);
  return String(err);
}

// ¿El error dice que la base NO SE PUDO ALCANZAR (y no que una consulta estuvo mal)? (Semana 9, alerta de base caída)
//   - de red: rechazada, cortada, sin respuesta o sin DNS (también dentro de un AggregateError de pg);
//   - de PostgreSQL: la clase 08 (conexión), el servidor apagándose (57P01 a 57P03), sin conexiones libres (53300)
//     o la contraseña rechazada (28P01, 28000: cambió DATABASE_URL);
//   - de pg o del pooler de Supabase: «Connection terminated», «timeout exceeded when trying to connect» o
//     «Tenant or user not found» (proyecto pausado o eliminado).
// Una restricción violada, una columna que no existe o un dato inválido NO son una caída.
const CODIGOS_DE_RED = new Set(['ECONNREFUSED', 'ECONNRESET', 'ETIMEDOUT', 'ENOTFOUND', 'EAI_AGAIN', 'EHOSTUNREACH', 'ENETUNREACH', 'EPIPE']);
const CODIGOS_DE_POSTGRES = new Set(['57P01', '57P02', '57P03', '53300', '28P01', '28000']);
function esFallaDeConexion(err) {
  if (!err || typeof err !== 'object') return false;
  const codigos = [err.code].concat(Array.isArray(err.errors) ? err.errors.map((e) => e && e.code) : []).map((c) => String(c || ''));
  if (codigos.some((c) => CODIGOS_DE_RED.has(c) || CODIGOS_DE_POSTGRES.has(c) || /^08[0-9A-Z]{3}$/.test(c))) return true;
  return /connection terminated|timeout exceeded when trying to connect|tenant or user not found/i.test(String(err.message || ''));
}

module.exports = { pideJSON, noEncontrada, traducirErrorDB, manejarErrores, motivo, esFallaDeConexion };

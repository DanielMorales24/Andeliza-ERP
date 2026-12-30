// ¿La base de esta instancia tiene todas las migraciones que este código necesita? (Fase A, ADR 006)
// Lo usan /salud y /api/cron/salud: si el código se desplegó antes de migrar la base, el monitoreo lo dice
// en vez de dejar que alguna pantalla falle más tarde. Solo lee migraciones_aplicadas.
//
// Los archivos de db/migrations, db/funciones y db/seguridad.sql viajan en el despliegue de Vercel
// (vercel.json, includeFiles) solo para esto: se leen una vez por arranque y se comparan por checksum.
const db = require('../db');
const Migrar = require('../db/migrar');

let plan = null;
function planDelCodigo() {
  if (!plan) plan = Migrar.leerPlan();
  return plan;
}

const TEXTO = {
  desfasado: 'desfasado: faltan migraciones',
  sin_registro: 'sin registro de migraciones',
  error: 'no se pudo comprobar',
};

// { estado: 'al_dia' | 'desfasado' | 'sin_registro' | 'error', pendientes, alteradas, texto }
async function estado() {
  try {
    const e = await Migrar.estadoEsquema({ cliente: db, plan: planDelCodigo() });
    return { ...e, texto: TEXTO[e.estado] || 'al día' };
  } catch (err) {
    console.error('[esquema] no se pudo comprobar el registro de migraciones:', err.message);
    return { estado: 'error', pendientes: null, alteradas: null, texto: TEXTO.error };
  }
}

module.exports = { estado };

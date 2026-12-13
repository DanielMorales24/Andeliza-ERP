const { Pool, types } = require('pg');
const { esFallaDeConexion } = require('./utils/errores');

// pg devuelve BIGINT, NUMERIC y DATE como texto. Los convertimos:
types.setTypeParser(20, (v) => parseInt(v, 10));    // BIGINT y COUNT(*)
types.setTypeParser(1700, (v) => parseFloat(v));    // NUMERIC
types.setTypeParser(1082, (v) => v);                // DATE se queda 'YYYY-MM-DD' (sin corrimiento de zona)

const url = process.env.DATABASE_URL || '';
const esLocal = /@(localhost|127\.0\.0\.1)[:/]/.test(url);

const pool = new Pool({
  connectionString: url,
  max: 5,
  ssl: esLocal ? false : { rejectUnauthorized: false }, // Supabase exige SSL
});

pool.on('error', (err) => console.error('[db] error en una conexión inactiva:', err.message));

// Quién se entera cuando la base NO SE PUDO ALCANZAR (Semana 9): app.js registra la alerta de base caída
// (services/alertasService.js), que confirma la falla y avisa por Telegram sin necesitar un cron. Una consulta
// con un error propio (una restricción, un dato inválido) no avisa. El error sigue su camino igual.
let alFallar = null;
function alFallarConexion(fn) { alFallar = typeof fn === 'function' ? fn : null; }
function avisar(err) {
  if (!alFallar || !esFallaDeConexion(err)) return;
  try { alFallar(err); } catch (_) { /* avisar nunca cambia el error original */ }
}

async function query(texto, params) {
  try {
    return await pool.query(texto, params);
  } catch (err) {
    avisar(err);
    throw err;
  }
}

// Corre fn(cliente) dentro de una transacción: todo se guarda o nada.
async function transaccion(fn) {
  let cliente;
  try {
    cliente = await pool.connect();
  } catch (err) {
    avisar(err);
    throw err;
  }
  try {
    await cliente.query('BEGIN');
    const resultado = await fn(cliente);
    await cliente.query('COMMIT');
    return resultado;
  } catch (err) {
    try { await cliente.query('ROLLBACK'); } catch (_) { /* la conexión ya se cayó */ }
    throw err;
  } finally {
    cliente.release();
  }
}

module.exports = {
  pool,
  query,
  transaccion,
  alFallarConexion,
};

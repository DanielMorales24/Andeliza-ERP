// npm run test:compat — compatibilidad hacia atrás (Fase A, docs/operacion.md «Orden de un despliegue»).
//
// La pregunta: si migramos la base de producción ANTES de publicar el código nuevo (el orden correcto), ¿el
// código que sigue publicado funciona contra la base nueva? Para responderla:
//   1. Se saca el código publicado a una carpeta aparte con git worktree. Se publica desde main: es la punta
//      de origin/main, o el main anterior si ya se está parado en main (o lo que diga REF_COMPAT).
//   2. Se le cambia una sola cosa: su prepararBase() arma la base como está en producción (con las migraciones
//      publicadas), la migra con las de ESTE código (incluidas las funciones nuevas) y después carga SUS datos
//      de prueba. El primer paso deja en el registro la versión publicada de cada función: sin él, el código
//      publicado diría en /salud que la base está atrasada, algo que en una base real no pasa.
//   3. Se corren SUS pruebas de Jest (unitarias y de integración), sin tocar ninguna.
// Si pasan, el código viejo funciona contra la base nueva. La carpeta se borra al terminar.
//
// Lo que se escriba después de -- pasa a Jest: npm run test:compat -- --shard=1/2
//
// Necesita la misma base local de pruebas que npm test (DATABASE_URL de .env.test, nombre terminado en _test).
require('../soporte/entorno');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync, spawnSync } = require('child_process');

const RAIZ = path.join(__dirname, '..', '..');
const git = (...args) => execFileSync('git', args, { cwd: RAIZ, encoding: 'utf8' }).trim();

// El código publicado es el de main, no el de la última etiqueta: las etiquetas marcan entregas, y entre dos
// entregas se publica varias veces (Fase B1). En main, el merge ya está publicado: se compara con el anterior.
function referencia(git, env) {
  if (env.REF_COMPAT) return env.REF_COMPAT;
  let publicado;
  try {
    publicado = git('rev-parse', '--verify', 'origin/main');
  } catch (_) {
    throw new Error('No se encontró origin/main para saber qué código está publicado: trae las ramas (git fetch) o indica REF_COMPAT.');
  }
  return git('rev-parse', 'HEAD') === publicado ? 'HEAD^1' : 'origin/main';
}

// El prepararBase() que se le pone al código viejo: su esquema, migrado por ESTE código, y sus datos de prueba
function baseAdaptada(raizNueva) {
  return `// Generado por tests/compatibilidad/correr.js: el código publicado contra la base que arma la herramienta nueva.
const fs = require('fs');
const path = require('path');
const { Client } = require('pg');
const original = require('./base-original');
const Migrar = require(${JSON.stringify(path.join(raizNueva, 'db', 'migrar.js'))});

async function prepararBase() {
  const c = new Client({ connectionString: process.env.DATABASE_URL });
  await c.connect();
  try {
    const { rows } = await c.query('SELECT current_database() AS base');
    if (!/_test$/.test(rows[0].base)) throw new Error('La base "' + rows[0].base + '" no es de pruebas: no se borra nada.');
    await c.query('DROP SCHEMA IF EXISTS public CASCADE; CREATE SCHEMA public;');
    await Migrar.aplicar({ cliente: c, raiz: path.join(__dirname, '..', '..', 'db'), autor: 'publicado' });
    await Migrar.aplicar({ cliente: c, raiz: ${JSON.stringify(path.join(raizNueva, 'db'))}, autor: 'compatibilidad' });
    // Que no pase en vacío: la base tiene que tener la última migración del código NUEVO
    const ultima = Migrar.leerPlan(${JSON.stringify(path.join(raizNueva, 'db'))}).versionadas.slice(-1)[0].archivo;
    const hay = await c.query("SELECT 1 FROM migraciones_aplicadas WHERE archivo = $1", [ultima]);
    if (!hay.rows.length) throw new Error('La base de compatibilidad no tiene ' + ultima + ': la prueba no probaría nada.');
    await c.query(fs.readFileSync(path.join(__dirname, '..', 'fixtures', 'datos-prueba.sql'), 'utf8'));
  } finally {
    await c.end();
  }
}

module.exports = { ...original, prepararBase };
`;
}

function principal() {
  const ref = referencia(git, process.env);
  const commit = git('rev-parse', '--short', `${ref}^{commit}`);
  const carpeta = fs.mkdtempSync(path.join(os.tmpdir(), 'andeliza-compat-'));
  const arbol = path.join(carpeta, 'codigo');
  console.log(`Código publicado: ${ref} (${commit}). Base: la de este código (${git('rev-parse', '--short', 'HEAD')}).`);
  git('worktree', 'add', '--detach', arbol, ref);
  try {
    fs.symlinkSync(path.join(RAIZ, 'node_modules'), path.join(arbol, 'node_modules'), 'junction');
    const soporte = path.join(arbol, 'tests', 'soporte');
    fs.renameSync(path.join(soporte, 'base.js'), path.join(soporte, 'base-original.js'));
    fs.writeFileSync(path.join(soporte, 'base.js'), baseAdaptada(RAIZ));

    // --forceExit: si el código publicado falla al preparar su base, sus conexiones quedan abiertas y Jest
    // no terminaría nunca (pasó con la mutación M15 de la Fase A)
    const env = { ...process.env };
    delete env.AI_AGENT;
    delete env.CLAUDECODE;
    const r = spawnSync(process.execPath, [path.join(RAIZ, 'node_modules', 'jest', 'bin', 'jest.js'), '--ci', '--forceExit', ...process.argv.slice(2)], { cwd: arbol, env, stdio: 'inherit' });
    if (r.status !== 0) {
      console.error(`\nEl código publicado (${ref}) NO pasa sus pruebas contra la base nueva: no publiques la migración antes que el código sin revisar esto.`);
      process.exitCode = 1;
    } else {
      console.log(`\nCompatible: el código publicado (${ref}) pasa todas sus pruebas contra la base migrada por este código.`);
    }
  } finally {
    try { fs.unlinkSync(path.join(arbol, 'node_modules')); } catch (_) { /* ya no estaba */ }
    git('worktree', 'remove', '--force', arbol);
    fs.rmSync(carpeta, { recursive: true, force: true });
  }
}

module.exports = { referencia };

if (require.main === module) principal();

// =====================================================================
// db/migrar.js  |  Herramienta de migraciones (Fase A, ADR 006)
//
// Una sola cadena para instalar y actualizar cualquier base: las pruebas, la CI, desarrollo y cada
// instancia de producción. Antes había tres caminos (psql a mano, un bucle en ci.yml y otro en las pruebas).
//
// Qué aplica, en este orden
//   1. Las migraciones VERSIONADAS de db/migrations (NN_nombre.sql), ordenadas por número (2 antes que 10,
//      y 100 después de 99). Cada una corre UNA sola vez. Si alguien cambia un archivo ya aplicado, la
//      herramienta se detiene antes de aplicar nada: una migración aplicada no se edita, se crea otra.
//   2. Los archivos REPETIBLES (las funciones de db/funciones y db/seguridad.sql): se vuelven a aplicar
//      cuando su contenido cambia. seguridad.sql va siempre al final y se repite cada vez que algo cambió,
//      porque una función o una tabla nueva nace con los permisos por defecto.
//
// Registro: la tabla migraciones_aplicadas guarda cada archivo aplicado, con su checksum (SHA-256 del texto
// con fin de línea LF y sin BOM, para que Windows y Linux calculen lo mismo), la fecha, quién lo aplicó y
// cuánto tardó. Una migración versionada tiene una fila; un repetible, una fila por cada versión aplicada.
//
// Transacciones (docs/operacion.md, «Si una migración falla»)
//   - Cada archivo corre en su propia transacción junto con su fila del registro: si falla a la mitad no
//     queda nada de ese archivo, ni siquiera el registro. Los archivos anteriores de la misma corrida
//     quedan aplicados (ya hicieron COMMIT) y la corrida se detiene.
//   - Las migraciones 01 a 11 (anteriores a esta herramienta) traen su propio BEGIN y COMMIT y se ejecutan
//     tal cual. Desde la 12, un archivo con BEGIN o COMMIT propios se rechaza.
//
// Seguridad de la operación
//   - Candado de sesión (pg_try_advisory_lock): si otra corrida está aplicando en la misma base, esta sale
//     sin tocar nada. Por eso exige una conexión con sesión propia: la directa o el pooler en modo sesión
//     (puerto 5432), nunca el pooler en modo transacción (6543).
//   - lock_timeout de 3 s: si una tabla está ocupada, el archivo se aborta limpio en vez de dejar en cola
//     las consultas de la aplicación detrás de él.
//   - En una base que no es de pruebas (su nombre no termina en _test), escribir exige
//     --confirmar "<nombre del negocio>". Así no se migra la base equivocada por un .env confundido.
//   - Nunca imprime la URL ni la contraseña.
//
// Uso (desde la raíz del proyecto)
//   npm run migrar                                           estado, solo lectura (no crea nada)
//   npm run migrar -- --aplicar --confirmar "Mi Negocio"     aplica lo pendiente
//   npm run migrar -- --linea-base 11 --confirmar "Mi Negocio"
//        registra 01 a 11 como aplicadas en una base que ya las tenía (instaladas a mano), sin ejecutarlas
//   Opciones: --url-env NOMBRE  toma la URL de otra variable (por defecto DATABASE_URL)
//             --sesion          con la URL del pooler en modo transacción de Supabase (puerto 6543, la de
//                               Vercel), se conecta al MISMO host por el puerto 5432 (modo sesión)
//             --lock-timeout 3s
// =====================================================================
'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');

const RAIZ_DB = __dirname;
const CANDADO = 72440150;            // clave del pg_try_advisory_lock de la herramienta
const ULTIMA_HEREDADA = 11;          // 01 a 11: instaladas a mano antes de la herramienta, con BEGIN/COMMIT propios
const ARCHIVO_SEGURIDAD = 'seguridad.sql';

class ErrorMigracion extends Error {}

// ---------------------------------------------------------------------
// Lectura del plan (funciones puras sobre archivos: tests/unit/migrar.test.js)
// ---------------------------------------------------------------------

// Mismo texto en Windows (CRLF, a veces con BOM) y en Linux (LF): es lo que se ejecuta y lo que se mide
function normalizar(texto) {
  return String(texto).replace(/^﻿/, '').replace(/\r\n?/g, '\n');
}

function checksum(texto) {
  return crypto.createHash('sha256').update(normalizar(texto), 'utf8').digest('hex');
}

// BEGIN; / COMMIT; / ROLLBACK; / START TRANSACTION; al inicio de una línea. Dentro de una función PL/pgSQL
// el BEGIN de un bloque nunca lleva punto y coma, así que no se confunde.
function traeTransaccionPropia(sql) {
  return /^[ \t]*(BEGIN|START[ \t]+TRANSACTION|COMMIT|ROLLBACK)([ \t]+(TRANSACTION|WORK))?[ \t]*;/im.test(sql);
}

function leerArchivo(raiz, relativa) {
  const sql = normalizar(fs.readFileSync(path.join(raiz, ...relativa.split('/')), 'utf8'));
  return { archivo: relativa, sql, checksum: checksum(sql), transaccionPropia: traeTransaccionPropia(sql) };
}

// Las migraciones versionadas y los repetibles, en el orden en que se aplican
function leerPlan(raiz = RAIZ_DB) {
  const dirMigraciones = path.join(raiz, 'migrations');
  const versionadas = fs.readdirSync(dirMigraciones)
    .map((nombre) => ({ nombre, m: /^(\d+)_[\w.-]+\.sql$/i.exec(nombre) }))
    .filter((x) => x.m)
    .map((x) => ({ ...leerArchivo(raiz, `migrations/${x.nombre}`), numero: Number(x.m[1]), tipo: 'versionada' }))
    .sort((a, b) => a.numero - b.numero || a.archivo.localeCompare(b.archivo));

  for (let i = 1; i < versionadas.length; i++) {
    if (versionadas[i].numero === versionadas[i - 1].numero) {
      throw new ErrorMigracion(`Dos migraciones con el número ${versionadas[i].numero}: ${versionadas[i - 1].archivo} y ${versionadas[i].archivo}.`);
    }
  }
  for (const v of versionadas) {
    if (v.transaccionPropia && v.numero > ULTIMA_HEREDADA) {
      throw new ErrorMigracion(`${v.archivo} trae BEGIN o COMMIT propios: desde la migración ${ULTIMA_HEREDADA + 1} la herramienta envuelve cada archivo en su transacción. Quítalos.`);
    }
  }

  const repetibles = [];
  const dirFunciones = path.join(raiz, 'funciones');
  if (fs.existsSync(dirFunciones)) {
    fs.readdirSync(dirFunciones).filter((n) => /\.sql$/i.test(n)).sort()
      .forEach((n) => repetibles.push(leerArchivo(raiz, `funciones/${n}`)));
  }
  if (fs.existsSync(path.join(raiz, ARCHIVO_SEGURIDAD))) {
    repetibles.push({ ...leerArchivo(raiz, ARCHIVO_SEGURIDAD), siempreAlFinal: true });
  }
  for (const r of repetibles) {
    r.tipo = 'repetible';
    r.siempreAlFinal = Boolean(r.siempreAlFinal);
    if (r.transaccionPropia) {
      throw new ErrorMigracion(`${r.archivo} trae BEGIN o COMMIT propios: la herramienta envuelve cada archivo repetible en su transacción. Quítalos.`);
    }
  }
  return { versionadas, repetibles };
}

// Tablas que una migración crea (para comprobar la línea base: que la base de verdad las tenga)
function tablasQueCrea(sql) {
  const nombres = new Set();
  const re = /CREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?(?:public\.)?"?([a-z_][a-z0-9_]*)"?\s*\(/gi;
  let m;
  while ((m = re.exec(sql))) nombres.add(m[1].toLowerCase());
  return [...nombres];
}

// ---------------------------------------------------------------------
// Reglas de la conexión y de la confirmación (puras)
// ---------------------------------------------------------------------

// El candado de sesión no se sostiene detrás del pooler en modo transacción (cada sentencia puede ir a una
// conexión distinta del servidor)
function validarUrl(url) {
  if (!url) throw new ErrorMigracion('Falta la URL de la base (DATABASE_URL o la variable de --url-env).');
  let u;
  try { u = new URL(url); } catch (_) { throw new ErrorMigracion('La URL de la base no es válida.'); }
  if (!/^postgres(ql)?:$/.test(u.protocol)) throw new ErrorMigracion('La URL no es de PostgreSQL.');
  if (u.port === '6543' || /pgbouncer=true/i.test(u.search)) {
    throw new ErrorMigracion('La URL es del pooler en modo transacción (puerto 6543): agrega --sesion para usar el modo sesión del mismo host (puerto 5432), o usa la conexión directa. El candado de la herramienta necesita una sesión propia.');
  }
  return u;
}

// --sesion: el pooler de Supabase atiende en el mismo host el modo transacción (6543) y el modo sesión (5432).
// Así se puede usar la misma DATABASE_URL de Vercel sin copiar otra cadena con la contraseña.
function urlDeSesion(url) {
  let u;
  try { u = new URL(url); } catch (_) { throw new ErrorMigracion('La URL de la base no es válida.'); }
  if (u.port === '6543') u.port = '5432';
  u.searchParams.delete('pgbouncer');
  return u.toString();
}

const esBaseDePrueba = (base) => /_test$/i.test(String(base || ''));

// Lanza un error si hace falta --confirmar y no coincide con el nombre del negocio de la base
function exigirConfirmacion({ base, nombre, confirmar }) {
  if (esBaseDePrueba(base)) return;
  if (confirmar === undefined || confirmar === null || confirmar === '') {
    throw new ErrorMigracion(`La base es «${nombre}» y no es de pruebas: para escribir en ella agrega --confirmar "${nombre}".`);
  }
  if (String(confirmar).trim() !== String(nombre).trim()) {
    throw new ErrorMigracion(`--confirmar dice «${confirmar}», pero la base es «${nombre}». No se tocó nada.`);
  }
}

// ---------------------------------------------------------------------
// Operaciones sobre la base (reciben un cliente de pg ya conectado)
// ---------------------------------------------------------------------

const DDL_REGISTRO = `
CREATE TABLE IF NOT EXISTS migraciones_aplicadas (
  id           BIGSERIAL   PRIMARY KEY,
  archivo      TEXT        NOT NULL CHECK (btrim(archivo) <> ''),
  tipo         TEXT        NOT NULL CHECK (tipo IN ('versionada', 'repetible')),
  checksum     CHAR(64)    NOT NULL CHECK (checksum ~ '^[0-9a-f]{64}$'),
  modo         TEXT        NOT NULL DEFAULT 'aplicada' CHECK (modo IN ('aplicada', 'linea_base')),
  aplicada_en  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  aplicada_por TEXT        NOT NULL DEFAULT current_user,
  duracion_ms  INTEGER     NOT NULL DEFAULT 0 CHECK (duracion_ms >= 0)
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_migraciones_versionada ON migraciones_aplicadas (archivo) WHERE tipo = 'versionada';
CREATE INDEX IF NOT EXISTS ix_migraciones_archivo ON migraciones_aplicadas (archivo, id);
ALTER TABLE migraciones_aplicadas ENABLE ROW LEVEL SECURITY;
DO $$
DECLARE r TEXT;
BEGIN
  FOR r IN SELECT rolname FROM pg_roles WHERE rolname IN ('anon', 'authenticated') LOOP
    EXECUTE format('REVOKE ALL ON migraciones_aplicadas FROM %I', r);
    EXECUTE format('REVOKE ALL ON SEQUENCE migraciones_aplicadas_id_seq FROM %I', r);
  END LOOP;
END $$;`;

async function identificar(cliente) {
  const { rows } = await cliente.query(`
    SELECT current_database() AS base,
           to_regclass('public.configuracion_negocio') IS NOT NULL AS hay_negocio,
           to_regclass('public.migraciones_aplicadas') IS NOT NULL AS hay_registro`);
  const { base, hay_negocio: hayNegocio, hay_registro: hayRegistro } = rows[0];
  let nombre = null;
  if (hayNegocio) {
    const r = await cliente.query('SELECT nombre FROM configuracion_negocio ORDER BY id LIMIT 1');
    nombre = r.rows[0] && r.rows[0].nombre ? String(r.rows[0].nombre) : null;
  }
  return { base, nombre: nombre || `base ${base}`, hayRegistro };
}

async function leerRegistro(cliente) {
  const { rows } = await cliente.query(
    'SELECT archivo, tipo, checksum, modo FROM migraciones_aplicadas ORDER BY id'
  );
  const versionadas = new Map();
  const repetibles = new Map();   // archivo -> { ultimo, historial: Set }
  for (const f of rows) {
    if (f.tipo === 'versionada') versionadas.set(f.archivo, f);
    else {
      const r = repetibles.get(f.archivo) || { ultimo: null, historial: new Set() };
      r.ultimo = f.checksum;
      r.historial.add(f.checksum);
      repetibles.set(f.archivo, r);
    }
  }
  return { versionadas, repetibles };
}

// Compara el plan (lo que trae el código) con el registro (lo que tiene la base). Puro: lo usan --estado,
// --aplicar y la comprobación del esquema de /salud.
function comparar(plan, registro) {
  const versionadas = plan.versionadas.map((v) => {
    const fila = registro.versionadas.get(v.archivo);
    let estado = 'pendiente';
    if (fila) estado = fila.checksum === v.checksum ? 'aplicada' : 'alterada';
    return { archivo: v.archivo, numero: v.numero, estado, modo: fila ? fila.modo : null };
  });
  const enCodigo = new Set(plan.versionadas.map((v) => v.archivo));
  const soloEnBase = [...registro.versionadas.keys()].filter((a) => !enCodigo.has(a));
  const repetibles = plan.repetibles.map((r) => {
    const reg = registro.repetibles.get(r.archivo);
    let estado = 'pendiente';                                         // nunca se aplicó esta versión
    if (reg && reg.ultimo === r.checksum) estado = 'al_dia';
    else if (reg && reg.historial.has(r.checksum)) estado = 'anterior'; // la base tiene una versión más nueva
    return { archivo: r.archivo, estado, siempreAlFinal: r.siempreAlFinal };
  });
  const numeroDe = new Map(plan.versionadas.map((v) => [v.archivo, v.numero]));
  const maxAplicada = Math.max(0, ...versionadas.filter((v) => v.estado !== 'pendiente').map((v) => v.numero));
  const fueraDeOrden = versionadas.filter((v) => v.estado === 'pendiente' && numeroDe.get(v.archivo) < maxAplicada);
  return { versionadas, repetibles, soloEnBase, fueraDeOrden };
}

async function estado({ cliente, raiz = RAIZ_DB } = {}) {
  const plan = leerPlan(raiz);
  const id = await identificar(cliente);
  const registro = id.hayRegistro ? await leerRegistro(cliente) : { versionadas: new Map(), repetibles: new Map() };
  return { ...id, ...comparar(plan, registro) };
}

// Para /salud y el monitoreo (Fase A): ¿la base tiene todo lo que este código necesita? Solo lectura.
//   al_dia        todas las migraciones del código aplicadas y cada repetible en esta versión (o en una más
//                 nueva: entre migrar y desplegar la base va adelantada, y eso es normal)
//   desfasado     falta una migración, un repetible nunca se aplicó en esta versión, o una migración aplicada
//                 cambió en el código
//   sin_registro  la base todavía no usa la herramienta (no tiene migraciones_aplicadas)
async function estadoEsquema({ cliente, plan }) {
  const { rows } = await cliente.query("SELECT to_regclass('public.migraciones_aplicadas') IS NOT NULL AS hay");
  if (!rows[0].hay) return { estado: 'sin_registro', pendientes: plan.versionadas.length + plan.repetibles.length, alteradas: 0 };
  const cmp = comparar(plan, await leerRegistro(cliente));
  const pendientes = cmp.versionadas.filter((v) => v.estado === 'pendiente').length
    + cmp.repetibles.filter((r) => r.estado === 'pendiente').length;
  const alteradas = cmp.versionadas.filter((v) => v.estado === 'alterada').length;
  return { estado: pendientes || alteradas ? 'desfasado' : 'al_dia', pendientes, alteradas };
}

async function conCandado(cliente, fn) {
  const { rows } = await cliente.query('SELECT pg_try_advisory_lock($1) AS ok', [CANDADO]);
  if (!rows[0].ok) throw new ErrorMigracion('Otra migración está en curso en esta base: espera a que termine y vuelve a intentar. No se tocó nada.');
  try {
    return await fn();
  } finally {
    try { await cliente.query('SELECT pg_advisory_unlock($1)', [CANDADO]); } catch (_) { /* la sesión se cerró: el candado se fue con ella */ }
  }
}

async function registrar(cliente, item, modo, autor, ms) {
  await cliente.query(
    'INSERT INTO migraciones_aplicadas (archivo, tipo, checksum, modo, aplicada_por, duracion_ms) VALUES ($1, $2, $3, $4, $5, $6)',
    [item.archivo, item.tipo, item.checksum, modo, autor, Math.max(0, Math.round(ms))]
  );
}

// Un archivo y su fila del registro, juntos o nada
async function aplicarArchivo(cliente, item, autor) {
  const inicio = Date.now();
  try {
    if (item.transaccionPropia) {
      // 01 a 11: traen su BEGIN/COMMIT. Si fallan, su propio ROLLBACK (o el de la sentencia múltiple) deja
      // la base como estaba; el registro va después, solo si terminó bien.
      await cliente.query(item.sql);
      await registrar(cliente, item, 'aplicada', autor, Date.now() - inicio);
    } else {
      await cliente.query('BEGIN');
      await cliente.query(item.sql);
      await registrar(cliente, item, 'aplicada', autor, Date.now() - inicio);
      await cliente.query('COMMIT');
    }
  } catch (err) {
    try { await cliente.query('ROLLBACK'); } catch (_) { /* no había transacción abierta */ }
    const e = new ErrorMigracion(`${item.archivo}: ${err.message}\n  No quedó nada de este archivo (ni su registro). Los archivos anteriores de esta corrida sí quedaron aplicados.`);
    e.archivo = item.archivo;
    e.causa = err;
    throw e;
  }
  return Date.now() - inicio;
}

function autorPorDefecto() {
  if (process.env.MIGRAR_AUTOR) return process.env.MIGRAR_AUTOR;
  try { return os.userInfo().username || 'desconocido'; } catch (_) { return 'desconocido'; }
}

async function aplicar({ cliente, raiz = RAIZ_DB, confirmar, autor = autorPorDefecto(), lockTimeout = '3s', log = () => {} } = {}) {
  const plan = leerPlan(raiz);   // si el plan tiene errores, no se toca la base
  const id = await identificar(cliente);
  exigirConfirmacion({ base: id.base, nombre: id.nombre, confirmar });

  return conCandado(cliente, async () => {
    // Una base instalada a mano (con tablas, sin registro) necesita primero la línea base: si no, la herramienta
    // intentaría la migración 01 encima de sus datos. Fallaría en el primer CREATE TABLE y su transacción no
    // dejaría nada, pero el mensaje confunde y no conviene depender de eso.
    if (!id.hayRegistro) {
      const { rows } = await cliente.query("SELECT COUNT(*)::int AS n FROM pg_tables WHERE schemaname = 'public'");
      if (rows[0].n > 0) {
        throw new ErrorMigracion(`La base «${id.nombre}» ya tiene ${rows[0].n} tablas y no tiene registro de migraciones: si se instaló a mano, marca primero la línea base (--linea-base 11). No se tocó nada.`);
      }
    }
    await cliente.query(DDL_REGISTRO);
    const cmp = comparar(plan, await leerRegistro(cliente));
    const alteradas = cmp.versionadas.filter((v) => v.estado === 'alterada');
    if (alteradas.length) {
      throw new ErrorMigracion(`Estas migraciones ya aplicadas cambiaron en el código: ${alteradas.map((v) => v.archivo).join(', ')}. Una migración aplicada no se edita: devuelve el archivo a como estaba y crea una migración nueva. No se aplicó nada.`);
    }
    if (cmp.fueraDeOrden.length) {
      throw new ErrorMigracion(`Estas migraciones son anteriores a la última aplicada y no se aplicaron: ${cmp.fueraDeOrden.map((v) => v.archivo).join(', ')}. Renuméralas después de la última. No se aplicó nada.`);
    }

    await cliente.query(`SET lock_timeout = '${String(lockTimeout).replace(/[^0-9a-z]/gi, '')}'`);
    const resultado = { base: id.base, nombre: id.nombre, versionadas: [], repetibles: [] };
    try {
      const pendientes = new Set(cmp.versionadas.filter((v) => v.estado === 'pendiente').map((v) => v.archivo));
      for (const v of plan.versionadas.filter((x) => pendientes.has(x.archivo))) {
        const ms = await aplicarArchivo(cliente, v, autor);
        resultado.versionadas.push(v.archivo);
        log(`  ✓ ${v.archivo} (${ms} ms)`);
      }
      const porArchivo = new Map(cmp.repetibles.map((r) => [r.archivo, r]));
      for (const r of plan.repetibles.filter((x) => !x.siempreAlFinal)) {
        if (porArchivo.get(r.archivo).estado === 'al_dia') continue;
        const ms = await aplicarArchivo(cliente, r, autor);
        resultado.repetibles.push(r.archivo);
        log(`  ✓ ${r.archivo} (${ms} ms)`);
      }
      const algoCambio = resultado.versionadas.length + resultado.repetibles.length > 0;
      for (const r of plan.repetibles.filter((x) => x.siempreAlFinal)) {
        if (!algoCambio && porArchivo.get(r.archivo).estado === 'al_dia') continue;
        const ms = await aplicarArchivo(cliente, r, autor);
        resultado.repetibles.push(r.archivo);
        log(`  ✓ ${r.archivo} (${ms} ms)`);
      }
    } finally {
      try { await cliente.query('RESET lock_timeout'); } catch (_) { /* la sesión se cerró */ }
    }
    return resultado;
  });
}

// Registra 01..hasta como aplicadas en una base que ya las tiene (instaladas a mano), sin ejecutarlas.
// Antes comprueba que existan las tablas que esas migraciones crean.
async function lineaBase({ cliente, raiz = RAIZ_DB, hasta, confirmar, autor = autorPorDefecto() } = {}) {
  const tope = Number(hasta);
  if (!Number.isInteger(tope) || tope < 1) throw new ErrorMigracion('--linea-base necesita el número de la última migración que la base ya tiene (por ejemplo, 11).');
  const plan = leerPlan(raiz);
  const incluidas = plan.versionadas.filter((v) => v.numero <= tope);
  if (!incluidas.length || incluidas[incluidas.length - 1].numero !== tope) {
    throw new ErrorMigracion(`No hay una migración con el número ${tope} en el código.`);
  }
  const id = await identificar(cliente);
  exigirConfirmacion({ base: id.base, nombre: id.nombre, confirmar });

  const faltan = [];
  for (const v of incluidas) {
    for (const t of tablasQueCrea(v.sql)) {
      const { rows } = await cliente.query('SELECT to_regclass($1) IS NOT NULL AS hay', [`public.${t}`]);
      if (!rows[0].hay) faltan.push(`${t} (${v.archivo})`);
    }
  }
  if (faltan.length) {
    throw new ErrorMigracion(`La base no tiene estas tablas, así que no tiene aplicadas todas las migraciones hasta la ${tope}: ${faltan.join(', ')}. No se registró nada.`);
  }

  return conCandado(cliente, async () => {
    await cliente.query(DDL_REGISTRO);
    const registro = await leerRegistro(cliente);
    if (registro.versionadas.size) {
      throw new ErrorMigracion('La base ya tiene migraciones registradas: la línea base solo se marca una vez, en una base que todavía no usa la herramienta.');
    }
    await cliente.query('BEGIN');
    try {
      for (const v of incluidas) await registrar(cliente, v, 'linea_base', autor, 0);
      await cliente.query('COMMIT');
    } catch (err) {
      await cliente.query('ROLLBACK');
      throw err;
    }
    return { base: id.base, nombre: id.nombre, registradas: incluidas.map((v) => v.archivo) };
  });
}

// ---------------------------------------------------------------------
// Línea de comandos
// ---------------------------------------------------------------------

function leerArgumentos(argv) {
  const opciones = { modo: 'estado', urlEnv: 'DATABASE_URL', lockTimeout: '3s' };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const siguiente = () => {
      if (i + 1 >= argv.length) throw new ErrorMigracion(`Falta el valor de ${a}.`);
      return argv[++i];
    };
    if (a === '--aplicar') opciones.modo = 'aplicar';
    else if (a === '--estado') opciones.modo = 'estado';
    else if (a === '--linea-base') { opciones.modo = 'linea-base'; opciones.hasta = siguiente(); }
    else if (a === '--confirmar') opciones.confirmar = siguiente();
    else if (a === '--url-env') opciones.urlEnv = siguiente();
    else if (a === '--lock-timeout') opciones.lockTimeout = siguiente();
    else if (a === '--sesion') opciones.sesion = true;
    else throw new ErrorMigracion(`Opción desconocida: ${a}`);
  }
  return opciones;
}

function imprimirEstado(e) {
  const etiqueta = { pendiente: 'pendiente', aplicada: 'aplicada', alterada: 'ALTERADA (cambió después de aplicarse)', al_dia: 'al día', anterior: 'la base tiene una versión más nueva' };
  console.log(`Base: «${e.nombre}» (${e.base})${e.hayRegistro ? '' : ' — todavía sin registro de migraciones'}`);
  console.log('Migraciones versionadas:');
  for (const v of e.versionadas) console.log(`  ${v.estado === 'aplicada' ? '✓' : '·'} ${v.archivo}: ${etiqueta[v.estado]}${v.modo === 'linea_base' ? ' (línea base)' : ''}`);
  for (const a of e.soloEnBase) console.log(`  ! ${a}: está en la base pero no en este código (la base va adelantada)`);
  console.log('Repetibles:');
  for (const r of e.repetibles) console.log(`  ${r.estado === 'al_dia' ? '✓' : '·'} ${r.archivo}: ${etiqueta[r.estado]}`);
}

async function principal(argv) {
  const opciones = leerArgumentos(argv);
  if (process.env.NODE_ENV !== 'test') require('dotenv').config();
  const original = process.env[opciones.urlEnv];
  if (!original) throw new ErrorMigracion(`Falta la URL de la base en la variable ${opciones.urlEnv}.`);
  const url = opciones.sesion ? urlDeSesion(original) : original;
  validarUrl(url);
  const { Client } = require('pg');
  const esLocal = /@(localhost|127\.0\.0\.1)[:/]/.test(url);
  const cliente = new Client({ connectionString: url, ssl: esLocal ? false : { rejectUnauthorized: false } });
  await cliente.connect();
  try {
    if (opciones.modo === 'estado') {
      imprimirEstado(await estado({ cliente }));
    } else if (opciones.modo === 'aplicar') {
      const id = await identificar(cliente);
      console.log(`Base: «${id.nombre}» (${id.base})`);
      const r = await aplicar({ cliente, confirmar: opciones.confirmar, lockTimeout: opciones.lockTimeout, log: console.log });
      const total = r.versionadas.length + r.repetibles.length;
      console.log(total ? `Listo: ${r.versionadas.length} migraciones y ${r.repetibles.length} repetibles aplicados.` : 'La base ya estaba al día: no se aplicó nada.');
    } else {
      const r = await lineaBase({ cliente, hasta: opciones.hasta, confirmar: opciones.confirmar });
      console.log(`Base: «${r.nombre}» (${r.base})\nLínea base registrada: ${r.registradas.length} migraciones (${r.registradas[0]} a ${r.registradas[r.registradas.length - 1]}). No se ejecutó ninguna.`);
    }
  } finally {
    await cliente.end();
  }
}

if (require.main === module) {
  principal(process.argv.slice(2)).catch((err) => {
    console.error(err instanceof ErrorMigracion ? err.message : `Error: ${err.message}`);
    process.exit(1);
  });
}

module.exports = {
  RAIZ_DB, CANDADO, ULTIMA_HEREDADA, ErrorMigracion,
  normalizar, checksum, traeTransaccionPropia, leerPlan, tablasQueCrea, validarUrl, urlDeSesion, esBaseDePrueba, exigirConfirmacion,
  comparar, identificar, leerRegistro, estado, estadoEsquema, aplicar, lineaBase, leerArgumentos,
};

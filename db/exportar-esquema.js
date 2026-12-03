#!/usr/bin/env node
// Exporta la ESTRUCTURA de la base (tablas, columnas, llaves, índices, disparadores, vistas y funciones) a JSON,
// sin un solo dato: solo consulta el catálogo de PostgreSQL (pg_catalog), nunca las tablas del negocio.
// Corre dentro de una transacción de SOLO LECTURA, así que no puede cambiar nada aunque se use contra producción.
//
// Uso (desde la raíz del repositorio):
//   node db/exportar-esquema.js                      → escribe docs/db-export.json
//   node db/exportar-esquema.js otra/ruta.json       → escribe en otra ruta
//   node db/exportar-esquema.js -                    → lo muestra en pantalla
// La conexión sale de DATABASE_URL (variable de entorno o archivo .env). La URL nunca se imprime.
const fs = require('fs');
const path = require('path');
const { Client } = require('pg');

if (!process.env.DATABASE_URL) require('dotenv').config();

const ESQUEMA = process.env.ESQUEMA || 'public';
const ACCIONES_FK = { a: 'NO ACTION', r: 'RESTRICT', c: 'CASCADE', n: 'SET NULL', d: 'SET DEFAULT' };
const TIPOS_RESTRICCION = { p: 'llave_primaria', f: 'llave_foranea', u: 'unica', c: 'verificacion', x: 'exclusion' };

// Objetos que pertenecen a una extensión (por ejemplo, las funciones de pgcrypto) no son del sistema: se omiten
const NO_ES_DE_EXTENSION = (columnaOid) => `NOT EXISTS (SELECT 1 FROM pg_depend d WHERE d.objid = ${columnaOid} AND d.deptype = 'e')`;

async function leerEsquema(cliente) {
  const version = (await cliente.query('SHOW server_version')).rows[0].server_version;
  const base = (await cliente.query('SELECT current_database() AS base')).rows[0].base;

  const relaciones = (await cliente.query(
    `SELECT c.oid, c.relname AS nombre, c.relkind AS clase, obj_description(c.oid, 'pg_class') AS descripcion,
            c.relrowsecurity AS rls
       FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = $1 AND c.relkind IN ('r', 'p', 'v', 'm') AND ${NO_ES_DE_EXTENSION('c.oid')}
      ORDER BY c.relname`, [ESQUEMA])).rows;
  const oids = relaciones.map((r) => r.oid);

  const columnas = (await cliente.query(
    `SELECT a.attrelid AS oid, a.attname AS nombre, format_type(a.atttypid, a.atttypmod) AS tipo,
            NOT a.attnotnull AS acepta_nulo, pg_get_expr(ad.adbin, ad.adrelid) AS por_defecto,
            col_description(a.attrelid, a.attnum) AS descripcion
       FROM pg_attribute a LEFT JOIN pg_attrdef ad ON ad.adrelid = a.attrelid AND ad.adnum = a.attnum
      WHERE a.attrelid = ANY($1::oid[]) AND a.attnum > 0 AND NOT a.attisdropped
      ORDER BY a.attrelid, a.attnum`, [oids])).rows;

  const restricciones = (await cliente.query(
    `SELECT con.conrelid AS oid, con.conname AS nombre, con.contype AS tipo, pg_get_constraintdef(con.oid) AS definicion,
            ARRAY(SELECT att.attname::text FROM unnest(con.conkey) WITH ORDINALITY k(num, orden)
                    JOIN pg_attribute att ON att.attrelid = con.conrelid AND att.attnum = k.num ORDER BY k.orden) AS columnas,
            ref.relname AS tabla_referida,
            ARRAY(SELECT att.attname::text FROM unnest(con.confkey) WITH ORDINALITY k(num, orden)
                    JOIN pg_attribute att ON att.attrelid = con.confrelid AND att.attnum = k.num ORDER BY k.orden) AS columnas_referidas,
            con.confdeltype AS al_borrar, con.confupdtype AS al_actualizar
       FROM pg_constraint con LEFT JOIN pg_class ref ON ref.oid = con.confrelid
      WHERE con.conrelid = ANY($1::oid[])
      ORDER BY con.conrelid, con.contype, con.conname`, [oids])).rows;

  const indices = (await cliente.query(
    `SELECT i.indrelid AS oid, ic.relname AS nombre, pg_get_indexdef(i.indexrelid) AS definicion,
            i.indisunique AS unico, i.indisprimary AS primario
       FROM pg_index i JOIN pg_class ic ON ic.oid = i.indexrelid
      WHERE i.indrelid = ANY($1::oid[])
      ORDER BY ic.relname`, [oids])).rows;

  const disparadores = (await cliente.query(
    `SELECT t.tgrelid AS oid, t.tgname AS nombre, pg_get_triggerdef(t.oid) AS definicion
       FROM pg_trigger t
      WHERE t.tgrelid = ANY($1::oid[]) AND NOT t.tgisinternal
      ORDER BY t.tgname`, [oids])).rows;

  const vistasSql = (await cliente.query(
    `SELECT c.oid, pg_get_viewdef(c.oid, true) AS definicion
       FROM pg_class c WHERE c.oid = ANY($1::oid[]) AND c.relkind IN ('v', 'm')`, [oids])).rows;

  const funciones = (await cliente.query(
    `SELECT p.proname AS nombre, pg_get_function_arguments(p.oid) AS argumentos, pg_get_function_result(p.oid) AS retorna,
            l.lanname AS lenguaje,
            CASE p.prokind WHEN 'f' THEN 'funcion' WHEN 'p' THEN 'procedimiento' WHEN 'a' THEN 'agregada' ELSE 'ventana' END AS tipo,
            obj_description(p.oid, 'pg_proc') AS descripcion
       FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace JOIN pg_language l ON l.oid = p.prolang
      WHERE n.nspname = $1 AND ${NO_ES_DE_EXTENSION('p.oid')}
      ORDER BY p.proname, pg_get_function_arguments(p.oid)`, [ESQUEMA])).rows;

  const de = (lista, oid) => lista.filter((x) => x.oid === oid);
  const sinVacios = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== null && v !== undefined));

  const armarColumnas = (oid) => de(columnas, oid).map((c) => sinVacios({
    nombre: c.nombre, tipo: c.tipo, acepta_nulo: c.acepta_nulo, por_defecto: c.por_defecto, descripcion: c.descripcion,
  }));

  const tablas = relaciones.filter((r) => r.clase === 'r' || r.clase === 'p').map((t) => {
    const propias = de(restricciones, t.oid);
    const primaria = propias.find((r) => r.tipo === 'p');
    return sinVacios({
      nombre: t.nombre,
      descripcion: t.descripcion,
      seguridad_por_filas: t.rls,
      columnas: armarColumnas(t.oid),
      llave_primaria: primaria ? primaria.columnas : [],
      llaves_foraneas: propias.filter((r) => r.tipo === 'f').map((r) => ({
        nombre: r.nombre, columnas: r.columnas,
        referencia: { tabla: r.tabla_referida, columnas: r.columnas_referidas },
        al_borrar: ACCIONES_FK[r.al_borrar], al_actualizar: ACCIONES_FK[r.al_actualizar],
      })),
      restricciones: propias.filter((r) => r.tipo !== 'p' && r.tipo !== 'f').map((r) => ({
        nombre: r.nombre, tipo: TIPOS_RESTRICCION[r.tipo] || r.tipo, definicion: r.definicion,
      })),
      indices: de(indices, t.oid).map((i) => ({ nombre: i.nombre, unico: i.unico, primario: i.primario, definicion: i.definicion })),
      disparadores: de(disparadores, t.oid).map((d) => ({ nombre: d.nombre, definicion: d.definicion })),
    });
  });

  const vistas = relaciones.filter((r) => r.clase === 'v' || r.clase === 'm').map((v) => sinVacios({
    nombre: v.nombre,
    materializada: v.clase === 'm',
    descripcion: v.descripcion,
    columnas: armarColumnas(v.oid),
    definicion: (vistasSql.find((x) => x.oid === v.oid) || {}).definicion,
  }));

  return {
    descripcion: 'Esquema de la base de datos de Andeliza ERP: solo la estructura, sin datos. Generado con db/exportar-esquema.js.',
    generado_en: new Date().toISOString(),
    postgresql: version,
    base,
    esquema: ESQUEMA,
    resumen: {
      tablas: tablas.length,
      vistas: vistas.length,
      columnas: tablas.reduce((s, t) => s + t.columnas.length, 0),
      llaves_foraneas: tablas.reduce((s, t) => s + t.llaves_foraneas.length, 0),
      indices: tablas.reduce((s, t) => s + t.indices.length, 0),
      disparadores: tablas.reduce((s, t) => s + t.disparadores.length, 0),
      funciones: funciones.length,
    },
    tablas,
    vistas,
    funciones: funciones.map(sinVacios),
  };
}

async function principal() {
  const url = process.env.DATABASE_URL;
  if (!url) {
    console.error('Falta DATABASE_URL. Defínela en la terminal o en el archivo .env (la del panel de Supabase, "Connection string").');
    process.exit(1);
  }
  const destino = process.argv[2] || path.join('docs', 'db-export.json');
  const esLocal = /@(localhost|127\.0\.0\.1)[:/]/.test(url);
  const cliente = new Client({ connectionString: url, ssl: esLocal ? false : { rejectUnauthorized: false } });

  await cliente.connect();
  try {
    await cliente.query('BEGIN TRANSACTION READ ONLY');            // nada de lo que sigue puede escribir
    await cliente.query("SET LOCAL statement_timeout = '30s'");
    const esquema = await leerEsquema(cliente);
    await cliente.query('ROLLBACK');

    const json = JSON.stringify(esquema, null, 2) + '\n';
    if (destino === '-') {
      process.stdout.write(json);
    } else {
      fs.mkdirSync(path.dirname(path.resolve(destino)), { recursive: true });
      fs.writeFileSync(destino, json);
      const r = esquema.resumen;
      console.log(`Esquema exportado a ${destino}: ${r.tablas} tablas, ${r.vistas} vistas, ${r.columnas} columnas, `
        + `${r.llaves_foraneas} llaves foráneas, ${r.indices} índices, ${r.disparadores} disparadores y ${r.funciones} funciones `
        + `(PostgreSQL ${esquema.postgresql}). Sin datos.`);
    }
  } finally {
    await cliente.end();
  }
}

if (require.main === module) {
  principal().catch((err) => {
    console.error('No se pudo exportar el esquema:', err.message);
    process.exit(1);
  });
}

module.exports = { leerEsquema };

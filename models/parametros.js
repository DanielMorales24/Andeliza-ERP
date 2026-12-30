// Parámetros legales y del negocio con historial (Fase A, ADR 007).
// Las reglas (vigencias sin traslape, valores inmutables, fuente obligatoria en lo legal) viven en la base:
// db/migrations/12_fase_a_parametros.sql y db/funciones/05_parametros.sql. Aquí solo se leen y se llama a
// registrar_parametro y anular_parametro.
const db = require('../db');

// Todas las definiciones con su valor vigente hoy (en Honduras) y su historial completo, el más reciente primero
async function listar() {
  const [defs, valores] = await Promise.all([
    db.query(
      `SELECT clave, nombre, descripcion, modulo, ambito, tipo_valor, unidad, valor_minimo, valor_maximo, editable, orden
         FROM parametros_definicion ORDER BY modulo, orden, clave`
    ),
    db.query(
      `SELECT p.id, p.clave, p.anio, p.valor, p.fuente, p.vigente_desde, p.vigente_hasta, p.notas, p.registrado_en,
              u.nombre AS registrado_por_nombre, p.anulado, p.anulado_motivo, p.anulado_en, ua.nombre AS anulado_por_nombre,
              (NOT p.anulado AND p.vigente_desde <= hoy_negocio() AND (p.vigente_hasta IS NULL OR p.vigente_hasta >= hoy_negocio())) AS vigente,
              (NOT p.anulado AND p.vigente_desde > hoy_negocio()) AS programado
         FROM parametros p
         LEFT JOIN usuarios u ON u.id = p.registrado_por
         LEFT JOIN usuarios ua ON ua.id = p.anulado_por
        ORDER BY p.clave, p.vigente_desde DESC, p.id DESC`
    ),
  ]);
  const porClave = new Map(defs.rows.map((d) => [d.clave, { ...d, vigente: null, historial: [] }]));
  for (const v of valores.rows) {
    const d = porClave.get(v.clave);
    if (!d) continue;
    d.historial.push(v);
    if (v.vigente) d.vigente = v;
  }
  return [...porClave.values()];
}

async function registrar({ clave, valor, vigenteDesde, fuente, notas, usuarioId }) {
  const { rows } = await db.query(
    'SELECT registrar_parametro($1, $2::jsonb, $3::date, $4, $5, $6) AS id',
    [clave, JSON.stringify(valor), vigenteDesde, fuente || null, notas || null, usuarioId]
  );
  return rows[0].id;
}

async function anular({ id, motivo, usuarioId }) {
  const { rows } = await db.query('SELECT anular_parametro($1, $2, $3) AS r', [id, motivo, usuarioId]);
  return rows[0].r;
}

async function definicion(clave) {
  const { rows } = await db.query('SELECT clave, nombre, ambito, tipo_valor, editable FROM parametros_definicion WHERE clave = $1', [clave]);
  return rows[0] || null;
}

// El valor que rige hoy (texto, número, booleano o JSON, según la definición)
const vigente = async (clave) => (await db.query('SELECT parametro_vigente($1) AS valor', [clave])).rows[0].valor;

module.exports = { listar, registrar, anular, definicion, vigente };

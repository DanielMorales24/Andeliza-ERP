// Establecimientos y puntos de emisión (Fase B1). Qué se puede desactivar, borrar o elegir lo decide la base
// (db/funciones/15_establecimientos.sql): aquí solo se lee y se escribe.
const db = require('../db');

// Cada establecimiento con sus puntos. El prefijo es el comienzo del número de factura: 000-001
async function listar() {
  const { rows } = await db.query(
    `SELECT e.id, e.codigo, e.nombre, e.direccion, e.activo,
            COALESCE(json_agg(json_build_object(
              'id', p.id, 'codigo', p.codigo, 'nombre', p.nombre, 'activo', p.activo,
              'prefijo', e.codigo || '-' || p.codigo, 'predeterminado', p.id = n.punto_emision_id
            ) ORDER BY p.codigo) FILTER (WHERE p.id IS NOT NULL), '[]') AS puntos
       FROM establecimientos e
       CROSS JOIN configuracion_negocio n
       LEFT JOIN puntos_emision p ON p.establecimiento_id = e.id
      WHERE n.id = 1
      GROUP BY e.id, n.punto_emision_id
      ORDER BY e.codigo`
  );
  return rows;
}

const uno = async (texto, params) => (await db.query(texto, params)).rows[0] || null;

const crear = (d) => uno('INSERT INTO establecimientos (codigo, nombre, direccion) VALUES ($1, $2, $3) RETURNING id', [d.codigo, d.nombre, d.direccion]);
const actualizar = (id, d) => uno(
  'UPDATE establecimientos SET codigo = $2, nombre = $3, direccion = $4, activo = $5 WHERE id = $1 RETURNING id', [id, d.codigo, d.nombre, d.direccion, d.activo]
);
const eliminar = (id) => uno('DELETE FROM establecimientos WHERE id = $1 RETURNING codigo', [id]);

const crearPunto = (d) => uno(
  'INSERT INTO puntos_emision (establecimiento_id, codigo, nombre) VALUES ($1, $2, $3) RETURNING id', [d.establecimientoId, d.codigo, d.nombre]
);
const actualizarPunto = (id, d) => uno(
  'UPDATE puntos_emision SET codigo = $2, nombre = $3, activo = $4 WHERE id = $1 RETURNING id', [id, d.codigo, d.nombre, d.activo]
);
const eliminarPunto = (id) => uno('DELETE FROM puntos_emision WHERE id = $1 RETURNING codigo', [id]);
const elegirPredeterminado = (id) => uno(
  `UPDATE configuracion_negocio n SET punto_emision_id = p.id
     FROM puntos_emision p JOIN establecimientos e ON e.id = p.establecimiento_id
    WHERE n.id = 1 AND p.id = $1 RETURNING e.codigo || '-' || p.codigo AS prefijo`, [id]
);

module.exports = { listar, crear, actualizar, eliminar, crearPunto, actualizarPunto, eliminarPunto, elegirPredeterminado };

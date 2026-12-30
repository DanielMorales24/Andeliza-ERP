-- =====================================================================
-- funciones/65_estadisticas.sql  |  La base común de las estadísticas
--
-- Archivo REPETIBLE (db/migrar.js, ADR 006). La función nació en la migración 06 y cambió en la 09; se define
-- aquí desde la Fase B1, cuando cada línea de venta empezó a guardar su base y su ISV. Las demás funciones de
-- estadísticas parten de esta y siguen en la migración 06.
-- =====================================================================

-- Una fila por línea de venta del período, con sus importes ya calculados. El filtro de fechas compara contra
-- creado_en (así puede usar el índice) con los límites del día local.
CREATE OR REPLACE FUNCTION estadisticas_lineas(
  p_desde DATE, p_hasta DATE, p_vendedor BIGINT DEFAULT NULL, p_categoria BIGINT DEFAULT NULL
)
RETURNS TABLE (
  venta_id BIGINT, usuario_id BIGINT, tipo_documento VARCHAR, estado VARCHAR, creado_en TIMESTAMPTZ, fecha DATE,
  producto_id BIGINT, categoria_id BIGINT, cantidad NUMERIC, neto NUMERIC, bruto NUMERIC, costo NUMERIC, con_costo BOOLEAN
)
LANGUAGE sql STABLE
AS $$
  SELECT v.id, v.usuario_id, v.tipo_documento, v.estado, v.creado_en, fecha_local(v.creado_en),
         d.producto_id, p.categoria_id, d.cantidad,
         d.base,                              -- neto: sin impuesto, aunque el precio lo incluya
         d.base + d.impuesto,                 -- bruto: lo que pagó el cliente por la línea
         d.costo_unitario * d.cantidad,
         d.costo_unitario > 0
    FROM ventas v
    JOIN detalle_venta d ON d.venta_id = v.id
    JOIN productos p ON p.id = d.producto_id
   WHERE v.creado_en >= (p_desde::timestamp AT TIME ZONE zona_negocio())
     AND v.creado_en <  ((p_hasta + 1)::timestamp AT TIME ZONE zona_negocio())
     AND (p_vendedor IS NULL OR v.usuario_id = p_vendedor)
     AND (p_categoria IS NULL OR p.categoria_id = p_categoria)
     AND NOT v.anulada                                   -- Semana 6: las facturas anuladas no cuentan
$$;

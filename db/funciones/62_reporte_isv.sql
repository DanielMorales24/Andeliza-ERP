-- =====================================================================
-- funciones/62_reporte_isv.sql  |  Reporte mensual de ISV (Fase B1, ADR 016)
--
-- Archivo REPETIBLE: lo aplica la herramienta de migraciones (db/migrar.js, ADR 006) cada vez que su
-- contenido cambia, y después repite db/seguridad.sql.
-- =====================================================================

-- ---------------------------------------------------------------------
-- isv_documentos(desde, hasta): una fila por documento e impuesto, con el signo que tiene en el período.
--   Un documento cuenta en su fecha. Su anulación cuenta el día en que se anuló y resta: así un mes que ya se
--   declaró no cambia, y el reporte se mueve igual que el libro (ADR 003).
--   Ventas: todas. sin_isv marca las internas con algo gravado que se cobraron sin ISV: se informan aparte.
--   Compras: solo las que dan crédito fiscal (ADR 015).
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION isv_documentos(p_desde DATE, p_hasta DATE)
RETURNS TABLE (
  lado TEXT, anulacion BOOLEAN, fecha DATE, fecha_documento DATE, documento_id BIGINT, numero TEXT, tipo_documento TEXT,
  tercero TEXT, rtn TEXT, cai TEXT, impuesto_id BIGINT, tasa NUMERIC, base NUMERIC, isv NUMERIC, sin_isv BOOLEAN
)
LANGUAGE sql STABLE
AS $$
  WITH limites AS (
    SELECT p_desde::timestamp AT TIME ZONE zona_negocio() AS desde, (p_hasta + 1)::timestamp AT TIME ZONE zona_negocio() AS hasta
  ), ventas_periodo AS (
    SELECT v.id, FALSE AS anulacion, v.creado_en AS cuando FROM ventas v, limites l WHERE v.creado_en >= l.desde AND v.creado_en < l.hasta
    UNION ALL
    SELECT v.id, TRUE, v.anulada_en FROM ventas v, limites l WHERE v.anulada AND v.anulada_en >= l.desde AND v.anulada_en < l.hasta
  ), compras_periodo AS (
    SELECT c.id, FALSE AS anulacion, c.fecha FROM compras c WHERE c.acredita_isv AND c.fecha BETWEEN p_desde AND p_hasta
    UNION ALL
    SELECT c.id, TRUE, fecha_local(c.anulada_en) FROM compras c, limites l
     WHERE c.acredita_isv AND c.anulada AND c.anulada_en >= l.desde AND c.anulada_en < l.hasta
  )
  SELECT 'venta', x.anulacion, fecha_local(x.cuando), fecha_local(v.creado_en), v.id, v.numero_factura::TEXT, v.tipo_documento::TEXT,
         COALESCE(d.receptor_nombre, c.nombre, 'Consumidor Final')::TEXT, COALESCE(d.receptor_identificacion, c.rtn)::TEXT, d.cai::TEXT,
         vi.impuesto_id, vi.tasa, s.signo * vi.base, s.signo * vi.monto,
         v.tipo_documento = 'interno' AND EXISTS (SELECT 1 FROM venta_impuestos g JOIN impuestos i ON i.id = g.impuesto_id
                                                   WHERE g.venta_id = v.id AND i.tipo = 'gravado' AND g.tasa = 0)
    FROM ventas_periodo x
    JOIN ventas v ON v.id = x.id
    JOIN venta_impuestos vi ON vi.venta_id = v.id
    LEFT JOIN documentos_fiscales d ON d.venta_id = v.id
    LEFT JOIN clientes c ON c.id = v.cliente_id,
         LATERAL (SELECT CASE WHEN x.anulacion THEN -1 ELSE 1 END AS signo) s
  UNION ALL
  SELECT 'compra', x.anulacion, x.fecha, c.fecha, c.id, c.numero_documento_proveedor::TEXT, 'fiscal',
         p.nombre::TEXT, p.rtn::TEXT, c.cai_proveedor::TEXT, dc.impuesto_id, dc.tasa, s.signo * dc.base, s.signo * dc.isv, FALSE
    FROM compras_periodo x
    JOIN compras c ON c.id = x.id
    JOIN proveedores p ON p.id = c.proveedor_id,
         LATERAL (SELECT l.impuesto_id, l.tasa, SUM(l.base) AS base, SUM(l.impuesto) AS isv FROM detalle_compra l WHERE l.compra_id = c.id GROUP BY 1, 2) dc,
         LATERAL (SELECT CASE WHEN x.anulacion THEN -1 ELSE 1 END AS signo) s
$$;

-- ---------------------------------------------------------------------
-- isv_cuadre(desde, hasta): por cada cuenta de ISV, lo que dicen los documentos contra lo que dice el libro.
--   asientos  los de ventas y compras, y sus contrapartidas: tienen que ser iguales a los documentos
--   otros     lo demás que movió la cuenta, como el pago al SAR
-- Un documento anterior al inicio de la contabilidad no tiene asiento: no entra en la comparación.
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION isv_cuadre(p_desde DATE, p_hasta DATE)
RETURNS TABLE (codigo TEXT, nombre TEXT, documentos NUMERIC, asientos NUMERIC, diferencia NUMERIC, otros NUMERIC)
LANGUAGE sql STABLE
AS $$
  WITH cuentas AS (
    SELECT c.id, c.codigo, c.nombre, CASE WHEN c.tipo = 'activo' THEN 1 ELSE -1 END AS signo
      FROM plan_cuentas c WHERE c.id IN (SELECT cuenta_venta_id FROM impuestos UNION SELECT cuenta_compra_id FROM impuestos)
  ), documentos AS (
    SELECT CASE WHEN d.lado = 'venta' THEN i.cuenta_venta_id ELSE i.cuenta_compra_id END AS cuenta_id, SUM(d.isv) AS isv
      FROM isv_documentos(p_desde, p_hasta) d JOIN impuestos i ON i.id = d.impuesto_id
     WHERE d.fecha_documento >= (SELECT contabilidad_inicio FROM configuracion_negocio WHERE id = 1)
     GROUP BY 1
  ), libro AS (
    SELECT l.cuenta_id, COALESCE(o.origen_tipo, p.origen_tipo) IN ('venta', 'compra') AS de_documentos, SUM(l.debe - l.haber) AS neto
      FROM partidas p
      JOIN partida_lineas l ON l.partida_id = p.id
      LEFT JOIN partidas o ON o.id = p.reversa_de
     WHERE p.fecha BETWEEN p_desde AND p_hasta AND l.cuenta_id IN (SELECT id FROM cuentas)
     GROUP BY 1, 2
  ), x AS (
    SELECT c.codigo, c.nombre, COALESCE(d.isv, 0) AS documentos,
           c.signo * COALESCE((SELECT neto FROM libro WHERE cuenta_id = c.id AND de_documentos), 0) AS asientos,
           c.signo * COALESCE((SELECT neto FROM libro WHERE cuenta_id = c.id AND NOT de_documentos), 0) AS otros
      FROM cuentas c LEFT JOIN documentos d ON d.cuenta_id = c.id
  )
  SELECT codigo, nombre, documentos, asientos, documentos - asientos, otros FROM x ORDER BY codigo
$$;

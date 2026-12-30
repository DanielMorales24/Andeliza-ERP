-- =====================================================================
-- 16_fase_b1_compras.sql  |  La factura del proveedor, el ISV de las compras y su anulación (Fase B1)
-- Decisión en docs/decisiones/015.
--
-- Qué cambia
--   1. compras: subtotal, ISV, la factura del proveedor (número, CAI y fecha), si el ISV es crédito fiscal y la
--      anulación. Las compras que ya existen quedan con subtotal = total e ISV = 0: no se inventa un desglose.
--   2. detalle_compra: impuesto, tasa, base e ISV de cada línea.
--   3. La misma factura de un proveedor no se registra dos veces (sin contar las compras anuladas).
--   4. Una compra anulada sale de Cuentas por pagar.
--   5. Parámetro: cuánto puede diferir el ISV escrito del calculado, para calzar con la factura del proveedor.
--
-- Compatibilidad: el código anterior registra compras sin ISV, igual que antes (la función completa lo que
-- falta). Sin BEGIN/COMMIT: los pone la herramienta (ADR 006).
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. Compras
-- ---------------------------------------------------------------------
ALTER TABLE compras
  ADD COLUMN IF NOT EXISTS subtotal                   NUMERIC(18,2),
  ADD COLUMN IF NOT EXISTS impuesto                   NUMERIC(18,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS acredita_isv               BOOLEAN       NOT NULL DEFAULT FALSE,   -- FALSE: el ISV es costo
  ADD COLUMN IF NOT EXISTS numero_documento_proveedor VARCHAR(40),
  ADD COLUMN IF NOT EXISTS cai_proveedor              VARCHAR(40),
  ADD COLUMN IF NOT EXISTS fecha_documento            DATE,
  ADD COLUMN IF NOT EXISTS anulada                    BOOLEAN       NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS anulada_en                 TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS anulada_por                BIGINT REFERENCES usuarios (id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS motivo_anulacion           VARCHAR(300);
UPDATE compras SET subtotal = total WHERE subtotal IS NULL;
ALTER TABLE compras
  ALTER COLUMN subtotal SET NOT NULL,
  ADD CONSTRAINT chk_compras_total     CHECK (impuesto >= 0 AND subtotal + impuesto = total),
  ADD CONSTRAINT chk_compras_anulacion CHECK (anulada = (anulada_en IS NOT NULL)),
  ADD CONSTRAINT chk_compras_documento CHECK (numero_documento_proveedor IS NULL OR proveedor_id IS NOT NULL),
  ADD CONSTRAINT chk_compras_cai       CHECK (cai_proveedor IS NULL OR numero_documento_proveedor ~ '^\d{3}-\d{3}-\d{2}-\d{8}$'),
  -- Sin la factura completa no hay crédito fiscal
  ADD CONSTRAINT chk_compras_credito   CHECK (NOT acredita_isv OR cai_proveedor IS NOT NULL);

-- ---------------------------------------------------------------------
-- 2. Detalle. impuesto_id queda vacío en las líneas de las que no se sabe cuál llevaban
-- ---------------------------------------------------------------------
ALTER TABLE detalle_compra
  ADD COLUMN IF NOT EXISTS impuesto_id BIGINT REFERENCES impuestos (id),
  ADD COLUMN IF NOT EXISTS tasa        NUMERIC(6,4)  NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS base        NUMERIC(18,2),
  ADD COLUMN IF NOT EXISTS impuesto    NUMERIC(18,2) NOT NULL DEFAULT 0;
UPDATE detalle_compra SET base = subtotal WHERE base IS NULL;
ALTER TABLE detalle_compra ALTER COLUMN base SET NOT NULL;

-- ---------------------------------------------------------------------
-- 3. Una factura de proveedor, una compra
-- ---------------------------------------------------------------------
CREATE UNIQUE INDEX IF NOT EXISTS uq_compras_documento_proveedor
  ON compras (proveedor_id, numero_documento_proveedor) WHERE numero_documento_proveedor IS NOT NULL AND NOT anulada;
-- El reporte de ISV busca las anulaciones de un mes, igual que en ventas (migración 09)
CREATE INDEX IF NOT EXISTS idx_compras_anuladas ON compras (anulada_en) WHERE anulada;

-- ---------------------------------------------------------------------
-- 4. Cuentas por pagar: igual que en la migración 04, sin las compras anuladas
-- ---------------------------------------------------------------------
CREATE OR REPLACE VIEW v_cxp WITH (security_invoker = true) AS
SELECT x.*,
       COALESCE(x.fecha_vencimiento, x.fecha_doc + n.dias_credito)             AS vence,
       (x.fecha_vencimiento IS NULL)                                           AS plazo_estimado,
       hoy_negocio() - COALESCE(x.fecha_vencimiento, x.fecha_doc + n.dias_credito) AS dias_vencido
  FROM (
    SELECT 'compra'::TEXT AS origen, c.id AS doc_id, c.proveedor_id,
           COALESCE(p.nombre, 'Sin proveedor') AS tercero,
           'Compra #' || c.id AS referencia,
           c.fecha AS fecha_doc,
           c.fecha_vencimiento,
           c.total AS monto,
           ROUND(c.total - COALESCE((SELECT SUM(a.monto) FROM pagos_proveedores a WHERE a.compra_id = c.id AND NOT a.anulado), 0), 2) AS saldo
      FROM compras c LEFT JOIN proveedores p ON p.id = c.proveedor_id
     WHERE c.estado_pago = 'P' AND NOT c.anulada
    UNION ALL
    SELECT 'gasto'::TEXT, g.id, g.proveedor_id,
           COALESCE(p.nombre, 'Acreedores varios'),
           g.descripcion,
           g.fecha,
           g.fecha_vencimiento,
           g.monto,
           ROUND(g.monto - COALESCE((SELECT SUM(a.monto) FROM pagos_proveedores a WHERE a.gasto_id = g.id AND NOT a.anulado), 0), 2)
      FROM gastos g LEFT JOIN proveedores p ON p.id = g.proveedor_id
     WHERE g.estado_pago = 'P' AND NOT g.anulado
  ) x
  CROSS JOIN (SELECT dias_credito FROM configuracion_negocio WHERE id = 1) n;

-- ---------------------------------------------------------------------
-- 5. Parámetro y permiso
-- ---------------------------------------------------------------------
INSERT INTO parametros_definicion (clave, nombre, descripcion, modulo, ambito, tipo_valor, unidad, valor_minimo, valor_maximo, orden) VALUES
  ('compras.tolerancia_isv', 'Compras: diferencia permitida en el ISV',
   'Cuánto puede diferir el ISV escrito del calculado, por tasa, para que la compra calce con la factura del proveedor.',
   'compras', 'negocio', 'monto', 'L', 0, 100, 10)
ON CONFLICT (clave) DO NOTHING;
INSERT INTO parametros (clave, valor, vigente_desde, notas)
SELECT 'compras.tolerancia_isv', '1'::JSONB, DATE '2014-01-01', 'Valor de instalación.'
 WHERE NOT EXISTS (SELECT 1 FROM parametros WHERE clave = 'compras.tolerancia_isv');

UPDATE permisos SET descripcion = 'Anular ingresos, gastos, compras, abonos, pagos y asientos' WHERE modulo = 'finanzas' AND accion = 'eliminar';

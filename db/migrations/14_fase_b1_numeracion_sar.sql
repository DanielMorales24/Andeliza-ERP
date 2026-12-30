-- =====================================================================
-- 14_fase_b1_numeracion_sar.sql  |  Régimen fiscal, numeración de 16 dígitos y documento fiscal (Fase B1)
-- Acuerdo 481-2017, arts. 10 y 11. Decisiones en docs/decisiones/010 y 011.
--
-- Qué cambia
--   1. configuracion_negocio: razon_social (art. 10.1) y regimen_fiscal. «No registrado» es el negocio que no
--      es contribuyente del ISV: no lo cobra y no puede usar un CAI. Se deduce de lo que cada base ya hacía.
--   2. tipos_documento_fiscal: los códigos del tercer grupo del número. Solo se emite 01 Factura.
--   3. configuracion_fiscal: cada CAI es de un punto de emisión y un tipo de documento, y puede empezar a
--      mitad de su rango (primer_numero). La base impide dos CAI activos en el mismo punto y tipo, y dos CAI
--      que puedan dar el mismo número.
--   4. documentos_fiscales: una fila por documento emitido, con copia del emisor y del receptor tal como eran
--      ese día, y las columnas de la facturación electrónica (sin envío: solo el lugar donde van).
--   5. ventas: el punto de emisión y el CAI con que salió cada una.
--   6. Permiso pos.factura_interna: dar un comprobante interno cuando hay un CAI activo.
--   7. v_cxc muestra completo el número de 16 dígitos: su correlativo se repite en cada punto.
--
-- Compatibilidad: el código anterior inserta el CAI sin punto_emision_id. Esas filas siguen el formato
-- anterior (CAI-00000001) y las reglas nuevas no las tocan. Sin BEGIN/COMMIT: los pone la herramienta.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. Razón social y régimen fiscal
-- ---------------------------------------------------------------------
ALTER TABLE configuracion_negocio
  ADD COLUMN IF NOT EXISTS razon_social VARCHAR(200),
  ADD COLUMN IF NOT EXISTS regimen_fiscal VARCHAR(15) NOT NULL DEFAULT 'no_registrado'
    CONSTRAINT chk_negocio_regimen CHECK (regimen_fiscal IN ('no_registrado', 'registrado'));

-- El régimen de una base que ya trabaja se deduce de lo que cobra. Una base vacía queda «no registrado»: lo
-- pregunta el asistente inicial.
DO $$
DECLARE
  v_tasa  NUMERIC := (SELECT tasa_impuesto FROM configuracion_negocio WHERE id = 1);
  v_legal BOOLEAN := EXISTS (
    SELECT 1 FROM parametros
     WHERE clave IN ('impuestos.isv_general', 'impuestos.isv_especial') AND NOT anulado
       AND (valor #>> '{}')::NUMERIC = v_tasa
       AND daterange(vigente_desde, vigente_hasta, '[]') @> CURRENT_DATE);
BEGIN
  IF NOT EXISTS (SELECT 1 FROM productos) AND NOT EXISTS (SELECT 1 FROM ventas) THEN RETURN; END IF;
  IF v_tasa = 0 AND NOT EXISTS (SELECT 1 FROM configuracion_fiscal) THEN RETURN; END IF;
  IF v_tasa <> 0 AND NOT v_legal THEN
    RAISE EXCEPTION 'La tasa de impuesto del negocio (%) no es la general ni la especial vigentes: no se puede deducir su régimen fiscal. Corrige la tasa en Configuración antes de migrar.', v_tasa;
  END IF;
  UPDATE configuracion_negocio SET regimen_fiscal = 'registrado' WHERE id = 1;
END $$;

-- ---------------------------------------------------------------------
-- 2. Tipos de documento: tercer grupo del número (arts. 10, 25 y 27)
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS tipos_documento_fiscal (
  codigo  CHAR(2)     PRIMARY KEY CHECK (codigo ~ '^[0-9]{2}$'),
  nombre  VARCHAR(60) NOT NULL,
  activo  BOOLEAN     NOT NULL DEFAULT FALSE
);
INSERT INTO tipos_documento_fiscal (codigo, nombre, activo) VALUES
  ('01', 'Factura', TRUE), ('07', 'Nota de crédito', FALSE), ('08', 'Nota de débito', FALSE)
ON CONFLICT (codigo) DO NOTHING;

-- ---------------------------------------------------------------------
-- 3. El CAI, por punto de emisión y tipo de documento
-- ---------------------------------------------------------------------
ALTER TABLE configuracion_fiscal
  ADD COLUMN IF NOT EXISTS punto_emision_id BIGINT REFERENCES puntos_emision (id),
  ADD COLUMN IF NOT EXISTS tipo_documento CHAR(2) NOT NULL DEFAULT '01' REFERENCES tipos_documento_fiscal (codigo),
  ADD COLUMN IF NOT EXISTS primer_numero INT,
  ADD COLUMN IF NOT EXISTS creado_en TIMESTAMPTZ NOT NULL DEFAULT NOW();

-- El CAI activo, si hay, pasa al punto predeterminado y sigue desde su próximo número con el formato nuevo.
-- Los que ya se apagaron quedan como historial del formato anterior.
UPDATE configuracion_fiscal
   SET punto_emision_id = (SELECT punto_emision_id FROM configuracion_negocio WHERE id = 1), primer_numero = numero_actual + 1
 WHERE activo AND punto_emision_id IS NULL AND numero_actual < rango_fin;

ALTER TABLE configuracion_fiscal ADD CONSTRAINT chk_configuracion_fiscal_numeros CHECK (
  punto_emision_id IS NULL
  OR (primer_numero IS NOT NULL AND rango_inicio >= 1 AND rango_fin <= 99999999
      AND primer_numero BETWEEN rango_inicio AND rango_fin AND numero_actual >= primer_numero - 1)
);

-- Un solo CAI activo por punto y tipo. NULLS NOT DISTINCT conserva la regla anterior para las filas sin punto.
DROP INDEX IF EXISTS uq_configuracion_fiscal_activo;
CREATE UNIQUE INDEX uq_configuracion_fiscal_activo ON configuracion_fiscal (punto_emision_id, tipo_documento) NULLS NOT DISTINCT WHERE activo;

-- Dos CAI del mismo punto y tipo no pueden dar el mismo número. Cuenta lo que cada uno emitió o puede emitir:
-- uno activo, hasta el fin de su rango; uno apagado, hasta el último número que usó.
ALTER TABLE configuracion_fiscal ADD CONSTRAINT exc_configuracion_fiscal_numeros EXCLUDE USING gist (
  punto_emision_id WITH =, tipo_documento WITH =,
  int4range(primer_numero, CASE WHEN activo THEN rango_fin ELSE numero_actual END + 1) WITH &&
);

-- ---------------------------------------------------------------------
-- 4 y 5. El documento emitido, y de dónde salió cada venta
-- ---------------------------------------------------------------------
ALTER TABLE ventas
  ADD COLUMN IF NOT EXISTS punto_emision_id BIGINT REFERENCES puntos_emision (id),
  ADD COLUMN IF NOT EXISTS configuracion_fiscal_id BIGINT REFERENCES configuracion_fiscal (id);

CREATE TABLE IF NOT EXISTS documentos_fiscales (
  id                       BIGSERIAL    PRIMARY KEY,
  tipo_documento           CHAR(2)      NOT NULL REFERENCES tipos_documento_fiscal (codigo),
  numero                   VARCHAR(19)  NOT NULL UNIQUE CHECK (numero ~ '^[0-9]{3}-[0-9]{3}-[0-9]{2}-[0-9]{8}$'),
  -- El origen. La nota de crédito (fase E) agrega su columna y la suma a la restricción: así siempre hay una
  -- llave foránea de verdad, y nunca un documento sin operación.
  venta_id                 BIGINT       UNIQUE REFERENCES ventas (id),
  configuracion_fiscal_id  BIGINT       NOT NULL REFERENCES configuracion_fiscal (id),
  punto_emision_id         BIGINT       NOT NULL REFERENCES puntos_emision (id),
  -- La autorización con que se imprimió (art. 10)
  cai                      VARCHAR(100) NOT NULL,
  rango_desde              VARCHAR(19)  NOT NULL,
  rango_hasta              VARCHAR(19)  NOT NULL,
  fecha_limite             DATE         NOT NULL,
  pie_legal                TEXT,
  -- Copia de los datos del día de la emisión: si el negocio se muda o el cliente cambia de nombre, esta
  -- factura se reimprime igual
  emisor                   JSONB        NOT NULL,
  receptor_nombre          VARCHAR(200) NOT NULL,
  receptor_identificacion  VARCHAR(20),
  receptor_direccion       TEXT,
  exoneracion              JSONB,                       -- orden de compra exenta, constancia y registro SAG (art. 11.4)
  emitido_en               TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
  -- Facturación electrónica: el lugar donde van sus datos. El sistema todavía no transmite nada.
  estado_transmision       VARCHAR(12)  NOT NULL DEFAULT 'no_aplica'
                           CHECK (estado_transmision IN ('no_aplica', 'pendiente', 'enviado', 'aceptado', 'rechazado')),
  caee                     VARCHAR(100),
  firma                    TEXT,
  xml                      TEXT,
  transmitido_en           TIMESTAMPTZ,
  respuesta                JSONB,
  CONSTRAINT chk_documentos_fiscales_origen CHECK (num_nonnulls(venta_id) = 1)
);
CREATE INDEX IF NOT EXISTS ix_documentos_fiscales_punto ON documentos_fiscales (punto_emision_id);
CREATE INDEX IF NOT EXISTS ix_documentos_fiscales_cai ON documentos_fiscales (configuracion_fiscal_id);

-- ---------------------------------------------------------------------
-- 6. Permiso: de fábrica lo tiene todo rol que cobra; el dueño puede quitarlo
-- ---------------------------------------------------------------------
INSERT INTO permisos (modulo, accion, descripcion)
VALUES ('pos', 'factura_interna', 'Dar un comprobante interno en vez de factura cuando el negocio tiene un CAI activo')
ON CONFLICT (modulo, accion) DO NOTHING;
INSERT INTO roles_permisos (rol_id, permiso_id)
SELECT rp.rol_id, nuevo.id
  FROM roles_permisos rp
  JOIN permisos cobra ON cobra.id = rp.permiso_id AND cobra.modulo = 'pos' AND cobra.accion = 'crear'
  JOIN permisos nuevo ON nuevo.modulo = 'pos' AND nuevo.accion = 'factura_interna'
ON CONFLICT DO NOTHING;

-- ---------------------------------------------------------------------
-- 7. Cuentas por cobrar: el número de 16 dígitos completo; el formato anterior, su correlativo como siempre
-- ---------------------------------------------------------------------
CREATE OR REPLACE VIEW v_cxc WITH (security_invoker = true) AS
SELECT x.*,
       COALESCE(x.fecha_vencimiento, x.fecha_doc + n.dias_credito)             AS vence,
       (x.fecha_vencimiento IS NULL)                                           AS plazo_estimado,
       hoy_negocio() - COALESCE(x.fecha_vencimiento, x.fecha_doc + n.dias_credito) AS dias_vencido
  FROM (
    SELECT 'venta'::TEXT AS origen, v.id AS doc_id, v.cliente_id,
           COALESCE(c.nombre, 'Consumidor Final') AS tercero,
           (CASE WHEN v.tipo_documento <> 'fiscal' THEN v.numero_factura
                WHEN v.numero_factura ~ '^[0-9]{3}-[0-9]{3}-[0-9]{2}-[0-9]{8}$' THEN 'Factura ' || v.numero_factura
                ELSE 'Factura ' || regexp_replace(v.numero_factura, '^.*-', '') END)::VARCHAR AS referencia,
           fecha_local(v.creado_en) AS fecha_doc,
           v.fecha_vencimiento,
           v.total AS monto,
           ROUND(v.total - COALESCE((SELECT SUM(a.monto) FROM abonos_clientes a WHERE a.venta_id = v.id AND NOT a.anulado), 0), 2) AS saldo
      FROM ventas v LEFT JOIN clientes c ON c.id = v.cliente_id
     WHERE v.estado = 'P' AND NOT v.anulada          -- Semana 6: una factura anulada no se cobra
    UNION ALL
    SELECT 'ingreso'::TEXT, i.id, i.cliente_id,
           COALESCE(c.nombre, 'Sin cliente'),
           i.descripcion,
           i.fecha,
           i.fecha_vencimiento,
           i.monto,
           ROUND(i.monto - COALESCE((SELECT SUM(a.monto) FROM abonos_clientes a WHERE a.ingreso_id = i.id AND NOT a.anulado), 0), 2)
      FROM ingresos i LEFT JOIN clientes c ON c.id = i.cliente_id
     WHERE i.estado_cobro = 'P' AND NOT i.anulado
  ) x
  CROSS JOIN (SELECT dias_credito FROM configuracion_negocio WHERE id = 1) n;

-- Seguridad por filas y sin permisos para la Data API de Supabase (seguridad.sql lo repite al final)
ALTER TABLE tipos_documento_fiscal ENABLE ROW LEVEL SECURITY;
ALTER TABLE documentos_fiscales ENABLE ROW LEVEL SECURITY;
DO $$
DECLARE r TEXT;
BEGIN
  FOR r IN SELECT rolname FROM pg_roles WHERE rolname IN ('anon', 'authenticated') LOOP
    EXECUTE format('REVOKE ALL ON tipos_documento_fiscal, documentos_fiscales FROM %I', r);
    EXECUTE format('REVOKE ALL ON SEQUENCE documentos_fiscales_id_seq FROM %I', r);
  END LOOP;
END $$;

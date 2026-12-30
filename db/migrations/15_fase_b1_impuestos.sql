-- =====================================================================
-- 15_fase_b1_impuestos.sql  |  Impuesto por producto, ISV por línea y por tasa (Fase B1)
-- Acuerdo 481-2017, art. 11. Decisiones en docs/decisiones/012, 013 y 014.
--
-- Qué cambia
--   1. Cuentas: 2202 ISV por pagar de la tasa especial y 1401 crédito fiscal. La 2201 queda para la general.
--   2. impuestos: el catálogo. La tasa no se escribe aquí: es la clave de un parámetro legal con historial.
--   3. configuracion_negocio: con qué impuesto nacen los productos y si las facturas internas cobran ISV.
--   4. Parámetros: precios con ISV incluido, tope de consumidor final e impresión del total en letras.
--   5. productos.impuesto_id. Los que ya existen toman el impuesto que el negocio venía cobrando.
--   6. detalle_venta guarda impuesto, tasa, base e ISV de cada línea, y venta_impuestos el total por tasa.
--      Las ventas anteriores se desglosan sin cambiar ni un centavo de su subtotal, su ISV o su total.
--
-- Compatibilidad: el código anterior crea productos sin impuesto (toman el del negocio) y llama a crear_venta
-- con un solo ISV para toda la venta (la función lo reparte). Sin BEGIN/COMMIT: los pone la herramienta.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. Cuentas
-- ---------------------------------------------------------------------
INSERT INTO plan_cuentas (codigo, clave, nombre, tipo) VALUES
  ('2202', 'isv_por_pagar_especial', 'Impuesto sobre ventas por pagar, tasa especial', 'pasivo'),
  ('1401', 'isv_credito',            'Crédito fiscal del impuesto sobre ventas',       'activo')
ON CONFLICT (codigo) DO NOTHING;

-- ---------------------------------------------------------------------
-- 2. El catálogo de impuestos
-- «Exento», «exonerado» y «alícuota cero» son del producto o de la venta; «no gravado» es del negocio que no
-- es contribuyente. Ninguno cobra ISV, pero la factura y la declaración los separan.
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS impuestos (
  id                BIGSERIAL    PRIMARY KEY,
  clave             VARCHAR(40)  NOT NULL UNIQUE CHECK (clave ~ '^[a-z][a-z0-9_]*$'),
  nombre            VARCHAR(80)  NOT NULL,
  tipo              VARCHAR(12)  NOT NULL CHECK (tipo IN ('gravado', 'exento', 'exonerado', 'cero', 'no_gravado')),
  parametro_tasa    VARCHAR(80)  REFERENCES parametros_definicion (clave),
  cuenta_venta_id   BIGINT       REFERENCES plan_cuentas (id),
  cuenta_compra_id  BIGINT       REFERENCES plan_cuentas (id),
  orden             SMALLINT     NOT NULL DEFAULT 0,
  activo            BOOLEAN      NOT NULL DEFAULT TRUE,
  -- Un impuesto gravado sabe su tasa y sus dos cuentas; los demás no llevan ninguna
  CONSTRAINT chk_impuestos_gravado CHECK (num_nonnulls(parametro_tasa, cuenta_venta_id, cuenta_compra_id) = CASE WHEN tipo = 'gravado' THEN 3 ELSE 0 END)
);
INSERT INTO impuestos (clave, nombre, tipo, parametro_tasa, cuenta_venta_id, cuenta_compra_id, orden)
SELECT v.clave, v.nombre, v.tipo, v.parametro, cv.id, cc.id, v.orden
  FROM (VALUES
    ('gravado_isv_general',  'Gravado, tasa general',  'gravado',    'impuestos.isv_general',  'isv_por_pagar',          'isv_credito', 10),
    ('gravado_isv_especial', 'Gravado, tasa especial', 'gravado',    'impuestos.isv_especial', 'isv_por_pagar_especial', 'isv_credito', 20),
    ('exento',               'Exento',                 'exento',     NULL, NULL, NULL, 30),
    ('exonerado',            'Exonerado',              'exonerado',  NULL, NULL, NULL, 40),
    ('alicuota_cero',        'Alícuota cero',          'cero',       NULL, NULL, NULL, 50),
    ('no_gravado',           'No gravado',             'no_gravado', NULL, NULL, NULL, 60)
  ) AS v(clave, nombre, tipo, parametro, cuenta_venta, cuenta_compra, orden)
  LEFT JOIN plan_cuentas cv ON cv.clave = v.cuenta_venta
  LEFT JOIN plan_cuentas cc ON cc.clave = v.cuenta_compra
ON CONFLICT (clave) DO NOTHING;

-- ---------------------------------------------------------------------
-- 3. Lo que elige cada negocio (solo cuenta si está registrado)
-- ---------------------------------------------------------------------
ALTER TABLE configuracion_negocio
  ADD COLUMN IF NOT EXISTS impuesto_defecto_id BIGINT REFERENCES impuestos (id),          -- NULL: la tasa general
  ADD COLUMN IF NOT EXISTS isv_en_facturas_internas VARCHAR(12) NOT NULL DEFAULT 'incluir'
    CONSTRAINT chk_negocio_isv_internas CHECK (isv_en_facturas_internas IN ('incluir', 'no_incluir'));

-- ---------------------------------------------------------------------
-- 4. Parámetros
-- ---------------------------------------------------------------------
INSERT INTO parametros_definicion (clave, nombre, descripcion, modulo, ambito, tipo_valor, unidad, valor_minimo, valor_maximo, orden) VALUES
  ('ventas.precios_incluyen_isv', 'Los precios de venta ya incluyen el ISV',
   'Con «sí», el precio de cada producto es lo que paga el cliente y el sistema separa el ISV. Con «no», el ISV se suma al cobrar.',
   'ventas', 'negocio', 'booleano', NULL, NULL, NULL, 10),
  ('facturacion.tope_consumidor_final', 'Factura a consumidor final: monto máximo sin identificar al cliente',
   'Una factura fiscal de más de este total necesita el nombre y la identificación del cliente.',
   'facturacion', 'legal', 'monto', 'L', 0, NULL, 10),
  ('facturacion.imprimir_total_en_letras', 'Imprimir el total en letras en la factura fiscal',
   'El formato está pendiente de validar con el contador del negocio.',
   'facturacion', 'negocio', 'booleano', NULL, NULL, NULL, 20)
ON CONFLICT (clave) DO NOTHING;

-- Un negocio que ya vende sigue como estaba: el ISV se suma aparte. Uno nuevo empieza con el precio de etiqueta.
INSERT INTO parametros (clave, valor, fuente, vigente_desde, notas)
SELECT v.clave, v.valor, v.fuente, DATE '2014-01-01', v.notas
  FROM (VALUES
    ('ventas.precios_incluyen_isv',
     to_jsonb(NOT EXISTS (SELECT 1 FROM productos) AND NOT EXISTS (SELECT 1 FROM ventas)), NULL, 'Valor de instalación.'),
    ('facturacion.tope_consumidor_final', '10000'::JSONB, 'Acuerdo 481-2017, art. 11, último párrafo.', NULL),
    ('facturacion.imprimir_total_en_letras', 'false'::JSONB, NULL, 'Valor de instalación.')
  ) AS v(clave, valor, fuente, notas)
 WHERE NOT EXISTS (SELECT 1 FROM parametros p WHERE p.clave = v.clave);

-- ---------------------------------------------------------------------
-- 5. El impuesto de cada producto: el que el negocio venía cobrando
-- ---------------------------------------------------------------------
ALTER TABLE productos ADD COLUMN IF NOT EXISTS impuesto_id BIGINT REFERENCES impuestos (id);
DO $$
DECLARE
  v_tasa     NUMERIC := (SELECT tasa_impuesto FROM configuracion_negocio WHERE id = 1);
  v_impuesto BIGINT;
BEGIN
  IF (SELECT regimen_fiscal FROM configuracion_negocio WHERE id = 1) = 'no_registrado' THEN
    SELECT id INTO v_impuesto FROM impuestos WHERE clave = 'no_gravado';
  ELSIF v_tasa = 0 THEN
    SELECT id INTO v_impuesto FROM impuestos WHERE clave = 'exento';
  ELSE
    -- La migración 14 ya comprobó que la tasa es una de las vigentes
    SELECT i.id INTO v_impuesto FROM impuestos i
      JOIN parametros p ON p.clave = i.parametro_tasa AND NOT p.anulado AND daterange(p.vigente_desde, p.vigente_hasta, '[]') @> CURRENT_DATE
     WHERE p.valor = to_jsonb(v_tasa) ORDER BY i.orden LIMIT 1;
  END IF;
  UPDATE productos SET impuesto_id = v_impuesto WHERE impuesto_id IS NULL;
  UPDATE configuracion_negocio SET impuesto_defecto_id = v_impuesto WHERE id = 1 AND regimen_fiscal = 'registrado';
END $$;

-- Copia de db/funciones/12_impuestos.sql: los repetibles corren después de las migraciones (ADR 006)
CREATE OR REPLACE FUNCTION impuesto_por_defecto()
RETURNS BIGINT
LANGUAGE sql STABLE
AS $$
  SELECT CASE WHEN n.regimen_fiscal = 'registrado'
              THEN COALESCE(n.impuesto_defecto_id, (SELECT id FROM impuestos WHERE clave = 'gravado_isv_general'))
              ELSE (SELECT id FROM impuestos WHERE clave = 'no_gravado') END
    FROM configuracion_negocio n WHERE n.id = 1
$$;
ALTER TABLE productos ALTER COLUMN impuesto_id SET DEFAULT impuesto_por_defecto(), ALTER COLUMN impuesto_id SET NOT NULL;

-- ---------------------------------------------------------------------
-- 6. El ISV de cada línea y de cada venta
-- ---------------------------------------------------------------------
ALTER TABLE ventas ADD COLUMN IF NOT EXISTS precios_incluyen_isv BOOLEAN NOT NULL DEFAULT FALSE;

-- tasa, base e impuesto son copias del momento de la venta: cambiar la tasa no toca lo emitido
ALTER TABLE detalle_venta
  ADD COLUMN IF NOT EXISTS impuesto_id BIGINT REFERENCES impuestos (id),
  ADD COLUMN IF NOT EXISTS tasa        NUMERIC(6,4)  CHECK (tasa >= 0),
  ADD COLUMN IF NOT EXISTS base        NUMERIC(18,2) CHECK (base >= 0),
  ADD COLUMN IF NOT EXISTS impuesto    NUMERIC(18,2) CHECK (impuesto >= 0);

CREATE TABLE IF NOT EXISTS venta_impuestos (
  venta_id     BIGINT        NOT NULL REFERENCES ventas (id) ON DELETE CASCADE,
  impuesto_id  BIGINT        NOT NULL REFERENCES impuestos (id),
  tasa         NUMERIC(6,4)  NOT NULL CHECK (tasa >= 0),
  base         NUMERIC(18,2) NOT NULL CHECK (base >= 0),
  monto        NUMERIC(18,2) NOT NULL CHECK (monto >= 0),
  PRIMARY KEY (venta_id, impuesto_id)
);

-- Copias de db/funciones/12_impuestos.sql, igual que arriba
CREATE OR REPLACE FUNCTION repartir(p_monto NUMERIC, p_pesos NUMERIC[])
RETURNS NUMERIC[]
LANGUAGE sql IMMUTABLE
AS $$
  WITH t AS (SELECT ROUND(p_monto * 100) AS monto, ROUND(COALESCE(SUM(x), 0) * 100) AS total FROM unnest(p_pesos) x),
       p AS (SELECT o, CASE WHEN t.total = 0 THEN 1 ELSE ROUND(x * 100) END AS peso, CASE WHEN t.total = 0 THEN cardinality(p_pesos) ELSE t.total END AS total, t.monto
               FROM unnest(p_pesos) WITH ORDINALITY AS u(x, o), t),
       r AS (SELECT o, div(monto * peso, total) AS piso, mod(monto * peso, total) AS resto, monto FROM p),
       s AS (SELECT o, piso, ROW_NUMBER() OVER (ORDER BY resto DESC, o) AS puesto, monto - SUM(piso) OVER () AS falta FROM r)
  SELECT array_agg(ROUND((piso + CASE WHEN puesto <= falta THEN 1 ELSE 0 END) / 100, 2) ORDER BY o) FROM s
$$;

CREATE OR REPLACE FUNCTION desglosar_venta_heredada(p_venta_id BIGINT)
RETURNS VOID
LANGUAGE plpgsql
AS $$
DECLARE
  v          ventas%ROWTYPE;
  v_impuesto BIGINT;
  v_tasa     NUMERIC := 0;
BEGIN
  SELECT * INTO v FROM ventas WHERE id = p_venta_id;
  IF v.impuesto > 0 THEN
    -- CASE: sin él, el planificador puede intentar convertir a número un parámetro que es «sí» o «no»
    SELECT i.id, t.tasa INTO v_impuesto, v_tasa
      FROM impuestos i
      JOIN parametros p ON p.clave = i.parametro_tasa AND NOT p.anulado AND daterange(p.vigente_desde, p.vigente_hasta, '[]') @> CURRENT_DATE,
           LATERAL (SELECT CASE WHEN jsonb_typeof(p.valor) = 'number' THEN (p.valor #>> '{}')::NUMERIC END AS tasa) t
     WHERE ROUND(v.subtotal * t.tasa, 2) = v.impuesto ORDER BY i.orden LIMIT 1;
    IF NOT FOUND THEN
      SELECT id, ROUND(v.impuesto / NULLIF(v.subtotal, 0), 4) INTO v_impuesto, v_tasa FROM impuestos WHERE clave = 'gravado_isv_general';
    END IF;
  END IF;

  UPDATE detalle_venta d
     SET impuesto_id = COALESCE(v_impuesto, p.impuesto_id), tasa = COALESCE(v_tasa, 0), base = r.base, impuesto = r.impuesto
    FROM (SELECT array_agg(id ORDER BY id) AS ids, array_agg(subtotal ORDER BY id) AS pesos FROM detalle_venta WHERE venta_id = p_venta_id) x,
         LATERAL unnest(x.ids, repartir(v.subtotal, x.pesos), repartir(v.impuesto, x.pesos)) AS r(id, base, impuesto),
         productos p
   WHERE d.id = r.id AND p.id = d.producto_id;
  INSERT INTO venta_impuestos (venta_id, impuesto_id, tasa, base, monto)
  SELECT venta_id, impuesto_id, tasa, SUM(base), SUM(impuesto) FROM detalle_venta WHERE venta_id = p_venta_id GROUP BY 1, 2, 3;
END;
$$;

SELECT desglosar_venta_heredada(v.id) FROM ventas v WHERE NOT EXISTS (SELECT 1 FROM venta_impuestos i WHERE i.venta_id = v.id);
ALTER TABLE detalle_venta
  ALTER COLUMN impuesto_id SET NOT NULL, ALTER COLUMN tasa SET NOT NULL, ALTER COLUMN base SET NOT NULL, ALTER COLUMN impuesto SET NOT NULL;

-- El historial no puede quedar ni un centavo distinto: si algo no suma, la migración se deshace completa
DO $$
DECLARE v_mal BIGINT;
BEGIN
  SELECT COUNT(*) INTO v_mal
    FROM ventas v
    LEFT JOIN (SELECT venta_id, SUM(base) AS base, SUM(monto) AS monto FROM venta_impuestos GROUP BY 1) i ON i.venta_id = v.id
    LEFT JOIN (SELECT venta_id, SUM(base) AS base, SUM(impuesto) AS monto FROM detalle_venta GROUP BY 1) d ON d.venta_id = v.id
   WHERE (v.subtotal, v.impuesto) IS DISTINCT FROM (COALESCE(i.base, 0), COALESCE(i.monto, 0))
      OR (v.subtotal, v.impuesto) IS DISTINCT FROM (COALESCE(d.base, 0), COALESCE(d.monto, 0));
  IF v_mal > 0 THEN RAISE EXCEPTION 'Hay % ventas cuyo desglose de impuestos no suma lo que se cobró: revísalas antes de migrar.', v_mal; END IF;
END $$;

-- Seguridad por filas y sin permisos para la Data API de Supabase (seguridad.sql lo repite al final)
ALTER TABLE impuestos ENABLE ROW LEVEL SECURITY;
ALTER TABLE venta_impuestos ENABLE ROW LEVEL SECURITY;
DO $$
DECLARE r TEXT;
BEGIN
  FOR r IN SELECT rolname FROM pg_roles WHERE rolname IN ('anon', 'authenticated') LOOP
    EXECUTE format('REVOKE ALL ON impuestos, venta_impuestos FROM %I', r);
    EXECUTE format('REVOKE ALL ON SEQUENCE impuestos_id_seq FROM %I', r);
  END LOOP;
END $$;

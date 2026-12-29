-- =====================================================================
-- 12_fase_a_parametros.sql  |  Parámetros legales y del negocio con historial (Fase A, ADR 007)
--
-- Regla del proyecto desde la Fase A: todo valor que cambia por ley (tasas de impuesto, salario mínimo,
-- techos del IHSS, tasas de depreciación) o por decisión del negocio (días de crédito, límites, precios con
-- ISV incluido) vive en una TABLA con historial, nunca en el código. Si mañana cambia una tasa, se agrega
-- una fila; el código pregunta por el valor vigente en la fecha del documento, y cada documento COPIA el
-- valor que usó, así cambiar el parámetro no altera lo ya emitido.
--
-- Qué crea
--   1. parametros_definicion: QUÉ parámetros existen (clave, nombre, módulo, ámbito legal o negocio, tipo de
--      valor y rango permitido). Agregar un parámetro nuevo es agregar una fila aquí, sin migrar columnas.
--   2. parametros: los VALORES con su vigencia (vigente_desde, vigente_hasta inclusive; sin hasta = vigente)
--      y su fuente legal (acuerdo, decreto o artículo). anio sale de vigente_desde.
--      - La base impide dos valores vigentes a la vez para la misma clave (restricción de exclusión).
--      - Un valor registrado no se edita ni se borra: si fue un error, se ANULA con motivo (ADR 003) y se
--        registra el correcto. Solo las funciones registrar_parametro y anular_parametro (db/funciones/
--        05_parametros.sql) pueden mover la vigencia de una fila; el trigger rechaza cualquier otro cambio.
--   3. Permisos parametros.ver y parametros.editar: se pueden dar a cualquier rol (el contador los trae de
--      fábrica), a diferencia de los de Configuración, que son solo del administrador.
--   4. Las dos tasas del ISV de Honduras, con su fuente. Es el primer uso: la lista de tasas de Configuración
--      deja de estar escrita en client.config.js.
--
-- Por qué no lleva columna de sucursal ni de país (decisión consciente, ADR 007): lo legal es nacional y
-- cada instancia es un negocio en un país (ADR 002). Lo que varíe por sucursal, caja o cliente vive en esa
-- ficha y toma de aquí su valor por defecto.
--
-- Cómo se aplica: con la herramienta (npm run migrar -- --aplicar). Solo agrega: el código anterior no
-- toca estas tablas. No trae BEGIN/COMMIT: la herramienta envuelve el archivo en su transacción.
-- =====================================================================

-- La restricción de exclusión compara la clave (igualdad) y el rango de fechas (traslape) en un índice GiST.
-- En Supabase las extensiones van en el esquema «extensions»; en una base local, en el predeterminado.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'btree_gist') THEN
    IF EXISTS (SELECT 1 FROM pg_namespace WHERE nspname = 'extensions') THEN
      CREATE EXTENSION btree_gist WITH SCHEMA extensions;
    ELSE
      CREATE EXTENSION btree_gist;
    END IF;
  END IF;
END $$;

-- ---------------------------------------------------------------------
-- 1. Qué parámetros existen
--    tipo_valor y ambito son CHECK y no catálogos: agregar un valor ahí exige código nuevo (cómo se valida y
--    cómo se edita), no solo configuración (criterio del ADR 008).
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS parametros_definicion (
  clave         VARCHAR(80)  PRIMARY KEY CHECK (clave ~ '^[a-z][a-z0-9_]*(\.[a-z0-9_]+)+$'),
  nombre        VARCHAR(150) NOT NULL CHECK (btrim(nombre) <> ''),
  descripcion   TEXT,
  modulo        VARCHAR(40)  NOT NULL CHECK (modulo ~ '^[a-z_]+$'),
  ambito        VARCHAR(10)  NOT NULL CHECK (ambito IN ('legal', 'negocio')),
  tipo_valor    VARCHAR(12)  NOT NULL CHECK (tipo_valor IN ('porcentaje', 'monto', 'entero', 'dias', 'booleano', 'texto', 'tabla')),
  unidad        VARCHAR(20),
  valor_minimo  NUMERIC,
  valor_maximo  NUMERIC,
  editable      BOOLEAN      NOT NULL DEFAULT TRUE,
  orden         INT          NOT NULL DEFAULT 0,
  creado_en     TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_parametros_def_rango CHECK (valor_minimo IS NULL OR valor_maximo IS NULL OR valor_minimo <= valor_maximo)
);

-- ---------------------------------------------------------------------
-- 2. Los valores, con su vigencia y su fuente
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS parametros (
  id              BIGSERIAL    PRIMARY KEY,
  clave           VARCHAR(80)  NOT NULL REFERENCES parametros_definicion (clave),
  anio            SMALLINT     GENERATED ALWAYS AS (EXTRACT(YEAR FROM vigente_desde)::SMALLINT) STORED,
  valor           JSONB        NOT NULL,
  fuente          TEXT,
  vigente_desde   DATE         NOT NULL,
  vigente_hasta   DATE,
  notas           TEXT,
  registrado_por  BIGINT       REFERENCES usuarios (id),
  registrado_en   TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
  anulado         BOOLEAN      NOT NULL DEFAULT FALSE,
  anulado_motivo  TEXT,
  anulado_por     BIGINT       REFERENCES usuarios (id),
  anulado_en      TIMESTAMPTZ,
  CONSTRAINT chk_parametros_vigencia CHECK (vigente_hasta IS NULL OR vigente_hasta >= vigente_desde),
  CONSTRAINT chk_parametros_anulado CHECK (NOT anulado OR (anulado_motivo IS NOT NULL AND btrim(anulado_motivo) <> '' AND anulado_en IS NOT NULL)),
  -- Nunca dos valores vigentes a la vez para la misma clave (los anulados no cuentan)
  CONSTRAINT exc_parametros_traslape EXCLUDE USING gist (clave WITH =, daterange(vigente_desde, vigente_hasta, '[]') WITH &&) WHERE (NOT anulado)
);
CREATE INDEX IF NOT EXISTS ix_parametros_clave_desde ON parametros (clave, vigente_desde DESC);

-- Un valor registrado no se edita ni se borra. Solo las funciones de db/funciones/05_parametros.sql, que
-- encienden la marca andeliza.parametros en su transacción, pueden mover vigente_hasta o anular una fila.
CREATE OR REPLACE FUNCTION fn_parametros_inmutables()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'Un parámetro registrado no se borra: si fue un error, anúlalo con un motivo.';
  END IF;
  IF COALESCE(current_setting('andeliza.parametros', TRUE), '') <> 'si' THEN
    RAISE EXCEPTION 'Un parámetro registrado no se edita: registra un valor nuevo desde Configuración, Parámetros.';
  END IF;
  IF NEW.clave IS DISTINCT FROM OLD.clave OR NEW.valor IS DISTINCT FROM OLD.valor OR NEW.fuente IS DISTINCT FROM OLD.fuente
     OR NEW.vigente_desde IS DISTINCT FROM OLD.vigente_desde OR NEW.notas IS DISTINCT FROM OLD.notas
     OR NEW.registrado_por IS DISTINCT FROM OLD.registrado_por OR NEW.registrado_en IS DISTINCT FROM OLD.registrado_en THEN
    RAISE EXCEPTION 'De un parámetro registrado solo cambia su vigencia o su anulación.';
  END IF;
  IF OLD.anulado AND (NOT NEW.anulado OR NEW.vigente_hasta IS DISTINCT FROM OLD.vigente_hasta) THEN
    RAISE EXCEPTION 'Un parámetro anulado no vuelve a estar vigente.';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_parametros_inmutables ON parametros;
CREATE TRIGGER trg_parametros_inmutables BEFORE UPDATE OR DELETE ON parametros
  FOR EACH ROW EXECUTE FUNCTION fn_parametros_inmutables();

-- ---------------------------------------------------------------------
-- 3. Permisos: se pueden dar a cualquier rol. De fábrica: el administrador (todos) y el contador.
-- ---------------------------------------------------------------------
INSERT INTO permisos (modulo, accion, descripcion) VALUES
  ('parametros', 'ver',    'Ver los parámetros legales y del negocio, con su historial y su fuente'),
  ('parametros', 'editar', 'Registrar un valor nuevo de un parámetro o anular uno registrado por error')
ON CONFLICT (modulo, accion) DO NOTHING;

INSERT INTO roles_permisos (rol_id, permiso_id)
SELECT r.id, p.id FROM roles r JOIN permisos p ON p.modulo = 'parametros'
 WHERE r.es_sistema AND r.nombre IN ('admin', 'contador')
ON CONFLICT DO NOTHING;

-- ---------------------------------------------------------------------
-- 4. ISV de Honduras: definición y valores, con su fuente.
--    Fuentes secundarias (el texto oficial no se pudo descargar del SAR); quedan marcadas para que un
--    contador las valide. Se corrigen registrando un valor nuevo o anulando este, nunca editando.
-- ---------------------------------------------------------------------
INSERT INTO parametros_definicion (clave, nombre, descripcion, modulo, ambito, tipo_valor, unidad, valor_minimo, valor_maximo, orden) VALUES
  ('impuestos.isv_general', 'ISV: tasa general',
   'Impuesto sobre Ventas que se aplica a la mayoría de los bienes y servicios gravados.',
   'impuestos', 'legal', 'porcentaje', '%', 0, 1, 10),
  ('impuestos.isv_especial', 'ISV: tasa especial',
   'Impuesto sobre Ventas para cerveza, bebidas alcohólicas, cigarrillos y otros productos del tabaco, y boletos aéreos de primera clase o clase ejecutiva.',
   'impuestos', 'legal', 'porcentaje', '%', 0, 1, 20)
ON CONFLICT (clave) DO NOTHING;

INSERT INTO parametros (clave, valor, fuente, vigente_desde, notas)
SELECT 'impuestos.isv_general', '0.15'::JSONB,
       'Ley del Impuesto sobre Ventas, reformada por el art. 16 del Decreto 278-2013 (La Gaceta del 30-dic-2013, vigente desde el 1-ene-2014).',
       DATE '2014-01-01',
       'Fuente consultada: texto consolidado no oficial de la Ley del ISV (2018). Pendiente de validar con un contador.'
 WHERE NOT EXISTS (SELECT 1 FROM parametros WHERE clave = 'impuestos.isv_general');

INSERT INTO parametros (clave, valor, fuente, vigente_desde, notas)
SELECT 'impuestos.isv_especial', '0.18'::JSONB,
       'Ley del Impuesto sobre Ventas: tasa del 18 % para cerveza, bebidas alcohólicas, cigarrillos y otros productos del tabaco, y boletos aéreos de primera clase o ejecutiva.',
       DATE '2014-01-01',
       'Fuente consultada: guías fiscales de PwC y Deloitte (secundarias). Pendiente de validar con un contador el decreto y la fecha de vigencia.'
 WHERE NOT EXISTS (SELECT 1 FROM parametros WHERE clave = 'impuestos.isv_especial');

-- ---------------------------------------------------------------------
-- 5. Seguridad por filas y sin permisos para la Data API de Supabase (igual que la migración 10;
--    seguridad.sql lo repite al final de cada corrida)
-- ---------------------------------------------------------------------
ALTER TABLE parametros_definicion ENABLE ROW LEVEL SECURITY;
ALTER TABLE parametros ENABLE ROW LEVEL SECURITY;
DO $$
DECLARE r TEXT;
BEGIN
  FOR r IN SELECT rolname FROM pg_roles WHERE rolname IN ('anon', 'authenticated') LOOP
    EXECUTE format('REVOKE ALL ON parametros_definicion, parametros FROM %I', r);
    EXECUTE format('REVOKE ALL ON SEQUENCE parametros_id_seq FROM %I', r);
  END LOOP;
END $$;

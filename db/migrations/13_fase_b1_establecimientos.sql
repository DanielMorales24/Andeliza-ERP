-- =====================================================================
-- 13_fase_b1_establecimientos.sql  |  Establecimientos y puntos de emisión (Fase B1, Acuerdo 481-2017)
--
-- El número de una factura del SAR tiene cuatro grupos: establecimiento (3 dígitos), punto de emisión (3),
-- tipo de documento (2) y correlativo (8). Esta migración crea los dos primeros. La numeración que los usa
-- viene en la 14.
--
-- Qué crea
--   1. establecimientos: cada local del negocio. La casa matriz es el 000 y usa la dirección de los datos del
--      negocio; los demás llevan la suya, porque la factura imprime la del local que la emite (art. 10.1).
--   2. puntos_emision: cada caja o lugar que emite dentro de un establecimiento.
--   3. configuracion_negocio.punto_emision_id: con cuál se factura mientras una caja no diga otra cosa. Una
--      columna NOT NULL en la fila única del negocio garantiza que siempre hay uno, y uno solo.
--
-- Los códigos los asigna el SAR y se cambian en Configuración, Facturación: toda instancia nace con 000 y
-- 001 para poder trabajar. Las reglas (qué se puede desactivar, borrar o cambiar) son triggers y viven en
-- db/funciones/15_establecimientos.sql.
--
-- Solo agrega: el código anterior no toca estas tablas. Sin BEGIN/COMMIT: los pone la herramienta.
-- =====================================================================

CREATE TABLE IF NOT EXISTS establecimientos (
  id         BIGSERIAL    PRIMARY KEY,
  codigo     VARCHAR(3)   NOT NULL UNIQUE CHECK (codigo ~ '^[0-9]{3}$'),
  nombre     VARCHAR(150) NOT NULL CHECK (btrim(nombre) <> ''),
  direccion  VARCHAR(255),
  activo     BOOLEAN      NOT NULL DEFAULT TRUE,
  creado_en  TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS puntos_emision (
  id                  BIGSERIAL    PRIMARY KEY,
  establecimiento_id  BIGINT       NOT NULL REFERENCES establecimientos (id),
  codigo              VARCHAR(3)   NOT NULL CHECK (codigo ~ '^[0-9]{3}$'),
  nombre              VARCHAR(150) NOT NULL CHECK (btrim(nombre) <> ''),
  activo              BOOLEAN      NOT NULL DEFAULT TRUE,
  creado_en           TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
  UNIQUE (establecimiento_id, codigo)
);

INSERT INTO establecimientos (codigo, nombre) VALUES ('000', 'Casa matriz') ON CONFLICT (codigo) DO NOTHING;
INSERT INTO puntos_emision (establecimiento_id, codigo, nombre)
SELECT id, '001', 'Punto principal' FROM establecimientos WHERE codigo = '000'
ON CONFLICT (establecimiento_id, codigo) DO NOTHING;

ALTER TABLE configuracion_negocio ADD COLUMN IF NOT EXISTS punto_emision_id BIGINT REFERENCES puntos_emision (id);
UPDATE configuracion_negocio
   SET punto_emision_id = (SELECT p.id FROM puntos_emision p JOIN establecimientos e ON e.id = p.establecimiento_id
                            WHERE e.codigo = '000' AND p.codigo = '001')
 WHERE punto_emision_id IS NULL;
ALTER TABLE configuracion_negocio ALTER COLUMN punto_emision_id SET NOT NULL;

-- Seguridad por filas y sin permisos para la Data API de Supabase (seguridad.sql lo repite al final)
ALTER TABLE establecimientos ENABLE ROW LEVEL SECURITY;
ALTER TABLE puntos_emision ENABLE ROW LEVEL SECURITY;
DO $$
DECLARE r TEXT;
BEGIN
  FOR r IN SELECT rolname FROM pg_roles WHERE rolname IN ('anon', 'authenticated') LOOP
    EXECUTE format('REVOKE ALL ON establecimientos, puntos_emision FROM %I', r);
    EXECUTE format('REVOKE ALL ON SEQUENCE establecimientos_id_seq, puntos_emision_id_seq FROM %I', r);
  END LOOP;
END $$;

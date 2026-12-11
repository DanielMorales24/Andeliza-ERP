-- =====================================================================
-- 10_migracion_semana9_telegram.sql  |  Avisos por Telegram (Semana 9, ADR-004)
--
-- Qué hace
--   1. telegram_suscriptores: une el número de celular de una persona con su chat de Telegram. El bot del
--      negocio la llena cuando la persona comparte su número (controllers/telegram.js); el punto de venta la
--      consulta para avisar de una compra. Es independiente de clientes: la tabla de clientes no cambia, y
--      la unión con un cliente se hace por el número, normalizado con el código del país (50498765432).
--      - telefono: solo dígitos, con el código del país. Uno por chat.
--      - chat_id:  el identificador del chat privado con el bot. Uno por número.
--      - activo:   FALSE cuando la persona escribe /stop o bloquea el bot. No se borra: si vuelve con
--                  /start y comparte su número, se reactiva.
--   2. Seguridad por filas (RLS) en la tabla nueva, igual que todas las de public desde la semana 8
--      (db/seguridad.sql): por la Data API de Supabase no se lee ni se escribe ninguna fila.
--
-- Cómo se ejecuta: en cada base (primero desarrollo), ANTES de configurar las variables TELEGRAM_* en Vercel.
-- Solo agrega: sin las variables, el código no toca esta tabla, así que se puede publicar antes o después.
-- Trae BEGIN y COMMIT y se puede repetir. La cadena de instalación sigue siendo: migraciones 01 a 10 en
-- orden, functions.sql, seguridad.sql y el seed.
-- =====================================================================

BEGIN;

CREATE TABLE IF NOT EXISTS telegram_suscriptores (
  id         BIGSERIAL PRIMARY KEY,
  telefono   VARCHAR(20) NOT NULL UNIQUE CHECK (telefono ~ '^[0-9]{8,15}$'),
  chat_id    VARCHAR(50) NOT NULL UNIQUE,
  activo     BOOLEAN     NOT NULL DEFAULT TRUE,
  creado_en  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

COMMENT ON TABLE telegram_suscriptores IS 'Avisos por Telegram (ADR-004): número de celular, con el código del país, unido al chat privado con el bot del negocio';

ALTER TABLE telegram_suscriptores ENABLE ROW LEVEL SECURITY;

-- Los roles de la Data API (solo existen en Supabase) sin ningún permiso, aunque seguridad.sql no se repita
DO $$
DECLARE
  r TEXT;
BEGIN
  FOR r IN SELECT rolname FROM pg_roles WHERE rolname IN ('anon', 'authenticated') ORDER BY rolname LOOP
    EXECUTE format('REVOKE ALL ON TABLE telegram_suscriptores FROM %I', r);
    EXECUTE format('REVOKE ALL ON SEQUENCE telegram_suscriptores_id_seq FROM %I', r);
  END LOOP;
END $$;

COMMIT;

-- =====================================================================
-- 11_migracion_semana9_duenos.sql  |  Alertas de ventas a los administradores por Telegram (Semana 9, ADR-005)
--
-- Qué hace
--   1. usuarios.telegram_chat_id: el chat del bot donde un ADMINISTRADOR recibe un aviso de cada venta. Va en
--      usuarios y no en telegram_suscriptores (que es de los clientes, migración 10): el personal y los clientes
--      no se mezclan. Único: un chat recibe las alertas de una sola cuenta.
--   2. usuarios.telegram_vinculado_en: desde cuándo, para mostrarlo en Mi perfil.
--   3. usuarios.telegram_codigo_hash y telegram_codigo_expira: el código de UN SOLO USO, válido 15 minutos, que
--      el administrador genera en Mi perfil y que viaja en el enlace https://t.me/<bot>?start=dueno_<código>.
--      Se guarda solo su huella SHA-256: con una copia de la base no se puede vincular otro chat. No se usa el id
--      del usuario en el enlace porque es un número consecutivo: cualquiera podría escribir /start dueno_1.
--
-- Cómo se ejecuta: en cada base que use los avisos por Telegram, DESPUÉS de la 10 y ANTES de configurar las
-- variables TELEGRAM_* en Vercel. Solo agrega columnas que pueden quedar vacías: sin las variables, el código no
-- las toca, así que se puede publicar antes o después. Trae BEGIN y COMMIT y se puede repetir. La tabla usuarios
-- ya tiene RLS desde la semana 8 (db/seguridad.sql): las columnas nuevas quedan cubiertas.
-- =====================================================================

BEGIN;

ALTER TABLE usuarios ADD COLUMN IF NOT EXISTS telegram_chat_id       VARCHAR(50) UNIQUE;
ALTER TABLE usuarios ADD COLUMN IF NOT EXISTS telegram_vinculado_en  TIMESTAMPTZ;
ALTER TABLE usuarios ADD COLUMN IF NOT EXISTS telegram_codigo_hash   CHAR(64);
ALTER TABLE usuarios ADD COLUMN IF NOT EXISTS telegram_codigo_expira TIMESTAMPTZ;

-- Un código vivo identifica a una sola cuenta
CREATE UNIQUE INDEX IF NOT EXISTS idx_usuarios_telegram_codigo ON usuarios (telegram_codigo_hash) WHERE telegram_codigo_hash IS NOT NULL;

COMMENT ON COLUMN usuarios.telegram_chat_id IS 'Chat del bot donde este administrador recibe las alertas de ventas (ADR-005)';
COMMENT ON COLUMN usuarios.telegram_codigo_hash IS 'SHA-256 del código de un solo uso para vincular Telegram (15 minutos). Nunca el código';

COMMIT;

-- =====================================================================
-- seguridad.sql  |  Cierra la Data API de Supabase (Semana 8, docs/seguridad.md → Configuración insegura)
--
-- El problema
--   Supabase publica cada tabla, vista y función del esquema public por su API REST y GraphQL
--   (https://<proyecto>.supabase.co/rest/v1/...). Quien tenga la llave pública del proyecto (anon) entra con
--   los roles anon y authenticated, a los que Supabase les da todos los permisos sobre public por defecto.
--   Andeliza NO usa esa API: el servidor habla con la base por DATABASE_URL (usuario postgres, dueño de las
--   tablas) y con Storage por la llave secreta. Así que la API solo es una puerta abierta que nadie necesita.
--
-- Qué hace
--   1. Activa la seguridad por filas (RLS) en todas las tablas de public, sin políticas: por la Data API no se
--      lee ni se escribe ninguna fila. El dueño de las tablas (la aplicación) no está sujeto a RLS, así que
--      el sistema funciona igual.
--   2. Las vistas v_cxc y v_cxp pasan a security_invoker (PostgreSQL 15 o superior): se consultan con los
--      permisos de quien pregunta y no con los de su dueño, para que no sirvan de atajo alrededor del punto 1.
--   3. Si existen los roles anon y authenticated (solo en Supabase), les quita todo permiso sobre las tablas,
--      vistas, secuencias y funciones de public, también para los objetos que se creen después.
--   4. Las funciones del sistema ya no se pueden ejecutar por PUBLIC; solo su dueño (la aplicación).
--      Las funciones de extensiones (pgcrypto) no se tocan.
--
-- Cuándo se ejecuta
--   Lo aplica la herramienta de migraciones (db/migrar.js, ADR 006) como archivo repetible, siempre al final
--   y cada vez que algo cambió, porque una función o una tabla nueva nace con los permisos por defecto.
--   La herramienta lo envuelve en su transacción: por eso ya no trae BEGIN y COMMIT propios. Se puede
--   repetir sin problema (también suelto, en el SQL Editor: un script de varias sentencias corre completo o nada).
--   Solo cambia lo que falta (tablas sin RLS, vistas sin security_invoker): repetirlo no toma bloqueos
--   exclusivos ni espera a las consultas de la aplicación. Los REVOKE no bloquean tablas.
--   Se ejecuta con el MISMO usuario de DATABASE_URL (en el SQL Editor de Supabase, postgres). Si quien lo
--   ejecuta no es dueño de las tablas, se detiene antes de cambiar nada.
--
-- Cómo se comprueba (SQL Editor, al terminar)
--   SELECT tablename, rowsecurity FROM pg_tables WHERE schemaname = 'public' ORDER BY 1;   -- todas en true
--   SELECT has_table_privilege('anon', 'public.usuarios', 'SELECT');                        -- false
--   Y en la aplicación: iniciar sesión, cobrar una venta y abrir Finanzas.
--
-- Cómo se deshace (si algo no funcionara):
--   DO $$ DECLARE t TEXT; BEGIN FOR t IN SELECT tablename FROM pg_tables WHERE schemaname = 'public'
--     LOOP EXECUTE format('ALTER TABLE public.%I DISABLE ROW LEVEL SECURITY', t); END LOOP; END $$;
--   GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA public TO PUBLIC;
-- =====================================================================

-- ---------------------------------------------------------------------
-- 0. Quien lo ejecuta debe ser el dueño de las tablas (o poder saltarse RLS): si no, la aplicación
--    perdería el acceso. En ese caso se detiene aquí, sin cambiar nada.
-- ---------------------------------------------------------------------
DO $$
DECLARE
  v_ajenas TEXT;
  v_libre  BOOLEAN;
BEGIN
  SELECT string_agg(tablename, ', ' ORDER BY tablename) INTO v_ajenas
    FROM pg_tables WHERE schemaname = 'public' AND tableowner <> current_user;
  SELECT rolsuper OR rolbypassrls INTO v_libre FROM pg_roles WHERE rolname = current_user;
  IF v_ajenas IS NOT NULL AND NOT v_libre THEN
    RAISE EXCEPTION 'Se detuvo sin cambiar nada: el usuario % no es dueño de estas tablas: %. Ejecuta este archivo con el mismo usuario de DATABASE_URL.', current_user, v_ajenas;
  END IF;
END $$;

-- ---------------------------------------------------------------------
-- 1. Seguridad por filas en todas las tablas (sin políticas: nadie entra por la Data API)
-- ---------------------------------------------------------------------
DO $$
DECLARE
  t TEXT;
BEGIN
  FOR t IN SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND NOT rowsecurity ORDER BY tablename LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
  END LOOP;
END $$;

-- ---------------------------------------------------------------------
-- 2. Las vistas se consultan con los permisos de quien pregunta (PostgreSQL 15 o superior).
--    Solo las que todavía no lo tienen (Fase A): ALTER VIEW toma un bloqueo exclusivo de la vista y espera a
--    cualquier consulta en curso sobre ella; repetido en cada despliegue, dejaba en cola a la aplicación.
--    Igual que el punto 1, que solo toca las tablas sin RLS.
-- ---------------------------------------------------------------------
DO $$
DECLARE
  v TEXT;
BEGIN
  IF current_setting('server_version_num')::INT >= 150000 THEN
    FOR v IN
      SELECT c.relname
        FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
       WHERE n.nspname = 'public' AND c.relkind = 'v'
         AND NOT EXISTS (SELECT 1 FROM unnest(COALESCE(c.reloptions, '{}')) o WHERE o ~* '^security_invoker=(true|on|yes|1)$')
       ORDER BY c.relname
    LOOP
      EXECUTE format('ALTER VIEW public.%I SET (security_invoker = true)', v);
    END LOOP;
  END IF;
END $$;

-- ---------------------------------------------------------------------
-- 3. Los roles de la Data API de Supabase (anon y authenticated) sin ningún permiso en public
-- ---------------------------------------------------------------------
DO $$
DECLARE
  r TEXT;
BEGIN
  FOR r IN SELECT rolname FROM pg_roles WHERE rolname IN ('anon', 'authenticated') ORDER BY rolname LOOP
    EXECUTE format('REVOKE ALL ON ALL TABLES IN SCHEMA public FROM %I', r);      -- también las vistas
    EXECUTE format('REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM %I', r);
    EXECUTE format('ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON TABLES FROM %I', r);
    EXECUTE format('ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON SEQUENCES FROM %I', r);
    EXECUTE format('ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON FUNCTIONS FROM %I', r);
  END LOOP;
END $$;

-- ---------------------------------------------------------------------
-- 4. Las funciones del sistema solo las ejecuta su dueño (la aplicación): ni PUBLIC ni los roles de la API.
--    Las de extensiones (pgcrypto) no se tocan: no son nuestras y las usan crypt() y gen_salt().
-- ---------------------------------------------------------------------
DO $$
DECLARE
  f REGPROCEDURE;
  r TEXT;
BEGIN
  FOR f IN
    SELECT p.oid::REGPROCEDURE
      FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
     WHERE n.nspname = 'public'
       AND pg_get_userbyid(p.proowner) = current_user
       AND NOT EXISTS (SELECT 1 FROM pg_depend d WHERE d.objid = p.oid AND d.deptype = 'e')
  LOOP
    EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM PUBLIC', f);
    FOR r IN SELECT rolname FROM pg_roles WHERE rolname IN ('anon', 'authenticated') LOOP
      EXECUTE format('REVOKE ALL ON FUNCTION %s FROM %I', f, r);
    END LOOP;
  END LOOP;
END $$;

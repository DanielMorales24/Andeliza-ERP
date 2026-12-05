WITH tablas_info AS (
    SELECT
        t.table_name AS nombre,
        (SELECT COALESCE(jsonb_agg(jsonb_build_object('nombre', c.column_name, 'tipo', c.data_type, 'pk', (CASE WHEN tc.constraint_type = 'PRIMARY KEY' THEN true ELSE false END))), '[]'::jsonb)
         FROM information_schema.columns c 
         LEFT JOIN information_schema.key_column_usage kcu ON kcu.column_name = c.column_name AND kcu.table_name = c.table_name
         LEFT JOIN information_schema.table_constraints tc ON tc.constraint_name = kcu.constraint_name AND tc.constraint_type = 'PRIMARY KEY'
         WHERE c.table_name = t.table_name AND c.table_schema = 'public') AS columnas,
        (SELECT COALESCE(jsonb_agg(kcu.column_name), '[]'::jsonb)
         FROM information_schema.table_constraints tc
         JOIN information_schema.key_column_usage kcu ON tc.constraint_name = kcu.constraint_name
         WHERE tc.table_name = t.table_name AND tc.constraint_type = 'PRIMARY KEY') AS pk,
        (SELECT COALESCE(jsonb_agg(jsonb_build_object('columna', kcu.column_name, 'tabla_destino', ccu.table_name)), '[]'::jsonb)
         FROM information_schema.table_constraints tc
         JOIN information_schema.key_column_usage kcu ON tc.constraint_name = kcu.constraint_name
         JOIN information_schema.constraint_column_usage ccu ON tc.constraint_name = ccu.constraint_name
         WHERE tc.table_name = t.table_name AND tc.constraint_type = 'FOREIGN KEY') AS relaciones,
        (SELECT COALESCE(jsonb_agg(indexname), '[]'::jsonb)
         FROM pg_indexes WHERE tablename = t.table_name AND schemaname = 'public') AS indices,
        (xpath('/row/c/text()', query_to_xml(format('select count(*) as c from %I.%I', t.table_schema, t.table_name), false, true, '')))[1]::text::int AS filas,
        (SELECT COALESCE(jsonb_agg(jsonb_build_object('nombre', pol.polname)), '[]'::jsonb)
         FROM pg_policy pol JOIN pg_class cl ON pol.polrelid = cl.oid JOIN pg_namespace ns ON cl.relnamespace = ns.oid
         WHERE cl.relname = t.table_name AND ns.nspname = 'public') AS politicas_rls
    FROM information_schema.tables t
    WHERE t.table_schema = 'public' AND t.table_type = 'BASE TABLE'
)
SELECT jsonb_pretty(
    jsonb_build_object(
        'generado_at', to_char(now(), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
        'motor', 'postgresql',
        'control_acceso', 'servidor',
        'verificacion_path', 'middlewares/auth.js',
        'tablas', (SELECT jsonb_agg(t) FROM tablas_info t)
    )
);
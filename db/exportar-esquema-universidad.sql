WITH 
tablas_info AS (
    SELECT jsonb_agg(jsonb_build_object(
        'nombre', t.table_name,
        'columnas', (SELECT jsonb_agg(jsonb_build_object('nombre', c.column_name, 'tipo', c.data_type)) FROM information_schema.columns c WHERE c.table_name = t.table_name),
        'pk', (SELECT jsonb_agg(kcu.column_name) FROM information_schema.table_constraints tc JOIN information_schema.key_column_usage kcu ON tc.constraint_name = kcu.constraint_name WHERE tc.table_name = t.table_name AND tc.constraint_type = 'PRIMARY KEY'),
        'relaciones', (SELECT jsonb_agg(jsonb_build_object('columna', kcu.column_name, 'tabla_destino', ccu.table_name, 'columna_destino', ccu.column_name)) FROM information_schema.table_constraints tc JOIN information_schema.key_column_usage kcu ON tc.constraint_name = kcu.constraint_name JOIN information_schema.constraint_column_usage ccu ON tc.constraint_name = ccu.constraint_name WHERE tc.table_name = t.table_name AND tc.constraint_type = 'FOREIGN KEY'),
        'politicas_rls', (SELECT COALESCE(jsonb_agg(jsonb_build_object('nombre', pol.polname, 'comando', pol.polcmd)), '[]'::jsonb) FROM pg_policy pol JOIN pg_class cl ON pol.polrelid = cl.oid JOIN pg_namespace ns ON cl.relnamespace = ns.oid WHERE cl.relname = t.table_name AND ns.nspname = 'public')
    )) AS tablas
    FROM information_schema.tables t WHERE t.table_schema = 'public' AND t.table_type = 'BASE TABLE'
)
SELECT jsonb_pretty(jsonb_build_object(
    'generated_at', to_char(now(), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
    'motor', 'postgresql',
    'tablas', (SELECT tablas FROM tablas_info)
));
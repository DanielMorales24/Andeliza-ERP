# Plan de producción de la Fase A: línea base y migración 12

- **Para quién:** la persona autorizada que migra JCL Sport y Las Flores. La IA no ejecuta estos comandos.
- **Qué se aplica en cada base:**
  - la **línea base** 01 a 11: las registra sin ejecutarlas;
  - la **migración 12**: parámetros con historial;
  - los **9 repetibles**: `db/funciones/05` a `70` y `seguridad.sql`.
- **Cuándo:** antes de fusionar la rama `feature/erp-fase-a-cimientos`. El código nuevo lee `parametros`: si se publica sin la migración 12, Configuración falla.
- **Respaldo de este plan:**
  - el ensayo sobre una copia armada como las bases reales ([`ensayo-migracion.txt`](ensayo-migracion.txt));
  - el ensayo sobre PostgreSQL 17 con el esquema `extensions`, como Supabase (sección 6);
  - `npm run test:compat`: el código publicado (`semana-10`) pasa sus 476 pruebas contra la base migrada.

## 0. Antes de empezar

1. **Rotación de bases:** activar JCL Sport y Las Flores en Supabase, y dejar desarrollo pausado. El plan free permite dos activas ([`operacion.md`](../../operacion.md#1-las-instancias)).
2. **El código de la rama,** en una terminal (Git Bash) en la raíz del repositorio:

   ```bash
   git fetch origin && git switch feature/erp-fase-a-cimientos && git pull
   npm ci
   ```

3. **`pg_dump` 17,** con los binarios portables de EnterpriseDB 17.x y la firma verificada ([`operacion.md` §8](../../operacion.md#8-respaldos)).
4. **La cadena de conexión de cada base, en una variable de la terminal.** Nunca en el repositorio ni en el historial.
   - **Cuál:** en Supabase, *Connect → Session pooler* (puerto 5432).
   - **Por qué esa:** la del *Transaction pooler* (6543), que es la de Vercel, no sirve para `pg_dump`. La herramienta la rechaza y explica por qué.

   ```bash
   read -rs MIGRAR_JCL_URL && export MIGRAR_JCL_URL              # pega la cadena; no se ve en pantalla
   read -rs MIGRAR_LASFLORES_URL && export MIGRAR_LASFLORES_URL
   ```

5. **Un momento tranquilo,** fuera del horario de atención.
   - No hay caída planificada: todo es aditivo, las funciones se reemplazan sin bloquear tablas y la herramienta usa un `lock_timeout` de 3 s.
   - Aun así, son unos segundos por base con cambios.

**Orden: primero JCL Sport y, solo si quedó bien, Las Flores.** JCL Sport emite comprobantes internos; Las Flores factura con CAI, y su numeración no se toca en esta fase.

## 1. JCL Sport

### 1.1 Foto de antes

En el *SQL Editor* de Supabase de JCL Sport, solo lectura. Guardá el resultado para compararlo:

```sql
SELECT (SELECT nombre FROM configuracion_negocio LIMIT 1)                         AS negocio,
       (SELECT COUNT(*) FROM pg_tables WHERE schemaname = 'public')                AS tablas,
       (SELECT COUNT(*) FROM ventas)                                               AS ventas,
       (SELECT COUNT(*) FROM partidas)                                             AS partidas,
       (SELECT COALESCE(SUM(debe), 0) || ' / ' || COALESCE(SUM(haber), 0) FROM partida_lineas) AS debe_haber,
       (SELECT contabilidad_inicio FROM configuracion_negocio LIMIT 1)             AS contabilidad_inicio,
       (SELECT tasa_impuesto FROM configuracion_negocio LIMIT 1)                   AS tasa_negocio;
```

### 1.2 Respaldo

```bash
mkdir -p ~/respaldos-andeliza          # fuera del repositorio: tiene datos reales
pg_dump "$MIGRAR_JCL_URL" --format=custom --file=~/respaldos-andeliza/jcl-antes-fase-a.dump
pg_restore --list ~/respaldos-andeliza/jcl-antes-fase-a.dump | grep -c "TABLE DATA"   # unas 26: el respaldo se lee
```

**Si `pg_dump` falla, no se sigue.**

### 1.3 Estado (solo lectura)

```bash
npm run migrar -- --url-env MIGRAR_JCL_URL
```

**Se espera:** `Base: «<nombre del negocio>» (postgres) — todavía sin registro de migraciones`, con todo como *pendiente*. **Copiá el nombre exacto** que aparece entre « »: va en `--confirmar`.

### 1.4 Línea base

```bash
npm run migrar -- --url-env MIGRAR_JCL_URL --linea-base 11 --confirmar "<nombre exacto>"
```

- **Se espera:** `Línea base registrada: 11 migraciones (migrations/01_schema_inicial.sql a migrations/11_migracion_semana9_duenos.sql). No se ejecutó ninguna.`
- **Si dice que faltan tablas,** la base no tiene todas las migraciones hasta la 11. **Se detiene aquí** y no se registró nada.

### 1.5 Aplicar

```bash
npm run migrar -- --url-env MIGRAR_JCL_URL --aplicar --confirmar "<nombre exacto>"
```

**Se espera** (como en el ensayo):

```text
  ✓ migrations/12_fase_a_parametros.sql
  ✓ funciones/05_parametros.sql … funciones/70_seguridad_usuarios.sql   (8 archivos)
  ✓ seguridad.sql
Listo: 1 migraciones y 9 repetibles aplicados.
```

### 1.6 Verificar

1. **Cero pendientes:**

   ```bash
   npm run migrar -- --url-env MIGRAR_JCL_URL        # todo con ✓: «aplicada» o «al día»
   npm run migrar -- --url-env MIGRAR_JCL_URL --aplicar --confirmar "<nombre exacto>"   # «La base ya estaba al día»
   ```

2. **La foto de después:** la misma consulta de 1.1.
   - Tiene que dar **3 tablas más**: `migraciones_aplicadas`, `parametros_definicion` y `parametros`.
   - Todo lo demás, igual: ventas, partidas, Debe/Haber, inicio de la contabilidad y tasa del negocio.
3. **Lo nuevo, en el SQL Editor:**

   ```sql
   SELECT clave, valor, vigente_desde FROM parametros ORDER BY clave;              -- isv_especial 0.18 y isv_general 0.15, desde 2014-01-01
   SELECT COUNT(*) FROM pg_tables WHERE schemaname = 'public' AND NOT rowsecurity; -- 0: RLS en todas
   SELECT extname, extnamespace::regnamespace FROM pg_extension WHERE extname = 'btree_gist';   -- btree_gist | extensions
   SELECT COUNT(*) FROM (SELECT partida_id FROM partida_lineas
     GROUP BY partida_id HAVING SUM(debe) <> SUM(haber)) x;                         -- 0: la balanza cuadra
   ```

4. **La aplicación**, que todavía publica el código de `semana-10`:
   - `curl -s https://andeliza-jcl-sport.vercel.app/salud` → `{"ok":true,"base_de_datos":"conectada"}`.
   - Entrar como administrador, abrir el panel, Facturas, Finanzas y Configuración. **Sin ventas de prueba en producción.**

**Si todo da lo esperado, se sigue con Las Flores.** Si algo no, se detiene y se revisa con la sección 3.

## 2. Las Flores

Los mismos pasos, con su variable y su nombre:

```bash
pg_dump "$MIGRAR_LASFLORES_URL" --format=custom --file=~/respaldos-andeliza/lasflores-antes-fase-a.dump
npm run migrar -- --url-env MIGRAR_LASFLORES_URL                                     # copiar el nombre exacto
npm run migrar -- --url-env MIGRAR_LASFLORES_URL --linea-base 11 --confirmar "<nombre exacto>"
npm run migrar -- --url-env MIGRAR_LASFLORES_URL --aplicar --confirmar "<nombre exacto>"
npm run migrar -- --url-env MIGRAR_LASFLORES_URL                                     # cero pendientes
```

**Además de las verificaciones de 1.6:**

- **El CAI no cambia.** Antes y después, en el SQL Editor:

  ```sql
  SELECT cai, rango_inicio, rango_fin, numero_actual, fecha_limite, tasa_impuesto
    FROM configuracion_fiscal WHERE activo;
  ```

  Tiene que dar lo mismo. La única función de facturación que cambia es la del vencimiento, que ahora usa la fecha de Honduras.
- **La tasa del CAI tiene que ser 0, 15 o 18 %.** El código nuevo solo deja elegir las tasas vigentes, así que si fuera otra, avisame antes del merge.

## 3. Si algo falla

| Qué pasa | Qué queda en la base | Qué hacer |
|---|---|---|
| `pg_dump` falla | Nada cambió | No seguir. Revisar la cadena: tiene que ser la del *Session pooler* |
| `--linea-base` dice que faltan tablas | Nada: no se registró nada | No seguir. Esa base no tiene todas las migraciones hasta la 11: avisame con el mensaje |
| `--aplicar` falla en un archivo | De ese archivo, nada (su transacción se deshizo). Los anteriores de la corrida quedaron aplicados. El código publicado sigue funcionando: todo es aditivo y `test:compat` lo comprobó | **No fusionar.** Avisame con el mensaje. Se corrige hacia adelante y se vuelve a correr `--aplicar`, que retoma desde el que falló |
| `--aplicar` falla con *lock timeout* | Igual que la fila anterior | No hay nada que corregir: una tabla estaba ocupada. Volver a correr `--aplicar` en un momento más tranquilo |
| Otra migración en curso | Nada | Alguien más está migrando esa base. Esperar y repetir |
| Después de migrar, la aplicación publicada falla (no debería: `test:compat` 476 de 476) | La migración completa | **No fusionar.** Avisame con lo que se ve. Si hay que retirar la migración 12, el SQL de abajo la quita sin tocar los datos del negocio |

**Retirar la migración 12, solo como último recurso.** En el SQL Editor, en una transacción:

```sql
BEGIN;
DROP TABLE IF EXISTS parametros, parametros_definicion CASCADE;
DROP FUNCTION IF EXISTS fn_parametros_inmutables(), parametro_vigente(VARCHAR, DATE), parametro_numero(VARCHAR, DATE),
  registrar_parametro(VARCHAR, JSONB, DATE, TEXT, TEXT, BIGINT), anular_parametro(BIGINT, TEXT, BIGINT);
DELETE FROM roles_permisos WHERE permiso_id IN (SELECT id FROM permisos WHERE modulo = 'parametros');
DELETE FROM permisos WHERE modulo = 'parametros';
DELETE FROM migraciones_aplicadas WHERE archivo IN ('migrations/12_fase_a_parametros.sql', 'funciones/05_parametros.sql');
COMMIT;
```

- `btree_gist` y el resto de las funciones pueden quedar. Las funciones son las mismas de antes, salvo la corrección de la fecha del CAI, y el código publicado no las nota.
- **Restaurar el respaldo** ([`operacion.md` §8](../../operacion.md#8-respaldos)) es la última opción: se pierde lo registrado después del respaldo, y restaurar sobre Supabase no está probado en el plan free.

## 4. Cuando las dos bases estén migradas

1. **Avisame «producción migrada OK»**, con la salida del paso 1.6.1 (cero pendientes) de cada base.
2. **Yo fusiono `feature/erp-fase-a-cimientos` en `main`.** Vercel publica el código nuevo en las tres instancias.
3. **Yo verifico:**
   - la CI en `main`;
   - `/salud` de las instancias que estén activas. Con el código nuevo, `/salud` también comprueba el esquema: 200 quiere decir que a la base no le falta ninguna migración;
   - Configuración, Parámetros, en una instancia activa.

## 5. Desarrollo

Va **antes del merge**, en la ventana de rotación en que desarrollo esté activo. Si se publica primero, desarrollo tendría el código nuevo sin la migración hasta migrarla. Con desarrollo activo, lo corro yo:

```bash
npm run migrar -- --sesion                                              # debe decir «ANDELIZA DEMO» (o el nombre de desarrollo)
npm run migrar -- --sesion --linea-base 11 --confirmar "<nombre exacto>"
npm run migrar -- --sesion --aplicar --confirmar "<nombre exacto>"
npm run migrar -- --sesion                                              # cero pendientes
```

## 6. Ensayo sobre PostgreSQL 17 con el esquema `extensions` (como Supabase)

Ver [`ensayo-pg17.txt`](ensayo-pg17.txt): la misma copia armada como las bases reales, sobre PostgreSQL 17.12 y con el esquema `extensions` creado antes, como en Supabase. La migración 12 instala `btree_gist` allí, y la restricción de exclusión funciona.

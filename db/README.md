# Base de datos

Scripts de PostgreSQL (Supabase) de Andeliza ERP. Todo está en español, en `snake_case` sin ñ ni acentos.

## Dos tipos de base: desarrollo y producción

Andeliza se instala **una vez por cliente** (decisión D-07): el mismo código, y una base de Supabase propia para cada instancia. Las dos bases se crean con **la misma cadena** de migraciones y funciones; lo único que cambia es el seed del final.

| Base | Para qué | Seed |
|---|---|---|
| Desarrollo (`andeliza-erp`) | Programar y probar | `seed.sql`: tienda deportiva de ejemplo con productos, clientes, proveedores, ventas, compras y contabilidad, y cuentas `admin`, `vendedor`, `contador` y `supervisor` |
| Producción de un cliente (`andeliza-jcl-sport`) | El negocio real | `seed-produccion.sql`: el nombre del negocio, el logo genérico, dos administradores con contraseña temporal y nueve categorías. Nada más |

**Nunca se cargan los dos seeds en la misma base.** `seed-produccion.sql` no hace nada si la base ya tiene usuarios, así que no puede pisar una base de desarrollo ni una instancia en uso.

## La herramienta de migraciones (Fase A, ADR 006)

Desde la Fase A, **toda base se instala y se actualiza con una sola herramienta**: `db/migrar.js` (`npm run migrar`). La usan las pruebas, la CI, desarrollo y cada instancia. Las decisiones están en el [ADR 006](../docs/decisiones/006-herramienta-de-migraciones.md); el orden de un despliegue y qué hacer si algo falla, en [`docs/operacion.md`](../docs/operacion.md#3-publicar-una-versión).

**Qué aplica, en este orden:**

| Tipo | Archivos | Cuándo se aplica |
|---|---|---|
| Versionadas | `migrations/NN_nombre.sql`, por número (2 antes que 10; admite 100 y más) | Una sola vez. Si un archivo ya aplicado cambia, la herramienta se detiene sin aplicar nada |
| Repetibles | `funciones/*.sql`, en orden de nombre | Cuando cambia su contenido (todo es `CREATE OR REPLACE`) |
| Repetible final | `seguridad.sql` | Al final, cada vez que algo cambió, y cuando cambia él mismo |

**Cómo se usa** (desde la raíz del proyecto):

```bash
npm run migrar                                                  # estado, solo lectura: no crea nada
npm run migrar -- --aplicar --confirmar "Nombre del negocio"     # aplica lo pendiente
npm run migrar -- --linea-base 11 --confirmar "Nombre del negocio"   # una sola vez, en una base instalada a mano
```

- **La URL sale de `DATABASE_URL`** (o de otra variable con `--url-env NOMBRE`). La herramienta nunca la imprime.
- **Necesita una sesión propia** para su candado: la conexión directa o el pooler en modo sesión (puerto 5432). Con la URL del pooler en modo transacción (6543, la de Vercel), `--sesion` usa el mismo host con el puerto 5432.
- **En una base que no es de pruebas exige `--confirmar`** con el nombre exacto del negocio que muestra el estado. Así no se migra la base equivocada por un `.env` confundido.
- **Cada archivo corre en su transacción, junto con su registro** en `migraciones_aplicadas`. Si falla a la mitad, no queda nada de ese archivo; los anteriores de la misma corrida quedan aplicados y la corrida se detiene.
- **Desde la migración 12, los archivos no traen `BEGIN` ni `COMMIT`:** los pone la herramienta. Las 01 a 11 los traen y se ejecutan tal cual.

**Reglas para escribir una migración nueva:**

1. **Número siguiente al último**, nunca uno intermedio.
2. **Aditiva:** el código publicado tiene que seguir funcionando con ella aplicada, porque se aplica **antes** de publicar el código. `npm run test:compat` lo comprueba con las pruebas del código publicado.
3. **Una tabla nueva trae RLS y `REVOKE`** para `anon` y `authenticated`, como la 10 y la 12. `seguridad.sql` lo repite al final de cada corrida.
4. **Una migración aplicada no se edita.** Para corregirla se escribe otra.
5. **Las funciones van en `funciones/`**, no en la migración. Una función que se elimina o cambia de firma necesita su `DROP` en una migración.

## Orden de instalación de una base nueva

`npm run migrar -- --aplicar` instala todo en este orden. Después va el seed, a mano.

| Orden | Archivo | Qué hace |
|---|---|---|
| 1 | `migrations/01_schema_inicial.sql` | Esquema de la Fase 1: 17 tablas de acceso, catálogo, ventas, compras, finanzas simples y configuración |
| 2 | `migrations/02_migracion_fase2.sql` | Facturación interna (`tipo_documento`, prefijo y contador de comprobantes internos) |
| 3 | `migrations/03_migracion_fase3.sql` | POS: `clave_cliente` para que un cobro repetido no duplique la venta, e índices |
| 4 | `migrations/04_migracion_fase4.sql` | Contabilidad por partida doble, abonos, pagos y las vistas `v_cxc` y `v_cxp` |
| 5 | `migrations/05_migracion_fase7.sql` | Roles y permisos, `usuarios.rol_id`, contraseñas con bcrypt, bloqueo por intentos, versión de sesión, cambio obligatorio y recuperación |
| 6 | `migrations/06_migracion_fase6.sql` | Estadísticas: el índice `idx_ventas_usuario` y 10 funciones de solo lectura |
| 7 | `migrations/07_migracion_fase6.5.sql` | Preparación para producción: formato regional, paleta, elecciones del catálogo maestro y asistente inicial |
| 8 | `migrations/08_migracion_fase6.5_categorias.sql` | Las cuentas 6106, 6107 y 4206, y `registrar_gasto` y `registrar_ingreso` validando contra el plan de cuentas |
| 9 | `migrations/09_migracion_semana6.sql` | Método de pago de cada venta, anulación de facturas (`anular_venta`), consumo de los kits y el permiso `facturas.anular` |
| 10 | `migrations/10_migracion_semana9_telegram.sql` | La tabla `telegram_suscriptores` ([ADR 004](../docs/decisiones/004-notificaciones-telegram.md)) |
| 11 | `migrations/11_migracion_semana9_duenos.sql` | El chat de Telegram de cada administrador para las alertas de ventas ([ADR 005](../docs/decisiones/005-alertas-duenos-telegram.md)) |
| 12 | `migrations/12_fase_a_parametros.sql` | Fase A: parámetros legales y del negocio con historial (`parametros_definicion`, `parametros`), los permisos `parametros.ver` y `parametros.editar` y las tasas del ISV con su fuente ([ADR 007](../docs/decisiones/007-parametros-con-historial.md)) |
| 13 | `migrations/13_fase_b1_establecimientos.sql` | Fase B1: `establecimientos` y `puntos_emision` (los dos primeros grupos del número de factura), con 000 Casa matriz y 001 de fábrica, y el punto predeterminado del negocio |
| 14 | `migrations/14_fase_b1_numeracion_sar.sql` | Fase B1: razón social y régimen fiscal del negocio, el CAI por punto de emisión y tipo de documento, `documentos_fiscales` y el permiso `pos.factura_interna` ([ADR 010](../docs/decisiones/010-numeracion-sar-y-cai.md) y [ADR 011](../docs/decisiones/011-documento-fiscal.md)) |
| 15 | `migrations/15_fase_b1_impuestos.sql` | Fase B1: el catálogo `impuestos`, el impuesto de cada producto, el ISV de cada línea de venta y `venta_impuestos`. Desglosa las ventas anteriores sin cambiar sus totales ([ADR 012](../docs/decisiones/012-regimen-fiscal-e-impuestos.md), [013](../docs/decisiones/013-isv-por-linea-y-por-tasa.md) y [014](../docs/decisiones/014-facturacion-dual.md)) |
| 16 | `migrations/16_fase_b1_compras.sql` | Fase B1: la factura del proveedor en `compras`, el ISV de cada línea comprada y la anulación de compras ([ADR 015](../docs/decisiones/015-isv-de-compras-y-su-anulacion.md)) |
| — | `funciones/05_parametros.sql` … `funciones/75_configuracion_inicial.sql` | Las funciones por módulo: parámetros, facturación, impuestos, ventas, contabilidad, ingresos y gastos, compras, CxC y CxP, el reporte de ISV, la base de las estadísticas, seguridad de usuarios y el cierre del asistente inicial. Hasta la Fase A estaban todas en `functions.sql` |
| — | `seguridad.sql` | RLS en todas las tablas, vistas con `security_invoker`, sin permisos para la Data API y funciones que solo ejecuta su dueño |
| Después | `seed.sql` **o** `seed-produccion.sql` | Datos de desarrollo o datos mínimos de un cliente (ver arriba). Se corre a mano, en el SQL Editor |

Después de la cadena la base tiene **36 tablas y 2 vistas**.

## Instalación de una instancia nueva (producción)

1. **Un proyecto nuevo de Supabase** para el cliente. Su cadena de conexión (la directa, o la del pooler en modo sesión) va en una variable de la terminal, por ejemplo `MIGRAR_CLIENTE_URL`, nunca en el repositorio. La base se instala con `npm run migrar -- --aplicar --url-env MIGRAR_CLIENTE_URL --confirmar "base postgres"`; una base vacía se llama así porque todavía no tiene negocio.
2. **El seed** `seed-produccion.sql`, en el SQL Editor. Antes, en una copia local, el marcador `CAMBIAR_ESTA_CLAVE_ANTES_DE_EJECUTAR` se reemplaza por una contraseña temporal; si no, la política de contraseñas detiene el seed. Trae su `BEGIN` y su `COMMIT`. Se detiene con un mensaje claro si falta la migración 07 o las funciones, y avisa sin cambiar nada si la base ya tiene usuarios.
3. **Qué queda cargado.** El negocio se llama `JCL Sport`, con el logo genérico, zona `America/Tegucigalpa`, 30 días de crédito, la contabilidad sin iniciar, sin CAI y con "unidad" y "par" como unidades de venta. Hay dos usuarios con el rol `admin` de fábrica: `admin` (con el asistente pendiente) y `soporte` (sin él), los dos con la contraseña temporal y el cambio obligatorio. Y nueve categorías.
4. **Seguridad: la contraseña temporal nunca se sube al repositorio.** Las contraseñas de `soporte` y de `admin` se cambian **antes** de dar a conocer la dirección de la instancia.
5. **El proyecto de Vercel**, conectado con las variables de esta base, y su despliegue. `/salud` lo comprueba: si a la base le faltara una migración, responde 500 con el campo `esquema`.
6. **El administrador del cliente** entra, cambia su contraseña y completa el asistente.

Para otro cliente se usa una copia de `seed-produccion.sql` con el nombre de ese negocio y, como siempre, su contraseña temporal solo en la copia local.

## Base de desarrollo nueva

`npm run migrar -- --aplicar --confirmar "base postgres"` y después `seed.sql`. Las cuentas de ejemplo son `admin` / `admin123`, `vendedor` / `vendedor123`, `contador` / `contador123` y `supervisor` / `supervisor123`.

## Base que ya existe y todavía no usa la herramienta (desarrollo, JCL Sport, Las Flores)

Se instalaron a mano hasta la migración 11. Una sola vez, en cada una:

1. **Copia de seguridad** (sección 8 de [`operacion.md`](../docs/operacion.md#8-respaldos)).
2. **`npm run migrar`** muestra el nombre del negocio y todo como pendiente.
3. **`npm run migrar -- --linea-base 11 --confirmar "<nombre>"`** registra 01 a 11 sin ejecutarlas. Antes comprueba que la base tenga las tablas que esas migraciones crean.
4. **`npm run migrar -- --aplicar --confirmar "<nombre>"`** aplica la 12, todas las funciones (por primera vez desde la herramienta) y `seguridad.sql`. Es seguro: las funciones son las mismas que ya tenía la base, salvo la corrección de la Fase A en el vencimiento del CAI, y ya no traen el inicio automático de la contabilidad.

## Base al día con la herramienta

`npm run migrar -- --aplicar --confirmar "<nombre>"` aplica lo que falte, en orden, **antes** de publicar el código ([`operacion.md`](../docs/operacion.md#3-publicar-una-versión)).

## Historia: cómo se aplicaron las migraciones 05 a 11

Las secciones siguientes describen cómo se aplicó cada migración **antes de la herramienta**, a mano en el SQL Editor, con sus verificaciones. Se conservan como registro. Donde dicen que `functions.sql` no se vuelve a correr, la regla de hoy es más simple: las funciones están en `funciones/` y la herramienta las aplica cuando cambian, sin el inicio automático de la contabilidad que tenía `functions.sql`.

## Categorías nuevas de gasto e ingreso: migración 08 (base que ya tiene la 07)

La `08_migracion_fase6.5_categorias.sql` agrega tres cuentas al plan de cuentas (6106 *Servicios públicos*, 6107 *Impuestos municipales, tasas y contribuciones* y 4206 *Comisiones ganadas*) y vuelve a crear `registrar_gasto` y `registrar_ingreso` sin su lista fija: ahora aceptan cualquier categoría que tenga su cuenta activa. Son las mismas definiciones que trae `functions.sql` (una prueba lo comprueba).

1. **Solo la 08, en cada base** (primero desarrollo, después la de cada cliente). Trae `BEGIN` y `COMMIT` y se puede repetir.
2. **`functions.sql` no se vuelve a correr** en una base en uso: no hace falta, y en una base con productos y sin contabilidad iniciada (como la de un cliente que recién carga su inventario) la iniciaría por su cuenta. Se probó.
3. **Después, el `git push`.** El código nuevo ofrece *servicios* e *impuestos* en los gastos (vienen activos) y *comisiones* en los ingresos (se activa en *Configuración → Negocio* o en el asistente).

- **Si el código 6106, 6107 o 4206 ya lo usa otra cuenta**, la migración se detiene con un mensaje que dice cuál, sin dejar nada a medias. No adivina otro número.
- **El código anterior sigue funcionando** con la 08 aplicada (las funciones solo aceptan más que antes): *Instant Rollback* es seguro.
- **Si se hace al revés** (código primero), los gastos de *servicios* e *impuestos* y los ingresos de *comisiones* dan "no es válida" hasta que se ejecute la migración; todo lo demás funciona.

## Método de pago y anulación de facturas: migración 09 (Semana 6, base que ya tiene la 08)

La `09_migracion_semana6.sql` agrega `ventas.metodo_pago`, la constancia de anulación (`anulada`, `anulada_en`, `anulada_por`, `motivo_anulacion`), `detalle_venta.componentes`, `configuracion_negocio.metodos_pago_activos`, sus cuatro `CHECK`, el permiso `facturas.anular` (para `admin` y `supervisor`) y las funciones `cuenta_metodo_pago` y `anular_venta`. También vuelve a crear `crear_venta`, `contabilizar_venta`, `registrar_abono_cliente`, `generar_apertura_contable`, la vista `v_cxc` y `estadisticas_lineas`, para que las anuladas dejen de contar. Las funciones de ventas son las mismas que trae `functions.sql`.

1. **Una copia de seguridad** de la base del cliente (en Supabase, *Database → Backups*, o un `pg_dump`).
2. **Solo la 09, en cada base** (primero desarrollo, después JCL Sport y Las Flores), **antes** del `git push`. Trae `BEGIN` y `COMMIT` y se puede repetir.
3. **`functions.sql` no se vuelve a correr** en una base en uso (la regla de la 08 sigue igual): la 09 ya trae todas las funciones que cambian.
4. **Después, el `git push`.** El código nuevo pregunta «¿Cómo paga?» en el punto de venta y «¿Cómo pagó?» al marcar pagada, y muestra el botón *Anular* en Facturas a administradores y supervisores.

- **El código anterior sigue funcionando con la 09 aplicada.** `crear_venta` conserva su firma vieja: el parámetro nuevo va al final y es opcional, así que el código de la semana 5 sigue cobrando (todo en efectivo, como antes, ahora guardado como `efectivo`). *Instant Rollback* es seguro.
- **Las ventas anteriores no se tocan.** Quedan con `metodo_pago` vacío (no se adivina cómo se pagaron) y sus partidas siguen como estaban. Si se anula un kit vendido antes de la 09, se devuelven sus componentes según la receta actual y la auditoría lo deja marcado (`kit_con_composicion_actual`).
- **Si alguien anula una factura con el código anterior** no puede: la ruta no existe todavía. Nada cambia hasta el `git push`.

**Verificación.**

```sql
SELECT COUNT(*) FROM pg_proc WHERE proname = 'crear_venta';                    -- 1
SELECT cuenta_metodo_pago('efectivo'), cuenta_metodo_pago('tarjeta');          -- caja | bancos
SELECT r.nombre FROM roles_permisos rp JOIN roles r ON r.id = rp.rol_id
  JOIN permisos p ON p.id = rp.permiso_id WHERE p.modulo = 'facturas' AND p.accion = 'anular';  -- admin, supervisor
SELECT SUM(debe) = SUM(haber) AS cuadra FROM partida_lineas;                   -- true
```

Después del `git push`: una venta de prueba con tarjeta debe aparecer en el libro diario cargando **Bancos**, y una en efectivo, **Caja**. Al anularla, el stock vuelve, aparece la contrapartida en el libro diario y en *Configuración → Auditoría* queda «Anuló la factura…».

## Avisos por Telegram: migración 10 (Semana 9, base que ya tiene la 09)

La `10_migracion_semana9_telegram.sql` crea la tabla `telegram_suscriptores`. Une el número de celular de una persona, con el código del país, con su chat del bot. Trae RLS y les quita todo permiso a los roles de la Data API, aunque `seguridad.sql` no se vuelva a correr.

1. **Solo la 10, en la base de cada instancia que vaya a usar los avisos** (primero desarrollo). Solo agrega una tabla, trae `BEGIN` y `COMMIT` y se puede repetir. **`functions.sql` no se vuelve a correr.**
2. **El orden con el `git push` no importa.** Sin las variables `TELEGRAM_*`, el código no toca esta tabla. Lo que sí importa es aplicarla **antes** de configurar esas variables ([`operacion.md`](../docs/operacion.md#12-avisos-por-telegram-y-monitoreo)).

**Verificación.**

```sql
SELECT rowsecurity FROM pg_tables WHERE tablename = 'telegram_suscriptores';                  -- true
SELECT COUNT(*) FROM pg_tables WHERE schemaname = 'public';                                   -- 27
SELECT has_table_privilege('anon', 'telegram_suscriptores', 'SELECT');                        -- false (solo en Supabase)
```

## Alertas de ventas a los administradores: migración 11 (Semana 9, base que ya tiene la 10)

La `11_migracion_semana9_duenos.sql` agrega cuatro columnas a `usuarios`, todas pueden quedar vacías:

- `telegram_chat_id`, único: el chat donde un administrador recibe las alertas de ventas;
- `telegram_vinculado_en`: desde cuándo;
- `telegram_codigo_hash` y `telegram_codigo_expira`: la huella del código de un solo uso que vincula el chat (15 minutos). El código mismo nunca se guarda.

`usuarios` ya tiene RLS desde la semana 8, así que las columnas nuevas quedan cubiertas.

1. **Solo la 11, después de la 10, en la base de cada instancia que use los avisos por Telegram.** Trae `BEGIN` y `COMMIT` y se puede repetir. **`functions.sql` no se vuelve a correr.**
2. **El orden con el `git push` no importa.** Sin las variables `TELEGRAM_*`, el código no toca estas columnas. Lo que importa es aplicarla **antes** de configurar las variables ([`operacion.md`](../docs/operacion.md#12-avisos-por-telegram-y-monitoreo)).

**Verificación.**

```sql
SELECT column_name FROM information_schema.columns
 WHERE table_name = 'usuarios' AND column_name LIKE 'telegram%' ORDER BY 1;   -- las cuatro columnas
SELECT COUNT(*) FROM pg_tables WHERE schemaname = 'public';                    -- 27 (no agrega tablas)
```

## Puesta en producción de la Fase 6.5 (base que ya está en la Fase 6)

La `07_migracion_fase6.5.sql` **solo agrega**: 14 columnas a `configuracion_negocio` y 1 a `usuarios`, todas con valor por defecto, 4 restricciones `CHECK` y la función `completar_onboarding`. No crea tablas, no cambia datos y no toca ninguna función existente. Los valores por defecto reproducen lo que el sistema ya hacía (paleta Azul Deportivo, lempiras, día/mes/año, 15 %) y ningún usuario queda con el asistente pendiente, así que la base de desarrollo no cambia de aspecto ni de comportamiento.

1. **La migración, en cada base** (primero desarrollo, después la de cada cliente). Ya trae `BEGIN` y `COMMIT`.
2. **`db/functions.sql` se reemplaza** por el de esta entrega y se agregan `db/migrations/05`, `06` y `07`. En una base que ya está en la Fase 7 **no hace falta volver a correr `functions.sql`**: es el mismo que ya se ejecutó; el cambio es para que el repositorio pueda instalar una base desde cero.
3. **El `git push`.** Si los dos proyectos de Vercel siguen la misma rama, la migración tiene que estar ya en las dos bases.
4. **Verificación.** `/salud` responde `ok`. Como administrador, todo se ve igual que antes y *Configuración → Negocio* muestra las tarjetas nuevas (*Colores del negocio*, *Moneda, fechas e impuesto* y *Catálogo del negocio*).

- **Si se hace al revés** (código primero), se probó: la pantalla de acceso abre y el inicio de sesión funciona, pero el panel y el resto de las pantallas dan error 500 (`column "moneda" does not exist`) hasta que se ejecute la migración. Ejecutarla lo resuelve sin tocar nada más.
- **Si la migración falla**, no queda nada a medias. Se corrige la causa y se vuelve a ejecutar.
- **Instant Rollback** en Vercel es seguro: el código anterior ignora las columnas nuevas.

## Puesta en producción de la Fase 6 (base que ya está en la Fase 7)

La `06_migracion_fase6.sql` **solo agrega**: un índice (`idx_ventas_usuario`) y 10 funciones de lectura. No crea tablas, no cambia columnas, no toca datos y no modifica ninguna función existente. Por eso sigue la regla general de arriba: **primero el SQL y después el código** (al revés que la 05).

1. **La migración.** En Supabase, *SQL Editor*, se pega `db/migrations/06_migracion_fase6.sql` y se ejecuta. Ya trae `BEGIN` y `COMMIT`, así que se aplica completa o no se aplica. El código que está en producción hoy no la nota.
2. **El `git push`.** Vercel construye y publica el código nuevo, que ya encuentra las funciones.
3. **Verificación.** `/salud` responde `ok`. Como administrador, el inicio muestra el panel nuevo, *Estadísticas* abre con datos y *Exportar PDF* descarga el reporte. El vendedor sigue entrando directo al punto de venta.

- **Si la migración falla**, no queda nada a medias (se probó con un error forzado antes del `COMMIT`). Se corrige la causa y se vuelve a ejecutar: el código anterior sigue funcionando.
- **Si el despliegue del código falla**, *Instant Rollback* en Vercel es seguro, porque la migración es aditiva.
- **Si se hizo al revés** (código primero), el inicio del administrador y del supervisor y los datos de *Estadísticas* dan error hasta que se ejecute la migración (la pantalla abre, pero muestra un mensaje de error). El vendedor, el contador y las demás pantallas no se afectan. No se pierde nada: basta ejecutarla.

## Puesta en producción de la Fase 7 (base que ya está en la Fase 4)

La migración 05 **no borra a ningún usuario**: cada uno conserva su id, nombre, usuario y estado, pasa del rol de texto al `rol_id` equivalente y su contraseña se convierte a bcrypt (la contraseña de siempre sigue funcionando). Se ensayó sobre una base de la Fase 4 con ventas y contabilidad.

**Son dos scripts y el orden es siempre el mismo: primero la migración y después las funciones.** `migrations/05_migracion_fase7.sql` crea `pgcrypto`, las tablas de roles y permisos y cambia `usuarios`. `functions.sql` usa todo eso, así que corrido antes da error (en un ensayo falló porque todavía no existía `pgcrypto`). Si pasa, no se pierde nada: se corre la 05 y se vuelve a correr `functions.sql`, que se puede repetir. De `functions.sql` solo cambia una línea (el título) y se agregan 15 funciones nuevas, las 24 anteriores quedan igual.

**Hay un punto sin retorno y por eso el orden con el código importa.** Al correr el SQL, el código anterior deja de poder iniciar sesión (las contraseñas ya son hashes y desaparece `usuarios.rol`). Y el código nuevo no funciona sin las tablas nuevas. Por eso la regla es: **primero el código, al final el SQL**.

1. **Copia de seguridad.** Una copia de la base antes de tocar nada (Supabase: *Database → Backups*, o `pg_dump`).
2. **El `git push`.** Vercel empieza a construir. Mientras tanto la versión anterior sigue sirviendo y el SQL **no** se ha corrido. Si la construcción falla, no se rompió nada.
3. **El SQL, preparado sin ejecutar.** En Supabase, *SQL Editor*, dos pestañas: en la primera, `db/migrations/05_migracion_fase7.sql`, y en la segunda, `db/functions.sql`. Cada una lleva `BEGIN;` como primera línea y `COMMIT;` como última, así cada script se aplica completo o no se aplica. Los archivos no se modifican.
4. **El despliegue en Vercel, marcado como "Ready".** Desde ese momento el código nuevo está en vivo y sin las tablas nuevas la aplicación da error.
5. **La primera pestaña (la migración) y, apenas termina, la segunda (`functions.sql`).** Supabase pide confirmación porque el script modifica datos.
6. **Verificación** (abajo).

**Si algo falla.**

- Si la migración 05 da error, no queda nada a medias. `functions.sql` no se corre, y en Vercel (*Deployments*) *Instant Rollback* sobre el despliegue anterior deja la aplicación funcionando tal como estaba.
- Si la 05 salió bien y `functions.sql` falla, no hace falta ningún rollback. Se corrige la causa y se vuelve a correr `functions.sql`.
- **Después de que los dos salieron bien, ya no se vuelve atrás con un rollback de Vercel** (el código viejo no entiende la base nueva): se corrige hacia adelante o se restaura la copia de seguridad.

**Qué esperar.** Hay unos segundos entre los pasos 4 y 5 en que la aplicación da error; por eso se hace a una hora tranquila y con aviso. Todas las personas tienen que **iniciar sesión otra vez** (es normal), con la misma contraseña de siempre.

**Verificación.**

- `https://<instancia>.vercel.app/salud` responde `ok`.
- `admin` entra con su contraseña de siempre, y *Configuración → Usuarios* muestra a todas las personas de antes, cada una con su rol.
- `vendedor` recibe 403 al escribir `/finanzas` en la barra de direcciones.
- Una venta de prueba se registra y su factura se descarga.
- *Configuración → Auditoría* muestra los inicios de sesión y el acceso denegado.
- La migración **no crea usuarios**. Las cuentas `contador` y `supervisor` de demostración se crean en *Configuración → Usuarios*, sin marcar "Pedir que la cambie en su primer inicio de sesión".

## Cómo se verificó

**Migración 11 (Semana 9).** La cadena `01 → 11 → functions.sql → seguridad.sql` se instaló desde cero en PostgreSQL 15.20 local: las cuatro columnas, el índice único del chat y el del código. La 11 se repitió sin errores. Las pruebas de integración (`tests/integration/duenos.test.js`) recorren la vinculación, las alertas y las bajas sobre esas columnas.

**Migración 10 (Semana 9).** La cadena `01 → 10 → functions.sql → seguridad.sql` se instaló desde cero en PostgreSQL 15.20 local: quedaron 27 tablas, la nueva con RLS. La 10 se repitió sin errores. Una prueba de integración la aplica **sola** sobre la base (sin repetir `seguridad.sql`), le da todos los permisos a un rol `anon` como hace Supabase, la repite y comprueba que `anon` ya no puede leer, insertar, cambiar ni borrar (`tests/integration/telegram.test.js`).

**Migración 09 (Semana 6).** La cadena `01 → 09 → functions.sql` se instaló desde cero con `seed.sql` y con los tres seeds de producción (con una contraseña temporal solo en una copia local), y el administrador entra al cambio de contraseña. Se simuló la actualización de un cliente: base con 01 a 08, el `functions.sql` anterior y ventas hechas con el código anterior (contado, kit y crédito); luego la 09 con el código anterior todavía en línea (siguió vendiendo), la 09 otra vez y el código nuevo: las ventas viejas quedaron sin método, la venta nueva con tarjeta cargó Bancos, el kit viejo se anuló con la receta actual, la venta al crédito vieja se cobró por transferencia y la balanza cuadró. La regresión diferencial (546 respuestas del código anterior contra el nuevo) solo cambió lo esperado: campos nuevos en las respuestas, la forma de pago en el PDF, el permiso nuevo en la matriz y las pantallas rediseñadas; ventas, detalle, stock, partidas, abonos y saldos quedaron idénticos.

**Migración 08.** La cadena `01 → 08 → functions.sql → seed-produccion.sql` se instaló desde cero y se recorrió por HTTP: un gasto de servicios pagado, uno de impuestos por pagar y un ingreso de comisiones, con sus partidas, el libro diario, la balanza y el estado de resultados en PDF, y sus tres anulaciones con la contrapartida exacta. La 08 se repitió dos veces sin cambios, se aplicó sola sobre una base en uso con datos, se probó el choque de códigos y se comprobó que en una base con productos y sin contabilidad no la inicia.

**Fase 6.5.** La cadena completa `01 → 07 → functions.sql → seed-produccion.sql` se ejecutó sobre una base vacía y se recorrió entera por HTTP (97 comprobaciones) y en un navegador real (29): primer acceso con la contraseña temporal, cambio obligatorio, asistente completo, bloqueo de las 13 pantallas mientras está pendiente, panel vacío pero funcional y la paleta aplicada en pantallas y PDF. La migración 07 y `functions.sql` se repitieron sobre la misma base sin errores, el seed de producción se repitió sin cambiar ni un hash, y sobre una base de desarrollo no hizo nada. La cadena con `seed.sql` dejó la base de desarrollo con sus datos y sin nadie con el asistente pendiente.

**Fases anteriores.** La cadena `01 → 05 + functions.sql` se comparó contra el esquema completo vigente: columnas, restricciones, índices, funciones, triggers y vistas son idénticos. Con `seed.sql` cargado, la base cumple que cada partida cuadra, que Activo = Pasivo + Patrimonio + Resultado y que cuentas por cobrar y por pagar coinciden con el detalle de documentos pendientes.

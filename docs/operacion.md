# Operación de Andeliza ERP

Manual para quien mantiene las instancias en producción: cómo se publica una versión, qué se configura en cada instancia, cómo se comprueba que quedó bien, qué hacer cuando algo falla y qué revisar cada cierto tiempo. La instalación desde cero está en el [README](../README.md#instalación) y las migraciones de la base, en [`db/README.md`](../db/README.md).

| Para | Ver |
|---|---|
| Instalar una instancia nueva | [README](../README.md#instalar-la-instancia-de-un-cliente-nuevo) y [`db/README.md`](../db/README.md#instalación-de-una-instancia-nueva-producción) |
| Actualizar una base con una migración | [`db/README.md`](../db/README.md) |
| Seguridad (cabeceras, Data API, auditoría) | [`docs/seguridad.md`](seguridad.md) |
| Pruebas y pipeline | [`docs/pruebas.md`](pruebas.md) |
| El administrador olvidó su contraseña y es el único | [Recuperación de emergencia](referencia-tecnica.md#recuperación-de-emergencia-del-administrador) |

## 1. Las instancias

Cada negocio tiene su propia instancia: un proyecto de Vercel y un proyecto de Supabase, con **el mismo código** del mismo repositorio ([ADR 002](decisiones/002-una-instancia-por-cliente.md)).

| Instancia | Proyecto de Vercel | Para qué |
|---|---|---|
| Desarrollo | `andeliza-erp.vercel.app` | Programar y probar. Es la única donde se cobran ventas de prueba |
| JCL Sport | `andeliza-jcl-sport.vercel.app` | Producción (comprobante interno) |
| Las Flores | Su propio proyecto | Producción (factura con CAI del SAR) |

**Rotación de bases: el plan free de Supabase permite 2 proyectos activos, y hay 3.** Por diseño, una base queda pausada:
- cuando se trabaja en desarrollo, se pausa JCL Sport o Las Flores;
- cuando se trabaja en producción, se pausa desarrollo.

**Una base pausada no está rota.**
- Su `/salud` responde `500 "sin conexión"`.
- Si es JCL Sport o Las Flores, el workflow *Salud de producción* falla, y la alerta de Telegram también sale.
- **Las bases inactivas generan alertas de salud esperadas.** Una caída real es la de una base activa que no responde; por ejemplo, una que se acaba de activar y sigue sin conexión.
- Una base solo se puede migrar o verificar mientras está activa.

**En producción no se hacen ventas de prueba.** En Las Flores, una venta de prueba consume un número del rango CAI autorizado por el SAR, que no se puede devolver; en cualquier instancia deja un asiento contable que después hay que anular. Lo que exige cobrar, anular o subir archivos se prueba en desarrollo.

## 2. Variables de entorno

Se configuran en Vercel, en *Settings → Environment Variables* de cada proyecto, y nunca se suben al repositorio. Vercel define `NODE_ENV=production` por su cuenta.

| Variable | ¿Obligatoria? | Qué es |
|---|---|---|
| `DATABASE_URL` | Sí | Cadena del *Transaction pooler* de Supabase (puerto 6543) de **esta** instancia. La herramienta de migraciones no la usa tal cual: con `--sesion` se conecta al mismo host por el puerto 5432 (sección 3) |
| `SESSION_SECRET` | Sí | Texto largo y aleatorio, distinto en cada instancia. Firma la cookie de sesión. Sin él, la aplicación no arranca en producción |
| `SUPABASE_URL` | Sí | URL del proyecto de Supabase, para las imágenes |
| `SUPABASE_KEY` | Sí | Llave secreta (`service_role`). Solo en el servidor |
| `SUPABASE_BUCKET` | No | Bucket de imágenes. Por defecto `productos` |
| `URL_PUBLICA` | No (semana 9) | Dirección pública de la instancia, sin barra final, por ejemplo `https://andeliza-jcl-sport.vercel.app`. Se usa en las vistas previas al compartir un enlace (Open Graph). Sin ella se arma con la dirección de cada petición, que en Vercel ya es la correcta |
| `TIPO_CAMBIO_URL` | No (semana 9) | Proveedor del tipo de cambio. Por defecto `https://open.er-api.com/v6/latest/USD`. Otro proveedor tiene que responder con el mismo formato (`result`, `rates`, `time_last_update_unix`) |
| `TIPO_CAMBIO_DESACTIVADO` | No (semana 9) | `1` apaga la consulta del tipo de cambio. El panel de inicio deja de mostrar la tarjeta y nada más cambia |
| `TELEGRAM_BOT_TOKEN` | No (semana 9) | Token del bot de **esta** instancia (BotFather). Sin él, los avisos por Telegram no existen: ni el paso «¿Avisar al cliente por Telegram?» del cobro en el POS, ni `/suscripcion`, ni el webhook. Sección 12 |
| `TELEGRAM_BOT_USUARIO` | No (semana 9) | Usuario del bot sin `@`, por ejemplo `AlertasAndelizaERP_bot`. Arma el enlace y el QR de `/suscripcion` |
| `TELEGRAM_WEBHOOK_SECRET` | No (semana 9) | Texto aleatorio (letras, números, `_` y `-`). Telegram lo manda en cada llamada al webhook; sin él, el webhook responde 404 |
| `TELEGRAM_CHAT_ID_ALERTAS` | No (semana 9) | Chat del administrador que recibe las alertas de base caída. Sección 12 |
| `CRON_SECRET` | No (semana 9) | Texto largo y aleatorio que protege `/api/cron/salud`. Sin él, esa ruta responde 404. El mismo valor va en el secret `CRON_SECRET` de GitHub, para el workflow de salud (sección 12) |
| `CODIGO_PAIS_TELEFONO` | No (semana 9) | Código del país para los celulares de 8 dígitos. Por defecto `504` (Honduras) |

**Cambiar `SESSION_SECRET` cierra todas las sesiones** de esa instancia: todas las personas vuelven a iniciar sesión. Se hace si el secreto pudo filtrarse.

## 3. Publicar una versión

### Orden de un despliegue

**Regla: primero la base, después el código.** Los tres proyectos de Vercel siguen `main`: cuando se fusiona, cada uno publica el código nuevo. Si la base todavía no tiene la migración que ese código necesita, algo falla. Por eso:

1. **Pull Request hacia `main`.** El pipeline ([`ci.yml`](../.github/workflows/ci.yml)) corre dos trabajos:
   - **las pruebas,** con Node 20 y 24 sobre un PostgreSQL 15 desechable;
   - **la compatibilidad con el código publicado,** que corre las pruebas de la última etiqueta contra la base que deja la rama.

   Un PR en rojo no se fusiona.
2. **Si la versión trae migraciones**, se aplican con la herramienta en cada base **antes** de fusionar: primero desarrollo y después cada cliente.
   - Antes, una copia de seguridad (sección 8).
   - Después, `npm run migrar -- --aplicar --sesion --url-env <variable de esa base> --confirmar "<nombre del negocio>"`. La URL va en una variable de la terminal, nunca en el repositorio.
   - Entre este paso y el siguiente la base va **adelantada**: es normal, y el código publicado sigue funcionando porque las migraciones son aditivas (`npm run test:compat` lo comprobó en el PR).
3. **Fusionar.** Vercel publica cada proyecto que sigue la rama.
4. **Verificar** cada instancia con la sección 4. `/salud` responde 500 con el campo `esquema` si a la base le falta una migración que el código necesita, y el monitoreo (sección 12) lo marca en rojo.

**Deuda anotada: el despliegue de migraciones es manual.**
- **Cómo se salda:** un flujo de GitHub Actions lanzado a mano, con aprobación por instancia. Para eso, las cadenas de conexión de producción tendrían que estar como secretos de GitHub, y esa decisión es del autor ([ADR 006](decisiones/006-herramienta-de-migraciones.md)).
- **Mientras tanto:** este orden, y el monitoreo, que avisa si se olvida.

**La herramienta no se corre al arrancar la aplicación.** En Vercel cada arranque en frío es un «inicio» y pueden arrancar varios a la vez; además, `DATABASE_URL` es el pooler en modo transacción, donde el candado no funciona.

**Caída planificada: ninguna.**
- Las migraciones son aditivas. Las funciones se reemplazan sin bloquear tablas: las llamadas en curso terminan con la versión anterior.
- `seguridad.sql` solo toca lo que falta (tablas sin RLS, vistas sin `security_invoker`), así que repetirlo no toma bloqueos exclusivos.
- La herramienta fija un `lock_timeout` de 3 s: si una tabla está ocupada, aborta ese archivo limpio en vez de dejar a la aplicación en cola. Se vuelve a correr cuando la tabla se libere.
- Aun así, las migraciones se programan fuera del horario de atención; toman unos segundos por base.

### Si una migración falla

**Cada archivo es una transacción, junto con su registro.** Si una migración falla a la mitad:

- **De ese archivo no queda nada:** ni sus tablas, ni sus datos, ni su fila en `migraciones_aplicadas`. Lo comprueba `tests/integration/migraciones.test.js`.
- **Los archivos anteriores de la misma corrida sí quedan aplicados,** porque cada uno hizo su `COMMIT`, y la corrida se detiene. La base queda en un estado válido: el de la última migración que terminó. Como son aditivas, el código publicado sigue funcionando.
- **El mensaje dice qué archivo falló y por qué.** `npm run migrar` muestra qué quedó aplicado y qué sigue pendiente.

**Cómo se resuelve:**

1. **El código no se fusiona.** Sin la migración, el código nuevo fallaría.
2. **Se corrige hacia adelante:**
   - Si el archivo que falló **nunca se aplicó** en ninguna base, se puede corregir ese mismo archivo.
   - Si ya se aplicó en otra base (por ejemplo, en desarrollo sí y en un cliente no), no se edita: la herramienta lo rechazaría por checksum. Se escribe una migración nueva que haga lo que falta.
3. **`--aplicar` se vuelve a correr** y retoma desde la que falló.
4. **Si falló por `lock_timeout`** (una tabla ocupada), no hay nada que corregir: se vuelve a correr en un momento más tranquilo.

**No hay migraciones «hacia atrás».** En una base con ventas y partidas, deshacer una migración puede perder datos. Si una migración aplicada resultó equivocada, se corrige con otra. Si el daño es de datos, se restaura la copia de seguridad del paso 2 (sección 8), sabiendo que se pierde lo registrado después.

**Una migración heredada (01 a 11) que falla en una base nueva** se comporta igual: trae su propio `BEGIN`/`COMMIT`, así que su `ROLLBACK` la deja sin nada, y la herramienta registra el archivo solo si terminó bien.

### Volver atrás el código

En Vercel, *Deployments*, el despliegue anterior y *Instant Rollback*. Como las migraciones son aditivas, el código anterior funciona con la base ya migrada; lo comprueba `npm run test:compat`. Lo que no se deshace así son los datos: una venta o un asiento se corrigen con su anulación, nunca borrándolos.

## 4. Verificar una instancia

Después de cada despliegue se verifica cada instancia; `<instancia>` es su dirección. Todas estas comprobaciones son de solo lectura, así que se pueden hacer en producción.

```bash
I=https://<instancia>.vercel.app

# La base responde y el PDF se genera
curl -s $I/salud                 # {"ok":true,"base_de_datos":"conectada"}
curl -s "$I/salud?pdf=1"         # además "pdf":"ok (… bytes)"
# Fase A: si a la base le falta una migración que el código necesita, 500 con
# {"ok":false,"base_de_datos":"conectada","esquema":"desfasado: faltan migraciones"}

# Desde la terminal, solo lectura (sección 3): qué tiene aplicado esa base
npm run migrar -- --sesion --url-env <variable de esa base>

# Cabeceras de seguridad (semana 8)
curl -sI $I/login | grep -iE "x-content-type|x-frame|content-security|referrer|permissions|strict-transport"

# Aplicación instalable (semana 9): el manifiesto lleva el nombre y el color de ESTE negocio
curl -s $I/manifest.json | grep -E '"name"|"theme_color"'
curl -sI $I/sw.js | grep -i content-type          # application/javascript
curl -s -o /dev/null -w "%{http_code}\n" $I/offline   # 200

# Buscadores y errores (semana 9)
curl -s $I/robots.txt                                                     # Allow /login y /privacidad, Disallow /
curl -s $I/login | grep -oE '<meta (name|property)="(description|og:image)"[^>]*>'
curl -s -H "Accept: application/json" $I/no-existe                        # {"error":"No se encontró lo que buscas."}

# Monitoreo y avisos (semana 9), solo si la instancia los tiene configurados (sección 12)
curl -s -H "Authorization: Bearer <CRON_SECRET>" $I/api/cron/salud         # {"ok":true}
curl -s -o /dev/null -w "%{http_code}\n" $I/suscripcion                    # 200 con el bot; 404 sin él
```

**En el navegador** se comprueban el inicio de sesión, el panel de inicio (con la tarjeta del dólar de referencia), Estadísticas y la descarga de un CSV. En **desarrollo**, además, el cobro de una venta, su PDF y la subida de un logo. En Chrome, el ícono de instalar aparece en la barra de direcciones.

## 5. Aplicación instalable y caché del dispositivo

Desde la semana 9, cada página registra un Service Worker ([`public/sw.js`](../public/sw.js)). Con él la aplicación se puede instalar en la computadora o el celular y, sin internet, muestra una pantalla propia en vez del error del navegador.

**Instalarla.** El navegador depende del sistema del teléfono:

| Equipo | Navegador | Cómo |
|---|---|---|
| **Android** | **Chrome**, de preferencia, o el navegador del fabricante, como Samsung Internet | El aviso de instalar o el menú del navegador → *Instalar aplicación* |
| **iPhone y iPad (iOS)** | **Safari, obligatorio** | *Compartir → Agregar a inicio* |
| Computadora | Chrome o Edge | El ícono de instalar de la barra de direcciones |

- **En iOS no se usa Chrome ni otro navegador para instalar.** Es Safari el que deja la aplicación a pantalla completa, y es con el que está probada. Desde otro navegador la opción puede no aparecer, o la aplicación abre como una página más.
- **Probada en un iPhone real** el 10 de diciembre de 2026, con JCL Sport, instalada desde Safari. Abre a pantalla completa, sin la barra de Safari, y el acceso y el punto de venta se ven completos ([acceso](evidencias/semana-9/pwa-iphone-login.png), [punto de venta](evidencias/semana-9/pwa-iphone-pos.png)).
- **En iPhone, la aplicación instalada no comparte la sesión ni el almacenamiento con Safari.** La primera vez pide iniciar sesión. Un carrito guardado en Safari, con su clave de cobro, no aparece en la aplicación, ni al revés. Un cobro cortado se reintenta donde se empezó.

**Qué guarda en el dispositivo:** solo lo público.

- Estilos, JavaScript, íconos e imágenes de `public/`.
- La pantalla `/offline` y la política de privacidad.

**Qué nunca guarda:** ninguna página ni dato con sesión. Las rutas de los módulos (`/pos`, `/finanzas`, `/facturas`, `/api`…) van siempre al servidor. Ninguna respuesta marcada `no-store` o `private` llega a la caché, y eso incluye toda página con sesión, los PDF y los CSV. El detalle está en [`docs/seguridad.md`](seguridad.md#semana-9-lo-nuevo-revisado-con-la-misma-lista).

**Cómo llegan las versiones nuevas.**

- **CSS y JavaScript:** sin hacer nada. Las vistas los piden con la huella de su contenido (`asset('/js/pos.js')` → `/js/pos.js?v=3f2a9c1e04`). Si el archivo cambió, la dirección es otra y el navegador la baja de nuevo.
- **Las reglas del propio Service Worker:** el navegador revisa `/sw.js` al navegar. Si se cambia lo que guarda, se sube `VERSION` en `sw.js`. Al activarse, la versión nueva borra las cachés de la anterior.

**Si alguien dice que ve algo viejo o raro:**

1. Recargar sin caché: `Ctrl + Shift + R` (o `Cmd + Shift + R`).
2. Si sigue: Chrome → candado de la barra de direcciones → *Configuración del sitio* → *Borrar datos*. No borra nada del negocio, porque todo vive en el servidor. Solo cierra la sesión en ese navegador.
3. Para mirar qué hay guardado: herramientas de desarrollo → *Application* → *Service Workers* y *Cache Storage*.

**Desinstalar la aplicación:** como cualquier aplicación del equipo, o en Chrome desde el menú de la aplicación instalada → *Desinstalar*. En iPhone, se mantiene presionado su ícono en la pantalla de inicio y se elimina.

**Apagar el Service Worker en una emergencia.** Si una versión del Service Worker diera problemas en todos los equipos, se publica en su lugar este `public/sw.js`, que borra sus cachés y se da de baja solo. Además, se quita el registro de `views/partials/head.ejs`.

```js
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (evento) => evento.waitUntil((async () => {
  for (const nombre of await caches.keys()) await caches.delete(nombre);
  await self.registration.unregister();
  for (const cliente of await self.clients.matchAll()) cliente.navigate(cliente.url);
})()));
```

**Sin internet en el negocio.** El punto de venta no puede cobrar sin conexión (el modo sin conexión está fuera del alcance, ver [`docs/vision.md`](vision.md)). La pantalla *Sin conexión* se recarga sola cuando vuelve la red.

**Un cobro que se cortó no se duplica, aunque se recargue la página.** Cada cobro lleva una clave, y el navegador la guarda junto con el carrito *antes* de enviarlo. Si la red se cae a medio cobro, la venta pudo haber llegado al servidor sin que la caja se enterara. Al volver la red, la persona toca **Cobrar** otra vez, desde la misma pantalla o después de recargar o de pasar por *Sin conexión*. El reintento lleva la misma clave, y el servidor devuelve la venta que ya existe en lugar de crear otra. Si en ese tiempo el stock bajó (por esa misma venta) y el carrito se ajustó solo, la clave también se conserva.

La clave cambia en dos casos:

- **Cuando la persona cambia los productos o las cantidades** (agrega, quita o cambia cuántos). Un carrito distinto ya es otro cobro.
- **Cuando el cobro termina bien.**

Cambiar el **método de pago**, el **cliente**, **contado o crédito** o la **fecha de vencimiento** no cambia la clave: sigue siendo el mismo cobro. Abrir, cerrar o recorrer el asistente de cobro (semana 10) tampoco la cambia.

- **Si el primer intento sí había llegado**, el reintento muestra la venta tal como quedó registrada la primera vez, con el aviso «Este cobro ya se había registrado antes de que se cortara la conexión». No se cobra dos veces. Si en esa venta el método o el cliente no son los correctos, se anula en *Facturas* (administrador o supervisor) y se vuelve a cobrar.
- **Si no había llegado**, la venta se registra con los datos nuevos.

Por eso, después de un aviso de conexión, la regla para la caja es **volver a tocar Cobrar sin cambiar los productos ni las cantidades**. Si hay que cambiarlos, conviene revisar antes en *Facturas* si la venta anterior quedó registrada. El carrito guardado (y con él la clave) dura 12 horas por usuario en ese navegador.

Lo comprueban dos archivos de pruebas:

- [`tests/e2e/cobro-sin-duplicados.spec.js`](../tests/e2e/cobro-sin-duplicados.spec.js), en el navegador;
- [`tests/integration/cobro-idempotente.test.js`](../tests/integration/cobro-idempotente.test.js), en el servidor, también con dos cobros a la vez.

## 6. Exportación CSV de ventas

En *Estadísticas*, **Exportar CSV** descarga una fila por venta con fecha, hora, número, tipo, estado, método de pago, cliente, vendedor, unidades, subtotal, impuesto, total, costo y margen. Lo pueden usar el administrador y el supervisor (`estadisticas.ver`).

- **Período.** El que se ve en pantalla o, en el selector *Período del CSV*, un **año fiscal** completo. En Honduras el período fiscal ordinario es el año calendario: del 1 de enero al 31 de diciembre, o hasta hoy si es el año en curso. En los dos casos se aplican el vendedor y la categoría elegidos.
- **Cuadra con la pantalla.** Sale de la misma función que los indicadores: la suma de la columna Total es «Ventas totales». Las facturas anuladas no salen.
- **Peso máximo.** Vercel no deja responder más de 4.5 MB. Si el archivo de un período pasa de 4 000 000 bytes, que son del orden de 30 000 ventas, la persona ve: *«El período seleccionado es muy grande. Por favor, exporta por año fiscal o reduce el rango de fechas.»* Esto pasa sobre todo con «Todo». La solución es exportar año por año.
- **Abrirlo en Excel.** El archivo va en UTF-8 con BOM, así que las tildes se leen bien, y con comas como separador. Si en un equipo todo cae en una sola columna (configuraciones regionales que usan punto y coma), se abre con *Datos → Desde texto/CSV* y se elige la coma.
- **Seguridad.** Un texto que empieza con `=`, `+`, `-` o `@`, como el nombre de un cliente, se exporta con un apóstrofo delante: Excel lo muestra como texto y no lo ejecuta como fórmula. Cada exportación queda en la auditoría (`exportar_estadisticas_csv`) con quién, cuántas ventas y qué período.

## 7. Tipo de cambio de referencia

El panel de inicio muestra el dólar de referencia en la moneda del negocio (lempira, quetzal, colón o córdoba; con el dólar como moneda no aplica). Lo consulta el servidor en [`services/externoService.js`](../services/externoService.js).

- **Proveedor:** ExchangeRate-API, acceso abierto. Actualiza una vez al día y sus términos piden mostrar la atribución, que ya aparece en la tarjeta. **No es la tasa oficial del Banco Central**, y la tarjeta lo dice.
- **Frecuencia.** Una consulta sirve 6 horas a todas las visitas de esa instancia del servidor. Vercel puede tener varias instancias de la función, y cada una consulta una vez.
- **Si el proveedor falla o tarda.** Se espera como máximo 3 segundos, en paralelo con el resto del panel. El panel sale igual, sin la tarjeta o con el último dato bueno y su fecha. Se reintenta a los 10 minutos.
- **La consulta no lleva datos.** Es un `GET` a una dirección fija, sin nada del negocio ni de las personas.
- **Apagarlo:** `TIPO_CAMBIO_DESACTIVADO=1` y volver a desplegar. **Cambiar de proveedor:** `TIPO_CAMBIO_URL` (sección 2).

## 8. Respaldos

**Lo que guarda Supabase.** En *Database → Backups* de cada proyecto se ve qué copias automáticas guarda su plan. El plan gratuito no tiene *Point in Time Recovery* ni *Restore to a new project*. Por eso, la copia que se puede restaurar por cuenta propia es la lógica, con `pg_dump`.

**Cuándo.** Antes de cada migración o de correr `seguridad.sql`, una copia de esa base. Y una prueba de restauración cada trimestre (sección 11).

**Con qué.** PostgreSQL de la **misma versión mayor que Supabase o una más nueva**. Hoy Supabase corre la 17. Sirven los binarios portables de EnterpriseDB, sin instalar nada, como en las pruebas ([`pruebas.md`](pruebas.md#6-cómo-correrlas-en-local)).

**Respaldar y restaurar.** Son los comandos de la prueba del 10 de diciembre de 2026:

```bash
# 1. Respaldo. pg_dump solo lee: trabaja dentro de una transacción de solo lectura.
#    Session pooler: el mismo host de DATABASE_URL, con el puerto 5432.
#    Con el Transaction pooler (6543) no funciona.
PGPASSWORD='<clave de la base en Supabase>' PGSSLMODE=require \
pg_dump --host=<host del Session pooler> --port=5432 --username=postgres.<referencia del proyecto> \
        --dbname=postgres --format=custom --file=respaldo-prueba.dump

# 2. Una base vacía en el PostgreSQL local, que solo escucha en localhost
createdb -h localhost -U postgres andeliza_restore_test

# 3. Restaurar. --no-owner y --no-privileges: los roles de Supabase no existen fuera de Supabase.
pg_restore -h localhost -U postgres --no-owner --no-privileges \
           --dbname=andeliza_restore_test respaldo-prueba.dump
```

**Lo que se espera de `pg_restore`.** Termina con «errores ignorados durante la recuperación: 3». Los tres son de `supabase_vault`, una extensión que solo existe en Supabase:

- crear la extensión;
- su comentario;
- los datos de `vault.secrets`.

Andeliza no usa Vault, y en JCL Sport esa tabla está vacía. **Cualquier otro error sí se revisa.**

**Comprobarlo.** En la base restaurada:

```sql
SELECT count(*) FROM pg_tables WHERE schemaname = 'public';   -- 26
SELECT nombre FROM configuracion_negocio;                     -- el negocio que se respaldó
SELECT count(*) FROM (SELECT partida_id FROM partida_lineas
  GROUP BY partida_id HAVING SUM(debe) <> SUM(haber)) x;      -- 0: la balanza cuadra
```

En la prueba, cada tabla se comparó, fila por fila, con el contenido del propio respaldo y no con la base en vivo. Producción sigue vendiendo mientras tanto, así que un conteo posterior podría no coincidir sin que la restauración tenga nada mal.

**Prueba del 10 de diciembre de 2026: exitosa.**

- **Origen:** JCL Sport en producción (Supabase, PostgreSQL 17.11). La base de desarrollo está pausada: el plan gratuito permite dos proyectos activos, y los ocupan los dos clientes. `pg_dump` fue la única conexión a producción.
- **Destino:** PostgreSQL 17.12 portable en `localhost`, con la firma de los ejecutables verificada.
- **Resultado:**
  - las 26 tablas de la aplicación quedaron idénticas fila por fila, con la misma cantidad de filas y la misma huella SHA-256 de su contenido, igual que las de `auth`, `storage` y `realtime`;
  - las secuencias quedaron con su valor;
  - están las 59 funciones, los 6 disparadores, los 48 índices, las 75 llaves y RLS en las 26 tablas;
  - la balanza cuadra.
- **Tiempo y peso:** el respaldo pesó 0,6 MB y tardó 21 segundos.
- **Al terminar** se borraron el respaldo, la base local y el servidor portable.
- **Detalle:** [`restauracion-respaldo.txt`](evidencias/semana-9/restauracion-respaldo.txt).

**El respaldo no trae las imágenes.** `storage.objects` guarda solo los datos de cada archivo (nombre, tamaño, fecha). Las fotos de los productos y el logo viven en el bucket de Supabase Storage y se respaldan aparte, descargándolos.

**Restaurar sobre un proyecto nuevo de Supabase no se probó**, porque el plan gratuito no deja crear otro. En un proyecto nuevo, los esquemas propios de Supabase (`auth`, `storage`…) ya existen. Por eso se restauraría solo `public` (`pg_restore --schema=public …`) y después se correría `db/seguridad.sql`, porque `--no-privileges` no copia los permisos.

**Las copias se guardan fuera del repositorio** y fuera de equipos compartidos, porque tienen los datos reales del negocio. Se borran cuando ya no hacen falta.

## 9. Registros del servidor

Los errores se escriben en los logs de Vercel (*Deployments → el despliegue → Functions → Logs*) con un prefijo que dice de dónde vienen:

| Prefijo | Qué pasó | Qué hacer |
|---|---|---|
| `[error]` | Un error inesperado en una petición (la persona vio la página 500) | Leer la traza: ruta, método y causa |
| `[salud]` | `/salud` no llegó a la base o no pudo generar el PDF | Revisar `DATABASE_URL` y el estado de Supabase |
| `[db]` | Se cayó una conexión inactiva del pool | Si se repite, revisar el estado de Supabase |
| `[negocio]` | No se pudo leer `configuracion_negocio` (las páginas siguen con los valores de fábrica) | Revisar la base y si falta una migración |
| `[auditoria]` | No se pudo anotar algo en la auditoría (la acción sí se hizo) | Revisar la base: la auditoría no debería fallar |
| `[pdf]`, `[storage]` | El logo no está o no es válido (el PDF sale sin logo), o no se pudo borrar una imagen vieja | Revisar el logo en *Configuración* y el bucket |
| `[externo]` | El proveedor del tipo de cambio no respondió o respondió mal | Nada urgente: el panel sigue funcionando. Si dura días, cambiar de proveedor o apagarlo (sección 7) |
| `[telegram]` | Telegram rechazó un mensaje (por ejemplo, la persona bloqueó el bot), no respondió en 3 s, o la base falló al vincular un número | Nada urgente: la venta ya quedó registrada. Si es «Unauthorized», el token cambió: actualizar `TELEGRAM_BOT_TOKEN` |
| `[monitoreo]` | `/api/cron/salud` no llegó a la base, o una petición no la alcanzó y la confirmación 2 s después tampoco («detectado en una petición») | Lo mismo que `[salud]`. La alerta por Telegram ya salió (o salió hace menos de 30 minutos) |
| `[segundo-plano]` | Falló una tarea que corre después de responder (el aviso de una venta) | Leer la causa; la venta no se ve afectada |

## 10. Problemas frecuentes

| Síntoma | Causa probable | Qué hacer |
|---|---|---|
| Ninguna página carga; `/salud` responde 500 | La base no responde o `DATABASE_URL` cambió | Estado del proyecto en Supabase; la variable en Vercel |
| Las páginas cargan sin estilos | No respondió el CDN de Tailwind | Esperar o recargar. Compilar el CSS sigue en la deuda ([seguridad](seguridad.md#deuda-declarada)) |
| *Sin conexión a internet* en vez de la página | El equipo no tiene red | Revisar el wifi o los datos. La pantalla se recarga sola |
| «No se pudo confirmar la venta por la conexión» | La red se cayó a medio cobro; la venta pudo haber entrado o no | Al volver la red, tocar **Cobrar** otra vez sin cambiar los productos ni las cantidades: no se duplica, aunque se haya recargado la página o cambiado el método de pago. Ver la sección 5 |
| No aparece la tarjeta del dólar | El proveedor falló, o la moneda del negocio es el dólar | Ver `[externo]` en los logs; no afecta nada más |
| «El período seleccionado es muy grande» al exportar | El CSV pasaría de 4 MB | Exportar por año fiscal o con un rango más corto |
| Alguien ve una versión vieja de una pantalla | Una pestaña abierta desde antes del despliegue | Recargar; si sigue, sección 5 |
| «Tu sesión expiró» a todos a la vez | Cambió `SESSION_SECRET` o pasaron 12 horas | Volver a iniciar sesión |
| Una cuenta bloqueada | 5 contraseñas incorrectas: se bloquea 15 minutos | Esperar, o que un administrador genere un código de recuperación |
| El único administrador olvidó su contraseña | Nadie más puede generar su código | [Recuperación de emergencia](referencia-tecnica.md#recuperación-de-emergencia-del-administrador) |
| No se puede facturar con CAI | El CAI venció o se agotó el rango (el panel lo avisaba) | Registrar el CAI nuevo en *Configuración → Negocio* |
| El cliente no recibe el aviso por Telegram | La vista de éxito del cobro dice por qué: no se suscribió, su ficha no tiene un celular válido de 8 dígitos, o escribió `/stop` | Que se suscriba en `/suscripcion` con el número de su ficha. Si dice «va en camino» y no llega, ver `[telegram]` en los logs |
| El bot no responde en Telegram | El webhook no está registrado, o el secreto no coincide | `getWebhookInfo` (sección 12): `url` y `last_error_message` |
| Un administrador no recibe las alertas de ventas | No vinculó su Telegram, el enlace venció antes de abrirlo, escribió `/stop`, o su cuenta ya no es administradora | *Mi perfil*: si dice «Sin vincular», generar otro enlace (sección 12). Solo el rol administrador recibe las alertas |
| «Este enlace no es válido o ya venció» en Telegram | El enlace ya se usó, pasaron más de 15 minutos o se generó uno más nuevo | Generar otro en *Mi perfil* y abrirlo enseguida |

## 11. Tareas periódicas

| Cada | Qué |
|---|---|
| Despliegue | La verificación de la sección 4 en cada instancia |
| Semana | El panel de inicio de cada negocio con CAI: avisa cuando quedan 30 días o pocos números |
| Mes | *Configuración → Auditoría*: accesos denegados repetidos, exportaciones y anulaciones que no se esperaban |
| Mes | El *Security Advisor* de cada proyecto de Supabase: no debe aparecer «RLS Disabled in Public» |
| Mes | `npm audit --omit=dev` (el pipeline ya lo exige en cada push) |
| Antes de una migración | Copia de seguridad de cada base (sección 8) |
| Trimestre | Una prueba de restauración (sección 8). Un respaldo que nunca se restauró no está probado |
| Mes | En *Actions → Salud de producción*: el workflow sigue activo (GitHub lo apaga tras 60 días sin actividad en el repositorio) y sus últimas ejecuciones están en verde (sección 12) |
| Si se sospecha una filtración | Cambiar `SESSION_SECRET` y la `SUPABASE_KEY` del proyecto afectado. Si es el token del bot, revocarlo con BotFather (`/revoke`), poner el nuevo en Vercel y volver a registrar el webhook |

## 12. Avisos por Telegram y monitoreo

Semana 9, [ADR 004](decisiones/004-notificaciones-telegram.md) (clientes) y [ADR 005](decisiones/005-alertas-duenos-telegram.md) (administradores). Todo es opcional y se activa por instancia, con variables de entorno. Sin ellas no aparece nada nuevo.

### Cómo se suscribe un cliente

1. **La página.** La caja le muestra al cliente `/suscripcion`, impresa o en pantalla. En el POS se abre desde el paso «¿Avisar al cliente por Telegram?» del cobro o desde el botón «Mostrar el QR para suscribirse» del comprobante, cuando el cliente pidió el aviso y no estaba suscrito. Tiene un QR que abre el bot del negocio en Telegram (en el celular, el botón *Abrir en Telegram*).
2. **Iniciar.** El cliente presiona *Iniciar* y el bot le responde con el botón **«Compartir mi número»**.
3. **El webhook.** Al tocar el botón, Telegram envía al webhook (`POST /api/telegram/webhook`) el número verificado de esa cuenta. El bot lo busca entre los clientes activos (el teléfono de su ficha, de 8 dígitos o con el código del país) y, si lo encuentra, lo guarda en `telegram_suscriptores`.

Desde entonces, al cobrar a ese cliente con **«Sí, enviarle el aviso»** en el último paso del asistente de cobro, le llega el aviso: el negocio, el comprobante, la fecha y el total. Para darse de baja, escribe `/stop` o bloquea el bot.

### Cómo vincula su Telegram un administrador (alertas de cada venta)

Solo el rol **administrador** ve esta opción y la puede usar: para cualquier otro rol, el servidor responde 403 y lo anota en la auditoría.

1. **Mi perfil.** Con su sesión iniciada, el administrador entra a *Mi perfil* (menú de su nombre, arriba a la derecha). En **Alertas de ventas por Telegram** toca **Generar enlace para vincular**.
2. **Abrir el enlace.** Toca **Abrir en Telegram** en el celular o la computadora donde tiene Telegram (o **Copiar el enlace** y abrirlo allá) y presiona **Iniciar**.
   - El enlace sirve **una sola vez** y vence en **15 minutos**. Si vence, se genera otro.
   - No se comparte: quien lo abra primero recibiría las ventas.
3. **La confirmación.** El bot responde «¡Listo! Recibirás alertas de ventas aquí.». En *Mi perfil*, **Ya lo vinculé: actualizar** muestra «Vinculado».

Desde entonces, cada venta nueva le llega como «💰 Nueva venta: INT-000123 - L 1,234.50», sin datos del cliente. Para dejar de recibirlas: **Desvincular** en *Mi perfil*, `/stop` en el chat o bloquear el bot. Si deja de ser administrador o se desactiva su cuenta, deja de recibirlas solo.

### Activar los avisos en una instancia

1. **Crear el bot**, uno por instancia: en Telegram, [@BotFather](https://t.me/BotFather) → `/newbot`. Da el token y el usuario.
2. **Las migraciones 10 y 11** (`10_migracion_semana9_telegram.sql` para los clientes y `11_migracion_semana9_duenos.sql` para los administradores). Desde la Fase A las aplica la herramienta junto con el resto de la cadena, así que toda base al día ya las tiene ([`db/README.md`](../db/README.md)).
3. **El chat de alertas.** El administrador le escribe `/start` a su bot y obtiene el número de su chat **antes** de registrar el webhook. Mientras no haya webhook, Telegram guarda los mensajes y los entrega con `getUpdates`:

   ```bash
   curl -s https://api.telegram.org/bot<TOKEN>/getUpdates   # "chat":{"id":<este número>, …}
   ```

4. **Las variables**, en Vercel: `TELEGRAM_BOT_TOKEN`, `TELEGRAM_BOT_USUARIO`, `TELEGRAM_WEBHOOK_SECRET` y `TELEGRAM_CHAT_ID_ALERTAS` (sección 2). Después, *Redeploy*.
5. **Registrar el webhook**, con el mismo secreto:

   ```bash
   curl -s https://api.telegram.org/bot<TOKEN>/setWebhook \
        -d url=https://<instancia>.vercel.app/api/telegram/webhook \
        -d secret_token=<TELEGRAM_WEBHOOK_SECRET> \
        -d 'allowed_updates=["message","my_chat_member"]'
   curl -s https://api.telegram.org/bot<TOKEN>/getWebhookInfo   # la url, y sin last_error_message
   ```

6. **Comprobar:** abrir `/suscripcion`, suscribirse con el celular de un cliente de prueba y escribir `/stop`. Vincular el Telegram del administrador desde *Mi perfil*. La política de privacidad incluye el párrafo de Telegram en esta instancia.

**Apagarlo:** quitar `TELEGRAM_BOT_TOKEN` y hacer *Redeploy*, y borrar el webhook con `deleteWebhook`. La tabla y las columnas quedan, sin uso.

### Alerta de base caída

Llega a `TELEGRAM_CHAT_ID_ALERTAS` («⚠️ ALERTA: Andeliza ERP en <instancia> ha perdido conexión con la base de datos…»), como máximo una vez cada 30 minutos. Con la base caída no se puede leer qué administradores están vinculados: por eso ese chat se configura en Vercel. Hay dos caminos, y comparten esa espera.

**1. Sin cron (automático).** No hay que configurar nada más que el bot y `TELEGRAM_CHAT_ID_ALERTAS`.

- **Cuándo.** Cuando una consulta real no alcanza la base: conexión rechazada o cortada, proyecto de Supabase pausado o contraseña rechazada. Un error propio de una consulta (un dato duplicado, por ejemplo) no cuenta.
- **Cómo confirma.** La aplicación espera 2 s y vuelve a probar. Solo si sigue sin responder, alerta. Una falla de un segundo no molesta a nadie.
- **Su límite.** Se entera solo si alguien está usando el sistema.

**2. Con el cron de GitHub Actions, cada 5 minutos.** Cubre lo que el primero no ve: la caída de madrugada, cuando nadie está usando el sistema.

El workflow [`.github/workflows/cron-salud.yml`](../.github/workflows/cron-salud.yml) corre en GitHub y llama a `GET /api/cron/salud` de JCL Sport y de Las Flores. Esa ruta comprueba la base igual que `/salud`:

- **Si responde:** 200 `{"ok":true}`, y la ejecución queda en verde en la pestaña *Actions* del repositorio.
- **Si falla o tarda más de 5 s:** 503. La instancia manda la alerta por Telegram y la ejecución queda en rojo.
- **El otro paso corre igual.** Si una instancia falla, la otra se comprueba de todos modos.
- **Ante un corte breve, reintenta.** Cada llamada se repite hasta dos veces, cada 10 s, antes de dar por caída la instancia. Así un corte de red o un arranque en frío no deja la ejecución en rojo.

**El secreto, en dos lugares y con el mismo valor:**

1. **En Vercel**, la variable `CRON_SECRET` de cada instancia (JCL Sport y Las Flores), y después *Redeploy*. Sin ella, la ruta responde 404.
2. **En GitHub**, el secret `CRON_SECRET` del repositorio (*Settings → Secrets and variables → Actions*), o con la CLI: `gh secret set CRON_SECRET`, que pide el valor sin mostrarlo.

El workflow lo manda en la cabecera `Authorization: Bearer`, nunca en la dirección, y GitHub lo oculta en los registros. **Si el secret llegara a faltar en GitHub, el workflow no comprueba nada**: deja un aviso y queda en verde, en lugar de ponerse en rojo cada 5 minutos.

**Prueba manual:** `gh workflow run cron-salud.yml` lanza una ejecución y `gh run watch` la sigue. En el resumen de la ejecución aparece el estado de cada instancia.

**Estado (13 de diciembre de 2026): verificado y activo.** Ejecución manual exitosa, respondiendo 200 en ambas instancias. `CRON_SECRET` está configurado en Vercel (JCL Sport y Las Flores) y en los secrets de GitHub.

**Una ejecución en rojo puede ser la rotación de bases** (sección 1): la instancia cuya base está pausada falla a propósito. No es una alerta que requiera acción.

**Qué significa una ejecución en rojo:**

| Estado | Causa |
|---|---|
| 503 | La base no responde. La alerta por Telegram ya salió (o salió hace menos de 30 minutos) |
| 401 | El secret de GitHub y el `CRON_SECRET` de Vercel no coinciden |
| 404 | Falta `CRON_SECRET` en Vercel, o no se hizo *Redeploy* |
| «sin respuesta» | La instancia entera no responde (Vercel caído o la dirección cambió) |

**Límites de GitHub:**

- 5 minutos es el intervalo más corto.
- En horas de mucha carga, sobre todo al comienzo de cada hora, una ejecución puede retrasarse o saltarse.
- En un repositorio público, GitHub **apaga el workflow programado si el repositorio pasa 60 días sin actividad**. Se vuelve a encender desde *Actions → Salud de producción → Enable workflow*, o con un push.

**Si Vercel entero cae**, ninguna instancia responde y Telegram no puede avisar. En ese caso, la ejecución del workflow queda en rojo con «sin respuesta».

## 13. Archivos locales que no van al repositorio

**Los archivos de investigación (`reports/` y `research_notes/`) son locales y no van al repositorio.**
- Se generaron en la fase A del análisis ERP: el informe consolidado con 377 URL y las notas por fabricante.
- Están en `.gitignore`.
- El resumen que sí se versiona está en [`docs/evidencias/erp-analisis/resumen-investigacion.md`](evidencias/erp-analisis/resumen-investigacion.md).

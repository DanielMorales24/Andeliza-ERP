# Bitácora de la semana 9: listo para el mercado

**Periodo:** 7 al 13 de diciembre de 2026  ·  **Horas dedicadas:** 20  ·  **Issues:** [#31](https://github.com/DanielMorales24/Andeliza-ERP/issues/31), [#32](https://github.com/DanielMorales24/Andeliza-ERP/issues/32) y [#33](https://github.com/DanielMorales24/Andeliza-ERP/issues/33)

**Entregas:**

- Accesibilidad en el acceso, el punto de venta y el formulario de producto.
- Aplicación instalable (PWA): manifiesto con el nombre y el color de cada negocio, Service Worker y pantalla sin conexión.
- Metadatos para buscadores y redes, `robots.txt` y página 404 propia que también responde JSON.
- Exportación de ventas a CSV por período o por año fiscal.
- Tipo de cambio de referencia en el panel de inicio.
- Un cobro que se cortó ya no se duplica al recargar la página ni al cambiar el método de pago.
- Pruebas propias del servidor para esa protección, también con dos cobros a la vez.
- El manual de operación, [`docs/operacion.md`](../operacion.md).
- La aplicación instalada y probada en un iPhone real.
- El panel de inicio ya no se desliza de lado en el celular.
- Una prueba de restauración de un respaldo: `pg_dump` de JCL Sport y `pg_restore` en un PostgreSQL local, verificada fila por fila.
- Avisos de compra por Telegram, con el cliente identificado por su celular, y una alerta al administrador si la base deja de responder ([ADR 004](../decisiones/004-notificaciones-telegram.md)).
- El resumen del proyecto en una página, [`docs/resumen.md`](../resumen.md).
- Alertas de cada venta a los administradores por Telegram, que solo el rol admin puede vincular, con un enlace de un solo uso. Y la alerta de base caída sin necesitar un cron ([ADR 005](../decisiones/005-alertas-duenos-telegram.md)).
- El monitoreo programado de producción con GitHub Actions, cada 5 minutos.

**Meta de la semana:** que Andeliza se pueda entregar a un negocio nuevo como un producto y no como un prototipo: que lo use quien navega con lector de pantalla, que se instale como una aplicación, que se vea bien al compartir el enlace, que el dueño lleve sus ventas a Excel y que quien lo mantiene sepa operarlo.

**Cuatro reglas:**

1. No romper los flujos que JCL Sport y Las Flores usan todos los días.
2. No agregar dependencias. Se cumplió: cero paquetes nuevos.
3. Que nada privado quede guardado en el dispositivo.
4. Que ninguna prueba dependa de internet.

## Qué hicimos

### 1. Accesibilidad (#31)

- **Un `<label for>` real en cada campo** de las tres pantallas, también en las filas que dibuja Alpine (cantidades del carrito, variantes y componentes del kit), con `:id` y `:for`.
  - Antes, el buscador del POS, las cantidades y la tabla de variantes dependían de `aria-label` o del placeholder.
  - Los interruptores (variantes, kit, «Dejar pendiente», «Producto activo») tenían una etiqueta que los envolvía, sin `for`.
- **Estados anunciados.** Al lector de pantalla se le anuncian «Entrando al sistema…», «Cobrando la venta…», «Guardando producto…» y «Exportando las ventas a CSV…», con `aria-busy` en el formulario. Un botón deshabilitado no anuncia que cambió su texto.
- **La frase animada del acceso** se anunciaba letra por letra, unas 50 veces. Ahora el lector lee el texto completo una sola vez y, con «reducir movimiento», la frase aparece entera.
- **El error del acceso** queda ligado a los campos con `aria-invalid` y `aria-describedby`.

### 2. Aplicación instalable y sin conexión (#31)

- **Manifiesto dinámico (`/manifest.json`).** Sobre la base de `public/manifest.json` le pone el nombre y el color del negocio. JCL Sport se instala como «JCL Sport». El nombre corto nunca termina en «de» o «la»: «Negocio de Pruebas» queda como «Negocio».
- **Íconos.** Los de 192, 512 y 512 *maskable*, el de Apple, el favicon y la imagen para compartir se hicieron con la «A» del logo de Andeliza.
- **Service Worker (`public/sw.js`), con una regla de oro: nunca guarda nada privado.**
  - Los estilos, scripts e íconos van con *cache-first*. Las páginas públicas de una lista blanca (`/offline`, `/privacidad`) van con *network-first*.
  - Las rutas de los módulos (`/pos`, `/finanzas`, `/api` y los demás) van siempre al servidor y, sin red, muestran la pantalla sin conexión.
  - Tiene tres candados: lista blanca, lista negra y nunca guardar una respuesta `no-store` o `private`.
- **`asset()` (`utils/assets.js`).** Las 21 vistas piden su CSS y su JavaScript con la huella del contenido: `/js/pos.js?v=3f2a9c1e04`. Así el *cache-first* nunca sirve JavaScript viejo después de un despliegue.
- **`/offline`.** Una pantalla propia, sin depender de ningún CDN, que se recarga sola cuando vuelve la red. Si alguien estaba cobrando, le recuerda que revise *Facturas* antes de repetir la venta.
- **Probada en un iPhone real, el 10 de diciembre, en JCL Sport ya fusionada la semana.**
  - La instalé desde Safari con *Agregar a inicio*.
  - Abre en modo *standalone*: a pantalla completa, sin la barra de direcciones ni la de herramientas de Safari. Es lo que piden el manifiesto (`"display": "standalone"`) y `apple-mobile-web-app-capable`, que producción ya sirve.
  - El acceso y el punto de venta se ven completos en la pantalla del teléfono: los campos, el buscador, las categorías, las tarjetas con su existencia y el botón «Ver carrito» fijo abajo.
  - Las capturas son [`pwa-iphone-login.png`](../evidencias/semana-9/pwa-iphone-login.png) y [`pwa-iphone-pos.png`](../evidencias/semana-9/pwa-iphone-pos.png).

### 3. Buscadores, errores y salud (#32)

- **`head.ejs`.** `meta description` por página, Open Graph con direcciones absolutas (`og:image` de 1200 × 630), `twitter:card`, favicon, `apple-touch-icon` y `theme-color` con el color del negocio.
- **`views/partials/meta.ejs`.** Lo mínimo de toda página, también de la pantalla sin conexión, para que el token de propiedad siga existiendo en un solo lugar.
- **`robots.txt`.** Solo deja indexar el acceso y la privacidad.
- **La página 404 ya existía; se hizo propia.**
  - Muestra la dirección pedida, ofrece «Iniciar sesión» o «Ir al inicio» según haya sesión, y pide no indexarse.
  - A un `fetch` le responde JSON. Antes le devolvía una página HTML a una llamada que esperaba datos.
  - Las cinco copias de esa respuesta que había en el código quedaron en un solo ayudante, `noEncontrada`.
- **`/salud` sigue igual.**

### 4. Exportación CSV (#33)

- **`GET /estadisticas/exportar` y el botón «Exportar CSV».** Una fila por venta, con el permiso y los filtros de la pantalla.
- **Selector «Período del CSV».** El período en pantalla o un **año fiscal** completo (`?anio=2026`): del 1 de enero al 31 de diciembre, o hasta hoy si es el año en curso.
- **Sale de la misma función que los indicadores** (`estadisticas_lineas`): no trae las anuladas y la columna Total suma exactamente «Ventas totales».
- **Generador propio (`utils/csv.js`).** RFC 4180, BOM de UTF-8 para que Excel lea las tildes, y protección contra inyección de fórmulas: un cliente llamado `=HYPERLINK(…)` sale como texto.
- **Límite por peso, no por filas.** Si el archivo pasa de 4 MB (Vercel no deja responder más de 4.5 MB), un mensaje pide exportar por año fiscal o reducir el rango.
- **Rastro y caché.** Cada exportación queda en la auditoría, y el archivo no se guarda en ninguna caché.

### 5. Tipo de cambio de referencia (#33)

- **`services/externoService.js`.** Consulta el dólar en la moneda del negocio en ExchangeRate-API, con `fetch` nativo.
- **Nunca tumba la aplicación.** Tiene 3 s de límite, caché de 6 horas, reintento a los 10 minutos y `try/catch` en todo el camino; ante cualquier falla devuelve `null` y el panel sale igual.
- **La tarjeta del panel** muestra «US$ 1 = L 26.8953», la fecha, la atribución que pide el proveedor y la aclaración de que no es la tasa oficial del banco central.

### 6. Cobro sin duplicados después de recargar (corrección)

Lo encontré al escribir el manual (ver *Problemas encontrados*) y se corrigió antes de cerrar la semana, en un commit aparte: `fix: pos - persistencia de clave de cobro para evitar duplicados offline`.

- **El riesgo.** Cada cobro lleva una clave, y el servidor no crea dos ventas con la misma: si la recibe otra vez, devuelve la que ya existe. Pero la clave solo vivía en la memoria de la página. Si la red se caía después de que la venta llegó al servidor y la persona recargaba la página, el carrito se recuperaba con una clave nueva. Al volver a tocar *Cobrar* se registraba una venta fantasma: dinero cobrado una vez y contabilizado dos, con el stock descontado dos veces.
- **La causa, en cuatro puntos de `public/js/pos.js`:**
  - `guardar()` no escribía la clave junto al carrito;
  - `restaurar()` no la leía;
  - `cobrar()` la creaba sin guardarla antes de enviar;
  - `reconciliar()` la borraba cuando el catálogo cambiaba. Eso pasa justo cuando la venta sí llegó, porque el stock bajó por ella.
- **El arreglo.**
  - La clave se guarda con el carrito, y antes de que salga el cobro.
  - Al recargar se recupera, con el mismo formato que exige el servidor.
  - El ajuste automático al stock ya no la cambia.
  - Solo cambia cuando la persona modifica la venta o cuando el cobro termina bien. La sección 7 lo acotó a los productos y las cantidades.
- **Sin cambios en el servidor ni en la base.** El índice único de `clave_cliente` (migración 03) ya resolvía el duplicado; faltaba que el navegador recordara la clave.
- **Tres pruebas E2E nuevas** ([`cobro-sin-duplicados.spec.js`](../../tests/e2e/cobro-sin-duplicados.spec.js)). Con Playwright, la venta llega al servidor pero la respuesta no vuelve al navegador. Se comprueba que:
  - después de recargar, el reintento lleva la misma clave, hay una sola venta y el stock bajó una sola vez;
  - si el stock ya no alcanza, el carrito se ajusta y no se cobra «lo que quedó»;
  - si la persona cambia el carrito, la clave se renueva.
- **Quedaron dos deudas**, que se resolvieron antes de cerrar la semana (sección 7).

### 7. Las dos deudas de idempotencia: decisión del autor e instrucción a la IA

Al cerrar la corrección quedaron dos deudas declaradas. No pasaron a la semana siguiente: cada una se resolvió con una decisión mía y una instrucción concreta a la IA, en el commit `fix: resolver deudas de idempotencia (método de pago y pruebas de integración)`.

**Deuda 1: cambiar el método de pago renovaba la clave del cobro.**

- **Contexto:** Se había anotado como un caso menor: tocar el método que ya estaba elegido contaba como «la persona modificó la venta». Al resolverlo resultó más amplio.
  - Cambiar a *otro* método también renovaba la clave, igual que elegir o quitar el cliente, pasar la venta al crédito o cambiar el vencimiento.
  - Si el cobro en efectivo sí había llegado y la caja cambiaba a Tarjeta antes de reintentar, salía otra venta. Con el código anterior quedaron dos ventas, una en efectivo y otra con tarjeta, y se descontaron dos camisetas por una.
- **Decisión del Autor:** Se decide que la clave debe persistir aunque cambie el método de pago. Solo se renueva si cambian los ítems del carrito: agregar, quitar o cambiar cantidades. Lo demás es el mismo cobro.
- **Instrucción a la IA:** Ajustar `public/js/pos.js` para que cambiar el método de pago antes de reintentar un cobro no renueve la clave, y verificarlo con una prueba E2E que cambie el método después de un fallo.
- **Resultado:**
  - **Dos tipos de cambio.** El componente del POS los separa:
    - `cambioCarrito()`, para productos y cantidades, renueva la clave;
    - `cambioDatos()` la conserva. Lo usan el método de pago y, por la misma regla, el cliente, el crédito y el vencimiento.
  - **Si el primer intento sí había llegado**, el servidor devuelve esa venta tal como quedó, con el método del primer intento. La vista de éxito lo avisa: «Este cobro ya se había registrado antes de que se cortara la conexión». Si no había llegado, la venta se registra con los datos nuevos.
  - **Dos E2E nuevas** en [`cobro-sin-duplicados.spec.js`](../../tests/e2e/cobro-sin-duplicados.spec.js):
    - efectivo cortado, cambio a Tarjeta y reintento: la misma clave, una sola venta, en efectivo y con el aviso;
    - un cobro que no llegó; después se elige el cliente, se quita y se vuelve a elegir, se deja al crédito, se toca «30 días» y se escribe otra fecha: la clave no cambia en ningún paso y queda una sola venta, al crédito, con ese cliente y esa fecha.
  - **Contra el código anterior**, las dos fallaron.
  - **Mutaciones:** se detectaron las 8 de esta parte. Cada una hace que un cambio vuelva a renovar la clave, que la vista de éxito no reciba el aviso o que cambiar productos ya no la renueve.
  - **Sin cambios en el servidor ni en la base.**

**Deuda 2: la protección del servidor no tenía prueba de integración.**

- **Contexto:** El servidor devolvía la venta existente ante una clave repetida desde la fase 3, y el índice único de `clave_cliente` resolvía dos cobros simultáneos. Pero ninguna prueba de integración recorría esa respuesta: solo la cubrían las E2E, a través del navegador. Dos cobros con la misma clave a la vez no tenían ninguna prueba.
- **Decisión del Autor:** Se decide probar la idempotencia directamente en el servidor, sin navegador. Dos peticiones con el mismo contenido y la misma clave deben responder bien y crear una sola venta en la base. Si es posible, también dos peticiones al mismo tiempo.
- **Instrucción a la IA:** Escribir una prueba de integración que ataque `POST /pos/cobrar` con el mismo payload y la misma `clave_cliente`, que compruebe en la base que hay una sola venta, y agregar una prueba de concurrencia.
- **Resultado:**
  - **[`tests/integration/cobro-idempotente.test.js`](../../tests/integration/cobro-idempotente.test.js)**, con cuatro pruebas:
    - dos cobros seguidos: el primero responde 201 y el segundo 200 con `repetida` y la misma venta. En la base hay una sola venta, sus líneas y su partida una vez, y el stock bajó una vez;
    - el reintento con otro método devuelve la venta original, en efectivo, y el dinero sigue en Caja;
    - el reintento cuando ya no queda stock devuelve la venta, no un error de stock;
    - dos cobros a la vez: uno registra la venta y el otro devuelve esa misma, sin saltarse un número de factura.
  - **Una carrera real.** Una conexión aparte bloquea la fila del producto. Los dos cobros pasan la búsqueda de la clave y quedan detenidos dentro de su transacción, comprobado en `pg_stat_activity`. Al soltar el bloqueo chocan en el índice único.
  - **Mutaciones:** se detectaron las 5 del servidor:
    - no buscar la clave antes de cobrar, que solo detecta la prueba sin stock;
    - no manejar el choque del índice, que solo detecta la de concurrencia;
    - no guardar la clave;
    - responder 201 a una venta repetida;
    - no decir en la respuesta que la venta era repetida.
  - **Sin cambios en el servidor:** la protección ya funcionaba; ahora está probada.

### 8. Documentación y privacidad

- **[`docs/operacion.md`](../operacion.md)**, nuevo:
  - instancias y variables de entorno, incluidas las tres opcionales nuevas;
  - cómo publicar y volver atrás, y cómo verificar una instancia con `curl`;
  - la caché del dispositivo (y cómo apagarla en una emergencia), el CSV y el tipo de cambio;
  - respaldos, los prefijos de los logs de Vercel, problemas frecuentes y tareas periódicas.
- **Puestos al día:** `README.md`, `arquitectura.md`, `seguridad.md` (una sección de la semana 9), `pruebas.md`, `referencia-tecnica.md`, `permisos.md` y `plan.md`.
- **La política de privacidad** declara ahora la consulta del tipo de cambio, la copia de archivos públicos y el carrito del punto de venta, que se guarda en el navegador hasta 12 horas y ya existía sin estar declarado.
- **Al cerrar la semana**, en `operacion.md` y otros documentos:
  - cómo instalar la aplicación según el teléfono: en Android, Chrome o el navegador del fabricante; en iOS, Safari, obligatorio;
  - la URL de desarrollo corregida a `andeliza-erp.vercel.app` en los ocho lugares que decían `andeliza-dev`;
  - la sección de respaldos, reescrita con la prueba de restauración (sección 9).

### 9. Prueba de restauración de un respaldo

**Fecha:** 10 de diciembre de 2026. **Resultado: exitosa.**

- **Por qué manual.** El plan gratuito de Supabase no tiene *Point in Time Recovery* ni *Restore to a new project*. La copia que se puede restaurar por cuenta propia es la lógica, con `pg_dump`.
- **Por qué JCL Sport.** La base de desarrollo está pausada: el plan gratuito permite dos proyectos activos, y los ocupan los dos clientes. Decidí respaldar JCL Sport porque `pg_dump` solo lee. Fue la única conexión a producción.
- **Método.**
  1. PostgreSQL 17.12 portable de EnterpriseDB, la misma versión mayor que Supabase (17.11), con la firma de los ejecutables verificada.
  2. `pg_dump --format=custom` por el *Session pooler* (puerto 5432), con la clave en una variable de entorno que no se mostró.
  3. `createdb andeliza_restore_test` en el servidor local, que solo escuchaba en `localhost`.
  4. `pg_restore --no-owner --no-privileges`, porque los roles de Supabase no existen fuera de Supabase.

  Los comandos exactos están en [`operacion.md`](../operacion.md#8-respaldos).
- **Verificación.** Cada tabla de la base restaurada se comparó, en local, con el contenido del propio respaldo: la cantidad de filas y una huella SHA-256 de sus filas. También se compararon las secuencias, los objetos del esquema `public` y la balanza contable.
- **Resultado.**
  - Las **26 tablas de la aplicación quedaron idénticas fila por fila**, igual que las 39 de `auth`, `storage` y `realtime`.
  - Las 26 secuencias quedaron con su valor.
  - Están las 59 funciones, los 6 disparadores, los 48 índices, las 75 llaves y RLS en las 26 tablas.
  - La balanza cuadra.
  - `pg_restore` dio 3 errores, todos de `supabase_vault`, una extensión que solo existe en Supabase. Su tabla estaba vacía.
- **Al terminar** se borraron el respaldo, la base local y el servidor portable.
- **Evidencia:** [`restauracion-respaldo.txt`](../evidencias/semana-9/restauracion-respaldo.txt), sin ninguna fila ni cifra del negocio.

### 10. Avisos por Telegram y monitoreo: decisión del autor e instrucción a la IA

Se resolvió en el commit `feat: notificaciones por telegram con vinculacion por celular y webhook`. La decisión completa está en el [ADR 004](../decisiones/004-notificaciones-telegram.md).

- **Contexto:** Había que avisarle al cliente de su compra y alertar al administrador si una instancia pierde la conexión con su base. Todo tenía que quedar listo esta semana, en funciones serverless y con una instancia por negocio.
- **Análisis de la IA:** Pedí primero la API de WhatsApp de Meta. Antes de programar, el análisis encontró tres límites:
  - fuera de las 24 horas siguientes al último mensaje del cliente, Meta solo entrega **plantillas aprobadas**, así que casi ningún aviso habría llegado;
  - Meta exige el **permiso** de cada cliente, y la tabla de clientes no lo guarda;
  - cada plantilla entregada **cuesta**.

  Propuso tres maneras de pedir el permiso.
- **Decisión del Autor:**
  - **Telegram en lugar de WhatsApp.** Además de las plantillas, la verificación del negocio en Meta tarda de 2 a 7 días. Telegram es gratuito, inmediato y sin plantillas. No usé ninguna de las tres opciones de permiso.
  - **El número de celular como identificador**, porque a un cliente no se le puede pedir un «chat ID». Va en una **tabla independiente**, `telegram_suscriptores`, para no tocar la tabla de clientes.
  - **El botón «Compartir mi número»** en lugar del número escrito, que propuso el análisis y aprobé porque evita la suplantación.
  - **A futuro, un solo bot para todos los negocios con *deep linking*** (`?start=jclsport`, `?start=lasflores`), documentado en el ADR, sin programarlo ahora.
- **Instrucción a la IA:**
  - la migración 10;
  - `services/telegramService.js` con 3 s de límite y `try/catch`;
  - el webhook `POST /api/telegram/webhook`;
  - la página `/suscripcion` con el QR;
  - la casilla «Notificar por Telegram» en el POS, sin hacer esperar la respuesta;
  - `GET /api/cron/salud` con `CRON_SECRET` y 30 minutos entre alertas;
  - una prueba real con mi bot antes de detenerse;
  - después, pruebas unitarias e integración del webhook, del cron y del cobro.
- **Resultado:**
  - **El bot.**
    - `/start` responde con el botón «Compartir mi número».
    - Solo vincula el contacto propio (`contact.user_id = from.id`). Un número escrito o el contacto de otra persona reciben la explicación.
    - El número se normaliza con el código del país y se busca entre los clientes activos. `/stop` o bloquear el bot lo dan de baja.
    - El webhook exige el secreto que Telegram manda en cada llamada.
  - **El cobro.** La casilla solo aparece si la instancia tiene bot, y solo una venta **nueva** avisa: un cobro `repetida` no avisa dos veces. La consulta de la suscripción se hace antes de responder, y el mensaje después, con `waitUntil` de Vercel y sin paquetes nuevos. La vista de éxito dice qué pasó con el aviso.
  - **El monitoreo.** 404 sin `CRON_SECRET` y 401 con otro secreto. Responde 503 con la base caída o colgada más de 5 s, y alerta como máximo cada 30 minutos.
  - **La política de privacidad** lo declara, solo en la instancia que usa el bot.
  - **La base suma una tabla** (migración 10, 27 tablas), con su propio RLS y sin permisos para la Data API.
  - **La prueba real con el bot:** 20 comprobaciones en una primera vuelta y 10 en la segunda (ver «Problemas encontrados»). Recibí los 9 mensajes en mi Telegram.
  - **Pruebas nuevas:** 88 (44 unitarias y 44 de integración).
  - **Mutaciones:** se detectaron las 34, después de reforzar 4 pruebas débiles.
  - **El pipeline**, en verde en Node 20 y 24 antes de subir a `main`.
  - **Sin dependencias nuevas.**

### 11. Alertas de ventas a los administradores: decisión del autor e instrucción a la IA

Se resolvió en el commit `feat: notificacion de ventas a administradores via telegram y restriccion de seguridad`. La decisión está en el [ADR 005](../decisiones/005-alertas-duenos-telegram.md).

- **Contexto:** Los dueños quieren un mensaje en Telegram por cada venta. Ese mensaje saca del sistema datos de todo el negocio: un vendedor no debe poder recibirlo.
- **Decisión del Autor:**
  - las alertas van en la tabla `usuarios`, no en la de clientes, para no mezclar personal con clientes;
  - solo el rol `admin` puede vincular su Telegram, en la pantalla y en el servidor;
  - el mensaje es «💰 Nueva venta: [comprobante] - [total]» y sale sin hacer esperar a la caja;
  - pedí además la forma más sencilla de vigilar la base que no necesitara mi intervención.
- **Instrucción a la IA:**
  - la migración 11 con `usuarios.telegram_chat_id` único;
  - el webhook con `/start dueno_<id_usuario>`, que acepte solo al rol admin;
  - una sección solo para el administrador, con un botón o un QR;
  - la alerta en el POS en segundo plano;
  - pruebas de que el vendedor es rechazado y el administrador aceptado.
- **Análisis de la IA (un cambio al pedido):** el id del usuario es un número consecutivo y el bot es público. Con `/start dueno_1` cualquiera habría recibido las ventas, y revisar el rol no lo impide, porque el atacante elige justo el id del administrador. El enlace lleva entonces:
  - un **código aleatorio de un solo uso** que vence en 15 minutos;
  - en la base, solo su **huella SHA-256**;
  - **el rol revisado al vincular y en cada envío**: quien deja de ser administrador o se desactiva deja de recibirlas;
  - **un botón, no un QR**: el QR lo dibuja un servicio externo, que recibiría el código.

  **Aprobé el cambio**: el código de un solo uso en lugar del id, y el enlace con su botón de copiar en lugar del QR.

  Para el monitoreo propuso la **alerta sin cron**: `db.js` avisa cuando una consulta no alcanza la base, y la alerta sale si una segunda consulta, 2 s después, también falla. No necesita nada más que el bot. **La acepté** para detectar caídas mientras haya uso. Para las horas sin uso, el cron de GitHub Actions cada 5 minutos (sección 12).
- **Resultado:**
  - **Mi perfil**, solo para el administrador: generar el enlace, *Abrir en Telegram*, copiarlo y *Desvincular*. `requireAdmin` responde 403 a cualquier otro rol y lo anota en la auditoría.
  - **El bot**, con `/start dueno_<código>`:
    - acepta al administrador («¡Listo! Recibirás alertas de ventas aquí.»);
    - rechaza a cualquier otro rol («No tienes permisos para recibir alertas de ventas.»);
    - no acepta un id adivinado, un código usado ni uno vencido.
  - **Las bajas.** `/stop` y bloquear el bot dan de baja al chat como cliente y como administrador.
  - **El cobro.** Cada venta nueva avisa a los administradores vigentes; un cobro repetido no avisa dos veces, y un 403 de Telegram desvincula.
  - **La auditoría** registra generar el enlace, vincular, el intento rechazado y desvincular.
  - **La alerta sin cron** comparte con `/api/cron/salud` la espera de 30 minutos y no duplica la alerta cuando los dos caminos detectan la misma caída.
  - **Pruebas nuevas:** 52, de ellas 27 unitarias y 25 de integración.
  - **Mutaciones:** **24 de 24 detectadas** en la primera corrida.
  - **El pipeline**, en verde en Node 20 y 24 antes de subir a `main`.
  - **Sin dependencias nuevas.**
  - **La política de privacidad** declara las alertas a los administradores, en la instancia que usa el bot.
  - **Producción.** Apliqué la migración 11 en las bases de JCL Sport y Las Flores (12 de diciembre). Cada una tiene su propio bot: `@AlertasJCLSportBot` y `@AlertasLasFloresBot`.

### 12. Monitoreo programado con GitHub Actions: decisión del autor e instrucción a la IA

Se resolvió en el commit `feat: cron de salud en GitHub Actions y limpieza de documentacion`.

- **Contexto:** La alerta sin cron solo se entera si alguien usa el sistema. Faltaba algo que llamara a `/api/cron/salud` en las horas sin uso.
- **Decisión del Autor:** usar GitHub Actions como cron, cada 5 minutos, desde el mismo repositorio. Es gratuito y no necesita otra cuenta.
- **Instrucción a la IA:**
  - el workflow `.github/workflows/cron-salud.yml`, con un paso para JCL Sport y otro para Las Flores;
  - cada paso hace un `curl` a `/api/cron/salud` con `Authorization: Bearer ${{ secrets.CRON_SECRET }}`;
  - si la respuesta no es 200, el workflow falla y se ve en GitHub;
  - limpiar la documentación de los servicios descartados.
- **Análisis de la IA:**
  - **El secreto va en dos lugares.** `/api/cron/salud` compara contra la variable `CRON_SECRET` de Vercel, que todavía no existía en ninguna instancia. Hace falta el mismo valor en Vercel y en GitHub, y Vercel lo configuro yo.
  - **Sin el secret, el workflow no hace nada.** Deja un aviso y queda en verde, para no ponerse en rojo cada 5 minutos antes de configurarlo.
  - **El otro paso corre igual.** Si JCL Sport falla, Las Flores se comprueba de todos modos.
  - **Ante un corte breve, reintenta** hasta dos veces antes de dar por caída la instancia.
- **Resultado:**
  - **El workflow**, con ejecución manual (`gh workflow run cron-salud.yml`) y un resumen con el estado de cada instancia.
  - **El script de cada paso, probado en local** contra un servidor que imitaba la ruta: 200, 503, 401 y sin conexión. La prueba encontró dos defectos, corregidos antes del commit (ver «Problemas encontrados»).
  - **La documentación** explica el workflow, el secreto en los dos lugares, qué significa cada ejecución en rojo y los límites de GitHub ([`operacion.md`](../operacion.md#12-avisos-por-telegram-y-monitoreo)).
  - **Sin cambios en el código de la aplicación**, salvo comentarios.

**Validación final.**

- **Contexto:** Para que el workflow comprobara de verdad, faltaba el secreto en los dos lugares.
- **Decisión del Autor:**
  - configuré `CRON_SECRET` con el mismo valor en Vercel (JCL Sport y Las Flores) y en los secrets de GitHub;
  - ejecuté el workflow a mano;
  - antes había probado los webhooks de los dos bots, y responden.
- **Instrucción a la IA:** dejar en la documentación el estado real, sin nada pendiente del cron, y cerrar la semana.
- **Verificación de la IA:** sin tocar ninguna base, solo con lo público y con el GitHub CLI:
  - la ejecución manual del 13 de diciembre a las 06:56 UTC, en verde. JCL Sport respondió `200 {"ok":true}` y Las Flores `200 {"ok":true}`;
  - en las dos instancias, `/api/cron/salud` sin el secreto responde ahora 401 en lugar de 404, la señal de que `CRON_SECRET` existe en Vercel.
- **Resultado: verificado y activo.** Ejecución manual exitosa, respondiendo 200 en ambas instancias.

## Decisiones técnicas

| Decisión | Alternativas | Por qué |
|---|---|---|
| *Network-first* solo para el HTML **público**; las páginas con sesión nunca se guardan | *Network-first* para todo el HTML, guardando copias para verlas sin red | Guardar páginas con sesión rompería lo que la semana 8 cerró con `no-store`: en la computadora de la caja, otra persona vería ventas y cuentas. Sin red se muestra una pantalla propia, no una copia de los datos |
| Lista blanca de lo que se guarda, más una lista negra explícita | Solo una lista negra de rutas privadas | Con solo la lista negra, un módulo nuevo que nadie agregue quedaría en la caché. Con la lista blanca queda fuera por defecto, y una prueba exige que cada módulo del menú esté en la lista negra |
| *Cache-first* con la huella del contenido en la dirección (`asset()`) | Subir un número de versión en cada despliegue; *network-first* para CSS y JS | La huella cambia sola cuando cambia el archivo, es la misma en todas las instancias de Vercel y no necesita un paso de compilación. Un número a mano se olvida, y un JS viejo en el POS cobraría con reglas viejas |
| Manifiesto dinámico, con `public/manifest.json` como base | Un manifiesto estático de «Andeliza ERP» | Cada instancia es de un negocio (D-07): el dueño instala «JCL Sport», no el nombre del producto |
| Íconos generados una vez con System.Drawing de Windows | Una librería de imágenes (`sharp`) | La regla era no agregar dependencias. Son archivos estáticos que no cambian, y el script quedó en la evidencia |
| CSV con un generador propio de 40 líneas | Un paquete (`csv-stringify`) | Sin dependencias, y con la protección contra fórmulas que los paquetes no traen por defecto, probada caso por caso |
| Exportar por período o año fiscal, con un límite por **peso** | Un tope de 20 000 filas | El tope cortaba en un número arbitrario. El límite real es el de Vercel (4.5 MB), y el mensaje dice qué hacer: exportar por año fiscal, que en Honduras es el año calendario |
| Una fila por venta, sobre `estadisticas_lineas` | Una fila por producto vendido; una consulta propia | Así el CSV cuadra al centavo con «Ventas totales» y no hizo falta migración |
| ExchangeRate-API, con caché en memoria | Guardar la tasa en una tabla; otro proveedor | No pide llave, incluye las cuatro monedas del catálogo y actualiza a diario. Una tabla habría sido una migración para un dato prescindible |
| La consulta en paralelo con el panel, con 3 s de límite | Consultarla antes de dibujar el panel | No suma espera, y un proveedor colgado no cuelga el panel |
| `TIPO_CAMBIO_DESACTIVADO=1` en las pruebas, y el proveedor simulado | Llamar a la API real desde el pipeline | Una prueba que depende de internet falla por razones ajenas al código |
| PostgreSQL portable para las pruebas locales | Docker; instalar PostgreSQL | Sin instalar nada permanente: binarios oficiales con firma verificada, solo en `localhost` y destruidos al terminar |
| La clave del cobro se guarda en `localStorage`, con el carrito | `sessionStorage`; una clave por pestaña en la memoria | El carrito ya vivía en `localStorage` (12 horas por usuario). La clave tiene que vivir donde vive el carrito: si el carrito sobrevive y la clave no, el reintento es otra venta |
| El ajuste automático del carrito al stock **no** renueva la clave | Renovarla cada vez que el carrito cambia, por cualquier causa | Si la venta sí llegó, el stock bajó por ella y el carrito se ajusta solo. Con clave nueva, el reintento cobraría otra vez lo que quedó. Con la misma, el servidor devuelve la venta original, que es lo que de verdad se cobró |
| E2E con la respuesta perdida (`route.fetch` y después `route.abort`) | Una prueba unitaria del componente; cortar la red antes de enviar | Es la única forma de reproducir el caso peligroso: la venta entra pero la caja no se entera. Cortar antes de enviar no crea venta y no habría nada que duplicar |
| Cambiar el método de pago, el cliente o el crédito **conserva** la clave; solo los productos y las cantidades la renuevan | Renovarla con cualquier cambio a la venta, como antes | Decisión del autor (sección 7). Con la misma clave, si el primer intento llegó, el servidor devuelve la venta registrada y la pantalla lo avisa; si no llegó, se registra con los datos nuevos. Con clave nueva, un cobro que sí llegó se duplicaba |
| La vista de éxito avisa cuando la venta ya estaba registrada | Mostrarla sin aviso | Si la caja cambió a Tarjeta y la pantalla dice «Pagó con Efectivo» sin explicación, parece un error. El servidor ya respondía `repetida`; solo faltaba mostrarlo |
| La prueba de dos cobros a la vez fuerza el choque con un bloqueo de fila | Lanzar las dos peticiones juntas y confiar en el tiempo | Sin el bloqueo, el segundo cobro puede llegar cuando el primero ya terminó: no hay carrera y la prueba pasa sin probar nada. Con el bloqueo, los dos chocan en el índice único siempre |
| Respaldo lógico con `pg_dump`, restaurado en un PostgreSQL portable | *Restore to a new project* o *Point in Time Recovery* de Supabase | El plan gratuito no los tiene. El respaldo lógico se restaura en cualquier PostgreSQL, sin depender del plan |
| Respaldar JCL Sport para la prueba | La base de desarrollo | Decisión del autor. La de desarrollo está pausada por el límite de dos proyectos del plan gratuito. `pg_dump` solo lee, y fue la única conexión a producción |
| Comparar la base restaurada con el contenido del respaldo, fila por fila | Contar filas en producción después de restaurar | Producción sigue vendiendo: un conteo posterior podría no coincidir sin que la restauración falle. La huella por tabla detecta también una fila cambiada, no solo una de más o de menos |
| Telegram para los avisos | WhatsApp Cloud API; SMS; correo | Decisión del autor (sección 10). Telegram es gratuito y no exige plantillas ni verificación. WhatsApp pedía todo eso; el SMS cuesta por mensaje; el correo se lee tarde |
| El cliente comparte su número con el botón de Telegram | Que escriba su número; pedirle su «chat ID» | Con el número escrito, cualquiera recibiría los avisos de otro cliente. El «chat ID» no lo conoce nadie. El botón trae el número que Telegram ya verificó |
| Una tabla aparte, unida por el número | Una columna en `clientes` | Decisión del autor. La ficha del cliente no cambia, y un número compartido por varios clientes se vincula una sola vez |
| Un bot por instancia | Un bot común para todos con *deep linking* | Telegram entrega las actualizaciones de un bot a una sola dirección. El bot común necesita un punto de entrada que reparta entre instancias: queda como evolución en el ADR 004 |
| Buscar la suscripción antes de responder y enviar después, con `waitUntil` de Vercel | Esperar el envío; enviar sin `waitUntil`; agregar `@vercel/functions` | La caja no espera a Telegram, pero sabe si el aviso sale. Sin `waitUntil`, Vercel puede congelar la función con el envío a medias. Se lee del mismo contexto que usa el paquete, sin agregarlo |
| `/api/cron/salud` llamado por GitHub Actions cada 5 minutos | Solo la alerta sin cron | Decisión del autor (sección 12). La alerta sin cron no ve las horas sin uso. El workflow vive en el mismo repositorio y es gratuito en un repositorio público. También deja en rojo una caída de Vercel, que la ruta no puede avisar |
| 30 minutos entre alertas, en la memoria de la instancia | Guardarlo en la base; una alerta por llamada | La base es justo lo que está caído. Una alerta cada 5 minutos se vuelve ruido. Si Vercel cambia de instancia puede llegar una de más, y se acepta |
| Las alertas de ventas en `usuarios`, solo para el rol admin | En `telegram_suscriptores`; un permiso que cualquier rol pueda tener | Decisión del autor (sección 11). Las ventas de todo el negocio solo salen hacia el dueño |
| Un código de un solo uso, 15 minutos, con su huella en la base | El id del usuario en el enlace | El id se adivina y el bot es público: `/start dueno_1` habría bastado. Un código usado, vencido o robado de una copia de la base no sirve |
| El rol revisado al vincular y en cada envío | Revisarlo solo al vincular | Quien deja de ser administrador o se desactiva deja de recibir las ventas sin que nadie tenga que acordarse de desvincularlo |
| Un botón y «Copiar el enlace», sin QR | El QR de api.qrserver.com, como en `/suscripcion` | El QR lo dibuja un servicio externo: recibiría el código |
| La alerta de base caída desde `db.js`, confirmada a los 2 s | Solo el cron | No necesita configurar nada más que el bot. La confirmación evita alertar por un corte de un segundo. El cron de GitHub Actions, cada 5 minutos, sigue cubriendo las horas sin uso |

## Resultados de las pruebas

| Prueba | Resultado |
|---|---|
| Unitarias | **243 de 243**: 63 de antes y 180 nuevas (CSV 18, tipo de cambio 24, manifiesto y `asset()` 19, Service Worker 48, Telegram 44, alertas 27) |
| Integración | **229 de 229**: 108 de antes y 121 nuevas (PWA, SEO y errores 22; CSV y tipo de cambio 26; cobro con la clave repetida 4; Telegram y monitoreo 44; alertas a los administradores 25) |
| Extremo a extremo (Chromium) | **10 de 10**: el flujo de venta y 9 nuevas (etiquetas en tres pantallas; caché sin nada privado y pantalla sin conexión con la red cortada; 5 del cobro sin duplicados) |
| Prueba de mutaciones: 29 protecciones rotas a propósito | **29 de 29 detectadas** |
| Mutaciones del arreglo de la clave del cobro | **5 de 5 detectadas**, más 1 equivalente: quitar la renovación después de un cobro exitoso no se puede observar, porque para volver a cobrar hay que cambiar el carrito y eso ya la renueva |
| Mutaciones de las dos deudas de idempotencia | **13 de 13 detectadas**: 8 en el navegador y 5 en el servidor |
| Mutaciones de los avisos por Telegram y el monitoreo | **34 de 34 detectadas**: 30 en la primera corrida; las otras 4 mostraron pruebas débiles, que se reforzaron |
| Mutaciones de las alertas a los administradores y la alerta sin cron | **24 de 24 detectadas** en la primera corrida |
| Prueba real con el bot de Telegram (11 de diciembre) | Primera vuelta: 16 de 20, por un teléfono ficticio inválido en los datos de la prueba. Segunda vuelta: **10 de 10** |
| Las pruebas nuevas del cobro, contra el código **sin** arreglar | Las 3 de la recarga fallaron: sin las comprobaciones del almacenamiento, el reintento después de recargar enviaba otra clave, y el servidor habría registrado una segunda venta. Las 2 del método y el cliente también fallaron: con el código anterior, cambiar a Tarjeta y reintentar registró dos ventas |
| `npm audit --omit=dev` | 0 vulnerabilidades |
| Sintaxis de los 142 archivos JS y compilación de las 42 plantillas EJS | Sin errores |
| Dependencias nuevas | 0 |
| Base de datos | Dos migraciones nuevas: la 10 agrega `telegram_suscriptores`, con su RLS (27 tablas); la 11, cuatro columnas en `usuarios` |
| Prueba de restauración del respaldo de JCL Sport (10 de diciembre) | **Exitosa**: 26 de 26 tablas de la aplicación idénticas fila por fila, más las 39 de `auth`, `storage` y `realtime`. Las secuencias, funciones, disparadores, índices, llaves y RLS están completos y la balanza cuadra. `pg_restore` dio los 3 errores esperados de `supabase_vault` |

Las pruebas corrieron contra PostgreSQL 15.20 local, armado con las migraciones 01 → 11, `functions.sql`, `seguridad.sql` y los datos inventados de las pruebas. La prueba de restauración corrió contra PostgreSQL 17.12, la versión mayor de Supabase.

## Problemas encontrados y cómo se resolvieron

- **No había PostgreSQL en el equipo, y no se usa Docker.** Se usaron los binarios portables oficiales de EnterpriseDB (15.20):
  - se verificó la firma digital de los ejecutables;
  - el servidor solo escuchaba en `localhost`, con `scram-sha-256` y la clave de `.env.test`, que no se mostró;
  - se destruyó al terminar.

  El procedimiento quedó en [`pruebas.md`](../pruebas.md#6-cómo-correrlas-en-local).
- **Jest 30 resume su salida dentro de un asistente de IA**, igual que en la semana 8. Para la evidencia se corrió sin `AI_AGENT` ni `CLAUDECODE`. En Windows, Jest marca las pruebas con `√`.
- **Los íconos salían grises.** El suavizado del logo dejaba la tinta a medias. Se ajustó la opacidad para que los trazos queden sólidos y los bordes suaves.
- **Tres pruebas débiles**, que aparecieron al diseñar las mutaciones (ver [`pruebas.md`](../pruebas.md#5-cómo-se-sabe-que-las-pruebas-detectan-errores)):
  - la de la frase animada;
  - la del `try/catch` exterior del servicio externo;
  - la de la fecha final del año fiscal.

  Se reforzaron antes de la corrida final.
- **El nombre corto del manifiesto quedaba en «Negocio de».** Lo detecté al revisar la evidencia. Ahora se quitan las palabras de enlace sueltas al final, con su prueba.
- **La clave del cobro no sobrevivía a recargar la página.** Apareció al escribir el manual. El punto de venta evitaba duplicar un cobro reintentado desde la misma pantalla, pero después de recargar (por ejemplo, al salir de la pantalla sin conexión) el cobro contaba como nuevo. En una aplicación instalable eso es una venta fantasma. **Se corrigió antes de cerrar la semana** (sección 6): primero se escribieron las pruebas, se vio que fallaban con el código original y después se arregló. Ahora un cobro cortado se puede reintentar sin miedo, aunque se recargue la página.
- **La deuda del método de pago era más amplia de lo que se anotó.** Se había descrito como un toque de más al método ya elegido. Al escribir la prueba se vio que cambiar a otro método, el cliente, el crédito o el vencimiento también renovaba la clave y duplicaba un cobro que sí había llegado. Se resolvió todo con la misma regla (sección 7).
- **La base de desarrollo está pausada.** El plan gratuito de Supabase permite dos proyectos activos, y los ocupan JCL Sport y Las Flores. Mientras tanto, `andeliza-erp.vercel.app/salud` responde «sin conexión». La prueba de restauración se hizo con un respaldo de JCL Sport (sección 9).
- **`pg_restore` terminó con 3 errores.** Los tres eran de `supabase_vault`, que solo existe en Supabase, y su tabla estaba vacía. Quedaron documentados en `operacion.md` como esperados, para que quien restaure sepa que los demás errores sí importan.
- **La primera comparación marcó 11 tablas distintas**, con la misma cantidad de filas. Antes de tocar nada se buscó la causa: el respaldo escribe las fechas en la hora de la base de origen (-06) y la comparación las leía en UTC. Era el mismo instante. Con la comparación en la misma zona horaria, coincidieron todas.
- **El panel de inicio se deslizaba de lado en el celular.** Apareció en la versión móvil, después del cierre de la documentación. Se resolvió en el commit `fix: corregir desbordamiento horizontal en el dashboard movil`.
  - **Contexto:** En el celular, toda la pantalla del panel se deslizaba hacia la derecha. La causa estaba en las grillas del panel, no en la tabla, que ya se deslizaba dentro de su recuadro:
    - en el celular, la grilla de «Los 5 productos del mes» y «Últimas ventas» no define columnas, así que su única columna tomaba el ancho del contenido más ancho;
    - ese contenido era la tabla de últimas ventas, que mide 560 px como mínimo. Las dos secciones quedaban de 732 px en una pantalla de 360;
    - los accesos rápidos se salían 12 px por la misma razón, con un subtítulo largo de una sola línea;
    - a 768 px (tableta) no se notaba, pero las dos secciones invadían 20 px del margen de la página.
  - **Decisión del Autor:** Se decide corregir la grilla con `min-w-0`, para que la tabla no empuje el ancho de la pantalla y se deslice solo dentro de su recuadro, sin cambiar la vista de escritorio.
  - **Instrucción a la IA:** Investigar la causa raíz del desbordamiento en `views/dashboard/index.ejs` y aplicar las clases de Tailwind necesarias sin romper la vista de escritorio.
  - **Resultado:**
    - **`min-w-0` en los hijos de las tres grillas del panel.** En las tarjetas del resumen es por prevención: no se desbordaban ni con una cifra como L 12,345,678.90.
    - **Medido en Chromium, antes y después**, con las vistas reales del panel y datos inventados, sin base de datos:
      - a 360 y 390 px, la página mide lo mismo que la pantalla, y la tabla se desliza dentro de su recuadro;
      - a 1024 y 1280 px, los 200 elementos del panel quedan en la misma posición y tamaño que antes;
      - a 768 px, las dos secciones quedan alineadas con el resto de las tarjetas.
    - **La comparación detectó un error de la primera edición:** dos clases quedaron pegadas (`p-4transition`) y los accesos rápidos se quedaron sin relleno. Se corrigió antes del commit.
    - **Probado por mí en un iPhone real:** la pantalla ya no se desliza de lado, y la tabla de «Últimas ventas» se desliza dentro de su recuadro.
    - **El pipeline, en verde** en Node 20 y Node 24: 332 pruebas de Jest y 10 de extremo a extremo.
    - **Sin cambios en el servidor ni en la base.**
- **La prueba real con el bot falló en 4 comprobaciones la primera vez.** Antes de tocar nada se buscó la causa:
  - era el dato de la prueba, no el código: el cliente ficticio tenía el teléfono «0000-0001»;
  - la regla quita el «00» internacional y deja 6 dígitos, que no es un celular, así que el bot respondió, bien, «No encontramos este número»;
  - en Centroamérica ningún número empieza con 0. Con «1000-0001» pasaron las 10 comprobaciones.
- **Con la base caída, el log mostraba la traza completa.** `pg` lanza un `AggregateError` con el mensaje vacío, y el log volcaba el objeto entero. Ahora `motivo()` (`utils/errores.js`) deja una línea, por ejemplo «ECONNREFUSED».
- **Una mutación dejó a Jest esperando para siempre.** Con el monitoreo sin límite de tiempo, la prueba de la base colgada falló a los 15 s, como debía, pero la petición quedó abierta y Jest no terminó. Se detuvo a mano y la corrida siguiente usó `--forceExit`.
- **Cuatro pruebas débiles**, que encontraron las mutaciones. Se reforzaron antes de la corrida final (ver [`pruebas.md`](../pruebas.md#5-cómo-se-sabe-que-las-pruebas-detectan-errores)):
  - el número escrito solo se probaba con guion;
  - ninguna prueba llegaba al `catch` exterior del webhook;
  - ninguna cobraba después de un `/stop`;
  - ninguna probaba un secreto esperado que no es texto.
- **Cinco pruebas nuevas fallaron por una sesión cerrada.** Una prueba desactivaba al administrador y después cobraba con su sesión. El servidor la cerró, que es lo correcto, y las pruebas siguientes heredaron la sesión muerta. Peor: esa parte de la prueba pasaba **sin haber cobrado nada**. Ahora esos cobros los hace el vendedor, cada venta se comprueba (201) y cada prueba abre su propia sesión.
- **Mi perfil se deslizaba de lado en el celular**, 188 px a 390 de ancho. Apareció al revisar en Chromium la sección nueva, pero ya estaba antes: el vendedor, que no la ve, tenía el mismo desborde. Tenía dos causas:
  - **la grilla**, como en el panel: sin columnas en el celular, la tabla de permisos (520 px como mínimo) ensanchaba la columna. Se corrigió con `min-w-0` en sus dos hijos;
  - **los textos para el lector de pantalla** («Sí», «No») de las celdas. Tienen `position: absolute`, y como el recuadro con scroll no tenía posición, escapaban de su recorte. Se corrigió con `relative` en el recuadro.

  Ahora no hay desborde a 360, 390, 768 ni 1280 px, y la tabla se desliza dentro de su recuadro.
- **El script del workflow tenía dos defectos**, encontrados al probarlo en local antes del commit:
  - **la respuesta de otra llamada:** guardaba el cuerpo en un archivo fijo, así que el paso de Las Flores podía mostrar la respuesta de JCL Sport. Ahora cada paso usa su propio archivo temporal;
  - **una falla que parecía otra cosa:** con `--retry`, curl puede terminar sin error aunque no haya conectado, y el estado salía como «000». Ahora el script no depende del código de salida de curl: un estado vacío o «000» se informa como «sin respuesta».
- **El resumen del proyecto tenía cifras viejas.** `docs/resumen.md` decía 215 unitarias y 199 de integración, cuando eran 216 y 204: se escribió antes de la corrida final. Ya está al día.

## Uso de inteligencia artificial

**Herramienta.** Claude (Anthropic) como asistente de programación, en una sesión de trabajo sobre una copia local del repositorio. Tuvo la terminal del equipo y, con mi aprobación, descargó los binarios de PostgreSQL para las pruebas. Esta semana también usó mi sesión del GitHub CLI, a pedido mío, para crear los issues #31, #32 y #33 y sus etiquetas. Al cerrar la semana, a pedido mío, publicó la rama, abrió el Pull Request y creó el tag `semana-9`. Después lo movió al último commit de `main`, que trae la documentación final y el arreglo del panel en el celular. Ese arreglo lo subió directo a `main`, con mi autorización, cuando el pipeline de la rama salió en verde. Para verlo consultó el pipeline con el GitHub CLI.

**Para los avisos por Telegram** (sección 10):

- **El token.** Usó el de mi bot de pruebas, solo en la prueba local. Consultó el bot (`getMe` y `getWebhookInfo`, de solo lectura) y le envió a mi chat los 9 mensajes de la prueba.
- **El bot no se tocó.** No registró el webhook ni cambió su configuración.
- **Dónde estuvo el token.** En un archivo temporal fuera del repositorio, que borró al terminar. No aparece en ningún commit ni en la evidencia.
- **La web.** Consultó documentación pública para `operacion.md`. La última vez, sobre los workflows programados de GitHub Actions: cada cuánto pueden correr, sus retrasos y cuándo GitHub los apaga.
- **`main` y el tag.** El commit de código lo subió directo a `main`, a pedido mío, cuando el pipeline de su rama salió en verde. Al final movió el tag `semana-9` al último commit.

**Para las alertas a los administradores** (sección 11) no usó el bot real ni ninguna base real: todo corrió contra la base local de pruebas, con Telegram simulado. Siguió el mismo camino: la rama, el pipeline en verde, `main` y el tag.

**Acceso a las bases.** Para la prueba de restauración, a pedido mío, ejecutó un solo `pg_dump` contra la base de JCL Sport, de solo lectura, con las credenciales que yo puse en mi `.env`.

- La clave no se mostró.
- No hizo ninguna otra consulta en producción: la verificación fue contra el respaldo, en un PostgreSQL local.
- Antes había intentado conectarse a la base de desarrollo, que resultó pausada.
- Consultó rutas públicas de solo lectura de las instancias (`/salud` y `/manifest.json`).
- En los avisos por Telegram no se conectó a ninguna base real: todo corrió en la base local de pruebas.
- No tuvo acceso a Vercel ni al panel de Supabase. Los commits llevan solo los mensajes que yo dicté; el uso de IA se declara aquí y no en el historial de git.

**Qué pedí.** Que leyera el proyecto completo antes de programar y me presentara un plan, y que trabajara en tres fases con mi aprobación entre cada una: código, base de datos y documentación. Lo pedido salía de la rúbrica:

- labels y estados en el acceso, el POS y el producto;
- `manifest.json`, Service Worker (*network-first* para HTML y *cache-first* para assets, nunca las rutas privadas) y pantalla sin conexión;
- metadatos, Open Graph, favicon, `robots.txt` y la página 404;
- la exportación CSV en `/estadisticas/exportar`;
- un servicio externo con `fetch` nativo y `try/catch`.

**Qué propuso el análisis y acepté.**

- **La página 404 ya existía y estaba conectada**, y el acceso ya tenía sus labels. Se mejoraron en vez de crearse: el 404 en JSON y con `noindex`, y en el acceso la frase animada y el error ligado a los campos.
- ***Network-first* solo para el HTML público.** Casi todo el HTML del sistema es privado y lleva `no-store` desde la semana 8.
- ***Cache-first* con la huella del contenido.** Sin ella, el POS quedaría con JavaScript viejo después de cada despliegue.
- **La política de privacidad actualizada.** El carrito guardado en el navegador nunca se había declarado.
- **En los avisos por Telegram:**
  - el botón «Compartir mi número» en lugar del número escrito, para evitar la suplantación;
  - el secreto del webhook;
  - un bot por instancia, por el límite de un webhook por bot;
  - la casilla solo con bot y solo en ventas nuevas;
  - el párrafo de la política de privacidad;
  - las pruebas de integración del webhook, del cron y del cobro.
- **En las alertas a los administradores** (sección 11):
  - el código de un solo uso en lugar del id del usuario;
  - el enlace con su botón de copiar, sin QR;
  - la alerta de base caída sin cron.

**Lo que corregí en la revisión.**

- **El ayudante de versionado se llama `asset()`**, el nombre estándar, y no `recurso()`.
- **El CSV se rige por período o año fiscal**, con un límite de peso explicado, en lugar de un tope arbitrario de 20 000 filas.
- **Los issues siguen el estilo de los anteriores** y el archivo temporal que los describía se borró.
- **Los commits y el Pull Request van sin la línea de coautoría de la IA.**
- **El defecto de la clave del cobro no se queda como deuda.** La IA lo había anotado como mejora pendiente; le pedí resolverlo antes de cerrar la semana, en un commit aparte y con pruebas que simularan la recarga. El análisis agregó dos cosas que acepté:
  - guardar la clave *antes* de enviar el cobro;
  - que el ajuste automático al stock no la renueve.
- **`.vscode/` fuera del repositorio**, en `.gitignore`.
- **Las dos deudas de idempotencia tampoco se quedan.** La decisión y la instrucción de cada una están en la sección 7. Quedan por revisar en el PR:
  - que la regla «solo los ítems renuevan la clave» alcanza también al cliente, al crédito y al vencimiento, no solo al método de pago;
  - el aviso de venta ya registrada en la vista de éxito, que agregó el análisis.
- **Nada se declara real o de prueba sin confirmarlo conmigo.** La bitácora decía que toda la evidencia era inventada, y las capturas del iPhone son de JCL Sport en producción. Queda como regla para las semanas que siguen.
- **En iOS se instala con Safari, obligatorio**, y en Android con Chrome o el navegador del fabricante. La URL de desarrollo es `andeliza-erp.vercel.app`, no `andeliza-dev`.
- **La prueba de restauración, con JCL Sport.** La IA se detuvo al encontrar pausada la base de desarrollo. Decidí usar JCL Sport solo para el `pg_dump`, de solo lectura.
- **Telegram en lugar de WhatsApp**, y el celular como identificador en una tabla aparte. La decisión y su motivo están en la sección 10.
- **La visión de un solo bot para todos los negocios con *deep linking*** queda documentada en el ADR 004 como evolución, sin programarla ahora.
- **El token del bot de pruebas** lo revoco con BotFather al terminar, porque pasó por la conversación con la IA.

**Qué se verificó.**

1. Las 342 pruebas, en PostgreSQL 15.20 local.
2. Que cada prueba nueva detecta lo que dice cuidar:
   - 29 mutaciones, 29 detectadas;
   - en el arreglo del cobro, 5 de 5 y 1 equivalente explicada;
   - en las dos deudas de idempotencia, 13 de 13.
3. Que los defectos del cobro eran reales:
   - las pruebas nuevas fallaron contra el código original antes de arreglarlo;
   - con el código anterior, cambiar a Tarjeta y reintentar registró dos ventas.
4. En Chromium:
   - después de recorrer pantallas privadas, la caché del Service Worker no tiene ninguna dirección privada;
   - con la red cortada, `/pos` muestra la pantalla sin conexión;
   - con la respuesta del cobro perdida y la página recargada, el reintento no crea una segunda venta;
   - con el cobro en efectivo cortado y el método cambiado a Tarjeta, el reintento devuelve la venta original y no crea otra.
5. En el servidor, sin navegador, dos cobros con la misma clave a la vez: uno registra la venta y el otro devuelve esa misma, sin saltarse un número de factura.
6. Las cabeceras de seguridad en todas las respuestas nuevas, el BOM y la descarga como adjunto del CSV, y el 403 al vendedor ([`verificacion-http.txt`](../evidencias/semana-9/verificacion-http.txt)).
7. El tipo de cambio contra el proveedor real, una sola vez, para la captura del panel; en las pruebas siempre está simulado.
8. La restauración del respaldo de JCL Sport en un PostgreSQL 17.12 local:
   - 65 tablas idénticas fila por fila, y la 66.ª (`vault.secrets`) vacía en el origen;
   - las secuencias y los objetos del esquema, completos;
   - la balanza cuadra.

   Una primera diferencia en 11 tablas resultó ser la zona horaria de la comparación, no del respaldo ([`restauracion-respaldo.txt`](../evidencias/semana-9/restauracion-respaldo.txt)).
9. El panel de inicio en Chromium a 360, 390, 768, 1024 y 1280 px, antes y después del arreglo del desbordamiento (en «Problemas encontrados»).
10. Los avisos por Telegram con el bot real, contra el servidor local ([`telegram-prueba-real.txt`](../evidencias/semana-9/telegram-prueba-real.txt)):
    - el webhook rechaza a quien no trae el secreto;
    - un número escrito o el contacto de otra persona no vinculan, y el contacto propio sí;
    - una venta con la casilla avisa, y su reintento no;
    - `/stop` da de baja;
    - con la base detenida llega la alerta, y no se repite.
11. Las 34 mutaciones de las protecciones nuevas, todas detectadas después de reforzar 4 pruebas.
12. Las alertas a los administradores, con la aplicación real y Telegram simulado (`duenos.test.js`):
    - el vendedor y el supervisor reciben 403;
    - un código válido de un vendedor es rechazado;
    - un id adivinado, un código usado y uno vencido no vinculan;
    - las ventas avisan solo a los administradores vigentes.

    Mutaciones: 24 de 24.

**Lo que reviso yo antes de fusionar.**

1. Leer el diff del PR.
2. Ver el pipeline en verde.
3. En la vista previa de Vercel:
   - instalar la aplicación en Chrome de escritorio, en un celular Android y en un iPhone (la de iPhone ya está hecha, ver la sección 2);
   - cortar el wifi y ver la pantalla sin conexión;
   - cortar el wifi justo al tocar *Cobrar*, recargar y volver a cobrar: en *Facturas* tiene que haber una sola venta;
   - cortar el wifi al cobrar en efectivo, cambiar a Tarjeta y volver a cobrar: una sola venta, con el aviso de que ya estaba registrada;
   - descargar un CSV y abrirlo en Excel;
   - ver la tarjeta del dólar;
   - compartir el enlace en WhatsApp y ver la vista previa.
4. Revisar con un lector de pantalla (NVDA) el acceso y el punto de venta.
5. Después de fusionar, la verificación de [`operacion.md`](../operacion.md#4-verificar-una-instancia) en JCL Sport y Las Flores.

## Qué aprendimos

- **Hacer instalable un ERP es, sobre todo, decidir qué no guardar.** El Service Worker fue más fácil de escribir que de acotar: la lista de lo que nunca se guarda importó más que la de lo que sí.
- ***Cache-first* sin versión es una trampa.** Funciona en la demostración y falla en el segundo despliegue. La huella del contenido lo resuelve sin un paso de compilación.
- **La accesibilidad de lo que dibuja JavaScript solo se comprueba en el navegador.** El HTML que manda el servidor no tiene las filas del carrito ni las de las variantes.
- **Un límite tiene que explicar su causa y dar una salida.** «Más de 20 000 filas» no le dice nada a un dueño; «exporta por año fiscal» sí.
- **Una integración externa tiene que ser prescindible.** Si el servicio de afuera puede tumbar la pantalla, se vuelve un punto de falla del negocio.
- **Escribir el manual de operación encuentra defectos.** Explicar qué hacer sin internet hizo notar que la clave del cobro no sobrevivía a una recarga.
- **La idempotencia tiene dos mitades.** El servidor ya no creaba dos ventas con la misma clave desde la fase 3, pero eso no sirve si el navegador olvida la clave. La protección vale lo que dura su parte más frágil, y en una aplicación instalable esa parte es la página que se recarga.
- **Una deuda «menor» hay que medirla antes de archivarla.** La del método de pago se anotó como un toque de más. Al escribir su prueba resultó que cualquier cambio de método, cliente o crédito duplicaba un cobro que sí había llegado.
- **Una prueba de concurrencia que depende del tiempo no prueba nada.** Si las dos peticiones no coinciden, pasa igual. Bloquear la fila desde otra conexión hace que choquen siempre, y la mutación que quita el manejo del choque lo confirma: solo esa prueba la detecta.
- **Un respaldo que nunca se restauró no está probado.** La prueba encontró dos cosas que el comando solo no dice: los 3 errores esperables fuera de Supabase, y que las imágenes no viajan en el respaldo de la base.
- **Una comparación que falla se entiende antes de corregirla.** Las 11 tablas «distintas» eran la misma hora escrita en otra zona. Ajustar la comparación sin buscar la causa habría escondido un problema real, si lo hubiera habido.

- **Una integración se elige por sus reglas, no por su API.** La API de WhatsApp se programa en una tarde. Las plantillas, el permiso de cada cliente y la verificación del negocio decidían si los avisos llegaban.
- **Un dato que cualquiera puede escribir no identifica a nadie.** El botón de Telegram trae un número verificado: cierra la suplantación sin pedirle nada más al cliente.
- **Las mutaciones encuentran las pruebas que solo prueban un caso.** El número escrito se probaba solo con guion, y la baja con `/stop`, solo en el bot y no en el cobro.

- **Revisar el rol no basta si el identificador se adivina.** El bot comprobaba que la cuenta fuera administradora, pero el atacante elige justo esa cuenta. Lo que protege es que el enlace no se pueda adivinar ni reusar.
- **Una prueba tiene que comprobar que la acción ocurrió.** Una prueba pasó sin cobrar nada porque su sesión estaba cerrada. Exigir el 201 de cada venta la habría delatado desde el principio.

## Lo que falta y deuda declarada

- **La verificación de [`operacion.md`](../operacion.md#4-verificar-una-instancia) después de fusionar**, en JCL Sport y Las Flores. El PR #34 ya pasó el pipeline, se fusionó y cerró #31, #32 y #33.
- **Las verificaciones a mano** de la lista de arriba: la instalación en Chrome de escritorio y en Android (la de iPhone ya se hizo), el lector de pantalla y la vista previa en WhatsApp.
- **Respaldar las imágenes del bucket** de Supabase Storage. El respaldo de la base guarda sus datos, no los archivos.
- **Probar la restauración sobre un proyecto nuevo de Supabase**, que el plan gratuito no permite hoy.
- **Una base de desarrollo activa.** Mientras siga pausada, lo que exige cobrar o anular solo se prueba en las pruebas locales, porque en producción no se hacen ventas de prueba.
- **Corregir el método de pago de una venta ya registrada sin anularla.** Si el primer intento llegó y la caja cambió el método antes de reintentar, la venta queda con el primero (y la pantalla lo avisa). Hoy se anula y se vuelve a cobrar.
- **Compilar el CSS de Tailwind**, que estaba en el plan de esta semana, y con eso una CSP con `script-src`.
- **Íconos por negocio.** Hoy se instalan con la «A» de Andeliza; el nombre y el color sí son del negocio.
- **Una E2E del botón «Exportar CSV»** en el navegador. Hoy se prueba por HTTP.
- **Revocar el token del bot de pruebas** (`@AlertasAndelizaERP_bot`), que pasó por la conversación con la IA. Cada instancia ya tiene el suyo.
- **La prueba final en producción, con los bots reales y sin ventas de prueba**, porque en Las Flores una venta de prueba gasta un número del CAI:
  - un administrador vincula su Telegram desde Mi perfil y recibe la alerta de la siguiente venta real;
  - un cliente que acepta se suscribe con `/suscripcion`, y en su compra la caja marca «Notificar por Telegram»;
  - `/stop` da de baja.

  Así se comprueba también que `waitUntil` de Vercel no corta los avisos que salen después de responder.
- **Un solo bot para todos los negocios con *deep linking***, la evolución del [ADR 004](../decisiones/004-notificaciones-telegram.md).
- **Una E2E de la casilla «Notificar por Telegram».** El servidor está probado; lo que hace `pos.js` se revisó a mano.
- **Los avisos de stock bajo y de facturas vencidas (HU-30)**, que siguen pendientes.
- **Regenerar `docs/db-export.json`** desde una base con las migraciones 10 y 11. Hoy describe las 26 tablas de antes.
- **Una E2E del panel en el celular** que compruebe que la página no se desliza de lado. La medición del arreglo se hizo con un script aparte, y los datos de prueba no traen ventas para dibujar la tabla.
- **Exportar por partes** si algún negocio llegara a pasar de 4 MB en un solo año.
- **La tasa oficial del Banco Central**, si un negocio la necesita para su contabilidad.
- **Sigue la deuda anterior:**
  - un token CSRF por formulario;
  - un límite de intentos por IP;
  - la recuperación por correo;
  - los 18 avisos moderados de Jest;
  - la comisión de las tarjetas;
  - las notas de crédito.

## Evidencia

En [`evidencias/semana-9/`](../evidencias/semana-9/):

| Archivo | Qué contiene |
|---|---|
| `resultado-pruebas.txt` | La salida completa de `npm test -- --verbose` y `npm run test:e2e`, con el nombre de cada una de las 482 pruebas, después de las alertas a los administradores |
| `mutaciones.txt` | Las 29 protecciones rotas a propósito, las 6 mutaciones del arreglo del cobro, las 13 de las dos deudas de idempotencia, las 34 de los avisos por Telegram, las 24 de las alertas a los administradores y la alerta sin cron, y las pruebas que fallaron con cada una |
| `perfil-alertas-telegram.png` | La sección «Alertas de ventas por Telegram» de Mi perfil en el celular, con el enlace de un solo uso generado. Es del servidor local, con un bot ficticio |
| `telegram-prueba-real.txt` | La prueba con el bot real contra el servidor local y la base de pruebas: qué se simuló, las dos vueltas, la causa de las 4 fallas y los mensajes que recibí. Sin el token ni mi chat |
| `suscripcion-telegram.png` y `pos-notificar-telegram.png` | La página `/suscripcion` con el QR del bot de pruebas, y la casilla «Notificar por Telegram» del POS, deshabilitada sin cliente, tomadas del servidor local |
| `verificacion-http.txt` | Lo que muestra cada ruta nueva: manifiesto, `sw.js`, `robots.txt`, `/offline`, favicon, `/salud`, el 404 en HTML y en JSON, los metadatos del acceso, el panel con el tipo de cambio, el CSV (cabeceras y BOM), un año fiscal inválido y el vendedor sin permiso |
| `ventas-anio-fiscal-2026-ejemplo.csv` | Un CSV exportado de la base de pruebas, con el cliente `=HYPERLINK(…)` neutralizado |
| `pantalla-sin-conexion.png` y `pantalla-sin-conexion-celular.png` | La pantalla sin conexión, en escritorio y en celular |
| `pwa-iphone-login.png` y `pwa-iphone-pos.png` | La aplicación de JCL Sport instalada desde Safari en un iPhone, a pantalla completa y sin la barra del navegador: el acceso y el punto de venta |
| `restauracion-respaldo.txt` | La prueba de restauración: herramientas y firma, comandos (con la clave y el host como marcadores), los 3 errores esperados de `pg_restore`, la comparación tabla por tabla y la limpieza |
| `pagina-404.png` | La página 404 propia, sin sesión |
| `estadisticas-exportar-csv.png` | Los filtros de Estadísticas con el selector de año fiscal y «Exportar CSV» |
| `panel-tipo-cambio.png` | El panel de inicio con el dólar de referencia |
| `generar-iconos.ps1` | El script que generó los íconos desde el logo, para poder repetirlo |

Los datos del negocio en la evidencia son inventados (la base de pruebas), salvo las dos capturas del iPhone. En la captura del panel, el dólar de referencia sí es el real del proveedor. Esas son de JCL Sport en producción: muestran el acceso vacío y el catálogo con sus precios, sin datos de clientes, ventas ni usuarios. `restauracion-respaldo.txt` también sale de la base de JCL Sport, pero no trae ninguna fila ni cifra del negocio: solo nombres de tablas, conteos de objetos del esquema y si cada tabla coincidió.

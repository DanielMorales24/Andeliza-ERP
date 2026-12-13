# Seguridad de Andeliza ERP

Andeliza guarda las ventas, la contabilidad, los clientes y las cuentas de dos negocios reales (JCL Sport y Las Flores). En la semana 8 se revisó la aplicación contra las cinco amenazas de OWASP que más pesan en un sistema así. Para cada una se registra qué se revisó, qué se encontró y cómo se cerró. Cada cierre tiene una prueba automática que corre en el pipeline, para que no vuelva a abrirse sin que nadie lo note.

| Qué | Dónde |
|---|---|
| Cabeceras de seguridad | `app.js` |
| Validación de imágenes | `services/storageService.js` |
| Política de privacidad | `/privacidad` (`views/privacidad.ejs`) |
| Cierre de la Data API de Supabase | `db/seguridad.sql` |
| Esquema de la base, sin datos | `docs/db-export.json` (se genera con `db/exportar-esquema.js`) |
| Pruebas de seguridad | `tests/integration/seguridad.test.js`, `auditoria.test.js`, `usuarios.test.js`, `api-supabase.test.js`, `esquema.test.js` y `tests/unit/imagenes.test.js` |
| Permisos por rol | [`docs/permisos.md`](permisos.md) |
| Semana 9: caché del dispositivo (Service Worker) | `public/sw.js`, probado en `tests/unit/sw.test.js` y `tests/e2e/accesibilidad.spec.js` |
| Semana 9: CSV sin fórmulas ejecutables | `utils/csv.js`, probado en `tests/unit/csv.test.js` y `tests/integration/exportacion-externo.test.js` |
| Semana 9: servicio externo (tipo de cambio) | `services/externoService.js`, probado en `tests/unit/externo.test.js` |
| Semana 9: cobro sin duplicados al recargar o al cambiar el método de pago | `public/js/pos.js` (clave del cobro guardada con el carrito), probado en `tests/e2e/cobro-sin-duplicados.spec.js` y, en el servidor, en `tests/integration/cobro-idempotente.test.js` |

## Revisión de las 5 amenazas OWASP

### 1. Acceso roto (OWASP A01:2021)

**Qué revisamos.**

- **Las 111 rutas de la aplicación**, leídas directamente de Express. 104 exigen sesión. Las 7 públicas son `GET /salud`, `GET /privacidad`, `GET` y `POST /login`, `POST /logout`, y `GET` y `POST /recuperar`.
- **El permiso de cada módulo.** Se comprobó que lo exija el servidor (`requirePermiso`) y no solo la pantalla al esconder un botón.
- **La propiedad de los datos.** Cambiar el número de una factura en la dirección no debe dar acceso a una factura ajena.
- **El ciclo de una cuenta:**
  - contraseña provisional;
  - cambio obligatorio;
  - bloqueo tras 5 intentos fallidos durante 15 minutos;
  - cierre de las sesiones abiertas al desactivar a la persona o al cambiarle la contraseña.
- **Los parámetros que eligen una tabla o una columna**, por ejemplo el tipo de documento en Cuentas por cobrar y por pagar.

**Qué encontramos.**

- **El control de acceso de la Fase 7 aguanta:**
  - el vendedor y el contador reciben 403 en Finanzas y al anular facturas;
  - el PDF de una venta ajena responde 404, sin confirmar que existe;
  - una cuenta desactivada pierde su sesión en la siguiente petición.
- **Un hallazgo en `models/cartera.js`.** El tipo de documento se validaba con `columnas[origen]`, y en JavaScript eso también acepta propiedades heredadas de cualquier objeto, como `constructor` o `toString`.
  - En el historial de un documento, el texto de esa propiedad terminaba dentro del SQL como nombre de columna, y la consulta fallaba con un error 500.
  - Al registrar un pago, ese tipo se trataba como si fuera el segundo tipo de documento.
  - No daba acceso a nada que la persona no tuviera ya, porque la ruta igual exige el permiso de Finanzas. Aun así, era una validación que confiaba en algo que no controlaba.

**Cómo lo cerramos.**

- **`models/cartera.js` usa `Object.hasOwn`.** Solo cuentan los tipos de la lista fija (`venta`, `ingreso`, `compra`, `gasto`). Cualquier otro valor responde 422 con «El tipo de documento no es válido.».
- **El quinto flujo completo queda probado de punta a punta** en `tests/integration/usuarios.test.js` (5 pruebas):
  - alta con rol y contraseña provisional;
  - rechazo de contraseñas débiles;
  - cambio obligatorio antes de usar el sistema;
  - solo los permisos del rol;
  - sesión cerrada al desactivar la cuenta.
- **`seguridad.test.js` cubre el PDF ajeno y los tipos de documento inventados.** Esas pruebas se suman a las 8 de `permisos.test.js` de la semana 7.

### 2. Inyección (OWASP A03:2021)

**Qué revisamos.**

- **SQL.** Un barrido automático de `models/`, `controllers/`, `middlewares/`, `utils/`, `services/` y `routes/` encontró:
  - **134 llamadas a `query` en 15 archivos**;
  - **71 plantillas de texto con SQL**;
  - **30 de esas plantillas que interpolan algo con `${…}`.** Se revisó cada interpolación hasta su origen.
- **Los modelos clave:** las 23 consultas de `models/ventas.js` y las 16 de `models/contabilidad.js`.
- **Las funciones de la base.** Se buscó SQL dinámico armado con datos de la persona.
- **HTML (XSS):**
  - cada salida sin escapar (`<%-`) de las vistas EJS;
  - cada `x-html` y `innerHTML` del navegador.
- **Archivos.** Una imagen puede llevar código: un SVG con `onload`, o un HTML renombrado a `.jpg`.

**Qué encontramos.**

- **Ningún dato escrito por la persona se concatena en el SQL.** Todos los valores viajan como parámetros `$1, $2…`. Lo que sí se interpola es siempre del código:
  - nombres de tabla, vista o columna de listas fijas (`cartera.js`, `entidad.js`);
  - listas de columnas constantes (`negocio.js`, `productos.js`);
  - marcas `$n` que genera una función `param()` (`ventas.js`, `contabilidad.js`, `movimientos.js`);
  - la dirección del orden, que solo puede ser `ASC` o `DESC`;
  - `LIMIT` y `OFFSET`, validados como enteros con un máximo de 100 000.
- **Las búsquedas con `LIKE` escapan `%` y `_`.**
- **En la base no hay SQL dinámico con datos de la persona.** El único `EXECUTE` de las migraciones es un texto fijo.
- **El HTML está protegido:**
  - EJS escapa todo lo que se imprime con `<%=`;
  - los `<%-` solo imprimen íconos del código o JSON incrustado con `<` convertido en `<`;
  - el único `x-html` dibuja íconos del código.
- **La subida de imágenes sí tenía huecos:**
  - solo se revisaba el tipo que declaraba el navegador, que se puede falsificar, y nunca el contenido real;
  - se aceptaban hasta 4 MB;
  - el asistente inicial no revisaba el tipo declarado;
  - el nombre del archivo era la hora más 4 bytes aleatorios, en lugar de un identificador único.

**Cómo lo cerramos.**

- **`storageService.validarImagen` revisa cada archivo antes de que salga del servidor:**
  1. el tipo declarado (`req.file.mimetype`) debe ser exactamente `image/jpeg`, `image/png` o `image/webp`;
  2. el peso debe ser menor a 3 MB (3000000 bytes), medido sobre el contenido y no sobre el tamaño declarado;
  3. los primeros bytes deben ser la firma real de ese formato;
  4. el archivo se guarda como `<UUID>.<extensión del tipo validado>`, con `upsert: false`.
- **El nombre original no se usa nunca.**
- **multer corta en 3000000 bytes** en las tres rutas que reciben imágenes: productos, logo en Configuración y logo en el asistente.
- **El logo solo admite PNG y JPG**, porque el PDF no lee WebP.
- **Pruebas:**
  - **`imagenes.test.js` (32).** Cubre SVG y HTML disfrazados, `image/jpg`, mayúsculas, 2999999, 3000000 y 3000001 bytes, el tamaño declarado falso, la unicidad del UUID, y que la validación ocurre antes de contactar a Supabase.
  - **`seguridad.test.js`** prueba por HTTP:
    - la subida del logo;
    - `' OR 1=1 --`, `'; DROP TABLE ventas; --` y un `UNION SELECT` en las búsquedas de facturas y del libro diario, que devuelven cero resultados y dejan intactas tablas y ventas.

### 3. Datos expuestos (OWASP A02:2021)

**Qué revisamos.**

- **Contraseñas.** bcrypt con costo 10 (pgcrypto); nunca se guardan ni se muestran en texto.
- **La cookie de sesión.** Firmada, `HttpOnly`, `SameSite=Lax`, `Secure` en producción y con 12 horas de vida. En producción la aplicación no arranca sin `SESSION_SECRET`.
- **Los secretos.**
  - `.env` está en `.gitignore`.
  - La llave de Supabase Storage solo se usa en el servidor.
  - Las pruebas nunca leen `.env` (semana 7).
- **Los errores.** En producción, un error inesperado no muestra su detalle.
- **Lo que el navegador guarda o envía:**
  - la caché de las páginas con sesión;
  - el encabezado `Referer` hacia otros sitios (Google Fonts, jsDelivr y Tailwind);
  - el uso de HTTPS.
- **Lo que se publica sobre la base.** El esquema para la entrega (`db-export.json`) no debe llevar datos.

**Qué encontramos.**

- **La caché del navegador.** Las páginas con sesión no decían nada sobre caché. En una computadora compartida, como la caja de la tienda, el botón «Atrás» después de cerrar sesión podía volver a mostrar ventas o cuentas guardadas en la caché.
- **El encabezado `Referer`.** Llevaba la ruta completa a otros sitios, y la ruta puede incluir un número de factura.
- **HSTS.** La aplicación no enviaba `Strict-Transport-Security`, así que dependía de lo que agregara la plataforma.
- **La política de privacidad.** No existía una que dijera qué datos se guardan y para qué.

**Cómo lo cerramos.**

- **`Cache-Control: no-store`** en toda respuesta con sesión.
- **`Referrer-Policy: strict-origin-when-cross-origin`.** A otros sitios solo se envía el dominio.
- **`Strict-Transport-Security: max-age=31536000`**, solo cuando la petición llegó por HTTPS. Por HTTP el navegador lo ignoraría de todas formas, y así no afecta el desarrollo local.
- **La política de privacidad publicada en `/privacidad`.** Es pública y se enlaza desde la pantalla de acceso y desde el pie de página. Cubre:
  - el responsable, con los datos de contacto que el negocio llenó en Configuración;
  - qué datos se guardan y para qué;
  - con quién se comparten (Supabase y Vercel);
  - cómo se protegen;
  - la cookie;
  - cuánto tiempo se conservan;
  - los derechos de las personas.
- **`db/exportar-esquema.js` solo consulta el catálogo de PostgreSQL**, dentro de una transacción de solo lectura. `esquema.test.js` comprueba que el JSON no trae el nombre del negocio, ni productos, ni clientes, ni hashes de contraseñas.

### 4. Configuración insegura (OWASP A05:2021)

**Qué revisamos.**

- **Las cabeceras HTTP** de las respuestas.
- **La configuración de Supabase.** Qué expone su Data API (REST y GraphQL), que Supabase publica para el esquema `public` con los roles `anon` y `authenticated`.
- **Las vistas de la base.**
- **Lo que viene de fábrica:**
  - las credenciales del seed;
  - CORS;
  - el encabezado `X-Powered-By`.

**Qué encontramos.**

- **Ninguna cabecera de seguridad.** La aplicación no enviaba ninguna y sí anunciaba `X-Powered-By: Express`. Cualquier sitio podía mostrarla dentro de un marco (*clickjacking*).
- **La Data API de Supabase estaba abierta** (el hallazgo más serio de la semana). Las tablas no tenían seguridad por filas (RLS); el bloque para activarla estaba comentado en la migración 01. Supabase les da a `anon` y `authenticated` todos los permisos sobre `public`.
  - **Cómo se comprobó.** Se imitó esa configuración en PostgreSQL 15, con la aplicación entrando como dueña de las tablas, sin ser superusuario. Quien tuviera la llave pública del proyecto pudo:
    - leer los 4 usuarios con sus hashes;
    - borrar filas;
    - **darse de alta como administrador** llamando a `crear_usuario` por la API.
  - **Qué tan expuesto estaba en la práctica.** La aplicación nunca publica esa llave: el servidor usa `DATABASE_URL` y la llave secreta. Pero Supabase considera pública la llave `anon`, y su *Security Advisor* marca esta configuración como error.
- **Las vistas `v_cxc` y `v_cxp`** se ejecutaban con los permisos de su dueño. Aun con RLS, habrían servido de atajo para leer la cartera.
- **Lo que ya estaba bien:**
  - el seed de producción no trae contraseña (`CAMBIAR_ESTA_CLAVE_ANTES_DE_EJECUTAR`) y obliga a cambiar la temporal;
  - no hay CORS: solo el mismo origen puede llamar a la API de la aplicación.

**Cómo lo cerramos.**

- **Las cabeceras de `app.js`.** Se envían en todas las respuestas, incluidos los archivos estáticos, los JSON, los errores y los PDF:

  | Cabecera | Valor | Para qué |
  |---|---|---|
  | `X-Content-Type-Options` | `nosniff` | El navegador respeta el tipo declarado y no ejecuta como script lo que no lo es |
  | `X-Frame-Options` | `DENY` | Nadie puede mostrar la aplicación dentro de un marco (la aplicación no usa marcos) |
  | `Content-Security-Policy` | `frame-ancestors 'none'; base-uri 'self'; object-src 'none'; form-action 'self'` | Lo mismo para navegadores modernos, y sin `<base>`, `<object>` ni formularios hacia otros dominios |
  | `Referrer-Policy` | `strict-origin-when-cross-origin` | A otros sitios solo se envía el dominio |
  | `Permissions-Policy` | `camera=(), microphone=(), geolocation=(), payment=(), usb=()` | La aplicación no usa esas funciones del navegador |
  | `Strict-Transport-Security` | `max-age=31536000` | Solo por HTTPS: el navegador recuerda un año usar HTTPS |

  `X-Powered-By` ya no se envía.

- **`db/seguridad.sql` cierra la Data API** sin cambiar nada de lo que usa la aplicación:
  1. activa RLS en todas las tablas, sin políticas (26 en la semana 8; la de los avisos, de la semana 9, trae además su propio RLS en la migración 10);
  2. pasa las vistas a `security_invoker`;
  3. quita todo permiso a `anon` y `authenticated`, también para los objetos que se creen después;
  4. deja las funciones del sistema solo para su dueño.

  Antes de cambiar nada, se detiene si quien lo ejecuta no es dueño de las tablas.
- **Cómo se verificó `seguridad.sql`** con la misma imitación de Supabase:
  - **Después de aplicarlo**, las cuatro operaciones de antes dieron «permission denied».
  - **La aplicación sigue igual**: 165 pruebas de Jest (todas menos las 6 que necesitan crear un rol de prueba) y la E2E pasaron conectadas con el mismo usuario no superusuario.
  - **Se puede repetir** sin errores.
  - **Con otro usuario** se detiene sin cambiar nada.

  El pipeline lo aplica en cada corrida. `api-supabase.test.js` (6 pruebas) imita el rol `anon` con los permisos de Supabase y comprueba que no lee ninguna fila, que las vistas no sirven de atajo y que no puede escribir ni ejecutar funciones.
- **`seguridad.test.js` comprueba cada cabecera** en 8 tipos de respuesta, y que HSTS solo aparece por HTTPS.

### 5. Componentes vulnerables (OWASP A06:2021)

**Qué revisamos.**

- **`npm audit`**, completo y solo producción (`--omit=dev`), el 30 de noviembre de 2026. El proyecto tiene 9 dependencias de producción y 3 de desarrollo: 470 paquetes en total, 136 de producción y 334 de desarrollo.
- **Lo que se carga desde un CDN:**
  - Tailwind;
  - Alpine.js;
  - Chart.js;
  - Google Fonts.

**Qué encontramos.**

- **Producción: 0 vulnerabilidades.**
- **Desarrollo: 18 avisos de severidad moderada, 0 altos y 0 críticos.** Los 18 vienen de solo dos avisos, en paquetes internos de Jest 30.5.2 (que ya es la versión más reciente):
  - `glob`: [GHSA-3g3m-2fjr-6pw4](https://github.com/advisories/GHSA-3g3m-2fjr-6pw4);
  - `minimatch`: [GHSA-g3hv-75wg-m249](https://github.com/advisories/GHSA-g3hv-75wg-m249).

  Los dos solo importan si un atacante controla los patrones de búsqueda de archivos, y Jest solo usa los del proyecto. Además, no llegan a Vercel.
- **Las salidas que ofrece `npm audit` no sirven aquí:**
  - `npm audit fix --force` instalaría Jest 29, un cambio que rompe;
  - `npm audit fix` no corrige nada (solo agrega binarios opcionales).
- **Alpine.js se cargaba como `alpinejs@3.x.x`.** Cada visita podía traer una versión nueva que nunca pasó por las pruebas.

**Cómo lo cerramos.**

- **Alpine.js queda fijo en `alpinejs@3.17.5`**, la versión que ya se estaba sirviendo; la E2E pasa con ella. Chart.js ya estaba fijo en 4.4.7.
- **El pipeline tiene un paso nuevo:** `npm audit --omit=dev --audit-level=high`. Falla si una dependencia de producción tiene una vulnerabilidad alta o crítica.
- **No se fuerza la corrección de las 18 moderadas de Jest.** Queda anotado para actualizar cuando Jest publique una versión con `glob` y `minimatch` corregidos.

## Semana 9: lo nuevo, revisado con la misma lista

La semana 9 agregó cuatro superficies que no existían:

- **Algo que se guarda en el dispositivo:** el Service Worker de la aplicación instalable.
- **Un archivo con datos que sale del sistema:** la exportación CSV.
- **Una conexión a un servicio de afuera:** el tipo de cambio.
- **Dos rutas públicas sin sesión y datos que salen hacia Telegram:** el bot de los avisos y el monitoreo ([ADR 004](decisiones/004-notificaciones-telegram.md)). Su tabla está más abajo.

Cada una se revisó con las mismas amenazas antes de darla por terminada, y cada cierre tiene su prueba. Todas las protecciones de esta tabla se rompieron a propósito una por una, y las pruebas lo detectaron (29 de 29; 5 de 5 en la corrección del cobro y 13 de 13 en sus dos deudas, ver [pruebas](pruebas.md#5-cómo-se-sabe-que-las-pruebas-detectan-errores)).

| Amenaza | Qué podía salir mal | Cómo se cerró | Prueba |
|---|---|---|---|
| **Datos expuestos (A02)**: la caché del dispositivo | Un Service Worker que guarda «todo el HTML» habría dejado ventas, clientes y cuentas en la computadora de la caja, justo lo que la semana 8 cerró con `no-store` | Tres candados en `public/sw.js`: (1) solo se guardan los recursos estáticos y una lista blanca de páginas públicas (`/offline`, `/privacidad`); (2) las rutas de los módulos están además en una lista negra que manda sobre todo; (3) nunca se guarda una respuesta `no-store` o `private`, redirigida, distinta de 200 u opaca. Un módulo nuevo queda fuera de la caché aunque nadie lo agregue a la lista negra | `sw.test.js` (48 pruebas, incluida una que exige que cada módulo de `modulos.js` esté en la lista negra) y la E2E, que recorre pantallas privadas y revisa el *Cache Storage* del navegador |
| **Acceso roto (A01)**: el CSV | Que alguien sin permiso descargue todas las ventas con clientes y márgenes | La ruta exige `estadisticas.ver`, igual que la pantalla y el PDF. Sin sesión, al acceso | El vendedor recibe 403; sin sesión, 302 al acceso |
| **Inyección (A03)**: fórmulas en el CSV | Un cliente llamado `=HYPERLINK("http://…")` se convertiría en un enlace activo, o en un comando, en la computadora del contador que abre el archivo | Todo texto que empieza con `=`, `+`, `-`, `@`, tabulador o retorno sale con un apóstrofo delante (recomendación de OWASP para *CSV Injection*). Los números no se tocan: un margen negativo sigue siendo número | `csv.test.js` y una venta real con ese cliente en `exportacion-externo.test.js` |
| **Inyección (A03)**: la página 404 | La 404 nueva muestra la dirección pedida | Se escribe escapada (EJS `<%= %>`) | Una dirección con `"><b>` no aparece como HTML |
| **Configuración (A05)** | Respuestas nuevas sin las cabeceras de la semana 8 | El middleware de `app.js` va antes de todo, así que el manifiesto, `sw.js`, `robots.txt`, `/offline` y el CSV llevan las mismas cabeceras. El CSV además va con `private, no-store` | `pwa-seo.test.js` y `exportacion-externo.test.js` |
| **Servicio externo (A08 y A10)** | Que una respuesta rara rompa el panel, que el proveedor lento lo cuelgue, que la dirección se pueda manipular o que se envíen datos | La dirección es fija (variable de entorno, nunca algo que mande la persona), así que no hay *SSRF*. Se valida la respuesta (`result: success` y una tasa numérica mayor que cero). Tiene 3 s de límite y un `try/catch` en todo el camino: ante cualquier falla, `null` y el panel sale igual. La consulta no lleva ningún dato. La tarjeta dice que el valor es referencial | `externo.test.js` (24 pruebas: 500, JSON roto, tasa inválida, sin red, 3 s de espera, una falla inesperada) y el panel con el proveedor caído o colgado |
| **Diseño inseguro (A04)**: el cobro reintentado después de recargar o de cambiar el método de pago | Una venta que llegó al servidor sin que la caja se enterara (se cayó la red) se cobraba otra vez al recargar la página o al cambiar el método de pago antes de reintentar: una venta fantasma, con el dinero contabilizado dos veces y el stock descontado dos veces | La clave del cobro se guarda con el carrito antes de enviarlo y se recupera al recargar (`public/js/pos.js`). El servidor ya devolvía la venta existente ante una clave repetida (índice único de `clave_cliente`). El ajuste automático al stock no cambia la clave, y tampoco cambiar el método de pago, el cliente o el crédito. Solo cambia cuando la persona cambia los productos o las cantidades, o cuando el cobro termina bien | `cobro-sin-duplicados.spec.js` (5 E2E: la respuesta se pierde después de registrar la venta; se recarga o se cambia el método y se reintenta; se cuentan las ventas en la base) y `cobro-idempotente.test.js` (4 por HTTP: la clave repetida seguida, con otro método, sin stock y dos cobros a la vez) |
| **Disponibilidad** | Un CSV de todo el historial más pesado que lo que deja responder Vercel (4.5 MB) habría dado un error genérico o una respuesta cortada | Antes de enviarlo se mide: si pasa de 4 000 000 bytes, un 422 pide exportar por año fiscal o con un rango más corto. No se cortan filas en silencio | Con el límite bajado a 300 bytes, el 422 con el mensaje exacto y nada en la auditoría |

**Dos notas más.**

- **Las direcciones de Open Graph** salen de la cabecera `Host` de la petición. Solo se le devuelven a quien hizo esa misma petición, y escapadas. `URL_PUBLICA` las fija si se prefiere ([operación](operacion.md#2-variables-de-entorno)).
- **La política de privacidad** se actualizó para no prometer algo distinto de lo que hace el sistema. Ahora declara:
  - la consulta del tipo de cambio, que no lleva datos;
  - la copia de archivos públicos que guarda el navegador;
  - el carrito del punto de venta, que se guarda en el navegador hasta 12 horas y que ya existía sin estar declarado.
  - desde los avisos por Telegram, y solo en la instancia que los usa: qué se guarda, qué sale hacia Telegram y cómo darse de baja.

**Los avisos por Telegram y el monitoreo**, revisados con la misma lista:

| Amenaza | Qué podía salir mal | Cómo se cerró | Prueba |
|---|---|---|---|
| **Suplantación (A07)** | Con el número escrito a mano, cualquiera podía poner el celular de otro cliente y recibir los avisos de sus compras, o averiguar quién es cliente del negocio | Solo vincula el botón «Compartir mi número»: Telegram entrega el número verificado de la cuenta, y el bot exige que el contacto sea de quien escribe (`contact.user_id = from.id`). Un número escrito o el contacto de otra persona reciben la explicación | `telegram.test.js`: número escrito, contacto de otro y contacto propio |
| **Acceso roto (A01)** | Que alguien llame al webhook haciéndose pasar por Telegram, o use el monitoreo para sondear la instancia | El webhook exige el secreto que se registró en Telegram (`X-Telegram-Bot-Api-Secret-Token`), y el monitoreo, `CRON_SECRET`. Los dos se comparan en tiempo constante (`utils/secretos.js`). Sin la variable, la ruta no existe (404): nunca queda abierta por olvido | 404 sin configurar, 401 sin el secreto o con otro, y la base no se consulta |
| **Datos expuestos (A02)** | Un aviso con más de lo necesario, o datos en los logs | El aviso lleva el negocio, el comprobante, la fecha y el total: ni productos ni vendedor. El token no aparece en ningún log (va dentro de la dirección de la API), y el teléfono tampoco. La tabla nueva trae su RLS y quita los permisos de la Data API en la propia migración | La prueba revisa que el aviso no tenga productos ni vendedor, y que el token no salga en el motivo ni en el log; la migración 10 se prueba sola contra un rol `anon` |
| **Inyección (A03)** | Un nombre con `*`, `_` o `<` cambiando el mensaje, o un usuario de bot raro en el enlace del QR | Los mensajes van como texto plano, sin `parse_mode`. El usuario del bot se valida con el formato de Telegram antes de armar el enlace. Todo el SQL va parametrizado | Texto con `*` y `<b>` sin `parse_mode`; `/suscripcion` responde 404 con `javascript:alert(1)` como usuario |
| **Acceso roto (A01)**: las alertas de ventas | Que un vendedor vincule su Telegram y reciba las ventas de todo el negocio | Solo el rol administrador ve la sección de Mi perfil, y `requireAdmin` lo exige en el servidor (403 y auditoría). El rol se vuelve a comprobar al vincular y en cada envío: quien deja de ser administrador deja de recibirlas | 403 al vendedor y al supervisor; un código válido de un vendedor rechazado; sin alertas a un vendedor con chat guardado ni a un administrador degradado o inactivo |
| **Identificación (A07)**: el enlace del dueño | Con el id del usuario en el enlace (`/start dueno_1`), cualquiera recibiría las ventas: el id es consecutivo y el bot, público | El enlace lleva un código aleatorio (24 bytes) que vence en 15 minutos y se gasta al primer uso. En la base va su huella SHA-256. No se dibuja como QR, para no mandarlo a un servicio externo | Ids adivinados, un código usado, uno vencido y uno reemplazado no vinculan |
| **Disponibilidad** | Que Telegram lento frene la caja, o que la base colgada deje el monitoreo esperando | El aviso sale después de responder, con 3 s de límite, y una falla no toca la venta. A Telegram el webhook siempre le responde 200, para que no reintente sin fin. El monitoreo corta a los 5 s y alerta como máximo cada 30 minutos | Telegram caído o que responde 403, la base caída al vincular, y la base colgada |

## Declaración de los 5 Flujos Completos

Cada flujo se recorre de punta a punta, deja su asiento contable o su registro de auditoría cuando corresponde, y tiene sus propias pruebas automáticas.

| Flujo | Pantalla (URL) | Archivo de código principal | Lógica en la base | Pruebas |
|---|---|---|---|---|
| Flujo 1: Venta en el punto de venta (agregar productos, elegir cómo paga, cobrar y comprobante) | `/pos` | `controllers/pos.js` | `crear_venta`, `contabilizar_venta` (Caja o Bancos según el método) | `e2e/flujo-venta.spec.js`, `e2e/cobro-sin-duplicados.spec.js`, `integration/dinero-ventas.test.js`, `integration/cobro-idempotente.test.js` |
| Flujo 2: Anulación de factura con contrapartida (stock de vuelta, partida invertida y auditoría) | `/facturas` | `controllers/facturas.js` | `anular_venta` | `integration/anulacion.test.js`, `integration/auditoria.test.js` |
| Flujo 3: Registro y pago de gasto (pagado o por pagar, pagos parciales y anulación) | `/finanzas/movimientos` | `controllers/movimientos.js` | `registrar_gasto`, `registrar_pago_proveedor`, `anular_gasto` | `integration/gastos.test.js` |
| Flujo 4: Venta al crédito y cobro (cuentas por cobrar, abonos y su anulación) | `/finanzas/cxc` | `controllers/cartera.js` | `registrar_abono_cliente`, `anular_abono_cliente`, vista `v_cxc` | `integration/dinero-ventas.test.js`, `integration/anulacion.test.js` |
| Flujo 5: Alta de usuario con rol y primer acceso (contraseña provisional, cambio obligatorio y permisos del rol) | `/configuracion/usuarios` | `controllers/configuracion.js` | `crear_usuario`, `autenticar_usuario`, `cambiar_contrasena` | `integration/usuarios.test.js`, `integration/permisos.test.js` |

## Bitácora de auditoría

La tabla `auditoria` y la función `registrar_auditoria` están operativas. `auditoria.test.js` (10 pruebas) lo comprueba contra la base:

| Acción | Quién la anota | Qué guarda |
|---|---|---|
| Inicio de sesión correcto (`login`) | `autenticar_usuario` en la base | Usuario, fecha y hora, IP |
| Contraseña incorrecta o usuario inexistente (`login_fallido`) y bloqueo de la cuenta (`cuenta_bloqueada`) | `autenticar_usuario` | Usuario (si existe) o el nombre que se intentó, IP |
| Cierre de sesión (`logout`) | `controllers/auth.js` | Usuario, IP |
| Anulación de una factura (`anular_venta`) | `anular_venta` en la base | Número, total, motivo, partidas y stock devuelto |
| Cambios de configuración (`actualizar_negocio`, `actualizar_paleta`, `actualizar_regional`, `actualizar_catalogo`, `activar_sar`/`desactivar_sar`) | `controllers/configuracion.js` | Qué cambió y quién lo cambió |
| Acceso denegado (`acceso_denegado`) | `middlewares/auth.js` | Ruta que se intentó abrir, usuario, IP |
| Exportación de estadísticas en PDF (`exportar_estadisticas`) y en CSV (`exportar_estadisticas_csv`, semana 9) | `controllers/estadisticas.js` | Quién, cuántas ventas (CSV), el período o el año fiscal, IP |

**La bitácora no se puede alterar.** Un disparador de la base (`trg_auditoria_inmutable`, migración 05) rechaza todo `UPDATE` y `DELETE`, y la prueba lo confirma. Se consulta en *Configuración → Auditoría*.

## Token de propiedad

`views/partials/head.ejs` incluye `<meta name="verification" content="LEARN-CAP-0F81B0C6">`. Las tres plantillas de página (`main`, `auth` y `onboarding`) usan ese encabezado, así que el token está en todas las páginas, empezando por la de acceso. `seguridad.test.js` lo comprueba en la página de acceso, en una página con sesión, en `/privacidad` y en la página de error 404.

## Cómo verificarlo

```bash
# Cabeceras en producción (cambia la dirección por la de la instancia)
curl -sI https://<instancia>.vercel.app/login | grep -iE "x-content-type|x-frame|content-security|referrer|permissions|strict-transport"

# Token y política de privacidad
curl -s https://<instancia>.vercel.app/login | grep -o 'LEARN-CAP-0F81B0C6'
curl -s -o /dev/null -w "%{http_code}\n" https://<instancia>.vercel.app/privacidad      # 200

# Semana 9: aplicación instalable, buscadores y errores (todo con las mismas cabeceras)
curl -sI https://<instancia>.vercel.app/manifest.json | grep -iE "content-type|x-frame|cache-control"
curl -s https://<instancia>.vercel.app/robots.txt
curl -s -H "Accept: application/json" https://<instancia>.vercel.app/no-existe   # {"error":"No se encontró lo que buscas."}

# Dependencias
npm audit                     # todas (las 18 moderadas de Jest)
npm audit --omit=dev          # solo producción: 0 vulnerabilidades

# Pruebas (necesitan la base local andeliza_test, ver docs/pruebas.md)
npm test && npm run test:e2e
```

En Supabase, *Advisors → Security Advisor* deja de mostrar «RLS Disabled in Public» después de ejecutar `db/seguridad.sql`.

## Deuda declarada

- **Una política de contenido completa (`script-src`).** Tailwind se compila en el navegador desde su CDN, y Alpine.js evalúa expresiones. Una política que limite los scripts exige compilar los estilos y usar la versión de Alpine compatible con CSP. Por ahora la CSP cubre marcos, `<base>`, `<object>` y formularios.
- **Tailwind desde su CDN sin versión fija.** Se resuelve con el mismo cambio: compilar los estilos.
- **Un token CSRF por formulario.** Hoy protegen la cookie `SameSite=Lax` (otro sitio no puede enviar un formulario con la sesión) y que las acciones de las pantallas son `fetch` con JSON (otro origen no puede hacerlas sin CORS). Un token agregaría una tercera barrera.
- **Un límite de intentos por IP.** El bloqueo actual es por cuenta. Probar muchas cuentas desde una misma dirección no se frena.
- **Recuperación de contraseña por correo.** Hoy el código de recuperación lo da un administrador.
- **Los 18 avisos moderados de Jest**, hasta que Jest publique la corrección.

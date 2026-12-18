# Bitácora de la semana 10: lanzamiento

**Periodo:** 14 al 20 de diciembre de 2026  ·  **Horas dedicadas:** 16  ·  **Release:** [`semana-10`](https://github.com/DanielMorales24/Andeliza-ERP/releases/tag/semana-10)

**Meta.** Lanzamiento: cerrar el producto completo. El piso técnico ya estaba cumplido (27 tablas, 4 roles, más de 6 flujos completos, aplicación instalable, notificaciones, seguridad y CI/CD). Esta semana fue de documentación, presentación y preparación de la defensa. El único cambio de código fue el rediseño del cobro en el punto de venta (sección 7): cambia la pantalla, no lo que se registra ni el servidor.

**Entregas:**

- La verificación de los avisos por Telegram en la instancia de desarrollo, contra su base real.
- El [manual de usuario](../manual.md) por rol, con preguntas frecuentes.
- La [presentación](../../public/presentacion.html) en una sola página, publicada en https://andeliza-erp.vercel.app/presentacion.html.
- El [recorrido guiado](../recorrido-guiado.md) para la sustentación.
- El README al día, el plan cerrado y `docs/db-export.json` regenerado con las 27 tablas.
- El rediseño del cobro en el punto de venta: el carrito limpio y un asistente paso a paso, con sus pruebas, en la rama `feature/pos-cobro-asistente`.

## Qué hicimos

### 1. Verificación de Telegram en desarrollo

Antes de documentar, revisé que el código respalda lo que probé a mano en ANDELIZA DEMO, la instancia de desarrollo, que volvió a estar activa esta semana. El detalle está en [`verificacion-telegram-dev.txt`](../evidencias/semana-10/verificacion-telegram-dev.txt).

**Cómo distingue la base a un dueño de un cliente.** Están en tablas distintas, a propósito: el personal y los clientes no se mezclan.

| | Dónde se guarda | Cómo se busca al cobrar | Filtro |
|---|---|---|---|
| **Dueño** | `usuarios.telegram_chat_id` (migración 11) | `chatsDeAdministradores()`: todos los usuarios con chat | Rol de fábrica `admin`, rol activo y cuenta activa. Se comprueba al vincular **y otra vez en cada envío** |
| **Cliente** | `telegram_suscriptores` (`telefono`, `chat_id`, `activo`, migración 10) | `chatDe(telefono)`: el chat activo del teléfono del cliente de la venta | Solo si la caja marca «Notificar por Telegram». El teléfono se normaliza (solo dígitos, con 504 si tiene 8) |

**El dueño.**

- El código es aleatorio, de 32 caracteres, sirve una vez y vence en 15 minutos. Viaja en `https://t.me/AlertasAndelizaERP_bot?start=dueno_<código>` y en la base solo queda su huella SHA-256.
- La ruta exige el rol en el servidor: el vendedor recibe 403 y ni siquiera ve la sección en Mi Perfil.
- Mi prueba a mano quedó en la auditoría de desarrollo: generé el enlace, el chat se vinculó 5 segundos después y la venta INT-000003 me llegó como «💰 Nueva venta: INT-000003 - L 172.50».
- En esta sesión se cobró la venta INT-000004 **como vendedor**, a Consumidor Final. Telegram aceptó un solo mensaje, «💰 Nueva venta: INT-000004 - L 862.50», el del único administrador vinculado.

**El cliente.** El webhook se probó con las mismas actualizaciones que manda Telegram, desde un chat inventado, contra el servidor local conectado a la base de desarrollo. Pasaron las 15 comprobaciones:

- **El secreto del webhook:** sin él, o con uno equivocado, la respuesta es 401.
- **Qué se guarda:** solo el número propio de un cliente registrado. Un número escrito a mano, el contacto de otra persona o un número que no es de ningún cliente no se guardan.
- **Al cobrar:** la caja encuentra la suscripción («en_camino»); con Consumidor Final, no («sin_telefono»).
- **`/stop`:** deja la fila inactiva, sin borrarla.
- **El rol del dueño:** un código de una cuenta que no es administradora se rechaza y queda en la auditoría. Con un vendedor que tenga un chat guardado, el envío solo va a los administradores.

Al terminar, la base quedó como estaba: sin suscripciones de prueba y con un solo usuario vinculado.

### 2. Manual de usuario

[`docs/manual.md`](../manual.md), escrito para dueños de pymes que no son técnicos, en español formal y sin jerga.

- **Lo básico para todos:** qué se necesita, cómo entrar, el bloqueo por intentos, el menú y qué ve cada rol.
- **Una sección por rol** (administrador, vendedor, supervisor y contador), con lo que ve al entrar y sus tareas más comunes paso a paso.
- **Preguntas frecuentes:** recuperar la contraseña, instalar la aplicación, vincular Telegram (dueño y cliente), qué pasa sin internet, exportar a Excel, anular una factura y por qué no aparece un módulo.
- **Un glosario corto:** CAI, comprobante interno, kit, variante, asiento, anular y auditoría.

Cada nombre de botón y de pantalla se copió de las vistas, no de memoria. Por ejemplo, el botón para vincular Telegram se llama **«Generar enlace para vincular»** («Vincular otro Telegram» si ya hay uno). Las capturas son de `docs/evidencias/`, las nuevas de ANDELIZA DEMO.

### 3. Presentación

[`public/presentacion.html`](../../public/presentacion.html), en `public/` para que Express la sirva en `/presentacion.html` (desde `docs/` daría 404).

- **Un solo archivo autocontenido:** CSS en el `<head>`, sin CDN y sin una sola línea de JavaScript.
- **Las 8 secciones:** problema, solución, funcionalidades, arquitectura, tecnologías, manual de uso resumido, cliente y autor.
- **1683 palabras** de contenido visible, sin contar los diagramas.
- **Cinco visuales:**
  - dos diagramas en SVG: la arquitectura y qué pasa al cobrar una venta;
  - tres capturas de ANDELIZA DEMO incrustadas en base64 (el panel, la venta registrada y las estadísticas).
- **Enlaces** a la aplicación y al repositorio, y el token `LEARN-CAP-0F81B0C6` en la portada y en el pie.
- **La paleta del proyecto:** verde bosque `#1B4332`, menta `#D8F3DC` y blanco crema `#FDFBF7`.
- **Comprobado en local** con un navegador real, en 1280 y en 390 píxeles de ancho: 200, sin desborde horizontal, sin errores en la consola y sin ninguna petición a otro dominio.

### 4. Recorrido guiado

[`docs/recorrido-guiado.md`](../recorrido-guiado.md), el guion para el docente en ANDELIZA DEMO:

1. el acceso;
2. una venta en `/pos` (Botella deportiva 750 ml, L 172.50 con impuesto);
3. su anulación en `/facturas`;
4. las estadísticas y la exportación CSV en `/estadisticas`.

Cada paso dice qué hacer y qué se debe ver, con un plan B si algo no sale. Lista las cuatro cuentas de demostración con su rol; **las contraseñas no están en el documento**, se entregan aparte.

### 5. README, plan y esquema exportado

- **README:**
  - la presentación, el manual y el recorrido al principio, junto al token;
  - las tres instancias (desarrollo, JCL Sport y Las Flores);
  - Node.js 24;
  - las 482 pruebas;
  - la semana 10;
  - la estructura del repositorio y los enlaces a toda la documentación.
- **[`plan.md`](../plan.md):** la semana 10, cerrada.
- **[`db-export.json`](../db-export.json):** regenerado desde la base de desarrollo. Tiene 27 tablas, entre ellas `telegram_suscriptores`, las cuatro columnas `telegram_*` de `usuarios` y `generado_at` del 17 de diciembre. Ver «Problemas encontrados», punto 2.

### 6. El piso técnico, cerrado

| Requisito | Cómo se cumple | Dónde se ve |
|---|---|---|
| 26 tablas o más | 27 tablas en PostgreSQL, con RLS en todas | [`db-export.json`](../db-export.json), [`modelo-datos.md`](../modelo-datos.md) |
| 4 roles | Administrador, supervisor, vendedor y contador, con 28 permisos por módulo y acción | [`permisos.md`](../permisos.md) |
| 6 flujos completos o más | Venta con factura y asiento; venta a crédito y abono; anulación con contrapartida; compra de inventario y pago al proveedor; gasto y su pago parcial; recuperación de contraseña con código; avisos por Telegram | [`manual.md`](../manual.md), [`seguridad.md`](../seguridad.md) |
| Aplicación instalable | Manifiesto por negocio, Service Worker y pantalla sin conexión | [`operacion.md`](../operacion.md#5-aplicación-instalable-y-caché-del-dispositivo) |
| Notificaciones | Avisos al cliente, alertas al dueño y alerta de base caída por Telegram | [ADR 004](../decisiones/004-notificaciones-telegram.md), [ADR 005](../decisiones/005-alertas-duenos-telegram.md) |
| Seguridad | Revisión OWASP, permisos en el servidor, bcrypt, RLS, cabeceras y auditoría de solo agregar | [`seguridad.md`](../seguridad.md) |
| CI/CD | Pruebas en cada push (Node 20 y 24, PostgreSQL 15), despliegue automático en Vercel y revisión de salud programada | [`ci.yml`](../../.github/workflows/ci.yml), [`cron-salud.yml`](../../.github/workflows/cron-salud.yml) |
| Historial | 71 commits en 25 días distintos en `main` al publicar la documentación; con el rediseño del POS, 74 en 26 días en la rama `feature/pos-cobro-asistente` | `git rev-list --count HEAD` |

### 7. El cobro del punto de venta, rediseñado

**Qué se pidió.** El carrito del POS mostraba todo a la vez: el método de pago, «Dejar pendiente de pago», «Notificar por Telegram», los productos y los totales. La idea fue dejar el carrito limpio y llevar esas opciones a un asistente centrado que se abre con «Cobrar». Es un rediseño de la interfaz, no de la funcionalidad: sin cambiar el servidor, la base ni otros módulos, y conservando la clave del cobro y la auditoría.

**Cómo quedó.**

- El carrito tiene el cliente, los productos, las cantidades, los totales, «Cobrar» y «Cotización en PDF».
- «Cobrar» abre un modal, a pantalla completa en el celular, con el avance «Paso N de M»:
  1. **¿Cómo paga el cliente?** Contado o Crédito.
  2. Contado: **¿Con qué paga?**, y cada método dice si el dinero entra a Caja o a Bancos. Crédito: **¿Cuándo vence?**, opcional.
  3. **¿Avisar al cliente por Telegram?** Solo si la instancia tiene bot y la venta tiene cliente; viene marcado «No».
- El último paso registra la venta y el mismo modal muestra el comprobante.
- Lo que llega a `POST /pos/cobrar` no cambió. La clave del cobro se sigue creando en el primer intento: abrir, cerrar o volver atrás en el asistente no la toca.
- Accesible: diálogo con nombre, foco atrapado, Escape, flechas para elegir y el resto de la pantalla inerte. Las animaciones respetan «reducir movimiento».

**Qué se ajustó o se descartó del pedido.** Antes de implementar, la IA explicó el flujo actual y preguntó lo que el pedido no resolvía. Las cuatro primeras filas las decidí al responder; la quinta, después de ver la primera entrega; la sexta cae con la primera.

| Del pedido | Qué se hizo | Por qué |
|---|---|---|
| «Sí» en Telegram redirige a `/suscripcion` | La venta se registra con el aviso pedido. Si el cliente no está suscrito, el comprobante ofrece «Mostrar el QR para suscribirse» en otra pestaña | La casilla avisaba a un cliente **ya suscrito**; `/suscripcion` es para suscribirse. Redirigir quitaba el comprobante y su PDF, y un cliente que se suscribe después no recibe el aviso de esa compra |
| El paso de Telegram siempre | Con Consumidor Final no aparece, y el último paso explica por qué | No hay a quién avisar |
| (No mencionado) El vencimiento del crédito | Paso 2 de Crédito, opcional | Quitarlo era perder una función |
| «Mostrar comprobante» | Dentro del mismo modal | El asistente termina donde empezó, y «Nueva venta» deja el POS listo |
| El controlador, «mínimamente» | Una instrucción en `index` para mostrar «Entra a Caja / Bancos»; la función `cobrar` no se tocó | Es lo que convierte el método de pago en algo que se entiende |
| «La página puede decir *ya estás suscrito*» | Descartado | `/suscripcion` es pública y no sabe qué cliente está en la caja |

**Qué se verificó.** Jest, 476 de 476, y E2E, 18 de 18, con las pruebas nuevas de los cuatro caminos, el cliente ya suscrito, el teclado, la clave del cobro y el celular. Las tres mutaciones de la clave que ahora viven en el asistente se detectaron. En desarrollo se cobraron seis ventas, de INT-000005 a INT-000010, que cubren los cuatro caminos, el celular y un cliente suscrito de forma temporal, con Telegram interceptado. Quedaron 17 capturas. El detalle está en [`verificacion-asistente-cobro.txt`](../evidencias/semana-10/verificacion-asistente-cobro.txt).

![El paso 2 del asistente de cobro](../evidencias/semana-10/pos-asistente-03-paso2-metodo-de-pago.png)

## Decisiones técnicas

| Decisión | Alternativas | Por qué |
|---|---|---|
| El cuerpo de `POST /pos/cobrar` sin cambios | Un formato nuevo para el asistente | La clave del cobro, la auditoría y las pruebas del servidor siguen valiendo tal cual: el asistente solo junta los mismos datos |
| El foco atrapado del modal escrito en `pos.js` | El plugin Focus de Alpine.js por CDN | Una dependencia menos para unas pocas líneas |
| El modal con los colores del negocio y un panel crema | La paleta de Andeliza fija | La aplicación es de marca blanca: en ANDELIZA DEMO (Verde Bosque) se ve con #1B4332 y #D8F3DC; JCL Sport y Las Flores conservan los suyos |
| Telegram simulado en el servidor E2E, con un bot ficticio | Las E2E sin bot; el bot real | Prueba el paso de Telegram y el aviso a un cliente suscrito sin salir a internet |
| La presentación en `public/`, en un solo HTML sin JavaScript | Un archivo en `docs/`; diapositivas con una librería por CDN | `docs/` no se publica. Sin dependencias externas se abre igual sin internet una vez descargada, y no amplía lo que el navegador tiene que confiar |
| Diagramas en SVG escrito a mano y capturas en JPEG base64 | Imágenes PNG enlazadas; diagramas en Mermaid | El SVG es texto: se lee, pesa poco y se adapta al ancho. El JPEG de 1280 × 800 pesa la mitad que el PNG. Mermaid necesita JavaScript |
| Las capturas nuevas, de ANDELIZA DEMO | Capturas de las instancias de los clientes | La demostración y la evidencia no deben mostrar datos de un negocio real |
| `db-export.json` con `db/exportar-esquema-universidad.sql` | `node db/exportar-esquema.js` | El archivo de la entrega usa las llaves exactas que pide la universidad (`generado_at`, `motor`, `control_acceso`, `verificacion_path` y, por tabla, `pk`, `filas`, `indices`, `relaciones`). El script de Node escribe otro formato, más completo, pero sin esas llaves |
| Verificar Telegram con un servidor local contra la base de desarrollo y un chat inventado | Vincular otra vez el Telegram real; probar en producción | No había que deshacer la vinculación real del dueño ni enviar mensajes a nadie. Producción no se toca |
| El recorrido guiado sin contraseñas | Escribirlas en el documento | El repositorio es público y la instancia de demostración está en internet |
| El manual habla de «la aplicación instalable», no de «PWA» | El término técnico | Está escrito para la dueña del negocio, no para un desarrollador |

## Resultados de las pruebas

- **La documentación del 17 de diciembre** no cambió código. Su pipeline (`b2f9cf4`, en verde) corrió 472 pruebas de Jest y 10 de extremo a extremo, con Node 20 y 24.
- **El rediseño del cobro**, en local con PostgreSQL 15.20: 476 de 476 en Jest (4 nuevas de integración, con el cuerpo de cada camino del asistente) y 18 de 18 E2E (las 10 anteriores actualizadas y 8 nuevas). Las tres mutaciones de la clave que ahora viven en el asistente: 3 de 3 detectadas. El pipeline todavía no corre con la rama, porque no tiene push.
- **En total, 494 pruebas:** 243 unitarias, 233 de integración y 18 de extremo a extremo.
- **Verificación en desarrollo:** 15 de 15 comprobaciones del webhook y de los filtros de rol; una venta real de desarrollo con su alerta aceptada por Telegram; y el 403 del vendedor.
- **La presentación:** 200 en local, en escritorio y en celular, sin desborde, sin errores y sin peticiones externas.

## Problemas encontrados y cómo se resolvieron

1. **El botón del pedido no existe con ese nombre.** Pedí verificar «Vincular Telegram para alertas»; en la pantalla se llama «Generar enlace para vincular», o «Vincular otro Telegram» si ya hay uno. El manual y el recorrido usan los nombres reales.
2. **Dos exportadores del esquema.** `node db/exportar-esquema.js` escribió un JSON con otras llaves (`generado_en`, sin `motor` ni `control_acceso`). El 5 de diciembre el archivo de la entrega se había cambiado al formato de `db/exportar-esquema-universidad.sql`. Se volvió a ese formato, ejecutando el SQL contra la base de desarrollo en una transacción de solo lectura.
3. **La hora de `generado_at`.** La sesión de la base usa la zona `America/Tegucigalpa` y el SQL le pone una `Z` (UTC) a la hora local, así que quedaba 6 horas atrás. Se exportó con la sesión en UTC, sin cambiar el archivo SQL. El archivo del 5 de diciembre tenía el mismo desfase.
4. **El manual se contrastó con el código.** Un borrador decía que el sistema no deja vender a crédito a Consumidor Final; el código lo permite. Quedó como recomendación: elegir siempre al cliente en una venta a crédito.
5. **En desarrollo no quedó ninguna suscripción de cliente.** `telegram_suscriptores` estaba vacía al verificar, y ningún cliente se creó ese día. El flujo del cliente se comprobó con la simulación del webhook (sección 1).
6. **Detalles de la verificación:** el puerto 3000 estaba ocupado, así que el servidor local usó el 3200. El primer producto del POS estaba agotado y el script eligió el primero con existencias.
7. **Supuestos del pedido del rediseño que el sistema no cumplía.** «Sí → `/suscripcion`» confundía avisar a un cliente suscrito con suscribirlo. La página del QR no sabe quién está en la caja. «Caja / Bancos» no son opciones: son las cuentas de los métodos de pago, y hay una sola cuenta Bancos. Se resolvió con las preguntas antes de implementar (sección 7).
8. **Una prueba E2E de la semana 9 dependía del orden.** Suponía 40 gorras en existencia; las pruebas nuevas venden gorras antes y fallaba con «solo quedan 7». Ahora calcula lo que queda a partir del stock que lee al empezar.
9. **Una carrera en una prueba nueva.** Después de Escape, el modal tarda 100 ms en desvanecerse; la ayuda de la prueba lo vio todavía visible y no volvió a abrirlo. La prueba espera a que se oculte.
10. **Las primeras capturas no cubrían todos los caminos.** Al revisar la lista faltaban Crédito → Sí, el paso 3 con «No» y la pestaña del QR. Se sacaron en una segunda tanda, con tres ventas más en desarrollo.

## Uso de inteligencia artificial

**Herramienta.** Claude (Anthropic) como asistente, en sesiones de trabajo sobre una copia local del repositorio, con la terminal del equipo.

### Verificación de Telegram y documentación (17 de diciembre)

**Qué pedí.**

- Investigar cómo distingue la base a un dueño de un cliente y cómo se buscan al cobrar.
- Confirmar en desarrollo el flujo del dueño y una venta con su alerta, y revisar el webhook del cliente.
- Después, la documentación de la semana: manual por rol, README, presentación, recorrido guiado, el esquema exportado y esta bitácora.
- Al final, el commit, el push a `main` y el tag `semana-10`.

**Qué ajusté en el pedido.**

- La presentación en `public/` y no en `docs/`, para que Express la sirva.
- Las contraseñas de demostración fuera del repositorio.
- Ningún cambio al código del negocio.
- Ninguna venta de prueba en producción. En desarrollo, libertad para crear, modificar y borrar lo que hiciera falta.

**Ajustes que hizo la IA al encontrar diferencias entre lo pedido y el código, y que quedan a mi revisión:**

- el esquema con el SQL de la universidad en lugar del script de Node (problema 2), con la sesión en UTC (problema 3);
- los nombres reales de los botones (problema 1);
- la venta como vendedor y no como administrador, para mostrar que la alerta le llega al dueño aunque cobre otra persona;
- la fila de la semana 10 en `plan.md` y la captura de Facturas en el manual, que no estaban en el pedido.

**Qué verifiqué.**

- **Yo, antes de la sesión:** en desarrollo vinculé mi Telegram con el enlace de Mi Perfil y recibí la alerta de la venta INT-000003. La auditoría de desarrollo lo confirma.
- **La IA, en esta sesión:**
  - leyó las migraciones 10 y 11, el webhook, los modelos y el cobro;
  - recorrió la aplicación con Playwright como los cuatro roles;
  - cobró la venta INT-000004 en desarrollo;
  - simuló el webhook con las 15 comprobaciones;
  - comprobó cada afirmación del manual contra las vistas y el código.

**Accesos.**

- **Base de desarrollo:** usó mi `.env`, después de comprobar sin mostrar la clave que apuntaba a desarrollo.
  - Consultas de solo lectura.
  - Escrituras solo en desarrollo: la venta INT-000004, un enlace de vinculación que venció sin usarse y la simulación del webhook, que limpió al terminar.
- **Telegram:** consultó el bot de desarrollo (`getMe` y `getWebhookInfo`, de solo lectura).
  - No cambió su configuración.
  - El único mensaje que llegó a alguien fue la alerta de INT-000004, a mi chat.
- **Producción:** solo consultó rutas públicas de solo lectura (`/salud`) y el historial del workflow de salud con el GitHub CLI.
- **Git:** a pedido mío, hizo el commit, el push a `main` y el tag.
- **Lo que no tocó:** Vercel y el panel de Supabase, a los que no tuvo acceso.

### Rediseño del cobro en el punto de venta (18 de diciembre)

**Qué pedí.**

- Un rediseño de la interfaz del cobro, no de la funcionalidad: el carrito limpio y un asistente centrado con tres pasos (contado o crédito, el método de pago y el aviso por Telegram). Accesible, en español formal, con la paleta de Andeliza y bien en el celular.
- Un alcance estricto: sin cambiar las rutas, los modelos, la base, la anulación ni otros módulos, y conservando la clave del cobro y la auditoría.
- Las pruebas de los cuatro caminos del asistente, de la clave del cobro con el cuerpo nuevo, y que las anteriores siguieran en verde.
- Tres fases con mi OK entre una y otra: investigar y confirmar el flujo actual antes de tocar nada; el código y las pruebas en una rama; después, la documentación. Sin push y sin tocar el tag.

**Qué decidí.**

- Antes de implementar, al responder las preguntas de la IA:
  - «Sí» en Telegram registra la venta con el aviso y, si el cliente no está suscrito, el comprobante ofrece el QR en otra pestaña, sin redirigir;
  - sin cliente, el paso de Telegram no aparece;
  - el vencimiento del crédito pasa al paso 2;
  - el comprobante se muestra dentro del modal.
- Después de la primera entrega:
  - el cambio en `controllers/pos.js` queda como está, con «Entra a Caja / Bancos»;
  - agregar la prueba E2E del cliente ya suscrito, con Telegram simulado en el servidor E2E, en un commit aparte;
  - el alcance de la documentación, incluida la presentación;
  - en el manual, la captura de celular de desarrollo en lugar de la del iPhone de JCL Sport, que no se puede repetir en producción.

**Ajustes que hizo la IA y que quedan a mi revisión:**

- los colores del modal salen de la paleta de cada negocio, no fijos (sección 7, decisiones técnicas);
- el servidor E2E corre con un bot ficticio y Telegram simulado, y la prueba de la semana 9 que suponía 40 gorras ahora calcula el stock (problema 8);
- el total de pruebas es 494 y no 493, por la prueba del cliente suscrito;
- en `operacion.md`, además de la línea pedida, otras tres menciones a la interfaz anterior: la tabla de variables, la clave del cobro y la página de suscripción;
- en `pruebas.md`, se repitieron las tres mutaciones de la clave que ahora viven en el asistente;
- la imagen anterior de la presentación no era de JCL Sport, sino de ANDELIZA DEMO con la interfaz de antes; se reemplazó igual.

**Qué verifiqué.**

- **Yo, antes de aprobar la documentación:**
  - pedí ver el diff exacto de `controllers/pos.js`: una instrucción en dos renglones y dos comentarios corregidos;
  - pedí confirmar el caso del cliente ya suscrito. El aviso sale como antes y el comprobante dice «va en camino», sin QR. No había prueba de navegador, y pedí agregarla;
  - pedí la lista de capturas con lo que muestra cada una. Faltaban caminos (problema 10);
  - pregunté por las capturas de la interfaz anterior que seguían en los documentos.
- **La IA, en la sesión:** corrió Jest y las E2E en local, cobró seis ventas en desarrollo con Telegram interceptado, repitió las mutaciones y revisó la presentación en el navegador, en escritorio y en celular.

**Accesos.**

- **Base de desarrollo:** usó mi `.env`, después de comprobar sin mostrar la clave que apuntaba a desarrollo. Escribió solo ahí: las ventas INT-000005 a INT-000010 y una suscripción temporal de un cliente de demostración, con un chat ficticio, borrada al terminar.
- **Telegram:** ningún mensaje salió. En el servidor local, las llamadas al bot se interceptaron.
- **Producción:** no la tocó ni la consultó.
- **Git:** commits en la rama `feature/pos-cobro-asistente`, sin push y sin tocar el tag.
- **Base de pruebas:** un PostgreSQL portable en una carpeta temporal, borrado al terminar.

El token, el secreto del webhook, los chat ID y los teléfonos no aparecen en ningún archivo. Los commits no llevan coautoría de la IA: el uso de IA se declara aquí. Dicté los títulos de los commits de la documentación del 17 (que no tiene más texto), del rediseño y de esta actualización; el cuerpo de los dos últimos y el commit de la prueba E2E los redactó la IA.

## Qué aprendimos

- **Una instrucción puede describir una pantalla que no existe tal cual.** Copiar los nombres de las vistas evita que el manual mande a buscar un botón con otro nombre.
- **«Regenerar» no siempre produce lo mismo.** Había dos exportadores con formatos distintos, y solo uno cumple las llaves que se evalúan.
- **Una prueba contra la base real dice cosas que las pruebas locales no:** que la vinculación quedó registrada, que el webhook está apuntado a la instancia correcta y que la tabla de suscriptores de desarrollo estaba vacía.
- **Los workflows programados de GitHub no corren cada 5 minutos.** Entre el 13 y el 17 de diciembre el de salud corrió 10 veces solo, con varias horas entre una y otra. Para un aviso inmediato queda la alerta sin cron, que salta con la primera consulta que no llega a la base.
- **Documentar para quien no es técnico obliga a revisar el producto:** el anglicismo «Resetear contraseña» salta a la vista en cuanto se escribe en un manual.
- **Un pedido de diseño puede apoyarse en un supuesto que el sistema no cumple.** «Sí → ir al QR» mezclaba avisar a un cliente suscrito con suscribirlo. Explicar el flujo actual antes de implementar lo sacó a la luz, y la decisión fue mía, no del código.
- **Una prueba que supone un dato fijo depende del orden en que corren las pruebas.** Calcular desde lo que se lee al empezar la vuelve estable.
- **Mover un control de lugar obliga a revisar sus pruebas y sus mutaciones,** no solo la pantalla: tres filas de la tabla de mutaciones describían una casilla que ya no existe.

## Lo que falta y deuda declarada

- **Revisar los ajustes de la sección de IA** y la falta de suscripciones de cliente en desarrollo.
- **Integrar la rama `feature/pos-cobro-asistente`:** el push, el Pull Request con las capturas, el pipeline con la rama y mover el tag `semana-10` (hoy en `b2f9cf4`) o crear otro. Lo decido yo.
- **El comprobante no puede decir «aviso entregado».** El aviso al cliente sale después de responder a la caja, así que el comprobante dice «va en camino». Confirmar la entrega pediría consultar después.
- **Crear el release `semana-10` en GitHub** sobre el tag, como en las semanas anteriores.
- **Cambiar «Resetear contraseña» por «Restablecer contraseña»** en *Configuración → Usuarios*. Es código y esta semana no se tocó.
- **Cambiar las contraseñas de las cuentas de demostración después de la sustentación.** Son las del seed y el README las publica para el desarrollo local.
- **La presentación también responde en las instancias de los clientes,** porque todas sirven el mismo `public/`. Si no se quiere, se filtra por instancia.
- **Unificar los dos exportadores del esquema**, o documentar en `db/README.md` cuál se usa para qué.
- **La revisión de salud programada:** su cadencia real es de horas, no de minutos. Un servicio que llame a `/api/cron/salud` con más frecuencia sería otra decisión de arquitectura.
- **Confirmar que el token del bot de desarrollo es nuevo.** El de la semana 9 pasó por la conversación con la IA.
- **Sigue la deuda anterior:**
  - la prueba con los bots reales en producción, sin ventas de prueba;
  - un solo bot con *deep linking*;
  - los avisos de stock bajo y de facturas vencidas;
  - el CSS de Tailwind compilado;
  - un token CSRF por formulario;
  - un límite de intentos por IP;
  - las notas de crédito y las devoluciones parciales;
  - medir las hipótesis H1 y H2 con datos de uso.

## Evidencia

En [`evidencias/semana-10/`](../evidencias/semana-10/):

| Archivo | Qué contiene |
|---|---|
| `verificacion-telegram-dev.txt` | La verificación completa en desarrollo: la base (solo lectura), la auditoría de la vinculación, el webhook del bot, el recorrido en el navegador, la venta INT-000004 con su alerta, las 15 comprobaciones del webhook y la limpieza. Sin token, secretos, chat ID ni teléfonos |
| `perfil-telegram-vinculado.png` y `perfil-telegram-enlace.png` | Mi Perfil del administrador: la sección vinculada, y el enlace de un solo uso recién generado (el código no se ve) |
| `pos-venta-consumidor-final.png` | La venta INT-000004 cobrada por el vendedor a Consumidor Final, con la interfaz anterior al asistente |
| `verificacion-asistente-cobro.txt` | La verificación del rediseño del cobro: las pruebas, las mutaciones, las seis ventas en desarrollo (INT-000005 a INT-000010) con el cliente ya suscrito, la presentación y la lista de capturas |
| `pos-asistente-01-…png` a `pos-asistente-17-…png` | Las 17 capturas del asistente de cobro: los cuatro caminos, los pasos 1, 2 y 3, el celular, la página del QR abierta desde el comprobante y el cliente ya suscrito |
| `dashboard-administrador.png`, `facturas-administrador.png` y `estadisticas-administrador.png` | Las pantallas del administrador que usan el manual y la presentación |

Las capturas y la verificación de esta semana salen de ANDELIZA DEMO, la instancia de desarrollo, cuyos datos son ficticios: no tiene datos reales de clientes.

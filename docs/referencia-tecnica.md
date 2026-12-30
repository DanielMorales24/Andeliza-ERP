# Referencia técnica de Andeliza ERP

> Detalle de pantallas, endpoints, reglas de negocio y configuración de las Fases 1 a 4. El punto de entrada del proyecto es el [README](../README.md). Los scripts SQL viven en [`db/`](../db/README.md).

Sistema de gestión web para pymes: ventas (POS), inventario, facturas, finanzas y estadísticas.
Es el **template base**: se clona una vez por cliente. Cada cliente tiene su propio proyecto de
Supabase y su propio despliegue en Vercel; lo que cambia entre clientes vive en `client.config.js`.

Stack: Node.js 20 + Express, EJS, PostgreSQL (Supabase), Tailwind y Alpine.js por CDN, Vercel.

## Estado

| Fase | Módulo | Estado |
|------|--------|--------|
| 1 | Base, login, layout, dashboard | Hecha |
| 2 | CRUDs: categorías, clientes, proveedores, productos (imagen, variantes, kits) y facturación interna | Hecha |
| 3 | POS y facturación (PDF, cotización, historial) | Hecha |
| 4 | Finanzas y contabilidad: partida doble, cuentas por cobrar y por pagar, reportes en PDF | Hecha |
| 5 | Inventario visual y alertas de stock | Absorbida por la Fase 2 |
| 6 | Estadísticas de ventas, panel de inicio rediseñado y menú de perfil | Hecha |
| 6.5 | Preparación de producción: una instancia por cliente, catálogo maestro, asistente de configuración inicial, paletas de colores y contraseñas con retroalimentación en vivo | Hecha (semana 5, junto con la Fase 6) |
| 7 | Configuración, usuarios y roles con permisos (hecha antes que la 6, por decisión de arquitectura D-01) | Hecha |
| 8 | Avisos automáticos, asistente virtual con IA y método de pago | Pendiente (ideas por validar) |

## Puesta en marcha local

La instalación paso a paso está en el [README](../README.md#instalación). Resumen del orden de la base de datos: desde la Fase A, `npm run migrar -- --aplicar` aplica `db/migrations/` en orden, las funciones de `db/funciones/` y `db/seguridad.sql`; al final va **un** seed: `db/seed.sql` para desarrollo o `db/seed-produccion.sql` para la instancia de un cliente. El detalle de cada caso está en [db/README.md](../db/README.md).

## Estructura

```
app.js                 Configuración de Express (middlewares, vistas, rutas, errores)
api/index.js           Punto de entrada para Vercel (exporta app, sin listen)
client.config.js       TODO lo específico del cliente
modulos.js             Lista de módulos: menú por permisos, pantalla de inicio y funcionalidades
db.js                  Pool de pg y conversión de tipos
middlewares/auth.js    cargarPermisos (requireAuth), requirePermiso, requireAlgunPermiso, requireFuncionalidad
middlewares/auditar.js Anota en la auditoría una acción que salió bien
routes/ controllers/ models/   Un archivo por módulo
controllers/entidad.js Fábrica de CRUD para listados con modal (categorías, clientes, proveedores)
controllers/finanzas.js, cartera.js, movimientos.js   Resumen, libro diario, CxC y CxP, ingresos/gastos/compras, reportes
controllers/pos.js     POS: catálogo, alta rápida de cliente, cobro y cotización
controllers/facturas.js, controllers/documentos.js   Historial, marcar pagada y armado de los PDF
models/ventas.js       Cobro (crear_venta + clave anti-duplicado), cotización, historial con filtros
models/pos.js, models/negocio.js   Catálogo del POS; datos del negocio y modo de facturación
services/pdfService.js PDF en memoria con pdfkit (factura, comprobante interno, cotización)
services/reportesPdfService.js  Reportes contables en PDF (resultados, flujo de caja, balance, antigüedad)
models/contabilidad.js, cartera.js, movimientos.js   Libro, reportes, CxC/CxP e ingresos/gastos/compras
utils/totales.js       Cálculo de subtotal, impuesto y total en centavos (igual que Postgres)
services/storageService.js  Subida y borrado de imágenes en Supabase Storage (solo servidor)
public/js/             ui.js (utilidades), entidades.js, inventario.js, producto-form.js, pos.js, facturas.js, finanzas-*.js (Alpine)
routes/modulos.js      Páginas "próximamente" de los módulos que aún no existen (hoy todos existen: queda como red de seguridad)
models/estadisticas.js  Filtros, períodos, respuesta JSON e insights de /estadisticas (llama a las funciones SQL de la migración 06)
models/perfil.js, controllers/perfil.js   /perfil y /perfil/actividad
models/dashboard.js     Panel de inicio: ventas del día, cobranza, stock, facturación, alertas, top de productos y últimas ventas
public/js/iconos.js     Íconos de línea compartidos por el servidor (EJS) y el navegador (Alpine)
public/js/estadisticas.js, dashboard.js   Filtros y gráficos de Chart.js
views/                 EJS: layouts, partials y una carpeta por módulo
db/                    migrar.js (herramienta de migraciones), migrations/ (01 a 16), funciones/ (por módulo), seguridad.sql, exportar-esquema.js, seed.sql (desarrollo), seed-produccion.sql (un cliente) y README.md
docs/arquitectura.md   Contexto, contenedores, capas y carpetas (Semana 6); docs/decisiones/ guarda los ADR
```

**Semana 6.** No hay archivos de código nuevos: el método de pago, la anulación y el diseño del acceso viven en los módulos que ya existían (ver `docs/arquitectura.md`). En la base se agrega `db/migrations/09_migracion_semana6.sql`.

**Archivos nuevos de la semana 9** (en la base, solo las migraciones 10 y 11, de los avisos):

- **Aplicación instalable:** `controllers/pwa.js` (manifiesto dinámico y `/offline`), `public/manifest.json` (su base), `public/sw.js` (Service Worker), `public/icons/` y `public/favicon.ico`, `views/offline.ejs` y `views/partials/meta.ejs` (lo mínimo de toda página).
- **Recursos y buscadores:** `utils/assets.js` (`asset()`, versionado por hash) y `public/robots.txt`.
- **Exportación e integración:** `utils/csv.js` (generador de CSV) y `services/externoService.js` (tipo de cambio).
- **Avisos por Telegram y monitoreo** ([ADR 004](decisiones/004-notificaciones-telegram.md)):
  - el transporte y los avisos: `services/telegramService.js` y `services/avisosService.js`;
  - el bot y `/suscripcion`: `controllers/telegram.js`, `routes/telegram.js` y `views/suscripcion.ejs`;
  - el monitoreo: `controllers/monitoreo.js` y `routes/monitoreo.js`;
  - la tabla: `models/telegram.js` y `db/migrations/10_migracion_semana9_telegram.sql`;
  - utilidades: `utils/telefono.js`, `utils/secretos.js` y `utils/segundoPlano.js`.
- **Alertas a los administradores y base caída sin cron** ([ADR 005](decisiones/005-alertas-duenos-telegram.md)): `models/duenos.js`, `services/alertasService.js`, `public/js/perfil.js` y `db/migrations/11_migracion_semana9_duenos.sql`; la sección de Mi perfil en `views/perfil/index.ejs`.
- **Pruebas:** `tests/unit/{csv,externo,pwa,sw}.test.js`, `tests/integration/{pwa-seo,exportacion-externo}.test.js`, `tests/e2e/accesibilidad.spec.js`, `tests/e2e/cobro-sin-duplicados.spec.js` (la clave del cobro, en `public/js/pos.js`), `tests/integration/cobro-idempotente.test.js` (la misma protección en el servidor), `tests/{unit,integration}/telegram.test.js` (avisos y monitoreo), `tests/unit/alertas.test.js` y `tests/integration/duenos.test.js` (alertas a los administradores y base caída sin cron).

**Archivos nuevos de la Fase 6.5.** `middlewares/negocio.js` (carga el negocio en cada petición), `utils/catalogo.js` (catálogo maestro y elecciones), `utils/colores.js` (contraste y paletas), `utils/imagen.js` (tamaño de PNG y JPEG), `routes/onboarding.js`, `controllers/onboarding.js`, `views/layouts/onboarding.ejs`, `views/onboarding/index.ejs`, `views/partials/clave.ejs` (campo de contraseña), `views/configuracion/_catalogo.ejs`, `public/js/onboarding.js`, `public/js/contrasena.js`, `public/js/config-catalogo.js`, `db/migrations/07_migracion_fase6.5.sql`, `db/migrations/08_migracion_fase6.5_categorias.sql`, `db/migrations/08_migracion_fase6.5_categorias.sql` y `db/seed-produccion.sql`.

## Facturación: factura fiscal y factura interna (Fase B1)

Lo que decide cada venta está en la base (`db/funciones/10_facturacion.sql`, `12_impuestos.sql` y `20_ventas.sql`). `crear_venta` recibe `p_opciones` con `tipo_documento`, `punto_emision_id` y `exoneracion`.

| Situación | Qué documento sale |
|---|---|
| Negocio **no registrado** en el SAR | Siempre interno (`INT-000001`), sin ISV. No se puede activar un CAI |
| Negocio **registrado, sin CAI activo** | Siempre interno, con ISV o sin él según `isv_en_facturas_internas` |
| Negocio **registrado, con CAI activo** | Fiscal, salvo que se pida interno (`pos.factura_interna`). Cada interno emitido así queda en la auditoría |

La caja lo muestra antes de cobrar: `models/fiscal.js` (`modoFacturacion`) entrega el tipo, el número que sigue, si se puede elegir y, si no se puede facturar, el motivo (`bloqueo`). `views/pos/index.ejs` pone ese indicador en la barra superior (`#cabecera-accion`, en `partials/header.ejs`) y lo repite en el carrito y en la ventana de cobro ([ADR 014](decisiones/014-facturacion-dual.md)).

- **Una venta emitida no cambia de tipo, número, punto ni CAI:** el trigger `trg_ventas_emitidas` rechaza el cambio.
- **La guía de la configuración** (`utils/guiaFiscal.js`) arma tres pasos con los 11 datos necesarios a partir de `datos_fiscales_faltantes`, el punto por defecto y su CAI. Solo aplica a un negocio registrado. La devuelve cada respuesta de `/configuracion/facturacion`, y el panel de inicio avisa mientras esté incompleta.
- **Rechazos con salida:** si a la factura fiscal le falta configuración, la función de la base lanza el error con `HINT = 'configurar_facturacion'` y `utils/errores.js` agrega a la respuesta `enlace: { href, texto }`. Quien no tiene `configuracion.ver` recibe el mensaje sin el enlace.
- **Número fiscal:** 16 dígitos, `establecimiento-punto-tipo-correlativo` (`000-001-01-00000123`). Hay un CAI activo por punto de emisión y tipo de documento. La fila del CAI se bloquea al tomar el número: dos ventas del mismo punto se turnan y las de otro punto no esperan. Las facturas anteriores conservan su número `CAI-00000001`.
- **Un CAI vencido o agotado rechaza la venta.** Un punto sin CAI también, si el negocio ya factura con uno: nunca pasa a interno por su cuenta ([ADR 010](decisiones/010-numeracion-sar-y-cai.md)).
- **`documentos_fiscales`** guarda la copia de lo que decía la factura al emitirse (emisor, receptor, CAI, rango y exoneración) y no se edita ([ADR 011](decisiones/011-documento-fiscal.md)).
- **El ISV** sale del impuesto de cada producto y de la tasa vigente en Parámetros. Se redondea una vez por tasa, se reparte entre las líneas y queda copiado en `detalle_venta` y `venta_impuestos` ([ADR 013](decisiones/013-isv-por-linea-y-por-tasa.md)). `public/js/totales.js` hace la misma cuenta en la caja y en el servidor; si la base obtiene otro total, rechaza la venta y dice el nuevo.
- **Precios con o sin ISV:** parámetro `ventas.precios_incluyen_isv`. Una instalación nueva empieza con el ISV incluido; una base con datos sigue como estaba.
- **Exonerados y consumidor final (art. 11):** una venta exonerada exige factura fiscal, cliente con RTN y al menos uno de sus documentos. Una factura fiscal de más de `facturacion.tope_consumidor_final` (L 10,000) exige identificar al cliente.

El dashboard y el pie del carrito muestran el próximo número, y el POS avisa cuando quedan 5 o menos.

## Imágenes de productos

Se guardan en Supabase Storage, en un bucket público llamado `productos` (se crea solo la primera vez que se
sube una imagen). La subida pasa por el servidor con `SUPABASE_KEY`: la llave nunca llega al navegador.
El navegador reduce la foto a 1200 px (JPG) antes de enviarla, porque Vercel limita el cuerpo de una petición
a unos 4.5 MB y el servidor rechaza imágenes de más de 4 MB.

## Punto de venta (`/pos`)

- **Escritorio**: catálogo a la izquierda (60 %) y carrito fijo a la derecha (40 %). **Celular y tablet**: catálogo a todo el
  ancho, barra flotante «Ver carrito» con el total y el carrito sube como hoja desde abajo.
- **Catálogo**: búsqueda en vivo por nombre o SKU (sin acentos ni mayúsculas), filtro por categoría, vista tarjetas o lista.
  `/` enfoca el buscador. Con un lector de códigos, escribir un SKU exacto (de producto o de variante) y Enter lo agrega.
- **Stock**: se valida en la pantalla contra lo que ya hay en el carrito. Un kit reserva el stock de sus componentes, así que
  vender el kit y el componente suelto no puede pasarse del stock real. El servidor vuelve a validar al cobrar.
- **Variantes**: el producto abre un modal para elegir talla/equipo (según `tiposVariante`) y cantidad. Las opciones sin stock
  para lo ya elegido se ven atenuadas; al tocarlas se suelta la opción que no combina.
- **Cliente**: buscador con autocompletado (nombre, teléfono o RTN). Sin cliente la venta sale a «Consumidor Final».
  «Nuevo» abre un alta rápida sin perder la venta. El RTN es opcional.
- **Carrito** (desde la semana 10): solo el cliente, las líneas, la etiqueta de facturación, los totales, «Cobrar» y «Cotización
  en PDF». Cómo paga el cliente lo pregunta el asistente de cobro.
- **Asistente de cobro** (semana 10): «Cobrar» abre un modal centrado (a pantalla completa en el celular) con un paso a la vez y
  el progreso «Paso N de M»:
  1. **¿Cómo paga el cliente?** Contado o Crédito (`pendiente`).
  2. Contado: **¿Con qué paga?** (ver abajo). Crédito: **¿Cuándo vence el crédito?**, opcional (15, 30, 60 días o una fecha).
  3. **¿Avisar al cliente por Telegram?** Solo si la instancia tiene bot y la venta tiene cliente (ver abajo).

  Tocar una opción la elige y avanza; en el último paso solo la elige y «Cobrar L …» registra la venta. El comprobante se
  muestra en el mismo modal. Accesibilidad: `role="dialog"`, `aria-modal`, `aria-labelledby`, foco atrapado, Escape cierra y
  devuelve el foco a «Cobrar», opciones como `radiogroup` con flechas, el resto de la pantalla `inert`. Las transiciones
  (unos 200 ms) respetan «reducir movimiento». Usa los colores del negocio (`--primario`, `--acento`) sobre un panel crema.
  El asistente junta los **mismos** datos de antes: lo que llega a `POST /pos/cobrar` no cambió.
- **Cobrar**: el servidor recalcula precios y totales con lo que hay en la base (lo que mande el navegador se ignora) y llama a
  `crear_venta`. La venta queda **pagada** salvo que en el asistente se elija **Crédito** (`pendiente: true`).
- **¿Con qué paga?** (Semana 6, issue #17; desde la semana 10, paso 2 del asistente): Efectivo, Tarjeta o Transferencia, los
  que el negocio tenga activos en Configuración (catálogo maestro `metodosPago`; Cheque existe pero viene apagado). El efectivo
  entra a **Caja**; tarjeta, transferencia y cheque, a **Bancos**, y cada opción lo dice («Entra a Caja»): la vista recibe
  `metodosPago` como `[clave, nombre, cuenta]`. Una venta pendiente no lleva método (va a Cuentas por cobrar). Si llega un cobro
  sin método (una pantalla abierta con la versión anterior), se toma el primero activo, que es Efectivo.
- **Pista** (issue #16): con el carrito vacío, encima de los productos se lee «Toca un producto para agregarlo a la venta»,
  visible también en celular y tablet, donde el carrito no está a la vista.
- **Cobros que no se duplican**: cada cobro lleva una clave. Si el mismo cobro se reintenta (doble toque, red lenta) se devuelve
  la misma venta y el stock y el número de factura se usan una sola vez.
  - Desde la semana 9 la clave se guarda con el carrito, antes de enviar el cobro, y sobrevive a recargar la página. Un cobro que
    llegó al servidor pero cuya respuesta se perdió devuelve la venta original al reintentarse.
  - El ajuste automático al stock no cambia la clave.
  - Solo cambia cuando la persona cambia los productos o las cantidades (`cambioCarrito()`) o cuando el cobro termina bien.
    Cambiar el método de pago, el cliente, contado o crédito o el vencimiento (`cambioDatos()`) la conserva: si el primer intento
    llegó, el servidor devuelve esa venta tal como quedó y la vista de éxito lo avisa (`repetida` en la respuesta).
  - Abrir, cerrar o recorrer el asistente de cobro no crea ni cambia la clave: se crea en el primer intento de cobro.
  - Probado en el servidor (`tests/integration/cobro-idempotente.test.js`, también dos cobros a la vez y el cuerpo de cada
    camino del asistente) y en el navegador (`tests/e2e/cobro-sin-duplicados.spec.js` y `asistente-cobro.spec.js`).
- **Carrito guardado**: sobrevive a recargar la página (12 horas, por usuario), con la clave del cobro en curso. Al recuperarlo se
  ajusta a precios y stock actuales.
- **¿Avisar al cliente por Telegram?** (semana 9 como casilla del carrito; desde la semana 10, paso 3 del asistente, solo si
  la instancia tiene bot): viene marcado «No» en cada venta. Con Consumidor Final el paso no aparece y el último paso lo explica.
  - Si la caja elige «Sí» y la venta es **nueva**, se le avisa al cliente suscrito. Un cobro `repetida` no vuelve a avisar.
  - El cobro manda `notificar_telegram` y la respuesta trae `telegram`: `en_camino`, `sin_telefono`, `sin_suscripcion` o `no_disponible`; `null` si no se pidió.
  - El mensaje sale después de responder. Ver «Avisos por Telegram y monitoreo».
  - Con `sin_suscripcion`, el comprobante ofrece «Mostrar el QR para suscribirse» (`/suscripcion` en otra pestaña, sin cerrar el
    comprobante). El paso 3 también enlaza al QR, para que el cliente se suscriba antes de cobrar y le llegue el aviso de esa compra.
- **Éxito** (dentro del modal desde la semana 10): indica si es factura fiscal (con CAI) o comprobante interno y con qué pagó, y qué pasó con el aviso por Telegram si se pidió. Botones Imprimir PDF, Descargar y Nueva venta; cerrar el modal también empieza la venta siguiente.

## Facturas (`/facturas`, solo administrador)

Historial con filtros en vivo: rango de fechas (en la hora del negocio), fiscal/interna, pagada/pendiente/anulada y búsqueda
por cliente o número. Carga de 50 en 50. Cada factura se puede ver o descargar en PDF y muestra con qué se pagó.

- **Marcar como pagada** (`facturas.editar`): pregunta «¿Cómo pagó?». El saldo entra a Caja (efectivo) o a Bancos (tarjeta,
  transferencia, cheque) con un abono, y el método queda guardado en la venta. No se deshace desde aquí.
- **Ver asiento contable** (issue #19): si la venta tiene partida y la persona tiene `finanzas.ver`, lleva a
  `/finanzas/partidas?venta=ID`, el libro diario filtrado con los asientos de esa factura (la venta, sus cobros y, si se
  anuló, la contrapartida) y un aviso con «Ver todos los asientos» para quitar el filtro.
- **Anular** (`facturas.anular`, administrador y supervisor): pide un motivo (5 a 300 caracteres) y explica lo que va a pasar.
  La función `anular_venta` no borra nada: marca la venta, devuelve el stock (producto, variante o cada componente del kit),
  registra la contrapartida exacta de su partida y deja la constancia en la auditoría. Una factura con abonos vigentes no se
  anula: primero se anulan los abonos en Finanzas → Cuentas por cobrar. Una anulada no suma en los totales del historial, ni en
  cuentas por cobrar, el panel o las estadísticas; sigue en el historial con la insignia «Anulada» y su total tachado.
  Ver `docs/decisiones/003-anulacion-por-contrapartida.md`.

## PDF

`services/pdfService.js` genera el PDF en memoria (Buffer) y lo responde directo: nada se escribe en el disco, como pide Vercel.

- **Fiscal** (Fase B1): sale de `documentos_fiscales`, con los datos del día de la emisión: razón social y nombre comercial,
  casa matriz y establecimiento, CAI, rango completo, fecha límite, el importe y el ISV de cada tasa, los datos de la exoneración
  y los ejemplares. El total en letras existe y viene apagado (`facturacion.imprimir_total_en_letras`), hasta que un contador
  valide el formato. Una factura anterior a la Fase B1 se imprime como antes: su CAI sale de su propio número.
- **Interno**: lleva la franja y el pie «COMPROBANTE INTERNO - No válido para crédito fiscal» y una marca de agua «NO FISCAL».
- **Cotización**: no es documento fiscal, no consume stock ni números; vale 15 días (configurable).
- **Forma de pago**: las ventas desde la Semana 6 muestran «FORMA DE PAGO» (Efectivo, Tarjeta…). Las anteriores no tienen el
  dato guardado y la línea no aparece.
- **Anulada**: franja roja «DOCUMENTO ANULADO el … por … Motivo: …», estado «Anulada», sello y marca de agua «ANULADA». En un
  comprobante interno la marca «NO FISCAL» se mantiene, más abajo.
- El logo sale de `configuracion_negocio.logo_url` o, si está vacío, de `client.config.js`. Solo se admiten PNG y JPEG; si el
  logo falla, el PDF se genera igual sin logo.
- En Vercel, `vercel.json` incluye `node_modules/pdfkit/**` (pdfkit carga sus fuentes de una forma que el empaquetado no detecta).
  Para comprobar el despliegue: `GET /salud?pdf=1`.

## Endpoints de la Fase 3

| Método y ruta | Quién | Qué hace |
|---|---|---|
| `GET /pos` | `pos.ver` | Pantalla del POS (catálogo, clientes, tasa y modo de facturación) |
| `GET /pos/catalogo` | `pos.ver` | Catálogo con el stock actual (JSON) |
| `POST /pos/clientes` | `clientes.crear` | Alta rápida de cliente |
| `POST /pos/cobrar` | `pos.crear` | Cobra. Cuerpo: `cliente_id`, `items` (`producto_id`, `variante_id`, `cantidad`), `pendiente`, `clave`, `metodo_pago` (Semana 6; opcional) |
| `POST /pos/cotizacion` | `pos.crear` | PDF de cotización (campo de formulario `datos` con el carrito en JSON) |
| `GET /facturas` | admin | Pantalla del historial |
| `GET /facturas/datos` | admin | Historial en JSON: `desde`, `hasta`, `tipo`, `estado` (`P`, `C` o `A` = anuladas), `q`, `offset` |
| `PATCH /facturas/:id/pagada` | `facturas.editar` | Marca una factura como pagada. Cuerpo: `metodo_pago` (sin él, efectivo). 409 si está anulada |
| `POST /facturas/:id/anular` | `facturas.anular` | Anula la factura. Cuerpo: `motivo`. Responde `contabilidad`: `revertida`, `sin_partida` (venta de antes del inicio contable) o `sin_contabilidad` |
| `GET /facturas/:id/pdf[?descargar=1]` | `facturas.ver` (todas); sin él, solo las propias | PDF de la venta |
| `GET /salud[?pdf=1]` | público | Comprueba la base de datos (y la generación de PDF) |

En `/facturas/datos`, si no se manda `desde` se usa el primer día del mes; mandarlo vacío (`desde=`) significa sin límite.
Las rutas del POS responden 404 si `funcionalidades.pos` está en `false`; `/facturas` y su JSON, si `facturas` está en `false`.
El PDF sirve con cualquiera de las dos funcionalidades activas.

## Configuración, usuarios y cuenta (Fase 7)

Todo `/configuracion` exige permisos de `configuracion`, que son solo del rol `admin`. El detalle de qué permiso pide cada ruta del sistema está en [permisos.md](permisos.md).

| Ruta | Permiso | Qué hace |
|---|---|---|
| `GET /configuracion` | `configuracion.ver` | Pestaña Negocio (datos y logo) |
| `PUT /configuracion/negocio` | `configuracion.editar` | Guarda nombre, RTN, dirección, teléfono, correo y logo (multipart; PNG o JPG hasta 3 MB) |
| `GET /configuracion/facturacion` | `configuracion.ver` | Pestaña Facturación (Fase B1): régimen, CAI, establecimientos y puntos de emisión |
| `PUT /configuracion/regimen` · `/isv` | `configuracion.editar` | Cambia el régimen y el impuesto de todos los productos · el impuesto de los productos nuevos y si los internos cobran ISV |
| `POST /configuracion/cai`, `PUT .../cai/:id`, `.../cai/:id/activo` | `configuracion.editar` | Registra un CAI, lo corrige mientras no tenga facturas, y lo activa o apaga |
| `POST`, `PUT` y `DELETE` de `/configuracion/establecimientos` y `/configuracion/puntos-emision` | `crear`, `editar`, `eliminar` | Establecimientos y puntos de emisión. `PUT .../puntos-emision/:id/predeterminado` elige el que factura |
| `GET /configuracion/usuarios`, `.../datos` | `configuracion.ver` | Lista de usuarios con rol, estado y último acceso |
| `POST /configuracion/usuarios` | `configuracion.crear` | Cuerpo: `nombre`, `usuario`, `contrasena`, `rol_id`, `debe_cambiar` |
| `PUT /configuracion/usuarios/:id` | `configuracion.editar` | Cambia nombre y rol |
| `PATCH /configuracion/usuarios/:id/activo` | `configuracion.editar` | Activa o desactiva (al desactivar se cierran sus sesiones) |
| `POST /configuracion/usuarios/:id/codigo` | `configuracion.editar` | Genera el código de recuperación (se devuelve una sola vez) |
| `GET /configuracion/roles`, `.../datos` | `configuracion.ver` | Roles y catálogo de permisos |
| `POST /configuracion/roles` | `configuracion.crear` | Cuerpo: `nombre`, `descripcion`, `copiar_de` (opcional) |
| `PUT /configuracion/roles/:id` | `configuracion.editar` | Nombre, descripción y estado |
| `DELETE /configuracion/roles/:id` | `configuracion.eliminar` | Elimina un rol propio sin usuarios |
| `GET`/`PUT /configuracion/roles/:id/permisos` | `ver` / `editar` | Lee o reemplaza los permisos (`permisos`: lista de ids) |
| `GET /configuracion/auditoria`, `.../datos` | `configuracion.ver` | Últimos 50 movimientos |
| `GET`/`POST /cambiar-contrasena` | Con sesión | Cambio de la propia contraseña (obligatorio si es provisional) |
| `GET`/`POST /recuperar` | Pública | Usar el código de recuperación para elegir una contraseña nueva |

## Panel de inicio (`/`)

| Método y ruta | Quién | Qué hace |
|---|---|---|
| `GET /` | `dashboard.ver` | Panel de inicio. Quien no lo tiene (vendedor, contador) es enviado a su módulo principal: el vendedor al POS y el contador a Finanzas |

Cada bloque aparece solo si la persona puede verlo (permiso y funcionalidad activa en `client.config.js`) y solo si hay algo que mostrar:

1. **Bienvenida:** saludo según la hora del negocio, la fecha en español y una línea con lo de hoy ("L X en N ventas · M facturas pendientes de cobro"). Desde la semana 9, debajo, el **dólar de referencia** en la moneda del negocio ("US$ 1 = L 26.8761"), con su fecha, la aclaración de que no es la tasa oficial del banco central y la atribución del proveedor. Si el proveedor no responde, la tarjeta no aparece (ver *Tipo de cambio de referencia*).
2. **Alertas del sistema** (la sección se oculta si no hay ninguna):
   - **CAI:** *urgente* si está vencido, agotado, quedan 5 números o menos, o vence en 7 días o menos. *Aviso* si vence en 30 días o menos. El enlace a Configuración solo aparece para quien puede abrirla.
   - **Contabilidad sin iniciar** (solo con `finanzas.ver`).
   - **Conciliación de inventario pendiente**: el inventario físico difiere del libro contable en L 1.00 o más (solo con la contabilidad iniciada y `finanzas.ver`).
3. **Cuatro tarjetas del día:** ventas de hoy contra ayer (▲/▼ con %), cuentas por cobrar con lo vencido (solo `finanzas.ver`), stock bajo y el estado de la facturación (con CAI: cuántos números quedan y cuándo vence. Interna: el siguiente comprobante).
4. **Gráfico de las ventas de los últimos 30 días** (línea con área; Chart.js).
5. **Accesos rápidos con contexto:** Cobrar venta (con el stock bajo), Ver inventario (con el conteo de productos), Gestionar cartera (con lo que hay por cobrar) y Ver estadísticas (con las ventas del mes).
6. **Los 5 productos del mes** con su imagen (o sus iniciales) y las unidades vendidas.
7. **Últimas 5 ventas**, solo con `facturas.ver` (todas) o `facturas.ver_propias` (únicamente las de la persona, y lo dice).

El panel reutiliza las funciones de estadísticas (`estadisticas_kpis`, `estadisticas_serie`, `estadisticas_top_productos`) y la vista `v_cxc`, y usa la zona horaria del negocio guardada en la base (`hoy_negocio()`).

## Estadísticas (Fase 6)

Pantalla gerencial para entender qué se vendió, cuándo, quién y con qué margen, sin exportar nada a Excel. Exige `estadisticas.ver` (administrador y supervisor de fábrica) y responde 404 si `funcionalidades.estadisticas` está en `false`.

| Método y ruta | Qué hace |
|---|---|
| `GET /estadisticas` | La pantalla. Los filtros consultan el JSON sin recargar la página |
| `GET /estadisticas/datos` | JSON con todo lo que se dibuja. Parámetros: `periodo`, `desde`, `hasta`, `vendedor`, `categoria` |
| `GET /estadisticas/reporte.pdf` | PDF del período con los mismos parámetros. `descargar=1` lo baja como adjunto. Cada exportación queda en la auditoría |
| `GET /estadisticas/exportar` | Semana 9: CSV con una fila por venta, como adjunto. Mismos parámetros, o `anio` para un año fiscal completo (ver *Exportación CSV*) |

**Filtros.** `periodo` es un atajo y vale uno de: `hoy`, `ayer`, `semana` (desde el lunes), `mes`, `mes_pasado`, `30d`, `anio` y `todo` (por defecto `mes`). Si llegan `desde` o `hasta`, mandan ellas (rango personalizado). `vendedor` y `categoria` son ids. Una fecha final futura se recorta al día de hoy, y las fechas inválidas, invertidas o anteriores al año 2000 responden 422 con un mensaje en español.

**Indicadores** (cada uno se compara con el *período anterior de igual longitud*, pegado al actual. "Todo" no compara):

| Indicador | Cómo se calcula |
|---|---|
| Ventas totales | Suma de las ventas del período, cobradas o a crédito, **con impuesto** (igual que Facturas) |
| Facturas emitidas | Ventas distintas en el período |
| Ticket promedio | Ventas totales entre facturas |
| Margen bruto (L y %) | (precio − `costo_unitario` guardado en la venta) × cantidad, **sin impuesto**. El % es sobre las ventas sin impuesto. Si hay ventas sin costo registrado, la tarjeta lo avisa |
| Productos distintos vendidos | Productos diferentes con al menos una venta |
| Fiscales vs internas | Porcentaje de facturas de cada tipo |

**Gráficos** (Chart.js, con etiquetas y tooltips con "L" y separador de miles):

| Gráfico | Contenido |
|---|---|
| Ventas en el tiempo | Línea por día. Barras por semana o por mes. La agrupación es automática: hasta 62 días por día, hasta 270 por semana y más por mes. Los períodos sin ventas salen en cero |
| Productos más vendidos | Barras horizontales de los 10 principales, con un interruptor *Por monto* / *Por cantidad* |
| Categorías | Anillo con las 5 principales por monto y "Otras" con el resto |
| Fiscal vs interno | Anillo de dos partes (facturas, porcentaje y monto en el tooltip) |
| Ventas por vendedor | Barras horizontales con el monto, y en el tooltip # de facturas y % del total |
| Ventas por día de la semana | Barras de lunes a domingo, con el promedio por día en el tooltip |

**Insights automáticos.** Frases redactadas con los valores reales del período. Solo aparecen cuando hay datos para sostenerlas: variación contra el período anterior, mejor día, producto más vendido, vendedor líder, producto con mejor margen, cuentas por cobrar vencidas (solo con `finanzas.ver`), cambio del ticket promedio, porcentaje vendido a crédito, día de la semana más fuerte (con 14 días o más) y un aviso cuando el costo no está completo.

**Ranking de vendedores.** Tabla con vendedor, rol (leído de `roles`), # de facturas, monto, ticket promedio, % del total y última venta, ordenada por monto. **No aplica el filtro de vendedor**: muestra a todo el equipo para que el porcentaje tenga sentido. Es la tabla que solo es posible porque `ventas.usuario_id` existe y cada usuario tiene `rol_id` (decisión D-01).

**Reporte en PDF.** Logo y datos del negocio, período, filtros y comparación, indicadores, lo más importante, los gráficos y el ranking. Los gráficos se **dibujan en el servidor con pdfkit** a partir de los mismos datos de la pantalla: así el reporte sale de una simple dirección (un `GET` no puede cargar imágenes) y no depende del navegador. Sin ventas en el período, el PDF lo dice con un mensaje.

**Exportación CSV (semana 9, issue #33).** `GET /estadisticas/exportar` devuelve un CSV con una fila por venta, como adjunto, para abrirlo en Excel o Google Sheets.

- **Columnas.** Fecha, Hora, Número, Tipo, Estado, Método de pago, Cliente, Vendedor, Unidades, y los montos con la moneda del negocio en el encabezado: Subtotal sin impuesto, Impuesto, Total, Costo y Margen bruto.
- **Período.** El de la pantalla (`periodo`, `desde`, `hasta`), o un año fiscal completo con `anio` (2000 o posterior, y no futuro). El año fiscal va del 1 de enero al 31 de diciembre, o hasta hoy si es el año en curso, y manda sobre el período. `vendedor` y `categoria` se aplican en los dos casos.
- **Mismo origen que los indicadores.** Sale de `estadisticas_lineas`, así que no trae las anuladas y la columna Total suma «Ventas totales».
- **Límite por peso.** El límite es por peso, no por número de filas. Si el archivo pasa de 4 000 000 bytes (Vercel no deja responder más de 4.5 MB), responde 422: «El período seleccionado es muy grande. Por favor, exporta por año fiscal o reduce el rango de fechas.».
- **Formato del archivo.** UTF-8 con BOM, comas y fines de línea CRLF (RFC 4180). Un texto que empieza con `=`, `+`, `-` o `@` sale con un apóstrofo delante, para que la hoja de cálculo no lo ejecute como fórmula.
- **Respuesta.** `Cache-Control: private, no-store`. El archivo se llama `ventas-<desde>-a-<hasta>.csv`, o `ventas-anio-fiscal-<año>.csv` con `anio`.
- **Auditoría.** Cada exportación queda como `exportar_estadisticas_csv`.
- **En la pantalla.** El selector *Período del CSV* («El que se ve en pantalla» o «Año fiscal 2026», con los años que tienen ventas) y el botón **Exportar CSV**, que muestra «Exportando…» y, si algo falla, el mensaje en un aviso.

**Respuesta de `/estadisticas/datos`.** `{ ok, vacio, rango, filtros, kpis, serie, topProductos, topCategorias, rankingVendedores, fiscalVsInterno, porDiaSemana, insights }`. Cuando `vacio` es `true` la pantalla muestra un mensaje amable en lugar de los gráficos.

**Funciones SQL** (`db/migrations/06_migracion_fase6.sql`, todas de solo lectura y `STABLE`):

| Función | Para qué |
|---|---|
| `zona_negocio()` | Zona horaria del negocio |
| `estadisticas_lineas(desde, hasta, vendedor, categoria)` | Una fila por línea de venta del período con su neto, bruto (con impuesto repartido), costo y si tiene costo |
| `estadisticas_kpis(...)` | Los indicadores del período |
| `estadisticas_serie(..., agrupar)` | Ventas por día, semana o mes, con ceros |
| `estadisticas_top_productos(..., limite)` | Principales por cantidad y por monto, y el de mejor margen |
| `estadisticas_top_categorias(..., limite)` | Principales categorías y "otras" |
| `estadisticas_vendedores(desde, hasta, categoria)` | Ranking de vendedores (une `usuarios` y `roles`) |
| `estadisticas_dia_semana(...)`, `estadisticas_mejor_dia(...)` | Ventas por día de la semana y el mejor día |
| `estadisticas_panel(...)` | Todo lo anterior, más el período anterior, en una sola llamada |

El período se mide por el **día local del negocio**: una venta de las 23:59 pertenece a su día aunque en UTC ya sea el siguiente. La migración agrega el índice `idx_ventas_usuario` (los otros tres que pedía la fase ya existían desde la Fase 1) y no cambia ninguna tabla ni función existente.

**Límites.** El permiso `estadisticas.ver` muestra a todo el equipo (no hay un "solo mis ventas" para esta pantalla). Las ventas anteriores a que se registrara el costo de cada producto tienen `costo_unitario` en cero: por eso el margen avisa cuánto de lo vendido tiene costo.

## Listo para el mercado (semana 9)

Lo que la semana 9 agregó alrededor de los módulos: accesibilidad, aplicación instalable, buscadores, errores y una integración externa. La operación diaria de todo esto (verificar, actualizar, resolver incidentes) está en [`docs/operacion.md`](operacion.md).

### Accesibilidad (issue #31)

- **Acceso, punto de venta y formulario de producto: cada campo tiene un `<label for>` real**, también las filas que dibuja Alpine (cantidades del carrito, variantes, componentes del kit), con `:id` y `:for`. Se ve donde el diseño tiene lugar y es `sr-only` donde no, como el buscador y las celdas de las tablas. El placeholder queda como ejemplo, nunca como etiqueta.
- **Estados anunciados.** Una región `role="status"` anuncia «Entrando al sistema…», «Cobrando la venta…», «Guardando producto…» y «Exportando las ventas a CSV…», y el formulario se marca `aria-busy`. Un botón deshabilitado no anuncia que cambió su texto.
- **La frase animada del acceso.** Ya no se anuncia letra por letra: el lector lee el texto completo una vez y, con «reducir movimiento», aparece entera.
- **Errores del acceso.** El mensaje de error queda ligado a los campos con `aria-invalid` y `aria-describedby`.

### Aplicación instalable y sin conexión (issue #31)

| Pieza | Qué hace |
|---|---|
| `GET /manifest.json` (`controllers/pwa.js`) | Manifiesto dinámico: `public/manifest.json` es la base (pantalla completa, idioma, íconos) y se le ponen el nombre y el color del negocio. JCL Sport se instala como «JCL Sport». Antes del asistente inicial, como «Andeliza ERP». La ruta va antes de `express.static` |
| `public/icons/` y `public/favicon.ico` | Íconos de 192, 512 y 512 *maskable*, `apple-touch-icon` de 180, favicon e imagen Open Graph de 1200 × 630, hechos con la «A» del logo de Andeliza |
| `public/sw.js` | El Service Worker (tabla de abajo). Lo registra `views/partials/head.ejs` en cada página |
| `GET /offline` (`views/offline.ejs`) | Pantalla sin conexión, pública. Sin layout ni CDN, con el nombre y los colores del negocio, «Reintentar» y recarga sola al volver la red |
| `asset()` (`utils/assets.js`) | Versiona cada archivo de `public/` con la huella SHA-256 de su contenido: `/js/pos.js?v=3f2a9c1e04`. Todas las vistas piden así su CSS y su JavaScript |

| Petición (solo GET del mismo dominio) | Estrategia del Service Worker |
|---|---|
| `/pos`, `/finanzas`, `/api`, `/facturas`, `/inventario`, `/categorias`, `/clientes`, `/proveedores`, `/configuracion`, `/estadisticas`, `/perfil`, `/onboarding`, `/cambiar-contrasena`, `/logout` y `/` | **Privada:** siempre al servidor y nunca se guarda. Una navegación sin red muestra `/offline` |
| `/css/`, `/js/`, `/img/`, `/icons/`, `/favicon.ico` | **Cache-first.** Con `?v=` (huella) se sirve de la caché sin preguntar, y al guardar una versión se borran las anteriores del mismo archivo. Sin versión se sirve la copia y se revalida en segundo plano |
| `/offline`, `/privacidad` (lista blanca) | **Network-first:** el servidor y, sin red, la copia |
| Todo lo demás (`/login`, `/recuperar`, `/manifest.json`…) | Al servidor, sin guardar. Una navegación sin red muestra `/offline` |
| POST, PUT, PATCH, DELETE y otros dominios (CDN, Supabase) | No se tocan |

Nunca se guarda una respuesta con `Cache-Control` `no-store` o `private` (toda página con sesión, los PDF y los CSV), redirigida, distinta de 200 u opaca.

### Buscadores y errores (issue #32)

- **`views/partials/head.ejs`.**
  - `meta description`: cada vista puede mandar `descripcion`; el acceso y la privacidad tienen la suya.
  - Open Graph: `og:title`, `og:description`, `og:image` y `og:url` con dirección absoluta, más `og:site_name` y `og:locale es_HN`.
  - `twitter:card`, favicon, `apple-touch-icon`, el manifiesto y `theme-color` con el color primario del negocio.
- **`views/partials/meta.ejs`.** Lo mínimo de toda página, incluido el token de propiedad (que sigue en un solo lugar). Lo comparten `head.ejs` y la pantalla sin conexión.
- **Dirección absoluta.** La dirección de Open Graph sale de `URL_PUBLICA`, si existe, o de la petición, que detrás del proxy de Vercel ya es `https`.
- **`public/robots.txt`.** Permite `/login`, `/privacidad` y los íconos; prohíbe el resto. No lleva `Sitemap`, porque cada instancia tiene su dominio.
- **404 (`noEncontrada` en `utils/errores.js`).** Es el mismo para las rutas inexistentes, las funcionalidades apagadas, un producto o una factura que no existe.
  - A un `fetch` (`Accept: application/json`) le responde `{ "error": "…" }`.
  - Al navegador, la página propia: la dirección pedida (escapada), «Iniciar sesión» o «Ir al inicio» según haya sesión, «Volver a la página anterior» si hay historial, y `noindex`.
  - Las páginas 403 y 500 también piden `noindex`.
- **`/salud` no cambió.**

### Tipo de cambio de referencia (issue #33)

`services/externoService.js` consulta el dólar en la moneda del negocio (L → HNL, Q → GTQ, ₡ → CRC, C$ → NIO) en ExchangeRate-API (`https://open.er-api.com/v6/latest/USD`, sin llave).

- **Consulta.** Usa `fetch` nativo con 3 s de límite y la hace en paralelo con el panel de inicio.
- **Caché.** En memoria, 6 h. Si falla, reintenta a los 10 min y conserva el último dato bueno.
- **Nunca lanza.** Ante cualquier falla devuelve `null` y el panel sale sin la tarjeta.
- **Variables.** `TIPO_CAMBIO_URL` cambia el proveedor y `TIPO_CAMBIO_DESACTIVADO=1` lo apaga. Las pruebas lo apagan y simulan el proveedor: nunca salen a internet.

### Avisos por Telegram y monitoreo

[ADR 004](decisiones/004-notificaciones-telegram.md). La activación paso a paso está en [`operacion.md`](operacion.md#12-avisos-por-telegram-y-monitoreo).

| Ruta | Acceso | Qué hace |
|---|---|---|
| `GET /suscripcion` | público | El QR y el botón que abren el bot (`https://t.me/<TELEGRAM_BOT_USUARIO>`), con los tres pasos. 404 sin el bot |
| `POST /api/telegram/webhook` | público, con la cabecera `X-Telegram-Bot-Api-Secret-Token` | Atiende el bot. 404 sin `TELEGRAM_BOT_TOKEN` o sin `TELEGRAM_WEBHOOK_SECRET`; 401 con otro secreto. A Telegram siempre le responde 200 |
| `GET /api/cron/salud` | público, con `CRON_SECRET` en `Authorization: Bearer` o en `?token=` | 200 `{ ok: true }`; 503 con la base caída o colgada más de 5 s, y la alerta por Telegram. 404 sin `CRON_SECRET` |
| `POST /perfil/telegram/enlace` | **solo el rol administrador** (`requireAdmin`; otro rol: 403 y auditoría) | Genera el enlace `https://t.me/<bot>?start=dueno_<código>`: un código aleatorio de un solo uso que vence en 15 minutos. En la base va su huella. `no-store` |
| `POST /perfil/telegram/desvincular` | solo el rol administrador | Deja de recibir las alertas de ventas, con su auditoría |

**El bot** (`controllers/telegram.js`). Solo atiende chats privados:

- `/start` saluda con el nombre del negocio y muestra el botón **«Compartir mi número»** (`request_contact`).
- Al tocarlo, el contacto llega con `user_id`. Solo vincula si es el de quien escribe: un número escrito o el contacto de otra persona no vinculan.
- El número se normaliza (`utils/telefono.js`): solo dígitos, con el código del país si tiene 8. Después se busca entre los clientes **activos**.
- Si está, se guarda en `telegram_suscriptores`. Un número y un chat aparecen una sola vez: si el número llega desde otra cuenta, pasa a esa.
- `/stop`, o bloquear el bot, deja la fila inactiva.

**Los mensajes.** Van como texto plano, con 3 s de límite, y nunca lanzan (`services/telegramService.js`). El aviso de una venta (`services/avisosService.js`) lleva el negocio, el comprobante, la fecha, el total y si quedó pendiente; ni productos ni vendedor.

**Después de responder.** El envío corre con `utils/segundoPlano.js`, que lo registra con `waitUntil` de Vercel cuando existe, para que la función no se congele antes de terminar.

**Las alertas de ventas a los administradores** ([ADR 005](decisiones/005-alertas-duenos-telegram.md)):

- **Vincular.** `/start dueno_<código>` busca la huella del código vigente, lo gasta y, si la cuenta sigue siendo administradora y activa, guarda el chat en `usuarios.telegram_chat_id`. Responde «¡Listo! Recibirás alertas de ventas aquí.» o «No tienes permisos para recibir alertas de ventas.». Un código inválido, vencido o usado recibe «Este enlace no es válido o ya venció».
- **Cada venta nueva**, después de responder: «💰 Nueva venta: <comprobante> - <total>» a los administradores vigentes con chat (`models/duenos.js` vuelve a comprobar el rol). Un 403 de Telegram los desvincula.
- **Las bajas.** `/stop` y bloquear el bot dan de baja al chat como cliente y como administrador.

**La alerta de base caída** (`services/alertasService.js`):

- **Hacia dónde.** Va a `TELEGRAM_CHAT_ID_ALERTAS`, como máximo una vez cada 30 minutos por instancia. Nombra la instancia por `URL_PUBLICA`, el dominio de la petición o el de producción de Vercel.
- **Sin cron.** `db.js` avisa cuando una consulta no alcanza la base (`esFallaDeConexion` en `utils/errores.js`). La alerta se confirma con otra consulta 2 s después.
- **Con cron.** `controllers/monitoreo.js` se registra antes del middleware del negocio. Lo llama `.github/workflows/cron-salud.yml` cada 5 minutos, con el secret `CRON_SECRET` del repositorio.

## Perfil y menú de usuario

| Método y ruta | Quién | Qué hace |
|---|---|---|
| `GET /perfil` | Cualquier usuario con sesión | Datos de la persona (nombre, usuario, rol, último acceso, acceso anterior, cuenta creada y contraseña cambiada), su matriz de permisos y los módulos que puede abrir |
| `GET /perfil/actividad` | Cualquier usuario con sesión | Sus últimos 20 movimientos (`auditoria` con `usuario_id` = el de la sesión): fecha y hora, acción, entidad, descripción e IP |

- **Matriz "Tus permisos".** Se lee de `roles_permisos` en cada visita (no está escrita en el código), agrupada por módulo, con ✔ para lo que el rol tiene y — para lo que no. Las acciones que un módulo no ofrece salen en blanco. El administrador tiene todo por definición.
- **Regla de propiedad.** Estas rutas nunca reciben un id de usuario: usan el de la sesión. Los intentos fallidos de inicio de sesión sobre la cuenta aparecen resaltados, para que la persona note si alguien probó su contraseña.
- **Último acceso.** Es el inicio de la sesión actual (el inicio de sesión lo registra al entrar). En *Mi perfil* también se muestra el **acceso anterior**, tomado de la auditoría.
- **Menú del encabezado.** Un círculo con la inicial del nombre y un ícono según el rol (administrador: escudo. Supervisor: insignia. Vendedor: bolsa. Contador: calculadora. Los roles creados por el administrador: persona). Al abrirlo muestra nombre, usuario, rol y último acceso, y las opciones *Mi Perfil*, *Cambiar contraseña*, *Mi actividad*, *Ir a Configuración* (solo administrador) y *Cerrar sesión* (en rojo, un `POST /logout`). Se cierra con la tecla ESC o con un clic fuera. En el celular (menos de 640 px) se muestra como una hoja inferior.
- **Sidebar.** En la parte de abajo, fijos y con un separador, *Cambiar contraseña* y *Salir*. Llevan el atributo `title` como ayuda al pasar el cursor (el menú lateral no tiene un modo contraído).

## Configuración opcional (`client.config.js` > `valoresPorDefecto`)

Todas son opcionales: si no existen se usa el valor de la derecha.

| Clave | Valor por defecto | Para qué sirve |
|---|---|---|
| `diasValidezCotizacion` | `15` | Días de vigencia que muestra la cotización |

Desde la Fase 6.5 `unidadesDecimales` ya no existe: cada unidad del catálogo maestro dice si se vende en fracciones (`decimal: true`). La moneda, el formato de fecha y la zona horaria de `valoresPorDefecto` son solo los valores de fábrica: lo que rige es lo que el negocio eligió en su base (ver *client.config.js como catálogo maestro*). Desde la Fase B1, si los precios incluyen el ISV es un parámetro con historial (`ventas.precios_incluyen_isv`) y no una opción de este archivo.

## Finanzas y contabilidad (`/finanzas`, solo administrador)

Seis pestañas: **Resumen**, **Por cobrar**, **Por pagar**, **Movimientos**, **Libro diario** y **Reportes**.
Todo el dinero se registra con **partida doble**: cada operación genera una partida (asiento) cuyo Debe y Haber suman
exactamente lo mismo. La base de datos lo impone con dos candados: una partida descuadrada no se confirma, y lo ya
registrado no se modifica ni se borra (un error se corrige con una **contrapartida**, que queda a la vista en el libro).

### Cómo se inicia
Desde el Resumen, botón **Iniciar contabilidad hoy** (o `SELECT generar_apertura_contable();`). Eso toma el estado de hoy como
punto de partida: **Inventario** (existencias a costo) **+ Cuentas por cobrar** (ventas pendientes) **= Capital**. Caja y Bancos
arrancan en cero: con *Saldo inicial* se registra con cuánto dinero empezó el negocio. Lo anterior a ese día no entra al libro
(sigue visible en Facturas) y no se puede registrar nada con fecha anterior. Mientras no se inicie, el POS vende igual y no genera partidas.

### Plan de cuentas
| Código | Cuenta | Tipo |
|---|---|---|
| 1101 / 1102 | Caja general / Bancos | Activo |
| 1201 | Cuentas por cobrar | Activo |
| 1301 | Inventario de mercadería | Activo |
| 1401 | Crédito fiscal del impuesto sobre ventas *(migración 15)* | Activo |
| 2101 | Cuentas por pagar | Pasivo |
| 2201 | Impuesto sobre ventas por pagar (tasa general) | Pasivo |
| 2202 | Impuesto sobre ventas por pagar, tasa especial *(migración 15)* | Pasivo |
| 3101 | Capital y aportes | Patrimonio |
| 4101 | Ventas | Ingreso |
| 4201 a 4205 | Intereses, alquileres, servicios, inversiones y otros ingresos | Ingreso |
| 4206 | Comisiones ganadas *(migración 08)* | Ingreso |
| 5101 | Costo de ventas | Gasto |
| 5201 | Ajustes de inventario (mermas y sobrantes) | Gasto |
| 6101 a 6105 | Logística, marketing, operativos, mantenimiento y otros gastos | Gasto |
| 6106 | Servicios públicos: agua, luz, internet y teléfono *(migración 08)* | Gasto |
| 6107 | Impuestos municipales, tasas y contribuciones *(migración 08)* | Gasto |

El sistema ubica cada cuenta por su `clave` (no por el código), así que se puede renumerar sin romper nada. Las cuentas 6106, 6107 y 4206 continúan la numeración: 6105 y 4205 ya eran *Otros* y no se renumeraron porque esos códigos aparecen en partidas registradas y en reportes impresos.

**Categorías de gasto y tipos de ingreso.** Cada categoría de gasto es una cuenta `gasto_<clave>` y cada tipo de ingreso una cuenta `ingreso_<clave>`. Desde la migración 08, `registrar_gasto` y `registrar_ingreso` ya no tienen una lista fija: aceptan una clave si su cuenta existe, está activa y es del tipo correcto (una clave como `ventas` no puede usarse para apuntar a la cuenta de ventas). Hay 7 categorías de gasto (logística, marketing, operativos, mantenimiento, **servicios**, **impuestos** y otros) y 6 tipos de ingreso (intereses, alquileres, servicios, inversiones, **comisiones** y otros). *Impuestos* es un gasto del negocio (impuestos municipales, permisos de operación, tasas de aseo y bomberos, contribuciones): no tiene que ver con el ISV por pagar (2201), que es el impuesto cobrado en las ventas y es un pasivo. Qué categorías **ofrece** cada negocio lo decide su catálogo (ver *client.config.js como catálogo maestro*); que la categoría **exista** lo decide el plan de cuentas.

### Qué partida genera cada operación
| Operación | Debe | Haber |
|---|---|---|
| Venta pagada en el POS en efectivo | Caja (total) · Costo de ventas | Ventas (subtotal) · Impuesto por pagar · Inventario |
| Venta pagada con tarjeta, transferencia o cheque | Bancos (total) · Costo de ventas | Ventas (subtotal) · Impuesto por pagar · Inventario |
| Venta pendiente en el POS | Cuentas por cobrar (total) · Costo de ventas | Ventas · Impuesto por pagar · Inventario |
| Abono de un cliente (o «Marcar pagada» en Facturas) | Caja o Bancos, según el método | Cuentas por cobrar |
| Ingreso cobrado / por cobrar | Caja o Bancos / Cuentas por cobrar | Cuenta del ingreso |
| Gasto pagado / por pagar | Cuenta del gasto | Caja o Bancos / Cuentas por pagar |
| Compra pagada / por pagar | Inventario · Crédito fiscal, si la factura trae CAI y el negocio está registrado | Caja o Bancos / Cuentas por pagar |
| Pago a proveedor | Cuentas por pagar | Caja o Bancos |
| Anulación de cualquiera (también de una factura) | (invierte la partida original) | |

### Cuentas por cobrar y por pagar
- **Por cobrar**: ventas del POS dejadas como «Pendiente de pago» e ingresos «Por cobrar». **Por pagar**: compras y gastos «Por pagar».
- Cada deuda trae su saldo, su fecha de vencimiento y su antigüedad: *Al día*, *Vencido 1 a 30*, *31 a 60*, *61 a 90* y *Más de 90 días*.
  Si el documento no trae vencimiento se supone `configuracion_negocio.dias_credito` (30 por defecto) y se marca «(est.)».
- **Abonos y pagos parciales**: la deuda baja, el dinero entra o sale de Caja o Bancos, y cuando el saldo llega a cero el documento pasa a cobrado o pagado.
  No se puede abonar más que el saldo, ni con fecha futura ni anterior al documento. Un abono o pago se puede **anular** y la deuda vuelve a quedar pendiente.
- En el POS, al dejar una venta pendiente se puede poner el vencimiento (atajos de 15, 30 y 60 días). En **Facturas**, «Marcar pagada» cobra el saldo que falte en Caja.

### Movimientos
Ingresos varios, gastos y compras de inventario, cada uno con su condición (*Cobrado/Pagado* o *Por cobrar/Por pagar*).
Una **compra** sube el stock (por variante si el producto las tiene) y recalcula el costo del producto con **promedio ponderado**.
Se pueden anular ingresos, gastos y compras que no tengan cobros o pagos.

**Compras con factura del proveedor (Fase B1, [ADR 015](decisiones/015-isv-de-compras-y-su-anulacion.md)).** Con «La factura tiene CAI», la compra guarda el número de 16 dígitos y el CAI del proveedor, y separa el ISV por tasa. El ISV escrito puede diferir del calculado hasta `compras.tolerancia_isv` (L 1.00). La misma factura de un proveedor no se registra dos veces. `anular_compra` saca las unidades al costo con que entraron y se rechaza si ya no están o si la compra tiene pagos. Los totales de *Movimientos* no suman lo anulado.

**Gastos (semana 7).** En la pestaña *Gastos*, debajo de la condición se lee el saldo de un gasto por pagar («Saldo L 900.00 de L 1,500.00») o de qué cuenta salió uno pagado («Salió de Caja general»). Cada gasto tiene:

- **Pagar** (`finanzas.crear`, solo si tiene saldo): muestra total, pagado y saldo, propone el saldo como monto y registra el pago por `POST /finanzas/cxp/pagos` con `origen: 'gasto'`, igual que desde *Cuentas por pagar*. Se puede pagar una parte. Partida: Cuentas por pagar / Caja o Bancos.
- **Ver asiento contable** (`finanzas.ver`): lleva a `/finanzas/partidas?gasto=ID`, el libro diario filtrado con el gasto, sus pagos y sus anulaciones.
- **Anular** (`finanzas.eliminar`): admite un motivo opcional, que queda en la auditoría junto con la anulación. Si el gasto tiene pagos vigentes, la ventana explica que hay que anularlos primero en *Cuentas por pagar* y no ofrece confirmar; la base también lo rechaza.

El botón *Nuevo* aparece solo con `finanzas.crear`. Las rutas exigen los mismos permisos en el servidor. Las pruebas del flujo completo están en `tests/integration/gastos.test.js`.
El selector de categoría (gastos) y de tipo (ingresos) muestra solo lo que el negocio tiene activo, con su nombre del catálogo. Las categorías nuevas aparecen en el libro diario, la balanza y el estado de resultados como cualquier otra cuenta de gasto o de ingreso: los reportes agrupan por tipo de cuenta, no por una lista.

### Inventario del libro y existencias
El stock puede cambiar por fuera del libro (por ejemplo, editando un producto). Cuando la diferencia con el libro llega a L 1.00 o más,
el Resumen ofrece **Conciliar inventario**: la diferencia va a *capital* (mercadería inicial) o a *ajuste de inventario* (mermas y sobrantes, que pasa por resultados).

### Reportes (PDF)
| Reporte | Qué muestra |
|---|---|
| Estado de resultados | Ingresos − costo de ventas − gastos = utilidad, con el porcentaje de cada línea sobre los ingresos |
| Flujo de caja | Saldo inicial + entradas − salidas = saldo final de Caja y Bancos, por tipo de operación |
| Balance general | Activos = Pasivos + Patrimonio, con la verificación de que cuadra |
| Antigüedad de saldos | Por cobrar y por pagar repartidos por días de atraso |
| ISV del mes (Fase B1) | Base e ISV de ventas y de compras por tasa, el neto, los comprobantes internos gravados que se cobraron sin ISV y el cuadre con las cuentas 1401, 2201 y 2202. También en CSV, un documento por fila e impuesto |

Los ingresos y gastos se reconocen cuando ocurren, no cuando se cobran o pagan: por eso la utilidad puede ser distinta del flujo de caja.

El reporte de ISV sale de los documentos (`isv_documentos`) y se compara con el libro (`isv_cuadre`), en `db/funciones/62_reporte_isv.sql`. Una anulación resta en el mes en que se anula ([ADR 016](decisiones/016-reporte-de-isv.md)).

### Endpoints de la Fase 4
| Método y ruta | Qué hace |
|---|---|
| `GET /finanzas` | Resumen: tarjetas y gráfico de 6 meses |
| `POST /finanzas/iniciar` · `/saldo-inicial` · `/conciliar-inventario` | Inicio, saldo inicial de Caja o Bancos y conciliación |
| `GET /finanzas/cxc` · `/cxp` (y `/datos`) | Pantalla y lista JSON de cuentas por cobrar o por pagar |
| `GET /finanzas/cxc/:origen/:id` · `/cxp/:origen/:id` | Historial de abonos o pagos de un documento |
| `POST /finanzas/cxc/abonos` · `/cxp/pagos` | Registra un abono o pago (`origen`, `doc_id`, `monto`, `fecha`, `cuenta`, `notas`) |
| `POST /finanzas/cxc/abonos/:id/anular` · `/cxp/pagos/:id/anular` | Anula un abono o pago |
| `GET /finanzas/movimientos` (y `/datos?tipo=`) | Ingresos, gastos y compras |
| `POST /finanzas/ingresos` · `/gastos` · `/compras` | Registra con su condición de pago |
| `POST /finanzas/ingresos/:id/anular` · `/gastos/:id/anular` · `/compras/:id/anular` | Anula (una compra exige motivo) |
| `GET /finanzas/partidas` (y `/datos`, `/balanza`) | Libro diario y balanza de comprobación |
| `POST /finanzas/partidas` · `/partidas/:id/anular` | Asiento manual y su anulación |
| `GET /finanzas/reportes/{estado-resultados,flujo-caja,balance-general,antiguedad-saldos,isv}.pdf` | Reportes (`?descargar=1` para bajarlos). El de ISV recibe `mes=AAAA-MM` |
| `GET /finanzas/reportes/isv.csv?mes=AAAA-MM` | Los documentos del reporte de ISV |

Las rutas responden 404 si `funcionalidades.finanzas` está en `false`; las compras, si `compras` está en `false`.
Ajustes en la base (`configuracion_negocio`): `zona_horaria` (para saber qué día es «hoy») y `dias_credito`.

## Instalación por cliente (multi-instancia)

Andeliza se despliega **una vez por cliente** con el mismo repositorio (decisión D-07). Cada instancia tiene su proyecto de Vercel y su base de Supabase:

| Instancia | Dirección | Base | Seed con que se instaló |
|---|---|---|---|
| Desarrollo y pruebas | `andeliza-erp.vercel.app` | El Supabase de siempre | `db/seed.sql` (datos de prueba completos) |
| Producción de JCL Sport | `andeliza-jcl-sport.vercel.app` | Un Supabase nuevo | `db/seed-produccion.sql` (datos mínimos) |

Lo único que distingue a una instancia de otra está en tres lugares:

- Las **variables de entorno** de su proyecto de Vercel: `DATABASE_URL`, `SESSION_SECRET`, `SUPABASE_URL` y `SUPABASE_KEY`, más las opcionales `URL_PUBLICA`, `TIPO_CAMBIO_URL` y `TIPO_CAMBIO_DESACTIVADO` de la semana 9. Todas se describen en [`docs/operacion.md`](operacion.md#2-variables-de-entorno).
- El contenido de **`configuracion_negocio`** en su base: nombre, RTN, logo, paleta, unidades, moneda…
- El **seed** con que se instaló.

El código no contiene nada propio de un negocio.

**Cómo se instala un cliente nuevo.**

1. **Supabase.** Crear un proyecto nuevo y guardar la contraseña de la base. Instalar la base con la herramienta (`npm run migrar -- --aplicar --url-env <variable> --confirmar "base postgres"`, [db/README.md](../db/README.md#instalación-de-una-instancia-nueva-producción)) y después, en *SQL Editor*, `db/seed-produccion.sql`. **Antes de ejecutar el seed**, reemplazar en una copia local el marcador `CAMBIAR_ESTA_CLAVE_ANTES_DE_EJECUTAR` por una contraseña temporal (8 caracteres o más, con letras y números): si se ejecuta sin reemplazarlo, la política de contraseñas lo detiene y no se crea ningún usuario. El seed también se detiene con un mensaje si falta la migración 07 o las funciones, y no cambia nada si la base ya tiene usuarios.
2. **Vercel.** Crear un proyecto nuevo e importarle **este mismo repositorio**. Configurar sus cuatro variables: la `DATABASE_URL` del *Transaction pooler* de la base nueva (puerto 6543), un `SESSION_SECRET` largo y distinto del de las otras instancias, y la `SUPABASE_URL` y la `SUPABASE_KEY` (`service_role`, solo en el servidor) de ese mismo proyecto.
3. **Primer despliegue.** Abrir `/salud`: debe decir `ok` y `conectada`.
4. **Cuentas.** Antes de compartir la dirección, entrar con `soporte` (con la contraseña temporal que se puso en el seed) y cambiarla; después con `admin` y cambiarla. El sistema obliga a las dos cosas.
5. **Configuración del negocio.** El administrador del cliente ve el asistente de configuración inicial (sección siguiente). `soporte` no lo ve.
6. **Dominio propio** (opcional): Vercel > *Settings* > *Domains*.

**Cómo se actualizan todas las instancias.** Desde la Fase A, con la herramienta en cada base (`npm run migrar -- --aplicar`): primero en desarrollo y después en la de cada cliente, y recién entonces se fusiona el código. Las migraciones son aditivas y van antes del código ([operacion.md](operacion.md#3-publicar-una-versión)). Si los dos proyectos de Vercel siguen la misma rama, un `push` despliega en los dos a la vez: por eso la migración tiene que estar en ambas bases antes. Lo recomendable es que el proyecto de producción siga una rama propia (por ejemplo `produccion`) y se promueva con un *merge* cuando desarrollo esté verificado.

## `client.config.js` como catálogo maestro

**La regla (decisión D-08): el archivo dice qué existe; la base dice qué eligió este negocio.** El archivo es igual para todas las instancias y no se edita para un cliente. Contiene:

| Catálogo | Qué trae | Lo elige el negocio en |
|---|---|---|
| `unidades` | 21 unidades de venta. Las de `decimal: true` (kilo, libra, onza, quintal, metro, yarda, pie, litro, galón) se venden en fracciones | `unidades_activas` |
| `tiposVariante` | Talla, color, equipo, material, acabado, capacidad, presentación | `tipos_variante_activos` |
| `opcionesVariante` | Las opciones de cada tipo, por grupos: tallas XS a XXXL y 28 a 46, 15 colores, 6 equipaciones, materiales, acabados, capacidades y presentaciones | `opciones_variante_activas` |
| `categoriasGasto` / `tiposIngreso` | 7 categorías de gasto y 6 tipos de ingreso, cada uno con su cuenta en el plan de cuentas. Vienen activos todos menos *comisiones*, que solo usan los negocios que cobran comisiones o referidos | `categorias_gasto_activas`, `tipos_ingreso_activos` |
| `monedas`, `formatosFecha`, `zonasHorarias` | L, $, Q, ₡ y C$; tres formatos; ocho zonas de Centroamérica y México. Las tasas de impuesto no están aquí: salen de la tabla `parametros` | `moneda`, `formato_fecha`, `zona_horaria` |
| `paletas` | Diez paletas validadas | `paleta_id`, `color_primario`, `color_acento` |
| `metodosPago`, `documentosIdentidad` | Efectivo, transferencia, tarjeta y cheque; RTN, DNI, cédula, pasaporte y NIT | Todavía sin pantalla: quedan listos para HU-31 |

**Cómo se guardan las elecciones.** Son columnas de `configuracion_negocio` (migración 07). Las listas son arreglos JSON (`unidades_activas = ["unidad","par"]`) y las opciones de variante un objeto por tipo (`{"talla":["S","M"],"color":["Rojo"]}`). Una columna en `NULL` significa "las predeterminadas del catálogo" (las marcadas `predeterminada: true`), que reproducen exactamente lo que el sistema hacía antes de la Fase 6.5: una instalación existente que no toca nada se ve y se comporta igual.

**Cómo se leen.** `middlewares/negocio.js` carga la fila una vez por petición (lectura por llave primaria, sin caché: en Vercel cada instancia tendría la suya) y la deja en `res.locals.negocioActual`, también para las pantallas sin sesión. `utils/catalogo.js` (`resolver`) la convierte en lo vigente: descarta lo que no existe en el catálogo, ordena como el catálogo y, si no queda nada, usa las predeterminadas. Lo mismo hace `models/negocio.js` con la moneda, el formato de fecha y la zona horaria, que aplica a `utils/formato.js` para que todos los montos y fechas (pantallas, PDF y el `window.APP` del navegador) usen lo elegido.

**Dónde se usa cada elección.** Las unidades y las variantes, en el formulario de producto y su validación. El "decimal" de la unidad, en el punto de venta. Las categorías y los tipos, en *Finanzas → Movimientos*. La tasa, en las ventas con comprobante interno (con CAI manda la tasa del CAI). La paleta, en todas las pantallas y en los PDF.

**Lo desactivado no se pierde.** Si un producto ya usa una unidad, un tipo de variante o una opción que se desactivó, el formulario la sigue mostrando marcada "(inactiva)" y el producto se guarda sin cambiarla; un producto que se vende por metro se sigue vendiendo en fracciones. Lo que se bloquea es **elegirla** para un producto nuevo o cambiar otro producto a ella. *Configuración* avisa cuántos productos usan una unidad antes de desactivarla.

**Se cambia en** *Configuración → Negocio*, en tres tarjetas con su propio botón de guardar: *Colores del negocio* (`PUT /configuracion/apariencia`), *Moneda, fechas e impuesto* (`PUT /configuracion/regional`) y *Catálogo del negocio* (`PUT /configuracion/catalogo`). Las tres exigen `configuracion.editar`, aceptan solo valores del catálogo y quedan en la auditoría.

**Para agregar una opción** (otra unidad, otra paleta) basta con añadirla a su lista en el archivo. Una categoría de gasto o un tipo de ingreso nuevo necesita, además, su cuenta en el plan de cuentas (`gasto_<clave>` o `ingreso_<clave>`), agregada en una migración como la 08; las funciones contables no se tocan. Una prueba compara las dos listas para que el catálogo nunca ofrezca algo que la base rechazaría.

## Asistente de configuración inicial (onboarding)

**A quién se le muestra (decisión D-09).** A la persona con `usuarios.onboarding_pendiente = TRUE` mientras `configuracion_negocio.onboarding_completado = FALSE`. En una instalación con el seed de producción solo `admin` tiene la marca; `soporte` no. Las instalaciones que ya existían no lo ven: ningún usuario tiene la marca. `utils/permisos.js` lo resuelve como `debeOnboarding` al cargar la sesión (la misma consulta lee las dos marcas).

**Bloqueo.** En `middlewares/auth.js`, después del cambio de contraseña obligatorio: cualquier ruta que no sea `/onboarding…` o `/logout` redirige a `/onboarding`, y las de datos responden 403 con `{ onboarding: true }`. Primero se cambia la contraseña temporal y después se configura.

| Paso | Qué pide | Validación | Ruta |
|---|---|---|---|
| 1. Bienvenida | Nada: explica los cinco pasos | — | `POST /onboarding/1` |
| 2. Datos del negocio | Si está registrado en el SAR, RTN, dirección, teléfono y correo. El RTN es opcional si no está registrado (Fase B1) | En vivo en el navegador y otra vez en el servidor: RTN de 14 dígitos (se guarda sin guiones), dirección de al menos 5 caracteres, teléfono con al menos 8 dígitos y correo con formato válido | `POST /onboarding/2` |
| 3. Logo | Una imagen PNG o JPEG | Vista previa y comprobación en el navegador; el servidor lee la cabecera del archivo (no se fía de la extensión) y exige al menos 200 × 200 píxeles y hasta 3 MB. Se sube a Supabase Storage con el mismo servicio de las fotos de producto y el logo anterior se borra | `POST /onboarding/3` |
| 4. Colores | Una de las diez paletas | Solo se acepta un identificador del catálogo. Al elegir, el asistente cambia de color en vivo | `POST /onboarding/4` |
| 5. Unidades y movimientos *(opcional)* | Las unidades que usa, con "unidad" y "par" ya marcadas para JCL Sport, y las categorías de gasto y tipos de ingreso que registra (servicios e impuestos vienen marcados; comisiones, no) | Al menos una de cada lista, todas del catálogo. "Saltar por ahora" no cambia nada | `POST /onboarding/5` |
| 6. Primer vendedor *(opcional)* | Nombre, usuario y contraseña inicial, con el componente de contraseñas | La política la valida `crear_usuario`; se le exige cambiarla al entrar. "Saltar y completar" cierra sin crearlo | `POST /onboarding/6` |

**Reglas.** Cada paso se guarda al continuar y `onboarding_paso` recuerda el más avanzado: si se sale, al volver retoma ahí. No se pueden saltar pasos (ni con `?paso=` ni enviando el formulario de uno posterior) y solo se puede volver **un** paso atrás. Si algo no es válido, el mismo paso lo explica y conserva lo escrito.

**Cierre.** El último paso llama a `completar_onboarding(usuario, ip)`, que comprueba **en la base** que estén el RTN (solo si el negocio está registrado en el SAR), la dirección, el teléfono, el correo, un logo propio y la paleta. Si falta algo lanza un error; si está todo, marca el negocio como configurado con su fecha, apaga la marca de los usuarios y lo registra en la auditoría. Desde entonces el asistente no vuelve a aparecer, tampoco si se restablece una contraseña.

**Diseño.** Usa un layout propio (`views/layouts/onboarding.ejs`), sin menú lateral: encabezado con el logo y el nombre del negocio, barra de avance "Paso X de 6", una tarjeta por paso y el botón principal a la derecha. El encabezado, la barra y los botones usan las variables CSS de la paleta, por eso cambian al instante al probar una en el paso 4.

## Política de contraseñas

**Quien decide es la base de datos.** `validar_contrasena` exige de 8 a 72 caracteres (72 bytes, el límite de bcrypt), al menos una letra y un número, y que no sea igual al nombre de usuario. La contraseña se guarda con bcrypt y una restricción `CHECK` impide guardar otra cosa. Nada de esto cambió en la Fase 6.5.

**El componente** (decisión D-10) está en `views/partials/clave.ejs` y `public/js/contrasena.js` y se usa en *Cambiar contraseña*, *Recuperar acceso*, *Configuración → Usuarios* (al crear) y el paso 6 del asistente. Tiene:

- La contraseña con un botón para mostrarla u ocultarla (con `aria-pressed`).
- La lista de requisitos, exactamente los de la base, con ✓ en verde o ✗ en gris que cambian mientras se escribe; cada uno dice "cumplido" o "pendiente" para los lectores de pantalla. Si se pasa de 72 bytes aparece ese requisito, sin cumplir.
- Una barra de fortaleza: **Débil** (no cumple, o solo el largo mínimo), **Media** o **Fuerte**, según la longitud (8, 12 y 16 caracteres) y la mezcla de mayúsculas, minúsculas y símbolos. Orienta, no bloquea.
- La confirmación, que avisa en verde o en rojo si coincide.
- El botón de guardar, deshabilitado hasta que se cumplen todos los requisitos y la confirmación coincide.

Para comparar con el usuario, el componente lee el del formulario (en *Recuperar* y al crear usuarios se actualiza mientras se escribe) o el de la sesión en *Cambiar contraseña*. El servidor vuelve a validar todo: enviar una contraseña débil saltándose la pantalla se rechaza igual que antes.

## Paletas de colores y contraste

**Reglas** (decisión D-11, en `utils/colores.js`, con las fórmulas de WCAG 2.1 y la distancia CIE76):

- Texto blanco sobre el color primario: contraste de al menos **4.5:1** (AA para texto normal).
- Acento sobre el primario: al menos **3:1**, porque el acento se usa encima del primario (marca del menú activo y, en la pantalla de acceso, la sombra del rótulo del logo y la franja de abajo).
- Distancia entre los dos: ΔE de al menos **25**; por debajo se verían como el mismo color.

**Pantalla de acceso (Semana 6).** No tiene colores fijos: el campo de marca es un degradado del primario (más oscuro hacia abajo, con un brillo del mismo primario aclarado), el logo va en un rótulo blanco con una sombra sólida del acento y el botón «Entrar» es el primario. Si el logo no carga, el rótulo muestra la inicial del negocio. Se revisó con seis paletas (cinco del catálogo y una propia) en escritorio, tableta y celular.

**Las diez paletas del catálogo**, medidas por el mismo código que usa el sistema:

| Paleta | Primario | Acento | Texto blanco sobre el primario | Acento sobre el primario | Distancia ΔE | Acento sobre blanco | Acento fuerte (sobre blanco) |
|---|---|---|---:|---:|---:|---:|---|
| Azul Deportivo (`azul-deportivo`) | `#1E40AF` | `#F59E0B` | 8.72:1 | 4.06:1 | 143 | 2.15:1 | `#CA8208` (3.13:1) |
| Verde Bosque (`verde-bosque`) | `#1B4332` | `#D8F3DC` | 11.08:1 | 9.38:1 | 68 | 1.18:1 | `#34A845` (3.07:1) |
| Rojo Fuego (`rojo-fuego`) | `#991B1B` | `#FCD34D` | 8.31:1 | 5.76:1 | 80 | 1.44:1 | `#B78D03` (3.08:1) |
| Morado Profundo (`morado-profundo`) | `#5B21B6` | `#F0ABFC` | 8.98:1 | 5.11:1 | 63 | 1.76:1 | `#E157F9` (3.03:1) |
| Gris Ejecutivo (`gris-ejecutivo`) | `#1F2937` | `#60A5FA` | 14.68:1 | 5.77:1 | 64 | 2.54:1 | `#4294F9` (3.07:1) |
| Naranja Cálido (`naranja-calido`) | `#C2410C` | `#FED7AA` | 5.18:1 | 3.83:1 | 65 | 1.35:1 | `#DE7803` (3.09:1) |
| Verde Menta (`verde-menta`) | `#047857` | `#A7F3D0` | 5.48:1 | 4.28:1 | 46 | 1.28:1 | `#17A865` (3.08:1) |
| Azul Noche (`azul-noche`) | `#0C4A6E` | `#38BDF8` | 9.46:1 | 4.42:1 | 46 | 2.14:1 | `#089EE1` (3.01:1) |
| Vino Tinto (`vino-tinto`) | `#7F1D3F` | `#FBBF24` | 9.77:1 | 5.85:1 | 96 | 1.67:1 | `#C08B04` (3.03:1) |
| Turquesa (`turquesa`) | `#115E59` | `#FDE68A` | 7.58:1 | 6.09:1 | 78 | 1.25:1 | `#B39003` (3.04:1) |

**El acento fuerte.** Ninguno de los acentos llega a 3:1 sobre blanco (son tonos claros, pensados para ir sobre el primario). Por eso el sistema deriva de cada uno un **acento fuerte**: el mismo tono, oscurecido en HSL hasta alcanzar 3:1 sobre blanco (WCAG 1.4.11 para elementos gráficos). Se usa en los gráficos de *Estadísticas* y *Finanzas*, en el anillo de foco del teclado y en las barras finas sobre fondo claro. Las pruebas comprueban que conserva el tono del acento (menos de 3° de diferencia).

**Cómo se aplican.** `views/partials/head.ejs` lee la paleta de `negocioActual` y emite dos cosas: la configuración de Tailwind (`primario`, `acento` y `acentofuerte`, de modo que `bg-primario`, `text-primario/80` y demás siguen funcionando) y las variables CSS `--primario`, `--acento`, `--acento-fuerte`, `--color-primario` y `--color-acento` en `:root`, que usan `public/css/app.css` y los gráficos. Lo incluyen todos los layouts, así que aplica a todas las pantallas, a la de acceso y a las de error. Los PDF (facturas, cotizaciones, reportes financieros y de estadísticas) reciben `negocio.colores.primario`. Si la base no tuviera el dato, valen los de la paleta de fábrica (Azul Deportivo).

**Validación.** Del navegador solo llega el identificador de la paleta (`paleta_id`): el servidor busca sus colores en el catálogo y los guarda. Cualquier color suelto que se mande se ignora. La base, además, rechaza un color que no tenga la forma `#RRGGBB` (`chk_negocio_colores`), lo que impide inyectar CSS por ese camino. `evaluar(primario, acento)` devuelve las medidas y, si una regla falla, un mensaje para la persona ("Con este color primario, el texto blanco no sería legible…"). Queda listo para el selector libre de colores, que es deuda de una fase futura.

## Cómo funciona

- **Sesión**: cookie firmada con `SESSION_SECRET` (`cookie-session`). No hay MemoryStore porque
  en Vercel cada petición puede caer en una instancia distinta.
- **Roles y permisos**: cada usuario tiene un rol y cada rol un conjunto de permisos (`modulo.accion`). El servidor los lee en cada petición y `requirePermiso` responde 403 si falta alguno. El menú solo muestra lo permitido. Ver [permisos.md](permisos.md).
- **Contraseñas**: se guardan con bcrypt (`pgcrypto`); 5 intentos fallidos bloquean la cuenta 15 minutos.
- **Funcionalidades**: si una bandera de `client.config.js` está en `false`, el módulo no sale en el
  menú y su ruta responde 404.
- **Tipos de pg**: `db.js` convierte BIGINT y NUMERIC a número y deja DATE como `'YYYY-MM-DD'`.
- **Fechas y zona horaria**: la base usa la zona de `valoresPorDefecto.zonaHoraria`. Los cortes de
  "hoy" y "este mes" se calculan con esa zona, no con UTC.
- **Vercel**: `vercel.json` incluye `views/**` y `public/**` en el despliegue (sin eso las vistas
  no se encuentran en producción).
- **Variantes y kits**: si un producto tiene variantes, el stock está en `variantes_producto` y
  `crear_venta` exige `variante_id`. Los componentes de un kit no pueden tener variantes, y un producto
  no puede ser variantes y kit a la vez. Al quitar una variante en el formulario se desactiva (no se borra,
  porque puede tener ventas); si se vuelve a agregar con el mismo nombre se reactiva.
- **Kits en pantalla** (Semana 6, issue #18): un kit no tiene stock propio. El inventario muestra «Puedes armar N» (lo que
  alcanza el componente más escaso) y cuál lo limita; el formulario lo dice arriba, enlaza a la sección Kit, explica los
  tres pasos y agrega la columna «Alcanza para» por componente. Al vender, `detalle_venta.componentes` guarda lo consumido.
- **Unidades y opciones de variante**: salen de `client.config.js` (`unidades`, `tiposVariante`, `tallas`, `equipos`).
  Un producto que ya tiene una unidad que no está en la lista (ej. `kilo`) la conserva al editarlo.
- **Búsqueda en vivo**: los listados cargan los datos una vez y filtran en el navegador (sin acentos ni
  mayúsculas), así responden al instante. Se dibujan de 60 en 60.
- **RTN**: es opcional. Si se escribe se guarda solo con dígitos (acepta guiones y espacios).
- **Agregar un módulo**: crear su router, controlador y modelo, y registrarlo en `app.js` antes
  de `routes/modulos.js`.

## Límites conocidos de la contabilidad

- La tarjeta entra a Bancos por el total: no se registra la comisión del procesador ni el tiempo en que el banco acredita el
  dinero (no hay una cuenta puente). Si el contador lo pide, sería una cuenta nueva y un ajuste en `cuenta_metodo_pago`.
- Una factura se anula completa: no hay devoluciones parciales ni notas de crédito. Anular una factura fiscal (con CAI) deja
  su número usado; si ya se entregó al cliente, el contador decide si corresponde una nota de crédito ante el SAR.
- Las ventas hechas antes de iniciar la contabilidad no tienen partida: al anularlas vuelve el stock, pero no hay asiento que
  revertir (la respuesta lo dice con `sin_partida`).
- El ISV de los gastos no se separa ni da crédito fiscal, y el crédito de las compras no se prorratea cuando también hay ventas exentas. El reporte de ISV lo advierte.
- No hay cierre de períodos: las partidas anteriores a hoy se pueden registrar mientras no sean anteriores al inicio de la contabilidad.

## Pendiente antes de producción real

No hay protección CSRF (la cookie es `HttpOnly` y `SameSite=Lax`, sin token por formulario), ni límite de intentos por IP (el bloqueo es por cuenta), ni RLS (solo el servidor habla con la base). Las contraseñas se guardan con bcrypt desde la Fase 7. El seed de producción del repositorio no trae una contraseña sino el marcador `CAMBIAR_ESTA_CLAVE_ANTES_DE_EJECUTAR`: se reemplaza en una copia local justo antes de ejecutarlo y nunca se sube, y la contraseña temporal se cambia en `admin` y `soporte` antes de dar a conocer la dirección de la instancia. El bloque de RLS opcional está al final de `db/migrations/01_schema_inicial.sql`.

## Recuperación de emergencia del administrador

**Por qué el flujo normal no cubre este caso.** Cuando una persona olvida su contraseña, un administrador genera un código temporal desde *Configuración → Usuarios → Resetear contraseña* y la persona lo usa en `/recuperar`. Generar ese código exige permisos de configuración, que solo tiene el rol `admin`. Si quien olvidó la contraseña es el **único administrador**, nadie puede generar el código y la pantalla `/recuperar` no tiene cómo ayudarle. Mientras haya dos o más administradores activos el problema no aparece, porque uno puede generar el código del otro.

**Procedimiento.** Se ejecuta en el SQL Editor de Supabase, con la cuenta que administra el proyecto. Tiene dos pasos y un tercero de comprobación.

Paso 1. Restablecer la contraseña:

```sql
UPDATE usuarios
   SET contrasena = hash_contrasena('ClaveNueva123'),
       debe_cambiar_contrasena = TRUE,
       intentos_fallidos = 0,
       bloqueado_hasta = NULL,
       sesion_version = sesion_version + 1,
       contrasena_cambiada_en = NOW()
 WHERE usuario = 'admin';
```

Paso 2. Dejar constancia en la auditoría. El `UPDATE` por sí solo no deja ningún registro, por eso este paso forma parte del procedimiento:

```sql
SELECT registrar_auditoria(NULL, 'reset_emergencia', 'usuarios', id,
       'Restablecimiento de emergencia de la contraseña de la cuenta ' || usuario || ' desde el SQL Editor de Supabase')
  FROM usuarios
 WHERE usuario = 'admin';
```

Paso 3 (opcional). Comprobar el resultado:

```sql
SELECT usuario, debe_cambiar_contrasena, sesion_version FROM usuarios WHERE usuario = 'admin';
```

Debe devolver una fila con `debe_cambiar_contrasena` en `true` y `sesion_version` aumentada en uno. Si no devuelve ninguna fila, el nombre de usuario escrito no coincide con el de la cuenta.

**Advertencias.**

- Elija una contraseña fuerte y distinta de la anterior, y escríbala en lugar de `ClaveNueva123` en el paso 1. Debe cumplir la política: 8 o más caracteres, con letras y números, y distinta del nombre de usuario. La función `hash_contrasena` no valida esa política, de modo que la comprobación es manual. Si la contraseña lleva comillas simples, deben duplicarse.
- Por `debe_cambiar_contrasena = TRUE`, el administrador deberá cambiar esa contraseña en su siguiente inicio de sesión. Hasta que lo haga, el sistema no le permite usar ninguna otra pantalla. Conviene entregarla solo por un canal seguro.
- Si el único administrador tiene otro nombre de usuario, hay que cambiar `'admin'` en los tres pasos.
- No ejecute el paso 1 sin la cláusula `WHERE`: cambiaría la contraseña de todas las cuentas.

**Qué ocurre al ejecutarlo.** El cambio sube `sesion_version`, así que cualquier sesión abierta del administrador con la contraseña vieja queda cerrada en su siguiente petición. También se borran los intentos fallidos y el bloqueo temporal, por lo que una cuenta bloqueada por intentos queda habilitada. El procedimiento se probó contra una base local con la aplicación en ejecución.

**Solución definitiva.** Una fase futura podría añadir recuperación por correo electrónico con SMTP, para que cada persona inicie su propia recuperación sin depender de un administrador.

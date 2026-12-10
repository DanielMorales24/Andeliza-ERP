# Bitácora de la semana 9: listo para el mercado

**Periodo:** 7 al 13 de diciembre de 2026  ·  **Horas dedicadas:** 20  ·  **Issues:** [#31](https://github.com/DanielMorales24/Andeliza-ERP/issues/31), [#32](https://github.com/DanielMorales24/Andeliza-ERP/issues/32) y [#33](https://github.com/DanielMorales24/Andeliza-ERP/issues/33)

**Entregas:**

- Accesibilidad en el acceso, el punto de venta y el formulario de producto.
- Aplicación instalable (PWA): manifiesto con el nombre y el color de cada negocio, Service Worker y pantalla sin conexión.
- Metadatos para buscadores y redes, `robots.txt` y página 404 propia que también responde JSON.
- Exportación de ventas a CSV por período o por año fiscal.
- Tipo de cambio de referencia en el panel de inicio.
- Un cobro que se cortó ya no se duplica al recargar la página.
- El manual de operación, [`docs/operacion.md`](../operacion.md).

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
  - Solo cambia cuando la persona modifica la venta o cuando el cobro termina bien.
- **Sin cambios en el servidor ni en la base.** El índice único de `clave_cliente` (migración 03) ya resolvía el duplicado; faltaba que el navegador recordara la clave.
- **Tres pruebas E2E nuevas** ([`cobro-sin-duplicados.spec.js`](../../tests/e2e/cobro-sin-duplicados.spec.js)). Con Playwright, la venta llega al servidor pero la respuesta no vuelve al navegador. Se comprueba que:
  - después de recargar, el reintento lleva la misma clave, hay una sola venta y el stock bajó una sola vez;
  - si el stock ya no alcanza, el carrito se ajusta y no se cobra «lo que quedó»;
  - si la persona cambia el carrito, la clave se renueva.

### 7. Documentación y privacidad

- **[`docs/operacion.md`](../operacion.md)**, nuevo:
  - instancias y variables de entorno, incluidas las tres opcionales nuevas;
  - cómo publicar y volver atrás, y cómo verificar una instancia con `curl`;
  - la caché del dispositivo (y cómo apagarla en una emergencia), el CSV y el tipo de cambio;
  - respaldos, los prefijos de los logs de Vercel, problemas frecuentes y tareas periódicas.
- **Puestos al día:** `README.md`, `arquitectura.md`, `seguridad.md` (una sección de la semana 9), `pruebas.md`, `referencia-tecnica.md`, `permisos.md` y `plan.md`.
- **La política de privacidad** declara ahora la consulta del tipo de cambio, la copia de archivos públicos y el carrito del punto de venta, que se guarda en el navegador hasta 12 horas y ya existía sin estar declarado.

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

## Resultados de las pruebas

| Prueba | Resultado |
|---|---|
| Unitarias | **172 de 172**: 63 de antes y 109 nuevas (CSV 18, tipo de cambio 24, manifiesto y `asset()` 19, Service Worker 48) |
| Integración | **156 de 156**: 108 de antes y 48 nuevas (PWA, SEO y errores 22; CSV y tipo de cambio 26) |
| Extremo a extremo (Chromium) | **8 de 8**: el flujo de venta y 7 nuevas (etiquetas en tres pantallas; caché sin nada privado y pantalla sin conexión con la red cortada; 3 del cobro sin duplicados) |
| Prueba de mutaciones: 29 protecciones rotas a propósito | **29 de 29 detectadas** |
| Mutaciones del arreglo de la clave del cobro | **5 de 5 detectadas**, más 1 equivalente: quitar la renovación después de un cobro exitoso no se puede observar, porque para volver a cobrar hay que cambiar el carrito y eso ya la renueva |
| Las pruebas nuevas del cobro, contra el código **sin** arreglar | Las 3 fallaron. Sin las comprobaciones del almacenamiento, el reintento después de recargar enviaba otra clave: el servidor habría registrado una segunda venta |
| `npm audit --omit=dev` | 0 vulnerabilidades |
| Sintaxis de los 123 archivos JS y compilación de las 41 plantillas EJS | Sin errores |
| Dependencias nuevas | 0 |
| Base de datos | Sin cambios: 26 tablas, sin migración nueva |

Todo corrió contra PostgreSQL 15.20 local, armado con las migraciones 01 → 09, `functions.sql`, `seguridad.sql` y los datos inventados de las pruebas.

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

## Uso de inteligencia artificial

**Herramienta.** Claude (Anthropic) como asistente de programación, en una sesión de trabajo sobre una copia local del repositorio. Tuvo la terminal del equipo y, con mi aprobación, descargó los binarios de PostgreSQL para las pruebas. Esta semana también usó mi sesión del GitHub CLI, a pedido mío, para crear los issues #31, #32 y #33 y sus etiquetas. No tuvo acceso a las bases de producción, a Vercel ni a Supabase, y no publicó ramas ni Pull Requests. Los commits llevan solo los mensajes que yo dicté; el uso de IA se declara aquí y no en el historial de git.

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

**Lo que corregí en la revisión.**

- **El ayudante de versionado se llama `asset()`**, el nombre estándar, y no `recurso()`.
- **El CSV se rige por período o año fiscal**, con un límite de peso explicado, en lugar de un tope arbitrario de 20 000 filas.
- **Los issues siguen el estilo de los anteriores** y el archivo temporal que los describía se borró.
- **El commit va sin la línea de coautoría de la IA.**
- **El defecto de la clave del cobro no se queda como deuda.** La IA lo había anotado como mejora pendiente; le pedí resolverlo antes de cerrar la semana, en un commit aparte y con pruebas que simularan la recarga. El análisis agregó dos cosas que acepté:
  - guardar la clave *antes* de enviar el cobro;
  - que el ajuste automático al stock no la renueve.
- **`.vscode/` fuera del repositorio**, en `.gitignore`.

**Qué se verificó.**

1. Las 336 pruebas, en PostgreSQL 15.20 local.
2. Que cada prueba nueva detecta lo que dice cuidar:
   - 29 mutaciones, 29 detectadas;
   - en el arreglo del cobro, 5 de 5 y 1 equivalente explicada.
3. Que el defecto del cobro era real: las pruebas nuevas fallaron contra el código original antes de arreglarlo.
4. En Chromium:
   - después de recorrer pantallas privadas, la caché del Service Worker no tiene ninguna dirección privada;
   - con la red cortada, `/pos` muestra la pantalla sin conexión;
   - con la respuesta del cobro perdida y la página recargada, el reintento no crea una segunda venta.
5. Las cabeceras de seguridad en todas las respuestas nuevas, el BOM y la descarga como adjunto del CSV, y el 403 al vendedor ([`verificacion-http.txt`](../evidencias/semana-9/verificacion-http.txt)).
6. El tipo de cambio contra el proveedor real, una sola vez, para la captura del panel; en las pruebas siempre está simulado.

**Lo que reviso yo antes de fusionar.**

1. Leer el diff del PR.
2. Ver el pipeline en verde.
3. En la vista previa de Vercel:
   - instalar la aplicación en Chrome de escritorio y en un celular Android, y abrirla en iPhone;
   - cortar el wifi y ver la pantalla sin conexión;
   - cortar el wifi justo al tocar *Cobrar*, recargar y volver a cobrar: en *Facturas* tiene que haber una sola venta;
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

## Lo que falta y deuda declarada

- **Abrir el PR, ver el pipeline en verde, fusionar con «Closes #31, #32, #33» y crear el tag `semana-9`.**
- **Las verificaciones a mano** de la lista de arriba: la instalación en celulares, el lector de pantalla y la vista previa en WhatsApp.
- **Tocar el método de pago que ya estaba elegido también renueva la clave.** Cualquier toque cuenta como «la persona modificó la venta», aunque nada cambie. Es un caso menor: el aviso de conexión pide volver a tocar *Cobrar*, no el método. Se puede afinar para que solo cuente un cambio real.
- **Compilar el CSS de Tailwind**, que estaba en el plan de esta semana, y con eso una CSP con `script-src`.
- **Íconos por negocio.** Hoy se instalan con la «A» de Andeliza; el nombre y el color sí son del negocio.
- **Una E2E del botón «Exportar CSV»** en el navegador. Hoy se prueba por HTTP.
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
| `resultado-pruebas.txt` | La salida completa de `npm test -- --verbose` y `npm run test:e2e`, con el nombre de cada una de las 336 pruebas, después de la corrección del cobro |
| `mutaciones.txt` | Las 29 protecciones rotas a propósito, las 6 mutaciones del arreglo del cobro y las pruebas que fallaron con cada una |
| `verificacion-http.txt` | Lo que muestra cada ruta nueva: manifiesto, `sw.js`, `robots.txt`, `/offline`, favicon, `/salud`, el 404 en HTML y en JSON, los metadatos del acceso, el panel con el tipo de cambio, el CSV (cabeceras y BOM), un año fiscal inválido y el vendedor sin permiso |
| `ventas-anio-fiscal-2026-ejemplo.csv` | Un CSV exportado de la base de pruebas, con el cliente `=HYPERLINK(…)` neutralizado |
| `pantalla-sin-conexion.png` y `pantalla-sin-conexion-celular.png` | La pantalla sin conexión, en escritorio y en celular |
| `pagina-404.png` | La página 404 propia, sin sesión |
| `estadisticas-exportar-csv.png` | Los filtros de Estadísticas con el selector de año fiscal y «Exportar CSV» |
| `panel-tipo-cambio.png` | El panel de inicio con el dólar de referencia |
| `generar-iconos.ps1` | El script que generó los íconos desde el logo, para poder repetirlo |

Todos los datos de la evidencia son inventados (la base de pruebas); ninguno viene de un negocio real.

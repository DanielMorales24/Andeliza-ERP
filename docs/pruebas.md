# Estrategia de pruebas de Andeliza ERP

Andeliza maneja dinero, impuestos e inventario de negocios reales (JCL Sport y Las Flores). Un error no se ve como una pantalla rota: se ve como un asiento descuadrado, una factura anulada que dejó el stock mal o un vendedor que entró donde no debía. Por eso las pruebas no buscan cubrir líneas de código: buscan cubrir **los cuatro focos donde un error cuesta más**, cada uno con el nivel de prueba que lo detecta mejor.

| Qué | Dónde |
|---|---|
| Pruebas unitarias | [`tests/unit/`](../tests/unit/) (Jest) |
| Pruebas de integración | [`tests/integration/`](../tests/integration/) (Jest + Supertest + PostgreSQL) |
| Prueba de extremo a extremo | [`tests/e2e/`](../tests/e2e/) (Playwright) |
| Base y datos de prueba | [`tests/soporte/`](../tests/soporte/), [`tests/fixtures/datos-prueba.sql`](../tests/fixtures/datos-prueba.sql) |
| Pipeline | [`.github/workflows/ci.yml`](../.github/workflows/ci.yml) |

## 1. Los cuatro focos de riesgo

| Foco | Qué puede salir mal | Nivel que lo cubre | Dónde |
|---|---|---|---|
| **Dinero** | Una venta con tarjeta que entra a Caja; un ISV redondeado distinto al de la base; una contrapartida que no invierte el Debe y el Haber; el pago de un gasto que no baja Cuentas por pagar; un cobro repetido (o dos a la vez) que crea dos ventas | Integración con la base (cada línea de la partida) y unitarias (cálculo en centavos) | `integration/dinero-ventas.test.js`, `integration/anulacion.test.js`, `integration/gastos.test.js`, `integration/cobro-idempotente.test.js`, `unit/totales.test.js` |
| **Reglas de negocio** | Anular una factura con abonos; devolver mal el stock de un kit; anular dos veces; aceptar un monto con 3 decimales o un método de pago que el negocio no tiene | Integración (por HTTP y llamando a la función de la base directamente) y unitarias (validación de entrada) | `integration/anulacion.test.js`, `integration/gastos.test.js`, `unit/validar.test.js`, `unit/errores.test.js` |
| **Permisos** | Un vendedor que abre Finanzas o anula una factura escribiendo la dirección a mano | Integración HTTP con sesión real de cada rol | `integration/permisos.test.js` |
| **Flujo central** | La pantalla de cobro no agrega el producto, no cobra o no muestra el comprobante, aunque todo lo de abajo funcione; un cobro cortado por la red que se registra dos veces al recargar o al cambiar el método de pago | Extremo a extremo con un navegador real | `e2e/flujo-venta.spec.js`, `e2e/cobro-sin-duplicados.spec.js` |

Además, `unit/guardas.test.js` cubre lo que protege a todo lo anterior: que las pruebas nunca puedan correr contra una base real (sección 4).

Desde la semana 8 hay un quinto foco, **Seguridad**: cabeceras, token de propiedad, política de privacidad, validación de imágenes, intentos de inyección, auditoría, el alta de usuarios (quinto flujo completo) y el cierre de la Data API de Supabase. El detalle de cada amenaza está en [`docs/seguridad.md`](seguridad.md).

Desde la semana 9 hay un sexto foco, **Listo para el mercado**:

- **Accesibilidad**, en un navegador real: cada campo con su etiqueta.
- **La caché del Service Worker**, que nunca guarda nada privado.
- **El manifiesto, los íconos, los metadatos y el 404.**
- **La exportación CSV:** cuadra con la pantalla, no ejecuta fórmulas, respeta el año fiscal y el límite de peso.
- **El servicio externo:** nunca tumba el panel.
- **Los avisos por Telegram y el monitoreo:**
  - solo se vincula el número propio;
  - un cobro repetido no avisa dos veces, y una falla de Telegram no toca la venta;
  - las rutas públicas nunca quedan abiertas sin su secreto;
  - la tabla nueva queda cerrada para la Data API;
  - solo el administrador vincula su Telegram para las alertas de ventas, con un código de un solo uso;
  - la alerta de base caída sin cron confirma antes de avisar.

| Archivo | Nivel | Foco principal | Pruebas |
|---|---|---|---|
| `tests/unit/totales.test.js` | Unitaria | Dinero (ISV por tasa, precios con ISV incluido, ventas sin ISV) | 10 |
| `tests/unit/pdf-fiscal.test.js` | Unitaria | Mercado (lo que imprime la factura, leído del PDF; el total en letras) | 21 |
| `tests/unit/migrar.test.js`, `parametros.test.js`, `compatibilidad.test.js` | Unitaria | Reglas (herramienta de migraciones, parámetros y prueba de compatibilidad) | 12, 5 y 4 |
| `tests/unit/validar.test.js` | Unitaria | Reglas | 12 |
| `tests/unit/errores.test.js` | Unitaria | Reglas | 5 |
| `tests/unit/guia-fiscal.test.js` | Unitaria | Reglas (qué datos fiscales tiene y le faltan al negocio) | 6 |
| `tests/unit/guardas.test.js` | Unitaria | Aislamiento | 8 |
| `tests/unit/imagenes.test.js` | Unitaria | Seguridad (subida de imágenes) | 32 |
| `tests/unit/csv.test.js` | Unitaria | Mercado (CSV: escape, BOM, fórmulas) | 18 |
| `tests/unit/externo.test.js` | Unitaria | Mercado (tipo de cambio: caché, fallas, 3 s) | 24 |
| `tests/unit/pwa.test.js` | Unitaria | Mercado (manifiesto por negocio y `asset()`) | 19 |
| `tests/unit/sw.test.js` | Unitaria | Mercado y seguridad (qué guarda el Service Worker) | 48 |
| `tests/unit/alertas.test.js` | Unitaria | Seguridad y disponibilidad (el código de un solo uso; qué es una falla de conexión; la alerta sin cron: confirma, comprueba una vez, espera 30 min, no duplica) | 27 |
| `tests/unit/telegram.test.js` | Unitaria | Mercado y seguridad (Telegram: 3 s, sin token no envía, el token nunca sale; teléfonos, secretos y trabajo después de responder) | 44 |
| `tests/integration/dinero-ventas.test.js` | Integración | Dinero | 10 |
| `tests/integration/anulacion.test.js` | Integración | Dinero y reglas | 14 |
| `tests/integration/permisos.test.js` | Integración | Permisos | 8 |
| `tests/integration/gastos.test.js` | Integración | Dinero y reglas (tercer flujo; el total de Movimientos sin lo anulado) | 22 |
| `tests/integration/seguridad.test.js` | Integración | Seguridad (cabeceras, token, privacidad, acceso, inyección, subida) | 29 |
| `tests/integration/auditoria.test.js` | Integración | Seguridad (bitácora de auditoría) | 10 |
| `tests/integration/usuarios.test.js` | Integración | Permisos (quinto flujo: alta de usuario y primer acceso) | 5 |
| `tests/integration/api-supabase.test.js` | Integración | Seguridad (Data API de Supabase cerrada) | 7 |
| `tests/integration/migraciones.test.js`, `salud-esquema.test.js` | Integración | Esquema (la herramienta de migraciones y el aviso de `/salud`) | 18 y 5 |
| `tests/integration/parametros.test.js`, `fiscal.test.js` | Integración | Reglas (parámetros con historial; vencimiento del CAI con la fecha de Honduras) | 17 y 3 |
| `tests/integration/establecimientos.test.js` | Integración | Facturación (establecimientos y puntos de emisión) | 12 |
| `tests/integration/configuracion-fiscal.test.js` | Integración | Facturación (qué puede emitir cada negocio, la venta que conserva su tipo, el rechazo con su enlace, la guía y el RTN opcional) | 9 |
| `tests/integration/numeracion-sar.test.js` | Integración | Facturación y concurrencia (16 dígitos, reglas del CAI, documento fiscal, fiscal o interna, 40 ventas a la vez) | 27 |
| `tests/integration/impuestos.test.js`, `impuestos-app.test.js` | Integración | Dinero (ISV por línea y por tasa, régimen, exonerados, tope; la fórmula de JavaScript contra la de la base con ventas al azar) | 21 y 9 |
| `tests/integration/compras.test.js` | Integración | Dinero (crédito fiscal, factura del proveedor y anulación de compras) | 16 |
| `tests/integration/reporte-isv.test.js` | Integración | Dinero (el ISV del mes, sus anulaciones y el cuadre con el libro) | 11 |
| `tests/integration/migracion-b1.test.js` | Integración | Esquema (una base con datos migra sin cambiar ni un centavo de sus ventas) | 7 |
| `tests/integration/esquema.test.js` | Integración | Esquema exportado sin datos | 5 |
| `tests/integration/pwa-seo.test.js` | Integración | Mercado (manifiesto, `sw.js`, `/offline`, metadatos, `robots.txt`, 404, `/salud`) | 22 |
| `tests/integration/exportacion-externo.test.js` | Integración | Mercado (CSV por período y año fiscal, permisos, auditoría, peso; tipo de cambio en el panel) | 26 |
| `tests/integration/cobro-idempotente.test.js` | Integración | Dinero (`POST /pos/cobrar` con la clave repetida: seguida, con otro método, sin stock y dos cobros a la vez; desde la semana 10, el cuerpo de cada uno de los cuatro caminos del asistente de cobro) | 8 |
| `tests/integration/duenos.test.js` | Integración | Seguridad (solo el administrador vincula y recibe las alertas de ventas; el vendedor rechazado; códigos adivinados, usados o vencidos; las bajas; la alerta sin cron con una consulta real) | 25 |
| `tests/integration/telegram.test.js` | Integración | Mercado y seguridad (el bot, `/suscripcion`, el cobro con aviso, el monitoreo con la base caída o colgada, y la migración 10 sola) | 44 |
| `tests/e2e/flujo-venta.spec.js` | Extremo a extremo | Flujo central | 1 |
| `tests/e2e/cobro-sin-duplicados.spec.js` | Extremo a extremo | Flujo central y dinero (la clave del cobro sobrevive a recargar y a cambiar el método, el cliente o el crédito: sin ventas fantasma) | 5 |
| `tests/e2e/accesibilidad.spec.js` | Extremo a extremo | Mercado (etiquetas en tres pantallas, incluido el asistente de cobro; caché del Service Worker y sin conexión) | 4 |
| `tests/e2e/asistente-cobro.spec.js` | Extremo a extremo | Flujo central, dinero y mercado (semana 10: los cuatro caminos del asistente de cobro comprobados en la base, el cliente ya suscrito con Telegram simulado, el teclado, la clave del cobro y el celular) | 8 |
| `tests/e2e/configuracion-facturacion.spec.js`, `impuestos.spec.js`, `compras.spec.js`, `reporte-isv.spec.js` | Extremo a extremo | Facturación e ISV (registrar un CAI y elegir el documento en la caja; régimen y venta exonerada; compra con CAI y su anulación; reporte de ISV) | 2, 2, 1 y 1 |

**En total: 295 unitarias, 390 de integración y 24 de extremo a extremo** desde la Fase B1 (al cerrar la Fase A eran 260, 279 y 18; al cerrar la semana 10 eran 243, 233 y 18; antes del asistente de cobro, 243, 229 y 10; antes de las alertas a los administradores, 216, 204 y 10; antes de los avisos por Telegram, 172, 160 y 10; en la semana 8, 63, 108 y 1; en la semana 7, 31, 53 y 1). Las 669 de Jest corren en unos dos minutos en local, porque cada archivo de integración reconstruye su base (5 s son de la prueba de la base colgada y 5 de las que esperan la confirmación de la alerta sin cron), y las 24 E2E en unos dos minutos.

### Por qué cada foco tiene ese nivel

- **Dinero va contra la base, no contra un simulacro.** La partida doble, el stock y la numeración viven en funciones de PostgreSQL ([ADR 001](decisiones/001-stack-vercel-supabase.md)). Simular la base probaría el simulacro. Las pruebas cobran por HTTP como lo hace el punto de venta y después leen **cada línea de la partida** en la base.
- **Las reglas se prueban por los dos caminos.** Por HTTP (lo que ve la persona: un 422 con un mensaje claro) y llamando a la función de la base directamente, para comprobar que la regla vive en la base y se cumple aunque alguien se salte la aplicación.
- **Los permisos se prueban con sesiones reales** de los cuatro roles, porque el riesgo no es que el botón se vea, sino que la ruta responda.
- **El flujo central tiene una prueba E2E de punta a punta**, la más valiosa: es la que más se repite en el día y la única que ejerce juntos el navegador, Alpine.js, el servidor y la base. Las E2E son las más lentas y frágiles; por eso hay pocas, bien hechas, y no muchas.
- **El asistente de cobro va en el navegador (semana 10)**, porque lo nuevo es la interfaz: qué pasos aparecen, qué viene marcado, el foco y el teclado, y que lo elegido llegue igual al servidor. Cada camino se comprueba además en la base (estado, método, vencimiento y la cuenta de dinero de la partida).
- **El cobro sin duplicados también va en el navegador (semana 9)**, porque el riesgo está en lo que el navegador recuerda al recargar. El servidor ya devolvía la venta existente ante una clave repetida (`models/ventas.js` y el índice único de `clave_cliente`); lo que fallaba era que la página olvidaba la clave.
  - Las cinco pruebas de `cobro-sin-duplicados.spec.js` dejan que el cobro llegue al servidor y que se registre (`route.fetch()`), y después cortan la respuesta antes de que llegue al navegador (`route.abort()`). Es el caso peligroso: la venta entró, pero la caja no se enteró.
  - Luego recargan la página o cambian el método de pago, el cliente o el crédito, vuelven a cobrar y cuentan las ventas en la base. Cambiar los productos o las cantidades sí renueva la clave: es otro cobro.
  - Corren sin Service Worker (`serviceWorkers: 'block'`) para que `page.route` vea cada petición sin intermediarios. El Service Worker no toca los cobros: son POST a una ruta privada.
- **La misma protección, en el servidor y sin navegador (semana 9).** Hasta la corrección, ninguna prueba de integración recorría la respuesta a una clave repetida. `cobro-idempotente.test.js` ataca `POST /pos/cobrar` directamente y revisa la base: una sola venta, sus líneas y su partida una vez, el stock descontado una vez.
  - El reintento devuelve la venta original aunque llegue con otro método de pago, y aunque ya no quede stock para cobrarla otra vez: no se evalúa como un cobro nuevo.
  - **Dos cobros con la misma clave a la vez.** Una conexión aparte bloquea la fila del producto; los dos cobros pasan la búsqueda de la clave (ninguno la encuentra) y quedan detenidos dentro de su transacción, comprobado en `pg_stat_activity`. Al soltar el bloqueo chocan en el índice único de `clave_cliente`: uno registra la venta (201) y el otro devuelve esa misma (200). Sin el bloqueo, el segundo podría llegar cuando el primero ya terminó, y la prueba pasaría sin que hubiera carrera.
  - El cobro que pierde deshace todo, también el número de factura que había tomado: la venta siguiente lleva el número consecutivo.
- **La accesibilidad y el Service Worker también van en el navegador (semana 9)**, porque solo ahí existen.
  - Los campos de las filas que dibuja Alpine (carrito, variantes, kit) no están en el HTML que manda el servidor.
  - El *Cache Storage* solo se puede revisar en un navegador con el Service Worker activo.
  - La prueba revisa el DOM ya dibujado (`input.labels.length > 0` en cada campo). Después recorre pantallas privadas y lista lo que quedó en la caché. Al final corta la red y abre `/pos`, que debe mostrar la pantalla sin conexión.

## 2. Ejemplos de cada foco

Todas siguen el patrón **Preparar → Actuar → Comprobar**. Los fragmentos están tomados de las pruebas, con los comentarios agregados aquí y algunas comprobaciones omitidas para que se lean mejor.

**Dinero** — `tests/integration/dinero-ventas.test.js`

```js
test('una venta con tarjeta carga Bancos por el total y no toca Caja', async () => {
  // Preparar
  const camiseta = await B.idProducto('PRU-CAM');
  // Actuar: se cobra por HTTP, igual que el punto de venta
  const r = await cobrar(vendedor, [{ producto_id: camiseta, cantidad: 1 }], { metodo_pago: 'tarjeta' });
  expect(r.status).toBe(201);
  // Comprobar: en la base, línea por línea
  const lineas = await lineasDeVenta(r.body.venta.id);
  expect(debeEn(lineas, 'bancos')).toBe(r.body.venta.total);
  expect(lineas.some((l) => l.clave === 'caja')).toBe(false);
});
```

**Dinero** — la contrapartida exacta, `tests/integration/anulacion.test.js`

```js
test('la contrapartida es la partida original con el Debe y el Haber invertidos, línea por línea', async () => {
  const original = await B.lineasDePartida('p.id = $1', [await partidaDeVenta(venta.id)]);
  const contra = await B.lineasDePartida('p.id = $1', [respuesta.body.partida_anulacion_id]);
  expect(contra).toEqual(invertir(original));
});
```

**Reglas de negocio** — anular con abonos vigentes se rechaza de forma explícita

```js
test('por HTTP: responde 422 con el mensaje de anular primero los abonos', async () => {
  const r = await anular(supervisor, venta.id);
  expect(r.status).toBe(422);
  expect(r.body.error).toMatch(/tiene abonos registrados/);
  expect(r.body.error).toMatch(/Anula primero esos abonos/);
});

test('llamando a la base directamente: la función también la rechaza', async () => {
  await expect(B.consulta('SELECT anular_venta($1, $2, $3)', [venta.id, await B.idUsuario('admin'), 'Intento directo en la base']))
    .rejects.toThrow(/tiene abonos registrados/);
});
```

Y otra prueba comprueba que ese rechazo **no cambió nada**: ni la venta, ni el stock, ni la contabilidad.

**Reglas de negocio** — el stock exacto: una venta con un producto simple, una talla y tres kits (cada kit lleva 1 gorra y 2 medias) se anula, y el stock de los cuatro artículos vuelve exactamente al valor anterior.

**Permisos** — `tests/integration/permisos.test.js`

```js
test('el vendedor recibe 403, aunque sea su propia venta, y la factura sigue vigente', async () => {
  const r = await H.json.post(vendedor, `/facturas/${ventaId}/anular`, { motivo: 'Intento del vendedor' });
  expect(r.status).toBe(403);
  expect(await B.valor('SELECT anulada FROM ventas WHERE id = $1', [ventaId])).toBe(false);
});
```

Cada grupo de permisos tiene un **control positivo** (el supervisor sí puede): sin él, una ruta rota para todos pasaría la prueba del 403.

**Flujo central** — `tests/e2e/flujo-venta.spec.js`, con selectores por rol y por texto, como los ve la persona:

```js
await page.getByLabel('Usuario').fill('admin');
await page.getByLabel('Contraseña', { exact: true }).fill('Pruebas.2026');
await page.getByRole('button', { name: 'Acceder' }).click();
await page.getByRole('link', { name: 'Punto de venta' }).first().click();
await page.getByRole('button', { name: /^Agregar Producto para la prueba/ }).click();
await page.getByRole('radio', { name: 'Efectivo' }).click();
await page.getByRole('button', { name: /^Cobrar L/ }).click();
const comprobante = page.getByRole('status').filter({ hasText: 'Venta registrada' });
await expect(comprobante.getByText('Pagó con Efectivo')).toBeVisible();
await expect.poll(() => B.stockProducto('E2E-001')).toBe(stockAntes - 1);
```

No usa ninguna clase CSS: si mañana cambia el diseño, la prueba sigue valiendo mientras la persona siga viendo «Acceder», «Efectivo» y «Venta registrada».

## 3. El tercer flujo: registro y pago de gastos

`tests/integration/gastos.test.js` recorre el flujo completo por HTTP y revisa la partida doble de cada paso:

| Paso | Partida esperada | Comprobado |
|---|---|---|
| Gasto pagado en efectivo | Debe Gasto de su categoría / Haber Caja | ✔ |
| Gasto pagado desde el banco | Debe Gasto / Haber Bancos | ✔ |
| Gasto por pagar | Debe Gasto / Haber Cuentas por pagar, y aparece en Cuentas por pagar | ✔ |
| Pago parcial y pago del resto | Debe Cuentas por pagar / Haber Caja o Bancos; el saldo baja y al final el gasto queda pagado | ✔ |
| Pagar más que el saldo, o un gasto ya pagado | Se rechaza (422) | ✔ |
| Anular un gasto | La contrapartida exacta; la auditoría guarda el motivo | ✔ |
| Anular un gasto con pagos vigentes | Se rechaza; anulado el pago, sí se anula y cada cuenta suma cero | ✔ |
| Validaciones | Categoría inexistente, monto cero, 3 decimales, sin descripción, sin cuenta, vencimiento anterior | ✔ |
| Lo que ve la persona | Saldo y cuenta en la lista, «Ver asiento contable» del gasto, botón Pagar según el permiso | ✔ |

## 4. Aislamiento de datos: por qué nunca se prueba contra producción

Las pruebas **borran y vuelven a crear** su base en cada corrida. Correrlas contra una base real sería destruir los datos de un cliente. Hay también otras razones:

- **Privacidad.** Las bases de JCL Sport y Las Flores tienen clientes, ventas y contabilidad reales. Una prueba no tiene por qué leerlos.
- **Consecuencias fiscales.** Una venta de prueba en Las Flores consumiría un número del rango CAI autorizado por el SAR, que no se puede devolver.
- **Repetibilidad.** Una prueba solo sirve si da el mismo resultado hoy y mañana. Con datos que cambian solos (las ventas del día), un fallo podría ser del código o de los datos.

**Cómo se garantiza**, en capas:

1. **Una base propia.** Se llama `andeliza_test`, vive en la máquina (o en el contenedor del pipeline) y se arma desde cero con la misma herramienta de migraciones (`db/migrar.js`, Fase A: migraciones versionadas, `db/funciones/` y `seguridad.sql`) que producción, más los datos inventados de `tests/fixtures/datos-prueba.sql`.
2. **Guardas antes de tocar nada** (`tests/soporte/guardas.js`). Las pruebas se detienen si `DATABASE_URL` menciona Supabase, si el servidor no es `localhost` o si el nombre de la base no termina en `_test`. Antes de borrar, la propia base confirma con `current_database()` que es de pruebas. Las guardas tienen sus propias pruebas unitarias.
3. **El `.env` nunca se lee en pruebas.** Con `NODE_ENV=test`, `app.js` no carga `.env` (donde puede estar la URL de producción). Las variables salen del pipeline, de `.env.test` (que está en `.gitignore`) o de `.env.test.example`. Las credenciales de Supabase Storage se fuerzan a vacío.
4. **En el pipeline la base es un contenedor desechable** (`postgres:15`) que se crea y se destruye en cada ejecución. El workflow no tiene secretos ni URL de Supabase.

**Cómo se comprobó** (semana 7):

- Con la URL del pooler de Supabase en `DATABASE_URL`, las pruebas se detuvieron con «la URL apunta a Supabase».
- Con una base local sin `_test`, Playwright no arrancó el servidor.
- Con un `.env` que apuntaba a otra base local con una tabla marcadora, las 53 pruebas de integración corrieron contra `andeliza_test` y la tabla marcadora quedó intacta.

## 5. Cómo se sabe que las pruebas detectan errores

Una prueba que sigue en verde cuando el código está mal no protege nada. En la semana 7 se rompió a propósito cada regla importante, una por una, y se corrieron las pruebas (prueba de mutaciones manual):

| Falla introducida a propósito | ¿La detectaron? | Pruebas que fallaron |
|---|---|---|
| La tarjeta va a Caja en vez de Bancos | Sí | 4 |
| La contrapartida no invierte el Debe y el Haber | Sí | 2 |
| Se permite anular una factura con abonos | Sí | 4 |
| La anulación no devuelve el stock de las variantes | Sí | 1 |
| La ruta de anular no exige el permiso `facturas.anular` | Sí | 2 |
| El pago de un gasto no debita Cuentas por pagar | Sí | 3 |
| Se permite anular un gasto con pagos | Sí | 1 |
| El ISV se redondea hacia abajo | Sí | 1 |

Al terminar se restauró cada archivo y todas las pruebas volvieron a pasar.

**Semana 9: 29 de 29.** Esta vez la prueba de mutaciones se automatizó con un script. Por cada mutación:

1. respalda el archivo;
2. aplica la mutación con `sed`;
3. corre solo el archivo de pruebas que debería detectarla;
4. restaura el original y comprueba con su hash que quedó igual.

La salida completa está en [`evidencias/semana-9/mutaciones.txt`](evidencias/semana-9/mutaciones.txt).

| Grupo | Fallas introducidas a propósito | Detectadas |
|---|---|---|
| Service Worker | `/pos` fuera de la lista negra; guardar respuestas `no-store`; los recursos ya no son *cache-first*; el panel (`/`) deja de ser privado; guardar las páginas privadas en el navegador (E2E) | 5 de 5 |
| Accesibilidad (E2E) | El buscador del POS sin su `<label for>`; las filas de variantes sin etiqueta; la frase animada del acceso vuelve a anunciarse letra por letra | 3 de 3 |
| PWA, SEO y errores | El manifiesto sin el nombre del negocio; `pos.js` sin huella; `og:image` relativa; el 404 le responde HTML a un `fetch`; el 404 sin `noindex`; `robots.txt` que permite todo | 6 de 6 |
| Exportación CSV | Sin protección de fórmulas (unitaria y por HTTP); sin BOM; `inline` en vez de adjunto; las anuladas también salen; sin auditoría; sin el permiso; sin límite de peso; se ignora `anio`; el año en curso hasta el 31 de diciembre; se acepta un año futuro | 11 de 11 |
| Tipo de cambio | Sin tiempo límite; sin caché; un error que se escapa; el panel espera sin límite y cae si el proveedor falla | 4 de 4 |

**La corrección de la clave del cobro: 5 de 5, más 1 equivalente.** Con el mismo script se rompió cada pieza del arreglo en `public/js/pos.js`, contra `tests/e2e/cobro-sin-duplicados.spec.js`. Antes de arreglar nada, las tres pruebas fallaron contra el código original.

| Falla introducida a propósito | ¿La detectaron? | Pruebas que fallaron |
|---|---|---|
| La clave no se guarda antes de enviar el cobro | Sí | 3 |
| `guardar()` no escribe la clave junto al carrito | Sí | 3 |
| `restaurar()` no recupera la clave al recargar | Sí | 2 |
| El ajuste automático al stock vuelve a borrar la clave | Sí | 1 |
| Cambiar el carrito no renueva la clave | Sí | 1 |
| El cobro exitoso no pone la clave en `null` | Equivalente | 0 |

La última **no se puede observar**. Después de un cobro exitoso el carrito queda vacío y no hay nada guardado, y para volver a cobrar hay que agregar productos, que pasa por `cambioCarrito()` y renueva la clave. Es una segunda protección, no una sin prueba.

**Las dos deudas de idempotencia: 13 de 13.** Un script aparte hace una mutación por vez:

1. cambia un texto exacto, que tiene que aparecer una sola vez en el archivo;
2. corre la prueba que debería detectarlo;
3. restaura el archivo y comprueba su huella SHA-256.

Antes del arreglo, las dos E2E nuevas fallaron contra el código anterior.

| Falla introducida a propósito | Dónde | Pruebas que fallaron |
|---|---|---|
| El botón de método de pago vuelve a renovar la clave | Vista del POS (E2E) | 1 |
| Elegir cliente renueva la clave | `pos.js` (E2E) | 1 |
| Quitar el cliente renueva la clave | `pos.js` (E2E) | 1 |
| Marcar «Dejar pendiente de pago» renueva la clave (desde la semana 10, elegir «Crédito» en el asistente) | Vista del POS (E2E) | 1 |
| El plazo de 15, 30 o 60 días renueva la clave | `pos.js` (E2E) | 1 |
| Escribir la fecha de vencimiento renueva la clave | Vista del POS (E2E) | 1 |
| La vista de éxito no se entera de que la venta era repetida | `pos.js` (E2E) | 1 |
| Cambiar productos o cantidades ya no renueva la clave | `pos.js` (E2E) | 1 |
| No se busca la clave antes de cobrar | `models/ventas.js` (integración) | 1, solo la del reintento sin stock |
| El choque del índice único ya no devuelve la venta ganadora | `models/ventas.js` (integración) | 1, solo la de dos cobros a la vez |
| La clave no se guarda en la venta | `models/ventas.js` (integración) | 4 |
| Una venta repetida responde 201 | `controllers/pos.js` (integración) | 4 |
| La respuesta no dice si la venta era repetida | `controllers/pos.js` (integración) | 4 |

Dos filas muestran por qué hacen falta cuatro pruebas de integración y no una:

- **Sin la búsqueda previa de la clave**, dos cobros seguidos todavía no se duplican: el índice único rechaza el segundo y se devuelve la venta. Pero si ya no queda stock, el segundo falla por stock antes de llegar al índice. Solo la prueba sin stock distingue los dos caminos.
- **Sin el manejo del choque del índice**, solo falla la prueba de dos cobros a la vez. Es la única en que los dos pasan la búsqueda y chocan en el índice, y eso confirma que la carrera de verdad ocurre.

**Después del asistente de cobro (semana 10): 3 de 3.** El método de pago, «Dejar pendiente de pago» y la fecha de vencimiento pasaron del carrito al asistente. Con el mismo método (un cambio por vez, la E2E que debería detectarlo y la huella SHA-256 al restaurar) se repitieron las tres mutaciones contra el código nuevo:

| Falla introducida a propósito | Dónde | Pruebas que fallaron |
|---|---|---|
| Elegir un método de pago (paso 2) renueva la clave | `pos.js`, `elegirMetodo()` (E2E) | 1 |
| Elegir «Crédito» (paso 1) renueva la clave | `pos.js`, `elegirForma()` (E2E) | 1 |
| Escribir la fecha de vencimiento (paso 2 de crédito) renueva la clave | Vista del POS, asistente (E2E) | 1 |

**Pruebas débiles que aparecieron.** Al diseñar las mutaciones se encontraron tres pruebas que no habrían detectado su falla, y se reforzaron antes de la corrida final:

- **La frase animada.** La prueba buscaba la frase completa en una región que se anuncia, pero tarda 4.5 s en escribirse. Ahora comprueba la estructura: el texto animado está oculto al lector y fuera de toda región `aria-live`.
- **El `try/catch` exterior del servicio externo.** Ninguna prueba lo recorría. Ahora hay una con una falla inesperada.
- **La fecha final del año fiscal en curso.** La prueba aceptaba cualquier fecha del año. Ahora exige hoy.

**Avisos por Telegram: 34 de 34.** Con el mismo script, una mutación por cada protección nueva. Entre ellas:

- el bot acepta el contacto de otra persona o un número escrito;
- el webhook o el monitoreo no exigen su secreto, o quedan abiertos sin la variable;
- un cobro repetido vuelve a avisar, o se avisa a quien escribió `/stop`;
- el aviso incluye los productos;
- el monitoreo responde 200 con la base caída, alerta cada 5 minutos o espera para siempre a una base colgada;
- la migración no activa RLS o no quita los permisos de `anon`;
- el servicio manda Markdown, no tiene tiempo límite o pone la dirección con el token en el log.

La primera corrida detectó 30. Las 4 que sobrevivieron mostraron pruebas débiles, que se reforzaron antes de la corrida final:

- **El número escrito.** La prueba solo mandaba `9876-5432`, con guion. Ahora prueba cuatro formas, también `98765432` y `+50498765432`.
- **Una falla inesperada en el webhook.** Ninguna prueba llegaba a su `catch` exterior. Ahora la base falla justo cuando alguien bloquea el bot.
- **Un suscriptor dado de baja.** Ninguna prueba de integración cobraba después de un `/stop`. Ahora hay una.
- **El secreto esperado que no es texto.** Sin la comprobación de tipo, `coincide('undefined', undefined)` daba `true`. Ahora está probado.

El detalle está en [`mutaciones.txt`](evidencias/semana-9/mutaciones.txt).

**Alertas a los administradores y base caída sin cron: 24 de 24**, en la primera corrida. Entre ellas:

- el bot vincula a cualquier rol, el código no se gasta o no vence, o el enlace vale con el id del usuario;
- las rutas de Mi perfil no exigen ser administrador, o la sección aparece para cualquier rol;
- se guarda el código y no su huella;
- las alertas van a cualquier rol con chat, un cobro repetido vuelve a alertar o la alerta incluye al cliente;
- `/stop`, un 403 o «Desvincular» no desvinculan;
- la alerta sin cron no confirma, comprueba una vez por cada petición que falla, no respeta los 30 minutos o duplica la del cron;
- cualquier error cuenta como base caída, o `db.js` no avisa.

**Fase A (cimientos): 17 de 17, después de reforzar una prueba.** Mismo método: un cambio por vez, la prueba que debería detectarlo y el archivo restaurado byte a byte. La primera ronda detectó **14 de 15**:

- **M3, no detectada:** quitar el `BEGIN` que envuelve cada migración nueva. PostgreSQL ejecuta igual un archivo de varias sentencias como una transacción implícita, y la prueba solo cubría un fallo dentro del archivo, no el hueco entre el archivo y su fila del registro. Se agregó una prueba que hace fallar el registro y comprueba que el archivo tampoco queda; con ella, M3 se detecta.
- **M15 se colgó:** una migración que rompe la compatibilidad hizo fallar 233 de las 476 pruebas del código publicado, pero Jest no terminó porque quedaron conexiones abiertas. Se detuvo a mano, y desde entonces `npm run test:compat` corre con `--forceExit`.

La segunda ronda repitió M3 y sumó dos mutaciones para los fixes del ensayo de la fase 2: la protección de la línea base (M16) y el estado «Programado» (M17). Las reglas rotas a propósito:

- la herramienta no se detiene si una migración aplicada cambió, no toma el candado, aplica un archivo sin su transacción, no repite `seguridad.sql` o aplica encima de una base instalada a mano;
- las funciones vuelven a iniciar la contabilidad solas;
- el CAI vence, o cuenta sus días, con la fecha de la sesión y no la de Honduras;
- `seguridad.sql` vuelve a bloquear las vistas;
- un parámetro nuevo no cierra el anterior, uno legal no exige fuente, el trigger deja editarlo, anular no devuelve la vigencia o un valor futuro no se ve como programado;
- la tasa de Configuración acepta cualquier número;
- `/salud` no ve un repetible que falta;
- una migración renombra una columna que usa el código publicado (`npm run test:compat` la detecta).

El detalle está en [`evidencias/fase-a/mutaciones.txt`](evidencias/fase-a/mutaciones.txt).

**Fase B1 (facturación e ISV): 22 de 22, después de agregar una prueba.** Cada mutación se aplica en una copia del proyecto, con su propia base, y antes se corren las mismas pruebas sin daño como control.

- **M8, no detectada en la primera ronda:** la factura mostraba la tasa de hoy en vez de la que quedó copiada en la venta. Ninguna prueba reimprimía una factura después de cambiar la tasa. Ahora hay una, y otra igual para el reporte de ISV.
- Las reglas rotas a propósito cubren el régimen (`no gravado` en un negocio registrado), la numeración (el bloqueo del CAI, la fecha límite, el fin del rango, caer a interno sin CAI), el ISV (internas sin ISV, redondeo por línea, tope del consumidor final), las compras (acreditar sin derecho, anular con pagos, factura repetida), el orden de bloqueo de los productos y el reporte (el mes de una anulación, la tasa y las internas sin ISV), la convivencia de los dos tipos de factura (fiscal en un negocio no registrado, cambiar el tipo de una venta emitida), la guía (un CAI apagado que cuenta como listo, el RTN exigido a quien no lo necesita, el enlace a quien no puede abrirlo) y el total de Movimientos.

El detalle está en [`evidencias/semana-12/mutaciones.txt`](evidencias/semana-12/mutaciones.txt).

## 6. Cómo correrlas en local

**Necesitas:** Node.js 20 o superior, PostgreSQL 15 o superior corriendo en `localhost:5432` y una base vacía llamada `andeliza_test`.

```bash
# 1. Una sola vez: la base de pruebas y las variables
createdb -h localhost -U postgres andeliza_test     # o en psql: CREATE DATABASE andeliza_test;
cp .env.test.example .env.test                      # ajusta la contraseña de tu PostgreSQL si no es "postgres"
npm install
npx playwright install chromium                     # el navegador para la prueba E2E

# 2. Cada vez
npm test                    # unitarias + integración (Jest)
npm run test:unit           # solo unitarias (no necesitan base)
npm run test:integration    # solo integración
npm run test:e2e            # extremo a extremo (Playwright arranca el servidor en el puerto 3100)
npm run test:db             # solo reconstruye la base de pruebas, para revisarla a mano
npm run test:compat         # Fase A: las pruebas del código publicado (main) contra la base de esta rama
```

No hace falta preparar la base a mano: cada archivo de integración y el servidor E2E la reconstruyen solos (tarda menos de medio segundo). Si una prueba E2E falla, Playwright guarda la traza en `test-results/` (`npx playwright show-trace <archivo>`).

**Sin PostgreSQL instalado y sin Docker (Windows, semana 9).** Se pueden usar los binarios portables oficiales de EnterpriseDB (`postgresql-15.x-1-windows-x64-binaries.zip`) en una carpeta temporal fuera del repositorio. No necesitan instalador ni permisos de administrador.

```powershell
initdb -D <carpeta>\datos -U postgres --pwfile=<archivo con la clave de .env.test> -E UTF8 --locale=en-US --auth=scram-sha-256
pg_ctl -D <carpeta>\datos -o "-p 5432 -c listen_addresses=localhost" -w start
# ...crear andeliza_test y correr las pruebas...
pg_ctl -D <carpeta>\datos -m fast stop          # y borrar la carpeta
```

Antes de usarlos, conviene comprobar la firma digital de `postgres.exe`: debe estar firmado por *EnterpriseDB Corporation*. El archivo de la clave se borra apenas termina `initdb`.

**Jest resume su salida dentro de un asistente de IA.** Jest 30 detecta variables como `AI_AGENT` o `CLAUDECODE` y deja de imprimir el nombre de cada prueba. Para la evidencia se corre sin ellas, por ejemplo `env -u AI_AGENT -u CLAUDECODE npx jest --verbose`. En Windows, Jest marca cada prueba que pasa con `√`.

**Convenciones para una prueba nueva:**

- Nombre en español que diga la regla, no la técnica: «una venta con tarjeta carga Bancos…», no «test contabilizar 2».
- Preparar → Actuar → Comprobar, con sus datos propios (no depende del orden ni de otra prueba).
- En dinero, comprobar en la base línea por línea, no solo el código HTTP.
- En permisos, siempre un control positivo además del 403.
- En E2E, selectores por rol, etiqueta o texto visible; nunca por clase CSS.

## 7. Integración continua

El workflow [`.github/workflows/ci.yml`](../.github/workflows/ci.yml) corre en cada `push` y en cada Pull Request hacia `main`:

1. Descarga el código y prepara Node.js (20, la versión pedida para el pipeline, y 24, la que usa Vercel en producción según `package.json`). Con Node 20, `@supabase/supabase-js` muestra un aviso de que dejará de ser compatible con esa versión; no hace fallar nada.
2. `npm ci` con el lockfile, y `npm audit --omit=dev --audit-level=high` (semana 8): falla si una dependencia de producción tiene una vulnerabilidad alta o crítica.
3. Revisa la sintaxis de todos los archivos `.js`.
4. Comprueba con las guardas que la base es local y de pruebas.
5. Levanta `postgres:15` como servicio e instala la base con la herramienta de migraciones (`npm run migrar -- --aplicar`, dos veces: la segunda debe decir «ya estaba al día»), igual que en cada instancia. Desde la Fase A, un segundo trabajo corre las pruebas del código publicado contra la base que deja la rama (`npm run test:compat`). El código publicado es el de `main`; en la Fase A se comparaba con la última etiqueta, y desde la B1 con `main`, porque entre dos entregas se publica varias veces.
6. `npm test` (unitarias e integración).
7. Instala Chromium y corre `npm run test:e2e`.
8. Si algo falla, guarda el reporte de Playwright como artefacto durante 7 días.

**Proteger `main`** (se configura en GitHub, no en el código): *Settings → Branches → Add branch protection rule* (o *Rulesets*) para `main`, con «Require a pull request before merging» y «Require status checks to pass», marcando los checks **Pruebas (Node 20)** y **Pruebas (Node 24)**. Desde ahí, un PR con una prueba en rojo no se puede fusionar.

## 8. Qué no cubren todavía

- **Pantallas fuera del flujo central.** Facturas, estadísticas (incluido el botón de exportar) y la mayor parte de Configuración no tienen E2E de interacción (desde la Fase B1, *Facturación* sí). Del acceso, el POS y el formulario de producto se prueba en el navegador la accesibilidad, no todo su uso. Están cubiertas sus rutas y sus reglas.
- **El proveedor real del tipo de cambio.** Las pruebas lo simulan para no depender de internet. Que el proveedor siga respondiendo con el mismo formato se ve en producción: si cambia, la tarjeta deja de aparecer y queda el aviso `[externo]` en los logs ([operación](operacion.md#9-registros-del-servidor)).
- **La instalación de la aplicación.** Que Chrome ofrezca instalarla se comprueba a mano. Las pruebas verifican lo que la hace instalable: el manifiesto, los íconos con sus medidas y el Service Worker.
- **El diseño de los PDF.** Desde la Fase B1 las pruebas leen el texto de la factura y del reporte de ISV. Cómo se ven, y el contenido de los demás reportes, se revisa a la vista.
- **Dependencia del CDN.** La E2E carga Tailwind y Alpine.js desde un CDN; si el CDN falla, la prueba puede fallar sin que el código esté mal. Por eso tiene un reintento en el pipeline, y compilar los estilos sigue en la deuda.
- **Versiones de PostgreSQL.** El pipeline usa la 15, en local se probó con la 15 y la 16, y Supabase administra la suya. Si Supabase cambia de versión, conviene alinear la imagen del pipeline.
- **Telegram de verdad.** Las pruebas simulan la Bot API. El 11 de diciembre se probó contra el bot real, con el servidor local: el webhook recibió actualizaciones simuladas y el bot respondió de verdad al chat del autor ([`telegram-prueba-real.txt`](evidencias/semana-9/telegram-prueba-real.txt)). Falta, en una instancia publicada con el webhook registrado, que Telegram llame al webhook, y comprobar que `waitUntil` de Vercel no corta el aviso.
- **Las alertas a los administradores con el bot real.** Las pruebas simulan Telegram. La vinculación desde Mi perfil se revisó en Chromium (el enlace y que el vendedor no ve la sección), pero no con el bot de verdad.
- **El aviso al cliente llega a Telegram.** Desde la semana 10 el navegador sí está cubierto: el servidor E2E corre con un bot ficticio y Telegram simulado (`tests/e2e/telegram-simulado.js`), y `asistente-cobro.spec.js` prueba que el paso de Telegram aparece solo con cliente y viene en «No», el cuerpo del cobro, el QR cuando el cliente no está suscrito y el aviso que sale al chat del cliente suscrito. Lo simulado es la entrega: las pruebas comprueban el mensaje que la aplicación pide enviar, a qué chat y con qué texto, no que Telegram lo entregue.
- **Concurrencia.** No hay pruebas de dos cajeros cobrando el último artículo al mismo tiempo; lo protege el `FOR UPDATE` de la base, pero no está probado. Desde la Fase B1 sí están probadas las ventas simultáneas en un punto de emisión, el último número del CAI, y las ventas, compras y anulaciones con los mismos productos en distinto orden. Dos cobros con la **misma clave** a la vez sí están probados desde la semana 9 (`cobro-idempotente.test.js`).

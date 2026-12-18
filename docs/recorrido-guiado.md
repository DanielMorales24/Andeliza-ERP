# Recorrido guiado para la sustentación

Guion para recorrer Andeliza ERP en vivo durante la sustentación, en unos 15 minutos. Cada paso dice dónde entrar, qué hacer y qué se debe ver.

## Dónde se hace

- **Instancia:** ANDELIZA DEMO, en https://andeliza-erp.vercel.app
- **Datos:** todos los datos de esta instancia son ficticios (negocio de demostración). No hay datos reales de clientes.
- **Por qué esta instancia:** es la de desarrollo, la única donde se pueden cobrar y anular ventas de prueba. En las instancias de los clientes no se hacen ventas de prueba: en Las Flores, cada venta consume un número del rango CAI autorizado por el SAR ([operacion.md](operacion.md#1-las-instancias)).

## Cuentas

Son las cuatro cuentas de demostración del seed, una por rol. **Las contraseñas no están en este repositorio:** se le entregan al docente aparte, por un canal seguro.

| Usuario | Rol | Al entrar llega a | Qué ve en el menú |
|---|---|---|---|
| `admin` | Administrador | Inicio | Todos los módulos, incluida Configuración |
| `vendedor` | Vendedor | Punto de venta | Punto de venta, Inventario, Categorías, Clientes y Facturas (solo las suyas) |
| `contador` | Contador | Finanzas | Facturas y Finanzas |
| `supervisor` | Supervisor | Inicio | Todo menos Configuración |

En ANDELIZA DEMO el rol vendedor tiene también Inventario y Categorías, que no trae de fábrica: el administrador se los habilitó en *Configuración → Roles y permisos*. Sirve para mostrar que los permisos se ajustan por negocio ([permisos.md](permisos.md)).

## Los cuatro pasos

### Paso 1. Iniciar sesión

**Dirección:** https://andeliza-erp.vercel.app/login

1. Entra con `admin`. Verás **Inicio**, con «Buenas tardes, Administrador» (o la hora que corresponda), las ventas de hoy, las cuentas por cobrar, el stock bajo, el siguiente comprobante (INT-…) y el dólar de referencia.
2. En el menú de la izquierda están todos los módulos. Arriba a la derecha, el menú del nombre lleva a *Mi Perfil*, *Cambiar contraseña*, *Mi actividad* y *Cerrar sesión*.

**Opcional, los roles en acción (2 minutos):** cierra sesión y entra con `vendedor`. Llegas directo al **Punto de venta** y el menú es más corto. Escribe a mano https://andeliza-erp.vercel.app/finanzas: verás **«No tienes permiso»** (403). Vuelve a entrar con `admin` y abre *Configuración → Auditoría*: el intento del vendedor quedó registrado con su nombre, la ruta y la hora.

### Paso 2. Cobrar una venta en el punto de venta

**Dirección:** https://andeliza-erp.vercel.app/pos

Entra con `admin` → ve a `/pos` → busca **Botella** → cobra con el asistente → verás la venta registrada:

1. En el buscador escribe **Botella**. Aparece **Botella deportiva 750 ml**, L 150.00, con sus unidades disponibles.
2. Tócala: pasa a la *Venta actual*, a la derecha. Deja el cliente vacío: la venta sale a nombre de **Consumidor Final**. El carrito solo muestra el producto, los totales y los botones *Cobrar* y *Cotización en PDF*.
3. Presiona **Cobrar L 172.50** (L 150.00 más el 15 % de impuesto). Se abre la ventana **Cobrar la venta**, «Paso 1 de 2».
4. En **¿Cómo paga el cliente?** toca **Contado**: pasa sola al paso 2.
5. En **¿Con qué paga?** toca **Efectivo** («Entra a Caja»). Es el último paso: a Consumidor Final no se le puede avisar por Telegram, y la ventana lo explica.
6. Presiona **Cobrar L 172.50** en la ventana.
7. La misma ventana muestra **Venta registrada**, *Comprobante interno*, *Pagada*, el número **INT-00000N** y el total **L 172.50**, con los botones *Imprimir PDF*, *Descargar PDF* y *Nueva venta*. Anota el número: se usa en el paso 3.

Qué pasó por detrás, en la misma transacción de la base de datos: bajó en 1 el stock de la botella, el dinero entró a Caja y se registró el asiento contable. Además, si el administrador tiene su Telegram vinculado, recibe en ese momento «💰 Nueva venta: INT-00000N - L 172.50».

### Paso 3. Anular la factura

**Dirección:** https://andeliza-erp.vercel.app/facturas

Entra con `admin` → ve a `/facturas` → busca la venta del paso 2 → anúlala → verás que queda *Anulada* sin borrarse:

1. La venta del paso 2 aparece primero en la lista.
2. Opcional: presiona **Ver asiento contable** para ver el Debe y el Haber de la venta.
3. Presiona **Anular**. La ventana explica qué va a pasar: no se borra nada, los productos vuelven al inventario y se registra la contrapartida contable exacta.
4. Escribe un motivo de al menos 5 caracteres, por ejemplo «Venta de demostración», y presiona **Sí, anular factura**.
5. Verás la factura marcada como **Anulada**, con el motivo y quién la anuló. La botella volvió al inventario (en `/pos` muestra una unidad más) y el libro diario (*Finanzas → Libro diario*) tiene la venta y su reversión.

La regla está explicada en el [ADR 003](decisiones/003-anulacion-por-contrapartida.md). Una factura con abonos no se deja anular hasta anular primero esos abonos.

### Paso 4. Estadísticas y exportación a CSV

**Dirección:** https://andeliza-erp.vercel.app/estadisticas

Entra con `admin` → ve a `/estadisticas` → elige el período → exporta → verás el archivo en Excel:

1. Elige **Este mes**. Verás los indicadores (ventas totales, facturas emitidas, ticket promedio, margen bruto), cada uno comparado con el período anterior, los mensajes con lo más importante y los gráficos.
2. En **Período del CSV** deja *El que se ve en pantalla* y presiona **Exportar CSV**.
3. Abre el archivo descargado en Excel o en Google Sheets: una fila por venta, con fecha, número, cliente, vendedor, método de pago, total, costo y margen. Las tildes se leen bien.
4. Comprueba que la factura anulada en el paso 3 no aparece: el CSV sale de la misma función que los indicadores y excluye las anuladas. La suma de la columna *Total* es igual a *Ventas totales* en pantalla.

## Si sobra tiempo

| Qué mostrar | Dónde | Qué se ve |
|---|---|---|
| Alertas de ventas por Telegram | *Mi Perfil* con `admin` | La sección **Alertas de ventas por Telegram**, «Vinculado», y el enlace de un solo uso que vence en 15 minutos. Con `vendedor`, la sección no existe |
| Avisos de compra al cliente | https://andeliza-erp.vercel.app/suscripcion | La página con el QR del bot del negocio |
| La contabilidad | *Finanzas* con `contador` | El resumen, las cuentas por cobrar y por pagar, el libro diario y los reportes en PDF |
| La aplicación instalable | El ícono de instalar del navegador | Se instala con el nombre y el color del negocio. Sin internet muestra una pantalla propia |
| La presentación del proyecto | https://andeliza-erp.vercel.app/presentacion.html | Problema, solución, arquitectura y tecnologías en una página |

## Si algo no sale como se espera

- **La primera página tarda unos segundos.** Vercel arranca la función en el primer acceso. Las siguientes son rápidas.
- **«Cuenta bloqueada».** Cinco contraseñas equivocadas seguidas bloquean esa cuenta 15 minutos. Se puede seguir con otra cuenta.
- **La botella aparece agotada.** Cualquier otro producto con unidades disponibles sirve igual: el total cambia según su precio.
- **No llega el mensaje de Telegram.** La venta se registra igual: el aviso sale después de responder a la caja y nunca la detiene.

Más detalles de cada pantalla en el [manual de usuario](manual.md).

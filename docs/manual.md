# Manual de usuario de Andeliza ERP

Este manual está escrito para las personas que usan Andeliza ERP en el día a día de su negocio: la dueña o el dueño, quien atiende la caja, quien supervisa y quien lleva la contabilidad. No hace falta saber de computación para seguirlo.

Cada negocio tiene su propia dirección de internet (la de demostración es `https://andeliza-erp.vercel.app`) y sus propios usuarios. Lo que usted ve en pantalla depende de su **rol**: el sistema muestra solo lo que a usted le corresponde.

**Cómo leer este manual.** Lea primero la sección 1, que sirve para todos. Después vaya directamente a la sección de su rol. Al final están las preguntas frecuentes.

| Si usted es… | Su rol en el sistema | Lea la sección |
|---|---|---|
| Dueña o dueño del negocio | Administrador | [2. Administrador](#2-administrador) |
| Quien atiende la caja o el mostrador | Vendedor | [3. Vendedor](#3-vendedor) |
| Encargada o encargado de la tienda o la bodega | Supervisor | [4. Supervisor](#4-supervisor) |
| Contadora o contador del negocio | Contador | [5. Contador](#5-contador) |

---

## 1. Lo básico, para todos

### 1.1 Qué necesita

- Una computadora, una tableta o un celular con conexión a internet.
- Un navegador actualizado: Chrome, Edge o Safari.
- Su **usuario** y su **contraseña**. Se los entrega el administrador del negocio.

No hay que instalar ningún programa. Si lo prefiere, puede instalar el sistema como una aplicación en su celular o su computadora (ver [preguntas frecuentes](#62-cómo-instalo-la-aplicación-en-mi-celular-o-en-mi-computadora)).

### 1.2 Cómo entrar

1. Abra la dirección de su negocio en el navegador. Aparece la pantalla **Iniciar sesión**.
2. Escriba su **Usuario** y su **Contraseña**.
3. Presione **Acceder**.

![Pantalla de inicio de sesión](evidencias/semana-6/acceso-escritorio.png)

Tenga en cuenta lo siguiente:

- **La primera vez**, el sistema puede pedirle que cambie la contraseña que le dieron. Elija una de al menos 8 caracteres, con letras y números, y distinta de su usuario. Mientras escribe, la pantalla le indica si cumple las reglas.
- **Si se equivoca 5 veces seguidas**, la cuenta se bloquea durante 15 minutos, aunque después escriba la contraseña correcta. Es una protección contra quien intente adivinarla. Espere los 15 minutos o pida ayuda al administrador.
- **Si olvidó su contraseña**, vea [¿Cómo recupero mi contraseña?](#61-cómo-recupero-mi-contraseña).

### 1.3 La pantalla principal

- **El menú** está a la izquierda. En el celular se abre con el botón de menú de la esquina superior. Solo muestra los módulos que su rol puede usar.
- **El menú de su nombre**, arriba a la derecha, tiene:
  - **Mi Perfil:** sus datos, los permisos de su rol y, si usted es administrador, las alertas de ventas por Telegram.
  - **Cambiar contraseña.**
  - **Mi actividad:** lo que usted ha hecho en el sistema (inicios de sesión, ventas y otros cambios). Solo ve lo suyo.
  - **Cerrar sesión.**
- **Al terminar su turno**, cierre la sesión, sobre todo si la computadora es compartida. Por seguridad, la sesión también se cierra sola después de 12 horas.

### 1.4 Qué ve cada rol

Estos son los permisos con que viene el sistema. El administrador puede ajustarlos para cada negocio (ver [2.3](#23-crear-un-usuario-o-ajustar-lo-que-puede-hacer-un-rol)).

| Módulo | Administrador | Supervisor | Vendedor | Contador |
|---|:---:|:---:|:---:|:---:|
| Inicio (panel con el resumen del día) | ✔ | ✔ | — | — |
| Punto de venta | ✔ | ✔ | ✔ | — |
| Inventario y categorías | ✔ | ✔ | — | — |
| Clientes | ✔ | ✔ | ✔ (sin desactivar) | — |
| Proveedores | ✔ | ✔ | — | — |
| Facturas | Todas | Todas | Solo las suyas | Todas, solo para consultar |
| Finanzas y reportes | ✔ | ✔ | — | ✔ |
| Estadísticas | ✔ | ✔ | — | — |
| Configuración (negocio, usuarios, roles, auditoría) | ✔ | — | — | — |

Si usted escribe a mano la dirección de una pantalla que no le corresponde, el sistema responde «No tienes permiso» y lo anota en el registro de auditoría. Es normal: el sistema protege cada pantalla, no solo oculta el menú.

---

## 2. Administrador

El administrador es la dueña o el dueño del negocio. Puede usar todos los módulos y es el único que entra a **Configuración**.

**Al entrar** llega a **Inicio**, el panel con el resumen del negocio:

- lo que se vendió hoy, comparado con ayer;
- las cuentas por cobrar, con lo que ya está vencido;
- los productos con existencias bajas, que hay que reponer;
- el siguiente número de factura o de comprobante;
- el dólar de referencia del día (es una referencia, no la tasa oficial del Banco Central);
- un gráfico con las ventas de los últimos 30 días.

![Panel de inicio del administrador](evidencias/semana-10/dashboard-administrador.png)

### 2.1 Configurar el negocio la primera vez

La primera vez que el administrador entra a una instalación nueva, el sistema abre un **asistente de configuración** que lo guía paso a paso. Mientras el asistente esté pendiente, no se puede usar el resto del sistema.

1. **Datos del negocio:** nombre, dirección, teléfono y correo, y si está **registrado en el SAR** para cobrar ISV. Si no está seguro, pregúntele a su contador antes de responder. A un negocio que no está registrado no se le exige el RTN.
2. **Logo del negocio:** una imagen PNG o JPG.
3. **Colores del negocio:** elija una de las paletas. La pantalla muestra cómo se verá el sistema.
4. **Gastos e ingresos,** unidades de venta y, si lo desea, su primer vendedor.
5. Presione **Completar configuración**.

Todo esto se puede cambiar después en **Configuración → Negocio**.

### 2.2 Factura fiscal y factura interna

El sistema emite dos clases de factura:

- **Factura interna.** Lleva numeración propia (INT-000001, INT-000002…) y se imprime con el título «Comprobante interno». Sirve para llevar orden desde el primer día, pero no es válida para crédito fiscal.
- **Factura fiscal (CAI).** Usa el siguiente número del rango que autorizó el SAR. El sistema controla el rango y la fecha límite. Si el CAI venció o se agotó, deja de facturar a propósito, para que el negocio no emita facturas inválidas, y lo avisa con tiempo en el panel de inicio.

Cuál puede emitir depende del negocio:

| Su negocio | Qué emite |
|---|---|
| No está registrado en el SAR | Solo facturas internas |
| Está registrado, pero no tiene un CAI activo | Solo facturas internas |
| Está registrado y tiene un CAI activo | Factura fiscal, salvo que en una venta elija la interna |

Todo esto se configura en **Configuración → Facturación**.

**La guía para empezar a facturar con CAI.** Si el negocio está registrado, la pantalla muestra arriba qué datos tiene y cuáles le faltan, en tres pasos:

1. **Datos del negocio:** razón social, RTN, dirección, teléfono y correo.
2. **Establecimiento y punto de emisión:** los códigos que asignó el SAR.
3. **CAI:** el código, el rango autorizado, el último número usado y la fecha límite.

![La guía, con los datos que faltan](evidencias/semana-12/configuracion-facturacion.png)

Puede completarla por partes: mientras tanto, el negocio vende con factura interna. Cuando no falta nada, dice **Configuración fiscal completa — puedes emitir facturas fiscales**. Un negocio no registrado no ve la guía ni tiene que completar nada; si más adelante se registra, presiona **Activar la facturación con CAI**.

**El régimen fiscal.** Dice si el negocio está registrado en el SAR para cobrar ISV:

- **No registrado:** ninguna venta cobra ISV, todas salen con factura interna y no se puede activar un CAI.
- **Registrado:** cada producto lleva su impuesto (gravado al 15 %, gravado al 18 %, exento, exonerado o alícuota cero) y se puede facturar con CAI.

Con **Cambiar régimen** se pasa de uno a otro. El sistema pide el impuesto que tendrán los productos y lo aplica a todos; después se corrige el de los que sean distintos. Las facturas ya emitidas no cambian.

**Registrar un CAI:**

1. Presione **Nuevo CAI** y tenga a la mano la constancia del SAR.
2. Elija el **punto de emisión** y copie el CAI, el rango autorizado (desde y hasta) y la fecha límite, tal como aparecen en la constancia.
3. Si ya usó números de ese CAI en un talonario o en otro sistema, escriba el **próximo número a emitir**. Si no, déjelo vacío.
4. Guarde y presione **Activar**.

Después de la primera factura, los datos de un CAI ya no se pueden cambiar.

**Establecimientos y puntos de emisión.** Una factura tiene 16 dígitos, por ejemplo `000-001-01-00000123`: el establecimiento, el punto de emisión, el tipo de documento y el correlativo. Los códigos los asigna el SAR. El sistema trae la casa matriz (000) con un punto (001). Si el negocio tiene otra sucursal o caja autorizada, agréguela aquí y presione **Usar por defecto** en la que va a facturar.

**Las facturas internas y el ISV.** Un negocio registrado elige si sus facturas internas también cobran ISV. Pregúntele a su contador en qué casos conviene usarlas.

> Antes de facturar a sus clientes con CAI, pida a su contador que revise el formato de la factura.

### 2.3 Crear un usuario o ajustar lo que puede hacer un rol

**Crear un usuario:**

1. Vaya a **Configuración → Usuarios** y presione **Nuevo usuario**.
2. Escriba el nombre, el usuario y una contraseña provisional, y elija su **rol**.
3. Deje marcada la opción de pedirle que cambie la contraseña en su primer inicio de sesión.
4. Entregue el usuario y la contraseña a la persona en privado.

**Ajustar un rol:** en **Configuración → Roles y permisos**, cada rol tiene una tabla de interruptores por módulo y acción (ver, crear, editar, desactivar, anular). Los cambios valen de inmediato, aunque la persona tenga la sesión abierta. Con **Nuevo rol** puede crear roles propios.

**Dar de baja a alguien:** en **Configuración → Usuarios**, presione **Desactivar**. Su sesión se cierra en ese momento y su historial se conserva. En Andeliza nada se borra.

Hay tres reglas que el sistema cuida por usted: el rol de administrador no se puede modificar, nadie puede desactivarse a sí mismo y siempre debe quedar al menos un administrador activo.

### 2.4 Registrar productos

1. Vaya a **Inventario** y presione **Nuevo producto**.
2. Escriba el nombre, la categoría, el precio de venta, el costo y las existencias. Puede agregar una foto. Si el negocio está registrado en el SAR, elija también el **impuesto** del producto.
3. Si el producto viene en tallas, colores u otras opciones, agréguelas como **variantes**: cada variante lleva sus propias existencias.
4. Si vende varios productos juntos como un paquete, créelo como **kit**: al venderlo, el sistema descuenta cada componente.

En la lista de **Inventario** cada producto muestra su foto y su estado de existencias (disponible, bajo o agotado), con filtros para encontrar rápido lo que hay que reponer.

### 2.5 Ver cómo va el negocio

En **Estadísticas** elija el período (hoy, esta semana, este mes, un rango personalizado) y, si quiere, un vendedor o una categoría. La pantalla muestra:

- **los indicadores principales:** ventas totales, facturas emitidas, ticket promedio y margen bruto, cada uno comparado con el período anterior;
- **mensajes con lo más importante,** por ejemplo cuál es su mejor día, qué producto deja más margen o cuánto hay vencido por cobrar;
- **gráficos:** las ventas por día, los 10 productos más vendidos, las 5 categorías con más ventas, las ventas por vendedor y por día de la semana, y la proporción entre facturas fiscales e internas;
- el **ranking de vendedores**.

Con **Exportar PDF** descarga un reporte para imprimir o enviar, y con **Exportar CSV**, las ventas para abrirlas en Excel (ver [6.5](#65-cómo-exporto-mis-ventas-a-excel)).

![Estadísticas con los botones Exportar PDF y Exportar CSV](evidencias/semana-10/estadisticas-administrador.png)

### 2.6 Revisar quién hizo qué

**Configuración → Auditoría** muestra los últimos movimientos del sistema: inicios de sesión, intentos fallidos, accesos no permitidos, ventas, anulaciones y cambios de configuración, con la persona, la fecha y la dirección desde donde se hizo. Este registro no se puede modificar ni borrar, ni siquiera el administrador.

Los cambios de una tasa legal o de un parámetro del negocio también quedan aquí, y además en el historial de **Configuración → Parámetros** ([5.4](#54-actualizar-una-tasa-legal-parámetros)).

### 2.7 Recibir en Telegram un aviso de cada venta

Solo el administrador puede activar estas alertas. Los pasos están en [6.3](#63-cómo-vinculo-telegram).

---

## 3. Vendedor

El vendedor atiende la caja. **Al entrar** llega directamente al **Punto de venta**. En su menú ve también **Clientes** y **Facturas**, y lo que el administrador le haya habilitado.

### 3.1 Cobrar una venta

1. **Busque el producto** por nombre o por código en el buscador, o tóquelo en la cuadrícula. Las categorías de arriba (Todas, Accesorios, Balones…) filtran la lista. Un producto **Agotado** aparece en gris y no se puede agregar.
2. **Tóquelo para agregarlo** a la *Venta actual*, a la derecha. Si tiene variantes (por ejemplo, la talla), el sistema le pide elegir una. Puede cambiar la cantidad o quitar un producto.
3. **Elija el cliente.** Si no elige ninguno, la venta sale a nombre de **Consumidor Final**. Puede buscar al cliente por nombre, teléfono o RTN, o registrarlo en ese momento si es nuevo.
4. Presione **Cobrar**. El botón muestra el total con impuesto. La *Venta actual* solo muestra los productos, el cliente y los totales: cómo paga el cliente se pregunta después de presionar **Cobrar**.

![La Venta actual, con el cliente, los productos, los totales y el botón Cobrar](evidencias/semana-10/pos-asistente-01-carrito.png)

**Con qué factura va a salir la venta.** Mírelo arriba a la derecha antes de cobrar: dice **Factura fiscal (CAI)** o **Factura interna**, con el número que le toca. También aparece en la *Venta actual* y en la ventana de cobro.

- **Si el negocio tiene un CAI activo,** viene marcada la factura fiscal. Para dar una interna, toque el indicador y elíjala. Vale solo para esa venta: la siguiente vuelve a empezar como fiscal.
- **Si no lo tiene,** todas las ventas salen con factura interna y el indicador solo informa.

![El indicador, con las dos opciones abiertas](evidencias/semana-12/pos-elegir-factura.png)

Después de cobrar, la venta conserva su tipo de factura. Si el sistema no puede dar la factura fiscal (por ejemplo, porque el CAI venció), lo dice antes de cobrar y no la cambia por una interna: usted decide si la elige o si le avisa al administrador.

Se abre la ventana **Cobrar la venta**. Arriba muestra el total, el cliente y en qué paso va («Paso 1 de 3»). Pregunta una cosa a la vez:

5. **¿Cómo paga el cliente?** Elija **Contado** si paga ahora el total, o **Crédito** si queda debiendo (ver [3.2](#32-vender-a-crédito)).

   ![Paso 1: Contado o Crédito](evidencias/semana-10/pos-asistente-02-paso1-contado-o-credito.png)

   **Si el cliente está exonerado del ISV,** marque la casilla en este mismo paso y escriba al menos uno de sus documentos: la orden de compra exenta, la constancia de exonerado o el registro de la SAG. Hace falta una factura fiscal y un cliente con RTN. La venta sale sin ISV y los números se imprimen en la factura.

   ![Un cliente exonerado, con su orden de compra exenta](evidencias/semana-12/cobro-cliente-exonerado.png)

6. **¿Con qué paga?** Elija Efectivo, Tarjeta, Transferencia o Cheque, según los que use el negocio. Cada opción dice adónde entra el dinero: el efectivo, a **Caja**; los demás, a **Bancos**.

   ![Paso 2: el método de pago, con la cuenta a la que entra el dinero](evidencias/semana-10/pos-asistente-03-paso2-metodo-de-pago.png)

7. **¿Avisar al cliente por Telegram?** Este paso aparece solo si el negocio usa los avisos y la venta tiene un cliente elegido (ver [3.4](#34-avisarle-al-cliente-por-telegram)). Viene marcado **No, solo registrar la venta**.
8. En el último paso, presione **Cobrar L …**. La venta queda registrada y la misma ventana muestra **Venta registrada** con el número del comprobante. Desde ahí puede **Imprimir PDF**, **Descargar PDF** o empezar una **Nueva venta**.

![Venta registrada: el comprobante, el total, el cliente y el método de pago](evidencias/semana-10/pos-asistente-13-comprobante-efectivo.png)

Para moverse en la ventana de cobro:

- Tocar una opción la elige y pasa al paso siguiente. En el último paso solo la elige: la venta se registra al presionar **Cobrar L …**.
- **Atrás** vuelve al paso anterior sin perder lo que ya eligió.
- **Cancelar**, la **X** o la tecla **Escape** cierran la ventana sin cobrar. El carrito queda igual.
- Con el teclado, las flechas cambian la opción, **Enter** continúa y **Tab** recorre los botones de la ventana.

Al cobrar, el sistema hace solo lo demás: descuenta las existencias, registra el dinero en Caja (efectivo) o en Bancos (tarjeta, transferencia o cheque) y anota el asiento contable.

### 3.2 Vender a crédito

Elija primero al cliente en la *Venta actual*: una deuda a nombre de Consumidor Final no dice a quién cobrarle. Después presione **Cobrar** y, en el primer paso, elija **Crédito**.

En lugar del método de pago, el sistema pregunta **¿Cuándo vence el crédito?** Toque **15 días**, **30 días** o **60 días**, o escriba la fecha. Es opcional: si no elige una fecha, se aplica el plazo normal del negocio. Debajo, la ventana confirma la fecha elegida («Vence el 17/01/2027.»).

![Paso 2 de una venta a crédito: el vencimiento](evidencias/semana-10/pos-asistente-06-paso2-credito-vencimiento.png)

La venta queda **Pendiente de pago** en **Cuentas por cobrar** hasta que el cliente pague. La ventana de venta registrada lo indica, con la fecha de vencimiento.

### 3.3 Dar una cotización

Con los productos en la *Venta actual*, presione **Cotización en PDF**. Se abre un documento con los precios para entregar al cliente. La cotización no descuenta existencias ni registra ninguna venta.

### 3.4 Avisarle al cliente por Telegram

Si el negocio tiene activados los avisos por Telegram y la venta tiene un cliente elegido, el último paso del cobro pregunta **¿Avisar al cliente por Telegram?**

- **No, solo registrar la venta.** Viene marcado en cada venta.
- **Sí, enviarle el aviso.** Si el cliente ya se suscribió (ver [6.3](#63-cómo-vinculo-telegram)), recibe en su Telegram el número del comprobante, la fecha y el total. La ventana de venta registrada dice «El aviso por Telegram va en camino al cliente.»

![Paso 3: avisar al cliente por Telegram](evidencias/semana-10/pos-asistente-04-paso3-avisar-si.png)

Si el cliente todavía no se ha suscrito, la venta se registra igual. La ventana de venta registrada lo indica y ofrece **Mostrar el QR para suscribirse**, que abre en otra pestaña la página con el código QR sin cerrar el comprobante. El aviso de esta compra ya no le llega; le llegarán los de las compras siguientes. Si el cliente quiere recibir el de esta compra, use antes de cobrar el enlace **abrir el código QR** del mismo paso, para que se suscriba primero.

![Venta registrada con el botón Mostrar el QR para suscribirse](evidencias/semana-10/pos-asistente-05-comprobante-tarjeta-ofrece-qr.png)

Si la venta es a Consumidor Final, este paso no aparece: no hay a quién avisarle. La ventana lo explica en el último paso. Para avisar, elija primero al cliente en la *Venta actual*.

### 3.5 Consultar sus facturas

En **Facturas** el vendedor ve **solo las ventas que él mismo hizo**, con su estado (pagada, pendiente o anulada). Desde ahí puede volver a imprimir o descargar el PDF de cualquiera de ellas.

### 3.6 Si se cortó el internet al cobrar

**Ventas de más de L 10,000.** Una factura fiscal que pase de ese total necesita el nombre y la identificación del cliente. El sistema lo pide antes de cobrar: elija un cliente que tenga RTN o identidad.

Si la conexión falla justo al presionar **Cobrar L …**, no se preocupe: la ventana de cobro muestra un aviso y el carrito queda guardado en el navegador. Cuando vuelva el internet, presione **Cobrar L …** otra vez. El sistema reconoce que es el mismo cobro y **no registra la venta dos veces**, aunque haya cambiado el método de pago, cerrado la ventana de cobro o recargado la página. Reintente desde el mismo equipo y el mismo navegador donde empezó.

---

## 4. Supervisor

El supervisor maneja la tienda y la bodega. **Al entrar** llega a **Inicio**. Puede usar todos los módulos excepto **Configuración**: punto de venta, inventario, categorías, clientes, proveedores, facturas, finanzas y estadísticas.

### 4.1 Mantener el inventario

- **Productos:** en **Inventario**, cree productos con **Nuevo producto**, edite precios, costos y existencias, y desactive los que ya no se venden (ver [2.4](#24-registrar-productos)).
- **Categorías:** en **Categorías**, organice los productos para encontrarlos rápido en el punto de venta y en las estadísticas.
- **Reposición:** el panel de **Inicio** indica cuántos artículos tienen existencias bajas, y en **Inventario** el filtro de estado los muestra.
- **Compras a proveedores:** se registran en **Finanzas → Movimientos → Compras** con **Nueva compra**. Al registrarla, las existencias suben y la deuda con el proveedor queda en **Cuentas por pagar** si no se pagó de contado. Si la compra trae factura con CAI, vea [5.5](#55-registrar-una-compra-con-factura-del-proveedor).

### 4.2 Atender las facturas

En **Facturas** el supervisor ve todas las ventas del negocio y puede:

- **Marcar una factura como pagada,** eligiendo cómo pagó el cliente;
- **Ver el asiento contable** de una venta;
- **Anular una factura** hecha por error (ver [6.6](#66-cómo-anulo-una-factura)).

Arriba de la lista hay filtros por período (Hoy, 7 días, Este mes, Todo o un rango de fechas), por tipo (fiscales o internas) y por estado, y un buscador por cliente o número de factura.

![La lista de facturas con sus acciones](evidencias/semana-10/facturas-administrador.png)

### 4.3 Seguir las ventas

En **Estadísticas** el supervisor ve los mismos indicadores, gráficos y ranking de vendedores que el administrador, y puede exportarlos a PDF o a CSV (ver [2.5](#25-ver-cómo-va-el-negocio)).

---

## 5. Contador

El contador lleva los libros del negocio. **Al entrar** llega a **Finanzas**. Ve también todas las **Facturas**, solo para consultarlas: no vende ni modifica el inventario.

Finanzas tiene seis pestañas:

| Pestaña | Para qué sirve |
|---|---|
| **Resumen** | Caja y bancos, lo que le deben al negocio, lo que el negocio debe y la utilidad del mes |
| **Por cobrar** | Las ventas a crédito pendientes, con su antigüedad. Con **Registrar abono** se anota un pago parcial o total del cliente |
| **Por pagar** | Las compras y los gastos pendientes de pago. Con **Registrar pago** se anota lo que el negocio pagó |
| **Movimientos** | Los **Ingresos**, **Gastos** y **Compras** del negocio, con **Nuevo ingreso**, **Nuevo gasto** y **Nueva compra** |
| **Libro diario** | Todos los asientos contables, en partida doble (Debe y Haber). Con **Registrar asiento** se anota un asiento manual |
| **Reportes** | El estado de resultados, el flujo de caja, el balance general, la antigüedad de saldos y el ISV del mes, cada uno en PDF |

### 5.1 Empezar la contabilidad

En una instalación nueva, en **Finanzas → Resumen**, presione **Iniciar contabilidad hoy**. Después use **Saldo inicial** para cargar con cuánto dinero arrancan la Caja y los Bancos. Desde ese momento, cada venta, compra, gasto, abono y pago genera su asiento sin que nadie lo escriba.

### 5.2 Registrar un gasto

1. Vaya a **Finanzas → Movimientos → Gastos** y presione **Nuevo gasto**.
2. Escriba la descripción, el monto y la categoría del gasto, y el proveedor si lo hay.
3. Indique si se pagó de contado (y de dónde salió el dinero: Caja o Bancos) o si queda pendiente. Un gasto pendiente aparece en **Por pagar**, donde se puede pagar completo o por partes.

![Pagar una parte de un gasto](evidencias/semana-7/gasto-pagar-una-parte.png)

### 5.3 Corregir un error

En Andeliza **nada se borra**. Un ingreso, un gasto, una compra, un abono, un pago o un asiento equivocado se **anula** con un motivo: el sistema registra el asiento contrario y los dos quedan en el libro diario. Así los libros siempre cuadran y se puede ver qué se corrigió, cuándo y quién lo hizo.

![El libro diario muestra el asiento de una factura](evidencias/semana-6/libro-diario-de-una-factura.png)

### 5.4 Actualizar una tasa legal (Parámetros)

Los valores que fija la ley, como las tasas del ISV, y los que decide el negocio están en **Configuración → Parámetros**. El contador y el administrador pueden verlos y cambiarlos; a otro rol se le puede dar ese permiso en **Roles y permisos** (fila *Parámetros legales y del negocio*). Si usted es contador, en el menú **Configuración** verá solo esta pestaña.

Cada parámetro muestra su **valor vigente**, desde cuándo rige y su **fuente legal** (el acuerdo, el decreto o el artículo). Con **Ver historial** aparecen todos los valores que tuvo, quién los registró y cuándo.

**Cuando cambia una tasa:**

1. Presione **Registrar valor nuevo** en el parámetro.
2. Escriba el valor como se lee (por ejemplo, `15` para 15 %) y la fecha **desde la que rige**. Puede ser una fecha pasada, si la ley lo dice.
3. Escriba la **fuente**: en un parámetro legal es obligatoria.
4. Presione **Registrar**. El valor anterior se cierra solo el día antes de la fecha nueva y queda en el historial.

**Si se equivocó:** en el historial, presione **Anular** en el valor equivocado y escriba el motivo. El valor anterior vuelve a regir en ese período, y después puede registrar el correcto. Como en todo el sistema, nada se borra.

**Lo que no cambia:** las facturas ya emitidas guardan la tasa que usaron. Un cambio de tasa vale para lo que se emita desde su fecha.

> Las tasas del ISV (15 % general y 18 % para bebidas alcohólicas, tabaco y boletos aéreos de primera clase) vienen cargadas desde el 1 de enero de 2014, con su fuente. Pida a su contador que las revise: la fuente se tomó de textos no oficiales.

### 5.5 Registrar una compra con factura del proveedor

Un negocio registrado en el SAR puede descontar de lo que debe el ISV que pagó en sus compras, si la factura del proveedor tiene CAI. Para eso el sistema necesita los datos de esa factura.

1. Vaya a **Finanzas → Movimientos → Compras** y presione **Nueva compra**.
2. Agregue los productos con su cantidad y su costo **sin ISV**.
3. Marque **La factura tiene CAI: separar su ISV** y elija el proveedor.
4. Escriba el número de la factura, de 16 dígitos, y el CAI.
5. Compare el ISV con el de la factura. Si difiere en centavos, corríjalo: el sistema acepta hasta L 1.00 de diferencia.
6. Presione **Registrar compra**.

![Una compra con la factura del proveedor](evidencias/semana-12/compra-con-cai.png)

Si la factura no tiene CAI, no marque la casilla y escriba el costo completo, como lo pagó.

**Si la registró mal,** presione **Anular** en la compra y escriba el motivo. Los productos salen del inventario y se registra el asiento contrario; después puede registrar la factura otra vez. El sistema no deja anularla si ya tiene pagos (anúlelos primero) o si los productos ya se vendieron.

### 5.6 El ISV del mes

En **Finanzas → Reportes**, en **Reporte de ISV**, elija el mes. El sistema propone el último mes cerrado.

- **Ver PDF** muestra lo vendido y lo comprado por tasa, el ISV por pagar o a favor, y si coincide con el libro diario.
- **Documentos en CSV** descarga el detalle, documento por documento, para revisarlo en Excel.

![El reporte de ISV en Finanzas, Reportes](evidencias/semana-12/reporte-isv.png)

Al leerlo, tenga en cuenta lo siguiente:

- **Una factura anulada resta en el mes en que se anuló,** no en el mes en que se emitió. Así, anular no cambia un mes que ya declaró.
- **Una compra registrada con fecha de un mes anterior sí cambia ese mes.** Registre las compras antes de declarar.
- **Los comprobantes internos que no cobraron ISV no suman.** Si llevan productos gravados, el PDF dice cuántos son y su total.
- **No incluye el ISV de los gastos** ni el ajuste del crédito fiscal cuando el negocio también vende productos exentos. Agréguelos al preparar la declaración.
- **Si el negocio no está registrado en el SAR,** el reporte no aplica y la pantalla lo indica.

---

## 6. Preguntas frecuentes

### 6.1 ¿Cómo recupero mi contraseña?

La contraseña no se envía por correo. La recuperación pasa siempre por el administrador del negocio, para que nadie más pueda pedirla en su nombre.

1. **Pida ayuda al administrador.** En **Configuración → Usuarios**, junto a su nombre, el administrador presiona **Resetear contraseña** (así aparece el botón en pantalla). El sistema muestra un **código de recuperación** de 8 caracteres, por ejemplo `K7MP-3QXH`.
2. **El administrador le entrega el código** en persona o por un mensaje privado. El código vale **30 minutos** y sirve **una sola vez**.
3. **En la pantalla de inicio de sesión,** presione **¿Olvidaste tu contraseña?**, escriba su usuario y el código, y elija una contraseña nueva.

Si el código venció, el administrador puede generar otro; el anterior deja de servir. Si usted es el administrador y olvidó su contraseña, otro administrador del negocio puede generarle el código. Si no hay otro, comuníquese con el soporte de Andeliza.

### 6.2 ¿Cómo instalo la aplicación en mi celular o en mi computadora?

Andeliza se puede instalar como una aplicación, con el nombre y el ícono de su negocio, sin pasar por una tienda de aplicaciones.

| Equipo | Navegador | Pasos |
|---|---|---|
| **Android** | Chrome (recomendado) | Abra la dirección del negocio. Toque el aviso **Instalar aplicación** o, en el menú del navegador (los tres puntos), **Instalar aplicación** |
| **iPhone o iPad** | **Safari, obligatoriamente** | Abra la dirección del negocio. Toque **Compartir** y después **Agregar a inicio** |
| **Computadora** | Chrome o Edge | Haga clic en el ícono de instalar, a la derecha de la barra de direcciones |

En el iPhone, la aplicación instalada pide iniciar sesión la primera vez, aunque ya haya entrado desde Safari: son dos espacios separados.

En el celular, el punto de venta muestra los productos en la pantalla completa. La *Venta actual* se abre desde la barra de abajo, y la ventana de cobro ocupa toda la pantalla.

![El punto de venta en la pantalla de un celular, con la Venta actual abierta](evidencias/semana-10/pos-asistente-08-celular-carrito.png)

### 6.3 ¿Cómo vinculo Telegram?

Telegram se usa para dos tipos de aviso. Los dos son opcionales y solo aparecen si el negocio los tiene activados.

**El dueño (administrador): un aviso de cada venta.**

1. Entre a **Mi Perfil** desde el menú de su nombre, arriba a la derecha.
2. En **Alertas de ventas por Telegram**, presione **Generar enlace para vincular**. Si ya tiene un Telegram vinculado, el botón dice **Vincular otro Telegram**.
3. Presione **Abrir en Telegram** en el celular o la computadora donde tiene Telegram, y en Telegram presione **Iniciar**. El bot responde: «¡Listo! Recibirás alertas de ventas aquí.»
4. De vuelta en el sistema, presione **Ya lo vinculé: actualizar**. La sección muestra **Vinculado**.

![Alertas de ventas por Telegram en Mi Perfil](evidencias/semana-10/perfil-telegram-enlace.png)

Desde ese momento, cada venta le llega así: «💰 Nueva venta: INT-000004 - L 862.50». El mensaje lleva solo el número y el total, sin datos del cliente. Cuide estos puntos:

- **El enlace sirve una sola vez y vence en 15 minutos.** Si vence, genere otro.
- **No comparta el enlace.** Quien lo abra primero recibiría las ventas del negocio.
- **Para dejar de recibir los avisos,** presione **Desvincular** en Mi Perfil o escriba `/stop` en el chat del bot. Si la cuenta deja de ser administradora, los avisos se detienen solos.

**El cliente: el aviso de su compra.**

1. En la caja, muéstrele al cliente la **página de avisos**, que tiene un código QR. En el punto de venta se abre con el enlace **abrir el código QR** del paso «¿Avisar al cliente por Telegram?» del cobro, o con el botón **Mostrar el QR para suscribirse** de la venta registrada. La página también se puede imprimir y dejar en la caja.
2. El cliente escanea el QR con su celular, se abre el bot del negocio en Telegram y presiona **Iniciar**.
3. El bot le pide tocar el botón **Compartir mi número**. Al tocarlo, Telegram envía el número de su propia cuenta.
4. Si ese número está en la ficha de algún cliente del negocio, el bot responde «¡Listo!». Si no, responde «No encontramos este número entre los clientes»: registre o corrija el teléfono en **Clientes** y pídale que toque el botón otra vez.

![La página de avisos con el código QR](evidencias/semana-9/suscripcion-telegram.png)

Por seguridad, el bot solo acepta el número de la propia cuenta del cliente: no se puede suscribir a otra persona escribiendo su número. Para dejar de recibir avisos, el cliente escribe `/stop` en el chat.

### 6.4 ¿Qué pasa si se va el internet?

- **El sistema necesita internet para trabajar.** Cada venta la valida el servidor del negocio: así las existencias, la numeración de facturas y la contabilidad son siempre las correctas, aunque haya varias cajas a la vez.
- **Sin conexión,** la aplicación muestra una pantalla propia que avisa que no hay internet, en lugar de un error del navegador. Cuando vuelve la conexión, basta con presionar **Reintentar**.
- **Un cobro cortado no se duplica.** Si el internet se fue justo al cobrar, el carrito queda guardado. Al volver la conexión, presione **Cobrar** de nuevo: el sistema reconoce el cobro y no registra la venta dos veces (ver [3.6](#36-si-se-cortó-el-internet-al-cobrar)).
- **Por su seguridad,** el equipo no guarda ninguna página con ventas, clientes ni cuentas. En una computadora compartida, nadie puede ver sus datos sin iniciar sesión.

![La pantalla sin conexión](evidencias/semana-9/pantalla-sin-conexion.png)

### 6.5 ¿Cómo exporto mis ventas a Excel?

1. Entre a **Estadísticas** (administrador o supervisor).
2. Elija el período y, si quiere, el vendedor y la categoría.
3. En **Período del CSV**, elija **El que se ve en pantalla** o un **año fiscal** completo (del 1 de enero al 31 de diciembre).
4. Presione **Exportar CSV**. Se descarga un archivo con una fila por venta.
5. Ábralo con Excel o con Google Sheets: las tildes se ven correctamente. Si en su computadora todo aparece en una sola columna, abra el archivo desde Excel con **Datos → Desde texto/CSV** y elija la coma como separador.

Si el historial es muy grande para un solo archivo, el sistema se lo indica: expórtelo por año fiscal. Los reportes contables (estado de resultados, balance general y otros) se descargan en PDF desde **Finanzas → Reportes**.

![Exportar las ventas a CSV](evidencias/semana-9/estadisticas-exportar-csv.png)

### 6.6 ¿Cómo anulo una factura?

Pueden anular el administrador y el supervisor.

1. Vaya a **Facturas** y busque la factura.
2. Presione **Anular** (en el celular, **Anular factura**).
3. Escriba el **motivo** de la anulación, de al menos 5 caracteres. Por ejemplo: «se cobró el producto equivocado».
4. Presione **Sí, anular factura**.

![Anular una factura](evidencias/semana-6/facturas-anular.png)

Al anular, el sistema:

- **no borra nada:** la factura queda en el historial marcada como **Anulada**, con el motivo y quién la anuló;
- **devuelve los productos al inventario** (en los kits, cada componente);
- **registra el asiento contrario** en el libro diario, para que la contabilidad cuadre.

Dos casos especiales:

- **Si la factura tiene abonos,** el sistema no deja anularla todavía. Anule primero esos abonos en **Finanzas → Por cobrar** y vuelva a intentarlo.
- **Si es una factura con CAI,** su número no se vuelve a usar. Si ya se la entregó al cliente, consulte con su contador si corresponde emitir una nota de crédito: el sistema todavía no las emite.

La anulación es de la factura completa. El sistema todavía no hace devoluciones parciales.

### 6.7 No veo un módulo que necesito

Cada rol ve solo lo que le corresponde (ver [1.4](#14-qué-ve-cada-rol)). Si necesita otro módulo para su trabajo, pídale al administrador que ajuste los permisos de su rol. El cambio vale de inmediato, sin cerrar la sesión.

---

## 7. Palabras que usa el sistema

| Palabra | Qué significa |
|---|---|
| **CAI** | Código de Autorización de Impresión que entrega el SAR. Permite emitir facturas válidas dentro de un rango de números y hasta una fecha límite |
| **Punto de emisión** | La caja o el lugar autorizado para facturar. Su código, que asigna el SAR, es parte del número de la factura |
| **Factura interna** (comprobante interno) | El documento que emite el sistema cuando el negocio no tiene CAI, o cuando se elige en la caja. Lleva numeración propia (INT-000001) y no es válido para crédito fiscal |
| **Exento** | Un producto que por ley no paga ISV |
| **Exonerado** | Un cliente que no paga ISV y lo demuestra con sus documentos |
| **Crédito fiscal** | El ISV que el negocio pagó en sus compras y puede descontar del que debe |
| **Consumidor Final** | El cliente de una venta en la que no se registra el nombre del comprador |
| **Kit** | Un paquete de varios productos que se vende como uno solo |
| **Variante** | Una versión de un producto, por ejemplo una talla o un color, con sus propias existencias |
| **Asiento contable** | El registro de un movimiento de dinero en el libro diario. El sistema lo hace solo en cada venta, compra, gasto, abono y pago |
| **Anular** | Dejar sin efecto una factura o un movimiento sin borrarlo: queda en el historial y se registra el asiento contrario |
| **Auditoría** | El registro de quién hizo qué y cuándo. Nadie lo puede modificar |

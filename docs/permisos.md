# Permisos y roles

Este documento describe quién puede hacer qué en Andeliza ERP. **La matriz de abajo se generó leyendo la tabla `roles_permisos` de una base real** (creada con `db/migrations/01` a `05`), así que coincide con lo que hace el sistema.

## Cómo funciona

- Cada **usuario** tiene un **rol**. Cada **rol** tiene un conjunto de **permisos**. Un permiso es un módulo y una acción, por ejemplo `pos.crear` (punto de venta, cobrar).
- **El servidor decide.** Cada ruta pasa por `requirePermiso(modulo, accion)` y responde **403 (Acceso denegado)** si falta el permiso. Ocultar un botón o un menú es comodidad, no seguridad: escribir la dirección a mano no sirve.
- **Los permisos se leen en cada petición**, no al iniciar sesión. Si el administrador cambia un permiso, desactiva a alguien o cambia su rol, el efecto es inmediato aunque la persona tenga la sesión abierta.
- **El rol `admin` es especial**: tiene todos los permisos (también los que se agreguen en el futuro) y no se puede editar, renombrar, desactivar ni eliminar. Así nunca se pierde el acceso al sistema. Además, el sistema no deja desactivar ni quitarle el rol al último administrador activo.
- **Configuración es solo del administrador.** Sus permisos no se pueden dar a otro rol: lo impide la interfaz, la función SQL `guardar_permisos_rol` y un trigger en la tabla `roles_permisos`. Los **parámetros** (Fase A, [ADR 007](decisiones/007-parametros-con-historial.md)) son un módulo aparte, `parametros`, cuyos permisos sí se pueden dar a cualquier rol: en una empresa mediana, quien actualiza las tasas es el contador.
- **Crear, editar y eliminar exigen también "ver"** en ese módulo. La matriz lo aplica sola al activar o quitar interruptores y la base de datos lo vuelve a comprobar.
- **"Eliminar" significa desactivar o reactivar**: en Andeliza nada se borra, se desactiva (así se conserva el historial).

## Matriz de acciones por rol

| Módulo | Acción | Qué permite | `admin` | `supervisor` | `vendedor` | `contador` |
|---|---|---|:---:|:---:|:---:|:---:|
| Inicio (panel) | Ver (`dashboard.ver`) | Ver el panel de inicio | ✔ | ✔ | — | — |
| Punto de venta | Ver (`pos.ver`) | Abrir el punto de venta y buscar productos | ✔ | ✔ | ✔ | — |
| Punto de venta | Crear (`pos.crear`) | Cobrar ventas y hacer cotizaciones | ✔ | ✔ | ✔ | — |
| Punto de venta | Comprobante interno (`pos.factura_interna`) | Dar un comprobante interno en vez de factura cuando el negocio tiene un CAI activo (Fase B1) | ✔ | ✔ | ✔ | — |
| Inventario y categorías | Ver (`inventario.ver`) | Ver productos y categorías | ✔ | ✔ | — | — |
| Inventario y categorías | Crear (`inventario.crear`) | Crear productos y categorías | ✔ | ✔ | — | — |
| Inventario y categorías | Editar (`inventario.editar`) | Editar productos y categorías | ✔ | ✔ | — | — |
| Inventario y categorías | Eliminar (`inventario.eliminar`) | Desactivar y reactivar productos y categorías | ✔ | ✔ | — | — |
| Clientes | Ver (`clientes.ver`) | Ver la lista de clientes | ✔ | ✔ | ✔ | — |
| Clientes | Crear (`clientes.crear`) | Crear clientes (también el alta rápida del punto de venta) | ✔ | ✔ | ✔ | — |
| Clientes | Editar (`clientes.editar`) | Editar clientes | ✔ | ✔ | ✔ | — |
| Clientes | Eliminar (`clientes.eliminar`) | Desactivar y reactivar clientes | ✔ | ✔ | — | — |
| Proveedores | Ver (`proveedores.ver`) | Ver la lista de proveedores | ✔ | ✔ | — | — |
| Proveedores | Crear (`proveedores.crear`) | Crear proveedores | ✔ | ✔ | — | — |
| Proveedores | Editar (`proveedores.editar`) | Editar proveedores | ✔ | ✔ | — | — |
| Proveedores | Eliminar (`proveedores.eliminar`) | Desactivar y reactivar proveedores | ✔ | ✔ | — | — |
| Facturas | Ver (`facturas.ver`) | Ver y descargar TODAS las facturas | ✔ | ✔ | — | ✔ |
| Facturas | Solo propias (`facturas.ver_propias`) | Ver y descargar solo las facturas que el usuario emitió | ✔ | — | ✔ | — |
| Facturas | Editar (`facturas.editar`) | Marcar facturas como pagadas (eligiendo cómo pagó) | ✔ | ✔ | — | — |
| Facturas | Anular (`facturas.anular`) | Anular una factura: devuelve el stock y revierte su asiento, sin borrar nada (Semana 6) | ✔ | ✔ | — | — |
| Finanzas y reportes | Ver (`finanzas.ver`) | Ver finanzas, cartera, libro diario y reportes | ✔ | ✔ | — | ✔ |
| Finanzas y reportes | Crear (`finanzas.crear`) | Registrar ingresos, gastos, compras, abonos, pagos y asientos | ✔ | ✔ | — | ✔ |
| Finanzas y reportes | Editar (`finanzas.editar`) | Conciliar el inventario con las existencias | ✔ | ✔ | — | ✔ |
| Finanzas y reportes | Eliminar (`finanzas.eliminar`) | Anular ingresos, gastos, compras, abonos, pagos y asientos | ✔ | ✔ | — | ✔ |
| Estadísticas | Ver (`estadisticas.ver`) | Ver las estadísticas de ventas | ✔ | ✔ | — | — |
| Configuración | Ver (`configuracion.ver`) | Ver la configuración, los usuarios, los roles y la auditoría | ✔ | — | — | — |
| Configuración | Crear (`configuracion.crear`) | Crear usuarios y roles | ✔ | — | — | — |
| Configuración | Editar (`configuracion.editar`) | Editar el negocio, los usuarios, los roles y sus permisos | ✔ | — | — | — |
| Configuración | Eliminar (`configuracion.eliminar`) | Eliminar roles | ✔ | — | — | — |
| Parámetros (Fase A) | Ver (`parametros.ver`) | Ver los parámetros legales y del negocio, con su historial y su fuente | ✔ | — | — | ✔ |
| Parámetros (Fase A) | Editar (`parametros.editar`) | Registrar un valor nuevo de un parámetro o anular uno registrado por error | ✔ | — | — | ✔ |
| | | **Total de permisos** | **31** | **24** | **7** | **7** |

### Resumen por módulo

V = ver · C = crear · E = editar · X = eliminar (desactivar) · P = solo las propias

| Módulo | `admin` | `supervisor` | `vendedor` | `contador` |
|---|:---:|:---:|:---:|:---:|
| Inicio (panel) | V | V | — | — |
| Punto de venta | VC | VC | VC | — |
| Inventario y categorías | VCEX | VCEX | — | — |
| Clientes | VCEX | VCEX | VCE | — |
| Proveedores | VCEX | VCEX | — | — |
| Facturas | VPE | VE | P | V |
| Finanzas y reportes | VCEX | VCEX | — | VCEX |
| Estadísticas | V | V | — | — |
| Configuración | VCEX | — | — | — |
| Parámetros legales y del negocio | VE | — | — | VE |

Interpretación de cada rol:

- **admin:** control total, incluida la configuración, los usuarios y los roles.
- **supervisor:** inventario, finanzas y estadísticas, y también el punto de venta, clientes, proveedores y facturas (los necesita para trabajar con el inventario y las finanzas). **No entra a Configuración.**
- **vendedor:** punto de venta y clientes (ver, crear y editar). Ve y descarga **solo las facturas que él mismo emitió**.
- **contador:** finanzas y reportes completos, **todas las facturas** (solo lectura) y, desde la Fase A, los **parámetros legales y del negocio** (ver y registrar valores, por ejemplo una tasa del ISV). No vende ni toca el inventario. En el menú, *Configuración* lo lleva directo a *Parámetros*.

> Estos permisos son los "de fábrica". El administrador puede ajustar los de `supervisor`, `vendedor` y `contador`, y crear roles nuevos, desde **Configuración → Roles y permisos**.

## Qué permiso pide cada ruta

| Ruta | Permiso |
|---|---|
| `GET /` (panel) | `dashboard.ver` (si no lo tiene, va a su módulo principal) |
| `GET /pos`, `GET /pos/catalogo` | `pos.ver` |
| `POST /pos/cobrar`, `POST /pos/cotizacion` | `pos.crear` |
| `POST /pos/clientes` (alta rápida de cliente) | `clientes.crear` |
| `GET /inventario`, `GET /categorias` | `inventario.ver` |
| `POST /inventario`, `POST /categorias`, `GET /inventario/nuevo` | `inventario.crear` |
| `POST /inventario/:id`, `PUT /categorias/:id`, `GET /inventario/:id/editar` | `inventario.editar` |
| `PATCH /inventario/:id/activo`, `PATCH /categorias/:id/activo` | `inventario.eliminar` |
| `/clientes` y `/proveedores`: listar, crear, editar, activar/desactivar | `ver`, `crear`, `editar`, `eliminar` del módulo |
| `GET /facturas`, `GET /facturas/datos` | `facturas.ver` (todas) o `facturas.ver_propias` (solo las del usuario) |
| `GET /facturas/:id/pdf` | `facturas.ver`, `facturas.ver_propias` o `pos.crear` (sin `facturas.ver`, solo la propia, y una ajena responde 404) |
| `PATCH /facturas/:id/pagada` | `facturas.editar` (el cuerpo lleva `metodo_pago`; sin él, efectivo) |
| `POST /facturas/:id/anular` | `facturas.anular` (la función `anular_venta` deja su propio registro en la auditoría) |
| `GET /finanzas/*` (resumen, cartera, movimientos, libro diario, reportes en PDF y el CSV de ISV) | `finanzas.ver`. El enlace "Ver asiento contable" de Facturas (`/finanzas/partidas?venta=ID`) solo se muestra a quien lo tiene |
| `POST` de iniciar, saldo inicial, ingresos, gastos, compras, abonos, pagos, asientos manuales | `finanzas.crear` |
| `POST /finanzas/conciliar-inventario` | `finanzas.editar` |
| `POST` de anular ingresos, gastos, compras, abonos, pagos y asientos | `finanzas.eliminar` |
| `GET /estadisticas`, `GET /estadisticas/datos`, `GET /estadisticas/reporte.pdf`, `GET /estadisticas/exportar` (CSV, semana 9) | `estadisticas.ver` |
| `GET /configuracion/*` | `configuracion.ver` |
| `POST /configuracion/usuarios`, `POST /configuracion/roles`, y crear un establecimiento o un punto de emisión | `configuracion.crear` |
| `PUT`/`PATCH` de negocio, régimen fiscal, ISV, CAI (también registrarlo), establecimientos y puntos de emisión, usuarios, roles y permisos, y generar código de recuperación | `configuracion.editar` |
| `DELETE /configuracion/roles/:id`, y borrar un establecimiento o un punto de emisión sin usar | `configuracion.eliminar` |
| `GET /configuracion/parametros`, `GET /configuracion/parametros/datos` | `parametros.ver` |
| `POST /configuracion/parametros`, `POST /configuracion/parametros/:id/anular` | `parametros.editar` |
| `/login`, `/logout`, `/recuperar` | Públicas (la recuperación exige el código del administrador) |
| `GET /perfil`, `GET /perfil/actividad` | Cualquier usuario con sesión, sin permiso de módulo (es la información de la propia persona) |
| `/cambiar-contrasena` | Cualquier usuario con sesión, y es la única ruta (además de salir) que se permite con una contraseña provisional |
| `PUT /configuracion/apariencia`, `PUT /configuracion/regional`, `PUT /configuracion/catalogo` (Fase 6.5: paleta, formato regional y catálogo del negocio) | `configuracion.editar` |
| `GET /onboarding`, `POST /onboarding/1` a `/onboarding/6` (asistente de configuración inicial) | Solo la persona que lo tiene pendiente mientras el negocio no lo haya completado. Cualquier otra es devuelta a su inicio |

## Reglas de propiedad del dato

Además de "qué módulos puedo usar", hay reglas sobre **de quién son los datos**:

| Regla | Cómo se aplica |
|---|---|
| **El vendedor solo ve e imprime las facturas que él mismo emitió.** | Con `facturas.ver_propias` y sin `facturas.ver`, la consulta del listado agrega `WHERE usuario_id = <él>` (el filtro está en la consulta SQL y no en la pantalla, y los totales también salen solo de sus ventas). El PDF de una venta ajena responde **404**, para no confirmar que existe. |
| **El contador, el supervisor y el admin ven todas las facturas.** | Tienen `facturas.ver`. |
| **Quien solo cobra imprime su propia factura.** | El PDF también se permite con `pos.crear`, pero solo las propias. Sin `facturas.ver_propias` no entra al listado. |
| **Mi actividad (`/perfil/actividad`) solo muestra lo que la propia persona hizo.** | La consulta usa el id de la sesión (`WHERE usuario_id = <él>`) y no acepta un usuario por parámetro: pedir la actividad de otra persona devuelve siempre la propia. |
| **Estadísticas es una vista gerencial.** | Quien tiene `estadisticas.ver` ve las cifras de todo el equipo, incluido el ranking de vendedores. El aviso de cuentas por cobrar vencidas solo se calcula si además tiene `finanzas.ver`. |
| **Marcar una factura como pagada** | Solo con `facturas.editar` (admin y supervisor). El vendedor y el contador no. |
| **Mientras el asistente inicial está pendiente, solo se puede usar el asistente.** | `requireAuth` redirige a `/onboarding` cualquier ruta que no sea `/onboarding` o `/logout`; las rutas de datos responden 403 con `onboarding: true`. Se aplica después del cambio de contraseña obligatorio, y cerrarlo lo decide la base (`completar_onboarding`). |
| **Las elecciones del catálogo y la paleta solo aceptan valores del catálogo maestro.** | El servidor compara cada valor con `client.config.js` antes de guardar; de una paleta solo se acepta el identificador y los colores se copian del catálogo. La base rechaza colores que no sean `#RRGGBB`. |

## Cuentas de demostración

Salen del archivo `db/seed.sql`. **Son solo para pruebas y demostración:** cámbialas antes de usar el sistema con datos reales.

| Rol | Usuario | Contraseña | Entra a |
|---|---|---|---|
| Administrador | `admin` | `admin123` | Panel de inicio |
| Vendedor | `vendedor` | `vendedor123` | Punto de venta |
| Contador | `contador` | `contador123` | Finanzas |
| Supervisor (adicional, para probar el cuarto rol) | `supervisor` | `supervisor123` | Panel de inicio |

Estas contraseñas cumplen la política (8 o más caracteres, con letras y números). En la base **no están en texto plano**: se guardan con bcrypt.

> En una base que ya existía antes de la Fase 7 (como la de producción), la migración **no crea usuarios**: solo conserva los que había. Para tener las cuentas `contador` y `supervisor` hay que crearlas desde *Configuración → Usuarios* y, si son de demostración, desmarcar "Pedir que la cambie en su primer inicio de sesión" para que quien evalúe pueda entrar de inmediato.

## Seguridad de las cuentas

| Tema | Qué hace el sistema |
|---|---|
| **Contraseñas** | Se guardan con **bcrypt** (extensión `pgcrypto`). Una restricción de la base rechaza guardar texto plano. Política: 8 a 72 caracteres, con letras y números, distinta del usuario. |
| **Contraseña provisional** | Un usuario nuevo puede crearse con "debe cambiar la contraseña": en su primer inicio de sesión solo puede cambiarla (o salir). Hasta entonces cualquier otra ruta lo devuelve a esa pantalla (o responde 403 en JSON). |
| **Bloqueo por intentos** | 5 intentos fallidos seguidos bloquean la cuenta **15 minutos**, incluso con la contraseña correcta. El mensaje de error no revela si el usuario existe. |
| **Recuperación de contraseña** | El administrador genera un **código de 8 caracteres** (`XXXX-XXXX`, sin 0/O/1/I) que dura **30 minutos** y sirve **una sola vez**. Se muestra una vez en pantalla y en la base solo queda su hash (SHA-256). La persona lo escribe en *Iniciar sesión → ¿Olvidaste tu contraseña?* y elige una nueva. Adivinar códigos también bloquea la cuenta. Un código nuevo invalida el anterior. |
| **Cerrar sesiones** | Al desactivar a un usuario, al cambiar o recuperar su contraseña, se cierran **todas** sus sesiones abiertas (columna `sesion_version`). Si el administrador cambia el rol o los permisos, el efecto es inmediato. |
| **Quién no puede qué** | Nadie puede desactivarse a sí mismo ni cambiarse su propio rol. No se puede dejar al sistema sin administrador activo. Un rol con usuarios activos no se desactiva y uno con usuarios no se elimina. |
| **Auditoría** | Tabla `auditoria` de **solo agregar** (un trigger impide modificarla o borrarla). Registra inicios de sesión, intentos fallidos, bloqueos, **accesos denegados (403)**, usuarios, roles y permisos, cambios al negocio y al SAR, finanzas, facturas pagadas y ventas. Se ve en *Configuración → Auditoría* (últimos 50 movimientos). Nunca guarda contraseñas ni códigos. |

## Cómo comprobarlo a mano (para la demostración)

1. Entra como `vendedor` / `vendedor123`. Verás solo *Punto de venta*, *Clientes* y *Facturas* en el menú.
2. Escribe en la barra de direcciones `/finanzas`. Resultado esperado: **403, "No tienes permiso para ver esta página"**. Lo mismo con `/inventario` y `/configuracion`.
3. En *Facturas* solo aparecen las ventas hechas por ese vendedor. Cobra una venta y descarga su PDF. El PDF de una venta de otro usuario responde 404.
4. Entra como `admin` / `admin123`, abre *Configuración → Auditoría* y verás el acceso denegado del vendedor con su nombre, la ruta y la IP.
5. En *Configuración → Roles y permisos* quítale `Crear` en *Punto de venta* al rol `vendedor` y guarda. Sin cerrar su sesión, el vendedor ya no puede cobrar.
6. En *Configuración → Usuarios* desactiva al vendedor: en su siguiente clic vuelve al inicio de sesión.
7. Como `vendedor`, abre `/estadisticas`: responde **403**. Como `supervisor` o `admin`, la misma dirección muestra los indicadores, los gráficos y el ranking de vendedores.
8. Abre *Mi Perfil* desde el menú de tu nombre: la matriz de *Tus permisos* es la de tu rol y coincide con la tabla de este documento. *Mi actividad* solo lista tus propios movimientos.

## Límites conocidos (deuda declarada)

- **No hay protección CSRF.** La cookie de sesión usa `SameSite=Lax` y `HttpOnly`, lo que cubre los casos más comunes, pero un token CSRF en cada formulario sigue pendiente.
- **El bloqueo por intentos es por cuenta, no por IP.** Un atacante que pruebe muchos usuarios distintos no se frena con esto, y haría falta un límite por IP (por ejemplo en Vercel o con Upstash).
- **No hay verificación en dos pasos** ni vencimiento periódico de contraseñas.
- **La cookie de sesión dura 12 horas** y se firma con `SESSION_SECRET`. Si esa variable se filtra, hay que cambiarla (cierra todas las sesiones).
- **Las pruebas se hicieron contra Postgres local con un Supabase simulado.** Falta repetir la comprobación en el despliegue real de Vercel y Supabase.
- **Recuperación del único administrador.** El código de recuperación lo genera un administrador. Si el único admin olvida su contraseña, la recuperación se hace con el procedimiento SQL de emergencia documentado en `docs/referencia-tecnica.md`. Una fase futura podría añadir recuperación por correo con SMTP.
- **Estadísticas no distingue "solo mis ventas".** El permiso `estadisticas.ver` da acceso a las cifras de todo el equipo. Un vendedor que solo debiera ver las suyas todavía no tiene un permiso equivalente a `facturas.ver_propias` para esta pantalla.

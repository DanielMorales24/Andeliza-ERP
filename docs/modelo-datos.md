# Modelo de datos

Modelo relacional de Andeliza ERP en PostgreSQL (Supabase). Cubre las Fases 1 a 4: acceso y configuración, catálogo e inventario, clientes y proveedores, ventas y facturación, compras, cartera y contabilidad por partida doble.

> Este documento se generó leyendo el catálogo de una base real creada con `db/migrations/01` a `05`, `db/functions.sql` y `db/seed.sql`, y a la que luego se le aplicó la migración `06` (solo agrega un índice y las 10 funciones de estadísticas, de solo lectura, sin cambiar ninguna tabla: por eso los totales de abajo no cambian), así que coincide con los scripts. La base tiene **26 tablas**, **2 vistas**, **237 columnas** y **37 claves foráneas**.
>
> **Fase 6.5 (migración 07).** Agrega 14 columnas a `configuracion_negocio` (formato regional, paleta, elecciones del catálogo maestro y asistente inicial), 1 a `usuarios` (`onboarding_pendiente`), 4 restricciones `CHECK` y la función `completar_onboarding`. No crea tablas: la base sigue teniendo 26 tablas y 2 vistas.
>
> **Migración 08.** Agrega tres filas al plan de cuentas (6106 `gasto_servicios`, 6107 `gasto_impuestos` y 4206 `ingreso_comisiones`) y vuelve a crear `registrar_gasto` y `registrar_ingreso` para que validen la categoría contra el plan de cuentas en lugar de una lista fija. No cambia el esquema.
>
> **Semana 6 (migración 09).** Agrega 5 columnas a `ventas` (`metodo_pago` y la constancia de anulación: `anulada`, `anulada_en`, `anulada_por`, `motivo_anulacion`), 1 a `detalle_venta` (`componentes`, lo que consumió un kit) y 1 a `configuracion_negocio` (`metodos_pago_activos`); 4 restricciones `CHECK`, 1 clave foránea (`anulada_por`), 1 índice parcial y el permiso `facturas.anular`. Funciones nuevas: `cuenta_metodo_pago` y `anular_venta`; cambian `crear_venta`, `contabilizar_venta`, `registrar_abono_cliente`, `generar_apertura_contable`, `estadisticas_lineas` y la vista `v_cxc`. Contado sobre una base instalada con 01 a 09: **26 tablas**, **2 vistas**, **259 columnas** y **38 claves foráneas**.
>
> **Semana 9 (migración 10).** Agrega la tabla `telegram_suscriptores` (`id`, `telefono` único, de 8 a 15 dígitos y con el código del país; `chat_id` único; `activo`; `creado_en`), con RLS y sin permisos para la Data API. No tiene claves foráneas: la unión con un cliente es por el número, comparado con `clientes.telefono` normalizado ([ADR 004](decisiones/004-notificaciones-telegram.md)). Con ella, la base tiene 27 tablas.
>
> **Semana 9 (migración 11).** Agrega 4 columnas a `usuarios`: `telegram_chat_id` (único), `telegram_vinculado_en`, `telegram_codigo_hash` (la huella SHA-256 del código de un solo uso para vincular) y `telegram_codigo_expira`, más un índice único parcial sobre la huella. Son las alertas de ventas a los administradores ([ADR 005](decisiones/005-alertas-duenos-telegram.md)). No agrega tablas.
>
> **Fase A (migración 12).** Agrega `parametros_definicion` y `parametros`: los valores legales y del negocio, con vigencia, fuente e historial ([ADR 007](decisiones/007-parametros-con-historial.md)). La herramienta de migraciones agrega `migraciones_aplicadas` ([ADR 006](decisiones/006-herramienta-de-migraciones.md)).
>
> **Fase B1 (migraciones 13 a 16).** Agrega seis tablas y las columnas de la facturación con CAI y del ISV. Están descritas en [Facturación e ISV](#facturación-e-isv-fase-b1). Contado sobre una base instalada con 01 a 16: **36 tablas**, **2 vistas**, **385 columnas** y **61 claves foráneas**.

## Decisiones de modelado

- **Todo en español**, con `snake_case` sin ñ ni acentos. Facilita el soporte y el traspaso a otros desarrolladores locales.
- **Una instancia por cliente.** No hay `negocio_id` ni multi-tenant: cada negocio tiene su propia base en Supabase. Por eso `configuracion_negocio` tiene una sola fila (`id = 1`).
- **Dinero en `NUMERIC(18,2)`**, nunca en decimales flotantes. Las cantidades usan `NUMERIC` para admitir kilos y metros.
- **Se desactiva, no se borra.** Los catálogos usan `activo` para conservar el historial. Las claves foráneas de los documentos financieros usan `NO ACTION` para que no se pueda borrar algo que ya tiene movimientos.
- **Facturación dual.** `ventas.tipo_documento` es `fiscal` (16 dígitos, con el CAI de su punto de emisión) o `interno` (INT-000001, cuando no hay CAI activo o cuando se elige en la caja) ([ADR 014](decisiones/014-facturacion-dual.md)).
- **Variantes y kits.** Un producto con variantes guarda su stock en `variantes_producto` (su `stock` propio queda en 0). Un kit (`es_compuesto`) descuenta el stock de sus `componentes_producto`.
- **Costo congelado.** `detalle_venta.costo_unitario` guarda el costo al momento de vender, de ahí sale el costo de ventas aunque el costo del producto cambie después.
- **Cobros que no se duplican.** `ventas.clave_cliente` es única cuando existe: reintentar un cobro devuelve la misma venta.
- **Libro diario inmutable.** `partidas` y `partida_lineas` no se editan ni se borran (triggers). Un error se corrige con una contrapartida enlazada por `partidas.reversa_de`.
- **Referencias a varias tablas.** `partidas.origen_tipo` y `origen_id` apuntan al documento que generó la partida y `abonos_clientes` y `pagos_proveedores` se enlazan a una de dos tablas con un `CHECK` de "exactamente uno". Por eso esas referencias no llevan FK.

## Diagrama entidad-relación

```mermaid
erDiagram
    usuarios {
        bigint id PK
        varchar nombre
        varchar usuario UK
        bigint rol_id FK
        boolean onboarding_pendiente
    }
    roles {
        bigint id PK
        varchar nombre
    }
    permisos {
        bigint id PK
    }
    roles_permisos {
        bigint rol_id PK, FK
        bigint permiso_id PK, FK
    }
    recuperacion_contrasena {
        bigint id PK
        bigint usuario_id FK
        varchar codigo
    }
    configuracion_negocio {
        int id PK
        varchar nombre
        varchar paleta_id
        jsonb unidades_activas
        boolean onboarding_completado
    }
    configuracion_fiscal {
        bigint id PK
        varchar cai
    }
    codigos_temporales {
        bigint id PK
        varchar codigo
    }
    auditoria {
        bigint id PK
    }
    categorias {
        bigint id PK
        varchar nombre UK
    }
    productos {
        bigint id PK
        varchar sku UK
        varchar nombre
        bigint categoria_id FK
        bigint proveedor_id FK
        numeric precio_venta
        numeric stock
    }
    variantes_producto {
        bigint id PK
        bigint producto_id FK
        varchar sku UK
        numeric stock
    }
    componentes_producto {
        bigint id PK
        bigint producto_padre_id FK
        bigint producto_hijo_id FK
        numeric cantidad
    }
    clientes {
        bigint id PK
        varchar nombre
        varchar tipo
    }
    proveedores {
        bigint id PK
        varchar nombre
        varchar tipo
    }
    ventas {
        bigint id PK
        bigint cliente_id FK
        bigint usuario_id FK
        numeric total
        varchar estado
        varchar numero_factura UK
        varchar tipo_documento
        varchar metodo_pago
        boolean anulada
        bigint anulada_por FK
    }
    detalle_venta {
        bigint id PK
        bigint venta_id FK
        bigint producto_id FK
        bigint variante_id FK
        numeric cantidad
    }
    compras {
        bigint id PK
        bigint proveedor_id FK
        numeric total
        date fecha
        varchar estado_pago
        bigint cuenta_id FK
        bigint partida_id FK
    }
    detalle_compra {
        bigint id PK
        bigint compra_id FK
        bigint producto_id FK
        bigint variante_id FK
        numeric cantidad
    }
    ingresos {
        bigint id PK
        varchar tipo
        numeric monto
        date fecha
        varchar estado_cobro
        bigint cliente_id FK
        bigint cuenta_id FK
        bigint partida_id FK
    }
    gastos {
        bigint id PK
        varchar categoria
        numeric monto
        date fecha
        varchar estado_pago
        bigint proveedor_id FK
        bigint cuenta_id FK
        bigint partida_id FK
    }
    abonos_clientes {
        bigint id PK
        bigint venta_id FK
        bigint ingreso_id FK
        numeric monto
        date fecha
        bigint cuenta_id FK
        bigint partida_id FK
    }
    pagos_proveedores {
        bigint id PK
        bigint compra_id FK
        bigint gasto_id FK
        numeric monto
        date fecha
        bigint cuenta_id FK
        bigint partida_id FK
    }
    plan_cuentas {
        bigint id PK
        varchar codigo UK
        varchar clave UK
        varchar nombre
        varchar tipo
        boolean es_efectivo
    }
    partidas {
        bigint id PK
        varchar numero UK
        date fecha
        varchar origen_tipo
        bigint reversa_de FK
    }
    partida_lineas {
        bigint id PK
        bigint partida_id FK
        bigint cuenta_id FK
        numeric debe
        numeric haber
    }
    roles ||--o{ usuarios : "rol_id"
    permisos ||--o{ roles_permisos : "permiso_id"
    roles ||--o{ roles_permisos : "rol_id"
    usuarios ||--o{ recuperacion_contrasena : "usuario_id"
    categorias |o--o{ productos : "categoria_id"
    proveedores |o--o{ productos : "proveedor_id"
    productos ||--o{ variantes_producto : "producto_id"
    productos ||--o{ componentes_producto : "producto_hijo_id"
    productos ||--o{ componentes_producto : "producto_padre_id"
    clientes |o--o{ ventas : "cliente_id"
    usuarios |o--o{ ventas : "usuario_id"
    usuarios |o--o{ ventas : "anulada_por"
    productos ||--o{ detalle_venta : "producto_id"
    variantes_producto |o--o{ detalle_venta : "variante_id"
    ventas ||--o{ detalle_venta : "venta_id"
    plan_cuentas |o--o{ compras : "cuenta_id"
    partidas |o--o{ compras : "partida_id"
    proveedores |o--o{ compras : "proveedor_id"
    compras ||--o{ detalle_compra : "compra_id"
    productos ||--o{ detalle_compra : "producto_id"
    variantes_producto |o--o{ detalle_compra : "variante_id"
    clientes |o--o{ ingresos : "cliente_id"
    plan_cuentas |o--o{ ingresos : "cuenta_id"
    partidas |o--o{ ingresos : "partida_id"
    plan_cuentas |o--o{ gastos : "cuenta_id"
    partidas |o--o{ gastos : "partida_id"
    proveedores |o--o{ gastos : "proveedor_id"
    plan_cuentas ||--o{ abonos_clientes : "cuenta_id"
    ingresos |o--o{ abonos_clientes : "ingreso_id"
    partidas |o--o{ abonos_clientes : "partida_id"
    ventas |o--o{ abonos_clientes : "venta_id"
    compras |o--o{ pagos_proveedores : "compra_id"
    plan_cuentas ||--o{ pagos_proveedores : "cuenta_id"
    gastos |o--o{ pagos_proveedores : "gasto_id"
    partidas |o--o{ pagos_proveedores : "partida_id"
    partidas |o--o| partidas : "reversa_de"
    plan_cuentas ||--o{ partida_lineas : "cuenta_id"
    partidas ||--o{ partida_lineas : "partida_id"
```

Lectura: `||` indica "exactamente uno", `|o` "cero o uno" (la clave foránea admite NULL) y `o{` "cero o muchos".

### Por dominio

| Dominio | Tablas |
|---|---|
| Acceso y configuración | `usuarios`, `roles`, `permisos`, `roles_permisos`, `recuperacion_contrasena`, `configuracion_negocio`, `configuracion_fiscal`, `codigos_temporales`, `auditoria` |
| Catálogo e inventario | `categorias`, `productos`, `variantes_producto`, `componentes_producto` |
| Terceros | `clientes`, `proveedores` |
| Ventas y facturación | `ventas`, `detalle_venta`, `venta_impuestos`, `documentos_fiscales`, `tipos_documento_fiscal`, `establecimientos`, `puntos_emision` |
| Impuestos y parámetros | `impuestos`, `parametros_definicion`, `parametros` |
| Compras | `compras`, `detalle_compra` |
| Ingresos, gastos y cartera | `ingresos`, `gastos`, `abonos_clientes`, `pagos_proveedores` |
| Contabilidad (partida doble) | `plan_cuentas`, `partidas`, `partida_lineas` |

## Resumen del diccionario

| Tabla | PK | FK → destino (ON DELETE) | Restricciones | Propósito |
|---|---|---|---|---|
| `usuarios` | `id` | `rol_id` → `roles` (NO ACTION) | UNIQUE `usuario`<br>CHECK `((contrasena) ~ '^\$2[aby]\$[0-9]{2}\$[./A-Za-z0-9]{53}$')` | Cuentas de acceso. Cada una tiene un rol (tabla roles); la contraseña se guarda con bcrypt y la cuenta se bloquea tras intentos fallidos. |
| `roles` | `id` | — | — | Roles de usuario. Cuatro de fábrica (admin, supervisor, vendedor, contador) y los que cree el administrador. |
| `permisos` | `id` | — | UNIQUE `modulo,accion` | Catálogo de permisos: un módulo y una acción (por ejemplo pos + crear). "ver_propias" es ver solo lo que uno mismo generó. |
| `roles_permisos` | `rol_id, permiso_id` | `permiso_id` → `permisos` (CASCADE)<br>`rol_id` → `roles` (CASCADE) | — | Qué permisos tiene cada rol. Un trigger impide dar permisos de Configuración a otro rol que no sea admin. |
| `recuperacion_contrasena` | `id` | `usuario_id` → `usuarios` (CASCADE) | — | Códigos temporales de recuperación de contraseña (un solo uso, 30 minutos). Guarda el hash del código, no el código. |
| `configuracion_negocio` | `id` | — | CHECK `(id = 1)` | Datos del negocio, contadores internos y, desde la Fase 6.5, su formato regional, su paleta, lo que eligió del catálogo maestro y el estado del asistente inicial. Tabla de una sola fila. |
| `configuracion_fiscal` | `id` | — | UNIQUE `punto_emision_id, tipo_documento (solo donde activo)`<br>EXCLUDE rangos que se pisan en el mismo punto y tipo<br>CHECK `((numero_actual >= (rango_inicio - 1)) AND (numero_actual <= rango_fin))`<br>CHECK `(rango_fin >= rango_inicio)` | CAI del SAR de un punto de emisión, con su rango autorizado y su fecha límite. |
| `codigos_temporales` | `id` | — | — | Tabla de la Fase 1 que hoy no usa ninguna pantalla: códigos temporales de un solo uso con vencimiento. No es la de recuperación de contraseña (esa es recuperacion_contrasena). |
| `auditoria` | `id` | — | — | Bitácora de solo agregar: quién hizo qué, cuándo y desde dónde (inicios de sesión, usuarios, roles, finanzas, ventas). No se modifica ni se borra. |
| `categorias` | `id` | — | UNIQUE `nombre` | Agrupan los productos. |
| `productos` | `id` | `categoria_id` → `categorias` (SET NULL)<br>`proveedor_id` → `proveedores` (SET NULL) | UNIQUE `sku` | Catálogo: precios, costo, stock, unidad y kits. |
| `variantes_producto` | `id` | `producto_id` → `productos` (CASCADE) | UNIQUE `producto_id,nombre_variante`<br>UNIQUE `sku` | Variantes de un producto (talla, equipo) con stock propio. |
| `componentes_producto` | `id` | `producto_hijo_id` → `productos` (RESTRICT)<br>`producto_padre_id` → `productos` (CASCADE) | UNIQUE `producto_padre_id,producto_hijo_id`<br>CHECK `(cantidad > 0)`<br>CHECK `(producto_padre_id <> producto_hijo_id)` | Composición de un kit: qué productos lo forman y en qué cantidad. |
| `clientes` | `id` | — | — | Personas o empresas a las que se vende. El RTN es opcional. |
| `proveedores` | `id` | — | — | Personas o empresas a las que se compra. |
| `ventas` | `id` | `cliente_id` → `clientes` (SET NULL)<br>`usuario_id` → `usuarios` (NO ACTION) | UNIQUE `numero_factura`<br>UNIQUE `clave_cliente (solo donde clave_cliente IS NOT NULL)`<br>CHECK `(estado IN ('P', 'C'))`<br>CHECK `(tipo_documento IN ('fiscal', 'interno'))`<br>CHECK `chk_ventas_metodo_pago`, `chk_ventas_anulacion` (09) | Encabezado de cada venta: factura fiscal o comprobante interno, estado de pago, vencimiento, método de pago y anulación. |
| `detalle_venta` | `id` | `producto_id` → `productos` (RESTRICT)<br>`variante_id` → `variantes_producto` (SET NULL)<br>`venta_id` → `ventas` (CASCADE) | CHECK `(cantidad > 0)` | Líneas de cada venta con el precio y el costo vigentes al vender. |
| `compras` | `id` | `cuenta_id` → `plan_cuentas` (NO ACTION)<br>`partida_id` → `partidas` (NO ACTION)<br>`proveedor_id` → `proveedores` (NO ACTION) | CHECK `(estado_pago IN ('P', 'C'))` | Compras de inventario a proveedores, con su condición de pago. |
| `detalle_compra` | `id` | `compra_id` → `compras` (CASCADE)<br>`producto_id` → `productos` (RESTRICT)<br>`variante_id` → `variantes_producto` (SET NULL) | CHECK `(cantidad > 0)` | Líneas de cada compra. |
| `ingresos` | `id` | `cliente_id` → `clientes` (NO ACTION)<br>`cuenta_id` → `plan_cuentas` (NO ACTION)<br>`partida_id` → `partidas` (NO ACTION) | CHECK `(estado_cobro IN ('P', 'C'))`<br>CHECK `(monto >= 0)` | Ingresos varios (intereses, alquileres, servicios...) cobrados o por cobrar. |
| `gastos` | `id` | `cuenta_id` → `plan_cuentas` (NO ACTION)<br>`partida_id` → `partidas` (NO ACTION)<br>`proveedor_id` → `proveedores` (NO ACTION) | CHECK `(estado_pago IN ('P', 'C'))`<br>CHECK `(monto >= 0)` | Gastos del negocio, pagados o por pagar. |
| `abonos_clientes` | `id` | `cuenta_id` → `plan_cuentas` (NO ACTION)<br>`ingreso_id` → `ingresos` (NO ACTION)<br>`partida_id` → `partidas` (NO ACTION)<br>`venta_id` → `ventas` (NO ACTION) | CHECK `(monto > 0)`<br>CHECK `exactamente uno de venta_id o ingreso_id (no nulo)` | Cobros parciales o totales de ventas a crédito o ingresos por cobrar. |
| `pagos_proveedores` | `id` | `compra_id` → `compras` (NO ACTION)<br>`cuenta_id` → `plan_cuentas` (NO ACTION)<br>`gasto_id` → `gastos` (NO ACTION)<br>`partida_id` → `partidas` (NO ACTION) | CHECK `exactamente uno de compra_id o gasto_id (no nulo)`<br>CHECK `(monto > 0)` | Pagos parciales o totales de compras o gastos por pagar. |
| `plan_cuentas` | `id` | — | UNIQUE `clave`<br>UNIQUE `codigo`<br>CHECK `(tipo IN ('activo', 'pasivo', 'patrimonio', 'ingreso', 'gasto'))` | Catálogo de cuentas contables: activo, pasivo, patrimonio, ingreso y gasto. |
| `partidas` | `id` | `reversa_de` → `partidas` (NO ACTION) | UNIQUE `numero`<br>UNIQUE `reversa_de (solo donde reversa_de IS NOT NULL)` | Libro diario: una partida (asiento) por operación. No se modifican ni se borran. |
| `partida_lineas` | `id` | `cuenta_id` → `plan_cuentas` (NO ACTION)<br>`partida_id` → `partidas` (NO ACTION) | CHECK `((debe >= 0) AND (haber >= 0) AND ((debe > 0) <> (haber > 0)))` | Líneas Debe y Haber de cada partida. Cada partida cuadra. |

### Cómo se elige el ON DELETE

| Regla | Dónde se usa | Por qué |
|---|---|---|
| `CASCADE` | `detalle_venta`, `detalle_compra`, `variantes_producto` y `componentes_producto` (lado del kit) | Las líneas y variantes no existen sin su documento o producto. |
| `RESTRICT` | `detalle_venta`, `detalle_compra` y `componentes_producto` hacia `productos` | No se puede borrar un producto que ya se vendió, se compró o forma parte de un kit. |
| `SET NULL` | `productos` → categoría y proveedor, `ventas` → cliente, `detalle_*` → variante | Borrar un dato de catálogo no debe borrar el documento. La venta queda como Consumidor Final. |
| `NO ACTION` | Tablas financieras y contables | Nada con movimientos se borra: se anula con una contrapartida. |

Las columnas `usuario_id` de las tablas financieras y de `auditoria` no tienen FK: son una referencia lógica a `usuarios.id`. Los usuarios se desactivan, no se borran, así que la referencia no queda huérfana. Agregar la FK es una mejora pendiente.

## Diccionario detallado

### `usuarios`

Cuentas de acceso. Cada una tiene un rol (tabla roles); la contraseña se guarda con bcrypt y la cuenta se bloquea tras intentos fallidos.

| Columna | Tipo | Nulo | Por defecto | Restricciones | Descripción |
|---|---|---|---|---|---|
| `id` | `bigint` | No | `nextval('usuarios_id_seq'::regclass)` | PK | Identificador. |
| `nombre` | `varchar(150)` | No | — | — | Nombre completo. |
| `usuario` | `varchar(60)` | No | — | UNIQUE | Nombre de usuario para iniciar sesión (único, sin distinguir mayúsculas). |
| `contrasena` | `varchar(255)` | No | — | — | Hash bcrypt de la contraseña (pgcrypto). La base rechaza guardar texto plano. |
| `activo` | `boolean` | No | `true` | — | TRUE si está en uso. Se desactiva en lugar de borrar. |
| `creado_en` | `timestamptz` | No | `now()` | — | Fecha y hora de creación. |
| `rol_id` | `bigint` | No | — | FK → roles(id), ON DELETE NO ACTION | Rol de la cuenta (referencia a roles). |
| `debe_cambiar_contrasena` | `boolean` | No | `false` | — | TRUE obliga a cambiar la contraseña en el primer inicio de sesión. |
| `onboarding_pendiente` | `boolean` | No | `false` | — | TRUE = a esta persona le toca el asistente de configuración inicial (Fase 6.5). En una instalación nueva solo lo tiene el administrador del cliente; `completar_onboarding` lo apaga. |
| `intentos_fallidos` | `int` | No | `0` | — | Intentos fallidos seguidos de inicio de sesión (5 bloquean la cuenta). |
| `bloqueado_hasta` | `timestamptz` | Sí | — | — | Hasta cuándo está bloqueada la cuenta por intentos fallidos. |
| `sesion_version` | `int` | No | `1` | — | Sube al desactivar la cuenta o cambiar la contraseña; cierra todas las sesiones abiertas de la persona. |
| `ultimo_acceso` | `timestamptz` | Sí | — | — | Fecha y hora del último inicio de sesión correcto. |
| `contrasena_cambiada_en` | `timestamptz` | Sí | — | — | Cuándo se cambió la contraseña por última vez. |

Restricciones de la tabla: CHECK `((contrasena) ~ '^\$2[aby]\$[0-9]{2}\$[./A-Za-z0-9]{53}$')`.

### `roles`

Roles de usuario. Cuatro de fábrica (admin, supervisor, vendedor, contador) y los que cree el administrador.

| Columna | Tipo | Nulo | Por defecto | Restricciones | Descripción |
|---|---|---|---|---|---|
| `id` | `bigint` | No | `nextval('roles_id_seq'::regclass)` | PK | Identificador. |
| `nombre` | `varchar(40)` | No | — | — | Nombre del rol (único, sin distinguir mayúsculas). |
| `descripcion` | `varchar(200)` | Sí | — | — | Para qué sirve el rol. |
| `activo` | `boolean` | No | `true` | — | Si se desactiva, nadie puede iniciar sesión con ese rol. |
| `es_sistema` | `boolean` | No | `false` | — | TRUE en los cuatro roles de fábrica: no se renombran ni se eliminan. |
| `creado_en` | `timestamptz` | No | `now()` | — | Fecha y hora de creación. |

### `permisos`

Catálogo de permisos: un módulo y una acción (por ejemplo pos + crear). "ver_propias" es ver solo lo que uno mismo generó.

| Columna | Tipo | Nulo | Por defecto | Restricciones | Descripción |
|---|---|---|---|---|---|
| `id` | `bigint` | No | `nextval('permisos_id_seq'::regclass)` | PK | Identificador. |
| `modulo` | `varchar(30)` | No | — | — | Módulo: dashboard, pos, inventario, clientes, proveedores, facturas, finanzas, estadisticas o configuracion. |
| `accion` | `varchar(20)` | No | — | — | ver, crear, editar, eliminar o ver_propias. |
| `descripcion` | `varchar(200)` | Sí | — | — | Qué permite hacer. |

Restricciones de la tabla: UNIQUE `modulo,accion`.

### `roles_permisos`

Qué permisos tiene cada rol. Un trigger impide dar permisos de Configuración a otro rol que no sea admin.

| Columna | Tipo | Nulo | Por defecto | Restricciones | Descripción |
|---|---|---|---|---|---|
| `rol_id` | `bigint` | No | — | FK → roles(id), ON DELETE CASCADE | Rol que recibe el permiso. |
| `permiso_id` | `bigint` | No | — | FK → permisos(id), ON DELETE CASCADE | Permiso concedido. |

Triggers: `trg_roles_permisos_configuracion`.

### `recuperacion_contrasena`

Códigos temporales de recuperación de contraseña (un solo uso, 30 minutos). Guarda el hash del código, no el código.

| Columna | Tipo | Nulo | Por defecto | Restricciones | Descripción |
|---|---|---|---|---|---|
| `id` | `bigint` | No | `nextval('recuperacion_contrasena_id_seq'::regclass)` | PK | Identificador. |
| `usuario_id` | `bigint` | No | — | FK → usuarios(id), ON DELETE CASCADE | Usuario al que pertenece el código. |
| `codigo` | `varchar(64)` | No | — | — | Hash SHA-256 del código (el código en claro solo se muestra una vez al administrador). |
| `expiracion` | `timestamptz` | No | — | — | Momento en que el código vence (30 minutos). |
| `usado` | `boolean` | No | `false` | — | TRUE cuando ya se usó o fue reemplazado por otro. |
| `creado_por` | `bigint` | Sí | — | — | Administrador que generó el código. |
| `creado_en` | `timestamptz` | No | `now()` | — | Cuándo se generó. |
| `usado_en` | `timestamptz` | Sí | — | — | Cuándo se usó. |

### `configuracion_negocio`

Datos del negocio, contadores internos y, desde la Fase 6.5, su formato regional, su paleta, lo que eligió del catálogo maestro y el estado del asistente inicial. Tabla de una sola fila.

| Columna | Tipo | Nulo | Por defecto | Restricciones | Descripción |
|---|---|---|---|---|---|
| `id` | `int` | No | `1` | PK | Siempre 1: la tabla tiene una sola fila. |
| `nombre` | `varchar(150)` | No | `'Mi Negocio'` | — | Nombre comercial del negocio. |
| `logo_url` | `text` | Sí | — | — | Logo para el menú y los PDF. |
| `rtn` | `varchar(20)` | Sí | — | — | Registro Tributario Nacional (opcional: no todas las pymes están inscritas). |
| `direccion` | `text` | Sí | — | — | Dirección. |
| `telefono` | `varchar(30)` | Sí | — | — | Teléfono de contacto. |
| `correo` | `varchar(150)` | Sí | — | — | Correo electrónico. |
| `prefijo_factura_interna` | `varchar(10)` | No | `'INT'` | — | Prefijo de los comprobantes internos (INT). |
| `numero_factura_interna` | `int` | No | `0` | — | Último número interno usado. |
| `zona_horaria` | `varchar(60)` | No | `'America/Tegucigalpa'` | — | Zona horaria del negocio: define qué día es hoy y a qué día pertenece cada venta. |
| `dias_credito` | `int` | No | `30` | — | Plazo de crédito que se supone cuando una deuda no trae vencimiento (30 por defecto). |
| `contabilidad_inicio` | `date` | Sí | — | — | Día en que arrancó la contabilidad. NULL = todavía no se inició. |
| `numero_partida_actual` | `int` | No | `0` | — | Último número de partida usado (correlativo sin saltos). |
| `moneda` | `varchar(5)` | No | `'L'` | CHECK (no vacía) | Símbolo de la moneda en que se muestran los montos. Sale del catálogo maestro (`client.config.js`). |
| `formato_fecha` | `varchar(20)` | No | `'DD/MM/YYYY'` | CHECK (no vacío) | Cómo se muestran las fechas en pantallas y documentos. |
| `tasa_impuesto` | `numeric(5,4)` | No | `0.15` | CHECK 0 a 1 | Tasa única anterior a la Fase B1. Solo la usa el código anterior: desde la migración 15 el ISV sale del impuesto de cada producto. |
| `paleta_id` | `varchar(30)` | No | `'azul-deportivo'` | — | Paleta de colores elegida (catálogo maestro). |
| `color_primario` | `varchar(7)` | No | `'#1E40AF'` | CHECK `#RRGGBB` | Color principal. Se copia desde la paleta del catálogo: nunca llega escrito desde el navegador. |
| `color_acento` | `varchar(7)` | No | `'#F59E0B'` | CHECK `#RRGGBB` | Color de acento de la paleta. |
| `unidades_activas` | `jsonb` | Sí | — | CHECK arreglo | Unidades de venta que usa el negocio, por ejemplo `["unidad","par"]`. NULL = las predeterminadas del catálogo. |
| `tipos_variante_activos` | `jsonb` | Sí | — | CHECK arreglo | Tipos de variante activos (`["talla","equipo"]`). NULL = predeterminados. |
| `opciones_variante_activas` | `jsonb` | Sí | — | CHECK objeto | Opciones sugeridas por tipo: `{"talla":["S","M"],"color":["Rojo"]}`. Un tipo ausente usa sus predeterminadas; una lista vacía es válida. |
| `categorias_gasto_activas` | `jsonb` | Sí | — | CHECK arreglo | Categorías de gasto que se ofrecen al registrar un gasto. NULL = todas. |
| `tipos_ingreso_activos` | `jsonb` | Sí | — | CHECK arreglo | Tipos de ingreso que se ofrecen al registrar un ingreso. NULL = todos. |
| `onboarding_completado` | `boolean` | No | `false` | — | TRUE cuando el negocio terminó el asistente de configuración inicial. |
| `onboarding_paso` | `smallint` | No | `1` | CHECK 1 a 6 | Paso más avanzado al que se llegó en el asistente (para retomarlo). |
| `onboarding_completado_en` | `timestamptz` | Sí | — | — | Cuándo se completó el asistente. |
| `metodos_pago_activos` | `jsonb` | Sí | — | CHECK arreglo | Métodos que ofrece el punto de venta (migración 09), por ejemplo `["efectivo","tarjeta"]`. NULL = los predeterminados del catálogo maestro (efectivo, tarjeta y transferencia). |

Restricciones de la tabla: CHECK `(id = 1)`. Desde la migración 07 también `chk_negocio_colores` (los dos colores con forma `#RRGGBB`), `chk_negocio_regional` (tasa entre 0 y 1, moneda y formato no vacíos), `chk_negocio_catalogo` (cada elección es NULL o un arreglo; las opciones de variante, un objeto) y `chk_negocio_onboarding` (paso entre 1 y 6).

### `configuracion_fiscal`

CAI del SAR con su rango autorizado y su fecha límite. Desde la migración 14 pertenece a un punto de emisión y a un tipo de documento.

| Columna | Tipo | Nulo | Por defecto | Restricciones | Descripción |
|---|---|---|---|---|---|
| `id` | `bigint` | No | `nextval('configuracion_fiscal_id_seq'::regclass)` | PK | Identificador. |
| `cai` | `varchar(100)` | No | — | — | Clave de Autorización de Impresión asignada por el SAR. |
| `rango_inicio` | `int` | No | — | — | Primer número autorizado. |
| `rango_fin` | `int` | No | — | — | Último número autorizado. |
| `numero_actual` | `int` | No | — | — | Último número usado (arranca en rango_inicio - 1). |
| `fecha_limite` | `date` | No | — | — | Fecha límite de emisión autorizada. Vencida, la facturación fiscal se bloquea. |
| `tasa_impuesto` | `numeric(5,4)` | No | `0.1500` | — | Tasa única anterior a la Fase B1. El ISV ya no sale de aquí. |
| `moneda` | `varchar(10)` | No | `'L'` | — | Símbolo de la moneda (L). |
| `pie_legal` | `text` | Sí | — | — | Texto legal al pie de la factura. |
| `activo` | `boolean` | No | `true` | — | TRUE para la configuración vigente. |

Desde la migración 14 también tiene `punto_emision_id`, `tipo_documento`, `primer_numero` (el primero que se usó en este sistema) y `creado_en`.

Restricciones de la tabla: UNIQUE `punto_emision_id, tipo_documento (solo donde activo)`. CHECK `((numero_actual >= (rango_inicio - 1)) AND (numero_actual <= rango_fin))`. CHECK `(rango_fin >= rango_inicio)`.

El índice único parcial garantiza un solo CAI activo por punto de emisión y tipo de documento, y una restricción de exclusión impide que dos CAI del mismo punto autoricen los mismos números. Un trigger congela sus datos después de la primera factura.

### `codigos_temporales`

Tabla de la Fase 1 que hoy no usa ninguna pantalla: códigos temporales de un solo uso con vencimiento. No es la de recuperación de contraseña (esa es recuperacion_contrasena).

| Columna | Tipo | Nulo | Por defecto | Restricciones | Descripción |
|---|---|---|---|---|---|
| `id` | `bigint` | No | `nextval('codigos_temporales_id_seq'::regclass)` | PK | Identificador. |
| `codigo` | `varchar(6)` | No | — | — | Código temporal de acceso. |
| `expira_en` | `timestamptz` | No | — | — | Fecha y hora en que vence el código. |
| `usado` | `boolean` | No | `false` | — | TRUE cuando el código ya se utilizó. |

### `auditoria`

Bitácora de solo agregar: quién hizo qué, cuándo y desde dónde (inicios de sesión, usuarios, roles, finanzas, ventas). No se modifica ni se borra.

| Columna | Tipo | Nulo | Por defecto | Restricciones | Descripción |
|---|---|---|---|---|---|
| `id` | `bigint` | No | `nextval('auditoria_id_seq'::regclass)` | PK | Identificador. |
| `usuario_id` | `bigint` | Sí | — | — | Usuario que hizo la acción (sin FK declarada). |
| `accion` | `varchar(50)` | No | — | — | Acción registrada, por ejemplo crear_venta. |
| `entidad` | `varchar(50)` | Sí | — | — | Entidad afectada. |
| `entidad_id` | `bigint` | Sí | — | — | Id del registro afectado. |
| `detalles` | `jsonb` | Sí | — | — | Datos adicionales en JSON. |
| `creado_en` | `timestamptz` | No | `now()` | — | Fecha y hora de creación. |
| `usuario_nombre` | `varchar(150)` | Sí | — | — | Nombre de quien actuó, copiado al momento (queda aunque luego cambie de nombre). |
| `descripcion` | `text` | Sí | — | — | La acción escrita en español, por ejemplo "Creó al usuario carla con el rol vendedor". |
| `ip` | `varchar(64)` | Sí | — | — | Dirección IP desde donde se hizo. |

Triggers: `trg_auditoria_completar`, `trg_auditoria_inmutable`.

### `categorias`

Agrupan los productos.

| Columna | Tipo | Nulo | Por defecto | Restricciones | Descripción |
|---|---|---|---|---|---|
| `id` | `bigint` | No | `nextval('categorias_id_seq'::regclass)` | PK | Identificador. |
| `nombre` | `varchar(100)` | No | — | UNIQUE | Nombre de la categoría. |
| `descripcion` | `text` | Sí | — | — | Descripción. |
| `activo` | `boolean` | No | `true` | — | TRUE si está en uso. Se desactiva en lugar de borrar. |

### `productos`

Catálogo: precios, costo, stock, unidad y kits.

| Columna | Tipo | Nulo | Por defecto | Restricciones | Descripción |
|---|---|---|---|---|---|
| `id` | `bigint` | No | `nextval('productos_id_seq'::regclass)` | PK | Identificador. |
| `sku` | `varchar(50)` | Sí | — | UNIQUE | Código único del producto. |
| `nombre` | `varchar(200)` | No | — | — | Nombre del producto. |
| `categoria_id` | `bigint` | Sí | — | FK → categorias(id), ON DELETE SET NULL | Categoría (opcional). |
| `proveedor_id` | `bigint` | Sí | — | FK → proveedores(id), ON DELETE SET NULL | Proveedor habitual (opcional). |
| `precio_compra` | `numeric(18,2)` | No | `0` | — | Costo del producto. Desde la Fase 4 se recalcula con promedio ponderado en cada compra. |
| `precio_venta` | `numeric(18,2)` | No | `0` | — | Precio de venta sin impuesto. |
| `unidad` | `varchar(20)` | No | `'unidad'` | — | unidad, par, paquete, kilo, metro... |
| `stock` | `numeric(12,2)` | No | `0` | — | Existencias. Es 0 cuando el producto maneja variantes: entonces el stock vive en variantes_producto. |
| `stock_minimo` | `numeric(12,2)` | No | `0` | — | Nivel mínimo: por debajo se considera stock bajo. |
| `descripcion` | `text` | Sí | — | — | Descripción. |
| `imagen_url` | `text` | Sí | — | — | Imagen principal, guardada en Supabase Storage. |
| `es_compuesto` | `boolean` | No | `false` | — | TRUE si es un kit (se descuenta el stock de sus componentes). |
| `activo` | `boolean` | No | `true` | — | TRUE si está en uso. Se desactiva en lugar de borrar. |
| `creado_en` | `timestamptz` | No | `now()` | — | Fecha y hora de creación. |

### `variantes_producto`

Variantes de un producto (talla, equipo) con stock propio.

| Columna | Tipo | Nulo | Por defecto | Restricciones | Descripción |
|---|---|---|---|---|---|
| `id` | `bigint` | No | `nextval('variantes_producto_id_seq'::regclass)` | PK | Identificador. |
| `producto_id` | `bigint` | No | — | FK → productos(id), ON DELETE CASCADE | Producto al que pertenece. |
| `sku` | `varchar(50)` | Sí | — | UNIQUE | Código único del producto. |
| `nombre_variante` | `varchar(100)` | No | — | — | Texto visible, por ejemplo «M / Local». |
| `atributos` | `jsonb` | Sí | — | — | Atributos en JSON (talla, equipo). |
| `stock` | `numeric(12,2)` | No | `0` | — | Existencias (admite decimales: kilo, metro...). |
| `stock_minimo` | `numeric(12,2)` | No | `0` | — | Nivel mínimo: por debajo se considera stock bajo. |
| `activo` | `boolean` | No | `true` | — | TRUE si está en uso. Se desactiva en lugar de borrar. |

Restricciones de la tabla: UNIQUE `producto_id,nombre_variante`.

### `componentes_producto`

Composición de un kit: qué productos lo forman y en qué cantidad.

| Columna | Tipo | Nulo | Por defecto | Restricciones | Descripción |
|---|---|---|---|---|---|
| `id` | `bigint` | No | `nextval('componentes_producto_id_seq'::regclass)` | PK | Identificador. |
| `producto_padre_id` | `bigint` | No | — | FK → productos(id), ON DELETE CASCADE | Kit (producto compuesto). |
| `producto_hijo_id` | `bigint` | No | — | FK → productos(id), ON DELETE RESTRICT | Producto que forma parte del kit. |
| `cantidad` | `numeric(12,2)` | No | — | — | Unidades del componente por cada kit. |

Restricciones de la tabla: UNIQUE `producto_padre_id,producto_hijo_id`. CHECK `(cantidad > 0)`. CHECK `(producto_padre_id <> producto_hijo_id)`.

### `clientes`

Personas o empresas a las que se vende. El RTN es opcional.

| Columna | Tipo | Nulo | Por defecto | Restricciones | Descripción |
|---|---|---|---|---|---|
| `id` | `bigint` | No | `nextval('clientes_id_seq'::regclass)` | PK | Identificador. |
| `nombre` | `varchar(150)` | No | — | — | Nombre o razón social. |
| `tipo` | `varchar(20)` | No | `'natural'` | — | natural o empresa. |
| `rtn` | `varchar(20)` | Sí | — | — | Registro Tributario Nacional (opcional: no todas las pymes están inscritas). |
| `telefono` | `varchar(30)` | Sí | — | — | Teléfono de contacto. |
| `correo` | `varchar(150)` | Sí | — | — | Correo electrónico. |
| `direccion` | `text` | Sí | — | — | Dirección. |
| `notas` | `text` | Sí | — | — | Notas del cliente. |
| `activo` | `boolean` | No | `true` | — | TRUE si está en uso. Se desactiva en lugar de borrar. |
| `creado_en` | `timestamptz` | No | `now()` | — | Fecha y hora de creación. |

### `proveedores`

Personas o empresas a las que se compra.

| Columna | Tipo | Nulo | Por defecto | Restricciones | Descripción |
|---|---|---|---|---|---|
| `id` | `bigint` | No | `nextval('proveedores_id_seq'::regclass)` | PK | Identificador. |
| `nombre` | `varchar(150)` | No | — | — | Nombre o razón social. |
| `tipo` | `varchar(20)` | No | `'empresa'` | — | natural o empresa. |
| `rtn` | `varchar(20)` | Sí | — | — | Registro Tributario Nacional (opcional: no todas las pymes están inscritas). |
| `contacto` | `varchar(150)` | Sí | — | — | Persona de contacto. |
| `telefono` | `varchar(30)` | Sí | — | — | Teléfono de contacto. |
| `correo` | `varchar(150)` | Sí | — | — | Correo electrónico. |
| `direccion` | `text` | Sí | — | — | Dirección. |
| `notas` | `text` | Sí | — | — | Notas libres. |
| `activo` | `boolean` | No | `true` | — | TRUE si está en uso. Se desactiva en lugar de borrar. |
| `creado_en` | `timestamptz` | No | `now()` | — | Fecha y hora de creación. |

### `ventas`

Encabezado de cada venta: factura fiscal o comprobante interno, estado de pago, vencimiento, cómo se pagó y, si se anuló, la constancia de la anulación (Semana 6, migración 09).

| Columna | Tipo | Nulo | Por defecto | Restricciones | Descripción |
|---|---|---|---|---|---|
| `id` | `bigint` | No | `nextval('ventas_id_seq'::regclass)` | PK | Identificador. |
| `cliente_id` | `bigint` | Sí | — | FK → clientes(id), ON DELETE SET NULL | Cliente. NULL = Consumidor Final. |
| `usuario_id` | `bigint` | Sí | — | FK → usuarios(id), ON DELETE NO ACTION | Vendedor que cobró. |
| `subtotal` | `numeric(18,2)` | No | `0` | — | Suma de las líneas, sin impuesto. |
| `impuesto` | `numeric(18,2)` | No | `0` | — | Impuesto de la venta. |
| `total` | `numeric(18,2)` | No | `0` | — | Subtotal más impuesto. |
| `estado` | `varchar(1)` | No | `'P'` | — | P = pendiente de pago, C = pagada. |
| `numero_factura` | `varchar(80)` | Sí | — | UNIQUE | Número fiscal con CAI o número interno (INT-000001). Único. |
| `creado_en` | `timestamptz` | No | `now()` | — | Fecha y hora de creación. |
| `tipo_documento` | `varchar(10)` | No | `'fiscal'` | — | fiscal (con CAI) o interno. |
| `clave_cliente` | `varchar(64)` | Sí | — | — | Clave que genera el navegador: si un cobro se reintenta, no se duplica la venta. |
| `fecha_vencimiento` | `date` | Sí | — | — | Vencimiento cuando la venta quedó a crédito. |
| `metodo_pago` | `varchar(20)` | Sí | — | CHECK | Cómo se pagó: `efectivo` (la partida carga Caja), `tarjeta`, `transferencia` o `cheque` (cargan Bancos). NULL en una venta al crédito todavía sin cobrar y en las ventas anteriores a la Semana 6 (no se inventa el dato). Al cobrar una venta al crédito desde Facturas se guarda el método con que se cobró. |
| `anulada` | `boolean` | No | `false` | CHECK | TRUE si la factura se anuló. Una anulada no se borra: sigue en el historial y su número no se reutiliza. |
| `anulada_en` | `timestamptz` | Sí | — | CHECK | Cuándo se anuló. |
| `anulada_por` | `bigint` | Sí | — | FK → usuarios(id) | Quién la anuló. |
| `motivo_anulacion` | `varchar(300)` | Sí | — | CHECK | Por qué se anuló (obligatorio, al menos 5 caracteres). |

Restricciones de la tabla: UNIQUE `clave_cliente (solo donde clave_cliente IS NOT NULL)`. CHECK `(estado IN ('P', 'C'))`. CHECK `(tipo_documento IN ('fiscal', 'interno'))`. Desde la migración 09, `chk_ventas_metodo_pago` (NULL o uno de los cuatro métodos) y `chk_ventas_anulacion` (una anulada tiene fecha y motivo; una vigente no tiene ninguno de los tres datos). Índice parcial `idx_ventas_anuladas (anulada_en) WHERE anulada`.

El **estado** (`P`/`C`) sigue siendo solo el estado de pago: una factura anulada conserva el que tenía al anularse y la columna `anulada` dice que ya no cuenta. Se eligió así, y no un tercer estado `A`, por la misma razón que `ingresos.anulado` y `gastos.anulado`: ver `docs/decisiones/003-anulacion-por-contrapartida.md`.

### `detalle_venta`

Líneas de cada venta con el precio y el costo vigentes al vender.

| Columna | Tipo | Nulo | Por defecto | Restricciones | Descripción |
|---|---|---|---|---|---|
| `id` | `bigint` | No | `nextval('detalle_venta_id_seq'::regclass)` | PK | Identificador. |
| `venta_id` | `bigint` | No | — | FK → ventas(id), ON DELETE CASCADE | Venta a la que pertenece. |
| `producto_id` | `bigint` | No | — | FK → productos(id), ON DELETE RESTRICT | Producto vendido. |
| `variante_id` | `bigint` | Sí | — | FK → variantes_producto(id), ON DELETE SET NULL | Variante vendida (opcional). |
| `cantidad` | `numeric(12,2)` | No | — | — | Cantidad (admite decimales). |
| `precio_unitario` | `numeric(18,2)` | No | — | — | Precio de venta al momento de vender. |
| `costo_unitario` | `numeric(18,2)` | No | `0` | — | Costo al momento de vender: base del costo de ventas (en un kit, la suma de sus componentes). |
| `subtotal` | `numeric(18,2)` | No | — | — | Cantidad por precio, con 2 decimales. |
| `componentes` | `jsonb` | Sí | — | CHECK arreglo | Solo en kits (migración 09): lo que la venta descontó de cada componente, `[{"producto_id": 3, "cantidad": 2}]`. La anulación devuelve exactamente eso aunque la receta del kit cambie después. NULL en ventas de kits anteriores a la Semana 6 (se devuelven con la receta actual y la auditoría lo marca). |

Restricciones de la tabla: CHECK `(cantidad > 0)`. Desde la migración 09, `chk_detalle_componentes` (NULL o un arreglo).

### `compras`

Compras de inventario a proveedores, con su condición de pago.

| Columna | Tipo | Nulo | Por defecto | Restricciones | Descripción |
|---|---|---|---|---|---|
| `id` | `bigint` | No | `nextval('compras_id_seq'::regclass)` | PK | Identificador. |
| `proveedor_id` | `bigint` | Sí | — | FK → proveedores(id), ON DELETE NO ACTION | Proveedor (opcional). |
| `total` | `numeric(18,2)` | No | `0` | — | Total de la compra. |
| `fecha` | `date` | No | `CURRENT_DATE` | — | Fecha del documento (hora del negocio). |
| `notas` | `text` | Sí | — | — | Notas libres. |
| `creado_en` | `timestamptz` | No | `now()` | — | Fecha y hora de creación. |
| `estado_pago` | `varchar(1)` | No | `'C'` | — | P = pendiente de pago, C = pagado. |
| `fecha_vencimiento` | `date` | Sí | — | — | Vencimiento del cobro o pago. Si falta se estima con dias_credito. |
| `cuenta_id` | `bigint` | Sí | — | FK → plan_cuentas(id), ON DELETE NO ACTION | Caja o Bancos de donde salió el dinero (solo si se pagó al registrar). |
| `partida_id` | `bigint` | Sí | — | FK → partidas(id), ON DELETE NO ACTION | Partida contable que generó (libro diario). |
| `usuario_id` | `bigint` | Sí | — | — | Usuario que lo registró (referencia lógica a usuarios.id, sin FK declarada). |

Restricciones de la tabla: CHECK `(estado_pago IN ('P', 'C'))`.

### `detalle_compra`

Líneas de cada compra.

| Columna | Tipo | Nulo | Por defecto | Restricciones | Descripción |
|---|---|---|---|---|---|
| `id` | `bigint` | No | `nextval('detalle_compra_id_seq'::regclass)` | PK | Identificador. |
| `compra_id` | `bigint` | No | — | FK → compras(id), ON DELETE CASCADE | Compra a la que pertenece. |
| `producto_id` | `bigint` | No | — | FK → productos(id), ON DELETE RESTRICT | Producto comprado. |
| `variante_id` | `bigint` | Sí | — | FK → variantes_producto(id), ON DELETE SET NULL | Variante comprada (opcional). |
| `cantidad` | `numeric(12,2)` | No | — | — | Cantidad (admite decimales). |
| `precio_unitario` | `numeric(18,2)` | No | — | — | Costo unitario pagado. |
| `subtotal` | `numeric(18,2)` | No | — | — | Cantidad por precio, con 2 decimales. |

Restricciones de la tabla: CHECK `(cantidad > 0)`.

### `ingresos`

Ingresos varios (intereses, alquileres, servicios...) cobrados o por cobrar.

| Columna | Tipo | Nulo | Por defecto | Restricciones | Descripción |
|---|---|---|---|---|---|
| `id` | `bigint` | No | `nextval('ingresos_id_seq'::regclass)` | PK | Identificador. |
| `tipo` | `varchar(30)` | No | `'otros'` | — | Clave del tipo: intereses, alquileres, servicios, inversiones, comisiones u otros. Es válido si existe su cuenta `ingreso_<tipo>` activa (migración 08). |
| `descripcion` | `varchar(255)` | No | — | — | Descripción. |
| `monto` | `numeric(18,2)` | No | — | — | Monto con 2 decimales. |
| `fecha` | `date` | No | `CURRENT_DATE` | — | Fecha del documento (hora del negocio). |
| `notas` | `text` | Sí | — | — | Notas libres. |
| `creado_en` | `timestamptz` | No | `now()` | — | Fecha y hora de creación. |
| `estado_cobro` | `varchar(1)` | No | `'C'` | — | P = pendiente de cobro, C = cobrado. |
| `fecha_vencimiento` | `date` | Sí | — | — | Vencimiento del cobro o pago. Si falta se estima con dias_credito. |
| `cliente_id` | `bigint` | Sí | — | FK → clientes(id), ON DELETE NO ACTION | Cliente que debe (opcional). |
| `cuenta_id` | `bigint` | Sí | — | FK → plan_cuentas(id), ON DELETE NO ACTION | Caja o Bancos donde entró el dinero (solo si se cobró al registrar). |
| `anulado` | `boolean` | No | `false` | — | TRUE si fue anulado: su partida queda contrarrestada en el libro. |
| `partida_id` | `bigint` | Sí | — | FK → partidas(id), ON DELETE NO ACTION | Partida contable que generó (libro diario). |
| `usuario_id` | `bigint` | Sí | — | — | Usuario que lo registró (referencia lógica a usuarios.id, sin FK declarada). |

Restricciones de la tabla: CHECK `(estado_cobro IN ('P', 'C'))`. CHECK `(monto >= 0)`.

### `gastos`

Gastos del negocio, pagados o por pagar.

| Columna | Tipo | Nulo | Por defecto | Restricciones | Descripción |
|---|---|---|---|---|---|
| `id` | `bigint` | No | `nextval('gastos_id_seq'::regclass)` | PK | Identificador. |
| `categoria` | `varchar(30)` | No | `'otros'` | — | Clave de la categoría: logistica, marketing, operativos, mantenimiento, servicios, impuestos u otros. Es válida si existe su cuenta `gasto_<categoria>` activa (migración 08). |
| `descripcion` | `varchar(255)` | No | — | — | Descripción. |
| `monto` | `numeric(18,2)` | No | — | — | Monto con 2 decimales. |
| `fecha` | `date` | No | `CURRENT_DATE` | — | Fecha del documento (hora del negocio). |
| `notas` | `text` | Sí | — | — | Notas libres. |
| `creado_en` | `timestamptz` | No | `now()` | — | Fecha y hora de creación. |
| `estado_pago` | `varchar(1)` | No | `'C'` | — | P = pendiente de pago, C = pagado. |
| `fecha_vencimiento` | `date` | Sí | — | — | Vencimiento del cobro o pago. Si falta se estima con dias_credito. |
| `proveedor_id` | `bigint` | Sí | — | FK → proveedores(id), ON DELETE NO ACTION | Proveedor al que se le debe (opcional). |
| `cuenta_id` | `bigint` | Sí | — | FK → plan_cuentas(id), ON DELETE NO ACTION | Caja o Bancos de donde salió el dinero (solo si se pagó al registrar). |
| `anulado` | `boolean` | No | `false` | — | TRUE si fue anulado: su partida queda contrarrestada en el libro. |
| `partida_id` | `bigint` | Sí | — | FK → partidas(id), ON DELETE NO ACTION | Partida contable que generó (libro diario). |
| `usuario_id` | `bigint` | Sí | — | — | Usuario que lo registró (referencia lógica a usuarios.id, sin FK declarada). |

Restricciones de la tabla: CHECK `(estado_pago IN ('P', 'C'))`. CHECK `(monto >= 0)`.

### `abonos_clientes`

Cobros parciales o totales de ventas a crédito o ingresos por cobrar.

| Columna | Tipo | Nulo | Por defecto | Restricciones | Descripción |
|---|---|---|---|---|---|
| `id` | `bigint` | No | `nextval('abonos_clientes_id_seq'::regclass)` | PK | Identificador. |
| `venta_id` | `bigint` | Sí | — | FK → ventas(id), ON DELETE NO ACTION | Venta a crédito que se abona. Exactamente uno de venta_id o ingreso_id. |
| `ingreso_id` | `bigint` | Sí | — | FK → ingresos(id), ON DELETE NO ACTION | Ingreso por cobrar que se abona. |
| `monto` | `numeric(18,2)` | No | — | — | Monto con 2 decimales. |
| `fecha` | `date` | No | — | — | Fecha del documento (hora del negocio). |
| `cuenta_id` | `bigint` | No | — | FK → plan_cuentas(id), ON DELETE NO ACTION | Caja o Bancos donde entró el dinero. |
| `notas` | `text` | Sí | — | — | Notas libres. |
| `usuario_id` | `bigint` | Sí | — | — | Usuario que lo registró (referencia lógica a usuarios.id, sin FK declarada). |
| `partida_id` | `bigint` | Sí | — | FK → partidas(id), ON DELETE NO ACTION | Partida del abono: Debe Caja o Bancos, Haber Cuentas por cobrar. |
| `anulado` | `boolean` | No | `false` | — | TRUE si fue anulado: su partida queda contrarrestada en el libro. |
| `anulado_en` | `timestamptz` | Sí | — | — | Cuándo se anuló. |
| `motivo_anulacion` | `text` | Sí | — | — | Motivo de la anulación. |
| `creado_en` | `timestamptz` | No | `now()` | — | Fecha y hora de creación. |

Restricciones de la tabla: CHECK `(monto > 0)`. CHECK `exactamente uno de venta_id o ingreso_id (no nulo)`.

### `pagos_proveedores`

Pagos parciales o totales de compras o gastos por pagar.

| Columna | Tipo | Nulo | Por defecto | Restricciones | Descripción |
|---|---|---|---|---|---|
| `id` | `bigint` | No | `nextval('pagos_proveedores_id_seq'::regclass)` | PK | Identificador. |
| `compra_id` | `bigint` | Sí | — | FK → compras(id), ON DELETE NO ACTION | Compra que se paga. Exactamente uno de compra_id o gasto_id. |
| `gasto_id` | `bigint` | Sí | — | FK → gastos(id), ON DELETE NO ACTION | Gasto por pagar que se paga. |
| `monto` | `numeric(18,2)` | No | — | — | Monto con 2 decimales. |
| `fecha` | `date` | No | — | — | Fecha del documento (hora del negocio). |
| `cuenta_id` | `bigint` | No | — | FK → plan_cuentas(id), ON DELETE NO ACTION | Caja o Bancos de donde salió el dinero. |
| `notas` | `text` | Sí | — | — | Notas libres. |
| `usuario_id` | `bigint` | Sí | — | — | Usuario que lo registró (referencia lógica a usuarios.id, sin FK declarada). |
| `partida_id` | `bigint` | Sí | — | FK → partidas(id), ON DELETE NO ACTION | Partida del pago: Debe Cuentas por pagar, Haber Caja o Bancos. |
| `anulado` | `boolean` | No | `false` | — | TRUE si fue anulado: su partida queda contrarrestada en el libro. |
| `anulado_en` | `timestamptz` | Sí | — | — | Cuándo se anuló. |
| `motivo_anulacion` | `text` | Sí | — | — | Motivo de la anulación. |
| `creado_en` | `timestamptz` | No | `now()` | — | Fecha y hora de creación. |

Restricciones de la tabla: CHECK `exactamente uno de compra_id o gasto_id (no nulo)`. CHECK `(monto > 0)`.

### `plan_cuentas`

Catálogo de cuentas contables: activo, pasivo, patrimonio, ingreso y gasto.

| Columna | Tipo | Nulo | Por defecto | Restricciones | Descripción |
|---|---|---|---|---|---|
| `id` | `bigint` | No | `nextval('plan_cuentas_id_seq'::regclass)` | PK | Identificador. |
| `codigo` | `varchar(10)` | No | — | UNIQUE | Código contable (1101, 4101...). |
| `clave` | `varchar(40)` | Sí | — | UNIQUE | Nombre estable con el que el sistema ubica la cuenta (caja, cxc, ventas...). |
| `nombre` | `varchar(120)` | No | — | — | Nombre de la cuenta. |
| `tipo` | `varchar(12)` | No | — | — | activo, pasivo, patrimonio, ingreso o gasto. |
| `es_efectivo` | `boolean` | No | `false` | — | TRUE para Caja y Bancos (base del flujo de caja). |
| `es_sistema` | `boolean` | No | `true` | — | TRUE si la usa el sistema automáticamente. |
| `activo` | `boolean` | No | `true` | — | TRUE si está en uso. Se desactiva en lugar de borrar. |

Restricciones de la tabla: CHECK `(tipo IN ('activo', 'pasivo', 'patrimonio', 'ingreso', 'gasto'))`.

### `partidas`

Libro diario: una partida (asiento) por operación. No se modifican ni se borran.

| Columna | Tipo | Nulo | Por defecto | Restricciones | Descripción |
|---|---|---|---|---|---|
| `id` | `bigint` | No | `nextval('partidas_id_seq'::regclass)` | PK | Identificador. |
| `numero` | `varchar(20)` | No | — | UNIQUE | Número correlativo sin saltos (P-000001). |
| `fecha` | `date` | No | — | — | Fecha contable. |
| `descripcion` | `varchar(300)` | No | — | — | Descripción. |
| `origen_tipo` | `varchar(30)` | No | — | — | venta, abono_cliente, ingreso, gasto, compra, pago_proveedor, manual, saldo_inicial, apertura, ajuste_inventario o anulacion. |
| `origen_id` | `bigint` | Sí | — | — | Id del documento de origen (referencia lógica, sin FK porque apunta a varias tablas). |
| `reversa_de` | `bigint` | Sí | — | FK → partidas(id), ON DELETE NO ACTION | Si es una anulación: partida que contrarresta. Una partida se anula una sola vez. |
| `usuario_id` | `bigint` | Sí | — | — | Usuario que lo registró (referencia lógica a usuarios.id, sin FK declarada). |
| `creado_en` | `timestamptz` | No | `now()` | — | Fecha y hora de creación. |

Restricciones de la tabla: UNIQUE `reversa_de (solo donde reversa_de IS NOT NULL)`.

Triggers: `trg_partidas_inmutables`.

### `partida_lineas`

Líneas Debe y Haber de cada partida. Cada partida cuadra.

| Columna | Tipo | Nulo | Por defecto | Restricciones | Descripción |
|---|---|---|---|---|---|
| `id` | `bigint` | No | `nextval('partida_lineas_id_seq'::regclass)` | PK | Identificador. |
| `partida_id` | `bigint` | No | — | FK → partidas(id), ON DELETE NO ACTION | Partida a la que pertenece. |
| `cuenta_id` | `bigint` | No | — | FK → plan_cuentas(id), ON DELETE NO ACTION | Cuenta contable de la línea. |
| `debe` | `numeric(18,2)` | No | `0` | — | Monto al Debe (0 si la línea va al Haber). |
| `haber` | `numeric(18,2)` | No | `0` | — | Monto al Haber (0 si la línea va al Debe). |
| `detalle` | `varchar(200)` | Sí | — | — | Detalle opcional de la línea. |

Restricciones de la tabla: CHECK `((debe >= 0) AND (haber >= 0) AND ((debe > 0) <> (haber > 0)))`.

Triggers: `trg_partida_balanceada`, `trg_partida_lineas_inmutables`.

### Facturación e ISV (Fase B1)

Las tablas nuevas. La lista completa de columnas está en las migraciones 13 a 16.

| Tabla | Qué guarda | Reglas |
|---|---|---|
| `establecimientos` | Código de tres dígitos, nombre y dirección de cada local autorizado. El `000` es la casa matriz | Código único. El que tiene el punto predeterminado no se desactiva |
| `puntos_emision` | Los puntos de cada establecimiento: el segundo grupo del número de factura | Código único por establecimiento. Con facturas, su código no cambia |
| `tipos_documento_fiscal` | Los tipos de documento del SAR. El `01` es la factura | Catálogo |
| `documentos_fiscales` | La copia de cada factura con CAI al emitirse: emisor, receptor, CAI, rango, fecha límite y exoneración, y los campos de la transmisión electrónica | Uno por venta. No se edita ni se borra, salvo los datos de la transmisión |
| `impuestos` | El catálogo: gravado a la tasa general o especial, exento, exonerado, alícuota cero y no gravado, con el parámetro de su tasa y sus cuentas de venta y de compra | Solo los gravados llevan tasa y cuentas |
| `venta_impuestos` | Base e ISV de cada venta por impuesto | Al confirmar, suma exactamente lo mismo que la venta y que su detalle |

Columnas nuevas en tablas que ya existían:

| Tabla | Columnas |
|---|---|
| `configuracion_negocio` | `razon_social`, `regimen_fiscal` (`no_registrado` o `registrado`), `punto_emision_id`, `impuesto_defecto_id`, `isv_en_facturas_internas` |
| `productos` | `impuesto_id`. En un negocio no registrado siempre es «no gravado», y en uno registrado nunca |
| `ventas` | `punto_emision_id`, `configuracion_fiscal_id`, `precios_incluyen_isv` |
| `detalle_venta` | `impuesto_id`, `tasa`, `base`, `impuesto`: copias del momento de la venta |
| `compras` | `subtotal`, `impuesto`, `acredita_isv`, `numero_documento_proveedor`, `cai_proveedor`, `fecha_documento` y la constancia de anulación |
| `detalle_compra` | `impuesto_id` (vacío en las compras anteriores), `tasa`, `base`, `impuesto` |

## Vistas

| Vista | Qué muestra |
|---|---|
| `v_cxc` | Cuentas por cobrar: ventas pendientes (no anuladas, desde la migración 09) e ingresos por cobrar, con saldo (monto menos abonos activos), vencimiento, plazo estimado y días vencidos. |
| `v_cxp` | Cuentas por pagar: compras (no anuladas, desde la migración 16) y gastos pendientes, con la misma información. |

## Funciones y triggers

Las reglas críticas viven en la base de datos para que cada operación sea atómica: o se guarda todo o no se guarda nada.

| Función | Qué hace |
|---|---|
| `actualizar_rol` | Edita un rol; los de fábrica no se renombran ni el admin se desactiva. |
| `actualizar_usuario` | Cambia nombre y rol; nunca deja al sistema sin administrador activo. |
| `anular_abono_cliente` | Anula un abono y reabre la deuda. |
| `anular_compra` | Anula una compra sin pagos (Fase B1): saca las unidades al costo con que entraron, crea la contrapartida y deja la constancia en la auditoría. |
| `anular_gasto` | Anula un gasto sin pagos. |
| `anular_ingreso` | Anula un ingreso sin cobros. |
| `anular_pago_proveedor` | Anula un pago y reabre la deuda. |
| `anular_partida` | Crea la contrapartida (Debe y Haber invertidos) de una partida. |
| `anular_partida_manual` | Anula solo asientos manuales y ajustes. |
| `anular_venta` | Anula una factura sin borrar nada (Semana 6): exige motivo, rechaza una ya anulada o con abonos vigentes, devuelve el stock (productos, variantes y componentes de kits), crea la contrapartida exacta de su partida con `anular_partida` y deja la constancia en la auditoría. |
| `autenticar_usuario` | Inicio de sesión: verifica la contraseña, bloquea tras 5 fallos (15 minutos) y devuelve el motivo si no entra. |
| `bloquear_cambios_auditoria` | Trigger: la auditoría no se modifica ni se borra. |
| `bloquear_cambios_partidas` | Trigger: impide modificar o borrar partidas y sus líneas. |
| `cambiar_contrasena` | La persona cambia su propia contraseña (pide la actual). |
| `cambiar_regimen_fiscal` | Cambia el régimen del negocio y el impuesto de todos sus productos en una sola operación (Fase B1). |
| `cambiar_estado_usuario` | Activa o desactiva una cuenta; al desactivar cierra sus sesiones. |
| `completar_auditoria` | Trigger: completa el nombre de quien actuó y una descripción. |
| `completar_onboarding` | Cierra el asistente de configuración inicial (Fase 6.5): exige RTN (desde la Fase B1, solo a un negocio registrado en el SAR), dirección, teléfono, correo, un logo propio y la paleta elegida; marca el negocio como configurado, apaga la marca de los usuarios y lo registra en la auditoría. |
| `conciliar_inventario` | Iguala el inventario del libro con las existencias. |
| `contabilizar_venta` | Genera la partida de una venta (la llama crear_venta). Debe: Caja o Bancos según el método de pago, o Cuentas por cobrar si quedó al crédito. |
| `crear_partida` | Único camino para escribir en el libro diario: valida y numera la partida. |
| `crear_rol` | Crea un rol, opcionalmente copiando los permisos de otro. |
| `crear_usuario` | Crea un usuario con contraseña provisional y rol, validando la política. |
| `crear_venta` | Registra una venta completa en una sola transacción: valida stock (variantes y kits), descuenta, numera y contabiliza. Desde la migración 09 recibe el método de pago como último parámetro (opcional: el código anterior la sigue llamando igual) y guarda lo que consumió cada kit. |
| `cuenta_metodo_pago` | Cuenta a la que entra un método de pago: `efectivo` → `caja`; `tarjeta`, `transferencia` y `cheque` → `bancos`. Rechaza cualquier otro. |
| `cuenta_efectivo` | Valida que la cuenta sea Caja o Bancos. |
| `cuenta_por_clave` | Id de una cuenta contable a partir de su clave estable. |
| `datos_fiscales_faltantes` · `faltantes_para_facturar` | Qué datos del negocio faltan para que una factura con CAI salga completa: como lista y como texto (Fase B1). |
| `desglosar_venta` | Calcula el ISV de una venta una vez por tasa y lo reparte entre sus líneas (Fase B1). |
| `eliminar_rol` | Elimina un rol propio que no tenga usuarios. |
| `emitir_documento_fiscal` | Guarda la copia de la factura al emitirse en `documentos_fiscales` (Fase B1). |
| `estadisticas_dia_semana` | Ventas por día de la semana (1 lunes a 7 domingo) con el promedio por día. |
| `estadisticas_kpis` | Indicadores del período: ventas, facturas, ticket, margen, productos distintos, fiscal e interno, crédito. |
| `estadisticas_lineas` | Una fila por línea de venta del período con su neto, bruto (impuesto repartido), costo y si tiene costo. Es la base de las demás funciones de estadísticas. Desde la migración 09 deja fuera las facturas anuladas. |
| `estadisticas_mejor_dia` | El día con más ventas del período. |
| `estadisticas_panel` | Todo lo de estadísticas y el período anterior de igual longitud, en una sola llamada. |
| `estadisticas_serie` | Ventas por día, semana o mes (automático según el rango), con ceros en los períodos sin ventas. |
| `estadisticas_top_categorias` | Categorías con más ventas: las primeras N y el resto agrupado en "otras". |
| `estadisticas_top_productos` | Productos más vendidos por cantidad y por monto, y el de mejor margen. |
| `estadisticas_vendedores` | Ranking de vendedores con su rol (une `usuarios` y `roles`). No aplica el filtro de vendedor. |
| `fn_ventas_emitidas` | Trigger: una venta emitida conserva su tipo, su número, su punto de emisión y su CAI (Fase B1). |
| `fecha_local` | Convierte un instante a la fecha del negocio (zona horaria configurada). |
| `generar_apertura_contable` | Inicia la contabilidad con inventario y ventas pendientes contra capital. |
| `generar_codigo_recuperacion` | El administrador genera un código temporal de un solo uso (se guarda su hash). |
| `guardar_permisos_rol` | Reemplaza los permisos de un rol con las reglas de la matriz (admin intocable, Configuración solo del admin, crear/editar/eliminar exigen ver). |
| `hash_contrasena` | Genera el hash bcrypt de una contraseña. |
| `hoy_negocio` | Fecha de hoy en la hora del negocio. |
| `isv_documentos` · `isv_cuadre` | El reporte de ISV: cada documento con su signo en el período, y la comparación con el libro por cuenta (Fase B1). |
| `obtener_siguiente_numero_fiscal` | Reserva el siguiente número del CAI de un punto de emisión y tipo de documento. Rechaza si el CAI venció o se agotó. |
| `obtener_siguiente_numero_interno` | Reserva el siguiente comprobante interno (INT-000001) cuando no hay CAI activo o se pidió un comprobante interno. |
| `otros_administradores_activos` | Cuenta los administradores activos sin contar a uno, para no quedarse sin ninguno. |
| `registrar_abono_cliente` | Registra un abono parcial o total y baja la deuda. |
| `registrar_auditoria` | Anota una acción en la auditoría (la usan las demás funciones y el servidor). |
| `registrar_compra` | Registra una compra: sube stock, recalcula el costo promedio y genera la partida. Desde la Fase B1 recibe la factura del proveedor y separa su ISV como crédito fiscal. |
| `registrar_gasto` | Registra un gasto (pagado o por pagar) con su partida. Acepta cualquier categoría que tenga su cuenta `gasto_<categoria>` activa en el plan de cuentas. |
| `registrar_ingreso` | Registra un ingreso (cobrado o por cobrar) con su partida. Acepta cualquier tipo que tenga su cuenta `ingreso_<tipo>` activa en el plan de cuentas. |
| `registrar_pago_proveedor` | Registra un pago parcial o total a un proveedor. |
| `registrar_partida_manual` | Registra un asiento manual. |
| `registrar_saldo_inicial` | Registra el saldo inicial de Caja o Bancos contra capital. |
| `saldo_cuenta` | Saldo de una cuenta con su signo natural. |
| `usar_codigo_recuperacion` | Usa el código para elegir una contraseña nueva; los intentos fallidos bloquean. |
| `validar_contrasena` | Política: 8 a 72 caracteres, con letras y números, distinta del usuario. |
| `validar_permiso_rol` | Trigger: Configuración es solo del rol admin. |
| `valor_inventario` | Valor de las existencias a costo. |
| `verificar_partida_balanceada` | Trigger diferido: una partida solo se confirma si Debe = Haber. |
| `zona_negocio` | Zona horaria del negocio (la misma que usa `fecha_local`). |

## Reglas de integridad que impone la base

- Cada partida tiene al menos dos líneas y su Debe es igual a su Haber (trigger diferido: se revisa al confirmar la transacción).
- Una línea de partida tiene monto en el Debe o en el Haber, nunca en ambos ni en ninguno.
- Las partidas y sus líneas no se actualizan ni se borran.
- Una partida se anula una sola vez (índice único en `reversa_de`).
- Un abono pertenece a una venta o a un ingreso, nunca a ambos. Un pago pertenece a una compra o a un gasto, nunca a ambos.
- Un abono o pago no puede superar el saldo pendiente. La función bloquea la fila para que dos cobros simultáneos no se pasen del saldo.
- Solo existe una fila de `configuracion_negocio` (`id = 1`).
- Un número fiscal no se repite ni se salta: el CAI se bloquea al tomarlo, y si la venta falla el número vuelve.
- El ISV de una venta coincide al centavo en `ventas`, `venta_impuestos` y `detalle_venta` (trigger diferido).
- La misma factura de un proveedor no se registra dos veces, sin contar las compras anuladas.
- El número de factura es único y un cobro repetido con la misma `clave_cliente` no crea otra venta.
- Una venta no se borra para corregirla: se anula con `anular_venta`, que deja la venta, su detalle y su partida original intactos y agrega la contrapartida. Una factura se anula una sola vez, y no se anula mientras tenga abonos vigentes.

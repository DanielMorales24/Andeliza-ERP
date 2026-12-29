# Andeliza ERP

Sistema de gestión administrativo para pymes hondureñas. Ventas, inventario, clientes, proveedores, finanzas y facturación con CAI del SAR o facturación interna para negocios que todavía no están registrados. Todo desde el navegador.

**URL de la aplicación:** https://andeliza-erp.vercel.app/

**Presentación del proyecto:** https://andeliza-erp.vercel.app/presentacion.html ([`public/presentacion.html`](public/presentacion.html))

**Token de acceso:** `LEARN-CAP-0F81B0C6`

**Para empezar:** el [manual de usuario](docs/manual.md) (por rol, con preguntas frecuentes), el [recorrido guiado](docs/recorrido-guiado.md) de la sustentación y el [proyecto en una página](docs/resumen.md).

---

## El problema

Muchas pymes hondureñas llevan sus ventas, su inventario, sus deudas y sus facturas en cuadernos, hojas sueltas o herramientas que no se hablan entre sí. El resultado es conocido, no saben con certeza cuánto ganaron en el mes, cuánto les deben ni cuánto deben ellos, el stock del sistema no coincide con el de la bodega y emitir una factura con CAI exige cuidar el rango autorizado y la fecha límite a mano.

Tener un sistema formal suele pedir comprar equipos, montar una red o un servidor, instalar programas y contar con alguien que dé soporte técnico. Para un negocio pequeño esa barrera es más grande que el problema.

## Segmento objetivo

Pymes hondureñas de comercio y servicios con uno a diez usuarios, con o sin inscripción en el SAR. Por ejemplo tiendas deportivas, ferreterías, papelerías, abarroterías y floristerías. El primer cliente es una tienda de ropa deportiva y camisetas de fútbol.

## Propuesta de valor

Una pyme hondureña puede tener un sistema contable y de ventas profesional sin comprar infraestructura de red ni servidores físicos. Todo el procesamiento y los datos viven en la nube y el usuario solo entra a la URL y empieza a trabajar.

- **Cero instalación y cero servidores.** Se abre en el navegador de cualquier computadora, tableta o celular.
- **Acceso inmediato.** No hay programas que instalar ni actualizar: cada mejora llega a todos los usuarios al mismo tiempo.
- **Doble modo de facturación.** Con un CAI configurado, cada factura usa el siguiente número del rango autorizado y el sistema se bloquea a propósito si el CAI venció o se agotó. Sin CAI, el negocio emite comprobantes internos numerados (INT-000001) para llevar un orden desde el primer día. Cuando el negocio se registra, basta con cargar el CAI (por ahora con un script SQL y, desde la Fase 7, desde la interfaz).
- **Roles y permisos granulares.** Cuatro roles de fábrica (administrador, supervisor, vendedor y contador) y los que el administrador cree, con una matriz de permisos por módulo y acción. El servidor bloquea cada ruta (403), el vendedor solo ve sus propias facturas y todo queda en una auditoría que no se puede alterar. Ver [docs/permisos.md](docs/permisos.md).
- **Estadísticas para decidir.** Una pantalla con indicadores comparados contra el período anterior, seis gráficos, insights redactados con datos reales (qué se vende, cuándo, quién y con qué margen) y un ranking de vendedores, con reporte en PDF. Ver [docs/referencia-tecnica.md](docs/referencia-tecnica.md).
- **Ventas, inventario y finanzas conectados.** Una venta descuenta el stock, genera su asiento contable y, si queda a crédito, aparece sola en cuentas por cobrar con su vencimiento.
- **Contabilidad que el usuario no tiene que hacer.** Cada venta, compra, gasto, cobro y pago genera su partida doble, y la venta va a Caja o a Bancos según cómo se pagó (efectivo, tarjeta o transferencia). El dueño ve caja y bancos, lo que le deben, lo que debe y su utilidad del mes, y descarga el estado de resultados, el flujo de caja, el balance general y la antigüedad de saldos en PDF.
- **Corregir sin borrar.** Una factura hecha por error se anula: vuelve el stock, se registra la contrapartida contable exacta y queda en el historial y en la auditoría con su motivo. Ver [docs/decisiones/003-anulacion-por-contrapartida.md](docs/decisiones/003-anulacion-por-contrapartida.md).
- **Hecho para quien no es técnico.** Formularios guiados, validaciones con mensajes claros y una interfaz que se adapta al celular.
- **Un archivo para adaptarlo a cada negocio.** Nombre, colores, módulos activos y unidades se definen en `client.config.js`.

## Qué incluye

| Fase | Módulo | Estado |
|---|---|---|
| 1 | Base: login con roles, menú, panel de inicio | Hecha |
| 2 | Categorías, clientes, proveedores e inventario con variantes, kits e imagen | Hecha |
| 3 | Punto de venta, facturación (CAI o interna), PDF, cotizaciones e historial de facturas. En la semana 6: método de pago con su partida (Caja o Bancos), anulación de facturas y «Ver asiento contable» | Hecha |
| 4 | Finanzas: partida doble, cuentas por cobrar y por pagar, ingresos, gastos, compras, libro diario y reportes en PDF | Hecha |
| 5 | Inventario visual y alertas de stock | Absorbida por la Fase 2 (la lista de reposición pasa a la Fase 8) |
| 6 | Estadísticas de ventas: indicadores, seis gráficos, insights automáticos, ranking de vendedores y reporte en PDF. Incluye el panel de inicio rediseñado y el menú de perfil | Hecha (se construyó después de la 7 para poder medir por vendedor y por rol) |
| 6.5 | Preparación para producción: una instancia por cliente, catálogo del negocio configurable, asistente de configuración inicial, paletas de colores validadas y contraseñas con retroalimentación en vivo | Hecha |
| 7 | Configuración, usuarios y roles con permisos granulares, contraseñas con bcrypt, bloqueo por intentos y auditoría | Hecha (se construyó antes que la 6, falta CSRF) |
| 8 | Avisos automáticos y asistente virtual con IA | En parte: los avisos de compra por Telegram, las alertas de ventas a los administradores y la alerta de base caída se hicieron en la semana 9 ([ADR 004](docs/decisiones/004-notificaciones-telegram.md) y [ADR 005](docs/decisiones/005-alertas-duenos-telegram.md)). Faltan los avisos de stock bajo y de facturas vencidas, y el asistente. El método de pago, que estaba aquí, se adelantó a la semana 6 |

**Semana 9: listo para el mercado.**

- **Accesibilidad** en el acceso, el punto de venta y el formulario de producto.
- **Aplicación instalable** en la computadora o el celular, con el nombre y el color de cada negocio, y una pantalla propia sin conexión.
- **Metadatos** para buscadores y para compartir enlaces, y una página 404 propia.
- **Exportación de ventas a CSV** por período o por año fiscal.
- **El dólar de referencia** en el panel de inicio.
- **Avisos de compra por Telegram:** el cliente se suscribe con un QR y comparte su número con un botón; la caja decide cada aviso. Una **alerta de cada venta a los administradores**, que solo el rol admin puede vincular ([ADR 005](docs/decisiones/005-alertas-duenos-telegram.md)). Y una **alerta** si la base deja de responder, aunque no haya un cron ([ADR 004](docs/decisiones/004-notificaciones-telegram.md)).

**Semana 10: lanzamiento.**

- **[Manual de usuario](docs/manual.md)** por rol (administrador, vendedor, supervisor y contador), con capturas y preguntas frecuentes.
- **[Presentación](https://andeliza-erp.vercel.app/presentacion.html)** del proyecto en una sola página, sin dependencias externas.
- **[Recorrido guiado](docs/recorrido-guiado.md)** para la sustentación, en la instancia de demostración.
- **Verificación de Telegram en desarrollo:** la vinculación del dueño y del cliente, y los filtros de rol, probados contra la base real de desarrollo ([bitácora 10](docs/bitacora/semana-10.md)).

El detalle de cada pantalla, endpoint y regla de negocio está en [docs/referencia-tecnica.md](docs/referencia-tecnica.md). Cómo se opera cada instancia en producción está en [docs/operacion.md](docs/operacion.md).

## Stack técnico y por qué se eligió

| Capa | Tecnología | Por qué |
|---|---|---|
| Servidor | Node.js 24 y Express 4 (el pipeline prueba también con Node 20) | Un solo lenguaje en todo el proyecto. Express corre como función serverless, así no hay servidor propio que mantener. |
| Vistas | EJS (render en servidor) | Páginas rápidas, sin paso de compilación y fáciles de mantener por otro desarrollador. |
| Interactividad | Alpine.js | Filtros en vivo, modales y carrito sin cargar un framework pesado. |
| Estilos y gráficos | Tailwind CSS y Chart.js | Diseño consistente y gráficos de finanzas sin escribir CSS ni canvas a mano. |
| Base de datos | PostgreSQL en Supabase | Transacciones, triggers y funciones: las reglas críticas (stock, numeración fiscal, partida doble) viven en la base y se cumplen siempre. Dinero en `NUMERIC`, sin errores de redondeo. |
| Archivos | Supabase Storage | Imágenes de productos y logo sin montar un servidor de archivos. |
| Acceso a datos | `pg` (node-postgres) | Control directo de las transacciones y de las funciones de la base. |
| Sesión | `cookie-session` | La sesión viaja firmada en la cookie, algo necesario en serverless, donde no hay memoria compartida entre peticiones. |
| PDF | `pdfkit` | Facturas, cotizaciones y reportes generados en memoria, sin escribir en disco. |
| Despliegue | Vercel | HTTPS público automático y despliegue con cada `git push`. |

### Arquitectura

```mermaid
flowchart LR
    U["Usuario<br/>navegador en PC, tableta o celular<br/>(instalable, con Service Worker)"] -->|HTTPS| V["Vercel<br/>Express + EJS"]
    V -->|"SQL y funciones"| P[("Supabase<br/>PostgreSQL")]
    V -->|imágenes| S[("Supabase<br/>Storage")]
    V -.->|"tipo de cambio<br/>(solo lectura)"| X["ExchangeRate-API"]
    V -.->|"avisos<br/>(opcional)"| T["Telegram<br/>Bot API"]
    T -.->|webhook| V
    P --- R["Reglas en la base:<br/>stock, numeración fiscal,<br/>partida doble"]
```

## Instalación

Necesitas Node.js 24, Git y una cuenta gratuita de Supabase. Para publicarlo, una cuenta de Vercel.

**Una instancia por cliente.** El mismo repositorio se despliega una vez por negocio: cada cliente tiene su propio proyecto de Vercel y su propia base de Supabase (decisión D-07). Hoy hay tres: `andeliza-erp.vercel.app` (ANDELIZA DEMO), para desarrollo, pruebas y demostración; `andeliza-jcl-sport.vercel.app`, la producción de JCL Sport; y `andeliza-las-flores.vercel.app`, la producción de Las Flores ([docs/operacion.md](docs/operacion.md#1-las-instancias)). Lo que cambia entre ellas son las variables de entorno, el contenido de `configuracion_negocio` y el seed con que se instaló. Los pasos de abajo sirven para los dos caminos; la diferencia está en el paso 2.

1. **Clonar e instalar**

   ```bash
   git clone https://github.com/DanielMorales24/Andeliza-ERP.git
   cd Andeliza-ERP
   npm install
   ```

2. **Crear la base de datos.** Desde la Fase A, la base se instala con la herramienta de migraciones ([ADR 006](docs/decisiones/006-herramienta-de-migraciones.md)):

   1. En un proyecto nuevo de Supabase, copia la cadena de conexión directa (o la del pooler en modo sesión) en `DATABASE_URL` y ejecuta `npm run migrar -- --aplicar --confirmar "base postgres"`. Aplica en orden las migraciones de `db/migrations/`, las funciones de `db/funciones/` y `db/seguridad.sql`, que cierra la Data API de Supabase. Con la URL del pooler en modo transacción (6543), agrega `--sesion`.
   2. Un solo seed, en el *SQL Editor*, según el camino:
      - **Desarrollo local:** `db/seed.sql`, con datos de prueba completos (productos, clientes, proveedores, ventas y contabilidad).
      - **Instalación de un cliente:** `db/seed-produccion_*.sql`, con lo mínimo para que su administrador entre y configure el negocio con el asistente. En `db/` hay tres para elegir:
        - `db/seed-produccion.sql`: plantilla estándar (cualquier rubro).
        - `db/seed-produccion_<cliente>.sql`: ejemplos reales de negocios.

   Más detalles en [db/README.md](db/README.md).

3. **Variables de entorno.** Copia `.env.example` a `.env` y complétalo:

   | Variable | Qué poner |
   |---|---|
   | `DATABASE_URL` | Cadena del *Transaction pooler* de Supabase (puerto 6543). |
   | `SESSION_SECRET` | Un texto largo y aleatorio. Firma la cookie de sesión. |
   | `SUPABASE_URL` | URL del proyecto, para subir imágenes. |
   | `SUPABASE_KEY` | Clave secreta de Supabase. Solo en el servidor, nunca en el navegador ni en el repositorio. |

   Hay además variables opcionales: `SUPABASE_BUCKET` y, desde la semana 9, `URL_PUBLICA`, `TIPO_CAMBIO_URL`, `TIPO_CAMBIO_DESACTIVADO`, las de los avisos por Telegram (`TELEGRAM_*` y `CODIGO_PAIS_TELEFONO`) y `CRON_SECRET` para el monitoreo. Se describen en [docs/operacion.md](docs/operacion.md#2-variables-de-entorno).

4. **Ejecutar**

   ```bash
   npm run dev
   ```

   Abre http://localhost:3000. Con el seed puedes entrar con `admin` / `admin123` (administrador), `vendedor` / `vendedor123`, `contador` / `contador123` o `supervisor` / `supervisor123`. Son usuarios de prueba: cámbialos antes de usar datos reales. Qué puede hacer cada rol está en [docs/permisos.md](docs/permisos.md).

5. **Iniciar la contabilidad.** Entra a *Finanzas > Resumen* y pulsa *Iniciar contabilidad hoy*. Después usa *Saldo inicial* para cargar con cuánto dinero arrancan Caja y Bancos. Si cargaste `db/seed.sql`, la contabilidad ya viene iniciada.

6. **Publicar en Vercel.** Importa el repositorio, agrega las cuatro variables de entorno y despliega. `vercel.json` ya incluye las vistas, los archivos públicos y `pdfkit` en el paquete. Comprueba con `/salud` (base de datos) y `/salud?pdf=1` (generación de PDF). La verificación completa después de cada despliegue está en [docs/operacion.md](docs/operacion.md#4-verificar-una-instancia).

**Actualizar una base existente.** `npm run migrar` muestra qué tiene aplicado; `npm run migrar -- --aplicar --confirmar "<nombre del negocio>"` aplica lo que falte, **antes** de publicar el código. Una base instalada a mano antes de la Fase A necesita una vez la línea base (`--linea-base 11`). Los pasos están en [db/README.md](db/README.md) y el orden de un despliegue en [docs/operacion.md](docs/operacion.md#3-publicar-una-versión).

### Instalar la instancia de un cliente nuevo

1. **Crea un proyecto nuevo de Supabase** para el cliente, instala la base con la herramienta (paso 2) y ejecuta `db/seed-produccion.sql`. El seed comprueba que la migración 07 y las funciones ya estén, y no hace nada si la base ya tiene usuarios.
2. **Crea un proyecto nuevo de Vercel** conectado a este mismo repositorio, con sus cuatro variables de entorno (la `DATABASE_URL` de la base nueva y un `SESSION_SECRET` propio).
3. **La contraseña temporal.** `db/seed-produccion.sql` trae el marcador `CAMBIAR_ESTA_CLAVE_ANTES_DE_EJECUTAR`: reemplázalo en una copia local por una contraseña temporal antes de ejecutarlo (sin reemplazarlo, el seed se detiene). **Antes de compartir la dirección**, entra con `soporte` y con `admin` y cambia las dos. El sistema obliga a hacerlo.
4. **El administrador del cliente** ve al entrar el asistente de configuración inicial: datos del negocio, logo, paleta de colores y, si quiere, unidades de venta y su primer vendedor. `soporte` no lo ve.

El detalle está en [db/README.md](db/README.md#instalación-de-una-instancia-nueva-producción).

### Correr las pruebas

Las pruebas usan **su propia base local**, `andeliza_test`, que borran y vuelven a crear en cada corrida. Nunca leen `.env` ni se conectan a Supabase: si la dirección de la base no es `localhost` o su nombre no termina en `_test`, se detienen antes de tocar nada.

```bash
createdb -h localhost -U postgres andeliza_test   # una sola vez, con PostgreSQL 15 o superior en el puerto 5432
cp .env.test.example .env.test                    # una sola vez; ajusta la contraseña de tu PostgreSQL
npx playwright install chromium                   # una sola vez, el navegador de la prueba E2E

npm test                   # unitarias + integración (Jest y Supertest)
npm run test:integration   # solo integración
npm run test:e2e           # extremo a extremo (Playwright)
```

En GitHub, el workflow [`.github/workflows/ci.yml`](.github/workflows/ci.yml) corre lo mismo en cada `push` y Pull Request, con Node 20 y 24 y un PostgreSQL 15 desechable. La estrategia completa, qué cubre cada prueba y por qué nunca se usa producción está en [docs/pruebas.md](docs/pruebas.md).

## Estructura del repositorio

```text
andeliza-erp/
├── README.md                  Este archivo
├── docs/
│   ├── manual.md              Manual de usuario por rol y preguntas frecuentes
│   ├── recorrido-guiado.md    Guion de la demostración para la sustentación
│   ├── vision.md              Visión, Lean Canvas, hipótesis y alcance
│   ├── mapa-historias.md      Mapa de historias y cortes
│   ├── plan.md                Plan de 10 semanas y metodología
│   ├── arquitectura.md        Contexto, contenedores, capas y carpetas
│   ├── decisiones/            Decisiones de arquitectura (ADR)
│   ├── modelo-datos.md        ERD y diccionario de datos
│   ├── permisos.md            Roles, permisos y qué pide cada ruta
│   ├── referencia-tecnica.md  Pantallas, endpoints y reglas de negocio
│   ├── pruebas-usuarios.md    Pruebas con usuarias reales
│   ├── pruebas.md             Estrategia de pruebas automatizadas
│   ├── seguridad.md           Revisión OWASP, 5 flujos completos y auditoría
│   ├── operacion.md           Publicar, verificar, vigilar y resolver incidentes en producción
│   ├── resumen.md             El proyecto en una página
│   ├── db-export.json         Esquema de la base en JSON: 27 tablas, sin datos (db/exportar-esquema-universidad.sql)
│   ├── evidencias/            Capturas y documentos de respaldo
│   └── bitacora/              Una bitácora por semana
├── db/
│   ├── migrations/            01 a 11: de la Fase 1 a la semana 9 (la 05 es la Fase 7)
│   ├── migrar.js              Herramienta de migraciones: npm run migrar (Fase A, ADR 006)
│   ├── funciones/             Funciones por módulo, repetibles (antes, functions.sql)
│   ├── seguridad.sql          Cierra la Data API de Supabase (repetible, siempre al final)
│   ├── exportar-esquema-universidad.sql   Genera docs/db-export.json en el formato de la entrega
│   ├── exportar-esquema.js    Exporta la estructura completa (llaves, índices, funciones) a JSON
│   ├── seed.sql               Datos de prueba (desarrollo)
│   ├── seed-produccion.sql    Datos mínimos de una instancia nueva (producción)
│   └── README.md              Orden de ejecución
├── tests/
│   ├── unit/                  Funciones puras (totales, validación, errores, guardas, CSV, Service Worker…)
│   ├── integration/           Rutas HTTP y funciones de la base, contra andeliza_test
│   ├── e2e/                   Flujo de venta, accesibilidad y Service Worker en un navegador real (Playwright)
│   ├── fixtures/              Datos inventados de la base de pruebas
│   └── soporte/               Guardas, reconstrucción de la base y sesión HTTP
├── .github/workflows/ci.yml   Pruebas en cada push y Pull Request
├── .github/workflows/cron-salud.yml   Salud de producción cada 5 minutos (docs/operacion.md, sección 12)
├── jest.config.js  playwright.config.js  .env.test.example
├── github-issues/
│   └── issues_mvp.md          Historias con criterios de aceptación
├── api/index.js               Entrada serverless de Vercel
├── app.js                     Aplicación Express
├── client.config.js           Catálogo maestro: todas las opciones que existen
├── controllers/  models/  routes/  services/  middlewares/  utils/
├── views/                     Plantillas EJS (una carpeta por módulo, incluidas estadisticas/ y perfil/)
├── public/                    CSS, JavaScript, íconos, sw.js, manifest.json, robots.txt y presentacion.html
└── vercel.json
```

Pantallas principales: `/` (panel de inicio), `/pos`, `/facturas`, `/inventario`, `/finanzas`, **`/estadisticas`**, `/configuracion` y, para cualquier persona con sesión, **`/perfil`** y **`/perfil/actividad`**.

## Documentación

- [Presentación del proyecto](https://andeliza-erp.vercel.app/presentacion.html)
- [Manual de usuario](docs/manual.md)
- [Recorrido guiado para la sustentación](docs/recorrido-guiado.md)
- [El proyecto en una página](docs/resumen.md)
- [Visión del proyecto](docs/vision.md)
- [Mapa de historias](docs/mapa-historias.md)
- [Plan de trabajo y metodología](docs/plan.md)
- [Arquitectura](docs/arquitectura.md) y [decisiones de arquitectura (ADR)](docs/decisiones/)
- [Modelo de datos](docs/modelo-datos.md)
- [Permisos y roles](docs/permisos.md)
- [Referencia técnica](docs/referencia-tecnica.md)
- [Pruebas con usuarios](docs/pruebas-usuarios.md)
- [Estrategia de pruebas automatizadas](docs/pruebas.md)
- [Seguridad: revisión OWASP y los 5 flujos completos](docs/seguridad.md)
- [Operación en producción](docs/operacion.md)
- [Esquema de la base en JSON](docs/db-export.json) y [orden de instalación de la base](db/README.md)
- [Evidencias](docs/evidencias/): capturas, resultados de pruebas y respaldos de cada semana
- [Historias para GitHub Issues](github-issues/issues_mvp.md)
- [Bitácoras semanales](docs/bitacora/), de la [semana 1](docs/bitacora/semana-1.md) a la [semana 10](docs/bitacora/semana-10.md); después de la versión 1.0, una por sesión de trabajo, empezando por la [Fase A (cimientos)](docs/bitacora/2026-12-29-fase-a-cimientos.md)
- [Análisis de brechas y plan hacia un ERP profesional](docs/erp-analisis.md) (post-1.0) y las [decisiones de arquitectura](docs/decisiones/README.md), del ADR 001 al 009

## Seguridad y límites conocidos

Andeliza ERP está en desarrollo y hay decisiones tomadas a propósito para avanzar con foco. Conviene tenerlas presentes antes de usarlo con datos reales.

- **Seguridad revisada contra OWASP (semana 8).** Cabeceras de seguridad, validación estricta de imágenes, política de privacidad en `/privacidad` y auditoría comprobada; el detalle y la deuda están en [docs/seguridad.md](docs/seguridad.md).
- **Sin token CSRF por formulario.** La cookie de sesión es `HttpOnly` y `SameSite=Lax`, y las acciones de las pantallas son `fetch` con JSON. Un token por formulario está pendiente.
- **El bloqueo por intentos fallidos es por cuenta, no por IP.** Un atacante que pruebe muchos usuarios distintos no se frena con eso. Las contraseñas ya se guardan con bcrypt, las cuentas se bloquean 15 minutos tras 5 intentos fallidos y todo acceso denegado queda en la auditoría (detalle en [docs/permisos.md](docs/permisos.md)).
- **La Data API de Supabase se cierra con `db/seguridad.sql`** (semana 8): RLS en todas las tablas sin políticas, sin permisos para `anon` y `authenticated`. Solo el servidor habla con la base, con credenciales en variables de entorno, y la clave secreta nunca llega al navegador. Desde la Fase A lo aplica la herramienta de migraciones al final de cada corrida en la que algo cambió ([docs/seguridad.md](docs/seguridad.md)).
- **Tailwind se carga por CDN.** Es una decisión pragmática. Compilar el CSS para producción queda pendiente.
- **La aplicación instalable no vende sin internet** (semana 9). Sin conexión muestra una pantalla propia, y su caché guarda solo archivos públicos: nunca páginas con ventas, clientes ni cuentas ([docs/seguridad.md](docs/seguridad.md#semana-9-lo-nuevo-revisado-con-la-misma-lista)).
- **El tipo de cambio es de referencia.** Viene de un servicio público y no es la tasa oficial del Banco Central. Si el servicio falla, el panel sigue igual, sin la tarjeta.
- **La exportación CSV tiene un límite de peso** (4 MB, por el límite de respuesta de Vercel). Un historial muy grande se exporta por año fiscal.
- **Una instancia por cliente.** No hay tenencia compartida: cada negocio tiene su propia base y su propio despliegue, con el mismo código (decisión D-07).
- **Contraseña temporal del seed de producción.** El repositorio solo trae un marcador; la contraseña se pone en una copia local al instalar y el sistema obliga a cambiarla. Hay que hacerlo antes de dar a conocer la dirección de la instancia.
- **Facturación fiscal.** El sistema controla la numeración, el rango y la fecha límite del CAI e imprime los datos requeridos, pero no está certificado ni envía facturas al SAR. El formato debe validarse con un contador.
- **Anulación de facturas.** Es total (no hay devoluciones parciales) y no emite una nota de crédito: el número de una factura con CAI anulada queda usado y, si ya se entregó al cliente, el contador decide cómo regularizarla.
- **Pruebas automatizadas acotadas a los focos de riesgo.** Son 494: 243 unitarias, 233 de integración y 18 de extremo a extremo. Cubren:
  - el dinero, las reglas de anulación, los permisos y el flujo de gastos;
  - el cobro en el punto de venta de punta a punta, y que un cobro cortado por la red no se duplique al recargar la página ni al cambiar el método de pago, tampoco con dos cobros a la vez;
  - desde la semana 9, la accesibilidad y la caché del Service Worker en el navegador, la exportación CSV, el tipo de cambio, los avisos por Telegram y el monitoreo;
  - desde la semana 10, los cuatro caminos del asistente de cobro del punto de venta, el teclado y el celular.

  Las demás pantallas y el contenido de los PDF todavía se revisan a mano ([docs/pruebas.md](docs/pruebas.md)).
- **Pendientes de producto.** Devoluciones y notas de crédito, y crédito fiscal sobre las compras.

## Autor

Daniel Morales. Proyecto de graduación de la carrera de Ingeniería en Informática, CEUTEC Honduras.
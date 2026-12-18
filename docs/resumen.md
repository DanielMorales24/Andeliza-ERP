# Andeliza ERP en una página

**Qué es.** Un sistema de gestión web para pymes hondureñas: punto de venta, inventario, clientes y proveedores, facturación con CAI del SAR o con comprobante interno, contabilidad por partida doble y estadísticas. Se usa desde el navegador de una computadora, una tableta o un celular, y se puede instalar como aplicación. No hace falta comprar servidores ni instalar programas.

**Dónde está.** Dos negocios lo usan en producción, cada uno en su propia instancia: **JCL Sport** (tienda deportiva, comprobante interno) y **Las Flores** (floristería, factura con CAI). Una tercera instancia es para desarrollo.

## Stack

| Capa | Tecnología |
|---|---|
| Servidor y vistas | Node.js con Express y EJS, como función serverless en **Vercel** |
| Interfaz | Alpine.js, Tailwind CSS y Chart.js |
| Datos | **PostgreSQL en Supabase** (las reglas críticas viven en funciones y triggers) e imágenes en Supabase Storage |
| Integraciones | Bot API de Telegram (avisos) y ExchangeRate-API (dólar de referencia) |
| Calidad | Jest, Supertest y Playwright; GitHub Actions en Node 20 y 24 |

## Módulos

- **Punto de venta:** carrito con variantes y kits, venta de contado o a crédito, método de pago, cotización en PDF. Un cobro cortado por la red no se duplica al reintentarlo.
- **Facturación:** con CAI (rango y fecha límite controlados) o comprobante interno. Una factura se anula, nunca se borra.
- **Inventario, clientes y proveedores:** fotos, alertas de stock bajo, búsqueda y filtros.
- **Finanzas:** cada venta, compra, gasto, cobro y pago genera su partida doble. Cuentas por cobrar y por pagar, libro diario y reportes en PDF.
- **Estadísticas:** indicadores, gráficos, insights redactados con datos reales, ranking de vendedores y exportación a CSV.
- **Configuración:** datos del negocio, CAI, catálogo, usuarios, roles con permisos por módulo y acción, y auditoría.
- **Semana 9:** aplicación instalable, accesibilidad, metadatos para compartir enlaces, avisos de compra por Telegram, alertas de cada venta a los administradores y alerta de base caída.

## Decisiones clave

| Decisión | Por qué |
|---|---|
| Vercel y Supabase ([ADR 001](decisiones/001-stack-vercel-supabase.md)) | HTTPS y despliegue con cada `git push`, sin servidores que mantener |
| Una instancia por cliente con el mismo código ([ADR 002](decisiones/002-una-instancia-por-cliente.md)) | Los datos de cada negocio quedan aislados por construcción, en su propia base |
| Las reglas críticas en la base | Stock, numeración fiscal y partida doble se cumplen en una transacción, venga de donde venga la petición |
| Anular con una contrapartida contable ([ADR 003](decisiones/003-anulacion-por-contrapartida.md)) | Nada se borra: el libro diario conserva la venta y su reversión |
| Avisos por Telegram, con el número de celular ([ADR 004](decisiones/004-notificaciones-telegram.md)) | Gratis e inmediato. El cliente comparte su propio número con un botón, y así nadie puede suscribirse con el de otro |
| Alertas de ventas solo para el rol admin, con un enlace de un solo uso ([ADR 005](decisiones/005-alertas-duenos-telegram.md)) | Las ventas de todo el negocio solo salen del sistema hacia el dueño. Un enlace con el id del usuario se habría podido adivinar |
| Una aplicación instalable que no guarda nada privado | En una computadora compartida, nadie ve ventas ni clientes de otra sesión |

## Seguridad y calidad

- **Seguridad:**
  - roles y permisos que el servidor exige en cada ruta;
  - contraseñas con bcrypt y bloqueo por intentos;
  - una auditoría que no se puede alterar;
  - la Data API de Supabase cerrada con RLS;
  - cabeceras de seguridad en todas las respuestas.

  Revisión OWASP en [`seguridad.md`](seguridad.md).
- **Pruebas:** 494 en total: 243 unitarias, 233 de integración y 18 de extremo a extremo.
  - Corren contra una base local que se arma desde cero, nunca contra producción.
  - Una prueba de mutaciones comprueba que detectan los errores que dicen cuidar.
  - El pipeline las corre en cada push. Ver [`pruebas.md`](pruebas.md).
- **Operación:** despliegue, verificación, respaldos con una restauración probada, monitoreo y problemas frecuentes, en [`operacion.md`](operacion.md).

## Para leer más

[README](../README.md) · [Arquitectura](arquitectura.md) · [Modelo de datos](modelo-datos.md) · [Referencia técnica](referencia-tecnica.md) · [Decisiones](decisiones/) · [Bitácoras](bitacora/)

# Andeliza ERP: análisis de brechas y plan hacia un ERP profesional

- **Fecha:** 29 de diciembre de 2026.
- **Qué es:** un análisis y un plan. No contiene código ni cambia el sistema.
- **Código auditado:** `main` en `e8cab6f` (27 tablas, migraciones 01 a 11, `db/functions.sql` de 1 639 líneas, controladores, modelos y rutas).
- **Referencias:** documentación oficial de SAP Business One 10.0 (SP 2611), Oracle NetSuite (Service Descriptions v121526, vigente desde el 15-dic-2026), Microsoft Dynamics 365 Business Central (Licensing Guide de diciembre de 2026), Odoo 19.0 (contrastado con 18.0 y 20.0) y ERPNext v16. Para Honduras se distingue la fuente **oficial** de la **secundaria**.
- **Actualizado el 29-dic-2026 al cerrar la Fase A** ([bitácora](bitacora/2026-12-29-fase-a-cimientos.md)): la herramienta de migraciones, las funciones por módulo, los parámetros con historial y la fecha de Honduras en el CAI ya existen. Lo que cambió del plan está marcado «Fase A».
- **Material de respaldo:** el [resumen de la investigación](evidencias/erp-analisis/resumen-investigacion.md) (fabricantes, versiones, regla de las fuentes y la matriz de la normativa hondureña). Las notas completas por fabricante y el informe con las 377 URL son locales y no van al repositorio ([operación, sección 13](operacion.md#13-archivos-locales-que-no-van-al-repositorio)).

**Convenciones**

- **Estado en Andeliza:** *Sí* (ya existe), *Parcial* (existe, falta lo que se indica) o *No*.
- **Esfuerzo:** para una persona, con pruebas y migración en las tres bases.
  - S: hasta 1 semana.
  - M: 2–3 semanas.
  - L: 4–6 semanas.
  - XL: más de 6 semanas.
  - Para calibrar: la semana 6 (migración 09, método de pago, anulación de facturas y sus pruebas) fue un S/M.
- **Inferencia:** conclusión propia que la fuente no afirma de forma textual.

---

## 1. Resumen ejecutivo

### Un hallazgo que no espera al plan

**La factura con CAI no cumple el formato del Acuerdo 481-2017.** Afecta a Las Flores, que factura con CAI en producción.

- **Numeración.** El art. 10, num. 7, exige un número de **16 dígitos `NNN-NNN-NN-NNNNNNNN`**: establecimiento, punto de emisión, tipo de documento y correlativo. Andeliza:
  - genera `CAI-00000001` ([db/funciones/10_facturacion.sql](../db/funciones/10_facturacion.sql));
  - imprime «No. 00000001» y un rango autorizado de 8 dígitos ([services/pdfService.js:217-224](../services/pdfService.js#L217-L224)).
- **Desglose.** El art. 11 exige discriminar exentos, exonerados, alícuota cero e impuestos por tarifa, y el total en letras. Andeliza aplica una sola tasa a toda la venta ([utils/totales.js:16](../utils/totales.js#L16)).
- **Vencimiento: corregido en la Fase A.** La validación del CAI usaba `CURRENT_DATE`, que depende de la zona de la sesión; ahora usa `hoy_negocio()`, como el resto del sistema.
- **Fuente:** [Acuerdo 481-2017, La Gaceta 34,413](https://www.rsm.global/honduras/sites/default/files/media/acuerdo-481-2017-facturacion.pdf), texto oficial alojado por RSM.
- **Pendiente previo:** el [plan](plan.md) ya tenía pendiente «la revisión del formato de factura con un contador». Conviene hacerla antes de cambiar el formato (fase B1).

*La versión del 29-dic-2026 de este análisis incluía un segundo hallazgo, una instancia de producción sin conexión. El autor aclaró que era una base pausada que ya conocía y que ya reactivó; se retiró.*

### Dónde está Andeliza

**Lo que ya existe y no hay que rehacer.** Es la parte más difícil del núcleo contable:

- partida doble con candados en la base: cuadre verificado por un trigger diferido y partidas inmutables;
- anulación por contrapartida ([ADR 003](decisiones/003-anulacion-por-contrapartida.md));
- punto de venta idempotente;
- cuentas por cobrar y por pagar con abonos parciales;
- roles con permisos granulares y auditoría de solo agregar;
- seguridad por filas en todas las tablas.

**Lo que falta frente a los cinco ERP de referencia:** las piezas que convierten el *registro* en *control*.

- impuestos por línea y crédito fiscal;
- kardex;
- compras con recepción;
- bloqueo y cierre de períodos;
- cierre de caja;
- plan de cuentas jerárquico.

**Lo fiscal, donde Andeliza puede superarlos a todos.** Ninguno de los cinco trae Honduras completo:

- SAP Business One no tiene localización hondureña.
- NetSuite solo actualiza tasas.
- Business Central depende de partners sobre la versión internacional W1.
- El `l10n_hn` de Odoo tiene 34 cuentas y solo ISV 15 %.
- ERPNext siembra un «VAT» de 15 %.

### Las cinco acciones de mayor impacto, en orden

| # | Acción | Por qué primero | Esfuerzo |
|---|---|---|---|
| 0 | **Prerrequisito (hecho en la Fase A):** herramienta de migraciones con registro, funciones por módulo, parámetros con historial y la fecha de Honduras en el CAI | Sin esto, cada módulo nuevo multiplica el riesgo de bases desfasadas ([ADR 002](decisiones/002-una-instancia-por-cliente.md), [ADR 006](decisiones/006-herramienta-de-migraciones.md)) | S/M |
| 1 | **Factura SAR conforme e impuestos por línea:** numeración de 16 dígitos, desglose por tasa (15 %, 18 %, exento, exonerado y alícuota cero) y total en letras | Obligación legal, con un cliente en producción. Es la base de la facturación electrónica del Acuerdo 739-2026, vigente desde el 6-ene-2027; el calendario para facturas está pendiente | M |
| 2 | **Crédito fiscal del ISV y reporte mensual de ISV:** compras y gastos con ISV separado y con número de documento del proveedor; anulación de compras | Hoy el ISV pagado en compras se suma al costo del inventario ([db/funciones/50_compras.sql:104](../db/funciones/50_compras.sql#L104)). Las compras tampoco se pueden anular | S/M |
| 3 | **Contabilidad que arranca sola y se cierra:** plan jerárquico para NIIF PYMES sembrado al instalar, sin el botón «Iniciar contabilidad», períodos con bloqueo, cierre anual, varias cuentas bancarias y cierre de caja diario | Quita el modo dual con contabilidad iniciada o sin iniciar. Da estados financieros presentables y control del efectivo | M+M |
| 4 | **Kardex de inventario:** cada cambio de stock es un movimiento con motivo, costo y asiento. Se acaba la edición directa del stock | Hoy el stock se edita desde la ficha del producto, sin registro ni asiento ([controllers/inventario.js:169](../controllers/inventario.js#L169)) | M |
| 5 | **Compras y devoluciones de punta a punta:** orden de compra, recepción, factura del proveedor y pago, con cuenta puente; notas de crédito a clientes y devoluciones a proveedores | Es el patrón común de los cinco ERP. Permite devoluciones parciales sin anular la venta entera | L |

En total, las fases A a E suman unas **23 semanas** de una persona. El orden y las dependencias están en la [sección 6](#6-roadmap-por-fases).

---

## 2. Matriz de brechas

### 2.1 La vara: qué hacen los cinco ERP de referencia

**Módulos.** Los cinco cubren el mismo núcleo: contabilidad general, ventas con cuentas por cobrar, compras con cuentas por pagar, inventario y bancos. Difieren en dónde ubican la nómina, los activos fijos y el punto de venta.

| Área | SAP B1 10.0 | NetSuite | Business Central | Odoo 19 | ERPNext v16 |
|---|---|---|---|---|---|
| Contabilidad | Financials | Core Suite (GL) | Finanzas (Essentials) | Accounting solo en Enterprise; Community tiene Invoicing | Accounts |
| Ventas y CxC | Sales – A/R | Core Suite | Ventas | Sales | Selling |
| Compras y CxP | Purchasing – A/P | Core Suite; Procurement opcional | Compras | Purchase | Buying |
| Inventario | Inventory (lotes, series, ubicaciones, conteo) | Core Suite; Inventory Management opcional | Inventario y almacén (Essentials) | Inventory | Stock |
| Punto de venta | No es un módulo: documento «A/R Invoice + Payment» | Solo un conector | No nativo (inferencia) | Point of Sale | POS dentro de Accounts |
| CRM | Opportunities | Core Suite | Relationship Management | CRM | CRM |
| Activos fijos | Fixed Assets | Módulo pagado | Essentials | Enterprise (inferencia) | Assets |
| Nómina | No en la ayuda general (inferencia) | Solo EE. UU. | Importación al mayor | Enterprise | App aparte (Frappe HR) |
| Honduras | Sin localización | Solo tasas | Partner sobre W1 | `l10n_hn` mínimo | «Honduras Tax» VAT 15 % |

Fuentes: [SAP Main Menu: Modules Tab](https://help.sap.com/docs/SAP_BUSINESS_ONE/68a2e87fb29941b5bf959a184d9c6727/4510027ecf465d7ae10000000a11466f.html?version=10.0), [NetSuite SD-GBU v121526](https://www.oracle.com/a/ocom/docs/netsuite-cloud-services-sd.pdf), [Business functionality supported by Business Central](https://learn.microsoft.com/en-us/dynamics365/business-central/across-business-functionality), [Dynamics 365 Licensing Guide](https://cdn-dynmedia-1.microsoft.com/is/content/microsoftcorp/microsoft/bade/documents/products-and-services/en-us/bizapps/Dynamics365LicensingGuide.pdf), [Odoo Editions](https://www.odoo.com/page/editions), [ERPNext modules.txt v16](https://github.com/frappe/erpnext/blob/version-16/erpnext/modules.txt), [README de Frappe HR](https://github.com/frappe/hrms/blob/version-16/README.md).

**Datos maestros comunes:**

- un tercero (cliente o proveedor) amarrado a una **cuenta de control** con auxiliar;
- artículos con grupo o categoría que deciden la contabilidad;
- plan de cuentas con cuentas de grupo (sin movimientos) y de detalle;
- almacenes;
- empleados;
- activos;
- proyectos o centros de costo.

Fuentes:

- [SAP Business Partner Master Data](https://help.sap.com/docs/SAP_BUSINESS_ONE/68a2e87fb29941b5bf959a184d9c6727/4070cd76b9ad4839b66aca0e450780d3.html?version=10.0);
- [SAP Chart of Accounts](https://help.sap.com/docs/SAP_BUSINESS_ONE/68a2e87fb29941b5bf959a184d9c6727/4510c6960b9941dfe10000000a1553f6.html?version=10.0);
- [ERPNext Chart of Accounts](https://docs.frappe.io/erpnext/chart-of-accounts);
- [NetSuite: Understanding Leads, Prospects, and Customers](https://docs.oracle.com/en/cloud/saas/netsuite/ns-online-help/section_N394436.html).

**Procesos de punta a punta: la regla común es que los compromisos no contabilizan.** Cotización, pedido, requisición y orden de compra no generan asiento. La recepción, la entrega, la factura y el pago sí lo generan.

- NetSuite: «A purchase order has no accounting impact until the ordered items are received» ([Accounting for Received Purchase Orders](https://docs.oracle.com/en/cloud/saas/netsuite/ns-online-help/section_N2408991.html)).
- ERPNext: «A Sales Order records the commercial commitment but does not post revenue» ([Accounting Entries](https://docs.frappe.io/erpnext/accounting-entries)).

**Integraciones no negociables (asientos automáticos):**

| Documento | Patrón común | Variantes válidas |
|---|---|---|
| Recepción de compra | Dr Inventario / Cr **cuenta puente «recibido no facturado»** | SAP Allocation Account; NetSuite Accrued Purchases; ERPNext Stock Received But Not Billed; Odoo 18 Stock Interim; Business Central solo si se activa el costo esperado. Odoo 19 ya no contabiliza la recepción |
| Factura de proveedor | Dr cuenta puente + impuesto / Cr Proveedores | Compra directa con actualización de stock (ERPNext «Update Stock») sin duplicar la entrada |
| Entrega o venta | Dr Costo de ventas / Cr Inventario, al costo de valuación | Al entregar: SAP, NetSuite y ERPNext. Al facturar: Odoo 19 |
| Factura de cliente | Dr CxC / Cr Ingresos + impuesto | — |
| POS | Venta y cobro juntos | Odoo: un asiento resumido por sesión al cerrar caja. ERPNext: factura por venta o consolidada al cierre |
| Depreciación | Dr Gasto / Cr Depreciación acumulada, por lote periódico | Business Central y Odoo la dejan en borrador para revisarla |
| Nómina | Devengo contra pasivos laborales; pago contra banco | Solo ERPNext (Frappe HR) y Odoo Enterprise la calculan |

Fuentes:

- [SAP G/L Account Determination: Inventory Tab](https://help.sap.com/docs/SAP_BUSINESS_ONE/68a2e87fb29941b5bf959a184d9c6727/4506b8ab7d720487e10000000a155369.html?version=10.0);
- [SAP A/P Invoice Based on a Goods Receipt PO](https://help.sap.com/docs/SAP_BUSINESS_ONE/87e1767ca7584b8f8d60775347637b07/9c65d06b0bf342fbb0dac94ec31f287e.html?version=10.0);
- [NetSuite Vendor/Purchase Transaction GL Impact](https://docs.oracle.com/en/cloud/saas/netsuite/ns-online-help/section_N1461991.html);
- [NetSuite Sales Transaction GL Impact](https://docs.oracle.com/en/cloud/saas/netsuite/ns-online-help/section_N1459773.html);
- [Business Central Set Up Posting Groups](https://learn.microsoft.com/en-us/dynamics365/business-central/finance-posting-groups);
- [Business Central Expected cost posting](https://learn.microsoft.com/en-us/dynamics365/business-central/design-details-expected-cost-posting);
- [Odoo Valuation cheat sheet (19.0)](https://www.odoo.com/documentation/19.0/applications/inventory_and_mrp/inventory/inventory_valuation/cheat_sheet.html);
- [Odoo pos_session.py (19.0)](https://github.com/odoo/odoo/blob/19.0/addons/point_of_sale/models/pos_session.py);
- [ERPNext Perpetual Inventory](https://docs.frappe.io/erpnext/perpetual-inventory);
- [ERPNext Asset Depreciation](https://docs.frappe.io/erpnext/asset-depreciation);
- [Frappe HR Payroll Entry](https://docs.frappe.io/hr/payroll-entry).

**Cierre de períodos.** Es donde más divergen:

- **SAP** bloquea por estado del período. Bloquear exige una autorización y el cambio queda registrado ([Locking Posting Periods](https://help.sap.com/docs/SAP_BUSINESS_ONE/68a2e87fb29941b5bf959a184d9c6727/4506daa5d8696c30e10000000a114a6b.html?version=10.0)).
- **NetSuite** distingue bloquear de cerrar ([Year-End Closing](https://docs.oracle.com/en/cloud/saas/netsuite/ns-online-help/section_N1457773.html)).
- **Business Central** controla por rangos de fecha y advierte: «Closing a fiscal year doesn't prevent further posting to it» ([Close Years and Periods](https://learn.microsoft.com/en-us/dynamics365/business-central/year-close-years-periods)).
- **Odoo** usa fechas de bloqueo y un *hard lock* irreversible ([company.py 19.0](https://github.com/odoo/odoo/blob/19.0/addons/account/models/company.py)).
- **ERPNext** separa el comprobante de cierre del período contable que bloquea ([Accounting Period](https://docs.frappe.io/erpnext/accounting-period)). En la v16 rechaza el cierre si el inventario del mayor no cuadra con las existencias ([Period Closing Voucher](https://docs.frappe.io/erpnext/period-closing-voucher)).

**Inicialización contable.** Todos piden país, plan, ejercicio y moneda. Varios congelan esos parámetros con el primer asiento:

- **SAP** crea el plan desde una plantilla por localización; la opción por defecto, «User-Defined», lo deja vacío ([Create New Company Window](https://help.sap.com/docs/SAP_BUSINESS_ONE/68a2e87fb29941b5bf959a184d9c6727/4506b9707d720487e10000000a155369.html?version=10.0)). Advierte que varios ajustes son irreversibles ([Basic Initialization Tab](https://help.sap.com/docs/SAP_BUSINESS_ONE/68a2e87fb29941b5bf959a184d9c6727/4507edb6ae742461e10000000a1553f7.html?version=10.0)).
- **NetSuite** crea una cuenta de sistema por cada función activada, y no se pueden borrar ([Feature-Specific, System-Generated Accounts](https://docs.oracle.com/en/cloud/saas/netsuite/ns-online-help/bridgehead_4078513386.html)).
- **Business Central** ofrece «Production – Setup Data Only», con plan de cuentas y grupos contables ([Create new companies](https://learn.microsoft.com/en-us/dynamics365/business-central/about-new-company)).
- **Odoo** instala el paquete fiscal según el país. Recomienda cargar los saldos iniciales con cuentas de compensación ([Get started 19.0](https://www.odoo.com/documentation/19.0/applications/finance/accounting/get_started.html); [Fiscal localizations 19.0](https://www.odoo.com/documentation/19.0/applications/finance/fiscal_localizations.html)).
- **ERPNext** siembra el año fiscal, el plan, las cuentas por defecto validadas por tipo y los almacenes ([company.py v16](https://github.com/frappe/erpnext/blob/version-16/erpnext/setup/doctype/company/company.py)). Permite importar un plan propio solo si no hay transacciones ([Chart of Accounts Importer](https://docs.frappe.io/erpnext/chart-of-accounts-importer)).

**Honduras.** Lo exige la normativa y ningún ERP lo trae:

- **Marco contable [oficial].**
  - JUNTEC adoptó NIIF y NIIF para las PYMES (Res. JTNCA 001/2010). La pyme privada puede optar entre las dos (Res. 074-12/2019).
  - JUNTEC publica un modelo de estados financieros, pero **no un catálogo de cuentas**.
  - Fuentes: [perfil IFRS de Honduras](https://www.ifrs.org/content/dam/ifrs/publications/jurisdictions/pdf-profiles/honduras-ifrs-profile.pdf), [JUNTEC Res. 074-12/2019](https://juntec.org.hn/wp-content/uploads/2021/09/Resolucion-JTNCA-074-12-2019.pdf), [Modelo EF NIIF PYME de JUNTEC](https://juntec.org.hn/wp-content/uploads/2024/12/Modelo-EF-NIIF-PYME-Oficial-JUNTEC.pdf).
- **Facturación [oficial].** El Acuerdo 481-2017 exige:
  - CAI, rango y fecha límite, 16 dígitos y desglose;
  - notas de crédito (tipo 07) y de débito (tipo 08);
  - en el art. 53, que el sistema computarizado esté integrado a la contabilidad o al inventario, con controles de auditoría, persistencia del historial y exportación a texto.
  - Fuente: [Acuerdo 481-2017](https://www.rsm.global/honduras/sites/default/files/media/acuerdo-481-2017-facturacion.pdf).
- **Facturación electrónica [secundaria].**
  - El Acuerdo 739-2026 rige desde el 6-ene-2027, con CAEE y firma electrónica avanzada.
  - Todavía no es obligatoria para las facturas. El texto oficial no se encontró.
  - Fuente: [Consortium Legal](https://consortiumlegal.com/2026/12/14/facturacion-electronica-honduras-acuerdo-739-2026/).
- **ISV e ISR [secundaria].** ISV 15 % general y 18 % especial; ISR 25 % más la Aportación Solidaria; año fiscal calendario. Fuentes: [PwC](https://taxsummaries.pwc.com/honduras/corporate/other-taxes) y [Deloitte](https://www.deloitte.com/content/dam/assets-shared/docs/services/tax/2026/dttl-tax-hondurashighlights-2026.pdf).
- **Depreciación fiscal [oficial].**
  - Línea recta desde la adquisición, sin terrenos y sin acumular lo no deducido (art. 48 del Reglamento de la Ley del ISR).
  - **La tabla oficial de porcentajes no se encontró.**
  - Fuente: [Reglamento LISR](https://honduras.eregulations.org/media/HondurasRreglamentoLISR.pdf).
- **Planilla.**
  - Los parámetros cambian cada año por instrumentos distintos: el [Decreto 48-2024](https://www.tsc.gob.hn/web/leyes/Decreto-48-2024.pdf) para el IVM, el [Acuerdo SETRASS-233-2026](https://tsc.gob.hn/web/leyes/Acuerdo-SETRASS-233-2026.pdf) para el salario mínimo y el [Acuerdo SAR-01-2026](https://www.tsc.gob.hn/web/leyes/Acuerdo-SAR-01-2026.pdf) para la tabla de ISR.
  - El techo del IHSS de 2026 no se encontró en fuente oficial.

### 2.2 La matriz

| # | Módulo | Andeliza | Qué falta exactamente (archivo y función) | Impacto | Esfuerzo | Depende de |
|---|---|---|---|---|---|---|
| 1 | Ventas y POS | **Parcial** | Notas de crédito y devoluciones parciales: hoy solo existe la anulación total en `anular_venta` ([db/funciones/20_ventas.sql:220](../db/funciones/20_ventas.sql#L220)). Descuentos (no hay en `crear_venta` ni en `public/js/pos.js`). Cotizaciones guardadas: hoy solo hay PDF ([models/ventas.js:110](../models/ventas.js#L110)). Sesión de caja | Alto | M | 3, 6 |
| 2 | Facturación SAR | **Parcial** | Formato de 16 dígitos en `obtener_siguiente_numero_fiscal` ([db/funciones/10_facturacion.sql:25-60](../db/funciones/10_facturacion.sql#L25-L60)). Establecimiento y punto de emisión. Tipos de documento 07 y 08. Desglose y total en letras en el PDF ([services/pdfService.js](../services/pdfService.js)). `CURRENT_DATE` en lugar de `hoy_negocio()` | **Alto (legal)** | S/M | 0 |
| 3 | Impuestos | **Parcial** | Hay una sola tasa por venta (`configuracion_negocio.tasa_impuesto` o `configuracion_fiscal.tasa_impuesto`; [utils/totales.js:16](../utils/totales.js#L16)). No hay impuesto por producto ni 18 %, exento o exonerado. No hay crédito fiscal: `registrar_compra` carga el total al inventario ([db/funciones/50_compras.sql:104](../db/funciones/50_compras.sql#L104)) y `registrar_gasto`, el total al gasto. No hay reporte de ISV. La opción `impuestoIncluidoEnPrecio` que lee [models/ventas.js:149](../models/ventas.js#L149) no está definida en `client.config.js`, así que hoy los precios siempre se tratan sin ISV | **Alto (legal)** | M | 2 |
| 4 | Inventario | **Parcial** | Variantes, kits, unidades, stock mínimo y costo promedio en compras: ya existen. Falta el kardex: el stock es una columna que cambian `crear_venta`, `anular_venta`, `registrar_compra` y la ficha del producto ([models/productos.js:157](../models/productos.js#L157)). No hay ajustes con motivo ni conteo físico; solo `conciliar_inventario`, que es global ([db/funciones/30_contabilidad.sql:325](../db/funciones/30_contabilidad.sql#L325)). Tampoco hay lotes, series ni vencimientos | Alto | M | 0 |
| 5 | Compras y proveedores | **Parcial** | El maestro de proveedores ya existe. `registrar_compra` recibe, factura y opcionalmente paga en un solo paso ([db/funciones/50_compras.sql:18](../db/funciones/50_compras.sql#L18)). Faltan la orden de compra, la recepción separada, el número de factura y el CAI del proveedor, el ISV, la anulación (no existe `anular_compra`; [routes/finanzas.js:43](../routes/finanzas.js#L43) solo tiene `POST`) y la devolución al proveedor | Alto | L | 3, 4 |
| 6 | Contabilidad | **Parcial (núcleo sólido)** | Ya existen: libro diario, balanza, estado de resultados, balance general y flujo de caja. Faltan: <br>• Jerarquía en `plan_cuentas` ([migración 04:49-58](../db/migrations/04_migracion_fase4.sql#L49-L58)), que tiene 23 cuentas planas. <br>• Períodos y bloqueo: `crear_partida` solo valida el inicio y las fechas futuras ([db/funciones/30_contabilidad.sql:75-86](../db/funciones/30_contabilidad.sql#L75-L86)). <br>• Cierre anual: el «resultado» se calcula sumando toda la historia ([models/contabilidad.js:223](../models/contabilidad.js#L223)). <br>• Inicio manual ([routes/finanzas.js:21](../routes/finanzas.js#L21)). <br>• Dimensiones como centros de costo o sucursal | Alto | M | 0 |
| 7 | Cuentas por cobrar y por pagar | **Sí, con faltantes menores** | Ya existen: `v_cxc`, `v_cxp`, abonos y pagos parciales anulables y antigüedad de saldos en PDF. Faltan: límite de crédito por cliente (`clientes` no lo tiene), estado de cuenta por cliente, anticipos de clientes y aplicar notas de crédito al saldo | Medio | S | 1 |
| 8 | Caja y bancos | **Parcial** | Ya existen Caja y Bancos con saldo inicial y la asignación de cuenta por método de pago. Faltan: <br>• Más de una cuenta bancaria: `cuenta_efectivo` solo acepta `'caja'` o `'bancos'` ([db/funciones/30_contabilidad.sql:36-46](../db/funciones/30_contabilidad.sql#L36-L46)). <br>• Transferencias entre Caja y Bancos (hoy solo por asiento manual). <br>• Apertura y cierre de caja con arqueo. <br>• Conciliación bancaria | Alto | M | 6 |
| 9 | CRM | **Parcial (mínimo)** | Ya existen el maestro de clientes y los avisos de compra por Telegram. Faltan prospectos, oportunidades, actividades, cotizaciones guardadas, vendedor asignado y origen del cliente | Medio | M | 1, 3 |
| 10 | RR. HH. y nómina | **No** | `usuarios` son las cuentas del sistema, no los empleados. El [documento de visión](vision.md) deja «Planillas y nómina» fuera del alcance definitivo | Medio | S/M (planilla contable); XL (cálculo legal) | 6 |
| 11 | Activos fijos | **No** | No hay tabla. Un equipo solo se puede registrar como gasto (`registrar_gasto`) o con un asiento manual | Medio | M | 3, 6 |
| 12 | Reportes y BI | **Parcial** | Ya existen: estadísticas (KPI, serie, productos, categorías, vendedores y día de la semana; [migración 06](../db/migrations/06_migracion_fase6.sql)), exportación CSV, cuatro reportes PDF, balanza y libro con filtros. Faltan: libro mayor formal por cuenta, reporte de ISV por tasa (ventas y compras), kardex valorizado, comparativos entre períodos y exportación a texto del art. 53 | Medio | M | 3, 4 |
| 13 | Varios almacenes y sucursales | **No** | El stock vive en `productos.stock` y `variantes_producto.stock`, sin ubicación. **Exige rediseñar la base** (ver 4.5). La visión lo declara fuera del alcance definitivo | Medio (alto para quien tiene bodega) | L | 4, 2, 8 |
| 14 | Proyectos | **No** | — | Bajo | — | — |
| 15 | Servicio (órdenes de servicio y garantías) | **No** | — | Bajo | — | — |
| 16 | Manufactura ligera | **Parcial** | Ya existen kits que descuentan componentes al vender ([db/funciones/20_ventas.sql:127-160](../db/funciones/20_ventas.sql#L127-L160)). Falta el ensamble previo con stock propio del producto terminado | Bajo/Medio | S/M | 4 |
| 17 | Configuración, seguridad y auditoría | **Sí** | Roles, permisos, auditoría inmutable, bcrypt, seguridad por filas y una prueba que exige seguridad por filas en **todas** las tablas ([tests/integration/api-supabase.test.js:40](../tests/integration/api-supabase.test.js#L40)). Faltan el token CSRF ([arquitectura](arquitectura.md)) y las aprobaciones por monto | Medio | S | — |
| 18 | Plataforma (instalación y migraciones) | **Sí desde la Fase A** | Antes: 13 archivos SQL ejecutados a mano en cada base, y `functions.sql` iniciaba la contabilidad como efecto lateral (líneas 1155-1161 en `semana-10`). Ahora: `npm run migrar` con registro ([ADR 006](decisiones/006-herramienta-de-migraciones.md)) y las funciones en `db/funciones/`, sin ese bloque. Queda la deuda del despliegue manual | **Alto (habilitante)** | S | — |
| 19 | Facturación electrónica | **No** | La visión la deja fuera del alcance, pero el Acuerdo 739-2026 la vuelve ley desde 2027 | Alto a mediano plazo | L (cuando haya especificación) | 2, 3 |
| 20 | Varias monedas, presupuestos y consolidación | **No** | Hay una sola moneda (el tipo de cambio es solo de referencia) | Bajo | — | — |

### 2.3 Detalle: dónde falta y qué dato nuevo hace falta

Esta sección nombra las tablas y columnas. El diseño completo está en la sección 4.

1. **Ventas y POS.**
   - Tablas nuevas: `notas_credito` y `detalle_nota_credito`, `cotizaciones` y `detalle_cotizacion`.
   - Columnas nuevas: `detalle_venta.descuento`, `ventas.sesion_caja_id` y `ventas.punto_emision_id`.
2. **Facturación SAR.**
   - Tablas nuevas: `establecimientos` y `puntos_emision`.
   - Columnas nuevas en `configuracion_fiscal`: `punto_emision_id` y `tipo_documento CHAR(2)`. En `ventas`: `configuracion_fiscal_id`, para dejar de deducir el CAI del número ([utils/documentos.js:2-5](../utils/documentos.js#L2-L5)).
3. **Impuestos.**
   - Tablas nuevas: `impuestos` y `venta_impuestos`.
   - Columnas nuevas: `productos.impuesto_id`; en `detalle_venta`, `impuesto_id`, `tasa`, `base` e `impuesto`; en `compras` y `gastos`, `subtotal`, `impuesto`, `numero_documento_proveedor` y `cai_proveedor`.
   - Cuentas nuevas: ISV crédito fiscal y ISV por pagar 18 %.
4. **Inventario.** Tablas nuevas: `almacenes`, `movimientos_inventario`, `existencias`, `ajustes_inventario` y su detalle, `conteos_inventario` y su detalle.
5. **Compras.**
   - Tablas nuevas: `ordenes_compra` y `recepciones`, cada una con su detalle, y `devoluciones_proveedor`.
   - En `compras`: anulación (`anulada`, `anulada_en`, `motivo_anulacion`).
   - Cuenta nueva: Mercadería recibida no facturada.
6. **Contabilidad.**
   - Columnas nuevas en `plan_cuentas`: `padre_id`, `nivel`, `acepta_movimientos`, `naturaleza` y `clasificacion`.
   - Tablas nuevas: `cuentas_sistema` y `periodos_contables`.
   - Cuentas nuevas: utilidades acumuladas, resultado del ejercicio y saldos de apertura.
7. **CxC y CxP.** Columnas nuevas en `clientes`: `limite_credito` y `dias_credito`. Cuenta nueva: Anticipos de clientes.
8. **Caja y bancos.** Tablas nuevas: `cuentas_bancarias`, `cajas`, `sesiones_caja`, `conciliaciones_bancarias` y `conciliacion_lineas`.
9. **CRM.**
   - Columnas nuevas en `clientes`: `etapa`, `origen` y `vendedor_id`.
   - Tablas nuevas: `oportunidades` y `actividades`.
10. **Nómina.** Tablas nuevas: `empleados`, `planillas`, `planilla_lineas` y `parametros_laborales`.
11. **Activos fijos.** Tablas nuevas: `categorias_activo`, `activos_fijos` y `depreciaciones`.
12. **Reportes.** Sin tablas nuevas: funciones de solo lectura, siguiendo el patrón de la migración 06.
13. **Almacenes y sucursales.**
    - Tablas nuevas: `existencias` por almacén, `transferencias` y su detalle.
    - Columnas nuevas: `usuarios.almacen_id` y `cajas.establecimiento_id`.
14. **Plataforma (hecho en la Fase A).** Tabla nueva: `migraciones_aplicadas`, y `functions.sql` separado por módulo en `db/funciones/`.

---

## 3. Alcance del ERP objetivo

### 3.1 Criterio de priorización

Cada módulo se ubica en dos ejes:

- **Impacto en el dueño de la pyme:** cuánto le cambia la facturación, el stock, la caja, las compras o la contabilidad.
- **Complejidad legal en Honduras:** cuántas reglas externas cambian por año y cuánta responsabilidad le transfieren al software.

| | Complejidad legal baja o media | Complejidad legal alta |
|---|---|---|
| **Impacto alto** | **Núcleo, se hace ya:** kardex, compras, caja y bancos, períodos y cierre, plan de cuentas | **Núcleo, se hace con cuidado y validación:** factura SAR, impuestos por línea, crédito fiscal |
| **Impacto medio o bajo** | **Fase 2 según demanda:** CRM ligero, almacenes, ensamble, activos fijos | **Fuera o reducido:** cálculo legal de planilla (se reduce a «planilla contable»), facturación electrónica (se prepara y se construye cuando el SAR publique la especificación) |

### 3.2 Lo que debe tener (ERP mínimo viable)

1. **Ventas y POS con notas de crédito y cierre de caja.** Es lo que ya usan los dos clientes. El cierre de caja con arqueo es el control de efectivo diario que Odoo y ERPNext traen en su POS ([Workflow POS 19.0](https://www.odoo.com/documentation/19.0/applications/sales/point_of_sale/use.html); [ERPNext POS Workflows](https://docs.frappe.io/erpnext/pos-workflows)).
2. **Facturación SAR conforme, con impuestos por línea.** Obligación legal.
3. **Inventario con kardex, ajustes y conteo.** Sin él, el costo de ventas y el balance no son demostrables.
4. **Compras de punta a punta, con crédito fiscal y devoluciones.**
5. **Contabilidad:** plan jerárquico para NIIF PYMES, inicialización automática, períodos, cierre anual y reporte de ISV.
6. **Caja y bancos:** varias cuentas, transferencias y conciliación bancaria simple.
7. **CxC y CxP:** ya existen; faltan el límite de crédito y el estado de cuenta.
8. **Seguridad y auditoría:** ya existen.

### 3.3 Fase 2 (según demanda validada con clientes)

- **CRM ligero:** oportunidades, actividades y cotizaciones guardadas.
- **Varios almacenes y sucursales.**
- **Activos fijos con depreciación.**
- **Planilla contable y provisiones laborales**, sin cálculo legal automático.
- **Ensamble previo de kits.** Validar con Las Flores (arreglos armados de antemano).
- **Facturación electrónica,** cuando el SAR publique el formato y el calendario.

### 3.4 Lo que no debe tener (fuera del alcance)

| Módulo | Por qué no |
|---|---|
| Cálculo legal automático de planilla (IHSS, RAP, INFOP, ISR) | Cada año cambian el salario mínimo (publicado en abril y retroactivo a enero), la tabla de ISR (cada enero) y el techo del IHSS (que desde 2026 fija su Junta Directiva y que no se encontró en fuente oficial). Las tasas de EM, RAP e INFOP solo constan en fuentes secundarias que se contradicen. Ningún ERP de referencia la trae para Honduras: SAP y Business Central no calculan nómina (inferencia), NetSuite solo para EE. UU., y Odoo no tiene localización hondureña de nómina |
| Manufactura con MRP | Ningún cliente fabrica. Los kits y el ensamble cubren el caso real |
| Proyectos y servicio técnico | Están orientados a empresas de servicios profesionales; no hay demanda en los clientes actuales |
| Varias monedas contables y consolidación | Una pyme hondureña reporta en lempiras; el tipo de cambio de referencia ya existe |
| Comercio electrónico y aplicación nativa | Son productos aparte; la aplicación instalable (semana 9) cubre el uso móvil |
| Multi-tenant en una base | Ver la decisión D-1 en 7.2 |

---

## 4. Diseño de los módulos faltantes

### 4.0 Reglas comunes a todos los módulos

Estas reglas siguen el estilo actual del sistema:

1. **Estados del documento: `borrador` → `confirmado` → `anulado`.**
   - El borrador se edita y no mueve nada.
   - Al confirmar, mueve stock y contabilidad en una sola transacción y queda inmutable.
   - Anular siempre es por contrapartida ([ADR 003](decisiones/003-anulacion-por-contrapartida.md)).
   - Los compromisos (cotización, orden de compra, oportunidad) nunca contabilizan.
2. **Una función de PostgreSQL por transición** (`confirmar_x`, `anular_x`), igual que `crear_venta` y `anular_venta`. Node valida la entrada y llama a la función; la base no acepta estados inválidos.
3. **Todo asiento pasa por `crear_partida`.** Así, el bloqueo de períodos (5.7) se aplica en un único punto.
4. **Seguridad en cada tabla nueva.** Cada migración activa la seguridad por filas y quita permisos a `anon` y `authenticated`, como la migración 10. La prueba existente ([api-supabase.test.js:40](../tests/integration/api-supabase.test.js#L40)) falla si una tabla queda sin seguridad por filas.
5. **Numeración interna en una tabla `secuencias`** (`OC-000001`, `REC-000001`, `COT-000001`), con el mismo `UPDATE … RETURNING` que ya evita números repetidos.
6. **Fecha contable con `hoy_negocio()`,** nunca con `CURRENT_DATE` ni `NOW()::date`.
7. **Auditoría** con `registrar_auditoria` dentro de cada función.
8. **Fase A: valores legales y del negocio en la tabla `parametros`**, con historial y fuente ([ADR 007](decisiones/007-parametros-con-historial.md)). El código pregunta por el valor vigente en la fecha del documento y el documento lo copia. Nunca un literal en el código.
9. **Fase A: diseño para escalar** ([ADR 008](decisiones/008-diseno-para-escalar.md)). Columnas de dimensión desde el día 1, una tabla con discriminador antes que N tablas, y clave foránea a un catálogo cuando agregar un valor es configuración (`CHECK` solo si exige código nuevo).
10. **Fase A: cada migración se aplica con la herramienta** (`npm run migrar`, [ADR 006](decisiones/006-herramienta-de-migraciones.md)), es aditiva y va antes del código. Las funciones viven en `db/funciones/`, un archivo por módulo.

### 4.1 Facturación SAR, impuestos por línea y notas de crédito (debe tener)

**a) Tablas**

| Tabla | Columnas clave | Relaciones, índices y restricciones |
|---|---|---|
| `establecimientos` | `id`, `codigo CHAR(3)` ('000' es la casa matriz), `nombre`, `direccion`, `activo` | `UNIQUE(codigo)` |
| `puntos_emision` | `id`, `establecimiento_id`, `codigo CHAR(3)`, `nombre`, `activo` | FK a establecimientos; `UNIQUE(establecimiento_id, codigo)` |
| `tipos_documento_fiscal` (Fase A: catálogo en lugar de `CHECK`) | `codigo CHAR(2)` ('01' factura, '07' nota de crédito, '08' nota de débito), `nombre`, `activo` | Un tipo nuevo del SAR es una fila, sin migrar columnas ([ADR 008](decisiones/008-diseno-para-escalar.md)) |
| `configuracion_fiscal` (cambia) | Se agregan `punto_emision_id` y `tipo_documento_id` | FK al catálogo; índice único parcial: un CAI activo por punto y tipo |
| `impuestos` (Fase A: sin columna `tasa`) | `id`, `clave` ('isv_general', 'isv_especial', 'exento', 'exonerado', 'cero'), `nombre`, `tipo` (gravado, exento, exonerado, cero), `parametro_tasa` (FK a `parametros_definicion`, solo en los gravados), `cuenta_venta_id`, `cuenta_compra_id`, `activo` | La tasa sale de `parametros` en la fecha del documento ([ADR 007](decisiones/007-parametros-con-historial.md)). Las claves no llevan el número: si la tasa cambia, la clave no |
| `productos` (cambia) | Se agrega `impuesto_id NOT NULL`, con 'isv15' por defecto | FK a impuestos |
| `detalle_venta` (cambia) | Se agregan `impuesto_id`, `tasa` (copia), `base` e `impuesto` | Inmutables después de confirmar |
| `venta_impuestos` | `venta_id`, `impuesto_id`, `base`, `monto` | PK `(venta_id, impuesto_id)`. Trigger diferido: la suma es igual a `ventas.impuesto`, el mismo patrón que `trg_partida_balanceada` |
| `ventas` (cambia) | Se agregan `establecimiento_id`, `punto_emision_id`, `configuracion_fiscal_id`, `total_letras`, y para compradores exonerados `orden_compra_exenta`, `constancia_exonerado` y `registro_sag` (art. 10, num. 8) | — |
| `documentos_electronicos` (Fase A: punto de extensión, sin envío) | `documento_tipo`, `documento_id`, código de autorización del SAR, firma, XML, estado de transmisión (`pendiente`, `enviado`, `aceptado`, `rechazado`), fechas y respuesta | Se llena cuando el SAR publique la especificación del Acuerdo 739-2026 ([ADR 009](decisiones/009-alcance-despues-de-la-1-0.md)) |
| `parametros` (Fase A, ya existe) | `ventas.precios_incluyen_isv` (negocio, booleano; **verdadero por defecto**, decisión del autor) | **Pendiente de confirmar con el autor antes de B1:** en las bases que ya tienen ventas, ¿el valor inicial conserva el comportamiento actual (sin ISV incluido) para no cambiar lo que cobran, o pasa a «incluido»? |
| `notas_credito` | `id`, `venta_id`, `numero` (16 dígitos, tipo 07), `configuracion_fiscal_id`, `motivo` (devolución, descuento o error), `fecha`, `subtotal`, `impuesto`, `total`, `forma_reembolso` (saldo, efectivo o banco), `estado`, `partida_id`, `usuario_id` | `UNIQUE(numero)`; FK a ventas |
| `detalle_nota_credito` | `nota_id`, `detalle_venta_id`, `cantidad`, `precio_unitario`, `impuesto_id`, `base`, `impuesto`, `devuelve_stock` | FK al detalle de la venta |

**b) Flujo de usuario**

1. **Configuración, Facturación.** Se definen los establecimientos y los puntos de emisión, y un CAI por punto y por tipo de documento. La configuración actual se migra a «000-001, tipo 01».
2. **Venta.** El POS usa el punto de emisión de la caja abierta (4.4), o el predeterminado. Al confirmar, la venta recibe el número `000-001-01-00000123`, y el PDF imprime:
   - CAI;
   - rango completo de 16 dígitos;
   - fecha límite;
   - desglose (exento, exonerado, gravado 15 %, gravado 18 %, ISV 15 %, ISV 18 %);
   - total en letras;
   - RTN del cliente o la leyenda «CONSUMIDOR FINAL».
3. **Nota de crédito.** En *Facturas*, «Emitir nota de crédito»: total o por línea, con o sin devolución de stock, y con reembolso en efectivo, a banco o como saldo a favor.
   - Estados: `borrador` → `emitida`.
   - Una nota emitida no se anula. Un error se corrige con otra nota o, en una fase posterior, con una nota de débito.

**c) Integración con lo existente**

- **Asiento de la venta** (cambia `contabilizar_venta`):
  - Dr Caja, Bancos o CxC, por el total.
  - Cr Ventas, por la suma de las bases.
  - Cr ISV por pagar 15 % y Cr ISV por pagar 18 %, cada uno por su monto.
  - Dr Costo de ventas / Cr Inventario, igual que hoy.
- **Asiento de la nota de crédito:**
  - Dr Devoluciones sobre ventas (base) y Dr ISV por pagar (por tasa).
  - Cr CxC si la venta tiene saldo, Caja o Bancos si se reembolsa, o Anticipos de clientes si queda saldo a favor.
  - Si devuelve stock: movimiento `devolucion_venta` (4.2) y Dr Inventario / Cr Costo de ventas, al `costo_unitario` original de la línea.
- **CxC:** `v_cxc` resta las notas de crédito del saldo de la venta.
- **Compatibilidad:** las facturas emitidas con el formato `CAI-NNNNNNNN` se siguen leyendo e imprimiendo como se emitieron. `partirNumero` y la expresión de `v_cxc` reconocen los dos formatos.

**d) Reglas en la base**

- `obtener_siguiente_numero_fiscal(p_punto, p_tipo)` bloquea la fila del CAI de ese punto y tipo. Usa `hoy_negocio()` para la fecha límite y arma el número de 16 dígitos.
- `CHECK` de `tipo_documento` y `UNIQUE(numero_factura)`.
- Las tasas y las bases del detalle se copian al confirmar: cambiar un impuesto no altera documentos emitidos.
- `emitir_nota_credito` valida que:
  - por línea, la suma acreditada no supere lo vendido;
  - el total no supere el total de la venta menos las notas previas;
  - la venta no esté anulada;
  - la fecha no sea anterior a la venta y el período esté abierto.

**e) Pruebas críticas**

| Prueba | Qué se rompe si falla |
|---|---|
| `fiscal.test.js` › el número fiscal tiene 16 dígitos con establecimiento, punto y tipo | Facturas inválidas ante el SAR |
| › dos ventas simultáneas en el mismo punto no repiten número; puntos distintos llevan correlativos independientes | Números duplicados |
| › un CAI vence según la fecha de Honduras, no la del servidor | Ventas con CAI vencido, o bloqueo anticipado |
| `impuestos.test.js` › una venta con productos al 15 %, al 18 % y exentos desglosa cada base y cada ISV, y la suma cuadra con el total | Declaración de ISV equivocada |
| › cambiar la tasa de un impuesto no cambia las facturas ya emitidas | Reimpresiones distintas al original |
| `notas-credito.test.js` › una nota parcial devuelve solo las unidades acreditadas, revierte su costo y baja la CxC | Stock y costo descuadrados |
| › no se puede acreditar más de lo vendido, sumando todas las notas por línea | Devoluciones duplicadas (fraude) |
| `pdf-fiscal.test.js` › el PDF imprime CAI, rango de 16 dígitos, fecha límite, desglose y total en letras | Incumplimiento de los arts. 10 y 11 |

**f) Esfuerzo y dependencias**

| Parte | Esfuerzo | Fase |
|---|---|---|
| Puntos de emisión y numeración | S | B |
| Impuestos por línea, desglose y total en letras | M | B |
| Notas de crédito | M | E, porque dependen del kardex para devolver stock |

Depende del prerrequisito 0 (las migraciones).

### 4.2 Inventario con kardex (debe tener)

**a) Tablas**

| Tabla | Columnas clave | Relaciones, índices y restricciones |
|---|---|---|
| `almacenes` | `id`, `codigo`, `nombre`, `establecimiento_id` (puede quedar vacío), `es_predeterminado`, `activo` | Se siembra «PRINCIPAL». Existe desde el primer día para que 4.5 no obligue a rediseñar |
| `movimientos_inventario` | `id`, `fecha`, `creado_en`, `producto_id`, `variante_id`, `almacen_id`, `tipo`, `cantidad` (con signo, distinta de 0), `costo_unitario`, `costo_total`, `origen_tipo`, `origen_id`, `motivo`, `usuario_id`, `partida_id` | `tipo` entre: inicial, compra, venta, anulación de venta, devolución de venta, devolución de compra, ajuste de entrada, ajuste de salida, conteo, transferencia de entrada, transferencia de salida, consumo de ensamble y producción de ensamble. Índices `(producto_id, variante_id, almacen_id, fecha, id)` y `(origen_tipo, origen_id)` |
| `existencias` | `producto_id`, `variante_id`, `almacen_id`, `cantidad` | PK compuesta. Es la caché por ubicación |
| `ajustes_inventario` | `id`, `numero`, `fecha`, `motivo` (merma, daño, robo, sobrante, error de registro, consumo interno u otro), `notas`, `estado`, `partida_id`, `usuario_id` | Más `detalle_ajuste` (producto, variante, almacén, cantidad con signo, costo) |
| `conteos_inventario` | `id`, `fecha`, `almacen_id`, `estado` (abierto o cerrado), `usuario_id` | Más `detalle_conteo` (cantidad del sistema guardada al abrir, cantidad contada y diferencia calculada) |

`productos.stock` y `variantes_producto.stock` se quedan como **caché del total**. Así el POS y las pantallas actuales siguen leyendo lo mismo (decisión D-3).

**b) Flujo de usuario**

1. **Ficha del producto.** El stock solo se escribe al crear el producto y entra como movimiento `inicial`. Después es de solo lectura, con el botón «Ajustar existencias».
2. **Ajuste.** Se crea en borrador y un usuario con permiso lo confirma.
3. **Conteo físico.** Se abre el conteo (se guarda el stock del sistema), se captura lo contado y se cierra. Al cerrar se genera un ajuste por las diferencias, que confirma un supervisor.
4. **Pantalla «Kardex» por producto.** Muestra los movimientos con saldo y costo acumulados.

**c) Integración**

| Movimiento | Asiento |
|---|---|
| Inicial | Dr Inventario / Cr Saldos de apertura (cuenta de compensación, ver 5.2). Reemplaza el modo «capital» de `conciliar_inventario` |
| Venta | `crear_venta` deja un movimiento por línea, o uno por componente si es un kit. El asiento es el actual (Costo de ventas / Inventario), con el costo tomado del movimiento |
| Anulación de venta | Movimientos inversos |
| Ajuste de salida | Dr Ajustes de inventario / Cr Inventario. La entrada es al revés |
| Compra | Movimiento `compra`. El recálculo del costo promedio ponderado pasa de `registrar_compra` ([db/funciones/50_compras.sql:89](../db/funciones/50_compras.sql#L89)) a una única función `registrar_movimiento` |

`conciliar_inventario` deja de ser una herramienta de arreglo y pasa a ser un **control**: el valor del kardex debe ser igual al saldo de Inventario. El cierre de mes no se permite si difieren, como ERPNext v16 ([Period Closing Voucher](https://docs.frappe.io/erpnext/period-closing-voucher)).

**d) Reglas en la base**

- **Solo `registrar_movimiento` cambia el stock.** Un trigger `BEFORE UPDATE` en `productos` y `variantes_producto` rechaza cambios de `stock` que no lleguen con la marca de sesión que pone esa función (`set_config`).
- **Los movimientos son inmutables**, como las partidas.
- **Saldo no negativo** por producto, variante y almacén.
- **Los kits nunca tienen movimientos propios.**
- **Decimales solo en las unidades marcadas `decimal`** en el catálogo.

**e) Pruebas críticas**

| Prueba | Qué se rompe si falla |
|---|---|
| `kardex.test.js` › la suma de los movimientos de cada producto es igual a su stock | Stock fantasma |
| › editar el producto no cambia el stock; solo un ajuste lo cambia | Vuelve el hueco actual |
| › vender un kit deja un movimiento por componente y ninguno del kit | Kits con stock inventado |
| › anular una venta devuelve exactamente lo que salió, aunque el costo promedio haya cambiado | Costo descuadrado |
| › tras ventas, compras, ajustes y anulaciones, el valor del kardex es igual al saldo de Inventario | Balance general con inventario incorrecto |
| › un movimiento no se puede editar ni borrar | Pérdida de la trazabilidad |
| `migracion-kardex.test.js` › la migración crea un movimiento inicial por producto con el stock y el costo actuales, y deja la diferencia entre libro y existencias como un ajuste explícito | Saldos de arranque inventados |

**f) Esfuerzo:** M (3 semanas). Depende de la fase C (períodos y cuenta de apertura).

### 4.3 Compras y proveedores: requisición, orden, recepción, factura y pago (debe tener)

**Decisión de diseño.** Se ofrecen dos caminos; los dos son válidos en las referencias:

- **Compra directa:** es la de hoy, mejorada. Equivale a la *Purchase Invoice con Update Stock* de ERPNext ([Accounting Entries](https://docs.frappe.io/erpnext/accounting-entries)) y alcanza para la pyme que compra y recibe en el mismo momento.
- **Flujo completo:** orden de compra, recepción, factura del proveedor y pago, con cuenta puente.

La **requisición** (Purchase Request o Material Request) queda fuera: tiene sentido con departamentos que piden a un comprador, y una pyme de una tienda no los tiene ([SAP Creating Purchase Requests](https://help.sap.com/docs/SAP_BUSINESS_ONE/68a2e87fb29941b5bf959a184d9c6727/14a253c317644071ba0b32679a147874.html?version=10.0); [ERPNext Material Request](https://docs.frappe.io/erpnext/material-request)).

**a) Tablas**

| Tabla | Columnas clave | Relaciones, índices y restricciones |
|---|---|---|
| `ordenes_compra` | `id`, `numero` (OC-000001), `proveedor_id`, `fecha`, `entrega_esperada`, `estado` (borrador, aprobada, parcial, recibida, cerrada o anulada), `aprobada_por`, `aprobada_en`, `notas`, `usuario_id` | Más `detalle_orden_compra`: producto, variante, cantidad, precio, `impuesto_id`, y las cachés `cantidad_recibida` y `cantidad_facturada` |
| `recepciones` | `id`, `numero` (REC-000001), `proveedor_id`, `orden_id` (opcional), `almacen_id`, `fecha`, `estado` (confirmada o anulada), `partida_id`, `usuario_id` | Más `detalle_recepcion`: `detalle_orden_id` (opcional), producto, variante, cantidad y costo |
| `compras` (cambia; pasa a ser «factura de proveedor») | Se agregan `tipo` (directa o contra recepción), `numero_documento_proveedor` (los 16 dígitos del proveedor), `cai_proveedor`, `fecha_documento`, `subtotal`, `impuesto`, `anulada`, `anulada_en`, `motivo_anulacion` | **`UNIQUE(proveedor_id, numero_documento_proveedor)`**, para que la misma factura no se registre dos veces |
| `detalle_compra` (cambia) | Se agregan `impuesto_id`, `base`, `impuesto` y `detalle_recepcion_id` | — |
| `devoluciones_proveedor` | `id`, `proveedor_id`, `compra_id`, `recepcion_id`, `fecha`, `documento_proveedor` (la nota de crédito del proveedor), `total`, `estado`, `partida_id` | Más su detalle |

**b) Flujo y estados**

| Documento | Estados y transiciones |
|---|---|
| Orden de compra | `borrador` → `aprobada` (permiso `compras.aprobar`) → `parcial` o `recibida` (según las recepciones) → `cerrada` (facturada completa). Se puede anular solo si no tiene recepciones |
| Recepción | `confirmada` (mueve stock y contabiliza) → `anulada` (solo si no está facturada; movimiento inverso) |
| Factura de proveedor | `borrador` → `confirmada` (contabiliza y crea la CxP) → pagada mediante `registrar_pago_proveedor`, que ya existe. Se anula solo sin pagos vigentes; la compra directa devuelve el stock si alcanza |

**Cotejo de tres vías** (orden, recepción y factura). Se factura sobre lo recibido, igual que la política «on received quantities» de Odoo ([Control policies 19.0](https://www.odoo.com/documentation/19.0/applications/inventory_and_mrp/purchase/manage_deals/control_bills.html)). La diferencia de precio va a una cuenta propia (Diferencias de precio en compras). Es más simple y auditable que revalorizar el inventario; a cambio, el costo promedio no la absorbe.

**c) Integración**

| Evento | Asiento | Stock |
|---|---|---|
| Orden de compra | Ninguno ([NetSuite](https://docs.oracle.com/en/cloud/saas/netsuite/ns-online-help/section_N2408991.html)) | Ninguno |
| Recepción | Dr Inventario / Cr **Mercadería recibida no facturada** | `+` y recalcula el costo promedio |
| Factura contra recepción | Dr Mercadería recibida no facturada + Dr **ISV crédito fiscal** ± Diferencias de precio / Cr Proveedores | — |
| Compra directa | Dr Inventario (base) + Dr ISV crédito fiscal / Cr Proveedores, Caja o Bancos | `+` |
| Pago | Dr Proveedores / Cr Caja o Bancos, igual que hoy | — |
| Devolución al proveedor | Dr Proveedores (o CxC a proveedores, si ya se pagó) / Cr Inventario (al costo) + Cr ISV crédito fiscal | `−` |

**Control de cuadre:** el saldo de la cuenta puente debe ser igual al reporte «Recibido sin factura».

**d) Reglas en la base**

- `UNIQUE(proveedor_id, numero_documento_proveedor)`.
- Cantidades:
  - la cantidad recibida acumulada no supera la ordenada (con una tolerancia configurable);
  - la cantidad facturada no supera la recibida.
- Anulaciones:
  - no se anula una recepción facturada;
  - no se anula una factura con pagos vigentes.
- Los estados solo cambian por función: un trigger rechaza un `UPDATE` directo de `estado`.
- El período debe estar abierto.

**e) Pruebas críticas**

| Prueba | Qué se rompe si falla |
|---|---|
| `compras-p2p.test.js` › una orden de compra no genera asiento ni mueve stock | Pasivos y stock inventados |
| › recibir sube el stock y deja el saldo en la cuenta puente; facturar la deja en cero | Pasivo oculto |
| › el saldo de la cuenta puente es igual al reporte de recepciones sin factura | Descuadre invisible |
| › no se puede registrar dos veces la misma factura del proveedor | Pago doble |
| › no se puede facturar más de lo recibido | Pago de mercadería que no llegó |
| › el ISV de la factura va a crédito fiscal y no al costo del inventario | Costo inflado y declaración de ISV incorrecta |
| › anular una compra directa devuelve el stock y revierte el asiento; con pagos vigentes se rechaza | Error sin corrección posible, como pasa hoy |
| › devolver al proveedor baja el stock al costo promedio y reduce la CxP | Inventario y CxP descuadrados |

**f) Esfuerzo y dependencias**

| Parte | Esfuerzo | Fase |
|---|---|---|
| Compra directa con ISV, documento del proveedor y anulación | S/M | B |
| Orden de compra, recepción y factura contra recepción | M | E |
| Devoluciones al proveedor | S/M | E |

Depende de 4.1 (impuestos), 4.2 (kardex) y la sección 5 (plan de cuentas).

### 4.4 Caja y bancos: cierre de caja, cuentas bancarias y conciliación (debe tener)

**a) Tablas**

| Tabla | Columnas clave | Restricciones |
|---|---|---|
| `cuentas_bancarias` | `id`, `banco`, `ultimos_digitos`, `cuenta_contable_id`, `activo` | `cuenta_contable_id` es única. La cuenta contable se crea sola en el grupo 11 (ver 5.2) |
| `cajas` | `id`, `nombre`, `punto_emision_id`, `almacen_id`, `cuenta_contable_id`, `activo` | — |
| `sesiones_caja` | `id`, `caja_id`, `usuario_id`, `abierta_en`, `cerrada_en`, `monto_apertura`, `estado`, `diferencia`, `motivo_diferencia`, `partida_diferencia_id` | Índice único parcial: una sesión abierta por caja. Más `sesion_caja_metodos` (método, esperado, contado) |
| `metodos_pago_cuenta` | `metodo`, `cuenta_contable_id` | Reemplaza la asignación fija de `cuenta_metodo_pago` ([db/funciones/30_contabilidad.sql:210-219](../db/funciones/30_contabilidad.sql#L210-L219)) |
| `conciliaciones_bancarias` | `id`, `cuenta_bancaria_id`, `desde`, `hasta`, `saldo_estado_cuenta`, `estado` | Más `conciliacion_lineas` (`partida_linea_id` único y `conciliada_en`) |

**b) Flujo**

1. **Al abrir el turno,** el vendedor abre la caja con el monto inicial. Si el negocio usa cajas, el POS exige una sesión abierta.
2. **Al cerrar,** cuenta el efectivo por método de pago. El sistema muestra lo esperado:
   - monto de apertura;
   - más las ventas y los abonos en efectivo de la sesión;
   - menos los pagos en efectivo.
3. **Un supervisor confirma el cierre.** Si hay diferencia, queda contabilizada.
4. **Depósito al banco:** «Transferir de Caja a Bancos».
5. **Conciliación:** se elige la cuenta bancaria y el período, se marcan las líneas del libro que aparecen en el estado de cuenta, y se cierra solo cuando la diferencia es cero.

**c) Integración**

- **Diferencia de arqueo:** faltante Dr Faltantes y sobrantes de caja / Cr Caja; el sobrante es al revés. Odoo y ERPNext llevan la diferencia a una cuenta propia (fuentes en 3.2).
- **Transferencia:** Dr Bancos / Cr Caja.
- **Método de pago:** el pago con tarjeta va a la cuenta bancaria configurada, o a «Fondos por liquidar» si el banco acredita días después. Es el equivalente de *Undeposited Funds* en NetSuite ([Customer Transaction GL Impact](https://docs.oracle.com/en/cloud/saas/netsuite/ns-online-help/section_N1460914.html)).
- **`cuenta_efectivo()`** pasa a aceptar cualquier cuenta marcada `es_efectivo`, no solo `'caja'` y `'bancos'`.

**d) Reglas en la base**

- Una sesión abierta por caja.
- Venta en efectivo sin sesión: se rechaza si el negocio activó las cajas.
- Diferencias de arqueo sobre un umbral: exigen motivo.
- No se desactiva una cuenta bancaria con saldo.
- Una línea solo se concilia una vez.

**e) Pruebas críticas**

| Prueba | Qué se rompe si falla |
|---|---|
| `caja.test.js` › el efectivo esperado es la apertura, más las ventas y los abonos en efectivo, menos los pagos en efectivo de la sesión | Arqueos falsos |
| › el faltante del arqueo genera su asiento y queda en la auditoría | Faltantes invisibles |
| › con las cajas activas, una venta en efectivo sin sesión abierta se rechaza | Efectivo sin dueño |
| `bancos.test.js` › un pago con tarjeta entra a la cuenta configurada para tarjeta | Saldos bancarios equivocados |
| › la conciliación solo se cierra con diferencia cero | Conciliación decorativa |

**f) Esfuerzo y dependencias**

| Parte | Esfuerzo |
|---|---|
| Cuentas bancarias y transferencias | S |
| Cierre de caja | M |
| Conciliación | M |

Dependen del plan jerárquico (sección 5) y de los puntos de emisión (4.1).

### 4.5 Varios almacenes y varias sucursales (fase 2, exige rediseñar la base)

**Esto exige rediseñar la base, y conviene decirlo sin rodeos.** Hoy el stock vive en una columna por producto o variante, sin ubicación, y lo leen o escriben:

- `crear_venta`, que bloquea y valida `productos.stock`;
- `registrar_compra`;
- `anular_venta`;
- `valor_inventario()`;
- el panel de stock bajo;
- las estadísticas;
- el POS.

Además, la [visión](vision.md) lo declara fuera del alcance definitivo. La propuesta es hacerlo **solo después del kardex**. Como el kardex nace con `almacen_id`, el rediseño se limita a leer de `existencias` en lugar de la columna.

**a) Tablas**

| Tabla | Qué cambia o qué contiene |
|---|---|
| `almacenes` | Ya existe desde 4.2 |
| `existencias` | Pasa a ser la fuente de lo disponible por almacén. Se agrega `stock_minimo` por almacén |
| `transferencias` | `id`, `numero`, `origen_almacen_id`, `destino_almacen_id`, `estado` (borrador, en tránsito, recibida o anulada), `enviada_en`, `recibida_en` y su detalle |
| `usuarios` | Se agrega `almacen_id`, el almacén desde el que vende |
| `cajas` | Ya existe desde 4.4; se asocia a un establecimiento |
| Dimensión de sucursal en `partida_lineas` | Se agrega `establecimiento_id`, para tener resultados por sucursal |

**b) Flujo.** Una transferencia pasa por borrador, envío (sale del origen y queda en tránsito) y recepción (entra al destino). Dentro del mismo local se hace en un solo paso.

**c) Integración**

- **Costeo:** un costo promedio global (decisión D-5). SAP ofrece el costo por almacén como opción de inicialización ([Basic Initialization Tab](https://help.sap.com/docs/SAP_BUSINESS_ONE/68a2e87fb29941b5bf959a184d9c6727/4507edb6ae742461e10000000a1553f7.html?version=10.0)), pero añade complejidad sin beneficio para una pyme.
- **Asiento de la transferencia:** no hay asiento si los dos almacenes usan la misma cuenta de Inventario y el almacén es solo una dimensión. Con tránsito de varios días, Dr Mercadería en tránsito / Cr Inventario, y al recibir al revés.
- **Numeración fiscal:** sigue al establecimiento de cada caja, ya resuelta en 4.1.

**d) Reglas en la base**

- Existencias no negativas por almacén.
- El origen y el destino de una transferencia son distintos.
- Un vendedor solo vende desde su almacén.

**e) Pruebas críticas**

| Prueba | Qué se rompe si falla |
|---|---|
| Vender en la sucursal B no toca el stock de la A | Ventas de mercadería que no está |
| Lo que está en tránsito no se puede vender en ninguno de los dos almacenes | Ventas dobles |
| La suma de las existencias por almacén es igual al stock total del producto | Stock inconsistente |
| Una transferencia no cambia el valor total del inventario | Utilidades falsas |

**f) Esfuerzo:** L. Depende de 4.2, 4.1 (establecimientos) y 4.4 (cajas).

### 4.6 CRM ligero: prospectos, oportunidades y conversión a cliente (fase 2)

**Decisión.** Prospecto y cliente son **un solo registro con etapa**, como NetSuite («leads, prospects and customers» son estados del mismo registro: [Understanding Leads, Prospects, and Customers](https://docs.oracle.com/en/cloud/saas/netsuite/ns-online-help/section_N394436.html)). No se usa una tabla de leads aparte, como en ERPNext ([Lead](https://docs.frappe.io/erpnext/lead)), por tres razones:

- se evita duplicar datos y el paso de conversión;
- los avisos por Telegram ya cuelgan de `clientes`;
- una pyme tiene pocos contactos.

**a) Tablas**

| Tabla | Columnas clave | Restricciones |
|---|---|---|
| `clientes` (cambia) | Se agregan `etapa` (prospecto, cliente o inactivo), `origen`, `vendedor_id`, `limite_credito` y `dias_credito` (sustituye por cliente al valor general del negocio) | `CHECK` de etapa |
| `oportunidades` | `id`, `cliente_id`, `titulo`, `etapa` (nueva, calificada, cotizada, ganada o perdida), `monto_estimado`, `probabilidad`, `cierre_estimado`, `vendedor_id`, `motivo_perdida`, `venta_id` | — |
| `actividades` | `id`, `cliente_id`, `oportunidad_id`, `tipo` (llamada, visita, mensaje o tarea), `programada_para`, `hecha_en`, `notas`, `usuario_id` | — |
| `cotizaciones` | `id`, `numero` (COT-000001), `cliente_id`, `oportunidad_id`, `fecha`, `valida_hasta`, `estado` (borrador, enviada, aceptada, rechazada, vencida o facturada), totales y `venta_id` | Más su detalle. Usa el PDF que ya existe |

**b) Flujo.** Prospecto → oportunidad → cotización guardada → aceptada → «Convertir en venta». Esto abre el POS con los artículos y los precios de la cotización. Al cobrar, el prospecto pasa a cliente y la oportunidad, a ganada.

**c) Integración**

- No hay asiento hasta que existe la venta, porque los compromisos no contabilizan.
- **Límite de crédito:** `crear_venta` en estado pendiente valida que el saldo en `v_cxc` más el total no supere el límite. La validación está en la base, no solo en la pantalla.

**d) Reglas en la base**

- Una cotización facturada es inmutable y se convierte una sola vez.
- Una oportunidad ganada exige `venta_id`.

**e) Pruebas críticas**

| Prueba | Qué se rompe si falla |
|---|---|
| Una cotización no reserva stock ni consume numeración fiscal | Números o stock perdidos |
| Convertir una cotización aceptada crea la venta con sus precios y no se puede convertir dos veces | Ventas duplicadas |
| Una venta al crédito que supera el límite del cliente se rechaza en la base | Riesgo de cartera |
| Un prospecto no aparece en cuentas por cobrar | Cartera inflada |

**f) Esfuerzo y dependencias**

| Parte | Esfuerzo |
|---|---|
| Límite de crédito | S (puede adelantarse a la fase C) |
| Cotizaciones guardadas | S/M |
| Oportunidades y actividades | M |

Depende de 4.1 (impuestos por línea).

### 4.7 Activos fijos: alta, depreciación, baja y asiento (fase 2)

**Referencias de los fabricantes:**

- **SAP:** capitalización, corrida de depreciación y retiro ([Working with Fixed Assets](https://help.sap.com/docs/SAP_BUSINESS_ONE/68a2e87fb29941b5bf959a184d9c6727/4601c34d43d741b2e10000000a11466f.html?version=10.0); [Depreciation Run](https://help.sap.com/docs/SAP_BUSINESS_ONE/68a2e87fb29941b5bf959a184d9c6727/45fe522596255f4be10000000a114a6b.html?version=10.0)).
- **Business Central:** adquisición, cálculo y diario de activos ([Acquire fixed assets](https://learn.microsoft.com/en-us/dynamics365/business-central/fa-how-acquire); [Depreciate or amortize](https://learn.microsoft.com/en-us/dynamics365/business-central/fa-how-depreciate-amortize)).
- **ERPNext:** asiento «Depreciation Entry» y venta del activo con ganancia o pérdida ([Asset Depreciation](https://docs.frappe.io/erpnext/asset-depreciation); [Selling an Asset](https://docs.frappe.io/erpnext/selling-an-asset)).

**Regla hondureña:**

- **Lo que dice el art. 48 del Reglamento de la Ley del ISR** ([Reglamento LISR](https://honduras.eregulations.org/media/HondurasRreglamentoLISR.pdf), oficial): línea recta desde la adquisición, sin terrenos, sin revaluaciones, y lo no deducido en un ejercicio no se acumula.
- **Tasas:** la tabla oficial no se encontró. Las tasas se configuran por categoría y se marcan «referenciales»; las de [PwC](https://taxsummaries.pwc.com/honduras/corporate/deductions) son secundarias.
- **Vida útil:** con NIIF para las PYMES, la vida útil económica puede diferir de la fiscal. Business Central documenta libros separados para impuestos y gestión ([Manage fixed assets](https://learn.microsoft.com/en-us/dynamics365/business-central/fa-manage)).
- **Propuesta para una pyme:** **un solo libro contable** con la vida útil económica, más una columna de depreciación fiscal en la ficha para la declaración de ISR. No un segundo mayor.

**a) Tablas**

| Tabla | Columnas clave | Restricciones |
|---|---|---|
| `categorias_activo` | `id`, `nombre`, `vida_util_meses`, `tasa_fiscal_anual`, `depreciable` (terrenos en falso), `cuenta_activo_id`, `cuenta_depreciacion_acumulada_id`, `cuenta_gasto_id` | — |
| `activos_fijos` | `id`, `codigo`, `nombre`, `categoria_id`, `fecha_adquisicion`, `inicio_depreciacion`, `costo`, `valor_residual`, `vida_util_meses`, `proveedor_id`, `compra_id`, `establecimiento_id`, `responsable`, `estado` (activo, depreciado o dado de baja), `fecha_baja`, `motivo_baja`, `valor_venta` | `CHECK (valor_residual <= costo)` |
| `depreciaciones` | `id`, `activo_id`, `periodo` (AAAA-MM), `monto`, `acumulado`, `partida_id` | `UNIQUE(activo_id, periodo)` |

**b) Flujo**

1. **Alta:** desde la factura del proveedor (una línea marcada «activo fijo») o de forma manual.
2. **Depreciación:** «Depreciar el mes» en el cierre mensual, con una partida por mes y una línea por categoría.
3. **Baja:** por venta o por desecho.

**c) Integración**

| Evento | Asiento |
|---|---|
| Alta | Dr Propiedad, planta y equipo (cuenta de la categoría) + Dr ISV crédito fiscal / Cr Proveedores, Caja o Bancos |
| Depreciación | Dr Gasto por depreciación / Cr Depreciación acumulada |
| Venta | Dr Caja o CxC (precio) + Dr Depreciación acumulada / Cr Activo (costo). La diferencia va a Ganancia o a Pérdida en venta de activos |

**d) Reglas en la base**

- Los terrenos no se deprecian.
- La depreciación acumulada no supera el costo menos el valor residual.
- Un mes por activo (`UNIQUE`).
- No se deprecia en un período cerrado.
- El costo no se edita después de la primera depreciación.
- La baja ocurre una sola vez.

**e) Pruebas críticas**

| Prueba | Qué se rompe si falla |
|---|---|
| Al final de la vida útil, la línea recta suma exactamente el costo menos el residual; el último mes absorbe el redondeo | Activos con saldo residual falso |
| Correr dos veces la depreciación del mismo mes no la duplica | Gasto duplicado |
| Un terreno no se deprecia | Deducción indebida |
| Vender un activo calcula la ganancia o la pérdida y deja su cuenta en cero | Activos fantasma |
| Propiedad, planta y equipo menos la depreciación acumulada es igual al valor en libros del reporte de activos | Descuadre del balance |

**f) Esfuerzo:** M. Depende de la sección 5 (plan y períodos) y de las compras con ISV (fase B).

### 4.8 RR. HH. y nómina: evaluación y propuesta reducida (fase 2, sin cálculo legal)

**Evaluación: un motor de planilla con cálculo legal no conviene hoy.**

- **Instrumentos distintos, con fechas distintas:**
  - el salario mínimo 2026 se publicó en abril y es retroactivo a enero ([SETRASS-233-2026](https://tsc.gob.hn/web/leyes/Acuerdo-SETRASS-233-2026.pdf));
  - la tabla de ISR se ajusta cada enero ([SAR-01-2026](https://www.tsc.gob.hn/web/leyes/Acuerdo-SAR-01-2026.pdf));
  - el techo del IHSS lo fija su Junta Directiva desde 2026 y el de 2026 no se encontró ([Decreto 48-2024](https://www.tsc.gob.hn/web/leyes/Decreto-48-2024.pdf)).
- **Fuentes débiles:** las tasas de EM, RAP, INFOP y la reserva laboral solo constan en fuentes secundarias que se contradicen.
- **Ninguna referencia la ofrece para Honduras:** SAP y Business Central no calculan nómina (inferencia), NetSuite solo en EE. UU., Odoo solo en Enterprise y sin Honduras, y ERPNext la saca a una app separada ([Payroll 19.0](https://www.odoo.com/documentation/19.0/applications/hr/payroll.html); [README de Frappe HR](https://github.com/frappe/hrms/blob/version-16/README.md)).
- **Responsabilidad:** un error de cálculo se vuelve un pasivo laboral del cliente.

**Propuesta: «planilla contable».** Los montos los calcula el contador o su software de planilla. Andeliza los registra, los contabiliza, provisiona las prestaciones y guarda los parámetros como **datos con su fuente**, nunca escritos en el código.

**a) Tablas**

| Tabla | Columnas clave | Restricciones |
|---|---|---|
| `empleados` | `id`, `nombre`, `identidad`, `puesto`, `fecha_ingreso`, `salario_mensual`, `establecimiento_id`, `usuario_id` (opcional), `activo` | `UNIQUE(identidad)`. Datos sensibles: permiso propio |
| `planillas` | `id`, `periodo`, `tipo` (ordinaria, décimo tercero, décimo cuarto, vacaciones o liquidación), `estado` (borrador, confirmada, pagada o anulada), `partida_id`, `partida_pago_id` | — |
| `planilla_lineas` | `planilla_id`, `empleado_id`, `concepto` (salario, extras, bonificación, IHSS del trabajador, RAP del trabajador, ISR retenido, otros descuentos, IHSS patronal, RAP patronal, INFOP o reserva laboral), `monto` | — |
| `parametros_laborales` | `anio`, `clave`, `valor`, `fuente` (acuerdo o decreto), `vigente_desde` | Editables por el contador, por año |

**b) Flujo.** El contador captura o importa por CSV la planilla y la confirma, lo que genera el asiento. Al pagarla se genera el asiento de pago. Cada mes se registran las provisiones.

**c) Integración.** Sigue el patrón de [Payroll Entry](https://docs.frappe.io/hr/payroll-entry):

| Evento | Debe | Haber |
|---|---|---|
| Devengo | Sueldos + aportes patronales | Sueldos por pagar, IHSS por pagar, RAP por pagar, INFOP por pagar y Retenciones de ISR por pagar |
| Pago | Sueldos por pagar | Bancos |
| Provisión mensual | Décimo tercer mes | Provisión de décimo tercer mes |
| Pago en diciembre | Provisión (y gasto por el exceso) | — |

**d) Reglas en la base**

- Una planilla confirmada es inmutable.
- La suma de las líneas es igual al asiento.
- Los parámetros de un año no alteran planillas de otro.
- El permiso `planilla.ver` es aparte del de finanzas.

**e) Pruebas críticas**

| Prueba | Qué se rompe si falla |
|---|---|
| Confirmar una planilla genera un asiento que cuadra con sus líneas | Gastos laborales falsos |
| Pagar el décimo tercer mes consume la provisión y el exceso va a gasto | Pasivos laborales inflados |
| Cambiar un parámetro de 2027 no altera planillas de 2026 | Historia alterada |
| Un vendedor no puede ver salarios | Fuga de datos sensibles |

**f) Esfuerzo:** S/M para la planilla contable; XL y permanente para un cálculo legal (excluido). Depende de la sección 5. Además, actualiza [seguridad](seguridad.md) y el aviso de privacidad (`views/privacidad.ejs`).

### 4.9 Otros módulos que justifica la investigación

- **Ensamble previo (manufactura ligera):**
  - **Qué es:** convertir componentes en un producto terminado con stock propio; por ejemplo, arreglos florales armados de antemano. Es el «Ensamblado» de Business Central Essentials.
  - **Diseño:** `ordenes_ensamble` (producto, cantidad, estado). Genera movimientos de consumo de los componentes y de producción del terminado, al costo sumado. Va de Inventario a Inventario, sin efecto en resultados.
  - **Esfuerzo y condición:** S/M, después del kardex. Validar el interés con Las Flores.
- **Proyectos y servicio:** fuera (3.4). Si un cliente lo pidiera, la primera aproximación es una dimensión en `partida_lineas`, no un módulo.
- **Facturación electrónica:**
  - El documento fiscal (4.1) debe nacer extensible, con lugar para el CAEE, la firma, el XML, el estado de transmisión y su fecha.
  - Se construye cuando el SAR publique el formato técnico, la API y el calendario para facturas. Ninguno de los tres se encontró.
  - La [visión](vision.md) debe revisar su exclusión «definitiva».
- **Reporte de ISV y exportación a texto (art. 53, num. 5):** es parte de la fase B y no necesita tablas nuevas: son funciones de solo lectura.

---

## 5. Inicialización contable automática

### 5.1 Cómo funciona hoy (verificado en el código)

- **El plan de cuentas ya se siembra solo.** Son 20 cuentas de la [migración 04](../db/migrations/04_migracion_fase4.sql#L60-L81) y 3 de la [migración 08](../db/migrations/08_migracion_fase6.5_categorias.sql#L37-L41): **23 cuentas planas** de 4 dígitos, sin jerarquía. `plan_cuentas` tiene `codigo`, `clave`, `nombre`, `tipo`, `es_efectivo`, `es_sistema` y `activo`. Las funciones ubican las cuentas por **`clave`**, no por código (`cuenta_por_clave`, [db/funciones/30_contabilidad.sql:20](../db/funciones/30_contabilidad.sql#L20)).
- **Lo manual es el arranque.** En Finanzas, «Iniciar» llama a `POST /finanzas/iniciar` ([routes/finanzas.js:21](../routes/finanzas.js#L21)) y este a `generar_apertura_contable()` ([db/funciones/30_contabilidad.sql:287-321](../db/funciones/30_contabilidad.sql#L287-L321)), que:
  - fija `contabilidad_inicio`;
  - registra Inventario + CxC contra Capital.
  
  Caja y Bancos arrancan en cero y se cargan aparte con `registrar_saldo_inicial`.
- **Antes del arranque, el sistema funciona en un modo dual inconsistente:**
  - `crear_venta` vende **sin asiento**: `contabilizar_venta` devuelve `NULL` ([db/funciones/30_contabilidad.sql:233](../db/funciones/30_contabilidad.sql#L233)).
  - `marcarPagada` cambia el estado sin abono ([models/ventas.js:214-244](../models/ventas.js#L214-L244)).
  - `registrar_compra`, `registrar_gasto`, `registrar_ingreso` y los abonos **fallan** con «La contabilidad todavía no se ha iniciado» ([db/funciones/30_contabilidad.sql:76-78](../db/funciones/30_contabilidad.sql#L76-L78)).
  
  Resultado: una instancia nueva puede vender, pero no registrar una compra.
- **Efecto lateral en la instalación (quitado en la Fase A).** Hasta `semana-10`, `functions.sql` terminaba con un bloque que iniciaba la contabilidad si la base ya tenía productos o ventas (líneas 1155-1161). Por eso [db/README.md](../db/README.md) prohibía volver a correrlo en una base en uso. Al dividirlo en `db/funciones/` el bloque se quitó, y una prueba comprueba que reaplicar las funciones no inicia la contabilidad.
- **Ni el asistente ni el seed preguntan nada contable:**
  - el asistente de seis pasos ([controllers/onboarding.js](../controllers/onboarding.js)) no pregunta nada contable;
  - `seed-produccion.sql` deja `contabilidad_inicio = NULL`.

### 5.2 a) Qué plantilla sembrar

**Lo que hay como referencia (sección 2.1):**

- **JUNTEC:** publica un modelo de estados financieros NIIF para las PYMES, pero **no un catálogo de cuentas**. Tampoco se encontró uno del Colegio de Peritos ni del SAR.
- **Odoo `l10n_hn`:**
  - tiene **34 cuentas** con código `N.N.NN.NN` ([account.account-hn.csv 19.0](https://github.com/odoo/odoo/blob/19.0/addons/l10n_hn/data/template/account.account-hn.csv));
  - trae defectos verificables: propiedad, planta y equipo tipada como activo corriente, «Costos de Ventas» duplicada, sin cuentas de caja, bancos ni inventario;
  - solo tiene ISV 15 % ([account.tax-hn.csv 19.0](https://github.com/odoo/odoo/blob/19.0/addons/l10n_hn/data/template/account.tax-hn.csv)).
  
  Sirve como referencia de **estructura de códigos**, no de contenido.
- **ERPNext:** tiene un plan hondureño en la carpeta de no verificados ([hn_cuentas_plantilla.json](https://github.com/frappe/erpnext/blob/version-16/erpnext/accounts/doctype/account/chart_of_accounts/unverified/hn_cuentas_plantilla.json)), que el asistente no ofrece.
- **«Plantilla de 141 cuentas»:** no encontré una fuente oficial. No la tomo como norma. Si existe una concreta, por ejemplo la que usa la contadora que validó la Fase 4 (ver [visión](vision.md)), conviene mapearla a la estructura de abajo.

**Propuesta: plantilla propia «HN-PYME», versionada (por ejemplo `hn-pyme-2027.1`).** Tiene cuatro niveles:

| Nivel | Dígitos | Qué es | Movimientos |
|---|---|---|---|
| 1 | 1 | Clase | No admite |
| 2 | 2 | Grupo | No admite |
| 3 | 4 | Cuenta | Admite |
| 4 | 6 | Subcuenta opcional del usuario | Admite |

**Las 23 cuentas actuales conservan su código y su clave** (marcadas con ✓ en la tabla). Por eso ninguna partida ni función cambia.

| Código | Cuenta | Clave de sistema | |
|---|---|---|---|
| **1** | **ACTIVO** | | |
| 11 | Efectivo y equivalentes | | |
| 1101 | Caja general | `caja` | ✓ |
| 1102 | Bancos, cuenta principal | `bancos` | ✓ |
| 1103 | Caja chica | | |
| 1104 | Fondos por liquidar (tarjetas y depósitos en tránsito) | `fondos_por_liquidar` | |
| 1111–1119 | Otras cuentas bancarias (las crea `cuentas_bancarias`) | | |
| 1121–1129 | Cajas de punto de venta (las crea `cajas`) | | |
| 12 | Cuentas por cobrar | | |
| 1201 | Clientes | `cxc` | ✓ |
| 1202 | Documentos por cobrar | | |
| 1203 | Cuentas por cobrar a empleados | | |
| 1204 | Anticipos a proveedores | `anticipos_proveedores` | |
| 1209 | Estimación para cuentas incobrables (correctora) | | |
| 13 | Inventarios | | |
| 1301 | Inventario de mercadería | `inventario` | ✓ |
| 1302 | Mercadería en tránsito | `mercaderia_transito` | |
| 14 | Impuestos y pagos anticipados | | |
| 1401 | ISV crédito fiscal | `isv_credito` | |
| 1402 | Pagos a cuenta del ISR | | |
| 1403 | Retenciones a favor | | |
| 1404 | Gastos pagados por anticipado | | |
| 15 | Propiedad, planta y equipo (no corriente) | | |
| 1501 | Terrenos | | |
| 1502 | Edificios | | |
| 1503 | Mobiliario y equipo | | |
| 1504 | Equipo de cómputo | | |
| 1505 | Vehículos | | |
| 1509 | Depreciación acumulada (correctora) | | |
| 16 | Intangibles y otros activos no corrientes | | |
| 1601 | Programas y licencias | | |
| 1602 | Depósitos en garantía | | |
| **2** | **PASIVO** | | |
| 21 | Cuentas por pagar | | |
| 2101 | Proveedores | `cxp` | ✓ |
| 2102 | Mercadería recibida no facturada | `recibido_no_facturado` | |
| 2103 | Acreedores varios | | |
| 2104 | Anticipos de clientes | `anticipos_clientes` | |
| 22 | Impuestos por pagar | | |
| 2201 | ISV por pagar 15 % (hoy «Impuesto sobre ventas por pagar»; solo cambia el nombre) | `isv_por_pagar` | ✓ |
| 2202 | ISV por pagar 18 % | `isv_por_pagar_18` | |
| 2203 | Retenciones de ISR por pagar | `isr_retenido` | |
| 2204 | ISR por pagar | | |
| 2205 | Impuestos municipales por pagar | | |
| 23 | Obligaciones laborales | | |
| 2301 | Sueldos por pagar | | |
| 2302 | IHSS por pagar | | |
| 2303 | RAP por pagar | | |
| 2304 | INFOP por pagar | | |
| 2305 | Provisión de décimo tercer mes | | |
| 2306 | Provisión de décimo cuarto mes | | |
| 2307 | Provisión de vacaciones | | |
| 2308 | Provisión de prestaciones laborales | | |
| 24 | Obligaciones financieras corrientes | | |
| 2401 | Préstamos bancarios a corto plazo | | |
| 2402 | Tarjetas de crédito por pagar | | |
| 25 | Pasivo no corriente | | |
| 2501 | Préstamos bancarios a largo plazo | | |
| **3** | **PATRIMONIO** | | |
| 31 | Capital | | |
| 3101 | Capital y aportes | `capital` | ✓ |
| 32 | Reservas | | |
| 3201 | Reserva legal | | |
| 33 | Resultados | | |
| 3301 | Utilidades acumuladas | `utilidades_acumuladas` | |
| 3302 | Resultado del ejercicio | `resultado_ejercicio` | |
| 39 | Cuentas de apertura | | |
| 3901 | Saldos de apertura por distribuir (compensación) | `apertura` | |
| **4** | **INGRESOS** | | |
| 41 | Ingresos de operación | | |
| 4101 | Ventas | `ventas` | ✓ |
| 4102 | Devoluciones sobre ventas (correctora) | `devoluciones_ventas` | |
| 4103 | Descuentos sobre ventas (correctora) | `descuentos_ventas` | |
| 42 | Otros ingresos | | |
| 4201 | Intereses ganados | `ingreso_intereses` | ✓ |
| 4202 | Alquileres ganados | `ingreso_alquileres` | ✓ |
| 4203 | Servicios prestados | `ingreso_servicios` | ✓ |
| 4204 | Rendimiento de inversiones | `ingreso_inversiones` | ✓ |
| 4205 | Otros ingresos | `ingreso_otros` | ✓ |
| 4206 | Comisiones ganadas | `ingreso_comisiones` | ✓ |
| 4207 | Ganancia en venta de activos | `ganancia_activos` | |
| **5** | **COSTOS** | | |
| 51 | Costo de ventas | | |
| 5101 | Costo de ventas | `costo_ventas` | ✓ |
| 5102 | Fletes sobre compras | | |
| 5103 | Diferencias de precio en compras | `diferencia_precio_compras` | |
| 52 | Ajustes de inventario | | |
| 5201 | Ajustes de inventario (mermas y sobrantes) | `ajuste_inventario` | ✓ |
| **6** | **GASTOS** | | |
| 61 | Gastos de operación | | |
| 6101 | Gastos de logística | `gasto_logistica` | ✓ |
| 6102 | Gastos de marketing | `gasto_marketing` | ✓ |
| 6103 | Gastos operativos | `gasto_operativos` | ✓ |
| 6104 | Gastos de mantenimiento | `gasto_mantenimiento` | ✓ |
| 6105 | Otros gastos | `gasto_otros` | ✓ |
| 6106 | Servicios públicos | `gasto_servicios` | ✓ |
| 6107 | Impuestos municipales, tasas y contribuciones | `gasto_impuestos` | ✓ |
| 6108 | Faltantes y sobrantes de caja | `diferencia_caja` | |
| 6109 | Cuentas incobrables | | |
| 62 | Gastos de personal | | |
| 6201 | Sueldos y salarios | | |
| 6202 | Aportes patronales al IHSS | | |
| 6203 | Aportes patronales al RAP | | |
| 6204 | INFOP | | |
| 6205 | Décimo tercer mes | | |
| 6206 | Décimo cuarto mes | | |
| 6207 | Vacaciones | | |
| 6208 | Prestaciones laborales | | |
| 63 | Depreciaciones y amortizaciones | | |
| 6301 | Depreciación de propiedad, planta y equipo | `gasto_depreciacion` | |
| 6302 | Amortización de intangibles | | |
| 64 | Gastos financieros | | |
| 6401 | Intereses pagados | | |
| 6402 | Comisiones bancarias y de tarjetas | | |
| 6403 | Pérdida en venta de activos | `perdida_activos` | |
| 6404 | Diferencial cambiario | | |
| 65 | Impuesto sobre la renta | | |
| 6501 | Impuesto sobre la renta del ejercicio | | |

**Cuántas cuentas son:** 6 clases, 24 grupos y 86 cuentas de detalle (23 existentes y 63 nuevas), 116 nodos en total. Además, las cuentas bancarias y las cajas se crean solas en los rangos 1111–1119 y 1121–1129.

**Columnas nuevas para presentar el estado de situación financiera** según el modelo de JUNTEC:

- `clasificacion` (corriente o no corriente). Corrige el defecto que trae `l10n_hn`.
- `naturaleza` (deudora o acreedora), para las cuentas correctoras (1209, 1509, 4102 y 4103).

**Ajuste pendiente:** las cuentas que dependen de cada negocio (gastos de personal, préstamos) pueden sembrarse **inactivas**, para no abrumar a quien no tiene empleados. Conviene validar la plantilla con un contador antes de sembrarla.

### 5.3 b) Qué se pide al usuario y qué se deduce

| Dato | ¿Se pregunta? | Dónde, o cómo se deduce |
|---|---|---|
| Nombre, RTN, dirección, teléfono y correo | Sí, ya se pregunta | Paso 2 del asistente |
| ¿Factura con CAI del SAR? | Sí | Paso nuevo del asistente, «Facturación e impuestos». El CAI se puede cargar después en Configuración, como hoy |
| Impuesto por defecto de los productos | Sí | 15 % o exento |
| ¿Los precios incluyen ISV? | Sí | Hoy es una opción global sin definir (2.2, fila 3). Pasa a la base, por negocio |
| Fecha de inicio en el sistema | Sí, con hoy por defecto | Determina el primer período abierto |
| Saldos iniciales (caja, bancos, CxC, CxP, inventario) | Opcional; se puede hacer después | Pantalla «Saldos iniciales», que reemplaza a «Iniciar contabilidad». Todo entra contra la cuenta de compensación 3901, como recomienda Odoo ([Get started 19.0](https://www.odoo.com/documentation/19.0/applications/finance/accounting/get_started.html)), y el contador la redistribuye |
| País, moneda y zona horaria | No | Honduras, lempira y `America/Tegucigalpa` |
| Año fiscal | No | Calendario, del 1 de enero al 31 de diciembre ([PwC, secundaria](https://taxsummaries.pwc.com/honduras/corporate/tax-administration)). Se crean solos los períodos mensuales del año |
| Plan de cuentas | No | Plantilla HN-PYME vigente |
| Impuestos | No | ISV 15 %, ISV 18 %, exento, exonerado y alícuota cero, con sus cuentas |
| Métodos de pago y sus cuentas | No | Efectivo a Caja; tarjeta a Fondos por liquidar (o a Bancos); transferencia y cheque a Bancos |
| Establecimiento, punto de emisión y almacén | No | «000 Casa matriz», «001» y «Principal» |
| Método de costeo | No | Promedio ponderado móvil, el actual |

**Lo que queda congelado con el primer movimiento**, igual que en SAP, NetSuite, Odoo y ERPNext: moneda, plantilla (se puede ampliar, no reemplazar), método de costeo y fecha de inicio.

**Lo que desaparece:**

- el botón y la ruta `POST /finanzas/iniciar`;
- `generar_apertura_contable` como paso manual;
- el bloque de inicio automático de `functions.sql`;
- todas las ramas «contabilidad sin iniciar»: `contabilizar_venta`, `marcarPagada` y los avisos del panel.

`contabilidad_inicio` se fija **al instalar**, desde el seed de producción.

### 5.4 c) Cómo migrar las instancias existentes sin romper nada

Antes de empezar hay que **confirmar el estado de cada base**: si `contabilidad_inicio` tiene fecha y cuántas partidas tiene. Todavía no se verificó en producción; es una consulta de solo lectura que se hace antes de la fase C.

| Paso | Qué hace | Invariante que se verifica |
|---|---|---|
| 1 | Copia de seguridad (`pg_dump`) de cada base, como pide [db/README.md](../db/README.md) | — |
| 2 | **Migración aditiva e idempotente:** <br>• agrega las columnas de jerarquía; <br>• inserta las clases, los grupos y las cuentas nuevas con `ON CONFLICT (clave) DO NOTHING`; <br>• se detiene sin cambiar nada si un código está tomado por otra clave (el patrón de la 08); <br>• llena `padre_id` de las 23 cuentas por prefijo (1101 → 11); <br>• marca los grupos con `acepta_movimientos = false`; <br>• crea el trigger que rechaza líneas en cuentas de grupo | Balanza antes = balanza después. Ninguna línea de partida apunta a un grupo. Los códigos y claves existentes no cambian |
| 3 | Si una base tiene `contabilidad_inicio` vacío: arranque **explícito** con `generar_apertura_contable(fecha)` en la migración, con una fecha acordada con el cliente | Activo = Pasivo + Patrimonio |
| 4 | Crea `periodos_contables` desde el mes de inicio hasta el actual, todos abiertos | Toda partida existente cae en un período |
| 5 | Mueve las claves a `cuentas_sistema` (decisión D-7) y cambia `cuenta_por_clave` | Cada clave que usa una función existe, está activa y acepta movimientos |
| 6 | Quita el bloque de inicio automático de `functions.sql` | Correr `functions.sql` dos veces en una base de prueba no crea partidas |
| 7 | **Después**, se publica el código que elimina el modo dual. Primero se migran todas las bases y luego se publica, porque el código nuevo supone que `contabilidad_inicio` existe | El conjunto completo de pruebas contra una base migrada |

Las ventas anteriores al arranque se quedan sin asiento. Ya es así hoy y es correcto: su efecto entró en la apertura, porque `generar_apertura_contable` suma las ventas pendientes a CxC.

### 5.5 d) Qué puede personalizar el usuario sin romper la partida doble

La partida doble no depende del árbol de cuentas. Vive en `crear_partida`, en el trigger diferido de cuadre y en el bloqueo de cambios de partidas, y nada de eso cambia.

| Acción sobre el plan | ¿Se permite? | Regla en la base |
|---|---|---|
| Agregar una cuenta de detalle bajo un grupo | Sí | El código empieza con el del padre; el nivel y el tipo se heredan |
| Agregar una subcuenta bajo una cuenta sin movimientos | Sí | La cuenta pasa a grupo (`acepta_movimientos = false`) |
| Agregar una subcuenta bajo una cuenta con movimientos | No | Se crea una cuenta hermana y el saldo se reclasifica con un asiento manual |
| Renombrar | Sí | Solo cambia el nombre; queda en la auditoría |
| Cambiar el código | Solo sin movimientos | — |
| Cambiar el tipo o la naturaleza | Solo sin movimientos y sin clave de sistema | — |
| Desactivar | Si el saldo es 0, no tiene clave de sistema en uso y no hay documentos abiertos | `crear_partida` ya rechaza cuentas inactivas |
| Borrar | Solo sin movimientos y sin clave | La FK de `partida_lineas` ya lo impide |
| Reasignar una clave de sistema (por ejemplo, `ventas` a la subcuenta 410101) | Sí, solo el administrador, a una cuenta del mismo tipo que acepte movimientos | Rige hacia adelante; lo anterior queda como está |

### 5.6 e) Relación con `configuracion_negocio` y `plan_cuentas`

**`configuracion_negocio`**

| Columna | Qué pasa con ella |
|---|---|
| `contabilidad_inicio` | Se mantiene. Se fija al instalar y no cambia después de la primera partida |
| `moneda` | Se mantiene, congelada después de la primera partida |
| `dias_credito` | Se mantiene como valor por defecto; el cliente puede tener el suyo |
| `numero_partida_actual` | Se mantiene, o pasa a `secuencias` |
| `tasa_impuesto` | Queda obsoleta: la reemplaza `impuestos` con un valor predeterminado |
| `plantilla_plan_cuentas` | Nueva |
| `precios_incluyen_isv` | Nueva. Hoy está en el código y sin definir |
| `metodo_costeo` | Nueva |
| `usa_cajas` | Nueva |

**`configuracion_fiscal`:** pasa a ser una fila por punto de emisión y tipo de documento (4.1).

**`plan_cuentas` y `cuentas_sistema`:**

- `plan_cuentas` pasa a ser un árbol.
- La nueva `cuentas_sistema(clave, cuenta_id, tipo_requerido)` es la **determinación de cuentas** de Andeliza. Equivale a la *G/L Account Determination* de SAP, a las cuentas por defecto de la compañía en ERPNext (validadas por tipo) y a los grupos contables de Business Central.
- Separarla de `plan_cuentas` permite reasignar una clave sin tocar el catálogo.
- Solo cambia una función: `cuenta_por_clave`.

### 5.7 Períodos y cierre anual

- **`periodos_contables`:** columnas `anio`, `mes`, `estado` (abierto o cerrado), `cerrado_por` y `cerrado_en`.
  - `crear_partida` rechaza fechas de un período cerrado. Como todo documento pasa por esa función, **el bloqueo se aplica en un solo lugar**: es la ventaja de la arquitectura actual.
  - Reabrir exige ser administrador y dar un motivo, y queda en la auditoría, como la autorización y el registro de cambios de SAP.
  - Más adelante se puede ofrecer un bloqueo irreversible después de declarar, como el *hard lock* de Odoo.
- **Lista de cierre de mes** (al estilo de NetSuite). Cerrar exige que:
  - la depreciación del mes esté corrida;
  - las cajas estén cerradas;
  - la conciliación bancaria esté hecha;
  - el kardex cuadre con Inventario;
  - no queden documentos en borrador con fecha del mes.
- **Cierre anual:** `cerrar_ejercicio(anio)` genera un asiento de cierre (origen `cierre`) que salda las cuentas de ingreso y gasto contra 3302, y después pasa 3302 a 3301. Se genera para que el contador lo revise antes de confirmarlo, como Business Central (*Close Income Statement*) y ERPNext (*Period Closing Voucher*).
- **Balance general:** pasa a mostrar «Utilidades acumuladas» y «Resultado del ejercicio» por separado. Hoy el resultado se calcula con toda la historia ([models/contabilidad.js:223](../models/contabilidad.js#L223)).

---

## 6. Roadmap por fases

| Fase | Qué incluye | Depende de | Esfuerzo | Valor para el negocio |
|---|---|---|---|---|
| **A. Cimientos (hecha, 29-dic-2026)** | • Herramienta de migraciones con registro, línea base, candado y `--sesion` ([ADR 006](decisiones/006-herramienta-de-migraciones.md)). <br>• `functions.sql` dividido en `db/funciones/`. <br>• `CURRENT_DATE` → `hoy_negocio()` en el CAI. <br>• Parámetros con historial ([ADR 007](decisiones/007-parametros-con-historial.md)). <br>• `/salud` detecta el esquema desfasado. <br>• Prueba de compatibilidad con el código publicado | — | S/M | Cada módulo nuevo se instala igual en todas las bases, y el código publicado sigue funcionando entre migrar y publicar |
| **B1. Factura SAR conforme** | • Establecimientos, puntos de emisión y catálogo de tipos de documento; numeración de 16 dígitos. <br>• Impuestos por línea con la tasa de `parametros`, copiada al detalle. <br>• PDF con desglose y total en letras. <br>• Precios con ISV incluido como parámetro del negocio. <br>• Documento fiscal extensible para la facturación electrónica | A | M/L | Facturas válidas ante el SAR |
| **B2. Compras con ISV separado** | • Compra directa con base e ISV separados (el ISV deja de ir al costo). <br>• Número de documento y CAI del proveedor. <br>• Anulación de compras. <br>• Crédito fiscal en gastos. <br>• Reporte mensual de ISV y exportación a texto | B1 | S/M | ISV neto correcto. Costo de inventario sin ISV |
| **C. Núcleo contable** (semanas 10–14) | • Plan HN-PYME y `cuentas_sistema`. <br>• Inicialización automática y saldos iniciales. <br>• Períodos y cierre anual. <br>• Cuentas bancarias y transferencias. <br>• Cierre de caja. <br>• Límite de crédito | B | M+M (4–5 semanas) | Estados financieros presentables con NIIF para las PYMES. Control del efectivo diario |
| **D. Inventario** (semanas 15–17) | • Kardex y almacén predeterminado. <br>• Ajustes con motivo. <br>• Conteo físico. <br>• Cuadre entre libro y existencias como control de cierre | C | M (3 semanas) | Saber por qué cambió el stock. Mermas visibles |
| **E. Compras y devoluciones** (semanas 18–23) | • Orden de compra y recepción con cuenta puente. <br>• Factura contra recepción. <br>• Devoluciones al proveedor. <br>• Notas de crédito a clientes. <br>• Conciliación bancaria | B, D | L (5–6 semanas) | Pedido, recibido y facturado bajo control. Devoluciones parciales sin anular la venta |
| **F. Crecimiento** (según demanda) | • Varios almacenes y sucursales (L). <br>• CRM ligero (M). <br>• Activos fijos (M). <br>• Planilla contable (S/M). <br>• Ensamble (S/M). <br>• Facturación electrónica cuando exista la especificación (L) | D, E | 3–5 meses | Según el cliente |

**Total del núcleo (A a E): unas 23 semanas de una persona.** Fase A: la fase B se dividió en B1 y B2 para tener una parada antes de siete semanas; el orden es A → B1 → B2 → C → D → E. Cada fase cierra con:

- pruebas automatizadas y una prueba de mutación de sus funciones críticas, como en las semanas 7 a 10;
- migración aplicada en desarrollo y verificada antes de producción;
- manual y bitácora actualizados.

```mermaid
flowchart LR
  A["A. Cimientos (hecha)"] --> B["B1 y B2. Cumplimiento fiscal"]
  B --> C["C. Núcleo contable"]
  C --> D["D. Inventario con kardex"]
  B --> E["E. Compras y devoluciones"]
  D --> E
  D --> F1["F. Almacenes y sucursales"]
  E --> F2["F. Activos fijos"]
  C --> F3["F. Planilla contable"]
  B --> F4["F. CRM ligero"]
  B --> F5["F. Facturación electrónica"]
```

---

## 7. Riesgos y decisiones pendientes

### 7.1 Riesgos y mitigación

| # | Riesgo | Tipo | Probabilidad | Impacto | Mitigación |
|---|---|---|---|---|---|
| 1 | Una instancia caída sin que nadie actúe | Operación | Media | Alto | Alerta a una persona por Telegram, con el bot y `alertasService` que ya existen. Revisar el plan de Supabase y Vercel de cada cliente (el costo por cliente está en el [ADR 002](decisiones/002-una-instancia-por-cliente.md)). Procedimiento de recuperación en [operacion.md](operacion.md) |
| 2 | Bases desfasadas por migraciones manuales en N bases | Técnico | Media (Fase A) | Alto | **Mitigado en la Fase A:** herramienta con registro y checksum, la misma cadena en pruebas, CI y bases reales, `/salud` que detecta el desfase y `npm run test:compat`. Queda la deuda del despliegue manual ([ADR 006](decisiones/006-herramienta-de-migraciones.md)) |
| 3 | Facturas actuales fuera de formato (Las Flores) | Legal | Alta | Alto | La fase B va primero. Validar con un contador. Las facturas ya emitidas se conservan como se emitieron |
| 4 | Calendario desconocido de la facturación electrónica (Acuerdo 739-2026) | Legal | Media | Alto | Documento fiscal extensible. Seguir las publicaciones del SAR. No construir antes de la especificación |
| 5 | Diferencias acumuladas entre libro y existencias al pasar al kardex (por las ediciones directas de stock) | Datos | Alta | Medio | Movimiento inicial igual al stock actual. La diferencia se registra como ajuste explícito, aprobado por el contador del cliente. Reporte antes y después |
| 6 | Regresiones en `crear_venta`, la función más crítica | Técnico | Media | Alto | 494 pruebas y prueba de mutación. Pruebas de invariantes nuevas (stock = kardex, cuadre de partida, numeración) |
| 7 | Cambios legales anuales (planilla, ISR, salario mínimo) | Legal | Alta | Medio | Dejar fuera el cálculo legal. Parámetros como datos, con su fuente |
| 8 | Procesos pesados en serverless (cierre anual, depreciación, kardex) | Técnico | Media | Medio | Procesos dentro de funciones de la base, en una sola llamada. Índices por producto y fecha. Paginación, como ya tiene el libro |
| 9 | Tablas nuevas expuestas por la Data API de Supabase | Seguridad | Media | Alto | Seguridad por filas y `REVOKE` en cada migración. La prueba existente falla si falta |
| 10 | Datos sensibles de empleados (identidad, salario) | Privacidad | Media | Alto | Permisos propios, fuera de las exportaciones generales. Actualizar el aviso de privacidad y la [seguridad](seguridad.md) |
| 11 | Un solo desarrollador | Negocio | Alta | Alto | ADR, documentación y pruebas, que ya son fuertes. No sumar infraestructura nueva |
| 12 | Construir sin validar con los clientes | Negocio | Alta | Medio | Validar cada fase con JCL Sport y Las Flores antes de construirla, como se hizo con las hipótesis H1 a H3 |
| 13 | El contador del cliente no acepta el plan de cuentas | Negocio | Media | Medio | Plantilla editable (5.5), validación previa y mapeo con el catálogo que ya use |

### 7.2 Decisiones arquitectónicas antes de codificar

| # | Decisión | Recomendación y motivo |
|---|---|---|
| D-1 | Una instancia por cliente o multi-tenant | **Mantener una instancia por cliente** ([ADR 002](decisiones/002-una-instancia-por-cliente.md)) y revisarlo cerca de las 10 instancias, el umbral del propio ADR. Pasar a multi-tenant hoy obliga a agregar el negocio a más de 27 tablas y a todas las funciones de dinero y stock, justo donde un error es más caro. Lo urgente es la herramienta de migraciones, no la tenencia compartida |
| D-2 | Contabilidad en la misma transacción, separada o por eventos | **Misma transacción, como hoy.** El documento y su asiento se guardan juntos o no se guarda nada, que es la garantía principal del sistema. Los cinco ERP contabilizan al confirmar el documento. Odoo 19 movió la valoración de inventario a la factura y al cierre por claridad del mayor, pero el volumen de Andeliza no lo exige. Sin colas ni bus de eventos |
| D-3 | Stock como columna o kardex como fuente | **El kardex es la fuente.** La columna `stock` queda como caché, que actualiza un trigger en la misma transacción y que está protegida contra escrituras directas |
| D-4 | Momento del costo de ventas | **Al vender, como hoy.** En el POS la venta es la entrega, igual que SAP, NetSuite y ERPNext, que lo registran al entregar |
| D-5 | Método de costeo | **Promedio ponderado móvil, como hoy**, congelado después del primer movimiento. Es el método por defecto de NetSuite ([Costing Methods](https://docs.oracle.com/en/cloud/saas/netsuite/ns-online-help/section_N2191818.html)) |
| D-6 | Dónde viven las reglas | **En PostgreSQL, con una función por transición**, siguiendo las 41 funciones actuales. `functions.sql` se divide por módulo y se carga con la herramienta de migraciones |
| D-7 | Determinación de cuentas | Tabla **`cuentas_sistema`** separada del plan. Más adelante, si hiciera falta, una excepción por categoría de producto (como los grupos de artículo de ERPNext) |
| D-8 | Numeración | Tabla `secuencias` para los documentos internos. La numeración fiscal va por punto de emisión y tipo de documento |
| D-9 | Impuestos y precios | Impuesto por línea, con la tasa copiada al detalle. **Que los precios incluyan o no el ISV lo decide el negocio, y se guarda en la base** (hoy es una opción global sin definir). *Decisión de producto pendiente: ¿con ISV incluido por defecto?* |
| D-10 | Integración con el SAR | Exportación a texto ya (art. 53, num. 5). La API, cuando exista la especificación |

### 7.3 Qué no hacer, y por qué

- **No construir un cálculo legal de planilla.** Los parámetros cambian cada año por instrumentos distintos, varios sin fuente oficial accesible, y ningún ERP de referencia la trae para Honduras.
- **No pasar a multi-tenant ahora** (D-1).
- **No adoptar el `l10n_hn` de Odoo como plan de cuentas:** 34 cuentas, propiedad, planta y equipo como activo corriente, y sin inventario ni ISV 18 %.
- **No renumerar las 23 cuentas existentes.** Hay partidas que las usan, y las funciones las buscan por clave.
- **No dejar editar el stock desde la ficha del producto** una vez exista el kardex.
- **No construir la facturación electrónica** antes de que el SAR publique el formato técnico y la API.
- **No borrar ni editar documentos confirmados.** El [ADR 003](decisiones/003-anulacion-por-contrapartida.md) se extiende a todos los documentos nuevos.
- **No construir MRP, proyectos, servicio técnico, varias monedas contables, consolidación ni comercio electrónico.** No hay demanda validada y cada uno es un producto aparte.
- **No introducir microservicios, colas ni bus de eventos.** Hay un solo desarrollador, Vercel es serverless y la atomicidad de PostgreSQL es la principal garantía.
- **No mover reglas de dinero o stock a Node.** La base no debe aceptar estados inválidos aunque el servidor falle.
- **No volver a correr `functions.sql` completo en bases en uso** hasta quitarle el inicio automático. *(Fase A: ya no existe; las funciones de `db/funciones/` se reaplican sin ese riesgo.)*

### 7.4 Dónde este plan contradice el código o la documentación actual

1. **Resuelto en la Fase A: la visión se actualizó** ([ADR 009](decisiones/009-alcance-despues-de-la-1-0.md)). Lo que decía: **[Visión, §6](vision.md), «fuera del alcance definitivo».** Incluye bodegas y sucursales, planillas, conciliación bancaria y envío electrónico de facturas. Este plan propone:
   - la conciliación bancaria como núcleo;
   - las bodegas en la fase F;
   - preparar la facturación electrónica, que ya es ley desde el 6-ene-2027, aunque con gradualidad.
   
   La planilla sigue fuera, salvo la planilla contable.
2. **Resuelto en la Fase A.** **[Visión, §6](vision.md), «fuera del alcance por ahora».** Todavía lista «Métodos de pago diferenciados» y «ventas anuladas», que existen desde la semana 6. El documento está desactualizado.
3. **Resuelto en la Fase A:** el inicio automático de `functions.sql` se quitó al dividirlo en `db/funciones/`. Queda el botón «Iniciar contabilidad», que la fase C reemplaza.
4. **`cuenta_efectivo` y `cuenta_metodo_pago`** ([db/funciones/30_contabilidad.sql:36](../db/funciones/30_contabilidad.sql#L36), [210](../db/funciones/30_contabilidad.sql#L210)). Solo admiten «caja» y «bancos» con una asignación fija, lo que impide tener varias cuentas bancarias y varias cajas.
5. **[controllers/inventario.js:169](../controllers/inventario.js#L169) y [models/productos.js:157](../models/productos.js#L157).** Permiten editar el stock, lo que contradice el kardex.
6. **`registrar_compra` y `registrar_gasto`.** Cargan el total, con el ISV incluido, al inventario o al gasto, lo que contradice el crédito fiscal.
7. **`partirNumero` ([utils/documentos.js](../utils/documentos.js)) y `v_cxc`.** Suponen el formato `CAI-NNNNNNNN`. Deben aceptar también el de 16 dígitos.
8. **[ADR 003](decisiones/003-anulacion-por-contrapartida.md), «la anulación es total».** Las notas de crédito lo amplían, no lo reemplazan.
9. **En parte resuelto en la Fase A:** la lista de tasas y la tasa de fábrica salieron de `client.config.js` y viven en `parametros`. Queda `impuestoIncluidoEnPrecio`, que [models/ventas.js](../models/ventas.js) lee y nadie define: pasa a `parametros` en la fase B1 (D-9).

### 7.5 Decisiones que te corresponden (o a un contador)

1. **Estado contable de JCL Sport y Las Flores:** ¿qué valor tiene `contabilidad_inicio` en cada base? Hay que mirarlo antes de la fase C.
2. **Formato de factura y plan HN-PYME:** validarlos con un contador antes de las fases B y C.
3. **Precios: decidido por el autor el 29-dic-2026:** con ISV incluido por defecto, configurable por negocio y con historial (D-9, fase B1).
4. **Plan de Supabase y Vercel por cliente:** un proyecto gratuito se pausa por inactividad; conviene decidir qué plan lleva cada cliente en producción.
5. **Almacenes:** ¿algún cliente actual tiene bodega o una segunda tienda? Define si la fase F empieza por ahí.
6. **Acuerdo 739-2026:** ¿pedir el texto oficial al SAR o a un asesor? El texto oficial no se encontró en línea.

---

## 8. Referencias oficiales consultadas

El informe consolidado (`reports/ERPs de referencia para Andeliza.md`) contiene las 377 URL. Aquí van las que sostienen este documento.

**SAP Business One 10.0 (help.sap.com)**

- [Main Menu: Modules Tab](https://help.sap.com/docs/SAP_BUSINESS_ONE/68a2e87fb29941b5bf959a184d9c6727/4510027ecf465d7ae10000000a11466f.html?version=10.0)
- [Sales Process in SAP Business One](https://help.sap.com/docs/SAP_BUSINESS_ONE/68a2e87fb29941b5bf959a184d9c6727/450a574437ca1f2ce10000000a1553f6.html?version=10.0)
- [G/L Account Determination: Inventory Tab](https://help.sap.com/docs/SAP_BUSINESS_ONE/68a2e87fb29941b5bf959a184d9c6727/4506b8ab7d720487e10000000a155369.html?version=10.0)
- [Perpetual Inventory: A/P Invoice Based on a Goods Receipt PO](https://help.sap.com/docs/SAP_BUSINESS_ONE/87e1767ca7584b8f8d60775347637b07/9c65d06b0bf342fbb0dac94ec31f287e.html?version=10.0)
- [Business Partner Master Data](https://help.sap.com/docs/SAP_BUSINESS_ONE/68a2e87fb29941b5bf959a184d9c6727/4070cd76b9ad4839b66aca0e450780d3.html?version=10.0)
- [Chart of Accounts](https://help.sap.com/docs/SAP_BUSINESS_ONE/68a2e87fb29941b5bf959a184d9c6727/4510c6960b9941dfe10000000a1553f6.html?version=10.0)
- [Create New Company Window](https://help.sap.com/docs/SAP_BUSINESS_ONE/68a2e87fb29941b5bf959a184d9c6727/4506b9707d720487e10000000a155369.html?version=10.0)
- [Company Details: Basic Initialization Tab](https://help.sap.com/docs/SAP_BUSINESS_ONE/68a2e87fb29941b5bf959a184d9c6727/4507edb6ae742461e10000000a1553f7.html?version=10.0)
- [Locking Posting Periods](https://help.sap.com/docs/SAP_BUSINESS_ONE/68a2e87fb29941b5bf959a184d9c6727/4506daa5d8696c30e10000000a114a6b.html?version=10.0)
- [Working with Fixed Assets](https://help.sap.com/docs/SAP_BUSINESS_ONE/68a2e87fb29941b5bf959a184d9c6727/4601c34d43d741b2e10000000a11466f.html?version=10.0)
- [Depreciation Run](https://help.sap.com/docs/SAP_BUSINESS_ONE/68a2e87fb29941b5bf959a184d9c6727/45fe522596255f4be10000000a114a6b.html?version=10.0)
- [Creating Purchase Requests](https://help.sap.com/docs/SAP_BUSINESS_ONE/68a2e87fb29941b5bf959a184d9c6727/14a253c317644071ba0b32679a147874.html?version=10.0)
- [Inventory Counting](https://help.sap.com/docs/SAP_BUSINESS_ONE/68a2e87fb29941b5bf959a184d9c6727/062b155358d8ff07e10000000a423f68.html?version=10.0)
- [Inventory Transfer](https://help.sap.com/docs/SAP_BUSINESS_ONE/68a2e87fb29941b5bf959a184d9c6727/452364ea9e152b31e10000000a1553f7.html?version=10.0)
- [Localization-Specific Information (índice)](https://help.sap.com/docs/SAP_BUSINESS_ONE/68a2e87fb29941b5bf959a184d9c6727/f3eeea735772431dbfddbe821a229034.html?version=10.0)

**Oracle NetSuite**

- [NetSuite GBU Cloud Services – Service Descriptions v121526](https://www.oracle.com/a/ocom/docs/netsuite-cloud-services-sd.pdf)
- [Accounting for Received Purchase Orders](https://docs.oracle.com/en/cloud/saas/netsuite/ns-online-help/section_N2408991.html)
- [Vendor/Purchase Transaction GL Impact](https://docs.oracle.com/en/cloud/saas/netsuite/ns-online-help/section_N1461991.html)
- [Sales Transaction GL Impact](https://docs.oracle.com/en/cloud/saas/netsuite/ns-online-help/section_N1459773.html)
- [Customer Transaction GL Impact](https://docs.oracle.com/en/cloud/saas/netsuite/ns-online-help/section_N1460914.html)
- [Year-End Closing](https://docs.oracle.com/en/cloud/saas/netsuite/ns-online-help/section_N1457773.html)
- [Using the Period Close Checklist](https://docs.oracle.com/en/cloud/saas/netsuite/ns-online-help/section_N1455781.html)
- [Feature-Specific, System-Generated Accounts](https://docs.oracle.com/en/cloud/saas/netsuite/ns-online-help/bridgehead_4078513386.html)
- [Costing Methods](https://docs.oracle.com/en/cloud/saas/netsuite/ns-online-help/section_N2191818.html)
- [Understanding Leads, Prospects, and Customers](https://docs.oracle.com/en/cloud/saas/netsuite/ns-online-help/section_N394436.html)
- [Countries Supported for Tax Rate Updates in the SuiteTax Engine](https://docs.oracle.com/en/cloud/saas/netsuite/ns-online-help/article_0723015941.html)

**Microsoft Dynamics 365 Business Central (learn.microsoft.com)**

- [Business functionality supported by Business Central](https://learn.microsoft.com/en-us/dynamics365/business-central/across-business-functionality)
- [Dynamics 365 Licensing Guide (diciembre de 2026)](https://cdn-dynmedia-1.microsoft.com/is/content/microsoftcorp/microsoft/bade/documents/products-and-services/en-us/bizapps/Dynamics365LicensingGuide.pdf)
- [Set Up Posting Groups](https://learn.microsoft.com/en-us/dynamics365/business-central/finance-posting-groups)
- [Expected cost posting](https://learn.microsoft.com/en-us/dynamics365/business-central/design-details-expected-cost-posting)
- [Specify posting periods](https://learn.microsoft.com/en-us/dynamics365/business-central/finance-how-specify-posting-periods)
- [Close Years and Periods](https://learn.microsoft.com/en-us/dynamics365/business-central/year-close-years-periods)
- [Create new companies](https://learn.microsoft.com/en-us/dynamics365/business-central/about-new-company)
- [Acquire fixed assets](https://learn.microsoft.com/en-us/dynamics365/business-central/fa-how-acquire)
- [Depreciate or amortize fixed assets](https://learn.microsoft.com/en-us/dynamics365/business-central/fa-how-depreciate-amortize)
- [Manage fixed assets](https://learn.microsoft.com/en-us/dynamics365/business-central/fa-manage)
- [Country/regional availability and supported languages](https://learn.microsoft.com/en-us/dynamics365/business-central/dev-itpro/compliance/apptest-countries-and-translations)

**Odoo (odoo.com y github.com/odoo/odoo)**

- [Odoo Editions](https://www.odoo.com/page/editions)
- [Fiscal localizations (19.0)](https://www.odoo.com/documentation/19.0/applications/finance/fiscal_localizations.html)
- [Accounting: Get started (19.0)](https://www.odoo.com/documentation/19.0/applications/finance/accounting/get_started.html)
- [Inventory valuation cheat sheet (19.0)](https://www.odoo.com/documentation/19.0/applications/inventory_and_mrp/inventory/inventory_valuation/cheat_sheet.html)
- [Purchase: Control policies (19.0)](https://www.odoo.com/documentation/19.0/applications/inventory_and_mrp/purchase/manage_deals/control_bills.html)
- [Point of Sale: Workflow (19.0)](https://www.odoo.com/documentation/19.0/applications/sales/point_of_sale/use.html)
- [Payroll (19.0)](https://www.odoo.com/documentation/19.0/applications/hr/payroll.html)
- [point_of_sale/models/pos_session.py (19.0)](https://github.com/odoo/odoo/blob/19.0/addons/point_of_sale/models/pos_session.py)
- [account/models/company.py (19.0)](https://github.com/odoo/odoo/blob/19.0/addons/account/models/company.py)
- [l10n_hn: account.account-hn.csv (19.0)](https://github.com/odoo/odoo/blob/19.0/addons/l10n_hn/data/template/account.account-hn.csv)
- [l10n_hn: account.tax-hn.csv (19.0)](https://github.com/odoo/odoo/blob/19.0/addons/l10n_hn/data/template/account.tax-hn.csv)

**ERPNext y Frappe HR (docs.frappe.io y github.com/frappe)**

- [modules.txt v16](https://github.com/frappe/erpnext/blob/version-16/erpnext/modules.txt)
- [Accounting Entries](https://docs.frappe.io/erpnext/accounting-entries)
- [Perpetual Inventory](https://docs.frappe.io/erpnext/perpetual-inventory)
- [Chart of Accounts](https://docs.frappe.io/erpnext/chart-of-accounts)
- [Chart of Accounts Importer](https://docs.frappe.io/erpnext/chart-of-accounts-importer)
- [Period Closing Voucher](https://docs.frappe.io/erpnext/period-closing-voucher)
- [Accounting Period](https://docs.frappe.io/erpnext/accounting-period)
- [POS Workflows](https://docs.frappe.io/erpnext/pos-workflows)
- [Material Request](https://docs.frappe.io/erpnext/material-request)
- [Lead](https://docs.frappe.io/erpnext/lead)
- [Asset Depreciation](https://docs.frappe.io/erpnext/asset-depreciation)
- [Selling an Asset](https://docs.frappe.io/erpnext/selling-an-asset)
- [Payroll Entry (Frappe HR)](https://docs.frappe.io/hr/payroll-entry)
- [README de Frappe HR v16](https://github.com/frappe/hrms/blob/version-16/README.md)
- [company.py v16](https://github.com/frappe/erpnext/blob/version-16/erpnext/setup/doctype/company/company.py)
- [hn_cuentas_plantilla.json (no verificado)](https://github.com/frappe/erpnext/blob/version-16/erpnext/accounts/doctype/account/chart_of_accounts/unverified/hn_cuentas_plantilla.json)

**Honduras: fuentes oficiales**

- [IFRS Foundation: perfil de Honduras](https://www.ifrs.org/content/dam/ifrs/publications/jurisdictions/pdf-profiles/honduras-ifrs-profile.pdf)
- [JUNTEC: Resolución JTNCA 074-12/2019](https://juntec.org.hn/wp-content/uploads/2021/09/Resolucion-JTNCA-074-12-2019.pdf)
- [JUNTEC: Modelo de estados financieros NIIF para las PYMES](https://juntec.org.hn/wp-content/uploads/2024/12/Modelo-EF-NIIF-PYME-Oficial-JUNTEC.pdf)
- [Acuerdo 481-2017, Reglamento del Régimen de Facturación (La Gaceta 34,413; texto alojado por RSM)](https://www.rsm.global/honduras/sites/default/files/media/acuerdo-481-2017-facturacion.pdf)
- [Reglamento de la Ley del ISR (eRegulations)](https://honduras.eregulations.org/media/HondurasRreglamentoLISR.pdf)
- [Decreto 48-2024 (IHSS, IVM)](https://www.tsc.gob.hn/web/leyes/Decreto-48-2024.pdf)
- [Acuerdo SETRASS-233-2026 (salario mínimo 2026–2027)](https://tsc.gob.hn/web/leyes/Acuerdo-SETRASS-233-2026.pdf)
- [Acuerdo SAR-01-2026 (tabla de ISR 2026)](https://www.tsc.gob.hn/web/leyes/Acuerdo-SAR-01-2026.pdf)

**Honduras: fuentes secundarias (marcadas así en el texto)**

- [Consortium Legal: Acuerdo 739-2026, facturación electrónica](https://consortiumlegal.com/2026/12/14/facturacion-electronica-honduras-acuerdo-739-2026/)
- [PwC: Honduras, other taxes](https://taxsummaries.pwc.com/honduras/corporate/other-taxes)
- [PwC: Honduras, deductions](https://taxsummaries.pwc.com/honduras/corporate/deductions)
- [PwC: Honduras, tax administration](https://taxsummaries.pwc.com/honduras/corporate/tax-administration)
- [Deloitte: Honduras Highlights 2026](https://www.deloitte.com/content/dam/assets-shared/docs/services/tax/2026/dttl-tax-hondurashighlights-2026.pdf)

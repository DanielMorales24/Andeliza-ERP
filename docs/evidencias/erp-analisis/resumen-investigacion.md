# Resumen de la investigación de ERPs de referencia (fase A del análisis)

Respaldo de [`docs/erp-analisis.md`](../../erp-analisis.md). Fue una investigación hecha con IA (Claude, con agentes de búsqueda) el 29 de diciembre de 2026.

Las notas completas por fabricante y el informe consolidado, con 377 URL, **quedaron fuera del repositorio** (`reports/` y `research_notes/`, en `.gitignore`; ver [`docs/operacion.md`](../../operacion.md#13-archivos-locales-que-no-van-al-repositorio)). Aquí queda lo esencial: qué se consultó, con qué regla y cuáles son las fuentes principales. Las 77 referencias que cita el análisis están en su [sección 8](../../erp-analisis.md#8-referencias-oficiales-consultadas).

## Regla de las fuentes

- **Sobre los ERP:** solo documentación oficial del fabricante, es decir ayuda en línea, descripciones contractuales, guías de licenciamiento y código fuente público. Se descartaron blogs, partners y foros. Lo que se leyó solo en el extracto de un buscador quedó marcado.
- **Sobre Honduras:** cada dato quedó marcado como **oficial** o **secundario**.
  - **Oficial:** La Gaceta y sus copias en tsc.gob.hn, JUNTEC, IFRS Foundation y el código del proveedor.
  - **Secundario:** las Big Four, firmas legales, prensa y transcripciones.
- **Si no se encontró fuente, el análisis no lo afirma.**

## Fabricantes y versiones consultadas

| ERP | Versión de referencia | Fuente principal |
|---|---|---|
| SAP Business One | 10.0 SP 2611 (2-nov-2026) | [Ayuda de SAP Business One 10.0](https://help.sap.com/docs/SAP_BUSINESS_ONE/68a2e87fb29941b5bf959a184d9c6727/44c4c1cd7ca22e17e10000000a114a6b.html?version=10.0); [What's New 10.0](https://help.sap.com/docs/SAP_BUSINESS_ONE/9b776934ab784fc2a18ef55e23eff817/3e020b15d47b4837988d3fd8e24415dc.html) |
| Oracle NetSuite | Service Descriptions v121526 (vigente desde el 15-dic-2026) | [NetSuite GBU Cloud Services – Service Descriptions](https://www.oracle.com/a/ocom/docs/netsuite-cloud-services-sd.pdf); Help Center en docs.oracle.com |
| Microsoft Dynamics 365 Business Central | Licensing Guide de diciembre de 2026 | [Dynamics 365 Licensing Guide](https://cdn-dynmedia-1.microsoft.com/is/content/microsoftcorp/microsoft/bade/documents/products-and-services/en-us/bizapps/Dynamics365LicensingGuide.pdf); Microsoft Learn |
| Odoo | 19.0, contrastada con 18.0 y 20.0 | [Documentación de Odoo](https://www.odoo.com/documentation/19.0/); [código de odoo/odoo 19.0](https://github.com/odoo/odoo/tree/19.0/addons) |
| ERPNext | v16 (código v16.64.1, 24-dic-2026) | [docs.frappe.io](https://docs.frappe.io/erpnext); [releases de erpnext](https://github.com/frappe/erpnext/releases) |

**Cuánto se citó por sitio** (del informe completo):

| Sitio | URL citadas |
|---|---|
| help.sap.com | 243 |
| github.com, código de Odoo y ERPNext | 150 |
| docs.frappe.io | 134 |
| docs.oracle.com | 127 |
| learn.microsoft.com | 116 |
| odoo.com | 94 |
| Fuentes de Honduras (tsc.gob.hn, juntec.org.hn, sar.gob.hn y copias) | unas 40 |

## Qué se comparó

- **Módulos por ERP.**
- **Datos maestros:** un tercero con su cuenta de control, y un artículo que decide la contabilidad.
- **Seis procesos de punta a punta:**
  - compras (*procure-to-pay*);
  - ventas (*order-to-cash*);
  - cierre contable (*record-to-report*);
  - personal (*hire-to-retire*);
  - activos (*acquire-to-dispose*);
  - inventario.
- **Asientos automáticos por documento,** incluida la cuenta puente entre la recepción y la factura.
- **Cierre y bloqueo de períodos.**
- **Inicialización contable.**

## Normativa hondureña: fuentes y su estado

| Tema | Dato | Estado de la fuente | Referencia |
|---|---|---|---|
| Marco contable | NIIF para las PYMES, adoptada por JTNCA 001/2010; la pyme privada puede optar | Oficial | [IFRS profile Honduras](https://www.ifrs.org/content/dam/ifrs/publications/jurisdictions/pdf-profiles/honduras-ifrs-profile.pdf); [JUNTEC Res. 074-12/2019](https://juntec.org.hn/wp-content/uploads/2021/09/Resolucion-JTNCA-074-12-2019.pdf) |
| Marco contable | Modelo de estados financieros, sin catálogo de cuentas | Oficial | [Modelo EF NIIF PYME de JUNTEC](https://juntec.org.hn/wp-content/uploads/2024/12/Modelo-EF-NIIF-PYME-Oficial-JUNTEC.pdf) |
| Catálogo | Catálogo de cuentas oficial para pymes | **No encontrado** | — |
| Catálogo | `l10n_hn` de Odoo: 34 cuentas, ISV 15 % | Oficial del proveedor (no normativo) | [account.account-hn.csv (19.0)](https://github.com/odoo/odoo/blob/19.0/addons/l10n_hn/data/template/account.account-hn.csv) |
| Facturación | CAI, rango, fecha límite, número de 16 dígitos, RTN, desglose y art. 53 | Oficial (La Gaceta, copia de RSM) | [Acuerdo 481-2017](https://www.rsm.global/honduras/sites/default/files/media/acuerdo-481-2017-facturacion.pdf) |
| Factura electrónica | Acuerdo 739-2026, vigente desde el 6-ene-2027 | Secundaria; **texto oficial no encontrado** | [Consortium Legal, 14-dic-2026](https://consortiumlegal.com/2026/12/14/facturacion-electronica-honduras-acuerdo-739-2026/) |
| ISV | 15 % general y 18 % especial (Decreto 278-2013) | **Secundaria.** El texto oficial del TSC muestra el 12 % y el 15 % anteriores a 2014 | [PwC, Other taxes](https://taxsummaries.pwc.com/honduras/corporate/other-taxes); [Ley del ISV (TSC)](https://www.tsc.gob.hn/web/leyes/LEY_DE_IMPUESTO_SOBRE_VENTA.pdf) |
| Depreciación fiscal | Línea recta | Oficial | [Reglamento de la LISR](https://honduras.eregulations.org/media/HondurasRreglamentoLISR.pdf) |
| Depreciación fiscal | Tabla de porcentajes por clase | **No encontrada** (PwC da tasas secundarias) | [PwC, Deductions](https://taxsummaries.pwc.com/honduras/corporate/deductions) |
| IHSS | IVM 3.5, 2.5 y 0.5 %; techos de 2024 y 2025 | Oficial | [Decreto 48-2024](https://www.tsc.gob.hn/web/leyes/Decreto-48-2024.pdf) |
| IHSS | Techo de 2026 | **No encontrado** en fuente oficial | — |
| Salario mínimo | Tablas de 2026 y 2027 | Oficial | [Acuerdo SETRASS-233-2026](https://tsc.gob.hn/web/leyes/Acuerdo-SETRASS-233-2026.pdf) |
| ISR de asalariados | Tabla de 2026 | Oficial | [Acuerdo SAR-01-2026](https://www.tsc.gob.hn/web/leyes/Acuerdo-SAR-01-2026.pdf) |

## Para qué se usó

- **El análisis:** la matriz de brechas, el alcance, el diseño de los módulos, el plan de cuentas «HN-PYME» y el roadmap ([`erp-analisis.md`](../../erp-analisis.md)).
- **Las fuentes de las tasas del ISV** que siembra la migración 12 ([ADR 007](../../decisiones/007-parametros-con-historial.md)). Quedan marcadas como secundarias y pendientes de validación por un contador.

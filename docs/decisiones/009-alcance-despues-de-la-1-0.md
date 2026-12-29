# ADR 009: qué queda fuera del alcance después de la versión 1.0, y qué se prepara sin construir

- **Estado:** aceptada
- **Fecha de la decisión:** 29 de diciembre de 2026
- **Relacionada con:** [ADR 002](002-una-instancia-por-cliente.md), [ADR 008](008-diseno-para-escalar.md), [`docs/vision.md`](../vision.md), [`docs/erp-analisis.md`](../erp-analisis.md) (secciones 3.4 y 7.3)

## Contexto

La versión de la semana 10 (etiqueta `semana-10`) cerró el alcance del proyecto de graduación. El plan post-1.0 del [análisis](../erp-analisis.md) lleva a Andeliza hacia un ERP completo, y no todo lo que traen los ERP de referencia conviene construirlo. La [visión](../vision.md) tenía una lista «fuera del alcance definitivo» que el análisis contradice en parte: la conciliación bancaria y las bodegas entran al plan, y la facturación electrónica ya es ley.

## Decisión del autor

**Fuera del alcance:**

| Qué | Por qué |
|---|---|
| **Varias empresas en una sola base (multi-tenant)** | Se mantiene una instancia por cliente ([ADR 002](002-una-instancia-por-cliente.md)) y se revisa cerca de las 10 instancias. Pasar a multi-tenant obliga a agregar la empresa a más de 27 tablas y a todas las funciones de dinero y stock. Lo urgente era la herramienta de migraciones ([ADR 006](006-herramienta-de-migraciones.md)) |
| **Contabilidad en varias monedas y consolidación** | Una pyme hondureña reporta en lempiras. El tipo de cambio de referencia ya existe para informar |
| **Proyectos y servicio técnico** | Están orientados a empresas de servicios profesionales, y ningún cliente actual los pide |
| **Cálculo legal de la planilla** (IHSS, RAP, INFOP, ISR) | Sus parámetros cambian cada año por instrumentos distintos, varios sin fuente oficial accesible. Ningún ERP de referencia la trae para Honduras. Solo se hará una **planilla contable**, que registra y contabiliza montos calculados fuera, con sus parámetros en la tabla de parámetros ([ADR 007](007-parametros-con-historial.md)) |
| **Manufactura con MRP** | Ningún cliente fabrica. Los kits y el ensamble previo cubren el caso real |
| **Comercio electrónico y aplicación nativa** | Son productos aparte. La aplicación instalable de la semana 9 cubre el uso en el celular |

**Se prepara pero no se construye todavía: la facturación electrónica** (Acuerdo 739-2026, vigente desde el 6-ene-2027, con un calendario gradual que el SAR no ha publicado para las facturas).

- El documento fiscal de la fase B1 nace con campos para el código de autorización, la firma, el XML y el estado de transmisión.
- El envío se construye cuando el SAR publique la especificación técnica.
- Queda como deuda en la bitácora de cada fase hasta entonces.

**Lo que entra al plan y antes estaba fuera** (la [visión](../vision.md) se actualiza en la Fase A):

- **La conciliación bancaria simple:** fase E.
- **Varios almacenes y sucursales:** se diseñan desde el kardex de la fase D y se activan cuando un cliente lo pida.

## Alternativas consideradas

| Alternativa | Por qué no se eligió |
|---|---|
| **Construir ya la facturación electrónica con un formato supuesto** | Sin la especificación del SAR se construiría dos veces |
| **Calcular la planilla con parámetros en tabla** | Aun con los parámetros en tabla, el software asumiría la responsabilidad legal del cálculo, con fuentes que se contradicen. La planilla contable da el asiento sin esa responsabilidad |

## Consecuencias

- **Cada fase se concentra en lo que la ley y los clientes piden.**
- **Si un cliente pide algo de esta lista,** se escribe un ADR nuevo que reemplace a este en ese punto, con la demanda validada.

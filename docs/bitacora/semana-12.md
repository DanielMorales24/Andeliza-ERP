# Bitácora de la semana 12: facturación conforme al SAR

**Periodo:** 30 de diciembre de 2026  ·  **Rama:** `feature/erp-fase-b1-factura-sar`

**Meta.** Que una factura con CAI lleve lo que piden los artículos 10 y 11 del Acuerdo 481-2017, y que el ISV se calcule, se contabilice y se reporte por tasa. Sin cambiarle un centavo a lo que JCL Sport y Las Flores ya vendieron.

## Qué hicimos

- **Numeración del SAR.** La factura pasa de `CAI-00000001` a los 16 dígitos, con establecimiento, punto de emisión y tipo de documento. Cada punto tiene su CAI. Lo que decía la factura al emitirse queda copiado en un documento fiscal que no se edita.
- **ISV por producto.** Cada producto lleva su impuesto, y la venta guarda la base y el ISV de cada línea y de cada tasa. Se agregaron las ventas a clientes exonerados y el tope de L 10,000 para consumidor final.
- **Factura fiscal o comprobante interno.** Un negocio con CAI activo elige en la caja, y la fiscal viene marcada. También decide si sus internos cobran ISV.
- **Factura en PDF** con el desglose por tasa, los datos del emisor y los del cliente exonerado.
- **Compras con factura del proveedor.** Si trae CAI, el ISV va a crédito fiscal y no al costo. Una compra mal registrada ya se puede anular.
- **Reporte de ISV del mes,** en PDF y en CSV, comparado con el libro diario.

En el camino corregí un error que ya existía: en *Movimientos*, los totales sumaban también lo anulado.

## Decisiones técnicas

| Decisión | Alternativas | Por qué |
|---|---|---|
| Un CAI vencido, agotado o que falta rechaza la venta ([ADR 010](../decisiones/010-numeracion-sar-y-cai.md)) | Pasar a comprobante interno | El cliente se llevaría un papel que no es factura sin que nadie lo note |
| El documento fiscal es una tabla aparte, con copia de los datos ([ADR 011](../decisiones/011-documento-fiscal.md)) | Leer los datos actuales al reimprimir | Si el negocio se muda, sus facturas viejas no pueden cambiar de dirección |
| El régimen es del negocio y el impuesto es del producto ([ADR 012](../decisiones/012-regimen-fiscal-e-impuestos.md)) | Marcar como exentos los productos de un negocio no registrado | JCL Sport no cobra ISV porque no es contribuyente, no porque sus productos sean exentos |
| El ISV se redondea una vez por tasa y se reparte entre las líneas ([ADR 013](../decisiones/013-isv-por-linea-y-por-tasa.md)) | Redondear cada línea | La suma de líneas redondeadas se aleja del 15 % |
| Fiscal e interna conviven, y elegir interna queda en la auditoría ([ADR 014](../decisiones/014-facturacion-dual.md)) | Que un negocio con CAI solo pueda emitir facturas | Lo pide la operación de los clientes. La parte legal queda en manos del contador |
| Solo da crédito fiscal una compra con número y CAI ([ADR 015](../decisiones/015-isv-de-compras-y-su-anulacion.md)) | Separar el ISV en todas | Muchas compras son sin factura |
| Una anulación resta en el mes en que se anula ([ADR 016](../decisiones/016-reporte-de-isv.md)) | Restarla en el mes de la venta | Cambiaría un mes que ya se declaró |

## Resultados de las pruebas

Jest pasó 669 de 669 (eran 539) y E2E, 24 de 24 (eran 18). Las pruebas del código publicado pasan contra la base migrada, 539 de 539. De las 16 mutaciones, una pasó sin ser detectada en la primera ronda: la factura podía mostrar la tasa de hoy en lugar de la que se cobró. Con la prueba que faltaba quedaron detectadas las 16. La CI corre lo mismo en cada push.

## Planilla

Evalué si convenía sumar la planilla, y mi propuesta es mantenerla solo como registro contable. El salario mínimo, la tabla del ISR y el techo del IHSS cambian cada año por caminos distintos, y un error de cálculo sería una deuda laboral del cliente. El detalle está en el [ADR 017](../decisiones/017-planilla-contable.md). No se construyó nada.

## Uso de inteligencia artificial

Usé Claude (Anthropic) como asistente de programación, sobre una copia local del repositorio.

**Qué pedí.** El diseño de la fase y después su construcción por partes: numeración, impuestos, factura, compras y reporte. Mis reglas fueron que las tasas salgan de los parámetros, que las migraciones aplicadas no se toquen y que nada llegue a producción sin mi aprobación.

**Qué se ajustó.** El primer diseño trataba los productos de JCL Sport como exentos. Lo corregí: el negocio no está registrado, y eso es un régimen, no un tipo de producto. También pedí que la factura fiscal y el comprobante interno convivan, con la opción de cobrar ISV en los internos.

**Qué se verificó.** Las pruebas, las mutaciones, la migración sobre bases armadas como la de cada cliente, las pantallas y el PDF de la factura.

## Lo que falta y deuda declarada

- **Las migraciones 13 a 16 no se han aplicado en ninguna base real.**
- **El contador tiene que validar** el formato de la factura, el redondeo del ISV y si un negocio con CAI puede emitir comprobantes internos. El total en letras está hecho y apagado hasta entonces.
- **El ISV de los gastos** no se separa, y el crédito fiscal no se prorratea cuando hay ventas exentas. El reporte lo advierte.
- **No hay cierre de períodos:** una compra con fecha anterior cambia el reporte de ese mes.
- **No hay notas de crédito** ni envío electrónico al SAR.

## Evidencia

- [Mutaciones](../evidencias/semana-12/mutaciones.txt)
- [Muestra de la factura fiscal en PDF](../evidencias/semana-12/factura-fiscal-muestra.pdf)
- Capturas: [configuración de la facturación](../evidencias/semana-12/configuracion-facturacion.png), [fiscal o interna en la caja](../evidencias/semana-12/pos-fiscal-o-interna.png), [cliente exonerado](../evidencias/semana-12/cobro-cliente-exonerado.png), [compra con CAI](../evidencias/semana-12/compra-con-cai.png) y [reporte de ISV](../evidencias/semana-12/reporte-isv.png)

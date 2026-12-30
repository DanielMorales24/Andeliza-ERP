# ADR 016: el reporte de ISV vive en Finanzas, y una anulación resta en el mes en que se anula

- **Estado:** aceptada e implementada en la Fase B1
- **Fecha de la decisión:** 30 de diciembre de 2026
- **Relacionada con:** [ADR 003](003-anulacion-por-contrapartida.md), [ADR 012](012-regimen-fiscal-e-impuestos.md), [ADR 014](014-facturacion-dual.md), [ADR 015](015-isv-de-compras-y-su-anulacion.md)

## Contexto

Un negocio registrado declara cada mes el ISV que cobró menos el que puede descontar de sus compras. Las ventas y las compras ya guardan ese dato por tasa. Faltaba decidir dónde se consulta, a qué mes pertenece una anulación y qué hacer con los comprobantes internos cobrados sin ISV.

## Decisión

1. **El reporte está en Finanzas, Reportes,** en PDF (resumen por tasa) y en CSV (un documento por fila e impuesto). Usa el permiso `finanzas.ver`, que el rol de contador ya tiene.
2. **Una anulación resta en el mes en que se anula.** El mes del documento no cambia, porque puede estar declarado.
3. **El reporte se compara con el libro diario,** cuenta por cuenta (2201, 2202 y 1401). Lo que movió la cuenta sin venir de una venta o una compra, como el pago al SAR, se muestra aparte y no cuenta como diferencia.
4. **Suman las facturas fiscales y los comprobantes internos que cobraron ISV.** Los internos con productos gravados cobrados sin ISV no suman: el PDF informa cuántos son y su total, para que el contador los revise.
5. **En un negocio no registrado el reporte no aplica,** y la pantalla lo dice. Si antes estuvo registrado, sus meses se pueden consultar.
6. **Sin elegir mes, se abre el último cerrado,** que es el que toca declarar.

## Alternativas consideradas

| Alternativa | Por qué no se eligió |
|---|---|
| **Un módulo de impuestos aparte** | Un solo reporte no justifica otro módulo, otro permiso y otra entrada en el menú |
| **Ponerlo en Estadísticas** | El contador no entra a Estadísticas, y esas cifras dejan fuera las anuladas: no cuadrarían con el libro |
| **Restar la anulación en el mes del documento** | Cambiaría un mes ya declarado y el reporte dejaría de coincidir con la contrapartida |
| **Calcularlo solo desde el libro** | El libro tiene el ISV por cuenta, pero no la base ni el número y el RTN de cada documento |

## Consecuencias

**Positivas**

- Un error entre documentos y libro se ve en el mismo reporte, antes de declarar.
- Anular un documento o cambiar una tasa no altera un mes que ya se declaró.

**Negativas y cómo se manejan**

- **No incluye el ISV de los gastos ni la prorrata** del crédito fiscal cuando hay ventas exentas. El PDF lo advierte.
- **El crédito fiscal cuenta en la fecha de la compra,** no en la de la factura del proveedor, para coincidir con su asiento.
- **Una compra registrada con fecha de un mes anterior sí cambia ese mes,** igual que en el libro. Impedirlo es tarea del cierre de períodos, que todavía no existe.
- **No es el formulario del SAR.** Da las cifras; la declaración la presenta el contador.

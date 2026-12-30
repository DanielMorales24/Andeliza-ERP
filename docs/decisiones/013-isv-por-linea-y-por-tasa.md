# ADR 013: el ISV se redondea por tasa, se reparte entre las líneas y queda copiado en la venta

- **Estado:** aceptada e implementada en la Fase B1 (migración 15)
- **Fecha de la decisión:** 30 de diciembre de 2026
- **Relacionada con:** [ADR 007](007-parametros-con-historial.md), [ADR 010](010-numeracion-sar-y-cai.md), [ADR 012](012-regimen-fiscal-e-impuestos.md)

## Contexto

El art. 11 del Acuerdo 481-2017 pide que la factura separe el importe exento, el exonerado y el gravado de cada tasa. Para eso cada línea necesita su impuesto. Al bajar el cálculo a la línea aparecen tres preguntas: de dónde sale la tasa, dónde se redondea y qué pasa con lo emitido cuando la tasa cambia.

## Decisión

1. **La tasa sale de `parametros`.** El catálogo `impuestos` guarda la clave del parámetro, no el número. Una reforma se registra con su fecha y su fuente, sin tocar el código.
2. **Se redondea una vez por tasa, no por línea.** El ISV de cada tasa se calcula sobre la suma de sus líneas y después se reparte entre ellas al centavo (método del mayor residuo). La suma de las líneas siempre es igual al total de la factura.
3. **La venta guarda una copia.** `detalle_venta` conserva impuesto, tasa, base e ISV de cada línea, y `venta_impuestos` el total por tasa. Cambiar una tasa, el impuesto de un producto o el régimen no cambia nada de lo emitido.
4. **La base comprueba el desglose** al confirmar cada venta: líneas, totales por tasa y totales de la venta tienen que coincidir.
5. **Los precios pueden incluir el ISV o no** (`ventas.precios_incluyen_isv`, un parámetro con historial). Una instancia nueva nace con precios que lo incluyen; las que ya vendían conservan su forma de trabajar.
6. **La caja y el servidor usan el mismo archivo** (`public/js/totales.js`), y la base vuelve a calcular al cobrar. Si el total que vio la persona ya no es el que corresponde, no se cobra: se dice el nuevo.

## Alternativas consideradas

| Alternativa | Por qué no se eligió |
|---|---|
| **Redondear línea por línea** | Diez líneas de L 1.50 darían L 2.30 de ISV, cuando el 15 % de L 15.00 es L 2.25: la factura no cuadra con su propia tasa |
| **Leer la tasa vigente al consultar** | Una factura vieja mostraría la tasa de hoy |
| **La tasa escrita en el catálogo** | Sin historial ni fuente: es lo que el ADR 007 evita |
| **Una columna por tasa en `ventas`** | Una tasa nueva obligaría a cambiar la tabla y todo lo que la lee |

## Consecuencias

**Positivas**

- El reporte mensual suma lo que ya está guardado: no recalcula nada.
- Los asientos acreditan el ISV por cuenta (2201 la tasa general, 2202 la especial).

**Negativas y cómo se manejan**

- **El ISV de una línea puede diferir un centavo del que daría calculada sola.** Es el precio de que la factura sume exacto.
- **Con precios que incluyen ISV, una venta que no lo cobra** (interna sin ISV o comprador exonerado) usa el precio sin impuesto, redondeado al centavo por unidad.
- **Las ventas anteriores se desglosaron al migrar** con la tasa que cobraron. La migración comprueba que no cambió ningún subtotal, ISV ni total.

# ADR 015: el ISV de una compra es crédito fiscal solo con la factura completa, y anular la deshace al costo con que entró

- **Estado:** aceptada e implementada en la Fase B1 (migración 16)
- **Fecha de la decisión:** 30 de diciembre de 2026
- **Relacionada con:** [ADR 003](003-anulacion-por-contrapartida.md), [ADR 012](012-regimen-fiscal-e-impuestos.md), [ADR 013](013-isv-por-linea-y-por-tasa.md)

## Contexto

Una compra se registraba por su total, y todo entraba al costo del inventario. Un negocio registrado puede descontar de lo que debe al SAR el ISV que pagó a sus proveedores, así que ese impuesto no es un costo: es dinero que recupera. Además, una compra mal registrada no se podía anular.

## Decisión

1. **El ISV va a crédito fiscal (cuenta 1401) solo si se cumplen las dos cosas:** el negocio está registrado, y la factura trae número de 16 dígitos y CAI. En cualquier otro caso es parte del costo del inventario.
2. **El ISV se separa únicamente cuando la persona marca que la factura tiene CAI.** Sin esa marca, el costo escrito es todo lo que se pagó, como siempre.
3. **El ISV calculado se puede ajustar** hasta el valor del parámetro `compras.tolerancia_isv` (L 1.00), para calzar con la factura del proveedor, que redondea a su manera.
4. **Una factura de un proveedor se registra una sola vez.** Un índice único lo garantiza, sin contar las compras anuladas: una compra mal registrada se anula y se vuelve a registrar con el mismo número.
5. **`anular_compra` saca las unidades al costo con que entraron** y recalcula el promedio de las que quedan, así el inventario baja lo mismo que acredita la contrapartida. Se rechaza en tres casos: la compra tiene pagos vigentes, ya no están las unidades, o parte de su costo ya salió con lo vendido.
6. **Las compras anteriores conservan su total,** con ISV en cero. No se deduce un desglose que nadie anotó.

## Alternativas consideradas

| Alternativa | Por qué no se eligió |
|---|---|
| **Un parámetro «acredita ISV de compras»** | Repetiría lo que ya dice el régimen fiscal y podría contradecirlo |
| **Separar el ISV en todas las compras de un negocio registrado** | Muchas compras son sin factura: el sistema sumaría un 15 % que nadie pagó |
| **Escribir el ISV a mano, sin calcularlo** | Un error de captura pasaría directo al crédito fiscal |
| **Anular al costo promedio actual** | El inventario bajaría una cantidad distinta a la de la contrapartida y los libros dejarían de cuadrar |

## Consecuencias

**Positivas**

- El costo del inventario deja de incluir un impuesto que se recupera.
- El reporte mensual tiene de dónde tomar el crédito fiscal, factura por factura.

**Negativas y cómo se manejan**

- **El sistema no valida el CAI con el SAR.** Comprueba su forma, no que exista.
- **Si no quedan unidades y sobra costo,** la diferencia aparece en Finanzas, Conciliar inventario, como cualquier otra diferencia entre existencias y libros.
- **El ISV de los gastos no se separa.** Queda para una fase posterior y el reporte lo advierte.

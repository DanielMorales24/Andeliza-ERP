# ADR 011: el documento fiscal es una tabla aparte, con copia de lo que decía al emitirse

- **Estado:** aceptada e implementada en la Fase B1 (migración 14)
- **Fecha de la decisión:** 30 de diciembre de 2026
- **Relacionada con:** [ADR 003](003-anulacion-por-contrapartida.md), [ADR 008](008-diseno-para-escalar.md), [ADR 010](010-numeracion-sar-y-cai.md)

## Contexto

El PDF de una factura se armaba con los datos actuales del negocio y del cliente. Si el cliente corregía su nombre o el negocio se mudaba, la factura vieja se reimprimía distinta. Además, la facturación electrónica va a necesitar guardar por documento el CAEE, la firma, el XML y el estado de la transmisión.

Las dos necesidades son del documento y no de la venta: una nota de crédito tendrá las mismas y no es una venta.

## Decisión

1. **Una tabla `documentos_fiscales`, con una fila por documento emitido.** Guarda el tipo, el número, el punto de emisión, el CAI, el rango, la fecha límite y el pie legal.
2. **Copia del emisor y del receptor** tal como eran al emitir. El PDF de una factura fiscal sale de esa copia.
3. **Las columnas de la facturación electrónica ya están** (`estado_transmision`, `caee`, `firma`, `xml`, `transmitido_en`, `respuesta`), pero el sistema no transmite nada.
4. **Inmutable.** Un trigger rechaza cambiar o borrar un documento. Solo admite cambios en las columnas de la transmisión.
5. **El origen es una llave foránea de verdad.** Hoy es `venta_id`; cada origen nuevo agrega su columna, y una restricción exige exactamente uno.
6. **Los comprobantes internos no generan documento fiscal.** `ventas.tipo_documento` sigue diciendo si una venta es fiscal o interna.

## Alternativas consideradas

| Alternativa | Por qué no se eligió |
|---|---|
| **Agregar las columnas a `ventas`** | Unas quince columnas vacías en cada venta interna, y repetirlas en las notas de crédito y de débito |
| **Un origen genérico** (`origen`, `origen_id`) | La base no podría garantizar que el origen existe |
| **Guardar el PDF generado** | Ocupa espacio, no se puede consultar y no sirve para la transmisión electrónica |

## Consecuencias

**Positivas**

- Una factura se reimprime igual aunque cambien el negocio, el cliente o el CAI.
- La nota de crédito, la de débito y la facturación electrónica tienen dónde guardar sus datos sin tocar `ventas`.

**Negativas y cómo se manejan**

- **Los datos del cliente quedan copiados.** Es deliberado: son los que se imprimieron. Corregir la ficha del cliente no corrige la factura; para eso se anula y se emite otra.
- **Las facturas anteriores a la migración 14 no tienen documento.** Su PDF sigue leyendo los datos actuales, como antes.

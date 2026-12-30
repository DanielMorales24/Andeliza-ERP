# ADR 014: factura fiscal y comprobante interno conviven, y la elección siempre es explícita

- **Estado:** aceptada e implementada en la Fase B1 (migraciones 14 y 15)
- **Fecha de la decisión:** 30 de diciembre de 2026
- **Relacionada con:** [ADR 010](010-numeracion-sar-y-cai.md), [ADR 012](012-regimen-fiscal-e-impuestos.md), [ADR 013](013-isv-por-linea-y-por-tasa.md)

## Contexto

Antes, tener un CAI activo decidía por todas las ventas: con CAI, todas fiscales; sin CAI, todas internas. Un negocio con CAI a veces necesita un comprobante interno, y uno sin CAI vende igual mientras lo tramita.

## Decisión

1. **Cada venta es fiscal o interna** (`ventas.tipo_documento`), con dos numeraciones que no se mezclan: 16 dígitos del SAR o `INT-000001`.
2. **Con un CAI activo, la caja empieza cada venta como factura fiscal.** Elegir la interna es un acto deliberado, venta por venta, y necesita el permiso `pos.factura_interna`.
3. **Sin CAI activo o sin registro en el SAR, todas son internas** y la caja no muestra ningún selector.
4. **Nunca se cambia de fiscal a interna en silencio.** Si el CAI venció o se agotó, la venta fiscal se rechaza y dice por qué.
5. **El ISV de las internas se elige** (`isv_en_facturas_internas`), solo en negocios registrados: `incluir` (valor de fábrica) cobra el mismo ISV que la fiscal; `no_incluir` no lo cobra.
6. **El reporte mensual de ISV cuenta las internas que cobraron ISV**, porque ese dinero se le debe al SAR, e informa aparte cuántas salieron sin él.

## Alternativas consideradas

| Alternativa | Por qué no se eligió |
|---|---|
| **Todas fiscales al tener CAI** | El negocio terminaría llevando las internas fuera del sistema |
| **Que la persona elija siempre, sin valor inicial** | Un paso más en cada cobro, y olvidar la factura sería tan fácil como darla |
| **No dejar elegir el ISV de las internas** | Los negocios que ya venden sin factura trabajan de las dos formas |

## Consecuencias

**Positivas**

- El inventario, la caja y la contabilidad reflejan todas las ventas, tengan factura o no.
- Queda registrado quién emitió cada comprobante interno.

**Negativas y cómo se manejan**

- **El sistema permite vender sin factura en un negocio que tiene CAI.** El art. 14 del Acuerdo obliga a emitirla en cada venta, así que usar la interna es responsabilidad del negocio y conviene revisarlo con su contador. El permiso se puede quitar a todos los roles: la caja queda solo con factura fiscal.

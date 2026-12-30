# ADR 014: factura fiscal y factura interna conviven, y quien cobra siempre sabe cuál va a salir

- **Estado:** aceptada e implementada en la Fase B1 (migraciones 14 y 15)
- **Fecha de la decisión:** 30 de diciembre de 2026
- **Relacionada con:** [ADR 010](010-numeracion-sar-y-cai.md), [ADR 012](012-regimen-fiscal-e-impuestos.md), [ADR 013](013-isv-por-linea-y-por-tasa.md)

## Contexto

Antes, tener un CAI activo decidía por todas las ventas: con CAI, todas fiscales; sin CAI, todas internas. Un negocio con CAI a veces necesita una factura interna, y uno sin CAI vende igual mientras lo tramita. Tener CAI no excluye las internas.

## Decisión

1. **Cada venta es fiscal o interna** (`ventas.tipo_documento`), con dos numeraciones que no se mezclan: 16 dígitos del SAR o `INT-000001`.
2. **El régimen y el CAI dicen qué se puede emitir:**

   | Negocio | Qué puede emitir |
   |---|---|
   | No registrado en el SAR | Solo internas |
   | Registrado, sin CAI activo | Solo internas |
   | Registrado, con CAI activo | Fiscal, que es la que viene marcada, o interna |

3. **La interna se elige venta por venta** y necesita el permiso `pos.factura_interna`, que de fábrica tienen todos los roles que cobran. La venta siguiente vuelve a empezar como fiscal.
4. **La caja dice siempre qué va a salir.** Un indicador arriba a la derecha muestra «Factura fiscal (CAI)» o «Factura interna», con el número que sigue. Con un CAI activo es también el selector; sin él, solo informa. El carrito y la ventana de cobro lo repiten.
5. **Nunca se cambia de fiscal a interna en silencio.** Si el CAI venció, se agotó o le falta un dato al negocio, la venta fiscal se rechaza, dice por qué y enlaza a *Configuración → Facturación*.
6. **Una venta emitida conserva su tipo, su número, su punto y su CAI.** Lo impide un trigger (`trg_ventas_emitidas`), no solo la pantalla.
7. **Los datos fiscales se piden cuando hacen falta.** Un negocio no registrado no tiene que completar ninguno, ni siquiera el RTN en el asistente inicial. A uno registrado, *Configuración → Facturación* le muestra una guía de tres pasos con lo que tiene y lo que le falta, y el panel de inicio le avisa mientras esté incompleta.
8. **El ISV de las internas se elige** (`isv_en_facturas_internas`), solo en negocios registrados: `incluir` (valor de fábrica) cobra el mismo ISV que la fiscal; `no_incluir` no lo cobra.
9. **El reporte mensual de ISV cuenta las internas que cobraron ISV**, porque ese dinero se le debe al SAR, e informa aparte cuántas salieron sin él.

## Alternativas consideradas

| Alternativa | Por qué no se eligió |
|---|---|
| **Todas fiscales al tener CAI** | El negocio terminaría llevando las internas fuera del sistema |
| **Mostrar el tipo solo en el carrito** | En el celular el carrito está cerrado mientras se buscan productos: el cajero se enteraría al final |
| **Pedir los datos fiscales en el asistente inicial** | El CAI lo entrega el SAR y puede tardar semanas. El negocio no podría empezar a vender |
| **Que la persona elija siempre, sin valor inicial** | Un paso más en cada cobro, y olvidar la factura sería tan fácil como darla |
| **No dejar elegir el ISV de las internas** | Los negocios que ya venden sin factura trabajan de las dos formas |

## Consecuencias

**Positivas**

- El inventario, la caja y la contabilidad reflejan todas las ventas, tengan factura o no.
- Queda registrado quién emitió cada interna en un negocio con CAI.
- Un negocio empieza a vender con internas el primer día, y pasa a facturar con CAI sin migrar nada.

**Negativas y cómo se manejan**

- **El sistema permite dar una interna en un negocio que tiene CAI.** Decidir cuándo corresponde, frente al art. 14 del Acuerdo, es responsabilidad del negocio y de su contador. Si se le quita el permiso a un rol, su caja queda solo con factura fiscal.

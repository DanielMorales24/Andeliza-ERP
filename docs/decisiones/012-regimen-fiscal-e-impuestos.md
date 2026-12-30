# ADR 012: el régimen es del negocio, el impuesto es del producto, y «no gravado» no es «exento»

- **Estado:** aceptada e implementada en la Fase B1 (migraciones 14 y 15)
- **Fecha de la decisión:** 30 de diciembre de 2026
- **Relacionada con:** [ADR 007](007-parametros-con-historial.md), [ADR 013](013-isv-por-linea-y-por-tasa.md), [ADR 014](014-facturacion-dual.md)

## Contexto

El sistema tenía una sola tasa para todo el negocio. Con eso no se puede vender en la misma factura un producto gravado y uno exento, y un negocio que no cobra ISV se representaba con «tasa 0», igual que uno que solo vende productos exentos.

Son situaciones distintas. Un negocio que no está registrado en el SAR no es contribuyente del ISV: no lo cobra, no lo declara y no emite facturas con CAI. Un negocio registrado que vende un producto exento sí declara esa venta, en su propia línea.

## Decisión

1. **`configuracion_negocio.regimen_fiscal`**: `no_registrado` (valor de fábrica) o `registrado`.
2. **Cada producto tiene su impuesto** (`productos.impuesto_id`), de un catálogo con seis claves:

| Clave | Quién la usa | Cobra ISV |
|---|---|---|
| `gravado_isv_general` | Producto de un negocio registrado | Sí, tasa general |
| `gravado_isv_especial` | Producto de un negocio registrado | Sí, tasa especial |
| `exento` | Producto que la ley libera del impuesto | No |
| `exonerado` | Producto que solo se vende a compradores exonerados | No |
| `alicuota_cero` | Producto gravado con tasa cero (exportación) | No |
| `no_gravado` | Todos los productos de un negocio **no registrado** | No |

3. **El régimen y los productos no se pueden contradecir.** Un negocio registrado no admite `no_gravado` en ningún producto y uno no registrado no admite otra cosa. Lo comprueba la base al confirmar cada transacción, no solo la pantalla.
4. **El régimen se cambia en un solo paso** (`cambiar_regimen_fiscal`): cambia el negocio, reasigna el impuesto de todos los productos y lo deja en la auditoría. No se puede dejar de estar registrado con un CAI activo.
5. **El asistente inicial lo pregunta.** Sin esa pregunta, un contribuyente arrancaría sin cobrar ISV y nadie lo notaría.

## Cómo quedaron los productos que ya existían

| Lo que cobraba el negocio | Régimen | Impuesto de sus productos |
|---|---|---|
| 0 % y nunca tuvo CAI | `no_registrado` | `no_gravado` |
| 0 % y tuvo un CAI | `registrado` | `exento` |
| La tasa general vigente | `registrado` | `gravado_isv_general` |
| La tasa especial vigente | `registrado` | `gravado_isv_especial` |

Si un negocio con tasa 0 % está registrado, sus productos son exentos o de alícuota cero: se registra el régimen y se elige el impuesto en Configuración, Facturación.

## Alternativas consideradas

| Alternativa | Por qué no se eligió |
|---|---|
| **Usar `exento` para los negocios no registrados** | Su reporte mostraría ventas exentas que ese negocio no declara |
| **El impuesto por categoría de producto** | Una categoría mezcla productos gravados y exentos (una canasta de alimentos, por ejemplo) |
| **Solo una casilla «lleva ISV»** | No distingue tasa general de especial ni separa exento, exonerado y alícuota cero, que la factura muestra aparte |
| **Que un kit reparta el impuesto de sus componentes** | El kit se vende como un producto con su propio precio. Cobra su propio impuesto y el formulario avisa si es distinto al de los componentes |

## Consecuencias

**Positivas**

- Una venta puede mezclar tasas, y la factura y el reporte separan cada tipo.
- Un impuesto nuevo es una fila del catálogo y un parámetro, no código.

**Negativas y cómo se manejan**

- **Al registrarse, todos los productos reciben el mismo impuesto.** Los que sean distintos se corrigen después en su ficha.
- **El sistema no sabe si un producto es exento por ley.** Lo decide el negocio con su contador.

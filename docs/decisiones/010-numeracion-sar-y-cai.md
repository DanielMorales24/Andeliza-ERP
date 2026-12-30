# ADR 010: numeración de 16 dígitos por punto de emisión, y un CAI vencido o agotado rechaza la factura

- **Estado:** aceptada e implementada en la Fase B1 (migraciones 13 y 14)
- **Fecha de la decisión:** 30 de diciembre de 2026
- **Relacionada con:** [ADR 002](002-una-instancia-por-cliente.md), [ADR 008](008-diseno-para-escalar.md), [ADR 011](011-documento-fiscal.md)

## Contexto

El artículo 10 del Acuerdo 481-2017 exige que cada factura lleve un número de 16 dígitos: establecimiento (3), punto de emisión (3), tipo de documento (2) y correlativo (8). Hasta la semana 10, Andeliza numeraba `CAI-00000001`, con un solo CAI para todo el negocio. Ese número no es válido y no admite sucursales ni dos cajas con su propia serie.

Además había que decidir qué pasa cuando el CAI vence o se agota con un cliente esperando en la caja.

## Decisión

1. **El negocio tiene establecimientos y puntos de emisión** (`establecimientos`, `puntos_emision`). Toda base nace con `000` Casa matriz y `001` Punto principal, así que un negocio de una sola caja no configura nada.
2. **Un CAI es de un punto y de un tipo de documento.** Los tipos son 01 Factura, 07 Nota de crédito y 08 Nota de débito; solo se emite la factura.
3. **El siguiente número sale de `obtener_siguiente_numero_fiscal(punto, tipo)`,** que bloquea solo la fila de ese CAI. Si la venta falla, el número vuelve: no quedan huecos.
4. **Un CAI vencido, agotado o ausente rechaza la factura.** El sistema nunca cambia solo a un comprobante interno. Emitir un interno es una elección explícita de quien cobra, con el permiso `pos.factura_interna`, y queda en la auditoría.
5. **La fecha límite se compara con la fecha del negocio** (`hoy_negocio()`), y ese día todavía se factura.
6. **Un CAI que ya emitió no se edita.** Si tiene un error, se apaga y se registra otro que sigue desde el próximo número.
7. **Dos CAI no pueden dar el mismo número.** Lo impide una restricción de exclusión sobre los números que cada uno emitió o puede emitir. El error aparece al configurar, no al cobrar.
8. **El rango autorizado y el próximo número son datos distintos.** Un negocio puede llegar con el talonario a medio usar.
9. **Un CAI solo se activa si la factura puede salir completa:** negocio registrado en el SAR, con razón social, RTN, dirección, teléfono y correo. Mientras esté activo, ninguno de esos datos se puede borrar.
10. **Las ventas anteriores conservan su número.** Los listados, los PDF y las cuentas por cobrar reconocen los dos formatos.

## Alternativas consideradas

| Alternativa | Por qué no se eligió |
|---|---|
| **Pasar a comprobante interno cuando el CAI no sirve** | El negocio seguiría vendiendo sin factura y sin enterarse. El panel avisa antes del vencimiento |
| **Una secuencia de PostgreSQL por punto** | Una secuencia no devuelve el número si la venta falla: dejaría huecos en la numeración fiscal |
| **Guardar los códigos como texto en el CAI,** sin tablas | Los mismos códigos se repetirían en cada CAI, y la fase de cajas necesita el punto de emisión como registro propio |
| **Renumerar las ventas anteriores** | Un documento emitido no cambia |

## Consecuencias

**Positivas**

- Cada punto de emisión numera por su cuenta: la numeración de una sucursal no espera a la de otra.
- La base garantiza que un número fiscal no se repite, aunque dos personas configuren CAI a la vez.

**Negativas y cómo se manejan**

- **Con el CAI vencido no se puede dar factura.** El panel avisa con anticipación, y el error dice dónde se registra el nuevo.
- **Migrar una base con un CAI activo** deja la factura fiscal en espera hasta que se carga la razón social, que antes no existía en el sistema. Las internas siguen saliendo.
- **Las ventas todavía se turnan un instante** en el número de la partida contable, que es uno solo para todo el libro y no admite huecos.
- **La versión sin argumentos de la función queda por compatibilidad** con el código publicado antes de esta fase, y se retira en la siguiente.

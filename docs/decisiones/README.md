# Decisiones de arquitectura (ADR)

Cada archivo registra una decisión que da forma al sistema: el contexto en que se tomó, qué se decidió, qué otras opciones había y qué consecuencias trae, buenas y malas. Una decisión no se edita para cambiarla: si deja de valer, se escribe un ADR nuevo que la reemplaza y se marca la anterior como reemplazada.

| ADR | Decisión | Estado |
|---|---|---|
| [001](001-stack-vercel-supabase.md) | Vercel y Supabase como plataforma, con Node.js, Express y EJS | Vigente |
| [002](002-una-instancia-por-cliente.md) | Una instancia por cliente con el mismo código | Vigente |
| [003](003-anulacion-por-contrapartida.md) | Una factura se anula con una contrapartida contable, nunca se borra | Vigente |
| [004](004-notificaciones-telegram.md) | Avisos por Telegram, con el cliente identificado por su número de celular | Vigente |
| [005](005-alertas-duenos-telegram.md) | Alertas de ventas a los administradores por Telegram, solo para el rol admin | Vigente |
| [006](006-herramienta-de-migraciones.md) | Una herramienta de migraciones con registro, y las funciones como archivos repetibles | Vigente (Fase A) |
| [007](007-parametros-con-historial.md) | Los valores legales y del negocio viven en una tabla de parámetros con historial | Vigente (Fase A) |
| [008](008-diseno-para-escalar.md) | Diseñar cada tabla y cada flujo para una empresa mediana, aunque hoy los use una pyme | Vigente (rige desde la Fase A) |
| [009](009-alcance-despues-de-la-1-0.md) | Qué queda fuera del alcance después de la versión 1.0, y qué se prepara sin construir | Vigente |
| [010](010-numeracion-sar-y-cai.md) | Numeración de 16 dígitos por punto de emisión, y un CAI vencido o agotado rechaza la factura | Vigente (Fase B1) |
| [011](011-documento-fiscal.md) | El documento fiscal es una tabla aparte, con copia de lo que decía al emitirse | Vigente (Fase B1) |
| [012](012-regimen-fiscal-e-impuestos.md) | El régimen es del negocio, el impuesto es del producto, y «no gravado» no es «exento» | Vigente (Fase B1) |
| [013](013-isv-por-linea-y-por-tasa.md) | El ISV se redondea por tasa, se reparte entre las líneas y queda copiado en la venta | Vigente (Fase B1) |
| [014](014-facturacion-dual.md) | Factura fiscal y factura interna conviven, y quien cobra siempre sabe cuál va a salir | Vigente (Fase B1) |
| [015](015-isv-de-compras-y-su-anulacion.md) | El ISV de una compra es crédito fiscal solo con la factura completa, y anular la deshace al costo con que entró | Vigente (Fase B1) |
| [016](016-reporte-de-isv.md) | El reporte de ISV vive en Finanzas, y una anulación resta en el mes en que se anula | Vigente (Fase B1) |
| [017](017-planilla-contable.md) | La planilla entra solo como registro contable, después del cierre de períodos | Propuesta |

Las decisiones de planificación de las semanas 4 y 5 (D-01 a D-11) están en [`docs/plan.md`](../plan.md) y en las bitácoras. D-07 es el origen del ADR 002.

## Formato

```markdown
# ADR NNN: título en una frase

- **Estado:** propuesta | aceptada | reemplazada por ADR NNN
- **Fecha de la decisión:**
- **Relacionada con:**

## Contexto
## Decisión
## Alternativas consideradas
## Consecuencias
```

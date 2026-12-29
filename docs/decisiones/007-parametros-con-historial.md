# ADR 007: los valores legales y del negocio viven en una tabla de parámetros con historial

- **Estado:** aceptada e implementada en la Fase A (migración 12)
- **Fecha de la decisión:** 29 de diciembre de 2026
- **Relacionada con:** [ADR 003](003-anulacion-por-contrapartida.md), [ADR 008](008-diseno-para-escalar.md), [`docs/erp-analisis.md`](../erp-analisis.md) (secciones 4.1 y 4.8)

## Contexto

Varios valores de Andeliza cambian por ley o por decisión del negocio, y hasta la semana 10 estaban en lugares que no guardan historia:

- **La lista de tasas de impuesto, en `client.config.js`.** Incluía el 12, el 13 y el 16 % de otros países.
- **Una tasa «de fábrica» del 15 %, también en `client.config.js`.**
- **La tasa de cada CAI,** que se escribía a mano, de 0 a 100.

Los cambios que trae el plan post-1.0 son peores:

- **Planilla contable:** el salario mínimo se publica en abril y rige desde enero, la tabla del ISR cambia cada enero y el techo del IHSS lo fija su Junta Directiva.
- **Activos fijos:** tasas de depreciación.
- **Ventas:** precios con ISV incluido o no, según el negocio.

Si un valor está en el código, cambiarlo exige desplegar, y no queda registro de qué valía antes ni por qué cambió.

## Decisión del autor

1. **Dos tablas** (migración 12):
   - **`parametros_definicion`** dice qué existe: clave (`modulo.nombre`), nombre, módulo, ámbito (`legal` o `negocio`), tipo de valor y rango permitido. Agregar un parámetro es agregar una fila, sin migrar columnas.
   - **`parametros`** guarda los valores: `clave`, `anio` (derivado de la fecha), `valor` (JSONB: escalares y, si hace falta, tablas), `fuente`, `vigente_desde` y `vigente_hasta` (inclusive; vacío si sigue vigente), y quién y cuándo lo registró.
2. **La base impide dos valores vigentes a la vez para la misma clave.** Lo hace con una restricción de exclusión sobre el rango de fechas, que necesita la extensión `btree_gist`.
3. **Un valor registrado no se edita ni se borra:**
   - **Para cambiarlo,** se registra uno nuevo desde una fecha. `registrar_parametro` cierra el anterior el día antes y, si había otro valor más adelante, el nuevo dura hasta el día antes de ese.
   - **Si fue un error,** se anula con motivo. `anular_parametro` devuelve la vigencia al valor anterior. Es la misma regla del [ADR 003](003-anulacion-por-contrapartida.md).
   - **Un trigger rechaza cualquier otro cambio.** Solo esas dos funciones pueden mover una vigencia, porque encienden una marca de sesión en su transacción.
4. **Lo legal exige fuente:** el acuerdo, el decreto o el artículo. La base no acepta un parámetro legal sin ella.
5. **El código pregunta por el valor vigente en la fecha del documento** (`parametro_vigente` o `parametro_numero`), nunca por un literal. **Cada documento copia el valor que usó:** cambiar el parámetro no altera lo emitido. Esta regla se aplica desde la fase B1, con el impuesto por línea.
6. **Permisos propios:** `parametros.ver` y `parametros.editar`.
   - Se pueden dar a cualquier rol, a diferencia de los de Configuración, que son solo del administrador.
   - El contador los trae de fábrica: en una empresa mediana, quien actualiza las tasas es el contador, no el dueño.
7. **Sin columna de sucursal ni de país** (decisión consciente, [ADR 008](008-diseno-para-escalar.md)):
   - Lo legal es nacional, y cada instancia es un negocio en un país ([ADR 002](002-una-instancia-por-cliente.md)). Otro país sería otra siembra.
   - Lo que varíe por sucursal, caja o cliente (los días de crédito, el límite de efectivo de una caja) vive en esa ficha y toma de aquí su valor por defecto.
8. **Primer consumidor:** la lista de tasas de Configuración, del formato regional y del CAI, sale de los parámetros vigentes del módulo `impuestos`.
   - Se siembran el ISV general del 15 % y el especial del 18 %, desde el 1-ene-2014, con su fuente. Las dos fuentes son secundarias y quedan marcadas para validar con un contador.
   - Una tasa nueva aparece sola, sin tocar el código.
   - `Negocio.tasaImpuesto()` falla en vez de usar una tasa adivinada si no puede leerla.

## Alternativas consideradas

| Alternativa | Por qué no se eligió |
|---|---|
| **Una tabla por tema** (`tasas_isv`, `parametros_laborales`, `tasas_depreciacion`) | N tablas con la misma lógica de vigencia. Una sola tabla con discriminador (`clave`) aplica la regla una vez ([ADR 008](008-diseno-para-escalar.md)) |
| **Columnas en `configuracion_negocio`** (como `tasa_impuesto`) | Sin historial ni fuente, y cada parámetro nuevo exige una migración |
| **Permitir editar un valor si «nadie lo usó»** | No se puede saber con certeza, y rompe la auditoría. Anular y registrar el correcto deja todo a la vista |
| **Validar el traslape con un trigger** en lugar de la restricción de exclusión | Dos registros a la vez podrían pasar los dos. La restricción lo garantiza en la base; las funciones además toman un candado por clave |

## Consecuencias

**Positivas**

- **Un cambio de ley es una fila nueva,** con su fecha, su fuente y quién la cargó, visible en Configuración, Parámetros.
- **Los reportes de años anteriores no cambian:** cada documento guardará su valor, y la tabla dice qué regía en cada fecha.
- **Las fases siguientes ya tienen dónde guardar sus valores:** precios con ISV incluido (B1), días de crédito y límites (C), tasas de depreciación (F) y parámetros de la planilla contable (F).

**Negativas y cómo se manejan**

- **`btree_gist` es una extensión más.** En Supabase se instala en el esquema `extensions`; en local y en la CI viene con PostgreSQL. Las funciones de extensiones quedan fuera de `seguridad.sql`, como `pgcrypto`.
- **El valor es JSONB y su tipo lo valida una función, no la columna.** `registrar_parametro` valida el tipo y el rango contra la definición, y las pruebas lo cubren.
- **La edición de parámetros de tipo «tabla» no tiene pantalla todavía.** Llega con el primer parámetro que la necesite.
- **`configuracion_negocio.tasa_impuesto` y `configuracion_fiscal.tasa_impuesto` siguen existiendo.** Guardan qué tasa eligió el negocio entre las vigentes. Se reemplazan en la fase B1 por el impuesto por producto, con la tasa copiada a cada línea.

# ADR 008: diseñar cada tabla y cada flujo para una empresa mediana, aunque hoy los use una pyme

- **Estado:** aceptada (rige desde la Fase A para todas las fases del plan post-1.0)
- **Fecha de la decisión:** 29 de diciembre de 2026
- **Relacionada con:** [ADR 002](002-una-instancia-por-cliente.md), [ADR 007](007-parametros-con-historial.md), [`docs/erp-analisis.md`](../erp-analisis.md)

## Contexto

Andeliza atiende hoy pymes de 5 a 30 empleados. La aspiración del autor es competir en el rango medio con Odoo, Dynamics 365 Business Central y SAP Business One: 50 a 200 empleados, varias sucursales y almacenes, contador y auditores.

Agregar una dimensión (almacén, sucursal, centro de costo) a una tabla con años de movimientos exige migrar datos históricos y reescribir cada función que la toca. Esa es justo la parte más cara y riesgosa de un ERP.

## Decisión del autor

Antes de diseñar, cada decisión responde dos preguntas. Las dos importan, pero la primera decide la arquitectura:

1. ¿Esto aguanta 10 años y 100 clientes?
2. ¿Esto lo entiende el dueño de una pyme?

**Prioridad de implementación:**

1. Lo que la ley hondureña exige.
2. Lo que un cliente actual necesita.
3. Lo que el dueño usa cada día.
4. Lo que solo usa una empresa grande: se diseña desde el núcleo y se activa cuando un cliente lo pida.

**Reglas de diseño:**

1. **Columnas de dimensión desde el día 1.** Si una tabla puede necesitar `almacen_id`, `establecimiento_id`, `punto_emision_id` o `centro_costo_id`, la columna nace con un valor por defecto («PRINCIPAL», «000», «001»), aunque la pantalla no la muestre. Por ejemplo, el kardex nace con `almacen_id` (fase D).
2. **Una tabla con columna discriminadora antes que N tablas paralelas.** Por ejemplo, `movimientos_inventario` con `tipo` y `almacen_id`, y no una tabla por tipo o por almacén; o `parametros` con `clave` ([ADR 007](007-parametros-con-historial.md)).
3. **Clave foránea a un catálogo antes que un `tipo` de texto,** cuando agregar un valor es configuración. Ejemplos: `metodos_pago.id` con su cuenta contable (fase C), `tipos_documento_fiscal` (fase B1) e `impuestos` (fase B1).
4. **`CHECK` en lugar de catálogo solo cuando agregar un valor exige código nuevo.** Pasa con los estados de un documento (`borrador`, `confirmado`, `anulado`), que implementan funciones de transición, y con los tipos técnicos de una tabla interna (`versionada` o `repetible` en `migraciones_aplicadas`). En esos casos, un catálogo no ahorraría la migración ni el código.
5. **Parámetros con historial antes que literales** ([ADR 007](007-parametros-con-historial.md)).
6. **Puntos de extensión preparados aunque la pantalla no los use.** Ejemplos: los campos de la facturación electrónica en el documento fiscal (fase B1) y el punto de emisión que toma la caja abierta (fase C).
7. **Ante la duda entre «simple para la pyme hoy» y «escalable mañana», escalable.** La simplicidad se agrega en la pantalla. La complejidad que se deja para después se paga migrando datos.
8. **Si algo no se puede diseñar con escala sin volverse demasiado complejo para una pyme, se dice y se justifica** en el ADR o en la bitácora de la fase. Ejemplo: `parametros` sin columna de sucursal ([ADR 007](007-parametros-con-historial.md)).

## Alternativas consideradas

| Alternativa | Por qué no se eligió |
|---|---|
| **Diseñar para la pyme y migrar cuando llegue el primer cliente grande** | Con datos reales, agregar una dimensión obliga a migrar el historial y a tocar las funciones de dinero y stock, donde un error es más caro |
| **Implementar ya todo lo de empresa mediana** (varios almacenes activos, centros de costo en cada pantalla) | Complica la pantalla de un cliente que no lo pide, y suma meses sin demanda validada. Por eso se diseña y se activa a pedido |
| **Tipos de texto (`metodo_pago: 'efectivo'`) con su asignación en el código** | Cada valor nuevo exige una migración y un despliegue. Hoy `cuenta_metodo_pago` asigna solo «caja» y «bancos», y eso impide tener varias cuentas bancarias |

## Consecuencias

**Positivas**

- **Activar varios almacenes o sucursales será sobre todo trabajo de pantalla,** no una migración de datos históricos.
- **Agregar un método de pago, un impuesto o un tipo de documento será una fila nueva.**

**Negativas y cómo se manejan**

- **Más columnas y tablas que hoy tienen un solo valor.** Las pantallas no las muestran mientras haya un solo valor, y las funciones toman el valor por defecto.
- **Cada fase justifica por escrito las dimensiones que no agrega.** Es una decisión consciente, no un descuido.

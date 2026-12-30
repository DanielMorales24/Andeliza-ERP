# ADR 017: la planilla entra solo como registro contable, después del cierre de períodos

- **Estado:** propuesta. No hay nada construido
- **Fecha:** 30 de diciembre de 2026
- **Relacionada con:** [ADR 007](007-parametros-con-historial.md), [ADR 009](009-alcance-despues-de-la-1-0.md)

## Contexto

El [ADR 009](009-alcance-despues-de-la-1-0.md) dejó fuera el cálculo legal de la planilla y admitió una planilla contable. Al cerrar la Fase B1, que ya calcula un impuesto a partir de parámetros con historial, se evaluó de nuevo si conviene calcular también el IHSS, el RAP, el INFOP y el ISR de los empleados.

## Evaluación

**Las reglas cambian cada año, por instrumentos distintos y en fechas distintas:**

| Qué cambia | Quién lo fija | Situación al evaluar |
|---|---|---|
| Salario mínimo | Acuerdo de la Secretaría de Trabajo ([SETRASS-233-2026](https://tsc.gob.hn/web/leyes/Acuerdo-SETRASS-233-2026.pdf)) | El de 2026 se publicó en abril y rige desde enero: obliga a recalcular meses ya pagados |
| Tabla del ISR | Acuerdo del SAR ([SAR-01-2026](https://www.tsc.gob.hn/web/leyes/Acuerdo-SAR-01-2026.pdf)) | Se ajusta cada enero |
| Techo del IHSS | Su Junta Directiva, desde 2026 ([Decreto 48-2024](https://www.tsc.gob.hn/web/leyes/Decreto-48-2024.pdf)) | El de 2026 no se encontró en una fuente oficial |
| Enfermedad y maternidad, RAP, INFOP y reserva laboral | Varias leyes | Solo se encontraron fuentes secundarias, que se contradicen |

**Comparación con el ISV.** El ISV tiene dos tasas que no han cambiado desde 2014, y un error se corrige en la declaración siguiente. En la planilla cambian varios valores cada año, algunos con efecto retroactivo, y un error se convierte en una deuda laboral del cliente.

**Las dos opciones:**

| | Planilla contable | Cálculo legal |
|---|---|---|
| Qué hace | Registra los montos que calculó el contador, genera el asiento y provisiona prestaciones | Calcula deducciones, aportes, décimos, vacaciones y liquidaciones |
| Quién responde por el monto | El contador | El sistema |
| Esfuerzo | Pequeño o mediano | Muy grande, y permanente: se revisa cada año |

**Lo que ya existe:** parámetros con historial y fuente, asientos solo por `crear_partida`, anulación por contrapartida, establecimientos y permisos por módulo.

**Lo que falta para la planilla contable:**

- las tablas de empleados, planillas y sus líneas;
- las cuentas de sueldos, aportes, retenciones y provisiones por pagar;
- un permiso propio, porque ver salarios no es lo mismo que ver finanzas;
- el cierre de períodos: sin él, una planilla de un mes cerrado se podría registrar o anular;
- la actualización del aviso de privacidad y de la revisión de seguridad, porque la identidad y el salario son datos sensibles.

## Decisión propuesta

1. **La planilla contable se mantiene en la fase F,** después del cierre de períodos, y se construye cuando un cliente la pida.
2. **El cálculo legal sigue fuera del alcance.**
3. **Los montos entran escritos o por CSV,** calculados por el contador o por su programa de planilla.

## Alternativas consideradas

| Alternativa | Por qué no se propone |
|---|---|
| **Cálculo legal con los valores en parámetros** | Los parámetros resuelven que el valor cambie, no que la fuente falte o se contradiga. La responsabilidad sería del sistema |
| **Adelantar la planilla contable** | Ningún cliente actual la ha pedido, y depende del cierre de períodos |
| **Registrar la planilla como un gasto** | Es lo que se puede hacer hoy. Sirve para un negocio pequeño, pero no separa retenciones ni provisiones |

## Consecuencias

- El plan de fases no cambia.
- Mientras tanto, los sueldos se registran como gasto o como asiento manual.
- Si un cliente necesita el cálculo legal, hace falta un ADR nuevo, con las fuentes oficiales de cada valor y un contador que responda por ellas.

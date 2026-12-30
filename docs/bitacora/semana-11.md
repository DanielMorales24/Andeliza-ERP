# Bitácora de la semana 11: cimientos para crecer

**Periodo:** 29 de diciembre de 2026  ·  **Rama:** `feature/erp-fase-a-cimientos`

**Meta.** Es la primera fase después de la versión 1.0. Deja dos cimientos para que el sistema crezca sin romper lo que ya usan JCL Sport y Las Flores: una forma única y segura de actualizar las bases, y una tabla de parámetros para todo lo que cambia por ley o por decisión del negocio.

## Qué hicimos

Armé una herramienta de migraciones, `npm run migrar`, que instala y actualiza cualquier base con la misma cadena. Las migraciones numeradas se aplican una sola vez y quedan registradas con su checksum. Las funciones se vuelven a aplicar cuando cambian, y cada archivo corre en una transacción junto con su registro. Antes de escribir en una base real, la herramienta pide confirmar el nombre del negocio y toma un candado para que dos migraciones no choquen. Las pruebas y la CI ya arman su base con ella. Para eso dividí `functions.sql` en un archivo por módulo, y las funciones quedaron idénticas.

La migración 12 trae los parámetros con historial. Cada valor guarda su fuente y su vigencia, y no se puede editar ni borrar: si se registró por error, se anula. El ISV del 15 % y del 18 % fue el primer parámetro, y la lista de tasas de *Configuración* ya sale de ahí. El contador tiene una pantalla propia para ver el historial y registrar valores nuevos.

En el camino corregí dos errores:
- **El vencimiento del CAI usaba la fecha UTC y no la de Honduras.** Desde las 6 p. m., un CAI que vencía ese día se bloqueaba antes de tiempo.
- **`seguridad.sql` bloqueaba las vistas cada vez que se repetía.**

Además, `/salud` ahora avisa si a la base le falta una migración que el código necesita.

## Decisiones técnicas

| Decisión | Alternativas | Por qué |
|---|---|---|
| Una herramienta propia con un registro en la base ([ADR 006](../decisiones/006-herramienta-de-migraciones.md)) | Seguir aplicando cada archivo a mano en el SQL Editor | Con tres bases hoy y más clientes después, aplicarlas a mano era el riesgo principal |
| La herramienta se corre antes de publicar, no al arrancar el servidor | Correrla en cada arranque | En Vercel cada arranque en frío es un inicio y pueden arrancar varios a la vez. Además, la aplicación se conecta por el pooler en modo transacción, donde el candado no funciona |
| Parámetros con vigencia y sin edición; cada documento copia el valor que usó ([ADR 007](../decisiones/007-parametros-con-historial.md)) | Constantes en el código o una tasa fija en la configuración | Una tasa que cambia por ley no puede reescribir las facturas viejas |
| Columnas de dimensión y catálogos desde el principio ([ADR 008](../decisiones/008-diseno-para-escalar.md)) | Agregarlos cuando un cliente los pida | Migrar una base con datos después cuesta más |
| Si no puede leer la tasa, el sistema da error | Usar un 15 % de fábrica | Prefiero un error visible a cobrar mal |
| La facturación electrónica se prepara, pero no se construye ([ADR 009](../decisiones/009-alcance-despues-de-la-1-0.md)) | Construirla ya | El SAR todavía no publicó la especificación |

## Resultados de las pruebas

Jest pasó 539 de 539 (eran 476) y E2E, 18 de 18. Las pruebas del código publicado en la semana 10 pasan contra la base migrada, 476 de 476: el código en producción sigue funcionando entre migrar y publicar. Hice 17 mutaciones; en la primera ronda una pasó sin que ninguna prueba la detectara, así que reforcé la prueba y quedaron detectadas las 17. La migración la ensayé sobre copias armadas como las bases reales, en PostgreSQL 15 y 17.

## Uso de inteligencia artificial

Usé Claude (Anthropic) como asistente de programación, sobre una copia local del repositorio.

**Qué pedí.** Le pedí la herramienta de migraciones, los parámetros y su pantalla, con mis reglas:
- todo lo legal va en parámetros con historial;
- el diseño tiene que pensar en crecer;
- las migraciones 01 a 11 no se tocan;
- nada en producción sin mi OK.

También le pedí un plan de reversión, una prueba de compatibilidad con el código publicado y el efecto en `/salud`.

**Qué se ajustó.** El ensayo sobre una copia de las bases reales mostró dos cosas que las pruebas no veían:
- **Sin la línea base, la herramienta intentaba la migración 01 encima de los datos.** No dejaba nada roto, pero ahora la pide antes de aplicar.
- **La conexión del `.env` es la del pooler en modo transacción.** Se agregó una opción para usar el modo sesión.

Además, un valor futuro aparecía como histórico en la pantalla de parámetros, y ahora sale como «Programado».

**Qué verifiqué.** Revisé las pruebas, las mutaciones, la comparación de las funciones antes y después de dividirlas, el ensayo de la migración y la pantalla con el administrador y con el contador. La CI quedó en verde.

## Migración a las tres bases

Se aplicó la migración 12 a JCL Sport, Las Flores y desarrollo. Los conteos de ventas, clientes, productos, partidas, líneas y auditoría quedaron intactos. La balanza cuadra en las tres. La configuración fiscal de Las Flores, que todavía no tiene CAI cargado, no cambió. `/salud` responde 200 en las tres instancias, y las pruebas siguen en verde: 539 de Jest y 18 de E2E. La IA aplicó la migración con el MCP de Supabase; yo aprobé cada base antes de que escribiera.

## Lo que falta y deuda declarada

- **Las migraciones se despliegan a mano**, con la herramienta.
- **Las fuentes del ISV son secundarias:** las tiene que validar un contador.
- **La facturación electrónica** espera la especificación del SAR.

## Evidencia

- [Funciones antes y después de dividir `functions.sql`](../evidencias/fase-a/funciones-antes-despues.txt)
- [Mutaciones](../evidencias/fase-a/mutaciones.txt)
- [Ensayo de la migración](../evidencias/fase-a/ensayo-migracion.txt) y [ensayo sobre PostgreSQL 17](../evidencias/fase-a/ensayo-pg17.txt)
- Capturas de la pantalla de parámetros: [vigentes](../evidencias/fase-a/parametros-vigentes.png), [registrar](../evidencias/fase-a/parametros-registrar.png), [historial](../evidencias/fase-a/parametros-historial.png), [anulado](../evidencias/fase-a/parametros-anulado.png), [contador](../evidencias/fase-a/parametros-contador.png) y [tasas en Configuración](../evidencias/fase-a/configuracion-tasas.png)

# ADR 006: una herramienta de migraciones con registro, y las funciones como archivos repetibles

- **Estado:** aceptada e implementada en la Fase A (29 de diciembre de 2026)
- **Fecha de la decisión:** 29 de diciembre de 2026
- **Relacionada con:** [ADR 002](002-una-instancia-por-cliente.md), [`db/README.md`](../../db/README.md), [`docs/operacion.md`](../operacion.md#3-publicar-una-versión), [`docs/erp-analisis.md`](../erp-analisis.md) (fase A del roadmap)

## Contexto

Con una instancia por cliente ([ADR 002](002-una-instancia-por-cliente.md)), cada cambio de la base se aplica en N bases. Hasta la semana 10 había **tres caminos distintos** para instalar una base:

- a mano, en el SQL Editor de Supabase;
- un bucle de `psql` en la CI;
- otro bucle en `tests/soporte/base.js`.

Nada registraba qué tenía aplicado cada base. Además, `db/functions.sql` reunía las 41 funciones en un solo archivo de 1 639 líneas. Al final traía un bloque que iniciaba la contabilidad si la base tenía datos, así que volver a correrlo en una base en uso no era seguro.

El plan post-1.0 ([erp-analisis.md](../erp-analisis.md)) agrega varias migraciones por fase. Aplicarlas a mano en 3 bases hoy, y en 100 mañana, era el riesgo principal.

## Decisión del autor

1. **Una sola cadena: `db/migrar.js` (`npm run migrar`).** La usan las pruebas, la CI, desarrollo y cada instancia.
2. **Dos tipos de archivo:**
   - **Versionadas:** `db/migrations/NN_nombre.sql`, ordenadas por número; se admiten 3 dígitos o más.
     - Cada una corre una sola vez.
     - Si alguien edita una que ya se aplicó, la herramienta se detiene sin aplicar nada.
     - Si llega una con número menor que la última aplicada, también se detiene.
   - **Repetibles:** `db/funciones/*.sql` y `db/seguridad.sql`. Se vuelven a aplicar cuando cambia su checksum. `seguridad.sql` va siempre al final y se repite cada vez que algo cambió.
3. **Registro en `migraciones_aplicadas`:** archivo, tipo, checksum, modo (`aplicada` o `linea_base`), fecha, autor y duración.
   - El checksum es el SHA-256 del texto con LF y sin BOM, así Windows y Linux calculan lo mismo.
   - Un repetible guarda una fila por versión. Así se distingue una base **adelantada** (migrada antes de publicar, que es lo normal) de una **atrasada**.
4. **Una transacción por archivo**, junto con su fila del registro: si falla a la mitad, no queda nada de ese archivo.
   - Las migraciones 01 a 11, anteriores a la herramienta, traen su propio `BEGIN`/`COMMIT` y se ejecutan tal cual.
   - Desde la 12, un archivo con `BEGIN` o `COMMIT` propios se rechaza.
5. **Protecciones de la operación:**
   - **Candado de sesión** (`pg_try_advisory_lock`): una segunda corrida sale sin tocar nada.
   - **`lock_timeout` de 3 s:** un archivo que no consigue un bloqueo se aborta en vez de dejar a la aplicación en cola.
   - **Rechazo del pooler en modo transacción** (puerto 6543), donde el candado no se sostiene. Con `--sesion` se usa el modo sesión del mismo host.
   - **`--confirmar "<nombre del negocio>"`** en toda base cuyo nombre no termine en `_test`.
   - Nunca imprime la URL.
6. **`--estado` es el modo por defecto y solo lee.**
7. **Línea base para las bases instaladas a mano:** `--linea-base 11` registra 01 a 11 sin ejecutarlas, después de comprobar que la base tenga las tablas que esas migraciones crean.
8. **`functions.sql` se dividió en `db/funciones/`, un archivo por módulo, sin cambiar ninguna definición.**
   - `pg_get_functiondef` y los permisos de las 59 funciones, los 6 triggers y las 2 vistas dan el mismo SHA-256 antes y después.
   - El bloque de inicio automático se quitó: en una base vacía no hacía nada y en las bases en uso ya había corrido.
9. **La herramienta se corre a mano, no al arrancar el servidor.** Se anota como deuda: «despliegue de migraciones manual». Para que el desfase no pase inadvertido, `/salud` y `/api/cron/salud` responden con error si a la base le falta una migración que el código desplegado necesita.

## Alternativas consideradas

| Alternativa | Por qué no se eligió |
|---|---|
| **Correr las migraciones al arrancar la aplicación** | En Vercel no hay un solo servidor. Cada arranque en frío es un «inicio», concurrente, y también arrancan las vistas previas de cada rama. La aplicación necesitaría permisos de DDL, y una migración lenta en el arranque deja a los usuarios sin servicio. Además, `DATABASE_URL` es el pooler en modo transacción |
| **Una herramienta externa (Flyway, Sqitch, node-pg-migrate)** | Suma dependencias e infraestructura para un desarrollador. La herramienta propia son unas 400 líneas, usa `pg` (que ya estaba) y se prueba con la misma base local |
| **Migraciones con «down» (deshacer)** | En una base con ventas y partidas, deshacer una migración puede perder datos. Se corrige hacia adelante, con otra migración, igual que la contabilidad se corrige con contrapartidas ([ADR 003](003-anulacion-por-contrapartida.md)) |
| **Dejar `functions.sql` entero** | Cada fase lo tocaría completo, y volver a correrlo en una base en uso no era seguro |

## Consecuencias

**Positivas**

- **Cada base sabe qué tiene,** y `npm run migrar` lo muestra sin escribir nada.
- **Una migración editada después de aplicarse se detecta** antes de que las bases diverjan.
- **Las pruebas instalan la base igual que producción:** si la cadena se rompe, se rompen las 535 pruebas.
- **Una migración que falla a la mitad no deja la base a medias,** porque se aplica en su transacción.
- **El monitoreo detecta código publicado antes de migrar.**
- **Compatibilidad hacia atrás comprobable:** `npm run test:compat` corre las pruebas del código publicado contra la base que deja el código nuevo.

**Negativas y cómo se manejan**

- **El despliegue de migraciones es manual,** y está anotado como deuda.
  - **Cómo se salda:** un flujo de GitHub Actions lanzado a mano con aprobación por instancia. Exige guardar las cadenas de conexión de producción como secretos de GitHub, y esa decisión es del autor.
  - **Mientras tanto,** el orden está en [`docs/operacion.md`](../operacion.md#3-publicar-una-versión) y el monitoreo avisa si se olvida.
- **Una función que se elimina o cambia de firma necesita su `DROP` en una migración versionada:** `CREATE OR REPLACE` no borra.
- **Una migración versionada no puede usar una función nueva de los repetibles,** porque estos corren después. Si hace falta, la migración trae su propia copia o se divide.
- **El primer `--aplicar` en una base existente reaplica todas las funciones.** Es seguro sin el bloque de inicio automático, y una prueba lo comprueba.

# Bitácora del 29 de diciembre de 2026: Fase A, cimientos

- **Rama:** `feature/erp-fase-a-cimientos`, desde `main` en `e8cab6f` (etiqueta `semana-10`, que no se tocó).
- **Plan:** [`docs/erp-analisis.md`](../erp-analisis.md). Es la primera fase del trabajo posterior a la versión 1.0, en el orden A → B1 → B2 → C → D → E; la fase F se hará a pedido.
- **Estado:** código, pruebas y documentación cerrados. La rama está publicada y su CI, en verde. La migración se ensayó sobre copias armadas como las bases reales, en PostgreSQL 15 y 17. Desarrollo y producción se migran antes del merge (sección «Cierre»).

## Qué hicimos

### 1. Herramienta de migraciones ([ADR 006](../decisiones/006-herramienta-de-migraciones.md))

**`npm run migrar` (`db/migrar.js`) es la única cadena para instalar y actualizar una base.** La usan las pruebas, la CI, desarrollo y cada instancia.

- **Qué aplica:**
  - las migraciones versionadas de `db/migrations`, por número y una sola vez;
  - los archivos repetibles (`db/funciones/*.sql` y `db/seguridad.sql`), cada vez que cambian.
- **Registro en `migraciones_aplicadas`:** archivo, checksum (SHA-256 del texto con LF y sin BOM), modo, autor y duración.
- **Si una migración aplicada se edita** o llega una fuera de orden, se detiene sin aplicar nada.
- **Cada archivo corre en una transacción junto con su fila del registro.** Las 01 a 11 traen su `BEGIN`/`COMMIT` y se ejecutan tal cual; desde la 12, eso se rechaza.
- **Protecciones de la operación:**
  - candado de sesión;
  - `lock_timeout` de 3 s;
  - rechazo del pooler en modo transacción (con `--sesion`, usa el modo sesión del mismo host);
  - `--confirmar "<nombre del negocio>"` en toda base que no sea de pruebas;
  - nunca imprime la URL.
- **`--estado` es el modo por defecto y solo lee.**
- **`--linea-base 11`** registra las migraciones de una base instalada a mano, después de comprobar que tenga sus tablas.
- **Las pruebas, la CI y el servidor E2E usan la herramienta.** Ninguna suite cambió: todas entraban por `prepararBase()`.

### 2. `functions.sql` por módulo

**Las 41 funciones pasaron a `db/funciones/`**, en siete archivos y en el mismo orden:
- facturación;
- ventas;
- contabilidad;
- ingresos y gastos;
- compras;
- CxC y CxP;
- seguridad de usuarios.

**Equivalencia:** `pg_get_functiondef` y los permisos de las 59 funciones, los 6 triggers y las 2 vistas dan el **mismo SHA-256 antes y después**.

**Se quitó el bloque que iniciaba la contabilidad** al volver a correr el archivo en una base con datos. Una prueba comprueba que reaplicar todas las funciones sobre una base con datos no la inicia.

### 3. Fecha de Honduras en el CAI

**El problema:** `obtener_siguiente_numero_fiscal` y los días que le quedan al CAI usaban `CURRENT_DATE`. En Supabase la sesión está en UTC, así que desde las 6 p. m.:
- un CAI que vence ese día se bloqueaba seis horas antes;
- uno vencido seguía emitiendo hasta la medianoche UTC.

**La corrección:** ahora usan `hoy_negocio()`. La prueba pone la sesión en una zona cuya fecha siempre difiere de la de Honduras.

### 4. `seguridad.sql` sin bloqueos

**Se repite en cada corrida de la herramienta, con la aplicación atendiendo.** Medido bloque por bloque con una lectura abierta en otra sesión:
- solo esperaba el `ALTER VIEW … SET (security_invoker)` de las vistas, que corría siempre;
- ahora solo toca las vistas que no lo tienen.

### 5. Parámetros con historial ([ADR 007](../decisiones/007-parametros-con-historial.md))

**Migración 12:**
- **`parametros_definicion` y `parametros`**, con fuente y vigencia, y `anio` derivado.
- **Una restricción de exclusión** impide dos valores vigentes a la vez para la misma clave.
- **Un trigger** impide editar o borrar un valor: si fue un error, se anula.
- **Permisos `parametros.ver` y `parametros.editar`,** que se pueden dar a cualquier rol. El contador los trae de fábrica.
- **ISV general del 15 % y especial del 18 %**, desde el 1-ene-2014, con su fuente (secundaria, a validar).

**Funciones:** `parametro_vigente`, `parametro_numero`, `registrar_parametro` (cierra el valor anterior el día antes) y `anular_parametro` (devuelve la vigencia al anterior), con auditoría.

**Pantalla Configuración, Parámetros:**
- el valor vigente, el historial con fuente y autor, y los estados vigente, programado, histórico y anulado;
- registrar y anular;
- las pestañas y el menú se muestran según el permiso: el contador entra directo a esta pestaña.

**Primer consumidor:** la lista de tasas de Configuración (formato regional y CAI) sale de los parámetros vigentes.
- Salió de `client.config.js` la lista con el 12, el 13 y el 16 % de otros países, y la tasa «de fábrica».
- El CAI ya no acepta una tasa escrita a mano.

### 6. `/salud` y el esquema

**Si a la base le falta una migración que el código necesita**, `/salud` responde 500 y `/api/cron/salud` 503, con el campo `esquema` y sin nombres de archivos.
- Con la base al día, las respuestas son las de siempre.
- Una base adelantada no cuenta como desfase: es el estado normal entre migrar y publicar.

### 7. Compatibilidad con el código publicado

**`npm run test:compat`** saca la última etiqueta (`semana-10`) con `git worktree`, le arma la base con la herramienta de esta rama y corre **sus** pruebas sin tocarlas.
- Resultado: 476 de 476.
- Es un trabajo nuevo de la CI.

### 8. Documentación

- **ADR nuevos:**
  - 006 a 007: migraciones y parámetros;
  - 008: diseño para escalar;
  - 009: lo que queda fuera después de la 1.0 y la facturación electrónica preparada.
- **La [visión](../vision.md) se actualizó** (§6): la facturación electrónica se prepara, las bodegas se diseñan desde el núcleo, la conciliación bancaria entra al plan, y solo habrá planilla contable.
- **Manual (5.4, 2.2 y 2.6).**
- **Referencias técnicas:**
  - `db/README.md`, reescrito alrededor de la herramienta;
  - `operacion.md`: orden de un despliegue, qué hacer si una migración falla y por qué no hay caída planificada;
  - `permisos.md`;
  - `pruebas.md`.
- **El análisis se actualizó para que siga siendo el mapa.**

## Decisiones técnicas

Las tomó la IA dentro de lo que yo dejé a su criterio. Quedan a mi revisión:

1. **La herramienta se corre a mano y no al arrancar el servidor.** En Vercel cada arranque en frío es un «inicio», además corren las vistas previas, y `DATABASE_URL` es el pooler en modo transacción.
   - Queda como deuda: el despliegue manual.
   - La compensan `/salud` y `test:compat`.
2. **Los parámetros no llevan columna de sucursal ni de país.** Lo legal es nacional, y cada instancia es de un país. Lo que varíe por sucursal o por cliente irá en esa ficha.
3. **`CHECK` en lugar de catálogo solo cuando agregar un valor exige código nuevo**, como `tipo_valor` y `ambito` de los parámetros o `tipo` del registro de migraciones ([ADR 008](../decisiones/008-diseno-para-escalar.md)). Por esa regla, el análisis se corrigió:
   - `tipo_documento` pasa a ser el catálogo `tipos_documento_fiscal`;
   - `impuestos` pierde la columna `tasa`, y sus claves dejan de llevar el número (`isv_general`, no `isv15`).
4. **Solo se siembran las tasas de Honduras.** Otro país sería otra siembra.
5. **`Negocio.tasaImpuesto()` falla en vez de usar el 15 % de fábrica** si no puede leer la tasa. Mejor un error que cobrar mal.
6. **La herramienta pide la línea base** si la base tiene tablas y no tiene registro (problema 4).

## Resultados de las pruebas

| Qué | Resultado |
|---|---|
| Jest (unitarias + integración) | **539 de 539** (260 + 279). Eran 476 en la semana 10 |
| E2E (Playwright) | **18 de 18** |
| Compatibilidad: pruebas de `semana-10` contra la base de esta rama | **476 de 476** |
| Mutaciones | **17 de 17 detectadas**, después de reforzar una prueba (primera ronda: 14 de 15) |
| Equivalencia de `functions.sql` dividido | Mismo SHA-256 antes y después (59 funciones, 6 triggers, 2 vistas) |
| Ensayo de la migración sobre una copia armada como desarrollo | Las 27 tablas con los mismos datos; funciones, triggers y vistas iguales a una instalación desde cero (64, 7 y 2) |

Todo en local con PostgreSQL 15.20 portable (EnterpriseDB, firma verificada), que se borra al terminar. **La CI corre cuando yo autorice el push.**

## Problemas encontrados y cómo se resolvieron

1. **La base de desarrollo estaba fuera de su ventana de rotación** (el plan free de Supabase permite dos bases activas; ver `operacion.md` §1). No es una falla.
   - **Qué se hizo:** la migración se ensayó sobre una copia local armada como las bases reales (las migraciones 01 a 11, `functions.sql` y `seguridad.sql` de `semana-10`, y `db/seed.sql`). Los comandos para aplicarla en desarrollo están al final de [`ensayo-migracion.txt`](../evidencias/fase-a/ensayo-migracion.txt).
2. **El `.env` local es el pooler en modo transacción,** que la herramienta rechaza a propósito. Se agregó `--sesion` (commit `30b867b`).
3. **Un error en la propuesta.** Dije que `seguridad.sql` bloqueaba en la línea 67. Al medirlo, esa línea ya filtraba las tablas con RLS; el bloqueo estaba en las vistas (línea 80), y ese fue el arreglo.
4. **Ensayo: `--aplicar` sin línea base sobre una base instalada a mano** intentaba la migración 01 encima de los datos.
   - Fallaba en el primer `CREATE TABLE` y su transacción no dejó nada: los conteos de las 27 tablas quedaron iguales.
   - El mensaje no decía qué hacer. Ahora la herramienta pide la línea base (commit `cabe4bb`).
   - De paso: el `DROP TABLE` del inicio de la 01 está dentro de un comentario y nunca se ejecuta.
5. **Mutación M3 no detectada.** Si se quita el `BEGIN`, PostgreSQL ejecuta igual el archivo como una transacción implícita, y la prueba solo cubría un fallo dentro del archivo. Se agregó una prueba que hace fallar el registro (commit `03c3474`); con ella, M3 se detecta.
6. **La prueba de compatibilidad se colgaba** cuando el código publicado fallaba al preparar su base, por las conexiones abiertas. Se detuvo a mano y ahora corre con `--forceExit`.
7. **Un valor futuro aparecía como «Histórico»** en el historial de parámetros. Se agregó el estado «Programado» (commit `bbeeaef`).
8. **Un commit quedó incompleto.** El commit del paso 2 se hizo con un `git add` que falló por la ruta ya borrada, y solo llevaba la eliminación de `functions.sql`. Se enmendó en local, antes de cualquier push.

## Uso de inteligencia artificial

**Qué pedí:**
- ejecutar el plan de `erp-analisis.md` en el orden que yo aprobé;
- en esta fase, los siete commits de la propuesta;
- tres respuestas que no bloqueaban:
  - el plan de reversión si una migración falla;
  - una prueba de compatibilidad del código viejo contra la base nueva;
  - el efecto en `/salud`;
- con estas reglas: parámetros con historial, diseño para escalar, nada en producción, migraciones 01 a 11 intactas y sin push.

**Qué ejecutó la IA (Claude, en VS Code):**
- el código, las pruebas, las mutaciones, el ensayo de la migración y las capturas;
- los ADR 006 a 009 y la actualización de la documentación.

**Qué agregó o ajustó la IA, a mi revisión:**
- **Más commits que los siete aprobados:**
  - la prueba de compatibilidad, que yo pedí;
  - el refuerzo de la prueba de M3;
  - tres arreglos encontrados en el ensayo: `--sesion`, la línea base obligatoria y el estado «Programado».
  - al cerrar, que las pruebas de la herramienta borren sus carpetas temporales: quedaban 455 en la carpeta temporal del sistema (commit `ba3306d`).
- **En `/salud`, el cuerpo sano no cambia**, para no romper el contrato que ya conocen el workflow y las pruebas.
- **Las seis decisiones técnicas de arriba.**

**Qué verificó la IA:** las corridas de la tabla de resultados, la comparación de funciones, el ensayo de los datos y el recorrido de la pantalla en un navegador, con el administrador y el contador.

**Qué me toca verificar:**
- el diff de la rama;
- las capturas;
- el ensayo;
- la fuente de las tasas del ISV, con un contador.

**Accesos:**
- **Desarrollo:** se intentó leer el estado de la base, en solo lectura, con mi `.env`. La conexión no se pudo establecer y no se escribió nada. De `andeliza-erp.vercel.app` solo se leyó `/salud`.
- **Producción:** no se tocó.
- **Datos:** la copia de ensayo y la base de pruebas son locales y se borran al terminar. Usan el seed de desarrollo del repositorio y los datos de prueba de `tests/fixtures`.

## Qué aprendimos

- **Ensayar la migración sobre una copia armada como las reales encontró dos cosas** que las pruebas no veían: la línea base olvidada y la URL del pooler. Una base de pruebas nace vacía; una real, no.
- **Una prueba que nunca falló no demuestra nada.** M3 pasaba por una garantía de PostgreSQL que la prueba no distinguía de la de la herramienta.
- **Medir antes de corregir.** El bloqueo de `seguridad.sql` no estaba donde lo supuse.

## Lo que falta y deuda declarada

- **Aplicar la Fase A en desarrollo**, en su próxima ventana de rotación: línea base 11 y `--aplicar`.
- **Producción (JCL Sport y Las Flores):** la línea base y la migración 12 van **antes** del merge, porque Configuración necesita `parametros`. Hace falta su cadena de conexión en una variable de la terminal y mi OK, con una copia de seguridad previa.
- **Deuda: el despliegue de migraciones es manual** ([ADR 006](../decisiones/006-herramienta-de-migraciones.md)). Para saldarla, un flujo de GitHub Actions con aprobación por instancia, que necesita las cadenas de producción como secretos: decisión mía.
- **Deuda: la facturación electrónica** (Acuerdo 739-2026). El documento fiscal nace extensible en B1; el envío se construye cuando el SAR publique la especificación.
- **Fuentes a validar con un contador:** ISV 15 % (Decreto 278-2013, texto consolidado no oficial) y 18 % (guías de PwC y Deloitte).

**Para la fase B1, decisiones que son mías:**
1. **Los datos reales del CAI de Las Flores:** establecimiento, punto de emisión y rango de 16 dígitos. Me los da Ana Girón. En desarrollo van ficticios.
2. **La revisión del formato de la factura (arts. 10 y 11) con un contador**, antes de codificar el PDF fiscal.
3. **Precios con ISV incluido.** Ya decidí que van incluidos por defecto. Falta decidir qué pasa en las bases que ya tienen ventas con precios sin ISV: si conservan su comportamiento o cambian lo que cobran.

## Cierre: CI, plan de producción y rotación de bases (misma sesión)

**Qué pedí después de revisar la fase:**
- tratar una base caída como rotación del plan free (2 activas de 3) y no reportarla;
- sacar `reports/` y `research_notes/` del repositorio;
- push, migración en desarrollo, plan de producción para que yo lo ejecute, y merge cuando confirme que producción quedó migrada.

**Qué hizo la IA:**
- **Rotación de bases y archivos locales en `operacion.md`** (secciones 1, 12 y 13).
- **`reports/` y `research_notes/` en `.gitignore`.** Nunca se habían versionado y quedan en el disco. Un [resumen](../evidencias/erp-analisis/resumen-investigacion.md) con los fabricantes, las versiones, la regla de las fuentes y la matriz de Honduras sí va al repositorio.
- **Push de la rama. CI en verde en los tres trabajos:** Node 20, Node 24 y compatibilidad con `semana-10`.
- **El [plan de producción](../evidencias/fase-a/plan-produccion.md):** comandos para JCL Sport y después Las Flores, respaldo con `pg_dump`, foto de antes y después, verificación, qué hacer si algo falla y el SQL para retirar la migración 12 como último recurso.
- **Un ensayo más, por iniciativa de la IA.** Producción corre PostgreSQL 17 con las extensiones en el esquema `extensions`, y el primer ensayo (15, sin ese esquema) no había ejecutado esa rama de la migración 12. Sobre PostgreSQL 17.12, con `extensions` y `pgcrypto` como en Supabase:
  - `btree_gist` quedó en `extensions`;
  - la restricción de exclusión rechaza un traslape;
  - el inicio de sesión funciona;
  - los datos quedaron iguales;
  - Jest dio 539 de 539 y la compatibilidad 476 de 476 ([`ensayo-pg17.txt`](../evidencias/fase-a/ensayo-pg17.txt)).

**Pendiente:**
- **Desarrollo:** la herramienta no pudo conectarse porque la base estaba fuera de su ventana de rotación. Se migra en la próxima ventana en que esté activa, antes del merge.
- **Producción:** la ejecuto yo con el plan.

## Evidencia

| Archivo | Qué es |
|---|---|
| [`fase-a/funciones-antes-despues.txt`](../evidencias/fase-a/funciones-antes-despues.txt) | `pg_get_functiondef` y los permisos de las 59 funciones, los triggers y las vistas, idénticos antes y después de dividir `functions.sql` |
| [`fase-a/mutaciones.txt`](../evidencias/fase-a/mutaciones.txt) | Las 17 mutaciones, en dos rondas, con la prueba que detectó cada una |
| [`fase-a/ensayo-migracion.txt`](../evidencias/fase-a/ensayo-migracion.txt) | El ensayo de la fase 2: la copia antes, las protecciones, la línea base, `--aplicar`, los datos antes y después, la comparación de funciones y el recorrido de la pantalla |
| [`fase-a/parametros-vigentes.png`](../evidencias/fase-a/parametros-vigentes.png) | Configuración, Parámetros: las tasas del ISV con su fuente |
| [`fase-a/parametros-registrar.png`](../evidencias/fase-a/parametros-registrar.png) | El formulario de un valor nuevo |
| [`fase-a/parametros-historial.png`](../evidencias/fase-a/parametros-historial.png) | El historial después de registrar un 19 % programado para 2027 (en la copia local) |
| [`fase-a/parametros-anulado.png`](../evidencias/fase-a/parametros-anulado.png) | El mismo valor anulado, con su motivo; el 18 % vuelve a regir sin fecha de fin |
| [`fase-a/configuracion-tasas.png`](../evidencias/fase-a/configuracion-tasas.png) | La lista de tasas de Configuración, que sale de los parámetros vigentes |
| [`fase-a/parametros-contador.png`](../evidencias/fase-a/parametros-contador.png) | El contador: solo la pestaña de Parámetros |
| [`fase-a/plan-produccion.md`](../evidencias/fase-a/plan-produccion.md) | El plan para migrar JCL Sport y Las Flores, con respaldo, verificación y qué hacer si algo falla |
| [`fase-a/ensayo-pg17.txt`](../evidencias/fase-a/ensayo-pg17.txt) | El ensayo sobre PostgreSQL 17.12 con el esquema `extensions`, como Supabase, y las pruebas sobre la 17 |
| [`erp-analisis/resumen-investigacion.md`](../evidencias/erp-analisis/resumen-investigacion.md) | El resumen de la investigación de ERPs; el material completo es local |

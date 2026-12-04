# Bitácora de la semana 8: seguridad y confianza

**Periodo:** 30 de noviembre al 6 de diciembre de 2026  ·  **Horas dedicadas:** 16  ·  **Entregas:** hardening de la aplicación (cabeceras, validación estricta de imágenes, token de propiedad), política de privacidad en `/privacidad`, cierre de la Data API de Supabase (`db/seguridad.sql`), revisión de las 5 amenazas OWASP y declaración de los 5 flujos completos en [`docs/seguridad.md`](../seguridad.md), y el esquema de la base en [`docs/db-export.json`](../db-export.json)

**Meta de la semana:** revisar Andeliza como lo haría alguien que quiere entrar donde no debe, y dejar cada hallazgo cerrado con una prueba automática. Tres reglas: no romper los flujos que usan JCL Sport y Las Flores todos los días (punto de venta, facturación y anulación), no agregar dependencias y no tocar `functions.sql`.

## Qué hicimos

### 1. Hardening de la aplicación

- **Cabeceras de seguridad en todas las respuestas** (`app.js`), incluidos los archivos estáticos, los JSON, los errores y los PDF:
  - `X-Content-Type-Options: nosniff`;
  - `X-Frame-Options: DENY`;
  - una `Content-Security-Policy` con `frame-ancestors 'none'`;
  - `Referrer-Policy`;
  - `Permissions-Policy`;
  - `Strict-Transport-Security`, solo cuando la petición llega por HTTPS.

  Además, la aplicación ya no anuncia `X-Powered-By: Express`, y las páginas con sesión no se guardan en la caché del navegador (`Cache-Control: no-store`).
- **Token de propiedad.** `<meta name="verification" content="LEARN-CAP-0F81B0C6">` está en `views/partials/head.ejs`. Las tres plantillas de página usan ese encabezado, así que aparece en todas las páginas, también en la de acceso.
- **Política de privacidad** en `/privacidad`, pública, enlazada desde la pantalla de acceso y desde el pie de página. Nombra al negocio de cada instancia como responsable, con los datos de contacto que llenó en Configuración. Explica:
  - qué datos se guardan;
  - para qué se usan;
  - con quién se comparten (Supabase y Vercel);
  - cómo se protegen;
  - la única cookie que usa el sistema;
  - cuánto tiempo se conservan los datos;
  - qué derechos tienen las personas.
- **Validación estricta de imágenes** en `services/storageService.js`, antes de que el archivo salga del servidor:
  - el tipo declarado debe ser exactamente `image/jpeg`, `image/png` o `image/webp`;
  - el archivo debe pesar menos de 3000000 bytes;
  - los primeros bytes deben ser la firma real del formato;
  - se guarda con un UUID como nombre.

  Las tres rutas que reciben imágenes cortan en 3000000 bytes, y las pantallas avisan con el mismo límite.

### 2. Verificación de lo que ya existía

- **Consultas parametrizadas.** Un barrido automático revisó las 134 llamadas a `query` de 15 archivos y cada una de las 30 plantillas de SQL que interpolan algo. Ningún dato escrito por la persona se concatena. Lo que se interpola son nombres de tabla o columna de listas fijas, marcas `$n` generadas por el código, `ASC`/`DESC` y números validados.
  - Se encontró un hallazgo menor, ya cerrado: el tipo de documento de la cartera aceptaba `constructor` y `toString` (detalle en `docs/seguridad.md`).
- **Auditoría.** Se comprobó que `auditoria` y `registrar_auditoria` funcionan y que anotan:
  - el inicio de sesión, correcto y fallido;
  - el cierre de sesión;
  - la anulación de facturas;
  - los cambios de configuración.

  También que la bitácora no se puede modificar ni borrar.
- **Dependencias.** `npm audit` da **0 vulnerabilidades en producción**. En desarrollo hay 18 avisos moderados, que vienen de dos avisos de `glob` y `minimatch` dentro de Jest. No hay ninguno alto ni crítico.
  - Alpine.js quedó en una versión exacta (`3.17.5`).
  - El pipeline ahora falla si aparece una vulnerabilidad alta o crítica en producción.

### 3. Cierre de la Data API de Supabase

Al revisar la configuración apareció el hallazgo más serio de la semana. Supabase publica todas las tablas y funciones de `public` por su API REST, y las tablas de Andeliza no tenían seguridad por filas: el bloque para activarla estaba comentado desde la migración 01.

Se imitó esa configuración en PostgreSQL 15. Con la llave pública del proyecto, cualquiera habría podido:

- leer los usuarios con sus hashes;
- borrar filas;
- darse de alta como administrador llamando a `crear_usuario`.

La aplicación nunca publica esa llave, pero Supabase la considera pública por diseño.

`db/seguridad.sql` lo cierra:

1. activa RLS en las 26 tablas, sin políticas;
2. pasa las vistas a `security_invoker`;
3. quita los permisos de `anon` y `authenticated`;
4. deja las funciones solo para su dueño.

La aplicación entra como dueña de las tablas, así que sigue funcionando igual. Las pruebas lo confirman conectadas con un usuario que no es superusuario.

### 4. Documentación y esquema

- **[`docs/seguridad.md`](../seguridad.md):**
  - las 5 amenazas OWASP (acceso roto, inyección, datos expuestos, configuración insegura y componentes vulnerables), cada una con qué revisamos, qué encontramos y cómo lo cerramos;
  - la declaración de los 5 flujos completos;
  - la bitácora de auditoría;
  - cómo verificarlo todo con `curl`;
  - la deuda.
- **`db/exportar-esquema.js`** escribe `docs/db-export.json` con la estructura de la base, sin un solo dato: 26 tablas, 2 vistas, 259 columnas, 38 llaves foráneas, 85 índices, 6 disparadores y 59 funciones. Solo consulta el catálogo de PostgreSQL, dentro de una transacción de solo lectura, y usa el paquete `pg` que ya tenía el proyecto.
- **Quinto flujo completo declarado:** alta de usuario con rol y primer acceso. Contraseña provisional, cambio obligatorio y solo los permisos del rol, con sus propias pruebas.

## Decisiones técnicas

| Decisión | Alternativas | Por qué |
|---|---|---|
| Cabeceras con un middleware propio en `app.js` | La librería `helmet` | La regla era no agregar dependencias, y son seis líneas. Así además se ven en `app.js`, donde las busca el revisor. |
| `X-Frame-Options: DENY` y no `SAMEORIGIN` | Permitir marcos del mismo sitio | La aplicación no usa marcos en ninguna pantalla; se buscó y no hay ningún `<iframe>`. |
| CSP solo con `frame-ancestors`, `base-uri`, `object-src` y `form-action` | Una CSP completa con `script-src` | Tailwind compila los estilos en el navegador y Alpine evalúa expresiones: una CSP de scripts rompería todas las pantallas. Queda como deuda, junto con compilar los estilos. |
| HSTS solo si la petición llegó por HTTPS | Enviarlo siempre | El estándar dice que por HTTP se ignora. Así no molesta en el desarrollo local, y en Vercel siempre llega por HTTPS. |
| Revisar la firma del contenido, además del tipo declarado | Confiar en `req.file.mimetype` | El tipo lo declara el navegador y se puede falsificar. La firma de un HTML o un SVG nunca coincide con la de un JPG, PNG o WebP. |
| Nombre con `crypto.randomUUID()` | Un paquete `uuid`, o un hash del contenido | Viene con Node y no agrega dependencias. Con un hash, dos subidas de la misma foto chocarían, y `upsert: false` las rechazaría. |
| `db/seguridad.sql` como archivo aparte, después de `functions.sql` | Una migración 10, o cambiar `functions.sql` | Una función nueva nace con los permisos por defecto. Por eso el archivo tiene que correr después de `functions.sql` y repetirse cada vez que este se vuelva a correr. Como migración quedaría antes de `functions.sql` en la cadena. Y no se toca `functions.sql`, como pedía la regla de la semana. |
| RLS sin políticas | Escribir políticas por rol | Andeliza no usa la Data API para nada. Sin políticas, nadie entra por ella, y el servidor, que es dueño de las tablas, no está sujeto a RLS. |
| No forzar `npm audit fix` | `npm audit fix --force` | Instalaría Jest 29, un cambio que rompe, para corregir avisos moderados que solo importan si un atacante controla los patrones de archivos de Jest. |
| Exportar el esquema con un script de Node | `pg_dump --schema-only` | El pedido era JSON. `pg_dump` da SQL; queda anotado como alternativa en `db/README.md`. |

## Resultados de las pruebas

| Prueba | Resultado |
|---|---|
| Unitarias | **63 de 63** (31 de la semana 7 y 32 nuevas de imágenes) |
| Integración | **108 de 108**: 53 de la semana 7 y 55 nuevas, de las que 29 son de seguridad, 10 de auditoría, 5 de usuarios, 6 de la Data API y 5 del esquema |
| Extremo a extremo (Chromium) | **1 de 1**, con las cabeceras, la CSP y Alpine en versión fija |
| Las mismas pruebas, con la aplicación conectada como dueña de las tablas **sin ser superusuario** y con `seguridad.sql` aplicado (como en Supabase) | 165 de 165 en Jest y 1 de 1 en la E2E (las 6 de la Data API se excluyeron porque necesitan crear un rol de prueba) |
| Prueba de mutaciones: 15 protecciones rotas a propósito (cabeceras, token, enlace, firma, tamaño, orden de la validación, `hasOwn`, RLS, vistas, funciones, esquema sin datos) | **15 de 15 detectadas** |
| Revisión en Chromium (acceso, privacidad en escritorio y celular, pie de página, marco ajeno) | 13 de 13, sin errores de consola ni violaciones de la CSP |
| Simulación del pipeline en una copia limpia (`main` más los tres zips) con Node 20 y 24 sobre PostgreSQL 15 | Todos los pasos en verde, incluidos `npm audit` y `seguridad.sql` (ninguna tabla sin RLS) |
| `npm audit --omit=dev` | 0 vulnerabilidades |
| `ci.yml` con actionlint | Sin errores |
| Instalación nueva `01 → 09 → functions.sql → seguridad.sql → seed-produccion.sql` con un usuario dueño, no superusuario | El administrador entra; ninguna tabla queda sin RLS; `anon` no lee nada |

## Problemas encontrados y cómo se resolvieron

- **La migración 01 cambia la zona horaria de la base `postgres`.** En la imitación de Supabase, el usuario de la aplicación no era dueño de esa base y la instalación se detuvo. En Supabase la base se llama `postgres` y su dueño es el mismo usuario, así que ahí no pasa. En el servidor de prueba se le prestó la base para continuar.
- **Las funciones de pgcrypto.** En el servidor local, pgcrypto vive en `public` y sus funciones son del superusuario. El primer `seguridad.sql` intentaba quitarles permisos y llenaba la salida de avisos. Además, quitárselos a `crypt()` habría roto el inicio de sesión. Ahora el script solo toca las funciones propias que no son de una extensión. En Supabase, pgcrypto vive en el esquema `extensions`.
- **Las vistas con `security_invoker`.** El rol de la API ya no las puede consultar, ni siquiera vacías: no tiene permiso para las funciones que usan. Es justo lo que se busca, y la prueba espera ese rechazo.
- **El conteo de mutaciones.** Las pruebas que no están dentro de un `describe` se imprimen sin `›`, y el guion las contaba como cero aunque fallaran. Se corrigió el conteo y se repitieron las cuatro mutaciones de la base.
- **Jest 30 imprime menos cuando corre dentro de un asistente de IA** (lo detecta por variables de entorno). Para la evidencia, la corrida completa con el nombre de cada prueba se hizo sin esas variables, como la verá cualquier persona.

## Uso de inteligencia artificial

**Herramienta.** Claude (Anthropic) como asistente de programación, en una sesión de trabajo sobre una copia del repositorio con PostgreSQL 15 y 16 locales. No tuvo acceso a las bases de producción ni permiso para publicar en GitHub. La rama, el Pull Request, la ejecución de `seguridad.sql` en Supabase y el `db-export.json` de producción los hago yo.

**Qué pedí.** Escribí el pedido de la semana a partir de la rúbrica:

- **Hardening:** al menos dos cabeceras de seguridad, el token de propiedad exacto, la ruta `/privacidad` enlazada desde el pie de página y el acceso, y validación estricta de las imágenes (tipo exacto, menos de 3 MB y nombre con UUID).
- **Verificación:** confirmar que las consultas de los modelos están parametrizadas y que la auditoría funciona en el inicio de sesión, las anulaciones y la configuración, y revisar las dependencias con `npm audit`.
- **Documentación:** `docs/seguridad.md` con las 5 amenazas OWASP y la tabla de los 5 flujos completos, la exportación del esquema a JSON y esta bitácora.
- **Reglas:** no romper flujos, no agregar dependencias y no tocar `functions.sql`.

**Qué se ajustó respecto del pedido.**

- **Seis cabeceras en lugar de dos**, porque cada una cierra algo distinto, y `X-Powered-By` fuera.
- **La validación de imágenes revisa también el contenido real**, no solo el tipo declarado. Se alinearon los límites de multer y de las pantallas al mismo número exacto (3000000).
- **Hizo falta SQL nuevo, aunque esperaba que no.** Al revisar la configuración apareció la Data API abierta. Para no tocar `functions.sql`, se resolvió con un archivo aparte (`db/seguridad.sql`). Antes de cambiar nada, el archivo se detiene si quien lo ejecuta no es dueño de las tablas, y trae cómo deshacerlo.
- **Se corrigió `models/cartera.js`** (`Object.hasOwn`), que el barrido de consultas encontró.
- **Alpine.js quedó en una versión exacta**, y el pipeline suma `npm audit --omit=dev --audit-level=high`.
- **El quinto flujo** (alta de usuario y primer acceso) se declaró con pruebas nuevas, y también se probó que un vendedor no pueda descargar el PDF de una venta ajena.
- **`docs/db-export.json` se generó desde una base armada con las migraciones**, no desde producción. Tiene la misma estructura, pero lo vuelvo a generar desde Supabase con el comando de `db/README.md`.

**Qué verifiqué.**

1. **Las 171 pruebas de Jest y la E2E**, en PostgreSQL 15 y 16, y otra vez conectadas con un usuario que no es superusuario.
2. **Que cada prueba detecta lo que dice cuidar:** las 15 mutaciones fallaron como debían.
3. **La Data API cerrada.** En una imitación de Supabase vi el antes (leer hashes, borrar filas, crear un administrador) y el después («permission denied» en las cuatro operaciones).
4. **Las cabeceras con `curl`** y en un navegador real, que la aplicación no se deja mostrar en un marco ajeno y que el inicio de sesión sigue funcionando con la CSP.
5. **Que el esquema exportado no trae datos.** Una prueba busca el nombre del negocio, productos, clientes y hashes, y no los encuentra.
6. **Que el texto de la política no promete nada que el sistema no haga:** 12 horas de sesión, bloqueo a los 5 intentos, una sola cookie, sin datos de tarjetas.

**Lo que reviso yo antes de fusionar:**

1. Leer el diff del PR.
2. Correr `npm test` y `npm run test:e2e` en mi equipo.
3. Ver el pipeline en verde.
4. Ejecutar `db/seguridad.sql` primero en desarrollo y después en JCL Sport y Las Flores, con una copia de seguridad antes.
5. Revisar el *Security Advisor* de Supabase.
6. En la vista previa de Vercel:
   - las cabeceras con `curl -sI`;
   - iniciar sesión;
   - cobrar una venta;
   - abrir «Imprimir PDF» en Chrome;
   - subir un logo.
7. Generar `docs/db-export.json` desde la base de desarrollo.

## Qué aprendimos

- **El hallazgo más serio no estaba en el código, sino en la configuración de un servicio.** Las consultas parametrizadas y los permisos por rol estaban bien desde la Fase 7, pero la base tenía una segunda puerta que la aplicación ni siquiera usa.
- **Revisar el origen de cada interpolación da más confianza que buscar «concatenación» a ojo.** El barrido automático encontró las 30, y una de ellas (`columnas[origen]`) confiaba en algo que no controlaba.
- **El tipo de archivo que manda el navegador es una opinión.** La firma de los primeros bytes es un hecho.
- **Una política de privacidad obliga a mirar lo que de verdad hace el sistema.** Escribirla hizo notar, por ejemplo, que las tipografías y scripts de los CDN reciben la IP del navegador.

## Lo que falta y deuda declarada

- **Ejecutar `db/seguridad.sql`** en desarrollo, JCL Sport y Las Flores, y regenerar `docs/db-export.json` desde Supabase.
- **Fusionar el PR y crear el tag `semana-8`.**
- **Una CSP con `script-src`**, que exige compilar Tailwind (deja de cargarse del CDN) y usar la versión de Alpine compatible con CSP.
- **Un token CSRF por formulario.** Hoy protegen `SameSite=Lax` y las peticiones `fetch` con JSON.
- **Un límite de intentos por IP**, además del bloqueo por cuenta.
- **Recuperación de contraseña por correo.**
- **Los 18 avisos moderados de Jest**, hasta que publique la corrección.
- **Sigue la deuda anterior:** comisión de las tarjetas, nota de crédito y más pruebas E2E.

## Evidencia

En [`evidencias/semana-8/`](../evidencias/semana-8/):

| Archivo | Qué contiene |
|---|---|
| `cabeceras-http.txt` | Las cabeceras de la página de acceso y de un archivo estático, HSTS por HTTPS, el token y `/privacidad` con `curl` |
| `resultado-pruebas.txt` | La salida completa de `npm test -- --verbose` y `npm run test:e2e`, con el nombre de cada una de las 172 pruebas |
| `mutaciones.txt` | Las 15 protecciones rotas a propósito y cuántas pruebas fallaron con cada una |
| `simulacion-data-api-supabase.txt` | El antes y el después de `seguridad.sql` con los permisos de Supabase, y las pruebas con un usuario que no es superusuario |
| `npm-audit.txt` | `npm audit`, en producción y completo |
| `login-enlace-privacidad.png`, `politica-de-privacidad.png`, `politica-de-privacidad-celular.png` y `pie-de-pagina-enlace.png` | La política y sus enlaces, con los datos inventados de la base de pruebas |

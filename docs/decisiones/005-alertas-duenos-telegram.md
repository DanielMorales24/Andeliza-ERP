# ADR 005: alertas de ventas a los administradores por Telegram, solo para el rol admin

- **Estado:** aceptada e implementada en la semana 9 (migración 11)
- **Fecha de la decisión:** semana 9 (12 de diciembre de 2026)
- **Relacionada con:** [ADR 004](004-notificaciones-telegram.md), [`docs/operacion.md`](../operacion.md#12-avisos-por-telegram-y-monitoreo), [`docs/permisos.md`](../permisos.md)

## Contexto

Los dueños quieren un mensaje en Telegram por cada venta. Ese mensaje saca del sistema datos de **todo el negocio**, así que solo debe llegarle a quien ya puede ver todas las ventas. El bot del [ADR 004](004-notificaciones-telegram.md) ya existía, pero para clientes: los identifica por su celular en `telegram_suscriptores`.

## Decisión del autor

1. **Las alertas van en `usuarios`, no en la tabla de clientes.** La migración 11 agrega `usuarios.telegram_chat_id` (único). El personal y los clientes no se mezclan.
2. **Solo el rol `admin` puede vincularse.** Es el rol de fábrica, el mismo que en toda la aplicación, y no un permiso que se le pueda dar a otro rol. La sección de Mi perfil solo se dibuja para el administrador, y las dos rutas (generar el enlace y desvincular) lo exigen en el servidor: cualquier otro rol recibe 403 y queda en la auditoría.
3. **Cada venta nueva avisa a los administradores vinculados** con «💰 Nueva venta: [comprobante] - [total]», sin el cliente. Sale después de responder a la caja. Un cobro repetido no avisa dos veces.

## Cambio del análisis de la IA al enlace pedido

El pedido era un enlace `https://t.me/<bot>?start=dueno_<id_usuario>`. **El id es un número consecutivo y el bot es público**: cualquiera podía escribir `/start dueno_1` y recibir todas las ventas, porque el administrador suele ser el 1. Revisar el rol no lo impide, ya que el atacante elige justo el id del administrador. Por eso:

- **Un código de un solo uso, no el id.** El administrador genera el enlace en Mi perfil y obtiene un código aleatorio (24 bytes, 32 caracteres) que vence en 15 minutos.
- **Solo la huella en la base.** Se guarda su SHA-256, no el código: con una copia de la base no se puede vincular otro chat.
- **Se gasta al primer uso**, sirva o no.
- **El rol se comprueba dos veces:** al vincular y en cada envío. Si alguien deja de ser administrador o se desactiva, deja de recibir alertas aunque su chat siga guardado.
- **Sin QR, solo un enlace con un botón para copiarlo.** El QR de `/suscripcion` lo dibuja un servicio externo, que recibiría el código.

## Alternativas consideradas

| Alternativa | Por qué no se eligió |
|---|---|
| **Guardar a los dueños en `telegram_suscriptores`** | Mezcla clientes con personal, y el celular no dice quién es administrador |
| **El id del usuario en el enlace** | Se adivina: con `/start dueno_1` cualquiera recibiría las ventas |
| **Un permiso nuevo que cualquier rol pueda tener** | Decisión del autor: solo el rol `admin`. Las ventas de todo el negocio fuera del sistema son cosa del dueño |
| **Mostrar el enlace como QR** | El QR lo dibuja un servicio externo, que recibiría el código |

## Consecuencias

**Positivas**

- **Un vendedor no puede vincularse:** ni ve la sección ni puede pedir el enlace (403), y un enlace ajeno, vencido o usado no sirve.
- **Todo queda en la auditoría:** generar el enlace, vincular, el intento rechazado y desvincular.
- **El dueño se da de baja como quiera:** `/stop`, bloquear el bot o *Desvincular* en Mi perfil.

**Negativas y cómo se manejan**

- **Cada administrador vincula su propio Telegram**, con su sesión iniciada. No se puede hacer por otro.
- **El enlace dura 15 minutos.** Si vence, se genera otro: el nuevo reemplaza al anterior.
- **La alerta de base caída sigue yendo a `TELEGRAM_CHAT_ID_ALERTAS`.** Con la base caída no se puede leer qué administradores están vinculados.

## Alerta de base caída sin cron

El autor pidió también la forma más sencilla de vigilar la base que no necesitara su intervención. Además de `/api/cron/salud`, la aplicación ahora avisa sola:

- **Cuándo.** Una consulta real que no alcanza la base: conexión rechazada o cortada, proyecto pausado, contraseña rechazada.
- **Cómo confirma.** Espera 2 s, vuelve a probar y solo alerta si sigue caída. Comparte con el cron la espera de 30 minutos entre alertas.
- **Qué necesita.** Nada más que el bot y `TELEGRAM_CHAT_ID_ALERTAS`.
- **Su límite.** Solo se entera si alguien está usando el sistema. El cron de GitHub Actions, cada 5 minutos, cubre el resto.

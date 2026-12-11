# ADR 004: avisos por Telegram, con el cliente identificado por su número de celular

- **Estado:** aceptada e implementada en la semana 9 (migración 10)
- **Fecha de la decisión:** semana 9 (11 de diciembre de 2026)
- **Relacionada con:** [ADR 002](002-una-instancia-por-cliente.md), [`docs/operacion.md`](../operacion.md#12-avisos-por-telegram-y-monitoreo), [bitácora de la semana 9](../bitacora/semana-9.md)

## Contexto

Se necesitaban dos avisos fuera del sistema:

1. **Al cliente**, el aviso de su compra: el comprobante y el total, sin que tenga que pedirlo.
2. **Al administrador**, una alerta cuando una instancia pierde la conexión con su base, antes de que lo note un cajero.

Las condiciones:

- **Debía quedar listo esa misma semana.**
- **Cada negocio es una instancia aparte** ([ADR 002](002-una-instancia-por-cliente.md)), en funciones serverless de Vercel.
- **A un cliente no se le puede pedir un dato técnico**, como el identificador de un chat.

## Análisis de la IA

El autor pidió primero la API de WhatsApp de Meta (WhatsApp Cloud API). El análisis de la IA, antes de programar, encontró tres límites:

- **Plantillas.** Fuera de las 24 horas siguientes al último mensaje del cliente, Meta solo entrega **plantillas aprobadas**. Un aviso de compra con texto libre casi nunca llegaría, y la alerta al administrador tampoco.
- **Consentimiento.** Meta exige que la persona haya **aceptado** recibir mensajes del negocio. La tabla de clientes no guarda ese permiso.
- **Costo.** Meta cobra cada plantilla entregada.

## Decisión del autor

1. **Telegram en lugar de WhatsApp.** Además de las plantillas, la verificación del negocio en Meta tarda de 2 a 7 días y ponía en riesgo la entrega de la semana. La Bot API de Telegram es gratuita, el bot se crea en minutos con BotFather y no exige plantillas.
2. **El número de celular como identificador.** Se guarda en una **tabla independiente, `telegram_suscriptores`**, que une el número (normalizado con el código del país) con el chat del bot. Así no se exige ningún conocimiento técnico al cliente y la tabla `clientes` no cambia. La unión con un cliente se hace comparando ese número con el teléfono de su ficha.
3. **El cliente se suscribe con el botón «Compartir mi número»** (propuesta del análisis, aceptada). Escanea el QR de `/suscripcion`, presiona *Iniciar* y toca ese botón. Telegram entrega entonces el número de **su propia cuenta**, ya verificado, y el bot comprueba que el contacto sea de quien escribe. Con un número escrito a mano, cualquiera podría poner el de otra persona y recibir los avisos de sus compras.
4. **La caja decide cada aviso** con la casilla «Notificar por Telegram», desmarcada por defecto. Solo una venta **nueva** avisa: el reintento de un cobro que ya había llegado no avisa dos veces.
5. **El monitoreo** es una ruta, `GET /api/cron/salud`, protegida con `CRON_SECRET`. Un servicio externo la llama cada 5 minutos. Si la base no responde, el mismo bot alerta al administrador, como máximo una vez cada 30 minutos.

## Alternativas consideradas

| Alternativa | Por qué no se eligió |
|---|---|
| **WhatsApp Cloud API** | La verificación de 2 a 7 días, las plantillas aprobadas y el permiso por cliente no cabían en la semana. El costo es por mensaje |
| **SMS** | Cuesta cada mensaje |
| **Correo** | Baja urgencia: un aviso de compra o una alerta de caída se lee tarde |
| **Pedirle al cliente su «chat ID»** | Nadie sabe qué es. El número de celular, en cambio, lo conoce todo el mundo |
| **Que el cliente escriba su número** | Permite suplantar a otro cliente y averiguar quién es cliente del negocio |
| **Una columna en `clientes`** | Mezcla la suscripción con la ficha. Con la tabla aparte, el número se vincula aunque varios clientes lo compartan, y la ficha no cambia |

## Consecuencias

**Positivas**

- **Sin costo y sin trámites:** se activa por instancia con variables de entorno (sección 12 de [`operacion.md`](../operacion.md#12-avisos-por-telegram-y-monitoreo)).
- **El aviso nunca frena ni rompe un cobro.** Sale después de responder, con 3 s de límite, y una falla de Telegram no toca la venta.
- **La persona controla su suscripción:** `/stop` o bloquear el bot la dan de baja. La política de privacidad lo declara en la instancia que usa el bot.

**Negativas y cómo se manejan**

- **El cliente necesita Telegram**, y su ficha tiene que tener su celular. Sin eso, la vista de éxito del cobro dice por qué no salió el aviso.
- **Un bot por instancia.** Telegram entrega las actualizaciones de un bot a una sola dirección (webhook), y cada negocio vive en su propia instancia. La evolución de abajo lo resuelve.
- **La espera de 30 minutos entre alertas vive en la memoria** de cada instancia de Vercel: puede llegar alguna alerta de más.
- **Si Vercel entero cae, esta ruta tampoco responde.** Ese caso lo detecta el propio servicio externo, que avisa por su cuenta.

## Evolución: un solo bot para todos los negocios con *deep linking*

Telegram permite pasar un parámetro al iniciar el bot: `https://t.me/<bot>?start=<valor>`. Con eso, un solo bot puede atender a todas las instancias:

1. El QR de JCL Sport apunta a `?start=jclsport` y el de Las Flores a `?start=lasflores`.
2. El webhook recibe `/start jclsport`, consulta la configuración de esa base y responde con el nombre de la empresa correspondiente.
3. El número compartido se busca entre los clientes de esa empresa.

Para dar ese paso hace falta:

- **Un punto de entrada común.** El webhook de un bot es una sola dirección, pero cada negocio tiene su propio despliegue y su propia base. Ese punto tiene que reenviar cada actualización a la instancia correcta, o conocer la base de cada una.
- **Recordar qué chat está con qué empresa.** El parámetro solo llega con `/start`: el mensaje del contacto, que viene después, ya no lo trae. Una misma persona puede ser cliente de dos negocios, así que la unión es por chat **y** por empresa.
- **Nada en los avisos de venta.** Cualquier instancia puede enviar con el mismo token.

No se programa ahora. Mientras haya pocos negocios, un bot por instancia es más simple y no agrega una pieza común que, si fallara, afectaría a todos.

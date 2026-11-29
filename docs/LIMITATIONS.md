# Limitaciones técnicas y desclaimer

## Naturaleza no oficial

Baileys es una integración **no oficial** del protocolo de WhatsApp Web. No está afiliada ni autorizada por WhatsApp. Esta aplicación es software local y gratuito; úsala bajo tu responsabilidad y respetando los términos de servicio de WhatsApp. **No incluye mecanismos para evadir antispam, bloqueos ni controles de seguridad.**

## Funciones no soportadas o parciales

| Función | Estado |
|---|---|
| Verificación del ack final del servidor en estados | No disponible en la API pública de Baileys 6.7.24. Se registra éxito solo cuando `sendMessage` devuelve `message.id`; el ack `479` de cuentas LID puede no detectarse. |
| Publicar estado "para todos mis contactos" sin lista | No soportado. `statusJidList` debe contener JIDs; se recopilan de la sincronización de contactos. |
| Más de 1000 destinatarios en un estado | No recomendado: se han reportado errores `No sessions`. La app limita la audiencia a 1000. |
| Leer/alterar la privacidad de estados del móvil | La app no la cambia. Configúrala en WhatsApp → Privacidad → Estado. |
| Expresiones CRON arbitrarias | **Sí soportadas** en estados y campañas (5 campos: minuto hora día mes díaSemana), validadas con `node-cron` y calculadas en la zona horaria local. El disparador global sigue siendo `SCHEDULER_TICK_CRON`. Se admite `*`, listas, rangos y pasos (`*/15`). No se admiten campos de segundos ni alias (`@daily`). |
|ffmpeg | Opcional. Sin él no se calcula la duración de los vídeos ni se generan miniaturas de vídeo; el envío funciona igual. |
| Sincronización de contactos incompleta | Si WhatsApp no envía todos los contactos en el history sync, usa la audiencia manual en WhatsApp → "Audiencia de estados". |
| Sesiones simultáneas | Una sola cuenta y una sola conexión activa por instalación. |
| Multiinstancia / servidor remoto | No soportado: la app escucha en `127.0.0.1` por diseño. |

## Funciones verificadas con la cuenta real (2026-11-24)

1. Vinculación QR real y persistencia de sesión.
2. Obtención de grupos reales (290 grupos).
3. Envío de imagen con caption a grupo real con `messageId` de confirmación.
4. Publicación de estado con fotografía vía `status@broadcast` con `messageId`.
5. Publicación de estado con vídeo vía `status@broadcast` con `messageId`.

La aplicación nunca simula una conexión ni un envío. La verificación visual en el móvil (que el estado aparece en "Mi estado") depende de la privacidad y del ack del servidor; consulta el primer punto de este documento.

## Recuperación apagado

- Las tareas viven en SQLite. Al reiniciar se recupera la cola y se evaluan las programaciones.
- Política por defecto: `skip` (no se disparan todas las atrasadas). `run_once` y `run_all` son configurables por tarea.
- `run_all` está limitado a 50 huecos para evitar flooding.

## AI Sales Agent

- Los modelos listados en la documentación pública de NVIDIA pueden estar retirados (`HTTP 410`). El modelo verificado con esta key es `nvidia/nemotron-3.5-lightning-30b-a3b`. Se configura en IA · Configuración.
- El modelo activo **no admite multimodal** en este endpoint (`HTTP 400: multimodal processing is not enabled`). El análisis visual queda implementado pero muestra el error real; no se simula. Para usarlo, configura un modelo con visión disponible en tu cuenta.
- WhatsApp no siempre expone el mensaje original al que se responde un estado. Sin referencia verificable el agente **no responde** (regla deliberada).
- El agente no puede confirmar disponibilidad real ni inventar precios: si el dato no está en la base de conocimiento, deriva a un humano.
- Las pruebas automatizadas usan objetos de mensaje internos para verificar el filtro; **no simulan** WhatsApp ni las respuestas de NVIDIA (la llamada a NVIDIA es real). Las pruebas con clientes reales requieren intervención humana.

## Seguridad de credenciales

- Los credenciales de Baileys se guardan con `useMultiFileAuthState` en `data/auth` (formato propio JSON de Baileys, **no en la base de datos**).
- En Windows se aplica una ACL con `icacls` al directorio de credenciales al iniciar.
- No se guardan contraseñas ni tokens en texto plano en SQLite.
- No se exponen los credenciales por HTTP ni WebSocket: el QR se envía únicamente al navegador local.

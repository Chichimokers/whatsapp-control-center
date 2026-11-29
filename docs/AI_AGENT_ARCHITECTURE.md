# NVIDIA AI Sales Agent — análisis y arquitectura

## FASE 1: investigación

### NVIDIA API (verificado 2026-11-24)

- Endpoint: `POST https://integrate.api.nvidia.com/v1/chat/completions` (OpenAI-compatible), base `https://integrate.api.nvidia.com/v1`.
- Autenticación: `Authorization: Bearer $NVIDIA_API_KEY`.
- Parámetros compatibles: `model`, `messages` (roles `system`, `context`, `user`, `assistant`), `temperature`, `top_p`, `max_tokens`, `stream`, `tools`.
- Respuesta: `choices[0].message.content`, `usage.{prompt_tokens,completion_tokens,total_tokens}`, `model`.
- Modelos de conversación candidatos documentados: `meta/llama-3.1-8b-instruct` (rápido/barato), `meta/llama-3.3-70b-instruct`, `nvidia/llama-3.3-nemotron-super-49b-v1.5`.
- Visión: se usa el mismo endpoint con `content` array (`text` + `image_url` con data URL) cuando el modelo seleccionado lo soporta; la capacidad depende del modelo, no se asume.
- Resultado de la prueba real desde este entorno: `GET /v1/models` devuelve 403 (WAF), pero `POST /chat/completions` funciona con la key `NVIDIA_API`. Los modelos antiguos devuelven `410 end of life`; el modelo verificado como activo es **`nvidia/nemotron-3.5-lightning-30b-a3b`** (también `nvidia/nemotron-3.5-bolt-e4b`).
- Ese modelo no tiene multimodal habilitado en el endpoint (400 al enviar `image_url`), por lo que el análisis visual queda implementado y pendiente de configurar un modelo con visión. Nunca se simula una respuesta.

### Código existente reutilizado

- `BaileysProvider`: único punto que toca Baileys. Se amplía con evento `message`.
- `sessionService.provider.sendMessage`: se añade `sendText` al proveedor para respuestas.
- `PostRecipient.messageId` + `HistoryEntry`: confirman envíos reales; se usa para crear `Publication`.
- `Campaign`, `MediaAsset`, `Group`: claves de atribución.
- `SchedulerService`/`JobQueueService`: no se duplican; el agente usa su propio pipeline en memoria + persistencia.

## FASE 2: registro y atribución de publicaciones

Modelo `Publication`:
`publicationId`, `campaignId`, `productId`, `mediaId`, `waMessageId`, `kind` (group_media|status_image|status_video|status_text), `groupJid`, `caption`, `publishedAt`, `status`, `context` (JSON), `serviceWindowUntil`, `agentEnabled`.

Se crea automáticamente cuando un trabajo termina con `messageId` real (en `messageService.execute` y `statusService.execute`). El `productId` se resuelve por:
1. `Product.media` que contenga el `mediaId` publicado;
2. producto por defecto de la campaña;
3. coincidencia exacta del nombre/identificador en el caption.

## FASE 3-4: conocimiento y NVIDIA

- `Product` con campos comerciales completos, `ProductFaq`, `ProductDocument`, `ProductMedia`.
- Búsqueda RAG: tabla FTS5 de SQLite (`product_fts`) sobre nombre, id, categoría, descripción, specs, FAQ; *fallback* a `LIKE` si FTS5 no está disponible.
- `NvidiaAIService`: capa aislada, configuración en backend (key solo desde `NVIDIA_API`), modelo, temperatura, max tokens, timeout, latencia, usage y errores. `testConnection()` y `describeImage()`.

## FASE 5-9: filtro, respuestas, memoria y derivación

Pipeline determinista `AiAgentService.handle(message)`:

1. Ignorar `fromMe`, bots, duplicados (`waMessageId` único), fuera de ventana, conversación en modo humano o agente desactivado.
2. Candidato por respuesta directa (`quotedMessageId` ∈ publications).
3. Candidato por mención en grupo + publicación activa reciente + intención comercial verificable.
4. Candidato por referencia a estado publicado por nosotros.
5. Candidato por producto activo mencionado por nombre/id.
6. Si no hay candidato → `AiDecision(reason)` y salir **sin llamar a NVIDIA**.
7. Con candidato → recuperar producto/FAQ (RAG), construir contexto, pedir a NVIDIA, validar la respuesta (sin inventar precios/datos), enviar por WhatsApp, guardar memoria y conversación.
8. Derivar a humano si lo pide o si falta información crítica.

`AiConversation` por JID con `mode` (ai|human), `productId`, `publicationId`, `expiresAt`.
`AiDecision` registra **todos** los mensajes ignorados y su razón.
Límites configurables por usuario/grupo/hora.

## FASE 10: dashboard

Nuevo apartado `AI SALES AGENT` con: estado del agente/NVIDIA, productos, base de conocimiento, análisis de imágenes, conversaciones, reglas, derivaciones, historial y estadísticas.

## Riesgos

- 403 de NVIDIA desde este entorno: cualquier funcionalidad que dependa de la API no puede ejecutarse aquí; se entrega implementada y con diagnóstico real, no simulada.
- WhatsApp no expone siempre el mensaje de estado original: si no hay referencia verificable, el agente no responde (regla deliberada).
- Obtener "quién respondió a un estado" depende del evento que WhatsApp envíe; se soporta cuando `quotedMessageId`/contexto está presente.

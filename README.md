# WhatsApp Control Center

Aplicación **local y gratuita** para administrar tu WhatsApp desde un dashboard web en Windows 10/11. Sin APIs de pago, sin SaaS, sin servicios cloud. Todo se ejecuta en tu PC.

Repositorio: **https://github.com/Chichimokers/whatsapp-control-center**

> Baileys es una integración no oficial de WhatsApp Web. Úsala de forma responsable y respetando los términos de WhatsApp. Consulta [`docs/LIMITATIONS.md`](docs/LIMITATIONS.md).

## Requisitos

- Node.js 24 (funciona con >= 20.19).
- Windows 10/11 (también funciona en Linux/macOS).
- WhatsApp en el móvil con la función *Dispositivos vinculados*.
- Opcional: FFmpeg/ffprobe en PATH para duración de vídeos y miniaturas.

## Instalación (3 comandos)

```bat
cd D:\Proyectos\wasapventa
scripts\install.bat
scripts\start.bat
```

Abre **http://127.0.0.1:3000** (se abre automáticamente).

Para desarrollo con recarga automática:

```bat
scripts\dev.bat
```

Frontend en `http://127.0.0.1:5173`, API en `http://127.0.0.1:3000`.

Detener: `scripts\stop.bat`.

Prueba integral de la API (sin usar tu cuenta de WhatsApp):

```bat
node scripts\smoke-test.mjs
```

Verifica importación real, deduplicación SHA-256, persistencia en SQLite, programación, idempotencia del planificador, cancelación e historial.

Otras pruebas:

```bat
npm run test:cron     :: estados/campanas con expresion CRON, validacion y nextRunAt
npm run test:real     :: pruebas reales con la cuenta vinculada (grupo + estados)
```

## Vinculación por QR

1. Entra en **WhatsApp** en el menú lateral (o en el dashboard, tarjeta de conexión).
2. Pulsa **Conectar / reanudar** si no se conectó automáticamente.
3. Aparece un **QR real generado por Baileys**. Escanéalo con:
   WhatsApp → ⋮ → *Dispositivos vinculados* → *Vincular dispositivo*.
4. El estado pasa a `connected` con tu JID. El QR se renueva solo cuando expira.
5. La sesión se guarda en `data/auth` y se restaura en cada inicio. **Cerrar sesión** borra esas credenciales.

Nunca se muestra "conectado" sin una sesión válida confirmed por el socket.

## Flujo recomendado

1. **Grupos** → *Sincronizar grupos*. Marca favoritos, crea listas (Amigos, Gaming, Clientes, Trabajo, Comunidad) y selecciona los destinatarios.
2. **Biblioteca** → importa fotografías/vídeos (arrastra y suelta), añade captions reutilizables, etiquetas, carpetas y colecciones. Los archivos se deduplican por SHA-256.
3. **Publicaciones** → selecciona imágenes, escribe un caption por imagen, elige grupos y pulsa *ENVIAR AHORA* (o programa). Cada destinatario se registra individualmente con su `messageId` o su error.
4. **Estados** → foto / vídeo / texto → *PUBLICAR ESTADO*. La audiencia se configura en la pestaña WhatsApp.
5. **Campañas** → agrupa archivos, captions y grupos; cada elemento muestra una **vista previa de la imagen**, ajusta intervalo y confirmación; activa o ejecuta.
6. **Calendario** → revisa, activa/desactiva y edita programaciones. Los estados y las campañas también admiten **expresión CRON** (p. ej. `0 9 * * 1-5` o `*/15 * * * *`).
7. **Historial** → filtra y exporta CSV.

## Arquitectura

```
server/src/
  providers/    WhatsAppProvider (interfaz) + BaileysProvider (único que importa Baileys)
  services/     Session, Group, Message, Status, Media, Campaign, Scheduler, JobQueue, History, Settings
  routes/       API REST (/api)
  index.ts      Express + WebSocket (/ws) + arranque/reconexión
web/src/        React + Vite + Tailwind + Lucide (10 páginas)
prisma/         schema.prisma + migraciones SQLite
research/       prueba funcional independiente de Baileys
```

- El frontend **no accede directamente** a Baileys.
- Persistencia en `data/wacc.db` (SQLite).
- Cola persistente con idempotencia (`dedupeKey`), reintentos con backoff, recuperación tras reinicio y pausa automática ante errores repetidos.
- Límite de frecuencia configurable (`RATE_LIMIT_MS`, por defecto 2500 ms) y pausas entre envíos.
- Logs estructurados en consola y `data/app.log`.

## Variables de entorno

Copia `.env.example` a `.env` y ajusta si hace falta:

| Variable | Default | Uso |
|---|---|---|
| `HOST` / `PORT` | `127.0.0.1` / `3000` | Escucha local |
| `WACC_DATABASE_URL` | `file:../data/wacc.db` | SQLite (nombre propio para no chocar con otros proyectos) |
| `AUTH_DIR` | `./data/auth` | Credenciales de Baileys |
| `RATE_LIMIT_MS` | `2500` | Pausa mínima entre envíos |
| `MAX_BATCH_SIZE` | `25` | Lote máximo por campaña |
| `MAX_CONSECUTIVE_FAILURES` | `5` | Pausa automática de la cola |
| `SCHEDULER_TICK_CRON` | `*/1 * * * *` | Evaluación de programaciones |

## API principal

`GET /api/health`, `/api/session/*`, `/api/groups/*`, `/api/media/*`, `/api/posts/*`, `/api/status/*`, `/api/campaigns/*`, `/api/scheduler/*`, `/api/queue/*`, `/api/history`, `/api/dashboard`, `/api/settings/*`.

Eventos WebSocket en `/ws`: `session.status`, `session.qr`, `groups.synced`, `job.updated`, `post.updated`, `history.created`, `campaign.updated`, `queue.paused`.

## Prueba funcional de Baileys (FASE 1)

```bat
cd research\baileys-probe
npx tsx probe.ts --selftest
```

Para validar con tu cuenta (requiere tu autorización y QR):

```bat
npx tsx probe.ts --qr --stay
npx tsx probe.ts --groups
npx tsx probe.ts --send-image "jid@g.us" foto.png "caption de prueba"
npx tsx probe.ts --status-image foto.png "Estado de prueba"
npx tsx probe.ts --status-video video.mp4 "Estado en vídeo"
```

Detalles de la investigación: [`docs/RESEARCH.md`](docs/RESEARCH.md).

## AI Sales Agent (NVIDIA)

Añadido el apartado **IA** en el menú lateral (Dashboard, Productos, Conversaciones y Configuración).

- **No es un chatbot general**: solo responde si existe evidencia verificable de una publicación realizada por el sistema (respuesta a un `messageId` propio, mención en grupo + publicación activa, estado publicado o producto con campaña activa). Todo lo demás se ignora y se registra con su motivo.
- El filtro determinista corre **antes** de llamar a NVIDIA. El clasificador de IA es complementario y, si la API falla, el filtro determinista manda.
- API Key: variable de entorno `NVIDIA_API` (o `NVIDIA_API_KEY`). **Nunca** se envía al navegador ni se guarda en SQLite.
- Modelo verificado y activo por defecto: `nvidia/nemotron-3.5-lightning-30b-a3b` (OpenAI-compatible). Muchos modelos de la documentación ya están retirados (`HTTP 410`); cámbialo en **IA · Configuración** si tu cuenta tiene otros.
- Visión: el endpoint admite `image_url`, pero el modelo activo no tiene multimodal habilitado (`HTTP 400`). Las propuestas visuales se entregan como **pendientes de revisión humana**; configura un modelo con visión en `Modelo de visión` cuando tu cuenta lo tenga disponible.
- Base de conocimiento: productos con precio, disponibilidad, características, garantía, FAQ y documentos; búsqueda SQLite FTS5 con fallback a `LIKE`. Importación real de TXT/MD/CSV/JSON/PDF/DOCX/XLSX.
- Derivación a humano: al pedir "hablar con una persona", el modo de la conversación pasa a `humano` y el agente deja de responder hasta que reactives la conversación o resuelvas la derivación.
- **Envíos conjuntos**: una publicación o estado con varias fotos aparece como **una sola tarjeta** en el lateral, con un caption editable por foto. Internamente se registra un destinatario por imagen para saber cuál se envió y cuál falló.
- **Edición de programaciones en tiempo real**: en *Calendario* puedes editar cualquier tarea (incluidas CRON). Al guardar se descartan los huecos antiguos y se recalcula `nextRunAt` con la nueva configuración: cambias 09:00 → 09:15 y se ejecuta a las 09:15 aunque sea un minuto después.
- **Notificaciones en tiempo real**: avisos en pantalla al enviar publicaciones/estados, fallar trabajos, pausarse la cola, sincronizarse grupos o derivar una conversación a humano. Hay un centro de actividad (campana) en la cabecera y, si lo activas en *Configuración*, notificaciones del navegador.
- **Estados de carga**: tarjetas, tablas, listas, selectores de fotos/grupos y cabecera muestran esqueletos animados mientras cargan, en lugar de pantallas vacías.
- **Diseño responsive**: menú lateral en drawer en móvil, tablas con scroll horizontal, modales y tarjetas adaptados a pantallas pequeñas.
- **Captions con IA** en campañas, estados y publicaciones a grupos: botón **«Generar caption con IA»** y **«Generar todos»**. Usa la misma API Key NVIDIA y la ficha del producto vinculado a cada imagen (o un producto elegido manualmente). La sugerencia siempre se puede editar antes de enviar; si no hay producto vinculado, invita a consultar sin inventar datos. Opcionalmente activa *«Usar visión para generar captions»* en IA · Configuración si tu modelo admite imágenes.

Pruebas del agente:

```bat
npm run test:ai     :: filtro determinista + llamada real a NVIDIA (sin envíos)
```

Para las pruebas en vivo con tus contactos usa el grupo de prueba y publica un producto; el dashboard de IA muestra cada decisión, motivo de ignorado, latencia y consumo.

## Solución de problemas

- **No aparece el QR**: pulsa *Conectar*, revisa `data/app.log`. Si dice `logged_out`, pulsa *Cerrar sesión* y vuelve a vincular.
- **Los grupos no aparecen**: asegúrate de que el estado sea `connected` y pulsa *Sincronizar grupos*.
- **El estado no se ve en el móvil**: revisa la audiencia (debe tener contactos) y la privacidad de estados. Consulta `docs/LIMITATIONS.md` (casos LID).
- **La cola está pausada**: ve a *Configuración* → *Reanudar cola*.

## Licencias

- @whiskeysockets/baileys: MIT.
- React, Vite, Tailwind, Express, Prisma, Sharp, node-cron, Lucide: open source (consulta cada paquete).
- Este proyecto: uso local y personal.

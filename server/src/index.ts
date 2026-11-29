import fs from 'node:fs'
import http from 'node:http'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import express from 'express'
import { WebSocketServer, type WebSocket } from 'ws'
import { config, ensureDirs } from './config.js'
import { connectDb, disconnectDb } from './db.js'
import { logger } from './logger.js'
import { bus } from './events.js'
import { api } from './routes/api.js'
import { aiApi } from './routes/ai.js'
import { errorHandler } from './http.js'
import { sessionService } from './services/WhatsAppSessionService.js'
import { groupService } from './services/WhatsAppGroupService.js'
import { messageService } from './services/WhatsAppMessageService.js'
import { statusService } from './services/WhatsAppStatusService.js'
import { campaignService } from './services/CampaignService.js'
import { jobQueue } from './services/JobQueueService.js'
import { scheduler } from './services/SchedulerService.js'
import { aiAgent } from './services/AiAgentService.js'

function deployMigrations() {
  const npx = process.platform === 'win32' ? 'npx.cmd' : 'npx'
  const result = spawnSync(`${npx} prisma migrate deploy`, {
    cwd: config.root,
    env: process.env,
    encoding: 'utf8',
    shell: true,
  })
  if (result.status !== 0) {
    logger.error({ stdout: result.stdout, stderr: result.stderr }, 'falló la aplicación de migraciones')
    throw new Error('No se pudieron aplicar las migraciones de SQLite')
  }
  logger.info('migraciones aplicadas')
}

// Baileys/libsignal imprime volcados internos ("Closing session") directamente
// por console.log; se ocultan para que la consola muestre solo eventos útiles.
const isNoise = (value: unknown) =>
  typeof value === 'string' &&
  (value.startsWith('Closing session:') ||
   value.startsWith('Session error:') ||
   value.startsWith('Failed to decrypt message with any known session') ||
   value.includes('MessageCounterError: Key used already'))

const originalLog = console.log.bind(console)
console.log = (...args: unknown[]) => { if (!isNoise(args[0])) originalLog(...args) }
const originalError = console.error.bind(console)
console.error = (...args: unknown[]) => { if (!isNoise(args[0])) originalError(...args) }

process.on('unhandledRejection', reason => {
  logger.error({ reason }, 'promesa no manejada (normalmente consulta interna de Baileys)')
})

async function bootstrap() {
  ensureDirs()
  deployMigrations()
  await connectDb()
  await groupService.seedLists()
  await aiAgent.seedRules()

  jobQueue.register('send_group_media', async (payload, job) => {
    await messageService.execute(payload.postId, { reset: !!payload.resetRecipients && job.attempt === 1, runKey: payload.slot ?? job.id })
  })
  jobQueue.register('publish_status', async (payload, job) => {
    await statusService.execute(payload.postId, { reset: !!payload.resetRecipients && job.attempt === 1, runKey: payload.slot ?? job.id })
  })
  jobQueue.register('campaign_batch', async payload => {
    await campaignService.runNow(payload.campaignId)
  })
  jobQueue.register('sync_groups', async () => {
    await groupService.safeSync()
  })

  const recovered = await jobQueue.recoverStale()
  if (recovered) logger.warn({ recovered }, 'trabajos recuperados tras reinicio')
  jobQueue.start()
  scheduler.start()

  const app = express()
  app.disable('x-powered-by')
  app.use(express.json({ limit: '4mb' }))
  app.use('/api', api)
  app.use('/api/ai', aiApi)
  app.use(errorHandler)
  app.get('/api/health', (_req, res) => res.json({ ok: true, time: new Date().toISOString() }))

  const dist = path.join(config.root, 'web', 'dist')
  if (fs.existsSync(dist)) {
    app.use(express.static(dist))
    app.get('*', (_req, res) => res.sendFile(path.join(dist, 'index.html')))
  } else {
    app.get('/', (_req, res) => {
      res.status(200).send('<h1>WhatsApp Control Center API</h1><p>Inicia el frontend con <code>npm run dev:web</code>.</p>')
    })
  }

  const server = http.createServer(app)
  const wss = new WebSocketServer({ server, path: '/ws' })
  const clients = new Set<WebSocket>()
  wss.on('connection', ws => {
    clients.add(ws)
    ws.send(JSON.stringify({ type: 'session.status', data: sessionService.getStatus(), at: new Date().toISOString() }))
    ws.on('close', () => clients.delete(ws))
  })
  bus.on('app', event => {
    const payload = JSON.stringify(event)
    for (const ws of clients) {
      if (ws.readyState === ws.OPEN) ws.send(payload)
    }
  })

  server.on('error', err => {
    logger.error({ err, host: config.host, port: config.port }, 'no se pudo abrir el puerto; elige otro con WACC_PORT')
    process.exit(1)
  })
  server.listen(config.port, config.host, () => {
    fs.writeFileSync(path.join(config.dataDir, 'server.pid'), String(process.pid))
    logger.info(`WhatsApp Control Center escuchando en http://${config.host}:${config.port}`)
  })

  // Restaura la sesión persistida (o emite un QR real si no hay credenciales válidas).
  void sessionService.connect().catch(err => {
    logger.error({ err }, 'conexión inicial con WhatsApp fallida')
  })
  void groupService.safeSync().catch(() => undefined)

  const shutdown = async () => {
    logger.info('apagando servicio...')
    scheduler.stop()
    jobQueue.stop()
    await sessionService.disconnect().catch(() => undefined)
    await disconnectDb()
    server.close(() => process.exit(0))
    setTimeout(() => process.exit(0), 3000).unref()
  }
  process.on('SIGINT', () => void shutdown())
  process.on('SIGTERM', () => void shutdown())
}

void bootstrap()

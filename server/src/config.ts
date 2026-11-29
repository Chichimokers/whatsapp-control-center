import path from 'node:path'
import fs from 'node:fs'
import { execFileSync } from 'node:child_process'

const root = process.cwd()

function readEnvFile(file: string) {
  if (!fs.existsSync(file)) return
  for (const raw of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    const line = raw.trim()
    if (!line || line.startsWith('#')) continue
    const eq = line.indexOf('=')
    if (eq < 0) continue
    const key = line.slice(0, eq).trim()
    const value = line.slice(eq + 1).trim().replace(/^["']|["']$/g, '')
    // El archivo .env del proyecto manda sobre variables globales del sistema
    // (por ejemplo, un DATABASE_URL ajeno de otro proyecto).
    process.env[key] = value
  }
}

readEnvFile(path.join(root, '.env'))

function resolve(p: string) {
  return path.isAbsolute(p) ? p : path.resolve(root, p)
}

function num(key: string, fallback: number) {
  const v = Number(process.env[key])
  return Number.isFinite(v) && v > 0 ? v : fallback
}

export const config = {
  root,
  host: process.env.HOST ?? '127.0.0.1',
  port: num('WACC_PORT', num('PORT', 3000)),
  dataDir: resolve(process.env.DATA_DIR ?? './data'),
  authDir: resolve(process.env.AUTH_DIR ?? './data/auth'),
  mediaDir: resolve(process.env.MEDIA_DIR ?? './data/media'),
  databaseUrl: process.env.WACC_DATABASE_URL ?? 'file:../data/wacc.db',
  rateLimitMs: num('RATE_LIMIT_MS', 2500),
  maxBatchSize: num('MAX_BATCH_SIZE', 25),
  maxMediaMb: num('MAX_MEDIA_MB', 100),
  maxConsecutiveFailures: num('MAX_CONSECUTIVE_FAILURES', 5),
  queuePollMs: num('QUEUE_POLL_MS', 1000),
  schedulerCron: process.env.SCHEDULER_TICK_CRON ?? '*/1 * * * *',
  logLevel: process.env.LOG_LEVEL ?? 'info',
  logFile: resolve(process.env.LOG_FILE ?? './data/app.log'),
  isDev: process.env.NODE_ENV !== 'production',
}

export function ensureDirs() {
  for (const dir of [config.dataDir, config.authDir, config.mediaDir, path.dirname(config.logFile)]) {
    fs.mkdirSync(dir, { recursive: true })
  }
  // En Windows, restringir el directorio de credenciales al usuario actual.
  if (process.platform === 'win32') {
    try {
      const user = process.env.USERNAME ?? process.env.USER
      if (user) execFileSync('icacls', [config.authDir, '/grant', `${user}:(OI)(CI)F`, '/inheritance:e'], { stdio: 'ignore' })
    } catch { /* icacls no disponible: no es fatal */ }
  }
}

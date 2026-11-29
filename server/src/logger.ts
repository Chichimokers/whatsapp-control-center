import path from 'node:path'
import pino from 'pino'
import { config } from './config.js'

const level = config.logLevel as pino.Level

// Consola legible (HH:MM:SS, colores) + copia JSON en data/app.log.
const transport = pino.transport({
  targets: [
    {
      level,
      target: 'pino-pretty',
      options: { colorize: true, translateTime: 'HH:MM:ss', ignore: 'pid,hostname,app' },
    },
    {
      level,
      target: 'pino/file',
      options: { destination: path.join(config.dataDir, 'app.log'), mkdir: true },
    },
  ],
})

export const logger = pino(
  {
    level,
    base: { app: 'whatsapp-control-center' },
    formatters: { level: label => ({ level: label }) },
    redact: ['password', 'token', 'authorization', 'creds', 'privateKey'],
  },
  transport
)

export function child(name: string) {
  return logger.child({ module: name })
}

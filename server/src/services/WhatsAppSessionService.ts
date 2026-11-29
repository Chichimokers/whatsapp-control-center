import { BaileysProvider } from '../providers/BaileysProvider.js'
import type { ProviderEvent, SessionStatus } from '../providers/WhatsAppProvider.js'
import { aiAgent } from './AiAgentService.js'
import { bus } from '../events.js'
import { child } from '../logger.js'
import { prisma } from '../db.js'

const log = child('SessionService')

/**
 * Única puerta de acceso a WhatsApp. Nunca expone el socket ni la librería al frontend.
 */
export class WhatsAppSessionService {
  readonly provider = new BaileysProvider()

  constructor() {
    this.provider.subscribe((event: ProviderEvent) => {
      if (event.type === 'qr') {
        bus.emitApp('session.qr', { qr: event.qr })
      } else if (event.type === 'status') {
        bus.emitApp('session.status', event.status)
      } else if (event.type === 'contacts') {
        log.info({ contacts: event.count }, 'audiencia de estados actualizada')
      } else if (event.type === 'message') {
        void aiAgent.handle(event.message).catch(err => log.warn({ err }, 'agente comercial falló'))
      } else if (event.type === 'ackError') {
        void prisma.postRecipient.updateMany({
          where: { messageId: event.messageId, status: 'sent' },
          data: { status: 'failed', error: `WhatsApp rechazó el mensaje (ACK ${event.error})` },
        }).then(result => {
          if (result.count) {
            bus.emitApp('send.attempt', { status: 'failed', error: `ACK ${event.error}`, messageId: event.messageId })
            log.warn({ messageId: event.messageId, error: event.error }, 'envio marcado como fallido por ACK')
          }
        }).catch(err => log.warn({ err }, 'no se pudo marcar el ACK como fallido'))
      }
    })
  }

  async connect() {
    await this.provider.connect()
  }

  async disconnect() {
    await this.provider.disconnect()
  }

  async logout() {
    await this.provider.logout()
  }

  async ensureConnected() {
    if (!this.provider.isConnected()) await this.provider.connect()
  }

  getStatus(): SessionStatus {
    return this.provider.getStatus()
  }

  isConnected() {
    return this.provider.isConnected()
  }

  getAudience() {
    return this.provider.getAudience()
  }

  setAudience(jids: string[]) {
    this.provider.setAudience(jids)
  }
}

export const sessionService = new WhatsAppSessionService()

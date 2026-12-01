import { Boom } from '@hapi/boom'
import makeWASocket, {
  Browsers,
  DEFAULT_CONNECTION_CONFIG,
  DisconnectReason,
  fetchLatestBaileysVersion,
  makeCacheableSignalKeyStore,
  useMultiFileAuthState,
  type WASocket,
} from '@whiskeysockets/baileys'
import { config } from '../config.js'
import { child } from '../logger.js'
import { errorMessage } from '../utils.js'
import type {
  ConnectionState, GroupInfo, IncomingMessage, ProviderEvent, SendResult,
  SessionStatus, StatusContent, WhatsAppProvider,
} from './WhatsAppProvider.js'

const log = child('BaileysProvider')
const STATUS_JID = 'status@broadcast'
const MAX_AUDIENCE = 1000

function messageText(m: any): { text: string; caption?: string; mediaKind?: 'image' | 'video' } {
  const msg = m?.message ?? {}
  const caption = msg.imageMessage?.caption ?? msg.videoMessage?.caption
  const text = msg.conversation ?? msg.extendedTextMessage?.text ?? caption ?? ''
  const mediaKind = msg.imageMessage ? 'image' : msg.videoMessage ? 'video' : undefined
  return { text: typeof text === 'string' ? text : '', caption: typeof caption === 'string' ? caption : undefined, mediaKind }
}

function toIncomingMessage(m: any): IncomingMessage | null {
  if (!m?.key?.id || !m?.key?.remoteJid) return null
  const jid: string = m.key.remoteJid
  const { text, caption, mediaKind } = messageText(m)
  const context = m.message?.extendedTextMessage?.contextInfo ?? m.message?.imageMessage?.contextInfo ?? m.message?.videoMessage?.contextInfo
  const quoted = context?.quotedMessage
  const quotedText = quoted ? (quoted.conversation ?? quoted.extendedTextMessage?.text ?? quoted.imageMessage?.caption ?? quoted.videoMessage?.caption ?? '') : undefined
  const ts = typeof m.messageTimestamp === 'number' ? m.messageTimestamp : Number(m.messageTimestamp ?? 0)
  return {
    messageId: m.key.id,
    jid,
    participant: m.participant ?? m.key.participant,
    participantPn: m.participantPn ?? m.key?.participantPn ?? undefined,
    fromMe: !!m.key.fromMe,
    text,
    caption,
    quotedMessageId: context?.stanzaId ?? undefined,
    quotedText: typeof quotedText === 'string' ? quotedText : undefined,
    mentions: (context?.mentionedJid ?? []).filter((j: unknown): j is string => typeof j === 'string'),
    timestamp: Number.isFinite(ts) && ts > 0 ? ts * 1000 : Date.now(),
    isGroup: jid.endsWith('@g.us'),
    isStatus: jid === STATUS_JID,
    mediaKind,
  }
}

/**
 * Implementación real sobre Baileys 6.7.24.
 * Métodos verificados en el código fuente de esa versión:
 *  - useMultiFileAuthState / connection.update(qr)  -> sesión y QR
 *  - groupFetchAllParticipating()                   -> grupos
 *  - sendMessage(jid, { image|video, caption })     -> mensajes a grupos
 *  - sendMessage('status@broadcast', ..., { statusJidList, broadcast: true }) -> estados
 */
export class BaileysProvider implements WhatsAppProvider {
  readonly name = 'Baileys 6.7.24'
  private sock: WASocket | null = null
  private handlers = new Set<(e: ProviderEvent) => void>()
  private status: SessionStatus = { state: 'disconnected' }
  private audience = new Set<string>()
  private manualDisconnect = false
  private reconnectTimer: NodeJS.Timeout | null = null
  private reconnectDelay = 3000
  private pendingStatusIds = new Set<string>()
  readonly statusAckErrors = new Map<string, string>()
  private connectPromise: Promise<void> | null = null
  private auth: Awaited<ReturnType<typeof useMultiFileAuthState>> | null = null

  subscribe(handler: (e: ProviderEvent) => void) {
    this.handlers.add(handler)
    return () => this.handlers.delete(handler)
  }

  private emit(event: ProviderEvent) {
    for (const h of this.handlers) {
      try { h(event) } catch (err) { log.warn({ err }, 'handler de evento falló') }
    }
  }

  private setState(patch: Partial<SessionStatus>) {
    this.status = { ...this.status, ...patch }
    this.emit({ type: 'status', status: this.getStatus() })
  }

  getStatus(): SessionStatus {
    // El QR es un dato local (solo se sirve en 127.0.0.1) y permite recuperarlo
    // si el navegador se abre después de que Baileys lo generó.
    return { ...this.status }
  }

  isConnected(): boolean {
    return this.status.state === 'connected' && !!this.sock?.user?.id
  }

  getAudience(): string[] {
    return [...this.audience]
  }

  setAudience(jids: string[]) {
    this.audience = new Set(jids.filter(j => j?.includes('@')))
  }

  async connect(): Promise<void> {
    if (this.connectPromise) return this.connectPromise
    if (this.isConnected()) return
    this.manualDisconnect = false
    this.connectPromise = this.startSocket().finally(() => { this.connectPromise = null })
    return this.connectPromise
  }

  private async startSocket(): Promise<void> {
    this.setState({ state: 'connecting', lastError: undefined })
    try {
      if (!this.auth) this.auth = await useMultiFileAuthState(config.authDir)

      let version = DEFAULT_CONNECTION_CONFIG.version
      try {
        const latest = await fetchLatestBaileysVersion({ timeout: 8000 })
        if (latest?.version?.length) version = latest.version
      } catch (err) {
        log.warn({ err }, 'no se pudo consultar la versión de WA Web; se usa la versión integrada')
      }

      const sock = makeWASocket({
        version,
        auth: {
          creds: this.auth.state.creds,
          keys: makeCacheableSignalKeyStore(this.auth.state.keys, log),
        },
        // El perfil "Windows" es rechazado por WhatsApp Web (428) en algunos
        // entornos; el perfil Ubuntu/Chrome entrega el QR de forma fiable.
        browser: Browsers.ubuntu('Chrome'),
        logger: log,
        syncFullHistory: true,
        // Mantenerse disponible ayuda a recibir los mensajes entrantes en vivo.
        markOnlineOnConnect: true,
        getMessage: async () => undefined,
      })
      this.sock = sock
      sock.ws.on('error', (err: unknown) => log.warn({ err: errorMessage(err) }, 'error de WebSocket ignorado para el socket actual'))

      // ACK real del servidor para estados: sin esto solo sabemos que Baileys
      // envió el stanza, no que WhatsApp lo aceptó.
      sock.ws.on('CB:ack', (node: any) => {
        const attrs = node?.attrs ?? {}
        const id = attrs.id as string | undefined
        const error = attrs.error as string | undefined
        if (error) {
          log.error({ id, error, to: attrs.to, from: attrs.from }, 'ACK_ERROR')
          if (id) {
            this.statusAckErrors.set(id, String(error))
            this.emit({ type: 'ackError', messageId: id, error: String(error) })
          }
        }
        if (!id) return
        const key = id.toUpperCase()
        if (!this.pendingStatusIds.has(key)) return
        this.pendingStatusIds.delete(key)
        if (error) log.error({ id, error }, 'WhatsApp rechazo el estado publicado')
        else log.info({ id }, 'estado aceptado por WhatsApp')
      })

      sock.ev.on('creds.update', this.auth.saveCreds)

      sock.ev.on('contacts.upsert', items => { if (this.sock === sock) this.addContacts(items) })
      sock.ev.on('contacts.update', items => { if (this.sock === sock) this.addContacts(items) })
      sock.ev.on('messaging-history.set', ({ contacts }) => { if (this.sock === sock) this.addContacts(contacts ?? []) })

      sock.ev.on('messages.upsert', ({ messages }) => {
        if (this.sock !== sock) return
        for (const raw of messages ?? []) {
          const message = toIncomingMessage(raw)
          if (message) {
            log.info({ jid: message.jid, fromMe: message.fromMe, id: message.messageId }, 'mensaje entrante recibido')
            this.emit({ type: 'message', message })
          }
        }
      })

      sock.ev.on('connection.update', update => {
        // Un socket viejo puede seguir emitiendo eventos después de ser
        // reemplazado; ignorarlos evita reconexiones en bucle (conflict 440).
        if (this.sock !== sock) return
        const { connection, lastDisconnect, qr } = update
        if (qr && !this.manualDisconnect) {
          this.status = { ...this.status, state: 'qr', qr }
          this.emit({ type: 'qr', qr })
          this.emit({ type: 'status', status: this.getStatus() })
        }
        if (connection === 'open') {
          const jid = sock.user?.id
          if (!jid) {
            this.setState({ state: 'connecting', lastError: 'Conexión abierta sin JID de usuario' })
            return
          }
          if (this.reconnectTimer) { clearTimeout(this.reconnectTimer); this.reconnectTimer = null }
          this.reconnectDelay = 3000
          void sock.sendPresenceUpdate('available').catch(() => undefined)
          this.setState({
            state: 'connected',
            jid,
            name: sock.user?.name,
            connectedAt: new Date().toISOString(),
            qr: undefined,
            lastError: undefined,
          })
        }
        if (connection === 'close') {
          const code = (lastDisconnect?.error as Boom)?.output?.statusCode
          this.sock = null
          if (this.manualDisconnect) {
            this.setState({ state: 'disconnected', qr: undefined })
            return
          }
          if (code === DisconnectReason.loggedOut) {
            this.setState({ state: 'logged_out', jid: undefined, qr: undefined, lastError: 'Sesión cerrada en el teléfono' })
            return
          }
          const message = errorMessage(lastDisconnect?.error)
          log.warn({ code, message }, 'conexión cerrada; reprogramando reconexión')
          this.setState({ state: 'reconnecting', lastError: message, qr: undefined })
          if (code === 440) {
            // Otro cliente tomó esta identidad: esperar más para no pelear.
            this.reconnectDelay = 60_000
          }
          if (!this.reconnectTimer) {
            const wait = this.reconnectDelay
            this.reconnectDelay = Math.min(60_000, this.reconnectDelay * 2)
            this.reconnectTimer = setTimeout(() => {
              this.reconnectTimer = null
              void this.connect().catch(err => log.error({ err }, 'reconexión fallida'))
            }, wait)
          }
        }
      })
    } catch (err) {
      const message = errorMessage(err)
      this.setState({ state: 'error', lastError: message })
      throw err
    }
  }

  private addContacts(items: Array<{ id?: string }>) {
    let changed = false
    for (const c of items) {
      const id = c?.id
      if (typeof id === 'string' && id.endsWith('@s.whatsapp.net') && !this.audience.has(id)) {
        this.audience.add(id)
        changed = true
      }
    }
    if (changed) this.emit({ type: 'contacts', count: this.audience.size })
  }

  async disconnect(): Promise<void> {
    this.manualDisconnect = true
    if (this.reconnectTimer) { clearTimeout(this.reconnectTimer); this.reconnectTimer = null }
    const sock = this.sock
    this.sock = null
    try { sock?.ws.close() } catch { /* ya cerrado */ }
    this.setState({ state: 'disconnected', qr: undefined })
  }

  async logout(): Promise<void> {
    const sock = this.sock
    try {
      if (sock) await sock.logout()
    } catch (err) {
      log.warn({ err }, 'logout remoto falló; se eliminan credenciales locales')
    }
    await this.disconnect()
    const fs = await import('node:fs/promises')
    await fs.rm(config.authDir, { recursive: true, force: true })
    this.auth = null
    this.audience.clear()
    this.setState({ state: 'logged_out', jid: undefined, lastError: undefined, qr: undefined })
  }

  async fetchGroups(): Promise<GroupInfo[]> {
    const sock = this.requireSocket()
    const groups = await sock.groupFetchAllParticipating()
    return Object.values(groups).map(g => ({
      jid: g.id,
      subject: g.subject ?? g.id,
      participants: g.participants?.length ?? 0,
      description: g.desc ?? undefined,
    }))
  }

  /** Verificación real: consulta el historial de WhatsApp y busca el messageId en el chat. */
  async verifyMessage(jid: string, messageId: string, timestamp = Date.now()) {
    const sock = this.requireSocket()
    return new Promise<{ found: boolean; source: string; collected?: number; error?: string }>(resolve => {
      let done = false
      const ids = new Set<string>()
      const collect = (messages: any[] = []) => {
        for (const m of messages) {
          if (m?.key?.id && m.key.remoteJid === jid) ids.add(m.key.id)
        }
        if (ids.has(messageId)) finish(true)
      }
      const upsert = ({ messages }: any) => collect(messages)
      const history = ({ messages }: any) => collect(messages)
      const finish = (found: boolean, error?: string) => {
        if (done) return
        done = true
        clearTimeout(timer)
        sock.ev.off('messages.upsert', upsert)
        sock.ev.off('messaging-history.set', history)
        resolve({ found, source: 'whatsapp_history', collected: ids.size, error })
      }
      const timer = setTimeout(() => finish(ids.has(messageId)), 12000)
      sock.ev.on('messages.upsert', upsert)
      sock.ev.on('messaging-history.set', history)
      try {
        void sock.fetchMessageHistory(25, { remoteJid: jid, id: messageId, fromMe: true } as any, timestamp)
          .catch(err => finish(false, errorMessage(err)))
      } catch (err) {
        finish(false, errorMessage(err))
      }
    })
  }

  async sendText(jid: string, text: string): Promise<SendResult> {
    return this.send(jid, { text })
  }

  async sendImage(jid: string, buffer: Buffer, caption?: string): Promise<SendResult> {
    return this.send(jid, { image: buffer, ...(caption ? { caption } : {}) })
  }

  async sendVideo(jid: string, buffer: Buffer, caption?: string): Promise<SendResult> {
    return this.send(jid, { video: buffer, ...(caption ? { caption } : {}) })
  }

  private async send(jid: string, content: Record<string, unknown>): Promise<SendResult> {
    const sock = this.requireSocket()
    try {
      const result = await sock.sendMessage(jid, content as never)
      if (!result?.key?.id) return { ok: false, error: 'WhatsApp no devolvió identificador de mensaje' }
      return { ok: true, messageId: result.key.id, timestamp: result.messageTimestamp as number | undefined }
    } catch (err) {
      return { ok: false, error: errorMessage(err) }
    }
  }

  async publishStatus(content: StatusContent, audience?: string[]): Promise<SendResult> {
    const sock = this.requireSocket()
    const self = sock.user?.id
    // En cuentas migradas a LID, el propio dispositivo móvil se direcciona
    // por LID. Si solo se incluye el numero (PN), el servidor acepta el
    // estado pero no lo guarda en "Mi estado". Se añaden ambas formas.
    const selfPn = self?.replace(/:\d+@/, '@')
    const selfLid = (sock.user as { lid?: string } | undefined)?.lid?.replace(/:\d+@/, '@')
    const recipients = [...new Set([
      ...(audience && audience.length ? audience : this.getAudience()),
      ...([selfPn, selfLid].filter(Boolean) as string[]),
    ])].filter(j => j?.includes('@')).slice(0, MAX_AUDIENCE)
    log.info({ audience: recipients.length, selfPnIncluded: !!selfPn, selfLidIncluded: !!selfLid }, 'publicando estado')

    if (!recipients.length) {
      return { ok: false, error: 'No hay contactos para la audiencia del estado. Sincroniza los contactos o indícalos manualmente.' }
    }
    if (content.kind === 'text' && !content.caption) {
      return { ok: false, error: 'El estado de texto necesita contenido' }
    }
    if (content.kind !== 'text' && !content.buffer) {
      return { ok: false, error: 'El estado de imagen/vídeo necesita un archivo' }
    }

    try {
      const body: Record<string, unknown> =
        content.kind === 'text'
          ? { text: content.caption }
          : content.kind === 'image'
            ? { image: content.buffer, caption: content.caption }
            : { video: content.buffer, caption: content.caption }

      const result = await sock.sendMessage(STATUS_JID, body as never, {
        statusJidList: recipients,
        backgroundColor: content.backgroundColor ?? (content.kind === 'text' ? '#315575' : undefined),
        font: content.font ?? (content.kind === 'text' ? 2 : undefined),
        broadcast: true,
      })
      if (!result?.key?.id) return { ok: false, error: 'WhatsApp no confirmó la publicación del estado' }
      this.pendingStatusIds.add(result.key.id.toUpperCase())
      return { ok: true, messageId: result.key.id, timestamp: result.messageTimestamp as number | undefined }
    } catch (err) {
      return { ok: false, error: errorMessage(err) }
    }
  }

  private requireSocket(): WASocket {
    if (!this.sock || !this.isConnected()) {
      throw new Error('WhatsApp no está conectado. Vincula la cuenta desde la pestaña WhatsApp.')
    }
    return this.sock
  }
}

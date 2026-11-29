export type ConnectionState =
  | 'disconnected'
  | 'connecting'
  | 'qr'
  | 'connected'
  | 'reconnecting'
  | 'logged_out'
  | 'error'

export interface SessionStatus {
  state: ConnectionState
  jid?: string
  name?: string
  qr?: string
  connectedAt?: string
  lastError?: string
}

export interface GroupInfo {
  jid: string
  subject: string
  participants: number
  description?: string
}

export interface SendResult {
  ok: boolean
  messageId?: string
  timestamp?: number
  error?: string
}

export interface StatusContent {
  kind: 'text' | 'image' | 'video'
  buffer?: Buffer
  caption?: string
  backgroundColor?: string
  font?: number
}

/** Representación plana del mensaje: ningún tipo de Baileys cruza esta capa. */
export interface IncomingMessage {
  messageId: string
  jid: string
  participant?: string
  participantPn?: string
  fromMe: boolean
  text: string
  caption?: string
  quotedMessageId?: string
  quotedText?: string
  mentions: string[]
  timestamp: number
  isGroup: boolean
  isStatus: boolean
  mediaKind?: 'image' | 'video'
}

export type ProviderEvent =
  | { type: 'status'; status: SessionStatus }
  | { type: 'qr'; qr: string }
  | { type: 'contacts'; count: number }
  | { type: 'message'; message: IncomingMessage }
  | { type: 'ackError'; messageId: string; error: string }

/**
 * Abstracción del proveedor de WhatsApp. El resto de la aplicación NUNCA importa Baileys.
 */
export interface WhatsAppProvider {
  readonly name: string
  subscribe(handler: (event: ProviderEvent) => void): () => void
  connect(): Promise<void>
  disconnect(): Promise<void>
  logout(): Promise<void>
  getStatus(): SessionStatus
  getAudience(): string[]
  setAudience(jids: string[]): void
  fetchGroups(): Promise<GroupInfo[]>
  verifyMessage(jid: string, messageId: string, timestamp?: number): Promise<{ found: boolean; source: string; error?: string }>
  sendText(jid: string, text: string): Promise<SendResult>
  sendImage(jid: string, buffer: Buffer, caption?: string): Promise<SendResult>
  sendVideo(jid: string, buffer: Buffer, caption?: string): Promise<SendResult>
  publishStatus(content: StatusContent, audience?: string[]): Promise<SendResult>
  isConnected(): boolean
}

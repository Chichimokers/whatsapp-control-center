export type ConnectionState =
  | 'disconnected' | 'connecting' | 'qr' | 'connected'
  | 'reconnecting' | 'logged_out' | 'error'

export interface SessionStatus {
  state: ConnectionState
  jid?: string
  name?: string
  connectedAt?: string
  lastError?: string
}

export interface Group {
  jid: string
  subject: string
  participants: number
  description?: string | null
  customName?: string | null
  isFavorite: boolean
  syncedAt: string
  lists?: { id: string; name: string; color?: string | null }[]
  selected?: boolean
}

export interface GroupList {
  id: string
  name: string
  color?: string | null
  _count?: { groups: number }
}

export interface MediaAsset {
  id: string
  sha256: string
  name: string
  originalName: string
  relPath: string
  kind: 'image' | 'video'
  mimeType: string
  size: number
  width?: number | null
  height?: number | null
  durationMs?: number | null
  caption?: string | null
  tags: string[]
  folderId?: string | null
  collectionId?: string | null
  createdAt: string
}

export interface PostRecipient {
  id: string
  postId: string
  groupJid?: string | null
  mediaId?: string | null
  kind: string
  status: string
  messageId?: string | null
  error?: string | null
  attempts: number
  sentAt?: string | null
}

export interface Post {
  id: string
  kind: string
  caption?: string | null
  captions: string[]
  mediaIds: string[]
  groupJids: string[]
  status: string
  mode: string
  scheduledAt?: string | null
  frequency: string
  daysOfWeek: number[]
  timesOfDay: string[]
  cronExpression?: string | null
  enabled: boolean
  recoveryPolicy: string
  campaignId?: string | null
  attempts: number
  lastError?: string | null
  nextRunAt?: string | null
  lastRunAt?: string | null
  createdAt: string
  recipients?: PostRecipient[]
  failedCount?: number
  processingCount?: number
}

export interface Campaign {
  id: string
  name: string
  description?: string | null
  kind: string
  status: string
  groupJids: string[]
  frequency: string
  daysOfWeek: number[]
  timesOfDay: string[]
  cronExpression?: string | null
  startAt?: string | null
  endAt?: string | null
  intervalMs: number
  batchSize: number
  requireConfirmation: boolean
  confirmedAt?: string | null
  createdAt: string
  _count?: { items: number; posts: number }
  items?: { id: string; mediaId?: string | null; caption?: string | null; orderIndex: number }[]
  posts?: Post[]
}

export interface HistoryEntry {
  id: string
  at: string
  kind: string
  recipient?: string | null
  groupJid?: string | null
  fileName?: string | null
  caption?: string | null
  result: string
  error?: string | null
  messageId?: string | null
  durationMs?: number | null
  campaignId?: string | null
  postId?: string | null
  group?: { subject: string } | null
}

export interface DashboardData {
  session: SessionStatus
  groups: number
  posts: number
  pendingPosts: number
  statusScheduled: number
  queue: { queued: number; running: number; done: number; failed: number; paused: boolean; consecutiveFailures: number }
  history: { sent: number; failed: number; pending: number; total: number }
  media: { images: number; videos: number; total: number }
  recent: HistoryEntry[]
  upcoming: { id: string; kind: string; nextRunAt: string; caption?: string | null; recipients: number }[]
}

export interface Product {
  id: string
  name: string
  identifier: string
  description?: string | null
  category?: string | null
  price?: number | null
  currency: string
  availability: string
  features: string[]
  specifications: string[]
  variants: string[]
  warranty?: string | null
  commercialTerms?: string | null
  delivery?: string | null
  payment?: string | null
  additional?: string | null
  keywords: string[]
  active: boolean
  createdAt: string
  updatedAt: string
  _count?: { media: number }
  faqs?: { id: string; question: string; answer: string }[]
  documents?: { id: string; name: string; kind: string; content: string }[]
  media?: { id: string; media: MediaAsset }[]
}

export interface Publication {
  id: string
  waMessageId?: string | null
  campaignId?: string | null
  productId?: string | null
  mediaId?: string | null
  kind: string
  groupJid?: string | null
  caption?: string | null
  publishedAt: string
  serviceWindowUntil?: string | null
  agentEnabled: boolean
}

export interface AiConversation {
  id: string
  jid: string
  kind: string
  mode: 'ai' | 'human'
  agentEnabled: boolean
  productId?: string | null
  publicationId?: string | null
  expiresAt?: string | null
  messageCount: number
  updatedAt: string
  product?: { name: string } | null
  _count?: { messages: number }
}

export interface JobAttempt {
  id: string
  postId?: string | null
  recipientId?: string | null
  runKey?: string | null
  source: string
  action: string
  status: string
  groupJid?: string | null
  mediaId?: string | null
  messageId?: string | null
  error?: string | null
  durationMs?: number | null
  detail?: string | null
  at: string
}

export interface AiMessage {
  id: string
  waMessageId: string
  role: string
  text: string
  productId?: string | null
  publicationId?: string | null
  decision?: string | null
  createdAt: string
}

export interface AiDecision {
  id: string
  waMessageId: string
  jid: string
  reason: string
  detail?: string | null
  createdAt: string
}

export interface AiStats {
  conversations: number
  aiMode: number
  humanMode: number
  replies: number
  ignored: number
  handoffs: number
  errors: number
  incoming?: number
  usage: { id: string; at: string; operation: string; model: string; ok: boolean; latencyMs: number; totalTokens?: number | null; error?: string | null }[]
}

export interface AiStatus {
  configured: boolean
  endpoint: string
  model: string
  visionModel: string
  temperature: number
  maxTokens: number
  timeoutMs: number
  enabled: boolean
  stats: AiStats
}

export interface AppEvent {
  type: string
  data: any
  at: string
}

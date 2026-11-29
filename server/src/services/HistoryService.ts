import { prisma } from '../db.js'
import { bus } from '../events.js'

export interface HistoryInput {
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
}

export class HistoryService {
  async record(input: HistoryInput) {
    const entry = await prisma.historyEntry.create({
      data: {
        kind: input.kind,
        recipient: input.recipient ?? null,
        groupJid: input.groupJid ?? null,
        fileName: input.fileName ?? null,
        caption: input.caption ?? null,
        result: input.result,
        error: input.error ?? null,
        messageId: input.messageId ?? null,
        durationMs: input.durationMs ?? null,
        campaignId: input.campaignId ?? null,
        postId: input.postId ?? null,
      },
    })
    bus.emitApp('history.created', entry)
    return entry
  }

  async list(filters: { from?: string; to?: string; groupJid?: string; campaignId?: string; result?: string; kind?: string; limit?: number } = {}) {
    const where: Record<string, unknown> = {}
    if (filters.from || filters.to) {
      where.at = {
        ...(filters.from ? { gte: new Date(filters.from) } : {}),
        ...(filters.to ? { lte: new Date(filters.to) } : {}),
      }
    }
    if (filters.groupJid) where.groupJid = filters.groupJid
    if (filters.campaignId) where.campaignId = filters.campaignId
    if (filters.result) where.result = filters.result
    if (filters.kind) where.kind = filters.kind
    return prisma.historyEntry.findMany({
      where: where as never,
      orderBy: { at: 'desc' },
      take: Math.min(filters.limit ?? 300, 2000),
      include: { group: { select: { subject: true } } },
    })
  }

  async stats() {
    const [sent, failed, pending, total] = await Promise.all([
      prisma.historyEntry.count({ where: { result: 'sent' } }),
      prisma.historyEntry.count({ where: { result: 'failed' } }),
      prisma.historyEntry.count({ where: { result: { in: ['pending', 'processing'] } } }),
      prisma.historyEntry.count(),
    ])
    return { sent, failed, pending, total }
  }
}

export const historyService = new HistoryService()

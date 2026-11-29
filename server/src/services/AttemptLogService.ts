import { prisma } from '../db.js'
import { child } from '../logger.js'

const log = child('AttemptLog')

export interface AttemptInput {
  postId?: string | null
  recipientId?: string | null
  jobId?: string | null
  runKey?: string | null
  source?: string
  action: string
  status?: string
  groupJid?: string | null
  mediaId?: string | null
  messageId?: string | null
  error?: string | null
  durationMs?: number | null
  detail?: string | null
}

export class AttemptLogService {
  async record(input: AttemptInput) {
    try {
      return await prisma.jobAttempt.create({
        data: {
          postId: input.postId ?? null,
          recipientId: input.recipientId ?? null,
          jobId: input.jobId ?? null,
          runKey: input.runKey ?? null,
          source: input.source ?? 'manual',
          action: input.action,
          status: input.status ?? 'info',
          groupJid: input.groupJid ?? null,
          mediaId: input.mediaId ?? null,
          messageId: input.messageId ?? null,
          error: input.error?.slice(0, 500) ?? null,
          durationMs: input.durationMs ?? null,
          detail: input.detail?.slice(0, 500) ?? null,
        },
      })
    } catch (err) {
      log.warn({ err }, 'no se pudo registrar el intento')
      return null
    }
  }

  async forPost(postId: string) {
    return prisma.jobAttempt.findMany({ where: { postId }, orderBy: { at: 'asc' }, take: 300 })
  }

  async countByPost(postId: string) {
    return prisma.jobAttempt.groupBy({ by: ['action', 'status'], where: { postId }, _count: { _all: true } })
  }
}

export const attemptLog = new AttemptLogService()

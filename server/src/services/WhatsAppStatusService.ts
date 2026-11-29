import { prisma } from '../db.js'
import { assertCron, nextCronRun } from '../cron.js'
import { computeNextRun, onceDateFromTime } from '../schedule.js'
import { bus } from '../events.js'
import { child } from '../logger.js'
import { errorMessage, jsonArray, normalizePost, normalizeTimeList, stringify } from '../utils.js'
import { sessionService } from './WhatsAppSessionService.js'
import { mediaService } from './MediaService.js'
import { historyService } from './HistoryService.js'
import { jobQueue } from './JobQueueService.js'
import { settingsService } from './SettingsService.js'
import { publicationService } from './PublicationService.js'
import { attemptLog } from './AttemptLogService.js'
import type { StatusContent } from '../providers/WhatsAppProvider.js'

const log = child('StatusService')
const AUDIENCE_KEY = 'status.audience'

export interface CreateStatusInput {
  kind: 'status_image' | 'status_video' | 'status_text'
  mediaIds?: string[]
  caption?: string
  captions?: string[]
  backgroundColor?: string
  font?: number
  mode?: 'immediate' | 'scheduled'
  scheduledAt?: string
  frequency?: 'once' | 'daily' | 'weekly' | 'custom' | 'cron'
  daysOfWeek?: number[]
  timesOfDay?: string[]
  cronExpression?: string
  recoveryPolicy?: 'skip' | 'run_once' | 'run_all'
  audience?: string[]
}

export class WhatsAppStatusService {
  async getAudience() {
    const saved = await settingsService.get<string[]>(AUDIENCE_KEY, [])
    return saved.length ? saved : sessionService.getAudience()
  }

  async setAudience(jids: string[]) {
    await settingsService.set(AUDIENCE_KEY, jids)
    sessionService.setAudience(jids)
    return { count: jids.length }
  }

  async create(input: CreateStatusInput) {
    assertCron(input.cronExpression)
    const needsMedia = input.kind === 'status_image' || input.kind === 'status_video'
    const mediaIds = needsMedia ? (input.mediaIds ?? []) : []
    if (needsMedia && !mediaIds.length) throw new Error('Selecciona al menos una imagen o vídeo para el estado')
    if (input.kind === 'status_text' && !input.caption?.trim()) throw new Error('Escribe el texto del estado')

    if (needsMedia) {
      const media = await prisma.mediaAsset.findMany({ where: { id: { in: mediaIds } } })
      if (media.length !== mediaIds.length) throw new Error('Algún archivo no existe en la biblioteca')
      const kind = input.kind === 'status_video' ? 'video' : 'image'
      if (media.some(m => m.kind !== kind)) throw new Error(`El tipo de archivo no coincide con el estado ${kind}`)
    }

    const mode = input.mode ?? 'immediate'
    if (input.audience) await this.setAudience(input.audience)

    const post = await prisma.post.create({
      data: {
        kind: input.kind,
        caption: input.caption ?? null,
        captions: stringify(input.captions ?? []),
        mediaIds: stringify(mediaIds),
        groupJids: '[]',
        mode,
        scheduledAt: input.scheduledAt ? new Date(input.scheduledAt) : null,
        frequency: input.frequency ?? 'once',
        daysOfWeek: stringify(input.daysOfWeek ?? []),
        timesOfDay: stringify(normalizeTimeList(input.timesOfDay)),
        cronExpression: input.cronExpression ?? null,
        recoveryPolicy: input.recoveryPolicy ?? 'skip',
        nextRunAt: mode === 'scheduled'
          ? (input.frequency === 'cron' && input.cronExpression
              ? nextCronRun(input.cronExpression, new Date())
              : input.scheduledAt ? new Date(input.scheduledAt) : null)
          : null,
      },
    })

    const targets = needsMedia ? mediaIds : ['']
    await prisma.postRecipient.createMany({
      data: targets.map(mediaId => ({
        postId: post.id,
        groupJid: null,
        mediaId: mediaId || null,
        kind: input.kind,
        status: 'pending',
      })),
    })

    if (mode === 'immediate') {
      await jobQueue.enqueue({
        type: 'publish_status',
        payload: { postId: post.id },
        postId: post.id,
        dedupeKey: `post:${post.id}:execute`,
      })
    }
    bus.emitApp('post.updated', post)
    if (mode === 'scheduled') {
      bus.emitApp('schedule.created', {
        postId: post.id,
        kind: post.kind,
        caption: post.caption,
        nextRunAt: post.nextRunAt,
        frequency: post.frequency,
        cronExpression: post.cronExpression,
      })
    }
    return { post, targets: targets.length }
  }

  async execute(postId: string, options: { reset?: boolean; runKey?: string } = {}) {
    const post = await prisma.post.findUnique({ where: { id: postId } })
    if (!post) throw new Error(`Estado no encontrado: ${postId}`)
    if (!post.kind.startsWith('status_')) throw new Error('La publicación no es un estado personal')
    if (post.status === 'cancelled') return { skipped: true }

    await prisma.post.update({ where: { id: postId }, data: { status: 'processing' } })
    if (options.reset) {
      await prisma.postRecipient.updateMany({ where: { postId }, data: { status: 'pending', error: null } })
    }
    const recipients = await prisma.postRecipient.findMany({
      where: { postId, status: { in: ['pending', 'failed'] } },
      orderBy: { createdAt: 'asc' },
    })
    const audience = await this.getAudience()
    let sent = 0
    let failed = 0

    for (const recipient of recipients) {
      const started = Date.now()
      await prisma.postRecipient.update({ where: { id: recipient.id }, data: { status: 'processing' } })
      try {
        await sessionService.ensureConnected()
        const captions = jsonArray<string>(post.captions)
        const mediaIndex = jsonArray<string>(post.mediaIds).indexOf(recipient.mediaId ?? '')
        const caption = captions[mediaIndex] ?? post.caption ?? undefined
        const content: StatusContent = {
          kind: post.kind === 'status_text' ? 'text' : post.kind === 'status_video' ? 'video' : 'image',
          caption,
        }
        if (content.kind !== 'text' && recipient.mediaId) {
          const { buffer } = await mediaService.readBuffer(recipient.mediaId)
          content.buffer = buffer
        }
        const result = await sessionService.provider.publishStatus(content, audience)
        if (!result.ok || !result.messageId) throw new Error(result.error ?? 'Sin confirmación técnica de publicación')

        await prisma.postRecipient.update({
          where: { id: recipient.id },
          data: { status: 'sent', messageId: result.messageId, sentAt: new Date(), error: null },
        })
        await attemptLog.record({
          postId: post.id,
          recipientId: recipient.id,
          runKey: options.runKey,
          source: post.frequency === 'cron' ? 'cron' : 'manual',
          action: 'send_success',
          status: 'success',
          mediaId: recipient.mediaId,
          messageId: result.messageId,
          durationMs: Date.now() - started,
          detail: caption ?? '',
        })
        bus.emitApp('send.attempt', { postId: post.id, status: 'sent', groupJid: 'status@broadcast', messageId: result.messageId })
        await historyService.record({
          kind: post.kind,
          recipient: 'status@broadcast',
          fileName: recipient.mediaId ? (await prisma.mediaAsset.findUnique({ where: { id: recipient.mediaId } }))?.name : null,
          caption,
          result: 'sent',
          messageId: result.messageId,
          durationMs: Date.now() - started,
          postId: post.id,
        })
        try {
          await publicationService.register({
            waMessageId: result.messageId,
            kind: post.kind,
            mediaId: recipient.mediaId,
            caption,
            context: { postId: post.id, audience: audience.length },
          })
        } catch (err) {
          log.warn({ err: errorMessage(err) }, 'no se pudo registrar el estado comercial')
        }
        sent++
      } catch (err) {
        const message = errorMessage(err)
        await attemptLog.record({
          postId: post.id,
          recipientId: recipient.id,
          runKey: options.runKey,
          source: post.frequency === 'cron' ? 'cron' : 'manual',
          action: 'send_failed',
          status: 'failed',
          mediaId: recipient.mediaId,
          error: message,
          durationMs: Date.now() - started,
        })
        bus.emitApp('send.attempt', { postId: post.id, status: 'failed', groupJid: 'status@broadcast', error: message })
        await prisma.postRecipient.update({ where: { id: recipient.id }, data: { status: 'failed', error: message } })
        await historyService.record({
          kind: post.kind,
          recipient: 'status@broadcast',
          result: 'failed',
          error: message,
          durationMs: Date.now() - started,
          postId: post.id,
        })
        failed++
        log.warn({ message }, 'publicación de estado fallida')
      }
    }

    const remaining = await prisma.postRecipient.count({ where: { postId, status: { in: ['pending', 'failed'] } } })
    const finalStatus = remaining === 0 ? (failed ? 'failed' : 'sent') : 'failed'
    await prisma.post.update({
      where: { id: postId },
      data: { status: finalStatus as never, lastError: failed ? `${failed} estado(s) fallidos` : null, lastRunAt: new Date() },
    })
    bus.emitApp('post.updated', { id: postId, status: finalStatus })
    return { sent, failed }
  }

  async list(limit = 100) {
    const rows = await prisma.post.findMany({
      where: { kind: { startsWith: 'status_' } },
      include: { recipients: true },
      orderBy: { createdAt: 'desc' },
      take: limit,
    })
    return rows.map(p => normalizePost({ ...p }))
  }

  async get(id: string) {
    const post = await prisma.post.findUnique({ where: { id }, include: { recipients: true } })
    return post ? normalizePost({ ...post }) : null
  }

  async cancel(id: string) {
    await prisma.post.update({ where: { id }, data: { status: 'cancelled', enabled: false } })
    await prisma.postRecipient.updateMany({ where: { postId: id, status: { in: ['pending', 'processing'] } }, data: { status: 'cancelled' } })
    return { ok: true }
  }

  async delete(id: string) {
    await prisma.post.delete({ where: { id } })
    return { ok: true }
  }

  async retryFailed(id: string) {
    const failed = await prisma.postRecipient.count({ where: { postId: id, status: 'failed' } })
    if (!failed) return { queued: 0 }
    await prisma.postRecipient.updateMany({ where: { postId: id, status: 'failed' }, data: { status: 'pending' } })
    await prisma.post.update({ where: { id }, data: { status: 'pending', lastError: null } })
    if ((await jobQueue.stats()).paused) await jobQueue.resume()
    await jobQueue.enqueue({ type: 'publish_status', payload: { postId: id }, postId: id, dedupeKey: `post:${id}:retry:${Date.now()}` })
    return { queued: failed }
  }

  async scheduledCount() {
    return prisma.post.count({
      where: { kind: { startsWith: 'status_' }, enabled: true, mode: 'scheduled', status: { notIn: ['sent', 'cancelled'] } },
    })
  }

  async updateSchedule(id: string, data: { enabled?: boolean; scheduledAt?: string; frequency?: string; daysOfWeek?: number[]; timesOfDay?: string[]; cronExpression?: string | null; recoveryPolicy?: string }) {
    assertCron(data.cronExpression)
    const current = await prisma.post.findUnique({ where: { id } })
    if (!current) throw new Error('Estado no encontrado')
    const patch: Record<string, unknown> = {}
    if (data.enabled !== undefined) patch.enabled = data.enabled
    if (data.scheduledAt !== undefined) patch.scheduledAt = new Date(data.scheduledAt)
    if (data.frequency !== undefined) patch.frequency = data.frequency
    if (data.daysOfWeek !== undefined) patch.daysOfWeek = stringify(data.daysOfWeek)
    if (data.timesOfDay !== undefined) patch.timesOfDay = stringify(normalizeTimeList(data.timesOfDay))
    if (data.cronExpression !== undefined) patch.cronExpression = data.cronExpression
    if (data.recoveryPolicy !== undefined) patch.recoveryPolicy = data.recoveryPolicy

    const now = new Date()
    const merged = { ...current, ...patch } as typeof current
    if (merged.frequency === 'once') {
      const times = jsonArray<string>(merged.timesOfDay)
      const derived = times.length ? onceDateFromTime(times[0], now) : null
      if (derived && (!merged.scheduledAt || data.timesOfDay !== undefined || data.frequency !== undefined)) {
        patch.scheduledAt = derived
        ;(merged as any).scheduledAt = derived
      }
    }
    patch.nextRunAt = current.mode === 'scheduled'
      ? computeNextRun({
          frequency: merged.frequency,
          cronExpression: merged.cronExpression,
          timesOfDay: merged.timesOfDay,
          daysOfWeek: merged.daysOfWeek,
          scheduledAt: merged.scheduledAt,
        }, now)
      : null
    patch.lastRunAt = now
    const post = await prisma.post.update({ where: { id }, data: patch as never })
    await prisma.processedSlot.deleteMany({ where: { jobKey: { startsWith: `schedule:${id}:` } } })
    await prisma.job.deleteMany({ where: { postId: id, status: 'queued' } })
    bus.emitApp('schedule.updated', {
      postId: post.id,
      kind: post.kind,
      nextRunAt: post.nextRunAt,
      frequency: post.frequency,
      cronExpression: post.cronExpression,
    })
    return post
  }
}

export const statusService = new WhatsAppStatusService()

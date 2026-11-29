import { prisma } from '../db.js'
import { config } from '../config.js'
import { assertCron, nextCronRun } from '../cron.js'
import { computeNextRun, onceDateFromTime } from '../schedule.js'
import { bus } from '../events.js'
import { child } from '../logger.js'
import { delay, errorMessage, jsonArray, normalizePost, normalizeTimeList, stringify } from '../utils.js'
import { sessionService } from './WhatsAppSessionService.js'
import { mediaService } from './MediaService.js'
import { historyService } from './HistoryService.js'
import { jobQueue } from './JobQueueService.js'
import { settingsService } from './SettingsService.js'
import { publicationService } from './PublicationService.js'
import { attemptLog } from './AttemptLogService.js'

const log = child('MessageService')
const LAST_SEND_KEY = 'last.send.at'

export interface CreatePostInput {
  kind: 'group_media'
  mediaIds: string[]
  groupJids: string[]
  caption?: string
  captions?: string[]
  mode?: 'immediate' | 'scheduled'
  scheduledAt?: string
  frequency?: 'once' | 'daily' | 'weekly' | 'custom' | 'cron'
  daysOfWeek?: number[]
  timesOfDay?: string[]
  cronExpression?: string
  recoveryPolicy?: 'skip' | 'run_once' | 'run_all'
  campaignId?: string
}

export class WhatsAppMessageService {
  async create(input: CreatePostInput) {
    assertCron(input.cronExpression)
    if (!input.mediaIds.length) throw new Error('Selecciona al menos una fotografía o vídeo')
    if (!input.groupJids.length) throw new Error('Selecciona al menos un grupo destinatario')

    const media = await prisma.mediaAsset.findMany({ where: { id: { in: input.mediaIds } } })
    if (media.length !== new Set(input.mediaIds).size) throw new Error('Algún archivo multimedia no existe en la biblioteca')
    const groups = await prisma.group.findMany({ where: { jid: { in: input.groupJids } } })
    if (groups.length !== new Set(input.groupJids).size) throw new Error('Algún grupo destinatario no existe; sincroniza los grupos')

    const mode = input.mode ?? 'immediate'
    const post = await prisma.post.create({
      data: {
        kind: input.kind,
        caption: input.caption ?? null,
        captions: stringify(input.captions ?? []),
        mediaIds: stringify(input.mediaIds),
        groupJids: stringify(input.groupJids),
        mode,
        scheduledAt: input.scheduledAt ? new Date(input.scheduledAt) : null,
        frequency: input.frequency ?? 'once',
        daysOfWeek: stringify(input.daysOfWeek ?? []),
        timesOfDay: stringify(normalizeTimeList(input.timesOfDay)),
        cronExpression: input.cronExpression ?? null,
        recoveryPolicy: input.recoveryPolicy ?? 'skip',
        campaignId: input.campaignId ?? null,
        nextRunAt: mode === 'scheduled'
          ? (input.frequency === 'cron' && input.cronExpression
              ? nextCronRun(input.cronExpression, new Date())
              : input.scheduledAt ? new Date(input.scheduledAt) : null)
          : null,
      },
    })

    const recipients = await prisma.postRecipient.createManyAndReturn({
      data: input.groupJids.flatMap(jid => input.mediaIds.map(mediaId => ({
        postId: post.id,
        groupJid: jid,
        mediaId,
        kind: 'group_media',
        status: 'pending',
      }))),
    })

    if (mode === 'immediate') {
      await jobQueue.enqueue({
        type: 'send_group_media',
        payload: { postId: post.id },
        postId: post.id,
        campaignId: input.campaignId,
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
    return { post, recipients: recipients.length }
  }

  async execute(postId: string, options: { reset?: boolean; runKey?: string } = {}) {
    const post = await prisma.post.findUnique({ where: { id: postId } })
    if (!post) throw new Error(`Publicación no encontrada: ${postId}`)
    if (post.status === 'cancelled') return { skipped: true }

    await prisma.post.update({ where: { id: postId }, data: { status: 'processing', attempts: { increment: 1 } } })
    // Un hueco nuevo del programador debe volver a enviar todos los destinatarios.
    if (options.reset) {
      await prisma.postRecipient.updateMany({
        where: { postId },
        data: { status: 'pending', error: null },
      })
    } else {
      // Recuperar destinatarios que quedaron "processing" por una desconexión.
      await prisma.postRecipient.updateMany({
        where: { postId, status: 'processing' },
        data: { status: 'pending' },
      })
    }
    const recipients = await prisma.postRecipient.findMany({
      where: { postId, status: { in: ['pending', 'failed'] } },
      orderBy: { createdAt: 'asc' },
    })

    let sent = 0
    let failed = 0
    for (const recipient of recipients) {
      if (!recipient.mediaId || !recipient.groupJid) {
        await prisma.postRecipient.update({ where: { id: recipient.id }, data: { status: 'failed', error: 'Destinatario incompleto' } })
        failed++
        continue
      }
      const started = Date.now()
      await prisma.postRecipient.update({ where: { id: recipient.id }, data: { status: 'processing', attempts: { increment: 1 } } })
      try {
        await sessionService.ensureConnected()
        await this.respectRateLimit()
        const { buffer, asset } = await mediaService.readBuffer(recipient.mediaId)
        if (!asset) throw new Error('Archivo no encontrado')
        const captions = jsonArray<string>(post.captions)
        const mediaIndex = jsonArray<string>(post.mediaIds).indexOf(recipient.mediaId!)
        const caption = captions[mediaIndex] ?? post.caption ?? undefined
        const result = asset.kind === 'video'
          ? await sessionService.provider.sendVideo(recipient.groupJid, buffer, caption)
          : await sessionService.provider.sendImage(recipient.groupJid, buffer, caption)

        if (!result.ok || !result.messageId) throw new Error(result.error ?? 'Sin confirmación técnica de envío')

        await prisma.postRecipient.update({
          where: { id: recipient.id },
          data: { status: 'sent', messageId: result.messageId, sentAt: new Date(), error: null },
        })
        await historyService.record({
          kind: 'group_media',
          groupJid: recipient.groupJid,
          recipient: recipient.groupJid,
          fileName: asset.name,
          caption,
          result: 'sent',
          messageId: result.messageId,
          durationMs: Date.now() - started,
          campaignId: post.campaignId,
          postId: post.id,
        })
        await attemptLog.record({
          postId: post.id,
          recipientId: recipient.id,
          runKey: options.runKey,
          source: post.frequency === 'cron' ? 'cron' : 'manual',
          action: 'send_success',
          status: 'success',
          groupJid: recipient.groupJid,
          mediaId: recipient.mediaId,
          messageId: result.messageId,
          durationMs: Date.now() - started,
          detail: caption ?? '',
        })
        log.info({ groupJid: recipient.groupJid, mediaId: recipient.mediaId, messageId: result.messageId, durationMs: Date.now() - started }, 'foto enviada a grupo')
        bus.emitApp('send.attempt', { postId: post.id, status: 'sent', groupJid: recipient.groupJid, messageId: result.messageId })
        try {
          await publicationService.register({
            waMessageId: result.messageId,
            kind: 'group_media',
            campaignId: post.campaignId,
            mediaId: recipient.mediaId,
            groupJid: recipient.groupJid,
            caption,
            context: { postId: post.id, fileName: asset.name, kind: asset.kind },
          })
        } catch (err) {
          log.warn({ err: errorMessage(err) }, 'no se pudo registrar la publicacion comercial')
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
          groupJid: recipient.groupJid,
          mediaId: recipient.mediaId,
          error: message,
          durationMs: Date.now() - started,
        })
        log.warn({ groupJid: recipient.groupJid, mediaId: recipient.mediaId, error: message }, 'fallo al enviar foto a grupo')
        bus.emitApp('send.attempt', { postId: post.id, status: 'failed', groupJid: recipient.groupJid, error: message })
        await prisma.postRecipient.update({ where: { id: recipient.id }, data: { status: 'failed', error: message } })
        await historyService.record({
          kind: 'group_media',
          groupJid: recipient.groupJid,
          recipient: recipient.groupJid,
          result: 'failed',
          error: message,
          durationMs: Date.now() - started,
          campaignId: post.campaignId,
          postId: post.id,
        })
        failed++
        log.warn({ groupJid: recipient.groupJid, message }, 'envio a grupo fallido')
      }
    }

    const remaining = await prisma.postRecipient.count({ where: { postId, status: { in: ['pending', 'failed'] } } })
    const finalStatus = remaining === 0 ? (failed ? 'failed' : 'sent') : 'failed'
    await prisma.post.update({
      where: { id: postId },
      data: { status: finalStatus as never, lastError: failed ? `${failed} destinatario(s) fallidos` : null, lastRunAt: new Date() },
    })
    bus.emitApp('post.updated', { id: postId, status: finalStatus })
    return { sent, failed }
  }

  private async respectRateLimit() {
    const last = await settingsService.get<number>(LAST_SEND_KEY, 0)
    const elapsed = Date.now() - last
    if (elapsed < config.rateLimitMs) await delay(config.rateLimitMs - elapsed)
    await settingsService.set(LAST_SEND_KEY, Date.now())
  }

  async list(limit = 100) {
    const rows = await prisma.post.findMany({
      where: { kind: 'group_media' },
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
    await prisma.postRecipient.updateMany({
      where: { postId: id, status: { in: ['pending', 'processing'] } },
      data: { status: 'cancelled' },
    })
    bus.emitApp('post.updated', { id, status: 'cancelled' })
    return { ok: true }
  }

  async delete(id: string) {
    await prisma.post.delete({ where: { id } })
    return { ok: true }
  }

  async retryFailed(id: string) {
    const post = await prisma.post.findUnique({ where: { id } })
    if (!post) throw new Error('Publicación no encontrada')
    const failed = await prisma.postRecipient.count({ where: { postId: id, status: { in: ['failed', 'processing'] } } })
    if (!failed) return { queued: 0 }
    await prisma.postRecipient.updateMany({ where: { postId: id, status: { in: ['failed', 'processing'] } }, data: { status: 'pending' } })
    await prisma.post.update({ where: { id }, data: { status: 'pending', lastError: null } })
    // Un reintento explícito debe poder ejecutarse aunque la cola estuviera pausada.
    if ((await jobQueue.stats()).paused) await jobQueue.resume()
    await jobQueue.enqueue({
      type: 'send_group_media',
      payload: { postId: id },
      postId: id,
      dedupeKey: `post:${id}:retry:${Date.now()}`,
    })
    return { queued: failed }
  }

  async updateSchedule(id: string, data: { enabled?: boolean; scheduledAt?: string; frequency?: string; daysOfWeek?: number[]; timesOfDay?: string[]; cronExpression?: string | null; recoveryPolicy?: string }) {
    assertCron(data.cronExpression)
    const current = await prisma.post.findUnique({ where: { id } })
    if (!current) throw new Error('Publicación no encontrada')
    const patch: Record<string, unknown> = {}
    if (data.enabled !== undefined) patch.enabled = data.enabled
    if (data.scheduledAt !== undefined) patch.scheduledAt = new Date(data.scheduledAt)
    if (data.frequency !== undefined) patch.frequency = data.frequency
    if (data.daysOfWeek !== undefined) patch.daysOfWeek = stringify(data.daysOfWeek)
    if (data.timesOfDay !== undefined) patch.timesOfDay = stringify(normalizeTimeList(data.timesOfDay))
    if (data.cronExpression !== undefined) patch.cronExpression = data.cronExpression
    if (data.recoveryPolicy !== undefined) patch.recoveryPolicy = data.recoveryPolicy

    // Recalcular la próxima ejecución con la nueva configuración, en tiempo real.
    const now = new Date()
    const merged = { ...current, ...patch } as typeof current
    if (merged.frequency === 'once') {
      const times = jsonArray<string>(merged.timesOfDay)
      const derived = times.length ? onceDateFromTime(times[0], now) : null
      // Si el horario cambió, la fecha efectiva pasa a ser ese horario.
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
    // Descartar huecos y trabajos de la programación anterior.
    await prisma.processedSlot.deleteMany({ where: { jobKey: { startsWith: `schedule:${id}:` } } })
    await prisma.job.deleteMany({ where: { postId: id, status: 'queued' } })
    bus.emitApp('post.updated', post)
    bus.emitApp('schedule.updated', {
      postId: post.id,
      kind: post.kind,
      nextRunAt: post.nextRunAt,
      frequency: post.frequency,
      cronExpression: post.cronExpression,
    })
    return post
  }

  async pendingCount() {
    return prisma.post.count({ where: { status: { in: ['pending', 'processing'] }, enabled: true } })
  }
}

export const messageService = new WhatsAppMessageService()

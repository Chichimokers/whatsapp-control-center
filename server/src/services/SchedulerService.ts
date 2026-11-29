import cron, { type ScheduledTask } from 'node-cron'
import { prisma } from '../db.js'
import { bus } from '../events.js'
import { config } from '../config.js'
import { child } from '../logger.js'
import { errorMessage, jsonArray } from '../utils.js'
import { cronSlots } from '../cron.js'
import { computeNextRun } from '../schedule.js'
import { attemptLog } from './AttemptLogService.js'
import { jobQueue } from './JobQueueService.js'
import { messageService } from './WhatsAppMessageService.js'

const log = child('Scheduler')
const MAX_MISSED = 50

type PostLike = {
  id: string
  kind: string
  mode: string
  frequency: string
  daysOfWeek: string
  timesOfDay: string
  cronExpression: string | null
  scheduledAt: Date | null
  nextRunAt: Date | null
  lastRunAt: Date | null
  createdAt: Date
  enabled: boolean
  status: string
  campaignId: string | null
  mediaIds: string
  groupJids: string
  recoveryPolicy: string
  caption: string | null
}

export class SchedulerService {
  private task: ScheduledTask | null = null

  start() {
    if (this.task) return
    if (!cron.validate(config.schedulerCron)) {
      log.error({ cron: config.schedulerCron }, 'expresión CRON inválida; se usa */1 * * * *')
    }
    this.task = cron.schedule(
      cron.validate(config.schedulerCron) ? config.schedulerCron : '*/1 * * * *',
      () => void this.tick(),
      { noOverlap: true }
    )
    void this.tick()
    log.info({ cron: config.schedulerCron }, 'programador iniciado')
  }

  stop() {
    this.task?.stop()
    this.task = null
  }

  async tick() {
    try {
      await this.ensureCampaignPosts()
      const posts = await prisma.post.findMany({
        where: {
          mode: 'scheduled',
          enabled: true,
          status: { notIn: ['cancelled'] },
        },
      }) as PostLike[]

      for (const post of posts) await this.processPost(post)
    } catch (err) {
      log.error({ err: errorMessage(err) }, 'tick del programador fallido')
    }
  }

  private jobType(post: PostLike) {
    return post.kind.startsWith('status_') ? 'publish_status' : 'send_group_media'
  }

  private async ensureCampaignPosts() {
    const campaigns = await prisma.campaign.findMany({ where: { status: 'active' } })
    for (const campaign of campaigns) {
      if (campaign.frequency === 'once') continue
      const existing = await prisma.post.findFirst({
        where: { campaignId: campaign.id, enabled: true, status: { notIn: ['cancelled'] } },
      })
      if (existing) continue
      const items = await prisma.campaignItem.findMany({
        where: { campaignId: campaign.id },
        orderBy: { orderIndex: 'asc' },
      })
      const mediaIds = items.map(i => i.mediaId).filter((id): id is string => !!id)
      const groupJids = jsonArray<string>(campaign.groupJids)
      if (!mediaIds.length || !groupJids.length) continue
      try {
        await messageService.create({
          kind: 'group_media',
          mediaIds,
          groupJids,
          mode: 'scheduled',
          frequency: campaign.frequency as 'daily' | 'weekly' | 'custom' | 'cron',
          daysOfWeek: jsonArray(campaign.daysOfWeek),
          timesOfDay: jsonArray(campaign.timesOfDay),
          cronExpression: campaign.cronExpression ?? undefined,
          campaignId: campaign.id,
        })
        log.info({ campaignId: campaign.id }, 'programación de campaña creada')
      } catch (err) {
        log.warn({ campaignId: campaign.id, err: errorMessage(err) }, 'no se pudo crear programación de campaña')
      }
    }
  }

  private async processPost(post: PostLike) {
    const now = new Date()
    const slots = this.dueSlots(post, now)
    if (!slots.length) {
      const next = this.nextSlot(post, now)
      if (next) await prisma.post.update({ where: { id: post.id }, data: { nextRunAt: next } })
      return
    }

    const selected = post.recoveryPolicy === 'run_all'
      ? slots.slice(0, MAX_MISSED)
      : post.recoveryPolicy === 'run_once'
        ? slots.slice(0, 1)
        : slots.slice(-1)

    for (const slot of selected) {
      await this.enqueueSlot(post, slot)
    }
    const next = this.nextSlot(post, now)
    await prisma.post.update({
      where: { id: post.id },
      data: { nextRunAt: next, lastRunAt: selected[selected.length - 1] },
    })
  }

  private async enqueueSlot(post: PostLike, slot: Date) {
    const jobKey = `schedule:${post.id}:${slot.toISOString()}`
    const processed = await prisma.processedSlot.findUnique({ where: { jobKey } })
    if (processed) return
    await prisma.processedSlot.create({ data: { jobKey } })
    await jobQueue.enqueue({
      type: this.jobType(post),
      payload: { postId: post.id, slot: slot.toISOString(), resetRecipients: true },
      postId: post.id,
      campaignId: post.campaignId ?? undefined,
      runAt: new Date(),
      dedupeKey: jobKey,
    })
    await attemptLog.record({
      postId: post.id,
      runKey: jobKey,
      source: post.frequency === 'cron' ? 'cron' : 'schedule',
      action: 'cron_slot_enqueued',
      status: 'info',
      detail: `hueco ${slot.toISOString()} · recuperación ${post.recoveryPolicy}`,
    })
    log.info({ postId: post.id, slot: slot.toISOString(), recovery: post.recoveryPolicy }, 'tarea programada encolada')
    bus.emitApp('schedule.enqueued', {
      postId: post.id,
      kind: post.kind,
      caption: post.caption,
      slot: slot.toISOString(),
      jobKey,
      type: this.jobType(post),
    })
  }

  /** Devuelve los huecos vencidos posteriores a la última ejecución. */
  private dueSlots(post: PostLike, now: Date): Date[] {
    if (post.frequency === 'once' && post.scheduledAt) {
      return post.scheduledAt <= now ? [post.scheduledAt] : []
    }
    if (post.frequency === 'cron' && post.cronExpression) {
      const anchor = post.lastRunAt ?? post.createdAt
      return cronSlots(post.cronExpression, anchor, now, MAX_MISSED)
    }
    // nextRunAt es el SIGUIENTE hueco futuro, no debe usarse como ancla:
    // si se usara, el hueco exactamente igual a nextRunAt quedaría excluido
    // (slot > anchor) y el segundo horario de cada día nunca se ejecutaría.
    const from = post.lastRunAt ?? post.createdAt
    const anchor = new Date(Math.max(from.getTime(), post.createdAt.getTime()))
    const times = jsonArray<string>(post.timesOfDay).length ? jsonArray<string>(post.timesOfDay) : ['09:00']
    const days = jsonArray<number>(post.daysOfWeek)
    const slots: Date[] = []
    const cursor = new Date(anchor)
    cursor.setHours(0, 0, 0, 0)

    while (cursor <= now) {
      const day = cursor.getDay()
      const allowed = post.frequency === 'daily' || (post.frequency === 'weekly' || post.frequency === 'custom')
        ? (days.length ? days.includes(day) : post.frequency === 'daily')
        : false
      if (allowed) {
        for (const time of times) {
          const [hh, mm] = time.split(':').map(Number)
          if (!Number.isFinite(hh) || !Number.isFinite(mm)) continue
          const slot = new Date(cursor)
          slot.setHours(hh, mm, 0, 0)
          if (slot > anchor && slot <= now) slots.push(slot)
        }
      }
      cursor.setDate(cursor.getDate() + 1)
      if (slots.length > MAX_MISSED * 4) break
    }
    return slots.sort((a, b) => a.getTime() - b.getTime())
  }

  private nextSlot(post: PostLike, now: Date): Date | null {
    return computeNextRun({
      frequency: post.frequency,
      cronExpression: post.cronExpression,
      timesOfDay: post.timesOfDay,
      daysOfWeek: post.daysOfWeek,
      scheduledAt: post.scheduledAt,
    }, now)
  }
}

export const scheduler = new SchedulerService()

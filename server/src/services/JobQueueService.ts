import { prisma } from '../db.js'
import { config } from '../config.js'
import { bus } from '../events.js'
import { child } from '../logger.js'
import { errorMessage } from '../utils.js'
import { settingsService } from './SettingsService.js'
import { attemptLog } from './AttemptLogService.js'

const log = child('JobQueue')
const PAUSE_KEY = 'queue.paused'
const FAILURES_KEY = 'queue.consecutiveFailures'

export interface JobPayload {
  type: string
  payload?: unknown
  runAt?: Date
  dedupeKey?: string
  postId?: string
  campaignId?: string
  maxAttempts?: number
  priority?: number
}

type Handler = (payload: any, job: { id: string; postId: string | null; campaignId: string | null; attempt: number }) => Promise<void>

export class JobQueueService {
  private handlers = new Map<string, Handler>()
  private timer: NodeJS.Timeout | null = null
  private running = false

  register(type: string, handler: Handler) {
    this.handlers.set(type, handler)
  }

  start() {
    if (this.timer) return
    this.timer = setInterval(() => {
      void this.tick().catch(err => log.warn({ err: errorMessage(err) }, 'tick de cola omitido'))
    }, config.queuePollMs)
    log.info({ intervalMs: config.queuePollMs }, 'cola de trabajos iniciada')
  }

  stop() {
    if (this.timer) clearInterval(this.timer)
    this.timer = null
  }

  async enqueue(input: JobPayload) {
    const existing = input.dedupeKey
      ? await prisma.job.findUnique({ where: { dedupeKey: input.dedupeKey } })
      : null
    if (existing) return { job: existing, duplicate: true }

    const job = await prisma.job.create({
      data: {
        type: input.type,
        payload: JSON.stringify(input.payload ?? {}),
        runAt: input.runAt ?? new Date(),
        dedupeKey: input.dedupeKey,
        postId: input.postId,
        campaignId: input.campaignId,
        maxAttempts: input.maxAttempts ?? 3,
        priority: input.priority ?? 0,
      },
    })
    bus.emitApp('job.updated', job)
    return { job, duplicate: false }
  }

  async list(status?: string, limit = 200) {
    return prisma.job.findMany({
      where: status ? { status } : undefined,
      orderBy: { createdAt: 'desc' },
      take: limit,
    })
  }

  async stats() {
    const [queued, running, done, failed] = await Promise.all([
      prisma.job.count({ where: { status: 'queued' } }),
      prisma.job.count({ where: { status: 'running' } }),
      prisma.job.count({ where: { status: 'done' } }),
      prisma.job.count({ where: { status: 'failed' } }),
    ])
    return {
      queued, running, done, failed,
      paused: await settingsService.get(PAUSE_KEY, false),
      consecutiveFailures: await settingsService.get<number>(FAILURES_KEY, 0),
    }
  }

  async pause() {
    await settingsService.set(PAUSE_KEY, true)
    bus.emitApp('queue.paused', { paused: true })
    return { paused: true }
  }

  async resume() {
    await settingsService.set(PAUSE_KEY, false)
    await settingsService.set(FAILURES_KEY, 0)
    bus.emitApp('queue.paused', { paused: false })
    return { paused: false }
  }

  async cancel(id: string) {
    const job = await prisma.job.update({ where: { id }, data: { status: 'cancelled', finishedAt: new Date() } })
    bus.emitApp('job.updated', job)
    return job
  }

  async retry(id: string) {
    const job = await prisma.job.findUnique({ where: { id } })
    if (!job) throw new Error('Trabajo no encontrado')
    const updated = await prisma.job.update({
      where: { id },
      data: { status: 'queued', attempts: 0, lastError: null, runAt: new Date(), finishedAt: null },
    })
    await settingsService.set(FAILURES_KEY, 0)
    bus.emitApp('job.updated', updated)
    return updated
  }

  /** Recupera trabajos que quedaron en 'running' tras un reinicio. */
  async recoverStale() {
    const stale = await prisma.job.findMany({ where: { status: 'running' } })
    for (const job of stale) {
      await prisma.job.update({
        where: { id: job.id },
        data: { status: 'queued', lockedAt: null },
      })
      log.warn({ id: job.id, type: job.type }, 'trabajo interrumpido recuperado')
    }
    return stale.length
  }

  private async tick() {
    if (this.running) return
    if (await settingsService.get(PAUSE_KEY, false)) return
    this.running = true
    try {
      const jobs = await prisma.job.findMany({
        where: { status: 'queued', runAt: { lte: new Date() } },
        orderBy: [{ priority: 'desc' }, { runAt: 'asc' }],
        take: 10,
      })
      for (const job of jobs) {
        const claimed = await prisma.job.updateMany({
          where: { id: job.id, status: 'queued' },
          data: { status: 'running', lockedAt: new Date(), attempts: { increment: 1 } },
        })
        if (claimed.count !== 1) continue
        await attemptLog.record({
          postId: job.postId,
          jobId: job.id,
          runKey: job.dedupeKey ?? undefined,
          source: job.dedupeKey?.startsWith('schedule:') ? 'cron' : 'manual',
          action: 'job_started',
          status: 'info',
          detail: `${job.type} · intento ${job.attempts + 1}/${job.maxAttempts}`,
        })
        bus.emitApp('job.started', {
          id: job.id,
          type: job.type,
          postId: job.postId,
          campaignId: job.campaignId,
          attempt: job.attempts + 1,
        })
        await this.execute(job.id, job.type, JSON.parse(job.payload || '{}'), job.attempts + 1, job.maxAttempts)
      }
    } finally {
      this.running = false
    }
  }

  private async execute(id: string, type: string, payload: any, attempt: number, maxAttempts: number) {
    const current = await prisma.job.findUnique({ where: { id } })
    if (!current) return
    const handler = this.handlers.get(type)
    if (!handler) {
      await prisma.job.update({ where: { id }, data: { status: 'failed', lastError: `Handler no registrado: ${type}`, finishedAt: new Date() } })
      return
    }
    try {
      await handler(payload, { id, postId: current.postId, campaignId: current.campaignId, attempt })
      await prisma.job.update({ where: { id }, data: { status: 'done', finishedAt: new Date(), lastError: null } })
      await attemptLog.record({ postId: current.postId, jobId: id, runKey: current.dedupeKey ?? undefined, source: current.dedupeKey?.startsWith('schedule:') ? 'cron' : 'manual', action: 'job_done', status: 'success', detail: type })
      await settingsService.set(FAILURES_KEY, 0)
      bus.emitApp('job.updated', { id, status: 'done', type, postId: current.postId, campaignId: current.campaignId })
    } catch (err) {
      const message = errorMessage(err)
      log.error({ id, type, attempt, message }, 'trabajo fallido')
      const failures = await settingsService.get<number>(FAILURES_KEY, 0) + 1
      await settingsService.set(FAILURES_KEY, failures)
      if (failures >= config.maxConsecutiveFailures) {
        await this.pause()
        log.error({ failures }, 'pausa automática de la cola por errores reiterados')
      }
      if (attempt < maxAttempts) {
        const backoff = Math.min(60_000, 2000 * 2 ** (attempt - 1))
        await prisma.job.update({
          where: { id },
          data: { status: 'queued', lockedAt: null, lastError: message, runAt: new Date(Date.now() + backoff) },
        })
      } else {
        await prisma.job.update({
          where: { id },
          data: { status: 'failed', lastError: message, finishedAt: new Date(), lockedAt: null },
        })
      }
      await attemptLog.record({ postId: current.postId, jobId: id, runKey: current.dedupeKey ?? undefined, source: current.dedupeKey?.startsWith('schedule:') ? 'cron' : 'manual', action: 'job_failed', status: 'failed', error: message, detail: `${type} · intento ${attempt}/${maxAttempts}` })
      bus.emitApp('job.updated', { id, status: 'failed', type, error: message })
    }
  }
}

export const jobQueue = new JobQueueService()

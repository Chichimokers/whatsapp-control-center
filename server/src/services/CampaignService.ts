import { prisma } from '../db.js'
import { assertCron } from '../cron.js'
import { bus } from '../events.js'
import { errorMessage, jsonArray, normalizeTimeList, stringify } from '../utils.js'
import { jobQueue } from './JobQueueService.js'
import { historyService } from './HistoryService.js'
import { messageService } from './WhatsAppMessageService.js'

export interface CampaignInput {
  name: string
  description?: string
  kind?: string
  groupJids?: string[]
  frequency?: string
  daysOfWeek?: number[]
  timesOfDay?: string[]
  cronExpression?: string
  startAt?: string
  endAt?: string
  intervalMs?: number
  batchSize?: number
  requireConfirmation?: boolean
  items?: Array<{ mediaId?: string; caption?: string }>
}

export class CampaignService {
  async list() {
    const campaigns = await prisma.campaign.findMany({ orderBy: { createdAt: 'desc' }, include: { _count: { select: { items: true, posts: true } } } })
    return campaigns.map(c => ({ ...c, groupJids: jsonArray(c.groupJids), daysOfWeek: jsonArray(c.daysOfWeek), timesOfDay: jsonArray(c.timesOfDay) }))
  }

  async get(id: string) {
    const c = await prisma.campaign.findUnique({
      where: { id },
      include: { items: { orderBy: { orderIndex: 'asc' } }, posts: { orderBy: { createdAt: 'desc' } } },
    })
    if (!c) return null
    return { ...c, groupJids: jsonArray(c.groupJids), daysOfWeek: jsonArray(c.daysOfWeek), timesOfDay: jsonArray(c.timesOfDay) }
  }

  async create(input: CampaignInput) {
    assertCron(input.cronExpression)
    const campaign = await prisma.campaign.create({
      data: {
        name: input.name,
        description: input.description,
        kind: input.kind ?? 'group_media',
        groupJids: stringify(input.groupJids ?? []),
        frequency: input.frequency ?? 'once',
        daysOfWeek: stringify(input.daysOfWeek ?? []),
        timesOfDay: stringify(normalizeTimeList(input.timesOfDay)),
        cronExpression: input.cronExpression ?? null,
        startAt: input.startAt ? new Date(input.startAt) : null,
        endAt: input.endAt ? new Date(input.endAt) : null,
        intervalMs: input.intervalMs ?? 5000,
        batchSize: Math.max(1, Math.min(input.batchSize ?? 1, 25)),
        requireConfirmation: input.requireConfirmation ?? true,
        items: {
          create: (input.items ?? []).map((item, i) => ({
            mediaId: item.mediaId || null,
            caption: item.caption ?? null,
            orderIndex: i,
          })),
        },
      },
    })
    bus.emitApp('campaign.updated', campaign)
    return this.get(campaign.id)
  }

  async update(id: string, input: Partial<CampaignInput>) {
    assertCron(input.cronExpression)
    const patch: Record<string, unknown> = {}
    if (input.name !== undefined) patch.name = input.name
    if (input.description !== undefined) patch.description = input.description
    if (input.groupJids !== undefined) patch.groupJids = stringify(input.groupJids)
    if (input.frequency !== undefined) patch.frequency = input.frequency
    if (input.daysOfWeek !== undefined) patch.daysOfWeek = stringify(input.daysOfWeek)
    if (input.timesOfDay !== undefined) patch.timesOfDay = stringify(normalizeTimeList(input.timesOfDay))
    if (input.cronExpression !== undefined) patch.cronExpression = input.cronExpression
    if (input.startAt !== undefined) patch.startAt = new Date(input.startAt)
    if (input.endAt !== undefined) patch.endAt = new Date(input.endAt)
    if (input.intervalMs !== undefined) patch.intervalMs = input.intervalMs
    if (input.batchSize !== undefined) patch.batchSize = input.batchSize
    if (input.requireConfirmation !== undefined) patch.requireConfirmation = input.requireConfirmation
    await prisma.campaign.update({ where: { id }, data: patch as never })
    return this.get(id)
  }

  async setItems(id: string, items: Array<{ mediaId?: string; caption?: string }>) {
    await prisma.$transaction([
      prisma.campaignItem.deleteMany({ where: { campaignId: id } }),
      prisma.campaignItem.createMany({
        data: items.map((item, i) => ({ campaignId: id, mediaId: item.mediaId || null, caption: item.caption ?? null, orderIndex: i })),
      }),
    ])
    return this.get(id)
  }

  async addItem(id: string, item: { mediaId?: string; caption?: string }) {
    const count = await prisma.campaignItem.count({ where: { campaignId: id } })
    await prisma.campaignItem.create({
      data: { campaignId: id, mediaId: item.mediaId || null, caption: item.caption ?? null, orderIndex: count },
    })
    return this.get(id)
  }

  async removeItem(id: string, itemId: string) {
    await prisma.campaignItem.deleteMany({ where: { id: itemId, campaignId: id } })
    return this.get(id)
  }

  async confirm(id: string) {
    const c = await prisma.campaign.update({ where: { id }, data: { confirmedAt: new Date() } })
    bus.emitApp('campaign.updated', c)
    return this.get(id)
  }

  async activate(id: string) {
    const c = await prisma.campaign.findUnique({ where: { id }, include: { items: true } })
    if (!c) throw new Error('Campaña no encontrada')
    if (!c.items.length) throw new Error('La campaña no tiene publicaciones')
    if (c.requireConfirmation && !c.confirmedAt) throw new Error('Confirma la campaña antes de activarla')
    const campaign = await prisma.campaign.update({ where: { id }, data: { status: 'active' } })
    bus.emitApp('campaign.updated', campaign)
    return this.get(id)
  }

  async pause(id: string) {
    const c = await prisma.campaign.update({ where: { id }, data: { status: 'paused' } })
    await prisma.post.updateMany({ where: { campaignId: id, status: { in: ['pending', 'processing'] } }, data: { enabled: false } })
    bus.emitApp('campaign.updated', c)
    return this.get(id)
  }

  async resume(id: string) {
    const c = await prisma.campaign.update({ where: { id }, data: { status: 'active' } })
    await prisma.post.updateMany({ where: { campaignId: id }, data: { enabled: true } })
    bus.emitApp('campaign.updated', c)
    return this.get(id)
  }

  async complete(id: string) {
    const c = await prisma.campaign.update({ where: { id }, data: { status: 'completed' } })
    bus.emitApp('campaign.updated', c)
    return this.get(id)
  }

  async duplicate(id: string) {
    const source = await prisma.campaign.findUnique({ where: { id }, include: { items: true } })
    if (!source) throw new Error('Campaña no encontrada')
    const copy = await prisma.campaign.create({
      data: {
        name: `${source.name} (copia)`,
        description: source.description,
        kind: source.kind,
        groupJids: source.groupJids,
        frequency: source.frequency,
        daysOfWeek: source.daysOfWeek,
        timesOfDay: source.timesOfDay,
        intervalMs: source.intervalMs,
        batchSize: source.batchSize,
        requireConfirmation: source.requireConfirmation,
        items: {
          create: source.items.map(item => ({ mediaId: item.mediaId, caption: item.caption, orderIndex: item.orderIndex })),
        },
      },
    })
    return this.get(copy.id)
  }

  async remove(id: string) {
    await prisma.campaign.delete({ where: { id } })
    return { ok: true }
  }

  /** Ejecuta la campaña completa en cola, item por item, con intervalo configurable. */
  async runNow(id: string) {
    const c = await prisma.campaign.findUnique({ where: { id }, include: { items: { orderBy: { orderIndex: 'asc' } } } })
    if (!c) throw new Error('Campaña no encontrada')
    if (c.requireConfirmation && !c.confirmedAt) throw new Error('Confirma la campaña antes de ejecutarla')
    const groupJids = jsonArray<string>(c.groupJids)
    if (!groupJids.length) throw new Error('La campaña no tiene grupos destinatarios')

    const results = []
    for (let i = 0; i < c.items.length; i++) {
      const item = c.items[i]
      const result = await messageService.create({
        kind: 'group_media',
        mediaIds: item.mediaId ? [item.mediaId] : [],
        groupJids,
        caption: item.caption ?? undefined,
        mode: 'scheduled',
        scheduledAt: new Date(Date.now() + i * c.intervalMs).toISOString(),
        campaignId: c.id,
      })
      // Se desactiva la programación de la plantilla: la ejecución la controla
      // únicamente el trabajo encolado con runAt escalonado (evita duplicados).
      await prisma.post.update({ where: { id: result.post.id }, data: { enabled: false } })
      results.push(result)
      // La cola respeta el intervalo mediante runAt y el limitador de frecuencia global.
      await jobQueue.enqueue({
        type: 'send_group_media',
        payload: { postId: result.post.id },
        postId: result.post.id,
        campaignId: c.id,
        runAt: new Date(Date.now() + i * c.intervalMs),
        dedupeKey: `campaign:${c.id}:post:${result.post.id}`,
      })
    }
    await historyService.record({ kind: 'campaign', recipient: c.name, campaignId: c.id, result: 'pending', caption: `${results.length} publicaciones en cola` })
    return { queued: results.length }
  }

  async history(id: string) {
    return historyService.list({ campaignId: id, limit: 1000 })
  }

  async safeError(err: unknown) {
    return errorMessage(err)
  }
}

export const campaignService = new CampaignService()

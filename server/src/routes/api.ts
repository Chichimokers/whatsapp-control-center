import path from 'node:path'
import { Router } from 'express'
import multer from 'multer'
import { z } from 'zod'
import cron from 'node-cron'
import { config } from '../config.js'
import { prisma } from '../db.js'
import { ApiError, asyncRoute, errorHandler, parse } from '../http.js'
import { bus } from '../events.js'
import { jsonArray, normalizePost, normalizeTimeOfDay } from '../utils.js'
import { sessionService } from '../services/WhatsAppSessionService.js'
import { groupService } from '../services/WhatsAppGroupService.js'
import { mediaService } from '../services/MediaService.js'
import { messageService } from '../services/WhatsAppMessageService.js'
import { statusService } from '../services/WhatsAppStatusService.js'
import { campaignService } from '../services/CampaignService.js'
import { historyService } from '../services/HistoryService.js'
import { jobQueue } from '../services/JobQueueService.js'
import { scheduler } from '../services/SchedulerService.js'
import { settingsService } from '../services/SettingsService.js'
import { attemptLog } from '../services/AttemptLogService.js'

export const api = Router()
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: config.maxMediaMb * 1024 * 1024, files: 20 },
})

const cronString = z.string().max(120).refine(v => cron.validate(v), 'Expresion CRON invalida (5 campos)')
const timeString = z.string()
  .refine(v => !!normalizeTimeOfDay(v), 'Formato de hora invalido (usa HH:mm o 9:00 AM)')
  .transform(v => normalizeTimeOfDay(v) as string)

const scheduleFields = {
  mode: z.enum(['immediate', 'scheduled']).optional(),
  scheduledAt: z.string().optional(),
  frequency: z.enum(['once', 'daily', 'weekly', 'custom', 'cron']).optional(),
  daysOfWeek: z.array(z.number().int().min(0).max(6)).optional(),
  timesOfDay: z.array(timeString).optional(),
  cronExpression: cronString.optional(),
  recoveryPolicy: z.enum(['skip', 'run_once', 'run_all']).optional(),
}

// ---------------- Sesión ----------------
api.get('/session/status', asyncRoute(async (_req, res) => {
  res.json(sessionService.getStatus())
}))
api.post('/session/connect', asyncRoute(async (_req, res) => {
  await sessionService.connect()
  res.json(sessionService.getStatus())
}))
api.post('/session/disconnect', asyncRoute(async (_req, res) => {
  await sessionService.disconnect()
  res.json(sessionService.getStatus())
}))
api.post('/session/logout', asyncRoute(async (_req, res) => {
  await sessionService.logout()
  res.json(sessionService.getStatus())
}))
api.get('/session/status-acks', asyncRoute(async (_req, res) => {
  res.json(Object.fromEntries(sessionService.provider.statusAckErrors))
}))
api.post('/session/verify-message', asyncRoute(async (req, res) => {
  const body = parse(z.object({ jid: z.string(), messageId: z.string(), timestamp: z.number().optional() }), req.body)
  res.json(await sessionService.provider.verifyMessage(body.jid, body.messageId, body.timestamp))
}))
api.get('/session/audience', asyncRoute(async (_req, res) => {
  res.json({ jids: await statusService.getAudience() })
}))
api.put('/session/audience', asyncRoute(async (req, res) => {
  const body = parse(z.object({ jids: z.array(z.string()) }), req.body)
  res.json(await statusService.setAudience(body.jids))
}))

// ---------------- Grupos ----------------
api.get('/groups', asyncRoute(async (req, res) => {
  const query = parse(z.object({
    search: z.string().optional(),
    favorite: z.enum(['true', 'false']).optional(),
    listId: z.string().optional(),
  }), req.query)
  res.json(await groupService.list({
    search: query.search,
    favorite: query.favorite === undefined ? undefined : query.favorite === 'true',
    listId: query.listId,
  }))
}))
api.post('/groups/sync', asyncRoute(async (_req, res) => res.json(await groupService.sync())))
api.patch('/groups/:jid/favorite', asyncRoute(async (req, res) => {
  const body = parse(z.object({ favorite: z.boolean() }), req.body)
  res.json(await groupService.setFavorite(req.params.jid, body.favorite))
}))
api.patch('/groups/:jid/name', asyncRoute(async (req, res) => {
  const body = parse(z.object({ name: z.string().nullable() }), req.body)
  res.json(await groupService.setCustomName(req.params.jid, body.name))
}))
api.get('/groups/selection', asyncRoute(async (_req, res) => res.json({ jids: await groupService.getSelection() })))
api.put('/groups/selection', asyncRoute(async (req, res) => {
  const body = parse(z.object({ jids: z.array(z.string()) }), req.body)
  res.json(await groupService.setSelection(body.jids))
}))
api.get('/groups/lists', asyncRoute(async (_req, res) => res.json(await groupService.listAll())))
api.post('/groups/lists', asyncRoute(async (req, res) => {
  const body = parse(z.object({ name: z.string().min(1), color: z.string().optional() }), req.body)
  res.json(await groupService.createList(body.name, body.color))
}))
api.delete('/groups/lists/:id', asyncRoute(async (req, res) => res.json(await groupService.deleteList(req.params.id))))
api.put('/groups/lists/:id/members', asyncRoute(async (req, res) => {
  const body = parse(z.object({ jids: z.array(z.string()) }), req.body)
  res.json(await groupService.setListMembers(req.params.id, body.jids))
}))
api.post('/groups/lists/:id/members', asyncRoute(async (req, res) => {
  const body = parse(z.object({ jid: z.string() }), req.body)
  res.json(await groupService.addListMember(req.params.id, body.jid))
}))
api.delete('/groups/lists/:id/members/:jid', asyncRoute(async (req, res) => {
  res.json(await groupService.removeListMember(req.params.id, req.params.jid))
}))

// ---------------- Biblioteca multimedia ----------------
api.post('/media', upload.array('files', 20), asyncRoute(async (req, res) => {
  const files = (req.files as Express.Multer.File[] | undefined) ?? []
  if (!files.length) throw new ApiError(400, 'Selecciona al menos un archivo')
  const results = []
  for (const file of files) {
    const kind = file.mimetype.startsWith('video/') ? 'video' : 'image'
    if (kind === 'image' && !file.mimetype.startsWith('image/')) throw new ApiError(415, `Tipo no soportado: ${file.mimetype}`)
    results.push(await mediaService.importFile({
      buffer: file.buffer,
      originalName: file.originalname,
      mimeType: file.mimetype,
      caption: (req.body.caption as string) || undefined,
    }))
  }
  res.json({ imported: results.length, assets: results.map(r => r.asset), duplicates: results.filter(r => r.duplicate).length })
}))
api.get('/media', asyncRoute(async (req, res) => {
  const query = parse(z.object({
    kind: z.string().optional(), folderId: z.string().optional(), collectionId: z.string().optional(),
    search: z.string().optional(), tag: z.string().optional(),
  }), req.query)
  res.json(await mediaService.list(query))
}))
api.get('/media/stats', asyncRoute(async (_req, res) => res.json(await mediaService.stats())))
api.get('/media/:id/file', asyncRoute(async (req, res) => {
  const asset = await mediaService.get(req.params.id)
  if (!asset) throw new ApiError(404, 'Archivo no encontrado')
  res.sendFile(path.join(config.mediaDir, asset.relPath))
}))
api.patch('/media/:id', asyncRoute(async (req, res) => {
  const body = parse(z.object({
    caption: z.string().nullable().optional(),
    tags: z.array(z.string()).optional(),
    folderId: z.string().nullable().optional(),
    collectionId: z.string().nullable().optional(),
    name: z.string().optional(),
  }), req.body)
  res.json(await mediaService.update(req.params.id, body))
}))
api.delete('/media/:id', asyncRoute(async (req, res) => {
  const deleteFile = req.query.deleteFile === 'true'
  res.json(await mediaService.remove(req.params.id, deleteFile))
}))
api.get('/media/folders', asyncRoute(async (_req, res) => res.json(await mediaService.folders())))
api.post('/media/folders', asyncRoute(async (req, res) => {
  const body = parse(z.object({ name: z.string().min(1) }), req.body)
  res.json(await mediaService.createFolder(body.name))
}))
api.delete('/media/folders/:id', asyncRoute(async (req, res) => res.json(await mediaService.deleteFolder(req.params.id))))
api.get('/media/collections', asyncRoute(async (_req, res) => res.json(await mediaService.collections())))
api.post('/media/collections', asyncRoute(async (req, res) => {
  const body = parse(z.object({ name: z.string().min(1), description: z.string().optional() }), req.body)
  res.json(await mediaService.createCollection(body.name, body.description))
}))
api.delete('/media/collections/:id', asyncRoute(async (req, res) => res.json(await mediaService.deleteCollection(req.params.id))))
api.get('/media/captions', asyncRoute(async (_req, res) => res.json(await mediaService.captions())))
api.post('/media/captions', asyncRoute(async (req, res) => {
  const body = parse(z.object({ text: z.string().min(1) }), req.body)
  res.json(await mediaService.addCaption(body.text))
}))
api.delete('/media/captions/:id', asyncRoute(async (req, res) => res.json(await mediaService.deleteCaption(req.params.id))))

// ---------------- Reintentos ----------------
api.get('/retry/candidates', asyncRoute(async (_req, res) => {
  const bad = await prisma.postRecipient.findMany({
    where: { status: { in: ['failed', 'processing'] } },
    select: { postId: true, status: true, error: true },
  })
  const grouped = new Map<string, { failed: number; processing: number; error?: string }>()
  for (const r of bad) {
    const current = grouped.get(r.postId) ?? { failed: 0, processing: 0 }
    if (r.status === 'failed') current.failed++
    else current.processing++
    if (r.error) current.error = r.error
    grouped.set(r.postId, current)
  }
  if (!grouped.size) return res.json([])
  const posts = await prisma.post.findMany({ where: { id: { in: [...grouped.keys()] } }, orderBy: { createdAt: 'desc' } })
  res.json(posts.map(p => normalizePost({
    ...p,
    failedCount: grouped.get(p.id)?.failed ?? 0,
    processingCount: grouped.get(p.id)?.processing ?? 0,
    lastError: grouped.get(p.id)?.error ?? null,
  })))
}))

// ---------------- Publicaciones a grupos ----------------
api.post('/posts', asyncRoute(async (req, res) => {
  const body = parse(z.object({
    kind: z.literal('group_media'),
    mediaIds: z.array(z.string()).min(1),
    groupJids: z.array(z.string()).min(1),
    caption: z.string().optional(),
    captions: z.array(z.string()).optional(),
    ...scheduleFields,
  }), req.body)
  res.status(201).json(await messageService.create(body))
}))
api.get('/posts', asyncRoute(async (_req, res) => res.json(await messageService.list())))
api.get('/posts/:id', asyncRoute(async (req, res) => res.json(await messageService.get(req.params.id))))
api.get('/posts/:id/attempts', asyncRoute(async (req, res) => res.json(await attemptLog.forPost(req.params.id))))
api.post('/posts/:id/cancel', asyncRoute(async (req, res) => res.json(await messageService.cancel(req.params.id))))
api.post('/posts/:id/retry', asyncRoute(async (req, res) => res.json(await messageService.retryFailed(req.params.id))))
api.delete('/posts/:id', asyncRoute(async (req, res) => res.json(await messageService.delete(req.params.id))))
api.patch('/posts/:id/schedule', asyncRoute(async (req, res) => {
  const body = parse(z.object({
    enabled: z.boolean().optional(), scheduledAt: z.string().optional(), frequency: z.string().optional(),
    daysOfWeek: z.array(z.number()).optional(), timesOfDay: z.array(timeString).optional(), cronExpression: cronString.nullable().optional(), recoveryPolicy: z.string().optional(),
  }), req.body)
  res.json(await messageService.updateSchedule(req.params.id, body))
}))

// ---------------- Estados personales ----------------
api.post('/status', asyncRoute(async (req, res) => {
  const body = parse(z.object({
    kind: z.enum(['status_image', 'status_video', 'status_text']),
    mediaIds: z.array(z.string()).optional(),
    caption: z.string().optional(),
    captions: z.array(z.string()).optional(),
    backgroundColor: z.string().optional(),
    font: z.number().int().optional(),
    audience: z.array(z.string()).optional(),
    ...scheduleFields,
  }), req.body)
  res.status(201).json(await statusService.create(body))
}))
api.get('/status', asyncRoute(async (_req, res) => res.json(await statusService.list())))
api.get('/status/:id', asyncRoute(async (req, res) => res.json(await statusService.get(req.params.id))))
api.get('/status/:id/attempts', asyncRoute(async (req, res) => res.json(await attemptLog.forPost(req.params.id))))
api.post('/status/:id/cancel', asyncRoute(async (req, res) => res.json(await statusService.cancel(req.params.id))))
api.post('/status/:id/retry', asyncRoute(async (req, res) => res.json(await statusService.retryFailed(req.params.id))))
api.delete('/status/:id', asyncRoute(async (req, res) => res.json(await statusService.delete(req.params.id))))
api.patch('/status/:id/schedule', asyncRoute(async (req, res) => {
  const body = parse(z.object({
    enabled: z.boolean().optional(), scheduledAt: z.string().optional(), frequency: z.string().optional(),
    daysOfWeek: z.array(z.number()).optional(), timesOfDay: z.array(timeString).optional(), cronExpression: cronString.nullable().optional(), recoveryPolicy: z.string().optional(),
  }), req.body)
  res.json(await statusService.updateSchedule(req.params.id, body))
}))

// ---------------- Campañas ----------------
const campaignSchema = z.object({
  name: z.string().min(1),
  description: z.string().optional(),
  kind: z.string().optional(),
  groupJids: z.array(z.string()).optional(),
  frequency: z.string().optional(),
  daysOfWeek: z.array(z.number()).optional(),
  timesOfDay: z.array(timeString).optional(),
  cronExpression: cronString.optional(),
  startAt: z.string().optional(),
  endAt: z.string().optional(),
  intervalMs: z.number().int().min(500).optional(),
  batchSize: z.number().int().min(1).max(25).optional(),
  requireConfirmation: z.boolean().optional(),
  items: z.array(z.object({ mediaId: z.string().optional(), caption: z.string().optional() })).optional(),
})
api.get('/campaigns', asyncRoute(async (_req, res) => res.json(await campaignService.list())))
api.post('/campaigns', asyncRoute(async (req, res) => {
  res.status(201).json(await campaignService.create(parse(campaignSchema, req.body)))
}))
api.get('/campaigns/:id', asyncRoute(async (req, res) => {
  const c = await campaignService.get(req.params.id)
  if (!c) throw new ApiError(404, 'Campaña no encontrada')
  res.json(c)
}))
api.patch('/campaigns/:id', asyncRoute(async (req, res) => {
  res.json(await campaignService.update(req.params.id, parse(campaignSchema.partial(), req.body)))
}))
api.delete('/campaigns/:id', asyncRoute(async (req, res) => res.json(await campaignService.remove(req.params.id))))
api.post('/campaigns/:id/items', asyncRoute(async (req, res) => {
  const body = parse(z.object({ mediaId: z.string().optional(), caption: z.string().optional() }), req.body)
  res.json(await campaignService.addItem(req.params.id, body))
}))
api.delete('/campaigns/:id/items/:itemId', asyncRoute(async (req, res) => {
  res.json(await campaignService.removeItem(req.params.id, req.params.itemId))
}))
for (const action of ['confirm', 'activate', 'pause', 'resume', 'complete', 'duplicate', 'run'] as const) {
  api.post(`/campaigns/:id/${action}`, asyncRoute(async (req, res) => {
    const result = action === 'run'
      ? await campaignService.runNow(req.params.id)
      : await campaignService[action](req.params.id)
    res.json(result)
  }))
}
api.get('/campaigns/:id/history', asyncRoute(async (req, res) => res.json(await campaignService.history(req.params.id))))

// ---------------- Calendario, cola e historial ----------------
api.get('/scheduler/posts', asyncRoute(async (_req, res) => {
  const posts = await prisma.post.findMany({
    where: { mode: 'scheduled' },
    include: { recipients: { take: 3 } },
    orderBy: { nextRunAt: 'asc' },
  })
  res.json(posts.map(p => normalizePost({ ...p })))
}))
api.post('/scheduler/tick', asyncRoute(async (_req, res) => {
  await scheduler.tick()
  res.json({ ok: true })
}))
api.get('/queue/stats', asyncRoute(async (_req, res) => res.json(await jobQueue.stats())))
api.get('/queue/jobs', asyncRoute(async (req, res) => {
  res.json(await jobQueue.list(req.query.status as string | undefined))
}))
api.post('/queue/pause', asyncRoute(async (_req, res) => res.json(await jobQueue.pause())))
api.post('/queue/resume', asyncRoute(async (_req, res) => res.json(await jobQueue.resume())))
api.post('/queue/jobs/:id/retry', asyncRoute(async (req, res) => res.json(await jobQueue.retry(req.params.id))))
api.post('/queue/jobs/:id/cancel', asyncRoute(async (req, res) => res.json(await jobQueue.cancel(req.params.id))))

api.get('/history', asyncRoute(async (req, res) => {
  const query = parse(z.object({
    from: z.string().optional(), to: z.string().optional(), groupJid: z.string().optional(),
    campaignId: z.string().optional(), result: z.string().optional(), kind: z.string().optional(), limit: z.coerce.number().optional(),
  }), req.query)
  res.json(await historyService.list(query))
}))
api.get('/history/stats', asyncRoute(async (_req, res) => res.json(await historyService.stats())))

// ---------------- Dashboard y ajustes ----------------
api.get('/dashboard', asyncRoute(async (_req, res) => {
  const [groups, posts, pendingPosts, statusScheduled, queue, history, media, recent, upcoming] = await Promise.all([
    groupService.count(),
    prisma.post.count({ where: { kind: 'group_media' } }),
    messageService.pendingCount(),
    statusService.scheduledCount(),
    jobQueue.stats(),
    historyService.stats(),
    mediaService.stats(),
    prisma.historyEntry.findMany({ orderBy: { at: 'desc' }, take: 8, include: { group: { select: { subject: true } } } }),
    prisma.post.findMany({
      where: { enabled: true, nextRunAt: { not: null }, status: { notIn: ['cancelled'] } },
      include: { recipients: { take: 1 } },
      orderBy: { nextRunAt: 'asc' },
      take: 8,
    }),
  ])
  res.json({
    session: sessionService.getStatus(),
    groups,
    posts,
    pendingPosts,
    statusScheduled,
    queue,
    history,
    media,
    recent,
    upcoming: upcoming.map(p => ({
      id: p.id,
      kind: p.kind,
      nextRunAt: p.nextRunAt,
      caption: p.caption,
      recipients: p.recipients.length,
    })),
  })
}))
api.get('/settings', asyncRoute(async (_req, res) => res.json(await settingsService.all())))
api.put('/settings/:key', asyncRoute(async (req, res) => {
  const body = parse(z.object({ value: z.unknown() }), req.body)
  res.json({ key: req.params.key, value: await settingsService.set(req.params.key, body.value) })
}))

api.use(errorHandler)

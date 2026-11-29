import { Router } from 'express'
import multer from 'multer'
import { z } from 'zod'
import { prisma } from '../db.js'
import { ApiError, asyncRoute, parse } from '../http.js'
import { errorMessage, jsonArray } from '../utils.js'
import { settingsService } from '../services/SettingsService.js'
import { nvidia, NvidiaError } from '../services/NvidiaAIService.js'
import { productService } from '../services/ProductService.js'
import { publicationService } from '../services/PublicationService.js'
import { aiAgent } from '../services/AiAgentService.js'
import { captionService } from '../services/CaptionService.js'

export const aiApi = Router()
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 20 * 1024 * 1024 } })

const productSchema = z.object({
  name: z.string().min(1),
  identifier: z.string().min(1),
  description: z.string().optional().nullable(),
  category: z.string().optional().nullable(),
  price: z.number().nullable().optional(),
  currency: z.string().optional(),
  availability: z.string().optional(),
  features: z.array(z.string()).optional(),
  specifications: z.array(z.string()).optional(),
  variants: z.array(z.string()).optional(),
  warranty: z.string().optional().nullable(),
  commercialTerms: z.string().optional().nullable(),
  delivery: z.string().optional().nullable(),
  payment: z.string().optional().nullable(),
  additional: z.string().optional().nullable(),
  keywords: z.array(z.string()).optional(),
  active: z.boolean().optional(),
})

// Estado y configuración
aiApi.get('/status', asyncRoute(async (_req, res) => {
  const cfg = await nvidia.getConfig()
  const enabled = await settingsService.get('ai.enabled', true)
  res.json({ ...cfg, enabled, stats: await aiAgent.stats() })
}))
aiApi.post('/nvidia/test', asyncRoute(async (_req, res) => {
  try { res.json(await nvidia.testConnection()) }
  catch (err) {
    const status = err instanceof NvidiaError ? err.status : 500
    res.status(status).json({ error: errorMessage(err) })
  }
}))
aiApi.put('/nvidia/config', asyncRoute(async (req, res) => {
  const body = parse(z.object({
    endpoint: z.string().url().optional(),
    model: z.string().min(1).optional(),
    visionModel: z.string().min(1).optional(),
    temperature: z.number().min(0).max(1).optional(),
    maxTokens: z.number().int().min(16).max(4096).optional(),
    timeoutMs: z.number().int().min(1000).max(120000).optional(),
  }), req.body)
  for (const [key, value] of Object.entries(body)) await settingsService.set(`ai.nvidia.${key}`, value)
  res.json(await nvidia.getConfig())
}))
aiApi.put('/settings', asyncRoute(async (req, res) => {
  const body = parse(z.object({
    enabled: z.boolean().optional(),
    useAiClassifier: z.boolean().optional(),
    serviceWindowMinutes: z.number().int().min(60).optional(),
    groupContextMinutes: z.number().int().min(10).optional(),
    dmContextMinutes: z.number().int().min(10).optional(),
    maxMessageAgeMinutes: z.number().int().min(5).optional(),
    maxRepliesPerUserPerHour: z.number().int().min(1).optional(),
    maxRepliesPerGroupPerHour: z.number().int().min(1).optional(),
    memoryTtlHours: z.number().int().min(1).optional(),
    captionUseVision: z.boolean().optional(),
  }), req.body)
  for (const [key, value] of Object.entries(body)) await settingsService.set(`ai.${key}`, value)
  res.json({ ok: true })
}))
aiApi.get('/stats', asyncRoute(async (_req, res) => res.json(await aiAgent.stats())))

aiApi.post('/captions/generate', asyncRoute(async (req, res) => {
  const body = parse(z.object({
    mediaId: z.string().optional(),
    productId: z.string().optional(),
    campaignName: z.string().optional(),
    tone: z.string().max(120).optional(),
    extra: z.string().max(300).optional(),
  }), req.body)
  if (!body.mediaId && !body.productId) throw new ApiError(400, 'Selecciona una fotografía o un producto')
  try { res.json(await captionService.generate(body)) }
  catch (err) {
    const code = err instanceof NvidiaError && err.status >= 400 && err.status < 600 ? err.status : 502
    res.status(code).json({ error: errorMessage(err) })
  }
}))

// Productos y conocimiento
aiApi.get('/products', asyncRoute(async (req, res) => {
  res.json(await productService.list(typeof req.query.search === 'string' ? req.query.search : undefined))
}))
aiApi.post('/products', asyncRoute(async (req, res) => {
  res.status(201).json(await productService.create(parse(productSchema, req.body)))
}))
aiApi.get('/products/:id', asyncRoute(async (req, res) => {
  const product = await productService.get(req.params.id)
  if (!product) throw new ApiError(404, 'Producto no encontrado')
  res.json(product)
}))
aiApi.patch('/products/:id', asyncRoute(async (req, res) => {
  res.json(await productService.update(req.params.id, parse(productSchema.partial(), req.body)))
}))
aiApi.delete('/products/:id', asyncRoute(async (req, res) => res.json(await productService.remove(req.params.id))))
aiApi.post('/products/:id/faq', asyncRoute(async (req, res) => {
  const body = parse(z.object({ question: z.string().min(1), answer: z.string().min(1) }), req.body)
  res.status(201).json(await productService.addFaq(req.params.id, body.question, body.answer))
}))
aiApi.delete('/products/:id/faq/:faqId', asyncRoute(async (req, res) => res.json(await productService.removeFaq(req.params.id, req.params.faqId))))
aiApi.post('/products/:id/media', asyncRoute(async (req, res) => {
  const body = parse(z.object({ mediaId: z.string().min(1) }), req.body)
  res.status(201).json(await productService.addMedia(req.params.id, body.mediaId))
}))
aiApi.post('/products/:id/media/batch', asyncRoute(async (req, res) => {
  const body = parse(z.object({ mediaIds: z.array(z.string()).min(1) }), req.body)
  res.status(201).json(await productService.linkMediaBatch(req.params.id, body.mediaIds))
}))
aiApi.delete('/products/:id/media/:mediaId', asyncRoute(async (req, res) => res.json(await productService.removeMedia(req.params.id, req.params.mediaId))))
aiApi.post('/products/:id/documents', upload.single('file'), asyncRoute(async (req, res) => {
  if (!req.file) throw new ApiError(400, 'Selecciona un archivo')
  const result = await productService.importDocument(req.params.id, req.file.buffer, req.file.originalname)
  res.status(201).json(result)
}))
aiApi.get('/products/:id/documents', asyncRoute(async (req, res) => {
  res.json(await prisma.productDocument.findMany({ where: { productId: req.params.id } }))
}))
aiApi.delete('/products/:id/documents/:docId', asyncRoute(async (req, res) => res.json(await productService.removeDocument(req.params.id, req.params.docId))))

// Análisis visual (siempre propuesta pendiente de confirmación humana)
aiApi.post('/vision/analyze', upload.single('file'), asyncRoute(async (req, res) => {
  const file = req.file
  const mediaId = typeof req.body.mediaId === 'string' ? req.body.mediaId : undefined
  const productId = typeof req.body.productId === 'string' ? req.body.productId : undefined
  let buffer: Buffer
  let mime: string
  if (file) { buffer = file.buffer; mime = file.mimetype }
  else if (mediaId) {
    const asset = await prisma.mediaAsset.findUnique({ where: { id: mediaId } })
    if (!asset) throw new ApiError(404, 'Recurso multimedia no encontrado')
    const fs = await import('node:fs/promises')
    const { config } = await import('../config.js')
    buffer = await fs.readFile(`${config.mediaDir}/${asset.relPath}`)
    mime = asset.mimeType
  } else throw new ApiError(400, 'Adjunta una imagen o indica mediaId')

  try {
    const result = await nvidia.describeImage(
      buffer, mime,
      'Analiza esta imagen de un producto. Responde SOLO JSON con: nombre_probable, tipo, caracteristicas_visibles (array), marca_visible, modelo_visible, texto_detectado, notas. No deduzcas precio, disponibilidad ni especificaciones técnicas no visibles.'
    )
    const match = result.text.match(/\{[\s\S]*\}/)
    if (!match) throw new Error('El modelo no devolvió JSON')
    const proposal = JSON.parse(match[0])
    const saved = await prisma.aiVisionProposal.create({
      data: { productId: productId ?? null, mediaId: mediaId ?? null, proposal: JSON.stringify(proposal) },
    })
    res.json({ proposal, id: saved.id, model: result.model, latencyMs: result.latencyMs, confirmed: false })
  } catch (err) {
    const status = err instanceof NvidiaError ? err.status : 502
    res.status(status).json({ error: errorMessage(err) })
  }
}))
aiApi.get('/vision/proposals', asyncRoute(async (_req, res) => res.json(await prisma.aiVisionProposal.findMany({ orderBy: { createdAt: 'desc' }, take: 100 }))))
aiApi.post('/vision/proposals/:id/confirm', asyncRoute(async (req, res) => {
  const body = parse(z.object({ productId: z.string().optional(), name: z.string().optional(), description: z.string().optional(), features: z.array(z.string()).optional() }), req.body)
  const proposal = await prisma.aiVisionProposal.findUnique({ where: { id: req.params.id } })
  if (!proposal) throw new ApiError(404, 'Propuesta no encontrada')
  const productId = body.productId ?? proposal.productId
  if (!productId) throw new ApiError(400, 'Indica el producto al que aplicar la propuesta')
  const patch: Record<string, unknown> = {}
  if (body.name) patch.name = body.name
  if (body.description) patch.description = body.description
  if (body.features?.length) patch.features = JSON.stringify(body.features)
  if (Object.keys(patch).length) await prisma.product.update({ where: { id: productId }, data: patch as never })
  await prisma.aiVisionProposal.update({ where: { id: proposal.id }, data: { confirmed: true, productId } })
  res.json({ ok: true })
}))

// Publicaciones, conversaciones, decisiones y reglas
aiApi.get('/publications', asyncRoute(async (_req, res) => res.json(await publicationService.list())))
aiApi.patch('/publications/:id', asyncRoute(async (req, res) => {
  const body = parse(z.object({ agentEnabled: z.boolean() }), req.body)
  res.json(await publicationService.setAgentEnabled(req.params.id, body.agentEnabled))
}))
aiApi.patch('/campaigns/:id/agent', asyncRoute(async (req, res) => {
  const body = parse(z.object({ agentEnabled: z.boolean() }), req.body)
  res.json(await publicationService.setForCampaign(req.params.id, body.agentEnabled))
}))
aiApi.get('/conversations', asyncRoute(async (_req, res) => {
  res.json(await prisma.aiConversation.findMany({
    include: { _count: { select: { messages: true } }, product: { select: { name: true } } },
    orderBy: { updatedAt: 'desc' }, take: 200,
  }))
}))
aiApi.patch('/conversations/:id', asyncRoute(async (req, res) => {
  const body = parse(z.object({ mode: z.enum(['ai', 'human']).optional(), agentEnabled: z.boolean().optional() }), req.body)
  res.json(await prisma.aiConversation.update({ where: { id: req.params.id }, data: body }))
}))
aiApi.get('/conversations/:id/messages', asyncRoute(async (req, res) => {
  res.json(await prisma.aiMessage.findMany({ where: { conversationId: req.params.id }, orderBy: { createdAt: 'asc' }, take: 100 }))
}))
aiApi.get('/decisions', asyncRoute(async (_req, res) => res.json(await prisma.aiDecision.findMany({ orderBy: { createdAt: 'desc' }, take: 300 }))))
aiApi.get('/rules', asyncRoute(async (_req, res) => res.json(await prisma.aiRule.findMany({ orderBy: { priority: 'desc' } }))))
aiApi.patch('/rules/:id', asyncRoute(async (req, res) => {
  const body = parse(z.object({
    enabled: z.boolean().optional(), agentEnabled: z.boolean().optional(),
    requireMention: z.boolean().optional(), requireCommercialRelation: z.boolean().optional(),
    requireStatusReference: z.boolean().optional(), priority: z.number().int().optional(),
  }), req.body)
  res.json(await prisma.aiRule.update({ where: { id: req.params.id }, data: body }))
}))
aiApi.get('/handoffs', asyncRoute(async (_req, res) => res.json(await prisma.aiHandoff.findMany({ orderBy: { createdAt: 'desc' }, take: 200 }))))
aiApi.post('/handoffs/:id/resolve', asyncRoute(async (req, res) => {
  const handoff = await prisma.aiHandoff.findUnique({ where: { id: req.params.id } })
  if (!handoff) throw new ApiError(404, 'Derivación no encontrada')
  await prisma.aiHandoff.update({ where: { id: req.params.id }, data: { resolved: true, resolvedAt: new Date() } })
  await prisma.aiConversation.update({ where: { id: handoff.conversationId }, data: { mode: 'ai' } })
  res.json({ ok: true })
}))
aiApi.get('/usage', asyncRoute(async (_req, res) => res.json(await prisma.aiUsageLog.findMany({ orderBy: { at: 'desc' }, take: 200 }))))
aiApi.get('/messages', asyncRoute(async (_req, res) => res.json(await prisma.aiMessage.findMany({ orderBy: { createdAt: 'desc' }, take: 300 }))))

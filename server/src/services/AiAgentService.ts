import { prisma } from '../db.js'
import { bus } from '../events.js'
import { child } from '../logger.js'
import { errorMessage } from '../utils.js'
import type { IncomingMessage } from '../providers/WhatsAppProvider.js'
import { sessionService } from './WhatsAppSessionService.js'
import { publicationService } from './PublicationService.js'
import { productService } from './ProductService.js'
import { settingsService } from './SettingsService.js'
import { nvidia } from './NvidiaAIService.js'

const log = child('AiAgent')
const COMMERCIAL = /(precio|precios|cuesta|cuestan|cuanto|cuánto|valor|disponible|disponibilidad|caracteristicas|características|especificaciones|comprar|pedido|orden|garantia|garantía|envio|envío|entrega|pago|modelo|marca|incluye|informacion|información|info|detalles|diferencia|stock|hay|tienes|oferta|promocion|promoción|promo|descuento)/i
const QUESTION = /[?¿]|(qué|que|cómo|como|cuando|cuándo|dónde|donde|puedes|puedo|tienes|tiene|hay)/i
const HANDOFF = /(hablar con (una )?(persona|alguien|un humano)|persona real|vendedor|agente humano|\bhumano\b|reclamo|queja|devoluci[oó]n)/i

export interface AgentDecision {
  respond: boolean
  reason: string
  publicationId?: string
  productId?: string
  conversationId?: string
  source?: string
}

interface Candidate {
  publicationId: string
  productId: string | null
  source: string
}

export class AiAgentService {
  private cachedSelfJid = ''
  private incomingCount = 0

  private selfJid(): string | undefined {
    return this.cachedSelfJid || sessionService.getStatus().jid
  }

  /** WhatsApp menciona al numero base, sin el sufijo de dispositivo (:28). */
  private isSelfMention(mentions: string[]) {
    const self = (this.selfJid() ?? '').replace(/:\d+@/, '@')
    if (!self) return false
    return mentions.some(j => j.replace(/:\d+@/, '@') === self)
  }

  private async setting<T>(key: string, fallback: T): Promise<T> {
    return settingsService.get<T>(`ai.${key}`, fallback)
  }

  async handle(msg: IncomingMessage): Promise<AgentDecision> {
    const ignore = async (reason: string, detail?: string): Promise<AgentDecision> => {
      log.debug({ jid: msg.jid, reason }, 'mensaje ignorado por el agente')
      await this.recordIgnored(msg, reason, detail)
      bus.emitApp('ai.decision', { waMessageId: msg.messageId, jid: msg.jid, reason, respond: false })
      return { respond: false, reason }
    }

    try {
      this.incomingCount++
      this.cachedSelfJid = await this.setting<string>('selfJid', '')
      if (msg.fromMe) return await ignore('self_message')
      if (msg.jid.endsWith('@newsletter')) return await ignore('newsletter_ignored')
      const alreadyHandled = await prisma.aiMessage.findUnique({ where: { waMessageId: msg.messageId } })
      const alreadyDecided = await prisma.aiDecision.findUnique({ where: { waMessageId: msg.messageId } })
      if (alreadyHandled || alreadyDecided) return await ignore('duplicate_message')
      if (msg.isStatus) return await ignore('status_not_query')
      if (!(await this.setting('enabled', true))) return await ignore('agent_disabled')

      const maxAge = await this.setting('maxMessageAgeMinutes', 180)
      if (Date.now() - msg.timestamp > maxAge * 60_000) return await ignore('old_message')

      let conversation = await prisma.aiConversation.findUnique({ where: { jid: msg.jid } })
      const expired = !conversation || (conversation.expiresAt && conversation.expiresAt < new Date())
      if (expired) {
        const expiresAt = new Date(Date.now() + await this.setting('memoryTtlHours', 24) * 3_600_000)
        // upsert evita el error P2002 cuando llegan dos mensajes del mismo chat a la vez.
        conversation = await prisma.aiConversation.upsert({
          where: { jid: msg.jid },
          update: { expiresAt },
          create: { jid: msg.jid, kind: msg.isGroup ? 'group' : 'dm', expiresAt },
        })
      }
      if (!conversation) return await ignore('conversation_error')
      if (conversation.mode === 'human' || !conversation.agentEnabled) return await ignore('human_mode')

      if (await this.exceededLimits(msg)) return await ignore('rate_limit')

      const rule = await this.ruleFor(msg)
      if (!rule || !rule.enabled || !rule.agentEnabled) return await ignore('rule_disabled')
      if (msg.isGroup && rule.requireMention && !this.isSelfMention(msg.mentions)) return await ignore('no_mention')

      if (this.isHandoffRequest(msg.text)) {
        await prisma.aiConversation.update({ where: { id: conversation.id }, data: { mode: 'human' } })
        await prisma.aiHandoff.create({ data: { conversationId: conversation.id, jid: msg.jid, reason: msg.text.slice(0, 240) } })
        await this.saveMessage(msg, conversation.id, 'user', null, null, 'handoff_requested')
        bus.emitApp('ai.handoff', { jid: msg.jid, conversationId: conversation.id })
        return { respond: false, reason: 'handoff_requested', conversationId: conversation.id }
      }

      const candidate = await this.attribute(msg, rule, conversation)
      if (!candidate) return await ignore('no_commercial_context')

      let productId = candidate.productId ?? conversation.productId ?? null
      if (!productId) {
        const named = await productService.findMentioned(msg.text)
        productId = named[0]?.id ?? null
      }
      if (!productId) return await ignore('no_product')
      const product = await prisma.product.findUnique({ where: { id: productId } })
      if (!product || !product.active) return await ignore('product_inactive')

      if (await this.setting('useAiClassifier', true) && !(await this.aiClassify(msg.text))) {
        return await ignore('ai_not_commercial')
      }

      const context = await productService.buildContext(productId, msg.text)
      if (!context) return await ignore('no_knowledge')

      const recent = await prisma.aiMessage.findMany({
        where: { conversationId: conversation.id, role: { in: ['user', 'assistant'] } },
        orderBy: { createdAt: 'desc' },
        take: 8,
      })
      const history = recent.reverse().map(m => ({ role: m.role, content: m.text }))

      const system = [
        'Eres un vendedor humano, amable, profesional y conciso de una tienda local.',
        'Responde SOLO con la información registrada en el CONTEXTO COMERCIAL.',
        'Nunca inventes precios, existencias, garantías, características ni condiciones.',
        'Si el precio o la disponibilidad no están en el contexto, di que prefieres confirmarlo con un vendedor.',
        'No menciones APIs, modelos de IA, contextos ni detalles técnicos.',
        'Si el cliente pide hablar con una persona, indícale que lo derivas con gusto.',
        'Responde en el mismo idioma del cliente y en máximo 4 frases.',
      ].join(' ')
      const contextBlock = `CONTEXTO COMERCIAL (fuente de verdad):\n${JSON.stringify(context, null, 2)}`
      const messages = [
        { role: 'system' as const, content: system },
        { role: 'system' as const, content: contextBlock },
        ...history.map(h => ({ role: h.role === 'assistant' ? 'assistant' as const : 'user' as const, content: h.content })),
        { role: 'user' as const, content: msg.text || msg.caption || '' },
      ]

      const answer = await nvidia.chat(messages, { operation: 'answer', maxTokens: 900 })
      const validation = this.validateAnswer(answer.text, context)
      let finalText = answer.text
      if (!validation.ok) {
        finalText = 'Prefiero confirmarte ese dato con un vendedor para darte la información exacta. Enseguida te atienden.'
        await prisma.aiConversation.update({ where: { id: conversation.id }, data: { mode: 'human' } })
        await prisma.aiHandoff.create({ data: { conversationId: conversation.id, jid: msg.jid, reason: validation.reason } })
        bus.emitApp('ai.handoff', { jid: msg.jid, conversationId: conversation.id, reason: validation.reason })
      }

      // En grupos la respuesta va al privado de quien preguntó, nunca al grupo.
      const replyTarget = msg.isGroup
        ? (msg.participantPn ?? msg.participant ?? msg.jid).replace(/:\d+@/, '@')
        : msg.jid
      const sent = await sessionService.provider.sendText(replyTarget, finalText)
      if (!sent.ok || !sent.messageId) {
        log.error({ error: sent.error, jid: msg.jid }, 'no se pudo enviar la respuesta comercial')
        return await ignore('send_failed', sent.error)
      }

      await this.saveMessage(msg, conversation.id, 'user', productId, candidate.publicationId, candidate.source)
      await prisma.aiMessage.create({
        data: {
          conversationId: conversation.id,
          waMessageId: sent.messageId,
          role: 'assistant',
          text: finalText,
          productId,
          publicationId: candidate.publicationId,
        },
      })
      await prisma.aiConversation.update({
        where: { id: conversation.id },
        data: {
          productId,
          publicationId: candidate.publicationId,
          messageCount: { increment: 2 },
          updatedAt: new Date(),
        },
      })
      log.info({ jid: replyTarget, productId, messageId: sent.messageId, model: answer.model, latencyMs: answer.latencyMs }, 'respuesta comercial enviada')
      bus.emitApp('ai.reply', { jid: msg.jid, messageId: sent.messageId, productId, model: answer.model, latencyMs: answer.latencyMs })
      return {
        respond: true,
        reason: 'answered',
        publicationId: candidate.publicationId,
        productId,
        conversationId: conversation.id,
        source: candidate.source,
      }
    } catch (err) {
      const message = errorMessage(err)
      log.error({ err, jid: msg.jid }, 'fallo del agente comercial')
      bus.emitApp('ai.decision', { waMessageId: msg.messageId, jid: msg.jid, reason: 'error', respond: false, error: message })
      return { respond: false, reason: 'error' }
    }
  }

  private async ruleFor(msg: IncomingMessage) {
    const kind = msg.isGroup ? 'group' : 'dm'
    return prisma.aiRule.findFirst({
      where: { kind, enabled: true },
      orderBy: { priority: 'desc' },
    })
  }

  private isHandoffRequest(text: string) {
    return HANDOFF.test(text)
  }

  private hasQuestion(text: string) {
    return QUESTION.test(text)
  }

  private hasCommercialIntent(text: string, productNames: string[] = []) {
    const normalize = (value: string) => value.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    const normalizedText = normalize(text)
    const mentionsProduct = productNames.some(n => n && normalizedText.includes(normalize(n)))
    return COMMERCIAL.test(text) || (this.hasQuestion(text) && mentionsProduct)
  }

  private async exceededLimits(msg: IncomingMessage) {
    const since = new Date(Date.now() - 3_600_000)
    const count = await prisma.aiMessage.count({
      where: { role: 'assistant', text: { not: '' }, conversation: { jid: msg.jid }, createdAt: { gte: since } },
    })
    const limit = msg.isGroup
      ? await this.setting('maxRepliesPerGroupPerHour', 6)
      : await this.setting('maxRepliesPerUserPerHour', 4)
    return count >= limit
  }

  private async attribute(msg: IncomingMessage, rule: { requireMention: boolean; requireStatusReference: boolean }, conversation: { productId: string | null; publicationId: string | null } | null): Promise<Candidate | null> {
    if (msg.quotedMessageId) {
      const pub = await publicationService.findByWaMessageId(msg.quotedMessageId)
      if (pub && (!msg.isGroup || pub.groupJid === msg.jid)) {
        return { publicationId: pub.id, productId: pub.productId, source: 'reply_to_publication' }
      }
      if (rule.requireStatusReference) return null
    }

    if (msg.isGroup) {
      if (rule.requireMention && !this.isSelfMention(msg.mentions)) return null
      const named = await productService.findMentioned(msg.text)
      if (!this.hasCommercialIntent(msg.text, named.map(n => n.name))) return null
      const pubs = await publicationService.activeForGroup(msg.jid, await this.setting('groupContextMinutes', 180))
      if (!pubs.length) return null
      if (named.length) {
        const matched = pubs.find(p => p.productId && named.some(n => n.id === p.productId))
        return matched
          ? { publicationId: matched.id, productId: matched.productId, source: 'group_mention_product' }
          : null
      }
      // Sin nombre de producto: solo se admite si hay una única publicación
      // reciente y la pregunta es genérica sobre esa publicación.
      if (pubs.length === 1 && pubs[0].productId) return { publicationId: pubs[0].id, productId: pubs[0].productId, source: 'group_mention_single_publication' }
      return null
    }

    const named = await productService.findMentioned(msg.text)
    if (named.length) {
      const pubs = await publicationService.forProduct(named[0].id, await this.setting('dmContextMinutes', 4320))
      // Mencionar un producto con publicación activa basta para responder,
      // aunque el mensaje no lleve signo de pregunta.
      if (pubs.length) return { publicationId: pubs[0].id, productId: named[0].id, source: 'dm_named_active_product' }
    }
    if (!this.hasCommercialIntent(msg.text, named.map(n => n.name))) return null
    if (conversation?.productId && conversation.publicationId) {
      const stillActive = await prisma.publication.findUnique({ where: { id: conversation.publicationId } })
      if (stillActive && stillActive.agentEnabled && (!stillActive.serviceWindowUntil || stillActive.serviceWindowUntil > new Date())) {
        return { publicationId: conversation.publicationId, productId: conversation.productId, source: 'conversation_memory' }
      }
    }
    // DM sin nombre de producto: solo si hay UNA publicación comercial reciente.
    const recent = await publicationService.recentActive(await this.setting('dmRecentMinutes', 30))
    if (recent.length === 1 && recent[0].productId) {
      return { publicationId: recent[0].id, productId: recent[0].productId, source: 'dm_single_recent_publication' }
    }
    return null
  }

  /** Clasificador IA complementario; si falla la API, el filtro determinista manda. */
  private async aiClassify(text: string): Promise<boolean> {
    try {
      const result = await nvidia.chat([
        {
          role: 'system',
          content: 'Clasifica si el mensaje es una consulta comercial sobre un producto o promocion. Responde SOLO JSON: {"comercial":true|false,"confianza":0-1}.',
        },
        { role: 'user', content: text },
      ], { operation: 'classify', maxTokens: 600, temperature: 0 })
      const match = result.text.match(/\{[\s\S]*\}/)
      if (!match) return true
      const parsed = JSON.parse(match[0])
      if (parsed.comercial === false && Number(parsed.confianza) >= 0.8) return false
      return true
    } catch (err) {
      log.warn({ err: errorMessage(err) }, 'clasificador IA no disponible; se aplica solo filtro determinista')
      return true
    }
  }

  private validateAnswer(text: string, context: Record<string, unknown>) {
    const numbers: string[] = text.match(/\d+(?:[.,]\d+)?/g) ?? []
    const ctxNumbers: string[] = JSON.stringify(context).match(/\d+(?:[.,]\d+)?/g) ?? []
    const invented = numbers.find(n => !ctxNumbers.includes(n))
    if (invented) return { ok: false, reason: `cifra no registrada: ${invented}` }
    if (context.price === null || context.price === undefined) {
      const prices = text.match(/\d+(?:[.,]\d+)?\s*(USD|CUP|EUR|\$)/gi)
      if (prices?.length) return { ok: false, reason: 'precio no registrado en la base de conocimiento' }
    }
    return { ok: true, reason: '' }
  }

  private async saveMessage(msg: IncomingMessage, conversationId: string, role: string, productId: string | null, publicationId: string | null, decision?: string) {
    await prisma.aiMessage.create({
      data: {
        conversationId,
        waMessageId: msg.messageId,
        role,
        text: msg.text || msg.caption || '',
        productId,
        publicationId,
        decision: decision ?? null,
      },
    })
  }

  private async recordIgnored(msg: IncomingMessage, reason: string, detail?: string) {
    try {
      await prisma.aiDecision.upsert({
        where: { waMessageId: msg.messageId },
        update: { reason, detail: detail?.slice(0, 400) ?? null },
        create: {
          waMessageId: msg.messageId,
          jid: msg.jid,
          reason,
          detail: detail?.slice(0, 400) ?? null,
        },
      })
    } catch (err) {
      log.warn({ err }, 'no se pudo registrar la decision ignorada')
    }
  }

  async seedRules() {
    const rules = [
      { name: 'DM - respuesta a publicacion', kind: 'dm', requireMention: false, requireCommercialRelation: true, requireStatusReference: false, priority: 100 },
      { name: 'Grupo - requiere mencion y relacion comercial', kind: 'group', requireMention: true, requireCommercialRelation: true, requireStatusReference: false, priority: 100 },
    ]
    for (const rule of rules) {
      const existing = await prisma.aiRule.findFirst({ where: { name: rule.name } })
      if (!existing) await prisma.aiRule.create({ data: rule })
    }
  }

  async stats() {
    const [conversations, aiMode, humanMode, replies, ignored, handoffs, errors, usage] = await Promise.all([
      prisma.aiConversation.count(),
      prisma.aiConversation.count({ where: { mode: 'ai' } }),
      prisma.aiConversation.count({ where: { mode: 'human' } }),
      prisma.aiMessage.count({ where: { role: 'assistant' } }),
      prisma.aiDecision.count(),
      prisma.aiHandoff.count({ where: { resolved: false } }),
      prisma.aiUsageLog.count({ where: { ok: false } }),
      prisma.aiUsageLog.findMany({ orderBy: { at: 'desc' }, take: 20 }),
    ])
    return { conversations, aiMode, humanMode, replies, ignored, handoffs, errors, incoming: this.incomingCount, usage }
  }
}

export const aiAgent = new AiAgentService()

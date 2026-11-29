/** Pruebas del pipeline determinista del agente. No simula WhatsApp ni NVIDIA. */
import { prisma } from '../server/src/db.js'
import { aiAgent } from '../server/src/services/AiAgentService.js'
import { productService } from '../server/src/services/ProductService.js'
import { settingsService } from '../server/src/services/SettingsService.js'
import { sessionService } from '../server/src/services/WhatsAppSessionService.js'
import type { IncomingMessage } from '../server/src/providers/WhatsAppProvider.js'

const results: string[] = []
let ok = true
function check(name: string, condition: boolean, detail = '') {
  results.push(`${condition ? 'PASS' : 'FAIL'}  ${name}${detail ? ' :: ' + detail : ''}`)
  if (!condition) ok = false
}

const selfJid = '5358126024:28@s.whatsapp.net'
const msg = (over: Partial<IncomingMessage>): IncomingMessage => ({
  messageId: `test-${Date.now()}-${Math.random().toString(16).slice(2)}`,
  jid: '12345678901@s.whatsapp.net',
  fromMe: false,
  text: '',
  mentions: [],
  timestamp: Date.now(),
  isGroup: false,
  isStatus: false,
  ...over,
})

async function main() {
  await settingsService.set('ai.enabled', true)
  await settingsService.set('ai.useAiClassifier', false)
  await settingsService.set('ai.maxMessageAgeMinutes', 180)
  await settingsService.set('ai.selfJid', selfJid)
  // Evita enviar mensajes reales durante la prueba; NVIDIA sí se llama de verdad.
  const realSend = sessionService.provider.sendText.bind(sessionService.provider)
  const realEnsure = sessionService.ensureConnected.bind(sessionService)
  // El proceso de prueba no debe abrir un segundo socket con la misma sesión.
  sessionService.ensureConnected = async () => undefined
  const sentTargets: string[] = []
  sessionService.provider.sendText = async (jid: string) => {
    sentTargets.push(jid)
    return { ok: false, error: 'test: envio bloqueado' }
  }

  await prisma.aiDecision.deleteMany({ where: { jid: { contains: 'test-ai' } } })
  await prisma.aiMessage.deleteMany({ where: { conversation: { jid: { contains: 'test-ai' } } } })
  await prisma.aiConversation.deleteMany({ where: { jid: { contains: 'test-ai' } } })

  const identifier = `TEST-IA-${Date.now()}`
  const product = await productService.create({
    name: 'Bateria de litio 100Ah', identifier,
    description: 'Bateria de litio 12.8V para almacenamiento solar.',
    price: 150, currency: 'USD', availability: 'available',
    features: ['100Ah', '12.8V', 'LFP'],
    keywords: ['bateria', '100ah', 'litio'],
  })
  check('producto creado en base de conocimiento', !!product?.id)

  const found = await productService.list('bateria')
  check('busqueda FTS5/LIKE encuentra el producto', found.some(p => p.id === product?.id), `${found.length} resultado(s)`)

  const pub = await prisma.publication.create({
    data: {
      waMessageId: `pub-${Date.now()}`,
      productId: product!.id,
      kind: 'group_media',
      groupJid: '120363315135953326@g.us',
      caption: 'Disponible bateria de litio 100Ah',
      serviceWindowUntil: new Date(Date.now() + 3_600_000),
    },
  })

  const personal = msg({ jid: 'test-ai-personal@s.whatsapp.net', text: 'Hola, ¿cómo estás?' })
  const r1 = await aiAgent.handle(personal)
  check('DM personal ignorado', !r1.respond && r1.reason === 'no_commercial_context', r1.reason)

  const self = msg({ jid: 'test-ai-self@s.whatsapp.net', text: '¿Cuánto cuesta?', fromMe: true })
  const r2 = await aiAgent.handle(self)
  check('mensaje propio ignorado', !r2.respond && r2.reason === 'self_message', r2.reason)

  const noMention = msg({
    jid: 'test-ai-group-no-mention', text: `@${selfJid} ¿cuánto cuesta?`, isGroup: true,
  })
  const r3 = await aiAgent.handle({ ...noMention, mentions: [] })
  check('grupo sin mencion ignorado', !r3.respond && r3.reason === 'no_mention', r3.reason)

  const unrelatedMention = msg({
    jid: 'test-ai-group-unrelated', text: `@${selfJid} buenos días, ¿cómo estás?`, isGroup: true,
    mentions: [selfJid],
  })
  const r4 = await aiAgent.handle(unrelatedMention)
  check('mencion ajena a publicacion ignorada', !r4.respond && r4.reason === 'no_commercial_context', r4.reason)

  const handoff = msg({ jid: 'test-ai-handoff@s.whatsapp.net', text: 'Quiero hablar con una persona' })
  const r5 = await aiAgent.handle(handoff)
  const conv = await prisma.aiConversation.findUnique({ where: { jid: handoff.jid } })
  check('derivacion a humano activa modo humano', !r5.respond && r5.reason === 'handoff_requested' && conv?.mode === 'human', r5.reason)

  const quoted = msg({
    jid: 'test-ai-quoted@s.whatsapp.net', text: '¿Cuánto cuesta?',
    quotedMessageId: pub.waMessageId!,
  })
  const r6 = await aiAgent.handle(quoted)
  check('respuesta a publicacion pasa el filtro y usa NVIDIA real', !r6.respond && r6.reason === 'send_failed', r6.reason)
  check('respuesta de estado va al DM', sentTargets[sentTargets.length - 1] === quoted.jid, sentTargets[sentTargets.length - 1] ?? 'sin destino')

  const dmNamed = msg({
    jid: 'test-ai-dm-named@s.whatsapp.net', text: '¿cuánto cuesta el edredón?',
  })
  const rDm = await aiAgent.handle(dmNamed)
  check('DM con producto pasa filtro y responde', !rDm.respond && rDm.reason === 'send_failed', rDm.reason)
  check('respuesta DM va al privado', sentTargets[sentTargets.length - 1] === dmNamed.jid, sentTargets[sentTargets.length - 1] ?? 'sin destino')

  const groupAsk = msg({
    jid: '120363315135953326@g.us', text: '@' + selfJid + ' ¿cuánto cuesta la batería de litio 100Ah?',
    isGroup: true, mentions: ['5358126024@s.whatsapp.net'],
    participant: '207477253660800@lid', participantPn: '5351111111@s.whatsapp.net',
  })
  const rGroup = await aiAgent.handle(groupAsk)
  check('grupo con mencion + producto pasa filtro', !rGroup.respond && rGroup.reason === 'send_failed', rGroup.reason)
  check('respuesta de grupo va al PRIVADO del autor', sentTargets[sentTargets.length - 1] === '5351111111@s.whatsapp.net', sentTargets[sentTargets.length - 1] ?? 'sin destino')

  const keywordOnly = msg({
    jid: 'test-ai-keyword@s.whatsapp.net', text: 'bateria 100ah precio',
  })
  const rk = await aiAgent.handle(keywordOnly)
  check('palabra clave comercial sin signo de pregunta responde', !rk.respond && rk.reason === 'send_failed', rk.reason)

  const duplicate = msg({
    jid: 'test-ai-duplicate@s.whatsapp.net', text: 'Hola', messageId: 'dup-fijo',
  })
  await aiAgent.handle(duplicate)
  const r7 = await aiAgent.handle(duplicate)
  check('mensaje duplicado ignorado', !r7.respond && r7.reason === 'duplicate_message', r7.reason)

  const usage = await prisma.aiUsageLog.findMany({ where: { operation: 'answer' }, orderBy: { at: 'desc' }, take: 1 })
  check('respuesta real de NVIDIA registrada (sin simulacion)', usage.length > 0 && usage[0].ok, `${usage[0]?.model ?? 'sin modelo'} · ${usage[0]?.latencyMs ?? 0} ms`)

  sessionService.provider.sendText = realSend
  sessionService.ensureConnected = realEnsure
  // Limpieza
  await prisma.aiDecision.deleteMany({ where: { jid: { contains: 'test-ai' } } })
  await prisma.aiMessage.deleteMany({ where: { conversation: { jid: { contains: 'test-ai' } } } })
  await prisma.aiConversation.deleteMany({ where: { jid: { contains: 'test-ai' } } })
  await prisma.publication.delete({ where: { id: pub.id } })
  await productService.remove(product!.id)
}

void main().catch(err => { ok = false; results.push('FAIL  ERROR :: ' + String(err)) }).finally(async () => {
  await prisma.$disconnect()
  for (const r of results) console.log(r)
  console.log(ok ? '\nAI FILTER TEST OK' : '\nAI FILTER TEST FALLIDO')
  process.exit(ok ? 0 : 1)
})

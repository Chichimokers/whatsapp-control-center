/** Prueba integral de la API local. No usa WhatsApp; crea y limpia datos de prueba. */
import sharp from 'sharp'
import { PrismaClient } from '@prisma/client'

const BASE = `http://127.0.0.1:${process.env.WACC_PORT ?? 3000}/api`
const prisma = new PrismaClient()
const results = []
let ok = true

async function call(method, path, body, form) {
  const options = { method, headers: {} }
  if (form) options.body = form
  else if (body !== undefined) {
    options.headers['Content-Type'] = 'application/json'
    options.body = JSON.stringify(body)
  }
  const res = await fetch(BASE + path, options)
  const text = await res.text()
  let data
  try { data = text ? JSON.parse(text) : null } catch { data = text }
  if (!res.ok) throw new Error(`${method} ${path} -> ${res.status}: ${text}`)
  return data
}

function check(name, condition, detail = '') {
  results.push({ name, ok: !!condition, detail })
  if (!condition) ok = false
}

try {
  const health = await call('GET', '/health')
  check('health', health.ok === true)

  const lists = await call('GET', '/groups/lists')
  check('listas por defecto en SQLite', lists.length >= 5, lists.map(l => l.name).join(', '))

  const png = await sharp({ create: { width: 640, height: 640, channels: 3, background: '#128C7E' } }).png().toBuffer()
  const form = new FormData()
  form.append('files', new Blob([png], { type: 'image/png' }), 'promocion-prueba.png')
  const uploaded = await call('POST', '/media', undefined, form)
  const assetId = uploaded.assets[0].id
  check('importación real de imagen', uploaded.imported === 1 && !!assetId)

  const again = await call('POST', '/media', undefined, (() => {
    const f = new FormData()
    f.append('files', new Blob([png], { type: 'image/png' }), 'promocion-prueba.png')
    return f
  })())
  check('deduplicación por SHA-256', again.duplicates === 1 && again.assets[0].id === assetId)

  await call('PATCH', `/media/${assetId}`, { caption: 'Caption de prueba', tags: ['prueba', 'promo'] })
  const media = await call('GET', '/media?search=promocion-prueba')
  check('edición de caption y etiquetas', media[0].caption === 'Caption de prueba' && media[0].tags.includes('promo'))

  const groupJid = '0000000000-000000@g.us'
  await prisma.group.upsert({
    where: { jid: groupJid },
    update: {},
    create: { jid: groupJid, subject: 'GRUPO DE PRUEBA (temporal)', participants: 1 },
  })

  const post = await call('POST', '/posts', {
    kind: 'group_media', mediaIds: [assetId], groupJids: [groupJid],
    caption: 'Caption de prueba', mode: 'scheduled',
    scheduledAt: new Date(Date.now() + 3600_000).toISOString(),
    frequency: 'daily', daysOfWeek: [1, 3, 5], timesOfDay: ['09:00'], recoveryPolicy: 'skip',
  })
  check('publicación programada persistida', !!post.post.id && post.recipients === 1)

  const scheduled = await call('GET', '/scheduler/posts')
  check('aparece en el calendario', scheduled.some(p => p.id === post.post.id))

  const dashboard = await call('GET', '/dashboard')
  check('dashboard refleja el estado', dashboard.pendingPosts >= 1 && dashboard.groups >= 1)

  const detail = await call('GET', `/posts/${post.post.id}`)
  check('destinatario creado con estado pendiente', detail.recipients?.[0]?.status === 'pending')

  await call('POST', `/posts/${post.post.id}/cancel`)
  const cancelled = await call('GET', `/posts/${post.post.id}`)
  check('cancelación de tarea', cancelled.status === 'cancelled')

  const session = await call('GET', '/session/status')
  check('estado de sesión honesto (conectado implica JID real)', session.state !== 'connected' || !!session.jid, `state=${session.state}, jid=${session.jid ?? '-'}`)

  const queue = await call('GET', '/queue/stats')
  check('cola persistente consultable', typeof queue.queued === 'number')

  const history = await call('GET', '/history')
  check('historial consultable', Array.isArray(history))

  // Idempotencia del programador: dos ticks no deben duplicar el trabajo.
  const past = await call('POST', '/posts', {
    kind: 'group_media', mediaIds: [assetId], groupJids: [groupJid],
    caption: 'Prueba idempotencia', mode: 'scheduled',
    scheduledAt: new Date(Date.now() - 60_000).toISOString(), frequency: 'once', recoveryPolicy: 'skip',
  })
  await call('POST', '/scheduler/tick')
  await call('POST', '/scheduler/tick')
  const jobs = await prisma.job.findMany({ where: { postId: past.post.id } })
  check('idempotencia del programador (1 trabajo tras 2 ticks)', jobs.length === 1, `${jobs.length} trabajo(s)`)
  await call('DELETE', `/posts/${past.post.id}`)
  await prisma.job.deleteMany({ where: { postId: past.post.id } })

  const caps = await call('POST', '/media/captions', { text: 'Disponible nueva promoción. Escríbeme para más información.' })
  check('caption reutilizable guardada', !!caps.id)
  await call('DELETE', `/media/captions/${caps.id}`)

  // Limpieza de datos de prueba
  await call('DELETE', `/posts/${post.post.id}`)
  await call('DELETE', `/media/${assetId}`)
  await prisma.group.delete({ where: { jid: groupJid } })
  check('limpieza de datos de prueba', true)
} catch (err) {
  ok = false
  results.push({ name: 'ERROR', ok: false, detail: String(err) })
} finally {
  await prisma.$disconnect()
}

for (const r of results) console.log(`${r.ok ? 'PASS' : 'FAIL'}  ${r.name}${r.detail ? ' :: ' + r.detail : ''}`)
console.log(ok ? '\nSMOKE TEST OK' : '\nSMOKE TEST FALLIDO')
process.exit(ok ? 0 : 1)

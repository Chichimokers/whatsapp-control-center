/** Prueba real del reintento: un destinatario fallido debe enviarse y obtener messageId. */
import { prisma } from '../server/src/db.js'

const BASE = `http://127.0.0.1:${process.env.WACC_PORT ?? 3000}/api`
const out: string[] = []
let ok = true
const check = (name: string, cond: boolean, detail = '') => {
  out.push(`${cond ? 'PASS' : 'FAIL'}  ${name}${detail ? ' :: ' + detail : ''}`)
  if (!cond) ok = false
}
const delay = (ms: number) => new Promise(r => setTimeout(r, ms))
async function call(method: string, path: string, body?: unknown) {
  const res = await fetch(BASE + path, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  })
  const data = await res.json().catch(() => null)
  if (!res.ok) throw new Error(`${res.status} ${JSON.stringify(data)}`)
  return data
}

async function main() {
  const session = await call('GET', '/session/status')
  check('WhatsApp conectado', session.state === 'connected', session.state)
  if (session.state !== 'connected') return

  const created = await call('POST', '/posts', {
    kind: 'group_media',
    mediaIds: ['cmwv0l4da000svi6wqk3ikbnh'],
    groupJids: ['120363315135953326@g.us'],
    caption: 'PRUEBA REINTENTO FALLIDOS',
    mode: 'scheduled',
    scheduledAt: new Date(Date.now() + 3600000).toISOString(),
    frequency: 'once',
  })
  const id = created.post.id
  await prisma.postRecipient.updateMany({ where: { postId: id }, data: { status: 'failed', error: 'fallo simulado de prueba' } })
  await prisma.post.update({ where: { id }, data: { status: 'failed', lastError: 'fallo simulado de prueba' } })

  const retried = await call('POST', `/posts/${id}/retry`)
  check('reintento encolado', retried.queued === 1, JSON.stringify(retried))

  let rec: any = null
  for (let i = 0; i < 40; i++) {
    const post = await call('GET', `/posts/${id}`)
    rec = post.recipients?.[0]
    if (rec?.status === 'sent' || rec?.status === 'failed') break
    await delay(1500)
  }
  check('destinatario enviado tras reintento', rec?.status === 'sent', `${rec?.status} · ${rec?.error ?? ''}`)
  check('messageId real obtenido', !!rec?.messageId, rec?.messageId ?? '-')

  await prisma.job.deleteMany({ where: { postId: id } })
  await prisma.processedSlot.deleteMany({ where: { jobKey: { startsWith: `schedule:${id}:` } } })
  await prisma.post.delete({ where: { id } })
}

void main().catch(err => { ok = false; out.push('FAIL  ERROR :: ' + String(err)) }).finally(async () => {
  await prisma.$disconnect()
  for (const line of out) console.log(line)
  console.log(ok ? '\nRETRY TEST OK' : '\nRETRY TEST FALLIDO')
  process.exit(ok ? 0 : 1)
})

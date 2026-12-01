/** Prueba: envío conjunto de varias fotos y edición de programación en tiempo real. */
import { prisma } from '../server/src/db.js'

const BASE = `http://127.0.0.1:${process.env.WACC_PORT ?? 3000}/api`
const out: string[] = []
let ok = true
const check = (name: string, cond: boolean, detail = '') => {
  out.push(`${cond ? 'PASS' : 'FAIL'}  ${name}${detail ? ' :: ' + detail : ''}`)
  if (!cond) ok = false
}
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

const mediaIds = [
  'cmwv0l4da000svi6wqk3ikbnh',
  'cmwv0l49e000rvi6wyasrgi6n',
  'cmwv0l44n000qvi6wfajjaxkl',
]

async function main() {
  // 1) Un solo estado con tres fotos y captions por foto
  const created = await call('POST', '/status', {
    kind: 'status_image', mediaIds, caption: 'General',
    captions: ['Foto 1', 'Foto 2', 'Foto 3'],
    mode: 'scheduled', scheduledAt: new Date(Date.now() + 3600000).toISOString(), frequency: 'once',
  })
  const id = created.post.id
  const post = await prisma.post.findUnique({ where: { id }, include: { recipients: true } })
  check('una sola publicacion para varias fotos', post?.mediaIds === JSON.stringify(mediaIds), post?.mediaIds ?? '')
  check('tres destinatarios internos', post?.recipients.length === 3, `${post?.recipients.length}`)
  check('captions por foto guardadas', JSON.parse(post?.captions ?? '[]').length === 3, post?.captions ?? '')

  // 2) Edicion de cron en tiempo real
  const cronPost = await call('POST', '/status', {
    kind: 'status_text', caption: 'CRON EDIT TEST', mode: 'scheduled',
    frequency: 'cron', cronExpression: '0 9 * * *',
  })
  const cronId = cronPost.post.id
  await call('PATCH', `/status/${cronId}/schedule`, { cronExpression: '0 15 * * *', frequency: 'cron' })
  const edited = await prisma.post.findUnique({ where: { id: cronId } })
  check('cron editado persistido', edited?.cronExpression === '0 15 * * *', edited?.cronExpression ?? '')
  const next = edited?.nextRunAt ? new Date(edited.nextRunAt) : null
  check('nextRunAt recalculado a las 15:00', next?.getHours() === 15 && next?.getMinutes() === 0, next?.toLocaleString('es-ES') ?? 'null')

  // 3) Edicion de horarios multiple en tiempo real
  const timed = await call('POST', '/status', {
    kind: 'status_text', caption: 'TIME EDIT TEST', mode: 'scheduled',
    frequency: 'daily', timesOfDay: ['09:00'],
  })
  await call('PATCH', `/status/${timed.post.id}/schedule`, { timesOfDay: ['13:00'] })
  const timedEdited = await prisma.post.findUnique({ where: { id: timed.post.id } })
  const nextTime = timedEdited?.nextRunAt ? new Date(timedEdited.nextRunAt) : null
  check('horario editado recalculado a las 13:00', nextTime?.getHours() === 13 && nextTime?.getMinutes() === 0, nextTime?.toLocaleString('es-ES') ?? 'null')

  for (const cleanupId of [id, cronId, timed.post.id]) {
    await prisma.job.deleteMany({ where: { postId: cleanupId } })
    await prisma.processedSlot.deleteMany({ where: { jobKey: { startsWith: `schedule:${cleanupId}:` } } })
    await prisma.post.delete({ where: { id: cleanupId } })
  }
}

void main().catch(err => { ok = false; out.push('FAIL  ERROR :: ' + String(err)) }).finally(async () => {
  await prisma.$disconnect()
  for (const line of out) console.log(line)
  console.log(ok ? '\nCOMBINED SCHEDULE TEST OK' : '\nCOMBINED SCHEDULE TEST FALLIDO')
  process.exit(ok ? 0 : 1)
})

/** Prueba de horarios multiples y normalizacion 12h/24h. No envia mensajes: la cola queda pausada. */
import { prisma } from '../server/src/db.js'
import { scheduler } from '../server/src/services/SchedulerService.js'
import { jobQueue } from '../server/src/services/JobQueueService.js'

const BASE = `http://127.0.0.1:${process.env.WACC_PORT ?? 3000}/api`
const out: string[] = []
let ok = true
const check = (name: string, condition: boolean, detail = '') => {
  out.push(`${condition ? 'PASS' : 'FAIL'}  ${name}${detail ? ' :: ' + detail : ''}`)
  if (!condition) ok = false
}

async function post(path: string, body: unknown) {
  const res = await fetch(BASE + path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
  return { status: res.status, data: await res.json().catch(() => null) }
}

async function main() {
  await jobQueue.pause()
  const others = await prisma.post.findMany({ where: { mode: 'scheduled', enabled: true }, select: { id: true } })
  await prisma.post.updateMany({ where: { id: { in: others.map(p => p.id) } }, data: { enabled: false } })

  const valid = await post('/status', {
    kind: 'status_text', caption: 'PRUEBA HORARIOS', mode: 'scheduled',
    frequency: 'daily', timesOfDay: ['9:00 AM', '1:30 PM'], recoveryPolicy: 'run_all',
  })
  check('horarios 12h aceptados y normalizados', valid.status === 201 && valid.data?.post?.timesOfDay === '["09:00","13:30"]', valid.data?.post?.timesOfDay ?? String(valid.status))
  const validId: string | undefined = valid.data?.post?.id

  const invalid = await post('/status', {
    kind: 'status_text', caption: 'PRUEBA HORA INVALIDA', mode: 'scheduled',
    frequency: 'daily', timesOfDay: ['25:00'], recoveryPolicy: 'skip',
  })
  check('hora invalida rechazada (400)', invalid.status === 400, JSON.stringify(invalid.data).slice(0, 120))

  if (validId) await prisma.post.delete({ where: { id: validId } })

  const hhmm = (d: Date) => `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
  const slotAt = (minutesAgo: number) => {
    const d = new Date(Date.now() - minutesAgo * 60000)
    d.setSeconds(0, 0)
    return d
  }
  const first = slotAt(120)
  const secondSlot = slotAt(60)
  const anchor = slotAt(180)
  const postRow = await prisma.post.create({
    data: {
      kind: 'status_text', caption: 'PRUEBA DOBLE HORARIO', mediaIds: '[]', groupJids: '[]',
      mode: 'scheduled', frequency: 'daily', timesOfDay: JSON.stringify([hhmm(first), hhmm(secondSlot)]),
      recoveryPolicy: 'run_all', createdAt: anchor, lastRunAt: anchor, status: 'pending',
    },
  })

  await scheduler.tick()
  const jobs = await prisma.job.findMany({ where: { postId: postRow.id } })
  const keys = jobs.map(j => j.dedupeKey ?? '')
  const slots = jobs.map(j => JSON.parse(j.payload || '{}').slot as string | undefined)
  check('primer horario encolado', slots.includes(first.toISOString()), hhmm(first))
  check('segundo horario encolado', slots.includes(secondSlot.toISOString()), `${hhmm(secondSlot)} · ${jobs.length} trabajo(s)`)

  await prisma.job.deleteMany({ where: { postId: postRow.id } })
  await prisma.processedSlot.deleteMany({ where: { jobKey: { in: keys } } })
  await prisma.post.delete({ where: { id: postRow.id } })
  await prisma.post.updateMany({ where: { id: { in: others.map(p => p.id) } }, data: { enabled: true } })
  await jobQueue.resume()
}

void main().catch(err => { ok = false; out.push('FAIL  ERROR :: ' + String(err)) }).finally(async () => {
  await prisma.$disconnect()
  for (const line of out) console.log(line)
  console.log(ok ? '\nSCHEDULE TIMES TEST OK' : '\nSCHEDULE TIMES TEST FALLIDO')
  process.exit(ok ? 0 : 1)
})

/** Prueba de programacion CRON en estados y campanas (sin enviar nada a WhatsApp). */
import { PrismaClient } from '@prisma/client'

const BASE = `http://127.0.0.1:${process.env.WACC_PORT ?? 3000}/api`
const prisma = new PrismaClient()
const out = []
let ok = true

async function call(method, url, body) {
  const res = await fetch(BASE + url, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  const text = await res.text()
  let data
  try { data = text ? JSON.parse(text) : null } catch { data = text }
  return { status: res.status, data }
}

function check(name, condition, detail = '') {
  out.push(`${condition ? 'PASS' : 'FAIL'}  ${name}${detail ? ' :: ' + detail : ''}`)
  if (!condition) ok = false
}

try {
  const expr = '*/15 * * * *'
  const created = await call('POST', '/status', {
    kind: 'status_text', caption: 'PRUEBA CRON (no enviar)', mode: 'scheduled',
    frequency: 'cron', cronExpression: expr, recoveryPolicy: 'skip',
  })
  check('estado con CRON creado', created.status === 201, JSON.stringify(created.data).slice(0, 120))
  const id = created.data?.post?.id

  const invalid = await call('POST', '/status', {
    kind: 'status_text', caption: 'invalido', mode: 'scheduled',
    frequency: 'cron', cronExpression: 'esto no es cron',
  })
  check('expresion invalida rechazada (400)', invalid.status === 400)

  if (id) {
    const row = await prisma.post.findUnique({ where: { id } })
    check('expresion persistida en SQLite', row?.cronExpression === expr)
    const next = row?.nextRunAt ? new Date(row.nextRunAt) : null
    const minutes = next ? (next.getTime() - Date.now()) / 60000 : -1
    check('nextRunAt calculado en el futuro', !!next && minutes > 0 && minutes <= 16, `${minutes.toFixed(1)} min`)

    // Se backdatea la creacion para simular un hueco vencido y comprobar idempotencia.
    await prisma.post.update({ where: { id }, data: { createdAt: new Date(Date.now() - 45 * 60000), nextRunAt: new Date(Date.now() - 45 * 60000) } })
    await call('POST', '/scheduler/tick')
    await call('POST', '/scheduler/tick')
    const jobs = await prisma.job.findMany({ where: { postId: id } })
    check('idempotencia CRON tras 2 ticks', jobs.length === 1, `${jobs.length} trabajo(s)`)
    await prisma.job.deleteMany({ where: { postId: id } })
    await call('DELETE', `/status/${id}`)
  }

  const camp = await call('POST', '/campaigns', {
    name: 'PRUEBA CRON TEMP', frequency: 'cron', cronExpression: '0 12 * * 1,3,5',
    groupJids: [], items: [],
  })
  check('campana con CRON creada', camp.status === 201 && camp.data?.cronExpression === '0 12 * * 1,3,5')
  if (camp.data?.id) await call('DELETE', `/campaigns/${camp.data.id}`)

  check('health', (await call('GET', '/health')).data?.ok === true)
} catch (err) {
  ok = false
  out.push('FAIL  ERROR :: ' + String(err))
} finally {
  await prisma.$disconnect()
}

for (const line of out) console.log(line)
console.log(ok ? '\nCRON TEST OK' : '\nCRON TEST FALLIDO')
process.exit(ok ? 0 : 1)

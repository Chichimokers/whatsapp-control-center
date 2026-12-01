/** Reintenta todos los destinatarios fallidos/processing y espera a que terminen. */
import { prisma } from '../server/src/db.js'

const BASE = `http://127.0.0.1:${process.env.WACC_PORT ?? 3000}/api`
const bad = await prisma.postRecipient.findMany({
  where: { status: { in: ['failed', 'processing'] } },
  select: { postId: true, status: true, error: true },
})
const byPost = new Map<string, number>()
for (const r of bad) byPost.set(r.postId, (byPost.get(r.postId) ?? 0) + 1)
console.log('DESTINATARIOS_A_REINTENTAR', bad.length, 'POSTS', byPost.size)

for (const [postId, count] of byPost) {
  const post = await prisma.post.findUnique({ where: { id: postId } })
  if (!post) { await prisma.postRecipient.deleteMany({ where: { postId } }); continue }
  const path = post.kind.startsWith('status_') ? `/status/${postId}/retry` : `/posts/${postId}/retry`
  const res = await fetch(BASE + path, { method: 'POST' })
  const data = await res.json().catch(() => null)
  console.log(`RETRY ${postId} (${count}) ->`, JSON.stringify(data))
}

for (let i = 0; i < 60; i++) {
  const remaining = await prisma.postRecipient.count({ where: { status: { in: ['failed', 'processing'] } } })
  if (remaining === 0) break
  await new Promise(r => setTimeout(r, 2000))
}

const finalBad = await prisma.postRecipient.findMany({
  where: { status: { in: ['failed', 'processing'] } },
  select: { postId: true, groupJid: true, status: true, error: true, attempts: true, mediaId: true },
})
console.log('RESTANTES_TRAS_REINTENTO', finalBad.length)
for (const r of finalBad.slice(0, 20)) console.log(JSON.stringify(r))
const totalSent = await prisma.postRecipient.count({ where: { status: 'sent' } })
console.log('TOTAL_ENVIADOS', totalSent)
await prisma.$disconnect()

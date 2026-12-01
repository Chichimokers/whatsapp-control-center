/** Verificación real: publica un estado y envía una foto al grupo ALe. */
const BASE = `http://127.0.0.1:${process.env.WACC_PORT ?? 3000}/api`
const MEDIA_ID = 'cmwv0l40h000pvi6wst27nhjc'
const GROUP_JID = '120363315135953326@g.us'
const delay = ms => new Promise(r => setTimeout(r, ms))

async function call(method, path, body) {
  const res = await fetch(BASE + path, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  })
  const text = await res.text()
  const data = text ? JSON.parse(text) : null
  if (!res.ok) throw new Error(`${method} ${path} -> ${res.status}: ${text}`)
  return data
}

async function waitFinal(kind, id) {
  for (let i = 0; i < 60; i++) {
    const post = await call('GET', `/${kind}/${id}`)
    if (['sent', 'failed', 'cancelled'].includes(post.status)) return post
    await delay(1500)
  }
  throw new Error(`${id} no finalizó en 90s`)
}

async function main() {
  const session = await call('GET', '/session/status')
  console.log(`WHATSAPP: ${session.state} ${session.jid ?? ''}`)
  if (session.state !== 'connected') throw new Error('WhatsApp no está conectado')

  const status = await call('POST', '/status', {
    kind: 'status_image', mediaIds: [MEDIA_ID],
    caption: 'PRUEBA REAL WACC - Edredones disponibles. Consulta por precio.',
    mode: 'immediate',
  })
  const group = await call('POST', '/posts', {
    kind: 'group_media', mediaIds: [MEDIA_ID], groupJids: [GROUP_JID],
    caption: 'PRUEBA REAL WACC - Fotografía de edredón enviada al grupo.',
    mode: 'immediate',
  })

  const doneStatus = await waitFinal('status', status.post.id)
  const doneGroup = await waitFinal('posts', group.post.id)

  const publications = await call('GET', '/ai/publications')
  const pubStatus = publications.find(p => p.waMessageId === doneStatus.recipients?.[0]?.messageId)
  const pubGroup = publications.find(p => p.waMessageId === doneGroup.recipients?.[0]?.messageId)
  const history = await call('GET', '/history?limit=20')

  console.log('\n=== ESTADO PERSONAL ===')
  console.log(`postId=${doneStatus.id} estado=${doneStatus.status}`)
  console.log(`messageId=${doneStatus.recipients?.[0]?.messageId ?? '-'} resultado=${doneStatus.recipients?.[0]?.status ?? '-'}`)
  console.log(`publicacion_registrada=${pubStatus ? `si (producto=${pubStatus.productId ?? 'sin producto'})` : 'NO'}`)

  console.log('\n=== FOTO AL GRUPO ALe ===')
  console.log(`postId=${doneGroup.id} estado=${doneGroup.status}`)
  for (const r of doneGroup.recipients ?? []) {
    console.log(`grupo=${r.groupJid} messageId=${r.messageId ?? '-'} resultado=${r.status} error=${r.error ?? '-'}`)
  }
  console.log(`publicacion_registrada=${pubGroup ? `si (producto=${pubGroup.productId ?? 'sin producto'})` : 'NO'}`)

  const histStatus = history.find(h => h.messageId === doneStatus.recipients?.[0]?.messageId)
  const histGroup = history.find(h => h.messageId === doneGroup.recipients?.[0]?.messageId)
  console.log(`\nHISTORIAL: estado=${histStatus?.result ?? 'NO'} grupo=${histGroup?.result ?? 'NO'}`)

  const ok = doneStatus.status === 'sent' && doneGroup.status === 'sent' &&
    !!doneStatus.recipients?.[0]?.messageId && !!doneGroup.recipients?.[0]?.messageId && !!pubStatus && !!pubGroup
  console.log(ok ? '\nVERIFICACION REAL OK' : '\nVERIFICACION REAL FALLIDA')
  process.exit(ok ? 0 : 1)
}

void main().catch(err => { console.error('ERROR:', err.message); process.exit(1) })

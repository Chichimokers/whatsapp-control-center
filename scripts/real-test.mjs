/**
 * Pruebas reales contra la cuenta vinculada (requiere autorización del usuario).
 * 1) imagen + caption a grupo real   2) estado con foto   3) estado con vídeo
 */
import fs from 'node:fs'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import sharp from 'sharp'

const BASE = `http://127.0.0.1:${process.env.WACC_PORT ?? 3000}/api`
const GROUP_JID = process.env.TEST_GROUP_JID ?? '120363315135953326@g.us'
const delay = ms => new Promise(r => setTimeout(r, ms))

async function call(method, url, body, form) {
  const opts = { method, headers: {} }
  if (form) opts.body = form
  else if (body !== undefined) { opts.headers['Content-Type'] = 'application/json'; opts.body = JSON.stringify(body) }
  const res = await fetch(BASE + url, opts)
  const text = await res.text()
  let data
  try { data = text ? JSON.parse(text) : null } catch { data = text }
  if (!res.ok) throw new Error(`${method} ${url} -> ${res.status}: ${text}`)
  return data
}

async function upload(buffer, name, mime) {
  const form = new FormData()
  form.append('files', new Blob([buffer], { type: mime }), name)
  const result = await call('POST', '/media', undefined, form)
  return result.assets[0].id
}

async function waitPost(id, label) {
  const started = Date.now()
  while (Date.now() - started < 120_000) {
    const post = await call('GET', `/posts/${id}`).catch(() => call('GET', `/status/${id}`))
    if (['sent', 'failed', 'cancelled'].includes(post.status)) {
      return { label, status: post.status, error: post.lastError, recipients: post.recipients }
    }
    await delay(1500)
  }
  return { label, status: 'timeout', error: 'No finalizó en 120s' }
}

function report(r) {
  console.log(`\n=== ${r.label} ===`)
  console.log(`estado: ${r.status}`)
  if (r.error) console.log(`error: ${r.error}`)
  for (const rec of r.recipients ?? []) {
    console.log(`  destinatario=${rec.groupJid ?? 'status@broadcast'} resultado=${rec.status} messageId=${rec.messageId ?? '-'} error=${rec.error ?? '-'}`)
  }
}

async function main() {
  const session = await call('GET', '/session/status')
  if (session.state !== 'connected') throw new Error(`WhatsApp no está conectado (${session.state})`)
  console.log(`Cuenta: ${session.jid}`)

  // 1) Imagen con caption a grupo real
  const png = await sharp({
    create: { width: 800, height: 800, channels: 3, background: '#128C7E' },
  }).composite([{ input: Buffer.from('<svg width="800" height="400"><text x="40" y="120" font-size="56" fill="white">PRUEBA WACC</text></svg>'), top: 200, left: 40 }]).png().toBuffer()
  const imageId = await upload(png, 'PRUEBA_WACC_imagen.png', 'image/png')
  const imagePost = await call('POST', '/posts', {
    kind: 'group_media', mediaIds: [imageId], groupJids: [GROUP_JID],
    caption: 'Prueba técnica de WhatsApp Control Center: imagen con caption.', mode: 'immediate',
  })
  report(await waitPost(imagePost.post.id, '1. IMAGEN + CAPTION A GRUPO REAL'))

  // 2) Estado personal con fotografía
  const statusImage = await call('POST', '/status', {
    kind: 'status_image', mediaIds: [imageId],
    caption: 'Prueba de estado personal con fotografía — WACC', mode: 'immediate',
  })
  report(await waitPost(statusImage.post.id, '2. ESTADO PERSONAL CON FOTOGRAFÍA'))

  // 3) Estado personal con vídeo
  const videoPath = path.resolve('data/video-prueba-wacc.mp4')
  execFileSync('ffmpeg', [
    '-y', '-f', 'lavfi', '-i', 'color=c=blue:s=480x854:r=15', '-t', '3',
    '-pix_fmt', 'yuv420p', '-c:v', 'libx264', '-preset', 'ultrafast', videoPath,
  ], { stdio: 'ignore' })
  const videoBuffer = await fs.promises.readFile(videoPath)
  const videoId = await upload(videoBuffer, 'PRUEBA_WACC_video.mp4', 'video/mp4')
  const statusVideo = await call('POST', '/status', {
    kind: 'status_video', mediaIds: [videoId],
    caption: 'Prueba de estado personal con vídeo — WACC', mode: 'immediate',
  })
  report(await waitPost(statusVideo.post.id, '3. ESTADO PERSONAL CON VÍDEO'))
}

void main().catch(err => { console.error('ERROR:', err.message); process.exit(1) })

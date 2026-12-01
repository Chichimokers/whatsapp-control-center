import sharp from 'sharp'
import path from 'node:path'

const ids = [
  'cmwv0l4da000svi6wqk3ikbnh', 'cmwv0l49e000rvi6wyasrgi6n', 'cmwv0l44n000qvi6wfajjaxkl',
  'cmwv0l40h000pvi6wst27nhjc', 'cmwv0l3w0000ovi6wy5l6svwv', 'cmwv0l3qc000nvi6wbhuwampf',
]
const all = await (await fetch(`http://127.0.0.1:${process.env.WACC_PORT ?? 3000}/api/media`)).json()
const layers = []
for (let i = 0; i < ids.length; i++) {
  const asset = all.find(a => a.id === ids[i])
  if (!asset) continue
  const buf = await sharp(path.join('data/media', asset.relPath)).resize(230, 190, { fit: 'cover' }).toBuffer()
  layers.push({ input: buf, top: Math.floor(i / 3) * 200, left: (i % 3) * 240 })
}
await sharp({ create: { width: 720, height: 400, channels: 3, background: '#111111' } })
  .composite(layers).jpeg().toFile('data/contact-sheet.jpg')
console.log('listo')

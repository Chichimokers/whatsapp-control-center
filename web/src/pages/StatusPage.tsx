import { useEffect, useState } from 'react'
import { CalendarDays, Image, RefreshCw, Send, Trash2, Video } from 'lucide-react'
import { api, mediaUrl } from '../api'
import type { JobAttempt, MediaAsset, Post } from '../types'
import { CardSkeleton, ErrorBox, formatDate, Modal, StatusBadge } from '../components/Common'
import { emptySchedule, MediaPicker, ScheduleFields, type ScheduleValue } from '../components/Pickers'
import { AiCaptionControls } from '../components/AiCaptionControls'
import { ScheduleEditModal } from '../components/ScheduleEditModal'
import { RetryFailedModal } from '../components/RetryFailedModal'
import { useEvents } from '../hooks/useEvents'

type Kind = 'status_image' | 'status_video' | 'status_text'

export function StatusPage() {
  const [kind, setKind] = useState<Kind>('status_image')
  const [mediaIds, setMediaIds] = useState<string[]>([])
  const [caption, setCaption] = useState('')
  const [captions, setCaptions] = useState<Record<string, string>>({})
  const [products, setProducts] = useState<{ id: string; name: string }[]>([])
  const [mediaList, setMediaList] = useState<MediaAsset[]>([])
  const [productId, setProductId] = useState('')
  const [schedule, setSchedule] = useState<ScheduleValue>(emptySchedule)
  const [posts, setPosts] = useState<Post[]>([])
  const [detail, setDetail] = useState<Post | null>(null)
  const [detailAttempts, setDetailAttempts] = useState<JobAttempt[]>([])
  const [editingSchedule, setEditingSchedule] = useState<Post | null>(null)
  const [retryOpen, setRetryOpen] = useState(false)
  const [retryPreselect, setRetryPreselect] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [loading, setLoading] = useState(true)

  const load = async () => {
    try { setPosts(await api.get<Post[]>('/status')) } catch (e) { setError(String(e)) }
    finally { setLoading(false) }
  }
  useEffect(() => { void load() }, [])
  useEvents(event => {
    if (['post.updated', 'job.updated', 'job.started', 'send.attempt', 'history.created', 'queue.paused', 'schedule.enqueued'].includes(event.type)) void load()
  })
  useEffect(() => { void api.get<{ id: string; name: string }[]>('/ai/products').then(setProducts).catch(() => undefined) }, [])
  useEffect(() => { void api.get<MediaAsset[]>('/media').then(setMediaList).catch(() => undefined) }, [])

  const publish = async () => {
    setBusy(true); setError(null)
    try {
      const schedulePayload = schedule.mode === 'scheduled' ? {
        mode: 'scheduled' as const,
        scheduledAt: schedule.scheduledAt ? new Date(schedule.scheduledAt).toISOString() : undefined,
        frequency: schedule.frequency, daysOfWeek: schedule.daysOfWeek,
        timesOfDay: schedule.timesOfDay,
        cronExpression: schedule.frequency === 'cron' ? schedule.cronExpression : undefined,
        recoveryPolicy: schedule.recoveryPolicy,
      } : { mode: 'immediate' as const }

      if (kind === 'status_text') {
        await api.post('/status', { kind, caption, ...schedulePayload })
      } else {
        await api.post('/status', {
          kind,
          mediaIds,
          caption,
          captions: mediaIds.map(id => captions[id] || caption || ''),
          ...schedulePayload,
        })
      }
      setMediaIds([]); setCaptions({}); setCaption('')
      await load()
    } catch (e) { setError(String(e)) }
    finally { setBusy(false) }
  }

  return (
    <div className="space-y-6">
      <div><h1 className="title">Estados personales</h1><p className="subtitle">Publica fotografías, vídeos o texto en tus estados de WhatsApp (status@broadcast).</p></div>
      <ErrorBox error={error} />

      <div className="grid gap-6 xl:grid-cols-[1.15fr_0.85fr]">
        <section className="card space-y-5">
          <div className="flex gap-2">
            {([
              ['status_image', 'Fotografía', Image],
              ['status_video', 'Vídeo', Video],
              ['status_text', 'Texto', Send],
            ] as const).map(([value, label, Icon]) => (
              <button key={value} onClick={() => { setKind(value); setMediaIds([]) }} className={`btn ${kind === value ? 'btn-primary' : 'btn-secondary'}`}><Icon size={15} /> {label}</button>
            ))}
          </div>

          {kind !== 'status_text' ? (
            <div>
              <label className="label">{kind === 'status_video' ? 'Vídeos' : 'Fotografías'}</label>
              <MediaPicker
                selected={mediaIds}
                onChange={setMediaIds}
                kind={kind === 'status_video' ? 'video' : 'image'}
                captions={captions}
                onCaptionChange={(id, text) => setCaptions(prev => ({ ...prev, [id]: text }))}
              />
            </div>
          ) : (
            <p className="rounded-xl bg-sky-500/10 p-3 text-sm text-sky-200">Los estados de texto usan el color de fondo y la fuente de WhatsApp Web.</p>
          )}

          <div>
            <label className="label">Producto para contexto IA (opcional)</label>
            <select className="input" value={productId} onChange={e => setProductId(e.target.value)}>
              <option value="">Usar producto vinculado a la imagen</option>
              {products.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          </div>
          <AiCaptionControls
            mediaIds={kind === 'status_text' ? [] : mediaIds}
            onCaption={kind === 'status_text' ? undefined : (id, text) => setCaptions(prev => ({ ...prev, [id]: text }))}
            singleValue={caption}
            onSingleChange={setCaption}
            contextName="Estado personal"
            productId={productId}
            extra="Escribe un texto breve y atractivo para un estado de WhatsApp."
          />

          <div>
            <label className="label">Texto del estado</label>
            <textarea className="input min-h-[80px]" value={caption} onChange={e => setCaption(e.target.value)} placeholder="Texto que acompaña al estado..." />
          </div>
          <ScheduleFields value={schedule} onChange={setSchedule} />
          <div className="flex items-center justify-between border-t border-white/5 pt-4">
            <p className="text-xs text-slate-500">La audiencia se configura en WhatsApp → Estado de la conexión.</p>
            <button className="btn-primary" disabled={busy || (kind !== 'status_text' && !mediaIds.length) || (kind === 'status_text' && !caption.trim())} onClick={publish}><Send size={16} /> {busy ? 'Publicando...' : schedule.mode === 'immediate' ? 'PUBLICAR ESTADO' : 'PROGRAMAR ESTADO'}</button>
          </div>
        </section>

        <section className="card">
          <h2 className="mb-4 font-semibold text-white">Estados realizados y programados</h2>
          {loading ? <div className="space-y-2">{Array.from({ length: 4 }).map((_, i) => <CardSkeleton key={i} lines={2} />)}</div> : posts.length === 0 ? <p className="py-8 text-center text-sm text-slate-500">Sin estados todavía.</p> : (
            <div className="max-h-[760px] space-y-2 overflow-y-auto">
              {posts.map(p => (
                <div key={p.id} className="rounded-xl border border-white/5 bg-surface-900 p-3">
                  <div className="flex items-center justify-between gap-2">
                    <p className="truncate text-sm text-slate-200">{p.caption || p.captions?.find(Boolean) || p.kind}</p>
                    <StatusBadge status={p.status} />
                  </div>
                  <p className="mt-1 text-xs text-slate-500">{formatDate(p.createdAt)} · {p.kind.replace('status_', '')}</p>
                  <div className="mt-1 flex flex-wrap gap-1">
                    <span className="badge bg-emerald-500/15 text-emerald-300">Enviados {p.recipients?.filter(r => r.status === 'sent').length ?? 0}</span>
                    <span className="badge bg-rose-500/15 text-rose-300">Fallidos {p.recipients?.filter(r => r.status === 'failed').length ?? 0}</span>
                    <span className="badge bg-sky-500/15 text-sky-300">En curso {p.recipients?.filter(r => r.status === 'pending' || r.status === 'processing').length ?? 0}</span>
                  </div>
                  {p.recipients?.find(r => r.error) && <p className="mt-1 truncate text-xs text-rose-300">{p.recipients.find(r => r.error)?.error}</p>}
                  {p.nextRunAt && <p className="mt-1 text-xs text-sky-300">Próxima: {formatDate(p.nextRunAt)}</p>}
                  {p.lastError && <p className="mt-1 text-xs text-rose-300">{p.lastError}</p>}
                  <div className="mt-2 flex gap-2">
                    <button className="btn-secondary !px-2 !py-1 !text-xs" onClick={async () => {
                      setDetail(p)
                      try { setDetailAttempts(await api.get<JobAttempt[]>(`/status/${p.id}/attempts`)) } catch { setDetailAttempts([]) }
                    }}>Detalle</button>
                    {p.mode === 'scheduled' && <button className="btn-primary !px-2 !py-1 !text-xs" onClick={() => setEditingSchedule(p)}><CalendarDays size={13} /> Editar programación</button>}
                    <button className="btn-secondary !px-2 !py-1 !text-xs" onClick={() => { setRetryPreselect(p.id); setRetryOpen(true) }}>Reintentar</button>
                    <button className="btn-secondary !px-2 !py-1 !text-xs" onClick={async () => { await api.post(`/status/${p.id}/cancel`); await load() }}>Cancelar</button>
                    <button className="btn-danger !px-2 !py-1 !text-xs" onClick={async () => { await api.delete(`/status/${p.id}`); await load() }}><Trash2 size={13} /></button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>

      <Modal open={!!detail} onClose={() => setDetail(null)} title="Detalle del estado" wide>
        {detail && (
          <div className="space-y-3">
            <p className="text-xs text-slate-500">Programación: {detail.frequency} · {(detail.cronExpression ?? detail.timesOfDay.join(', ')) || 'una vez'} · próxima {formatDate(detail.nextRunAt)}</p>
            {detail.recipients?.map(r => {
              const asset = mediaList.find(m => m.id === r.mediaId)
              return (
                <div key={r.id} className="rounded-lg border border-white/5 bg-surface-900 p-3">
                  <div className="flex items-center gap-3">
                    {asset?.kind === 'image'
                      ? <img src={mediaUrl(asset.id)} alt={asset.name} className="h-12 w-16 rounded object-cover" />
                      : <div className="grid h-12 w-16 place-items-center rounded bg-surface-800 text-[10px] text-slate-400">Sin foto</div>}
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm text-slate-100">{asset?.name ?? 'Estado de texto'}</p>
                      <p className="truncate text-xs text-slate-500">{detail.caption || 'Sin caption'} · intentos: {r.attempts}</p>
                      {r.sentAt && <p className="text-[10px] text-emerald-300">Publicado: {formatDate(r.sentAt)}</p>}
                    </div>
                    <StatusBadge status={r.status} />
                  </div>
                  {r.messageId && <p className="mt-2 font-mono text-[10px] text-slate-500">ID: {r.messageId}</p>}
                  {r.error && <p className="mt-1 text-xs text-rose-300">{r.error}</p>}
                </div>
              )
            })}
            <div className="border-t border-white/10 pt-3">
              <h3 className="mb-2 font-medium text-slate-200">Historial de acciones del cron job ({detailAttempts.length})</h3>
              <div className="max-h-72 space-y-3 overflow-y-auto">
                {(() => {
                  const runs = new Map<string, JobAttempt[]>()
                  for (const a of detailAttempts) {
                    const key = a.runKey ?? 'manual'
                    if (!runs.has(key)) runs.set(key, [])
                    runs.get(key)!.push(a)
                  }
                  const label = (key: string) => {
                    const iso = key.split(':').slice(2).join(':')
                    const date = new Date(iso)
                    return Number.isNaN(date.getTime()) ? key : date.toLocaleString('es-ES')
                  }
                  return [...runs.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([key, items]) => (
                    <div key={key} className="rounded-lg border border-white/5 bg-surface-900/50 p-2">
                      <div className="mb-2 flex flex-wrap items-center gap-2">
                        <span className="text-xs font-medium text-brand-300">Ejecución: {label(key)}</span>
                        <span className="badge bg-emerald-500/15 text-emerald-300">Enviados {items.filter(i => i.action === 'send_success').length}</span>
                        <span className="badge bg-rose-500/15 text-rose-300">Fallidos {items.filter(i => i.action === 'send_failed').length}</span>
                        {items.some(i => i.action === 'job_done') && <span className="badge bg-slate-500/20 text-slate-400">Terminada</span>}
                      </div>
                      <div className="space-y-1">
                        {items.map(a => (
                          <div key={a.id} className="flex flex-wrap items-center gap-2 rounded-lg bg-surface-900 px-2 py-1.5 text-xs">
                            <span className="text-slate-500">{new Date(a.at).toLocaleTimeString('es-ES')}</span>
                            <span className={`badge ${a.status === 'success' ? 'bg-emerald-500/15 text-emerald-300' : a.status === 'failed' ? 'bg-rose-500/15 text-rose-300' : 'bg-slate-500/20 text-slate-400'}`}>{a.action}</span>
                            {a.mediaId && <span className="truncate text-slate-500">{mediaList.find(m => m.id === a.mediaId)?.name}</span>}
                            {a.durationMs !== null && a.durationMs !== undefined && <span className="text-slate-500">{a.durationMs} ms</span>}
                            {a.messageId && <span className="font-mono text-[10px] text-emerald-300">{a.messageId.slice(0, 10)}</span>}
                            {a.error && <span className="text-rose-300">{a.error}</span>}
                            {a.detail && <span className="truncate text-slate-500">{a.detail}</span>}
                          </div>
                        ))}
                      </div>
                    </div>
                  ))
                })()}
                {!detailAttempts.length && <p className="text-xs text-slate-500">Sin acciones registradas todavía.</p>}
              </div>
            </div>
          </div>
        )}
      </Modal>

      {editingSchedule && <ScheduleEditModal post={editingSchedule} onClose={() => setEditingSchedule(null)} onSaved={load} />}
      <RetryFailedModal open={retryOpen} onClose={() => setRetryOpen(false)} onDone={load} preselect={retryPreselect} />
    </div>
  )
}

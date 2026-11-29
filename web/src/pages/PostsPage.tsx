import { useEffect, useState } from 'react'
import { CalendarDays, Eye, RefreshCw, Send, Trash2 } from 'lucide-react'
import { api, mediaUrl } from '../api'
import type { Group, JobAttempt, MediaAsset, Post } from '../types'
import { CardSkeleton, ErrorBox, formatDate, Modal, StatusBadge } from '../components/Common'
import { emptySchedule, GroupPicker, MediaPicker, ScheduleFields, type ScheduleValue } from '../components/Pickers'
import { AiCaptionControls } from '../components/AiCaptionControls'
import { ScheduleEditModal } from '../components/ScheduleEditModal'
import { RetryFailedModal } from '../components/RetryFailedModal'
import { useEvents } from '../hooks/useEvents'

export function PostsPage() {
  const [mediaIds, setMediaIds] = useState<string[]>([])
  const [captions, setCaptions] = useState<Record<string, string>>({})
  const [globalCaption, setGlobalCaption] = useState('')
  const [products, setProducts] = useState<{ id: string; name: string }[]>([])
  const [groupsList, setGroupsList] = useState<Group[]>([])
  const [mediaList, setMediaList] = useState<MediaAsset[]>([])
  const [productId, setProductId] = useState('')
  const [groups, setGroups] = useState<string[]>([])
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
    try { setPosts(await api.get<Post[]>('/posts')) }
    catch (e) { setError(String(e)) }
    finally { setLoading(false) }
  }
  useEffect(() => { void load() }, [])
  useEvents(event => {
    if (['post.updated', 'job.updated', 'job.started', 'send.attempt', 'history.created', 'queue.paused', 'schedule.enqueued'].includes(event.type)) void load()
  })
  useEffect(() => { void api.get<{ id: string; name: string }[]>('/ai/products').then(setProducts).catch(() => undefined) }, [])
  useEffect(() => {
    void Promise.all([
      api.get<Group[]>('/groups'),
      api.get<MediaAsset[]>('/media'),
    ]).then(([g, m]) => { setGroupsList(g); setMediaList(m) }).catch(() => undefined)
  }, [])

  const send = async () => {
    setBusy(true); setError(null)
    try {
      await api.post('/posts', {
        kind: 'group_media',
        mediaIds,
        groupJids: groups,
        caption: globalCaption || undefined,
        captions: mediaIds.map(id => captions[id] || globalCaption || ''),
        ...(schedule.mode === 'scheduled' ? {
          mode: 'scheduled',
          scheduledAt: schedule.scheduledAt ? new Date(schedule.scheduledAt).toISOString() : undefined,
          frequency: schedule.frequency,
          daysOfWeek: schedule.daysOfWeek,
          timesOfDay: schedule.timesOfDay,
          cronExpression: schedule.frequency === 'cron' ? schedule.cronExpression : undefined,
          recoveryPolicy: schedule.recoveryPolicy,
        } : { mode: 'immediate' }),
      })
      setMediaIds([]); setCaptions({}); setGlobalCaption('')
      await load()
    } catch (e) { setError(String(e)) }
    finally { setBusy(false) }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div><h1 className="title">Publicaciones a grupos</h1><p className="subtitle">Componer, enviar y programar fotografías o vídeos con caption.</p></div>
        <button className="btn-secondary" onClick={() => { setRetryPreselect(null); setRetryOpen(true) }}><RefreshCw size={15} /> Reintentar fallidos</button>
      </div>
      <ErrorBox error={error} />

      <div className="grid gap-6 xl:grid-cols-[1.15fr_0.85fr]">
        <section className="card space-y-5">
          <h2 className="font-semibold text-white">Compositor</h2>
          <div>
            <label className="label">Fotografías / vídeos</label>
            <MediaPicker selected={mediaIds} onChange={setMediaIds} captions={captions} onCaptionChange={(id, text) => setCaptions(prev => ({ ...prev, [id]: text }))} />
          </div>
          <div>
            <label className="label">Producto para contexto IA (opcional)</label>
            <select className="input" value={productId} onChange={e => setProductId(e.target.value)}>
              <option value="">Usar producto vinculado a la imagen</option>
              {products.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          </div>
          <AiCaptionControls
            mediaIds={mediaIds}
            onCaption={(id, text) => setCaptions(prev => ({ ...prev, [id]: text }))}
            contextName="Publicacion a grupos"
            productId={productId}
            extra="Escribe un caption comercial directo para WhatsApp."
          />
          <div>
            <label className="label">Caption global (se usa si el archivo no tiene uno)</label>
            <textarea className="input min-h-[72px]" value={globalCaption} onChange={e => setGlobalCaption(e.target.value)} placeholder="Disponible nueva promoción. Escríbeme para más información." />
          </div>
          <div>
            <label className="label">Grupos destinatarios</label>
            <GroupPicker selected={groups} onChange={setGroups} />
          </div>
          <ScheduleFields value={schedule} onChange={setSchedule} />
          <div className="flex items-center justify-between border-t border-white/5 pt-4">
            <p className="text-xs text-slate-500">{mediaIds.length} archivo(s) × {groups.length} grupo(s) = {mediaIds.length * groups.length} envíos</p>
            <button className="btn-primary" disabled={busy || !mediaIds.length || !groups.length} onClick={send}><Send size={16} /> {busy ? 'Enviando...' : schedule.mode === 'immediate' ? 'ENVIAR AHORA' : 'PROGRAMAR'}</button>
          </div>
        </section>

        <section className="card">
          <h2 className="mb-4 font-semibold text-white">Historial de publicaciones</h2>
          {loading ? <div className="space-y-2">{Array.from({ length: 4 }).map((_, i) => <CardSkeleton key={i} lines={2} />)}</div> : posts.length === 0 ? <p className="py-8 text-center text-sm text-slate-500">Sin publicaciones todavía.</p> : (
            <div className="max-h-[760px] space-y-2 overflow-y-auto">
              {posts.map(p => (
                <div key={p.id} className="rounded-xl border border-white/5 bg-surface-900 p-3">
                  <div className="flex items-center justify-between gap-2">
                    <p className="truncate text-sm text-slate-200">{p.caption || p.captions?.find(Boolean) || 'Sin caption'}</p>
                    <StatusBadge status={p.status} />
                  </div>
                  <p className="mt-1 text-xs text-slate-500">{formatDate(p.createdAt)} · {p.mediaIds.length} foto(s) · {p.recipients?.length ?? 0} destinatarios · {p.mode}</p>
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
                      try { setDetailAttempts(await api.get<JobAttempt[]>(`/posts/${p.id}/attempts`)) } catch { setDetailAttempts([]) }
                    }}><Eye size={13} /> Detalle</button>
                    {p.mode === 'scheduled' && <button className="btn-primary !px-2 !py-1 !text-xs" onClick={() => setEditingSchedule(p)}><CalendarDays size={13} /> Editar programación</button>}
                    <button className="btn-secondary !px-2 !py-1 !text-xs" onClick={() => { setRetryPreselect(p.id); setRetryOpen(true) }}>Reintentar fallidos</button>
                    <button className="btn-secondary !px-2 !py-1 !text-xs" onClick={async () => { await api.post(`/posts/${p.id}/cancel`); await load() }}>Cancelar</button>
                    <button className="btn-danger !px-2 !py-1 !text-xs" onClick={async () => { await api.delete(`/posts/${p.id}`); await load() }}><Trash2 size={13} /></button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>

      <Modal open={!!detail} onClose={() => setDetail(null)} title="Detalle de la publicación" wide>
        {detail && (() => {
          const pending = detail.recipients?.filter(r => r.status === 'pending' || r.status === 'processing') ?? []
          const failed = detail.recipients?.filter(r => r.status === 'failed') ?? []
          const sent = detail.recipients?.filter(r => r.status === 'sent') ?? []
          return (
            <div className="space-y-4">
              <div className="grid grid-cols-3 gap-2 text-center text-sm">
                <div className="rounded-lg bg-emerald-500/10 p-2 text-emerald-300">Enviados: {sent.length}</div>
                <div className="rounded-lg bg-rose-500/10 p-2 text-rose-300">Fallidos: {failed.length}</div>
                <div className="rounded-lg bg-sky-500/10 p-2 text-sky-300">Pendientes: {pending.length}</div>
              </div>
              <p className="text-xs text-slate-500">Programación: {detail.frequency} · {(detail.cronExpression ?? detail.timesOfDay.join(', ')) || 'una vez'} · próxima {formatDate(detail.nextRunAt)}</p>
              <div className="space-y-2">
                {detail.recipients?.map(r => {
                  const asset = mediaList.find(m => m.id === r.mediaId)
                  const group = groupsList.find(g => g.jid === r.groupJid)
                  return (
                    <div key={r.id} className="rounded-lg border border-white/5 bg-surface-900 p-3">
                      <div className="flex flex-wrap items-center gap-3">
                        {asset?.kind === 'image'
                          ? <img src={mediaUrl(asset.id)} alt={asset.name} className="h-12 w-16 rounded object-cover" />
                          : <div className="grid h-12 w-16 place-items-center rounded bg-surface-800 text-[10px] text-slate-400">Vídeo</div>}
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-sm text-slate-100">{group?.customName || group?.subject || r.groupJid}</p>
                          <p className="truncate text-xs text-slate-500">{asset?.name ?? r.mediaId ?? 'sin imagen'} · intentos: {r.attempts}</p>
                          {r.sentAt && <p className="text-[10px] text-emerald-300">Enviado: {formatDate(r.sentAt)}</p>}
                        </div>
                        <StatusBadge status={r.status} />
                      </div>
                      {r.messageId && <p className="mt-2 font-mono text-[10px] text-slate-500">ID: {r.messageId}</p>}
                      {r.error && <p className="mt-1 text-xs text-rose-300">{r.error}</p>}
                    </div>
                  )
                })}
              </div>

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
                              {a.groupJid && <span className="truncate text-slate-400">{groupsList.find(g => g.jid === a.groupJid)?.subject ?? a.groupJid}</span>}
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
          )
        })()}
      </Modal>

      {editingSchedule && <ScheduleEditModal post={editingSchedule} onClose={() => setEditingSchedule(null)} onSaved={load} />}
      <RetryFailedModal open={retryOpen} onClose={() => setRetryOpen(false)} onDone={load} preselect={retryPreselect} />
    </div>
  )
}

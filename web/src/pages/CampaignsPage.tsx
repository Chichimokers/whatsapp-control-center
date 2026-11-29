import { useEffect, useState } from 'react'
import { Copy, ImagePlus, Megaphone, Pause, Play, Plus, Sparkles, Trash2 } from 'lucide-react'
import { api, mediaUrl } from '../api'
import type { Campaign, MediaAsset } from '../types'
import { ErrorBox, formatDate, GridSkeleton, Modal, StatusBadge } from '../components/Common'
import { GroupPicker, MediaPicker, ScheduleFields, emptySchedule, type ScheduleValue } from '../components/Pickers'
import { useEvents } from '../hooks/useEvents'

interface Draft {
  name: string
  description: string
  groupJids: string[]
  intervalMs: number
  batchSize: number
  requireConfirmation: boolean
  schedule: ScheduleValue
  items: { mediaId: string; caption: string }[]
}

const emptyDraft = (): Draft => ({
  name: '', description: '', groupJids: [], intervalMs: 5000, batchSize: 1,
  requireConfirmation: true, schedule: { ...emptySchedule }, items: [],
})

export function CampaignsPage() {
  const [campaigns, setCampaigns] = useState<Campaign[]>([])
  const [detail, setDetail] = useState<Campaign | null>(null)
  const [editing, setEditing] = useState<Draft | null>(null)
  const [editId, setEditId] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)

  const load = async () => {
    try { setCampaigns(await api.get<Campaign[]>('/campaigns')) } catch (e) { setError(String(e)) }
    finally { setLoading(false) }
  }
  useEffect(() => { void load() }, [])
  useEvents(event => {
    if (['campaign.updated', 'post.updated', 'job.updated', 'queue.paused'].includes(event.type)) void load()
  })

  const openDetail = async (id: string) => {
    try { setDetail(await api.get<Campaign>(`/campaigns/${id}`)) } catch (e) { setError(String(e)) }
  }

  const edit = (c: Campaign) => {
    setEditId(c.id)
    setEditing({
      name: c.name, description: c.description ?? '', groupJids: c.groupJids,
      intervalMs: c.intervalMs, batchSize: c.batchSize, requireConfirmation: c.requireConfirmation,
      schedule: {
        mode: 'scheduled', scheduledAt: '',
        frequency: c.frequency as ScheduleValue['frequency'], daysOfWeek: c.daysOfWeek,
        timesOfDay: c.timesOfDay, cronExpression: c.cronExpression ?? '0 9 * * 1-5', recoveryPolicy: 'skip',
      },
      items: (c.items ?? []).map(i => ({ mediaId: i.mediaId ?? '', caption: i.caption ?? '' })),
    })
  }

  const save = async () => {
    if (!editing) return
    setError(null)
    try {
      const payload = {
        name: editing.name, description: editing.description,
        groupJids: editing.groupJids, intervalMs: editing.intervalMs, batchSize: editing.batchSize,
        requireConfirmation: editing.requireConfirmation,
        kind: 'group_media',
        frequency: editing.schedule.frequency,
        daysOfWeek: editing.schedule.daysOfWeek,
        timesOfDay: editing.schedule.timesOfDay,
        cronExpression: editing.schedule.frequency === 'cron' ? editing.schedule.cronExpression : undefined,
        items: editing.items.filter(i => i.mediaId).map(i => ({ mediaId: i.mediaId, caption: i.caption })),
      }
      if (editId) await api.patch(`/campaigns/${editId}`, payload)
      else await api.post('/campaigns', payload)
      setEditing(null); setEditId(null); await load()
    } catch (e) { setError(String(e)) }
  }

  const action = async (c: Campaign, name: string) => {
    setError(null)
    try { await api.post(`/campaigns/${c.id}/${name}`); await load(); await openDetail(c.id) }
    catch (e) { setError(String(e)) }
  }

  return (
    <div className="space-y-6">
      <div className="flex items-end justify-between">
        <div><h1 className="title">Campanas</h1><p className="subtitle">Publicaciones reutilizables con cola, intervalos y confirmacion.</p></div>
        <button className="btn-primary" onClick={() => { setEditId(null); setEditing(emptyDraft()) }}><Plus size={16} /> Nueva campana</button>
      </div>
      <ErrorBox error={error} />

      {loading ? <GridSkeleton count={6} /> : campaigns.length === 0 ? (
        <div className="card"><p className="py-10 text-center text-sm text-slate-500">No hay campanas. Crea una para agrupar fotografias, captions y grupos.</p></div>
      ) : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {campaigns.map(c => (
            <div key={c.id} className="card space-y-3">
              <div className="flex items-start justify-between gap-2">
                <div><h2 className="font-semibold text-white">{c.name}</h2><p className="text-xs text-slate-500">{c.description || 'Sin descripcion'}</p></div>
                <StatusBadge status={c.status} />
              </div>
              <div className="grid grid-cols-3 gap-2 text-center text-xs">
                <div className="rounded-lg bg-surface-900 p-2"><p className="text-slate-500">Archivos</p><p className="text-slate-200">{c._count?.items ?? 0}</p></div>
                <div className="rounded-lg bg-surface-900 p-2"><p className="text-slate-500">Grupos</p><p className="text-slate-200">{c.groupJids.length}</p></div>
                <div className="rounded-lg bg-surface-900 p-2"><p className="text-slate-500">Intervalo</p><p className="text-slate-200">{(c.intervalMs / 1000).toFixed(0)}s</p></div>
              </div>
              <p className="text-xs text-slate-500">Frecuencia: {c.frequency === 'cron' ? `CRON ${c.cronExpression}` : `${c.frequency} · ${c.timesOfDay.join(', ') || 'sin hora'}`} · {formatDate(c.createdAt)}</p>
              <div className="flex flex-wrap gap-1">
                <button className="btn-secondary !px-2 !py-1 !text-xs" onClick={() => openDetail(c.id)}>Abrir</button>
                <button className="btn-secondary !px-2 !py-1 !text-xs" onClick={() => edit(c)}>Editar</button>
                <button className="btn-secondary !px-2 !py-1 !text-xs" onClick={() => action(c, 'confirm')}>Confirmar</button>
                <button className="btn-secondary !px-2 !py-1 !text-xs" onClick={() => action(c, 'run')}><Play size={12} /> Ejecutar</button>
                <button className="btn-secondary !px-2 !py-1 !text-xs" onClick={() => action(c, 'pause')}><Pause size={12} /> Pausar</button>
                <button className="btn-secondary !px-2 !py-1 !text-xs" onClick={() => action(c, 'resume')}>Reanudar</button>
                <button className="btn-secondary !px-2 !py-1 !text-xs" onClick={() => action(c, 'duplicate')}><Copy size={12} /> Duplicar</button>
                <button className="btn-danger !px-2 !py-1 !text-xs" onClick={async () => { await api.delete(`/campaigns/${c.id}`); await load() }}><Trash2 size={12} /></button>
              </div>
            </div>
          ))}
        </div>
      )}

      <Modal open={!!editing} onClose={() => setEditing(null)} title={editId ? 'Editar campana' : 'Nueva campana'} wide>
        {editing && (
          <div className="space-y-5">
            <div className="grid gap-4 sm:grid-cols-2">
              <div><label className="label">Nombre</label><input className="input" value={editing.name} onChange={e => setEditing({ ...editing, name: e.target.value })} /></div>
              <div><label className="label">Descripcion</label><input className="input" value={editing.description} onChange={e => setEditing({ ...editing, description: e.target.value })} /></div>
              <div><label className="label">Intervalo entre envios (ms)</label><input type="number" min={500} className="input" value={editing.intervalMs} onChange={e => setEditing({ ...editing, intervalMs: Number(e.target.value) })} /></div>
              <div><label className="label">Tamano de lote</label><input type="number" min={1} max={25} className="input" value={editing.batchSize} onChange={e => setEditing({ ...editing, batchSize: Number(e.target.value) })} /></div>
            </div>
            <label className="flex items-center gap-2 text-sm text-slate-300"><input type="checkbox" className="accent-brand-500" checked={editing.requireConfirmation} onChange={e => setEditing({ ...editing, requireConfirmation: e.target.checked })} /> Requiere confirmacion antes de ejecutar</label>
            <div><label className="label">Grupos destinatarios</label><GroupPicker selected={editing.groupJids} onChange={jids => setEditing({ ...editing, groupJids: jids })} /></div>
            <div><label className="label">Fotografias y captions (vista previa y caption con IA)</label><ItemsEditor items={editing.items} campaignName={editing.name} onChange={items => setEditing({ ...editing, items })} /></div>
            <ScheduleFields value={editing.schedule} onChange={schedule => setEditing({ ...editing, schedule })} />
            <button className="btn-primary" onClick={save} disabled={!editing.name.trim()}>Guardar campana</button>
          </div>
        )}
      </Modal>

      <Modal open={!!detail} onClose={() => setDetail(null)} title={detail?.name ?? 'Campana'} wide>
        {detail && (
          <div className="space-y-4">
            <p className="text-sm text-slate-400">{detail.description || 'Sin descripcion'}</p>
            {detail.frequency === 'cron' && <p className="text-sm text-sky-300">CRON: <code>{detail.cronExpression}</code></p>}
            <div className="flex flex-wrap gap-2">
              {detail.requireConfirmation && !detail.confirmedAt && <button className="btn-primary" onClick={() => action(detail, 'confirm')}>Confirmar campana</button>}
              <button className="btn-secondary" onClick={() => action(detail, 'run')}>Ejecutar ahora</button>
              <button className="btn-secondary" onClick={() => action(detail, 'activate')}>Activar programacion</button>
              <button className="btn-secondary" onClick={() => action(detail, 'complete')}>Marcar completada</button>
            </div>
            <h3 className="font-medium text-slate-200">Elementos</h3>
            <ItemList campaign={detail} />
            <h3 className="font-medium text-slate-200">Publicaciones</h3>
            <div className="space-y-1">
              {detail.posts?.map(p => (
                <div key={p.id} className="flex justify-between rounded-lg bg-surface-900 p-2 text-sm">
                  <span className="truncate text-slate-300">{p.caption || p.id}</span>
                  <StatusBadge status={p.status} />
                </div>
              ))}
              {!detail.posts?.length && <p className="text-sm text-slate-500">Sin publicaciones.</p>}
            </div>
          </div>
        )}
      </Modal>
    </div>
  )
}

function MediaThumb({ mediaId, assets }: { mediaId?: string | null; assets: MediaAsset[] }) {
  const asset = assets.find(a => a.id === mediaId)
  if (!asset) {
    return <div className="grid h-12 w-16 shrink-0 place-items-center rounded-md border border-dashed border-white/10 text-[10px] text-slate-600">Sin foto</div>
  }
  return asset.kind === 'image'
    ? <img src={mediaUrl(asset.id)} alt={asset.name} className="h-12 w-16 shrink-0 rounded-md object-cover" />
    : <div className="grid h-12 w-16 shrink-0 place-items-center rounded-md bg-surface-800 text-[10px] text-slate-400">Video</div>
}

function ItemList({ campaign }: { campaign: Campaign }) {
  const [assets, setAssets] = useState<MediaAsset[]>([])
  useEffect(() => { void api.get<MediaAsset[]>('/media').then(setAssets).catch(() => undefined) }, [])
  return (
    <div className="space-y-1">
      {campaign.items?.map((item, i) => (
        <div key={item.id} className="flex items-center gap-3 rounded-lg bg-surface-900 p-2">
          <MediaThumb mediaId={item.mediaId} assets={assets} />
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm text-slate-200">{i + 1}. {assets.find(a => a.id === item.mediaId)?.name ?? 'Sin archivo'}</p>
            <p className="truncate text-xs text-slate-500">{item.caption || 'Sin caption'}</p>
          </div>
        </div>
      ))}
      {!campaign.items?.length && <p className="text-sm text-slate-500">Sin elementos.</p>}
    </div>
  )
}

function ItemsEditor({ items, onChange, campaignName }: { items: Draft['items']; onChange: (items: Draft['items']) => void; campaignName: string }) {
  const [asset, setAsset] = useState<MediaAsset[]>([])
  useEffect(() => { void api.get<MediaAsset[]>('/media').then(setAsset).catch(() => undefined) }, [])
  const [pickerOpen, setPickerOpen] = useState(false)
  const [busy, setBusy] = useState<number | null>(null)
  const [aiError, setAiError] = useState<string | null>(null)

  const generate = async (index: number) => {
    const item = items[index]
    if (!item?.mediaId) return
    setBusy(index); setAiError(null)
    try {
      const result = await api.post<{ caption: string; warning?: string | null }>('/ai/captions/generate', {
        mediaId: item.mediaId,
        campaignName,
      })
      onChange(items.map((x, j) => j === index ? { ...x, caption: result.caption } : x))
      if (result.warning) setAiError(result.warning)
    } catch (e) { setAiError(String(e)) }
    finally { setBusy(null) }
  }

  const generateAll = async () => {
    for (let i = 0; i < items.length; i++) if (items[i].mediaId) await generate(i)
  }

  return (
    <div className="space-y-2">
      <p className="text-xs text-slate-500">Vista previa de cada imagen y caption sugerido por NVIDIA (siempre editable antes de guardar).</p>
      {aiError && <p className="text-xs text-rose-300">{aiError}</p>}
      {items.map((item, i) => {
        const selectedAsset = asset.find(a => a.id === item.mediaId)
        return (
          <div key={i} className="grid gap-2 rounded-lg border border-white/5 bg-surface-900 p-2 sm:grid-cols-[64px_1fr_2fr_auto] sm:items-center">
            <MediaThumb mediaId={item.mediaId} assets={asset} />
            <div className="min-w-0">
              <select className="input" value={item.mediaId} onChange={e => onChange(items.map((x, j) => j === i ? { ...x, mediaId: e.target.value } : x))}>
                <option value="">Seleccionar archivo</option>
                {asset.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}
              </select>
              <p className="mt-1 truncate text-[10px] text-slate-500">{selectedAsset ? `${selectedAsset.width ?? '?'}x${selectedAsset.height ?? '?'} · ${(selectedAsset.size / 1024).toFixed(0)} KB` : 'Sin archivo seleccionado'}</p>
            </div>
            <div className="space-y-1">
              <input className="input" placeholder="Caption de este elemento" value={item.caption} onChange={e => onChange(items.map((x, j) => j === i ? { ...x, caption: e.target.value } : x))} />
              <button className="btn-secondary !px-2 !py-1 !text-[10px]" disabled={!item.mediaId || busy !== null} onClick={() => void generate(i)}>
                <Sparkles size={12} /> {busy === i ? 'Generando...' : 'Generar caption con IA'}
              </button>
            </div>
            <button className="btn-danger !px-2" title="Quitar elemento" onClick={() => onChange(items.filter((_, j) => j !== i))}><Trash2 size={14} /></button>
          </div>
        )
      })}
      <div className="flex flex-wrap gap-2">
        <button className="btn-secondary" onClick={() => onChange([...items, { mediaId: '', caption: '' }])}><Plus size={15} /> Anadir elemento</button>
        <button className="btn-secondary" onClick={() => setPickerOpen(!pickerOpen)}><ImagePlus size={15} /> Importar desde biblioteca / PC</button>
        <button className="btn-primary" disabled={!items.some(i => i.mediaId) || busy !== null} onClick={() => void generateAll()}><Sparkles size={15} /> Generar todos los captions</button>
      </div>
      {pickerOpen && (
        <div className="rounded-xl border border-white/10 bg-surface-800 p-3">
          <p className="mb-2 text-xs text-slate-400">Selecciona una o varias fotos; se anadiran como elementos con vista previa.</p>
          <MediaPicker selected={[]} onChange={ids => {
            if (ids.length) {
              onChange([...items, ...ids.map(id => ({ mediaId: id, caption: '' }))])
              setPickerOpen(false)
            }
          }} />
        </div>
      )}
      <Megaphone className="hidden" />
    </div>
  )
}

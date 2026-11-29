import { useEffect, useRef, useState } from 'react'
import { Check, ImagePlus, Plus, Search, UploadCloud } from 'lucide-react'
import { api, mediaUrl } from '../api'
import type { Group, MediaAsset } from '../types'
import { Skeleton } from './Common'

export interface ScheduleValue {
  mode: 'immediate' | 'scheduled'
  scheduledAt: string
  frequency: 'once' | 'daily' | 'weekly' | 'custom' | 'cron'
  daysOfWeek: number[]
  timesOfDay: string[]
  cronExpression: string
  recoveryPolicy: 'skip' | 'run_once' | 'run_all'
}

export const emptySchedule: ScheduleValue = {
  mode: 'immediate', scheduledAt: '', frequency: 'once',
  daysOfWeek: [], timesOfDay: ['09:00'], cronExpression: '0 9 * * 1-5', recoveryPolicy: 'skip',
}

const DAYS = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb']

/** Normaliza 24 h (09:00) y 12 h (9:00 AM) a HH:mm. Devuelve null si no es válida. */
function normalizeTime(input: string): string | null {
  const value = input.trim()
  const meridiem = value.match(/^(\d{1,2}):(\d{2})\s*(AM|PM)$/i)
  if (meridiem) {
    let hour = Number(meridiem[1])
    const minute = Number(meridiem[2])
    if (hour < 1 || hour > 12 || minute > 59) return null
    hour %= 12
    if (meridiem[3].toUpperCase() === 'PM') hour += 12
    return `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`
  }
  const plain = value.match(/^(\d{1,2}):(\d{2})$/)
  if (!plain) return null
  const hour = Number(plain[1])
  const minute = Number(plain[2])
  if (hour > 23 || minute > 59) return null
  return `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`
}

export function ScheduleFields({ value, onChange }: { value: ScheduleValue; onChange: (v: ScheduleValue) => void }) {
  const set = (patch: Partial<ScheduleValue>) => onChange({ ...value, ...patch })
  const [newTime, setNewTime] = useState('')
  const [timeError, setTimeError] = useState<string | null>(null)

  const addTime = () => {
    const normalized = normalizeTime(newTime)
    if (!normalized) {
      setTimeError('Usa HH:mm (24 h) o 9:00 AM / 1:30 PM')
      return
    }
    if (!value.timesOfDay.includes(normalized)) set({ timesOfDay: [...value.timesOfDay, normalized].sort() })
    setNewTime('')
    setTimeError(null)
  }

  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <div>
        <label className="label">Modalidad</label>
        <select className="input" value={value.mode} onChange={e => set({ mode: e.target.value as ScheduleValue['mode'] })}>
          <option value="immediate">Enviar ahora</option>
          <option value="scheduled">Programar</option>
        </select>
      </div>
      {value.mode === 'scheduled' && (
        <div>
          <label className="label">Fecha y hora (para frecuencia única)</label>
          <input type="datetime-local" className="input" value={value.scheduledAt} onChange={e => set({ scheduledAt: e.target.value })} />
        </div>
      )}
      {value.mode === 'scheduled' && (
        <>
          <div>
            <label className="label">Frecuencia</label>
            <select className="input" value={value.frequency} onChange={e => set({ frequency: e.target.value as ScheduleValue['frequency'] })}>
              <option value="once">Una vez</option>
              <option value="daily">Todos los días</option>
              <option value="weekly">Semanal</option>
              <option value="custom">Días personalizados</option>
              <option value="cron">Personalizada (expresión CRON)</option>
            </select>
          </div>
          {value.frequency === 'cron' ? (
            <div className="sm:col-span-2">
              <label className="label">Expresión CRON (minuto hora día mes díaSemana)</label>
              <input
                className={`input font-mono ${value.cronExpression.trim().split(/\s+/).length !== 5 ? '!border-rose-500' : ''}`}
                value={value.cronExpression}
                onChange={e => set({ cronExpression: e.target.value })}
                placeholder="0 9 * * 1-5"
              />
              <p className="mt-1 text-xs text-slate-500">
                Ejemplos: <code className="text-slate-300">0 9 * * 1-5</code> lun–vie 09:00 ·
                <code className="text-slate-300"> 0 12 * * 1,3,5</code> lun/mié/vie 12:00 ·
                <code className="text-slate-300"> */15 * * * *</code> cada 15 min. Zona horaria local del PC.
              </p>
            </div>
          ) : value.frequency === 'once' ? null : (
            <div className="sm:col-span-2">
              <label className="label">Horarios de envío (se añaden uno por uno)</label>
              <div className="flex gap-2">
                <input
                  className={`input ${timeError ? '!border-rose-500' : ''}`}
                  value={newTime}
                  onChange={e => { setNewTime(e.target.value); setTimeError(null) }}
                  onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); addTime() } }}
                  placeholder="09:00 o 9:00 AM"
                />
                <button className="btn-secondary whitespace-nowrap" type="button" onClick={addTime}><Plus size={15} /> Añadir horario</button>
              </div>
              {timeError && <p className="mt-1 text-xs text-rose-300">{timeError}</p>}
              <p className="mt-1 text-xs text-slate-500">Se aceptan 24 h (09:00, 18:00) y 12 h (9:00 AM, 1:30 PM). Se guardan normalizados a 24 h.</p>
              <div className="mt-2 flex flex-wrap gap-2">
                {value.timesOfDay.map(time => (
                  <span key={time} className="badge bg-brand-500/20 text-brand-300">
                    {time}
                    <button type="button" className="ml-1 text-brand-200 hover:text-white" onClick={() => set({ timesOfDay: value.timesOfDay.filter(t => t !== time) })}>✕</button>
                  </span>
                ))}
                {!value.timesOfDay.length && <span className="text-xs text-slate-500">Sin horarios añadidos; se usa 09:00 por defecto.</span>}
              </div>
            </div>
          )}
          {(value.frequency === 'weekly' || value.frequency === 'custom') && (
            <div className="sm:col-span-2">
              <label className="label">Días de la semana</label>
              <div className="flex flex-wrap gap-2">
                {DAYS.map((day, i) => (
                  <button key={day} onClick={() => set({ daysOfWeek: value.daysOfWeek.includes(i) ? value.daysOfWeek.filter(d => d !== i) : [...value.daysOfWeek, i] })}
                    className={`badge ${value.daysOfWeek.includes(i) ? 'bg-brand-500/25 text-brand-300' : 'bg-white/5 text-slate-400'}`}>{day}</button>
                ))}
              </div>
            </div>
          )}
          <div className="sm:col-span-2">
            <label className="label">Si el PC estuvo apagado</label>
            <select className="input" value={value.recoveryPolicy} onChange={e => set({ recoveryPolicy: e.target.value as ScheduleValue['recoveryPolicy'] })}>
              <option value="skip">Omitir atrasadas y ejecutar la próxima</option>
              <option value="run_once">Ejecutar una sola vez</option>
              <option value="run_all">Ejecutar todas (máx. 50)</option>
            </select>
          </div>
        </>
      )}
    </div>
  )
}

export function MediaPicker({ selected, onChange, kind, captions, onCaptionChange }: {
  selected: string[]; onChange: (ids: string[]) => void; kind?: 'image' | 'video';
  captions?: Record<string, string>; onCaptionChange?: (id: string, text: string) => void
}) {
  const [assets, setAssets] = useState<MediaAsset[]>([])
  const [loading, setLoading] = useState(true)
  const [search, setSearch] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [uploading, setUploading] = useState(false)
  const fileRef = useRef<HTMLInputElement>(null)

  const load = async () => {
    setLoading(true)
    try { setAssets(await api.get<MediaAsset[]>(`/media${kind ? `?kind=${kind}` : ''}`)) } catch (e) { setError(String(e)) }
    finally { setLoading(false) }
  }
  useEffect(() => { void load() }, [kind])

  const upload = async (files: FileList | File[]) => {
    const list = Array.from(files)
    if (!list.length) return
    setUploading(true); setError(null)
    try {
      const result = await api.upload<{ assets: MediaAsset[] }>(list)
      setAssets(prev => [...result.assets, ...prev])
      onChange([...new Set([...selected, ...result.assets.map(a => a.id)])])
    } catch (e) { setError(String(e)) }
    finally { setUploading(false); if (fileRef.current) fileRef.current.value = '' }
  }

  const visible = assets.filter(a => !search || a.name.toLowerCase().includes(search.toLowerCase()))

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative flex-1">
          <Search className="absolute left-3 top-2.5 text-slate-500" size={15} />
          <input className="input pl-9" placeholder="Buscar en biblioteca..." value={search} onChange={e => setSearch(e.target.value)} />
        </div>
        <button className="btn-secondary" onClick={() => fileRef.current?.click()} disabled={uploading}><UploadCloud size={16} /> {uploading ? 'Importando...' : 'Importar archivos'}</button>
        <input ref={fileRef} type="file" multiple accept={kind === 'video' ? 'video/*' : kind === 'image' ? 'image/*' : 'image/*,video/*'} hidden onChange={e => e.target.files && void upload(e.target.files)} />
      </div>
      {error && <p className="text-sm text-rose-300">{error}</p>}
      {loading && (
        <div className="grid grid-cols-3 gap-2 rounded-xl border border-white/10 p-2 sm:grid-cols-5">
          {Array.from({ length: 10 }).map((_, i) => <Skeleton key={i} className="h-24 w-full" />)}
        </div>
      )}
      <div
        className={loading ? 'hidden' : 'grid max-h-72 grid-cols-3 gap-2 overflow-y-auto rounded-xl border border-dashed border-white/10 p-2 sm:grid-cols-5'}
        onDragOver={e => e.preventDefault()}
        onDrop={e => { e.preventDefault(); void upload(e.dataTransfer.files) }}
      >
        {visible.map(a => {
          const active = selected.includes(a.id)
          return (
            <div key={a.id} className={`relative cursor-pointer overflow-hidden rounded-lg border-2 ${active ? 'border-brand-500' : 'border-transparent'}`} onClick={() => onChange(active ? selected.filter(x => x !== a.id) : [...selected, a.id])}>
              {a.kind === 'image'
                ? <img src={mediaUrl(a.id)} alt={a.name} className="h-20 w-full object-cover" />
                : <div className="grid h-20 w-full place-items-center bg-surface-900 text-xs text-slate-400">Vídeo</div>}
              {active && <span className="absolute right-1 top-1 grid h-5 w-5 place-items-center rounded-full bg-brand-500 text-white"><Check size={12} /></span>}
              <p className="truncate bg-black/50 px-1 text-[10px] text-slate-300">{a.name}</p>
            </div>
          )
        })}
        {!visible.length && <div className="col-span-full flex flex-col items-center gap-2 py-8 text-slate-500"><ImagePlus size={24} /><p className="text-xs">Arrastra archivos aquí o importa desde tu PC</p></div>}
      </div>
      {onCaptionChange && selected.length > 0 && (
        <div className="space-y-2">
          <p className="label">Caption por archivo</p>
          {selected.map(id => {
            const asset = assets.find(a => a.id === id)
            return (
              <div key={id}>
                <p className="mb-1 truncate text-xs text-slate-400">{asset?.name ?? id}</p>
                <textarea className="input min-h-[64px]" value={captions?.[id] ?? ''} placeholder="Escribe el caption para esta fotografía..." onChange={e => onCaptionChange(id, e.target.value)} />
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}

export function GroupPicker({ selected, onChange }: { selected: string[]; onChange: (jids: string[]) => void }) {
  const [groups, setGroups] = useState<Group[]>([])
  const [loading, setLoading] = useState(true)
  const [search, setSearch] = useState('')
  useEffect(() => {
    void Promise.all([
      api.get<Group[]>('/groups'),
      api.get<{ jids: string[] }>('/groups/selection'),
    ]).then(([list, saved]) => {
      setGroups(list)
      if (!selected.length && saved.jids.length) onChange(saved.jids.filter(jid => list.some(g => g.jid === jid)))
    }).catch(() => undefined).finally(() => setLoading(false))
  }, [])
  const visible = groups.filter(g => !search || g.subject.toLowerCase().includes(search.toLowerCase()) || g.jid.includes(search))
  return (
    <div className="space-y-2">
      <div className="relative">
        <Search className="absolute left-3 top-2.5 text-slate-500" size={15} />
        <input className="input pl-9" placeholder="Buscar grupos..." value={search} onChange={e => setSearch(e.target.value)} />
      </div>
      <div className="mb-2 flex gap-2">
        <button className="btn-secondary !py-1 !text-xs" onClick={() => onChange([...new Set([...selected, ...visible.map(g => g.jid)])])}>Seleccionar visibles</button>
        <button className="btn-secondary !py-1 !text-xs" onClick={() => onChange([])}>Limpiar</button>
      </div>
      {loading && <div className="space-y-2 rounded-xl border border-white/5 bg-surface-900 p-2">{Array.from({ length: 6 }).map((_, i) => <Skeleton key={i} className="h-7 w-full" />)}</div>}
      <div className={`${loading ? 'hidden' : ''} max-h-56 space-y-1 overflow-y-auto rounded-xl border border-white/5 bg-surface-900 p-2`}>
        {visible.map(g => (
          <label key={g.jid} className="flex cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 text-sm hover:bg-white/5">
            <input type="checkbox" className="accent-brand-500" checked={selected.includes(g.jid)} onChange={() => onChange(selected.includes(g.jid) ? selected.filter(x => x !== g.jid) : [...selected, g.jid])} />
            <span className="flex-1 truncate text-slate-200">{g.customName || g.subject}</span>
            <span className="text-xs text-slate-600">{g.participants}</span>
          </label>
        ))}
        {!visible.length && <p className="p-3 text-center text-xs text-slate-500">No hay grupos. Sincrónizalos en la pestaña Grupos.</p>}
      </div>
      <p className="text-xs text-slate-500">{selected.length} grupos seleccionados</p>
    </div>
  )
}

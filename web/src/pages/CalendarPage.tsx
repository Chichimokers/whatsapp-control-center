import { useEffect, useState } from 'react'
import { CalendarDays, Pencil, RefreshCw } from 'lucide-react'
import { api } from '../api'
import type { Post } from '../types'
import { ErrorBox, formatDate, GridSkeleton, Modal, StatusBadge } from '../components/Common'
import { ScheduleFields, type ScheduleValue } from '../components/Pickers'
import { useEvents } from '../hooks/useEvents'

function toLocalInput(value?: string | null) {
  if (!value) return ''
  const date = new Date(value)
  return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16)
}

function fromPost(p: Post): ScheduleValue {
  return {
    mode: 'scheduled',
    scheduledAt: toLocalInput(p.scheduledAt),
    frequency: p.frequency as ScheduleValue['frequency'],
    daysOfWeek: p.daysOfWeek ?? [],
    timesOfDay: p.timesOfDay?.length ? p.timesOfDay : ['09:00'],
    cronExpression: p.cronExpression ?? '0 9 * * 1-5',
    recoveryPolicy: (p.recoveryPolicy ?? 'skip') as ScheduleValue['recoveryPolicy'],
  }
}

export function CalendarPage() {
  const [posts, setPosts] = useState<Post[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [editing, setEditing] = useState<{ post: Post; schedule: ScheduleValue } | null>(null)
  const [saving, setSaving] = useState(false)

  const load = async () => {
    try { setPosts(await api.get<Post[]>('/scheduler/posts')) }
    catch (e) { setError(String(e)) }
    finally { setLoading(false) }
  }
  useEffect(() => { void load() }, [])
  useEvents(event => {
    if (['schedule.created', 'schedule.updated', 'schedule.enqueued', 'post.updated', 'job.updated', 'job.started', 'queue.paused'].includes(event.type)) void load()
  })

  const endpoint = (p: Post) => p.kind.startsWith('status_') ? `/status/${p.id}/schedule` : `/posts/${p.id}/schedule`

  const patch = async (p: Post, body: object) => {
    try {
      await api.patch(endpoint(p), body)
      await load()
    } catch (e) { setError(String(e)) }
  }

  const save = async () => {
    if (!editing) return
    setSaving(true); setError(null)
    try {
      const s = editing.schedule
      await api.patch(endpoint(editing.post), {
        enabled: editing.post.enabled,
        scheduledAt: s.scheduledAt ? new Date(s.scheduledAt).toISOString() : undefined,
        frequency: s.frequency,
        daysOfWeek: s.daysOfWeek,
        timesOfDay: s.timesOfDay,
        cronExpression: s.frequency === 'cron' ? s.cronExpression : null,
        recoveryPolicy: s.recoveryPolicy,
      })
      setEditing(null)
      await load()
    } catch (e) { setError(String(e)) }
    finally { setSaving(false) }
  }

  const kindLabel = (kind: string) => kind.startsWith('status_') ? `Estado ${kind.replace('status_', '')}` : 'Grupos'

  return (
    <div className="space-y-6">
      <div className="flex items-end justify-between">
        <div><h1 className="title">Calendario</h1><p className="subtitle">Programaciones persistentes en SQLite. Editar una tarea recalcula su próxima ejecución al instante.</p></div>
        <button className="btn-secondary" onClick={async () => { await api.post('/scheduler/tick'); await load() }}><RefreshCw size={16} /> Evaluar ahora</button>
      </div>
      <ErrorBox error={error} />
      {loading ? <GridSkeleton count={4} /> : posts.length === 0 ? (
        <div className="card"><p className="py-10 text-center text-sm text-slate-500">No hay tareas programadas. Prográmalas desde Publicaciones o Estados.</p></div>
      ) : (
        <div className="grid gap-4 lg:grid-cols-2">
          {posts.map(p => (
            <div key={p.id} className="card space-y-3">
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-2">
                  <CalendarDays size={17} className="text-brand-400" />
                  <div>
                    <p className="font-medium text-slate-100">{p.caption || p.captions?.find(Boolean) || kindLabel(p.kind)}</p>
                    <p className="text-xs text-slate-500">{kindLabel(p.kind)} · {p.mediaIds.length} archivo(s)</p>
                  </div>
                </div>
                <StatusBadge status={p.enabled ? p.status : 'paused'} />
              </div>
              <div className="grid grid-cols-2 gap-2 text-sm">
                <div className="rounded-lg bg-surface-900 p-2"><p className="label">Próxima ejecución</p><p className="text-slate-200">{formatDate(p.nextRunAt)}</p></div>
                <div className="rounded-lg bg-surface-900 p-2"><p className="label">Frecuencia</p><p className="text-slate-200">{p.frequency === 'cron' ? <code className="text-xs">{p.cronExpression}</code> : `${p.frequency} · ${p.timesOfDay.join(', ') || '09:00'}`}</p></div>
                <div className="rounded-lg bg-surface-900 p-2"><p className="label">Días</p><p className="text-slate-200">{p.daysOfWeek.length ? p.daysOfWeek.join(', ') : 'Todos'}</p></div>
                <div className="rounded-lg bg-surface-900 p-2"><p className="label">Recuperación</p><p className="text-slate-200">{p.recoveryPolicy}</p></div>
              </div>
              <div className="flex flex-wrap gap-2">
                <button className="btn-secondary !py-1 !text-xs" onClick={() => patch(p, { enabled: !p.enabled })}>{p.enabled ? 'Desactivar' : 'Activar'}</button>
                <button className="btn-primary !py-1 !text-xs" onClick={() => setEditing({ post: p, schedule: fromPost(p) })}><Pencil size={12} /> Editar programación</button>
              </div>
            </div>
          ))}
        </div>
      )}

      <Modal open={!!editing} onClose={() => setEditing(null)} title="Editar programación" wide>
        {editing && (
          <div className="space-y-5">
            <p className="text-sm text-slate-400">
              {kindLabel(editing.post.kind)} · {editing.post.mediaIds.length} archivo(s). Los cambios se aplican de inmediato: se descartan los huecos de la programación anterior y se recalcula la próxima ejecución.
            </p>
            <ScheduleFields value={editing.schedule} onChange={schedule => setEditing({ ...editing, schedule })} />
            <div className="flex flex-wrap gap-2">
              <button className="btn-primary" disabled={saving} onClick={save}>{saving ? 'Guardando...' : 'Guardar y aplicar ahora'}</button>
              <button className="btn-secondary" onClick={() => setEditing(null)}>Cancelar</button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  )
}

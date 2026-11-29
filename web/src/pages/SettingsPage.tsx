import { useEffect, useState } from 'react'
import { Pause, Play, RefreshCw } from 'lucide-react'
import { api } from '../api'
import { ErrorBox, GridSkeleton, TableSkeleton } from '../components/Common'
import { useEvents } from '../hooks/useEvents'

interface QueueStats {
  queued: number; running: number; done: number; failed: number
  paused: boolean; consecutiveFailures: number
}

export function SettingsPage() {
  const [settings, setSettings] = useState<Record<string, unknown>>({})
  const [queue, setQueue] = useState<QueueStats | null>(null)
  const [jobs, setJobs] = useState<any[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [key, setKey] = useState('')
  const [value, setValue] = useState('')
  const [desktopNotify, setDesktopNotify] = useState(localStorage.getItem('wacc.desktopNotifications') === 'true')

  const load = async () => {
    try {
      const [s, q, j] = await Promise.all([
        api.get<Record<string, unknown>>('/settings'),
        api.get<QueueStats>('/queue/stats'),
        api.get<any[]>('/queue/jobs'),
      ])
      setSettings(s); setQueue(q); setJobs(j)
    } catch (e) { setError(String(e)) }
    finally { setLoading(false) }
  }
  useEffect(() => { void load() }, [])
  useEvents(event => {
    if (['job.updated', 'job.started', 'queue.paused', 'schedule.enqueued'].includes(event.type)) void load()
  })

  if (loading) {
    return <div className="space-y-6"><div className="card"><p className="title">Configuración</p></div><GridSkeleton count={2} /><TableSkeleton rows={6} cols={4} /></div>
  }

  return (
    <div className="space-y-6">
      <div><h1 className="title">Configuración</h1><p className="subtitle">Parámetros editables y control de la cola persistente.</p></div>
      <ErrorBox error={error} />

      <section className="card">
        <h2 className="mb-4 font-semibold text-white">Cola de trabajos</h2>
        {queue && (
          <div className="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-5">
            {Object.entries({ enqueued: queue.queued, running: queue.running, done: queue.done, failed: queue.failed, failures: queue.consecutiveFailures }).map(([k, v]) => (
              <div key={k} className="rounded-xl bg-surface-900 p-3 text-center"><p className="text-xs text-slate-500">{k}</p><p className="text-lg font-semibold text-white">{v}</p></div>
            ))}
          </div>
        )}
        <div className="flex gap-2">
          <button className="btn-secondary" onClick={async () => { await api.post('/queue/pause'); await load() }}><Pause size={15} /> Pausar cola</button>
          <button className="btn-secondary" onClick={async () => { await api.post('/queue/resume'); await load() }}><Play size={15} /> Reanudar cola</button>
          <button className="btn-secondary" onClick={load}><RefreshCw size={15} /> Actualizar</button>
        </div>
        <p className="mt-3 text-xs text-slate-500">La pausa automática se activa tras 5 errores consecutivos para proteger la cuenta.</p>
      </section>

      <section className="card">
        <h2 className="mb-4 font-semibold text-white">Parámetros guardados</h2>
        <div className="space-y-2">
          {Object.entries(settings).map(([k, v]) => (
            <div key={k} className="flex items-center justify-between gap-3 rounded-lg bg-surface-900 px-3 py-2 text-sm">
              <span className="font-mono text-xs text-slate-400">{k}</span>
              <span className="max-w-[60%] truncate text-slate-300">{JSON.stringify(v)}</span>
            </div>
          ))}
          {!Object.keys(settings).length && <p className="text-sm text-slate-500">Sin parámetros guardados.</p>}
        </div>
        <div className="mt-4 grid gap-2 sm:grid-cols-[1fr_1fr_auto]">
          <input className="input" placeholder="clave" value={key} onChange={e => setKey(e.target.value)} />
          <input className="input" placeholder='valor JSON (ej. 3000)' value={value} onChange={e => setValue(e.target.value)} />
          <button className="btn-secondary" onClick={async () => {
            let parsed: unknown = value
            try { parsed = JSON.parse(value) } catch { /* texto plano */ }
            await api.put(`/settings/${encodeURIComponent(key)}`, { value: parsed }); setKey(''); setValue(''); await load()
          }}>Guardar</button>
        </div>
      </section>

      <section className="card overflow-x-auto">
        <h2 className="mb-4 font-semibold text-white">Trabajos recientes</h2>
        <table className="w-full min-w-[700px] text-left text-sm">
          <thead className="text-xs uppercase text-slate-500"><tr>{['Tipo', 'Estado', 'Intentos', 'Creado', 'Error', ''].map(h => <th key={h} className="px-2 py-2">{h}</th>)}</tr></thead>
          <tbody>
            {jobs.slice(0, 40).map(j => (
              <tr key={j.id} className="border-t border-white/5">
                <td className="px-2 py-2 text-slate-300">{j.type}</td>
                <td className="px-2 py-2 text-slate-400">{j.status}</td>
                <td className="px-2 py-2 text-slate-400">{j.attempts}</td>
                <td className="px-2 py-2 text-slate-500">{new Date(j.createdAt).toLocaleString('es-ES')}</td>
                <td className="max-w-[240px] truncate px-2 py-2 text-xs text-rose-300">{j.lastError ?? ''}</td>
                <td className="px-2 py-2"><button className="text-xs text-sky-300" onClick={async () => { await api.post(`/queue/jobs/${j.id}/retry`); await load() }}>Reintentar</button></td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <section className="card">
        <h2 className="mb-2 font-semibold text-white">Notificaciones del navegador</h2>
        <p className="mb-4 text-sm text-slate-400">Además de los avisos en pantalla, puedes recibir notificaciones del sistema cuando se envíen publicaciones, se pause la cola o falle un trabajo.</p>
        <label className="flex items-center gap-2 text-sm text-slate-300">
          <input
            type="checkbox"
            className="accent-brand-500"
            checked={desktopNotify}
            onChange={async e => {
              const enabled = e.target.checked
              if (enabled && 'Notification' in window && Notification.permission !== 'granted') {
                await Notification.requestPermission()
              }
              localStorage.setItem('wacc.desktopNotifications', String(enabled))
              setDesktopNotify(enabled)
            }}
          />
          Activar notificaciones del navegador
        </label>
      </section>
    </div>
  )
}

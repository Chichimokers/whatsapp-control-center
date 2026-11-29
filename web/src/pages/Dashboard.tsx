import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  CalendarClock, CheckCircle2, Clock3, FolderOpen, Image as ImageIcon,
  MessageCircle, Send, Users, XCircle,
} from 'lucide-react'
import { api } from '../api'
import { useEvents } from '../hooks/useEvents'
import type { DashboardData } from '../types'
import { ErrorBox, formatDate, GridSkeleton, StatusBadge } from '../components/Common'

export function Dashboard() {
  const [data, setData] = useState<DashboardData | null>(null)
  const [error, setError] = useState<string | null>(null)
  const load = () => api.get<DashboardData>('/dashboard').then(setData).catch(e => setError(String(e)))
  useEffect(() => { void load() }, [])

  useEvents(event => {
    if (['session.status', 'job.updated', 'post.updated', 'history.created', 'groups.synced', 'queue.paused'].includes(event.type)) {
      void load()
    }
  })

  if (error) return <div className="card"><ErrorBox error={error} /></div>
  if (!data) return <div className="space-y-6"><div className="card"><p className="title">Dashboard</p></div><GridSkeleton count={8} /></div>

  const cards = [
    { label: 'Estado de conexión', value: data.session.state, icon: MessageCircle, to: '/whatsapp', badge: true },
    { label: 'Grupos', value: data.groups, icon: Users, to: '/grupos' },
    { label: 'Publicaciones', value: data.posts, icon: Send, to: '/publicaciones' },
    { label: 'Pendientes', value: data.pendingPosts, icon: Clock3, to: '/calendario' },
    { label: 'Estados programados', value: data.statusScheduled, icon: ImageIcon, to: '/estados' },
    { label: 'En cola', value: data.queue.queued, icon: CalendarClock, to: '/configuracion' },
    { label: 'Enviados', value: data.history.sent, icon: CheckCircle2, to: '/historial' },
    { label: 'Fallidos', value: data.history.failed, icon: XCircle, to: '/historial' },
  ]

  return (
    <div className="space-y-6">
      <div>
        <h1 className="title">Dashboard</h1>
        <p className="subtitle">Resumen en tiempo real de tu centro de control local.</p>
      </div>

      <div className="grid-cards">
        {cards.map(({ label, value, icon: Icon, to, badge }) => (
          <Link key={label} to={to} className="card transition-colors hover:border-brand-500/40">
            <div className="mb-3 flex items-center justify-between">
              <span className="text-sm text-slate-400">{label}</span>
              <Icon size={18} className="text-brand-400" />
            </div>
            {badge ? <StatusBadge status={String(value)} /> : <p className="text-3xl font-semibold text-white">{value}</p>}
          </Link>
        ))}
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <section className="card">
          <div className="mb-4 flex items-center justify-between"><h2 className="font-semibold text-white">Últimas operaciones</h2><Link to="/historial" className="text-xs text-brand-400">Ver todo →</Link></div>
          <div className="space-y-2">
            {data.recent.map(entry => (
              <div key={entry.id} className="flex items-center justify-between gap-3 rounded-lg bg-surface-900 px-3 py-2">
                <div className="min-w-0">
                  <p className="truncate text-sm text-slate-200">{entry.group?.subject ?? entry.recipient ?? entry.kind}</p>
                  <p className="text-xs text-slate-500">{formatDate(entry.at)} · {entry.kind}</p>
                </div>
                <StatusBadge status={entry.result} />
              </div>
            ))}
            {!data.recent.length && <p className="py-6 text-center text-sm text-slate-500">Aún no hay operaciones.</p>}
          </div>
        </section>

        <section className="card">
          <div className="mb-4 flex items-center justify-between"><h2 className="font-semibold text-white">Próximas tareas</h2><Link to="/calendario" className="text-xs text-brand-400">Calendario →</Link></div>
          <div className="space-y-2">
            {data.upcoming.map(task => (
              <div key={task.id} className="flex items-center justify-between gap-3 rounded-lg bg-surface-900 px-3 py-2">
                <div className="min-w-0">
                  <p className="truncate text-sm text-slate-200">{task.caption || task.kind}</p>
                  <p className="text-xs text-slate-500">{task.recipients} destinatarios</p>
                </div>
                <span className="whitespace-nowrap text-xs text-sky-300">{formatDate(task.nextRunAt)}</span>
              </div>
            ))}
            {!data.upcoming.length && <p className="py-6 text-center text-sm text-slate-500">No hay tareas programadas.</p>}
          </div>
          <div className="mt-4 flex items-center gap-4 border-t border-white/5 pt-4 text-xs text-slate-500">
            <span className="flex items-center gap-1"><FolderOpen size={14} /> {data.media.total} archivos</span>
            <span>{data.media.images} fotos · {data.media.videos} vídeos</span>
            {data.queue.paused && <span className="text-rose-300">Cola pausada</span>}
          </div>
        </section>
      </div>
    </div>
  )
}

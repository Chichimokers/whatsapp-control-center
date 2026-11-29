import { useState, type ReactNode } from 'react'
import { NavLink } from 'react-router-dom'
import {
  Bell, Bot, CalendarDays, FolderOpen, History, Image, LayoutDashboard, Megaphone,
  Menu, MessageCircle, MessagesSquare, Package, Send, Settings, SlidersHorizontal, Users, X,
} from 'lucide-react'
import { useEffect } from 'react'
import { api } from '../api'
import { useEvents } from '../hooks/useEvents'
import type { AppEvent, SessionStatus } from '../types'
import { StatusBadge } from './Common'

const nav = [
  { to: '/', label: 'Dashboard', icon: LayoutDashboard },
  { to: '/whatsapp', label: 'WhatsApp', icon: MessageCircle },
  { to: '/grupos', label: 'Grupos', icon: Users },
  { to: '/publicaciones', label: 'Publicaciones', icon: Send },
  { to: '/estados', label: 'Estados', icon: Image },
  { to: '/campanas', label: 'Campañas', icon: Megaphone },
  { to: '/calendario', label: 'Calendario', icon: CalendarDays },
  { to: '/biblioteca', label: 'Biblioteca', icon: FolderOpen },
  { to: '/historial', label: 'Historial', icon: History },
  { to: '/configuracion', label: 'Configuración', icon: Settings },
  { to: '/ai', label: 'IA · Dashboard', icon: Bot },
  { to: '/ai/productos', label: 'IA · Productos', icon: Package },
  { to: '/ai/conversaciones', label: 'IA · Conversaciones', icon: MessagesSquare },
  { to: '/ai/configuracion', label: 'IA · Configuración', icon: SlidersHorizontal },
]

export function Layout({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false)
  const [session, setSession] = useState<SessionStatus>({ state: 'connecting' })
  const [notifications, setNotifications] = useState<AppEvent[]>([])
  const [unread, setUnread] = useState(0)
  const [showNotifications, setShowNotifications] = useState(false)
  const refresh = () => api.get<SessionStatus>('/session/status').then(setSession).catch(() => undefined)

  useEffect(() => { void refresh() }, [])
  useEvents(event => {
    if (event.type === 'session.status') setSession(event.data)
    if (['post.updated', 'job.updated', 'job.started', 'queue.paused', 'session.status', 'groups.synced', 'ai.reply', 'ai.handoff', 'schedule.created', 'schedule.enqueued', 'schedule.updated'].includes(event.type)) {
      setNotifications(prev => [event, ...prev].slice(0, 50))
      if (!showNotifications) setUnread(n => n + 1)
    }
  })

  return (
    <div className="min-h-screen bg-surface-950">
      {open && <div className="fixed inset-0 z-30 bg-black/60 lg:hidden" onClick={() => setOpen(false)} />}
      <aside className={`fixed inset-y-0 left-0 z-40 flex w-64 flex-col border-r border-white/5 bg-surface-900 transition-transform lg:translate-x-0 ${open ? 'translate-x-0' : '-translate-x-full'}`}>
        <div className="flex h-16 items-center gap-3 border-b border-white/5 px-5">
          <div className="grid h-9 w-9 place-items-center rounded-xl bg-brand-500/15 text-brand-400"><MessageCircle size={19} /></div>
          <div>
            <p className="text-sm font-semibold text-white">WhatsApp</p>
            <p className="text-xs text-slate-500">Control Center</p>
          </div>
          <button className="ml-auto text-slate-400 lg:hidden" onClick={() => setOpen(false)}><X size={18} /></button>
        </div>
        <nav className="flex-1 space-y-1 overflow-y-auto p-3">
          {nav.map(({ to, label, icon: Icon }) => (
            <NavLink
              key={to}
              to={to}
              end={to === '/'}
              onClick={() => setOpen(false)}
              className={({ isActive }) => `flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm transition-colors ${isActive ? 'bg-brand-500/15 text-brand-400' : 'text-slate-400 hover:bg-white/5 hover:text-slate-100'}`}
            >
              <Icon size={17} /> {label}
            </NavLink>
          ))}
        </nav>
        <div className="border-t border-white/5 p-4 text-xs text-slate-600">Local · Open source · Sin APIs de pago</div>
      </aside>

      <div className="lg:pl-64">
        <header className="sticky top-0 z-20 flex h-16 items-center gap-3 border-b border-white/5 bg-surface-950/90 px-4 backdrop-blur md:px-8">
          <button className="text-slate-300 lg:hidden" onClick={() => setOpen(true)}><Menu size={20} /></button>
          <div className="ml-auto flex items-center gap-2 sm:gap-3">
            <div className="relative">
              <button
                className="relative rounded-lg p-2 text-slate-400 hover:bg-white/5 hover:text-white"
                title="Notificaciones"
                onClick={() => { setShowNotifications(v => !v); setUnread(0) }}
              >
                <Bell size={18} />
                {unread > 0 && <span className="absolute -right-0.5 -top-0.5 grid h-4 min-w-4 place-items-center rounded-full bg-brand-500 px-1 text-[10px] font-bold text-white">{unread > 9 ? '9+' : unread}</span>}
              </button>
              {showNotifications && (
                <div className="absolute right-0 top-11 z-50 max-h-[70vh] w-[min(360px,calc(100vw-2rem))] overflow-y-auto rounded-xl border border-white/10 bg-surface-850 p-2 shadow-2xl">
                  <p className="px-2 py-1 text-xs font-medium uppercase tracking-wide text-slate-500">Actividad reciente</p>
                  {notifications.map((n, i) => (
                    <div key={`${n.at}-${i}`} className="rounded-lg px-2 py-2 text-xs hover:bg-white/5">
                      <p className="font-medium text-slate-200">{n.type.replaceAll('.', ' ')}</p>
                      <p className="truncate text-slate-500">{typeof n.data === 'object' && n.data && 'status' in n.data ? String((n.data as any).status) : ''} · {new Date(n.at).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' })}</p>
                    </div>
                  ))}
                  {!notifications.length && <p className="px-2 py-4 text-center text-xs text-slate-500">Sin notificaciones todavía.</p>}
                </div>
              )}
            </div>
            <button onClick={refresh} title="Actualizar estado"><StatusBadge status={session.state} /></button>
            <span className="hidden text-xs text-slate-500 sm:block">{session.jid ?? 'Sin cuenta vinculada'}</span>
          </div>
        </header>
        <main className="mx-auto max-w-[1600px] p-4 md:p-8">{children}</main>
      </div>
    </div>
  )
}

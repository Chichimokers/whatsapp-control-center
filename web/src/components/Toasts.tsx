import { createContext, useCallback, useContext, useRef, useState, type ReactNode } from 'react'
import { CheckCircle2, Info, AlertTriangle, X, XCircle } from 'lucide-react'
import { useEvents } from '../hooks/useEvents'
import type { AppEvent } from '../types'

type ToastType = 'success' | 'error' | 'warning' | 'info'
interface Toast {
  id: string
  title: string
  body?: string
  type: ToastType
}

interface ToastContextValue {
  notify: (title: string, body?: string, type?: ToastType) => void
}

const ToastContext = createContext<ToastContextValue>({ notify: () => undefined })
export const useToasts = () => useContext(ToastContext)

const ICONS = {
  success: CheckCircle2,
  error: XCircle,
  warning: AlertTriangle,
  info: Info,
}
const STYLES: Record<ToastType, string> = {
  success: 'border-emerald-500/40 bg-emerald-500/10 text-emerald-100',
  error: 'border-rose-500/40 bg-rose-500/10 text-rose-100',
  warning: 'border-amber-500/40 bg-amber-500/10 text-amber-100',
  info: 'border-sky-500/40 bg-sky-500/10 text-sky-100',
}

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([])
  const lastState = useRef<string>('')

  const notify = useCallback((title: string, body?: string, type: ToastType = 'info') => {
    const id = `${Date.now()}-${Math.random().toString(16).slice(2)}`
    setToasts(prev => [...prev.slice(-4), { id, title, body, type }])
    window.setTimeout(() => setToasts(prev => prev.filter(t => t.id !== id)), 7000)
    if (localStorage.getItem('wacc.desktopNotifications') === 'true' && 'Notification' in window && Notification.permission === 'granted') {
      try { new Notification(title, { body }) } catch { /* ignored */ }
    }
  }, [])

  useEvents(event => handleEvent(event, notify, lastState))

  return (
    <ToastContext.Provider value={{ notify }}>
      {children}
      <div className="pointer-events-none fixed inset-x-3 bottom-3 z-[70] flex flex-col gap-2 sm:inset-x-auto sm:right-4 sm:top-4 sm:bottom-auto sm:w-96">
        {toasts.map(toast => {
          const Icon = ICONS[toast.type]
          return (
            <div key={toast.id} className={`pointer-events-auto flex items-start gap-3 rounded-xl border p-3 shadow-2xl backdrop-blur ${STYLES[toast.type]}`}>
              <Icon size={18} className="mt-0.5 shrink-0" />
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium">{toast.title}</p>
                {toast.body && <p className="mt-0.5 line-clamp-2 text-xs opacity-80">{toast.body}</p>}
              </div>
              <button className="shrink-0 opacity-70 hover:opacity-100" onClick={() => setToasts(prev => prev.filter(t => t.id !== toast.id))}><X size={15} /></button>
            </div>
          )
        })}
      </div>
    </ToastContext.Provider>
  )
}

function handleEvent(event: AppEvent, notify: ToastContextValue['notify'], lastState: { current: string }) {
  const data = event.data ?? {}
  switch (event.type) {
    case 'session.status': {
      const state = String(data.state ?? '')
      if (state && state !== lastState.current) {
        lastState.current = state
        if (state === 'connected') notify('WhatsApp conectado', data.jid ?? '', 'success')
        else if (state === 'logged_out' || state === 'error') notify('WhatsApp desconectado', data.lastError ?? String(state), 'error')
        else if (state === 'reconnecting') notify('Reconectando WhatsApp', data.lastError ?? 'Reintentando conexión', 'warning')
      }
      break
    }
    case 'post.updated': {
      const status = String(data.status ?? '')
      if (status === 'sent') notify('Publicación enviada', data.caption ?? 'Todos los destinatarios confirmados', 'success')
      else if (status === 'failed') notify('Publicación con errores', data.lastError ?? 'Revisa el detalle de destinatarios', 'error')
      else if (status === 'cancelled') notify('Publicación cancelada', undefined, 'info')
      break
    }
    case 'schedule.created':
      notify('Programación creada', data.nextRunAt ? `Próxima: ${new Date(data.nextRunAt).toLocaleString('es-ES')}` : (data.cronExpression ?? ''), 'info')
      break
    case 'schedule.updated':
      notify('Programación actualizada', data.nextRunAt ? `Nueva ejecución: ${new Date(data.nextRunAt).toLocaleString('es-ES')}` : (data.cronExpression ?? ''), 'success')
      break
    case 'schedule.enqueued':
      notify('Tarea programada encolada', data.slot ? `Hueco: ${new Date(data.slot).toLocaleString('es-ES')}` : data.type ?? '', 'info')
      break
    case 'job.started':
      notify('Ejecutando tarea', `${data.type ?? 'trabajo'}${data.attempt > 1 ? ` (intento ${data.attempt})` : ''}`, 'info')
      break
    case 'job.updated': {
      if (data.status === 'failed') notify('Trabajo fallido', data.error ?? data.type ?? '', 'error')
      else if (data.status === 'done' && ['send_group_media', 'publish_status'].includes(String(data.type))) {
        notify('Tarea completada', `${data.type} · ${new Date(event.at).toLocaleTimeString('es-ES')}`, 'success')
      }
      break
    }
    case 'queue.paused':
      notify(data.paused ? 'Cola pausada' : 'Cola reanudada', data.paused ? 'Se pausó por errores reiterados' : undefined, data.paused ? 'warning' : 'success')
      break
    case 'groups.synced':
      notify('Grupos sincronizados', `${data.count ?? 0} grupos actualizados`, 'info')
      break
    case 'ai.reply':
      notify('Respuesta comercial enviada', data.jid ?? '', 'success')
      break
    case 'ai.handoff':
      notify('Conversación derivada a humano', data.jid ?? 'El agente dejará de responder ahí', 'warning')
      break
    default:
      break
  }
}

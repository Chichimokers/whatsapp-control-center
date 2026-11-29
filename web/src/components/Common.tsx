import type { ReactNode } from 'react'
import { AlertTriangle, Loader2 } from 'lucide-react'

export function StatusBadge({ status }: { status: string }) {
  const map: Record<string, string> = {
    connected: 'bg-emerald-500/15 text-emerald-300',
    sent: 'bg-emerald-500/15 text-emerald-300',
    done: 'bg-emerald-500/15 text-emerald-300',
    active: 'bg-emerald-500/15 text-emerald-300',
    queued: 'bg-sky-500/15 text-sky-300',
    pending: 'bg-sky-500/15 text-sky-300',
    processing: 'bg-amber-500/15 text-amber-300',
    running: 'bg-amber-500/15 text-amber-300',
    qr: 'bg-amber-500/15 text-amber-300',
    connecting: 'bg-amber-500/15 text-amber-300',
    reconnecting: 'bg-amber-500/15 text-amber-300',
    failed: 'bg-rose-500/15 text-rose-300',
    error: 'bg-rose-500/15 text-rose-300',
    logged_out: 'bg-rose-500/15 text-rose-300',
    cancelled: 'bg-slate-500/20 text-slate-400',
    paused: 'bg-slate-500/20 text-slate-400',
    draft: 'bg-slate-500/20 text-slate-400',
    disconnected: 'bg-slate-500/20 text-slate-400',
  }
  return <span className={`badge ${map[status] ?? 'bg-slate-500/20 text-slate-400'}`}>{status.replaceAll('_', ' ')}</span>
}

export function Skeleton({ className = '' }: { className?: string }) {
  return <div className={`animate-pulse rounded-md bg-white/10 ${className}`} />
}

export function CardSkeleton({ lines = 3 }: { lines?: number }) {
  return (
    <div className="card space-y-3">
      <div className="flex items-center justify-between"><Skeleton className="h-5 w-2/5" /><Skeleton className="h-5 w-16 rounded-full" /></div>
      {Array.from({ length: lines }).map((_, i) => <Skeleton key={i} className={`h-3 ${i % 2 ? 'w-3/4' : 'w-full'}`} />)}
      <div className="flex gap-2"><Skeleton className="h-7 w-24" /><Skeleton className="h-7 w-20" /></div>
    </div>
  )
}

export function GridSkeleton({ count = 6 }: { count?: number }) {
  return <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">{Array.from({ length: count }).map((_, i) => <CardSkeleton key={i} lines={2} />)}</div>
}

export function TableSkeleton({ rows = 5, cols = 5 }: { rows?: number; cols?: number }) {
  return (
    <div className="space-y-2">
      <div className="grid gap-2" style={{ gridTemplateColumns: `repeat(${cols}, minmax(0,1fr))` }}>
        {Array.from({ length: cols }).map((_, i) => <Skeleton key={i} className="h-4 w-3/4" />)}
      </div>
      {Array.from({ length: rows }).map((_, r) => (
        <div key={r} className="grid gap-2 border-t border-white/5 pt-2" style={{ gridTemplateColumns: `repeat(${cols}, minmax(0,1fr))` }}>
          {Array.from({ length: cols }).map((_, c) => <Skeleton key={c} className="h-5 w-full" />)}
        </div>
      ))}
    </div>
  )
}

export function Spinner({ label = 'Cargando...' }: { label?: string }) {
  return <div className="flex items-center gap-2 py-10 text-sm text-slate-400"><Loader2 className="animate-spin" size={16} /> {label}</div>
}

export function ErrorBox({ error }: { error: string | null }) {
  if (!error) return null
  return (
    <div className="mb-4 flex items-start gap-2 rounded-lg border border-rose-500/30 bg-rose-500/10 p-3 text-sm text-rose-200">
      <AlertTriangle size={16} className="mt-0.5 shrink-0" /> <span>{error}</span>
    </div>
  )
}

export function EmptyState({ icon, title, text }: { icon?: ReactNode; title: string; text?: string }) {
  return (
    <div className="flex flex-col items-center justify-center gap-2 py-14 text-center">
      {icon && <div className="mb-2 text-slate-600">{icon}</div>}
      <p className="font-medium text-slate-300">{title}</p>
      {text && <p className="max-w-md text-sm text-slate-500">{text}</p>}
    </div>
  )
}

export function Modal({ open, onClose, title, children, wide }: { open: boolean; onClose: () => void; title: string; children: ReactNode; wide?: boolean }) {
  if (!open) return null
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4" onMouseDown={onClose}>
      <div className={`max-h-[90vh] w-full overflow-y-auto rounded-2xl border border-white/10 bg-surface-850 p-4 shadow-2xl sm:p-6 ${wide ? 'max-w-5xl' : 'max-w-2xl'}`} onMouseDown={e => e.stopPropagation()}>
        <div className="mb-5 flex items-center justify-between">
          <h2 className="text-lg font-semibold text-white">{title}</h2>
          <button className="text-slate-400 hover:text-white" onClick={onClose}>✕</button>
        </div>
        {children}
      </div>
    </div>
  )
}

export function formatDate(value?: string | null) {
  if (!value) return '—'
  return new Date(value).toLocaleString('es-ES', { dateStyle: 'medium', timeStyle: 'short' })
}

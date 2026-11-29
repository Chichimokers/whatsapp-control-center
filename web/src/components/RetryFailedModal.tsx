import { useEffect, useState } from 'react'
import { AlertTriangle, RefreshCw } from 'lucide-react'
import { api } from '../api'
import type { Post } from '../types'
import { ErrorBox, Modal } from './Common'

type Candidate = Post & { failedCount: number; processingCount: number; lastError?: string | null }

export function RetryFailedModal({ open, onClose, onDone, preselect }: { open: boolean; onClose: () => void; onDone: () => void; preselect?: string | null }) {
  const [items, setItems] = useState<Candidate[]>([])
  const [selected, setSelected] = useState<string[]>([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!open) return
    setError(null)
    void api.get<Candidate[]>('/retry/candidates').then(list => {
      setItems(list)
      setSelected(preselect && list.some(p => p.id === preselect) ? [preselect] : [])
    }).catch(e => setError(String(e)))
  }, [open, preselect])

  const retry = async () => {
    setBusy(true); setError(null)
    try {
      for (const id of selected) {
        const post = items.find(p => p.id === id)
        const path = post?.kind.startsWith('status_') ? `/status/${id}/retry` : `/posts/${id}/retry`
        await api.post(path)
      }
      onDone()
      onClose()
    } catch (e) { setError(String(e)) }
    finally { setBusy(false) }
  }

  return (
    <Modal open={open} onClose={onClose} title="Reintentar envíos fallidos" wide>
      <ErrorBox error={error} />
      <p className="mb-3 text-sm text-slate-400">Selecciona qué publicaciones o estados con fallos quieres reintentar. Solo se reenviarán los destinatarios fallidos o atascados.</p>
      <div className="max-h-96 space-y-2 overflow-y-auto">
        {items.map(p => (
          <label key={p.id} className={`flex cursor-pointer items-start gap-3 rounded-lg border p-3 ${selected.includes(p.id) ? 'border-brand-500 bg-brand-500/5' : 'border-white/5 bg-surface-900'}`}>
            <input
              type="checkbox"
              className="mt-1 accent-brand-500"
              checked={selected.includes(p.id)}
              onChange={() => setSelected(selected.includes(p.id) ? selected.filter(x => x !== p.id) : [...selected, p.id])}
            />
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm text-slate-100">{p.caption || p.captions?.find(Boolean) || p.kind}</p>
              <p className="text-xs text-slate-500">{p.kind} · {new Date(p.createdAt).toLocaleString('es-ES')} · próxima {p.nextRunAt ? new Date(p.nextRunAt).toLocaleString('es-ES') : '—'}</p>
              <div className="mt-1 flex flex-wrap gap-2">
                <span className="badge bg-rose-500/15 text-rose-300">Fallidos {p.failedCount}</span>
                {p.processingCount > 0 && <span className="badge bg-amber-500/15 text-amber-300">Atascados {p.processingCount}</span>}
                <span className="badge bg-slate-500/20 text-slate-400">{p.recipients?.length ?? 0} destinatarios</span>
              </div>
              {p.lastError && <p className="mt-1 flex items-center gap-1 text-xs text-rose-300"><AlertTriangle size={12} /> {p.lastError}</p>}
            </div>
          </label>
        ))}
        {!items.length && <div className="rounded-lg bg-emerald-500/10 p-4 text-center text-sm text-emerald-200">No hay publicaciones con fallos en este momento.</div>}
      </div>
      <div className="mt-4 flex flex-wrap gap-2">
        <button className="btn-primary" disabled={!selected.length || busy} onClick={retry}><RefreshCw size={15} /> {busy ? 'Reintentando...' : `Reintentar seleccionados (${selected.length})`}</button>
        <button className="btn-secondary" onClick={onClose}>Cancelar</button>
      </div>
    </Modal>
  )
}

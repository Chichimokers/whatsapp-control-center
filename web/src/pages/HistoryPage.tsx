import { useEffect, useState } from 'react'
import { Download, Filter } from 'lucide-react'
import { api } from '../api'
import type { HistoryEntry } from '../types'
import { ErrorBox, formatDate, StatusBadge, TableSkeleton } from '../components/Common'
import { useEvents } from '../hooks/useEvents'

export function HistoryPage() {
  const [entries, setEntries] = useState<HistoryEntry[]>([])
  const [result, setResult] = useState('')
  const [kind, setKind] = useState('')
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [search, setSearch] = useState('')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const load = async () => {
    setLoading(true)
    try {
      const params = new URLSearchParams()
      if (result) params.set('result', result)
      if (kind) params.set('kind', kind)
      if (from) params.set('from', new Date(from).toISOString())
      if (to) params.set('to', new Date(to).toISOString())
      setEntries(await api.get<HistoryEntry[]>(`/history?${params}`))
    } catch (e) { setError(String(e)) }
    finally { setLoading(false) }
  }
  useEffect(() => { void load() }, [result, kind, from, to])
  useEvents(event => {
    if (['history.created', 'post.updated', 'job.updated', 'queue.paused'].includes(event.type)) void load()
  })

  const visible = entries.filter(e => !search ||
    [e.recipient, e.groupJid, e.fileName, e.caption, e.error, e.messageId].some(v => v?.toLowerCase().includes(search.toLowerCase())))

  const exportCsv = () => {
    const header = ['fecha', 'tipo', 'destinatario', 'archivo', 'caption', 'resultado', 'mensaje', 'error']
    const rows = visible.map(e => [e.at, e.kind, e.group?.subject ?? e.recipient ?? '', e.fileName ?? '', e.caption ?? '', e.result, e.messageId ?? '', e.error ?? ''])
    const csv = [header, ...rows].map(r => r.map(v => `"${String(v).replaceAll('"', '""')}"`).join(',')).join('\r\n')
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }))
    const a = document.createElement('a'); a.href = url; a.download = 'historial-wacc.csv'; a.click(); URL.revokeObjectURL(url)
  }

  return (
    <div className="space-y-6">
      <div className="flex items-end justify-between">
        <div><h1 className="title">Historial</h1><p className="subtitle">Registro de todas las operaciones con resultado técnico por destinatario.</p></div>
        <button className="btn-secondary" onClick={exportCsv}><Download size={16} /> Exportar CSV</button>
      </div>
      <ErrorBox error={error} />
      <div className="card flex flex-wrap items-center gap-3">
        <Filter size={16} className="text-slate-500" />
        <input className="input max-w-xs" placeholder="Buscar..." value={search} onChange={e => setSearch(e.target.value)} />
        <select className="input max-w-[160px]" value={result} onChange={e => setResult(e.target.value)}><option value="">Todos los resultados</option>{['sent', 'failed', 'pending', 'processing', 'cancelled'].map(r => <option key={r} value={r}>{r}</option>)}</select>
        <select className="input max-w-[180px]" value={kind} onChange={e => setKind(e.target.value)}><option value="">Todos los tipos</option>{['group_media', 'status_image', 'status_video', 'status_text', 'campaign'].map(k => <option key={k} value={k}>{k}</option>)}</select>
        <label className="text-xs text-slate-500">Desde <input type="datetime-local" className="input !w-auto !py-1" value={from} onChange={e => setFrom(e.target.value)} /></label>
        <label className="text-xs text-slate-500">Hasta <input type="datetime-local" className="input !w-auto !py-1" value={to} onChange={e => setTo(e.target.value)} /></label>
      </div>
      <div className="card overflow-x-auto">
        {loading ? <TableSkeleton rows={8} cols={8} /> : visible.length === 0 ? <p className="py-10 text-center text-sm text-slate-500">Sin resultados.</p> : (
          <table className="w-full min-w-[900px] text-left text-sm">
            <thead className="text-xs uppercase text-slate-500"><tr>{['Fecha', 'Tipo', 'Destinatario', 'Archivo', 'Caption', 'Resultado', 'ID mensaje', 'Error'].map(h => <th key={h} className="border-b border-white/5 px-3 py-2">{h}</th>)}</tr></thead>
            <tbody>
              {visible.map(e => (
                <tr key={e.id} className="border-b border-white/5 hover:bg-white/[0.02]">
                  <td className="whitespace-nowrap px-3 py-2 text-slate-400">{formatDate(e.at)}</td>
                  <td className="px-3 py-2 text-slate-300">{e.kind}</td>
                  <td className="max-w-[180px] truncate px-3 py-2 text-slate-300">{e.group?.subject ?? e.recipient ?? '—'}</td>
                  <td className="max-w-[140px] truncate px-3 py-2 text-slate-400">{e.fileName ?? '—'}</td>
                  <td className="max-w-[220px] truncate px-3 py-2 text-slate-400">{e.caption ?? '—'}</td>
                  <td className="px-3 py-2"><StatusBadge status={e.result} /></td>
                  <td className="max-w-[100px] truncate px-3 py-2 font-mono text-xs text-slate-500">{e.messageId ?? '—'}</td>
                  <td className="max-w-[200px] truncate px-3 py-2 text-xs text-rose-300">{e.error ?? ''}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  )
}

import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Activity, Bot, CircleOff, Clock, MessageSquare, ShieldCheck, UserRound } from 'lucide-react'
import { api } from '../../api'
import type { AiDecision, AiStatus, Publication } from '../../types'
import { ErrorBox, formatDate, GridSkeleton, StatusBadge } from '../../components/Common'
import { useEvents } from '../../hooks/useEvents'

export function AiDashboardPage() {
  const [status, setStatus] = useState<AiStatus | null>(null)
  const [publications, setPublications] = useState<Publication[]>([])
  const [decisions, setDecisions] = useState<AiDecision[]>([])
  const [error, setError] = useState<string | null>(null)

  const load = () => Promise.all([
    api.get<AiStatus>('/ai/status'),
    api.get<Publication[]>('/ai/publications'),
    api.get<AiDecision[]>('/ai/decisions'),
  ]).then(([s, p, d]) => { setStatus(s); setPublications(p); setDecisions(d) }).catch(e => setError(String(e)))
  useEffect(() => { void load() }, [])
  useEvents(event => { if (event.type.startsWith('ai.')) void load() })

  if (error) return <div className="card"><ErrorBox error={error} /></div>
  if (!status) return <div className="space-y-6"><div className="card"><p className="title">AI Sales Agent</p></div><GridSkeleton count={8} /></div>

  const cards = [
    { label: 'Agente', value: status.enabled ? 'activo' : 'desactivado', icon: Bot },
    { label: 'NVIDIA', value: status.configured ? status.model : 'sin API Key', icon: ShieldCheck },
    { label: 'Conversaciones IA', value: status.stats.aiMode, icon: MessageSquare },
    { label: 'Bajo control humano', value: status.stats.humanMode, icon: UserRound },
    { label: 'Respuestas enviadas', value: status.stats.replies, icon: Activity },
    { label: 'Mensajes ignorados', value: status.stats.ignored, icon: CircleOff },
    { label: 'Derivaciones pendientes', value: status.stats.handoffs, icon: UserRound },
    { label: 'Publicaciones registradas', value: publications.length, icon: Clock },
  ]

  return (
    <div className="space-y-6">
      <div>
        <h1 className="title">AI Sales Agent</h1>
        <p className="subtitle">Atención comercial.contextual, solo cuando existe evidencia verificable de una publicación nuestra.</p>
      </div>

      {!status.configured && (
        <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-4 text-sm text-amber-200">
          NVIDIA_API no está disponible en el entorno del servidor. El agente no inventará respuestas: configura la key y pulsa «Probar conexión» en IA · Configuración.
        </div>
      )}

      <div className="grid-cards">
        {cards.map(({ label, value, icon: Icon }) => (
          <div key={label} className="card">
            <div className="mb-3 flex items-center justify-between"><span className="text-sm text-slate-400">{label}</span><Icon size={17} className="text-brand-400" /></div>
            <p className="truncate text-xl font-semibold text-white">{value}</p>
          </div>
        ))}
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <section className="card">
          <div className="mb-4 flex justify-between"><h2 className="font-semibold text-white">Últimas decisiones</h2><Link to="/ai/conversaciones" className="text-xs text-brand-400">Ver conversaciones →</Link></div>
          <div className="space-y-2">
            {decisions.slice(0, 12).map(d => (
              <div key={d.id} className="flex items-center justify-between gap-2 rounded-lg bg-surface-900 p-2 text-sm">
                <span className="truncate text-slate-300">{d.jid}</span>
                <span className="badge bg-slate-500/20 text-slate-400">{d.reason}</span>
              </div>
            ))}
            {!decisions.length && <p className="py-6 text-center text-sm text-slate-500">Sin decisiones registradas todavía.</p>}
          </div>
        </section>

        <section className="card">
          <h2 className="mb-4 font-semibold text-white">Consumo y latencia de NVIDIA</h2>
          <div className="space-y-2">
            {status.stats.usage.slice(0, 12).map(u => (
              <div key={u.id} className="flex items-center justify-between gap-2 rounded-lg bg-surface-900 p-2 text-xs">
                <span className="text-slate-300">{u.operation} · {u.model}</span>
                <span className={u.ok ? 'text-emerald-300' : 'text-rose-300'}>{u.ok ? `${u.latencyMs} ms` : 'error'}</span>
              </div>
            ))}
            {!status.stats.usage.length && <p className="py-6 text-center text-sm text-slate-500">Sin llamadas a NVIDIA.</p>}
          </div>
        </section>
      </div>

      <section className="card">
        <h2 className="mb-4 font-semibold text-white">Publicaciones con atención automática</h2>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[760px] text-left text-sm">
            <thead className="text-xs uppercase text-slate-500"><tr>{['Publicación', 'Tipo', 'Grupo', 'Producto', 'Fecha', 'Agente'].map(h => <th key={h} className="px-2 py-2">{h}</th>)}</tr></thead>
            <tbody>
              {publications.slice(0, 40).map(p => (
                <tr key={p.id} className="border-t border-white/5">
                  <td className="px-2 py-2 font-mono text-xs text-slate-400">{p.waMessageId?.slice(0, 16) ?? p.id.slice(0, 12)}</td>
                  <td className="px-2 py-2 text-slate-300">{p.kind}</td>
                  <td className="max-w-[180px] truncate px-2 py-2 text-slate-400">{p.groupJid ?? 'estado'}</td>
                  <td className="px-2 py-2 text-slate-400">{p.productId ? 'vinculado' : '—'}</td>
                  <td className="px-2 py-2 text-slate-500">{formatDate(p.publishedAt)}</td>
                  <td className="px-2 py-2"><StatusBadge status={p.agentEnabled ? 'active' : 'paused'} /></td>
                </tr>
              ))}
              {!publications.length && <tr><td colSpan={6} className="py-6 text-center text-slate-500">Aún no hay publicaciones registradas.</td></tr>}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  )
}

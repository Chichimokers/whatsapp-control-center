import { useEffect, useState } from 'react'
import { Eye, UserRound, UserCheck } from 'lucide-react'
import { api } from '../../api'
import type { AiConversation, AiDecision, AiMessage } from '../../types'
import { ErrorBox, formatDate, Modal, StatusBadge, TableSkeleton } from '../../components/Common'

interface Handoff {
  id: string
  jid: string
  reason: string
  resolved: boolean
  createdAt: string
}

export function AiConversationsPage() {
  const [conversations, setConversations] = useState<AiConversation[]>([])
  const [decisions, setDecisions] = useState<AiDecision[]>([])
  const [handoffs, setHandoffs] = useState<Handoff[]>([])
  const [messages, setMessages] = useState<AiMessage[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)

  const load = async () => {
    setLoading(true)
    try {
      const [c, d, h] = await Promise.all([
        api.get<AiConversation[]>('/ai/conversations'),
        api.get<AiDecision[]>('/ai/decisions'),
        api.get<Handoff[]>('/ai/handoffs'),
      ])
      setConversations(c); setDecisions(d); setHandoffs(h)
    } catch (e) { setError(String(e)) }
    finally { setLoading(false) }
  }
  useEffect(() => { void load() }, [])

  const open = async (id: string) => {
    try { setMessages(await api.get<AiMessage[]>(`/ai/conversations/${id}/messages`)) } catch (e) { setError(String(e)) }
  }

  return (
    <div className="space-y-6">
      <div><h1 className="title">Conversaciones comerciales</h1><p className="subtitle">Modo IA, control humano, derivaciones y motivos de ignorado.</p></div>
      <ErrorBox error={error} />
      {loading ? <TableSkeleton rows={8} cols={6} /> : (
        <div className="grid gap-6 xl:grid-cols-[1.4fr_0.6fr]">
          <section className="card overflow-x-auto">
            <h2 className="mb-4 font-semibold text-white">Conversaciones</h2>
            <table className="w-full min-w-[720px] text-left text-sm">
              <thead className="text-xs uppercase text-slate-500"><tr>{['Chat', 'Tipo', 'Modo', 'Producto', 'Mensajes', 'Acciones'].map(h => <th key={h} className="px-2 py-2">{h}</th>)}</tr></thead>
              <tbody>
                {conversations.map(c => (
                  <tr key={c.id} className="border-t border-white/5">
                    <td className="max-w-[200px] truncate px-2 py-2 text-slate-200">{c.jid}</td>
                    <td className="px-2 py-2 text-slate-400">{c.kind}</td>
                    <td className="px-2 py-2"><StatusBadge status={c.mode === 'human' ? 'paused' : 'active'} /></td>
                    <td className="px-2 py-2 text-slate-400">{c.product?.name ?? '—'}</td>
                    <td className="px-2 py-2 text-slate-400">{c._count?.messages ?? c.messageCount}</td>
                    <td className="px-2 py-2">
                      <div className="flex gap-1">
                        <button className="btn-secondary !px-2 !py-1 !text-xs" onClick={() => void open(c.id)}><Eye size={12} /> Ver</button>
                        <button className="btn-secondary !px-2 !py-1 !text-xs" onClick={async () => {
                          await api.patch(`/ai/conversations/${c.id}`, { mode: c.mode === 'human' ? 'ai' : 'human' }); await load()
                        }}>{c.mode === 'human' ? <UserCheck size={12} /> : <UserRound size={12} />}{c.mode === 'human' ? ' Reactivar IA' : ' Tomar control'}</button>
                      </div>
                    </td>
                  </tr>
                ))}
                {!conversations.length && <tr><td colSpan={6} className="py-6 text-center text-slate-500">Sin conversaciones registradas.</td></tr>}
              </tbody>
            </table>
          </section>

          <div className="space-y-6">
            <section className="card">
              <h2 className="mb-4 font-semibold text-white">Derivaciones pendientes</h2>
              <div className="space-y-2">
                {handoffs.filter(h => !h.resolved).map(h => (
                  <div key={h.id} className="rounded-lg bg-surface-900 p-3 text-sm">
                    <p className="truncate text-slate-200">{h.jid}</p>
                    <p className="text-xs text-slate-500">{h.reason}</p>
                    <button className="btn-secondary mt-2 !py-1 !text-xs" onClick={async () => { await api.post(`/ai/handoffs/${h.id}/resolve`); await load() }}>Marcar atendida y reactivar IA</button>
                  </div>
                ))}
                {!handoffs.some(h => !h.resolved) && <p className="text-sm text-slate-500">Ninguna pendiente.</p>}
              </div>
            </section>

            <section className="card">
              <h2 className="mb-4 font-semibold text-white">Mensajes ignorados</h2>
              <div className="max-h-96 space-y-2 overflow-y-auto">
                {decisions.slice(0, 80).map(d => (
                  <div key={d.id} className="flex items-center justify-between gap-2 rounded-lg bg-surface-900 p-2 text-xs">
                    <span className="truncate text-slate-300">{d.jid}</span>
                    <span className="badge bg-slate-500/20 text-slate-400">{d.reason}</span>
                  </div>
                ))}
                {!decisions.length && <p className="text-sm text-slate-500">Sin decisiones.</p>}
              </div>
            </section>
          </div>
        </div>
      )}

      <Modal open={messages !== null} onClose={() => setMessages(null)} title="Historial de la conversación" wide>
        <div className="space-y-2">
          {messages?.map(m => (
            <div key={m.id} className={`rounded-lg p-3 text-sm ${m.role === 'assistant' ? 'bg-brand-500/10 text-slate-100' : 'bg-surface-900 text-slate-300'}`}>
              <p className="mb-1 text-xs text-slate-500">{m.role} · {formatDate(m.createdAt)} {m.decision ? `· ${m.decision}` : ''}</p>
              <p className="whitespace-pre-wrap">{m.text}</p>
            </div>
          ))}
        </div>
      </Modal>
    </div>
  )
}

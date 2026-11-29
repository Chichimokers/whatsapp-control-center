import { useEffect, useState } from 'react'
import { PlugZap, Save, ScanEye } from 'lucide-react'
import { api } from '../../api'
import type { AiStatus } from '../../types'
import { ErrorBox, formatDate, GridSkeleton, StatusBadge } from '../../components/Common'

interface Rule {
  id: string
  name: string
  kind: string
  enabled: boolean
  agentEnabled: boolean
  requireMention: boolean
  requireCommercialRelation: boolean
  requireStatusReference: boolean
  priority: number
}

interface Proposal {
  id: string
  productId?: string | null
  mediaId?: string | null
  proposal: string
  confirmed: boolean
  createdAt: string
}

export function AiSettingsPage() {
  const [status, setStatus] = useState<AiStatus | null>(null)
  const [rules, setRules] = useState<Rule[]>([])
  const [proposals, setProposals] = useState<Proposal[]>([])
  const [form, setForm] = useState({ model: '', visionModel: '', endpoint: '', temperature: 0.2, maxTokens: 900, timeoutMs: 45000 })
  const [settingsForm, setSettingsForm] = useState({ enabled: true, useAiClassifier: true, captionUseVision: false, serviceWindowMinutes: 4320, maxRepliesPerUserPerHour: 4, maxRepliesPerGroupPerHour: 6, memoryTtlHours: 24 })
  const [test, setTest] = useState<{ ok: boolean; message: string } | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const load = async () => {
    try {
      const [s, r, p, allSettings] = await Promise.all([
        api.get<AiStatus>('/ai/status'),
        api.get<Rule[]>('/ai/rules'),
        api.get<Proposal[]>('/ai/vision/proposals'),
        api.get<Record<string, unknown>>('/settings'),
      ])
      setStatus(s)
      setForm({ model: s.model, visionModel: s.visionModel, endpoint: s.endpoint, temperature: s.temperature, maxTokens: s.maxTokens, timeoutMs: s.timeoutMs })
      setSettingsForm(v => ({
        ...v,
        enabled: s.enabled,
        useAiClassifier: allSettings['ai.useAiClassifier'] === undefined ? v.useAiClassifier : !!allSettings['ai.useAiClassifier'],
        captionUseVision: !!allSettings['ai.captionUseVision'],
        serviceWindowMinutes: Number(allSettings['ai.serviceWindowMinutes'] ?? v.serviceWindowMinutes),
        maxRepliesPerUserPerHour: Number(allSettings['ai.maxRepliesPerUserPerHour'] ?? v.maxRepliesPerUserPerHour),
        maxRepliesPerGroupPerHour: Number(allSettings['ai.maxRepliesPerGroupPerHour'] ?? v.maxRepliesPerGroupPerHour),
        memoryTtlHours: Number(allSettings['ai.memoryTtlHours'] ?? v.memoryTtlHours),
      }))
      setRules(r); setProposals(p)
    } catch (e) { setError(String(e)) }
  }
  useEffect(() => { void load() }, [])

  if (!status) return <div className="space-y-6"><div className="card"><p className="title">Configuración del agente IA</p></div><GridSkeleton count={3} /></div>

  return (
    <div className="space-y-6">
      <div><h1 className="title">Configuración del agente IA</h1><p className="subtitle">NVIDIA, reglas de activación, límites y propuestas visuales.</p></div>
      <ErrorBox error={error} />

      <section className="card space-y-4">
        <div className="flex items-center justify-between">
          <div><h2 className="font-semibold text-white">NVIDIA API</h2><p className="text-xs text-slate-500">La API Key se lee solo del entorno del servidor (NVIDIA_API); nunca se envía al navegador.</p></div>
          <StatusBadge status={status.configured ? 'connected' : 'error'} />
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block"><span className="label">Endpoint</span><input className="input" value={form.endpoint} onChange={e => setForm({ ...form, endpoint: e.target.value })} /></label>
          <label className="block"><span className="label">Modelo de conversación</span><input className="input" value={form.model} onChange={e => setForm({ ...form, model: e.target.value })} /></label>
          <label className="block"><span className="label">Modelo de visión</span><input className="input" value={form.visionModel} onChange={e => setForm({ ...form, visionModel: e.target.value })} /></label>
          <label className="block"><span className="label">Temperatura</span><input type="number" step="0.1" min="0" max="1" className="input" value={form.temperature} onChange={e => setForm({ ...form, temperature: Number(e.target.value) })} /></label>
          <label className="block"><span className="label">Máximo de tokens</span><input type="number" className="input" value={form.maxTokens} onChange={e => setForm({ ...form, maxTokens: Number(e.target.value) })} /></label>
          <label className="block"><span className="label">Timeout (ms)</span><input type="number" className="input" value={form.timeoutMs} onChange={e => setForm({ ...form, timeoutMs: Number(e.target.value) })} /></label>
        </div>
        <div className="flex flex-wrap gap-2">
          <button className="btn-secondary" onClick={async () => {
            setBusy(true); setTest(null); setError(null)
            try { await api.put('/ai/nvidia/config', form); const r = await api.post<{ ok: boolean; model: string; latencyMs: number }>('/ai/nvidia/test'); setTest({ ok: true, message: `${r.model} respondió en ${r.latencyMs} ms` }) }
            catch (e) { setTest({ ok: false, message: String(e) }) }
            finally { setBusy(false); await load() }
          }} disabled={busy}><PlugZap size={16} /> {busy ? 'Probando...' : 'Guardar y probar conexión'}</button>
        </div>
        {test && <p className={`text-sm ${test.ok ? 'text-emerald-300' : 'text-rose-300'}`}>{test.message}</p>}
      </section>

      <section className="card space-y-4">
        <h2 className="font-semibold text-white">Reglas de activación</h2>
        <div className="space-y-2">
          {rules.map(r => (
            <div key={r.id} className="grid gap-2 rounded-lg bg-surface-900 p-3 sm:grid-cols-[1fr_auto_auto] sm:items-center">
              <div>
                <p className="text-sm text-slate-100">{r.name}</p>
                <p className="text-xs text-slate-500">{r.kind} · prioridad {r.priority}</p>
              </div>
              <div className="flex flex-wrap gap-3 text-xs text-slate-400">
                <label><input type="checkbox" className="mr-1 accent-brand-500" checked={r.requireMention} onChange={async e => { await api.patch(`/ai/rules/${r.id}`, { requireMention: e.target.checked }); await load() }} />Requiere mención</label>
                <label><input type="checkbox" className="mr-1 accent-brand-500" checked={r.requireCommercialRelation} onChange={async e => { await api.patch(`/ai/rules/${r.id}`, { requireCommercialRelation: e.target.checked }); await load() }} />Relación comercial</label>
              </div>
              <label className="flex items-center gap-2 text-xs text-slate-300"><input type="checkbox" className="accent-brand-500" checked={r.agentEnabled} onChange={async e => { await api.patch(`/ai/rules/${r.id}`, { agentEnabled: e.target.checked, enabled: e.target.checked }); await load() }} />Agente activo</label>
            </div>
          ))}
        </div>
      </section>

      <section className="card space-y-4">
        <h2 className="font-semibold text-white">Comportamiento y límites</h2>
        <div className="grid gap-3 sm:grid-cols-3">
          <NumberField label="Ventana de servicio (min)" value={settingsForm.serviceWindowMinutes} onChange={v => setSettingsForm({ ...settingsForm, serviceWindowMinutes: v })} />
          <NumberField label="Máx. respuestas/usuario/hora" value={settingsForm.maxRepliesPerUserPerHour} onChange={v => setSettingsForm({ ...settingsForm, maxRepliesPerUserPerHour: v })} />
          <NumberField label="Máx. respuestas/grupo/hora" value={settingsForm.maxRepliesPerGroupPerHour} onChange={v => setSettingsForm({ ...settingsForm, maxRepliesPerGroupPerHour: v })} />
          <NumberField label="Caducidad memoria (horas)" value={settingsForm.memoryTtlHours} onChange={v => setSettingsForm({ ...settingsForm, memoryTtlHours: v })} />
        </div>
        <div className="flex flex-wrap items-center gap-4">
          <label className="flex items-center gap-2 text-sm text-slate-300"><input type="checkbox" className="accent-brand-500" checked={settingsForm.enabled} onChange={e => setSettingsForm({ ...settingsForm, enabled: e.target.checked })} />Agente global activo</label>
          <label className="flex items-center gap-2 text-sm text-slate-300"><input type="checkbox" className="accent-brand-500" checked={settingsForm.useAiClassifier} onChange={e => setSettingsForm({ ...settingsForm, useAiClassifier: e.target.checked })} />Clasificador IA complementario</label>
          <label className="flex items-center gap-2 text-sm text-slate-300"><input type="checkbox" className="accent-brand-500" checked={settingsForm.captionUseVision} onChange={e => setSettingsForm({ ...settingsForm, captionUseVision: e.target.checked })} />Usar visión para generar captions</label>
          <button className="btn-primary" onClick={async () => { await api.put('/ai/settings', settingsForm); await load() }}><Save size={15} /> Guardar</button>
        </div>
      </section>

      <section className="card">
        <h2 className="mb-4 font-semibold text-white">Propuestas de análisis visual</h2>
        <div className="space-y-2">
          {proposals.map(p => (
            <div key={p.id} className="rounded-lg bg-surface-900 p-3 text-sm">
              <div className="flex justify-between"><span className="text-slate-300">{formatDate(p.createdAt)}</span><StatusBadge status={p.confirmed ? 'sent' : 'pending'} /></div>
              <pre className="mt-2 max-h-32 overflow-auto text-xs text-slate-400">{p.proposal}</pre>
            </div>
          ))}
          {!proposals.length && <p className="text-sm text-slate-500"><ScanEye size={14} className="mr-1 inline" />Sin propuestas. Analiza una imagen desde IA · Productos.</p>}
        </div>
      </section>
    </div>
  )
}

function NumberField({ label, value, onChange }: { label: string; value: number; onChange: (v: number) => void }) {
  return <label className="block"><span className="label">{label}</span><input type="number" className="input" value={value} onChange={e => onChange(Number(e.target.value))} /></label>
}

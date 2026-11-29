import { useEffect, useState } from 'react'
import { QRCodeSVG } from 'qrcode.react'
import { Link2, LogOut, PlugZap, RefreshCw, ShieldCheck } from 'lucide-react'
import { api } from '../api'
import { useEvents } from '../hooks/useEvents'
import type { SessionStatus } from '../types'
import { ErrorBox, Skeleton, StatusBadge } from '../components/Common'

export function WhatsAppPage() {
  const [status, setStatus] = useState<SessionStatus>({ state: 'connecting' })
  const [qr, setQr] = useState<string | null>(null)
  const [audience, setAudience] = useState<string[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const refresh = async () => {
    try {
      const current = await api.get<SessionStatus & { qr?: string }>('/session/status')
      setStatus(current)
      if (current.qr) setQr(current.qr)
      setAudience((await api.get<{ jids: string[] }>('/session/audience')).jids)
    } catch (e) { setError(String(e)) }
    finally { setLoading(false) }
  }
  useEffect(() => { void refresh() }, [])

  useEvents(event => {
    if (event.type === 'session.status') {
      setStatus(event.data)
      if (event.data.qr) setQr(event.data.qr)
      else if (event.data.state !== 'qr') setQr(null)
    }
    if (event.type === 'session.qr') {
      setQr(event.data.qr)
      setStatus(prev => ({ ...prev, state: 'qr' }))
    }
  })

  const action = async (path: string) => {
    setBusy(true); setError(null)
    try { setStatus(await api.post<SessionStatus>(path)); await refresh() }
    catch (e) { setError(String(e)) }
    finally { setBusy(false) }
  }

  const connected = status.state === 'connected'

  return (
    <div className="space-y-6">
      <div>
        <h1 className="title">WhatsApp</h1>
        <p className="subtitle">Vinculación real mediante QR y gestión de la sesión persistente.</p>
      </div>
      <ErrorBox error={error} />

      <div className="grid gap-6 lg:grid-cols-[1.2fr_0.8fr]">
        <section className="card space-y-5">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-3">
              <div className="grid h-10 w-10 place-items-center rounded-xl bg-brand-500/15 text-brand-400"><ShieldCheck size={20} /></div>
              <div><h2 className="font-semibold text-white">Estado de la conexión</h2><p className="text-xs text-slate-500">Baileys · sesión local persistente</p></div>
            </div>
            {loading ? <Skeleton className="h-6 w-24 rounded-full" /> : <StatusBadge status={status.state} />}
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="rounded-xl bg-surface-900 p-3"><p className="label">Cuenta</p>{loading ? <Skeleton className="mt-1 h-4 w-40" /> : <p className="truncate text-sm text-slate-200">{status.jid ?? 'Sin vincular'}</p>}</div>
            <div className="rounded-xl bg-surface-900 p-3"><p className="label">Conectada desde</p>{loading ? <Skeleton className="mt-1 h-4 w-32" /> : <p className="text-sm text-slate-200">{status.connectedAt ? new Date(status.connectedAt).toLocaleString('es-ES') : '—'}</p>}</div>
          </div>
          {status.lastError && <p className="rounded-lg bg-rose-500/10 p-3 text-sm text-rose-200">{status.lastError}</p>}

          <div className="flex flex-wrap gap-2">
            <button className="btn-primary" disabled={busy} onClick={() => action('/session/connect')}><PlugZap size={16} /> Conectar / reanudar</button>
            <button className="btn-secondary" disabled={busy} onClick={() => action('/session/disconnect')}><RefreshCw size={16} /> Desconectar</button>
            <button className="btn-danger" disabled={busy} onClick={() => { if (confirm('¿Cerrar sesión y borrar las credenciales locales?')) void action('/session/logout') }}><LogOut size={16} /> Cerrar sesión</button>
          </div>
          {!connected && <p className="text-xs text-slate-500">La sesión se restaura automáticamente al iniciar. Si no hay credenciales válidas, aparece un QR nuevo.</p>}
        </section>

        <section className="card flex flex-col items-center justify-center gap-4 text-center">
          <h2 className="font-semibold text-white">Vincular con código QR</h2>
          {qr ? (
            <>
              <div className="rounded-2xl bg-white p-4"><QRCodeSVG value={qr} size={216} level="M" /></div>
              <p className="max-w-xs text-xs text-slate-400">Abre WhatsApp en tu móvil → <b>Más opciones</b> → <b>Dispositivos vinculados</b> → <b>Vincular dispositivo</b>. El QR se actualiza solo cuando expira.</p>
            </>
          ) : (
            <div className="flex h-[248px] w-full flex-col items-center justify-center gap-2 rounded-2xl border border-dashed border-white/10 text-slate-500">
              <Link2 size={28} />
              {loading ? <Skeleton className="h-4 w-40" /> : <p className="text-sm">{connected ? 'Cuenta vinculada correctamente' : 'Esperando código QR...'}</p>}
            </div>
          )}
        </section>
      </div>

      <section className="card">
        <h2 className="mb-1 font-semibold text-white">Audiencia de estados</h2>
        <p className="subtitle mb-4">Contactos que recibirán tus estados personales. Se obtienen de la sincronización de WhatsApp; tu propio JID se añade siempre.</p>
        <div className="flex flex-wrap gap-2">
          {loading ? <div className="flex flex-wrap gap-2">{Array.from({ length: 8 }).map((_, i) => <Skeleton key={i} className="h-6 w-28 rounded-full" />)}</div> : audience.length ? audience.slice(0, 60).map(jid => <span key={jid} className="badge bg-white/5 text-slate-300">{jid}</span>) : <span className="text-sm text-slate-500">Sin contactos sincronizados todavía.</span>}
        </div>
        <p className="mt-4 text-xs text-slate-500">Total: {audience.length} contactos. La audiencia real está sujeta a la privacidad configurada en WhatsApp.</p>
      </section>
    </div>
  )
}

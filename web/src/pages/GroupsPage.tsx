import { useEffect, useMemo, useState } from 'react'
import { Check, RefreshCw, Search, Star, Users } from 'lucide-react'
import { api } from '../api'
import type { Group, GroupList } from '../types'
import { EmptyState, ErrorBox, GridSkeleton } from '../components/Common'
import { useEvents } from '../hooks/useEvents'

export function GroupsPage() {
  const [groups, setGroups] = useState<Group[]>([])
  const [lists, setLists] = useState<GroupList[]>([])
  const [selected, setSelected] = useState<string[]>([])
  const [search, setSearch] = useState('')
  const [favoriteOnly, setFavoriteOnly] = useState(false)
  const [listFilter, setListFilter] = useState('')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [newList, setNewList] = useState('')

  const load = async () => {
    setLoading(true); setError(null)
    try {
      const params = new URLSearchParams()
      if (search) params.set('search', search)
      if (favoriteOnly) params.set('favorite', 'true')
      if (listFilter) params.set('listId', listFilter)
      const [g, l, s] = await Promise.all([
        api.get<Group[]>(`/groups?${params}`),
        api.get<GroupList[]>('/groups/lists'),
        api.get<{ jids: string[] }>('/groups/selection'),
      ])
      setGroups(g); setLists(l); setSelected(s.jids)
    } catch (e) { setError(String(e)) }
    finally { setLoading(false) }
  }

  useEffect(() => { void load() }, [search, favoriteOnly, listFilter])
  useEvents(event => { if (event.type === 'groups.synced') void load() })

  const toggle = async (jid: string) => {
    const next = selected.includes(jid) ? selected.filter(x => x !== jid) : [...selected, jid]
    setSelected(next)
    try { await api.put('/groups/selection', { jids: next }) } catch (e) { setError(String(e)) }
  }

  const sync = async () => {
    setBusy(true); setError(null)
    try { await api.post('/groups/sync'); await load() } catch (e) { setError(String(e)) }
    finally { setBusy(false) }
  }
  const [busy, setBusy] = useState(false)

  const selectedVisible = useMemo(() => groups.filter(g => selected.includes(g.jid)).length, [groups, selected])

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div><h1 className="title">Grupos</h1><p className="subtitle">Grupos reales sincronizados desde tu cuenta de WhatsApp.</p></div>
        <button className="btn-primary" onClick={sync} disabled={busy}><RefreshCw size={16} className={busy ? 'animate-spin' : ''} /> Sincronizar grupos</button>
      </div>
      <ErrorBox error={error} />

      <div className="card flex flex-wrap items-center gap-3">
        <div className="relative min-w-[220px] flex-1">
          <Search className="absolute left-3 top-2.5 text-slate-500" size={16} />
          <input className="input pl-9" placeholder="Buscar por nombre o ID..." value={search} onChange={e => setSearch(e.target.value)} />
        </div>
        <select className="input max-w-[200px]" value={listFilter} onChange={e => setListFilter(e.target.value)}>
          <option value="">Todas las listas</option>
          {lists.map(l => <option key={l.id} value={l.id}>{l.name}</option>)}
        </select>
        <label className="flex cursor-pointer items-center gap-2 text-sm text-slate-300">
          <input type="checkbox" checked={favoriteOnly} onChange={e => setFavoriteOnly(e.target.checked)} /> Favoritos
        </label>
        <div className="flex items-center gap-2">
          <button className="btn-secondary" onClick={async () => { const all = groups.map(g => g.jid); setSelected([...new Set([...selected, ...all])]); await api.put('/groups/selection', { jids: [...new Set([...selected, ...all])] }) }}>Seleccionar todos</button>
          <button className="btn-secondary" onClick={async () => { setSelected([]); await api.put('/groups/selection', { jids: [] }) }}>Deseleccionar</button>
        </div>
      </div>

      <div className="card">
        <div className="mb-4 flex items-center justify-between">
          <p className="text-sm text-slate-300">{groups.length} grupos · {selectedVisible} visibles seleccionados · {selected.length} en total</p>
          <div className="flex gap-2">
            <input className="input w-40" placeholder="Nueva lista" value={newList} onChange={e => setNewList(e.target.value)} />
            <button className="btn-secondary" onClick={async () => { if (!newList.trim()) return; await api.post('/groups/lists', { name: newList.trim() }); setNewList(''); await load() }}>Crear lista</button>
          </div>
        </div>

        {loading ? <GridSkeleton count={6} /> : groups.length === 0 ? <EmptyState icon={<Users size={30} />} title="No hay grupos" text="Sincroniza tus grupos para verlos aquí." /> : (
          <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
            {groups.map(g => (
              <div key={g.jid} className={`rounded-xl border p-4 transition-colors ${selected.includes(g.jid) ? 'border-brand-500/60 bg-brand-500/5' : 'border-white/5 bg-surface-900'}`}>
                <div className="flex items-start gap-3">
                  <button onClick={() => toggle(g.jid)} className={`mt-0.5 grid h-5 w-5 shrink-0 place-items-center rounded border ${selected.includes(g.jid) ? 'border-brand-500 bg-brand-500 text-white' : 'border-slate-600'}`}>
                    {selected.includes(g.jid) && <Check size={13} />}
                  </button>
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-medium text-slate-100">{g.customName || g.subject}</p>
                    <p className="truncate text-xs text-slate-500">{g.jid}</p>
                    <p className="mt-2 text-xs text-slate-400">{g.participants} participantes</p>
                    <div className="mt-2 flex flex-wrap gap-1">
                      {g.lists?.map(l => <span key={l.id} className="badge bg-white/5 text-slate-400">{l.name}</span>)}
                    </div>
                  </div>
                  <button title="Favorito" onClick={async () => { await api.patch(`/groups/${encodeURIComponent(g.jid)}/favorite`, { favorite: !g.isFavorite }); await load() }} className={g.isFavorite ? 'text-amber-400' : 'text-slate-600 hover:text-amber-400'}><Star size={17} fill={g.isFavorite ? 'currentColor' : 'none'} /></button>
                </div>
                <div className="mt-3 flex flex-wrap gap-1 border-t border-white/5 pt-3">
                  {lists.map(l => {
                    const active = g.lists?.some(x => x.id === l.id)
                    return <button key={l.id} onClick={async () => {
                      if (active) await api.delete(`/groups/lists/${l.id}/members/${encodeURIComponent(g.jid)}`)
                      else await api.post(`/groups/lists/${l.id}/members`, { jid: g.jid })
                      await load()
                    }} className={`badge ${active ? 'bg-brand-500/20 text-brand-300' : 'bg-white/5 text-slate-500 hover:text-slate-300'}`}>{l.name}</button>
                  })}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}

import { useEffect, useRef, useState } from 'react'
import { Folder, ImagePlus, Tag, Trash2, UploadCloud } from 'lucide-react'
import { api, mediaUrl } from '../api'
import type { MediaAsset } from '../types'
import { ErrorBox, GridSkeleton, Modal } from '../components/Common'

export function MediaPage() {
  const [assets, setAssets] = useState<MediaAsset[]>([])
  const [folders, setFolders] = useState<{ id: string; name: string }[]>([])
  const [collections, setCollections] = useState<{ id: string; name: string }[]>([])
  const [captions, setCaptions] = useState<{ id: string; text: string }[]>([])
  const [search, setSearch] = useState('')
  const [kind, setKind] = useState('')
  const [edit, setEdit] = useState<MediaAsset | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [products, setProducts] = useState<{ id: string; name: string }[]>([])
  const [uploading, setUploading] = useState(false)
  const [loading, setLoading] = useState(true)
  const fileRef = useRef<HTMLInputElement>(null)

  const load = async () => {
    setLoading(true)
    try {
      const params = new URLSearchParams()
      if (search) params.set('search', search)
      if (kind) params.set('kind', kind)
      const [a, f, c, cap, prods] = await Promise.all([
        api.get<MediaAsset[]>(`/media?${params}`),
        api.get<{ id: string; name: string }[]>('/media/folders'),
        api.get<{ id: string; name: string }[]>('/media/collections'),
        api.get<{ id: string; text: string }[]>('/media/captions'),
        api.get<{ id: string; name: string }[]>('/ai/products'),
      ])
      setAssets(a); setFolders(f); setCollections(c); setCaptions(cap); setProducts(prods)
    } catch (e) { setError(String(e)) }
    finally { setLoading(false) }
  }
  useEffect(() => { void load() }, [search, kind])

  const upload = async (files: FileList | File[]) => {
    const list = Array.from(files)
    if (!list.length) return
    setUploading(true); setError(null)
    try { await api.upload(list); await load() } catch (e) { setError(String(e)) }
    finally { setUploading(false); if (fileRef.current) fileRef.current.value = '' }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div><h1 className="title">Biblioteca multimedia</h1><p className="subtitle">Fotografías y vídeos locales, sin duplicar archivos (hash SHA-256).</p></div>
        <button className="btn-primary" onClick={() => fileRef.current?.click()} disabled={uploading}><UploadCloud size={16} /> {uploading ? 'Importando...' : 'Importar'}</button>
        <input ref={fileRef} type="file" multiple hidden accept="image/*,video/*" onChange={e => e.target.files && void upload(e.target.files)} />
      </div>
      <ErrorBox error={error} />
      {notice && <p className="mb-4 rounded-lg bg-emerald-500/10 p-3 text-sm text-emerald-200">{notice}</p>}

      <div className="grid gap-4 lg:grid-cols-3">
        <section className="card">
          <h2 className="mb-3 font-semibold text-white">Carpetas</h2>
          <FolderManager items={folders} onReload={load} endpoint="folders" />
        </section>
        <section className="card">
          <h2 className="mb-3 font-semibold text-white">Colecciones</h2>
          <FolderManager items={collections} onReload={load} endpoint="collections" />
        </section>
        <section className="card">
          <h2 className="mb-3 font-semibold text-white">Captions reutilizables</h2>
          <CaptionManager items={captions} onReload={load} />
        </section>
      </div>

      <section className="card">
        <div className="mb-4 flex flex-wrap gap-2">
          <input className="input max-w-xs" placeholder="Buscar por nombre o caption..." value={search} onChange={e => setSearch(e.target.value)} />
          <select className="input max-w-[160px]" value={kind} onChange={e => setKind(e.target.value)}><option value="">Todos</option><option value="image">Fotografías</option><option value="video">Vídeos</option></select>
          <div onDragOver={e => e.preventDefault()} onDrop={e => { e.preventDefault(); void upload(e.dataTransfer.files) }} className="flex flex-1 items-center justify-center rounded-lg border border-dashed border-white/10 text-xs text-slate-500">Arrastra archivos aquí para importar</div>
        </div>
        {loading ? <GridSkeleton count={8} /> : assets.length === 0 ? <p className="py-10 text-center text-sm text-slate-500">Biblioteca vacía.</p> : (
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 xl:grid-cols-6">
            {assets.map(a => (
              <div key={a.id} className="group overflow-hidden rounded-xl border border-white/5 bg-surface-900">
                {a.kind === 'image'
                  ? <img src={mediaUrl(a.id)} alt={a.name} className="h-32 w-full object-cover" />
                  : <div className="grid h-32 w-full place-items-center text-slate-500"><ImagePlus size={28} /></div>}
                <div className="p-2">
                  <p className="truncate text-xs text-slate-200">{a.name}</p>
                  <p className="truncate text-[10px] text-slate-500">{a.caption || 'Sin caption'}</p>
                  <select
                    className="input mt-2 !py-1 !text-[10px]"
                    value=""
                    onChange={async e => {
                      const productId = e.target.value
                      if (!productId) return
                      try {
                        setNotice(null)
                        await api.post(`/ai/products/${productId}/media`, { mediaId: a.id })
                        setNotice(`"${a.name}" vinculada al producto. El agente la usará para identificar consultas.`)
                      } catch (err) { setError(String(err)) }
                    }}
                  >
                    <option value="">Vincular a producto IA...</option>
                    {products.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
                  </select>
                  <div className="mt-2 flex gap-1">
                    <button className="btn-secondary !px-2 !py-1 !text-[10px]" onClick={() => setEdit(a)}><Tag size={11} /> Editar</button>
                    <button className="btn-danger !px-2 !py-1 !text-[10px]" onClick={async () => { await api.delete(`/media/${a.id}`); await load() }}><Trash2 size={11} /></button>
                  </div>
                  <select
                    className="input mt-1 !px-1 !py-1 !text-[10px]"
                    value=""
                    onChange={async e => {
                      const productId = e.target.value
                      if (!productId) return
                      try {
                        await api.post(`/ai/products/${productId}/media`, { mediaId: a.id })
                        const nombre = products.find(p => p.id === productId)?.name ?? 'producto'
                        setNotice(`Fotografía vinculada a ${nombre}. El agente ya puede identificarla.`)
                      } catch (err) { setError(String(err)) }
                    }}
                  >
                    <option value="">Vincular a producto IA...</option>
                    {products.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
                  </select>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      <Modal open={!!edit} onClose={() => setEdit(null)} title="Editar recurso">
        {edit && (
          <div className="space-y-4">
            <p className="text-sm text-slate-400">{edit.name}</p>
            <div><label className="label">Caption</label><textarea className="input min-h-[90px]" value={edit.caption ?? ''} onChange={e => setEdit({ ...edit, caption: e.target.value })} /></div>
            <div><label className="label">Etiquetas (separadas por coma)</label><input className="input" value={edit.tags.join(',')} onChange={e => setEdit({ ...edit, tags: e.target.value.split(',').map(s => s.trim()).filter(Boolean) })} /></div>
            <div className="grid grid-cols-2 gap-3">
              <div><label className="label">Carpeta</label><select className="input" value={edit.folderId ?? ''} onChange={e => setEdit({ ...edit, folderId: e.target.value || null })}><option value="">Sin carpeta</option>{folders.map(f => <option key={f.id} value={f.id}>{f.name}</option>)}</select></div>
              <div><label className="label">Colección</label><select className="input" value={edit.collectionId ?? ''} onChange={e => setEdit({ ...edit, collectionId: e.target.value || null })}><option value="">Sin colección</option>{collections.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select></div>
            </div>
            <button className="btn-primary" onClick={async () => { await api.patch(`/media/${edit.id}`, { caption: edit.caption, tags: edit.tags, folderId: edit.folderId, collectionId: edit.collectionId }); setEdit(null); await load() }}>Guardar</button>
          </div>
        )}
      </Modal>
    </div>
  )
}

function FolderManager({ items, onReload, endpoint }: { items: { id: string; name: string }[]; onReload: () => Promise<void>; endpoint: 'folders' | 'collections' }) {
  const [name, setName] = useState('')
  return (
    <div className="space-y-2">
      <div className="flex gap-2"><input className="input" placeholder={`Nueva ${endpoint === 'folders' ? 'carpeta' : 'colección'}`} value={name} onChange={e => setName(e.target.value)} /><button className="btn-secondary" onClick={async () => { if (!name.trim()) return; await api.post(`/media/${endpoint}`, { name }); setName(''); await onReload() }}><Folder size={14} /></button></div>
      {items.map(item => (
        <div key={item.id} className="flex items-center justify-between rounded-lg bg-surface-900 px-3 py-2 text-sm">
          <span className="text-slate-300">{item.name}</span>
          <button className="text-slate-500 hover:text-rose-300" onClick={async () => { await api.delete(`/media/${endpoint}/${item.id}`); await onReload() }}><Trash2 size={14} /></button>
        </div>
      ))}
      {!items.length && <p className="text-xs text-slate-500">Vacío</p>}
    </div>
  )
}

function CaptionManager({ items, onReload }: { items: { id: string; text: string }[]; onReload: () => Promise<void> }) {
  const [text, setText] = useState('')
  return (
    <div className="space-y-2">
      <div className="flex gap-2"><input className="input" placeholder="Nuevo caption" value={text} onChange={e => setText(e.target.value)} /><button className="btn-secondary" onClick={async () => { if (!text.trim()) return; await api.post('/media/captions', { text }); setText(''); await onReload() }}><Tag size={14} /></button></div>
      <div className="max-h-40 space-y-1 overflow-y-auto">
        {items.map(item => (
          <div key={item.id} className="flex items-start justify-between gap-2 rounded-lg bg-surface-900 px-3 py-2 text-xs">
            <span className="line-clamp-2 text-slate-300">{item.text}</span>
            <button className="text-slate-500 hover:text-rose-300" onClick={async () => { await api.delete(`/media/captions/${item.id}`); await onReload() }}><Trash2 size={13} /></button>
          </div>
        ))}
        {!items.length && <p className="text-xs text-slate-500">Vacío</p>}
      </div>
    </div>
  )
}

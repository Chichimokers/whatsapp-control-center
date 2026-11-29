import { useEffect, useRef, useState } from 'react'
import { Check, FileUp, ImagePlus, Plus, ScanEye, Trash2 } from 'lucide-react'
import { api, mediaUrl } from '../../api'
import type { MediaAsset, Product } from '../../types'
import { ErrorBox, formatDate, GridSkeleton, Modal } from '../../components/Common'

interface Draft {
  name: string
  identifier: string
  description: string
  category: string
  price: string
  currency: string
  availability: string
  features: string
  specifications: string
  variants: string
  warranty: string
  commercialTerms: string
  delivery: string
  payment: string
  additional: string
  keywords: string
  active: boolean
}

const empty: Draft = {
  name: '', identifier: '', description: '', category: '', price: '', currency: 'USD', availability: 'available',
  features: '', specifications: '', variants: '', warranty: '', commercialTerms: '', delivery: '', payment: '', additional: '', keywords: '', active: true,
}
const splitLines = (v: string) => v.split('\n').map(s => s.trim()).filter(Boolean)

export function AiProductsPage() {
  const [products, setProducts] = useState<Product[]>([])
  const [selected, setSelected] = useState<Product | null>(null)
  const [editing, setEditing] = useState<Draft | null>(null)
  const [editId, setEditId] = useState<string | null>(null)
  const [media, setMedia] = useState<MediaAsset[]>([])
  const [linkSelection, setLinkSelection] = useState<string[]>([])
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const docRef = useRef<HTMLInputElement>(null)
  const imageRef = useRef<HTMLInputElement>(null)

  const load = async () => {
    setLoading(true)
    try {
      setProducts(await api.get<Product[]>('/ai/products'))
      setMedia(await api.get<MediaAsset[]>('/media'))
    } catch (e) { setError(String(e)) }
    finally { setLoading(false) }
  }
  useEffect(() => { void load() }, [])

  const open = async (id: string) => {
    setLinkSelection([])
    try { setSelected(await api.get<Product>(`/ai/products/${id}`)) } catch (e) { setError(String(e)) }
  }

  const edit = (p?: Product) => {
    setEditId(p?.id ?? null)
    setEditing(p ? {
      name: p.name, identifier: p.identifier, description: p.description ?? '', category: p.category ?? '',
      price: p.price === null || p.price === undefined ? '' : String(p.price), currency: p.currency,
      availability: p.availability, features: (p.features ?? []).join('\n'), specifications: (p.specifications ?? []).join('\n'),
      variants: (p.variants ?? []).join('\n'), warranty: p.warranty ?? '', commercialTerms: p.commercialTerms ?? '',
      delivery: p.delivery ?? '', payment: p.payment ?? '', additional: p.additional ?? '', keywords: (p.keywords ?? []).join(', '), active: p.active,
    } : { ...empty })
  }

  const save = async () => {
    if (!editing) return
    setError(null)
    const body = {
      ...editing,
      price: editing.price ? Number(editing.price) : null,
      features: splitLines(editing.features), specifications: splitLines(editing.specifications),
      variants: splitLines(editing.variants), keywords: editing.keywords.split(',').map(s => s.trim()).filter(Boolean),
    }
    try {
      if (editId) await api.patch(`/ai/products/${editId}`, body)
      else await api.post('/ai/products', body)
      setEditing(null); setEditId(null); await load()
    } catch (e) { setError(String(e)) }
  }

  return (
    <div className="space-y-6">
      <div className="flex items-end justify-between">
        <div><h1 className="title">Base de conocimiento comercial</h1><p className="subtitle">Productos, FAQ, documentos y análisis visual pendiente de confirmación.</p></div>
        <button className="btn-primary" onClick={() => edit()}><Plus size={16} /> Nuevo producto</button>
      </div>
      <ErrorBox error={error} />

      {loading ? <GridSkeleton count={6} /> : products.length === 0 ? (
        <div className="card"><p className="py-10 text-center text-sm text-slate-500">No hay productos registrados. El agente no responderá hasta existir conocimiento oficial.</p></div>
      ) : (
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {products.map(p => (
            <div key={p.id} className="card space-y-2">
              <div className="flex items-start justify-between gap-2">
                <div><h2 className="font-semibold text-white">{p.name}</h2><p className="font-mono text-xs text-slate-500">{p.identifier}</p></div>
                <span className={`badge ${p.active ? 'bg-emerald-500/15 text-emerald-300' : 'bg-slate-500/20 text-slate-400'}`}>{p.active ? 'activo' : 'inactivo'}</span>
              </div>
              <p className="line-clamp-2 text-sm text-slate-400">{p.description || 'Sin descripción'}</p>
              <p className="text-sm text-emerald-300">{p.price !== null && p.price !== undefined ? `${p.price} ${p.currency}` : 'Precio no registrado'}</p>
              <p className="text-xs text-slate-500">Disponibilidad: {p.availability} · {p.category || 'sin categoría'}</p>
              <p className="text-xs text-brand-300">{p._count?.media ?? 0} fotografía(s) vinculada(s)</p>
              <div className="flex gap-2">
                <button className="btn-secondary !px-2 !py-1 !text-xs" onClick={() => open(p.id)}><ImagePlus size={13} /> Abrir y vincular fotos</button>
                <button className="btn-secondary !px-2 !py-1 !text-xs" onClick={() => edit(p)}>Editar</button>
                <button className="btn-danger !px-2 !py-1 !text-xs" onClick={async () => { await api.delete(`/ai/products/${p.id}`); await load() }}><Trash2 size={13} /></button>
              </div>
            </div>
          ))}
        </div>
      )}

      <Modal open={!!editing} onClose={() => setEditing(null)} title={editId ? 'Editar producto' : 'Nuevo producto'} wide>
        {editing && (
          <div className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-3">
              <Field label="Nombre" value={editing.name} onChange={v => setEditing({ ...editing, name: v })} />
              <Field label="Identificador" value={editing.identifier} onChange={v => setEditing({ ...editing, identifier: v })} />
              <Field label="Categoría" value={editing.category} onChange={v => setEditing({ ...editing, category: v })} />
              <Field label="Precio (vacío = no registrado)" value={editing.price} onChange={v => setEditing({ ...editing, price: v })} />
              <Field label="Moneda" value={editing.currency} onChange={v => setEditing({ ...editing, currency: v })} />
              <Field label="Disponibilidad" value={editing.availability} onChange={v => setEditing({ ...editing, availability: v })} />
            </div>
            <label className="block"><span className="label">Descripción</span><textarea className="input min-h-[80px]" value={editing.description} onChange={e => setEditing({ ...editing, description: e.target.value })} /></label>
            <div className="grid gap-3 sm:grid-cols-2">
              <Area label="Características (una por línea)" value={editing.features} onChange={v => setEditing({ ...editing, features: v })} />
              <Area label="Especificaciones (una por línea)" value={editing.specifications} onChange={v => setEditing({ ...editing, specifications: v })} />
              <Area label="Variantes (una por línea)" value={editing.variants} onChange={v => setEditing({ ...editing, variants: v })} />
              <Field label="Palabras clave (separadas por coma)" value={editing.keywords} onChange={v => setEditing({ ...editing, keywords: v })} />
              <Field label="Garantía" value={editing.warranty} onChange={v => setEditing({ ...editing, warranty: v })} />
              <Field label="Condiciones comerciales" value={editing.commercialTerms} onChange={v => setEditing({ ...editing, commercialTerms: v })} />
              <Field label="Entrega" value={editing.delivery} onChange={v => setEditing({ ...editing, delivery: v })} />
              <Field label="Pago" value={editing.payment} onChange={v => setEditing({ ...editing, payment: v })} />
            </div>
            <label className="block"><span className="label">Información adicional</span><textarea className="input min-h-[60px]" value={editing.additional} onChange={e => setEditing({ ...editing, additional: e.target.value })} /></label>
            <label className="flex items-center gap-2 text-sm text-slate-300"><input type="checkbox" className="accent-brand-500" checked={editing.active} onChange={e => setEditing({ ...editing, active: e.target.checked })} /> Producto activo para el agente</label>
            <button className="btn-primary" onClick={save} disabled={!editing.name.trim() || !editing.identifier.trim()}>Guardar producto</button>
          </div>
        )}
      </Modal>

      <Modal open={!!selected} onClose={() => setSelected(null)} title={selected?.name ?? 'Producto'} wide>
        {selected && (
          <div className="space-y-5">
            <div className="grid gap-3 sm:grid-cols-3 text-sm">
              <div className="rounded-lg bg-surface-900 p-3"><p className="label">Precio</p><p className="text-slate-200">{selected.price !== null ? `${selected.price} ${selected.currency}` : 'No registrado'}</p></div>
              <div className="rounded-lg bg-surface-900 p-3"><p className="label">Disponibilidad</p><p className="text-slate-200">{selected.availability}</p></div>
              <div className="rounded-lg bg-surface-900 p-3"><p className="label">Garantía</p><p className="text-slate-200">{selected.warranty || 'No registrada'}</p></div>
            </div>

            <section className="rounded-xl border border-brand-500/30 bg-brand-500/5 p-3">
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="font-medium text-white">Fotografías vinculadas a este producto</h3>
                  <p className="text-xs text-slate-400">Así el agente identifica el producto cuando alguien responde a una publicación con una de estas imágenes.</p>
                </div>
                <span className="badge bg-brand-500/20 text-brand-300">{selected.media?.length ?? 0} vinculadas</span>
              </div>

              <div className="flex flex-wrap gap-2">
                {selected.media?.map(link => (
                  <div key={link.id} className="relative">
                    <img src={mediaUrl(link.media.id)} alt={link.media.name} className="h-16 w-20 rounded-lg object-cover ring-2 ring-brand-500/60" />
                    <button title="Desvincular" className="absolute right-0 top-0 rounded bg-black/80 p-0.5 text-white hover:text-rose-300" onClick={async () => { await api.delete(`/ai/products/${selected.id}/media/${link.media.id}`); await open(selected.id); await load() }}><Trash2 size={12} /></button>
                  </div>
                ))}
                {!selected.media?.length && <p className="text-xs text-slate-500">Aún no hay imágenes vinculadas. Selecciona varias abajo y pulsa «Vincular seleccionadas».</p>}
              </div>

              <div className="mt-3">
                <p className="label">Seleccionar de la biblioteca (varias a la vez)</p>
                <div className="grid max-h-56 grid-cols-3 gap-2 overflow-y-auto rounded-lg border border-white/10 bg-surface-900 p-2 sm:grid-cols-5">
                  {media.map(m => {
                    const linked = selected.media?.some(l => l.media.id === m.id)
                    const active = linkSelection.includes(m.id)
                    return (
                      <button
                        key={m.id}
                        type="button"
                        disabled={linked}
                        onClick={() => setLinkSelection(active ? linkSelection.filter(id => id !== m.id) : [...linkSelection, m.id])}
                        className={`relative overflow-hidden rounded-lg border-2 text-left ${linked ? 'border-emerald-500/60 opacity-70' : active ? 'border-brand-500' : 'border-transparent'}`}
                      >
                        <img src={mediaUrl(m.id)} alt={m.name} className="h-14 w-full object-cover" />
                        {active && <span className="absolute right-1 top-1 grid h-4 w-4 place-items-center rounded-full bg-brand-500 text-white"><Check size={10} /></span>}
                        {linked && <span className="absolute bottom-0 left-0 right-0 bg-black/70 text-center text-[9px] text-emerald-300">vinculada</span>}
                        <p className="truncate bg-black/50 px-1 text-[9px] text-slate-300">{m.name}</p>
                      </button>
                    )
                  })}
                </div>
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  <button className="btn-primary" disabled={!linkSelection.length} onClick={async () => {
                    await api.post(`/ai/products/${selected.id}/media/batch`, { mediaIds: linkSelection })
                    setLinkSelection([])
                    await open(selected.id)
                    await load()
                  }}><ImagePlus size={15} /> Vincular seleccionadas ({linkSelection.length})</button>
                  <button className="btn-secondary" onClick={() => setLinkSelection([])} disabled={!linkSelection.length}>Limpiar selección</button>
                </div>
              </div>
            </section>

            <section>
              <h3 className="mb-2 font-medium text-slate-200">Preguntas frecuentes</h3>
              <div className="space-y-2">
                {selected.faqs?.map(f => (
                  <div key={f.id} className="flex items-start justify-between gap-2 rounded-lg bg-surface-900 p-2 text-sm">
                    <div><p className="text-slate-200">{f.question}</p><p className="text-slate-500">{f.answer}</p></div>
                    <button className="text-slate-500 hover:text-rose-300" onClick={async () => { await api.delete(`/ai/products/${selected.id}/faq/${f.id}`); await open(selected.id); await load() }}><Trash2 size={13} /></button>
                  </div>
                ))}
              </div>
              <FaqForm productId={selected.id} onDone={() => { void open(selected.id); void load() }} />
            </section>

            <section>
              <h3 className="mb-2 font-medium text-slate-200">Documentos importados</h3>
              <input ref={docRef} type="file" hidden accept=".txt,.md,.csv,.json,.pdf,.docx,.xlsx,.xls" onChange={async e => {
                const file = e.target.files?.[0]
                if (!file) return
                try {
                  setError(null)
                  await api.uploadOne(`/ai/products/${selected.id}/documents`, 'file', file)
                  await open(selected.id)
                } catch (err) { setError(String(err)) }
                if (docRef.current) docRef.current.value = ''
              }} />
              <button className="btn-secondary mb-2" onClick={() => docRef.current?.click()}><FileUp size={15} /> Importar PDF / DOCX / Excel / CSV / MD</button>
              <div className="space-y-1">
                {selected.documents?.map(d => (
                  <div key={d.id} className="flex items-center justify-between rounded-lg bg-surface-900 p-2 text-sm">
                    <span className="truncate text-slate-300">{d.name} <span className="text-xs text-slate-500">({d.kind})</span></span>
                    <button className="text-slate-500 hover:text-rose-300" onClick={async () => { await api.delete(`/ai/products/${selected.id}/documents/${d.id}`); await open(selected.id) }}><Trash2 size={13} /></button>
                  </div>
                ))}
                {!selected.documents?.length && <p className="text-xs text-slate-500">Sin documentos.</p>}
              </div>
            </section>

            <VisionPanel productId={selected.id} onDone={() => { void open(selected.id); void load() }} imageRef={imageRef} />
            <p className="text-xs text-slate-600">Actualizado: {formatDate(selected.updatedAt)}</p>
          </div>
        )}
      </Modal>
    </div>
  )
}

function Field({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  return <label className="block"><span className="label">{label}</span><input className="input" value={value} onChange={e => onChange(e.target.value)} /></label>
}
function Area({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  return <label className="block"><span className="label">{label}</span><textarea className="input min-h-[64px]" value={value} onChange={e => onChange(e.target.value)} /></label>
}

function FaqForm({ productId, onDone }: { productId: string; onDone: () => void }) {
  const [q, setQ] = useState('')
  const [a, setA] = useState('')
  return (
    <div className="mt-2 grid gap-2 sm:grid-cols-[1fr_1fr_auto]">
      <input className="input" placeholder="Pregunta" value={q} onChange={e => setQ(e.target.value)} />
      <input className="input" placeholder="Respuesta" value={a} onChange={e => setA(e.target.value)} />
      <button className="btn-secondary" onClick={async () => { if (!q.trim() || !a.trim()) return; await api.post(`/ai/products/${productId}/faq`, { question: q, answer: a }); setQ(''); setA(''); onDone() }}><Plus size={14} /> Añadir</button>
    </div>
  )
}

function VisionPanel({ productId, onDone, imageRef }: { productId: string; onDone: () => void; imageRef: React.RefObject<HTMLInputElement | null> }) {
  const [proposal, setProposal] = useState<{ id: string; proposal: Record<string, unknown> } | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  return (
    <section className="rounded-xl border border-white/10 bg-surface-800 p-3">
      <h3 className="mb-2 font-medium text-slate-200">Análisis visual (propuesta pendiente de revisión)</h3>
      <input ref={imageRef} type="file" hidden accept="image/*" onChange={async e => {
        const file = e.target.files?.[0]
        if (!file) return
        setBusy(true); setError(null)
        try {
          const result = await api.uploadOne<{ id: string; proposal: Record<string, unknown> }>('/ai/vision/analyze', 'file', file, { productId })
          setProposal(result)
        } catch (err) { setError(String(err)) }
        finally { setBusy(false); if (imageRef.current) imageRef.current.value = '' }
      }} />
      <button className="btn-secondary" disabled={busy} onClick={() => imageRef.current?.click()}><ScanEye size={15} /> {busy ? 'Analizando...' : 'Analizar fotografía con NVIDIA'}</button>
      {error && <p className="mt-2 text-sm text-rose-300">{error}</p>}
      {proposal && (
        <div className="mt-3 space-y-2">
          <pre className="max-h-52 overflow-auto rounded-lg bg-surface-950 p-3 text-xs text-slate-300">{JSON.stringify(proposal.proposal, null, 2)}</pre>
          <button className="btn-primary" onClick={async () => {
            await api.post(`/ai/vision/proposals/${proposal.id}/confirm`, {
              productId,
              name: String(proposal.proposal.nombre_probable ?? ''),
              description: String(proposal.proposal.notas ?? ''),
              features: Array.isArray(proposal.proposal.caracteristicas_visibles) ? proposal.proposal.caracteristicas_visibles.map(String) : [],
            })
            setProposal(null); onDone()
          }}>Confirmar datos revisados</button>
        </div>
      )}
      <p className="mt-2 text-xs text-slate-500">La imagen nunca se usa como prueba de precio, existencia o especificaciones técnicas.</p>
    </section>
  )
}

import { useState } from 'react'
import { Sparkles } from 'lucide-react'
import { api } from '../api'

interface Props {
  mediaIds: string[]
  /** Si se indica, se guarda un caption por archivo. Si no, se usa el modo texto único. */
  onCaption?: (id: string, text: string) => void
  singleValue?: string
  onSingleChange?: (text: string) => void
  contextName?: string
  productId?: string
  extra?: string
}

export function AiCaptionControls({ mediaIds, onCaption, singleValue, onSingleChange, contextName, productId, extra }: Props) {
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const canGenerate = mediaIds.length > 0 || !!productId

  const generateOne = async (mediaId?: string) => {
    if (!canGenerate) return
    setBusy(mediaId ?? 'single'); setError(null)
    try {
      const result = await api.post<{ caption: string; warning?: string | null }>('/ai/captions/generate', {
        mediaId: mediaId || undefined,
        productId: productId || undefined,
        campaignName: contextName,
        extra,
      })
      if (onCaption && mediaId) onCaption(mediaId, result.caption)
      else onSingleChange?.(result.caption)
      if (result.warning) setError(result.warning)
    } catch (err) { setError(String(err)) }
    finally { setBusy(null) }
  }

  const generateAll = async () => {
    for (const id of mediaIds) await generateOne(id)
  }

  return (
    <div className="rounded-lg border border-brand-500/25 bg-brand-500/5 p-3">
      <div className="flex flex-wrap items-center gap-2">
        <button className="btn-secondary !py-1 !text-xs" disabled={!canGenerate || busy !== null} onClick={() => void generateOne(mediaIds[0])}>
          <Sparkles size={14} /> {busy ? 'Generando...' : 'Generar caption con IA'}
        </button>
        <button className="btn-primary !py-1 !text-xs" disabled={!mediaIds.length || busy !== null} onClick={() => void generateAll()}>
          <Sparkles size={14} /> Generar todos ({mediaIds.length})
        </button>
        {!canGenerate && <span className="text-xs text-slate-500">Selecciona una foto o un producto para dar contexto.</span>}
      </div>
      {error && <p className="mt-2 text-xs text-rose-300">{error}</p>}
      <p className="mt-2 text-[11px] text-slate-500">La sugerencia usa la ficha del producto vinculado a la imagen. Siempre puedes editarla antes de enviar.</p>
    </div>
  )
}

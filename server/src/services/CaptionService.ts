import { prisma } from '../db.js'
import { child } from '../logger.js'
import { errorMessage, jsonArray } from '../utils.js'
import { settingsService } from './SettingsService.js'
import { nvidia } from './NvidiaAIService.js'
import { productService } from './ProductService.js'

const log = child('CaptionService')

export interface GenerateCaptionInput {
  mediaId?: string
  productId?: string
  campaignName?: string
  tone?: string
  extra?: string
}

export class CaptionService {
  async generate(input: GenerateCaptionInput) {
    let productId = input.productId ?? null
    let media = null
    if (input.mediaId) {
      media = await prisma.mediaAsset.findUnique({ where: { id: input.mediaId } })
      if (!productId) {
        const link = await prisma.productMedia.findFirst({ where: { mediaId: input.mediaId } })
        productId = link?.productId ?? null
      }
    }

    const context = productId ? await productService.buildContext(productId, input.campaignName ?? '') : null
    const visionEnabled = await settingsService.get<boolean>('ai.captionUseVision', false)
    let visualNotes = ''
    if (media && visionEnabled) {
      try {
        const fs = await import('node:fs/promises')
        const { config } = await import('../config.js')
        const buffer = await fs.readFile(`${config.mediaDir}/${media.relPath}`)
        const analysis = await nvidia.describeImage(
          buffer, media.mimeType,
          'Describe brevemente que se ve en esta imagen para un caption comercial. Solo hechos visibles.'
        )
        visualNotes = analysis.text.slice(0, 400)
      } catch (err) {
        log.warn({ err: errorMessage(err) }, 'analisis visual no disponible; se genera caption solo con conocimiento textual')
        visualNotes = ''
      }
    }

    const data = context ?? {}
    const system = [
      'Eres un redactor comercial local, directo y amable.',
      'Escribe UN caption listo para WhatsApp Web: máximo 2 frases, sin emojis excesivos y con una llamada a la acción.',
      'Usa EXCLUSIVAMENTE los datos del CONTEXTO y las NOTAS VISUALES. No inventes precios, existencias, garantías ni especificaciones.',
      'Si no hay precio registrado, no lo menciones; invita a consultar.',
      'Responde SOLO con el caption, sin comillas ni explicaciones.',
    ].join(' ')
    const block = [
      `CAMPANA: ${input.campaignName ?? 'General'}`,
      `ARCHIVO: ${media?.originalName ?? 'No indicado'}`,
      `TONO: ${input.tone ?? 'profesional y cercano'}`,
      `CONTEXTO COMERCIAL: ${JSON.stringify(data)}`,
      `NOTAS VISUALES: ${visualNotes || 'No disponibles'}`,
      input.extra ? `INSTRUCCIONES ADICIONALES: ${input.extra}` : '',
    ].filter(Boolean).join('\n')

    const result = await nvidia.chat(
      [
        { role: 'system', content: system },
        { role: 'user', content: block },
      ],
      { operation: 'caption', maxTokens: 2048, temperature: 0.5 }
    )

    let caption = result.text.replace(/^["']|["']$/g, '').trim()
    const contextNumbers: string[] = JSON.stringify({ data, visualNotes }).match(/\d+(?:[.,]\d+)?/g) ?? []
    const captionNumbers: string[] = caption.match(/\d+(?:[.,]\d+)?/g) ?? []
    const invented = captionNumbers.find(n => !contextNumbers.includes(n))
    if (invented) {
      caption = 'Disponible. Consulta por más información y precios.'
      log.warn({ invented }, 'caption generado con cifra no verificada; se reemplazo por texto seguro')
    }

    return {
      caption,
      model: result.model,
      latencyMs: result.latencyMs,
      productId,
      hasProductContext: !!context,
      visionUsed: !!visualNotes,
      warning: invented ? 'Se eliminó una cifra no verificada del caption generado.' : null,
    }
  }
}

export const captionService = new CaptionService()

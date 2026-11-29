import { child } from '../logger.js'
import { prisma } from '../db.js'
import { errorMessage } from '../utils.js'
import { settingsService } from './SettingsService.js'

const log = child('NvidiaAI')

export class NvidiaError extends Error {
  constructor(public status: number, message: string) {
    super(message)
  }
}

export interface ChatPart {
  type: 'text' | 'image_url'
  text?: string
  image_url?: { url: string }
}

export interface ChatMessage {
  role: 'system' | 'context' | 'user' | 'assistant'
  content: string | ChatPart[]
}

export interface NvidiaConfig {
  configured: boolean
  endpoint: string
  model: string
  visionModel: string
  temperature: number
  maxTokens: number
  timeoutMs: number
}

export interface NvidiaResult {
  text: string
  model: string
  latencyMs: number
  promptTokens?: number
  completionTokens?: number
  totalTokens?: number
}

export class NvidiaAIService {
  private async setting<T>(key: string, fallback: T): Promise<T> {
    return settingsService.get<T>(`ai.nvidia.${key}`, fallback)
  }

  /** La API Key NUNCA se expone por API ni se guarda en SQLite. */
  private getApiKey(): string | undefined {
    return (process.env.NVIDIA_API ?? process.env.NVIDIA_API_KEY ?? '').trim() || undefined
  }

  async getConfig(): Promise<NvidiaConfig> {
    return {
      configured: !!this.getApiKey(),
      endpoint: await this.setting('endpoint', 'https://integrate.api.nvidia.com/v1'),
      model: await this.setting('model', 'nvidia/nemotron-3.5-lightning-30b-a3b'),
      visionModel: await this.setting('visionModel', 'nvidia/nemotron-3.5-lightning-30b-a3b'),
      temperature: await this.setting('temperature', 0.2),
      maxTokens: await this.setting('maxTokens', 900),
      timeoutMs: await this.setting('timeoutMs', 30000),
    }
  }

  private async request(messages: ChatMessage[], opts: { model?: string; maxTokens?: number; temperature?: number; operation: string }): Promise<NvidiaResult> {
    const cfg = await this.getConfig()
    const apiKey = this.getApiKey()
    if (!apiKey) throw new NvidiaError(401, 'NVIDIA_API no está configurada en el entorno del servidor')
    const model = opts.model ?? cfg.model
    const started = Date.now()
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), cfg.timeoutMs)
    let response: globalThis.Response
    try {
      response = await fetch(`${cfg.endpoint.replace(/\/$/, '')}/chat/completions`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify({
          model,
          messages,
          temperature: opts.temperature ?? cfg.temperature,
          max_tokens: opts.maxTokens ?? cfg.maxTokens,
          stream: false,
        }),
        signal: controller.signal,
      })
    } catch (err) {
      const latencyMs = Date.now() - started
      await this.logUsage(opts.operation, model, latencyMs, false, errorMessage(err))
      if (!opts.operation.includes('_netretry')) {
        const { delay } = await import('../utils.js')
        await delay(600)
        return this.request(messages, { ...opts, operation: `${opts.operation}_netretry` })
      }
      throw new NvidiaError(0, `No se pudo conectar con NVIDIA: ${errorMessage(err)}`)
    } finally {
      clearTimeout(timer)
    }

    const text = await response.text()
    const latencyMs = Date.now() - started
    if (!response.ok) {
      let detail = ''
      try {
        const parsed = JSON.parse(text)
        detail = parsed?.message ?? parsed?.detail ?? parsed?.error?.message ?? ''
      } catch { detail = text.slice(0, 160) }
      const message = `NVIDIA devolvió HTTP ${response.status}${detail ? `: ${detail}` : ''}. Revisa la API Key, el modelo y los permisos del endpoint.`
      await this.logUsage(opts.operation, model, latencyMs, false, message)
      throw new NvidiaError(response.status, message)
    }

    try {
      const body = JSON.parse(text)
      const content = body?.choices?.[0]?.message?.content
      if ((typeof content !== 'string' || !content.trim()) && (opts.maxTokens ?? cfg.maxTokens) < 4096) {
        // Los modelos con razonamiento pueden agotar los tokens antes de emitir content.
        // Se reintenta una sola vez con el doble de presupuesto (sin simular nada).
        if (!opts.operation.includes('_retry')) {
          return this.request(messages, {
            ...opts,
            operation: `${opts.operation}_retry`,
            maxTokens: Math.min(4096, (opts.maxTokens ?? cfg.maxTokens) * 2),
          })
        }
      }
      if (typeof content !== 'string' || !content.trim()) {
        throw new Error('La respuesta de NVIDIA no contiene texto')
      }
      const usage = body?.usage ?? {}
      await this.logUsage(opts.operation, body?.model ?? model, latencyMs, true, undefined, usage)
      return {
        text: content.trim(),
        model: body?.model ?? model,
        latencyMs,
        promptTokens: usage.prompt_tokens,
        completionTokens: usage.completion_tokens,
        totalTokens: usage.total_tokens,
      }
    } catch (err) {
      await this.logUsage(opts.operation, model, latencyMs, false, errorMessage(err))
      throw new NvidiaError(502, `Respuesta inválida de NVIDIA: ${errorMessage(err)}`)
    }
  }

  private async logUsage(operation: string, model: string, latencyMs: number, ok: boolean, error?: string, usage?: Record<string, number>) {
    try {
      await prisma.aiUsageLog.create({
        data: {
          operation,
          model,
          latencyMs,
          ok,
          error: error?.slice(0, 500) ?? null,
          promptTokens: usage?.prompt_tokens ?? null,
          completionTokens: usage?.completion_tokens ?? null,
          totalTokens: usage?.total_tokens ?? null,
        },
      })
    } catch (err) {
      log.warn({ err }, 'no se pudo registrar el consumo de IA')
    }
  }

  async chat(messages: ChatMessage[], opts: { operation?: string; temperature?: number; maxTokens?: number } = {}) {
    return this.request(messages, { ...opts, operation: opts.operation ?? 'chat' })
  }

  async testConnection() {
    const cfg = await this.getConfig()
    const result = await this.request(
      [{ role: 'user', content: 'Responde exactamente: OK' }],
      { operation: 'test', model: cfg.model, maxTokens: 128, temperature: 0 }
    )
    return { ok: true, model: result.model, latencyMs: result.latencyMs, configured: cfg.configured }
  }

  async describeImage(buffer: Buffer, mimeType: string, prompt: string) {
    const cfg = await this.getConfig()
    const dataUrl = `data:${mimeType};base64,${buffer.toString('base64')}`
    return this.request(
      [{
        role: 'user',
        content: [
          { type: 'text', text: prompt },
          { type: 'image_url', image_url: { url: dataUrl } },
        ],
      }],
      { operation: 'vision', model: cfg.visionModel, maxTokens: 500, temperature: 0.1 }
    )
  }
}

export const nvidia = new NvidiaAIService()

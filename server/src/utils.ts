import crypto from 'node:crypto'

export function jsonArray<T = string>(value: string | null | undefined): T[] {
  if (!value) return []
  try {
    const parsed = JSON.parse(value)
    return Array.isArray(parsed) ? parsed : []
  } catch { return [] }
}

export function stringify(value: unknown): string {
  return JSON.stringify(value ?? [])
}

export function sha256(buffer: Buffer): string {
  return crypto.createHash('sha256').update(buffer).digest('hex')
}

export function nowPlusMinutes(minutes: number) {
  return new Date(Date.now() + minutes * 60_000)
}

export function delay(ms: number) {
  return new Promise(resolve => setTimeout(resolve, ms))
}

export function errorMessage(err: unknown): string {
  if (err instanceof Error) return err.message
  return String(err)
}

/** Acepta 24 h (09:00, 9:00) y 12 h (9:00 AM, 1:30 PM); devuelve HH:mm. */
/** Convierte campos JSON de Post guardados como texto en registros antiguos. */
export function normalizePost<T extends Record<string, any>>(post: T): T {
  for (const key of ['captions', 'mediaIds', 'groupJids', 'daysOfWeek', 'timesOfDay']) {
    const value = (post as any)[key]
    if (typeof value === 'string') (post as any)[key] = jsonArray(value)
    else if (!Array.isArray(value)) (post as any)[key] = []
  }
  return post
}

export function normalizeTimeOfDay(input: string): string | null {
  const value = input.trim()
  const meridiem = value.match(/^(\d{1,2}):(\d{2})\s*(AM|PM)$/i)
  if (meridiem) {
    let hour = Number(meridiem[1])
    const minute = Number(meridiem[2])
    if (hour < 1 || hour > 12 || minute > 59) return null
    hour = hour % 12
    if (meridiem[3].toUpperCase() === 'PM') hour += 12
    return `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`
  }
  const plain = value.match(/^(\d{1,2}):(\d{2})$/)
  if (!plain) return null
  const hour = Number(plain[1])
  const minute = Number(plain[2])
  if (hour > 23 || minute > 59) return null
  return `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`
}

export function normalizeTimeList(values: string[] | undefined): string[] {
  if (!values) return []
  return values.map(v => {
    const normalized = normalizeTimeOfDay(v)
    if (!normalized) throw new Error(`Horario inválido: "${v}". Usa HH:mm (24 h) o 9:00 AM/PM.`)
    return normalized
  })
}

export function toJid(phone: string): string {
  const cleaned = phone.replace(/[^\d]/g, '')
  return `${cleaned}@s.whatsapp.net`
}

export function normalizeJid(jid: string): string {
  return jid.replace(/:.*@/, '@').replace(/^(\d+)/, '+$1')
}

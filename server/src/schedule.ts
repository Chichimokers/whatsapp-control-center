import { jsonArray, normalizeTimeOfDay } from './utils.js'
import { nextCronRun } from './cron.js'

/** Fecha concreta para una frecuencia "una vez" indicada solo por HH:mm. */
export function onceDateFromTime(time: string | undefined, now = new Date()): Date | null {
  const normalized = time ? normalizeTimeOfDay(time) : null
  if (!normalized) return null
  const [hour, minute] = normalized.split(':').map(Number)
  const date = new Date(now)
  date.setHours(hour, minute, 0, 0)
  if (date <= now) date.setDate(date.getDate() + 1)
  return date
}

export interface NextRunInput {
  frequency: string
  cronExpression?: string | null
  timesOfDay: string
  daysOfWeek: string
  scheduledAt?: Date | null
}

/** Próxima ejecución futura según la configuración actual de una tarea. */
export function computeNextRun(input: NextRunInput, now = new Date()): Date | null {
  if (input.frequency === 'once' && input.scheduledAt) {
    return input.scheduledAt > now ? input.scheduledAt : null
  }
  if (input.frequency === 'cron' && input.cronExpression) {
    return nextCronRun(input.cronExpression, now)
  }
  const times = jsonArray<string>(input.timesOfDay).length ? jsonArray<string>(input.timesOfDay) : ['09:00']
  const days = jsonArray<number>(input.daysOfWeek)
  const cursor = new Date(now)
  cursor.setSeconds(0, 0)
  for (let i = 0; i < 400; i++) {
    const day = cursor.getDay()
    const allowed = input.frequency === 'daily' || ((input.frequency === 'weekly' || input.frequency === 'custom') && (days.length ? days.includes(day) : false))
    if (allowed) {
      for (const time of times) {
        const [hh, mm] = time.split(':').map(Number)
        if (!Number.isFinite(hh) || !Number.isFinite(mm)) continue
        const candidate = new Date(cursor)
        candidate.setHours(hh, mm, 0, 0)
        if (candidate > now) return candidate
      }
    }
    cursor.setDate(cursor.getDate() + 1)
    cursor.setHours(0, 0, 0, 0)
  }
  return null
}

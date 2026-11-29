/**
 * Intérprete de expresiones CRON de 5 campos (minuto hora día mes díaSemana).
 * Se usa node-cron para validar y para el tick global; aquí calculamos las
 * ocurrencias concretas para persistirlas como trabajos idempotentes en SQLite.
 */
export interface ParsedCron {
  minute: Set<number>
  hour: Set<number>
  day: Set<number>
  month: Set<number>
  weekday: Set<number>
  domRestricted: boolean
  dowRestricted: boolean
}

function parseField(raw: string, min: number, max: number): Set<number> {
  const values = new Set<number>()
  for (const piece of raw.split(',')) {
    if (!piece) throw new Error(`Campo CRON vacío: ${raw}`)
    const [range, stepRaw] = piece.split('/')
    const step = stepRaw === undefined ? 1 : Number(stepRaw)
    if (!Number.isInteger(step) || step < 1) throw new Error(`Paso CRON inválido: ${piece}`)
    let start: number
    let end: number
    if (range === '*' || range === '?') {
      start = min
      end = max
    } else if (range.includes('-')) {
      const [a, b] = range.split('-')
      start = Number(a)
      end = Number(b)
    } else {
      start = Number(range)
      end = start
    }
    if (!Number.isInteger(start) || !Number.isInteger(end) || start > end) {
      throw new Error(`Rango CRON inválido: ${piece}`)
    }
    for (let value = start; value <= end; value += step) {
      if (value >= min && value <= max) values.add(value)
    }
  }
  if (!values.size) throw new Error(`Campo CRON sin valores: ${raw}`)
  return values
}

export function parseCron(expression: string): ParsedCron {
  const fields = expression.trim().split(/\s+/)
  if (fields.length !== 5) {
    throw new Error('La expresión CRON debe tener 5 campos: minuto hora día mes díaSemana (ej. 0 9 * * 1-5)')
  }
  const weekdayField = parseField(fields[4].replaceAll('7', '0'), 0, 6)
  return {
    minute: parseField(fields[0], 0, 59),
    hour: parseField(fields[1], 0, 23),
    day: parseField(fields[2], 1, 31),
    month: parseField(fields[3], 1, 12),
    weekday: weekdayField,
    domRestricted: fields[2] !== '*',
    dowRestricted: fields[4] !== '*',
  }
}

export function assertCron(expression?: string | null) {
  if (!expression) return
  parseCron(expression)
}

function matches(date: Date, cron: ParsedCron): boolean {
  if (!cron.month.has(date.getMonth() + 1)) return false
  if (!cron.hour.has(date.getHours())) return false
  if (!cron.minute.has(date.getMinutes())) return false
  const dom = cron.day.has(date.getDate())
  const dow = cron.weekday.has(date.getDay())
  return cron.domRestricted && cron.dowRestricted ? dom || dow : dom && dow
}

/** Devuelve las ocurrencias vencidas entre `from` (exclusivo) y `to` (inclusivo). */
export function cronSlots(expression: string, from: Date, to: Date, limit = 50): Date[] {
  const cron = parseCron(expression)
  const cursor = new Date(from)
  cursor.setSeconds(0, 0)
  cursor.setMinutes(cursor.getMinutes() + 1)
  const slots: Date[] = []
  let iterations = 0
  while (cursor <= to && slots.length < limit && iterations < 400_000) {
    iterations++
    if (matches(cursor, cron)) slots.push(new Date(cursor))
    cursor.setMinutes(cursor.getMinutes() + 1)
  }
  return slots
}

/** Próxima ejecución futura tras `after`. */
export function nextCronRun(expression: string, after: Date): Date | null {
  const cron = parseCron(expression)
  const cursor = new Date(after)
  cursor.setSeconds(0, 0)
  cursor.setMinutes(cursor.getMinutes() + 1)
  for (let i = 0; i < 525_600; i++) {
    if (matches(cursor, cron)) return new Date(cursor)
    cursor.setMinutes(cursor.getMinutes() + 1)
  }
  return null
}

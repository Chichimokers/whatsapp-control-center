import { prisma } from '../db.js'

export class SettingsService {
  async get<T = unknown>(key: string, fallback: T): Promise<T> {
    const row = await prisma.setting.findUnique({ where: { key } })
    if (!row) return fallback
    try { return JSON.parse(row.value) as T } catch { return fallback }
  }

  async set(key: string, value: unknown) {
    await prisma.setting.upsert({
      where: { key },
      update: { value: JSON.stringify(value) },
      create: { key, value: JSON.stringify(value) },
    })
    return value
  }

  async all() {
    const rows = await prisma.setting.findMany()
    return Object.fromEntries(rows.map(r => {
      try { return [r.key, JSON.parse(r.value)] } catch { return [r.key, r.value] }
    }))
  }
}

export const settingsService = new SettingsService()

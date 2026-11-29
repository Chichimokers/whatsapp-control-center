import { prisma } from '../db.js'
import { bus } from '../events.js'
import { child } from '../logger.js'
import { errorMessage, stringify } from '../utils.js'
import { sessionService } from './WhatsAppSessionService.js'

const log = child('GroupService')
export const DEFAULT_LISTS = ['Amigos', 'Gaming', 'Clientes', 'Trabajo', 'Comunidad']
const SELECTION_KEY = 'group.selections'

export class WhatsAppGroupService {
  async seedLists() {
    for (const name of DEFAULT_LISTS) {
      await prisma.groupList.upsert({ where: { name }, update: {}, create: { name } })
    }
  }

  async sync() {
    await sessionService.ensureConnected()
    const remote = await sessionService.provider.fetchGroups()
    for (const g of remote) {
      await prisma.group.upsert({
        where: { jid: g.jid },
        update: { subject: g.subject, participants: g.participants, description: g.description, syncedAt: new Date() },
        create: { jid: g.jid, subject: g.subject, participants: g.participants, description: g.description },
      })
    }
    log.info({ groups: remote.length }, 'sincronización de grupos completada')
    bus.emitApp('groups.synced', { count: remote.length })
    return { synced: remote.length }
  }

  async list(params: { search?: string; favorite?: boolean; listId?: string } = {}) {
    const where: Record<string, unknown> = {}
    if (params.search) {
      where.OR = [
        { subject: { contains: params.search } },
        { customName: { contains: params.search } },
        { jid: { contains: params.search } },
      ]
    }
    if (params.favorite !== undefined) where.isFavorite = params.favorite
    if (params.listId) where.lists = { some: { listId: params.listId } }

    const groups = await prisma.group.findMany({
      where: where as never,
      include: { lists: { include: { list: true } } },
      orderBy: { subject: 'asc' },
    })
    const selection = await this.getSelection()
    return groups.map(g => ({
      ...g,
      lists: g.lists.map(l => l.list),
      selected: selection.includes(g.jid),
    }))
  }

  async get(jid: string) {
    return prisma.group.findUnique({ where: { jid }, include: { lists: { include: { list: true } } } })
  }

  async setFavorite(jid: string, favorite: boolean) {
    return prisma.group.update({ where: { jid }, data: { isFavorite: favorite } })
  }

  async setCustomName(jid: string, name: string | null) {
    return prisma.group.update({ where: { jid }, data: { customName: name } })
  }

  async getSelection(): Promise<string[]> {
    const row = await prisma.setting.findUnique({ where: { key: SELECTION_KEY } })
    if (!row) return []
    try { const v = JSON.parse(row.value); return Array.isArray(v) ? v : [] } catch { return [] }
  }

  async setSelection(jids: string[]) {
    await prisma.setting.upsert({
      where: { key: SELECTION_KEY },
      update: { value: stringify(jids) },
      create: { key: SELECTION_KEY, value: stringify(jids) },
    })
    return { count: jids.length }
  }

  async listAll() {
    return prisma.groupList.findMany({ include: { _count: { select: { groups: true } } }, orderBy: { name: 'asc' } })
  }

  async createList(name: string, color?: string) {
    return prisma.groupList.create({ data: { name, color } })
  }

  async deleteList(id: string) {
    await prisma.groupList.delete({ where: { id } })
    return { ok: true }
  }

  async setListMembers(listId: string, jids: string[]) {
    await prisma.$transaction([
      prisma.groupListMember.deleteMany({ where: { listId } }),
      prisma.groupListMember.createMany({
        data: jids.map(jid => ({ listId, groupJid: jid })),
      }),
    ])
    return { count: jids.length }
  }

  async addListMember(listId: string, jid: string) {
    return prisma.groupListMember.upsert({
      where: { listId_groupJid: { listId, groupJid: jid } },
      update: {},
      create: { listId, groupJid: jid },
    })
  }

  async removeListMember(listId: string, jid: string) {
    await prisma.groupListMember.deleteMany({ where: { listId, groupJid: jid } })
    return { ok: true }
  }

  async count() {
    return prisma.group.count()
  }

  async validateJids(jids: string[]): Promise<string[]> {
    if (!jids.length) return []
    const found = await prisma.group.findMany({ where: { jid: { in: jids } }, select: { jid: true } })
    return found.map(g => g.jid)
  }

  async safeSync() {
    try { return await this.sync() } catch (err) {
      const message = errorMessage(err)
      log.warn({ message }, 'sincronización diferida: WhatsApp no conectado')
      return { synced: 0, error: message }
    }
  }
}

export const groupService = new WhatsAppGroupService()

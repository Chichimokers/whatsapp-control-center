import { prisma } from '../db.js'
import { jsonArray, stringify } from '../utils.js'
import { productService } from './ProductService.js'
import { settingsService } from './SettingsService.js'

export interface RegisterPublicationInput {
  waMessageId: string
  kind: string
  campaignId?: string | null
  productId?: string | null
  mediaId?: string | null
  groupJid?: string | null
  caption?: string | null
  context?: unknown
}

export class PublicationService {
  private async windowMinutes() {
    return settingsService.get<number>('ai.serviceWindowMinutes', 4320)
  }

  async register(input: RegisterPublicationInput) {
    const existing = await prisma.publication.findUnique({ where: { waMessageId: input.waMessageId } })
    if (existing) return existing

    let productId = input.productId ?? null
    if (!productId && input.mediaId) {
      const link = await prisma.productMedia.findFirst({ where: { mediaId: input.mediaId } })
      productId = link?.productId ?? null
    }
    if (!productId && input.caption) {
      const mentioned = await productService.findMentioned(input.caption)
      productId = mentioned[0]?.id ?? null
    }

    const publishedAt = new Date()
    return prisma.publication.create({
      data: {
        waMessageId: input.waMessageId,
        campaignId: input.campaignId ?? null,
        productId,
        mediaId: input.mediaId ?? null,
        kind: input.kind,
        groupJid: input.groupJid ?? null,
        caption: input.caption ?? null,
        publishedAt,
        status: 'sent',
        context: stringify(input.context ?? {}),
        serviceWindowUntil: new Date(publishedAt.getTime() + await this.windowMinutes() * 60_000),
        agentEnabled: true,
      },
    })
  }

  async findByWaMessageId(waMessageId: string) {
    const pub = await prisma.publication.findUnique({
      where: { waMessageId },
      include: { product: { include: { faqs: true } }, campaign: true },
    })
    if (!pub || !pub.agentEnabled) return null
    if (pub.serviceWindowUntil && pub.serviceWindowUntil < new Date()) return null
    if (pub.campaign && !['active', 'completed'].includes(pub.campaign.status)) return null
    return pub
  }

  async activeForGroup(groupJid: string, sinceMinutes = 4320) {
    const since = new Date(Date.now() - sinceMinutes * 60_000)
    return prisma.publication.findMany({
      where: {
        groupJid,
        agentEnabled: true,
        publishedAt: { gte: since },
        serviceWindowUntil: { gt: new Date() },
      },
      include: { product: true, campaign: true },
      orderBy: { publishedAt: 'desc' },
      take: 20,
    })
  }

  async activeStatusPublications(sinceMinutes = 4320) {
    const since = new Date(Date.now() - sinceMinutes * 60_000)
    return prisma.publication.findMany({
      where: {
        kind: { startsWith: 'status_' },
        agentEnabled: true,
        publishedAt: { gte: since },
      },
      include: { product: true },
      orderBy: { publishedAt: 'desc' },
      take: 20,
    })
  }

  async recentActive(sinceMinutes = 180) {
    return prisma.publication.findMany({
      where: {
        productId: { not: null },
        agentEnabled: true,
        publishedAt: { gte: new Date(Date.now() - sinceMinutes * 60_000) },
        serviceWindowUntil: { gt: new Date() },
      },
      orderBy: { publishedAt: 'desc' },
      take: 5,
    })
  }

  async forProduct(productId: string, sinceMinutes = 4320) {
    return prisma.publication.findMany({
      where: {
        productId,
        agentEnabled: true,
        publishedAt: { gte: new Date(Date.now() - sinceMinutes * 60_000) },
        serviceWindowUntil: { gt: new Date() },
      },
      orderBy: { publishedAt: 'desc' },
      take: 5,
    })
  }

  async setAgentEnabled(id: string, enabled: boolean) {
    return prisma.publication.update({ where: { id }, data: { agentEnabled: enabled } })
  }

  async setForCampaign(campaignId: string, enabled: boolean) {
    return prisma.publication.updateMany({ where: { campaignId }, data: { agentEnabled: enabled } })
  }

  async list(limit = 200) {
    return prisma.publication.findMany({ orderBy: { publishedAt: 'desc' }, take: limit })
  }

  async contextOf(pub: { context: string }) {
    return jsonArray(pub.context)
  }
}

export const publicationService = new PublicationService()

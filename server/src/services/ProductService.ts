import path from 'node:path'
import { prisma } from '../db.js'
import { child } from '../logger.js'
import { errorMessage, jsonArray, stringify } from '../utils.js'

const log = child('ProductService')
let ftsReady: boolean | null = null

export interface ProductInput {
  name: string
  identifier: string
  description?: string | null
  category?: string | null
  price?: number | null
  currency?: string
  availability?: string
  features?: string[]
  specifications?: string[]
  variants?: string[]
  warranty?: string | null
  commercialTerms?: string | null
  delivery?: string | null
  payment?: string | null
  additional?: string | null
  keywords?: string[]
  active?: boolean
}

function normalize<T extends Record<string, any>>(product: T): T {
  for (const key of ['features', 'specifications', 'variants', 'keywords']) {
    const value = (product as any)[key]
    if (typeof value === 'string') (product as any)[key] = jsonArray(value)
    else if (!Array.isArray(value)) (product as any)[key] = []
  }
  return product
}

export class ProductService {
  private async ensureFts() {
    if (ftsReady !== null) return ftsReady
    try {
      await prisma.$executeRawUnsafe(`CREATE VIRTUAL TABLE IF NOT EXISTS product_fts USING fts5(
        productId UNINDEXED, name, identifier, category, description,
        features, specifications, keywords, faq, documents
      )`)
      ftsReady = true
    } catch (err) {
      log.warn({ err: errorMessage(err) }, 'FTS5 no disponible; se usa busqueda LIKE')
      ftsReady = false
    }
    return ftsReady
  }

  async list(search?: string) {
    if (search && await this.ensureFts()) {
      const ids = await this.searchIds(search)
      if (ids.length) {
        const found = await prisma.product.findMany({ where: { id: { in: ids } }, include: { _count: { select: { media: true } } } })
        const order = new Map(ids.map((id, i) => [id, i]))
        return found.sort((a, b) => (order.get(a.id) ?? 99) - (order.get(b.id) ?? 99)).map(normalize)
      }
    }
    const rows = await prisma.product.findMany({
      where: search ? {
        OR: [
          { name: { contains: search } },
          { identifier: { contains: search } },
          { category: { contains: search } },
          { description: { contains: search } },
          { keywords: { contains: search } },
        ],
      } as never : undefined,
      include: { _count: { select: { media: true } } },
      orderBy: { name: 'asc' },
    })
    return rows.map(normalize)
  }

  async get(id: string) {
    const product = await prisma.product.findUnique({
      where: { id },
      include: { faqs: { orderBy: { orderIndex: 'asc' } }, documents: true, media: { include: { media: true } } },
    })
    return product ? normalize(product) : null
  }

  async getByIdentifier(identifier: string) {
    return prisma.product.findUnique({ where: { identifier }, include: { faqs: true } })
  }

  async create(input: ProductInput) {
    const product = await prisma.product.create({
      data: {
        name: input.name,
        identifier: input.identifier,
        description: input.description ?? null,
        category: input.category ?? null,
        price: input.price ?? null,
        currency: input.currency ?? 'USD',
        availability: input.availability ?? 'unknown',
        features: stringify(input.features ?? []),
        specifications: stringify(input.specifications ?? []),
        variants: stringify(input.variants ?? []),
        warranty: input.warranty ?? null,
        commercialTerms: input.commercialTerms ?? null,
        delivery: input.delivery ?? null,
        payment: input.payment ?? null,
        additional: input.additional ?? null,
        keywords: stringify(input.keywords ?? []),
        active: input.active ?? true,
      },
    })
    await this.index(product.id)
    return this.get(product.id)
  }

  async update(id: string, input: Partial<ProductInput>) {
    const patch: Record<string, unknown> = {}
    const simple = ['name', 'identifier', 'description', 'category', 'price', 'currency', 'availability', 'warranty', 'commercialTerms', 'delivery', 'payment', 'additional', 'active']
    for (const key of simple) if ((input as any)[key] !== undefined) patch[key] = (input as any)[key]
    for (const key of ['features', 'specifications', 'variants', 'keywords']) {
      if ((input as any)[key] !== undefined) patch[key] = stringify((input as any)[key])
    }
    await prisma.product.update({ where: { id }, data: patch as never })
    await this.index(id)
    return this.get(id)
  }

  async remove(id: string) {
    await prisma.$executeRawUnsafe('DELETE FROM product_fts WHERE productId = ?', id)
    await prisma.product.delete({ where: { id } })
    return { ok: true }
  }

  async addFaq(productId: string, question: string, answer: string) {
    const count = await prisma.productFaq.count({ where: { productId } })
    const faq = await prisma.productFaq.create({ data: { productId, question, answer, orderIndex: count } })
    await this.index(productId)
    return faq
  }

  async removeFaq(productId: string, faqId: string) {
    await prisma.productFaq.deleteMany({ where: { id: faqId, productId } })
    await this.index(productId)
    return { ok: true }
  }

  async addMedia(productId: string, mediaId: string) {
    const link = await prisma.productMedia.upsert({
      where: { productId_mediaId: { productId, mediaId } },
      update: {},
      create: { productId, mediaId },
    })
    await this.index(productId)
    await prisma.publication.updateMany({
      where: { mediaId, productId: null },
      data: { productId },
    })
    return link
  }

  async linkMediaBatch(productId: string, mediaIds: string[]) {
    const unique = [...new Set(mediaIds)].filter(Boolean)
    const existing = await prisma.productMedia.findMany({ where: { productId, mediaId: { in: unique } }, select: { mediaId: true } })
    const existingIds = new Set(existing.map(e => e.mediaId))
    const toCreate = unique.filter(id => !existingIds.has(id))
    if (toCreate.length) {
      await prisma.productMedia.createMany({ data: toCreate.map(mediaId => ({ productId, mediaId })) })
    }
    await this.index(productId)
    if (toCreate.length) {
      await prisma.publication.updateMany({
        where: { mediaId: { in: toCreate }, productId: null },
        data: { productId },
      })
    }
    return { linked: toCreate.length, alreadyLinked: unique.length - toCreate.length }
  }

  async removeMedia(productId: string, mediaId: string) {
    await prisma.productMedia.deleteMany({ where: { productId, mediaId } })
    await this.index(productId)
    return { ok: true }
  }

  /** Importación real: extrae texto de txt/md/csv, PDF, DOCX y Excel. */
  async importDocument(productId: string, buffer: Buffer, filename: string) {
    const ext = path.extname(filename).toLowerCase()
    let content = ''
    let kind = ext.replace('.', '') || 'txt'
    if (['.txt', '.md', '.csv', '.json'].includes(ext)) {
      content = buffer.toString('utf8')
    } else if (ext === '.pdf') {
      const mod: any = await import('pdf-parse')
      const parsed = await (mod.default ?? mod)(buffer)
      content = parsed.text ?? ''
      kind = 'pdf'
    } else if (ext === '.docx') {
      const mod: any = await import('mammoth')
      const result = await mod.extractRawText({ buffer })
      content = result.value ?? ''
      kind = 'docx'
    } else if (['.xlsx', '.xls'].includes(ext)) {
      const mod: any = await import('xlsx')
      const workbook = mod.read(buffer, { type: 'buffer' })
      content = mod.utils.book_new && workbook.SheetNames
        ? workbook.SheetNames.map((name: string) => `## ${name}\n${mod.utils.sheet_to_csv(workbook.Sheets[name])}`).join('\n\n')
        : ''
      kind = 'excel'
    } else {
      throw new Error(`Formato no soportado: ${ext || 'desconocido'}`)
    }
    const doc = await prisma.productDocument.create({ data: { productId, name: filename, kind, content: content.slice(0, 200_000) } })
    await this.index(productId)
    return { id: doc.id, name: doc.name, kind: doc.kind, chars: doc.content.length }
  }

  async removeDocument(productId: string, docId: string) {
    await prisma.productDocument.deleteMany({ where: { id: docId, productId } })
    await this.index(productId)
    return { ok: true }
  }

  private async index(productId: string) {
    if (!(await this.ensureFts())) return
    const product = await prisma.product.findUnique({
      where: { id: productId },
      include: { faqs: true, documents: true },
    })
    if (!product) return
    try {
      await prisma.$executeRawUnsafe('DELETE FROM product_fts WHERE productId = ?', productId)
      await prisma.$executeRawUnsafe(
        `INSERT INTO product_fts (productId, name, identifier, category, description, features, specifications, keywords, faq, documents)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        product.id, product.name, product.identifier, product.category ?? '', product.description ?? '',
        product.features, product.specifications, product.keywords,
        product.faqs.map(f => `${f.question} ${f.answer}`).join(' '),
        product.documents.map(d => d.content).join(' ').slice(0, 100_000)
      )
    } catch (err) {
      log.warn({ err: errorMessage(err) }, 'no se pudo indexar producto en FTS5')
    }
  }

  private async searchIds(query: string): Promise<string[]> {
    const terms = query.split(/\s+/).map(t => t.replace(/[^\p{L}\p{N}]/gu, '')).filter(t => t.length > 1).slice(0, 8)
    if (!terms.length) return []
    const match = terms.map(t => `"${t}"`).join(' AND ')
    try {
      const rows = await prisma.$queryRawUnsafe<Array<{ productId: string }>>(
        'SELECT productId FROM product_fts WHERE product_fts MATCH ? LIMIT 20', match
      )
      return rows.map(r => r.productId)
    } catch (err) {
      log.warn({ err: errorMessage(err) }, 'consulta FTS5 fallida')
      return []
    }
  }

  /** Construye un contexto acotado: solo datos registrados, sin inventar nada. */
  async buildContext(productId: string, question: string) {
    const product = await this.get(productId)
    if (!product) return null
    const tokens = question.toLowerCase().split(/\W+/).filter(t => t.length > 3)
    const faqs = [...product.faqs].sort((a, b) => {
      const score = (f: { question: string; answer: string }) => tokens.filter(t => `${f.question} ${f.answer}`.toLowerCase().includes(t)).length
      return score(b) - score(a)
    }).slice(0, 5)
    const documents = product.documents.slice(0, 3).map(d => ({ name: d.name, excerpt: d.content.slice(0, 600) }))
    return {
      name: product.name,
      identifier: product.identifier,
      category: product.category,
      description: product.description,
      price: product.price,
      currency: product.currency,
      availability: product.availability,
      features: jsonArray(product.features),
      specifications: jsonArray(product.specifications),
      variants: jsonArray(product.variants),
      warranty: product.warranty,
      commercialTerms: product.commercialTerms,
      delivery: product.delivery,
      payment: product.payment,
      additional: product.additional,
      faqs: faqs.map(f => ({ question: f.question, answer: f.answer })),
      documents,
    }
  }

  async findMentioned(question: string, activeOnly = true) {
    const normalize = (value: string) => value.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    const text = normalize(question)
    const products = await prisma.product.findMany({ where: activeOnly ? { active: true } : undefined })
    return products.filter(p => {
      const names = [p.name, p.identifier, ...jsonArray<string>(p.keywords)]
      return names.some(n => n && text.includes(normalize(n)))
    }).sort((a, b) => b.name.length - a.name.length)
  }
}

export const productService = new ProductService()

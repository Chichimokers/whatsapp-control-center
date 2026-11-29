import fs from 'node:fs/promises'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import sharp from 'sharp'
import { prisma } from '../db.js'
import { config } from '../config.js'
import { child } from '../logger.js'
import { errorMessage, jsonArray, sha256 } from '../utils.js'

const log = child('MediaService')

export interface ImportInput {
  buffer: Buffer
  originalName: string
  mimeType: string
  caption?: string
  folderId?: string
  collectionId?: string
  tags?: string[]
}

export class MediaService {
  async importFile(input: ImportInput) {
    const hash = sha256(input.buffer)
    const existing = await prisma.mediaAsset.findUnique({ where: { sha256: hash } })
    if (existing) {
      await prisma.mediaAsset.update({
        where: { id: existing.id },
        data: { caption: input.caption ?? existing.caption },
      })
      return { asset: existing, duplicate: true }
    }

    const kind = input.mimeType.startsWith('video/') ? 'video' : 'image'
    const ext = path.extname(input.originalName).toLowerCase() || (kind === 'video' ? '.mp4' : '.png')
    const safeExt = /^\.[a-z0-9]{2,5}$/.test(ext) ? ext : (kind === 'video' ? '.mp4' : '.png')
    const relPath = path.join(kind === 'video' ? 'videos' : 'images', `${hash.slice(0, 2)}`, `${hash}${safeExt}`)
    const fullPath = path.join(config.mediaDir, relPath)
    await fs.mkdir(path.dirname(fullPath), { recursive: true })
    await fs.writeFile(fullPath, input.buffer)

    let width: number | undefined
    let height: number | undefined
    let durationMs: number | undefined
    if (kind === 'image') {
      try {
        const meta = await sharp(input.buffer).metadata()
        width = meta.width
        height = meta.height
      } catch (err) { log.warn({ err }, 'no se pudieron leer dimensiones de imagen') }
    } else {
      durationMs = this.probeDuration(fullPath)
    }

    const asset = await prisma.mediaAsset.create({
      data: {
        sha256: hash,
        name: path.basename(input.originalName),
        originalName: input.originalName,
        relPath,
        kind,
        mimeType: input.mimeType,
        size: input.buffer.length,
        width,
        height,
        durationMs,
        caption: input.caption,
        tags: JSON.stringify(input.tags ?? []),
        folderId: input.folderId,
        collectionId: input.collectionId,
      },
    })
    return { asset, duplicate: false }
  }

  private probeDuration(file: string): number | undefined {
    try {
      const out = execFileSync('ffprobe', [
        '-v', 'error', '-show_entries', 'format=duration', '-of', 'default=nw=1:nk=1', file,
      ], { encoding: 'utf8', timeout: 8000, stdio: ['ignore', 'pipe', 'ignore'] }).trim()
      const seconds = Number(out)
      return Number.isFinite(seconds) ? Math.round(seconds * 1000) : undefined
    } catch { return undefined }
  }

  async list(params: { kind?: string; folderId?: string; collectionId?: string; search?: string; tag?: string } = {}) {
    const where: Record<string, unknown> = {}
    if (params.kind) where.kind = params.kind
    if (params.folderId) where.folderId = params.folderId
    if (params.collectionId) where.collectionId = params.collectionId
    if (params.search) {
      where.OR = [
        { name: { contains: params.search } },
        { originalName: { contains: params.search } },
        { caption: { contains: params.search } },
      ]
    }
    const assets = await prisma.mediaAsset.findMany({ where: where as never, orderBy: { createdAt: 'desc' }, take: 500 })
    return assets.map(a => ({ ...a, tags: jsonArray(a.tags) })).filter(a => !params.tag || a.tags.includes(params.tag))
  }

  async get(id: string) {
    const asset = await prisma.mediaAsset.findUnique({ where: { id } })
    return asset ? { ...asset, tags: jsonArray(asset.tags) } : null
  }

  async readBuffer(id: string): Promise<{ buffer: Buffer; asset: Awaited<ReturnType<MediaService['get']>> }> {
    const asset = await this.get(id)
    if (!asset) throw new Error(`Recurso multimedia no encontrado: ${id}`)
    const buffer = await fs.readFile(path.join(config.mediaDir, asset.relPath))
    return { buffer, asset }
  }

  async update(id: string, data: { caption?: string | null; tags?: string[]; folderId?: string | null; collectionId?: string | null; name?: string }) {
    const patch: Record<string, unknown> = {}
    if (data.caption !== undefined) patch.caption = data.caption
    if (data.tags !== undefined) patch.tags = JSON.stringify(data.tags)
    if (data.folderId !== undefined) patch.folderId = data.folderId
    if (data.collectionId !== undefined) patch.collectionId = data.collectionId
    if (data.name !== undefined) patch.name = data.name
    const asset = await prisma.mediaAsset.update({ where: { id }, data: patch as never })
    return { ...asset, tags: jsonArray(asset.tags) }
  }

  async remove(id: string, deleteFile = false) {
    const asset = await prisma.mediaAsset.findUnique({ where: { id } })
    if (!asset) throw new Error('Recurso no encontrado')
    await prisma.mediaAsset.delete({ where: { id } })
    if (deleteFile) {
      try { await fs.unlink(path.join(config.mediaDir, asset.relPath)) } catch { /* ya no existe */ }
    }
    return { ok: true }
  }

  async folders() {
    return prisma.folder.findMany({ include: { _count: { select: { assets: true } } }, orderBy: { name: 'asc' } })
  }

  async createFolder(name: string) {
    return prisma.folder.create({ data: { name } })
  }

  async deleteFolder(id: string) {
    await prisma.folder.delete({ where: { id } })
    return { ok: true }
  }

  async collections() {
    return prisma.collection.findMany({ include: { _count: { select: { assets: true } } }, orderBy: { name: 'asc' } })
  }

  async createCollection(name: string, description?: string) {
    return prisma.collection.create({ data: { name, description } })
  }

  async deleteCollection(id: string) {
    await prisma.collection.delete({ where: { id } })
    return { ok: true }
  }

  async captions() {
    return prisma.captionTemplate.findMany({ orderBy: { createdAt: 'desc' } })
  }

  async addCaption(text: string) {
    return prisma.captionTemplate.create({ data: { text } })
  }

  async deleteCaption(id: string) {
    await prisma.captionTemplate.delete({ where: { id } })
    return { ok: true }
  }

  async stats() {
    const [images, videos] = await Promise.all([
      prisma.mediaAsset.count({ where: { kind: 'image' } }),
      prisma.mediaAsset.count({ where: { kind: 'video' } }),
    ])
    return { images, videos, total: images + videos }
  }

  async safeImport(input: ImportInput) {
    try { return await this.importFile(input) } catch (err) {
      log.error({ err: errorMessage(err) }, 'importación fallida')
      throw err
    }
  }
}

export const mediaService = new MediaService()

import type { NextFunction, Request, RequestHandler, Response } from 'express'
import { ZodError, type ZodSchema } from 'zod'
import { errorMessage } from './utils.js'
import { child } from './logger.js'

const log = child('http')

export class ApiError extends Error {
  constructor(public status: number, message: string) {
    super(message)
  }
}

export function asyncRoute(fn: (req: Request, res: Response) => Promise<unknown>): RequestHandler {
  return (req, res, next) => { fn(req, res).catch(next) }
}

export function parse<T>(schema: ZodSchema<T>, data: unknown): T {
  try { return schema.parse(data) } catch (err) {
    if (err instanceof ZodError) {
      const message = err.issues.map(i => `${i.path.join('.')}: ${i.message}`).join('; ')
      throw new ApiError(400, message)
    }
    throw err
  }
}

export function errorHandler(err: unknown, _req: Request, res: Response, _next: NextFunction) {
  const status = err instanceof ApiError ? err.status : 500
  const message = errorMessage(err)
  if (status >= 500) log.error({ err }, 'error no manejado')
  res.status(status).json({ error: message })
}

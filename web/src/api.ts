export class ApiError extends Error {
  constructor(public status: number, message: string) { super(message) }
}

async function request<T>(url: string, options: RequestInit = {}): Promise<T> {
  const isForm = options.body instanceof FormData
  const res = await fetch(`/api${url}`, {
    ...options,
    headers: isForm ? options.headers : { 'Content-Type': 'application/json', ...(options.headers ?? {}) },
  })
  const text = await res.text()
  let body: unknown = null
  try { body = text ? JSON.parse(text) : null } catch { body = text }
  if (!res.ok) {
    const message = body && typeof body === 'object' && 'error' in body ? String((body as any).error) : `Error ${res.status}`
    throw new ApiError(res.status, message)
  }
  return body as T
}

export const api = {
  get: <T>(url: string) => request<T>(url),
  post: <T>(url: string, body?: unknown) => request<T>(url, { method: 'POST', body: body === undefined ? undefined : JSON.stringify(body) }),
  put: <T>(url: string, body: unknown) => request<T>(url, { method: 'PUT', body: JSON.stringify(body) }),
  patch: <T>(url: string, body: unknown) => request<T>(url, { method: 'PATCH', body: JSON.stringify(body) }),
  delete: <T>(url: string) => request<T>(url, { method: 'DELETE' }),
  uploadOne: <T>(url: string, field: string, file: File, extra: Record<string, string> = {}) => {
    const form = new FormData()
    form.append(field, file)
    for (const [k, v] of Object.entries(extra)) form.append(k, v)
    return request<T>(url, { method: 'POST', body: form })
  },
  upload: <T>(files: File[], caption?: string) => {
    const form = new FormData()
    for (const file of files) form.append('files', file)
    if (caption) form.append('caption', caption)
    return request<T>('/media', { method: 'POST', body: form })
  },
}

export function mediaUrl(id: string) {
  return `/api/media/${id}/file`
}

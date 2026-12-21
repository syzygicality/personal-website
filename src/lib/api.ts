import { type Board, sanitize } from './board'

/** The API is served by this same Next.js app. */
export const API_URL = ''

const CACHE_KEY = 'corkboard:board'
const TOKEN_KEY = 'corkboard:token'

export class ApiError extends Error {
  constructor(message: string, readonly status: number, readonly retryAfter?: number) {
    super(message)
  }
}

async function request(path: string, init: RequestInit & { timeout?: number } = {}) {
  const { timeout = 8000, ...rest } = init
  let res: Response
  try {
    res = await fetch(API_URL + path, { ...rest, signal: rest.signal ?? AbortSignal.timeout(timeout) })
  } catch {
    throw new ApiError('Could not reach the board server', 0)
  }
  if (!res.ok) {
    let msg = res.statusText
    try {
      msg = (await res.json()).error || msg
    } catch {}
    const retry = Number(res.headers.get('Retry-After')) || undefined
    throw new ApiError(msg, res.status, retry)
  }
  return res
}

export async function fetchBoard(timeout = 6000): Promise<Board> {
  const res = await request('/api/board', { cache: 'no-store', timeout })
  const board = sanitize(await res.json())
  if (!board) throw new ApiError('The board server sent something that is not a board', 502)
  return board
}

// ─── Local cache, for when the server can't be reached ───

export function readCache(): { board: Board; savedAt: number } | null {
  try {
    const raw = JSON.parse(localStorage.getItem(CACHE_KEY) || 'null')
    const board = raw && sanitize(raw.board)
    return board ? { board, savedAt: Number(raw.savedAt) || 0 } : null
  } catch {
    return null
  }
}

export function writeCache(board: Board) {
  try {
    localStorage.setItem(CACHE_KEY, JSON.stringify({ board, savedAt: Date.now() }))
  } catch {}
}

// ─── Admin ───

export const getToken = () => (typeof localStorage === 'undefined' ? null : localStorage.getItem(TOKEN_KEY))
export const setToken = (t: string | null) => (t ? localStorage.setItem(TOKEN_KEY, t) : localStorage.removeItem(TOKEN_KEY))

const auth = (token: string) => ({ Authorization: `Bearer ${token}` })

export async function login(password: string): Promise<string> {
  const res = await request('/api/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ password }),
  })
  return (await res.json()).token
}

export async function checkSession(token: string) {
  await request('/api/session', { headers: auth(token), cache: 'no-store' })
}

export async function saveBoard(token: string, board: Board, origin: string): Promise<number> {
  const { version: _v, updatedAt: _u, ...doc } = board
  const res = await request('/api/board', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json', ...auth(token) },
    body: JSON.stringify({ origin, board: doc }),
    timeout: 15000,
  })
  return (await res.json()).version
}

const MAX_UPLOAD = 4 * 1024 * 1024
const MAX_SIDE = 2400

/** Photos are scaled down in the browser: smaller pages, and under the server's 4 MB limit. */
async function shrink(file: Blob): Promise<Blob> {
  if (file.type === 'image/gif') {
    if (file.size > MAX_UPLOAD) throw new ApiError('GIFs must be under 4 MB.', 413)
    return file
  }
  let bitmap: ImageBitmap
  try {
    bitmap = await createImageBitmap(file)
  } catch {
    return file // let the server judge it
  }
  const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height))
  if (scale === 1 && file.size <= 1.5 * 1024 * 1024) {
    bitmap.close()
    return file
  }
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(bitmap.width * scale)
  canvas.height = Math.round(bitmap.height * scale)
  canvas.getContext('2d')!.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
  bitmap.close()
  for (const q of [0.86, 0.75, 0.6]) {
    const out = await new Promise<Blob | null>(r => canvas.toBlob(r, 'image/webp', q))
    if (out && out.size <= MAX_UPLOAD) return out
  }
  throw new ApiError('That image is too large, even scaled down.', 413)
}

export async function uploadImage(token: string, file: Blob): Promise<string> {
  const form = new FormData()
  form.append('file', await shrink(file))
  const res = await request('/api/upload', { method: 'POST', headers: auth(token), body: form, timeout: 90000 })
  return (await res.json()).url
}

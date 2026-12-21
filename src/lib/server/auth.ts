import { createHash, createHmac, timingSafeEqual } from 'node:crypto'

const password = () => process.env.ADMIN_PASSWORD || process.env.ADMIN_KEY || ''
export const adminEnabled = () => password() !== ''

// Derived from the password unless set, so changing the password signs everyone out.
const secret = () => createHash('sha256').update(process.env.SESSION_SECRET || `corkboard-session:${password()}`).digest()
const TTL_S = Number(process.env.SESSION_TTL_HOURS || 168) * 3600

const mac = (payload: string) => createHmac('sha256', secret()).update(`v1:${payload}`).digest('base64url')

export function signToken() {
  const exp = Math.floor(Date.now() / 1000) + TTL_S
  return { token: `${exp}.${mac(String(exp))}`, expiresAt: new Date(exp * 1000).toISOString() }
}

export function verifyToken(token: string | null | undefined) {
  if (!token || !adminEnabled()) return false
  const [payload, sig] = token.split('.')
  if (!payload || !sig) return false
  const want = Buffer.from(mac(payload))
  const got = Buffer.from(sig)
  if (want.length !== got.length || !timingSafeEqual(want, got)) return false
  return Number(payload) > Date.now() / 1000
}

export function passwordMatches(given: string) {
  const a = createHash('sha256').update(password()).digest()
  const b = createHash('sha256').update(given).digest()
  return adminEnabled() && timingSafeEqual(a, b)
}

export function bearer(req: Request) {
  const h = req.headers.get('authorization') ?? ''
  return /^bearer\s+/i.test(h) ? h.replace(/^bearer\s+/i, '').trim() : null
}

/** The client's IP. Vercel sets x-forwarded-for itself, so the first entry can be trusted there. */
export function clientIp(req: Request) {
  return req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || req.headers.get('x-real-ip') || 'local'
}

// ─── Rate limits: fixed windows, kept in this instance's memory ───

type Bucket = { count: number; reset: number }

export class Limiter {
  private hits = new Map<string, Bucket>()
  constructor(private limit: number, private windowMs: number) {}

  /** Records a hit; returns 0 if allowed, else the seconds to wait. */
  hit(key: string): number {
    const now = Date.now()
    if (this.hits.size > 10000) for (const [k, b] of this.hits) if (b.reset < now) this.hits.delete(k)
    let b = this.hits.get(key)
    if (!b || b.reset < now) this.hits.set(key, (b = { count: 0, reset: now + this.windowMs }))
    b.count++
    return b.count > this.limit ? Math.ceil((b.reset - now) / 1000) : 0
  }

  forget(key: string) {
    this.hits.delete(key)
  }
}

const g = globalThis as typeof globalThis & { __corkboardLimits?: Record<string, Limiter> }
export const limits = (g.__corkboardLimits ??= {
  login: new Limiter(8, 15 * 60_000),
  loginFailures: new Limiter(60, 60 * 60_000),
  writes: new Limiter(300, 60_000),
  reads: new Limiter(240, 60_000),
  streams: new Limiter(30, 60_000),
})

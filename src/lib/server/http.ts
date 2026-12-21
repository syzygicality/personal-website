import { type Limiter, adminEnabled, bearer, clientIp, verifyToken } from './auth'

export const json = (body: unknown, status = 200, headers: HeadersInit = {}) =>
  Response.json(body, { status, headers: { 'Cache-Control': 'no-store', ...headers } })

export const fail = (status: number, error: string, headers: HeadersInit = {}) => json({ error }, status, headers)

/** A 429 response if this request is over the limit, else null. */
export function limited(req: Request, limiter: Limiter, key = clientIp(req)) {
  const wait = limiter.hit(key)
  return wait ? fail(429, 'Too many requests, slow down.', { 'Retry-After': String(wait) }) : null
}

/** An error response unless the request carries a valid admin session. */
export function unauthorized(req: Request) {
  if (!adminEnabled()) return fail(503, 'Admin is disabled: ADMIN_PASSWORD is not set.')
  if (!verifyToken(bearer(req))) return fail(401, 'Sign in again.')
  return null
}

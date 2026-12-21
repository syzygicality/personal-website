import { adminEnabled, clientIp, limits, passwordMatches, signToken } from '@/lib/server/auth'
import { fail, json, limited } from '@/lib/server/http'

export async function POST(req: Request) {
  const ip = clientIp(req)
  const tooMany = limited(req, limits.login, ip)
  if (tooMany) return tooMany
  if (!adminEnabled()) return fail(503, 'Admin is disabled: ADMIN_PASSWORD is not set.')
  let password = ''
  try {
    const body = await req.json()
    password = typeof body?.password === 'string' ? body.password.slice(0, 1024) : ''
  } catch {
    return fail(400, 'Send {"password": "..."}.')
  }
  if (!passwordMatches(password)) {
    await new Promise(r => setTimeout(r, 400))
    const globalLimit = limited(req, limits.loginFailures, 'all')
    if (globalLimit) return globalLimit
    console.warn(`corkboard: failed admin sign-in from ${ip}`)
    return fail(401, 'Wrong password.')
  }
  limits.login.forget(ip)
  return json(signToken())
}

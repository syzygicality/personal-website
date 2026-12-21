import { json, unauthorized } from '@/lib/server/http'

export function GET(req: Request) {
  return unauthorized(req) ?? json({ ok: true })
}

import { limits } from '@/lib/server/auth'
import { fail, json, limited, unauthorized } from '@/lib/server/http'
import { MAX_BOARD_BYTES, loadBoard, saveBoard } from '@/lib/server/state'

export const dynamic = 'force-dynamic'

export async function GET(req: Request) {
  const tooMany = limited(req, limits.reads)
  if (tooMany) return tooMany
  try {
    const board = await loadBoard()
    const etag = `"v${board.version}"`
    if (req.headers.get('if-none-match') === etag) return new Response(null, { status: 304, headers: { ETag: etag } })
    return json(board, 200, { ETag: etag, 'Cache-Control': 'no-cache' })
  } catch (e) {
    console.error('corkboard: load failed', e)
    return fail(503, 'The board is unavailable right now.', { 'Retry-After': '5' })
  }
}

export async function PUT(req: Request) {
  const denied = limited(req, limits.writes) ?? unauthorized(req)
  if (denied) return denied
  const text = await req.text()
  if (text.length > MAX_BOARD_BYTES) return fail(413, 'Boards must be under 2 MB.')
  let body: { board?: unknown; origin?: unknown }
  try {
    body = JSON.parse(text)
  } catch {
    return fail(400, 'Send {"board": {...}}.')
  }
  try {
    const saved = await saveBoard(body.board, String(body.origin ?? '').slice(0, 64))
    return json({ version: saved.version })
  } catch (e) {
    if (e instanceof TypeError) return fail(400, e.message)
    console.error('corkboard: save failed', e)
    return fail(503, 'Could not save the board.', { 'Retry-After': '3' })
  }
}

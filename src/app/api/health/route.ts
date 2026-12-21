import { json } from '@/lib/server/http'
import { loadBoard, streamCount } from '@/lib/server/state'
import { getStore } from '@/lib/server/store'

export const dynamic = 'force-dynamic'

export async function GET() {
  try {
    const board = await loadBoard()
    return json({ ok: true, version: board.version, streams: streamCount(), store: getStore().name })
  } catch (e) {
    return json({ ok: false, error: String((e as Error).message) }, 503)
  }
}

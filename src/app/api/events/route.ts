import { limits } from '@/lib/server/auth'
import { limited } from '@/lib/server/http'
import { eventMessage, loadBoard, subscribe } from '@/lib/server/state'

export const dynamic = 'force-dynamic'
// A stream can't outlive the function. Close it a little before the limit and
// let EventSource reconnect, which it does on its own (resuming via Last-Event-ID).
export const maxDuration = 300
const STREAM_MS = 270_000

export async function GET(req: Request) {
  const tooMany = limited(req, limits.streams)
  if (tooMany) return tooMany

  const enc = new TextEncoder()
  let stop = () => {}
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      let open = true
      const send = (s: string) => {
        if (!open) return
        try {
          controller.enqueue(enc.encode(s))
        } catch {
          stop()
        }
      }
      const unsubscribe = subscribe(send)
      const ping = setInterval(() => send(': ping\n\n'), 20_000)
      const end = setTimeout(() => stop(), STREAM_MS)
      stop = () => {
        if (!open) return
        open = false
        unsubscribe()
        clearInterval(ping)
        clearTimeout(end)
        try {
          controller.close()
        } catch {}
      }
      req.signal.addEventListener('abort', () => stop())

      send('retry: 1500\n\n')
      try {
        const board = await loadBoard()
        if (req.headers.get('last-event-id') !== String(board.version)) send(eventMessage(board))
      } catch {
        // The board can't be read right now; the poller will send it when it can.
      }
    },
    cancel() {
      stop()
    },
  })

  return new Response(stream, {
    headers: {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    },
  })
}

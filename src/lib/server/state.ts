// The board as this server instance knows it, and the fan-out to its SSE streams.
//
// On Vercel there can be several instances at once, each with its own memory.
// A save reaches the streams of the instance that handled it immediately; the
// others find out by re-reading the blob every few seconds while they have
// streams open (a conditional read, so an unchanged board costs almost nothing).

import { type Board, sanitize } from '@/lib/board'
import seed from '@/lib/seed.json'
import { ConflictError, getStore } from './store'

type Listener = (message: string) => void

type State = {
  board: Board | null
  etag: string
  checkedAt: number
  listeners: Set<Listener>
  poller: ReturnType<typeof setInterval> | null
  writing: Promise<unknown>
}

const g = globalThis as typeof globalThis & { __corkboard?: State }
const S: State = (g.__corkboard ??= { board: null, etag: '', checkedAt: 0, listeners: new Set(), poller: null, writing: Promise.resolve() })

const POLL_MS = Math.max(1000, Number(process.env.BOARD_POLL_MS) || 3000)
export const MAX_BOARD_BYTES = 2 << 20

export function eventMessage(board: Board, origin = '') {
  return `id: ${board.version}\nevent: board\ndata: ${JSON.stringify({ origin, board })}\n\n`
}

function publish(board: Board, origin: string) {
  const msg = eventMessage(board, origin)
  for (const fn of S.listeners) fn(msg)
}

function remember(board: Board, etag: string, origin: string | null) {
  const prev = S.board
  S.board = board
  S.etag = etag
  S.checkedAt = Date.now()
  if (origin !== null && prev?.version !== board.version) publish(board, origin)
}

function stamp(doc: unknown, version: number): Board {
  const b = sanitize(doc)
  if (!b) throw new TypeError('a board needs an items array')
  return { ...b, version, updatedAt: new Date().toISOString() }
}

/** The current board. Reuses what this instance read in the last `maxAge` ms. */
export async function loadBoard(maxAge = 1000): Promise<Board> {
  if (S.board && Date.now() - S.checkedAt < maxAge) return S.board
  try {
    const res = await getStore().read(S.etag || undefined)
    if (res === 'unchanged' && S.board) {
      S.checkedAt = Date.now()
      return S.board
    }
    if (res === null || res === 'unchanged') return await createFromSeed()
    const board = sanitize(JSON.parse(res.text))
    if (!board) throw new Error('the stored board is not a board')
    remember(board, res.etag, '')
    return board
  } catch (e) {
    if (S.board) return S.board // serve what we have rather than nothing
    throw e
  }
}

async function createFromSeed(): Promise<Board> {
  const board = stamp(seed, 1)
  try {
    const etag = await getStore().write(JSON.stringify(board), null)
    remember(board, etag, '')
    console.log(`corkboard: started a new board from the seed in ${getStore().name}`)
    return board
  } catch (e) {
    if (e instanceof ConflictError) return loadBoard(0) // another instance got there first
    throw e
  }
}

/** Save an edit. Saves on this instance run one at a time; across instances, ifMatch keeps versions in order. */
export function saveBoard(doc: unknown, origin: string): Promise<Board> {
  const run = async () => {
    stamp(doc, 0) // validate before touching the store
    for (let attempt = 0; ; attempt++) {
      const cur = await loadBoard(0)
      const next = stamp(doc, cur.version + 1)
      try {
        const etag = await getStore().write(JSON.stringify(next), S.etag)
        remember(next, etag, origin)
        return next
      } catch (e) {
        if (!(e instanceof ConflictError) || attempt >= 2) throw e
      }
    }
  }
  const p = S.writing.then(run, run)
  S.writing = p.catch(() => {})
  return p
}

/** Listen for boards; keeps this instance checking for saves made elsewhere. */
export function subscribe(fn: Listener) {
  S.listeners.add(fn)
  S.poller ??= setInterval(() => void loadBoard(POLL_MS - 200).catch(() => {}), POLL_MS)
  return () => {
    S.listeners.delete(fn)
    if (!S.listeners.size && S.poller) {
      clearInterval(S.poller)
      S.poller = null
    }
  }
}

export const streamCount = () => S.listeners.size

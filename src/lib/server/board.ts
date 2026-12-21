import type { Board } from '@/lib/board'
import { loadBoard } from './state'

/** For server rendering: the board, or null so the browser falls back to its saved copy. */
export async function getBoard(): Promise<Board | null> {
  try {
    return await Promise.race([loadBoard(), new Promise<null>(r => setTimeout(() => r(null), 3000))])
  } catch (e) {
    console.error('corkboard: could not load the board', e)
    return null
  }
}

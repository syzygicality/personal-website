import type { Metadata } from 'next'
import BoardApp from '@/components/board/BoardApp'
import { getBoard } from '@/lib/server/board'

// Render with the live board on every request (it changes without a redeploy).
export const dynamic = 'force-dynamic'

export const metadata: Metadata = {
  title: 'Admin · Corkboard',
  robots: { index: false, follow: false },
}

export default async function Admin() {
  return <BoardApp admin initial={await getBoard()} />
}

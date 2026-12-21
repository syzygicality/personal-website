import type { Metadata } from 'next'
import BoardApp from '@/components/board/BoardApp'
import { getBoard } from '@/lib/server/board'

// Render with the live board on every request (it changes without a redeploy).
export const dynamic = 'force-dynamic'

export async function generateMetadata(): Promise<Metadata> {
  const meta = (await getBoard())?.meta
  return meta?.title ? { title: meta.title, description: meta.description } : {}
}

export default async function Home() {
  return <BoardApp initial={await getBoard()} />
}

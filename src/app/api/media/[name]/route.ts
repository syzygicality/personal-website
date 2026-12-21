import { getStore } from '@/lib/server/store'

const NAME = /^[a-f0-9]{24}\.(png|jpg|gif|webp|avif)$/

// Images in a private Blob store (and in local development) are served from
// here. Names are random and never reused, so they can be cached for good.
export async function GET(_req: Request, { params }: { params: Promise<{ name: string }> }) {
  const { name } = await params
  if (!NAME.test(name)) return new Response('Not found', { status: 404 })
  const media = await getStore().openMedia(name).catch(() => null)
  if (!media) return new Response('Not found', { status: 404 })
  const body: BodyInit = Buffer.isBuffer(media.body) ? new Uint8Array(media.body) : media.body
  return new Response(body, {
    headers: {
      'Content-Type': media.contentType,
      'Cache-Control': 'public, max-age=31536000, immutable',
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "default-src 'none'; sandbox",
    },
  })
}

import { randomBytes } from 'node:crypto'
import { limits } from '@/lib/server/auth'
import { fail, json, limited, unauthorized } from '@/lib/server/http'
import { getStore } from '@/lib/server/store'

// Vercel functions accept request bodies up to 4.5 MB; the admin page shrinks
// photos in the browser before sending them, so this is plenty.
const MAX_BYTES = 4 * 1024 * 1024

function sniff(b: Buffer): [string, string] | null {
  const ascii = (s: number, e: number) => b.subarray(s, e).toString('latin1')
  if (b.length < 12) return null
  if (b[0] === 0x89 && ascii(1, 4) === 'PNG') return ['png', 'image/png']
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return ['jpg', 'image/jpeg']
  if (ascii(0, 4) === 'GIF8') return ['gif', 'image/gif']
  if (ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WEBP') return ['webp', 'image/webp']
  if (ascii(4, 12) === 'ftypavif') return ['avif', 'image/avif']
  return null
}

export async function POST(req: Request) {
  const denied = limited(req, limits.writes) ?? unauthorized(req)
  if (denied) return denied
  if (Number(req.headers.get('content-length') || 0) > MAX_BYTES + 64 * 1024) return fail(413, 'Images must be under 4 MB.')
  let file: FormDataEntryValue | null
  try {
    file = (await req.formData()).get('file')
  } catch {
    return fail(400, 'Send one image as the form field "file".')
  }
  if (!(file instanceof Blob)) return fail(400, 'Send one image as the form field "file".')
  if (file.size > MAX_BYTES) return fail(413, 'Images must be under 4 MB.')
  const data = Buffer.from(await file.arrayBuffer())
  const kind = sniff(data) // by content, not by the name or type the browser claims; no SVG
  if (!kind) return fail(415, 'Only PNG, JPEG, GIF, WebP and AVIF images are accepted.')
  const name = `${randomBytes(12).toString('hex')}.${kind[0]}`
  try {
    const url = await getStore().putMedia(name, kind[1], data)
    return json({ url, contentType: kind[1], size: data.length })
  } catch (e) {
    console.error('corkboard: upload failed', e)
    return fail(502, 'Could not store the image.')
  }
}

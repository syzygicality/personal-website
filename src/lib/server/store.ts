// Where the board and images live: Vercel Blob in production, or files under
// .data/ when no BLOB_READ_WRITE_TOKEN is set (local development).

import { createHash } from 'node:crypto'
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { BlobPreconditionFailedError, get, put } from '@vercel/blob'

export const BOARD_PATH = 'corkboard/board.json'
const MEDIA_PREFIX = 'corkboard/media/'

export type ReadResult = { text: string; etag: string } | 'unchanged' | null

export class ConflictError extends Error {}

export interface Store {
  name: string
  /** The board as stored; 'unchanged' if it still matches `etag`; null if none was ever saved. */
  read(etag?: string): Promise<ReadResult>
  /** Write the board. With `ifMatch`, fail with ConflictError if someone else wrote first; with null, only create. */
  write(text: string, ifMatch: string | null): Promise<string>
  /** Store an image; returns the URL to put on the board. */
  putMedia(name: string, contentType: string, data: Buffer): Promise<string>
  openMedia(name: string): Promise<{ body: ReadableStream | Buffer; contentType: string } | null>
}

const mediaUrl = (name: string) => `/api/media/${name}`

export const MEDIA_TYPES: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  avif: 'image/avif',
}

// ─── Vercel Blob ───

function blobStore(token: string, access: 'public' | 'private'): Store {
  const opts = { token, access } as const
  return {
    name: `Vercel Blob (${access})`,

    async read(etag) {
      // Private blobs can skip the CDN cache, so every instance sees a save at once.
      // Public blobs are read through the CDN, which may lag a save by up to a minute.
      const res = await get(BOARD_PATH, { ...opts, useCache: false, ifNoneMatch: etag || undefined })
      if (!res) return null
      if (res.statusCode === 304) return 'unchanged'
      return { text: await new Response(res.stream).text(), etag: res.blob.etag }
    },

    async write(text, ifMatch) {
      try {
        const res = await put(BOARD_PATH, text, {
          ...opts,
          contentType: 'application/json',
          addRandomSuffix: false,
          cacheControlMaxAge: 60,
          ...(ifMatch === null ? { allowOverwrite: false } : { allowOverwrite: true, ifMatch }),
        })
        return res.etag
      } catch (e) {
        if (e instanceof BlobPreconditionFailedError) throw new ConflictError('the board changed')
        if (ifMatch === null && /already exists/i.test(String((e as Error).message))) throw new ConflictError('the board exists')
        throw e
      }
    },

    async putMedia(name, contentType, data) {
      const res = await put(MEDIA_PREFIX + name, data, {
        ...opts,
        contentType,
        addRandomSuffix: false,
        cacheControlMaxAge: 31536000,
      })
      return access === 'public' ? res.url : mediaUrl(name)
    },

    async openMedia(name) {
      const res = await get(MEDIA_PREFIX + name, opts)
      if (!res || res.statusCode !== 200) return null
      return { body: res.stream, contentType: res.blob.contentType ?? 'application/octet-stream' }
    },
  }
}

// ─── Local files ───

function fileStore(dir: string): Store {
  const board = path.join(dir, 'board.json')
  const media = path.join(dir, 'media')
  const tag = (text: string) => createHash('sha1').update(text).digest('hex')
  const readText = () => readFile(board, 'utf8').catch(e => (e.code === 'ENOENT' ? null : Promise.reject(e)))
  const atomic = async (file: string, data: string | Buffer) => {
    await mkdir(path.dirname(file), { recursive: true })
    await writeFile(file + '.tmp', data)
    await rename(file + '.tmp', file)
  }
  return {
    name: `local files in ${dir}`,

    async read(etag) {
      const text = await readText()
      if (text === null) return null
      const t = tag(text)
      return t === etag ? 'unchanged' : { text, etag: t }
    },

    async write(text, ifMatch) {
      const cur = await readText()
      if (ifMatch === null ? cur !== null : cur === null || tag(cur) !== ifMatch) throw new ConflictError('the board changed')
      await atomic(board, text)
      return tag(text)
    },

    async putMedia(name, _type, data) {
      await atomic(path.join(media, name), data)
      return mediaUrl(name)
    },

    async openMedia(name) {
      try {
        const body = await readFile(path.join(media, path.basename(name)))
        return { body, contentType: MEDIA_TYPES[name.split('.').pop()!] ?? 'application/octet-stream' }
      } catch {
        return null
      }
    },
  }
}

let store: Store | null = null

export function getStore(): Store {
  if (store) return store
  const token = process.env.BLOB_READ_WRITE_TOKEN
  const access = process.env.BLOB_ACCESS === 'public' ? 'public' : 'private'
  if (token) store = blobStore(token, access)
  else if (process.env.VERCEL) throw new Error('BLOB_READ_WRITE_TOKEN is not set: connect a Blob store to this project')
  else store = fileStore(path.join(process.cwd(), '.data'))
  return store
}

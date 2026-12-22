// The board document, shared by the pages and the API routes. sanitize() is
// the single reading of it: unknown or missing fields fall back to defaults.

/** photo: a captioned polaroid. image: just the picture, as dropped in. */
export type ItemKind = 'paper' | 'sticky' | 'letter' | 'photo' | 'image'

export type StickyColor = 'butter' | 'blush' | 'sage' | 'sky' | 'peach'

export type BoardImage = { url: string; alt?: string }

/** Where the pin sits on a note, as fractions of its width and height (0 = left/top). */
export type PinSpot = { x: number; y: number }

export type BoardItem = {
  id: string
  kind: ItemKind
  x: number
  y: number
  w: number
  rotation?: number
  z?: number
  title?: string
  body?: string
  color?: StickyColor
  image?: BoardImage
  href?: string
  home?: boolean
  pin?: PinSpot
}

export type Thread = { id: string; from: string; to: string }

export type Board = {
  version: number
  updatedAt?: string
  meta?: { title?: string; description?: string }
  items: BoardItem[]
  threads: Thread[]
}

export const KINDS: ItemKind[] = ['paper', 'letter', 'sticky', 'photo', 'image']

export const KIND_LABEL: Record<ItemKind, string> = {
  paper: 'Paper',
  letter: 'Letter',
  sticky: 'Sticky',
  photo: 'Photo',
  image: 'Image',
}

export const STICKY_COLORS: StickyColor[] = ['butter', 'blush', 'sage', 'sky', 'peach']

export const DEFAULT_WIDTH: Record<ItemKind, number> = { paper: 520, letter: 440, sticky: 280, photo: 300, image: 360 }

export const MIN_WIDTH = 160
export const MAX_WIDTH = 1400

/** Where a pin sits by default: centred, this far below the top edge. */
export const PIN_Y = 16

// Sprezzatura, standardised: every note hangs a little off true, but only by
// one of a few set amounts, so the board reads as relaxed rather than messy.
export const TILTS = [-2.6, -1.7, -0.9, 0.7, 1.5, 2.4]

export function tiltFor(seed: string) {
  let h = 2166136261
  for (let i = 0; i < seed.length; i++) h = Math.imul(h ^ seed.charCodeAt(i), 16777619)
  return TILTS[(h >>> 0) % TILTS.length]
}

export function slugify(s: string) {
  return s
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
}

export function itemSlug(item: BoardItem) {
  return (item.title && slugify(item.title)) || item.id
}

export function findBySlug(board: Board, slug: string): BoardItem | undefined {
  const s = decodeURIComponent(slug).replace(/^#/, '').toLowerCase()
  if (!s) return undefined
  return board.items.find(i => itemSlug(i) === s) ?? board.items.find(i => i.id.toLowerCase() === s)
}

export function homeItem(board: Board) {
  return board.items.find(i => i.home) ?? board.items.find(i => i.kind === 'paper') ?? board.items[0]
}

export function newId() {
  return Math.random().toString(36).slice(2, 10)
}

const num = (v: unknown, d: number) => (typeof v === 'number' && Number.isFinite(v) ? v : d)
const text = (v: unknown) => (typeof v === 'string' ? v : undefined)

/** Accept anything shaped roughly like a board, and fill in what is missing. */
export function sanitize(raw: unknown): Board | null {
  if (!raw || typeof raw !== 'object') return null
  const r = raw as Record<string, any>
  if (!Array.isArray(r.items)) return null
  const items: BoardItem[] = []
  const seen = new Set<string>()
  for (const it of r.items) {
    if (!it || typeof it !== 'object') continue
    const id = text(it.id) || newId()
    if (seen.has(id)) continue
    seen.add(id)
    const kind: ItemKind = KINDS.includes(it.kind) ? it.kind : 'paper'
    items.push({
      id,
      kind,
      x: num(it.x, 0),
      y: num(it.y, 0),
      w: Math.min(MAX_WIDTH, Math.max(MIN_WIDTH, num(it.w, DEFAULT_WIDTH[kind]))),
      rotation: num(it.rotation, tiltFor(id)),
      z: num(it.z, 0),
      title: text(it.title),
      body: text(it.body),
      color: STICKY_COLORS.includes(it.color) ? it.color : undefined,
      image: it.image && typeof it.image.url === 'string' && it.image.url ? { url: it.image.url, alt: text(it.image.alt) } : undefined,
      href: text(it.href),
      home: it.home === true || undefined,
      pin:
        it.pin && Number.isFinite(it.pin.x) && Number.isFinite(it.pin.y)
          ? { x: Math.min(1, Math.max(0, it.pin.x)), y: Math.min(1, Math.max(0, it.pin.y)) }
          : undefined,
    })
  }
  const threads: Thread[] = Array.isArray(r.threads)
    ? r.threads
        .filter((t: any) => t && seen.has(t.from) && seen.has(t.to) && t.from !== t.to)
        .map((t: any) => ({ id: text(t.id) || newId(), from: t.from, to: t.to }))
    : []
  return {
    version: num(r.version, 0),
    updatedAt: text(r.updatedAt),
    meta: r.meta && typeof r.meta === 'object' ? { title: text(r.meta.title), description: text(r.meta.description) } : undefined,
    items,
    threads,
  }
}

/** Threads tied to an item, each with the item at the other end. */
export function threadsOf(board: Board, id: string) {
  return board.threads
    .filter(t => t.from === id || t.to === id)
    .map(t => ({ thread: t, other: t.from === id ? t.to : t.from }))
}

// Notes rotate around their centre, so a pin's place on the board depends on
// the note's height, which the page measures (h). Until it has, a guess.
const guessH = (item: BoardItem) => item.w * 1.1

/** The pin's position within the note, in px from its (unrotated) top-left corner. */
export function pinLocal(item: BoardItem, h = guessH(item)) {
  return item.pin ? { x: item.pin.x * item.w, y: item.pin.y * h } : { x: item.w / 2, y: Math.min(PIN_Y, h / 2) }
}

/** The pin's position on the board. */
export function pinPoint(item: BoardItem, h = guessH(item)) {
  const l = pinLocal(item, h)
  const a = ((item.rotation ?? 0) * Math.PI) / 180
  const dx = l.x - item.w / 2
  const dy = l.y - h / 2
  return {
    x: item.x + item.w / 2 + dx * Math.cos(a) - dy * Math.sin(a),
    y: item.y + h / 2 + dx * Math.sin(a) + dy * Math.cos(a),
  }
}

/** A board point as a pin spot on the note (clamped to the note). */
export function toPinSpot(item: BoardItem, h: number, p: { x: number; y: number }): PinSpot {
  const a = (-(item.rotation ?? 0) * Math.PI) / 180
  const dx = p.x - (item.x + item.w / 2)
  const dy = p.y - (item.y + h / 2)
  const lx = dx * Math.cos(a) - dy * Math.sin(a) + item.w / 2
  const ly = dx * Math.sin(a) + dy * Math.cos(a) + h / 2
  const clamp = (v: number) => Math.round(Math.min(1, Math.max(0, v)) * 1000) / 1000
  return { x: clamp(lx / item.w), y: clamp(ly / h) }
}

// A small camera for the board: world → screen is `screen = world * s + (x, y)`.
// Everything runs on refs and requestAnimationFrame, never React state, so
// panning and zooming never wait on a render.

export type View = { x: number; y: number; s: number }
export type Rect = { x: number; y: number; w: number; h: number }

export const MIN_SCALE = 0.1
export const MAX_SCALE = 3

const clampS = (s: number) => Math.min(MAX_SCALE, Math.max(MIN_SCALE, s))
const ease = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2)
const reducedMotion = () => typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches

type Anim =
  | { kind: 'zoom'; target: number; sx: number; sy: number; wx: number; wy: number }
  | { kind: 'inertia'; vx: number; vy: number }
  | { kind: 'fly'; from: View; to: View; c0: [number, number]; c1: [number, number]; bump: number; t0: number; dur: number; done?: () => void }

export class Camera {
  x = 0
  y = 0
  s = 1
  private anim: Anim | null = null
  private raf = 0
  private last = 0
  private settle = 0
  private listeners = new Set<(v: View) => void>()

  constructor(
    private viewport: HTMLElement,
    private world: HTMLElement,
    private tile = 256,
  ) {}

  get view(): View {
    return { x: this.x, y: this.y, s: this.s }
  }

  get size() {
    return { w: this.viewport.clientWidth, h: this.viewport.clientHeight }
  }

  subscribe(fn: (v: View) => void) {
    this.listeners.add(fn)
    return () => void this.listeners.delete(fn)
  }

  /** Viewport-relative screen point → world point. */
  toWorld(sx: number, sy: number) {
    return { x: (sx - this.x) / this.s, y: (sy - this.y) / this.s }
  }

  /** Client (page) coordinates → viewport-relative. */
  local(cx: number, cy: number) {
    const r = this.viewport.getBoundingClientRect()
    return { x: cx - r.left, y: cy - r.top }
  }

  apply() {
    this.world.style.transform = `translate3d(${this.x}px, ${this.y}px, 0) scale(${this.s})`
    const t = this.tile * this.s
    this.viewport.style.backgroundSize = `${t}px ${t}px`
    this.viewport.style.backgroundPosition = `${this.x}px ${this.y}px`
    // Promote the world to its own layer only while it moves; dropping it after
    // lets the browser redraw text crisply at the new zoom.
    this.world.style.willChange = 'transform'
    clearTimeout(this.settle)
    this.settle = window.setTimeout(() => {
      this.world.style.willChange = 'auto'
      // Labels that should stay a readable size at any zoom read this.
      this.world.style.setProperty('--zoom', String(this.s))
    }, 180)
    for (const fn of this.listeners) fn(this.view)
  }

  set(v: View) {
    this.stop()
    this.x = v.x
    this.y = v.y
    this.s = clampS(v.s)
    this.apply()
  }

  stop() {
    const a = this.anim
    this.anim = null
    cancelAnimationFrame(this.raf)
    this.raf = 0
    if (a?.kind === 'fly') a.done?.()
  }

  get moving() {
    return this.anim !== null
  }

  panBy(dx: number, dy: number) {
    if (this.anim && this.anim.kind !== 'zoom') this.stop()
    if (this.anim?.kind === 'zoom') {
      this.anim.sx += dx
      this.anim.sy += dy
    }
    this.x += dx
    this.y += dy
    this.apply()
  }

  /** Zoom by a factor around a viewport point, eased over a few frames. */
  zoomAt(factor: number, sx: number, sy: number, smooth = true) {
    const base = this.anim?.kind === 'zoom' ? this.anim.target : this.s
    const target = clampS(base * factor)
    const w = this.toWorld(sx, sy)
    if (!smooth || reducedMotion()) {
      this.stop()
      this.s = target
      this.x = sx - w.x * target
      this.y = sy - w.y * target
      this.apply()
      return
    }
    if (this.anim?.kind !== 'zoom') this.stop()
    this.anim = { kind: 'zoom', target, sx, sy, wx: w.x, wy: w.y }
    this.start()
  }

  /** Let go of a pan with a velocity in px/ms, and glide to a stop. */
  release(vx: number, vy: number) {
    const speed = Math.hypot(vx, vy)
    if (speed < 0.05 || reducedMotion()) return
    const k = Math.min(1, 4 / speed) // cap the throw
    this.stop()
    this.anim = { kind: 'inertia', vx: vx * k, vy: vy * k }
    this.start()
  }

  /** The view that fits a world rect in the viewport. */
  fit(rect: Rect, { padding = 0.12, maxScale = 1.4, minScale = MIN_SCALE } = {}): View {
    const { w, h } = this.size
    const pw = w * (1 - padding * 2)
    const ph = h * (1 - padding * 2)
    const s = Math.min(maxScale, Math.max(minScale, Math.min(pw / Math.max(rect.w, 1), ph / Math.max(rect.h, 1))))
    return { s, x: w / 2 - (rect.x + rect.w / 2) * s, y: h / 2 - (rect.y + rect.h / 2) * s }
  }

  /** Fly to a view: zoom out a little on long trips, like a camera crane. */
  flyTo(to: View, { instant = false, done }: { instant?: boolean; done?: () => void } = {}) {
    if (instant || reducedMotion()) {
      this.set(to)
      done?.()
      return
    }
    this.stop()
    const { w, h } = this.size
    const from = this.view
    to = { ...to, s: clampS(to.s) }
    const c0: [number, number] = [(w / 2 - from.x) / from.s, (h / 2 - from.y) / from.s]
    const c1: [number, number] = [(w / 2 - to.x) / to.s, (h / 2 - to.y) / to.s]
    const distPx = Math.hypot(c1[0] - c0[0], c1[1] - c0[1]) * Math.min(from.s, to.s)
    const diag = Math.hypot(w, h)
    const bump = Math.min(0.9, Math.max(0, Math.log1p(distPx / diag) * 0.45))
    const dur = Math.min(1150, 420 + 260 * Math.log2(1 + distPx / diag) + 120 * Math.abs(Math.log2(to.s / from.s)))
    this.anim = { kind: 'fly', from, to, c0, c1, bump, t0: performance.now(), dur, done }
    this.start()
  }

  private start() {
    if (this.raf) return
    this.last = performance.now()
    this.raf = requestAnimationFrame(this.tick)
  }

  private tick = (now: number) => {
    this.raf = 0
    const a = this.anim
    if (!a) return
    const dt = Math.min(64, now - this.last)
    this.last = now
    let finished = false

    if (a.kind === 'zoom') {
      const k = 1 - Math.exp(-dt / 55)
      const ls = Math.log(this.s) + (Math.log(a.target) - Math.log(this.s)) * k
      this.s = Math.exp(ls)
      if (Math.abs(Math.log(this.s / a.target)) < 0.002) {
        this.s = a.target
        finished = true
      }
      this.x = a.sx - a.wx * this.s
      this.y = a.sy - a.wy * this.s
    } else if (a.kind === 'inertia') {
      this.x += a.vx * dt
      this.y += a.vy * dt
      const decay = Math.exp(-dt / 280)
      a.vx *= decay
      a.vy *= decay
      finished = Math.hypot(a.vx, a.vy) < 0.01
    } else {
      const t = Math.min(1, (now - a.t0) / a.dur)
      const e = ease(t)
      const { w, h } = this.size
      const cx = a.c0[0] + (a.c1[0] - a.c0[0]) * e
      const cy = a.c0[1] + (a.c1[1] - a.c0[1]) * e
      const ls = Math.log(a.from.s) + (Math.log(a.to.s) - Math.log(a.from.s)) * e - a.bump * Math.sin(Math.PI * e)
      this.s = Math.exp(ls)
      this.x = w / 2 - cx * this.s
      this.y = h / 2 - cy * this.s
      if (t >= 1) {
        this.x = a.to.x
        this.y = a.to.y
        this.s = a.to.s
        finished = true
      }
    }

    this.apply()
    if (finished) {
      this.anim = null
      if (a.kind === 'fly') a.done?.()
    } else {
      this.raf = requestAnimationFrame(this.tick)
    }
  }
}

/** A cork texture tile, drawn once on a canvas: cheap to scale every frame. */
export function corkTile(size = 256): string {
  if (typeof document === 'undefined') return ''
  const c = document.createElement('canvas')
  c.width = c.height = size
  const g = c.getContext('2d')
  if (!g) return ''
  g.fillStyle = '#b98d5e'
  g.fillRect(0, 0, size, size)
  // Seeded so the texture is the same on every visit.
  let seed = 7
  const rnd = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646
  const tones = ['#a37748', '#c79c6b', '#8f6539', '#d3ab7c', '#9c6f42', '#b2834f']
  for (let i = 0; i < 2600; i++) {
    const x = rnd() * size
    const y = rnd() * size
    const r = 0.4 + rnd() * rnd() * 3.2
    g.globalAlpha = 0.18 + rnd() * 0.45
    g.fillStyle = tones[Math.floor(rnd() * tones.length)]
    g.beginPath()
    // Wrap around the edges so tiles join without seams.
    for (const [ox, oy] of [[0, 0], [-size, 0], [size, 0], [0, -size], [0, size]]) {
      g.moveTo(x + ox + r, y + oy)
      g.ellipse(x + ox, y + oy, r, r * (0.6 + rnd() * 0.6), rnd() * Math.PI, 0, Math.PI * 2)
    }
    g.fill()
  }
  for (let i = 0; i < 260; i++) {
    g.globalAlpha = 0.25 + rnd() * 0.35
    g.fillStyle = rnd() > 0.5 ? '#6f4a26' : '#e2bf92'
    g.fillRect(rnd() * size, rnd() * size, 1 + rnd() * 1.5, 1 + rnd() * 1.5)
  }
  g.globalAlpha = 1
  return c.toDataURL('image/png')
}

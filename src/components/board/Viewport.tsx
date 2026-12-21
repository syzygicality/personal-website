'use client'

import { type MutableRefObject, useEffect, useMemo, useRef } from 'react'
import { type Board, type BoardItem, MAX_WIDTH, MIN_WIDTH } from '@/lib/board'
import { Camera, corkTile } from '@/lib/camera'
import Note from './Note'
import { Pins, Threads } from './Strings'

export type Phase = 'start' | 'move' | 'end'

type Props = {
  board: Board
  admin: boolean
  ready: boolean
  selected: string | null
  armed: string | null
  cameraRef: MutableRefObject<Camera | null>
  onPin: (id: string) => void
  onSelect?: (id: string | null) => void
  onMove?: (id: string, x: number, y: number, phase: Phase) => void
  onResize?: (id: string, w: number, phase: Phase) => void
  onDropFiles?: (files: File[], at: { x: number; y: number }) => void
}

type Pt = { x: number; y: number }
type Gesture =
  | { type: 'pan'; last: Pt; start: Pt; moved: boolean; samples: { t: number; x: number; y: number }[]; onNote: boolean }
  | { type: 'pin'; id: string; start: Pt }
  | { type: 'drag'; id: string; start: Pt; x0: number; y0: number; moved: boolean }
  | { type: 'resize'; id: string; start: Pt; w0: number; moved: boolean }
  | { type: 'pinch'; dist: number; mid: Pt }

const TAP = 5

export default function Viewport(props: Props) {
  const { board, admin, ready, selected, armed, cameraRef } = props
  const viewportRef = useRef<HTMLDivElement>(null)
  const worldRef = useRef<HTMLDivElement>(null)
  const latest = useRef(props)
  latest.current = props
  const suppressClick = useRef(false)

  const sorted = useMemo(() => [...board.items].sort((a, b) => (a.z ?? 0) - (b.z ?? 0)), [board.items])
  const byId = useMemo(() => new Map(board.items.map(i => [i.id, i])), [board.items])
  const byIdRef = useRef(byId)
  byIdRef.current = byId

  useEffect(() => {
    const vp = viewportRef.current!
    const cam = new Camera(vp, worldRef.current!)
    cameraRef.current = cam
    const tile = corkTile()
    if (tile) vp.style.backgroundImage = `url(${tile})`
    cam.apply()

    const pointers = new Map<number, Pt>()
    let g: Gesture | null = null

    const pinchOf = (): { dist: number; mid: Pt } => {
      const [a, b] = [...pointers.values()]
      return { dist: Math.hypot(a.x - b.x, a.y - b.y), mid: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 } }
    }

    const onMove = (e: PointerEvent) => {
      if (!pointers.has(e.pointerId) || !g) return
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY })
      const p = latest.current
      if (g.type === 'pinch') {
        if (pointers.size < 2) return
        const now = pinchOf()
        const m = cam.local(now.mid.x, now.mid.y)
        cam.panBy(now.mid.x - g.mid.x, now.mid.y - g.mid.y)
        if (g.dist > 0) cam.zoomAt(now.dist / g.dist, m.x, m.y, false)
        g.dist = now.dist
        g.mid = now.mid
        return
      }
      const dx = e.clientX - g.start.x
      const dy = e.clientY - g.start.y
      const far = Math.hypot(dx, dy) > TAP
      if (g.type === 'pin') {
        if (far) g = { type: 'pan', start: g.start, last: g.start, moved: false, samples: [], onNote: true }
        else return
      }
      if (g.type === 'pan') {
        if (!g.moved && !far) return
        g.moved = true
        cam.panBy(e.clientX - g.last.x, e.clientY - g.last.y)
        g.last = { x: e.clientX, y: e.clientY }
        const t = performance.now()
        g.samples.push({ t, x: e.clientX, y: e.clientY })
        while (g.samples.length > 2 && t - g.samples[0].t > 90) g.samples.shift()
      } else if (g.type === 'drag') {
        if (!g.moved && !far) return
        if (!g.moved) p.onMove?.(g.id, g.x0, g.y0, 'start')
        g.moved = true
        p.onMove?.(g.id, Math.round(g.x0 + dx / cam.s), Math.round(g.y0 + dy / cam.s), 'move')
      } else if (g.type === 'resize') {
        if (!g.moved) p.onResize?.(g.id, g.w0, 'start')
        g.moved = true
        const w = Math.round(Math.min(MAX_WIDTH, Math.max(MIN_WIDTH, g.w0 + dx / cam.s)))
        p.onResize?.(g.id, w, 'move')
      }
    }

    const onUp = (e: PointerEvent) => {
      if (!pointers.delete(e.pointerId)) return
      const p = latest.current
      if (g?.type === 'pinch') {
        if (pointers.size === 1) {
          const [rest] = [...pointers.values()]
          g = { type: 'pan', start: rest, last: rest, moved: true, samples: [], onNote: false }
        } else if (pointers.size === 0) g = null
        suppressClick.current = true
        return
      }
      if (pointers.size > 0 || !g) return
      const done = g
      g = null
      removeWindow()
      if (done.type === 'pan') {
        if (done.moved) {
          suppressClick.current = true
          const s = done.samples
          if (s.length >= 2) {
            const a = s[0]
            const b = s[s.length - 1]
            const dt = b.t - a.t
            if (dt > 0 && performance.now() - b.t < 60) cam.release((b.x - a.x) / dt, (b.y - a.y) / dt)
          }
        } else if (!done.onNote) p.onSelect?.(null)
      } else if (done.type === 'pin') {
        suppressClick.current = true
        p.onPin(done.id)
      } else if (done.type === 'drag') {
        if (done.moved) {
          suppressClick.current = true
          p.onMove?.(done.id, NaN, NaN, 'end')
        }
      } else if (done.type === 'resize' && done.moved) {
        suppressClick.current = true
        p.onResize?.(done.id, NaN, 'end')
      }
    }

    const addWindow = () => {
      window.addEventListener('pointermove', onMove)
      window.addEventListener('pointerup', onUp)
      window.addEventListener('pointercancel', onUp)
    }
    const removeWindow = () => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      window.removeEventListener('pointercancel', onUp)
    }

    const onDown = (e: PointerEvent) => {
      if (e.pointerType === 'mouse' && e.button !== 0 && e.button !== 1) return
      const t = e.target as HTMLElement
      if (t.closest('input, textarea, select, [contenteditable="true"], [data-ui]')) return
      if (pointers.size === 0) suppressClick.current = false
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY })
      if (e.pointerType === 'mouse') {
        // No text selection while dragging; but still let a focused field blur.
        e.preventDefault()
        const active = document.activeElement as HTMLElement | null
        if (active?.matches('input, textarea, select')) active.blur()
      }
      if (pointers.size === 1) addWindow()
      cam.stop()
      if (pointers.size === 2) {
        if (g?.type === 'drag' && g.moved) latest.current.onMove?.(g.id, NaN, NaN, 'end')
        g = { type: 'pinch', ...pinchOf() }
        return
      }
      if (pointers.size > 2) return
      const p = latest.current
      const start = { x: e.clientX, y: e.clientY }
      const pin = (t.closest('[data-pin]') as HTMLElement | null)?.dataset.pin
      const handle = (t.closest('[data-resize]') as HTMLElement | null)?.dataset.resize
      const noteId = (t.closest('[data-item]') as HTMLElement | null)?.dataset.item
      const item: BoardItem | undefined = noteId ? byIdRef.current.get(noteId) : undefined
      if (e.button === 1) g = { type: 'pan', start, last: start, moved: false, samples: [], onNote: true }
      else if (pin) g = { type: 'pin', id: pin, start }
      else if (p.admin && handle && byIdRef.current.get(handle)) g = { type: 'resize', id: handle, start, w0: byIdRef.current.get(handle)!.w, moved: false }
      else if (p.admin && item) {
        p.onSelect?.(item.id)
        g = { type: 'drag', id: item.id, start, x0: item.x, y0: item.y, moved: false }
      } else g = { type: 'pan', start, last: start, moved: false, samples: [], onNote: !!item }
    }

    const onWheel = (e: WheelEvent) => {
      e.preventDefault()
      const pt = cam.local(e.clientX, e.clientY)
      let dx = e.deltaX
      let dy = e.deltaY
      if (e.deltaMode === 1) (dx *= 18), (dy *= 18)
      else if (e.deltaMode === 2) (dx *= 400), (dy *= 400)
      if (e.ctrlKey || e.metaKey) {
        // Trackpad pinch (and ⌘/Ctrl + wheel): many small steps, applied directly.
        cam.zoomAt(Math.exp(-dy * 0.01), pt.x, pt.y, Math.abs(dy) > 30)
      } else if (e.deltaMode !== 0 || (dx === 0 && Math.abs(dy) >= 40 && Number.isInteger(dy))) {
        // A notched mouse wheel: zoom, eased.
        cam.zoomAt(Math.exp(-Math.sign(dy) * Math.min(Math.abs(dy), 240) * 0.0024), pt.x, pt.y, true)
      } else {
        // Two-finger trackpad scroll: pan.
        cam.panBy(-dx, -dy)
      }
    }

    // Safari sends pinches as gesture events rather than ctrl + wheel.
    let lastScale = 1
    const onGestureStart = (e: Event) => {
      e.preventDefault()
      lastScale = 1
    }
    const onGestureChange = (e: Event) => {
      e.preventDefault()
      const ge = e as Event & { scale: number; clientX: number; clientY: number }
      const pt = cam.local(ge.clientX, ge.clientY)
      cam.zoomAt(ge.scale / lastScale, pt.x, pt.y, false)
      lastScale = ge.scale
    }

    vp.addEventListener('pointerdown', onDown)
    vp.addEventListener('wheel', onWheel, { passive: false })
    vp.addEventListener('gesturestart', onGestureStart)
    vp.addEventListener('gesturechange', onGestureChange)
    return () => {
      vp.removeEventListener('pointerdown', onDown)
      vp.removeEventListener('wheel', onWheel)
      vp.removeEventListener('gesturestart', onGestureStart)
      vp.removeEventListener('gesturechange', onGestureChange)
      removeWindow()
      cam.stop()
      cameraRef.current = null
    }
  }, [cameraRef])

  return (
    <div
      ref={viewportRef}
      className={`board${admin ? ' is-admin' : ''}${ready ? ' is-ready' : ''}${armed ? ' is-threading' : ''}`}
      onClickCapture={e => {
        if (suppressClick.current) {
          e.preventDefault()
          e.stopPropagation()
          suppressClick.current = false
        }
      }}
      onClick={e => {
        // Keyboard activation of a pin (pointer clicks are handled as gestures).
        if (e.detail !== 0) return
        const pin = (e.target as HTMLElement).closest('[data-pin]') as HTMLElement | null
        if (pin?.dataset.pin) props.onPin(pin.dataset.pin)
      }}
      onDragOver={e => {
        if (admin && e.dataTransfer.types.includes('Files')) {
          e.preventDefault()
          e.dataTransfer.dropEffect = 'copy'
        }
      }}
      onDrop={e => {
        if (!admin || !props.onDropFiles) return
        const files = [...e.dataTransfer.files].filter(f => f.type.startsWith('image/'))
        if (!files.length || !cameraRef.current) return
        e.preventDefault()
        const cam = cameraRef.current
        const l = cam.local(e.clientX, e.clientY)
        props.onDropFiles(files, cam.toWorld(l.x, l.y))
      }}
    >
      <div ref={worldRef} className="world">
        <div className="notes">
          {sorted.map((item, i) => (
            <Note key={item.id} item={item} zIndex={i + 1} admin={admin} selected={selected === item.id} />
          ))}
        </div>
        <Threads board={board} highlight={selected ?? armed} />
        <Pins board={board} armed={armed} />
      </div>
    </div>
  )
}

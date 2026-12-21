'use client'

import { type MutableRefObject, useEffect, useState } from 'react'
import type { Camera } from '@/lib/camera'

function ago(ts: number) {
  if (!ts) return 'earlier'
  const s = Math.max(0, (Date.now() - ts) / 1000)
  if (s < 90) return 'a moment ago'
  if (s < 3600) return `${Math.round(s / 60)} minutes ago`
  if (s < 86400 * 2) return `${Math.round(s / 3600)} hours ago`
  return new Date(ts).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })
}

export function CacheBanner({ savedAt }: { savedAt: number }) {
  return (
    <div className="banner" role="alert" data-ui>
      <span className="banner-dot" aria-hidden="true" />
      <span>
        <strong>Can’t reach the board server.</strong> Showing the copy your browser saved {ago(savedAt)}; it will refresh by itself once the server is back.
      </span>
    </div>
  )
}

export function ViewControls({
  cameraRef,
  onHome,
  live,
  admin,
}: {
  cameraRef: MutableRefObject<Camera | null>
  onHome: () => void
  live: boolean
  admin: boolean
}) {
  const [pct, setPct] = useState(100)
  const [hint, setHint] = useState(!admin)

  useEffect(() => {
    let unsub = () => {}
    let first = true
    const t = setInterval(() => {
      const cam = cameraRef.current
      if (!cam) return
      clearInterval(t)
      unsub = cam.subscribe(v => {
        setPct(Math.round(v.s * 100))
        if (!first) setHint(false)
      })
      setPct(Math.round(cam.s * 100))
      setTimeout(() => (first = false), 1200)
    }, 50)
    const hide = setTimeout(() => setHint(false), 9000)
    return () => {
      clearInterval(t)
      clearTimeout(hide)
      unsub()
    }
  }, [cameraRef])

  const zoom = (f: number) => {
    const cam = cameraRef.current
    if (cam) cam.zoomAt(f, cam.size.w / 2, cam.size.h / 2)
  }

  return (
    <>
      <div className="zoom" data-ui>
        <button type="button" onClick={() => zoom(0.8)} aria-label="Zoom out">−</button>
        <button type="button" className="zoom-pct" onClick={onHome} title="Back to the start (0)">{pct}%</button>
        <button type="button" onClick={() => zoom(1.25)} aria-label="Zoom in">+</button>
        <span className={`live-dot${live ? ' is-live' : ''}`} title={live ? 'Live: changes appear as they happen' : 'Reconnecting…'} />
      </div>
      <p className={`hint${hint ? '' : ' is-hidden'}`} data-ui>
        drag to wander · scroll or pinch to zoom · click a pin to follow its string
      </p>
    </>
  )
}

'use client'

import { memo } from 'react'
import { type Board, type BoardItem, pinPoint, threadsOf } from '@/lib/board'

/** Red string between pins, sagging a little under its own weight. */
export const Threads = memo(function Threads({ board, highlight }: { board: Board; highlight?: string | null }) {
  const byId = new Map(board.items.map(i => [i.id, i]))
  const paths = board.threads.flatMap(t => {
    const a = byId.get(t.from)
    const b = byId.get(t.to)
    if (!a || !b) return []
    const p = pinPoint(a)
    const q = pinPoint(b)
    const len = Math.hypot(q.x - p.x, q.y - p.y)
    const sag = Math.min(90, len * 0.07)
    const mx = (p.x + q.x) / 2
    const my = (p.y + q.y) / 2 + sag
    const d = `M${p.x},${p.y} Q${mx},${my} ${q.x},${q.y}`
    const hot = !!highlight && (t.from === highlight || t.to === highlight)
    return [{ id: t.id, d, hot }]
  })
  return (
    <svg className="threads" aria-hidden="true">
      {paths.map(p => (
        <path key={`s${p.id}`} d={p.d} className="thread-shadow" />
      ))}
      {paths.map(p => (
        <path key={p.id} d={p.d} className={p.hot ? 'thread is-hot' : 'thread'} />
      ))}
    </svg>
  )
})

export type PinState = { armed?: string | null; selected?: string | null }

/** Push pins, drawn above notes and strings. Clicking one follows its string. */
export const Pins = memo(function Pins({ board, armed }: { board: Board; armed?: string | null }) {
  const byId = new Map(board.items.map(i => [i.id, i]))
  return (
    <div className="pins">
      {board.items.map((item: BoardItem) => {
        const links = threadsOf(board, item.id)
        const next = links.map(l => byId.get(l.other)?.title).filter(Boolean)
        const label = next.length ? `→ ${next.length > 1 ? `${next[0]} +${next.length - 1}` : next[0]}` : item.title || 'Pin'
        const p = pinPoint(item)
        return (
          <button
            key={item.id}
            type="button"
            className={`pin pin-${item.kind}${armed === item.id ? ' is-armed' : ''}${links.length ? '' : ' is-loose'}`}
            data-pin={item.id}
            data-label={label}
            aria-label={next.length ? `Follow the string to ${next.join(', ')}` : `Focus ${item.title || 'this note'}`}
            style={{ left: p.x, top: p.y }}
          />
        )
      })}
    </div>
  )
})

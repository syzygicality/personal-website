'use client'

import { memo } from 'react'
import { type Board, type BoardItem, pinPoint, threadsOf } from '@/lib/board'

/** Measured note heights (board px), by note id. */
export type Heights = Record<string, number>

/** Red string between pins, sagging a little under its own weight. Drawn in front of the notes. */
export const Threads = memo(function Threads({ board, heights, highlight }: { board: Board; heights: Heights; highlight?: string | null }) {
  const byId = new Map(board.items.map(i => [i.id, i]))
  const paths = board.threads.flatMap(t => {
    const a = byId.get(t.from)
    const b = byId.get(t.to)
    if (!a || !b) return []
    const p = pinPoint(a, heights[a.id])
    const q = pinPoint(b, heights[b.id])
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

/**
 * Push pins, drawn above notes and strings. Clicking one follows its string; in
 * the editor, dragging one moves it. Hovering shows where the string leads, and
 * on a pin with several strings, hovering that label lists them all to pick from.
 */
export const Pins = memo(function Pins({ board, heights, armed }: { board: Board; heights: Heights; armed?: string | null }) {
  const byId = new Map(board.items.map(i => [i.id, i]))
  return (
    <div className="pins">
      {board.items.map((item: BoardItem) => {
        const dests = threadsOf(board, item.id).flatMap(l => byId.get(l.other) ?? [])
        const name = (d: BoardItem) => d.title || 'Untitled'
        const p = pinPoint(item, heights[item.id])
        return (
          <div
            key={item.id}
            className="pin-wrap"
            style={{ left: p.x, top: p.y }}
            // Open the list below the pin when there's no room above it on screen.
            onMouseEnter={e => e.currentTarget.classList.toggle('is-below', e.currentTarget.getBoundingClientRect().top < 160)}
          >
            <button
              type="button"
              className={`pin pin-${item.kind}${armed === item.id ? ' is-armed' : ''}${dests.length ? '' : ' is-loose'}`}
              data-pin={item.id}
              aria-label={dests.length ? `Follow the string to ${dests.map(name).join(', ')}` : `Focus ${item.title || 'this note'}`}
            />
            {dests.length > 0 && (
              <div className={`pin-pop${dests.length > 1 ? ' is-multi' : ''}`} data-ui>
                <div className="pin-pop-card">
                  {dests.length === 1 ? (
                    <button type="button" data-goto={dests[0].id} data-from={item.id}>→ {name(dests[0])}</button>
                  ) : (
                    <>
                      <span className="pin-pop-summary">
                        → {name(dests[0])} <em>+{dests.length - 1}</em>
                      </span>
                      <ul className="pin-pop-list" aria-label="Strings from this pin">
                        {dests.map(d => (
                          <li key={d.id}>
                            <button type="button" data-goto={d.id} data-from={item.id}>→ {name(d)}</button>
                          </li>
                        ))}
                      </ul>
                    </>
                  )}
                </div>
              </div>
            )}
          </div>
        )
      })}
    </div>
  )
})

'use client'

import { memo } from 'react'
import { type BoardItem, itemSlug } from '@/lib/board'
import { Markup, NoteLink, safeUrl } from '@/lib/markup'

type Props = {
  item: BoardItem
  selected?: boolean
  admin?: boolean
  zIndex: number
}

function NoteImage({ item }: { item: BoardItem }) {
  const url = item.image && safeUrl(item.image.url)
  if (!url) return null
  // eslint-disable-next-line @next/next/no-img-element
  return <img className="note-img" src={url} alt={item.image?.alt || item.title || ''} draggable={false} decoding="async" />
}

function Title({ item, as: As = 'h2' }: { item: BoardItem; as?: 'h2' | 'h3' }) {
  if (!item.title) return null
  return <As className="note-title">{item.title}</As>
}

function Body({ item }: { item: BoardItem }) {
  switch (item.kind) {
    case 'image':
      return item.image ? <NoteImage item={item} /> : <div className="photo-empty">no image yet</div>
    case 'photo': {
      const href = item.href && safeUrl(item.href)
      return (
        <>
          <div className="photo-frame">
            {item.image ? <NoteImage item={item} /> : <div className="photo-empty">no photo yet</div>}
          </div>
          {item.title && (
            <h3 className="note-title photo-caption">
              {href ? <NoteLink href={href}>{item.title} ↗</NoteLink> : item.title}
            </h3>
          )}
          {item.body && <div className="note-body photo-body"><Markup text={item.body} /></div>}
        </>
      )
    }
    case 'letter':
      return (
        <>
          <Title item={item} />
          {item.image && <div className="note-figure"><NoteImage item={item} /></div>}
          <div className="note-body"><Markup text={item.body} /></div>
        </>
      )
    case 'sticky':
      return (
        <>
          <Title item={item} as="h3" />
          <div className="note-body"><Markup text={item.body} /></div>
          {item.image && <div className="note-figure"><NoteImage item={item} /></div>}
        </>
      )
    default:
      return (
        <>
          {item.image && <div className={`note-figure${item.home ? ' is-portrait' : ''}`}><NoteImage item={item} /></div>}
          <Title item={item} />
          <div className="note-body"><Markup text={item.body} /></div>
        </>
      )
  }
}

function Note({ item, selected, admin, zIndex }: Props) {
  const cls = ['note', `note-${item.kind}`, item.kind === 'sticky' ? `sticky-${item.color ?? 'butter'}` : '', item.home ? 'is-home' : '', selected ? 'is-selected' : '']
  return (
    <article
      className={cls.filter(Boolean).join(' ')}
      data-item={item.id}
      id={`note-${itemSlug(item)}`}
      style={{
        left: item.x,
        top: item.y,
        width: item.w,
        zIndex,
        transform: `rotate(${item.rotation ?? 0}deg)`,
      }}
    >
      <Body item={item} />
      {admin && selected && <div className="resize-handle" data-resize={item.id} title="Drag to resize" />}
    </article>
  )
}

export default memo(Note)

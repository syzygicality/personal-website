'use client'

// A small, safe subset of Markdown for note bodies:
//   # / ## headings, - lists, > quotes, --- rules, ![alt](url) images,
//   **bold**, *italic*, `tags`, [text](url), bare https:// links,
//   and [text](#slug) links that fly to another note on the board.

import { createContext, useContext, type ReactNode } from 'react'

export type LinkHandler = { go: (slug: string) => void; admin: boolean }

export const LinkContext = createContext<LinkHandler>({ go: () => {}, admin: false })

export function safeUrl(url: string): string | null {
  const u = url.trim()
  if (u.startsWith('#') || (u.startsWith('/') && !u.startsWith('//'))) return u
  try {
    const p = new URL(u)
    return ['http:', 'https:', 'mailto:', 'tel:'].includes(p.protocol) ? p.href : null
  } catch {
    return null
  }
}

export function NoteLink({ href, children }: { href: string; children: ReactNode }) {
  const { go, admin } = useContext(LinkContext)
  const url = safeUrl(href)
  if (!url) return <>{children}</>
  if (url.startsWith('#')) {
    return (
      <a
        href={url}
        className="nlink nlink-board"
        title={admin ? 'Ctrl/⌘-click to follow' : undefined}
        onClick={e => {
          e.preventDefault()
          if (!admin || e.metaKey || e.ctrlKey) go(url.slice(1))
        }}
      >
        {children}
      </a>
    )
  }
  const external = !url.startsWith('mailto:') && !url.startsWith('tel:')
  return (
    <a
      href={url}
      className="nlink"
      target={external ? '_blank' : undefined}
      rel={external ? 'noopener noreferrer' : undefined}
      title={admin ? 'Ctrl/⌘-click to open' : undefined}
      onClick={e => {
        // While editing, a click selects the note instead of leaving the page.
        if (admin && !e.metaKey && !e.ctrlKey) e.preventDefault()
      }}
    >
      {children}
    </a>
  )
}

const INLINE =
  /(`[^`\n]+`)|(\*\*[^*\n]+?\*\*)|(\*[^*\n]+?\*|_[^_\n]+?_)|(\[[^\]\n]+\]\([^)\s]+\))|(https?:\/\/[^\s<>()]+[^\s<>().,;:!?'"])/g

export function inline(src: string, key = 'i'): ReactNode[] {
  const out: ReactNode[] = []
  let last = 0
  let n = 0
  for (const m of src.matchAll(INLINE)) {
    const i = m.index!
    if (i > last) out.push(src.slice(last, i))
    const k = `${key}.${n++}`
    const [tok, code, bold, ital, link, bare] = m
    if (code) out.push(<code key={k} className="ntag">{code.slice(1, -1)}</code>)
    else if (bold) out.push(<strong key={k}>{inline(bold.slice(2, -2), k)}</strong>)
    else if (ital) out.push(<em key={k}>{inline(ital.slice(1, -1), k)}</em>)
    else if (link) {
      const mid = link.indexOf('](')
      out.push(<NoteLink key={k} href={link.slice(mid + 2, -1)}>{inline(link.slice(1, mid), k)}</NoteLink>)
    } else if (bare) out.push(<NoteLink key={k} href={bare}>{bare.replace(/^https?:\/\/(www\.)?/, '')}</NoteLink>)
    last = i + tok.length
  }
  if (last < src.length) out.push(src.slice(last))
  return out
}

function lines(src: string, key: string): ReactNode[] {
  return src.split('\n').flatMap((l, i) => (i ? [<br key={`${key}br${i}`} />, ...inline(l, `${key}l${i}`)] : inline(l, `${key}l${i}`)))
}

const IMAGE_LINE = /^!\[([^\]]*)\]\(([^)\s]+)\)$/

export function Markup({ text }: { text?: string }) {
  if (!text?.trim()) return null
  const blocks: ReactNode[] = []
  const src = text.replace(/\r\n?/g, '\n').split('\n')
  let para: string[] = []
  let list: string[] = []
  let quote: string[] = []

  const flush = () => {
    const k = `b${blocks.length}`
    if (para.length) blocks.push(<p key={k}>{lines(para.join('\n'), k)}</p>)
    else if (list.length) blocks.push(<ul key={k}>{list.map((l, i) => <li key={i}>{inline(l, `${k}.${i}`)}</li>)}</ul>)
    else if (quote.length) blocks.push(<blockquote key={k}>{lines(quote.join('\n'), k)}</blockquote>)
    para = []
    list = []
    quote = []
  }

  for (const raw of src) {
    const line = raw.trimEnd()
    const t = line.trim()
    const k = `b${blocks.length}`
    let m: RegExpMatchArray | null
    if (!t) flush()
    else if (/^(-{3,}|\*{3,})$/.test(t)) {
      flush()
      blocks.push(<hr key={`b${blocks.length}`} />)
    } else if ((m = t.match(/^(#{1,3})\s+(.*)$/))) {
      flush()
      const H = m[1].length === 1 ? 'h3' : 'h4'
      blocks.push(<H key={`b${blocks.length}`}>{inline(m[2], k)}</H>)
    } else if ((m = t.match(IMAGE_LINE))) {
      flush()
      const url = safeUrl(m[2])
      // eslint-disable-next-line @next/next/no-img-element
      if (url) blocks.push(<img key={`b${blocks.length}`} className="nimg" src={url} alt={m[1]} draggable={false} />)
    } else if ((m = t.match(/^[-*•]\s+(.*)$/))) {
      if (!list.length) flush()
      list.push(m[1])
    } else if ((m = t.match(/^>\s?(.*)$/))) {
      if (!quote.length) flush()
      quote.push(m[1])
    } else {
      if (!para.length) flush()
      para.push(t)
    }
  }
  flush()
  return <>{blocks}</>
}

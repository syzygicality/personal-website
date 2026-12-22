'use client'

import { type FormEvent, useRef, useState } from 'react'
import { ApiError } from '@/lib/api'
import {
  type Board, type BoardItem, type ItemKind, KINDS, KIND_LABEL, MAX_WIDTH, MIN_WIDTH, STICKY_COLORS, TILTS, itemSlug, threadsOf,
} from '@/lib/board'

export type SaveState = 'saved' | 'pending' | 'saving' | 'error' | 'offline'
export type Toast = { id: number; text: string; tone: 'info' | 'error' }

const SAVE_LABEL: Record<SaveState, string> = {
  saved: 'Saved',
  pending: 'Unsaved',
  saving: 'Saving…',
  error: 'Not saved, retrying',
  offline: 'Offline, read-only',
}

// ─── Sign in ───

export function LoginCard({ onSubmit }: { onSubmit: (password: string) => Promise<void> }) {
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (!password || busy) return
    setBusy(true)
    setError('')
    try {
      await onSubmit(password)
    } catch (err) {
      const a = err as ApiError
      setError(
        a.status === 429
          ? `Too many attempts. Try again in ${Math.ceil((a.retryAfter ?? 60) / 60)} min.`
          : a.status === 401
            ? 'That’s not it.'
            : a.message || 'Could not sign in.',
      )
      setBusy(false)
    }
  }

  return (
    <div className="scrim" data-ui>
      <form className="login note-letter" onSubmit={submit}>
        <h2 className="note-title">Admin</h2>
        <p>Sign in to rearrange the board. Visitors see every change as you make it.</p>
        <label className="field">
          <span>Password</span>
          <input type="password" autoFocus autoComplete="current-password" value={password} onChange={e => setPassword(e.target.value)} />
        </label>
        {error && <p className="login-error" role="alert">{error}</p>}
        <div className="row">
          <button className="btn btn-ink" type="submit" disabled={busy || !password}>{busy ? 'Checking…' : 'Sign in'}</button>
          <a className="btn" href="/">View the site</a>
        </div>
      </form>
    </div>
  )
}

// ─── Toolbar ───

export function Toolbar(props: {
  editable: boolean
  saveState: SaveState
  threadMode: boolean
  armed: boolean
  canUndo: boolean
  canRedo: boolean
  onAdd: (k: ItemKind) => void
  onAddImages: (files: File[]) => void
  onThreadMode: (on: boolean) => void
  onUndo: () => void
  onRedo: () => void
  onSignOut: () => void
}) {
  const { editable, saveState, threadMode, armed } = props
  const pick = useRef<HTMLInputElement>(null)
  return (
    <>
      <nav className="toolbar" data-ui aria-label="Board tools">
        <span className="toolbar-label">Add</span>
        {KINDS.map(k => (
          <button
            key={k}
            type="button"
            className={`tool tool-${k}`}
            disabled={!editable}
            onClick={() => (k === 'image' ? pick.current?.click() : props.onAdd(k))}
            title={k === 'image' ? 'Upload an image (or drop / paste one onto the board)' : undefined}
          >
            <span className="tool-swatch" aria-hidden="true" />
            {KIND_LABEL[k]}
          </button>
        ))}
        <input
          ref={pick}
          type="file"
          accept="image/png,image/jpeg,image/gif,image/webp,image/avif"
          multiple
          hidden
          onChange={e => {
            const files = [...(e.target.files ?? [])]
            e.target.value = ''
            if (files.length) props.onAddImages(files)
          }}
        />
        <span className="toolbar-sep" />
        <button
          type="button"
          className={`tool${threadMode ? ' is-on' : ''}`}
          disabled={!editable}
          aria-pressed={threadMode}
          onClick={() => props.onThreadMode(!threadMode)}
          title="Tie a string between two pins"
        >
          <span className="tool-string" aria-hidden="true" />
          String
        </button>
        <button type="button" className="tool" disabled={!editable || !props.canUndo} onClick={props.onUndo} title="Undo (⌘Z)">↶</button>
        <button type="button" className="tool" disabled={!editable || !props.canRedo} onClick={props.onRedo} title="Redo (⇧⌘Z)">↷</button>
        <span className="toolbar-sep" />
        <span className={`save save-${saveState}`} role="status">{SAVE_LABEL[saveState]}</span>
        <a className="tool" href="/" target="_blank" rel="noopener">View ↗</a>
        <button type="button" className="tool" onClick={props.onSignOut}>Sign out</button>
      </nav>
      {threadMode && (
        <p className="hint hint-thread" data-ui>
          {armed ? 'Now click the pin to tie it to.' : 'Click a pin to start a string.'} <kbd>Esc</kbd> to stop.
        </p>
      )}
      {editable && !threadMode && (
        <p className="hint hint-admin" data-ui>
          Drag notes to move · drop or paste images · <kbd>⌫</kbd> delete · <kbd>⌘D</kbd> duplicate
        </p>
      )}
    </>
  )
}

// ─── Inspector ───

type InspectorProps = {
  item: BoardItem
  board: Board
  onPatch: (patch: Partial<BoardItem>, key?: string) => void
  onRemove: () => void
  onDuplicate: () => void
  onSetHome: () => void
  onFront: () => void
  onBack: () => void
  onUntie: (threadId: string) => void
  onStartThread: () => void
  onFocus: (id: string) => void
  onUpload: (file: Blob) => Promise<string>
  onClose: () => void
  toast: (text: string, tone?: Toast['tone']) => void
}

export function Inspector(p: InspectorProps) {
  const { item, board } = p
  const fileRef = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState(false)
  const key = (f: string) => `${item.id}:${f}`
  const links = threadsOf(board, item.id)
  const byId = new Map(board.items.map(i => [i.id, i]))
  const slug = itemSlug(item)
  const clash = board.items.some(i => i.id !== item.id && itemSlug(i) === slug)

  const pickFile = async (f?: File | null) => {
    if (!f) return
    setBusy(true)
    try {
      const url = await p.onUpload(f)
      p.onPatch({ image: { url, alt: item.image?.alt ?? '' } })
      p.toast('Image pinned')
    } catch {
    } finally {
      setBusy(false)
      if (fileRef.current) fileRef.current.value = ''
    }
  }

  return (
    <aside className="inspector" data-ui aria-label="Edit note">
      <header className="inspector-head">
        <div className="seg" role="radiogroup" aria-label="Kind">
          {KINDS.map(k => (
            <button key={k} type="button" role="radio" aria-checked={item.kind === k} className={item.kind === k ? 'is-on' : ''} onClick={() => p.onPatch({ kind: k })}>
              {KIND_LABEL[k]}
            </button>
          ))}
        </div>
        <button type="button" className="icon-btn" onClick={p.onClose} aria-label="Close">×</button>
      </header>

      <div className="inspector-body">
        <label className="field">
          <span>Title</span>
          <input value={item.title ?? ''} onChange={e => p.onPatch({ title: e.target.value }, key('title'))} />
        </label>
        <p className="field-note">
          Link: <code>/#{slug}</code>
          {clash && <em> shared with another note; the first one wins</em>}
          <button
            type="button"
            className="link-btn"
            onClick={() => {
              void navigator.clipboard?.writeText(`${location.origin}/#${slug}`)
              p.toast('Link copied')
            }}
          >
            Copy
          </button>
        </p>

        {item.kind !== 'image' && (
          <>
            <label className="field">
              <span>Text</span>
              <textarea rows={item.kind === 'photo' ? 4 : 9} value={item.body ?? ''} onChange={e => p.onPatch({ body: e.target.value }, key('body'))} />
            </label>
            <details className="cheats">
              <summary>Formatting</summary>
              <p>
                <code>**bold**</code> <code>*italic*</code> <code>`tag`</code> <code>[text](https://…)</code> <code>[text](#note-title)</code> <code>![alt](image url)</code>, and lines
                starting with <code>#</code>, <code>-</code>, <code>&gt;</code> or <code>---</code>.
              </p>
            </details>
          </>
        )}

        {item.kind === 'sticky' && (
          <div className="field">
            <span>Colour</span>
            <div className="swatches">
              {STICKY_COLORS.map(c => (
                <button key={c} type="button" className={`swatch sticky-${c}${(item.color ?? 'butter') === c ? ' is-on' : ''}`} aria-label={c} onClick={() => p.onPatch({ color: c })} />
              ))}
            </div>
          </div>
        )}

        <div className="field">
          <span>Image</span>
          {item.image?.url && (
            // eslint-disable-next-line @next/next/no-img-element
            <img className="inspector-img" src={item.image.url} alt="" />
          )}
          <div className="row">
            <button type="button" className="btn" disabled={busy} onClick={() => fileRef.current?.click()}>
              {busy ? 'Uploading…' : item.image ? 'Replace' : 'Upload'}
            </button>
            {item.image && <button type="button" className="btn" onClick={() => p.onPatch({ image: undefined })}>Remove</button>}
            <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/gif,image/webp,image/avif" hidden onChange={e => void pickFile(e.target.files?.[0])} />
          </div>
          <input
            placeholder="…or an image URL"
            value={item.image?.url ?? ''}
            onChange={e => p.onPatch({ image: e.target.value ? { url: e.target.value, alt: item.image?.alt } : undefined }, key('imgurl'))}
          />
          {item.image && (
            <input placeholder="Describe it (alt text)" value={item.image.alt ?? ''} onChange={e => p.onPatch({ image: { ...item.image!, alt: e.target.value } }, key('alt'))} />
          )}
        </div>

        {item.kind === 'photo' && (
          <label className="field">
            <span>Caption links to</span>
            <input placeholder="https://…" value={item.href ?? ''} onChange={e => p.onPatch({ href: e.target.value || undefined }, key('href'))} />
          </label>
        )}

        <div className="field">
          <span>Tilt {(item.rotation ?? 0).toFixed(1)}°</span>
          <div className="row">
            <input type="range" min={-8} max={8} step={0.1} value={item.rotation ?? 0} onChange={e => p.onPatch({ rotation: Number(e.target.value) }, key('rot'))} />
            <button
              type="button"
              className="btn"
              title="One of the standard tilts"
              onClick={() => {
                const options = TILTS.filter(t => t !== item.rotation)
                p.onPatch({ rotation: options[Math.floor(Math.random() * options.length)] })
              }}
            >
              Toss
            </button>
            <button type="button" className="btn" onClick={() => p.onPatch({ rotation: 0 })}>Level</button>
          </div>
        </div>

        <div className="field">
          <span>Pin</span>
          <div className="row">
            <p className="field-note pin-note">{item.pin ? 'Moved. Drag the pin on the board to place it.' : 'Top centre. Drag the pin on the board to move it.'}</p>
            {item.pin && <button type="button" className="btn" onClick={() => p.onPatch({ pin: undefined })}>Reset</button>}
          </div>
        </div>

        <label className="field">
          <span>Width</span>
          <input type="number" min={MIN_WIDTH} max={MAX_WIDTH} step={10} value={item.w} onChange={e => p.onPatch({ w: Math.min(MAX_WIDTH, Math.max(MIN_WIDTH, Number(e.target.value) || item.w)) }, key('w'))} />
        </label>

        <div className="field">
          <span>Strings</span>
          {links.length === 0 && <p className="field-note">Not tied to anything yet.</p>}
          <ul className="strings">
            {links.map(({ thread, other }) => (
              <li key={thread.id}>
                <button type="button" className="link-btn" onClick={() => p.onFocus(other)}>{byId.get(other)?.title || 'Untitled'}</button>
                <button type="button" className="icon-btn" aria-label="Cut this string" onClick={() => p.onUntie(thread.id)}>×</button>
              </li>
            ))}
          </ul>
          <button type="button" className="btn" onClick={p.onStartThread}>Tie a string from here…</button>
        </div>

        <div className="field">
          <span>Arrange</span>
          <div className="row wrap">
            <button type="button" className="btn" onClick={p.onFront}>Bring to front</button>
            <button type="button" className="btn" onClick={p.onBack}>Send to back</button>
            <button type="button" className="btn" disabled={item.home} onClick={p.onSetHome} title="Where the board opens">
              {item.home ? 'Home note' : 'Make home'}
            </button>
          </div>
        </div>
      </div>

      <footer className="inspector-foot row">
        <button type="button" className="btn" onClick={p.onDuplicate}>Duplicate</button>
        <button type="button" className="btn btn-danger" onClick={p.onRemove}>Delete</button>
      </footer>
    </aside>
  )
}

export function Toasts({ toasts }: { toasts: Toast[] }) {
  return (
    <div className="toasts" data-ui aria-live="polite">
      {toasts.map(t => (
        <div key={t.id} className={`toast toast-${t.tone}`}>{t.text}</div>
      ))}
    </div>
  )
}

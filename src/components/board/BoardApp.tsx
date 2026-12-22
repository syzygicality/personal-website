'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  ApiError, API_URL, checkSession, fetchBoard, getToken, login, readCache, saveBoard, setToken, uploadImage, writeCache,
} from '@/lib/api'
import {
  type Board, type BoardItem, type ItemKind, DEFAULT_WIDTH, MAX_WIDTH, MIN_WIDTH, findBySlug, homeItem, itemSlug, newId, sanitize, threadsOf, tiltFor,
} from '@/lib/board'
import type { Camera } from '@/lib/camera'
import { LinkContext } from '@/lib/markup'
import { Inspector, LoginCard, Toasts, Toolbar, type SaveState, type Toast } from './AdminPanels'
import OfflinePage from './OfflinePage'
import { CacheBanner, ViewControls } from './PublicChrome'
import Viewport, { type Phase } from './Viewport'

type Source = 'loading' | 'live' | 'cache' | 'none'
type Auth = 'checking' | 'out' | 'in'

const TEMPLATES: Record<ItemKind, Partial<BoardItem>> = {
  paper: { title: 'Untitled', body: 'Write something worth pinning.' },
  letter: { title: 'Dear reader,', body: 'A few lines, in faded ink.\n\n— Eddie' },
  sticky: { title: 'Note', body: 'Remember…', color: 'butter' },
  photo: { title: 'Caption', body: '' },
  image: {},
}

const isTyping = () => {
  const el = document.activeElement as HTMLElement | null
  return !!el && (el.matches('input, textarea, select') || el.isContentEditable)
}

export default function BoardApp({ admin = false, initial }: { admin?: boolean; initial: Board | null }) {
  const [board, setBoardState] = useState<Board | null>(initial)
  const boardRef = useRef<Board | null>(initial)
  const [source, setSource] = useState<Source>(initial ? 'live' : 'loading')
  const sourceRef = useRef<Source>(source)
  const [cachedAt, setCachedAt] = useState(0)
  const [conn, setConn] = useState<'connecting' | 'open' | 'down'>('connecting')
  const [ready, setReady] = useState(false)
  const cameraRef = useRef<Camera | null>(null)
  const clientId = useRef('')
  const seenVersion = useRef(initial?.version ?? -1)

  const setBoard = useCallback((b: Board) => {
    boardRef.current = b
    setBoardState(b)
  }, [])
  const setSrc = (s: Source) => {
    sourceRef.current = s
    setSource(s)
  }

  // ─── Editor state (admin only) ───
  const [auth, setAuth] = useState<Auth>(admin ? 'checking' : 'out')
  const tokenRef = useRef<string | null>(null)
  const [selected, setSelected] = useState<string | null>(null)
  const [threadMode, setThreadMode] = useState(false)
  const [armed, setArmed] = useState<string | null>(null)
  const [saveState, setSaveState] = useState<SaveState>('saved')
  const [toasts, setToasts] = useState<Toast[]>([])
  const past = useRef<Board[]>([])
  const future = useRef<Board[]>([])
  const [, bumpHistory] = useState(0)
  const lastKey = useRef<{ key: string; at: number } | null>(null)
  const editSeq = useRef(0)
  const savedSeq = useRef(0)
  const saving = useRef(false)
  const saveTimer = useRef(0)
  const editable = admin && auth === 'in' && source === 'live'

  const toast = useCallback((text: string, tone: Toast['tone'] = 'info') => {
    const id = Math.random()
    setToasts(t => [...t.slice(-3), { id, text, tone }])
    setTimeout(() => setToasts(t => t.filter(x => x.id !== id)), tone === 'error' ? 6000 : 3200)
  }, [])

  // ─── Receiving boards ───
  const pending = () => editSeq.current !== savedSeq.current || saving.current

  const applyRemote = useCallback(
    (b: Board, origin?: string) => {
      if (admin && origin && origin === clientId.current) {
        seenVersion.current = b.version
        return
      }
      if (sourceRef.current === 'live' && b.version === seenVersion.current) return
      if (admin && pending() && sourceRef.current === 'live') return // our save will supersede it
      seenVersion.current = b.version
      setBoard(b)
      setSrc('live')
      writeCache(b)
    },
    [admin, setBoard],
  )
  const applyRef = useRef(applyRemote)
  applyRef.current = applyRemote

  // First load: server-rendered board, else fetch, else cache, else the offline page.
  useEffect(() => {
    clientId.current = crypto.randomUUID?.() ?? newId() + newId()
    if (initial) {
      writeCache(initial)
      return
    }
    let stopped = false
    fetchBoard()
      .then(b => !stopped && applyRef.current(b))
      .catch(() => {
        if (stopped || boardRef.current) return
        const c = readCache()
        if (c) {
          setBoard(c.board)
          setCachedAt(c.savedAt)
          setSrc('cache')
        } else setSrc('none')
      })
    return () => {
      stopped = true
    }
  }, [initial, setBoard])

  // While offline, keep knocking.
  useEffect(() => {
    if (source !== 'cache' && source !== 'none') return
    const t = setInterval(() => fetchBoard().then(b => applyRef.current(b)).catch(() => {}), 8000)
    return () => clearInterval(t)
  }, [source])

  // Live updates over SSE. EventSource retries by itself, unless the server
  // answered with an error, in which case we reopen it after a pause.
  useEffect(() => {
    let es: EventSource | null = null
    let retry = 0
    let closed = false
    const open = () => {
      es = new EventSource(`${API_URL}/api/events`)
      es.addEventListener('board', ev => {
        try {
          const msg = JSON.parse((ev as MessageEvent).data)
          const b = sanitize(msg.board)
          if (b) applyRef.current(b, msg.origin)
        } catch {}
      })
      es.onopen = () => setConn('open')
      es.onerror = () => {
        if (es?.readyState === EventSource.CLOSED) {
          setConn('down')
          if (!closed) retry = window.setTimeout(open, 6000)
        } else setConn('connecting')
      }
    }
    open()
    return () => {
      closed = true
      clearTimeout(retry)
      es?.close()
    }
  }, [])

  // ─── Navigation ───
  const measure = (item: BoardItem) => {
    const el = document.querySelector<HTMLElement>(`[data-item="${CSS.escape(item.id)}"]`)
    return { x: item.x, y: item.y, w: item.w, h: el?.offsetHeight || item.w * 1.2 }
  }
  const focusItem = useCallback((item: BoardItem, instant = false) => {
    const cam = cameraRef.current
    if (!cam) return
    cam.flyTo(cam.fit(measure(item), { maxScale: 1.25, padding: 0.1 }), { instant })
  }, [])

  const current = useRef<string | null>(null)
  const cameFrom = useRef<string | null>(null)
  const cycle = useRef(new Map<string, number>())

  const goItem = useCallback(
    (item: BoardItem, opts: { push?: boolean; instant?: boolean; from?: string | null } = {}) => {
      const { push = true, instant = false, from = null } = opts
      cameFrom.current = from
      current.current = item.id
      focusItem(item, instant)
      const hash = '#' + itemSlug(item)
      if (push && location.hash !== hash) history.pushState(null, '', hash)
    },
    [focusItem],
  )

  const goHome = useCallback(
    (push = true, instant = false) => {
      const b = boardRef.current
      const cam = cameraRef.current
      if (!b || !cam) return
      const home = homeItem(b)
      current.current = home?.id ?? null
      cameFrom.current = null
      if (home) cam.flyTo(cam.fit(measure(home), { maxScale: 1, padding: 0.06 }), { instant })
      else cam.flyTo({ x: cam.size.w / 2, y: cam.size.h / 2, s: 1 }, { instant })
      if (push && location.hash) history.pushState(null, '', location.pathname + location.search)
    },
    [],
  )

  const goSlug = useCallback(
    (slug: string, push = true) => {
      const b = boardRef.current
      const item = b && findBySlug(b, slug)
      if (item) goItem(item, { push })
      else if (b) toast(`Nothing on the board is called “${decodeURIComponent(slug)}”`)
    },
    [goItem, toast],
  )

  // Place the camera once the board has been laid out (and fonts measured).
  useEffect(() => {
    if (ready || !board || !cameraRef.current) return
    let cancelled = false
    const fonts = document.fonts?.ready ?? Promise.resolve()
    Promise.race([fonts, new Promise(r => setTimeout(r, 500))]).then(() => {
      if (cancelled) return
      const b = boardRef.current!
      const hash = location.hash.slice(1)
      const item = hash ? findBySlug(b, hash) : undefined
      if (item) goItem(item, { push: false, instant: true })
      else goHome(false, true)
      requestAnimationFrame(() => setReady(true))
    })
    return () => {
      cancelled = true
    }
  }, [board, ready, goItem, goHome])

  useEffect(() => {
    const onHash = () => {
      const h = location.hash.slice(1)
      if (h) goSlug(h, false)
      else goHome(false)
    }
    window.addEventListener('hashchange', onHash)
    return () => window.removeEventListener('hashchange', onHash)
  }, [goSlug, goHome])

  // ─── Editing ───
  const flushSave = useCallback(async () => {
    const token = tokenRef.current
    const b = boardRef.current
    if (!token || !b) return
    if (saving.current) return
    const seq = editSeq.current
    if (seq === savedSeq.current) return
    saving.current = true
    setSaveState('saving')
    try {
      const v = await saveBoard(token, b, clientId.current)
      seenVersion.current = v
      savedSeq.current = seq
      saving.current = false
      writeCache({ ...b, version: v })
      if (editSeq.current !== savedSeq.current) void flushSave()
      else setSaveState('saved')
    } catch (e) {
      saving.current = false
      const err = e as ApiError
      if (err.status === 401) {
        setToken(null)
        tokenRef.current = null
        setAuth('out')
        setSaveState('error')
        toast('Your session ended. Sign in again to save your changes.', 'error')
        return
      }
      setSaveState('error')
      clearTimeout(saveTimer.current)
      saveTimer.current = window.setTimeout(() => void flushSave(), (err.retryAfter ?? 3) * 1000)
    }
  }, [toast])

  const scheduleSave = useCallback(() => {
    setSaveState('pending')
    clearTimeout(saveTimer.current)
    saveTimer.current = window.setTimeout(() => void flushSave(), 450)
  }, [flushSave])

  /** Apply an edit. `history`: false = don't record; a string = merge with the last edit of the same key. */
  const update = useCallback(
    (fn: (b: Board) => Board, history: boolean | string = true) => {
      const cur = boardRef.current
      if (!cur) return
      const next = fn(cur)
      if (next === cur) return
      if (history !== false) {
        const now = Date.now()
        const merge = typeof history === 'string' && lastKey.current?.key === history && now - lastKey.current.at < 1500
        if (!merge) {
          past.current = [...past.current.slice(-79), cur]
          future.current = []
          bumpHistory(n => n + 1)
        }
        lastKey.current = typeof history === 'string' ? { key: history, at: now } : null
      }
      editSeq.current++
      setBoard(next)
      scheduleSave()
    },
    [setBoard, scheduleSave],
  )

  const patchItem = useCallback(
    (id: string, patch: Partial<BoardItem>, history: boolean | string = true) =>
      update(b => ({ ...b, items: b.items.map(i => (i.id === id ? { ...i, ...patch } : i)) }), history),
    [update],
  )

  const undo = useCallback(() => {
    const prev = past.current.pop()
    if (!prev || !boardRef.current) return
    future.current.push(boardRef.current)
    lastKey.current = null
    editSeq.current++
    setBoard(prev)
    scheduleSave()
    bumpHistory(n => n + 1)
  }, [setBoard, scheduleSave])

  const redo = useCallback(() => {
    const next = future.current.pop()
    if (!next || !boardRef.current) return
    past.current.push(boardRef.current)
    lastKey.current = null
    editSeq.current++
    setBoard(next)
    scheduleSave()
    bumpHistory(n => n + 1)
  }, [setBoard, scheduleSave])

  const topZ = () => Math.max(0, ...(boardRef.current?.items.map(i => i.z ?? 0) ?? [0]))

  const viewCenter = () => {
    const cam = cameraRef.current
    if (!cam) return { x: 0, y: 0 }
    return cam.toWorld(cam.size.w / 2, cam.size.h / 2)
  }

  const addItem = useCallback(
    (kind: ItemKind, at?: { x: number; y: number }, extra: Partial<BoardItem> = {}) => {
      const id = newId()
      const w = extra.w ?? DEFAULT_WIDTH[kind]
      const c = at ?? viewCenter()
      const item: BoardItem = { id, kind, x: Math.round(c.x - w / 2), y: Math.round(c.y - 80), w, rotation: tiltFor(id), z: topZ() + 1, ...TEMPLATES[kind], ...extra }
      update(b => ({ ...b, items: [...b.items, item] }))
      setSelected(id)
      return id
    },
    [update],
  )

  const removeItem = useCallback(
    (id: string) => {
      update(b => ({ ...b, items: b.items.filter(i => i.id !== id), threads: b.threads.filter(t => t.from !== id && t.to !== id) }))
      setSelected(s => (s === id ? null : s))
    },
    [update],
  )

  const duplicate = useCallback(
    (id: string) => {
      const src = boardRef.current?.items.find(i => i.id === id)
      if (!src) return
      const nid = newId()
      update(b => ({ ...b, items: [...b.items, { ...src, id: nid, home: undefined, x: src.x + 40, y: src.y + 40, z: topZ() + 1, title: src.title ? `${src.title} (copy)` : src.title }] }))
      setSelected(nid)
    },
    [update],
  )

  const setHome = useCallback(
    (id: string) => update(b => ({ ...b, items: b.items.map(i => ({ ...i, home: i.id === id ? true : undefined })) })),
    [update],
  )

  const tie = useCallback(
    (from: string, to: string) => {
      if (from === to) return
      const exists = boardRef.current?.threads.some(t => (t.from === from && t.to === to) || (t.from === to && t.to === from))
      if (exists) return toast('Those two are already tied together')
      update(b => ({ ...b, threads: [...b.threads, { id: newId(), from, to }] }))
    },
    [update, toast],
  )

  const untie = useCallback((threadId: string) => update(b => ({ ...b, threads: b.threads.filter(t => t.id !== threadId) })), [update])

  const upload = useCallback(
    async (file: Blob) => {
      const token = tokenRef.current
      if (!token) throw new Error('Sign in first')
      toast('Uploading image…')
      try {
        return await uploadImage(token, file)
      } catch (e) {
        toast((e as Error).message || 'Upload failed', 'error')
        throw e
      }
    },
    [toast],
  )

  const onDropFiles = useCallback(
    async (files: File[], at: { x: number; y: number }) => {
      if (!editable) return
      let dx = 0
      for (const f of files) {
        try {
          // Shown at its own size, up to a sensible width.
          const natural = await createImageBitmap(f)
            .then(b => {
              const width = b.width // read before close(), which zeroes it
              b.close()
              return width
            })
            .catch(() => DEFAULT_WIDTH.image)
          const w = Math.round(Math.min(MAX_WIDTH, Math.max(MIN_WIDTH, Math.min(natural, 480))))
          const url = await upload(f)
          addItem('image', { x: at.x + dx, y: at.y + 80 + dx }, { w, image: { url, alt: '' }, title: f.name.replace(/\.[^.]+$/, '') })
          dx += 40
        } catch {}
      }
    },
    [editable, upload, addItem],
  )

  // Dragging and resizing: one undo step per gesture, picked-up notes come to the front.
  const onMove = useCallback(
    (id: string, x: number, y: number, phase: Phase) => {
      if (!editable) return
      if (phase === 'start') {
        const z = topZ()
        const item = boardRef.current?.items.find(i => i.id === id)
        update(b => ({ ...b, items: b.items.map(i => (i.id === id && (item?.z ?? 0) < z ? { ...i, z: z + 1 } : i)) }), true)
        if ((item?.z ?? 0) >= z) lastKey.current = null
      } else if (phase === 'move') patchItem(id, { x, y }, false)
    },
    [editable, update, patchItem],
  )

  const onResize = useCallback(
    (id: string, w: number, phase: Phase) => {
      if (!editable) return
      if (phase === 'start') {
        past.current = [...past.current.slice(-79), boardRef.current!]
        future.current = []
        bumpHistory(n => n + 1)
      } else if (phase === 'move') patchItem(id, { w }, false)
    },
    [editable, patchItem],
  )

  const onPinMove = useCallback(
    (id: string, spot: { x: number; y: number } | null, phase: Phase) => {
      if (!editable) return
      if (phase === 'start') {
        past.current = [...past.current.slice(-79), boardRef.current!]
        future.current = []
        bumpHistory(n => n + 1)
      } else if (phase === 'move' && spot) patchItem(id, { pin: spot }, false)
    },
    [editable, patchItem],
  )

  const onPin = useCallback(
    (id: string) => {
      const b = boardRef.current
      if (!b) return
      if (editable && threadMode) {
        if (!armed) setArmed(id)
        else if (armed === id) setArmed(null)
        else {
          tie(armed, id)
          setArmed(null)
        }
        return
      }
      const others = threadsOf(b, id).map(l => l.other)
      const self = b.items.find(i => i.id === id)
      if (!others.length) return self && goItem(self)
      // Lead onward: the note we just arrived from goes to the back of the queue.
      const back = current.current === id ? cameFrom.current : null
      const order = back && others.length > 1 && others.includes(back) ? [...others.filter(o => o !== back), back] : others
      const n = cycle.current.get(id) ?? 0
      cycle.current.set(id, n + 1)
      const target = b.items.find(i => i.id === order[n % order.length])
      if (!target) return
      cycle.current.delete(target.id) // arriving fresh: its first click leads onward
      goItem(target, { from: id })
    },
    [editable, threadMode, armed, tie, goItem],
  )

  const onGoto = useCallback(
    (id: string, from: string) => {
      const target = boardRef.current?.items.find(i => i.id === id)
      if (!target) return
      cycle.current.delete(target.id)
      goItem(target, { from })
    },
    [goItem],
  )

  // ─── Admin sign-in ───
  useEffect(() => {
    if (!admin) return
    const t = getToken()
    if (!t) return setAuth('out')
    tokenRef.current = t
    checkSession(t)
      .then(() => setAuth('in'))
      .catch((e: ApiError) => {
        if (e.status === 401 || e.status === 503) {
          setToken(null)
          tokenRef.current = null
          setAuth('out')
        } else setAuth('in') // server unreachable: keep the session, editing waits for it
      })
  }, [admin])

  const signIn = useCallback(
    async (password: string) => {
      const token = await login(password)
      setToken(token)
      tokenRef.current = token
      setAuth('in')
      if (editSeq.current !== savedSeq.current) void flushSave()
    },
    [flushSave],
  )

  const signOut = useCallback(() => {
    setToken(null)
    tokenRef.current = null
    setAuth('out')
    setSelected(null)
  }, [])

  // ─── Keyboard ───
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (isTyping()) return
      const cam = cameraRef.current
      const mod = e.metaKey || e.ctrlKey
      if (editable && mod && e.key.toLowerCase() === 'z') {
        e.preventDefault()
        return e.shiftKey ? redo() : undo()
      }
      if (editable && mod && e.key.toLowerCase() === 'y') return e.preventDefault(), redo()
      if (editable && mod && e.key.toLowerCase() === 'd' && selected) return e.preventDefault(), duplicate(selected)
      if (editable && (e.key === 'Delete' || e.key === 'Backspace') && selected) return e.preventDefault(), removeItem(selected)
      if (e.key === 'Escape') {
        setArmed(null)
        setThreadMode(false)
        setSelected(null)
        return
      }
      if (mod || !cam) return
      const { w, h } = cam.size
      if (e.key === '+' || e.key === '=') cam.zoomAt(1.25, w / 2, h / 2)
      else if (e.key === '-' || e.key === '_') cam.zoomAt(0.8, w / 2, h / 2)
      else if (e.key === '0' || e.key === 'Home') goHome()
      else if (e.key.startsWith('Arrow')) {
        const d = e.shiftKey ? 240 : 80
        const v = cam.view
        const [dx, dy] = { ArrowLeft: [d, 0], ArrowRight: [-d, 0], ArrowUp: [0, d], ArrowDown: [0, -d] }[e.key] ?? [0, 0]
        cam.flyTo({ ...v, x: v.x + dx, y: v.y + dy })
        e.preventDefault()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [editable, selected, undo, redo, duplicate, removeItem, goHome])

  // Pasting an image adds it as a photo.
  useEffect(() => {
    if (!editable) return
    const onPaste = (e: ClipboardEvent) => {
      if (isTyping()) return
      const files = [...(e.clipboardData?.files ?? [])].filter(f => f.type.startsWith('image/'))
      if (files.length) {
        e.preventDefault()
        void onDropFiles(files, viewCenter())
      }
    }
    window.addEventListener('paste', onPaste)
    return () => window.removeEventListener('paste', onPaste)
  }, [editable, onDropFiles])

  // Don't lose unsaved edits to a closed tab.
  useEffect(() => {
    if (!admin) return
    const onLeave = (e: BeforeUnloadEvent) => {
      if (editSeq.current !== savedSeq.current) e.preventDefault()
    }
    window.addEventListener('beforeunload', onLeave)
    return () => window.removeEventListener('beforeunload', onLeave)
  }, [admin])

  useEffect(() => {
    if (!threadMode) setArmed(null)
  }, [threadMode])

  const links = useMemo(() => ({ go: (slug: string) => goSlug(slug), admin: editable }), [goSlug, editable])

  // ─── Render ───
  if (source === 'none' && !board) return <OfflinePage />
  if (!board) return <div className="board board-loading" aria-busy="true" />

  const selectedItem = editable && selected ? board.items.find(i => i.id === selected) ?? null : null

  return (
    <LinkContext.Provider value={links}>
      <Viewport
        board={board}
        admin={editable}
        ready={ready}
        selected={selectedItem?.id ?? null}
        armed={armed}
        threading={threadMode}
        cameraRef={cameraRef}
        onPin={onPin}
        onGoto={onGoto}
        onSelect={editable ? setSelected : undefined}
        onMove={onMove}
        onResize={onResize}
        onPinMove={onPinMove}
        onDropFiles={onDropFiles}
      />
      <div className="vignette" aria-hidden="true" />

      {source === 'cache' && <CacheBanner savedAt={cachedAt} />}
      <ViewControls cameraRef={cameraRef} onHome={() => goHome()} live={conn === 'open'} admin={admin} />

      {admin && auth === 'out' && <LoginCard onSubmit={signIn} />}
      {admin && auth === 'in' && (
        <Toolbar
          editable={editable}
          saveState={source === 'live' ? saveState : 'offline'}
          threadMode={threadMode}
          armed={!!armed}
          canUndo={past.current.length > 0}
          canRedo={future.current.length > 0}
          onAdd={k => addItem(k)}
          onAddImages={files => void onDropFiles(files, viewCenter())}
          onThreadMode={setThreadMode}
          onUndo={undo}
          onRedo={redo}
          onSignOut={signOut}
        />
      )}
      {selectedItem && (
        <Inspector
          key={selectedItem.id}
          item={selectedItem}
          board={board}
          onPatch={(patch, key) => patchItem(selectedItem.id, patch, key ?? true)}
          onRemove={() => removeItem(selectedItem.id)}
          onDuplicate={() => duplicate(selectedItem.id)}
          onSetHome={() => setHome(selectedItem.id)}
          onFront={() => patchItem(selectedItem.id, { z: topZ() + 1 })}
          onBack={() => patchItem(selectedItem.id, { z: Math.min(0, ...board.items.map(i => i.z ?? 0)) - 1 })}
          onUntie={untie}
          onStartThread={() => {
            setThreadMode(true)
            setArmed(selectedItem.id)
          }}
          onFocus={id => {
            const it = board.items.find(i => i.id === id)
            if (it) goItem(it)
          }}
          onUpload={upload}
          onClose={() => setSelected(null)}
          toast={toast}
        />
      )}
      <Toasts toasts={toasts} />
    </LinkContext.Provider>
  )
}

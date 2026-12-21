'use client'

// Shown when the board server can't be reached and this browser has no saved
// copy of the board. The app keeps retrying underneath and swaps the board in
// as soon as the server answers.

export default function OfflinePage() {
  return (
    <main className="offline">
      <title>Temporarily unavailable</title>
      <article className="offline-card note-paper">
        <span className="pin offline-pin" aria-hidden="true" />
        <p className="offline-kicker">Error</p>
        <h1 className="note-title">This page is temporarily unavailable</h1>
        <p>The server isn’t responding right now. This page will keep trying and load on its own once it’s back.</p>
        <button type="button" className="btn btn-ink" onClick={() => location.reload()}>
          Try again
        </button>
      </article>
    </main>
  )
}

'use client'

export default function GlobalError({
  reset,
}: {
  error: Error & { digest?: string }
  reset: () => void
}) {
  // Global error boundaries in Next.js App Router must include html and body tags
  return (
    <html lang="de">
      <body style={{ margin: 0, background: '#fdf9f1' }}>
        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            minHeight: '100vh',
            boxSizing: 'border-box',
            padding: '2rem',
            textAlign: 'center',
            fontFamily: 'system-ui, -apple-system, sans-serif',
          }}
        >
          <h1
            style={{
              fontSize: '2rem',
              marginBottom: '1rem',
              color: '#3a241c',
              fontFamily: 'Georgia, serif',
            }}
          >
            Ein Fehler ist aufgetreten
          </h1>
          <p
            style={{
              marginBottom: '2rem',
              color: '#5a4336',
              maxWidth: '400px',
            }}
          >
            Entschuldigen Sie die Unannehmlichkeiten. Ein unerwarteter Fehler
            ist aufgetreten.
          </p>
          <button
            onClick={() => reset()}
            style={{
              backgroundColor: '#5a2e2a',
              color: '#fdf9f1',
              padding: '0.75rem 1.5rem',
              borderRadius: '2rem',
              border: 'none',
              cursor: 'pointer',
              fontSize: '1rem',
              fontWeight: 'bold',
            }}
          >
            Erneut versuchen
          </button>
        </div>
      </body>
    </html>
  )
}

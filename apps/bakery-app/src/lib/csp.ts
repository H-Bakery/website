/**
 * Content-Security-Policy der Kunden-App als `<meta>` (statischer Export, kein
 * Server für Header; Review #274). Im Gerät liegt das Karten-Geheimnis im
 * `localStorage` - die Regeln begrenzen, wohin ein eingeschleustes Skript
 * Daten schicken könnte (`connect-src` nur die eigene Seite und die API).
 *
 * `script-src 'unsafe-inline'`: der statische Export von Next.js schreibt seine
 * Daten als Inline-Skripte (`self.__next_f`), ohne Nonce oder Hash. Inline-
 * Stile braucht die App selbst (`<style>`). `frame-ancestors` geht per
 * `<meta>` nicht (nur als Header).
 */
export function kundenCsp(apiUrl: string, dev = false): string {
  let api = ''
  try {
    api = new URL(apiUrl).origin
  } catch {
    api = ''
  }
  const connect = ["'self'", api].filter(Boolean)
  const script = ["'self'", "'unsafe-inline'"]
  if (dev) {
    // Entwicklungsserver: Hot Reload über WebSocket, React Refresh mit eval
    connect.push('ws:', 'wss:')
    script.push("'unsafe-eval'")
  }
  return [
    "default-src 'self'",
    `script-src ${script.join(' ')}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self'",
    `connect-src ${connect.join(' ')}`,
    "worker-src 'self'",
    "manifest-src 'self'",
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'none'",
  ].join('; ')
}

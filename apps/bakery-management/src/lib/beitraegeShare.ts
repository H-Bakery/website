/**
 * „Für WhatsApp-Status teilen“ (TASK-101): ein WhatsApp-Status lässt sich nicht
 * automatisch setzen, also übergibt die Verwaltung die fertige Datei und den
 * Text per Web Share API an das Handy. Der Text wird zusätzlich in die
 * Zwischenablage kopiert (viele Apps übernehmen ihn aus dem Teilen nicht).
 * Ohne Share-API (Desktop): Datei herunterladen, Text steht in der Ablage.
 */

export type ShareOutcome =
  /** Das Teilen-Fenster wurde geöffnet und abgeschlossen. */
  | 'geteilt'
  /** Die Person hat das Teilen-Fenster geschlossen. */
  | 'abgebrochen'
  /** Kein Teilen möglich: Datei heruntergeladen, Text kopiert. */
  | 'heruntergeladen'
  /** Nur Text, kopiert. */
  | 'kopiert'
  /** Weder Teilen noch Download noch Kopieren ging. */
  | 'nicht_moeglich'

export interface ShareResult {
  outcome: ShareOutcome
  /** Wurde der Text in die Zwischenablage kopiert? */
  textKopiert: boolean
}

export interface ShareEnvironment {
  navigator?: {
    share?: (data: ShareData) => Promise<void>
    canShare?: (data: ShareData) => boolean
    clipboard?: { writeText: (text: string) => Promise<void> }
  }
  /** Lädt eine Datei herunter (Standard: Anker mit `download`). */
  download?: (file: File) => void
}

function browserDownload(file: File) {
  const url = URL.createObjectURL(file)
  const a = document.createElement('a')
  a.href = url
  a.download = file.name
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
}

/** Text in die Zwischenablage; `false`, wenn das Gerät es nicht erlaubt. */
export async function copyText(
  text: string,
  env: ShareEnvironment = {
    navigator: typeof navigator === 'undefined' ? undefined : navigator,
  }
): Promise<boolean> {
  try {
    await env.navigator?.clipboard?.writeText(text)
    return Boolean(env.navigator?.clipboard)
  } catch {
    return false
  }
}

export async function shareForStatus(
  input: { text: string; file?: File | null },
  env: ShareEnvironment = {
    navigator: typeof navigator === 'undefined' ? undefined : navigator,
    download: browserDownload,
  }
): Promise<ShareResult> {
  const nav = env.navigator
  // Die Ablage startet sofort und ohne Warten: `share()` braucht die
  // „Nutzergeste“ des Klicks und darf nicht hinter einem `await` stehen.
  const copied = copyText(input.text, env)
  const data: ShareData = { text: input.text }
  if (input.file) data.files = [input.file]
  const canShare =
    typeof nav?.share === 'function' &&
    (typeof nav.canShare !== 'function' || nav.canShare(data))
  if (canShare && nav?.share) {
    try {
      await nav.share(data)
      return { outcome: 'geteilt', textKopiert: await copied }
    } catch (error) {
      const textKopiert = await copied
      if (error instanceof Error && error.name === 'AbortError') {
        return { outcome: 'abgebrochen', textKopiert }
      }
      // sonst: unten wie ohne Share-API weiter
    }
  }
  const textKopiert = await copied
  if (input.file) {
    ;(env.download ?? browserDownload)(input.file)
    return { outcome: 'heruntergeladen', textKopiert }
  }
  return { outcome: textKopiert ? 'kopiert' : 'nicht_moeglich', textKopiert }
}

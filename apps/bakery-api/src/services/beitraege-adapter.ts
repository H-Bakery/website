/**
 * Kanal-Adapter der Beiträge (TASK-101). Ein Adapter veröffentlicht den Text
 * eines freigegebenen Beitrags in einem Kanal. In dieser Aufgabe gibt es nur
 * den Adapter „Test“, der eine Zeile in eine Datei schreibt (kein Netz); die
 * echten Kanäle (WhatsApp, Instagram, Facebook) folgen mit TASK-102 und
 * hängen sich an dieselbe Schnittstelle.
 */
import * as fs from 'fs'
import * as path from 'path'

export interface PublishInput {
  beitragId: number
  art: string
  kanal: string
  text: string
  /** Pfade der Mediendateien (nur lesen). */
  medien: { id: number; typ: string; mime: string; pfad: string }[]
  /** Prüfsumme über Art, Medien-IDs und Text dieses Kanals; bindet `fortsetzen` an den Inhalt. */
  inhaltsHash?: string
  /**
   * Zustand aus dem gespeicherten Kanalergebnis des letzten Versuchs (z. B. die
   * Container-ID bei Instagram), damit ein Neuversuch - auch nach einem
   * Neustart - dort weitermacht, statt neu anzulegen. Der Adapter verwendet ihn
   * nur, wenn `fortsetzen.hash === inhaltsHash`.
   */
  fortsetzen?: Record<string, unknown>
  /**
   * Speichert den Zustand SOFORT im Kanalergebnis (vor dem Warten auf Meta) -
   * so geht eine angelegte Container-ID auch bei Absturz oder Zeitlimit nicht verloren.
   */
  merke?: (zustand: Record<string, unknown>) => Promise<void>
  /**
   * Öffentliche URLs der Dateien auf der VM (`Medien-ID → URL`, TASK-111 T5), die
   * der Dienst **vor** dem Adapter hochgeladen hat. Der Adapter lädt nichts selbst hoch.
   */
  medienUrls?: Record<number, string>
  /**
   * Meldet, dass Meta die Datei hat (Instagram: Container `FINISHED`; Facebook-
   * Video: Video-ID zurück). Der Dienst löscht sie dann auf der VM. Wirft nie.
   */
  dateiAbgeholt?: (mediumId: number) => Promise<void>
  /** Wird beim Zeitlimit des Jobs ausgelöst; der Adapter hört dann auf (auch laufende Anfragen). */
  signal?: AbortSignal
  /** Abgeleitetes Bild für den Kanal (sRGB-JPEG, Maße, Größe); wirft `ChannelError`, wenn es nicht geht. */
  bildFuer?: (
    medium: { id: number; pfad: string },
    profil: 'instagram-feed' | 'instagram-story' | 'facebook'
  ) => Promise<{ path: string; mime: string; size: number }>
}

export interface PublishOutput {
  link?: string
}

export interface ChannelAdapter {
  name: string
  /** Eigenes Zeitlimit des Jobs für diesen Auftrag (Standard: das des Dienstes). */
  timeoutMs?(input: PublishInput): number | undefined
  publish(input: PublishInput): Promise<PublishOutput>
}

/** Adapter je Kanal; fehlt ein Kanal, schlägt die Veröffentlichung dort fehl. */
export type AdapterMap = Record<string, ChannelAdapter>

/**
 * Schreibt `{ at, beitrag, kanal, art, text, medien }` als JSON-Zeile in
 * `file`. Ein Beitrag, dessen Text mit `[FEHLER]` beginnt, schlägt fehl - so
 * lässt sich der Fehlerweg ohne Netz prüfen.
 */
export function createTestAdapter(
  file: string,
  now: () => Date = () => new Date()
): ChannelAdapter {
  return {
    name: 'test',
    async publish(input) {
      if (input.text.startsWith('[FEHLER]')) {
        throw new Error('Testfehler')
      }
      fs.mkdirSync(path.dirname(file), { recursive: true })
      const line = JSON.stringify({
        at: now().toISOString(),
        beitrag: input.beitragId,
        kanal: input.kanal,
        art: input.art,
        text: input.text,
        medien: input.medien.map((m) => ({ id: m.id, typ: m.typ })),
      })
      fs.appendFileSync(file, `${line}\n`, { mode: 0o640 })
      return { link: `test://beitrag/${input.beitragId}/${input.kanal}` }
    },
  }
}

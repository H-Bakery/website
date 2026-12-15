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
  /**
   * Zustand aus dem gespeicherten Kanalergebnis des letzten Versuchs (z. B. die
   * Container-ID bei Instagram), damit ein Neuversuch - auch nach einem
   * Neustart - dort weitermacht, statt neu anzulegen.
   */
  fortsetzen?: Record<string, unknown>
}

export interface PublishOutput {
  link?: string
}

export interface ChannelAdapter {
  name: string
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

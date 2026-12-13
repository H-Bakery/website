import {
  SPICKZETTEL,
  SPICKZETTEL_ORDER,
  spickzettelOrderFor,
} from './spickzettel'
import { PAPIER_REGEL, PAPIER_SCHWELLE_MINUTEN } from './papierbetrieb'
import { PILOT_ROLES } from '../../lib/roles'

/**
 * Grobe Längengrenze je Blatt. Gedruckt passt ein Spickzettel mit dieser
 * Länge auf EINE A4-Seite (zwei Spalten, 9,5 pt) - geprüft im Smoke mit einem
 * echten PDF (Seitenzahl 1). Wer mehr Text braucht, kürzt woanders oder prüft
 * den Druck neu.
 */
const MAX_CHARS_PER_SHEET = 3000
const MAX_STEPS_PER_SHEET = 40

const text = (role: keyof typeof SPICKZETTEL) =>
  SPICKZETTEL[role].blocks
    .flatMap((block) => [block.title, ...block.steps])
    .join('\n')

describe('Spickzettel (P6)', () => {
  it('Verkauf: erklärt, dass jede Sammelstelle ihr eigenes Kürzel hat (W4-verify r5)', () => {
    // Nicht nur LA/MO - es gibt auch OB-, TE- … je Sammelstelle.
    expect(text('verkauf')).toMatch(/Jede Sammelstelle hat ihr eigenes Kürzel/)
  })

  it.each(['verkauf', 'fahrer'] as const)(
    '%s findet die Sammelstelle im Reiter unter Vorbestellungen',
    (role) => {
      expect(text(role).replaceAll('**', '')).toContain(
        'Menü › Vorbestellungen › Reiter Sammelstelle Mörsbach'
      )
    }
  )

  it('gibt es für jede Pilot-Rolle, in fester Reihenfolge', () => {
    expect(Object.keys(SPICKZETTEL).sort()).toEqual([...PILOT_ROLES].sort())
    expect([...SPICKZETTEL_ORDER].sort()).toEqual([...PILOT_ROLES].sort())
    for (const role of PILOT_ROLES) expect(SPICKZETTEL[role].role).toBe(role)
  })

  it.each(PILOT_ROLES)(
    '%s passt in die Längengrenze einer A4-Seite',
    (role) => {
      const steps = SPICKZETTEL[role].blocks.flatMap((block) => block.steps)
      expect(steps.length).toBeLessThanOrEqual(MAX_STEPS_PER_SHEET)
      expect(steps.join('').length).toBeLessThanOrEqual(MAX_CHARS_PER_SHEET)
    }
  )

  it.each(PILOT_ROLES)(
    '%s: jedes ** ist geschlossen, kein Abschnitt leer',
    (role) => {
      for (const block of SPICKZETTEL[role].blocks) {
        expect(block.steps.length).toBeGreaterThan(0)
        for (const step of block.steps) {
          expect(step.split('**').length % 2).toBe(1)
        }
      }
    }
  )

  it('Verkauf: Station, Erfassen, Code, Abholliste, nicht abgeholt, Storno, Abmelden, Verbindung', () => {
    const t = text('verkauf')
    for (const needle of [
      'Die App öffnet **Heute**',
      'PIN',
      'Neue Vorbestellung',
      'Sorte',
      'Menge',
      'Bezahlt',
      'Vorbestellung speichern',
      'Code',
      'Abholliste',
      'Bezahlt und übergeben',
      'Nicht abgeholt',
      'Stornieren',
      'Abmelden',
      'Keine Verbindung',
    ]) {
      expect(t).toContain(needle)
    }
  })

  it('Backstube: Heute/Morgen, Abhaken, Nachträge, Vorbereitung, Drucken, nicht freigegeben', () => {
    const t = text('backstube')
    for (const needle of [
      'Die App öffnet das **Backstube-Tablet**',
      'Heute',
      'Morgen',
      'Kästchen',
      'Nachträge seit der Freigabe',
      'Gesehen',
      'Reiter **Vorbereitung**:',
      'Drucken',
      'Noch nicht freigegeben',
      'Notfallblatt',
      'Zettel',
      'Backen',
      'Backliste',
      'gebacken',
      'Abwiegeliste & Rezepte mitdrucken',
    ]) {
      expect(t).toContain(needle)
    }
  })

  it('Backstube: beschreibt das Tablet, wie es ist (Befund 2026-11-17)', () => {
    const t = text('backstube')
    // „Planung & Druck“ steht oben rechts im Kopf, nicht unten.
    expect(t).toContain('Oben rechts **Planung & Druck**')
    expect(t).toContain('**Planung**')
    expect(t).not.toMatch(/Unten \*\*Planung/)
    // Der Teigtag-Zettel hat meist zwei Blätter, samstags drei
    // (docs/domains/backzettel.md, „Blätter und Dichte“).
    expect(t).toContain('meist zwei Blätter, samstags drei')
    expect(t).not.toContain('auf einer Seite')
    // Der Reiter heißt „Vorbereitung“.
    expect(t).toContain('Reiter **Vorbereitung**:')
    expect(t).not.toContain('Vorbereitung heute')
    // Weg zur Freigabe: der Knopf im Entwurfs-Banner.
    expect(t).toContain('**Prüfen und freigeben**')
  })

  it('Rezepte: Backstube liest, Backstubenleitung und Inhaber legen an und ändern', () => {
    expect(text('backstube')).toContain('Rezepte')
    expect(text('backstube')).toContain('Backstubenleitung')
    const leitung = text('backstubenleiter')
    for (const needle of [
      'Kurzanleitung **Backstube**',
      'Neues Rezept',
      'Zutat hinzufügen',
      'Gruppe hinzufügen',
      'Rezept anlegen',
      'Bearbeiten',
      'Speichern',
      'Aktuellen Stand laden',
      'wartet auf Freigabe',
      'offen',
      'nie 0',
      'nicht löschen',
      'Abmelden',
    ]) {
      expect(leitung).toContain(needle)
    }
    const inhaber = text('inhaber')
    expect(inhaber).toContain('Rezepte')
    expect(inhaber).toContain('Backstubenleitung')
  })

  it('Fahrer: Abholliste der Sammelstelle, übergeben + bezahlt, nicht abgeholt, nur im WLAN', () => {
    const t = `${SPICKZETTEL.fahrer.intro}\n${text('fahrer')}`
    for (const needle of [
      'Abholliste',
      'Kindergarten Mörsbach',
      'Bezahlt und übergeben',
      'Nicht abgeholt',
      'WLAN',
      'Drucken',
    ]) {
      expect(t).toContain(needle)
    }
  })

  it('Inhaber: Benutzer/PIN/Station, Backzettel, Grundmengen, Produkte, Finanzen, Papierbetrieb', () => {
    const t = text('inhaber')
    for (const needle of [
      'Menü › **Benutzer & Stationen** › **Neuer Benutzer**',
      'PIN setzen',
      'Gerät als Station einrichten',
      'Jetzt freigeben',
      'Wieder öffnen',
      'Grundmengen',
      'Wartet auf Freigabe',
      '**Beleg fotografieren** auf **Heute**',
      'Tagesziel-Ampel',
      'Menü › **Kasse**: Reiter **Tage**, **Übersicht**, **Umsatz** und **Produkte**',
      'Menü › **Rest & Abgleich**: Reiter **Abgleich** und **Rest-Auswertung**',
      'Menü › **Finanzen**',
      'Reiter: Übersicht, Buchungen, Konten, **Belege**',
      'Monat, Jahr, Kennzahlen, Tagesziel',
      'Passwort-Anmeldung',
      '10 Minuten',
    ]) {
      expect(t).toContain(needle)
    }
  })

  it('Reiter: die eigene Rolle zuerst, ohne Rolle die feste Reihenfolge', () => {
    expect(spickzettelOrderFor('fahrer')).toEqual([
      'fahrer',
      'verkauf',
      'backstube',
      'backstubenleiter',
      'inhaber',
    ])
    expect(spickzettelOrderFor('backstubenleiter')[0]).toBe('backstubenleiter')
    expect(spickzettelOrderFor(null)).toEqual([...SPICKZETTEL_ORDER])
  })
})

describe('Papierbetrieb-Regel (P6)', () => {
  const all = PAPIER_REGEL.flatMap((block) => [
    block.title,
    ...block.steps,
  ]).join('\n')

  it('nennt Schwelle, wer entscheidet und das Nachtragen mit Code', () => {
    expect(PAPIER_SCHWELLE_MINUTEN).toBe(10)
    expect(all).toContain('10 Minuten')
    expect(all).toContain('Wer entscheidet')
    expect(all).toContain('Laden bzw. in der Backstube')
    expect(all).toContain('Neue Vorbestellung')
    expect(all).toContain('Code')
    expect(all).toContain('in App übertragen')
    expect(all).toContain('letzten freigegebenen Ausdruck')
  })

  it('bleibt in der Längengrenze', () => {
    const steps = PAPIER_REGEL.flatMap((block) => block.steps)
    expect(steps.join('').length).toBeLessThanOrEqual(MAX_CHARS_PER_SHEET)
  })
})

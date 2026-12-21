/**
 * Karten im Abgleich (TASK-111 §4.5): abholen (VM → Box), Register und Kartenstände
 * hochschicken (Box → VM). Alles, was die VM liefert, wird geprüft; Zeilen, die
 * die Box schickt, werden **vor** dem Senden mit dem Vertrag geprüft - eine
 * kaputte Zeile fällt weg und blockiert nie die Anfrage.
 */
import { Op } from 'sequelize'

import { audit } from '../../auth/audit'
import {
  ExternKunde,
  KundenBuchung,
  KundenGutschein,
  KundenStempelregel,
} from '../../models'
import type { LaufKontext } from './kontext'
import { gesendetLaden, gesendetSetzen, speichereZustand } from './zustand'

/* eslint-disable @typescript-eslint/no-var-requires */
const core = require('../extern-sync.core')
const kartenCore = require('../kundenkarte.core')
/* eslint-enable @typescript-eslint/no-var-requires */

const MAX_ANFRAGEN_JE_SCHRITT = 25
const CHUNK = 200

interface KartenNeu {
  kartennummer: string
  geheimnisHash: string
  qrSchluessel: string
  erstelltAm: string
}

const KONFLIKTE_MAX = 1000
const KONFLIKT_VERFALL_MS = 7 * 24 * 3600 * 1000

/** Nummern im Konflikt (Bestellungen und Stände dieser Karten ruhen). */
export function konfliktNummern(state: LaufKontext['state']): Set<string> {
  return new Set(state.kartenKonflikte.map((k) => k.nummer))
}

/**
 * Gibt `true` zurück (und meldet es), wenn so viele Konflikte aufgelaufen sind,
 * dass nicht mehr jede Nummer einzeln gemerkt wird: dann ruhen Bestellungen und
 * Stände ganz (fail closed - nie eine Karte mit einer anderen verknüpfen).
 */
export function konfliktUeberlauf(ctx: LaufKontext): boolean {
  const bis = ctx.state.kartenKonflikteUeberlauf
  if (!bis || Date.parse(bis) <= ctx.jetzt.getTime()) return false
  ctx.alarm(
    'karten_konflikt_ueberlauf',
    'Sehr viele Karten des öffentlichen Servers haben eine Nummer, die es hier schon gibt - der Abgleich von Bestellungen und Kartenständen ruht, bis das geklärt ist.',
    24 * 3600 * 1000
  )
  return true
}

/** Einträge, die die VM seit 7 Tagen nicht mehr angeboten hat, fallen weg. */
function konflikteAufraeumen(ctx: LaufKontext): void {
  const grenze = ctx.jetzt.getTime() - KONFLIKT_VERFALL_MS
  ctx.state.kartenKonflikte = ctx.state.kartenKonflikte.filter(
    (k) => Date.parse(k.gesehen) > grenze
  )
  const bis = ctx.state.kartenKonflikteUeberlauf
  if (bis && Date.parse(bis) <= ctx.jetzt.getTime())
    ctx.state.kartenKonflikteUeberlauf = null
}
const KARTE_ALTER_MAX_MS = 30 * 24 * 3600 * 1000

/** Zeitstempel der VM für `created_at`: höchstens 30 Tage zurück, nie in der Zukunft. */
function begrenzteZeit(iso: string, jetzt: Date): Date {
  const t = Date.parse(iso)
  const now = jetzt.getTime()
  if (!Number.isFinite(t)) return jetzt
  return new Date(Math.min(now, Math.max(now - KARTE_ALTER_MAX_MS, t)))
}

/**
 * Karten der VM abholen, in `kunden_karten` anlegen, quittieren. Die Deckel
 * (500 je Lauf, 2000 je Tag) entscheiden **allein** die eigenen Zähler der Box -
 * was die VM über „wartend“ sagt, ändert nichts. Der Lauf-Zähler steht im
 * Kontext, weil `bestellungenAbholen` diesen Schritt noch einmal aufruft.
 */
export async function kartenAbholen(ctx: LaufKontext): Promise<void> {
  const { state } = ctx
  if (state.kartenHeute.tag !== ctx.heute)
    state.kartenHeute = { tag: ctx.heute, anzahl: 0 }
  if (ctx.kartenImLauf === 0) konflikteAufraeumen(ctx)
  for (let seite = 0; seite < MAX_ANFRAGEN_JE_SCHRITT; seite += 1) {
    const tagVoll = state.kartenHeute.anzahl >= core.BOX_MAX_NEUE_KARTEN_TAG
    const frei = Math.min(
      core.BOX_MAX_NEUE_KARTEN_LAUF - ctx.kartenImLauf,
      core.BOX_MAX_NEUE_KARTEN_TAG - state.kartenHeute.anzahl,
      core.MAX_KARTEN_ABHOLEN
    )
    if (frei <= 0) {
      // Tagesdeckel erreicht: immer melden. Laufdeckel: nur, wenn die letzte
      // Seite voll war (sonst war einfach nichts mehr da).
      if (tagVoll || ctx.kartenSeiteVoll) {
        ctx.alarm(
          'deckel_karten',
          'Ungewöhnlich viele neue Karten vom öffentlichen Server: es wird nichts mehr abgeholt.',
          24 * 3600 * 1000
        )
      }
      return
    }
    const antwort = await ctx.anfrage('GET', '/karten/neu', {
      query: { limit: String(frei) },
    })
    const geprueft = core.pruefeKartenNeu(antwort.body, {
      jetzt: ctx.jetzt.getTime(),
      limit: frei,
    }) as
      | { ok: true; value: { karten: KartenNeu[]; verworfen: number } }
      | { ok: false }
    if (!geprueft.ok) {
      ctx.alarm(
        'karten_antwort',
        'Die neuen Karten des öffentlichen Servers waren nicht lesbar und wurden verworfen.'
      )
      return
    }
    const { karten, verworfen } = geprueft.value
    if (verworfen > 0) {
      ctx.alarm(
        'karten_verworfen',
        `${verworfen} ungültige Karten des öffentlichen Servers wurden verworfen.`
      )
    }
    ctx.kartenSeiteVoll = karten.length + verworfen >= frei
    if (karten.length === 0) return
    const quittiert: string[] = []
    let neueKonflikte = 0
    for (const k of karten) {
      const vorhanden = await ExternKunde.findOne({
        where: { kartenNummer: k.kartennummer },
      })
      if (vorhanden) {
        if (vorhanden.geheimnisHash !== k.geheimnisHash) {
          // Gleiche Nummer mit **anderem** Hash: weder übernehmen noch quittieren.
          // Bestellungen und Stände dieser Nummer ruhen, bis ein Mensch es klärt.
          const eintrag = state.kartenKonflikte.find(
            (x) => x.nummer === k.kartennummer
          )
          if (eintrag) {
            eintrag.gesehen = ctx.jetzt.toISOString()
          } else if (state.kartenKonflikte.length < KONFLIKTE_MAX) {
            state.kartenKonflikte.push({
              nummer: k.kartennummer,
              seit: ctx.jetzt.toISOString(),
              gesehen: ctx.jetzt.toISOString(),
            })
            neueKonflikte += 1
          } else {
            // Kein Platz zum Merken: lieber alles ruhen lassen als verknüpfen
            state.kartenKonflikteUeberlauf = new Date(
              ctx.jetzt.getTime() + KONFLIKT_VERFALL_MS
            ).toISOString()
            neueKonflikte += 1
          }
          continue
        }
        // Wieder gleich (geklärt): der Konflikt ist weg
        state.kartenKonflikte = state.kartenKonflikte.filter(
          (n) => n.nummer !== k.kartennummer
        )
      } else {
        // Eine neue Nummer kann nicht im Konflikt sein
        state.kartenKonflikte = state.kartenKonflikte.filter(
          (n) => n.nummer !== k.kartennummer
        )
        await ExternKunde.create({
          kartenNummer: k.kartennummer,
          geheimnisHash: k.geheimnisHash,
          qrSchluessel: k.qrSchluessel,
          status: 'aktiv',
          createdAt: begrenzteZeit(k.erstelltAm, ctx.jetzt),
        })
        ctx.kartenImLauf += 1
        state.kartenHeute.anzahl += 1
      }
      quittiert.push(k.kartennummer)
    }
    // Den Tageszähler gleich festhalten: bricht der Lauf ab, zählt er weiter
    await speichereZustand(state)
    if (neueKonflikte > 0) {
      await audit(
        null,
        'extern_sync_konflikt',
        'kundenkarte',
        null,
        { anzahl: neueKonflikte },
        { userId: null }
      )
    }
    if (state.kartenKonflikte.length > 0 || state.kartenKonflikteUeberlauf) {
      ctx.alarm(
        'karten_konflikt',
        'Eine Karte vom öffentlichen Server hat eine Nummer, die es hier schon gibt - sie wurde nicht übernommen. Ihre Bestellungen und Stände ruhen, bis das geklärt ist.',
        24 * 3600 * 1000
      )
    }
    if (quittiert.length > 0) {
      const body = { kartennummern: quittiert }
      if (!core.pruefeNachricht('kartenQuittungAnfrage', body).ok) return
      const q = await ctx.anfrage('POST', '/karten/neu/quittung', { body })
      core.pruefeNachricht('quittungAntwort', q.body)
      ctx.zaehler['karten_abgeholt'] =
        (ctx.zaehler['karten_abgeholt'] ?? 0) + quittiert.length
    }
    if (quittiert.length === 0) {
      // Eine ganze Seite nur aus Konflikten: ohne Quittung kämen genau diese
      // wieder, neue Karten dahinter bleiben liegen - anhalten und melden.
      ctx.alarm(
        'karten_konflikt_blockiert',
        'Neue Karten des öffentlichen Servers warten hinter Karten mit Nummernkonflikt - die Abholung ist angehalten, bis das geklärt ist.',
        24 * 3600 * 1000
      )
      return
    }
    if (!ctx.kartenSeiteVoll) return
  }
}

// -------------------------------------------------------------- Register

/**
 * `PUT /karten/register`: alle Karten der Box an die (neue/leere) VM. Höchstens
 * einmal je Stunde je Instanz: meldet eine VM immer wieder „Vollabgleich nötig“,
 * schickt die Box nicht jedes Mal alle QR-Schlüssel (§4.5). → `true`, wenn das
 * Register vollständig angenommen wurde.
 */
export async function registerSenden(ctx: LaufKontext): Promise<boolean> {
  const { state } = ctx
  const letztes =
    state.registerAt?.instanz === ctx.instanz
      ? Date.parse(state.registerAt.at)
      : 0
  if (ctx.jetzt.getTime() - letztes < core.REGISTER_MIN_ABSTAND_MIN * 60000) {
    ctx.alarm(
      'register_gedrosselt',
      'Der öffentliche Server verlangt wiederholt einen Vollabgleich der Karten (höchstens einmal je Stunde).'
    )
    return false
  }
  const alle = await ExternKunde.findAll({ order: [['id', 'ASC']] })
  const zeilen: Array<Record<string, unknown>> = []
  let kaputt = 0
  for (const k of alle) {
    const r = core.pruefeRegisterZeile({
      kartennummer: k.kartenNummer,
      geheimnisHash: k.geheimnisHash,
      qrSchluessel: k.qrSchluessel ?? '',
      status: k.status,
    })
    if (r.ok) zeilen.push(r.value)
    else kaputt += 1
  }
  if (kaputt > 0) {
    ctx.alarm(
      'register_zeilen',
      `${kaputt} Karten konnten nicht an den öffentlichen Server geschickt werden.`
    )
  }
  // Ein leeres Register ist nichts, was die Stunde verbrauchen müsste
  if (zeilen.length > 0) {
    state.registerAt = { instanz: ctx.instanz, at: ctx.jetzt.toISOString() }
  }
  let abweichend = 0
  let fehlerZeilen = 0
  for (let i = 0; i < zeilen.length; i += CHUNK) {
    const teil = zeilen.slice(i, i + CHUNK)
    const antwort = await ctx.anfrage('PUT', '/karten/register', {
      body: { karten: teil },
    })
    const r = core.pruefeNachricht('registerAntwort', antwort.body) as
      | {
          ok: true
          value: { ergebnisse: Array<{ ergebnis: string }> }
        }
      | { ok: false }
    if (!r.ok) {
      ctx.alarm(
        'register_antwort',
        'Die Antwort des öffentlichen Servers auf das Kartenregister war nicht lesbar.'
      )
      ctx.unvollstaendig = true
      return false
    }
    for (const e of r.value.ergebnisse) {
      if (e.ergebnis === 'abweichend') abweichend += 1
      if (e.ergebnis === 'ungueltig') fehlerZeilen += 1
    }
  }
  if (abweichend > 0) {
    await audit(
      null,
      'extern_sync_konflikt',
      'kundenkarte',
      null,
      { anzahl: abweichend, art: 'register' },
      { userId: null }
    )
    ctx.alarm(
      'register_konflikt',
      'Der öffentliche Server hat Karten, die von denen der Box abweichen.',
      24 * 3600 * 1000
    )
  }
  if (fehlerZeilen > 0) {
    ctx.alarm(
      'register_zeilen',
      `${fehlerZeilen} Karten hat der öffentliche Server abgelehnt.`
    )
  }
  state.registerNoetig = false
  ctx.zaehler['register'] = zeilen.length
  return true
}

// ------------------------------------------------------ Kartenstände

interface KartenZeileSenden {
  kartennummer: string
  status: string
  zustand: unknown
  version: string
}

/** Zustand aller genannten Karten (eine Abfrage für die Buchungen, nicht je Karte). */
async function zeilenBauen(
  ctx: LaufKontext,
  karten: ExternKunde[]
): Promise<KartenZeileSenden[]> {
  if (karten.length === 0) return []
  const [regeln, gutscheine] = await Promise.all([
    KundenStempelregel.findAll({
      where: { aktiv: true },
      order: [['id', 'ASC']],
    }),
    KundenGutschein.findAll({
      where: { aktiv: true, gueltigBis: { [Op.gte]: ctx.heute } },
    }),
  ])
  const zeilen: KartenZeileSenden[] = []
  let kaputt = 0
  for (let i = 0; i < karten.length; i += 200) {
    const teil = karten.slice(i, i + 200)
    const buchungen = await KundenBuchung.findAll({
      where: { kundeId: { [Op.in]: teil.map((k) => k.id) } },
      order: [['id', 'DESC']],
    })
    const je = new Map<number, KundenBuchung[]>()
    for (const b of buchungen) {
      const liste = je.get(b.kundeId) ?? []
      liste.push(b)
      je.set(b.kundeId, liste)
    }
    for (const k of teil) {
      const zustand = kartenCore.zustandAusBuchungen(
        regeln,
        gutscheine,
        je.get(k.id) ?? []
      )
      const roh = { kartennummer: k.kartenNummer, status: k.status, zustand }
      const zeile = { ...roh, version: core.zeilenVersion(roh) }
      const r = core.pruefeKartenZeile(zeile)
      if (r.ok) zeilen.push(r.value)
      else kaputt += 1
    }
  }
  if (kaputt > 0) {
    ctx.alarm(
      'karten_zeilen',
      `${kaputt} Kartenstände konnten nicht an den öffentlichen Server geschickt werden.`
    )
  }
  return zeilen
}

/**
 * Schickt geänderte Kartenstände (`PUT /karten`). Kandidaten: Karten mit Buchung,
 * Storno oder Statusänderung seit dem letzten gelungenen Lauf (minus 5 min) und
 * Karten, die der VM-Instanz noch nie geschickt wurden; `alle` nimmt jede Karte.
 * `vmVersionen` (nächtlicher Vollabgleich): verglichen wird mit dem, was die VM
 * meldet, statt mit dem Gemerkten.
 */
export async function kartenSenden(
  ctx: LaufKontext,
  opt: { alle?: boolean; vmVersionen?: Map<string, string> } = {}
): Promise<void> {
  const { state } = ctx
  const gemerkt = await gesendetLaden(ctx.instanz, 'karte')
  const ab = state.letzterLaufAb
    ? new Date(Date.parse(state.letzterLaufAb) - 5 * 60000)
    : null
  if (konfliktUeberlauf(ctx)) return
  const ruhend = konfliktNummern(state)
  const karten = (await ExternKunde.findAll({ order: [['id', 'ASC']] })).filter(
    (k) => !ruhend.has(k.kartenNummer)
  )
  let kandidaten: ExternKunde[]
  if (opt.alle || opt.vmVersionen || !ab) {
    kandidaten = karten
  } else {
    const mitBuchung = new Set(
      (
        await KundenBuchung.findAll({
          attributes: ['kundeId'],
          where: {
            [Op.or]: [
              { createdAt: { [Op.gte]: ab } },
              { storniertAt: { [Op.gte]: ab } },
            ],
          },
          group: ['kundeId'],
        })
      ).map((b) => b.kundeId)
    )
    kandidaten = karten.filter(
      (k) =>
        mitBuchung.has(k.id) ||
        (k.updatedAt as Date) >= ab ||
        !gemerkt.has(k.kartenNummer)
    )
  }
  const zeilen = await zeilenBauen(ctx, kandidaten)
  const vergleich = opt.vmVersionen ?? gemerkt
  const zuSenden = zeilen.filter(
    (z) => vergleich.get(z.kartennummer) !== z.version
  )
  let unbekannt = 0
  let ungueltig = 0
  for (let i = 0; i < zuSenden.length; i += CHUNK) {
    const teil = zuSenden.slice(i, i + CHUNK)
    const antwort = await ctx.anfrage('PUT', '/karten', {
      body: { karten: teil },
    })
    const r = core.pruefeNachricht('kartenAntwort', antwort.body) as
      | {
          ok: true
          value: { ergebnisse: Array<{ index: number; ergebnis: string }> }
        }
      | { ok: false }
    if (!r.ok) {
      ctx.alarm(
        'karten_antwort',
        'Die Antwort des öffentlichen Servers auf die Kartenstände war nicht lesbar.'
      )
      ctx.unvollstaendig = true
      return
    }
    const gut: Array<{ schluessel: string; version: string }> = []
    for (const e of r.value.ergebnisse) {
      const z = teil[e.index]
      if (!z) continue
      if (e.ergebnis === 'ok')
        gut.push({ schluessel: z.kartennummer, version: z.version })
      else if (e.ergebnis === 'unbekannt') unbekannt += 1
      else ungueltig += 1
    }
    await gesendetSetzen(ctx.instanz, 'karte', gut, ctx.jetzt)
    ctx.zaehler['karten_gesendet'] =
      (ctx.zaehler['karten_gesendet'] ?? 0) + gut.length
  }
  if (unbekannt > 0) state.registerNoetig = true
  if (ungueltig > 0) {
    ctx.alarm(
      'karten_abgelehnt',
      `${ungueltig} Kartenstände hat der öffentliche Server abgelehnt.`
    )
  }
}

/** `GET /stand?art=…` seitenweise → `Map<Schlüssel, version>` (nächtlicher Vollabgleich). */
export async function standListe(
  ctx: LaufKontext,
  art: 'karten' | 'bestellungen'
): Promise<Map<string, string> | null> {
  const out = new Map<string, string>()
  let nach: string | null = null
  const schema =
    art === 'karten' ? 'standKartenAntwort' : 'standBestellungenAntwort'
  for (let seite = 0; seite < 100; seite += 1) {
    const query: Record<string, string> = { art, limit: String(core.MAX_LISTE) }
    if (nach) query['nach'] = nach
    const antwort = await ctx.anfrage('GET', '/stand', { query })
    const r = core.pruefeNachricht(schema, antwort.body) as
      | {
          ok: true
          value: {
            eintraege: Array<{
              kartennummer?: string
              uid?: string
              version: string
            }>
            weiter: string | null
          }
        }
      | { ok: false }
    if (!r.ok) {
      ctx.alarm(
        'stand_antwort',
        'Die Standliste des öffentlichen Servers war nicht lesbar.'
      )
      ctx.unvollstaendig = true
      return null
    }
    for (const e of r.value.eintraege) {
      const schluessel = art === 'karten' ? e.kartennummer : e.uid
      if (schluessel) out.set(schluessel, e.version)
    }
    if (!r.value.weiter) return out
    nach = r.value.weiter
  }
  return out
}

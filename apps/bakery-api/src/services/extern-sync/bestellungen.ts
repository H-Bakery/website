/**
 * Bestellungen im Abgleich (TASK-111 §4.6): abholen (VM → Eingang der Box, nie
 * direkt in Vorbestellungen oder Backzettel) und den Status hochschicken
 * (Box → VM, mit `kartennummer` + `bestellId`). Schlüssel über die
 * Systemgrenze ist immer `(instanz, uid)`, nie eine fortlaufende ID der VM.
 */
import { col, fn, Op, where as sqlWhere } from 'sequelize'

import { audit } from '../../auth/audit'
import { ExternKunde, InboxEntry, Preorder } from '../../models'
import { SOURCE_APP } from '../../models/InboxEntry'
import { appOrderDto } from '../eingang.service'
import { kartenAbholen, konfliktNummern, konfliktUeberlauf } from './karten'
import type { LaufKontext } from './kontext'
import { gesendetLaden, gesendetLoeschen, gesendetSetzen } from './zustand'

/* eslint-disable @typescript-eslint/no-var-requires */
const core = require('../extern-sync.core')
/* eslint-enable @typescript-eslint/no-var-requires */

const MAX_SEITEN = 10
const CHUNK = 200

interface BestellungNeu {
  uid: string
  kartennummer: string
  bestellId: string
  reference: string
  eingabe: Record<string, unknown> | null
  eingegangenAm: string
}

/**
 * `vm_bestellung` beginnt genau mit `<instanz>:` - ohne LIKE, denn `_` in der
 * base64url-Instanz wäre dort ein Platzhalter.
 */
function instanzPraefix(instanz: string) {
  const praefix = `${instanz}:`
  return sqlWhere(
    fn('substr', col('vm_bestellung'), 1, praefix.length),
    praefix
  )
}

async function offeneAppEintraege(): Promise<number> {
  return InboxEntry.count({
    where: { source: SOURCE_APP, status: 'neu', anonymizedAt: null },
  })
}

/** Neue Bestellungen holen, **neu prüfen**, in den Eingang legen, quittieren. */
export async function bestellungenAbholen(ctx: LaufKontext): Promise<void> {
  if (konfliktUeberlauf(ctx)) return
  let offen = await offeneAppEintraege()
  let kartenNachgeladen = false
  for (let seite = 0; seite < MAX_SEITEN; seite += 1) {
    // Sicherheitsdeckel: mehr als 100 offene App-Einträge bringt nur eine
    // kaputte oder fremde VM zustande (§4.6).
    if (offen >= core.BOX_MAX_OFFENE_APP_EINTRAEGE) {
      ctx.alarm(
        'deckel_bestellungen',
        'Ungewöhnlich viele offene Bestellungen aus der App: es wird nichts mehr abgeholt.'
      )
      return
    }
    const antwort = await ctx.anfrage('GET', '/bestellungen/neu', {
      query: { limit: String(core.MAX_BESTELLUNGEN_ABHOLEN) },
    })
    const geprueft = core.pruefeBestellungenNeu(antwort.body, {
      limit: core.MAX_BESTELLUNGEN_ABHOLEN,
    }) as
      | {
          ok: true
          value: { bestellungen: BestellungNeu[]; verworfen: number }
        }
      | { ok: false }
    if (!geprueft.ok) {
      ctx.alarm(
        'bestellungen_antwort',
        'Die neuen Bestellungen des öffentlichen Servers waren nicht lesbar und wurden verworfen.'
      )
      return
    }
    if (geprueft.value.verworfen > 0) {
      ctx.alarm(
        'bestellungen_verworfen',
        `${geprueft.value.verworfen} Bestellungen des öffentlichen Servers hatten keine lesbare Kennung.`
      )
    }
    const zeilen = geprueft.value.bestellungen
    if (zeilen.length === 0) return
    const quittungen: Array<{
      uid: string
      kartennummer: string
      bestellId: string
      ergebnis: 'eingang' | 'ungueltig'
      reference: string | null
    }> = []
    let steckt = 0
    const ruhend = konfliktNummern(ctx.state)
    for (const zeile of zeilen) {
      if (offen >= core.BOX_MAX_OFFENE_APP_EINTRAEGE) break
      if (ruhend.has(zeile.kartennummer)) {
        // Karte im Konflikt: nichts übernehmen, nicht quittieren
        steckt += 1
        continue
      }
      let r = await ctx.deps.eingang.ingestVonVm({
        instanz: ctx.instanz,
        zeile,
        products: ctx.deps.products(),
      })
      if (r.ergebnis === 'karte_unbekannt' && !kartenNachgeladen) {
        // Die Karte ist vielleicht erst seit Kurzem da: Schritt „Karten“ noch einmal
        kartenNachgeladen = true
        await kartenAbholen(ctx)
        r = await ctx.deps.eingang.ingestVonVm({
          instanz: ctx.instanz,
          zeile,
          products: ctx.deps.products(),
        })
      }
      if (r.ergebnis === 'karte_unbekannt') {
        steckt += 1
        continue
      }
      if (r.ergebnis === 'ungueltig') {
        quittungen.push({
          uid: zeile.uid,
          kartennummer: zeile.kartennummer,
          bestellId: zeile.bestellId,
          ergebnis: 'ungueltig',
          reference: null,
        })
        ctx.zaehler['bestellungen_ungueltig'] =
          (ctx.zaehler['bestellungen_ungueltig'] ?? 0) + 1
        continue
      }
      if (r.created) {
        offen += 1
        ctx.zaehler['bestellungen_neu'] =
          (ctx.zaehler['bestellungen_neu'] ?? 0) + 1
      }
      quittungen.push({
        uid: zeile.uid,
        kartennummer: zeile.kartennummer,
        bestellId: zeile.bestellId,
        ergebnis: 'eingang',
        reference: r.reference,
      })
    }
    const ungueltig = quittungen.filter(
      (q) => q.ergebnis === 'ungueltig'
    ).length
    if (ungueltig > 0) {
      const tag = ctx.state.ungueltigHeute
      if (tag.tag !== ctx.heute) {
        ctx.state.ungueltigHeute = { tag: ctx.heute, anzahl: 0 }
      }
      ctx.state.ungueltigHeute.anzahl += ungueltig
      await audit(
        null,
        'extern_sync_ungueltig',
        'eingang',
        null,
        { anzahl: ungueltig },
        { userId: null }
      )
    }
    if (
      ctx.state.ungueltigHeute.tag === ctx.heute &&
      ctx.state.ungueltigHeute.anzahl > 3
    ) {
      ctx.alarm(
        'bestellungen_ungueltig',
        'Mehr als 3 ungültige Bestellungen heute vom öffentlichen Server.',
        24 * 3600 * 1000
      )
    }
    if (steckt > 0) {
      ctx.alarm(
        'bestellung_karte_unbekannt',
        `${steckt} Bestellungen warten, weil die Karte hier unbekannt ist.`
      )
    }
    if (quittungen.length === 0) return
    const body = { quittungen }
    if (!core.pruefeNachricht('bestellungenQuittungAnfrage', body).ok) return
    const q = await ctx.anfrage('POST', '/bestellungen/quittung', { body })
    core.pruefeNachricht('quittungAntwort', q.body)
    // Nur wenn alle quittiert wurden und eine volle Seite kam, gibt es vielleicht mehr
    if (
      quittungen.length < zeilen.length ||
      zeilen.length < core.MAX_BESTELLUNGEN_ABHOLEN
    )
      return
  }
}

// ----------------------------------------------------------------- Status

interface StatusZeile {
  instanz: string
  uid: string
  kartennummer: string
  bestellId: string
  version?: string
  [feld: string]: unknown
}

/** `<instanz>:<uid>` → `uid` (die Instanz ist 22 Zeichen base64url, ohne `:`). */
function uidAus(vmBestellung: string | null, instanz: string): string | null {
  if (!vmBestellung || !vmBestellung.startsWith(`${instanz}:`)) return null
  const uid = vmBestellung.slice(instanz.length + 1)
  return /^[A-Za-z0-9_-]{22}$/.test(uid) ? uid : null
}

/** `app:<Karten-ID>:<bestellId>` → `{ kundeId, bestellId }`. */
function messageIdAus(
  messageId: string
): { kundeId: number; bestellId: string } | null {
  const m = /^app:(\d{1,9}):([A-Za-z0-9_-]{8,64})$/.exec(messageId)
  return m ? { kundeId: Number(m[1]), bestellId: m[2] } : null
}

async function kartennummern(ids: number[]): Promise<Map<number, string>> {
  if (ids.length === 0) return new Map()
  const karten = await ExternKunde.findAll({
    where: { id: { [Op.in]: [...new Set(ids)] } },
  })
  return new Map(karten.map((k) => [k.id, k.kartenNummer]))
}

/** Die Statuszeilen aller Bestellungen **dieser** Instanz (nie einer alten). */
async function statusZeilen(
  ctx: LaufKontext
): Promise<Array<{ zeile: StatusZeile; uid: string }>> {
  const entries = await InboxEntry.findAll({
    where: {
      [Op.and]: [
        { source: SOURCE_APP, anonymizedAt: null },
        instanzPraefix(ctx.instanz),
      ],
    },
    order: [['id', 'ASC']],
  })
  const preorderIds = entries
    .map((e) => e.preorderId)
    .filter((v): v is number => typeof v === 'number')
  const preorders = preorderIds.length
    ? await Preorder.findAll({ where: { id: { [Op.in]: preorderIds } } })
    : []
  const preorderOf = new Map(preorders.map((p) => [p.id, p]))
  const nummern = await kartennummern(
    entries
      .map((e) => e.externKundeId)
      .filter((v): v is number => typeof v === 'number')
  )
  const ruhend = konfliktNummern(ctx.state)
  const out: Array<{ zeile: StatusZeile; uid: string }> = []
  let kaputt = 0
  for (const e of entries) {
    const uid = uidAus(e.vmBestellung ?? null, ctx.instanz)
    const msg = messageIdAus(e.messageId)
    const nummer = e.externKundeId ? nummern.get(e.externKundeId) : undefined
    if (!uid || !msg || !nummer) {
      kaputt += 1
      continue
    }
    // Karte im Konflikt: kein Stand, bis ein Mensch es geklärt hat
    if (ruhend.has(nummer)) continue
    const dto = appOrderDto(
      e,
      e.preorderId ? preorderOf.get(e.preorderId) : null
    )
    const roh = {
      instanz: ctx.instanz,
      uid,
      kartennummer: nummer,
      bestellId: msg.bestellId,
      status: dto.status,
      rueckfrage: dto.rueckfrage,
      bestaetigt: dto.bestaetigt,
      reference: dto.reference,
    }
    const zeile = { ...roh, version: core.zeilenVersion(roh) }
    // Rückfrage mit Link oder Steuerzeichen u. Ä.: nicht senden, melden
    const r = core.pruefeStatusZeile(zeile)
    if (r.ok) out.push({ zeile: r.value, uid })
    else kaputt += 1
  }
  if (kaputt > 0) {
    ctx.alarm(
      'status_zeilen',
      `${kaputt} Bestellstände konnten nicht an den öffentlichen Server geschickt werden (z. B. eine Rückfrage mit Link).`
    )
  }
  return out
}

/** Anonymisierte Einträge, die die VM noch kennt: Löschzeilen. */
async function loeschZeilen(ctx: LaufKontext): Promise<StatusZeile[]> {
  const gemerkt = await gesendetLaden(ctx.instanz, 'bestellung')
  if (gemerkt.size === 0) return []
  const anonymisiert = await InboxEntry.findAll({
    where: {
      [Op.and]: [
        { source: SOURCE_APP, anonymizedAt: { [Op.ne]: null } },
        instanzPraefix(ctx.instanz),
      ],
    },
  })
  const nummern = await kartennummern(
    anonymisiert
      .map((e) => messageIdAus(e.messageId)?.kundeId)
      .filter((v): v is number => typeof v === 'number')
  )
  const zeilen: StatusZeile[] = []
  const verwaist: string[] = []
  for (const e of anonymisiert) {
    const uid = uidAus(e.vmBestellung ?? null, ctx.instanz)
    if (!uid || !gemerkt.has(uid)) continue
    const msg = messageIdAus(e.messageId)
    const nummer = msg ? nummern.get(msg.kundeId) : undefined
    if (!msg || !nummer) {
      verwaist.push(uid)
      continue
    }
    const zeile = {
      instanz: ctx.instanz,
      uid,
      kartennummer: nummer,
      bestellId: msg.bestellId,
      geloescht: true,
    }
    if (core.pruefeStatusZeile(zeile).ok) zeilen.push(zeile)
    else verwaist.push(uid)
  }
  await gesendetLoeschen(ctx.instanz, 'bestellung', verwaist)
  return zeilen
}

/**
 * Status der App-Bestellungen hochschicken (`PUT /bestellungen/status`):
 * geänderte Zeilen (Version ≠ Gemerktes) und Löschzeilen für anonymisierte
 * Einträge. `vmVersionen` (nächtlicher Vollabgleich) vergleicht mit dem, was die
 * VM meldet.
 */
export async function statusSenden(
  ctx: LaufKontext,
  opt: { vmVersionen?: Map<string, string> } = {}
): Promise<void> {
  if (konfliktUeberlauf(ctx)) return
  const gemerkt = await gesendetLaden(ctx.instanz, 'bestellung')
  const vergleich = opt.vmVersionen ?? gemerkt
  const alle = await statusZeilen(ctx)
  const zuSenden: Array<{
    zeile: StatusZeile
    uid: string
    loeschen: boolean
  }> = alle
    .filter(({ zeile, uid }) => vergleich.get(uid) !== zeile.version)
    .map((x) => ({ ...x, loeschen: false }))
  for (const zeile of await loeschZeilen(ctx)) {
    zuSenden.push({ zeile, uid: zeile.uid, loeschen: true })
  }
  let abweichend = 0
  let ungueltig = 0
  for (let i = 0; i < zuSenden.length; i += CHUNK) {
    const teil = zuSenden.slice(i, i + CHUNK)
    const antwort = await ctx.anfrage('PUT', '/bestellungen/status', {
      body: { bestellungen: teil.map((t) => t.zeile) },
    })
    const r = core.pruefeNachricht('statusAntwort', antwort.body) as
      | {
          ok: true
          value: { ergebnisse: Array<{ index: number; ergebnis: string }> }
        }
      | { ok: false }
    if (!r.ok) {
      ctx.alarm(
        'status_antwort',
        'Die Antwort des öffentlichen Servers auf die Bestellstände war nicht lesbar.'
      )
      ctx.unvollstaendig = true
      return
    }
    const gut: Array<{ schluessel: string; version: string }> = []
    const weg: string[] = []
    for (const e of r.value.ergebnisse) {
      const z = teil[e.index]
      if (!z) continue
      if (z.loeschen) {
        // Gelöscht, unbekannt oder abweichend: die Zeile ist erledigt
        weg.push(z.uid)
        continue
      }
      if (e.ergebnis === 'ungueltig') {
        ungueltig += 1
        continue
      }
      // `abweichend`/`unbekannt`: die VM kennt die Bestellung nicht (mehr) - nicht
      // jede Minute wiederholen
      if (e.ergebnis === 'abweichend') abweichend += 1
      gut.push({ schluessel: z.uid, version: z.zeile.version as string })
    }
    await gesendetSetzen(ctx.instanz, 'bestellung', gut, ctx.jetzt)
    await gesendetLoeschen(ctx.instanz, 'bestellung', weg)
    ctx.zaehler['status_gesendet'] =
      (ctx.zaehler['status_gesendet'] ?? 0) + gut.length
  }
  if (abweichend > 0) {
    await audit(
      null,
      'extern_sync_abweichend',
      'eingang',
      null,
      { anzahl: abweichend },
      { userId: null }
    )
    ctx.alarm(
      'status_abweichend',
      'Der öffentliche Server kennt einige Bestellungen unter anderen Angaben - ihr Stand wurde nicht übernommen.'
    )
  }
  if (ungueltig > 0) {
    ctx.alarm(
      'status_abgelehnt',
      `${ungueltig} Bestellstände hat der öffentliche Server abgelehnt.`
    )
  }
}

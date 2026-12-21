/**
 * Snapshots Box → VM (TASK-111 §4.4): `sortiment`, `zeiten`, `kundenkarte`.
 * Geschickt wird nur bei anderer Version; jede Datenzeile wird vorher mit dem
 * Vertrag geprüft (kaputte Einträge fallen weg und lösen einen Alarm aus, sie
 * blockieren den Snapshot nie).
 */
import { Op } from 'sequelize'

import { KundenGutschein, KundenStempelregel } from '../../models'
import type { LaufKontext } from './kontext'

/* eslint-disable @typescript-eslint/no-var-requires */
const core = require('../extern-sync.core')
const publicCore = require('../extern-public.core')
/* eslint-enable @typescript-eslint/no-var-requires */

type Pruef<T> = { ok: true; value: T } | { ok: false }

function pruefeListe<T>(
  eintraege: unknown[],
  pruefer: (e: unknown) => Pruef<T>
): { gueltig: T[]; verworfen: number } {
  const gueltig: T[] = []
  let verworfen = 0
  for (const e of eintraege) {
    const r = pruefer(e)
    if (r.ok) gueltig.push(r.value)
    else verworfen += 1
  }
  return { gueltig, verworfen }
}

async function sortiment(ctx: LaufKontext): Promise<unknown | null> {
  const produkte = publicCore.publicAssortment(ctx.deps.products()) as unknown[]
  // Ein leerer oder unlesbarer Katalog darf das Sortiment der VM nie leeren.
  if (produkte.length === 0) {
    ctx.alarm(
      'sortiment_leer',
      'Das Sortiment ist gerade nicht lesbar und wurde nicht an den öffentlichen Server geschickt.'
    )
    return null
  }
  const { gueltig, verworfen } = pruefeListe(produkte, core.pruefeProdukt)
  const gesehen = new Set<string>()
  const eindeutig = (gueltig as Array<{ id: string }>).filter((p) => {
    if (gesehen.has(p.id)) return false
    gesehen.add(p.id)
    return true
  })
  const kappe = eindeutig.slice(0, core.MAX_PRODUKTE)
  const weg = verworfen + (gueltig.length - kappe.length)
  if (weg > 0) {
    ctx.alarm(
      'sortiment_zeilen',
      `${weg} Artikel konnten nicht an den öffentlichen Server geschickt werden.`
    )
  }
  if (kappe.length === 0) return null
  return { produkte: kappe }
}

const SNAPSHOT_ERNEUERN_MS = 24 * 3600 * 1000

async function zeiten(ctx: LaufKontext): Promise<unknown> {
  return ctx.deps.eingang.zeitenFuerVm(ctx.heute)
}

async function kundenkarte(ctx: LaufKontext): Promise<unknown> {
  const [regeln, gutscheine] = await Promise.all([
    KundenStempelregel.findAll({
      where: { aktiv: true },
      order: [['id', 'ASC']],
    }),
    KundenGutschein.findAll({
      where: { aktiv: true, gueltigBis: { [Op.gte]: ctx.heute } },
      order: [
        ['gueltigBis', 'ASC'],
        ['id', 'ASC'],
      ],
    }),
  ])
  const r = pruefeListe(
    regeln.map((x) => ({
      id: x.id,
      name: x.name,
      beschreibung: x.beschreibung ?? null,
      stempelZiel: x.stempelZiel,
      tageslimit: x.tageslimit,
      praemie: x.praemie,
    })),
    core.pruefeStempelregel
  )
  const g = pruefeListe(
    gutscheine.map((x) => ({
      id: x.id,
      titel: x.titel,
      wert: x.wert,
      bedingung: x.bedingung ?? null,
      gueltigVon: x.gueltigVon ?? null,
      gueltigBis: x.gueltigBis,
    })),
    core.pruefeGutschein
  )
  const weg = r.verworfen + g.verworfen
  if (weg > 0) {
    ctx.alarm(
      'kundenkarte_zeilen',
      `${weg} Stempelregeln oder Gutscheine konnten nicht an den öffentlichen Server geschickt werden.`
    )
  }
  return { regeln: r.gueltig, gutscheine: g.gueltig }
}

const BAUER: Record<string, (ctx: LaufKontext) => Promise<unknown | null>> = {
  sortiment,
  zeiten,
  kundenkarte,
}

/**
 * Schickt jeden Snapshot, dessen Version von der der VM abweicht. Fehlt der
 * Katalog (leer/unlesbar), bleibt der der VM stehen.
 */
export async function snapshotsSenden(ctx: LaufKontext): Promise<void> {
  for (const art of core.SNAPSHOT_ARTEN as string[]) {
    const daten = await BAUER[art](ctx)
    if (daten === null) continue
    const rohVersion = core.version(daten)
    // Genau das prüft die VM beim Empfang: Schema + Version der geprüften Daten.
    const geprueft = core.pruefeSnapshot(art, {
      version: rohVersion,
      daten,
    }) as
      | { ok: true; value: { version: string; daten: unknown } }
      | { ok: false }
    if (!geprueft.ok) {
      ctx.alarm(
        `snapshot_${art}`,
        'Ein Snapshot für den öffentlichen Server ist ungültig und wurde nicht geschickt.'
      )
      continue
    }
    const version = geprueft.value.version
    // Unverändert genügt nicht ganz: mindestens alle 24 h noch einmal schicken,
    // damit die VM („älter als 7 Tage“) nie veraltet, solange die Box lebt.
    const zuletzt = ctx.state.snapshots[art]
    const alt =
      !zuletzt ||
      zuletzt.version !== version ||
      ctx.jetzt.getTime() - Date.parse(zuletzt.gesendetAm) >=
        SNAPSHOT_ERNEUERN_MS
    if (ctx.hallo.versionen[art] === version && !alt) continue
    const antwort = await ctx.anfrage('PUT', `/snapshot/${art}`, {
      body: { version, daten: geprueft.value.daten },
    })
    const quittung = core.pruefeNachricht('snapshotAntwort', antwort.body)
    if (!quittung.ok || quittung.value.version !== version) {
      ctx.alarm(
        `snapshot_${art}`,
        'Der öffentliche Server hat einen Snapshot nicht angenommen.'
      )
      continue
    }
    ctx.state.snapshots[art] = {
      version,
      gesendetAm: ctx.jetzt.toISOString(),
    }
    ctx.zaehler[`snapshot_${art}`] = 1
  }
}

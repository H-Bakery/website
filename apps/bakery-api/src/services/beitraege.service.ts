/**
 * Beiträge (TASK-101): Entwürfe für Social-Media-Kanäle - vom Marketing-Agenten
 * oder einer Person -, die ein **Mensch** freigibt. Danach holt ein Job die
 * fälligen Beiträge und reicht sie an die Kanal-Adapter weiter (hier nur der
 * Adapter „Test“, `beitraege-adapter.ts`).
 *
 * Wer was darf (die Rollen stehen in den Einstellungen, `canApprove`):
 *   Entwurf lesen, Foto/Video hochladen   verkauf, backstube, inhaber
 *   Ausverkauf melden                      verkauf, inhaber
 *   freigeben, Text/Zeit ändern, verwerfen inhaber + die eingestellten Rollen
 *   Einstellungen ändern                   inhaber
 * Der Agent (Token, `beitraege.routes.ts`) legt Entwürfe an und liest, was er
 * braucht - **freigeben, ändern oder verwerfen kann er nichts**.
 *
 * Der Tageskontext des Agenten enthält nur Sortiment, Backzettel des Tages
 * (Produktnamen), Öffnungszeiten, Aktionen und offene Anlässe - nie Kunden-,
 * Personal- oder Geldzahlen. Das Audit hält Art, Status und Kanäle fest, nie
 * Beitragstexte.
 */
import * as fs from 'fs'
import * as path from 'path'
import { randomUUID } from 'crypto'

import type { Request } from 'express'
import { Op, Transaction } from 'sequelize'

import { audit } from '../auth/audit'
import {
  AppSetting,
  Beitrag,
  BeitragAnlass,
  BeitragMedium,
  getSequelize,
  User,
} from '../models'
import { AdapterMap, createTestAdapter } from './beitraege-adapter'
import type { Failure, Result } from './preorders.service'

/* eslint-disable @typescript-eslint/no-var-requires */
const core = require('./beitraege.core')
const waCore = require('./whatsapp-antworten.core')
const openingTable = require('./opening-hours.core')
/* eslint-enable @typescript-eslint/no-var-requires */

type Settings = ReturnType<typeof core.defaultSettings>

export interface BeitraegeDeps {
  /** Bestellbares Sortiment (id, Name, Kategorie, auch genannt). */
  products: () => Array<{
    id: string
    name: string
    category: string
    aliases: string[]
  }>
  now?: () => Date
}

export interface BeitraegeOptions {
  /** Verzeichnis der Mediendateien (Standard `MEDIEN_DIR`, sonst `./data/medien`). */
  medienDir?: string
  /** Kanal-Adapter (Standard: „Test“ für jeden Kanal). */
  adapters?: AdapterMap
  /** Datei des Test-Adapters (Standard neben dem Medienverzeichnis). */
  testLog?: string
  now?: () => Date
}

export interface DaySources {
  /** Produktnamen des Backzettels `date`, oder `null`, wenn es keinen gibt. */
  backzettel?: (date: string) => Promise<string[] | null>
  /** Öffnungszeiten an `date`; `geschlossen` bei Ruhetag/Feiertag. */
  oeffnungszeiten?: (
    date: string
  ) => Promise<{ geschlossen: boolean; opens?: string; closes?: string }>
}

function fail<T>(
  status: number,
  error: string,
  message: string,
  extra?: Record<string, unknown>
): Result<T> {
  return { ok: false, status, error, message, extra } as Failure
}

function ok<T>(data: T, status = 200): Result<T> {
  return { ok: true, status, data }
}

function parseJson<T>(value: string | null | undefined, fallback: T): T {
  if (!value) return fallback
  try {
    return JSON.parse(value) as T
  } catch {
    return fallback
  }
}

const MAX_OFFENE_ENTWUERFE = 50

export interface MediumDto {
  id: number
  typ: 'bild' | 'video'
  mime: string
  breite: number | null
  hoehe: number | null
  dauerSek: number | null
  art: string | null
  notiz: string | null
  url: string
}

export interface BeitragDto {
  id: number
  art: string
  artLabel: string
  status: string
  statusLabel: string
  titel: string | null
  texte: Record<string, string>
  kanaele: string[]
  medien: MediumDto[]
  geplantFuer: string | null
  quelle: 'agent' | 'person'
  anlassId: number | null
  freigegebenVon: string | null
  freigegebenAm: string | null
  freigabeAutomatisch: boolean
  ergebnisse: Record<
    string,
    {
      ok: boolean
      link?: string
      fehler?: string
      at?: string
      uebersprungen?: boolean
    }
  > | null
  veroeffentlichtAm: string | null
  fehler: string | null
  verworfenAm: string | null
  createdAt: string
}

export class BeitraegeService {
  private readonly now: () => Date
  private readonly medienDir: string
  private readonly adapters: AdapterMap
  private sources: DaySources = {}

  constructor(
    private readonly deps: BeitraegeDeps,
    options: BeitraegeOptions = {}
  ) {
    this.now = options.now ?? deps.now ?? (() => new Date())
    this.medienDir = path.resolve(
      options.medienDir ||
        process.env['MEDIEN_DIR'] ||
        path.join(process.cwd(), 'data', 'medien')
    )
    const testLog =
      options.testLog ||
      process.env['BEITRAEGE_TEST_LOG'] ||
      path.join(path.dirname(this.medienDir), 'beitraege-test.log')
    const test = createTestAdapter(testLog, this.now)
    this.adapters =
      options.adapters ??
      Object.fromEntries(core.KANAELE.map((k: string) => [k, test]))
  }

  /** `app.ts` hängt die Quellen für den Tageskontext ein (Backzettel, Kalender). */
  useSources(sources: DaySources): void {
    this.sources = sources
  }

  // ------------------------------------------------------------- Einstellungen

  async loadSettings(transaction?: Transaction): Promise<Settings> {
    const row = await AppSetting.findByPk(core.SETTINGS_KEY, { transaction })
    if (!row) return core.defaultSettings()
    const checked = core.normalizeSettings(parseJson(row.value, null))
    return checked.ok ? checked.settings : core.defaultSettings()
  }

  async settings(
    role: string
  ): Promise<Result<Settings & { darfFreigeben: boolean; arten: unknown[] }>> {
    const settings = await this.loadSettings()
    return ok({
      ...settings,
      darfFreigeben: core.canApprove(role, settings),
      arten: core.ARTEN.map((id: string) => ({
        id,
        label: core.ART_LABELS[id],
      })),
    })
  }

  async saveSettings(body: unknown, req: Request): Promise<Result<Settings>> {
    const current = await this.loadSettings()
    // Teil-Updates sind erlaubt: was fehlt, bleibt wie es ist.
    const merged = {
      ...current,
      ...(body && typeof body === 'object' ? body : {}),
    }
    const checked = core.normalizeSettings(merged)
    if (!checked.ok) {
      return fail(422, 'invalid_settings', checked.message)
    }
    const settings: Settings = checked.settings
    await getSequelize().transaction(async (transaction) => {
      await AppSetting.upsert(
        {
          key: core.SETTINGS_KEY,
          value: JSON.stringify(settings),
          updatedBy: req.user?.id ?? null,
        },
        { transaction }
      )
      await audit(
        req,
        'beitraege.einstellungen',
        'beitrag_einstellungen',
        null,
        {
          kanaele: settings.kanaele,
          freigabeRollen: settings.freigabeRollen,
          freigabeNoetig: settings.freigabeNoetig,
          aktionen: settings.aktionen.length,
        },
        { transaction }
      )
    })
    return ok(settings)
  }

  // ------------------------------------------------------------------ Lesen

  private async dtos(rows: Beitrag[]): Promise<BeitragDto[]> {
    const mediaIds = new Set<number>()
    const userIds = new Set<number>()
    for (const row of rows) {
      for (const id of parseJson<number[]>(row.medien, [])) mediaIds.add(id)
      if (row.freigegebenVon) userIds.add(row.freigegebenVon)
    }
    const media = mediaIds.size
      ? await BeitragMedium.findAll({ where: { id: [...mediaIds] } })
      : []
    const users = userIds.size
      ? await User.findAll({ where: { id: [...userIds] } })
      : []
    const mediaById = new Map(media.map((m) => [m.id, m]))
    const nameById = new Map(users.map((u) => [u.id, u.displayName]))
    return rows.map((row) => ({
      id: row.id,
      art: row.art,
      artLabel: core.ART_LABELS[row.art] ?? row.art,
      status: row.status,
      statusLabel: core.STATUS_LABELS[row.status] ?? row.status,
      titel: row.titel,
      texte: parseJson<Record<string, string>>(row.texte, {}),
      kanaele: parseJson<string[]>(row.kanaele, []),
      medien: parseJson<number[]>(row.medien, [])
        .map((id) => mediaById.get(id))
        .filter((m): m is BeitragMedium => Boolean(m))
        .map((m) => this.mediumDto(m)),
      geplantFuer: row.geplantFuer ? row.geplantFuer.toISOString() : null,
      quelle: row.quelle as 'agent' | 'person',
      anlassId: row.anlassId,
      freigegebenVon: row.freigegebenVon
        ? nameById.get(row.freigegebenVon) ?? null
        : null,
      freigegebenAm: row.freigegebenAm ? row.freigegebenAm.toISOString() : null,
      freigabeAutomatisch: row.freigabeAutomatisch,
      ergebnisse: parseJson(row.ergebnisse, null),
      veroeffentlichtAm: row.veroeffentlichtAm
        ? row.veroeffentlichtAm.toISOString()
        : null,
      fehler: row.fehler,
      verworfenAm: row.verworfenAm ? row.verworfenAm.toISOString() : null,
      createdAt: row.createdAt.toISOString(),
    }))
  }

  private mediumDto(m: BeitragMedium): MediumDto {
    return {
      id: m.id,
      typ: m.typ,
      mime: m.mime,
      breite: m.breite,
      hoehe: m.hoehe,
      dauerSek: m.dauerSek,
      art: m.art,
      notiz: m.notiz,
      url: `/api/beitraege/medien/${m.id}`,
    }
  }

  /** `ansicht`: `heute` | `geplant` | `erledigt`. */
  async list(ansicht: unknown): Promise<Result<BeitragDto[]>> {
    const view = ansicht === undefined ? 'heute' : ansicht
    if (view !== 'heute' && view !== 'geplant' && view !== 'erledigt') {
      return fail(
        400,
        'invalid_view',
        'Die Ansicht muss „heute“, „geplant“ oder „erledigt“ sein.'
      )
    }
    const now = this.now()
    const today = waCore.berlinParts(now).date as string
    const dayStart = core.berlinInstant(today, '00:00') as Date
    const dayEnd = new Date(dayStart.getTime() + 24 * 3600 * 1000)
    const open = ['entwurf', 'freigegeben', 'geplant']
    let where: Record<string | symbol, unknown>
    if (view === 'heute') {
      where = {
        [Op.or]: [
          { status: ['entwurf', 'fehler'] },
          {
            status: ['freigegeben', 'geplant'],
            [Op.or]: [
              { geplantFuer: null },
              { geplantFuer: { [Op.lt]: dayEnd } },
            ],
          },
        ],
      }
    } else if (view === 'geplant') {
      where = { status: open.slice(1), geplantFuer: { [Op.gte]: dayEnd } }
    } else {
      where = {
        status: ['veroeffentlicht', 'verworfen'],
        updatedAt: {
          [Op.gte]: new Date(now.getTime() - 14 * 24 * 3600 * 1000),
        },
      }
    }
    const rows = await Beitrag.findAll({
      where,
      order:
        view === 'erledigt'
          ? [['updatedAt', 'DESC']]
          : [
              ['geplantFuer', 'ASC'],
              ['id', 'ASC'],
            ],
      limit: 100,
    })
    return ok(await this.dtos(rows))
  }

  async get(id: unknown): Promise<Result<BeitragDto>> {
    const row = await this.find(id)
    if (!row) return fail(404, 'not_found', 'Der Beitrag wurde nicht gefunden.')
    return ok((await this.dtos([row]))[0])
  }

  private async find(id: unknown, transaction?: Transaction) {
    const n = Number(id)
    if (!Number.isInteger(n) || n <= 0) return null
    return Beitrag.findByPk(n, { transaction })
  }

  // ------------------------------------------------------------- Entwürfe

  /**
   * Der Agent legt einen Entwurf an. Der Status ist `entwurf`; nur wenn der
   * Inhaber für die Art „Freigabe nötig“ ausgeschaltet hat, gilt er sofort
   * als freigegeben (`freigabeAutomatisch`, kein Mensch eingetragen).
   */
  async createDraft(body: unknown): Promise<Result<BeitragDto>> {
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      return fail(400, 'invalid_body', 'Der Entwurf ist ungültig.')
    }
    const input = body as Record<string, unknown>
    const settings = await this.loadSettings()
    if (
      typeof input['art'] !== 'string' ||
      !core.ARTEN.includes(input['art'])
    ) {
      return fail(422, 'invalid_art', 'Die Art des Beitrags ist unbekannt.')
    }
    const art = input['art'] as string
    const enabled = core.KANAELE.filter((k: string) => settings.kanaele[k])
    const kanaeleChecked = core.normalizeKanaele(input['kanaele'] ?? enabled)
    if (!kanaeleChecked.ok) {
      return fail(422, 'invalid_kanaele', kanaeleChecked.message)
    }
    const kanaele: string[] = kanaeleChecked.value
    const off = kanaele.filter((k) => !settings.kanaele[k])
    if (off.length > 0) {
      return fail(
        422,
        'kanal_aus',
        `Der Kanal ${core.KANAL_LABELS[off[0]]} ist ausgeschaltet.`
      )
    }
    const texte = core.normalizeTexte(input['texte'], kanaele)
    if (!texte.ok) return fail(422, 'invalid_texte', texte.message)
    const medienIds = core.normalizeMedienIds(input['medien'])
    if (!medienIds.ok) return fail(422, 'invalid_medien', medienIds.message)
    const titel = core.normalizeTitel(input['titel'])
    if (!titel.ok) return fail(422, 'invalid_titel', titel.message)
    const now = this.now()
    let geplant: Date | null
    if (input['geplantFuer'] === undefined || input['geplantFuer'] === null) {
      geplant = core.defaultPlanTime(
        settings,
        art,
        waCore.berlinParts(now).date
      )
    } else {
      const plan = core.checkPlanTime(input['geplantFuer'], now)
      if (!plan.ok) return fail(422, 'invalid_time', plan.message)
      geplant = plan.value
    }
    if (medienIds.value.length > 0) {
      const found = await BeitragMedium.count({
        where: { id: medienIds.value },
      })
      if (found !== medienIds.value.length) {
        return fail(422, 'unknown_medium', 'Ein Medium gibt es nicht.')
      }
    }
    let anlassId: number | null = null
    if (input['anlassId'] !== undefined && input['anlassId'] !== null) {
      const n = Number(input['anlassId'])
      const anlass = Number.isInteger(n)
        ? await BeitragAnlass.findByPk(n)
        : null
      if (!anlass || anlass.status !== 'offen') {
        return fail(
          422,
          'invalid_anlass',
          'Der Anlass gibt es nicht oder er ist schon erledigt.'
        )
      }
      anlassId = anlass.id
    }
    const offene = await Beitrag.count({
      where: { status: 'entwurf', quelle: 'agent' },
    })
    if (offene >= MAX_OFFENE_ENTWUERFE) {
      return fail(
        429,
        'too_many_drafts',
        'Es warten schon zu viele Entwürfe auf die Freigabe.'
      )
    }
    const automatisch = settings.freigabeNoetig[art] === false
    const created = await getSequelize().transaction(async (transaction) => {
      const row = await Beitrag.create(
        {
          art,
          status: automatisch ? 'freigegeben' : 'entwurf',
          titel: titel.value,
          texte: JSON.stringify(texte.value),
          kanaele: JSON.stringify(kanaele),
          medien: JSON.stringify(medienIds.value),
          geplantFuer: geplant,
          quelle: 'agent',
          anlassId,
          freigabeAutomatisch: automatisch,
          freigegebenAm: automatisch ? now : null,
        },
        { transaction }
      )
      if (anlassId) {
        await BeitragAnlass.update(
          { status: 'erledigt', beitragId: row.id },
          { where: { id: anlassId, status: 'offen' }, transaction }
        )
      }
      await audit(
        null,
        'beitrag.entwurf',
        'beitrag',
        row.id,
        { art, kanaele, quelle: 'agent', automatisch },
        { transaction, userId: null }
      )
      return row
    })
    return ok((await this.dtos([created]))[0], 201)
  }

  /** Die Entwürfe des Agenten der letzten 14 Tage, nur Status und Text. */
  async agentDrafts(): Promise<
    Result<
      Array<{
        id: number
        art: string
        status: string
        kanaele: string[]
        texte: Record<string, string>
        geplantFuer: string | null
      }>
    >
  > {
    const rows = await Beitrag.findAll({
      where: {
        quelle: 'agent',
        createdAt: {
          [Op.gte]: new Date(this.now().getTime() - 14 * 24 * 3600 * 1000),
        },
      },
      order: [['id', 'DESC']],
      limit: 100,
    })
    return ok(
      rows.map((row) => ({
        id: row.id,
        art: row.art,
        status: row.status,
        kanaele: parseJson<string[]>(row.kanaele, []),
        texte: parseJson<Record<string, string>>(row.texte, {}),
        geplantFuer: row.geplantFuer ? row.geplantFuer.toISOString() : null,
      }))
    )
  }

  // ------------------------------------------------------------- Ändern

  private async requireApprover(req: Request): Promise<Failure | null> {
    const settings = await this.loadSettings()
    if (core.canApprove(req.user?.role, settings)) return null
    return fail(
      403,
      'forbidden_freigabe',
      'Diese Rolle darf Beiträge nicht freigeben oder ändern.'
    ) as Failure
  }

  /**
   * Text, Kanäle, Medien, Titel oder Zeit ändern (Entwurf, Freigegeben,
   * Fehler). Ein freigegebener oder fehlgeschlagener Beitrag, dessen Inhalt
   * sich ändert, fällt auf „Entwurf“ zurück und muss neu freigegeben werden;
   * nur die Zeit zu ändern lässt den Status stehen.
   */
  async update(
    id: unknown,
    body: unknown,
    req: Request
  ): Promise<Result<BeitragDto>> {
    const denied = await this.requireApprover(req)
    if (denied) return denied
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      return fail(400, 'invalid_body', 'Die Änderung ist ungültig.')
    }
    const input = body as Record<string, unknown>
    const settings = await this.loadSettings()
    const now = this.now()
    const outcome = await getSequelize().transaction(async (transaction) => {
      const row = await this.find(id, transaction)
      if (!row)
        return fail<BeitragDto>(
          404,
          'not_found',
          'Der Beitrag wurde nicht gefunden.'
        )
      if (!['entwurf', 'freigegeben', 'fehler'].includes(row.status)) {
        return fail<BeitragDto>(
          409,
          'not_editable',
          'Dieser Beitrag lässt sich nicht mehr ändern.'
        )
      }
      let contentChanged = false
      const changes: string[] = []
      const patch: Partial<Record<string, unknown>> = {}
      let kanaele = parseJson<string[]>(row.kanaele, [])
      let texte = parseJson<Record<string, string>>(row.texte, {})
      if (input['kanaele'] !== undefined) {
        const checked = core.normalizeKanaele(input['kanaele'])
        if (!checked.ok)
          return fail<BeitragDto>(422, 'invalid_kanaele', checked.message)
        kanaele = checked.value
        contentChanged = true
        changes.push('kanaele')
      }
      if (input['texte'] !== undefined || input['kanaele'] !== undefined) {
        const merged =
          input['texte'] !== undefined && typeof input['texte'] === 'object'
            ? { ...texte, ...(input['texte'] as Record<string, string>) }
            : texte
        const checked = core.normalizeTexte(merged, kanaele)
        if (!checked.ok)
          return fail<BeitragDto>(422, 'invalid_texte', checked.message)
        if (JSON.stringify(checked.value) !== JSON.stringify(texte)) {
          contentChanged = true
          changes.push('texte')
        }
        texte = checked.value
      }
      const off = kanaele.filter((k) => !settings.kanaele[k])
      if (off.length > 0 && input['kanaele'] !== undefined) {
        return fail<BeitragDto>(
          422,
          'kanal_aus',
          `Der Kanal ${core.KANAL_LABELS[off[0]]} ist ausgeschaltet.`
        )
      }
      patch['kanaele'] = JSON.stringify(kanaele)
      patch['texte'] = JSON.stringify(texte)
      if (input['titel'] !== undefined) {
        const checked = core.normalizeTitel(input['titel'])
        if (!checked.ok)
          return fail<BeitragDto>(422, 'invalid_titel', checked.message)
        patch['titel'] = checked.value
        changes.push('titel')
      }
      if (input['medien'] !== undefined) {
        const checked = core.normalizeMedienIds(input['medien'])
        if (!checked.ok)
          return fail<BeitragDto>(422, 'invalid_medien', checked.message)
        const found = checked.value.length
          ? await BeitragMedium.count({
              where: { id: checked.value },
              transaction,
            })
          : 0
        if (found !== checked.value.length) {
          return fail<BeitragDto>(
            422,
            'unknown_medium',
            'Ein Medium gibt es nicht.'
          )
        }
        if (JSON.stringify(checked.value) !== row.medien) {
          contentChanged = true
          changes.push('medien')
        }
        patch['medien'] = JSON.stringify(checked.value)
      }
      if (input['geplantFuer'] !== undefined) {
        const checked = core.checkPlanTime(input['geplantFuer'], now)
        if (!checked.ok)
          return fail<BeitragDto>(422, 'invalid_time', checked.message)
        patch['geplantFuer'] = checked.value
        changes.push('geplantFuer')
      }
      if (contentChanged && row.status !== 'entwurf') {
        patch['status'] = 'entwurf'
        patch['freigegebenVon'] = null
        patch['freigegebenAm'] = null
        patch['freigabeAutomatisch'] = false
        patch['fehler'] = null
        // Was schon in einem Kanal steht, bleibt - außer der Text dort änderte sich.
        const old = parseJson<Record<string, string>>(row.texte, {})
        const results = parseJson<Record<string, unknown>>(row.ergebnisse, {})
        for (const kanal of Object.keys(results)) {
          if (old[kanal] !== texte[kanal]) delete results[kanal]
        }
        patch['ergebnisse'] = JSON.stringify(results)
      }
      await row.update(patch, { transaction })
      await audit(
        req,
        'beitrag.aendern',
        'beitrag',
        row.id,
        { felder: changes, status: row.status },
        { transaction }
      )
      return ok((await this.dtos([row]))[0])
    })
    return outcome
  }

  /** `freigeben` | `zurueckziehen` | `verwerfen` | `erneut`. */
  async act(
    id: unknown,
    action: 'freigeben' | 'zurueckziehen' | 'verwerfen' | 'erneut',
    req: Request
  ): Promise<Result<BeitragDto>> {
    const denied = await this.requireApprover(req)
    if (denied) return denied
    const now = this.now()
    return getSequelize().transaction(async (transaction) => {
      const row = await this.find(id, transaction)
      if (!row)
        return fail<BeitragDto>(
          404,
          'not_found',
          'Der Beitrag wurde nicht gefunden.'
        )
      const next = core.transition(row.status, action) as string | null
      if (!next) {
        return fail<BeitragDto>(
          409,
          'invalid_transition',
          `Ein Beitrag mit dem Status „${
            core.STATUS_LABELS[row.status]
          }“ lässt sich so nicht ändern.`
        )
      }
      const from = row.status
      const patch: Partial<Record<string, unknown>> = { status: next }
      if (action === 'freigeben' || action === 'erneut') {
        // Ein leerer Beitrag geht nicht raus.
        const kanaele = parseJson<string[]>(row.kanaele, [])
        const texte = parseJson<Record<string, string>>(row.texte, {})
        if (kanaele.length === 0 || kanaele.some((k) => !texte[k])) {
          return fail<BeitragDto>(
            422,
            'incomplete',
            'Der Beitrag hat keinen Text für jeden Kanal.'
          )
        }
        patch['freigegebenVon'] = req.user?.id ?? null
        patch['freigegebenAm'] = now
        patch['freigabeAutomatisch'] = false
        patch['fehler'] = null
      } else if (action === 'zurueckziehen') {
        patch['freigegebenVon'] = null
        patch['freigegebenAm'] = null
      } else if (action === 'verwerfen') {
        patch['verworfenVon'] = req.user?.id ?? null
        patch['verworfenAm'] = now
      }
      // bedingtes UPDATE: der Job kann dazwischen den Status geändert haben
      const [count] = await Beitrag.update(patch, {
        where: { id: row.id, status: from },
        transaction,
      })
      if (count !== 1) {
        return fail<BeitragDto>(
          409,
          'conflict',
          'Der Beitrag hat sich gerade geändert. Bitte die Seite neu laden.'
        )
      }
      await audit(
        req,
        `beitrag.${action}`,
        'beitrag',
        row.id,
        { art: row.art, von: from, nach: next },
        { transaction }
      )
      const fresh = await this.find(row.id, transaction)
      return ok((await this.dtos([fresh as Beitrag]))[0])
    })
  }

  /**
   * „Von Hand geteilt“ (z. B. WhatsApp-Status über das Handy): trägt für den
   * Kanal ein Ergebnis `{ ok, manuell }` ein. Sind danach alle Kanäle
   * erledigt, gilt der Beitrag als veröffentlicht; der Job überspringt Kanäle
   * mit Ergebnis `ok`. Nur für freigegebene Beiträge (oder nach einem Fehler).
   */
  async markShared(
    id: unknown,
    kanal: unknown,
    req: Request
  ): Promise<Result<BeitragDto>> {
    const denied = await this.requireApprover(req)
    if (denied) return denied
    const now = this.now()
    return getSequelize().transaction(async (transaction) => {
      const row = await this.find(id, transaction)
      if (!row)
        return fail<BeitragDto>(
          404,
          'not_found',
          'Der Beitrag wurde nicht gefunden.'
        )
      const kanaele = parseJson<string[]>(row.kanaele, [])
      if (typeof kanal !== 'string' || !kanaele.includes(kanal)) {
        return fail<BeitragDto>(
          422,
          'invalid_kanal',
          'Dieser Kanal gehört nicht zum Beitrag.'
        )
      }
      if (row.status !== 'freigegeben' && row.status !== 'fehler') {
        return fail<BeitragDto>(
          409,
          'invalid_transition',
          'Nur ein freigegebener Beitrag lässt sich als geteilt markieren.'
        )
      }
      const results = parseJson<Record<string, any>>(row.ergebnisse, {})
      results[kanal] = { ok: true, manuell: true, at: now.toISOString() }
      const all = kanaele.every((k) => results[k]?.ok)
      const [count] = await Beitrag.update(
        {
          ergebnisse: JSON.stringify(results),
          ...(all
            ? {
                status: 'veroeffentlicht',
                veroeffentlichtAm: now,
                fehler: null,
              }
            : {}),
        },
        { where: { id: row.id, status: row.status }, transaction }
      )
      if (count !== 1) {
        return fail<BeitragDto>(
          409,
          'conflict',
          'Der Beitrag hat sich gerade geändert. Bitte die Seite neu laden.'
        )
      }
      await audit(
        req,
        'beitrag.geteilt',
        'beitrag',
        row.id,
        { art: row.art, kanal },
        { transaction }
      )
      const fresh = await this.find(row.id, transaction)
      return ok((await this.dtos([fresh as Beitrag]))[0])
    })
  }

  // ------------------------------------------------------------- Medien

  /**
   * Foto oder Video speichern und einen Anlass für den Agenten anlegen.
   * Bilder werden auf 1600 px verkleinert (und nach JPEG gewandelt, EXIF-
   * Drehung angewendet), Videos nur geprüft (MP4/MOV, höchstens 60 s).
   */
  async uploadMedium(
    body: unknown,
    query: { art?: unknown; notiz?: unknown },
    req: Request
  ): Promise<Result<{ medium: MediumDto; anlassId: number }>> {
    if (!Buffer.isBuffer(body) || body.length === 0) {
      return fail(
        415,
        'file_required',
        'Bitte ein Foto (JPEG, PNG, WebP) oder Video (MP4, MOV) hochladen.'
      )
    }
    const art = query.art === undefined ? 'story' : query.art
    if (typeof art !== 'string' || !core.ARTEN.includes(art)) {
      return fail(422, 'invalid_art', 'Die Art des Beitrags ist unbekannt.')
    }
    const notiz = core.normalizeNotiz(query.notiz)
    if (!notiz.ok) return fail(422, 'invalid_notiz', notiz.message)

    let datei: string
    let data: Buffer
    let mime: string
    let typ: 'bild' | 'video'
    let breite: number | null = null
    let hoehe: number | null = null
    let dauerSek: number | null = null

    const image = core.detectImage(body) as string | null
    if (image) {
      if (body.length > core.LIMITS.bildBytes) {
        return fail(
          413,
          'image_too_large',
          'Das Foto ist größer als 15 MB. Bitte ein kleineres wählen.'
        )
      }
      typ = 'bild'
      const resized = await this.resizeImage(body)
      if (!resized) {
        return fail(
          422,
          'image_invalid',
          'Das Foto konnte nicht gelesen werden.'
        )
      }
      data = resized.data
      mime = resized.mime
      breite = resized.width
      hoehe = resized.height
      datei = `${randomUUID()}.${
        mime === 'image/jpeg' ? 'jpg' : mime === 'image/png' ? 'png' : 'webp'
      }`
    } else if (core.isMp4(body)) {
      if (body.length > core.LIMITS.videoBytes) {
        return fail(
          413,
          'video_too_large',
          'Das Video ist größer als 100 MB. Bitte ein kürzeres aufnehmen.'
        )
      }
      const seconds = core.mp4DurationSeconds(body) as number | null
      if (seconds === null) {
        return fail(
          422,
          'video_invalid',
          'Das Video konnte nicht gelesen werden.'
        )
      }
      if (seconds > core.LIMITS.videoSekunden) {
        return fail(
          422,
          'video_too_long',
          `Das Video ist länger als ${core.LIMITS.videoSekunden} Sekunden.`
        )
      }
      typ = 'video'
      dauerSek = Math.ceil(seconds)
      const quicktime = body.subarray(8, 12).toString('latin1') === 'qt  '
      mime = quicktime ? 'video/quicktime' : 'video/mp4'
      data = body
      datei = `${randomUUID()}.${quicktime ? 'mov' : 'mp4'}`
    } else {
      return fail(
        415,
        'unsupported_media',
        'Dieses Format geht nicht. Erlaubt sind JPEG, PNG, WebP, MP4 und MOV.'
      )
    }

    fs.mkdirSync(this.medienDir, { recursive: true, mode: 0o750 })
    const target = path.join(this.medienDir, datei)
    const tmp = `${target}.tmp`
    fs.writeFileSync(tmp, data, { mode: 0o640 })
    fs.renameSync(tmp, target)
    try {
      const result = await getSequelize().transaction(async (transaction) => {
        const medium = await BeitragMedium.create(
          {
            datei,
            typ,
            mime,
            groesse: data.length,
            breite,
            hoehe,
            dauerSek,
            art,
            notiz: notiz.value,
            hochgeladenVon: req.user?.id ?? null,
          },
          { transaction }
        )
        const anlass = await BeitragAnlass.create(
          {
            typ: 'upload',
            art,
            mediumId: medium.id,
            daten: JSON.stringify({ notiz: notiz.value }),
            erstelltVon: req.user?.id ?? null,
          },
          { transaction }
        )
        await audit(
          req,
          'beitrag.upload',
          'beitrag_medium',
          medium.id,
          { typ, art, groesse: data.length },
          { transaction }
        )
        return { medium: this.mediumDto(medium), anlassId: anlass.id }
      })
      return ok(result, 201)
    } catch (error) {
      fs.rmSync(target, { force: true })
      throw error
    }
  }

  /** Verkleinert ein Bild; ohne `sharp` bleibt das Original, wenn es lesbar aussieht. */
  private async resizeImage(input: Buffer): Promise<{
    data: Buffer
    mime: string
    width: number | null
    height: number | null
  } | null> {
    let sharp: any
    try {
      // eslint-disable-next-line @typescript-eslint/no-var-requires
      sharp = require('sharp')
    } catch {
      console.warn(
        '[WARN] Beiträge: sharp fehlt - Bilder werden unverkleinert gespeichert.'
      )
      return {
        data: input,
        mime: core.detectImage(input),
        width: null,
        height: null,
      }
    }
    try {
      const { data, info } = await sharp(input, {
        failOn: 'error',
        limitInputPixels: 80_000_000,
      })
        .rotate()
        .resize({
          width: core.LIMITS.bildKante,
          height: core.LIMITS.bildKante,
          fit: 'inside',
          withoutEnlargement: true,
        })
        .jpeg({ quality: 85 })
        .toBuffer({ resolveWithObject: true })
      return {
        data,
        mime: 'image/jpeg',
        width: info.width,
        height: info.height,
      }
    } catch {
      return null
    }
  }

  async mediumFile(
    id: unknown
  ): Promise<Result<{ path: string; mime: string; size: number }>> {
    const n = Number(id)
    const medium =
      Number.isInteger(n) && n > 0 ? await BeitragMedium.findByPk(n) : null
    if (!medium || !core.MEDIEN_DATEI.test(medium.datei)) {
      return fail(404, 'not_found', 'Das Medium wurde nicht gefunden.')
    }
    const file = path.join(this.medienDir, medium.datei)
    if (!fs.existsSync(file)) {
      return fail(404, 'not_found', 'Die Datei des Mediums fehlt.')
    }
    return ok({ path: file, mime: medium.mime, size: medium.groesse })
  }

  // ------------------------------------------------------------- Ausverkauf

  async reportSoldOut(
    body: unknown,
    req: Request
  ): Promise<Result<{ anlassId: number }>> {
    const products = new Map(this.deps.products().map((p) => [p.id, p.name]))
    const checked = core.normalizeAusverkauf(
      body,
      (id: string) => products.get(id) ?? null
    )
    if (!checked.ok) return fail(422, 'invalid_soldout', checked.message)
    const anlass = await getSequelize().transaction(async (transaction) => {
      const row = await BeitragAnlass.create(
        {
          typ: 'ausverkauf',
          art: 'ausverkauf',
          daten: JSON.stringify(checked.value),
          erstelltVon: req.user?.id ?? null,
        },
        { transaction }
      )
      await audit(
        req,
        'beitrag.ausverkauf',
        'beitrag_anlass',
        row.id,
        { produkte: checked.value.produkte.length },
        { transaction }
      )
      return row
    })
    return ok({ anlassId: anlass.id }, 201)
  }

  /** Offene Anlässe, ohne Namen von Personen. */
  async openOccasions(): Promise<
    Result<
      Array<{
        id: number
        typ: string
        art: string
        erstelltAm: string
        medium: MediumDto | null
        ausverkauf: {
          produkte: Array<{ productId: string; name: string; menge: string }>
          ab: string | null
          rabattProzent: number | null
          notiz: string | null
        } | null
        notiz: string | null
      }>
    >
  > {
    const rows = await BeitragAnlass.findAll({
      where: { status: 'offen' },
      order: [['id', 'ASC']],
      limit: 100,
    })
    const mediaIds = rows.map((r) => r.mediumId).filter((v): v is number => !!v)
    const media = mediaIds.length
      ? await BeitragMedium.findAll({ where: { id: mediaIds } })
      : []
    const byId = new Map(media.map((m) => [m.id, m]))
    return ok(
      rows.map((row) => {
        const daten = parseJson<Record<string, any>>(row.daten, {})
        const medium = row.mediumId ? byId.get(row.mediumId) : undefined
        return {
          id: row.id,
          typ: row.typ,
          art: row.art,
          erstelltAm: row.createdAt.toISOString(),
          medium: medium ? this.mediumDto(medium) : null,
          ausverkauf:
            row.typ === 'ausverkauf'
              ? {
                  produkte: daten['produkte'] ?? [],
                  ab: daten['ab'] ?? null,
                  rabattProzent: daten['rabattProzent'] ?? null,
                  notiz: daten['notiz'] ?? null,
                }
              : null,
          notiz: row.typ === 'upload' ? daten['notiz'] ?? null : null,
        }
      })
    )
  }

  // -------------------------------------------------------- Tageskontext

  /**
   * Was der Agent für den Tag wissen darf: Sortiment, Backzettel (Namen),
   * Öffnungszeiten, laufende Aktionen, offene Anlässe. Nichts über Kunden,
   * Personal oder Geld.
   */
  async dayContext(): Promise<Result<Record<string, unknown>>> {
    const now = this.now()
    const date = waCore.berlinParts(now).date as string
    const settings = await this.loadSettings()
    const weekday = new Date(`${date}T12:00:00Z`).toLocaleDateString('de-DE', {
      weekday: 'long',
      timeZone: 'UTC',
    })
    let oeffnungszeiten: Record<string, unknown>
    try {
      oeffnungszeiten = this.sources.oeffnungszeiten
        ? await this.sources.oeffnungszeiten(date)
        : this.standardHours(date)
    } catch {
      oeffnungszeiten = { status: 'no-data' }
    }
    let backzettel: Record<string, unknown>
    try {
      const names = this.sources.backzettel
        ? await this.sources.backzettel(date)
        : null
      backzettel = names
        ? { status: 'ok', produkte: names }
        : { status: 'no-data', produkte: [] }
    } catch {
      backzettel = { status: 'no-data', produkte: [] }
    }
    const anlaesse = await this.openOccasions()
    return ok({
      datum: date,
      wochentag: weekday,
      oeffnungszeiten,
      sortiment: this.deps.products().map((p) => ({
        id: p.id,
        name: p.name,
        kategorie: p.category,
        auchGenannt: p.aliases,
      })),
      backzettel,
      aktionen: core.aktionenAm(settings, date),
      offeneAnlaesse: anlaesse.ok ? anlaesse.data.length : 0,
      kanaele: core.KANAELE.filter((k: string) => settings.kanaele[k]),
      arten: core.ARTEN,
    })
  }

  private standardHours(date: string) {
    const weekday = waCore.berlinParts(
      core.berlinInstant(date, '12:00')
    ).weekday
    const hours = openingTable.openingHoursForWeekday(weekday)
    return hours
      ? { geschlossen: false, opens: hours.opens, closes: hours.closes }
      : { geschlossen: true }
  }

  // --------------------------------------------------------------- Job

  /**
   * Holt die fälligen freigegebenen Beiträge (Zeit erreicht), setzt sie auf
   * `geplant` (bedingtes UPDATE - auch mit zwei Prozessen höchstens einmal)
   * und veröffentlicht sie je Kanal über den Adapter. Ein Auftrag, der länger
   * als 10 Minuten `geplant` ist (Prozess gestorben), geht zurück auf
   * `freigegeben`. Gibt die Zahl der bearbeiteten Beiträge zurück.
   */
  async publishDue(at: Date = this.now()): Promise<number> {
    await Beitrag.update(
      { status: 'freigegeben' },
      {
        where: {
          status: 'geplant',
          updatedAt: { [Op.lt]: new Date(at.getTime() - core.LIMITS.leaseMs) },
        },
      }
    )
    const due = await Beitrag.findAll({
      where: {
        status: 'freigegeben',
        [Op.or]: [{ geplantFuer: null }, { geplantFuer: { [Op.lte]: at } }],
      },
      order: [['id', 'ASC']],
      limit: 20,
    })
    const settings = await this.loadSettings()
    let done = 0
    for (const row of due) {
      const [claimed] = await Beitrag.update(
        { status: 'geplant' },
        { where: { id: row.id, status: 'freigegeben' } }
      )
      if (claimed !== 1) continue
      done += 1
      await this.publishOne(row, settings, at)
    }
    return done
  }

  private async publishOne(row: Beitrag, settings: Settings, at: Date) {
    const kanaele = parseJson<string[]>(row.kanaele, [])
    const texte = parseJson<Record<string, string>>(row.texte, {})
    const previous = parseJson<Record<string, any>>(row.ergebnisse, {})
    const medienRows = await BeitragMedium.findAll({
      where: { id: parseJson<number[]>(row.medien, []) },
    })
    const medien = medienRows.map((m) => ({
      id: m.id,
      typ: m.typ,
      mime: m.mime,
      pfad: path.join(this.medienDir, m.datei),
    }))
    const ergebnisse: Record<string, any> = {}
    for (const kanal of kanaele) {
      if (previous[kanal]?.ok) {
        ergebnisse[kanal] = previous[kanal]
        continue
      }
      if (!settings.kanaele[kanal]) {
        ergebnisse[kanal] = {
          ok: false,
          uebersprungen: true,
          fehler: 'Kanal ausgeschaltet',
        }
        continue
      }
      const adapter = this.adapters[kanal]
      if (!adapter) {
        ergebnisse[kanal] = { ok: false, fehler: 'Kein Adapter eingerichtet' }
        continue
      }
      try {
        const out = await adapter.publish({
          beitragId: row.id,
          art: row.art,
          kanal,
          text: texte[kanal] ?? '',
          medien,
        })
        ergebnisse[kanal] = {
          ok: true,
          ...(out.link ? { link: out.link } : {}),
          at: at.toISOString(),
        }
      } catch (error) {
        // Nie den Fehlertext (kann Zugangsdaten enthalten) speichern oder loggen.
        console.warn(
          `[WARN] Beiträge: Veröffentlichen von ${row.id} in ${kanal} fehlgeschlagen:`,
          error instanceof Error ? error.name : 'Error'
        )
        ergebnisse[kanal] = {
          ok: false,
          fehler: 'Veröffentlichen fehlgeschlagen',
          at: at.toISOString(),
        }
      }
    }
    const values = Object.values(ergebnisse)
    const failed = values.some((r) => !r.ok && !r.uebersprungen)
    const anyOk = values.some((r) => r.ok)
    let status = 'veroeffentlicht'
    let fehler: string | null = null
    if (failed) {
      status = 'fehler'
      fehler = 'Nicht in allen Kanälen veröffentlicht.'
    } else if (!anyOk) {
      status = 'fehler'
      fehler = 'Kein Kanal ist eingeschaltet.'
    }
    await Beitrag.update(
      {
        status,
        fehler,
        ergebnisse: JSON.stringify(ergebnisse),
        veroeffentlichtAm: status === 'veroeffentlicht' ? at : null,
      },
      { where: { id: row.id } }
    )
    await audit(
      null,
      status === 'veroeffentlicht'
        ? 'beitrag.veroeffentlicht'
        : 'beitrag.fehler',
      'beitrag',
      row.id,
      { art: row.art, kanaele },
      { userId: null }
    )
  }
}

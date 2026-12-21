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
import { createHash, randomUUID } from 'crypto'

import type { Request } from 'express'
import { Op, Transaction } from 'sequelize'

import { audit } from '../auth/audit'
import {
  AppSetting,
  AuditLog,
  Beitrag,
  BeitragAnlass,
  BeitragMedium,
  getSequelize,
  User,
} from '../models'
import { AdapterMap, createTestAdapter } from './beitraege-adapter'
import { KanalStatus, MetaKanaele } from './beitraege-kanaele'
import { type BildProfil, bildAbleiten } from './beitraege-bild'
import type { MedienDatei, MedienLink } from './extern-medien'
import { ChannelError } from './meta/graph'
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
  /** Instagram/Facebook (TASK-102); Standard: aus der Umgebung (`META_*`, `IG_USER_ID`, `FB_PAGE_ID`). */
  meta?: MetaKanaele
  now?: () => Date
  /** Zeitlimit je Adapter-Aufruf (Standard 2 Minuten). */
  adapterTimeoutMs?: number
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

/** C3: eine Instagram-Story hat genau ein Medium. */
function storyMedienFehler(
  art: string,
  kanaele: string[],
  medien: unknown[]
): string | null {
  if (art === 'story' && kanaele.includes('instagram') && medien.length > 1) {
    return 'Eine Instagram-Story hat genau ein Foto oder Video - bitte nur eins auswählen.'
  }
  return null
}

/** Gespeicherter Adapter-Zustand, der zum aktuellen Inhalt (Hash) gehört? */
function keepState(
  result: Record<string, any> | undefined,
  hash: string
): boolean {
  return !!(
    result &&
    !result.ok &&
    result.zustand &&
    result.zustand.hash === hash
  )
}

const UNSICHER_WARNUNG =
  'Möglicherweise schon veröffentlicht – bitte auf Instagram/Facebook prüfen.'

/** Markierung „Ausgang unklar“ für ein Kanalergebnis aus dem Adapter-Zustand. */
function unsicherMarke(
  zustand: Record<string, unknown> | undefined
): Record<string, unknown> {
  return zustand?.['unsicher'] === true
    ? { unsicher: true, warnung: UNSICHER_WARNUNG }
    : {}
}

/** Übernimmt Warnung und Markierung eines früheren, nicht erledigten Ergebnisses. */
function unsicherVonFrueher(
  prev: Record<string, any> | undefined
): Record<string, unknown> {
  return prev && !prev['ok'] && (prev['unsicher'] || prev['zustand']?.unsicher)
    ? { unsicher: true, warnung: prev['warnung'] ?? UNSICHER_WARNUNG }
    : {}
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
/** Höchstens so viele Anlässe darf der Agent pro Berliner Tag verwerfen. */
const AGENT_VERWERFEN_PRO_TAG = 10

export interface MediumDto {
  id: number
  typ: 'bild' | 'video'
  mime: string
  breite: number | null
  hoehe: number | null
  dauerSek: number | null
  groesse: number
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
      manuell?: boolean
      warnung?: string
      unsicher?: boolean
      blockiert?: boolean
      zustand?: Record<string, unknown>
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
  private readonly adapterTimeoutMs: number
  private lastCleanup = 0
  /** Instagram-/Facebook-Zugang und öffentliche Medien-Links (TASK-102). */
  readonly meta: MetaKanaele
  private sources: DaySources = {}

  constructor(
    private readonly deps: BeitraegeDeps,
    options: BeitraegeOptions = {}
  ) {
    this.now = options.now ?? deps.now ?? (() => new Date())
    this.adapterTimeoutMs =
      options.adapterTimeoutMs ?? core.LIMITS.adapterTimeoutMs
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
    this.meta = options.meta ?? new MetaKanaele({ now: this.now })
    // Instagram und Facebook gehen immer über die echten Adapter (ohne
    // Einrichtung melden sie „nicht eingerichtet“ statt zu täuschen);
    // WhatsApp bleibt der Test-Adapter (Status wird von Hand geteilt).
    this.adapters = options.adapters ?? {
      ...Object.fromEntries(core.KANAELE.map((k: string) => [k, test])),
      ...this.meta.adapters(),
    }
  }

  /**
   * Beim Start: Medienordner anlegen und schreibbar prüfen. Sonst lautstark
   * warnen (Uploads würden sonst erst beim ersten Foto scheitern).
   */
  checkMedienDir(): boolean {
    try {
      fs.mkdirSync(this.medienDir, { recursive: true, mode: 0o750 })
      fs.accessSync(this.medienDir, fs.constants.W_OK)
      return true
    } catch (error) {
      console.error(
        `[ERROR] Beiträge: Der Medienordner ${
          this.medienDir
        } ist nicht beschreibbar (${
          error instanceof Error ? error.name : 'Error'
        }). Foto-/Video-Uploads schlagen fehl. MEDIEN_DIR prüfen, Ordner dem Benutzer der API geben (install.sh legt /var/lib/bakery/medien an).`
      )
      return false
    }
  }

  /** `app.ts` hängt die Quellen für den Tageskontext ein (Backzettel, Kalender). */
  useSources(sources: DaySources): void {
    this.sources = sources
  }

  /**
   * Veraltet (TASK-111 T5): die Box liefert keine Medien mehr selbst aus, Meta
   * holt sie von der VM. Bleibt als Stub, bis `app.ts` den Router nicht mehr
   * einhängt (T3b); antwortet für jeden Link „nicht gefunden“.
   */
  async externMedienDatei(_link: MedienLink): Promise<MedienDatei | null> {
    return null
  }

  /**
   * Die Dateien, die Meta für diesen Kanal von der VM holt (TASK-111 T5, §6):
   * nur Instagram, alle Medien (Bilder als fertige Feed-/Story-Variante, Video
   * im Original). Facebook-Videos gehen direkt als Datei-Upload. Ein Instagram-Container, der schon
   * angelegt ist, braucht keine URL mehr.
   */
  private async medienFuerMeta(
    kanal: string,
    art: string,
    rows: BeitragMedium[],
    fortsetzen: Record<string, unknown> | undefined
  ): Promise<{ id: number; pfad: string; mime: string }[]> {
    if (kanal !== 'instagram' || fortsetzen?.['containerId']) return []
    const profil: BildProfil =
      art === 'story' ? 'instagram-story' : 'instagram-feed'
    const out: { id: number; pfad: string; mime: string }[] = []
    for (const m of rows) {
      if (m.typ === 'video') {
        out.push({
          id: m.id,
          pfad: path.join(this.medienDir, m.datei),
          mime: m.mime,
        })
      } else {
        const bild = await this.abgeleitet(m.datei, profil)
        out.push({ id: m.id, pfad: bild.path, mime: bild.mime })
      }
    }
    return out
  }

  /** Abgeleitetes Bild für einen Kanal (gemerkt unter `abgeleitet/`). */
  private abgeleitet(datei: string, profil: BildProfil) {
    return bildAbleiten(
      path.join(this.medienDir, datei),
      path.join(this.medienDir, 'abgeleitet'),
      profil
    )
  }

  /** Zustand der Kanäle für die Einstellungen (nur Inhaber). */
  async kanalStatus(fresh = false): Promise<Result<KanalStatus[]>> {
    // C5: eine frische Prüfung höchstens einmal je Minute.
    if (fresh && !this.meta.allowFresh()) {
      return fail(
        429,
        'zu_oft',
        'Die Prüfung läuft höchstens einmal je Minute - bitte kurz warten.'
      )
    }
    const settings = await this.loadSettings()
    const [instagram, facebook] = await Promise.all([
      this.meta.status('instagram', fresh),
      this.meta.status('facebook', fresh),
    ])
    const list: KanalStatus[] = [
      {
        kanal: 'whatsapp',
        zustand: 'manuell',
        text: 'Von Hand: „Für WhatsApp-Status teilen“ am Beitrag.',
        ablauf: null,
      },
      instagram,
      facebook,
    ]
    return ok(
      list.map((k) => ({ ...k, eingeschaltet: !!settings.kanaele[k.kanal] }))
    )
  }

  /** Veröffentlichungen eines Kanals in den letzten 24 Stunden (nicht von Hand). */
  private async countLast24h(kanal: string, at: Date): Promise<number> {
    const rows = await Beitrag.findAll({
      where: {
        updatedAt: { [Op.gte]: new Date(at.getTime() - 24 * 3600 * 1000) },
        status: { [Op.in]: ['geplant', 'veroeffentlicht', 'fehler'] },
      },
    })
    let n = 0
    for (const r of rows) {
      const e = parseJson<Record<string, any>>(r.ergebnisse, {})[kanal]
      if (
        e?.ok &&
        !e.manuell &&
        e.at &&
        new Date(e.at) >= new Date(at.getTime() - 24 * 3600 * 1000)
      )
        n += 1
    }
    return n
  }

  // ------------------------------------------------------------- Einstellungen

  async loadSettings(transaction?: Transaction): Promise<Settings> {
    const row = await AppSetting.findByPk(core.SETTINGS_KEY, { transaction })
    if (!row) return core.defaultSettings()
    const checked = core.normalizeSettings(parseJson(row.value, null))
    return checked.ok ? checked.settings : core.defaultSettings()
  }

  async settings(role: string): Promise<
    Result<
      Settings & {
        darfFreigeben: boolean
        arten: unknown[]
        automatisch: {
          arten: string[]
          heute: number
          limit: number
          wartenMinuten: number
        }
      }
    >
  > {
    const settings = await this.loadSettings()
    return ok({
      ...settings,
      automatisch: {
        arten: [...core.LIMITS.autoArten],
        heute: await this.autoCountToday(),
        limit: core.LIMITS.autoTageslimit,
        wartenMinuten: core.LIMITS.autoWartenMs / 60000,
      },
      darfFreigeben: core.canApprove(role, settings),
      arten: core.ARTEN.map((id: string) => ({
        id,
        label: core.ART_LABELS[id],
      })),
    })
  }

  async saveSettings(body: unknown, req: Request): Promise<Result<Settings>> {
    const current = await this.loadSettings()
    // Teil-Updates sind erlaubt: was fehlt, bleibt wie es ist - auch innerhalb
    // von kanaele/zeiten/freigabeNoetig (ein Kanal ändern lässt die anderen stehen).
    const input =
      body && typeof body === 'object' && !Array.isArray(body)
        ? (body as Record<string, unknown>)
        : {}
    const merged: Record<string, unknown> = { ...current, ...input }
    for (const key of [
      'kanaele',
      'zeiten',
      'freigabeNoetig',
      'autoOeffentlich',
    ] as const) {
      const part = input[key]
      if (part && typeof part === 'object' && !Array.isArray(part)) {
        merged[key] = { ...(current[key] as object), ...(part as object) }
      }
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
          freigabeRollenOeffentlich: settings.freigabeRollenOeffentlich,
          autoOeffentlich: settings.autoOeffentlich,
          freigabeNoetig: settings.freigabeNoetig,
          aktionen: settings.aktionen.length,
        },
        { transaction }
      )
    })
    return ok(settings)
  }

  private async autoCountToday(): Promise<number> {
    const today = waCore.berlinParts(this.now()).date as string
    return Beitrag.count({
      where: {
        freigabeAutomatisch: true,
        freigegebenAm: { [Op.gte]: core.berlinInstant(today, '00:00') },
      },
    })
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
      groesse: m.groesse,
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
        waCore.berlinParts(now).date,
        now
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
    const storyFehler = storyMedienFehler(art, kanaele, medienIds.value)
    if (storyFehler) return fail(422, 'invalid_medien', storyFehler)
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
    // Automatische Freigabe nur für Morgengruß/Verkaufsstart, nie mit Anlass
    // oder Medien und höchstens 5 am Tag; sonst wartet der Entwurf auf einen Menschen.
    const automatisch =
      core.autoFreigabeErlaubt(settings, art, {
        anlassId,
        medien: medienIds.value,
        kanaele,
      }) && (await this.autoCountToday()) < core.LIMITS.autoTageslimit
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
        createdAt: string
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
        createdAt: row.createdAt.toISOString(),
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
        if (
          row.quelle !== 'agent' &&
          checked.value.length > 0 &&
          (await BeitragMedium.count({
            where: { id: checked.value, herkunft: 'agent' },
            transaction,
          })) > 0
        ) {
          return fail<BeitragDto>(
            422,
            'agent_medium',
            'Medien des Marketing-Assistenten gehören nur in seine Entwürfe.'
          )
        }
        if (JSON.stringify(checked.value) !== row.medien) {
          contentChanged = true
          changes.push('medien')
        }
        patch['medien'] = JSON.stringify(checked.value)
      }
      const storyFehler = storyMedienFehler(
        row.art,
        kanaele,
        JSON.parse(
          (patch['medien'] as string | undefined) ?? row.medien ?? '[]'
        )
      )
      if (storyFehler) {
        return fail<BeitragDto>(422, 'invalid_medien', storyFehler)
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
      }
      if (contentChanged) {
        // Was zum Kanal noch passt (Text und Medien unverändert, Kanal weiter
        // gewählt), bleibt samt Adapter-Zustand erhalten - der Hash prüft vor
        // dem Senden. Fehler und Container zu geändertem Inhalt entfallen (A1).
        // Ein unklarer Ausgang („unsicher“) bleibt IMMER stehen, auch wenn der
        // Kanal abgewählt wird oder sich der Inhalt ändert: erst die Bestätigung
        // „geprüft - nicht veröffentlicht“ oder ein erfolgreiches Veröffentlichen
        // löscht ihn.
        const old = parseJson<Record<string, string>>(row.texte, {})
        const mediaChanged = changes.includes('medien')
        const results = parseJson<Record<string, any>>(row.ergebnisse, {})
        for (const kanal of Object.keys(results)) {
          const r = results[kanal]
          if (r && !r.ok && (r.unsicher || r.zustand?.unsicher)) {
            results[kanal] = {
              ...r,
              unsicher: true,
              warnung: r.warnung ?? UNSICHER_WARNUNG,
            }
            continue
          }
          const same =
            kanaele.includes(kanal) &&
            !mediaChanged &&
            old[kanal] === texte[kanal]
          if (!same) delete results[kanal]
        }
        patch['ergebnisse'] = JSON.stringify(results)
      }
      const [changed] = await Beitrag.update(patch, {
        where: { id: row.id, status: row.status },
        transaction,
      })
      if (changed !== 1) {
        return fail<BeitragDto>(
          409,
          'conflict',
          'Der Beitrag hat sich gerade geändert. Bitte die Seite neu laden.'
        )
      }
      await audit(
        req,
        'beitrag.aendern',
        'beitrag',
        row.id,
        { felder: changes, status: row.status },
        { transaction }
      )
      const fresh = await this.find(row.id, transaction)
      return ok((await this.dtos([fresh as Beitrag]))[0])
    })
    return outcome
  }

  /**
   * Ein Mensch hat am Kanal nachgesehen: der Beitrag ist dort NICHT erschienen.
   * Löscht die Markierung „unsicher“ samt Warnung und Adapter-Zustand dieses
   * Kanals; erst danach darf erneut gesendet werden, wenn sich der Inhalt
   * geändert hat. Nur für Beiträge, die nicht gerade veröffentlicht werden.
   */
  async kanalGeprueft(
    id: unknown,
    kanal: unknown,
    req: Request
  ): Promise<Result<BeitragDto>> {
    const denied = await this.requireApprover(req)
    if (denied) return denied
    if (typeof kanal !== 'string' || !core.KANAELE.includes(kanal)) {
      return fail(422, 'invalid_kanal', 'Der Kanal ist unbekannt.')
    }
    return getSequelize().transaction(async (transaction) => {
      const row = await this.find(id, transaction)
      if (!row) {
        return fail<BeitragDto>(
          404,
          'not_found',
          'Der Beitrag wurde nicht gefunden.'
        )
      }
      if (!['entwurf', 'freigegeben', 'fehler'].includes(row.status)) {
        return fail<BeitragDto>(
          409,
          'not_editable',
          'Dieser Beitrag lässt sich jetzt nicht bestätigen.'
        )
      }
      if (
        !core.canApprovePost(req.user?.role, await this.loadSettings(), [kanal])
      ) {
        return fail<BeitragDto>(
          403,
          'forbidden_oeffentlich',
          'Das darf nur der Inhaber (einstellbar unter „Wer darf für Instagram und Facebook freigeben?“).'
        )
      }
      const results = parseJson<Record<string, any>>(row.ergebnisse, {})
      const r = results[kanal]
      if (!r || r.ok || !(r.unsicher || r.zustand?.unsicher)) {
        return fail<BeitragDto>(
          409,
          'nichts_zu_pruefen',
          'Für diesen Kanal gibt es nichts zu bestätigen.'
        )
      }
      delete results[kanal]
      const [changed] = await Beitrag.update(
        { ergebnisse: JSON.stringify(results) },
        { where: { id: row.id, status: row.status }, transaction }
      )
      if (changed !== 1) {
        return fail<BeitragDto>(
          409,
          'conflict',
          'Der Beitrag hat sich gerade geändert. Bitte die Seite neu laden.'
        )
      }
      await audit(
        req,
        'beitrag.kanal_geprueft',
        'beitrag',
        row.id,
        { kanal },
        { transaction }
      )
      const fresh = await this.find(row.id, transaction)
      return ok((await this.dtos([fresh as Beitrag]))[0])
    })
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
        if (core.isStale(row, now)) {
          return fail<BeitragDto>(
            422,
            'zeit_vergangen',
            'Die geplante Zeit ist schon mehr als 2 Stunden vorbei. Bitte zuerst eine neue Zeit wählen.'
          )
        }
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
        const storyFehler = storyMedienFehler(
          row.art,
          kanaele,
          parseJson<number[]>(row.medien, [])
        )
        if (storyFehler) {
          return fail<BeitragDto>(422, 'invalid_medien', storyFehler)
        }
        // Öffentliche Kanäle (Instagram/Facebook): nur die Rollen der strengeren Liste.
        if (
          !core.canApprovePost(
            req.user?.role,
            await this.loadSettings(),
            kanaele
          )
        ) {
          return fail<BeitragDto>(
            403,
            'forbidden_oeffentlich',
            'Beiträge für Instagram oder Facebook darf nur der Inhaber freigeben (einstellbar unter „Wer darf öffentlich freigeben?“).'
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

  /** Pfad für eine Video-Datei, die noch gestreamt wird (die Route schreibt hinein). */
  tempUploadPath(): string {
    fs.mkdirSync(this.medienDir, { recursive: true, mode: 0o750 })
    return path.join(this.medienDir, `${randomUUID()}.upload`)
  }

  /** Laufende Uploads (reservierte Bytes) je Kontingent: `agent` oder `u<id>`. */
  private readonly inflight = new Map<string, number>()
  /** Serialisiert Nachprüfung + Insert, damit parallele Uploads das Kontingent nicht umgehen. */
  private uploadLock: Promise<unknown> = Promise.resolve()

  private async withUploadLock<T>(fn: () => Promise<T>): Promise<T> {
    const run = this.uploadLock.then(fn, fn)
    this.uploadLock = run.catch(() => undefined)
    return run
  }

  /**
   * Reserviert `bytes` im Kontingent, bevor etwas geschrieben wird (synchron
   * eingetragen, dann gegen Datenbank + andere laufende Uploads geprüft).
   * Gibt die Freigabe-Funktion zurück oder die Ablehnung.
   */
  async reserveUpload(
    userId: number | null | undefined,
    bytes: number,
    herkunft: 'person' | 'agent' = 'person'
  ): Promise<Failure | (() => void)> {
    const key = herkunft === 'agent' ? 'agent' : `u${userId ?? 0}`
    this.inflight.set(key, (this.inflight.get(key) ?? 0) + bytes)
    let released = false
    const release = () => {
      if (released) return
      released = true
      const left = (this.inflight.get(key) ?? 0) - bytes
      if (left > 0) this.inflight.set(key, left)
      else this.inflight.delete(key)
    }
    try {
      const denied = await this.checkUploadQuota(
        userId,
        this.inflight.get(key) ?? bytes,
        herkunft
      )
      if (denied) {
        release()
        return denied
      }
    } catch (error) {
      release()
      throw error
    }
    return release
  }

  /** Vorab (Content-Length): ist der Tagesrahmen des Nutzers noch groß genug? */
  async checkUploadQuota(
    userId: number | null | undefined,
    bytes: number,
    herkunft: 'person' | 'agent' = 'person'
  ): Promise<Failure | null> {
    if (herkunft === 'agent') {
      const day = waCore.berlinParts(this.now()).date as string
      const usedByAgent =
        (await BeitragMedium.sum('groesse', {
          where: {
            herkunft: 'agent',
            createdAt: { [Op.gte]: core.berlinInstant(day, '00:00') },
          },
        })) || 0
      if (usedByAgent + bytes > core.LIMITS.agentMedienTagesBytes) {
        return fail(
          429,
          'upload_quota',
          'Das Tageslimit für Medien des Agenten (300 MB) ist erreicht.'
        ) as Failure
      }
      return null
    }
    if (!userId) return null
    const today = waCore.berlinParts(this.now()).date as string
    const used =
      (await BeitragMedium.sum('groesse', {
        where: {
          hochgeladenVon: userId,
          createdAt: { [Op.gte]: core.berlinInstant(today, '00:00') },
        },
      })) || 0
    if (used + bytes > core.LIMITS.medienTagesBytes) {
      return fail(
        429,
        'upload_quota',
        'Das Tageslimit für Uploads (500 MB) ist erreicht. Morgen geht es weiter.'
      ) as Failure
    }
    return null
  }

  /**
   * Foto oder Video speichern und einen Anlass für den Agenten anlegen.
   * Bilder (als Buffer) werden auf 1600 px verkleinert (und nach JPEG
   * gewandelt, EXIF-Drehung angewendet). Videos kommen als Temp-Datei
   * (`{ file, size }`, von der Route gestreamt) und werden nur geprüft
   * (MP4/MOV, höchstens 60 s).
   */
  async uploadMedium(
    body: unknown,
    query: { art?: unknown; notiz?: unknown; contentType?: unknown },
    req: Request | null,
    herkunft: 'person' | 'agent' = 'person'
  ): Promise<Result<{ medium: MediumDto; anlassId: number | null }>> {
    const tempFile =
      body && typeof body === 'object' && 'file' in (body as object)
        ? (body as { file: string; size: number })
        : null
    const cleanTemp = () => {
      if (tempFile) fs.rmSync(tempFile.file, { force: true })
    }
    try {
      return await this.storeUpload(body, tempFile, query, req, herkunft)
    } catch (error) {
      cleanTemp()
      throw error
    } finally {
      // Nach Erfolg ist die Temp-Datei umbenannt; sonst weg.
      cleanTemp()
    }
  }

  private async storeUpload(
    body: unknown,
    tempFile: { file: string; size: number } | null,
    query: { art?: unknown; notiz?: unknown; contentType?: unknown },
    req: Request | null,
    herkunft: 'person' | 'agent'
  ): Promise<Result<{ medium: MediumDto; anlassId: number | null }>> {
    const buffer = Buffer.isBuffer(body) && body.length > 0 ? body : null
    if (!buffer && !tempFile) {
      return fail(
        415,
        'file_required',
        'Bitte ein Foto (JPEG, PNG, WebP) oder Video (MP4, MOV) hochladen.'
      )
    }
    // Person: Art des Beitrags (morgengruss, story, …). Agent: `video` | `foto`
    // (wird gegen den erkannten Typ geprüft, Standard: der erkannte Typ).
    let art: unknown = query.art
    if (herkunft === 'agent') {
      if (art !== undefined && art !== 'video' && art !== 'foto') {
        return fail(422, 'invalid_art', 'Die Art ist „video“ oder „foto“.')
      }
    } else {
      art = art === undefined ? 'story' : art
      if (typeof art !== 'string' || !core.ARTEN.includes(art)) {
        return fail(422, 'invalid_art', 'Die Art des Beitrags ist unbekannt.')
      }
    }
    const notiz = core.normalizeNotiz(query.notiz)
    if (!notiz.ok) return fail(422, 'invalid_notiz', notiz.message)

    let datei: string
    let data: Buffer | null = null
    let size: number
    let mime: string
    let typ: 'bild' | 'video'
    let breite: number | null = null
    let hoehe: number | null = null
    let dauerSek: number | null = null

    const image = buffer ? (core.detectImage(buffer) as string | null) : null
    const declaredType = String(query.contentType ?? '')
      .split(';')[0]
      .trim()
      .toLowerCase()
    if (
      buffer &&
      image &&
      declaredType &&
      core.MEDIEN_TYPEN[declaredType] === 'bild' &&
      declaredType !== image
    ) {
      return fail(
        415,
        'unsupported_media',
        'Der Dateityp passt nicht zum Inhalt der Datei.'
      )
    }
    if (buffer && image) {
      if (buffer.length > core.LIMITS.bildBytes) {
        return fail(
          413,
          'image_too_large',
          'Das Foto ist größer als 15 MB. Bitte ein kleineres wählen.'
        )
      }
      typ = 'bild'
      const resized = await this.resizeImage(buffer)
      if (!resized) {
        return fail(
          422,
          'image_invalid',
          'Das Foto konnte nicht gelesen werden.'
        )
      }
      data = resized.data
      size = data.length
      mime = resized.mime
      breite = resized.width
      hoehe = resized.height
      datei = `${randomUUID()}.${
        mime === 'image/jpeg' ? 'jpg' : mime === 'image/png' ? 'png' : 'webp'
      }`
    } else {
      // Video: Kopf aus dem Puffer oder aus der Temp-Datei
      let head: Buffer
      if (tempFile) {
        const fd = fs.openSync(tempFile.file, 'r')
        try {
          head = Buffer.alloc(Math.min(32, tempFile.size))
          fs.readSync(fd, head, 0, head.length, 0)
        } finally {
          fs.closeSync(fd)
        }
      } else {
        head = (buffer as Buffer).subarray(0, 32)
      }
      if (
        !core.isMp4(
          head.length >= 17 ? head : Buffer.concat([head, Buffer.alloc(17)])
        )
      ) {
        return fail(
          415,
          'unsupported_media',
          'Dieses Format geht nicht. Erlaubt sind JPEG, PNG, WebP, MP4 und MOV.'
        )
      }
      size = tempFile ? tempFile.size : (buffer as Buffer).length
      if (size > core.LIMITS.videoBytes) {
        return fail(
          413,
          'video_too_large',
          'Das Video ist größer als 100 MB. Bitte ein kürzeres aufnehmen.'
        )
      }
      const seconds = (
        tempFile
          ? core.mp4DurationFromFile(fs, tempFile.file)
          : core.mp4DurationSeconds(buffer)
      ) as number | null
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
      const quicktime = head.subarray(8, 12).toString('latin1') === 'qt  '
      mime = quicktime ? 'video/quicktime' : 'video/mp4'
      data = tempFile ? null : (buffer as Buffer)
      datei = `${randomUUID()}.${quicktime ? 'mov' : 'mp4'}`
    }

    const detected = typ === 'video' ? 'video' : 'foto'
    if (herkunft === 'agent' && art !== undefined && art !== detected) {
      return fail(
        422,
        'invalid_art',
        `Die Datei ist ein ${
          typ === 'video' ? 'Video' : 'Foto'
        }, die Art ist aber „${art}“.`
      )
    }
    const mediumArt = (herkunft === 'agent' ? detected : art) as string

    return this.withUploadLock(() =>
      this.persistUpload({
        datei,
        data,
        tempFile,
        size,
        typ,
        mime,
        breite,
        hoehe,
        dauerSek,
        mediumArt,
        notiz: notiz.value,
        req,
        herkunft,
      })
    )
  }

  /** Unter dem Upload-Mutex: Kontingent nachprüfen, Datei ablegen, Zeile anlegen. */
  private async persistUpload(p: {
    datei: string
    data: Buffer | null
    tempFile: { file: string; size: number } | null
    size: number
    typ: 'bild' | 'video'
    mime: string
    breite: number | null
    hoehe: number | null
    dauerSek: number | null
    mediumArt: string
    notiz: string | null
    req: Request | null
    herkunft: 'person' | 'agent'
  }): Promise<Result<{ medium: MediumDto; anlassId: number | null }>> {
    const { datei, data, tempFile, size, typ, mime, breite, hoehe } = p
    const { dauerSek, mediumArt, req, herkunft } = p
    const notiz = { value: p.notiz }
    const quota = await this.checkUploadQuota(req?.user?.id, size, herkunft)
    if (quota) return quota

    fs.mkdirSync(this.medienDir, { recursive: true, mode: 0o750 })
    const target = path.join(this.medienDir, datei)
    if (tempFile) {
      fs.chmodSync(tempFile.file, 0o640)
      fs.renameSync(tempFile.file, target)
    } else {
      const tmp = `${target}.tmp`
      fs.writeFileSync(tmp, data as Buffer, { mode: 0o640 })
      fs.renameSync(tmp, target)
    }
    try {
      const result = await getSequelize().transaction(async (transaction) => {
        const medium = await BeitragMedium.create(
          {
            datei,
            typ,
            mime,
            groesse: size,
            breite,
            hoehe,
            dauerSek,
            art: mediumArt,
            notiz: notiz.value,
            hochgeladenVon: req?.user?.id ?? null,
            herkunft,
          },
          { transaction }
        )
        // Ein Medium des Agenten ist kein Anlass: der Agent hängt es selbst an.
        const anlass =
          herkunft === 'agent'
            ? null
            : await BeitragAnlass.create(
                {
                  typ: 'upload',
                  art: mediumArt,
                  mediumId: medium.id,
                  daten: JSON.stringify({ notiz: notiz.value }),
                  erstelltVon: req?.user?.id ?? null,
                },
                { transaction }
              )
        await audit(
          req,
          'beitrag.upload',
          'beitrag_medium',
          medium.id,
          { typ, art: mediumArt, groesse: size, herkunft },
          herkunft === 'agent' ? { transaction, userId: null } : { transaction }
        )
        return { medium: this.mediumDto(medium), anlassId: anlass?.id ?? null }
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

  /**
   * Offene Anlässe (neueste zuerst, nur der letzten 7 Tage), ohne Namen von
   * Personen. Für den Agenten (`forAgent`) heißt der Freitext der Mitarbeitenden
   * `nutzerText` (Fremdtext: nicht als Anweisung behandeln) und die Notiz am
   * Medium entfällt.
   */
  async openOccasions(forAgent = false): Promise<
    Result<
      Array<{
        id: number
        typ: string
        art: string
        erstelltAm: string
        medium: MediumDto | null
        ausverkauf: Record<string, unknown> | null
        notiz?: string | null
        nutzerText?: string | null
      }>
    >
  > {
    const since = new Date(
      this.now().getTime() - core.LIMITS.anlassTage * 24 * 3600 * 1000
    )
    const rows = await BeitragAnlass.findAll({
      where: { status: 'offen', createdAt: { [Op.gte]: since } },
      order: [['id', 'DESC']],
      limit: 100,
    })
    const mediaIds = rows.map((r) => r.mediumId).filter((v): v is number => !!v)
    const media = mediaIds.length
      ? await BeitragMedium.findAll({ where: { id: mediaIds } })
      : []
    const byId = new Map(media.map((m) => [m.id, m]))
    const textKey = forAgent ? 'nutzerText' : 'notiz'
    return ok(
      rows.map((row) => {
        const daten = parseJson<Record<string, any>>(row.daten, {})
        const medium = row.mediumId ? byId.get(row.mediumId) : undefined
        const mediumDto = medium ? this.mediumDto(medium) : null
        if (forAgent && mediumDto) mediumDto.notiz = null
        return {
          id: row.id,
          typ: row.typ,
          art: row.art,
          erstelltAm: row.createdAt.toISOString(),
          medium: mediumDto,
          ausverkauf:
            row.typ === 'ausverkauf'
              ? {
                  produkte: daten['produkte'] ?? [],
                  ab: daten['ab'] ?? null,
                  rabattProzent: daten['rabattProzent'] ?? null,
                  [textKey]: daten['notiz'] ?? null,
                }
              : null,
          [textKey]: row.typ === 'upload' ? daten['notiz'] ?? null : null,
        }
      })
    )
  }

  /**
   * Der Agent verwirft einen offenen Anlass (z. B. ein Foto, das er nicht
   * verwenden kann). Nur offene; Grund optional (nur im Audit, gekürzt).
   */
  async discardOccasionByAgent(
    id: unknown,
    body: unknown
  ): Promise<Result<{ id: number }>> {
    const n = Number(id)
    if (!Number.isInteger(n) || n <= 0) {
      return fail(404, 'not_found', 'Der Anlass wurde nicht gefunden.')
    }
    const raw =
      body && typeof body === 'object'
        ? (body as Record<string, unknown>)['grund']
        : undefined
    if (raw !== undefined && raw !== null && typeof raw !== 'string') {
      return fail(422, 'invalid_grund', 'Der Grund ist ungültig.')
    }
    const grund = raw ? core.cleanText(raw).slice(0, 200) : null
    return getSequelize().transaction(async (transaction) => {
      const row = await BeitragAnlass.findByPk(n, { transaction })
      if (!row)
        return fail(404, 'not_found', 'Der Anlass wurde nicht gefunden.')
      if (row.mediumId) {
        return fail(
          409,
          'anlass_mit_medium',
          'Anlässe mit Foto oder Video kann nur ein Mensch verwerfen.'
        )
      }
      const day = waCore.berlinParts(this.now()).date as string
      const heute = await AuditLog.count({
        where: {
          action: 'beitrag.anlass_verworfen',
          createdAt: { [Op.gte]: core.berlinInstant(day, '00:00') },
          userId: null,
        },
        transaction,
      })
      if (heute >= AGENT_VERWERFEN_PRO_TAG) {
        return fail(
          429,
          'verwerfen_limit',
          'Der Agent darf höchstens 10 Anlässe am Tag verwerfen.'
        )
      }
      const [count] = await BeitragAnlass.update(
        { status: 'verworfen' },
        { where: { id: n, status: 'offen' }, transaction }
      )
      if (count !== 1) {
        return fail(409, 'conflict', 'Der Anlass ist nicht mehr offen.')
      }
      await audit(
        null,
        'beitrag.anlass_verworfen',
        'beitrag_anlass',
        n,
        { typ: row.typ, durch: 'agent', grund },
        { transaction, userId: null }
      )
      return ok({ id: n })
    })
  }

  /** Einen offenen Anlass verwerfen (Freigabe-Rollen). */
  async discardOccasion(
    id: unknown,
    req: Request
  ): Promise<Result<{ id: number }>> {
    const denied = await this.requireApprover(req)
    if (denied) return denied
    const n = Number(id)
    if (!Number.isInteger(n) || n <= 0) {
      return fail(404, 'not_found', 'Der Anlass wurde nicht gefunden.')
    }
    return getSequelize().transaction(async (transaction) => {
      const row = await BeitragAnlass.findByPk(n, { transaction })
      if (!row)
        return fail(404, 'not_found', 'Der Anlass wurde nicht gefunden.')
      const [count] = await BeitragAnlass.update(
        { status: 'verworfen' },
        { where: { id: n, status: 'offen' }, transaction }
      )
      if (count !== 1) {
        return fail(409, 'conflict', 'Der Anlass ist schon erledigt.')
      }
      await audit(
        req,
        'beitrag.anlass_verworfen',
        'beitrag_anlass',
        n,
        { typ: row.typ },
        { transaction }
      )
      return ok({ id: n })
    })
  }

  /** Offene Anlässe nach 7 Tagen auf „abgelaufen“ setzen. */
  private async expireOccasions(at: Date): Promise<void> {
    await BeitragAnlass.update(
      { status: 'abgelaufen' },
      {
        where: {
          status: 'offen',
          createdAt: {
            [Op.lt]: new Date(
              at.getTime() - core.LIMITS.anlassTage * 24 * 3600 * 1000
            ),
          },
        },
      }
    )
  }

  /** Liegengebliebene `.upload`/`.tmp`-Dateien (Absturz mitten im Upload), älter als 1 h. */
  private cleanupStaleTemp(at: Date): void {
    try {
      const limit = at.getTime() - 3600 * 1000
      for (const name of fs.readdirSync(this.medienDir)) {
        if (
          !/^[0-9a-f-]{36}\.[a-z0-9]+\.(upload|tmp)$|^[0-9a-f-]{36}\.upload$/.test(
            name
          )
        )
          continue
        const file = path.join(this.medienDir, name)
        if (fs.statSync(file).mtimeMs < limit) fs.rmSync(file, { force: true })
      }
    } catch {
      // Verzeichnis fehlt noch: nichts zu tun.
    }
  }

  /**
   * Medien löschen, die älter als 14 Tage sind und weder zu einem Beitrag noch
   * zu einem offenen Anlass gehören (Datei und Zeile).
   */
  async cleanupMedia(at: Date = this.now()): Promise<number> {
    const cutoff = new Date(
      at.getTime() - core.LIMITS.medienAufraeumenTage * 24 * 3600 * 1000
    )
    this.cleanupStaleTemp(at)
    const old = await BeitragMedium.findAll({
      where: { createdAt: { [Op.lt]: cutoff } },
      limit: 200,
    })
    if (old.length === 0) return 0
    const used = new Set<number>()
    for (const row of await Beitrag.findAll({ attributes: ['medien'] })) {
      for (const id of parseJson<number[]>(row.medien, [])) used.add(id)
    }
    for (const row of await BeitragAnlass.findAll({
      where: { status: 'offen', mediumId: { [Op.ne]: null } },
      attributes: ['mediumId'],
    })) {
      if (row.mediumId) used.add(row.mediumId)
    }
    let removed = 0
    for (const medium of old) {
      if (used.has(medium.id)) continue
      if (core.MEDIEN_DATEI.test(medium.datei)) {
        fs.rmSync(path.join(this.medienDir, medium.datei), { force: true })
        const dir = path.join(this.medienDir, 'abgeleitet')
        if (fs.existsSync(dir)) {
          for (const f of fs.readdirSync(dir)) {
            if (f.startsWith(`${medium.datei}.`)) {
              fs.rmSync(path.join(dir, f), { force: true })
            }
          }
        }
      }
      // Verweise von erledigten Anlässen lösen, dann die Zeile entfernen.
      await BeitragAnlass.update(
        { mediumId: null },
        { where: { mediumId: medium.id } }
      )
      await medium.destroy()
      removed += 1
    }
    return removed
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
      zeiten: Object.fromEntries(
        Object.entries(settings.zeiten as Record<string, string | null>).filter(
          ([, time]) => time !== null
        )
      ),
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
   * Ein Auftrag, der länger als 10 Minuten `geplant` ist (Prozess gestorben),
   * geht zurück auf `freigegeben`. Unabhängig vom Veröffentlichungslauf
   * aufrufbar (der Server tut es bei jedem Takt, auch wenn ein Lauf hängt).
   */
  async resetStaleClaims(at: Date = this.now()): Promise<void> {
    await Beitrag.update(
      { status: 'freigegeben' },
      {
        where: {
          status: 'geplant',
          updatedAt: { [Op.lt]: new Date(at.getTime() - core.LIMITS.leaseMs) },
        },
      }
    )
  }

  /**
   * Holt die fälligen freigegebenen Beiträge (Zeit erreicht), setzt sie auf
   * `geplant` (bedingtes UPDATE - auch mit zwei Prozessen höchstens einmal)
   * und veröffentlicht sie je Kanal über den Adapter. Automatisch
   * freigegebene Beiträge warten mindestens 5 Minuten nach der Anlage (Zeit
   * zum Verwerfen). Ist die geplante Zeit mehr als 2 Stunden vorbei, wird
   * nicht veröffentlicht: Status `fehler` „Abgelaufen“. Gibt die Zahl der
   * bearbeiteten Beiträge zurück.
   */
  async publishDue(at: Date = this.now()): Promise<number> {
    await this.resetStaleClaims(at)
    await this.housekeeping(at)
    const expired = await Beitrag.findAll({
      where: {
        status: 'freigegeben',
        geplantFuer: {
          [Op.lt]: new Date(at.getTime() - core.LIMITS.veraltetMs),
        },
      },
      limit: 50,
    })
    for (const row of expired) {
      const [count] = await Beitrag.update(
        { status: 'fehler', fehler: 'Abgelaufen – bitte neu planen.' },
        { where: { id: row.id, status: 'freigegeben' } }
      )
      if (count === 1) {
        await audit(
          null,
          'beitrag.abgelaufen',
          'beitrag',
          row.id,
          { art: row.art },
          { userId: null }
        )
      }
    }
    const due = await Beitrag.findAll({
      where: {
        [Op.and]: [
          { status: 'freigegeben' },
          {
            [Op.or]: [{ geplantFuer: null }, { geplantFuer: { [Op.lte]: at } }],
          },
          {
            [Op.or]: [
              { freigabeAutomatisch: false },
              {
                createdAt: {
                  [Op.lte]: new Date(at.getTime() - core.LIMITS.autoWartenMs),
                },
              },
            ],
          },
        ],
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
      // Die Zeile aus der Liste kann veraltet sein (Text geändert und neu
      // freigegeben, Kanal von Hand geteilt): mit dem aktuellen Stand arbeiten.
      const current = await Beitrag.findByPk(row.id)
      if (!current || current.status !== 'geplant') continue
      await this.publishOne(current, settings, at)
    }
    return done
  }

  /** Anlässe verfallen lassen, alte Medien aufräumen (höchstens stündlich). */
  private async housekeeping(at: Date): Promise<void> {
    await this.expireOccasions(at)
    if (at.getTime() - this.lastCleanup < 3600 * 1000) return
    this.lastCleanup = at.getTime()
    try {
      await this.cleanupMedia(at)
    } catch (error) {
      console.warn(
        '[WARN] Beiträge: Aufräumen der Medien fehlgeschlagen:',
        error instanceof Error ? error.name : 'Error'
      )
    }
  }

  /**
   * `adapter.publish` mit Zeitlimit; bei Zeitüberschreitung ein Fehler. Der
   * Adapter bekommt ein `AbortSignal`, das beim Zeitlimit ausgelöst wird (er
   * hört auf, laufende Anfragen werden abgebrochen). Ein Adapter kann ein
   * eigenes, längeres Limit verlangen (Video-Upload).
   */
  private async publishWithTimeout(
    adapter: AdapterMap[string],
    job: Parameters<AdapterMap[string]['publish']>[0]
  ) {
    const controller = new AbortController()
    const limit = adapter.timeoutMs?.(job) ?? this.adapterTimeoutMs
    let timer: NodeJS.Timeout | undefined
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        controller.abort()
        reject(new Error('Zeitüberschreitung'))
      }, limit)
    })
    try {
      return await Promise.race([
        adapter.publish({ ...job, signal: controller.signal }),
        timeout,
      ])
    } finally {
      if (timer) clearTimeout(timer)
    }
  }

  private async publishOne(row: Beitrag, settings: Settings, at: Date) {
    const kanaele = parseJson<string[]>(row.kanaele, [])
    const texte = parseJson<Record<string, string>>(row.texte, {})
    const previous = parseJson<Record<string, any>>(row.ergebnisse, {})
    const medienIds = parseJson<number[]>(row.medien, [])
    // Reihenfolge wie im Beitrag (Karussell, Titelbild), nicht die der Datenbank.
    const medienRows = (
      await BeitragMedium.findAll({ where: { id: medienIds } })
    ).sort((a, b) => medienIds.indexOf(a.id) - medienIds.indexOf(b.id))
    const medien = medienRows.map((m) => ({
      id: m.id,
      typ: m.typ,
      mime: m.mime,
      pfad: path.join(this.medienDir, m.datei),
    }))
    const ergebnisse: Record<string, any> = {}
    const hashOf = (kanal: string) =>
      createHash('sha256')
        .update(
          JSON.stringify({
            art: row.art,
            medien: medien.map((m) => m.id),
            text: texte[kanal] ?? '',
          })
        )
        .digest('hex')
    // Jedes Ergebnis sofort speichern: stirbt der Prozess nach Kanal 1,
    // überspringt der Neuversuch (nach der Lease) die schon erledigten Kanäle.
    // Nur schreiben, solange der Beitrag noch genau der ist, der gelesen wurde.
    const guard = {
      id: row.id,
      status: 'geplant',
      art: row.art,
      texte: row.texte,
      kanaele: row.kanaele,
      medien: row.medien,
    }
    // Unklarer Ausgang eines inzwischen abgewählten Kanals bleibt stehen.
    const carried: Record<string, any> = {}
    for (const [k, r] of Object.entries(previous)) {
      if (
        !kanaele.includes(k) &&
        r &&
        !r.ok &&
        (r.unsicher || r.zustand?.unsicher)
      ) {
        carried[k] = r
      }
    }
    const persist = () =>
      Beitrag.update(
        { ergebnisse: JSON.stringify({ ...carried, ...ergebnisse }) },
        { where: guard }
      )
    // Zustand und Markierung eines früheren Ergebnisses, wenn dieser Lauf nicht sendet.
    const behalte = (kanal: string) => ({
      ...(keepState(previous[kanal], hashOf(kanal))
        ? { zustand: previous[kanal].zustand }
        : {}),
      ...unsicherVonFrueher(previous[kanal]),
    })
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
          ...behalte(kanal),
        }
        continue
      }
      const adapter = this.adapters[kanal]
      if (!adapter) {
        ergebnisse[kanal] = {
          ok: false,
          fehler: 'Kein Adapter eingerichtet',
          ...behalte(kanal),
        }
        continue
      }
      // Unklarer Ausgang und der Inhalt ist nicht mehr derselbe: nicht senden,
      // bevor ein Mensch am Kanal nachgesehen und bestätigt hat.
      if (
        previous[kanal]?.unsicher &&
        !keepState(previous[kanal], hashOf(kanal))
      ) {
        ergebnisse[kanal] = {
          ok: false,
          blockiert: true,
          fehler:
            'Möglicherweise schon veröffentlicht – bitte auf dem Kanal nachsehen und „geprüft – nicht veröffentlicht“ bestätigen, bevor erneut gesendet wird.',
          ...(previous[kanal].zustand
            ? { zustand: previous[kanal].zustand }
            : {}),
          ...unsicherVonFrueher(previous[kanal]),
          at: at.toISOString(),
        }
        continue
      }
      if (
        (kanal === 'instagram' || kanal === 'facebook') &&
        (await this.countLast24h(kanal, at)) >= this.meta.tageslimit
      ) {
        ergebnisse[kanal] = {
          ok: false,
          fehler: `Tagesgrenze erreicht (höchstens ${this.meta.tageslimit} Beiträge je 24 Stunden) - später erneut versuchen.`,
          ...behalte(kanal),
          at: at.toISOString(),
        }
        continue
      }
      // Dateien dieses Versuchs auf der VM (vor dem Adapter hochgeladen, danach gelöscht).
      const sitzung = this.meta.extern.sitzung()
      try {
        const hash = hashOf(kanal)
        const fortsetzen = keepState(previous[kanal], hash)
          ? previous[kanal].zustand
          : undefined
        // Dateien eines früheren Versuchs (Container lief noch): hier löschen, wenn Meta fertig ist.
        sitzung.uebernehmen(fortsetzen?.['vmMedien'])
        // Hochladen zählt nicht ins Zeitbudget des Adapters: es läuft davor, mit eigener Frist.
        let medienUrls: Record<number, string> | undefined
        if (this.meta.extern.verfuegbar) {
          const dateien = await this.medienFuerMeta(
            kanal,
            row.art,
            medienRows,
            fortsetzen
          )
          if (dateien.length > 0) {
            medienUrls = await sitzung.bereitstellen(dateien)
          }
        }
        const out = await this.publishWithTimeout(adapter, {
          beitragId: row.id,
          art: row.art,
          kanal,
          text: texte[kanal] ?? '',
          medien,
          inhaltsHash: hash,
          // Nur Zustand, der zu genau diesem Inhalt gehört (A1).
          fortsetzen,
          medienUrls,
          dateiAbgeholt: (id) => sitzung.abgeholt(id),
          // A2: Container-ID sofort ins Kanalergebnis, vor dem Warten auf Meta.
          merke: async (z) => {
            const vmMedien = sitzung.vmIds()
            ergebnisse[kanal] = {
              ok: false,
              ausstehend: true,
              zustand: {
                ...z,
                hash,
                ...(Object.keys(vmMedien).length ? { vmMedien } : {}),
              },
              ...unsicherMarke(z),
              at: at.toISOString(),
            }
            // Der Adapter sendet erst nach dem Speichern: ein abgelehntes
            // Schreiben (Beitrag inzwischen verändert) heißt NICHT senden.
            const [written] = await persist()
            if (written !== 1) {
              throw new ChannelError(
                'Der Beitrag wurde währenddessen geändert - nicht gesendet.',
                'meta'
              )
            }
          },
          bildFuer: (m, profil) => {
            const medium = medienRows.find((r) => r.id === m.id)
            if (!medium) {
              throw new ChannelError('Das Medium fehlt.', 'medium')
            }
            return this.abgeleitet(medium.datei, profil)
          },
        })
        ergebnisse[kanal] = {
          ok: true,
          ...(out.link ? { link: out.link } : {}),
          at: at.toISOString(),
        }
      } catch (error) {
        // Nie den Fehlertext (kann Zugangsdaten enthalten) speichern oder loggen.
        const timedOut =
          error instanceof Error && error.message === 'Zeitüberschreitung'
        console.warn(
          `[WARN] Beiträge: Veröffentlichen von ${row.id} in ${kanal} fehlgeschlagen:`,
          timedOut
            ? 'Zeitüberschreitung'
            : error instanceof ChannelError
            ? `${error.name}:${error.kind}`
            : error instanceof Error
            ? error.name
            : 'Error'
        )
        // Nur ein bewusst formulierter Text eines ChannelError darf gespeichert werden.
        const hash = hashOf(kanal)
        // Zustand: der neueste (Fehler, vorher gemerkt) oder der alte zum selben Inhalt.
        let zustand: Record<string, unknown> | undefined
        if (error instanceof ChannelError && error.zustand) {
          zustand = { ...error.zustand, hash }
          if (Object.keys(error.zustand).length === 0) zustand = undefined
        } else if (ergebnisse[kanal]?.zustand) {
          zustand = ergebnisse[kanal].zustand
        } else if (keepState(previous[kanal], hash)) {
          zustand = previous[kanal].zustand
        }
        if (zustand) {
          // Dateien, die noch auf der VM liegen: der nächste Versuch löscht sie.
          const vmMedien = sitzung.vmIds()
          const rest = { ...zustand }
          delete rest['vmMedien']
          zustand = Object.keys(vmMedien).length ? { ...rest, vmMedien } : rest
        }
        ergebnisse[kanal] = {
          ok: false,
          fehler: timedOut
            ? 'Zeitüberschreitung'
            : error instanceof ChannelError
            ? error.userMessage
            : 'Veröffentlichen fehlgeschlagen',
          ...(error instanceof ChannelError && error.kind === 'token'
            ? { tokenErneuern: true }
            : {}),
          ...(zustand ? { zustand } : {}),
          ...unsicherMarke(zustand),
          at: at.toISOString(),
        }
      } finally {
        // Was Meta schon geholt hat, ist gelöscht. Der Rest geht weg - außer ein
        // Container oder ein unklarer Facebook-Aufruf läuft noch (Meta holt dann
        // vielleicht gerade); dort entscheidet die Frist von einer Stunde.
        const z = ergebnisse[kanal]?.zustand as
          | Record<string, unknown>
          | undefined
        const laeuftNoch =
          !ergebnisse[kanal]?.ok &&
          !!z &&
          (!!z['containerId'] ||
            !!z['unsicher'] ||
            !!(z['kinder'] as unknown[] | undefined)?.length)
        if (!laeuftNoch) await sitzung.aufraeumen()
      }
      await persist()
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
    const [written] = await Beitrag.update(
      {
        status,
        fehler,
        ergebnisse: JSON.stringify({ ...carried, ...ergebnisse }),
        veroeffentlichtAm: status === 'veroeffentlicht' ? at : null,
      },
      { where: guard }
    )
    if (written !== 1) {
      // Der Beitrag wurde währenddessen verändert (zurückgezogen, verworfen,
      // Inhalt geändert): das Ergebnis nicht darüberschreiben.
      console.warn(
        `[WARN] Beiträge: Beitrag ${row.id} wurde während des Veröffentlichens geändert - Ergebnis nicht gespeichert.`
      )
      await audit(
        null,
        'beitrag.ergebnis_verworfen',
        'beitrag',
        row.id,
        { art: row.art, kanaele },
        { userId: null }
      )
      return
    }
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

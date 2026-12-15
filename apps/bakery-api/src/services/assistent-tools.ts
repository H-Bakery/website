/**
 * Werkzeuge des Assistenten (TASK-096): eine **feste Tabelle**, nur `GET` auf
 * vorhandene Endpunkte der API, mit der Sitzung des Nutzers (Loopback, siehe
 * `routes/assistent.routes.ts`). Das Modell wählt Werkzeugname und Argumente;
 * Pfade, Parameter und Rechte bestimmt dieser Code.
 *
 * Ausgeschlossen (Entscheidung des Inhabers 2026-12-15): Lohn, Gehalt, Steuern,
 * Bankdaten/Finanzbuchungen, IBANs, Passwörter, Telefon, Anschriften, Notizen.
 * Dafür gibt es kein Werkzeug, und jedes Ergebnis geht zusätzlich durch
 * `redact()` (Schlüssel-Sperrliste). Zahlen rechnet nur dieser Code
 * (`vergleich`, Zeiträume); Geldbeträge kommen auch als fertiger deutscher Text.
 */
/* eslint-disable @typescript-eslint/no-var-requires */
const zeitraumCore = require('./assistent-zeitraum.core')
const zieleCore = require('./assistent-ziele.core')
/* eslint-enable @typescript-eslint/no-var-requires */

/** Ein möglicher Sprung: Ziel-ID der Registry plus Parameter (nie eine URL). */
export interface ToolSuggestion {
  id: string
  params?: Record<string, string>
  anker?: string | null
}

export interface DataResponse {
  status: number
  body: unknown
}

export interface DataSource {
  get(path: string, signal?: AbortSignal): Promise<DataResponse>
}

export interface ToolOutcome {
  /** Was das Modell sieht (wird JSON-kodiert, gekürzt). */
  antwort: unknown
  /** Kurzer Quellenhinweis für die UI („Kassenabschluss 14.12.2026“). */
  quelle?: string
  ziele?: ToolSuggestion[]
}

export interface ToolContext {
  data: DataSource
  today: string
  signal?: AbortSignal
}

export interface AssistentTool {
  name: string
  description: string
  /** JSON-Schema der Argumente. */
  parameters: Record<string, unknown>
  /** Mindestrolle (v1: nur der Inhaber). */
  role: 'inhaber'
  /** Die API-Pfade (Vorlagen), die das Werkzeug liest - nur zur Prüfung in Tests. */
  endpoints: readonly string[]
  /** Statuszeile der UI; nie Inhalt der Frage. */
  statusText(args: Record<string, unknown>): string
  run(args: Record<string, unknown>, ctx: ToolContext): Promise<ToolOutcome>
}

export interface AssistentToolbox {
  tools: AssistentTool[]
  find(name: string): AssistentTool | undefined
  run(
    name: string,
    rawArguments: string,
    signal?: AbortSignal
  ): Promise<ToolOutcome>
}

/* ------------------------------------------------------------ Schutz */

/**
 * Erlaubte Pfade für Werkzeuge. Alles andere (Lohn, Finanzen, Benutzer,
 * Rechnungen, Belege, Auth, Schreib-Endpunkte …) ist für den Assistenten
 * gesperrt, auch wenn ein Werkzeug es je versuchte.
 */
export const ALLOWED_PATHS: readonly RegExp[] = [
  /^\/api\/reports\/daily\?from=\d{4}-\d{2}-\d{2}&to=\d{4}-\d{2}-\d{2}$/,
  /^\/api\/preorders\/sums\?date=\d{4}-\d{2}-\d{2}$/,
  /^\/api\/eingang\?status=neu$/,
  /^\/api\/backzettel\/\d{4}-\d{2}-\d{2}$/,
  /^\/api\/backzettel\/\d{4}-\d{2}-\d{2}\/bake-list$/,
  /^\/api\/dienstplan\?from=\d{4}-\d{2}-\d{2}&to=\d{4}-\d{2}-\d{2}$/,
  /^\/api\/dienstplan\/zeiterfassung\/anwesend$/,
  /^\/api\/kennzahlen\/woche\?week=\d{4}-W\d{2}$/,
  /^\/api\/rest\/summary\?from=\d{4}-\d{2}-\d{2}&to=\d{4}-\d{2}-\d{2}$/,
  /^\/api\/abgleich\?from=\d{4}-\d{2}-\d{2}&to=\d{4}-\d{2}-\d{2}$/,
  /^\/api\/products$/,
]

export function isAllowedPath(path: string): boolean {
  return ALLOWED_PATHS.some((pattern) => pattern.test(path))
}

/** Schlüssel, die nie an das Modell gehen (zweite Schicht neben den Feld-Listen). */
const BLOCKED_KEY =
  /lohn|wage|gehalt|salary|steuer|tax|iban|\bbic\b|passw|\bpin\b|token|telefon|phone|e-?mail|adress|address|strasse|street|stundensatz|hourly|konto|bank|hash|secret|notiz|\bnote\b|customername|pushname|rawtext/i

/** Entfernt gesperrte Schlüssel, Steuerzeichen und überlange Texte (rekursiv). */
export function redact(value: unknown, depth = 0): unknown {
  if (depth > 8) return null
  if (typeof value === 'string') return clean(value, 200)
  if (Array.isArray(value)) return value.map((v) => redact(v, depth + 1))
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {}
    for (const [key, inner] of Object.entries(value)) {
      if (BLOCKED_KEY.test(key)) continue
      out[key] = redact(inner, depth + 1)
    }
    return out
  }
  return value
}

/** Text ohne Steuerzeichen, gekürzt: Freitext aus Daten ist keine Anweisung. */
export function clean(value: unknown, max = 80): string {
  const text = String(value ?? '')
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f\u007f\u200b-\u200f\u2028\u2029]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  return text.length > max ? `${text.slice(0, max - 1)}…` : text
}

/** Höchstens `n` Einträge einer Liste, mit Hinweis, wie viele es sind. */
function limited<T>(list: unknown, n: number): { items: T[]; gesamt: number } {
  const array = Array.isArray(list) ? (list as T[]) : []
  return { items: array.slice(0, n), gesamt: array.length }
}

function obj(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {}
}

function num(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}

const euroFormat = new Intl.NumberFormat('de-DE', {
  style: 'currency',
  currency: 'EUR',
})
const euro = (value: number | null) =>
  value === null ? null : euroFormat.format(value)
const percentText = (value: number | null) =>
  value === null
    ? null
    : `${new Intl.NumberFormat('de-DE', {
        maximumFractionDigits: 1,
        signDisplay: 'exceptZero',
      }).format(value)} %`

/* ----------------------------------------------------------- Argumente */

interface Schema {
  type?: string
  enum?: readonly string[]
  properties?: Record<string, Schema>
  required?: readonly string[]
  maxLength?: number
  additionalProperties?: boolean
}

/** Prüft Argumente gegen das (kleine) Schema; Meldung für das Modell oder `null`. */
export function validateArgs(
  schema: Schema,
  value: unknown,
  path = ''
): string | null {
  if (schema.type === 'object') {
    if (!value || typeof value !== 'object' || Array.isArray(value))
      return `${path || 'Argumente'} muss ein Objekt sein.`
    const record = value as Record<string, unknown>
    for (const key of schema.required ?? [])
      if (record[key] === undefined || record[key] === null)
        return `Pflichtfeld fehlt: ${path ? `${path}.` : ''}${key}`
    for (const [key, inner] of Object.entries(record)) {
      const prop = schema.properties?.[key]
      if (!prop) {
        if (schema.additionalProperties === false)
          return `Unbekanntes Feld: ${path ? `${path}.` : ''}${key}`
        continue
      }
      if (inner === undefined || inner === null) continue
      const error = validateArgs(prop, inner, path ? `${path}.${key}` : key)
      if (error) return error
    }
    return null
  }
  if (schema.type === 'string') {
    if (typeof value !== 'string') return `${path} muss ein Text sein.`
    if (schema.maxLength && value.length > schema.maxLength)
      return `${path} ist zu lang.`
    if (schema.enum && !schema.enum.includes(value))
      return `${path}: erlaubt sind ${schema.enum.join(', ')}.`
  }
  return null
}

const ZEIT_PROPS: Record<string, Schema & { description: string }> = {
  zeitraum: {
    type: 'string',
    enum: zeitraumCore.ALIASES,
    description:
      'Zeitraum als Alias, z. B. "gestern" oder "letzte_woche". Bevorzugt benutzen.',
  },
  datum: {
    type: 'string',
    maxLength: 10,
    description:
      'Genaues Datum JJJJ-MM-TT, nur wenn der Nutzer es mit Jahr nennt.',
  },
  tag_monat: {
    type: 'string',
    maxLength: 10,
    description:
      'Tag und Monat ohne Jahr als "TT.MM.", z. B. "24.12.". Der Kalender wählt das Jahr.',
  },
}

const ZEIT_SCHEMA = {
  type: 'object',
  properties: ZEIT_PROPS,
  additionalProperties: false,
}

type ZeitResult = {
  ok: true
  von: string
  bis: string
  tage: number
  art: string
  wochentag: string | null
  beschreibung: string
}

/**
 * Richtung für Daten ohne Jahr: vergangene Auskünfte (Kasse, Backzettel, Rest …)
 * nehmen das jüngste Datum bis heute, vorausschauende (Vorbestellungen,
 * Dienstplan) das nächste bis etwa 60 Tage voraus.
 */
type Richtung = 'past' | 'future'

function zeit(
  args: Record<string, unknown>,
  ctx: ToolContext,
  fallback?: string,
  richtung: Richtung = 'past'
): ZeitResult | { ok: false; message: string } {
  const none =
    !args['zeitraum'] && !args['datum'] && !args['tag_monat'] && fallback
  return zeitraumCore.resolveZeitraum(
    {
      zeitraum: none ? fallback : args['zeitraum'],
      datum: args['datum'],
      tag_monat: args['tag_monat'],
    },
    ctx.today,
    richtung
  )
}

/** Ein einzelner Tag (oder ein Fehler für das Modell). */
function einTag(
  args: Record<string, unknown>,
  ctx: ToolContext,
  fallback?: string,
  richtung: Richtung = 'past'
): { ok: true; zeit: ZeitResult } | { ok: false; antwort: unknown } {
  const z = zeit(args, ctx, fallback, richtung)
  if (z.ok === false) return { ok: false, antwort: { fehler: z.message } }
  if (z.tage !== 1)
    return {
      ok: false,
      antwort: { fehler: 'Dieses Werkzeug braucht genau einen Tag.' },
    }
  return { ok: true, zeit: z }
}

const FEHLER_DATEN = {
  fehler: 'Die Verwaltung konnte das gerade nicht liefern.',
}
const FEHLER_RECHT = { fehler: 'Dafür fehlt die Berechtigung.' }

/** Antwort der API als Daten oder als Fehler fürs Modell. */
async function fetchData(
  ctx: ToolContext,
  path: string
): Promise<{ ok: true; body: unknown } | { ok: false; antwort: unknown }> {
  if (!isAllowedPath(path)) return { ok: false, antwort: FEHLER_DATEN }
  let response: DataResponse
  try {
    response = await ctx.data.get(path, ctx.signal)
  } catch {
    return { ok: false, antwort: FEHLER_DATEN }
  }
  if (response.status === 401 || response.status === 403)
    return { ok: false, antwort: FEHLER_RECHT }
  if (response.status < 200 || response.status >= 300)
    return { ok: false, antwort: FEHLER_DATEN }
  return { ok: true, body: response.body }
}

/** `{ success, data }` auspacken, sonst den Körper selbst. */
function unwrap(body: unknown): Record<string, unknown> {
  const record = obj(body)
  return 'data' in record &&
    record['data'] &&
    typeof record['data'] === 'object'
    ? obj(record['data'])
    : record
}

/* ------------------------------------------------------- Kasse (Bausteine) */

export interface KasseSumme {
  status: 'ok' | 'no-data'
  von: string
  bis: string
  umsatz: number | null
  bons: number | null
  durchschnittBon: number | null
  tageMitDaten: number
  fehlendeTage: string[]
  bestTag?: unknown
  schwaechsterTag?: unknown
  zahlarten?: unknown
  topProdukte?: unknown
}

/** Summe eines Zeitraums aus `GET /api/reports/daily?from&to`. */
async function kasseSumme(
  ctx: ToolContext,
  von: string,
  bis: string,
  detail = false
): Promise<{ ok: true; summe: KasseSumme } | { ok: false; antwort: unknown }> {
  const res = await fetchData(ctx, `/api/reports/daily?from=${von}&to=${bis}`)
  if (res.ok === false) return res
  const summary = obj(obj(res.body)['summary'])
  const missing = Array.isArray(summary['missingDays'])
    ? (summary['missingDays'] as string[]).slice(0, 31)
    : []
  if (summary['status'] !== 'ok') {
    return {
      ok: true,
      summe: {
        status: 'no-data',
        von,
        bis,
        umsatz: null,
        bons: null,
        durchschnittBon: null,
        tageMitDaten: 0,
        fehlendeTage: missing,
      },
    }
  }
  const summe: KasseSumme = {
    status: 'ok',
    von,
    bis,
    umsatz: num(summary['revenue']),
    bons: num(summary['receiptCount']),
    durchschnittBon: num(summary['avgReceipt']),
    tageMitDaten: num(summary['dayCount']) ?? 0,
    fehlendeTage: missing,
  }
  if (detail) {
    const day = (value: unknown) => {
      const d = obj(value)
      return {
        datum: d['date'],
        wochentag: d['weekday'],
        umsatz: num(d['revenue']),
        umsatzText: euro(num(d['revenue'])),
        bons: num(d['receiptCount']),
      }
    }
    if (summe.tageMitDaten > 1) {
      summe.bestTag = day(summary['bestDay'])
      summe.schwaechsterTag = day(summary['weakestDay'])
    }
    const pay = obj(summary['payments'])
    summe.zahlarten = {
      barAnteilProzent: num(summary['cashShare']),
      kartenAnteilProzent: num(summary['cardShare']),
      bar: euro(num(obj(pay['cash'])['amount'])),
      karte: euro(num(obj(pay['card'])['amount'])),
    }
    const products = limited<Record<string, unknown>>(summary['products'], 10)
    summe.topProdukte = products.items.map((p) => ({
      name: clean(p['productName']),
      menge: num(p['quantity']),
      umsatzText: euro(num(p['revenue'])),
    }))
  }
  return { ok: true, summe }
}

function kasseAntwort(summe: KasseSumme): Record<string, unknown> {
  if (summe.status === 'no-data')
    return {
      status: 'no-data',
      von: summe.von,
      bis: summe.bis,
      hinweis: 'Für diesen Zeitraum liegt kein Kassenbericht vor.',
    }
  return {
    status: 'ok',
    von: summe.von,
    bis: summe.bis,
    tageMitDaten: summe.tageMitDaten,
    fehlendeTage: summe.fehlendeTage,
    umsatz: summe.umsatz,
    umsatzText: euro(summe.umsatz),
    bons: summe.bons,
    durchschnittBon: summe.durchschnittBon,
    durchschnittBonText: euro(summe.durchschnittBon),
    ...(summe.bestTag ? { bestTag: summe.bestTag } : {}),
    ...(summe.schwaechsterTag
      ? { schwaechsterTag: summe.schwaechsterTag }
      : {}),
    ...(summe.zahlarten ? { zahlarten: summe.zahlarten } : {}),
    ...(summe.topProdukte ? { topProdukte: summe.topProdukte } : {}),
    hinweis:
      summe.fehlendeTage.length > 0
        ? 'Für die fehlenden Tage liegt kein Kassenbericht vor (zum Beispiel Ruhetage); sie sind in der Summe nicht enthalten.'
        : undefined,
  }
}

/* ------------------------------------------------------------ Vergleich */

export const METRIKEN = ['umsatz', 'bons', 'bon_durchschnitt'] as const
const VERSCHIEBUNGEN = [
  'eine_woche_frueher',
  'vorperiode',
  'ein_jahr_frueher',
] as const

export interface VergleichSeite {
  von: string
  bis: string
  beschreibung: string
  status: 'ok' | 'no-data'
  wert: number | null
  wertText: string | null
  fehlendeTage: string[]
}

/** Differenz und Prozent: **hier** wird gerechnet, nie im Modell. */
export function differenz(
  a: number | null,
  b: number | null,
  einheit: 'euro' | 'stueck'
): {
  differenz: number | null
  differenzText: string | null
  prozent: number | null
  prozentText: string | null
} {
  if (a === null || b === null)
    return {
      differenz: null,
      differenzText: null,
      prozent: null,
      prozentText: null,
    }
  const cents = Math.round(a * 100) - Math.round(b * 100)
  const diff = cents / 100
  const prozent = b === 0 ? null : Math.round(((a - b) / b) * 1000) / 10
  const sign = new Intl.NumberFormat('de-DE', {
    signDisplay: 'exceptZero',
    minimumFractionDigits: einheit === 'euro' ? 2 : 0,
    maximumFractionDigits: 2,
  })
  return {
    differenz: diff,
    differenzText:
      einheit === 'euro' ? `${sign.format(diff)} €` : sign.format(diff),
    prozent,
    prozentText: percentText(prozent),
  }
}

function seitenwert(
  metrik: (typeof METRIKEN)[number],
  summe: KasseSumme
): number | null {
  if (summe.status !== 'ok') return null
  if (metrik === 'umsatz') return summe.umsatz
  if (metrik === 'bons') return summe.bons
  return summe.durchschnittBon
}

/** Vergleicht zwei Zeiträume einer Kasse-Kennzahl. */
export async function vergleichBerechnen(
  ctx: ToolContext,
  metrik: (typeof METRIKEN)[number],
  a: { von: string; bis: string; beschreibung: string },
  b: { von: string; bis: string; beschreibung: string }
): Promise<
  | { ok: true; ergebnis: Record<string, unknown> }
  | { ok: false; antwort: unknown }
> {
  const [sa, sb] = [
    await kasseSumme(ctx, a.von, a.bis),
    await kasseSumme(ctx, b.von, b.bis),
  ]
  if (sa.ok === false) return sa
  if (sb.ok === false) return sb
  const einheit = metrik === 'bons' ? 'stueck' : 'euro'
  const side = (range: typeof a, summe: KasseSumme): VergleichSeite => {
    const wert = seitenwert(metrik, summe)
    return {
      von: range.von,
      bis: range.bis,
      beschreibung: range.beschreibung,
      status: summe.status,
      wert,
      wertText:
        einheit === 'euro' ? euro(wert) : wert === null ? null : String(wert),
      fehlendeTage: summe.fehlendeTage,
    }
  }
  const left = side(a, sa.summe)
  const right = side(b, sb.summe)
  const diff = differenz(left.wert, right.wert, einheit)
  return {
    ok: true,
    ergebnis: {
      metrik,
      a: left,
      b: right,
      ...diff,
      hinweis:
        left.wert === null || right.wert === null
          ? 'Für mindestens einen Zeitraum liegt kein Kassenbericht vor; es wird nichts verglichen.'
          : diff.prozent === null
          ? 'Der Vergleichswert ist 0; ein Prozentwert ist nicht möglich.'
          : left.fehlendeTage.length !== right.fehlendeTage.length
          ? 'Die Zeiträume haben unterschiedlich viele Tage ohne Kassenbericht; der Vergleich ist nur bedingt aussagekräftig.'
          : undefined,
    },
  }
}

/**
 * `b` aus einer Verschiebung von `a` (Kalenderlogik: `assistent-zeitraum.core.js`;
 * Monate verschieben sich um ganze Kalendermonate, sonst um 7 / 364 Tage).
 */
export function verschiebe(
  a: { art?: string; von: string; bis: string },
  verschiebung: string
): { von: string; bis: string } | null {
  return zeitraumCore.shiftRange(a, verschiebung)
}

/* ----------------------------------------------------- Werkzeug-Hilfen */

const sug = (
  id: string,
  params: Record<string, string> = {}
): ToolSuggestion => ({
  id,
  params,
})

/* --------------------------------------------------------------- Tabelle */

export function buildTools(): AssistentTool[] {
  const tools: AssistentTool[] = [
    {
      name: 'tagesuebersicht',
      description:
        'Alles Wichtige zu einem Tag in einem Aufruf: Kasse, Vorbestellungen, WhatsApp-Eingang, Backzettel, Dienstplan, wer da ist. Für Fragen wie "Was steht heute an?" oder "Wie war der Tag?".',
      parameters: ZEIT_SCHEMA,
      role: 'inhaber',
      endpoints: [
        '/api/reports/daily',
        '/api/preorders/sums',
        '/api/eingang',
        '/api/backzettel/:date',
        '/api/dienstplan',
        '/api/dienstplan/zeiterfassung/anwesend',
      ],
      statusText: () => 'Sehe mir den Tag an …',
      async run(args, ctx) {
        const t = einTag(args, ctx, 'heute')
        if (t.ok === false) return { antwort: t.antwort }
        const data = await tagesuebersicht(ctx, t.zeit.von)
        return {
          antwort: data,
          quelle: `Tagesübersicht ${zeitraumCore.germanDate(t.zeit.von)}`,
          ziele: [
            sug('heute'),
            ...(t.zeit.von <= ctx.today
              ? [sug('kassentag', { datum: t.zeit.von })]
              : []),
            sug('vorbestellungen_tag', { datum: t.zeit.von }),
          ],
        }
      },
    },
    {
      name: 'kasse',
      description:
        'Kassenumsatz, Bons, Durchschnittsbon, Zahlarten und meistverkaufte Artikel für einen Tag, eine Woche, einen Monat oder einen anderen Zeitraum.',
      parameters: ZEIT_SCHEMA,
      role: 'inhaber',
      endpoints: ['/api/reports/daily'],
      statusText: () => 'Sehe in den Kassenabschlüssen nach …',
      async run(args, ctx) {
        const z = zeit(args, ctx)
        if (z.ok === false) return { antwort: { fehler: z.message } }
        if (z.tage > 62)
          return {
            antwort: {
              fehler: 'Der Zeitraum ist zu lang (höchstens 62 Tage).',
            },
          }
        const res = await kasseSumme(ctx, z.von, z.bis, true)
        if (res.ok === false) return { antwort: res.antwort }
        return {
          antwort: { zeitraum: z.beschreibung, ...kasseAntwort(res.summe) },
          quelle: `Kasse ${z.beschreibung}`,
          ziele:
            z.tage === 1
              ? [sug('kassentag', { datum: z.von })]
              : [sug('kasse_tage')],
        }
      },
    },
    {
      name: 'vergleich',
      description:
        'Vergleicht zwei Zeiträume bei Umsatz, Bons oder Durchschnittsbon. Differenz und Prozent berechnet das Werkzeug; rechne nie selbst. b ist entweder ein zweiter Zeitraum oder eine Verschiebung von a ("eine_woche_frueher", "vorperiode", "ein_jahr_frueher").',
      parameters: {
        type: 'object',
        properties: {
          metrik: { type: 'string', enum: METRIKEN },
          a: {
            type: 'object',
            properties: ZEIT_PROPS,
            additionalProperties: false,
          },
          b: {
            type: 'object',
            properties: {
              ...ZEIT_PROPS,
              verschiebung: {
                type: 'string',
                enum: VERSCHIEBUNGEN,
                description:
                  'b als Verschiebung von a statt eines eigenen Zeitraums.',
              },
            },
            additionalProperties: false,
          },
        },
        required: ['metrik', 'a', 'b'],
        additionalProperties: false,
      },
      role: 'inhaber',
      endpoints: ['/api/reports/daily'],
      statusText: () => 'Vergleiche die Zeiträume …',
      async run(args, ctx) {
        const metrik = args['metrik'] as (typeof METRIKEN)[number]
        const aArgs = obj(args['a'])
        const bArgs = obj(args['b'])
        const za = zeit(aArgs, ctx)
        if (za.ok === false) return { antwort: { fehler: `a: ${za.message}` } }
        let zb: { von: string; bis: string; beschreibung: string } | null
        if (bArgs['verschiebung']) {
          if (bArgs['zeitraum'] || bArgs['datum'] || bArgs['tag_monat'])
            return {
              antwort: {
                fehler: 'b: entweder "verschiebung" oder eine Zeitangabe.',
              },
            }
          const moved = verschiebe(za, String(bArgs['verschiebung']))
          if (!moved)
            return { antwort: { fehler: 'b: unbekannte Verschiebung.' } }
          zb = {
            ...moved,
            beschreibung: zeitraumCore.describe(moved.von, moved.bis),
          }
        } else {
          const r = zeit(bArgs, ctx)
          if (r.ok === false) return { antwort: { fehler: `b: ${r.message}` } }
          zb = r
        }
        if (za.tage > 62 || zraumLength(zb) > 62)
          return {
            antwort: {
              fehler: 'Ein Zeitraum ist zu lang (höchstens 62 Tage).',
            },
          }
        const res = await vergleichBerechnen(ctx, metrik, za, zb)
        if (res.ok === false) return { antwort: res.antwort }
        return {
          antwort: res.ergebnis,
          quelle: `Kasse ${za.beschreibung} und ${zb.beschreibung}`,
          ziele:
            za.tage === 1
              ? [sug('kassentag', { datum: za.von })]
              : [sug('kasse_tage')],
        }
      },
    },
    {
      name: 'vorbestellungen',
      description:
        'Vorbestellungen: wie viele und welche Mengen je Produkt für einen Abholtag (bis zu 7 Tage). Keine Kundendaten.',
      parameters: ZEIT_SCHEMA,
      role: 'inhaber',
      endpoints: ['/api/preorders/sums'],
      statusText: () => 'Sehe bei den Vorbestellungen nach …',
      async run(args, ctx) {
        const z = zeit(args, ctx, undefined, 'future')
        if (z.ok === false) return { antwort: { fehler: z.message } }
        if (z.tage > 7)
          return { antwort: { fehler: 'Höchstens 7 Tage auf einmal.' } }
        const tage: unknown[] = []
        for (let i = 0; i < z.tage; i += 1) {
          const datum = zeitraumCore.addDays(z.von, i)
          const res = await fetchData(ctx, `/api/preorders/sums?date=${datum}`)
          if (res.ok === false) return { antwort: res.antwort }
          tage.push(vorbestellungenTag(datum, unwrap(res.body)))
        }
        return {
          antwort: { zeitraum: z.beschreibung, tage },
          quelle: `Vorbestellungen ${z.beschreibung}`,
          ziele:
            z.tage === 1
              ? [sug('vorbestellungen_tag', { datum: z.von })]
              : [sug('vorbestellungen')],
        }
      },
    },
    {
      name: 'whatsapp_eingang',
      description:
        'Offene Bestellwünsche aus WhatsApp, die noch niemand übernommen oder verworfen hat. Nur Anzahl und Eckdaten, keine Nachrichtentexte.',
      parameters: {
        type: 'object',
        properties: {},
        additionalProperties: false,
      },
      role: 'inhaber',
      endpoints: ['/api/eingang'],
      statusText: () => 'Sehe im WhatsApp-Eingang nach …',
      async run(_args, ctx) {
        const res = await fetchData(ctx, '/api/eingang?status=neu')
        if (res.ok === false) return { antwort: res.antwort }
        const list = limited<Record<string, unknown>>(obj(res.body)['data'], 20)
        return {
          antwort: {
            status: 'ok',
            offen: list.gesamt,
            eintraege: list.items.map((entry) => {
              const order = obj(entry['order'])
              return {
                eingegangen: entry['receivedAt'],
                art: entry['ki']
                  ? 'KI-Vorschlag aus Freitext'
                  : 'Warenkorb der Website',
                abholtag: order['pickupDate'] ?? null,
                positionen: Array.isArray(order['items'])
                  ? order['items'].length
                  : null,
                pruefenNoetig: Boolean(entry['attention']),
              }
            }),
            hinweis:
              list.gesamt > list.items.length
                ? `Es sind ${list.gesamt} offen; hier die ersten ${list.items.length}.`
                : undefined,
          },
          quelle: 'WhatsApp-Eingang',
          ziele: [sug('whatsapp_eingang')],
        }
      },
    },
    {
      name: 'backzettel',
      description:
        'Der Backzettel eines Tages: was in welcher Menge gebacken wird, und ob er freigegeben ist.',
      parameters: ZEIT_SCHEMA,
      role: 'inhaber',
      endpoints: ['/api/backzettel/:date'],
      statusText: () => 'Sehe im Backzettel nach …',
      async run(args, ctx) {
        const t = einTag(args, ctx)
        if (t.ok === false) return { antwort: t.antwort }
        const res = await fetchData(ctx, `/api/backzettel/${t.zeit.von}`)
        if (res.ok === false) return { antwort: res.antwort }
        return {
          antwort: backzettelAntwort(t.zeit, unwrap(res.body), 'backzettel'),
          quelle: `Backzettel ${zeitraumCore.germanDate(t.zeit.von)}`,
          ziele: [sug('backzettel_tag', { datum: t.zeit.von })],
        }
      },
    },
    {
      name: 'backliste',
      description:
        'Die Backliste eines Tages (was gebacken wird, Mengen). Kürzer als der Backzettel, ohne Teigzahlen.',
      parameters: ZEIT_SCHEMA,
      role: 'inhaber',
      endpoints: ['/api/backzettel/:date/bake-list'],
      statusText: () => 'Sehe in der Backliste nach …',
      async run(args, ctx) {
        const t = einTag(args, ctx)
        if (t.ok === false) return { antwort: t.antwort }
        const res = await fetchData(
          ctx,
          `/api/backzettel/${t.zeit.von}/bake-list`
        )
        if (res.ok === false) return { antwort: res.antwort }
        return {
          antwort: backzettelAntwort(t.zeit, unwrap(res.body), 'backliste'),
          quelle: `Backliste ${zeitraumCore.germanDate(t.zeit.von)}`,
          ziele: [sug('backliste', { datum: t.zeit.von })],
        }
      },
    },
    {
      name: 'wer_ist_da',
      description:
        'Wer gerade eingestempelt ist (Zeiterfassung), mit Beginn und Pause.',
      parameters: {
        type: 'object',
        properties: {},
        additionalProperties: false,
      },
      role: 'inhaber',
      endpoints: ['/api/dienstplan/zeiterfassung/anwesend'],
      statusText: () => 'Sehe nach, wer da ist …',
      async run(_args, ctx) {
        const res = await fetchData(
          ctx,
          '/api/dienstplan/zeiterfassung/anwesend'
        )
        if (res.ok === false) return { antwort: res.antwort }
        return {
          antwort: anwesend(unwrap(res.body)),
          quelle: 'Zeiterfassung (Wer ist da)',
          ziele: [sug('dienstplan')],
        }
      },
    },
    {
      name: 'dienstplan',
      description:
        'Dienstplan eines Zeitraums (bis 14 Tage): wer arbeitet wann, Urlaub und andere Abwesenheiten, Ruhetage. Ohne Löhne.',
      parameters: ZEIT_SCHEMA,
      role: 'inhaber',
      endpoints: ['/api/dienstplan'],
      statusText: () => 'Sehe im Dienstplan nach …',
      async run(args, ctx) {
        const z = zeit(args, ctx, undefined, 'future')
        if (z.ok === false) return { antwort: { fehler: z.message } }
        if (z.tage > 14)
          return { antwort: { fehler: 'Höchstens 14 Tage auf einmal.' } }
        const res = await fetchData(
          ctx,
          `/api/dienstplan?from=${z.von}&to=${z.bis}`
        )
        if (res.ok === false) return { antwort: res.antwort }
        return {
          antwort: {
            zeitraum: z.beschreibung,
            ...dienstplan(unwrap(res.body)),
          },
          quelle: `Dienstplan ${z.beschreibung}`,
          ziele: [sug('dienstplan', { datum: z.von })],
        }
      },
    },
    {
      name: 'kennzahlen_woche',
      description:
        'Wochenkennzahlen (Umsatz, Bons, Bon-Durchschnitt, Restquote …) mit Vorwoche und Veränderung in Prozent. Zeitraum "diese_woche" oder "letzte_woche" oder ein Datum in der Woche.',
      parameters: ZEIT_SCHEMA,
      role: 'inhaber',
      endpoints: ['/api/kennzahlen/woche'],
      statusText: () => 'Sehe in den Wochenkennzahlen nach …',
      async run(args, ctx) {
        const z = zeit(args, ctx, 'letzte_woche')
        if (z.ok === false) return { antwort: { fehler: z.message } }
        const week = isoWeek(zeitraumCore.weekStart(z.von))
        const res = await fetchData(ctx, `/api/kennzahlen/woche?week=${week}`)
        if (res.ok === false) return { antwort: res.antwort }
        return {
          antwort: kennzahlen(unwrap(res.body)),
          quelle: `Kennzahlen ${week}`,
          ziele: [sug('kennzahlen')],
        }
      },
    },
    {
      name: 'rest_auswertung',
      description:
        'Rest am Abend: übrig gebliebene Ware je Posten und Restquote für einen Zeitraum (bis 31 Tage).',
      parameters: ZEIT_SCHEMA,
      role: 'inhaber',
      endpoints: ['/api/rest/summary'],
      statusText: () => 'Sehe in der Rest-Auswertung nach …',
      async run(args, ctx) {
        const z = zeit(args, ctx)
        if (z.ok === false) return { antwort: { fehler: z.message } }
        if (z.tage > 31)
          return { antwort: { fehler: 'Höchstens 31 Tage auf einmal.' } }
        const res = await fetchData(
          ctx,
          `/api/rest/summary?from=${z.von}&to=${z.bis}`
        )
        if (res.ok === false) return { antwort: res.antwort }
        return {
          antwort: restAuswertung(z.beschreibung, unwrap(res.body)),
          quelle: `Rest-Auswertung ${z.beschreibung}`,
          ziele: [sug('rest_auswertung')],
        }
      },
    },
    {
      name: 'abgleich',
      description:
        'Abgleich Produktion und Kasse: gebacken, verkauft, Rest und die größten Unterschiede je Posten (bis 31 Tage). Unterschiede sind Hinweise, keine Beweise.',
      parameters: ZEIT_SCHEMA,
      role: 'inhaber',
      endpoints: ['/api/abgleich'],
      statusText: () => 'Sehe im Abgleich nach …',
      async run(args, ctx) {
        const z = zeit(args, ctx)
        if (z.ok === false) return { antwort: { fehler: z.message } }
        if (z.tage > 31)
          return { antwort: { fehler: 'Höchstens 31 Tage auf einmal.' } }
        const res = await fetchData(
          ctx,
          `/api/abgleich?from=${z.von}&to=${z.bis}`
        )
        if (res.ok === false) return { antwort: res.antwort }
        return {
          antwort: abgleichAuswertung(z.beschreibung, unwrap(res.body)),
          quelle: `Abgleich ${z.beschreibung}`,
          ziele: [sug('abgleich')],
        }
      },
    },
    {
      name: 'produkte_suchen',
      description:
        'Sortiment nachschlagen: Name, Kategorie, Preis und Verfügbarkeit von Produkten, die zum Suchbegriff passen (höchstens 8).',
      parameters: {
        type: 'object',
        properties: { suche: { type: 'string', maxLength: 60 } },
        required: ['suche'],
        additionalProperties: false,
      },
      role: 'inhaber',
      endpoints: ['/api/products'],
      statusText: () => 'Schlage im Sortiment nach …',
      async run(args, ctx) {
        const needle = clean(args['suche'], 60).toLowerCase()
        if (needle.length < 2)
          return { antwort: { fehler: 'Der Suchbegriff ist zu kurz.' } }
        const res = await fetchData(ctx, '/api/products')
        if (res.ok === false) return { antwort: res.antwort }
        const all = Array.isArray(obj(res.body)['data'])
          ? (obj(res.body)['data'] as Record<string, unknown>[])
          : []
        const hits = all.filter((p) =>
          `${clean(p['name'])} ${clean(p['category'])}`
            .toLowerCase()
            .includes(needle)
        )
        return {
          antwort: {
            status: hits.length ? 'ok' : 'no-data',
            treffer: hits.length,
            produkte: hits.slice(0, 8).map((p) => ({
              name: clean(p['name']),
              kategorie: clean(p['category']),
              preisText: euro(num(p['price'])),
              verfuegbar: p['available'] !== false,
            })),
          },
          quelle: 'Sortiment',
          ziele: [sug('produkte')],
        }
      },
    },
    {
      name: 'seite_suchen',
      description:
        'Findet Seiten der Verwaltung zu einem Stichwort ("Wo finde ich …?"). Die App zeigt dem Nutzer dann Knöpfe zu den Seiten.',
      parameters: {
        type: 'object',
        properties: { frage: { type: 'string', maxLength: 120 } },
        required: ['frage'],
        additionalProperties: false,
      },
      role: 'inhaber',
      endpoints: [],
      statusText: () => 'Suche passende Seiten …',
      async run(args) {
        const hits = zieleCore.searchZiele(
          clean(args['frage'], 120),
          3
        ) as Array<{
          id: string
          label: string
          beschreibung: string
        }>
        return {
          antwort: {
            status: hits.length ? 'ok' : 'no-data',
            seiten: hits.map((h) => ({
              name: h.label,
              inhalt: h.beschreibung,
            })),
          },
          ziele: hits.map((h) => sug(h.id)),
        }
      },
    },
  ]
  return tools
}

function zraumLength(range: { von: string; bis: string }): number {
  return zeitraumCore.diffDays(range.bis, range.von) + 1
}

/** ISO-Woche (`JJJJ-Www`) des Montags `monday`. */
export function isoWeek(monday: string): string {
  const date = new Date(`${monday}T00:00:00Z`)
  const thursday = new Date(date)
  thursday.setUTCDate(date.getUTCDate() + 3)
  const year = thursday.getUTCFullYear()
  const jan4 = new Date(Date.UTC(year, 0, 4))
  const week1 = new Date(jan4)
  week1.setUTCDate(jan4.getUTCDate() - ((jan4.getUTCDay() + 6) % 7))
  const week =
    Math.round((date.getTime() - week1.getTime()) / (7 * 86400000)) + 1
  return `${year}-W${String(week).padStart(2, '0')}`
}

/* --------------------------------------------------- Ergebnis-Formen */

function vorbestellungenTag(
  datum: string,
  data: Record<string, unknown>
): Record<string, unknown> {
  const summary = obj(data['summary'])
  const items = limited<Record<string, unknown>>(data['items'], 25)
  const count = num(data['preorderCount']) ?? num(summary['count']) ?? 0
  if (count === 0)
    return { datum, status: 'ok', bestellungen: 0, positionen: [] }
  return {
    datum,
    status: 'ok',
    bestellungen: count,
    nachStatus: summary['byStatus'],
    nachKanal: summary['byChannel'],
    summeText: euro(num(summary['total'])),
    positionen: items.items.map((p) => ({
      name: clean(p['name']),
      variante: p['variant'] ? clean(p['variant']) : undefined,
      einheit: clean(p['unit'], 20),
      menge: num(p['quantity']),
    })),
    hinweis:
      items.gesamt > items.items.length
        ? `${items.gesamt} Positionen, hier die ersten ${items.items.length}.`
        : undefined,
  }
}

function backzettelAntwort(
  z: ZeitResult,
  day: Record<string, unknown>,
  art: 'backzettel' | 'backliste'
): Record<string, unknown> {
  const status = day['status']
  if (status !== 'draft' && status !== 'confirmed' && status !== 'ok') {
    return {
      datum: z.von,
      wochentag: z.wochentag,
      status: typeof status === 'string' ? status : 'no-data',
      hinweis:
        status === 'ruhetag' || status === 'geschlossen'
          ? 'An diesem Tag wird nicht gebacken.'
          : 'Für diesen Tag liegt kein Backzettel vor.',
    }
  }
  const sections = Array.isArray(day['sections'])
    ? (day['sections'] as Record<string, unknown>[])
    : []
  let lines = 0
  const out = sections.slice(0, 12).map((section) => {
    const list = limited<Record<string, unknown>>(section['lines'], 30)
    lines += list.gesamt
    return {
      bereich: clean(section['label']),
      posten: list.items
        .map((line) => ({
          name: clean(
            line['variantLabel']
              ? `${clean(line['name'])} ${clean(line['variantLabel'])}`
              : line['name']
          ),
          menge: num(line['total']) ?? num(line['qty']),
          einheit: clean(line['unit'], 20) || undefined,
        }))
        .filter((line) => line.menge !== null && line.menge !== 0),
    }
  })
  return {
    datum: z.von,
    wochentag: z.wochentag,
    status: 'ok',
    freigegeben: art === 'backzettel' ? status === 'confirmed' : undefined,
    postenGesamt: lines,
    bereiche: out.filter((s) => s.posten.length > 0),
  }
}

function anwesend(data: Record<string, unknown>): Record<string, unknown> {
  const status = data['status']
  if (status === 'no-config')
    return {
      status: 'no-config',
      hinweis:
        'Die Zeiterfassung ist nicht verbunden; wer da ist, lässt sich nicht sagen.',
    }
  const people = limited<Record<string, unknown>>(data['people'], 20)
  return {
    status: status === 'error' ? 'fehler' : 'ok',
    stand: data['stand'],
    veraltet: Boolean(data['stale']),
    nichtLesbar: num(data['unreadable']) ?? 0,
    anwesend: people.items.map((p) => ({
      name: clean(p['name']),
      zustand: p['state'] === 'in_pause' ? 'in der Pause' : 'da',
      seit: p['since'],
      gearbeitetMinuten: num(p['workedMinutes']),
      gehenVergessen: Boolean(p['forgotten']),
    })),
    hinweis:
      people.items.length === 0 && status === 'ok'
        ? 'Zurzeit ist niemand eingestempelt.'
        : undefined,
  }
}

function dienstplan(data: Record<string, unknown>): Record<string, unknown> {
  const employees = new Map<number, { name: string; bereich: string }>()
  for (const e of Array.isArray(data['employees']) ? data['employees'] : []) {
    const emp = obj(e)
    const id = num(emp['id'])
    if (id !== null)
      employees.set(id, {
        name: clean(emp['displayName']),
        bereich: clean(emp['area'], 20),
      })
  }
  const who = (id: unknown) => employees.get(Number(id))?.name ?? 'unbekannt'
  const shifts = limited<Record<string, unknown>>(data['shifts'], 80)
  const absences = limited<Record<string, unknown>>(data['absences'], 40)
  const days = (Array.isArray(data['days']) ? data['days'] : [])
    .map(obj)
    .filter((d) => d['closed'])
    .map((d) => ({
      datum: d['date'],
      grund: clean(d['holidayName'] ?? d['kindLabel'], 40),
    }))
  return {
    status: 'ok',
    schichten: shifts.items.map((s) => ({
      datum: s['date'],
      name: who(s['employeeId']),
      von: s['startTime'],
      bis: s['endTime'],
    })),
    abwesenheiten: absences.items.map((a) => ({
      name: who(a['employeeId']),
      // Gesundheit/Gründe gehen nie an das Modell: nur „Urlaub“, sonst „abwesend“
      art: a['type'] === 'urlaub' ? 'Urlaub' : 'abwesend',
      von: a['startDate'],
      bis: a['endDate'],
      halberTag: Boolean(a['halfDay']),
    })),
    geschlosseneTage: days,
    hinweis:
      shifts.gesamt > shifts.items.length
        ? `${shifts.gesamt} Schichten, hier die ersten ${shifts.items.length}.`
        : undefined,
  }
}

function kennzahlen(data: Record<string, unknown>): Record<string, unknown> {
  const tiles = (Array.isArray(data['kacheln']) ? data['kacheln'] : []).map(obj)
  return {
    status: 'ok',
    woche: data['week'],
    von: data['von'],
    bis: data['bis'],
    kennzahlen: tiles.map((tile) => {
      const prev = obj(tile['vorwoche'])
      const value = num(tile['wert'])
      return {
        name: clean(tile['titel']),
        einheit: clean(tile['einheit'], 12),
        wert: value,
        wertText: tile['einheit'] === 'EUR' ? euro(value) : undefined,
        status: tile['status'],
        vorwoche: {
          woche: prev['week'],
          wert: num(prev['wert']),
          veraenderungProzent: num(prev['differenz_prozent']),
          fehlt: prev['fehlt'] ? clean(prev['fehlt'], 120) : undefined,
        },
        fehlt: tile['fehlt'] ? clean(tile['fehlt'], 120) : undefined,
        hinweis: tile['hinweis'] ? clean(tile['hinweis'], 120) : undefined,
      }
    }),
  }
}

/** Nur diese Felder aus `source`; Zahlen als Zahlen, Text gekürzt. */
function pick(
  source: Record<string, unknown>,
  numbers: readonly string[],
  texts: readonly string[] = []
): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  for (const key of numbers) out[key] = num(source[key])
  for (const key of texts)
    out[key] = source[key] == null ? null : clean(source[key], 60)
  return out
}

/** Die Zähler (nur Zahlenfelder, feste Liste). */
const REST_ZAEHLER = [
  'days',
  'counted',
  'partial',
  'notCounted',
  'noBackzettel',
  'ruhetag',
  'geschlossen',
  'future',
] as const
const ABGLEICH_ZAEHLER = [
  'days',
  'bakeDays',
  'confirmed',
  'planned',
  'noReport',
  'restCounted',
  'restPartial',
  'restNotCounted',
  'ruhetag',
  'geschlossen',
] as const
const SIGNALE = ['pruefen', 'auffaellig', 'ok', 'ohneAmpel'] as const

function auswertungKopf(
  zeitraum: string,
  data: Record<string, unknown>,
  gesamt: number
) {
  const configStatus = data['configStatus']
  return {
    zeitraum,
    status: configStatus === 'no-config' ? 'no-config' : 'ok',
    hinweis:
      configStatus === 'no-config'
        ? 'Die Backzettel-Stammdaten fehlen; es gibt keine Auswertung.'
        : gesamt === 0
        ? 'Für diesen Zeitraum liegt keine Auswertung vor.'
        : undefined,
  }
}

/** Rest am Abend: Zähler, Summen je Einheit und die ersten Posten. */
function restAuswertung(
  zeitraum: string,
  data: Record<string, unknown>
): Record<string, unknown> {
  const items = limited<Record<string, unknown>>(data['items'], 12)
  const totals = limited<Record<string, unknown>>(data['totals'], 6)
  return {
    ...auswertungKopf(zeitraum, data, items.gesamt),
    tage: pick(obj(data['counts']), REST_ZAEHLER),
    summen: totals.items.map((t) =>
      pick(t, ['items', 'baked', 'cap', 'shopBaked', 'rest', 'rate'], ['unit'])
    ),
    posten: items.items.map((i) =>
      pick(
        i,
        [
          'days',
          'baked',
          'cap',
          'shopBaked',
          'rest',
          'rate',
          'sold',
          'uncountedDays',
        ],
        ['name', 'sectionLabel', 'unit']
      )
    ),
    postenGesamt: items.gesamt,
  }
}

/** Abgleich Produktion und Kasse: Zähler, Ampeln und die ersten Posten. */
function abgleichAuswertung(
  zeitraum: string,
  data: Record<string, unknown>
): Record<string, unknown> {
  const items = limited<Record<string, unknown>>(data['items'], 12)
  return {
    ...auswertungKopf(zeitraum, data, items.gesamt),
    tage: pick(obj(data['counts']), ABGLEICH_ZAEHLER),
    ampeln: pick(obj(data['signals']), SIGNALE),
    posten: items.items.map((i) => ({
      ...pick(
        i,
        [
          'days',
          'comparableDays',
          'baked',
          'cap',
          'shopBaked',
          'sold',
          'rest',
          'unexplained',
          'rate',
        ],
        ['name', 'sizeLabel', 'unit', 'status', 'ampel', 'direction']
      ),
      zuViel: i['overproduction'] === true ? true : undefined,
    })),
    postenGesamt: items.gesamt,
  }
}

/* ----------------------------------------------------- Tagesübersicht */

/** Mehrere Quellen zu einem Tag. Jeder Block trägt seinen eigenen Status. */
export async function tagesuebersicht(
  ctx: ToolContext,
  datum: string
): Promise<Record<string, unknown>> {
  const weekday = zeitraumCore.weekdayName(datum)
  const isToday = datum === ctx.today
  const kasse = await kasseSumme(ctx, datum, datum, false)
  const pre = await fetchData(ctx, `/api/preorders/sums?date=${datum}`)
  const inbox = await fetchData(ctx, '/api/eingang?status=neu')
  const bz = await fetchData(ctx, `/api/backzettel/${datum}`)
  const plan = await fetchData(ctx, `/api/dienstplan?from=${datum}&to=${datum}`)
  const present = isToday
    ? await fetchData(ctx, '/api/dienstplan/zeiterfassung/anwesend')
    : null

  const bzData = bz.ok ? unwrap(bz.body) : {}
  const bzStatus = bz.ok ? bzData['status'] : 'fehler'
  return {
    datum,
    wochentag: weekday,
    heute: isToday,
    kasse: kasse.ok
      ? kasseAntwort(kasse.summe)
      : { status: 'fehler', hinweis: 'Nicht lesbar.' },
    vorbestellungen: pre.ok
      ? vorbestellungenTag(datum, unwrap(pre.body))
      : { status: 'fehler', hinweis: 'Nicht lesbar.' },
    whatsappEingang: inbox.ok
      ? {
          status: 'ok',
          offen: limited(obj(inbox.body)['data'], 1).gesamt,
        }
      : { status: 'fehler', hinweis: 'Nicht lesbar.' },
    backzettel: bz.ok
      ? {
          status:
            bzStatus === 'draft' || bzStatus === 'confirmed'
              ? 'ok'
              : typeof bzStatus === 'string'
              ? bzStatus
              : 'no-data',
          freigegeben: bzStatus === 'confirmed',
          hinweis:
            bzStatus === 'draft'
              ? 'Der Backzettel ist noch nicht freigegeben.'
              : bzStatus === 'no-config'
              ? 'Die Backzettel-Stammdaten fehlen.'
              : undefined,
        }
      : { status: 'fehler', hinweis: 'Nicht lesbar.' },
    dienstplan: plan.ok
      ? dienstplan(unwrap(plan.body))
      : { status: 'fehler', hinweis: 'Nicht lesbar.' },
    ...(present
      ? {
          werIstDa: present.ok
            ? anwesend(unwrap(present.body))
            : { status: 'fehler', hinweis: 'Nicht lesbar.' },
        }
      : {}),
  }
}

/* ---------------------------------------------------------- Werkzeugkasten */

const MAX_ARGS_CHARS = 1500

export function createToolbox(context: {
  data: DataSource
  today: string
}): AssistentToolbox {
  const tools = buildTools()
  const byName = new Map(tools.map((tool) => [tool.name, tool]))
  return {
    tools,
    find: (name) => byName.get(name),
    async run(name, rawArguments, signal) {
      const tool = byName.get(name)
      if (!tool)
        return {
          antwort: {
            fehler: 'Dieses Werkzeug gibt es nicht.',
            erlaubt: tools.map((t) => t.name),
          },
        }
      if (rawArguments.length > MAX_ARGS_CHARS)
        return { antwort: { fehler: 'Die Argumente sind zu lang.' } }
      let args: unknown = {}
      if (rawArguments.trim() !== '') {
        try {
          args = JSON.parse(rawArguments)
        } catch {
          return {
            antwort: { fehler: 'Die Argumente sind kein gültiges JSON.' },
          }
        }
      }
      const error = validateArgs(tool.parameters as Schema, args)
      if (error) return { antwort: { fehler: error } }
      try {
        const outcome = await tool.run(args as Record<string, unknown>, {
          ...context,
          signal,
        })
        return { ...outcome, antwort: redact(outcome.antwort) }
      } catch {
        return { antwort: FEHLER_DATEN }
      }
    },
  }
}

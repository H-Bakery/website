// Einmaliger, manueller Abruf synthetischer Prüffälle für 2026.
import { writeFile } from 'node:fs/promises'
import { setTimeout as pause } from 'node:timers/promises'

const rechnerVersion = '2026Version1'
const endpoint = `https://www.bmf-steuerrechner.de/interface/${rechnerVersion}.xhtml`
const code = 'LSt2026ext'
const cases = {
  'klasse-i-standard': { STKL: 1, RE4: 250000, PVZ: 1 },
  'klasse-ii-kind': { STKL: 2, RE4: 364321, ZKF: 0.5, R: 1, KVZ: 1.5 },
  'klasse-iii-kind': { STKL: 3, RE4: 413210, ZKF: 1, R: 1 },
  'klasse-iv': { STKL: 4, RE4: 391234, R: 1 },
  'klasse-iv-faktor': {
    STKL: 4,
    RE4: 478965,
    af: 1,
    f: 0.912,
    ZKF: 2.5,
    R: 1,
    KVZ: 3.5,
    PVA: 1,
    LZZFREIB: 12345,
  },
  'klasse-iv-kleiner-faktor': { STKL: 4, RE4: 315678, af: 1, f: 0.009 },
  'klasse-v': { STKL: 5, RE4: 278950, R: 1 },
  'klasse-vi': { STKL: 6, RE4: 176543, R: 1 },
  'pv-abschlag-zwei': { STKL: 1, RE4: 436543, PVA: 2, R: 1 },
  'pv-abschlag-drei': { STKL: 1, RE4: 523456, PVA: 3 },
  'pv-abschlag-vier': { STKL: 3, RE4: 546321, PVA: 4, R: 1 },
  'ueber-kv-bbg': { STKL: 1, RE4: 700000, PVZ: 1, R: 1 },
  'ueber-rv-bbg': { STKL: 1, RE4: 950000, R: 1 },
  'soli-klasse-i': { STKL: 1, RE4: 1723456, R: 1, ZKF: 1 },
  'soli-klasse-iii': { STKL: 3, RE4: 2198765, R: 1, ZKF: 2.5 },
  'minijob-rv-pflichtig': {
    STKL: 6,
    RE4: 55123,
    PKV: 1,
    PKPV: 0,
    ALV: 1,
    KRV: 0,
  },
  'minijob-rv-befreit': {
    STKL: 6,
    RE4: 55123,
    PKV: 1,
    PKPV: 0,
    ALV: 1,
    KRV: 1,
    R: 1,
  },
  midijob: { STKL: 1, RE4: 120345, PVZ: 1 },
  freibetrag: { STKL: 1, RE4: 312345, LZZFREIB: 17845 },
  hinzurechnungsbetrag: { STKL: 5, RE4: 232198, LZZHINZU: 10234 },
  'sonstiger-bezug': {
    STKL: 1,
    RE4: 489012,
    R: 1,
    SONSTB: 225678,
    JRE4: 5868144,
  },
  altersentlastung: { STKL: 1, RE4: 319876, ALTER1: 1, AJAHR: 2026 },
  'privat-mit-zuschuss': {
    STKL: 4,
    RE4: 835432,
    PKV: 1,
    PKPV: 67654,
    PKPVAGZ: 32123,
  },
  versorgungsbezug: {
    STKL: 1,
    RE4: 243567,
    VBEZ: 243567,
    VBEZM: 243567,
    VJAHR: 2022,
  },
}

const outputNames = [
  'BK',
  'BKS',
  'LSTLZZ',
  'SOLZLZZ',
  'SOLZS',
  'STS',
  'VFRB',
  'VFRBS1',
  'VFRBS2',
  'WVFRB',
  'WVFRBO',
  'WVFRBM',
]
const fixture = {
  abrufdatum: new Date().toISOString().slice(0, 10),
  rechnerVersion,
  urlMuster: `${endpoint}?code=${code}&<PAP-Eingaben>`,
  jahr: '',
  faelle: [],
}

for (const [name, overrides] of Object.entries(cases)) {
  if (fixture.faelle.length) await pause(1100)

  const eingaben = { LZZ: 2, R: 0, KVZ: 2.9, ...overrides }
  const url = new URL(endpoint)
  url.search = new URLSearchParams({ code, ...eingaben }).toString()
  const response = await fetch(url, {
    headers: { 'User-Agent': 'PAP-Programmtests/1.0' },
    signal: AbortSignal.timeout(20000),
  })
  if (!response.ok) throw new Error(`${name}: HTTP ${response.status}`)

  const xml = await response.text()
  const jahr = /<lohnsteuer\b[^>]*\bjahr="(\d{4})"/.exec(xml)?.[1]
  const ausgaben = Object.fromEntries(
    Array.from(
      xml.matchAll(
        /<ausgabe\s+name="(\w+)"\s+value="(-?\d+(?:\.0+)?)"\s+type="(?:STANDARD|DBA)"\s*\/>/g
      ),
      ([, key, value]) => [key, Number(value)]
    )
  )
  const accepted = Array.from(
    xml.matchAll(
      /<eingabe\s+name="(\w+)"\s+value="[^"]*"\s+status="ok"\s*\/>/g
    ),
    ([, key]) => key.toUpperCase()
  )
  if (
    jahr !== '2026' ||
    outputNames.some((key) => !Number.isSafeInteger(ausgaben[key])) ||
    Object.keys(eingaben).some((key) => !accepted.includes(key.toUpperCase()))
  ) {
    throw new Error(`${name}: unerwartete BMF-Antwort\n${xml.slice(0, 2000)}`)
  }

  fixture.jahr = jahr
  fixture.faelle.push({ name, eingaben, ausgaben })
  console.log(`${name}: ${ausgaben.LSTLZZ} Cent Lohnsteuer`)
}

await writeFile(
  new URL(
    '../../apps/bakery-api/tests/fixtures/lohnsteuer-2026-bmf.json',
    import.meta.url
  ),
  JSON.stringify(fixture, null, 2) + '\n'
)

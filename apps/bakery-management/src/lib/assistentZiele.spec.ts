/**
 * Drift-Test des Assistenten (TASK-096): die Zieltabelle der API
 * (`assistent-ziele.core.js`) darf nur auf Seiten zeigen, die es gibt, die der
 * Inhaber öffnen darf (auch im Pilot), und auf Anker, die im Code stehen.
 */
import * as fs from 'fs'
import * as path from 'path'

import {
  ALL_ANCHORS,
  ASSIST_PARAM,
  isShowableTarget,
  knownAnchor,
  searchTargets,
} from './assistentZiele'
import { isPathAllowedForRole } from './roles'

// eslint-disable-next-line @typescript-eslint/no-var-requires, @nx/enforce-module-boundaries
const core = require('../../../bakery-api/src/services/assistent-ziele.core')

const SRC = path.resolve(__dirname, '..')
const APP = path.join(SRC, 'app')

interface Ziel {
  id: string
  path: string
  anker: string[]
  params: Record<string, string>
}
const ZIELE: Ziel[] = core.ZIELE

/** `/admin/reports/{datum}` → `app/admin/reports/<dynamisch>/page.tsx`. */
function pageExists(urlPath: string): boolean {
  let dir = APP
  for (const segment of urlPath.split('/').filter(Boolean)) {
    const direct = path.join(dir, segment)
    if (!segment.startsWith('{') && fs.existsSync(direct)) {
      dir = direct
      continue
    }
    const dynamic = fs
      .readdirSync(dir, { withFileTypes: true })
      .find((e) => e.isDirectory() && /^\[[^\]]+\]$/.test(e.name))
    if (!dynamic) return false
    dir = path.join(dir, dynamic.name)
  }
  return fs.existsSync(path.join(dir, 'page.tsx'))
}

function sourceFiles(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) return sourceFiles(full)
    return /\.tsx$/.test(entry.name) && !/\.spec\./.test(entry.name)
      ? [full]
      : []
  })
}

describe('Zieltabelle', () => {
  it('jedes Ziel ist eine vorhandene Seite', () => {
    for (const ziel of ZIELE)
      expect([ziel.id, pageExists(ziel.path)]).toEqual([ziel.id, true])
  })

  it('jedes Ziel ist für den Inhaber erlaubt, auch im Pilot und mit persönlicher Sitzung', () => {
    for (const ziel of ZIELE) {
      const concrete = ziel.path
        .replace('{datum}', '2026-03-12')
        .replace('{monat}', '2026-03')
      expect([
        ziel.id,
        isPathAllowedForRole(concrete, 'inhaber', 'personal'),
      ]).toEqual([ziel.id, true])
    }
  })

  it('jeder Anker steht im Code als data-assist-anker', () => {
    const code = sourceFiles(SRC)
      .map((file) => fs.readFileSync(file, 'utf-8'))
      .join('\n')
    for (const anker of ALL_ANCHORS)
      expect([anker, code.includes(`data-assist-anker="${anker}"`)]).toEqual([
        anker,
        true,
      ])
  })

  it('jeder Anker im Code gehört zu einem Ziel (keine toten Anker)', () => {
    const code = sourceFiles(SRC)
      .map((file) => fs.readFileSync(file, 'utf-8'))
      .join('\n')
    const found = [
      ...code.matchAll(/[^[]data-assist-anker="([a-z0-9-]+)"/g),
    ].map((m) => m[1])
    expect(found.length).toBeGreaterThan(0)
    for (const anker of new Set(found))
      expect([anker, ALL_ANCHORS.includes(anker)]).toEqual([anker, true])
  })

  it('Anker und Ziel-IDs sind eindeutig', () => {
    expect(new Set(ALL_ANCHORS).size).toBe(ALL_ANCHORS.length)
    expect(new Set(ZIELE.map((z) => z.id)).size).toBe(ZIELE.length)
  })
})

describe('Anzeige eines Sprungvorschlags', () => {
  const good = `/admin/reports/2026-03-11?${ASSIST_PARAM}=kasse-kennzahlen`

  it('zeigt bekannte Ziele nur dem Inhaber', () => {
    expect(isShowableTarget(good, 'inhaber', 'personal')).toBe(true)
    expect(isShowableTarget(good, 'verkauf', 'personal')).toBe(false)
    expect(isShowableTarget(good, null, null)).toBe(false)
  })

  it('verwirft fremde Pfade, externe Adressen, falsche Parameter und Anker', () => {
    for (const bad of [
      'https://evil.example/admin',
      '//evil.example',
      '/admin/users',
      '/admin/reports/2026-13-40',
      '/admin/reports/2026-03-11?assist=gibt-es-nicht',
      '/admin/reports/2026-03-11?x=1',
      '/admin/finance/monat/abc',
      'javascript:alert(1)',
      42,
      null,
    ])
      expect(isShowableTarget(bad, 'inhaber', 'personal')).toBe(false)
  })

  it('Seitensuche ohne Modell findet passende Ziele', () => {
    const hits = searchTargets('Vorbestellungen', 'inhaber', 'personal')
    expect(hits[0].url).toMatch(/^\/admin\/preorders/)
    // Seiten, die die Rolle selbst nicht öffnen darf, kommen nie als Knopf
    expect(
      searchTargets('Finanzen', 'verkauf', 'personal').filter((z) =>
        z.url.startsWith('/admin/finance')
      )
    ).toEqual([])
  })

  it('knownAnchor kennt nur Anker der Tabelle', () => {
    expect(knownAnchor('wer-ist-da')).toBe('wer-ist-da')
    expect(knownAnchor('<script>')).toBeNull()
    expect(knownAnchor(null)).toBeNull()
  })
})

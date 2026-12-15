/**
 * Die festen Ziele des Assistenten (TASK-096) in der Verwaltung: dieselbe
 * Tabelle wie in der API (`assistent-ziele.core.js`). Die Verwaltung prüft
 * damit jeden Sprungvorschlag noch einmal - Pfad, Parameter und Anker müssen
 * zu einem Ziel gehören, und die Rolle muss die Seite öffnen dürfen.
 */
import { isSafeInternalPath } from './safePath'
import { isPathAllowedForRole, type PilotRole } from './roles'
import type { SessionKind } from './authSession'

export interface AssistentZiel {
  id: string
  label: string
  beschreibung: string
  url: string
  anker: string | null
}

interface ZieleCore {
  ZIELE: ReadonlyArray<{ id: string; anker: readonly string[]; path: string }>
  matchZielUrl(url: string): { ok: boolean; id?: string; anker?: string | null }
  searchZiele(query: string, limit?: number): AssistentZiel[]
}

// eslint-disable-next-line @typescript-eslint/no-var-requires, @nx/enforce-module-boundaries
const core: ZieleCore = require('../../../bakery-api/src/services/assistent-ziele.core')

export const ASSIST_PARAM = 'assist'

/** Alle Anker, die die Tabelle kennt (für Tests und die Hervorhebung). */
export const ALL_ANCHORS: readonly string[] = core.ZIELE.flatMap(
  (ziel) => ziel.anker
)

export const ZIEL_PATHS: readonly string[] = core.ZIELE.map((ziel) => ziel.path)

/** Darf dieser Vorschlag als Knopf erscheinen? */
export function isShowableTarget(
  url: unknown,
  role: PilotRole | null,
  sessionKind: SessionKind | null
): url is string {
  if (!role || !isSafeInternalPath(url)) return false
  if (!core.matchZielUrl(url).ok) return false
  const path = url.split('?')[0]
  return isPathAllowedForRole(path, role, sessionKind)
}

/** Seitensuche ohne Modell. */
export function searchTargets(
  query: string,
  role: PilotRole | null,
  sessionKind: SessionKind | null
): AssistentZiel[] {
  return core
    .searchZiele(query, 5)
    .filter((ziel) => isShowableTarget(ziel.url, role, sessionKind))
}

/** Anker aus `?assist=`, nur wenn die Tabelle ihn kennt. */
export function knownAnchor(value: string | null | undefined): string | null {
  return value && ALL_ANCHORS.includes(value) ? value : null
}

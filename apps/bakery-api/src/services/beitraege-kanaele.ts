/**
 * Kanal-Zustand und Verdrahtung der echten Adapter (TASK-102): bündelt
 * Graph-Client, Medien für Meta über die VM und die beiden Meta-Adapter und
 * beantwortet „verbunden / Token läuft ab am … / nicht eingerichtet“ für die
 * Einstellungen und das Hilfskommando `meta-check`.
 */
import * as fs from 'fs'
import * as path from 'path'

import {
  createFacebookAdapter,
  createInstagramAdapter,
  type MetaAdapterOptions,
} from './beitraege-meta.adapter'
import type { AdapterMap } from './beitraege-adapter'
import { ExternMedien } from './extern-medien'
import {
  ChannelError,
  GraphClient,
  SCOPES_FACEBOOK,
  SCOPES_INSTAGRAM,
  TOKEN_WARN_TAGE,
  inspectToken,
  loadMetaConfig,
  type FetchLike,
  type MetaConfig,
} from './meta/graph'

export type KanalZustand =
  | 'verbunden'
  | 'laeuft_ab'
  | 'abgelaufen'
  | 'nicht_eingerichtet'
  | 'fehler'
  | 'manuell'

export interface KanalStatus {
  kanal: 'whatsapp' | 'instagram' | 'facebook'
  zustand: KanalZustand
  text: string
  /** Ablaufdatum des Tokens (ISO), sonst `null`. */
  ablauf: string | null
  /** Ob der Kanal in den Einstellungen eingeschaltet ist (setzt `kanalStatus`). */
  eingeschaltet?: boolean
}

export interface MetaKanaeleOptions extends MetaAdapterOptions {
  config?: MetaConfig
  fetch?: FetchLike
  extern?: ExternMedien
  now?: () => Date
}

const CACHE_MS = 5 * 60 * 1000

function datumDe(d: Date): string {
  return new Intl.DateTimeFormat('de-DE', {
    timeZone: 'Europe/Berlin',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).format(d)
}

function lesbarFuerAndere(file: string | null): boolean {
  if (!file) return false
  try {
    return (fs.statSync(file).mode & 0o007) !== 0
  } catch {
    return false
  }
}

export class MetaKanaele {
  readonly client: GraphClient
  readonly extern: ExternMedien
  private readonly now: () => Date
  private readonly cache = new Map<string, { at: number; value: KanalStatus }>()
  private lastFresh = 0

  constructor(private readonly options: MetaKanaeleOptions = {}) {
    this.now = options.now ?? (() => new Date())
    this.client = new GraphClient(
      options.config ?? loadMetaConfig(),
      options.fetch
    )
    this.extern = options.extern ?? new ExternMedien({ now: this.now })
    // C9: Zugangsdateien dürfen für andere nicht lesbar sein (root:bakery 640).
    for (const file of [
      this.client.cfg.tokenFile,
      this.client.cfg.appSecretFile,
      process.env['EXTERN_SYNC_KEY_FILE']?.trim() ||
        '/etc/bakery/extern-sync.key',
    ]) {
      if (lesbarFuerAndere(file)) {
        console.warn(
          `[WARN] [beitraege] ${path.basename(
            file as string
          )} ist für andere Benutzer lesbar - Rechte auf 640 (root:bakery) setzen.`
        )
      }
    }
  }

  get tageslimit(): number {
    return this.client.cfg.tageslimit
  }

  /** Die echten Adapter für Instagram und Facebook. */
  adapters(): AdapterMap {
    return {
      instagram: createInstagramAdapter(this.client, this.options),
      facebook: createFacebookAdapter(this.client, this.options),
    }
  }

  /**
   * Prüft Token und Konto-ID live (Ergebnis 5 Minuten gemerkt). `fresh`
   * umgeht den Merker; die Drosselung (1x je Minute) prüft der Dienst vorher über `allowFresh()`.
   */
  async status(
    kanal: 'instagram' | 'facebook',
    fresh = false
  ): Promise<KanalStatus> {
    const hit = this.cache.get(kanal)
    const t = this.now().getTime()
    if (!fresh && hit && t - hit.at < CACHE_MS) return hit.value
    const value = await this.check(kanal)
    this.cache.set(kanal, { at: t, value })
    return value
  }

  /** `true`, wenn eine frische Prüfung jetzt erlaubt ist (1x je Minute); merkt sich den Zeitpunkt. */
  allowFresh(): boolean {
    const t = this.now().getTime()
    if (t - this.lastFresh < 60000) return false
    this.lastFresh = t
    return true
  }

  private async check(kanal: 'instagram' | 'facebook'): Promise<KanalStatus> {
    const id =
      kanal === 'instagram'
        ? this.client.cfg.igUserId
        : this.client.cfg.fbPageId
    const idName = kanal === 'instagram' ? 'IG_USER_ID' : 'FB_PAGE_ID'
    if (!this.client.readToken() || !id) {
      return {
        kanal,
        zustand: 'nicht_eingerichtet',
        text: `Nicht eingerichtet (Token-Datei oder ${idName} fehlt).`,
        ablauf: null,
      }
    }
    try {
      const info = await inspectToken(this.client)
      if (!info.gueltig) {
        return {
          kanal,
          zustand: 'abgelaufen',
          text: 'Token abgelaufen oder ungültig - Token erneuern.',
          ablauf: null,
        }
      }
      const base = {
        kanal,
        ablauf: info.ablauf ? info.ablauf.toISOString() : null,
      }
      if (info.ablaufBekannt) {
        const need = kanal === 'instagram' ? SCOPES_INSTAGRAM : SCOPES_FACEBOOK
        const missing = need.filter((s) => !info.scopes.includes(s))
        if (missing.length > 0) {
          return {
            ...base,
            zustand: 'fehler',
            text: `Dem Token fehlen Rechte: ${missing.join(
              ', '
            )} - Token mit allen Rechten neu erzeugen.`,
          }
        }
        if (
          kanal === 'facebook' &&
          info.profileId &&
          info.profileId !== this.client.cfg.fbPageId
        ) {
          return {
            ...base,
            zustand: 'fehler',
            text: 'Das Token gehört zu einer anderen Seite als FB_PAGE_ID - Seiten-Token prüfen.',
          }
        }
      }
      await this.client.call('GET', id, {
        fields: kanal === 'instagram' ? 'username' : 'name',
      })
      if (!info.ablaufBekannt) {
        return {
          ...base,
          zustand: 'verbunden',
          text: 'Verbunden (Ablauf unbekannt - META_APP_ID und META_APP_SECRET_FILE einrichten, um das Ablaufdatum zu sehen).',
        }
      }
      const nowMs = this.now().getTime()
      const zugriff = info.datenzugriffBis
        ? ` Datenzugriff bis ${datumDe(info.datenzugriffBis)}.`
        : ''
      const zugriffTage = info.datenzugriffBis
        ? (info.datenzugriffBis.getTime() - nowMs) / 86400000
        : Infinity
      if (!info.ablauf) {
        return {
          ...base,
          zustand: zugriffTage < TOKEN_WARN_TAGE ? 'laeuft_ab' : 'verbunden',
          text: `Verbunden (Meta meldet keinen Ablauf).${zugriff}`,
        }
      }
      const tage = (info.ablauf.getTime() - nowMs) / 86400000
      const zustand: KanalZustand =
        tage <= 0
          ? 'abgelaufen'
          : tage < TOKEN_WARN_TAGE || zugriffTage < TOKEN_WARN_TAGE
          ? 'laeuft_ab'
          : 'verbunden'
      return {
        ...base,
        zustand,
        text:
          zustand === 'abgelaufen'
            ? `Token abgelaufen seit ${datumDe(info.ablauf)} - Token erneuern.`
            : `${
                tage < TOKEN_WARN_TAGE
                  ? 'Token läuft bald ab'
                  : 'Verbunden, Token läuft ab'
              } am ${datumDe(info.ablauf)}.${zugriff}`,
      }
    } catch (error) {
      if (error instanceof ChannelError) {
        return {
          kanal,
          zustand: error.kind === 'token' ? 'abgelaufen' : 'fehler',
          text: error.userMessage,
          ablauf: null,
        }
      }
      return {
        kanal,
        zustand: 'fehler',
        text: 'Prüfung fehlgeschlagen.',
        ablauf: null,
      }
    }
  }
}

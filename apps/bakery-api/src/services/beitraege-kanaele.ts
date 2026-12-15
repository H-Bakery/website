/**
 * Kanal-Zustand und Verdrahtung der echten Adapter (TASK-102): bündelt
 * Graph-Client, öffentliche Medien-Links und die beiden Meta-Adapter und
 * beantwortet „verbunden / Token läuft ab am … / nicht eingerichtet“ für die
 * Einstellungen und das Hilfskommando `meta-check`.
 */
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

export class MetaKanaele {
  readonly client: GraphClient
  readonly extern: ExternMedien
  private readonly now: () => Date
  private readonly cache = new Map<string, { at: number; value: KanalStatus }>()

  constructor(private readonly options: MetaKanaeleOptions = {}) {
    this.now = options.now ?? (() => new Date())
    this.client = new GraphClient(
      options.config ?? loadMetaConfig(),
      options.fetch
    )
    this.extern = options.extern ?? new ExternMedien({ now: this.now })
  }

  get tageslimit(): number {
    return this.client.cfg.tageslimit
  }

  /** Die echten Adapter für Instagram und Facebook. */
  adapters(): AdapterMap {
    return {
      instagram: createInstagramAdapter(this.client, this.extern, this.options),
      facebook: createFacebookAdapter(this.client),
    }
  }

  /** Prüft Token und Konto-ID live (Ergebnis 5 Minuten gemerkt). */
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
      await this.client.call('GET', id, {
        fields: kanal === 'instagram' ? 'username' : 'name',
      })
      if (!info.ablauf) {
        return {
          kanal,
          zustand: 'verbunden',
          text: 'Verbunden (Token läuft nicht ab).',
          ablauf: null,
        }
      }
      const tage = (info.ablauf.getTime() - this.now().getTime()) / 86400000
      const zustand: KanalZustand =
        tage <= 0
          ? 'abgelaufen'
          : tage < TOKEN_WARN_TAGE
          ? 'laeuft_ab'
          : 'verbunden'
      return {
        kanal,
        zustand,
        text:
          zustand === 'abgelaufen'
            ? `Token abgelaufen seit ${datumDe(info.ablauf)} - Token erneuern.`
            : `${
                zustand === 'laeuft_ab'
                  ? 'Token läuft bald ab'
                  : 'Verbunden, Token läuft ab'
              } am ${datumDe(info.ablauf)}.`,
        ablauf: info.ablauf.toISOString(),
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

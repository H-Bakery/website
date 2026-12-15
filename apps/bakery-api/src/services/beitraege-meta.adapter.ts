/**
 * Kanal-Adapter für Instagram und die Facebook-Seite (TASK-102, Graph API).
 * Gleiche Schnittstelle wie der Test-Adapter (`beitraege-adapter.ts`).
 *
 * Instagram (Content Publishing): Container anlegen → Status abfragen bis
 * `FINISHED` → `media_publish`. Meta holt die Medien selbst von einer
 * öffentlichen URL (`ExternMedien.oeffentlicheMedienUrl`); ohne öffentlichen
 * Zugang wird nichts gepostet. Facebook: Text über `/feed`, Foto/Video als
 * Datei-Upload (keine öffentliche URL nötig).
 *
 * Fehler sind `ChannelError` mit deutschem Text; Tokenablauf (Code 190) wird
 * erkannt und mit dem Hinweis „Token erneuern“ gemeldet.
 */
import * as fs from 'fs'
import * as path from 'path'

import type {
  ChannelAdapter,
  PublishInput,
  PublishOutput,
} from './beitraege-adapter'
import type { ExternMedien } from './extern-medien'
import { ADAPTER_BUDGET_MS, ChannelError, GraphClient } from './meta/graph'

export interface MetaAdapterOptions {
  /** Pause zwischen zwei Statusabfragen (Tests: 0). */
  pollMs?: number
  /** Zeit, die ein Versuch höchstens arbeitet (Standard 90 s, der Job bricht nach 2 min ab). */
  budgetMs?: number
  sleep?: (ms: number) => Promise<void>
  /** Uhr für das Zeitbudget (Tests). */
  clock?: () => number
}

const defaultSleep = (ms: number) =>
  new Promise<void>((resolve) => setTimeout(resolve, ms))

function mediaTypeOf(m: PublishInput['medien'][number]): 'bild' | 'video' {
  return m.typ === 'video' ? 'video' : 'bild'
}

/** Was von einem Instagram-Versuch zu merken ist (im Kanalergebnis gespeichert). */
interface InstagramZustand {
  kinder?: string[]
  containerId?: string
}

function readZustand(raw: unknown): InstagramZustand {
  const z = (raw ?? {}) as Record<string, unknown>
  const text = (v: unknown) =>
    typeof v === 'string' && /^\d{1,40}$/.test(v) ? v : undefined
  return {
    containerId: text(z['containerId']),
    kinder: Array.isArray(z['kinder'])
      ? z['kinder'].map(text).filter((v): v is string => !!v)
      : undefined,
  }
}

/**
 * Ein Versuch arbeitet höchstens `budgetMs` (Standard 90 s) und höchstens eine
 * Anfrage (25 s) darüber - zusammen unter dem 2-Minuten-Limit des Jobs. Ist
 * ein Video dann noch nicht verarbeitet, bleibt die Container-ID im
 * Kanalergebnis (`zustand`); „erneut“ macht dort weiter, ohne neu anzulegen
 * oder doppelt zu veröffentlichen (auch nach einem Neustart).
 */
export function createInstagramAdapter(
  client: GraphClient,
  extern: Pick<ExternMedien, 'oeffentlicheMedienUrl'>,
  options: MetaAdapterOptions = {}
): ChannelAdapter {
  const sleep = options.sleep ?? defaultSleep
  const pollMs = options.pollMs ?? 5000
  const budgetMs = options.budgetMs ?? ADAPTER_BUDGET_MS
  const clock = options.clock ?? Date.now

  return {
    name: 'instagram',
    async publish(input: PublishInput): Promise<PublishOutput> {
      const igId = client.cfg.igUserId
      if (!client.readToken() || !igId) {
        throw new ChannelError(
          'Instagram ist nicht eingerichtet (Token-Datei oder IG_USER_ID fehlt).',
          'konfiguration'
        )
      }
      if (input.medien.length === 0) {
        throw new ChannelError(
          'Instagram braucht ein Foto oder Video - der Beitrag hat keins.',
          'medium'
        )
      }
      const urlOf = (id: number): string => {
        const url = extern.oeffentlicheMedienUrl(id)
        if (!url) {
          throw new ChannelError(
            'Öffentlicher Zugang fehlt (EXTERN_BASIS_URL ist nicht gesetzt) - Instagram kann die Medien nicht abrufen.',
            'konfiguration'
          )
        }
        return url
      }
      const deadline = clock() + budgetMs
      const zustand = readZustand(input.fortsetzen)

      async function waitFinished(containerId: string): Promise<string> {
        for (;;) {
          const out = await client.call<{ status_code?: string }>(
            'GET',
            containerId,
            { fields: 'status_code' }
          )
          const code = out.status_code
          if (code === 'FINISHED' || code === 'PUBLISHED') return code
          if (code === 'ERROR' || code === 'EXPIRED') {
            throw new ChannelError(
              'Instagram konnte das Medium nicht verarbeiten (Format, Länge oder Größe prüfen).',
              'medium',
              {} // Container ist tot: beim nächsten Versuch neu anlegen
            )
          }
          if (clock() + pollMs >= deadline) {
            throw new ChannelError(
              'Instagram verarbeitet das Medium noch - in einigen Minuten „erneut“ drücken.',
              'medium'
            )
          }
          await sleep(pollMs)
        }
      }

      async function run(): Promise<PublishOutput> {
        const story = input.art === 'story'
        const first = input.medien[0]
        const caption = input.text

        if (!zustand.containerId) {
          if (input.medien.length > 1 && !story) {
            if (!input.medien.every((m) => mediaTypeOf(m) === 'bild')) {
              throw new ChannelError(
                'Instagram: mehrere Medien nur als Bilder (Karussell) möglich.',
                'medium'
              )
            }
            if (
              !zustand.kinder ||
              zustand.kinder.length !== input.medien.length
            ) {
              zustand.kinder = []
              for (const m of input.medien) {
                const child = await client.call<{ id: string }>(
                  'POST',
                  `${igId}/media`,
                  { image_url: urlOf(m.id), is_carousel_item: 'true' }
                )
                zustand.kinder.push(child.id)
              }
            }
            for (const id of zustand.kinder) await waitFinished(id)
            const c = await client.call<{ id: string }>(
              'POST',
              `${igId}/media`,
              {
                media_type: 'CAROUSEL',
                children: zustand.kinder.join(','),
                caption,
              }
            )
            zustand.containerId = c.id
          } else if (mediaTypeOf(first) === 'video') {
            const c = await client.call<{ id: string }>(
              'POST',
              `${igId}/media`,
              story
                ? { media_type: 'STORIES', video_url: urlOf(first.id) }
                : { media_type: 'REELS', video_url: urlOf(first.id), caption }
            )
            zustand.containerId = c.id
          } else {
            const c = await client.call<{ id: string }>(
              'POST',
              `${igId}/media`,
              story
                ? { media_type: 'STORIES', image_url: urlOf(first.id) }
                : { image_url: urlOf(first.id), caption }
            )
            zustand.containerId = c.id
          }
        }
        const containerId = zustand.containerId
        if ((await waitFinished(containerId)) === 'PUBLISHED') {
          // Schon veröffentlicht (frühere Antwort ging verloren): nicht noch einmal.
          return {}
        }
        const published = await client.call<{ id: string }>(
          'POST',
          `${igId}/media_publish`,
          { creation_id: containerId }
        )
        try {
          const info = await client.call<{ permalink?: string }>(
            'GET',
            published.id,
            { fields: 'permalink' }
          )
          return info.permalink ? { link: info.permalink } : {}
        } catch {
          return {} // veröffentlicht ist veröffentlicht
        }
      }

      try {
        return await run()
      } catch (error) {
        // Was schon angelegt ist, gehört ins Kanalergebnis (nächster Versuch).
        if (
          error instanceof ChannelError &&
          !error.zustand &&
          (zustand.containerId || zustand.kinder?.length)
        ) {
          throw new ChannelError(error.userMessage, error.kind, {
            ...(zustand.containerId
              ? { containerId: zustand.containerId }
              : {}),
            ...(zustand.kinder?.length ? { kinder: zustand.kinder } : {}),
          })
        }
        throw error
      }
    },
  }
}

function fileForm(file: string, mime: string, field: string): FormData {
  const form = new FormData()
  const data = fs.readFileSync(file)
  form.append(
    field,
    new Blob([new Uint8Array(data)], { type: mime }),
    path.basename(file)
  )
  return form
}

export function createFacebookAdapter(client: GraphClient): ChannelAdapter {
  return {
    name: 'facebook',
    async publish(input: PublishInput): Promise<PublishOutput> {
      const pageId = client.cfg.fbPageId
      if (!client.readToken() || !pageId) {
        throw new ChannelError(
          'Facebook ist nicht eingerichtet (Token-Datei oder FB_PAGE_ID fehlt).',
          'konfiguration'
        )
      }
      const fileOf = (m: PublishInput['medien'][number]) => {
        if (!fs.existsSync(m.pfad)) {
          throw new ChannelError('Die Mediendatei fehlt.', 'medium')
        }
        return m.pfad
      }
      const permalink = (id: string) => `https://www.facebook.com/${id}`
      const { medien, text } = input

      if (medien.length === 0) {
        const out = await client.call<{ id: string }>(
          'POST',
          `${pageId}/feed`,
          {
            message: text,
          }
        )
        return { link: permalink(out.id) }
      }
      const videos = medien.filter((m) => mediaTypeOf(m) === 'video')
      if (videos.length > 0) {
        if (medien.length > 1) {
          throw new ChannelError(
            'Facebook: ein Video lässt sich nicht mit weiteren Medien mischen.',
            'medium'
          )
        }
        const out = await client.call<{ id: string }>(
          'POST',
          `${pageId}/videos`,
          { description: text },
          { form: fileForm(fileOf(medien[0]), medien[0].mime, 'source') }
        )
        return { link: permalink(out.id) }
      }
      if (medien.length === 1) {
        const out = await client.call<{ id: string; post_id?: string }>(
          'POST',
          `${pageId}/photos`,
          { caption: text },
          { form: fileForm(fileOf(medien[0]), medien[0].mime, 'source') }
        )
        return { link: permalink(out.post_id ?? out.id) }
      }
      // Mehrere Bilder: unveröffentlicht hochladen, dann ein Beitrag mit allen.
      const attached: Record<string, string> = {}
      for (const [i, m] of medien.entries()) {
        const up = await client.call<{ id: string }>(
          'POST',
          `${pageId}/photos`,
          { published: 'false' },
          { form: fileForm(fileOf(m), m.mime, 'source') }
        )
        attached[`attached_media[${i}]`] = JSON.stringify({ media_fbid: up.id })
      }
      const out = await client.call<{ id: string }>('POST', `${pageId}/feed`, {
        message: text,
        ...attached,
      })
      return { link: permalink(out.id) }
    },
  }
}

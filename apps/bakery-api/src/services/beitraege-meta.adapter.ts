/**
 * Kanal-Adapter für Instagram und die Facebook-Seite (TASK-102, Graph API).
 * Gleiche Schnittstelle wie der Test-Adapter (`beitraege-adapter.ts`).
 *
 * Instagram (Content Publishing): Container anlegen → Status abfragen bis
 * `FINISHED` → `media_publish`. Meta holt die Medien selbst von einer
 * öffentlichen URL auf der VM (`input.medienUrls`, vom Dienst vor dem Adapter
 * hochgeladen, TASK-111 T5); ohne öffentlichen Zugang wird nichts gepostet. Bilder werden vorher
 * zugeschnitten/umgewandelt (`beitraege-bild.ts`). Facebook: Text über
 * `/feed`, Foto als Datei-Upload, Video bevorzugt per `file_url` (URL der VM), sonst Upload an `graph-video`.
 *
 * Zeit: ein Versuch arbeitet höchstens `ADAPTER_BUDGET_MS`; was bis dahin
 * angelegt ist (Container-ID), steht über `merke` sofort im Kanalergebnis.
 * Fehler sind `ChannelError` mit deutschem Text (Token-Ablauf → „Token erneuern“).
 */
import * as fs from 'fs'
import * as path from 'path'

import type {
  ChannelAdapter,
  PublishInput,
  PublishOutput,
} from './beitraege-adapter'
import {
  ADAPTER_BUDGET_MS,
  ChannelError,
  GRAPH_VIDEO_HOST,
  GraphClient,
  PUBLISH_RESERVE_MS,
  UPLOAD_TIMEOUT_MS,
} from './meta/graph'

export interface MetaAdapterOptions {
  /** Pause zwischen zwei Statusabfragen (Tests: 0). */
  pollMs?: number
  /** Zeit, die ein Versuch höchstens arbeitet (Standard 90 s, der Job bricht nach 2 min ab). */
  budgetMs?: number
  sleep?: (ms: number) => Promise<void>
  /** Uhr für das Zeitbudget (Tests). */
  clock?: () => number
}

/** Platz, den eine einzelne Anfrage im Budget braucht (Zeitlimit + Reserve). */
const REQUEST_ROOM = PUBLISH_RESERVE_MS

const defaultSleep = (ms: number) =>
  new Promise<void>((resolve) => setTimeout(resolve, ms))

type Medium = PublishInput['medien'][number]

function mediaTypeOf(m: Medium): 'bild' | 'video' {
  return m.typ === 'video' ? 'video' : 'bild'
}

/** Nur Ziffern-IDs aus dem gespeicherten Zustand übernehmen. */
const idText = (v: unknown) =>
  typeof v === 'string' && /^\d{1,40}$/.test(v) ? v : undefined

/** Zustand nur, wenn er zum selben Inhalt gehört (A1). */
function ownState(input: PublishInput): Record<string, unknown> {
  const z = input.fortsetzen
  if (!z || !input.inhaltsHash || z['hash'] !== input.inhaltsHash) return {}
  return z
}

interface InstagramZustand {
  kinder?: string[]
  containerId?: string
}

function readInstagram(raw: Record<string, unknown>): InstagramZustand {
  return {
    containerId: idText(raw['containerId']),
    kinder: Array.isArray(raw['kinder'])
      ? raw['kinder'].map(idText).filter((v): v is string => !!v)
      : undefined,
  }
}

export function createInstagramAdapter(
  client: GraphClient,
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
      const story = input.art === 'story'
      if (story && input.medien.length > 1) {
        throw new ChannelError(
          'Eine Instagram-Story hat genau ein Foto oder Video - bitte nur eins auswählen.',
          'medium'
        )
      }
      const signal = input.signal
      const call = <T>(
        method: 'GET' | 'POST',
        p: string,
        params: Record<string, string | number | undefined> = {}
      ) => client.call<T>(method, p, params, { signal })
      const urlOf = (m: Medium): string => {
        const url = input.medienUrls?.[m.id]
        if (!url) {
          throw new ChannelError(
            'Öffentlicher Zugang fehlt (EXTERN_SYNC, EXTERN_VM_URL oder EXTERN_BASIS_URL ist nicht eingerichtet) - Instagram kann die Medien nicht abrufen.',
            'konfiguration'
          )
        }
        return url
      }
      /** Meta hat die Datei: der Dienst löscht sie auf der VM (Fehler dort sind egal). */
      const abgeholt = async (m: Medium) => {
        try {
          await input.dateiAbgeholt?.(m.id)
        } catch {
          // Der Link läuft nach höchstens einer Stunde von selbst ab.
        }
      }
      const deadline = clock() + budgetMs
      const zustand = readInstagram(ownState(input))
      const snapshot = () => ({
        ...(zustand.containerId ? { containerId: zustand.containerId } : {}),
        ...(zustand.kinder?.length ? { kinder: [...zustand.kinder] } : {}),
      })
      const hold = (msg: string, kind: ChannelError['kind'] = 'medium') =>
        new ChannelError(msg, kind, snapshot())
      const stopped = () => {
        if (signal?.aborted) {
          throw hold('Abgebrochen (Zeitlimit des Auftrags).', 'netz')
        }
      }
      const room = (need: number) => deadline - clock() >= need

      async function waitFinished(containerId: string): Promise<string> {
        for (;;) {
          stopped()
          const out = await call<{ status_code?: string }>('GET', containerId, {
            fields: 'status_code',
          })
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
            throw hold(
              'Instagram verarbeitet das Medium noch - in einigen Minuten „erneut“ drücken.'
            )
          }
          await sleep(pollMs)
        }
      }

      async function run(): Promise<PublishOutput> {
        const first = input.medien[0]
        const caption = input.text

        if (!zustand.containerId) {
          // Bilder vorher umwandeln und prüfen (klare Meldung vor jeder Anfrage).
          for (const m of input.medien) {
            if (mediaTypeOf(m) === 'bild' && input.bildFuer) {
              await input.bildFuer(
                m,
                story ? 'instagram-story' : 'instagram-feed'
              )
            }
          }
          const need = REQUEST_ROOM
          if (input.medien.length > 1) {
            if (!input.medien.every((m) => mediaTypeOf(m) === 'bild')) {
              throw new ChannelError(
                'Instagram: mehrere Medien nur als Bilder (Karussell) möglich.',
                'medium'
              )
            }
            if (
              !zustand.kinder ||
              zustand.kinder.length > input.medien.length
            ) {
              zustand.kinder = []
            }
            for (
              let i = zustand.kinder.length;
              i < input.medien.length;
              i += 1
            ) {
              stopped()
              if (!room(need)) {
                throw hold(
                  'Das Karussell ist noch nicht fertig angelegt - in einigen Minuten „erneut“ drücken.'
                )
              }
              const child = await call<{ id: string }>(
                'POST',
                `${igId}/media`,
                {
                  image_url: urlOf(input.medien[i]),
                  is_carousel_item: 'true',
                }
              )
              zustand.kinder.push(child.id)
              await input.merke?.(snapshot())
            }
            for (const [i, id] of zustand.kinder.entries()) {
              await waitFinished(id)
              if (input.medien[i]) await abgeholt(input.medien[i])
            }
            stopped()
            const c = await call<{ id: string }>('POST', `${igId}/media`, {
              media_type: 'CAROUSEL',
              children: zustand.kinder.join(','),
              caption,
            })
            zustand.containerId = c.id
          } else {
            stopped()
            const video = mediaTypeOf(first) === 'video'
            const params: Record<string, string> = video
              ? story
                ? { media_type: 'STORIES', video_url: urlOf(first) }
                : { media_type: 'REELS', video_url: urlOf(first), caption }
              : story
              ? { media_type: 'STORIES', image_url: urlOf(first) }
              : { image_url: urlOf(first), caption }
            const c = await call<{ id: string }>(
              'POST',
              `${igId}/media`,
              params
            )
            zustand.containerId = c.id
          }
          // Sofort sichern, bevor gewartet wird (Absturz/Zeitlimit).
          await input.merke?.(snapshot())
        }
        const containerId = zustand.containerId
        const fertig = await waitFinished(containerId)
        // Meta hat alles geholt (vor `media_publish`): die Dateien sofort von der VM nehmen.
        for (const m of input.medien) await abgeholt(m)
        if (fertig === 'PUBLISHED') {
          // Schon veröffentlicht (frühere Antwort ging verloren): nicht noch einmal.
          return {}
        }
        // Veröffentlichen nur, wenn die Anfrage noch ins Budget passt.
        stopped()
        if (!room(PUBLISH_RESERVE_MS)) {
          throw hold(
            'Das Zeitbudget ist aufgebraucht, bevor veröffentlicht werden konnte - „erneut“ drücken.'
          )
        }
        // Vor dem endgültigen Aufruf sofort als „unsicher“ merken: kommt keine
        // Antwort, kann der Beitrag trotzdem draußen sein (beim nächsten Versuch
        // fragt der Adapter zuerst den Status des Containers ab, PUBLISHED = fertig).
        await input.merke?.({ ...snapshot(), unsicher: true })
        let published: { id: string }
        try {
          published = await call<{ id: string }>(
            'POST',
            `${igId}/media_publish`,
            { creation_id: containerId }
          )
        } catch (error) {
          if (
            error instanceof ChannelError &&
            (error.kind === 'netz' || error.unklar)
          ) {
            throw new ChannelError(
              `${error.userMessage} Ob der Beitrag trotzdem erschien, wird beim nächsten Versuch geprüft.`,
              'netz',
              { ...snapshot(), unsicher: true }
            )
          }
          throw error
        }
        try {
          const info = await call<{ permalink?: string }>('GET', published.id, {
            fields: 'permalink',
          })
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
          throw new ChannelError(error.userMessage, error.kind, snapshot())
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

/** `/pfad` oder volle URL → volle Facebook-URL. */
function fbLink(raw: unknown): string | undefined {
  if (typeof raw !== 'string' || raw === '') return undefined
  return raw.startsWith('/') ? `https://www.facebook.com${raw}` : raw
}

export function createFacebookAdapter(
  client: GraphClient,
  options: Pick<MetaAdapterOptions, 'clock' | 'budgetMs'> = {}
): ChannelAdapter {
  const clock = options.clock ?? Date.now
  return {
    name: 'facebook',
    timeoutMs(input) {
      // Ein Video-Upload darf länger dauern (unter der Lease von 10 Minuten).
      return input.medien.some((m) => mediaTypeOf(m) === 'video')
        ? UPLOAD_TIMEOUT_MS + 30000
        : undefined
    },
    async publish(input: PublishInput): Promise<PublishOutput> {
      const pageId = client.cfg.fbPageId
      if (!client.readToken() || !pageId) {
        throw new ChannelError(
          'Facebook ist nicht eingerichtet (Token-Datei oder FB_PAGE_ID fehlt).',
          'konfiguration'
        )
      }
      const signal = input.signal
      const { medien, text } = input
      const call = <T>(
        method: 'GET' | 'POST',
        p: string,
        params: Record<string, string | number | undefined> = {},
        opts: { form?: FormData; host?: string; timeoutMs?: number } = {}
      ) => client.call<T>(method, p, params, { ...opts, signal })

      const own = ownState(input)
      const startedAt = clock()

      // Nach einem unklaren Netzfehler zuerst nachsehen, ob der Beitrag doch erschien.
      if (own['unsicher'] === true && typeof own['seit'] === 'number') {
        const found = await findPublished(own['seit'] as number)
        if (found) return found.link ? { link: found.link } : {}
      }

      async function findPublished(
        seit: number
      ): Promise<{ link?: string } | null> {
        const out = await call<{
          data?: { message?: string; permalink_url?: string }[]
        }>('GET', `${pageId}/published_posts`, {
          since: Math.floor((seit - 60000) / 1000),
          fields: 'id,message,created_time,permalink_url',
          limit: 25,
        })
        const hits = (out.data ?? []).filter(
          (p) => (p.message ?? '').trim() === text.trim()
        )
        if (hits.length > 1) {
          // Mehrdeutig: weder als erledigt übernehmen noch noch einmal posten.
          throw new ChannelError(
            'Auf der Seite stehen mehrere gleiche Beiträge - bitte nachsehen, ob dieser schon veröffentlicht ist, und danach „geprüft – nicht veröffentlicht“ bestätigen.',
            'meta',
            { unsicher: true, seit }
          )
        }
        return hits[0] ? { link: fbLink(hits[0].permalink_url) } : null
      }

      const hasVideo = medien.some((m) => mediaTypeOf(m) === 'video')
      const budget =
        options.budgetMs ??
        (hasVideo ? UPLOAD_TIMEOUT_MS + 30000 : ADAPTER_BUDGET_MS)
      let zuvor: Record<string, unknown> | undefined =
        own['unsicher'] === true ? own : undefined

      /**
       * Der endgültige Schreibaufruf. Davor wird `unsicher` sofort gespeichert
       * (überlebt Zeitlimit und Absturz), und es muss noch Zeit übrig sein.
       * Danach: klare Ablehnung → Zustand löschen; unklarer Ausgang (Netz,
       * Zeitlimit, HTTP 5xx, unlesbare Antwort) → `unsicher` bleibt.
       */
      async function senden<T>(fn: () => Promise<T>): Promise<T> {
        if (
          signal?.aborted ||
          budget - (clock() - startedAt) < PUBLISH_RESERVE_MS
        ) {
          throw new ChannelError(
            'Das Zeitbudget ist aufgebraucht, bevor gepostet werden konnte - „erneut“ drücken.',
            'netz',
            zuvor
          )
        }
        const seit = clock()
        const zustand = { unsicher: true, seit }
        await input.merke?.(zustand)
        zuvor = zustand
        try {
          return await fn()
        } catch (error) {
          if (
            error instanceof ChannelError &&
            (error.kind === 'netz' || error.unklar)
          ) {
            throw new ChannelError(
              `${error.userMessage} Ob der Beitrag trotzdem erschien, wird beim nächsten Versuch geprüft.`,
              'netz',
              zustand
            )
          }
          if (error instanceof ChannelError) {
            // Meta hat klar abgelehnt: nichts wurde gepostet.
            throw new ChannelError(error.userMessage, error.kind, {})
          }
          throw error
        }
      }

      async function linkOf(id: string): Promise<string | undefined> {
        try {
          const info = await call<{ permalink_url?: string }>('GET', id, {
            fields: 'permalink_url',
          })
          return fbLink(info.permalink_url)
        } catch {
          return undefined
        }
      }

      const imagePath = async (
        m: Medium
      ): Promise<{ path: string; mime: string }> => {
        if (!fs.existsSync(m.pfad)) {
          throw new ChannelError('Die Mediendatei fehlt.', 'medium')
        }
        if (input.bildFuer) return input.bildFuer(m, 'facebook')
        return { path: m.pfad, mime: m.mime }
      }

      if (medien.length === 0) {
        const out = await senden(() =>
          call<{ id: string }>('POST', `${pageId}/feed`, { message: text })
        )
        const link = await linkOf(out.id)
        return link ? { link } : {}
      }
      const videos = medien.filter((m) => mediaTypeOf(m) === 'video')
      if (videos.length > 0) {
        if (medien.length > 1) {
          throw new ChannelError(
            'Facebook: ein Video lässt sich nicht mit weiteren Medien mischen.',
            'medium'
          )
        }
        const m = medien[0]
        if (!fs.existsSync(m.pfad)) {
          throw new ChannelError('Die Mediendatei fehlt.', 'medium')
        }
        const url = input.medienUrls?.[m.id]
        const out = await senden(() =>
          url
            ? call<{ id: string }>(
                'POST',
                `${pageId}/videos`,
                { file_url: url, description: text },
                { host: GRAPH_VIDEO_HOST }
              )
            : call<{ id: string }>(
                'POST',
                `${pageId}/videos`,
                { description: text },
                {
                  host: GRAPH_VIDEO_HOST,
                  form: fileForm(m.pfad, m.mime, 'source'),
                  timeoutMs: UPLOAD_TIMEOUT_MS,
                }
              )
        )
        // Video-ID zurück: Facebook hat die Datei (Annahme, Design §6; sonst reicht die Stunde).
        if (url) {
          try {
            await input.dateiAbgeholt?.(m.id)
          } catch {
            // egal
          }
        }
        const link = await linkOf(out.id)
        return link ? { link } : {}
      }
      if (medien.length === 1) {
        const f = await imagePath(medien[0])
        const out = await senden(() =>
          call<{ id: string; post_id?: string }>(
            'POST',
            `${pageId}/photos`,
            { caption: text },
            { form: fileForm(f.path, f.mime, 'source') }
          )
        )
        const link = await linkOf(out.post_id ?? out.id)
        return link ? { link } : {}
      }
      // Mehrere Bilder: unveröffentlicht hochladen, dann ein Beitrag mit allen.
      const attached: Record<string, string> = {}
      for (const [i, m] of medien.entries()) {
        const f = await imagePath(m)
        const up = await call<{ id: string }>(
          'POST',
          `${pageId}/photos`,
          { published: 'false' },
          { form: fileForm(f.path, f.mime, 'source') }
        )
        attached[`attached_media[${i}]`] = JSON.stringify({ media_fbid: up.id })
      }
      const out = await senden(() =>
        call<{ id: string }>('POST', `${pageId}/feed`, {
          message: text,
          ...attached,
        })
      )
      const link = await linkOf(out.id)
      return link ? { link } : {}
    },
  }
}

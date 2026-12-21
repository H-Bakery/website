/** Kleiner Client für die Box-API und die öffentliche API der VM (Suite-intern). */
import type { Stack } from './stack'
import { ADMIN } from './stack'

export interface Poll<T> {
  /** Beschreibung für die Fehlermeldung */
  was: string
  /** gibt einen Wert zurück, sobald die Bedingung gilt, sonst `undefined` */
  pruefe: () => Promise<T | undefined>
  /** Frist in ms (Standard 30 s); keine festen Schlafzeiten */
  frist?: number
  /** Zwischen den Versuchen, z. B. um einen Abgleich anzustoßen */
  vorherJeVersuch?: () => Promise<unknown>
}

export async function warteBis<T>({
  was,
  pruefe,
  frist = 30_000,
  vorherJeVersuch,
}: Poll<T>): Promise<T> {
  const ende = Date.now() + frist
  for (;;) {
    if (vorherJeVersuch) await vorherJeVersuch().catch(() => undefined)
    const wert = await pruefe().catch(() => undefined)
    if (wert !== undefined) return wert
    if (Date.now() > ende) throw new Error(`Frist abgelaufen: ${was}`)
    await new Promise((r) => setTimeout(r, 250))
  }
}

export class BoxApi {
  private token = ''
  constructor(private readonly stack: Stack) {}

  async login(): Promise<void> {
    const res = await fetch(`${this.stack.boxUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(ADMIN),
    })
    if (!res.ok) throw new Error(`Box-Anmeldung: ${res.status}`)
    this.token = (await res.json()).data.token
  }

  async call<T = any>(
    method: string,
    path: string,
    body?: unknown,
    erwartet: number[] = [200, 201]
  ): Promise<T> {
    const res = await fetch(`${this.stack.boxUrl}${path}`, {
      method,
      headers: {
        authorization: `Bearer ${this.token}`,
        'content-type': 'application/json',
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
    const text = await res.text()
    if (!erwartet.includes(res.status)) {
      throw new Error(`${method} ${path}: ${res.status} ${text.slice(0, 300)}`)
    }
    return (text ? JSON.parse(text) : null) as T
  }

  /** Einen Abgleich sofort (`POST /api/extern-sync/jetzt`, nur Inhaber). */
  async abgleichen(): Promise<{ ok: boolean }> {
    const res = await this.call<{ data: { ok: boolean } }>(
      'POST',
      '/api/extern-sync/jetzt'
    )
    return res.data
  }

  /** Öffnungszeiten setzen, damit „morgen“ und „heute“ nicht vom Wochentag abhängen. */
  async immerOffen(): Promise<void> {
    const tage: Record<string, { opens: string; closes: string }> = {}
    for (let d = 1; d <= 7; d += 1)
      tage[d] = { opens: '00:00', closes: '23:59' }
    await this.call('PUT', '/api/eingang/einstellungen', {
      oeffnungszeiten: tage,
    })
  }
}

export async function vmGet<T = any>(
  stack: Stack,
  path: string
): Promise<{ status: number; body: T }> {
  const res = await fetch(`${stack.vmUrl}${path}`)
  return { status: res.status, body: (await res.json().catch(() => null)) as T }
}

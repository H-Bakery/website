/**
 * TASK-111 T6: Box ↔ VM ↔ Kunden-App, lokal und mit erfundenen Daten.
 *
 *   A  Karte anlegen → für den nächsten Tag bestellen → Abgleich → Eintrag im
 *      Eingang der Box → „Übernehmen“ (Vorbestellung speichern) → Abgleich →
 *      die App zeigt „Bestätigt“
 *   B  Box gestoppt, die VM hört eine Minute nichts mehr (`BOX_STILL_MIN=1`):
 *      Bestellung für den nächsten Tag geht, für heute `heute_nicht_online`
 *      mit dem deutschen Text → Box wieder an → der Eintrag kommt an
 *
 * Abgleiche stößt die Suite mit `POST /api/extern-sync/jetzt` an (kein 60-s-Takt),
 * gewartet wird mit Fristen, nicht mit festen Pausen. Einzige echte Wartezeit:
 * Szenario B braucht die eine Minute Stille der VM.
 */
import { expect, Page, test } from '@playwright/test'

import { BoxApi, vmGet, warteBis } from './support/box'
import { startStack, Stack } from './support/stack'

test.describe.configure({ mode: 'serial' })

let stack: Stack
let box: BoxApi

test.beforeAll(async () => {
  test.setTimeout(300_000)
  stack = await startStack()
  box = new BoxApi(stack)
  await box.login()
  await box.immerOffen()
  // Sortiment und Öffnungszeiten gehen mit dem ersten Abgleich zur VM
  await warteBis({
    was: 'die VM hat das Sortiment der Box',
    vorherJeVersuch: () => box.abgleichen(),
    pruefe: async () => {
      const r = await vmGet<{ data: unknown[] }>(
        stack,
        '/api/extern/oeffentlich/sortiment'
      )
      return r.status === 200 && r.body.data.length > 0 ? true : undefined
    },
    frist: 60_000,
  })
})

test.afterAll(async () => {
  await stack?.stopAll()
})

const PRODUKT = 'kornbrot-500g'

/** Ein Produkt, das es im synthetischen Katalog gibt (Name für die Knöpfe der App). */
async function produktName(): Promise<string> {
  const r = await vmGet<{ data: { id: string; name: string }[] }>(
    stack,
    '/api/extern/oeffentlich/sortiment'
  )
  const p = r.body.data.find((x) => x.id === PRODUKT)
  if (!p) throw new Error(`${PRODUKT} fehlt im Sortiment der VM`)
  return p.name
}

async function karteAnlegen(page: Page) {
  await page.goto(`${stack.appUrl}/`)
  await page.getByRole('button', { name: /Karte anlegen/ }).click()
  // Die Karte liegt danach im localStorage; die Navigation erscheint
  await expect(page.getByRole('navigation').first()).toBeVisible()
}

/**
 * Bestellt über die Oberfläche. `tag`: 'morgen' = der erste angebotene Tag nach
 * heute (hängt nicht vom Wochentag oder Feiertagen ab), 'heute' = der heutige.
 * Gibt die Bestell-Nr. zurück oder - wenn die VM ablehnt - den Fehlertext.
 */
async function bestelle(
  page: Page,
  tag: 'morgen' | 'heute',
  name: string
): Promise<{
  referenz?: string
  fehler?: string
  status: number
  code?: string
}> {
  // Frisch laden: eine Hash-Navigation allein behielte den Zustand einer früheren Bestellung
  await page.goto('about:blank')
  await page.goto(`${stack.appUrl}/#/bestellen`)
  await page
    .getByRole('button', { name: `${await produktName()}: eins mehr` })
    .click()
  await page.getByRole('button', { name: /Zum Warenkorb/ }).click()

  await page.getByLabel('Name').fill(name)
  await page.getByLabel(/Telefon für Rückfragen/).fill('030 1234567')
  const heute = new Intl.DateTimeFormat('sv-SE', {
    timeZone: 'Europe/Berlin',
  }).format(new Date())
  const tage = page.getByLabel('Abholtag')
  const werte = await tage
    .locator('option:not([disabled])')
    .evaluateAll((o) => o.map((e) => (e as HTMLOptionElement).value))
  // „morgen“ = die nächsten angebotenen Tage (ein Feiertag kann dazwischen liegen:
  // die App kennt den Bäckereikalender nicht, die VM lehnt ihn mit „geschlossen“ ab)
  const kandidaten =
    tag === 'heute'
      ? werte.filter((w) => w === heute)
      : werte.filter((w) => w > heute).slice(0, 3)
  if (!kandidaten.length) {
    throw new Error(
      `Kein Abholtermin „${tag}“ angeboten (Tage: ${werte
        .slice(0, 5)
        .join(', ')})`
    )
  }

  let letzte: { status: number; code?: string; text: string } | null = null
  for (const ziel of kandidaten) {
    await tage.selectOption(ziel)
    const zeiten = await page
      .getByLabel('Uhrzeit')
      .locator('option:not([disabled])')
      .evaluateAll((o) => o.map((e) => (e as HTMLOptionElement).value))
    if (!zeiten.length) continue
    await page.getByLabel('Uhrzeit').selectOption(zeiten[zeiten.length - 1])
    await page.getByRole('button', { name: /Bestellung prüfen/ }).click()
    const antwort = page.waitForResponse(
      (r) =>
        r.request().method() === 'POST' &&
        r.url().endsWith('/api/extern/kunde/bestellungen')
    )
    await page.getByRole('button', { name: /Bestellung senden/ }).click()
    const res = await antwort
    const status = res.status()
    const code = (
      (await res.json().catch(() => null)) as { error?: string } | null
    )?.error
    const ok = page.getByText(/Ihre Bestellung (A-[A-Z0-9]+) ist eingegangen/)
    const fehler = page.locator('p.fehler')
    await expect(ok.or(fehler).first()).toBeVisible()
    if (await ok.isVisible()) {
      const text = (await ok.textContent()) ?? ''
      return { referenz: /A-[A-Z0-9]+/.exec(text)?.[0], status }
    }
    const text = (await fehler.first().textContent()) ?? ''
    letzte = { status, code, text }
    if (!/geschlossen/.test(text)) break
    // Feiertag/Ruhetag: zurück in den Warenkorb, nächster Tag
    await page
      .getByRole('button', { name: /Warenkorb/ })
      .first()
      .click()
  }
  return {
    fehler: letzte?.text ?? '',
    status: letzte?.status ?? 0,
    code: letzte?.code,
  }
}

async function eingangEintrag(referenz: string) {
  return warteBis({
    was: `Eintrag ${referenz} im Eingang der Box`,
    vorherJeVersuch: () => box.abgleichen(),
    pruefe: async () => {
      const r = await box.call<{
        data: {
          id: number
          reference: string
          status: string
          source?: string
        }[]
      }>('GET', '/api/eingang?status=neu')
      return r.data.find((e) => e.reference === referenz)
    },
  })
}

test('A: Karte → Bestellung → Eingang → Übernehmen → „Bestätigt“ in der App', async ({
  page,
}) => {
  await karteAnlegen(page)
  const gesendet = await bestelle(page, 'morgen', 'Erika Beispielfrau')
  expect(gesendet.fehler).toBeUndefined()
  const referenz = gesendet.referenz as string
  expect(referenz).toMatch(/^A-/)

  // Nach einem Abgleich ist die Bestellung im Eingang der Box, noch nicht im Backzettel
  const eintrag = await eingangEintrag(referenz)
  const detail = await box.call<{
    data: {
      source: string
      order: {
        pickupDate: string
        pickupTime: string
        name: string
        items: { quantity: number; match: { productId?: string } }[]
      }
    }
  }>('GET', `/api/eingang/${eintrag.id}`)
  expect(detail.data.source).toBe('app')
  expect(detail.data.order.name).toBe('Erika Beispielfrau')
  expect(detail.data.order.items).toHaveLength(1)
  expect(detail.data.order.items[0].match.productId).toBe(PRODUKT)

  // „Übernehmen“ = die Vorbestellung speichern, mit der Nummer des Eintrags
  const gespeichert = await box.call<{ data: { id: number } }>(
    'POST',
    '/api/preorders',
    {
      channel: 'shop',
      customerName: 'Erika Beispielfrau',
      customerPhone: '030 1234567',
      pickupDate: detail.data.order.pickupDate,
      pickupTime: detail.data.order.pickupTime,
      items: [{ productId: PRODUKT, quantity: 1 }],
      inboxId: eintrag.id,
    }
  )
  expect(gespeichert.data.id).toBeGreaterThan(0)

  // Nach dem nächsten Abgleich meldet die VM „bestätigt“ ...
  const token = await kundenToken(page)
  await warteBis({
    was: 'die VM meldet die Bestellung als bestätigt',
    vorherJeVersuch: () => box.abgleichen(),
    pruefe: async () => {
      const r = await fetch(`${stack.vmUrl}/api/extern/kunde/bestellungen`, {
        headers: { authorization: `Bearer ${token}` },
      })
      const body = await r.json()
      return body.data.some(
        (b: { reference: string; status: string }) =>
          b.reference === referenz && b.status === 'bestaetigt'
      )
        ? true
        : undefined
    },
  })
  // ... und die App zeigt es
  await page.goto(`${stack.appUrl}/#/bestellungen`)
  await page.reload()
  await expect(
    page.getByText('Bestätigt', { exact: true }).first()
  ).toBeVisible()
})

test('B: Box aus → morgen geht, heute nicht (heute_nicht_online) → Box an → Eintrag kommt', async ({
  page,
}) => {
  test.setTimeout(240_000)
  await karteAnlegen(page)
  await box.abgleichen() // letztes „hallo“, danach schweigt die Box
  // Vor dem Stoppen klären, ob „heute“ überhaupt bestellbar ist (Kalender der VM
  // und Vorlauf von einer Stunde bei Öffnungszeiten bis 23:59); nur die
  // „heute“-Prüfung entfällt sonst, „morgen“ und der Neustart laufen immer.
  const heuteMoeglich = await heuteBestellbar()
  if (!heuteMoeglich) {
    test.info().annotations.push({
      type: 'übersprungen',
      description:
        'heute_nicht_online nicht prüfbar: heute ist zu oder zu spät am Tag',
    })
  }
  await stack.stopBox()

  // Die VM lehnt „heute“ erst ab, wenn das letzte „hallo“ älter als BOX_STILL_MIN
  // (1 Minute) ist. Das ist die einzige echte Wartezeit der Suite; bis dahin
  // wird nichts bestellt (eine angenommene Bestellung würde das Limit offener
  // Bestellungen je Karte verbrauchen).
  if (heuteMoeglich) {
    const still = Date.now()
    await warteBis({
      was: 'eine Minute Stille der Box',
      frist: 100_000,
      pruefe: async () => (Date.now() - still > 62_000 ? true : undefined),
    })
    // In der App: die VM antwortet 409 heute_nicht_online, die App zeigt den Text
    const heute = await bestelle(page, 'heute', 'Hans Mustermann')
    expect(heute.status).toBe(409)
    expect(heute.code).toBe('heute_nicht_online')
    expect(heute.fehler).toContain(
      'Für heute nehmen wir gerade keine Online-Bestellungen an.'
    )
  }

  // Für morgen nimmt die VM an, auch ohne Box
  const morgen = await bestelle(page, 'morgen', 'Hans Mustermann')
  expect(morgen.fehler).toBeUndefined()
  const referenz = morgen.referenz as string

  // Box wieder an: die Bestellung kommt in den Eingang
  await stack.startBox()
  await box.login()
  await eingangEintrag(referenz)
})

/** Berlin-Datum und Minuten seit Mitternacht. */
function berlinJetzt(): { datum: string; minuten: number } {
  const teile = new Intl.DateTimeFormat('sv-SE', {
    timeZone: 'Europe/Berlin',
    dateStyle: 'short',
    timeStyle: 'short',
  })
    .format(new Date())
    .split(' ')
  const [h, m] = teile[1].split(':').map(Number)
  return { datum: teile[0], minuten: h * 60 + m }
}

/** Ist heute offen (Kalender der VM) und noch ein Termin mit Vorlauf frei (spätester 23:30)? */
async function heuteBestellbar(): Promise<boolean> {
  const { datum, minuten } = berlinJetzt()
  const r = await vmGet<{ data: { abholtage?: Record<string, unknown> } }>(
    stack,
    '/api/extern/oeffentlich/oeffnungszeiten'
  )
  const offen = r.body.data.abholtage?.[datum] != null
  return offen && minuten + 60 <= 23 * 60 + 30
}

/** Zugriffstoken der Karte aus dem Browser (eigene Sitzung, die der App bleibt unberührt). */
async function kundenToken(page: Page): Promise<string> {
  const karte = await page.evaluate(() =>
    localStorage.getItem('bakery-kunde-karte')
  )
  const { kartennummer, geheimnis } = JSON.parse(karte as string)
  const login = await fetch(`${stack.vmUrl}/api/extern/kunde/anmelden`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ kartennummer, geheimnis }),
  })
  return (await login.json()).data.sitzung.token as string
}

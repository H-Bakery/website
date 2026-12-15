/**
 * TASK-095 KI-Vorschläge im WhatsApp-Eingang gegen das Mock-Sprachmodell
 * (`tools/e2e/mock-llm.js`, kein echtes Modell): Freitext kommt über den
 * Empfänger-Endpunkt an, liegt als „KI-Vorschlag“ im Eingang, „Übernehmen“
 * füllt die Maske (Originaltext und Verlauf daneben), „Kein Bestellwunsch“
 * verwirft mit Grund, der Inhaber sieht die Zähler. Erfundene Namen/Nummern.
 */
import { randomBytes } from 'crypto'
import {
  expect,
  request as playwrightRequest,
  test,
  type Locator,
  type Page,
} from '@playwright/test'
import { API_BASE, apiGet, signIn } from './login'

// eslint-disable-next-line @typescript-eslint/no-var-requires
const { E2E_EINGANG_TOKEN } = require('../../../tools/e2e/servers') as {
  E2E_EINGANG_TOKEN: string
}

interface Preorder {
  id: number
  customerName: string
  channel: string
  pickupDate: string
  items: { productId: string; quantity: number }[]
}
interface Entry {
  id: number
  status: string
  source: string
  handledReason: string | null
  preorderId: number | null
}

const QUICK_NAV = 'Schnellnavigation'
const isNarrow = (page: Page) => (page.viewportSize()?.width ?? 900) < 900

async function press(page: Page, target: Locator) {
  await expect(target).toBeVisible()
  if (isNarrow(page)) {
    await target.evaluate((el) =>
      el.scrollIntoView({ block: 'center', behavior: 'instant' })
    )
    const free = await target.evaluate((el, quickNav) => {
      const rect = el.getBoundingClientRect()
      const nav = document.querySelector(`nav[aria-label="${quickNav}"]`)
      return (
        rect.left >= 0 &&
        rect.right <= document.documentElement.clientWidth &&
        (!nav || rect.bottom <= nav.getBoundingClientRect().top + 0.5)
      )
    }, QUICK_NAV)
    expect(free, 'Ziel im Bild und frei von der Schnellnavigation').toBe(true)
  }
  await target.click()
}

/** Ein offener Tag, den die Maske annimmt: in etwa 10 Tagen, nie Montag. */
async function pickupDay(offset: number): Promise<string> {
  const { pickupDays } = await apiGet<{
    pickupDays: { closed: { date: string }[] }
  }>('/api/preorders/pickup-points', 'verkauf')
  const closed = new Set(pickupDays.closed.map((c) => c.date))
  const day = new Date()
  day.setDate(day.getDate() + 18 + offset)
  for (;;) {
    const iso = `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(
      2,
      '0'
    )}-${String(day.getDate()).padStart(2, '0')}`
    if (day.getDay() !== 1 && !closed.has(iso)) return iso
    day.setDate(day.getDate() + 1)
  }
}

/** Eindeutig auch dann, wenn Desktop- und Handy-Lauf in derselben Millisekunde starten. */
function unique(): string {
  return randomBytes(5).toString('hex')
}

/** Der Empfänger: eine Freitext-Nachricht aus einem neuen Einzelchat. */
async function receive(
  text: string,
  options: { kontext?: { text: string; receivedAt: string }[] } = {}
) {
  const chat = `4915300${Math.floor(Math.random() * 1e9)}@s.whatsapp.net`
  const id = `3EB0KI${unique()}`
  const api = await playwrightRequest.newContext({ baseURL: API_BASE })
  try {
    const res = await api.post('/api/eingang/whatsapp/nachricht', {
      headers: { Authorization: `Bearer ${E2E_EINGANG_TOKEN}` },
      data: {
        messageId: id,
        chatJid: chat,
        messageKey: { id, remoteJid: chat },
        from: '+4915300000042',
        pushName: 'Erika B.',
        text,
        receivedAt: new Date().toISOString(),
        kontext: options.kontext ?? [],
      },
    })
    return {
      status: res.status(),
      entryId: (await res.json().catch(() => null))?.data?.entryId as
        | number
        | undefined,
    }
  } finally {
    await api.dispose()
  }
}

async function findOrders(name: string): Promise<Preorder[]> {
  const { data } = await apiGet<{ data: Preorder[] }>(
    `/api/preorders?q=${encodeURIComponent(name)}`,
    'verkauf'
  )
  return data.filter((order) => order.customerName === name)
}

test('KI-Vorschlag: Freitext → Eingang → Übernehmen mit Originaltext und Verlauf → Speichern', async ({
  page,
}, testInfo) => {
  test.setTimeout(120_000)
  const mobile = testInfo.project.name === 'mobile'
  const run = unique()
  const name = `Kitest${run}${mobile ? 'm' : 'd'}`
  const date = await pickupDay(mobile ? 2 : 0)
  const text = `2 Mustercroissants um 9:30 bitte, ich bin ${name} [mock:datum=${date}]`

  const { status, entryId } = await receive(text, {
    kontext: [
      {
        text: `Hallo, seid ihr schon offen? ${run}`,
        receivedAt: new Date(Date.now() - 60_000).toISOString(),
      },
    ],
  })
  expect(status).toBe(201)

  await signIn(page, 'verkauf')
  await page.goto('/admin/preorders/eingang')
  const card = page.getByTestId('eingang-entry').filter({ hasText: name })
  await expect(card).toHaveCount(1)
  await expect(card.getByTestId('eingang-ki-badge')).toHaveText('KI-Vorschlag')
  await expect(card.getByTestId('eingang-ki-text')).toContainText(
    '2 Mustercroissants'
  )
  // Verkauf sieht die Zähler nicht
  await expect(page.getByTestId('eingang-ki-statistik')).toHaveCount(0)
  await press(page, card.getByRole('link', { name: 'Übernehmen' }))

  const hints = page.getByTestId('preorder-whatsapp-hints')
  await expect(hints).toContainText('KI-Vorschlag aus einer Freitext-Nachricht')
  await expect(hints).toContainText(`Hallo, seid ihr schon offen? ${run}`)
  await expect(hints).toContainText('2 Mustercroissants um 9:30 bitte')
  await expect(page.getByRole('textbox', { name: /^Name/ })).toHaveValue(name)
  await expect(page.getByLabel('Abholtag', { exact: true })).toHaveValue(date)
  const positions = page.getByRole('list', { name: 'Positionen' })
  await expect(positions.getByText('Mustercroissant')).toBeVisible()
  // bis hierher nichts gespeichert, und keine automatische Reaktion nötig
  expect(await findOrders(name)).toHaveLength(0)

  await press(
    page,
    page.getByRole('button', { name: 'Vorbestellung speichern' })
  )
  // der Bestätigungsdialog aus TASK-094 gilt auch hier (er verdeckt die Seite)
  const dialog = page.getByRole('dialog', {
    name: 'Bestätigung an den Kunden senden?',
  })
  await expect(dialog).toBeVisible()
  await press(page, dialog.getByRole('button', { name: 'Nicht senden' }))
  await expect(dialog).toBeHidden()
  await expect(
    page.getByTestId('preorder-saved').getByRole('heading', {
      name: 'Gespeichert',
    })
  ).toBeVisible()

  const orders = await findOrders(name)
  expect(orders).toHaveLength(1)
  expect(orders[0]).toMatchObject({ channel: 'whatsapp', pickupDate: date })
  expect(orders[0].items).toEqual([
    expect.objectContaining({ productId: 'mustercroissant', quantity: 2 }),
  ])
  const entry = (
    await apiGet<{ data: Entry }>(`/api/eingang/${entryId}`, 'verkauf')
  ).data
  expect(entry).toMatchObject({
    status: 'uebernommen',
    source: 'whatsapp-ki',
    preorderId: orders[0].id,
  })
})

test('„Kein Bestellwunsch“ verwirft mit Grund; der Inhaber sieht die Zähler; keine Bestellung und Modellausfall', async ({
  page,
}, testInfo) => {
  test.setTimeout(120_000)
  const mobile = testInfo.project.name === 'mobile'
  const run = unique()
  const marker = `Kein-Wunsch-${run}${mobile ? 'm' : 'd'}`
  const { status, entryId } = await receive(
    `Ich würde gern etwas bestellen, ${marker}`
  )
  expect(status).toBe(201)

  // eine Frage ist keine Bestellung: 204, kein Eintrag
  const question = await receive(`Wie lange habt ihr heute offen? ${run}`)
  expect(question.status).toBe(204)
  // das Modell fällt aus: 503, der Empfänger wiederholt
  const down = await receive(`2 Mustercroissants [mock:ausfall] ${run}`)
  expect(down.status).toBe(503)

  await signIn(page, 'verkauf')
  await page.goto('/admin/preorders/eingang')
  const card = page.getByTestId('eingang-entry').filter({ hasText: marker })
  await expect(card.getByTestId('eingang-ki-badge')).toBeVisible()
  await press(page, card.getByRole('button', { name: 'Kein Bestellwunsch' }))
  await press(
    page,
    card.getByRole('button', { name: 'Ja, kein Bestellwunsch' })
  )
  await expect(card).toHaveCount(0)
  const entry = (
    await apiGet<{ data: Entry }>(`/api/eingang/${entryId}`, 'verkauf')
  ).data
  expect(entry).toMatchObject({
    status: 'verworfen',
    handledReason: 'kein_bestellwunsch',
  })

  await signIn(page, 'inhaber')
  await page.goto('/admin/preorders/eingang')
  const stats = page.getByTestId('eingang-ki-statistik')
  await expect(stats).toBeVisible()
  await expect(stats.getByTestId('ki-fehlalarm')).toHaveText(
    /Kein Bestellwunsch“: [1-9]\d*/
  )
  await expect(stats.getByTestId('ki-modellfehler')).toHaveText(
    /Modellfehler: [1-9]\d*/
  )
  await expect(stats).toContainText('„keine Bestellung“ erkannt hat: ')
})

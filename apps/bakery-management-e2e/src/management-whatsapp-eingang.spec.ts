/**
 * TASK-093 WhatsApp-Eingang: eine Warenkorb-Nachricht kommt über den
 * Empfänger-Endpunkt (Token) an, liegt im Eingang, „Übernehmen“ öffnet die
 * vorbelegte Maske, „Speichern“ legt genau eine Vorbestellung (Kanal
 * WhatsApp) an und der Eintrag ist danach nicht mehr offen. Dazu „Aus
 * WhatsApp einfügen“. Erfundene Namen, Nummern und Bestell-Nr.
 */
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
  customerPhone: string | null
  channel: string
  pickupDate: string
  note: string | null
  items: { productId: string; variant: string; quantity: number }[]
}
interface Entry {
  id: number
  reference: string
  status: string
  preorderId: number | null
}

const QUICK_NAV = 'Schnellnavigation'

function isNarrow(page: Page) {
  return (page.viewportSize()?.width ?? 900) < 900
}

async function expectNoHorizontalScroll(page: Page) {
  if (!isNarrow(page)) return
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          document.documentElement.scrollWidth -
          document.documentElement.clientWidth
      )
    )
    .toBe(0)
}

/** Knopf: im Bild, frei von der Schnellnavigation, mindestens 44 px. */
async function press(page: Page, target: Locator) {
  await expect(target).toBeVisible()
  if (isNarrow(page)) {
    await target.evaluate((el) =>
      el.scrollIntoView({ block: 'center', behavior: 'instant' })
    )
    const box = await target.evaluate((el, quickNav) => {
      const rect = el.getBoundingClientRect()
      const nav = document.querySelector(`nav[aria-label="${quickNav}"]`)
      return {
        height: rect.height,
        width: rect.width,
        free:
          rect.left >= 0 &&
          rect.right <= document.documentElement.clientWidth &&
          (!nav || rect.bottom <= nav.getBoundingClientRect().top + 0.5),
      }
    }, QUICK_NAV)
    expect(box.free, 'Ziel im Bild und frei von der Schnellnavigation').toBe(
      true
    )
    expect(box.height).toBeGreaterThanOrEqual(44)
    expect(box.width).toBeGreaterThanOrEqual(44)
  }
  await target.click()
}

let counter = 0
/** `W-` plus vier Zeichen, je Lauf und Aufruf anders. */
function reference(): string {
  counter += 1
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
  const seed = Date.now() + counter * 7919
  let out = 'W-'
  for (let i = 0, n = seed; i < 4; i += 1, n = Math.floor(n / 31)) {
    out += alphabet[n % alphabet.length]
  }
  return out
}

/** Ein offener Tag, den die Maske annimmt: in etwa einer Woche, nie Montag. */
async function pickupDay(offset: number): Promise<string> {
  const { pickupDays } = await apiGet<{
    pickupDays: { closed: { date: string }[] }
  }>('/api/preorders/pickup-points', 'verkauf')
  const closed = new Set(pickupDays.closed.map((c) => c.date))
  const day = new Date()
  day.setDate(day.getDate() + 10 + offset)
  for (;;) {
    const iso = `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(
      2,
      '0'
    )}-${String(day.getDate()).padStart(2, '0')}`
    if (day.getDay() !== 1 && !closed.has(iso)) return iso
    day.setDate(day.getDate() + 1)
  }
}

function message(options: {
  reference: string
  name: string
  date: string
}): string {
  const [y, m, d] = options.date.split('-')
  return [
    'Hallo, ich möchte vorbestellen:',
    '',
    '2× Kornbrot 500g',
    '1× Musterbrezel – Sesam',
    '1× Beispieltorte (ganz) – Aufschrift „Alles Gute“',
    '',
    `Abholung: Samstag, ${d}.${m}.${y}, 09:30 Uhr`,
    'Abholort: Laden',
    `Name: ${options.name}`,
    'Anmerkung: bitte geschnitten',
    '',
    'Summe ca. 7,50 € (bezahlt wird bei Abholung)',
    `Bestell-Nr. ${options.reference}`,
  ].join('\n')
}

async function receive(text: string, from: string, messageId: string) {
  const api = await playwrightRequest.newContext({ baseURL: API_BASE })
  try {
    const response = await api.post('/api/eingang/whatsapp', {
      headers: { Authorization: `Bearer ${E2E_EINGANG_TOKEN}` },
      data: {
        messageId,
        from,
        pushName: 'Erika B.',
        text,
        receivedAt: new Date().toISOString(),
      },
    })
    return { status: response.status(), body: await response.json() }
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

test('WhatsApp-Eingang: Nachricht kommt an, Übernehmen füllt die Maske, Speichern ergibt genau eine Vorbestellung', async ({
  page,
}, testInfo) => {
  test.setTimeout(120_000)
  const mobile = testInfo.project.name === 'mobile'
  const run = Date.now().toString(36)
  const name = `${mobile ? 'Erika' : 'Elke'} Eingangstest ${run}`
  const ref = reference()
  const from = mobile ? '+4915100000011' : '+4915100000012'
  const date = await pickupDay(mobile ? 1 : 0)
  const text = message({ reference: ref, name, date })

  await test.step('Die Nachricht kommt über den Empfänger-Endpunkt an', async () => {
    const wrong = await playwrightRequest.newContext({ baseURL: API_BASE })
    expect(
      (
        await wrong.post('/api/eingang/whatsapp', {
          headers: { Authorization: 'Bearer falsch' },
          data: { messageId: `x-${run}`, from, text, receivedAt: 'jetzt' },
        })
      ).status()
    ).toBe(401)
    await wrong.dispose()
    const first = await receive(
      text,
      from,
      `3EB0E2E${run}${mobile ? 'M' : 'D'}`
    )
    expect(first.status).toBe(201)
    // dieselbe Nachricht noch einmal: derselbe Eintrag, kein zweiter
    const again = await receive(
      text,
      from,
      `3EB0E2E${run}${mobile ? 'M' : 'D'}`
    )
    expect(again.status).toBe(200)
    expect(again.body.data.id).toBe(first.body.data.id)
    // Freitext wird nicht gespeichert
    const free = await receive('2 Weck für Samstag', from, `free-${run}`)
    expect(free.status).toBe(422)
    expect(await findOrders(name)).toHaveLength(0) // noch keine Vorbestellung
  })

  await test.step('Der Eingang zeigt den Eintrag, markiert, was nicht zuordenbar ist', async () => {
    await signIn(page, 'verkauf')
    await page.goto('/admin')
    const tile = page.getByRole('heading', {
      name: 'WhatsApp-Eingang',
      level: 2,
    })
    await expect(tile).toBeVisible()
    await expect(page.getByText(/^\d+ neu$/)).toBeVisible()
    await page.goto('/admin/preorders/eingang')
    await expect(
      page.getByRole('heading', { name: 'WhatsApp-Eingang', level: 1 })
    ).toBeVisible()
    const card = page.getByTestId('eingang-entry').filter({ hasText: ref })
    await expect(card).toHaveCount(1)
    await expect(card.getByText(name)).toBeVisible()
    await expect(card.getByText('3 Positionen', { exact: false })).toBeVisible()
    await expect(card.getByText('1 nicht zugeordnet')).toBeVisible()
    await expectNoHorizontalScroll(page)
    await press(page, card.getByRole('link', { name: 'Übernehmen' }))
  })

  const saved =
    await test.step('Die Maske ist vorbelegt, gespeichert wird erst von Hand', async () => {
      await expect(page.getByRole('textbox', { name: /^Name/ })).toHaveValue(
        name
      )
      await expect(page.getByLabel('Telefon (optional)')).toHaveValue(from)
      await expect(page.getByLabel('Abholtag', { exact: true })).toHaveValue(
        date
      )
      await expect(
        page.getByRole('radio', { name: 'WhatsApp', exact: true })
      ).toBeChecked()
      const positions = page.getByRole('list', { name: 'Positionen' })
      await expect(positions.getByText('Kornbrot 500g')).toBeVisible()
      await expect(positions.getByText('Musterbrezel')).toBeVisible()
      const hints = page.getByTestId('preorder-whatsapp-hints')
      await expect(hints).toContainText('Beispieltorte (ganz)')
      await expect(hints).toContainText('nicht zugeordnet')
      await expectNoHorizontalScroll(page)
      // bis hierher: nichts gespeichert
      expect(await findOrders(name)).toHaveLength(0)
      await press(
        page,
        page.getByRole('button', { name: 'Vorbestellung speichern' })
      )
      await expect(
        page.getByTestId('preorder-saved').getByRole('heading', {
          name: 'Gespeichert',
        })
      ).toBeVisible()
      const orders = await findOrders(name)
      expect(orders).toHaveLength(1)
      return orders[0]
    })

  await test.step('Genau eine Vorbestellung mit Kanal WhatsApp, der Eintrag ist erledigt', async () => {
    expect(saved).toMatchObject({
      channel: 'whatsapp',
      pickupDate: date,
      customerPhone: from,
    })
    expect(saved.note).toContain(ref)
    expect(saved.note).toContain('bitte geschnitten')
    expect(saved.items).toHaveLength(2)
    expect(saved.items).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ productId: 'kornbrot-500g', quantity: 2 }),
        expect.objectContaining({
          productId: 'musterbrezel',
          variant: 'sesam',
          quantity: 1,
        }),
      ])
    )
    const { data: open } = await apiGet<{ data: Entry[] }>(
      '/api/eingang?status=neu',
      'verkauf'
    )
    expect(open.map((e) => e.reference)).not.toContain(ref)
    const { data: done } = await apiGet<{ data: Entry[] }>(
      '/api/eingang?status=uebernommen',
      'verkauf'
    )
    expect(done.find((e) => e.reference === ref)).toMatchObject({
      status: 'uebernommen',
      preorderId: saved.id,
    })
    await page.goto('/admin/preorders/eingang')
    await expect(
      page.getByTestId('eingang-entry').filter({ hasText: ref })
    ).toHaveCount(0)
    await expectNoHorizontalScroll(page)
  })
})

test('Aus WhatsApp einfügen füllt die Maske, ohne einen Eintrag zu brauchen', async ({
  page,
}, testInfo) => {
  test.setTimeout(90_000)
  const mobile = testInfo.project.name === 'mobile'
  const run = Date.now().toString(36)
  const name = `${mobile ? 'Marta' : 'Martha'} Einfügetest ${run}`
  const date = await pickupDay(mobile ? 3 : 2)
  const text = message({ reference: reference(), name, date })

  await signIn(page, 'verkauf')
  await page.goto('/admin/preorders/neu')
  await expect(page.getByRole('textbox', { name: /^Name/ })).toBeVisible()
  await press(page, page.getByRole('button', { name: 'Aus WhatsApp einfügen' }))
  await page.getByLabel('WhatsApp-Nachricht').fill('2 Weck für Samstag')
  await press(page, page.getByRole('button', { name: 'Maske ausfüllen' }))
  await expect(
    page.getByText(/keine Warenkorb-Nachricht der Website/)
  ).toBeVisible()
  await page.getByLabel('WhatsApp-Nachricht').fill(text)
  await press(page, page.getByRole('button', { name: 'Maske ausfüllen' }))

  await expect(page.getByRole('textbox', { name: /^Name/ })).toHaveValue(name)
  await expect(page.getByLabel('Abholtag', { exact: true })).toHaveValue(date)
  await expect(
    page.getByRole('radio', { name: 'WhatsApp', exact: true })
  ).toBeChecked()
  await expect(
    page.getByRole('list', { name: 'Positionen' }).getByText('Kornbrot 500g')
  ).toBeVisible()
  await expect(page.getByTestId('preorder-whatsapp-hints')).toContainText(
    'Beispieltorte'
  )
  await expectNoHorizontalScroll(page)
  expect(await findOrders(name)).toHaveLength(0)
  await press(
    page,
    page.getByRole('button', { name: 'Vorbestellung speichern' })
  )
  await expect(page.getByTestId('preorder-saved')).toBeVisible()
  const orders = await findOrders(name)
  expect(orders).toHaveLength(1)
  expect(orders[0].channel).toBe('whatsapp')
})

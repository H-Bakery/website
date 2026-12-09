import { expect, test, type Locator, type Page } from '@playwright/test'
import { apiGet, E2E_SALES } from './login'

const PREORDERS = '/api/preorders'
const QUICK_NAV = 'Schnellnavigation'

interface Preorder {
  id: number
  code: string
  customerName: string
  customerPhone: string | null
  channel: string
  pickupDate: string
  pickupPointId: string | null
  status: string
  paid: boolean
  total: number
  items: { productId: string; variant: string; quantity: number }[]
}

interface PreorderDay {
  summary: { total: number }
  sums: Preorder['items']
}

function isNarrow(page: Page) {
  return (page.viewportSize()?.width ?? 900) < 900
}

async function expectNoHorizontalScroll(page: Page) {
  if (!isNarrow(page)) return
  await expect
    .poll(() =>
      page.evaluate(() => ({
        overflow:
          document.documentElement.scrollWidth -
          document.documentElement.clientWidth,
        offset: window.scrollX,
      }))
    )
    .toEqual({ overflow: 0, offset: 0 })
}

async function expectReachable(
  page: Page,
  target: Locator,
  touchTarget = false
) {
  if (!isNarrow(page)) return
  await expect(target).toBeVisible()
  // Zentrieren, wie beim Scrollen von Hand. Der übliche automatische Klick
  // kann ein Ziel am sichtbaren Rand unter der fixen Leiste liegen lassen.
  await target.evaluate((element) =>
    element.scrollIntoView({
      block: 'center',
      inline: 'nearest',
      behavior: 'instant',
    })
  )
  await expectNoHorizontalScroll(page)
  const bounds = await target.evaluate((element, quickNav) => {
    const rect = element.getBoundingClientRect()
    // Die Leiste bleibt auch hinter dem modalen Übergabedialog messbar.
    const nav = document.querySelector(`nav[aria-label="${quickNav}"]`)
    const bottom =
      nav && !nav.contains(element)
        ? nav.getBoundingClientRect().top
        : window.innerHeight
    return {
      width: rect.width,
      height: rect.height,
      inside:
        rect.left >= 0 &&
        rect.right <= document.documentElement.clientWidth &&
        rect.top >= 0 &&
        rect.bottom <= bottom + 0.5,
    }
  }, QUICK_NAV)
  expect(
    bounds.inside,
    `Ziel vollständig im Bild und frei von der Schnellnavigation: ${target}`
  ).toBe(true)
  if (touchTarget) {
    expect(bounds.height, `Höhe: ${target}`).toBeGreaterThanOrEqual(44)
    expect(bounds.width, `Breite: ${target}`).toBeGreaterThanOrEqual(44)
  }
}

async function press(page: Page, target: Locator) {
  await expectReachable(page, target, true)
  await target.click()
}

async function fill(page: Page, target: Locator, value: string) {
  await expectReachable(page, target)
  await target.fill(value)
}

function navigation(page: Page) {
  return page.getByRole('navigation', {
    name: isNarrow(page) ? QUICK_NAV : 'Hauptnavigation',
  })
}

async function findOrders(name: string) {
  const { data } = await apiGet<{ data: Preorder[] }>(
    `${PREORDERS}?q=${encodeURIComponent(name)}`,
    'verkauf'
  )
  return data.filter((order) => order.customerName === name)
}

async function fetchDay(date: string) {
  return (
    await apiGet<{ data: PreorderDay }>(
      `${PREORDERS}/day?date=${date}`,
      'verkauf'
    )
  ).data
}

function sumQuantity(day: PreorderDay, productId: string, variant: string) {
  return (
    day.sums.find(
      (sum) => sum.productId === productId && sum.variant === variant
    )?.quantity ?? 0
  )
}

async function addProduct(
  page: Page,
  name: string,
  quantity: string,
  variant?: string
) {
  await fill(page, page.getByLabel('Produkt suchen'), name)
  await press(
    page,
    page
      .getByRole('list', { name: 'Suchergebnisse' })
      .getByRole('button')
      .filter({ has: page.getByText(name, { exact: true }) })
  )
  if (variant) {
    await expect(
      page.getByRole('button', { name: 'Erst Sorte wählen' })
    ).toBeDisabled()
    const option = page.getByRole('radio', { name: variant, exact: true })
    await press(page, option)
    await expect(option).toBeChecked()
  }
  await press(
    page,
    page
      .getByRole('group', { name: 'Ziffernblock Menge' })
      .getByRole('button', { name: quantity, exact: true })
  )
  await expect(page.getByLabel('Menge', { exact: true })).toHaveValue(quantity)
  await press(
    page,
    page.getByRole('button', { name: 'Hinzufügen', exact: true })
  )
}

test('Verkauf erfasst, ändert und übergibt eine Telefonbestellung', async ({
  page,
}, testInfo) => {
  test.setTimeout(120_000)
  const mobile = testInfo.project.name === 'mobile'
  const run = Date.now().toString(36)
  const name = `${mobile ? 'Vera Beispiel' : 'Mara Beispiel'} ${run}`
  const retryName = `${mobile ? 'Mia Muster' : 'Lea Muster'} ${run}`
  const phone = mobile ? '0151 00000001' : '0151 00000002'
  const save = page.getByRole('button', { name: 'Vorbestellung speichern' })
  const nameField = page.getByRole('textbox', { name: /^Name/ })
  const phoneField = page.getByLabel('Telefon (optional)')
  const pickupDate = page.getByLabel('Abholtag', { exact: true })
  const dateChoices = page.getByRole('radiogroup', {
    name: 'Abholtag schnell wählen',
  })
  // Je Projekt ein anderer Abholtag aus den sechs Vorschlägen der Maske.
  const dateIndex = mobile ? 4 : 5
  const byPath = (path: string) =>
    page.getByRole('main').locator(`a[href="${path}"]`)
  const openNew = page.getByRole('link', {
    name: 'Neue Vorbestellung',
    exact: true,
  })

  await test.step('Als Verkauf anmelden und von Heute zu Vorbestellungen wechseln', async () => {
    await page.goto('/admin/login')
    await fill(page, page.getByLabel(/Benutzername/), E2E_SALES.username)
    await fill(page, page.getByLabel(/Passwort/), E2E_SALES.password)
    await press(
      page,
      page.getByRole('button', { name: 'Anmelden', exact: true })
    )
    await expect(page).toHaveURL(/\/admin$/)
    await expect(
      page.getByRole('heading', { name: 'Heute', level: 1 })
    ).toBeVisible()
    const nav = navigation(page)
    await expect(nav.getByRole('link', { name: /^Heute/ })).toHaveAttribute(
      'aria-current',
      'page'
    )
    await press(page, nav.getByRole('link', { name: /^Vorbestellungen/ }))
    await expect(page).toHaveURL(/\/admin\/preorders(?:\?|$)/)
    await expectNoHorizontalScroll(page)
  })

  const { order, dayBefore } =
    await test.step('Telefonbestellung mit zwei Positionen und Sorte erfassen', async () => {
      const variants = await apiGet<{
        configured: boolean
        data: Record<string, string[]>
      }>(`${PREORDERS}/variants`, 'verkauf')
      expect(variants.configured).toBe(true)
      expect(variants.data['musterbrezel']).toContain('sesam')

      await press(page, openNew)
      await fill(page, nameField, name)
      await fill(page, phoneField, phone)
      await addProduct(page, 'Kornbrot 500g', '2')
      await addProduct(page, 'Musterbrezel', '1', 'Sesam')
      const dateChoice = dateChoices.getByRole('radio').nth(dateIndex)
      await press(page, dateChoice)
      await expect(dateChoice).toBeChecked()
      const date = await pickupDate.inputValue()
      expect(date).toMatch(/^\d{4}-\d{2}-\d{2}$/)
      const dayBefore = await fetchDay(date)
      const telephone = page.getByRole('radio', {
        name: 'Telefon',
        exact: true,
      })
      await press(page, telephone)
      await expect(telephone).toBeChecked()
      await press(page, save)
      const saved = page.getByTestId('preorder-saved')
      await expect(
        saved.getByRole('heading', { name: 'Gespeichert' })
      ).toBeVisible()
      const orders = await findOrders(name)
      expect(orders).toHaveLength(1)
      const order = orders[0]
      expect(order).toMatchObject({
        channel: 'telefon',
        pickupDate: date,
        pickupPointId: null,
        paid: false,
        items: expect.arrayContaining([
          expect.objectContaining({
            productId: 'kornbrot-500g',
            variant: '',
            quantity: 2,
          }),
          expect.objectContaining({
            productId: 'musterbrezel',
            variant: 'sesam',
            quantity: 1,
          }),
        ]),
      })
      expect(order.items).toHaveLength(2)
      expect(order.customerPhone?.replace(/\D/g, '')).toBe(
        phone.replace(/\D/g, '')
      )
      await expect(saved.getByLabel(`Code ${order.code}`)).toBeVisible()
      await expectNoHorizontalScroll(page)
      return { order, dayBefore }
    })

  const backToList = page.getByRole('link', {
    name: 'Alle Vorbestellungen',
    exact: true,
  })
  const updated =
    await test.step('Über die Namenssuche finden und die Brotmenge ändern', async () => {
      await press(page, backToList)
      await fill(page, page.getByLabel('Suche', { exact: true }), name)
      await expect
        .poll(() => new URL(page.url()).searchParams.get('q'))
        .toBe(name)
      await expect(
        page.getByRole('main').getByText(name, { exact: true })
      ).toBeVisible()
      await press(page, byPath(`/admin/preorders/${order.id}`))
      await expect(
        page.getByRole('heading', { name: order.code, exact: true })
      ).toBeVisible()
      await press(
        page,
        page.getByRole('button', { name: 'Bearbeiten', exact: true })
      )
      await press(
        page,
        page.getByRole('button', {
          name: 'Kornbrot 500g eins mehr',
          exact: true,
        })
      )
      await expect(page.getByLabel('Menge Kornbrot 500g')).toHaveText('3')
      await press(
        page,
        page.getByRole('button', { name: 'Änderungen speichern', exact: true })
      )
      await expect(
        page.getByText('Die Änderungen wurden gespeichert.')
      ).toBeVisible()
      const updated = (await findOrders(name))[0]
      expect(updated.items).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ productId: 'kornbrot-500g', quantity: 3 }),
          expect.objectContaining({
            productId: 'musterbrezel',
            variant: 'sesam',
            quantity: 1,
          }),
        ])
      )
      await expectNoHorizontalScroll(page)
      return updated
    })

  await test.step('Tagessummen prüfen und im Laden bezahlt übergeben', async () => {
    await press(page, backToList)
    const tabs = page.getByRole('navigation', {
      name: 'Vorbestellungen-Reiter',
    })
    await press(page, tabs.getByRole('link', { name: 'Tagesübersicht' }))
    await fill(page, pickupDate, order.pickupDate)
    await expect(pickupDate).toHaveValue(order.pickupDate)
    const day = await fetchDay(order.pickupDate)
    expect(day.summary.total - dayBefore.summary.total).toBeCloseTo(
      updated.total,
      2
    )
    const sums = page.getByRole('table', {
      name: 'Summen je Produkt und Sorte',
    })
    const bread = sums.getByRole('row').filter({ hasText: 'Kornbrot 500g' })
    await expect(bread.getByRole('cell').nth(2)).toHaveText(
      String(sumQuantity(dayBefore, 'kornbrot-500g', '') + 3)
    )
    const pretzel = sums.getByRole('row').filter({ hasText: 'Musterbrezel' })
    await expect(pretzel.getByRole('cell', { name: 'Sesam' })).toBeVisible()
    await expect(pretzel.getByRole('cell').nth(2)).toHaveText(
      String(sumQuantity(dayBefore, 'musterbrezel', 'sesam') + 1)
    )
    const figures = page.getByLabel('Kennzahlen des Tages')
    const total = new Intl.NumberFormat('de-DE', {
      style: 'currency',
      currency: 'EUR',
    }).format(day.summary.total)
    await expect(
      figures
        .locator('dt')
        .filter({ hasText: /^Summe$/ })
        .locator('xpath=following-sibling::dd')
    ).toHaveText(total)

    await press(
      page,
      page
        .getByRole('main')
        .getByRole('link', { name: 'Abholliste', exact: true })
    )
    await expect(page).toHaveURL(
      new RegExp(
        `/admin/preorders/abholliste\\?date=${order.pickupDate}&point=laden$`
      )
    )
    const row = page.getByTestId(`abhol-${order.code}`)
    await press(page, row.getByRole('button', { name: `${name} übergeben` }))
    const dialog = page.getByRole('dialog')
    await expect(dialog).toContainText(name)
    await press(
      page,
      dialog.getByRole('button', { name: 'Bezahlt und übergeben', exact: true })
    )
    await expect(row).toHaveAttribute('data-status', 'abgeholt')
    await expect(
      page.getByText(`${name} übergeben und bezahlt.`, { exact: true })
    ).toBeVisible()
    expect((await findOrders(name))[0]).toMatchObject({
      status: 'abgeholt',
      paid: true,
    })
    await expectNoHorizontalScroll(page)
  })

  await test.step('Entwurf nach Netzabbruch weiterverwenden und doppelte Anlage verhindern', async () => {
    await press(
      page,
      navigation(page).getByRole('link', { name: /^Vorbestellungen/ })
    )
    await press(page, openNew)
    await fill(page, nameField, retryName)
    await fill(page, phoneField, phone)
    await addProduct(page, 'Kornbrot 500g', '2')
    await press(page, dateChoices.getByRole('radio').nth(dateIndex))
    const retryDate = await pickupDate.inputValue()
    await press(page, page.getByRole('radio', { name: 'Telefon', exact: true }))

    const requestIds: string[] = []
    const postPath = '**/api/preorders'
    await page.route(postPath, async (route) => {
      if (route.request().method() !== 'POST') return route.continue()
      requestIds.push(route.request().postDataJSON().requestId)
      // Zuerst erreicht der Aufruf den Server nicht. Beim zweiten Versuch
      // speichert der Server, aber die Antwort geht auf dem Rückweg verloren.
      if (requestIds.length === 1) return route.abort('internetdisconnected')
      if (requestIds.length === 2) {
        const response = await route.fetch()
        expect(response.status()).toBe(201)
        return route.abort('connectionreset')
      }
      return route.continue()
    })

    const error = page.getByTestId('preorder-error')
    await press(page, save)
    await expect(error).toContainText('Die Eingaben bleiben erhalten.')
    await expectReachable(page, error)
    expect(await findOrders(retryName)).toHaveLength(0)
    expect(requestIds[0]).toBeTruthy()

    await page.reload()
    await expect(page.getByTestId('preorder-draft-restored')).toContainText(
      'wiederhergestellt'
    )
    await expect(nameField).toHaveValue(retryName)
    await expect(phoneField).toHaveValue(phone)
    await expect(pickupDate).toHaveValue(retryDate)
    await expect(
      page.getByRole('radio', { name: 'Telefon', exact: true })
    ).toBeChecked()
    await expect(page.getByLabel('Menge Kornbrot 500g')).toHaveText('2')
    await press(page, save)
    await expect(error).toContainText('Die Eingaben bleiben erhalten.')
    const beforeRetry = await findOrders(retryName)
    expect(beforeRetry).toHaveLength(1)

    const [replay] = await Promise.all([
      page.waitForResponse(
        (response) =>
          new URL(response.url()).pathname === PREORDERS &&
          response.request().method() === 'POST'
      ),
      press(page, save),
    ])
    expect(replay.status()).toBe(200)
    await expect(
      page
        .getByTestId('preorder-saved')
        .getByRole('heading', { name: 'Gespeichert' })
    ).toBeVisible()
    expect(requestIds).toEqual([requestIds[0], requestIds[0], requestIds[0]])
    const afterRetry = await findOrders(retryName)
    expect(afterRetry).toHaveLength(1)
    expect(afterRetry[0]).toMatchObject({
      id: beforeRetry[0].id,
      channel: 'telefon',
      pickupDate: retryDate,
    })

    // Auch die Liste, die die Verkäuferin sieht, zeigt genau eine Bestellung.
    await press(page, backToList)
    await fill(page, page.getByLabel('Suche', { exact: true }), retryName)
    await expect
      .poll(() => new URL(page.url()).searchParams.get('q'))
      .toBe(retryName)
    await expect(
      page.getByRole('main').getByText(retryName, { exact: true })
    ).toHaveCount(1)
    await expect(byPath(`/admin/preorders/${afterRetry[0].id}`)).toHaveCount(1)
    await expectNoHorizontalScroll(page)
  })
})

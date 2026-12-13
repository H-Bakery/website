/**
 * @fileoverview Die Verwaltung gegen die echte API (F4).
 *
 * Läuft gegen den Build in `dist/apps/bakery-management` (CI) oder den
 * Dev-Server, jeweils mit der **echten API** (esbuild-Bundle,
 * `tools/e2e/real-api.js`: frische SQLite-Datenbank, Inhaber aus
 * `BOOTSTRAP_ADMIN_*`) und im Pilotbetrieb (`NEXT_PUBLIC_PILOT_MODE=1`, wie
 * auf der Box). App und API lesen dasselbe synthetische hq
 * (`prepareE2eHq()` in `tools/e2e/servers.js`): eine Kopie des
 * Produkt-Fixtures plus erfundene Kassenberichte und Finanzdaten. Deshalb
 * vergleicht die Suite Zahlen der Oberfläche mit dem, was die API liefert,
 * statt Werte fest zu verdrahten.
 *
 * Der Browser spricht die API nur über die eigene Origin an (`/api/...`,
 * `src/proxy.ts` reicht weiter) - ein CORS- oder Proxy-Fehler fiele hier auf.
 * Nichts hier speichert Produkte.
 */

import { expect, test, type Locator, type Page } from '@playwright/test'
import { E2E_ADMIN, apiCount, signIn } from './login'

test.describe('Anmeldung', () => {
  test('ohne Sitzung führt /admin zur Anmeldung', async ({ browser }) => {
    const context = await browser.newContext()
    const page = await context.newPage()
    try {
      await page.goto('/admin/products')
      await expect(page).toHaveURL(/\/admin\/login\?next=%2Fadmin%2Fproducts/)
      await expect(
        page.getByRole('heading', { name: 'Anmeldung' })
      ).toBeVisible()
    } finally {
      await context.close()
    }
  })

  test('Anmeldung über die Oberfläche an der echten API', async ({
    browser,
  }) => {
    const context = await browser.newContext()
    const page = await context.newPage()
    try {
      await page.goto('/admin/login?next=%2Fadmin%2Fproducts')
      await page.getByLabel(/Benutzername/).fill(E2E_ADMIN.username)
      await page.getByLabel(/Passwort/).fill(E2E_ADMIN.password)
      await page.getByRole('button', { name: /Anmelden/ }).click()
      await expect(page).toHaveURL(/\/admin\/products$/)
      await expect(page.getByRole('heading', { level: 1 })).toContainText(
        'Produkte'
      )
    } finally {
      await context.close()
    }
  })

  test('ohne Sitzung liefert der Server keine Seitendaten aus', async ({
    playwright,
    baseURL,
  }) => {
    // Seiten mit Serverdaten (Kasse auf „Heute“, Berichte) schreibt
    // src/proxy.ts ohne gültiges Sitzungs-Cookie auf die leere Prüfseite um;
    // /api ohne Token beantwortet die API mit 401.
    const anonymous = await playwright.request.newContext({ baseURL })
    try {
      const page = await anonymous.get('/admin/reports')
      expect(page.status()).toBe(200)
      expect(await page.text()).not.toContain('Kassenbericht vom')
      const api = await anonymous.get('/api/products')
      expect(api.status()).toBe(401)
      const body = await api.json()
      expect(body.error).toBeTruthy()
      expect(body.message).toBeTruthy()
    } finally {
      await anonymous.dispose()
    }
  })
})

test.describe('mit Sitzung (Inhaber)', () => {
  test.beforeEach(async ({ page }) => {
    await signIn(page)
  })

  for (const { label, className } of [
    { label: 'Hell', className: 'light' },
    { label: 'Dunkel', className: 'dark' },
  ]) {
    test(`Heute und gruppierte Navigation auf Tablet und Handy (${label})`, async ({
      page,
    }) => {
      await page.setViewportSize({ width: 1180, height: 800 })
      await page.goto('/admin/settings')
      const mode = page.getByRole('button', { name: label, exact: true })
      await expect(async () => {
        if ((await mode.getAttribute('aria-pressed')) !== 'true') {
          await mode.click()
        }
        await expect(mode).toHaveAttribute('aria-pressed', 'true', {
          timeout: 1000,
        })
      }).toPass()
      await expect(page.locator('html')).toHaveClass(
        new RegExp(`\\b${className}\\b`)
      )

      await page.goto('/admin')
      await expect(
        page.getByRole('heading', { name: 'Heute', level: 1 })
      ).toBeVisible()
      await expect(
        page
          .getByRole('region', { name: 'Belege' })
          .getByRole('link', { name: 'Beleg fotografieren' })
      ).toBeVisible()
      const nav = page.getByRole('navigation', { name: 'Hauptnavigation' })
      const menu = page
        .getByRole('navigation', { name: 'Schnellnavigation' })
        .getByRole('button', { name: 'Menü', exact: true })
      for (const { width, height } of [
        { width: 1180, height: 800 },
        { width: 820, height: 1180 },
        { width: 390, height: 800 },
      ]) {
        await page.setViewportSize({ width, height })
        if (width < 900) {
          await expect(nav).toBeHidden()
          await menu.click()
        } else {
          await expect(menu).toBeHidden()
        }
        await expect(nav).toBeVisible()
        for (const name of [
          'Backen',
          'Laden',
          'Auswertung',
          'Büro',
          'Sortiment',
        ]) {
          await expect(
            nav.getByRole('list', { name, exact: true })
          ).toBeVisible()
        }
        await expect(nav.getByRole('link', { name: /^Heute/ })).toHaveAttribute(
          'aria-current',
          'page'
        )
        expect(
          await page.locator('html').evaluate((html) => html.scrollWidth)
        ).toBeLessThanOrEqual(width)
        if (width < 900) {
          await page.keyboard.press('Escape')
          await expect(nav).toBeHidden()
        }
      }

      await page.goto('/admin/finance')
      const finance = page.getByRole('navigation', { name: 'Finanzen-Reiter' })
      const overview = finance.getByRole('link', { name: 'Übersicht' })
      await expect(overview).toHaveAttribute('aria-current', 'page')
      const labels = [
        'Übersicht',
        'Buchungen',
        'Konten',
        'Belege',
        'Monat',
        'Jahr',
        'Kennzahlen',
        'Tagesziel',
      ]
      const links = finance.getByRole('link')
      await expect(links).toHaveText(labels)
      for (const width of [1180, 820, 390]) {
        await page.setViewportSize({
          width,
          height: width === 820 ? 1180 : 800,
        })
        await expect(finance).toBeVisible()
        const heights = await links.evaluateAll((items) =>
          items.map((link) => link.getBoundingClientRect().height)
        )
        // Subpixel-Rundung im Mobilprofil (47,99998 px) ist kein Fehler.
        expect(Math.round(Math.min(...heights))).toBeGreaterThanOrEqual(48)
        expect(
          await page.locator('html').evaluate((html) => html.scrollWidth)
        ).toBeLessThanOrEqual(width)
      }
      await overview.focus()
      for (const label of labels.slice(1)) {
        await page.keyboard.press('Tab')
        await expect(finance.getByRole('link', { name: label })).toBeFocused()
      }
      const target = finance.getByRole('link', { name: 'Tagesziel' })
      await expect(target).toHaveCSS('outline-style', 'solid')
      await expect(async () => {
        if (!page.url().endsWith('/admin/finance/tagesziel')) {
          await target.press('Enter', { timeout: 2_000 })
        }
        await expect(page).toHaveURL(/\/admin\/finance\/tagesziel$/, {
          timeout: 2_000,
        })
      }).toPass({ timeout: 20_000 })
      await expect(target).toHaveAttribute('aria-current', 'page')
    })
  }

  test('Finanzen zeigt den aktiven Reiter beim direkten Aufruf am Handy', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 800 })
    await page.goto('/admin/finance/tagesziel')
    const finance = page.getByRole('navigation', { name: 'Finanzen-Reiter' })
    const list = finance.getByRole('list')
    const target = list.getByRole('link', { name: 'Tagesziel' })
    await expect(target).toHaveAttribute('aria-current', 'page')
    await expect(target).toBeInViewport({ ratio: 0.99 })
    expect(
      await list.evaluate((element) => element.scrollLeft)
    ).toBeGreaterThan(0)
    expect(
      await page.locator('html').evaluate((html) => html.scrollWidth)
    ).toBeLessThanOrEqual(390)
  })

  test('Konten zeigt am Handy den Verlauf und öffnet die gefilterten Buchungen', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 800 })
    await page.goto('/admin/finance/konten?jahr=2026')
    await expect(
      page.getByRole('heading', { name: 'Konten', level: 1 })
    ).toBeVisible()
    const sparkasse = page.getByRole('region', { name: /^Sparkasse/ })
    await expect(sparkasse.getByText('im Minus')).toBeVisible()
    await expect(sparkasse.getByText('Stand 09.02.2026')).toBeVisible()
    await expect(
      page
        .getByRole('region', { name: 'Kontostand im Verlauf 2026' })
        .locator('.recharts-line-curve')
    ).toHaveCount(2)
    expect(
      await page.locator('html').evaluate((html) => html.scrollWidth)
    ).toBeLessThanOrEqual(390)
    await sparkasse.getByRole('link', { name: 'Buchungen ansehen' }).click()
    await expect(page).toHaveURL(/\/admin\/finance\/buchungen\?konto=ksk$/)
    await expect(page.getByText('2 Buchungen (gefiltert)')).toBeVisible()
    await expect(page.getByRole('combobox', { name: /^Konto/ })).toHaveText(
      'Sparkasse (2)'
    )
    await page.getByRole('button', { name: 'Filter zurücksetzen' }).click()
    await expect(page).toHaveURL(/\/admin\/finance\/buchungen$/)
    await expect(page.getByText('3 Buchungen', { exact: true })).toBeVisible()
  })

  test('Heute zeigt den letzten Kassentag, den API-Status und öffnet die Beleg-Erfassung', async ({
    page,
  }) => {
    const productCount = await apiCount('/api/products')
    expect(productCount).toBeGreaterThan(0)

    await page.goto('/admin')
    await expect(page).toHaveTitle('Heute - Bäckerei Heusser')
    await expect(
      page.getByRole('heading', { name: 'Heute', level: 1 })
    ).toBeVisible()
    await expect(
      page.getByText(`API erreichbar · ${productCount} Produkte`)
    ).toBeVisible()
    await expect(
      page.getByRole('region', { name: 'Kasse' }).getByText(/^Stand:/)
    ).toBeVisible()

    await page.getByRole('link', { name: 'Beleg fotografieren' }).click()
    await expect(page).toHaveURL(/\/admin\/finance\/belege\?foto=1$/)
    const upload = page.getByRole('dialog', { name: 'Beleg erfassen' })
    await expect(upload).toBeVisible()
    const [chooser] = await Promise.all([
      page.waitForEvent('filechooser'),
      upload
        .getByRole('button', { name: 'Beleg fotografieren' })
        .press('Enter'),
    ])
    expect(await chooser.element().getAttribute('capture')).toBe('environment')
    await upload.getByRole('button', { name: 'Schließen' }).press('Enter')
    await expect(page).toHaveURL(/\/admin\/finance\/belege$/)
    await expect(upload).toBeHidden()
    await expect(
      page.getByRole('button', { name: 'Beleg fotografieren' })
    ).toBeFocused()
  })

  test('Produkte: Liste aus /api/hq-products, Bearbeiten öffnet sich', async ({
    page,
  }) => {
    const productCount = await apiCount('/api/hq-products')

    await page.goto('/admin/products')
    await expect(page.getByRole('heading', { level: 1 })).toContainText(
      'Produkte'
    )
    await expect(page.getByText(`Produktliste (${productCount})`)).toBeVisible()
    // Tabelle am PC, Karten am Handy - beide tragen `product-row-<id>`.
    const rows = page.locator('[data-testid^="product-row-"]')
    await expect(rows).toHaveCount(productCount)

    const firstName = (
      await rows.first().getByTestId('product-name').innerText()
    )
      .split('\n')[0]
      .trim()
    const editButton = rows
      .first()
      .getByRole('button', { name: `${firstName} bearbeiten` })
    await clickUntilURL(page, editButton, /\/admin\/products\/[^/]+$/)
    await expect(page.getByLabel('Produktname')).toHaveValue(firstName)
    await expect(page.getByLabel(/^Preis \(EUR\)/)).not.toHaveValue('')
  })

  test('unbekanntes Produkt endet nicht in einem leeren Formular', async ({
    page,
  }) => {
    await page.goto('/admin/products/gibt-es-nicht')
    await expect(page.getByRole('main')).toContainText(/nicht gefunden/i)
    await expect(page.getByLabel('Produktname')).toHaveCount(0)
  })

  test('Backschrank: Partner aus der Datenbank, Besuchsauswertung als CSV mit Token', async ({
    page,
  }) => {
    const partners = await apiCount('/api/partners')
    expect(partners).toBeGreaterThan(0)

    await page.goto('/admin/partners')
    const reportLink = page
      .getByRole('link', { name: 'Besuchsauswertung' })
      .first()
    await expect(reportLink).toBeVisible()
    await clickUntilURL(page, reportLink, /\/admin\/partners\/\d+\/report/)
    await expect(
      page.getByRole('heading', { name: 'Besuchsauswertung' })
    ).toBeVisible()

    const exportButton = page.getByRole('button', { name: 'CSV exportieren' })
    await expect(exportButton).toBeEnabled()
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      exportButton.click(),
    ])
    expect(download.suggestedFilename()).toMatch(
      /^backschrank-[a-z0-9-]+-\d{4}-\d{2}-\d{2}-bis-\d{4}-\d{2}-\d{2}\.csv$/
    )
    await expect(page.getByText(/CSV-Export fehlgeschlagen/)).toHaveCount(0)
  })

  // Je Seite ein eigener Test: ein `goto` direkt nach dem vorigen konnte im
  // Dev-Server an dessen später Client-Navigation abbrechen (ERR_ABORTED).
  for (const [path, what] of [
    ['/admin/partners', 'Backschrank'],
    ['/admin/reports', 'Kasse'],
    ['/admin/users', 'Benutzer & Stationen'],
    ['/admin/abgleich', 'Abgleich'],
    ['/admin/analytics', 'Kasse – Übersicht'],
    ['/admin/finance', 'Finanzen'],
    ['/admin/finance/tagesziel', 'Tagesziel'],
    ['/admin/finance/kennzahlen', 'Kennzahlen'],
    ['/admin/finance/konten', 'Konten'],
  ] as const) {
    test(`${what} laden für den Inhaber ohne Fehlerhinweis`, async ({
      page,
    }) => {
      await page.goto(path)
      await expect(
        page.getByRole('heading', { level: 1, name: what, exact: true })
      ).toBeVisible()
      await expect(page).toHaveTitle(`${what} - Bäckerei Heusser`)
      await expect(page.getByText('Nur für Inhaber')).toHaveCount(0)
      await expect(page.getByText('Keine Berechtigung')).toHaveCount(0)
      await expect(page.getByText(/Kein Zugriff/)).toHaveCount(0)
      await expect(page.getByText(/konnten nicht geladen werden/)).toHaveCount(
        0
      )
    })
  }

  for (const { section, start, tabs } of [
    {
      section: 'Kasse',
      start: '/admin/reports/2026-03-31',
      tabs: [
        ['Tage', '/admin/reports'],
        ['Übersicht', '/admin/analytics'],
        ['Umsatz', '/admin/analytics/revenue'],
        ['Produkte', '/admin/analytics/products'],
      ],
    },
    {
      section: 'Rest & Abgleich',
      start: '/admin/abgleich',
      tabs: [
        ['Abgleich', '/admin/abgleich'],
        ['Rest-Auswertung', '/admin/rest/auswertung'],
      ],
    },
  ]) {
    test(`${section}: Reiter wechseln und markieren den Menüeintrag`, async ({
      page,
    }) => {
      await page.goto(start)
      const navigation = page.getByRole('navigation', {
        name: `${section}-Reiter`,
      })
      const sidebar = page.getByRole('navigation', { name: 'Hauptnavigation' })
      const activeSection = sidebar.getByRole('link', {
        name: new RegExp(`^${section}`),
      })
      await expect(navigation.getByRole('link')).toHaveText(
        tabs.map(([label]) => label)
      )
      await expect(
        navigation.getByRole('link', { name: tabs[0][0] })
      ).toHaveAttribute('aria-current', 'page')

      for (const width of [390, 820, 1180]) {
        await page.setViewportSize({
          width,
          height: width === 820 ? 1180 : 800,
        })
        await expect(navigation).toBeVisible()
        expect(
          await page.locator('html').evaluate((html) => html.scrollWidth)
        ).toBeLessThanOrEqual(width)
      }
      await expect(activeSection).toHaveAttribute('aria-current', 'page')

      for (const [label, href] of tabs) {
        const tab = navigation.getByRole('link', { name: label, exact: true })
        await clickUntilURL(page, tab, new RegExp(`${href}$`))
        await expect(tab).toHaveAttribute('aria-current', 'page')
        await expect(activeSection).toHaveAttribute('aria-current', 'page')
        await expect(
          sidebar.getByRole('link', { name: /^Rest am Abend/ })
        ).not.toHaveAttribute('aria-current')
      }
      await page.emulateMedia({ media: 'print' })
      await expect(navigation).toBeHidden()
    })
  }

  for (const [label, path, printView] of [
    ['Monat', '/admin/finance/monat', 'month-print'],
    ['Jahr', '/admin/finance/jahr', 'year-print'],
  ]) {
    test(`Finanzen-Reiter ${label} bleiben beim Drucken ausgeblendet`, async ({
      page,
    }) => {
      await page.goto(path)
      const finance = page.getByRole('navigation', { name: 'Finanzen-Reiter' })
      await expect(finance.getByRole('link', { name: label })).toHaveAttribute(
        'aria-current',
        'page'
      )
      const printDocument = page.getByTestId(printView)
      await expect(printDocument).toBeAttached()
      await page.emulateMedia({ media: 'print' })
      await expect(printDocument).toBeVisible()
      await expect(finance).toBeHidden()
    })
  }

  test('Kassentag druckt die Kennzahlen ohne Reiterleiste', async ({
    page,
  }) => {
    await page.goto('/admin/reports/2026-03-31')
    const tabs = page.getByRole('navigation', {
      name: 'Kasse-Reiter',
    })
    await expect(tabs.getByRole('link', { name: 'Tage' })).toHaveAttribute(
      'aria-current',
      'page'
    )
    await page.emulateMedia({ media: 'print' })
    await expect(page.getByLabel('Kennzahlen des Tages')).toBeVisible()
    await expect(tabs).toBeHidden()
  })

  test('Vorbestellungen erreichen die Tagesübersicht und Sammelstelle über Reiter', async ({
    page,
  }) => {
    await page.goto('/admin/preorders')
    const tabs = page.getByRole('navigation', {
      name: 'Vorbestellungen-Reiter',
    })
    const dayTab = tabs.getByRole('link', { name: 'Tagesübersicht' })
    const moersbachTab = tabs.getByRole('link', {
      name: 'Sammelstelle Mörsbach',
    })
    await expect(tabs.getByRole('link', { name: 'Liste' })).toHaveAttribute(
      'aria-current',
      'page'
    )
    await clickUntilURL(page, dayTab, /\/admin\/preorders\/tag(?:\?|$)/)
    await expect(dayTab).toHaveAttribute('aria-current', 'page')
    await clickUntilURL(
      page,
      moersbachTab,
      /\/admin\/delivery\/preorders(?:\?|$)/
    )
    await expect(moersbachTab).toHaveAttribute('aria-current', 'page')
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
    await expect(
      page.getByRole('alert').filter({ hasText: /Fehler/ })
    ).toHaveCount(0)
    await page.setViewportSize({ width: 1180, height: 800 })
    const nav = page.getByRole('navigation', { name: 'Hauptnavigation' })
    await expect(
      nav.getByRole('link', { name: /^Vorbestellungen/ })
    ).toHaveAttribute('aria-current', 'page')
    await expect(
      nav.getByRole('link', { name: /Sammelstelle Mörsbach/ })
    ).toHaveCount(0)
    for (const width of [1180, 820, 390]) {
      await page.setViewportSize({ width, height: width === 820 ? 1180 : 800 })
      await expect(moersbachTab).toBeInViewport()
      expect(
        await page.locator('html').evaluate((html) => html.scrollWidth)
      ).toBeLessThanOrEqual(width)
    }
  })
})

test.describe('Rollen', () => {
  test('Verkauf kann Rest am Abend öffnen, die Auswertung bleibt gesperrt', async ({
    page,
  }) => {
    await signIn(page, 'verkauf')
    await page.goto('/admin/rest')
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(
      'Rest am Abend'
    )
    await expect(
      page.getByRole('link', { name: 'Auswertung', exact: true })
    ).toHaveCount(0)
    await page.goto('/admin/rest/auswertung')
    await expect(page.getByText(/Kein Zugriff/).first()).toBeVisible()
    await expect(
      page.getByRole('navigation', { name: 'Rest & Abgleich-Reiter' })
    ).toHaveCount(0)
  })

  test('Verkauf sieht Produkte ohne Bearbeiten und keine Finanzen', async ({
    page,
  }) => {
    await signIn(page, 'verkauf')
    await page.goto('/admin/products')
    await expect(page.getByText(/Produktliste \(\d+\)/)).toBeVisible()
    await expect(
      page.getByRole('button', { name: /Neues Produkt/ })
    ).toHaveCount(0)
    await expect(page.getByRole('button', { name: /bearbeiten$/ })).toHaveCount(
      0
    )

    await page.goto('/admin/finance')
    await expect(page.getByText(/Kein Zugriff/).first()).toBeVisible()
    await expect(
      page.getByRole('navigation', { name: 'Finanzen-Reiter' })
    ).toHaveCount(0)
  })

  test('Inhaber an der PIN-Station: Finanzen verlangen die Passwort-Anmeldung', async ({
    page,
  }) => {
    await signIn(page, 'station')
    await page.goto('/admin/finance')
    // Seit W4-verify r2 steht /admin/finance in PERSONAL_ONLY_ROUTES: das
    // Layout sperrt die Seite an der Station, bevor sie selbst lädt.
    await expect(page.getByText(/Kein Zugriff/).first()).toBeVisible()
    await expect(
      page.getByRole('navigation', { name: 'Finanzen-Reiter' })
    ).toHaveCount(0)
    await expect(
      page.getByText(
        'Diese Seite ist an einer Station nicht verfügbar. Bitte an einem eigenen Gerät mit Benutzername und Passwort anmelden.'
      )
    ).toBeVisible()
    // kein Weg zur Passwort-Anmeldung am Stationsgerät (F4-Review)
    await expect(page.getByRole('link', { name: /anmelden/i })).toHaveCount(0)
  })
})

/** Klickt, bis die URL wechselt - der Dev-Server hydriert spät. */
async function clickUntilURL(page: Page, target: Locator, url: RegExp) {
  await expect(async () => {
    if (!url.test(page.url())) await target.click({ timeout: 2_000 })
    await expect(page).toHaveURL(url, { timeout: 2_000 })
  }).toPass({ timeout: 20_000 })
}

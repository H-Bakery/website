/**
 * @fileoverview Die Landing, wie sie wirklich ausgeliefert wird.
 *
 * In CI läuft diese Suite gegen den statischen Export in
 * `apps/bakery-landing/out/` - dieselben Dateien, die nach GitHub Pages gehen.
 * Der Export verwendet den synthetischen Katalog aus `tools/e2e/hq-products`.
 * Deshalb steht hier keine feste Produktzahl; geprüft wird, dass die Seite
 * zeigt, was ihre Daten hergeben, und dass jede Karte auf eine existierende
 * Detailseite führt.
 */

import { expect, test, type Page } from '@playwright/test'

/** Alle Produktkarten des Sortiments (jede Karte ist ein Link zur Detailseite). */
function productCards(page: Page) {
  return page
    .getByRole('region', { name: 'Produkt Liste' })
    .locator('a[href^="/products/"]')
}

test.describe('Startseite', () => {
  test('lädt mit Titel, Überschrift und SEO-Tags', async ({ page }) => {
    await page.goto('/')

    await expect(page).toHaveTitle(/Bäckerei Heusser/)
    await expect(page.getByRole('heading', { level: 1 })).toContainText(
      'Bäckerei Heusser'
    )

    await expect(page.locator('meta[name="description"]')).toHaveAttribute(
      'content',
      /Backwaren|Bäckerei/
    )
    await expect(page.locator('meta[property="og:title"]')).toHaveAttribute(
      'content',
      /Bäckerei Heusser/
    )
    // Strukturierte Daten (LocalBusiness usw.) sind Teil des Exports.
    expect(
      await page.locator('script[type="application/ld+json"]').count()
    ).toBeGreaterThan(0)
  })

  test('Öffnungsstatus führt zum Wochenplan und Ofenwappen zum Rundgang auf „Über uns“', async ({
    page,
    isMobile,
  }) => {
    // Auch im schmalen Desktop-Layout muss Platz für Siegel und Status sein.
    if (!isMobile) await page.setViewportSize({ width: 961, height: 800 })
    await page.clock.setFixedTime(new Date('2026-12-15T17:00:00Z'))
    await page.goto('/')

    await expect(
      page.getByRole('heading', { name: 'Ein Blick in unsere Bäckerei' })
    ).toHaveCount(0)
    const hours = page.getByRole('link', {
      name: /Jetzt geschlossen Öffnet Mittwoch/,
    })
    const seal = page.getByRole('link', {
      name: /Über uns – Bäckerhandwerk seit 1933/,
    })
    await expect(hours).toBeInViewport()
    await expect
      .poll(() =>
        seal.evaluate((link) => link.querySelector('img')?.naturalWidth ?? 0)
      )
      .toBeGreaterThan(0)
    const statusBox = await hours.boundingBox()
    const sealBox = await seal.boundingBox()
    if (!statusBox || !sealBox) throw new Error('Status oder Siegel fehlt')
    expect(
      sealBox.y + sealBox.height <= statusBox.y ||
        sealBox.x >= statusBox.x + statusBox.width
    ).toBe(true)

    await hours.click()
    await expect(page).toHaveURL(/#location-hours$/)
    await expect(page.locator('#location-hours table')).toBeInViewport()

    await seal.click()
    await expect(page).toHaveURL(/\/about$/)
    const tour = page.getByRole('region', {
      name: 'Ein Blick in unsere Bäckerei',
    })
    await expect(
      tour.getByRole('link', { name: 'Digitale Bäckerei öffnen' })
    ).toHaveAttribute('href', '/digitale-baeckerei/')
  })

  test('Kopfzeile führt zu Sortiment, Neuigkeiten, Über uns, Kontakt und Bestellen', async ({
    page,
    isMobile,
  }) => {
    test.skip(
      isMobile,
      'Auf dem Handy steckt die Navigation im Menü - eigener Test.'
    )
    await page.goto('/')

    const nav = page
      .getByRole('banner')
      .getByRole('navigation', { name: 'Hauptnavigation' })
    for (const [label, path, heading] of [
      ['Sortiment', '/products', 'Unser Sortiment'],
      ['Neuigkeiten', '/news', 'Neuigkeiten'],
      ['Über uns', '/about', 'Über uns'],
      ['Kontakt', '/contact', 'Kontakt'],
      ['Bestellen', '/bestellen', 'Bestellen'],
    ] as const) {
      await nav.getByRole('link', { name: label, exact: true }).click()
      await expect(page).toHaveURL(new RegExp(`${path}$`))
      await expect(page.getByRole('heading', { level: 1 })).toContainText(
        heading
      )
      // Die aktuelle Seite ist in der Leiste markiert.
      await expect(
        nav.getByRole('link', { name: label, exact: true })
      ).toHaveAttribute('aria-current', 'page')
    }

    // Das Logo führt zurück auf die Startseite.
    await page
      .getByRole('link', { name: 'Bäckerei Heusser – Startseite' })
      .click()
    await expect(page).toHaveURL(/\/$/)
  })

  test('mobiles Menü öffnet als Dialog, schließt und navigiert', async ({
    page,
    isMobile,
  }) => {
    test.skip(!isMobile, 'Nur im Mobilprofil sichtbar.')
    await page.goto('/')

    const openButton = page.getByRole('button', { name: 'Menü öffnen' })
    const menu = page.getByRole('dialog', { name: 'Hauptmenü' })

    // Vor der Hydrierung tut der Knopf noch nichts - dann noch einmal tippen,
    // aber nur, solange der Dialog nicht schon offen ist.
    await expect(async () => {
      if (!(await menu.isVisible())) await openButton.click({ timeout: 2_000 })
      await expect(menu).toBeVisible({ timeout: 2_000 })
    }).toPass()

    // Der Dialog hat seinen eigenen Knopf zum Schließen.
    await expect(
      menu
        .getByRole('navigation', { name: 'Hauptnavigation' })
        .getByRole('link', { name: 'Kontakt' })
    ).toHaveAttribute('href', '/contact')
    await menu.getByRole('button', { name: 'Menü schließen' }).click()
    await expect(menu).toBeHidden()

    // Escape schließt ihn ebenfalls.
    await openButton.click()
    await expect(menu).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(menu).toBeHidden()

    await openButton.click()
    await menu.getByRole('link', { name: 'Über uns' }).click()
    await expect(page).toHaveURL(/\/about$/)
    await expect(page.getByRole('heading', { level: 1 })).toContainText(
      'Über uns'
    )
    await expect(menu).toBeHidden()
  })

  test('Sprunglink führt an der Kopfzeile vorbei zum Inhalt', async ({
    page,
    isMobile,
  }) => {
    test.skip(isMobile, 'Tastaturbedienung - einmal reicht.')
    await page.goto('/contact')

    await page.keyboard.press('Tab')
    const skipLink = page.getByRole('link', { name: 'Zum Inhalt springen' })
    await expect(skipLink).toBeFocused()
    await expect(skipLink).toBeInViewport()

    await page.keyboard.press('Enter')
    await expect(page.locator('main#inhalt')).toBeFocused()
  })
})

test.describe('Sortiment', () => {
  test('zeigt Produkte, filtert nach Kategorie und öffnet ein Produkt', async ({
    page,
  }) => {
    await page.goto('/products')
    await expect(page.getByRole('heading', { level: 1 })).toContainText(
      'Unser Sortiment'
    )

    // Ohne Daten wäre die Seite "fertig", aber leer - genau das darf hier
    // nicht als Erfolg durchgehen.
    expect(await productCards(page).count()).toBeGreaterThan(0)

    // Kategoriefilter: danach trägt jede sichtbare Karte den Chip „Brot“.
    // Die Filterleiste steht im DOM vor den Karten (die denselben Text als
    // Chip tragen), deshalb `first()`.
    await page.getByText('Brot', { exact: true }).first().click()
    const brotChip = page.locator('.MuiChip-label', { hasText: /^Brot$/ })
    await expect(
      productCards(page).first().locator('.MuiChip-label')
    ).toContainText('Brot')
    expect(await productCards(page).count()).toBeGreaterThan(0)
    await expect(productCards(page).filter({ hasNot: brotChip })).toHaveCount(0)

    // Die Karte führt auf die Detailseite mit demselben Namen.
    const first = productCards(page).first()
    const name = (await first.getByRole('heading').first().innerText()).trim()
    await first.click()
    await expect(page).toHaveURL(/\/products\/[^/]+$/)
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(name)
  })

  test('Suche grenzt die Liste ein und lässt sich zurücksetzen', async ({
    page,
  }) => {
    await page.goto('/products')
    const first = productCards(page).first()
    await expect(first).toBeVisible()
    const name = (await first.getByRole('heading').first().innerText()).trim()

    // Datengetrieben: der Name der ersten Karte muss sich selbst finden -
    // und nichts anderes bleiben.
    const search = page.getByLabel('Produkte suchen')
    await search.fill(name)
    await expect(productCards(page).first()).toContainText(name)
    await expect(productCards(page).filter({ hasNotText: name })).toHaveCount(0)

    await search.fill('zzzz-gibt-es-nicht')
    await expect(page.getByText('Keine Produkte gefunden')).toBeVisible()
    await page.getByRole('button', { name: 'Suche zurücksetzen' }).click()
    await expect(search).toHaveValue('')
    expect(await productCards(page).count()).toBeGreaterThan(0)
  })
})

test.describe('Seiten', () => {
  test('Startseite und Neuigkeiten verlinken das Instagram-Profil mit lokalen Bildern', async ({
    page,
  }) => {
    const profile = 'https://www.instagram.com/baeckereiheusser/'
    const requests: string[] = []
    page.on('request', (request) => {
      if (/(^|\.)instagram\.com$/.test(new URL(request.url()).hostname))
        requests.push(request.url())
    })
    for (const path of ['/', '/news']) {
      await page.goto(path)
      const section = page.getByRole('region', {
        name: 'Heusser auf Instagram',
      })
      const profileLink = section.getByRole('link', {
        name: /@baeckereiheusser/,
      })
      await expect(profileLink).toBeVisible()
      await expect(profileLink).toHaveAttribute('href', profile)
      await expect(profileLink).toHaveAttribute('rel', 'noopener noreferrer')
      await expect(profileLink).toHaveAttribute('target', '_blank')
      await expect(
        page.getByRole('contentinfo').getByRole('link', { name: 'Instagram' })
      ).toHaveAttribute('href', profile)
      await section.scrollIntoViewIfNeeded()
      const photos = section.locator('img')
      await expect(photos).toHaveCount(3)
      await expect
        .poll(() =>
          photos.evaluateAll((images: HTMLImageElement[]) =>
            images.every(
              (img) =>
                img.naturalWidth > 0 &&
                new URL(img.currentSrc).origin === location.origin
            )
          )
        )
        .toBe(true)
    }
    expect(requests).toEqual([])
  })

  for (const archived of [false, true]) {
    const section = archived ? 'Archiv' : 'Neuigkeiten'
    test(`${section} – zum Beitrag mit Seitenpfad und zurück`, async ({
      page,
    }) => {
      await page.goto('/news')
      const articles = page.getByRole('main').getByRole('article')
      const badge = page.getByText('Archiv', { exact: true })
      const first = archived
        ? articles.filter({ has: badge }).first()
        : articles.filter({ hasNot: badge }).first()
      const title = await first.getByRole('heading').innerText()
      const date = (await first.locator('time').getAttribute('datetime')) ?? ''
      expect(date).toMatch(/^\d{4}-\d{2}-\d{2}$/)
      await first.getByRole('link').click()
      await expect(page).toHaveURL(/\/news\/[^/]+$/)
      await expect(page.getByRole('heading', { level: 1 })).toHaveText(title)
      await expect(
        page
          .getByRole('navigation', { name: 'Seitenpfad' })
          .getByRole('link', { name: 'Neuigkeiten' })
      ).toHaveAttribute('href', '/news')
      const article = page.getByRole('main').getByRole('article').first()
      await expect(article.locator('time')).toHaveAttribute('datetime', date)
      await expect(article.getByText('Archiv', { exact: true })).toHaveCount(
        archived ? 1 : 0
      )
      if (archived) {
        await expect(
          article.getByText(/Dieser Beitrag stammt aus dem Archiv/)
        ).toBeVisible()
        await expect(page).toHaveTitle(/Archiv/)
      }
      const path = new URL(page.url()).pathname
      await expect(
        page.getByRole('main').locator(`a[href="${path}"]`)
      ).toHaveCount(0)
      await page.getByRole('link', { name: 'Alle Neuigkeiten' }).click()
      await expect(page).toHaveURL(/\/news$/)
    })
  }

  for (const path of ['/datenschutz', '/imprint']) {
    test(`Sprunglinks auf ${path} führen zu sichtbaren Abschnitten`, async ({
      page,
    }) => {
      await page.goto(path)
      const links = page
        .getByRole('navigation', { name: 'Auf dieser Seite' })
        .getByRole('link')
      for (const href of await links.evaluateAll((items) =>
        items.map((item) => item.getAttribute('href'))
      )) {
        if (!href?.startsWith('#')) throw new Error('Sprungziel fehlt')
        await expect(page.locator(href).locator('h2')).toHaveCount(1)
      }
      await links.last().click()
      await expect(page.locator('section:target h2')).toBeInViewport()
      await page.getByRole('link', { name: /Nach oben/ }).click()
      await expect(page.getByRole('heading', { level: 1 })).toBeInViewport()
    })
  }

  test('Kontakt nennt Öffnungszeiten', async ({ page }) => {
    await page.clock.setFixedTime(new Date('2026-12-15T17:00:00Z'))
    await page.goto('/contact')
    await expect(page.getByRole('heading', { level: 1 })).toContainText(
      'Kontakt'
    )
    const main = page.getByRole('main')
    await expect(main).toContainText('Öffnungszeiten')
    await expect(main).toContainText('Montag')
    await expect(main).toContainText('Samstag')
    await main
      .getByRole('link', { name: /Jetzt geschlossen Öffnet Mittwoch/ })
      .click()
    await expect(
      main.getByRole('table', { name: 'Öffnungszeiten der Woche' })
    ).toBeInViewport()
    await main.getByRole('link', { name: /^Adresse/ }).click()
    await expect(
      main.getByRole('heading', { name: 'So finden Sie uns' })
    ).toBeInViewport()
  })

  test('Offline-Seite zeigt Öffnungszeiten und Kontakt ohne weitere Downloads', async ({
    page,
  }) => {
    await page.goto('/offline.html')
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(
      'Sie sind offline'
    )
    await expect(page.getByRole('table')).toContainText('Telefon')
    await expect(
      page.locator('link[rel="stylesheet"], script[src], img')
    ).toHaveCount(0)
    await expect(
      page.getByRole('button', { name: 'Seite neu laden' })
    ).toBeVisible()
  })

  test('unbekannte Adresse liefert die 404-Seite mit Weg zurück', async ({
    page,
  }) => {
    const response = await page.goto('/diese-seite-gibt-es-nicht')
    // Der statische Export antwortet mit 404.html *und* Status 404 - so wie
    // GitHub Pages. Der Dev-Server tut dasselbe.
    expect(response?.status()).toBe(404)
    await expect(page.getByRole('heading', { level: 1 })).toContainText(
      'Seite nicht gefunden'
    )

    // Eigener Titel und nur noindex (kein „index, follow“ aus dem Layout).
    await expect(page).toHaveTitle('Seite nicht gefunden – Bäckerei Heusser')
    const robots = await page
      .locator('meta[name="robots"]')
      .evaluateAll((metas) => metas.map((m) => m.getAttribute('content')))
    expect(robots).toEqual(['noindex'])

    await expect(
      page.getByRole('link', { name: 'Zum Sortiment' })
    ).toHaveAttribute('href', '/products')

    await page
      .getByRole('main')
      .getByRole('link', { name: 'Zur Startseite' })
      .click()
    await expect(page).toHaveURL(/\/$/)
  })
})

test('Bilder wechseln per Tastatur, der Brotplan zeigt Details', async ({
  page,
}) => {
  await page.goto('/')
  const next = page.getByRole('button', { name: 'Nächstes Bild' })
  await expect(page.getByRole('img', { name: /Runder Brotlaib/ })).toBeVisible()
  await expect(async () => {
    await next.press('Enter')
    await expect(page.getByRole('img', { name: /Ladentheke/ })).toBeVisible({
      timeout: 2000,
    })
  }).toPass()
  const previous = page.getByRole('button', { name: 'Vorheriges Bild' })
  await previous.click()
  for (const name of [
    /Runder Brotlaib/,
    /Laugenbrezeln/,
    /Brotregal/,
    /Croissants/,
    /Ladentheke/,
  ]) {
    const image = page.getByRole('img', { name })
    await expect(image).toBeVisible()
    await expect
      .poll(() =>
        image.evaluate(
          (img: HTMLImageElement) => img.complete && img.naturalWidth > 0
        )
      )
      .toBe(true)
    await previous.click()
  }
  await expect(page.getByRole('img', { name: /Runder Brotlaib/ })).toBeVisible()
  await page.getByRole('link', { name: /Brotplan Was/ }).click()
  const day = page.locator('#brotplan details').first()
  await day.locator('summary').click()
  await expect(day.locator('p').first()).toBeVisible()
})

test.describe('Brotplan ohne JavaScript', () => {
  test.use({ javaScriptEnabled: false })

  test('Startseite und Beitrag zeigen dieselben Backtage, Brote und Beschreibungen', async ({
    page,
  }) => {
    const plan = page.getByRole('region', { name: 'Unser Brotplan' })
    await page.goto('/#brotplan')
    const days = plan.locator('details')
    await expect(days.locator('summary')).toContainText([
      'Dienstag',
      'Mittwoch',
      'Donnerstag',
      'Freitag',
      'Samstag',
    ])
    const week = await plan.allTextContents()
    await page.goto('/news/brotplan-kirrberg')
    await expect(plan).toHaveText(week)
    await expect(
      plan.getByRole('link', { name: 'Brot vorbestellen' })
    ).toHaveAttribute('href', '/bestellen')

    const counts = [2, 2, 2, 2, 4]
    for (let index = 0; index < counts.length; index++) {
      const day = days.nth(index)
      const summary = day.locator('summary')
      const names = day.locator('p b')
      await expect(names).toHaveCount(counts[index])
      await expect(names.first()).toBeHidden()
      await summary.press('Enter')
      for (const name of await names.all()) {
        await expect(name).toBeVisible()
        await expect(
          summary.getByText(await name.innerText(), { exact: true })
        ).toBeVisible()
      }
    }
  })
})

test('Vegane Auswahl und Suchmaschinendaten sind im statischen HTML verlinkt', async ({
  browser,
  baseURL,
}) => {
  const page = await browser.newPage({ javaScriptEnabled: false, baseURL })
  await page.goto('/')
  await expect(page.locator('meta[name=description]')).toHaveAttribute(
    'content',
    /vegan/i
  )
  const section = page.getByRole('region', { name: 'Vegane Backwaren' })
  await expect(section).toBeVisible()
  const target = section.locator('a[href="/vegan"]')
  await target.click()
  await expect(page).toHaveTitle(/Vegane Backwaren.*Homburg-Kirrberg/)
  await expect(page.locator('link[rel=canonical]')).toHaveAttribute(
    'href',
    /\/vegan$/
  )
  const links = await page
    .locator('main a[href^="/products/"]')
    .evaluateAll((els) => els.map((el) => el.getAttribute('href')))
  const list = (
    await page.locator('script[type="application/ld+json"]').allTextContents()
  )
    .map((text) => JSON.parse(text))
    .find((data) => data['@type'] === 'ItemList')
  if (process.env['LANDING_PRODUKTBILDER_FIXTURE'] === '1') {
    expect(links).toEqual(['/products/3', '/products/18', '/products/24'])
  }
  if (links.length) {
    expect(
      list.itemListElement.map(
        (item: { url: string }) => new URL(item.url).pathname
      )
    ).toEqual(links)

    await page.locator('main a[href^="/products/"]').first().click()
    await expect(
      page
        .getByRole('article')
        .getByRole('link', { name: 'Vegan', exact: true })
    ).toBeVisible()
  } else {
    expect(list).toBeUndefined()
    await expect(
      page.getByText(/kein Artikel als vegan bestätigt/)
    ).toBeVisible()
  }
  await page.close()
})

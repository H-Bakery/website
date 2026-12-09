import { expect, test } from '@playwright/test'
import { apiGet, signIn } from './login'

const PRINT = '/admin/products/preisliste/schilder'
const SIGN = '[data-price-sign]'
const SHEET = '[data-price-sign-page]'
const mm = (value: number) => (value * 96) / 25.4

test('Verkauf öffnet über den Preislisten-Dialog ein Schild für die gewählte Variante', async ({
  page,
}) => {
  await signIn(page, 'verkauf')
  await page.goto('/admin/products')
  await page.getByRole('button', { name: 'Preisliste', exact: true }).click()
  await page.getByRole('button', { name: /^Brot \d+$/ }).click()
  await page.getByRole('radio', { name: 'Schilder' }).click()
  const all = page.getByRole('checkbox', {
    name: 'Alle Produkte der gewählten Kategorien',
  })
  await expect(all).toBeChecked()
  await all.uncheck()
  await page
    .getByRole('checkbox', { name: 'Kornbrot 500g', exact: true })
    .check()
  await page.getByRole('button', { name: 'Ansehen und drucken' }).click()
  await expect(page).toHaveURL(
    new RegExp(`${PRINT}\\?categories=brot&products=kornbrot-500g$`)
  )
  const sign = page.locator(SIGN)
  await expect(sign).toHaveCount(1)
  await expect(sign).toContainText('500 g')
  await expect(sign).toContainText('2,50 €')
})

test('A4-PDF druckt acht ganze Schilder auf Seite eins und das neunte auf Seite zwei', async ({
  page,
}) => {
  type Row = { key: string; variants: { productId: string }[] }
  const categories = 'brot,broetchen'
  const { data } = await apiGet<{ data: { categories: { rows: Row[] }[] } }>(
    `/api/price-list?categories=${categories}`,
    'verkauf'
  )
  const rows = data.categories.flatMap(({ rows }) => rows).slice(0, 9)
  expect(rows).toHaveLength(9)
  const query = new URLSearchParams({
    categories,
    products: rows
      .flatMap(({ variants }) => variants.map(({ productId }) => productId))
      .join(','),
    allergens: '1',
  })
  await signIn(page, 'verkauf')
  await page.goto(`${PRINT}?${query}`)
  await expect(page.locator(SHEET).nth(0).locator(SIGN)).toHaveCount(8)
  await expect(page.locator(SHEET).nth(1).locator(SIGN)).toHaveCount(1)
  await expect(
    page.getByRole('button', { name: 'Drucken / als PDF speichern' })
  ).toBeEnabled()

  await page.emulateMedia({ colorScheme: 'dark', media: 'print' })
  const geometry = await page.locator(SHEET).evaluateAll(
    (pages, signSelector) =>
      pages.map((sheet) => {
        const frame = sheet.getBoundingClientRect()
        return {
          height: frame.height,
          width: frame.width,
          breakAfter: getComputedStyle(sheet).breakAfter,
          color: getComputedStyle(sheet).color,
          background: sheet.parentElement
            ? getComputedStyle(sheet.parentElement).backgroundColor
            : null,
          signs: Array.from(sheet.querySelectorAll(signSelector), (sign) => {
            const bounds = sign.getBoundingClientRect()
            return {
              id: sign.getAttribute('data-price-sign'),
              top: bounds.top - frame.top,
              left: bounds.left - frame.left,
              width: bounds.width,
              height: bounds.height,
              breakInside: getComputedStyle(sign).breakInside,
              fits:
                sign.scrollHeight <= sign.clientHeight &&
                sign.scrollWidth <= sign.clientWidth,
            }
          }),
        }
      }),
    SIGN
  )

  expect(geometry).toHaveLength(2)
  expect(geometry[0].breakAfter).toBe('page')
  expect(geometry[0].signs.map(({ id }) => id)).toEqual(
    rows.slice(0, 8).map(({ key }) => key)
  )
  expect(geometry[1].signs.map(({ id }) => id)).toEqual([rows[8].key])
  for (const sheet of geometry) {
    expect(sheet.height).toBeLessThanOrEqual(mm(297))
    expect(sheet.color).toBe('rgb(17, 17, 17)')
    expect(sheet.background).toBe('rgb(255, 255, 255)')
    sheet.signs.forEach((sign, index) => {
      expect(sign.breakInside).toBe('avoid')
      expect(sign.fits, sign.id ?? '').toBe(true)
      expect(Math.abs(sign.width - mm(105))).toBeLessThan(0.1)
      expect(Math.abs(sign.height - mm(74))).toBeLessThan(0.1)
      expect(Math.abs(sign.top - mm(74 * Math.floor(index / 2)))).toBeLessThan(
        0.1
      )
      expect(Math.abs(sign.left - mm(105 * (index % 2)))).toBeLessThan(0.1)
      expect(sign.top + sign.height).toBeLessThanOrEqual(sheet.height)
      expect(sign.left + sign.width).toBeLessThanOrEqual(sheet.width)
    })
  }

  // Jeder Container beginnt auf einer eigenen Seite und alle Schilder passen hinein.
  await page.emulateMedia({ colorScheme: 'dark', media: null })
  const pdf = await page.pdf({ format: 'A4' })
  expect(pdf.toString('latin1').match(/\/Type\s*\/Page\b/g)).toHaveLength(2)
})

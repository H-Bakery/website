import { expect, test } from '@playwright/test'
import { apiGet, signIn } from './login'

const INFO = '/admin/products/info'
const PRINT = `${INFO}/drucken`
const BLOCK = '[data-product-info-block]'
const PAGE = '[data-product-info-page]'
// A4 hoch mit 13 mm Rand oben und 15 mm unten (a4PortraitPageCss).
const A4_PRINTABLE_HEIGHT = ((297 - 13 - 15) * 96) / 25.4

test('Verkauf kann am Handy nachschlagen und ein Infoblatt nach Kategorien öffnen', async ({
  page,
}) => {
  await signIn(page, 'verkauf')
  await page.goto(INFO)
  const search = page.getByRole('textbox', { name: 'Produktname suchen' })
  await search.fill('Probekruste')
  await expect(page.getByRole('article')).toHaveCount(2)
  const bread = page
    .getByRole('article')
    .filter({ has: page.getByRole('heading', { name: 'Probekruste 500g' }) })
  await expect(bread).toContainText('bitte in der Backstube nachfragen')
  await expect(bread).toContainText('bitte nachfragen')
  const chip = page.getByRole('button', { name: 'Brot', exact: true })
  await expect(chip).toBeVisible()
  expect((await chip.boundingBox())?.height).toBeGreaterThanOrEqual(44)
  await chip.click()
  await page.getByRole('link', { name: 'Infoblatt vorbereiten' }).click()
  await expect(page).toHaveURL(/\/drucken\?categories=brot$/)
  const catalogue = await apiGet<{ data: { category: string }[] }>(
    '/api/products/info',
    'verkauf'
  )
  await expect(page.locator(BLOCK)).toHaveCount(
    catalogue.data.filter(({ category }) => category === 'brot').length
  )
})

test('Infoblatt druckt das ganze Sortiment auf A4 ohne geteilte Produktblöcke', async ({
  page,
}) => {
  await signIn(page, 'verkauf')
  await page.goto(PRINT)
  const catalogue = await apiGet<{ data: { id: string }[] }>(
    '/api/products/info',
    'verkauf'
  )
  await expect(
    page.getByRole('button', { name: 'Drucken / als PDF speichern' })
  ).toBeEnabled()
  await expect(page.locator(BLOCK)).toHaveCount(catalogue.data.length)

  await page.emulateMedia({ colorScheme: 'dark', media: 'print' })
  const geometry = await page
    .locator(PAGE)
    .evaluateAll((pages, blockSelector) => {
      function paintedBackground(element: Element): string {
        const color = getComputedStyle(element).backgroundColor
        return color === 'rgba(0, 0, 0, 0)' && element.parentElement
          ? paintedBackground(element.parentElement)
          : color
      }

      return pages.map((sheet) => {
        const frame = sheet.getBoundingClientRect()
        return {
          height: frame.height,
          background: paintedBackground(sheet),
          color: getComputedStyle(sheet).color,
          breakAfter: getComputedStyle(sheet).breakAfter,
          blocks: Array.from(sheet.querySelectorAll(blockSelector), (block) => {
            const bounds = block.getBoundingClientRect()
            return {
              id: block.getAttribute('data-product-info-block'),
              top: bounds.top - frame.top,
              bottom: bounds.bottom - frame.top,
              breakInside: getComputedStyle(block).breakInside,
              background: paintedBackground(block),
              color: getComputedStyle(block).color,
            }
          }),
        }
      })
    }, BLOCK)
  expect(geometry.length).toBeGreaterThan(1)
  expect(geometry.flatMap(({ blocks }) => blocks.map(({ id }) => id))).toEqual(
    catalogue.data.map(({ id }) => id)
  )
  for (const sheet of geometry.slice(0, -1)) {
    expect(sheet.breakAfter).toBe('page')
  }
  for (const { blocks, height, background, color } of geometry) {
    expect(height).toBeLessThanOrEqual(A4_PRINTABLE_HEIGHT)
    expect(background).toBe('rgb(255, 255, 255)')
    expect(color).toBe('rgb(17, 17, 17)')
    for (const block of blocks) {
      expect(block.breakInside, block.id ?? '').toBe('avoid')
      expect(block.top, block.id ?? '').toBeGreaterThanOrEqual(0)
      expect(block.bottom, block.id ?? '').toBeLessThanOrEqual(height)
      expect(block.background, block.id ?? '').toBe('rgb(255, 255, 255)')
      expect(block.color, block.id ?? '').toBe('rgb(17, 17, 17)')
    }
  }

  // break-after: page beginnt für jeden Container eine neue PDF-Seite.
  // Bei identischer Seitenzahl belegt jeder Container genau eine PDF-Seite.
  // Alle Blöcke passen in ihren Container und damit auf diese Seite.
  await page.emulateMedia({ colorScheme: 'dark', media: null })
  const pdf = await page.pdf({ format: 'A4' })
  const pageCount = pdf.toString('latin1').match(/\/Type\s*\/Page\b/g)?.length
  expect(pageCount).toBe(geometry.length)
})

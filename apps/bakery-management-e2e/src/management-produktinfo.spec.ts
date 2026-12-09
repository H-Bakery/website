import { expect, test } from '@playwright/test'
import { apiGet, signIn } from './login'

const INFO = '/admin/products/info'
const PRINT = `${INFO}/drucken`
const BLOCK = '[data-product-info-block]'
const PAGE = '[data-product-info-page]'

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
  await expect(bread).toContainText('Probemehl dunkel, Wasser, Testansatz')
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

  await page.emulateMedia({ media: 'print' })
  const geometry = await page.locator(PAGE).evaluateAll(
    (pages, blockSelector) =>
      pages.map((sheet) => {
        const frame = sheet.getBoundingClientRect()
        return {
          height: frame.height,
          blocks: Array.from(sheet.querySelectorAll(blockSelector), (block) => {
            const bounds = block.getBoundingClientRect()
            return {
              id: block.getAttribute('data-product-info-block'),
              top: bounds.top - frame.top,
              bottom: bounds.bottom - frame.top,
              breakInside: getComputedStyle(block).breakInside,
            }
          }),
        }
      }),
    BLOCK
  )
  expect(geometry.length).toBeGreaterThan(1)
  expect(geometry.flatMap(({ blocks }) => blocks.map(({ id }) => id))).toEqual(
    catalogue.data.map(({ id }) => id)
  )
  for (const { blocks, height } of geometry) {
    for (const block of blocks) {
      expect(block.breakInside, block.id ?? '').toBe('avoid')
      expect(block.top, block.id ?? '').toBeGreaterThanOrEqual(0)
      expect(block.bottom, block.id ?? '').toBeLessThanOrEqual(height)
    }
  }

  // Chromium paginiert erst beim PDF. Jede gemessene Seite muss genau einem
  // PDF-Seitenobjekt entsprechen (der /Pages-Baum ist kein Seitenobjekt).
  await page.emulateMedia({ media: null })
  const pdf = await page.pdf({ format: 'A4' })
  const pageCount = pdf.toString('latin1').match(/\/Type\s*\/Page\b/g)?.length
  expect(pageCount).toBe(geometry.length)
})

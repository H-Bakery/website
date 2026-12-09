import { expect, test, type Locator } from '@playwright/test'
import { signIn } from './login'

const sessions = [
  {
    role: 'inhaber',
    path: '/admin',
    heading: 'Heute',
    activeLabel: 'Heute',
    labels: ['Heute', 'Vorbestellungen', 'Kasse', 'Finanzen', 'Menü'],
    groups: ['Backen', 'Laden', 'Auswertung', 'Büro', 'Sortiment'],
  },
  {
    role: 'verkauf',
    path: '/admin',
    heading: 'Heute',
    activeLabel: 'Heute',
    labels: ['Heute', 'Vorbestellungen', 'Rest am Abend', 'Menü'],
    groups: ['Backen', 'Laden', 'Sortiment'],
  },
  {
    role: 'backstube',
    // Die Startseite /backstube öffnet das Tablet ohne Verwaltungsnavigation.
    path: '/admin/backzettel',
    heading: 'Backzettel',
    activeLabel: 'Backzettel',
    labels: ['Backzettel', 'Backstube-Tablet', 'Menü'],
    groups: ['Backen', 'Laden'],
  },
  {
    role: 'fahrer',
    path: '/admin/preorders/abholliste',
    heading: /^Abholliste\b/,
    activeLabel: 'Abholliste',
    labels: ['Abholliste', 'Vorbestellungen', 'Menü'],
    groups: ['Laden'],
  },
] as const

async function expectWithinViewport(locator: Locator) {
  await expect(locator).toBeVisible()
  await expect
    .poll(() =>
      locator.evaluate((element) => {
        const { top, right, bottom, left } = element.getBoundingClientRect()
        return Math.max(
          -top,
          right - document.documentElement.clientWidth,
          bottom - document.documentElement.clientHeight,
          -left
        )
      })
    )
    .toBeLessThanOrEqual(1)
}

for (const { role, path, heading, activeLabel, labels, groups } of sessions) {
  for (const { label, mode } of [
    { label: 'Hell', mode: 'light' },
    { label: 'Dunkel', mode: 'dark' },
  ]) {
    test(`Untere Leiste für ${role} auf Handy und Tablet (${label})`, async ({
      page,
    }) => {
      await page.context().addInitScript((mode) => {
        localStorage.setItem(
          'bakery-management-theme',
          JSON.stringify({ mode })
        )
      }, mode)
      await signIn(page, role)
      await page.goto(path)
      await expect(page.locator('html')).toHaveClass(
        new RegExp(`\\b${mode}\\b`)
      )
      await expect(
        page.getByRole('heading', { name: heading, level: 1, exact: true })
      ).toBeVisible()
      const bottom = page.getByRole('navigation', { name: 'Schnellnavigation' })
      const grouped = page.getByRole('navigation', { name: 'Hauptnavigation' })
      const menu = bottom.getByRole('button', { name: 'Menü', exact: true })
      const actions = bottom.getByRole('link').or(menu)
      const expectNoOverflow = () =>
        expect
          .poll(() =>
            page.evaluate(
              () => document.documentElement.scrollWidth <= window.innerWidth
            )
          )
          .toBe(true)

      for (const { width, height } of [
        { width: 390, height: 800 },
        { width: 360, height: 800 },
        { width: 820, height: 1180 },
        { width: 1180, height: 820 },
      ]) {
        await page.setViewportSize({ width, height })
        if (width < 900) {
          await expect(grouped).toBeHidden()
          await expect(bottom).toBeVisible()
          await expect(actions).toHaveText([...labels])
          await expect(
            bottom.getByRole('link', { name: activeLabel, exact: true })
          ).toHaveAttribute('aria-current', 'page')
          for (const action of await actions.all()) {
            const label = action.locator('.MuiBottomNavigationAction-label')
            await expect(label).toBeVisible()
            await expectWithinViewport(action)
            expect(
              await label.evaluate((element) => {
                const target = element.parentElement!.getBoundingClientRect()
                const icon = element
                  .parentElement!.querySelector('svg')!
                  .getBoundingClientRect()
                const text = document.createRange()
                text.selectNodeContents(element)
                return (
                  target.height >= 48 &&
                  target.width >= 48 &&
                  Array.from(text.getClientRects()).every(
                    (rect) =>
                      rect.left >= target.left &&
                      rect.right <= target.right &&
                      rect.top >= icon.bottom &&
                      rect.bottom <= target.bottom
                  )
                )
              })
            ).toBe(true)
          }
          await expectNoOverflow()
          await expect(menu).toHaveAttribute('aria-expanded', 'false')
          await menu.focus()
          await page.keyboard.press('Enter')
        } else {
          await expect(bottom).toBeHidden()
        }

        await expect(grouped).toBeVisible()
        await expect(grouped.getByRole('list', { name: /.+/ })).toHaveCount(
          groups.length
        )
        for (const name of groups) {
          await expect(
            grouped.getByRole('list', { name, exact: true })
          ).toBeVisible()
        }
        await expectNoOverflow()
        if (width === 1180) {
          const descriptions = grouped.locator('.MuiListItemText-secondary')
          await expect(descriptions.first()).toBeVisible()
          expect(
            await descriptions.evaluateAll((items) =>
              items
                .filter((item) => item.scrollWidth > item.clientWidth)
                .map((item) => item.textContent)
            )
          ).toEqual([])
        }

        if (width < 900) {
          await page.keyboard.press('Escape')
          await expect(grouped).toBeHidden()
          await expect(menu).toBeFocused()
          await expect(menu).toHaveAttribute('aria-expanded', 'false')
        }
      }
    })
  }
}

test('Vorbestellung speichern bleibt über der unteren Leiste erreichbar', async ({
  page,
}) => {
  await signIn(page, 'verkauf')
  await page.setViewportSize({ width: 390, height: 800 })
  await page.goto('/admin/preorders/neu')
  const save = page.getByRole('button', {
    name: 'Vorbestellung speichern',
    exact: true,
  })
  const bottom = page.getByRole('navigation', { name: 'Schnellnavigation' })
  await expectWithinViewport(save)
  await expect(bottom).toBeVisible()
  await expect
    .poll(async () => {
      const saveBox = await save.boundingBox()
      const bottomBox = await bottom.boundingBox()
      return saveBox && bottomBox
        ? saveBox.y + saveBox.height - bottomBox.y
        : Infinity
    })
    .toBeLessThanOrEqual(0)
})

import { expect, test } from '@playwright/test'
import { apiSend, signIn } from './login'

const PLAN = '/admin/dienstplan'

test('Dienstplan-Reiter, alte Adressen und Rasterbreite', async ({
  page,
  isMobile,
}, testInfo) => {
  const name = `Test Verkauf ${testInfo.project.name}`
  const { data: employee } = await apiSend<{ data: { id: number } }>(
    'POST',
    '/api/dienstplan/employees',
    { displayName: name, area: 'verkauf', weeklyHours: 20 }
  )
  const { data: shift } = await apiSend<{ data: { id: number } }>(
    'POST',
    '/api/dienstplan/shifts',
    {
      employeeId: employee.id,
      date: '2026-12-01',
      startTime: '06:00',
      endTime: '12:00',
      breakMinutes: 0,
    }
  )
  await signIn(page)

  const tabs = page.getByRole('navigation', { name: 'Dienstplan-Reiter' })
  const menu = page.getByRole('navigation', { name: 'Hauptnavigation' })
  const checkNoOverflow = async () => {
    await expect
      .poll(() =>
        page.evaluate(
          () => document.documentElement.scrollWidth <= window.innerWidth
        )
      )
      .toBe(true)
  }
  const checkTabletWidths = async () => {
    const initial = page.viewportSize()
    if (isMobile || !initial) return
    for (const viewport of [
      { width: 800, height: 1180 },
      { width: 1180, height: 800 },
    ]) {
      await page.setViewportSize(viewport)
      await checkNoOverflow()
    }
    await page.setViewportSize(initial)
  }
  const checkActive = async (label: string) => {
    await expect(
      tabs.getByRole('link', { name: label, exact: true })
    ).toHaveAttribute('aria-current', 'page')
    if (isMobile) {
      await page.getByRole('button', { name: 'Menü', exact: true }).click()
    }
    await expect(
      menu.getByRole('link', { name: /^Dienstplan/ })
    ).toHaveAttribute('aria-current', 'page')
    if (isMobile) {
      await page.keyboard.press('Escape')
      await expect(menu).toBeHidden()
    }
    await checkNoOverflow()
  }

  await page.goto(PLAN)
  await expect(tabs.getByRole('link')).toHaveText([
    'Plan',
    'Stunden & Lohn',
    'Mitarbeiter',
  ])
  await expect(page.getByTestId(`row-${employee.id}`)).toBeVisible()
  await checkActive('Plan')

  await tabs.getByRole('link', { name: 'Stunden & Lohn' }).click()
  await expect(page.getByTestId(`overview-${employee.id}`)).toBeVisible()
  await checkActive('Stunden & Lohn')

  await tabs.getByRole('link', { name: 'Mitarbeiter' }).click()
  await expect(page.getByTestId(`employee-${employee.id}`)).toBeVisible()
  await checkActive('Mitarbeiter')

  await page.goto(`${PLAN}?ansicht=monat&monat=2026-12`)
  await expect(page.getByTestId('month-navigator-value')).toHaveText(
    'Dezember 2026'
  )
  await expect(page.getByTestId(`row-${employee.id}`)).toBeVisible()
  await checkActive('Plan')

  await page.goto(`${PLAN}?ansicht=jahr`)
  await expect(page.getByTestId(`row-${employee.id}`)).toBeVisible()
  await checkActive('Plan')

  await page.goto(`${PLAN}?woche=2026-11-30&bereich=verkauf`)
  await expect(page.getByTestId(`shift-${shift.id}`)).toBeVisible()
  await expect(
    page.getByRole('button', { name: 'Verkauf', exact: true })
  ).toHaveAttribute('aria-pressed', 'true')
  await checkActive('Plan')
  await checkTabletWidths()
  const december = page.getByRole('link', {
    name: /Stunden & Lohn für Dezember 2026/,
  })
  await december.click()
  await expect(page).toHaveURL(
    new RegExp(`${PLAN}/stunden\\?monat=2026-12&bereich=verkauf$`)
  )
  await expect(page.getByTestId(`overview-${employee.id}`)).toBeVisible()
  if (isMobile) {
    await expect(
      page.getByRole('table', { name: 'Stunden und Lohn je Person' })
    ).toHaveCount(0)
    await expect(page.getByTestId(`overview-cost-${employee.id}`)).toBeVisible()
  }
  await checkActive('Stunden & Lohn')
  await checkTabletWidths()

  await page.goto(`${PLAN}/mitarbeiter/${employee.id}`)
  await expect(page.getByRole('heading', { name, level: 1 })).toBeVisible()
  await expect(
    page.getByRole('link', { name: 'Alle Mitarbeiter' })
  ).toHaveAttribute('href', `${PLAN}/mitarbeiter`)
  await checkActive('Mitarbeiter')
})

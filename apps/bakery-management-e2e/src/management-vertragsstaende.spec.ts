import { expect, test } from '@playwright/test'
import { apiGet, apiSend, signIn } from './login'

const PLAN = '/admin/dienstplan'
const API = '/api/dienstplan'

function monthStart(today: string, offset: number): string {
  const [year, month] = today.split('-').map(Number)
  return new Date(Date.UTC(year, month - 1 + offset, 1))
    .toISOString()
    .slice(0, 10)
}

function displayDate(date: string): string {
  return date.split('-').reverse().join('.')
}

test('Vertragsstände im Profil und in Stunden & Lohn', async ({
  page,
  isMobile,
}, testInfo) => {
  await page.setViewportSize(
    isMobile ? { width: 390, height: 844 } : { width: 1440, height: 900 }
  )
  const {
    data: { today },
  } = await apiGet<{ data: { today: string } }>(`${API}/hours?month=2026-12`)
  const next = monthStart(today, 1)
  const entryDate = monthStart(today, -1)
  const month = today.slice(0, 7)
  const { data: employee } = await apiSend<{ data: { id: number } }>(
    'POST',
    `${API}/employees`,
    {
      displayName: `Vera ${testInfo.project.name}`,
      area: 'verkauf',
      entryDate,
      employmentType: 'teilzeit',
      weeklyHours: 20,
      hourlyWageCents: 1500,
    }
  )
  const profile = `${PLAN}/mitarbeiter/${employee.id}`
  const profileApi = `${API}/employees/${employee.id}`
  const contractsApi = `${API}/employees/${employee.id}/contracts`
  const noOverflow = async () => {
    await expect
      .poll(() =>
        page.evaluate(() => {
          const dialog = document.querySelector('[role="dialog"]')
          return (
            document.documentElement.scrollWidth <= window.innerWidth &&
            (!dialog || dialog.scrollWidth <= dialog.clientWidth)
          )
        })
      )
      .toBe(true)
  }

  await signIn(page)
  await page.goto(profile)

  const contracts = page.getByRole('region', { name: /Vertragsstände/ })
  const monthRow = page
    .getByTestId('hours-month-full')
    .locator('xpath=preceding-sibling::dt[1]')
  await expect(monthRow).toContainText(/Soll \d/)
  // textContent, not innerText: toHaveText compares the text content.
  const previousMonth = (await monthRow.textContent()) ?? ''
  const { data: before } = await apiGet<{
    data: { hours: { month: { full: { targetMinutes: number } } } }
  }>(profileApi)
  await expect(contracts.getByRole('listitem')).toHaveCount(1)
  await noOverflow()

  await contracts.getByRole('button', { name: 'Neuer Stand' }).click()
  const create = page.getByRole('dialog', { name: 'Neuer Stand' })
  await expect(create.getByLabel('Gültig ab')).toHaveValue(monthStart(today, 0))
  await create.getByRole('button', { name: '1. nächsten Monats' }).click()
  await expect(create.getByLabel('Gültig ab')).toHaveValue(next)
  await expect(create.getByLabel(/Wochenstunden/)).toHaveValue('20')
  await create.getByLabel(/Wochenstunden/).fill('25')
  await noOverflow()
  const reloaded = page.waitForResponse(
    (response) =>
      new URL(response.url()).pathname === profileApi &&
      response.request().method() === 'GET' &&
      response.ok()
  )
  await create.getByRole('button', { name: 'Speichern' }).click()
  const { data: after } = await (await reloaded).json()
  expect(after.hours.month.full.targetMinutes).toBe(
    before.hours.month.full.targetMinutes
  )
  await expect(create).toBeHidden()
  await expect(contracts.getByRole('listitem')).toHaveCount(2)
  await expect(contracts.getByRole('listitem').first()).toContainText(
    `ab ${displayDate(next)}, noch nicht gültig · Teilzeit · 25 h`
  )
  await expect(contracts.getByRole('listitem').last()).toContainText('20 h')
  await expect(monthRow).toHaveText(previousMonth)
  await noOverflow()

  await page
    .getByRole('region', { name: 'Stammdaten' })
    .getByRole('button', { name: 'Bearbeiten' })
    .click()
  const edit = page.getByRole('dialog')
  await edit.getByLabel(/Wochenstunden/).fill('22')
  await edit.getByRole('radio', { name: /Korrektur/ }).check()
  await expect(edit.getByText(/Ändert auch vergangene Monate/)).toContainText(
    displayDate(entryDate)
  )
  await noOverflow()
  await edit.getByRole('button', { name: 'Speichern' }).click()
  await expect(edit).toBeHidden()
  await expect(contracts.getByRole('listitem').last()).toContainText('22 h')
  await expect(contracts.getByRole('listitem')).toHaveCount(2)

  await contracts
    .getByRole('button', { name: `Stand ab ${displayDate(next)} löschen` })
    .click()
  const confirm = page.getByRole('dialog', { name: 'Vertragsstand löschen?' })
  await confirm.getByRole('button', { name: 'Löschen' }).click()
  await expect(contracts.getByRole('listitem')).toHaveCount(1)
  await expect(contracts.getByText(/noch nicht gültig/)).toBeHidden()

  await apiSend('POST', contractsApi, {
    validFrom: `${month}-02`,
    employmentType: 'teilzeit',
    weeklyHours: 24,
    hourlyWageCents: 1600,
  })
  await page
    .getByRole('navigation', { name: 'Dienstplan-Reiter' })
    .getByRole('link', { name: 'Stunden & Lohn' })
    .click()
  const row = page.getByTestId(`overview-${employee.id}`)
  const contractLink = row.getByRole('link', {
    name: /Vertrag geändert ab 02\./,
  })
  await expect(contractLink).toHaveAttribute(
    'href',
    `${profile}#vertragsstaende`
  )
  await expect(row.getByText('Stundenlohn am Monatsletzten')).toBeVisible()
  await noOverflow()
  await contractLink.click()
  await expect(page).toHaveURL(new RegExp(`${profile}#vertragsstaende$`))
  await expect(
    contracts.getByRole('heading', { name: /Vertragsstände/ })
  ).toBeInViewport()
})

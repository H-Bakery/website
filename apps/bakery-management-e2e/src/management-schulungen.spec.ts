import { expect, test } from '@playwright/test'
import { apiSend, signIn } from './login'

const EMPLOYEES = '/admin/dienstplan/mitarbeiter'

test('Schulung eintragen, in Liste und Nachweis sehen und nach Rückfrage löschen', async ({
  page,
}, testInfo) => {
  const name = `Vera Beispiel ${testInfo.project.name}`
  const officeName = `Max Muster ${testInfo.project.name}`
  const create = (displayName: string, area: string) =>
    apiSend<{ data: { id: number } }>('POST', '/api/dienstplan/employees', {
      displayName,
      area,
    })
  const { data: vera } = await create(name, 'verkauf')
  await create(officeName, 'buero')
  await signIn(page)
  await page.goto(EMPLOYEES)

  const row = page.getByTestId(`employee-${vera.id}`)
  await expect(row.getByText('Schulung offen', { exact: true })).toBeVisible()
  await row.click()
  await page.getByRole('button', { name: 'Schulung eintragen' }).click()
  const dialog = page.getByRole('dialog', { name: 'Schulung eintragen' })
  await expect(dialog.getByRole('combobox', { name: 'Art' })).toHaveText(
    'Hygieneschulung'
  )
  await dialog.getByLabel(/^Datum/).fill('2024-01-10')
  await dialog.getByRole('button', { name: 'Speichern' }).click()
  await expect(page.getByText(/Fällig am 10\.01\.2025/)).toBeVisible()

  await page.goto(EMPLOYEES)
  await expect(
    row.getByText('Schulung überfällig', { exact: true })
  ).toBeVisible()
  await page.getByRole('link', { name: 'Schulungsnachweis' }).click()
  const sheet = page.getByTestId('schulungsnachweis')
  await expect(
    sheet.getByRole('heading', { name: `${name} · Verkauf` })
  ).toBeVisible()
  await expect(
    sheet.getByRole('heading', { name: `${officeName} · Büro` })
  ).toBeVisible()
  const table = sheet.getByRole('table', {
    name: `Pflichtschulungen für ${name}`,
  })
  await expect(table.getByText('10.01.2025', { exact: true })).toBeVisible()
  await page.emulateMedia({ media: 'print' })
  await expect(
    sheet.getByRole('heading', { name: 'Schulungsnachweis', exact: true })
  ).toBeVisible()
  await expect(sheet).toHaveCSS('background-color', 'rgb(255, 255, 255)')
  await expect(
    page.getByRole('button', { name: 'Drucken / als PDF speichern' })
  ).toBeHidden()
  await page.emulateMedia({ media: 'screen' })

  await page.goto(`${EMPLOYEES}/${vera.id}`)
  const remove = page.getByRole('button', {
    name: 'Hygieneschulung am 10.01.2024 löschen',
  })
  await remove.click()
  const confirmation = page.getByRole('dialog', { name: 'Schulung löschen?' })
  await confirmation.getByRole('button', { name: 'Abbrechen' }).click()
  await expect(remove).toBeVisible()
  await remove.click()
  await confirmation.getByRole('button', { name: 'Löschen' }).click()
  await expect(page.getByText('Keine Schulungen eingetragen.')).toBeVisible()
})

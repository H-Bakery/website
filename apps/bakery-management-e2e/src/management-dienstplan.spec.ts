import { expect, test } from '@playwright/test'
import { apiSend, signIn } from './login'

const PLAN = '/admin/dienstplan'

test('Dienstplan-Reiter, alte Adressen und Rasterbreite', async ({
  page,
  isMobile,
}, testInfo) => {
  await page.setViewportSize(
    isMobile ? { width: 390, height: 844 } : { width: 1440, height: 900 }
  )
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
  const hoursTable = page.getByRole('table', {
    name: 'Stunden und Lohn je Person',
  })
  const checkTabletWidths = async (onHoursPage = false) => {
    const initial = page.viewportSize()
    if (isMobile || !initial) return
    for (const viewport of [
      { width: 820, height: 1180 },
      { width: 1180, height: 800 },
    ]) {
      await page.setViewportSize(viewport)
      await checkNoOverflow()
      // Tabelle oder Karten richten sich nach der Breite von <main>, nicht
      // nach dem Fenster (useContentWide, 1024 px). Headless Chromium legt
      // nach dem Umschalten der Größe gelegentlich die Seite ohne feste
      // Seitenleiste an - dann ist <main> breit und die Tabelle richtig.
      if (onHoursPage) {
        await expect
          .poll(() =>
            page.evaluate(() => {
              const main = document.querySelector('main')
              if (!main) return false
              const style = window.getComputedStyle(main)
              const width =
                main.clientWidth -
                parseFloat(style.paddingLeft) -
                parseFloat(style.paddingRight)
              const table = document.querySelector(
                'table[aria-label="Stunden und Lohn je Person"]'
              )
              return width >= 1024 === (table !== null)
            })
          )
          .toBe(true)
      }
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
  // Diese Woche hat die Person nichts: am Schreibtisch steht sie in der
  // Zeile „ohne Eintrag“, am Handy ist die Woche Tag für Tag (TASK-092).
  if (isMobile) {
    await expect(page.getByTestId('week-agenda')).toBeVisible()
  } else {
    await expect(page.getByTestId('idle-verkauf')).toContainText(name)
  }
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
  if (isMobile) await page.getByTestId('agenda-day-2026-12-01').click()
  await expect(page.getByTestId(`shift-${shift.id}`)).toBeVisible()
  await expect(
    page.getByRole('button', { name: 'Verkauf', exact: true })
  ).toHaveAttribute('aria-pressed', 'true')
  await checkActive('Plan')
  await checkTabletWidths()
  // Eine Leiste: Seltenes hinter „Mehr“, kein zweiter Link zu Stunden & Lohn.
  await expect(
    page.getByRole('link', { name: /Stunden & Lohn für/ })
  ).toHaveCount(0)
  const more = page.getByRole('button', { name: 'Mehr', exact: true })
  await more.click()
  await expect(
    page.getByRole('menuitem', { name: 'Schichtvorlagen' })
  ).toBeVisible()
  await page.keyboard.press('Escape')
  if (isMobile) {
    expect((await more.boundingBox())?.height).toBeGreaterThanOrEqual(44)
    // Am Handy steht die Besetzung des Tags gleich im vollen Text.
    await expect(
      page.getByTestId('agenda-besetzung').getByText(/06:00–12:00 .*Test/)
    ).toBeVisible()
    const day = page.getByTestId('agenda-day-2026-12-01')
    expect((await day.boundingBox())?.height).toBeGreaterThanOrEqual(44)
  } else {
    const coverage = page
      .getByTestId('besetzung-2026-12-01')
      .getByText(/06:00–12:00 .*Test/)
      .first()
    await expect(coverage).toBeHidden()
    await page.emulateMedia({ media: 'print' })
    await expect(coverage).toBeVisible()
    await page.emulateMedia({ media: 'screen' })
  }

  const weekHours = page.getByRole('button', {
    name: 'KW 49 in Zahlen (Richtwert)',
  })
  await expect(weekHours).toHaveAttribute('aria-expanded', 'false')
  await weekHours.click()
  await expect(
    page.getByTestId('week-hours').getByTestId('total-plan-week')
  ).toBeVisible()
  await checkNoOverflow()

  await expect(
    tabs.getByRole('link', { name: 'Stunden & Lohn', exact: true })
  ).toHaveAttribute('href', `${PLAN}/stunden?monat=2026-12&bereich=verkauf`)
  await tabs.getByRole('link', { name: 'Stunden & Lohn', exact: true }).click()
  await expect(page).toHaveURL(
    new RegExp(`${PLAN}/stunden\\?monat=2026-12&bereich=verkauf$`)
  )
  await expect(page.getByTestId(`overview-${employee.id}`)).toBeVisible()
  if (isMobile) {
    await expect(hoursTable).toHaveCount(0)
    await expect(page.getByTestId(`overview-cost-${employee.id}`)).toBeVisible()
  } else {
    await expect(
      hoursTable.getByRole('columnheader', { name: /^Plan / })
    ).toBeVisible()
    await expect(
      hoursTable.getByRole('columnheader', { name: /^Soll / })
    ).toBeVisible()
  }
  await checkActive('Stunden & Lohn')
  await checkTabletWidths(true)

  await tabs.getByRole('link', { name: 'Plan', exact: true }).click()
  await expect(page).toHaveURL(
    new RegExp(`${PLAN}\\?ansicht=monat&monat=2026-12&bereich=verkauf$`)
  )
  await expect(page.getByTestId('month-navigator-value')).toHaveText(
    'Dezember 2026'
  )

  await page.goto(`${PLAN}/mitarbeiter/${employee.id}`)
  await expect(page.getByRole('heading', { name, level: 1 })).toBeVisible()
  await expect(
    page.getByRole('link', { name: 'Alle Mitarbeiter' })
  ).toHaveAttribute('href', `${PLAN}/mitarbeiter`)
  await checkActive('Mitarbeiter')
})

test('Nachtschicht über Mitternacht eintragen (TASK-075)', async ({
  page,
  isMobile,
}, testInfo) => {
  // Eindeutig je Projekt und Versuch: Am Handy stehen alle Personen des Tags
  // in einer Liste, auch die eines anderen Projekts oder früheren Versuchs.
  const name = `Test Nacht ${testInfo.project.name} ${testInfo.retry}`
  const { data: employee } = await apiSend<{ data: { id: number } }>(
    'POST',
    '/api/dienstplan/employees',
    { displayName: name, area: 'backstube', entryDate: '2027-01-01' }
  )
  await signIn(page)
  await page.goto(`${PLAN}?woche=2027-01-04`)
  const friday = isMobile
    ? page.getByTestId('agenda-2027-01-08')
    : page.getByTestId(`cell-${employee.id}-2027-01-08`)
  // Die eigene Zeile (am Handy erst nach dem Anlegen eine eigene Zeile).
  const fridayRow = isMobile
    ? friday.getByTestId(`agenda-row-${employee.id}`)
    : friday
  // Ohne Eintrag in der Woche: am Schreibtisch erst die Zeile einblenden,
  // am Handy den Freitag wählen (TASK-092).
  if (isMobile) {
    await page.getByTestId('agenda-day-2027-01-08').click()
  } else {
    await page
      .getByTestId('idle-backstube')
      .getByRole('button', { name: 'Einblenden' })
      .click()
  }
  await friday
    .getByRole('button', {
      name: `Eintrag für ${name} am Fr, 08.01.2027 anlegen`,
    })
    .click()
  await page.getByRole('menuitem', { name: 'Schicht anlegen' }).click()
  const dialog = page.getByRole('dialog')
  await expect(
    dialog.getByText('Früher als Beginn = endet am Folgetag.')
  ).toBeVisible()
  await dialog.getByLabel(/^Beginn/).fill('23:45')
  await dialog.getByLabel(/^Ende/).fill('05:00')
  await expect(
    dialog.getByText('Endet am Folgetag (Sa, 09.01.2027).')
  ).toBeVisible()
  await dialog.getByRole('button', { name: 'Anlegen' }).click()
  await expect(page.getByText('Schicht angelegt.')).toBeVisible()
  // Angezeigt am Starttag mit „(+1)“, am Samstag kein zweiter Eintrag.
  await expect(fridayRow.getByText('23:45–05:00 (+1)')).toBeVisible()
  // 15 min Freitag + 300 min Samstag = 5:15 h in der Woche.
  await expect(
    page.getByTestId(
      isMobile ? `phone-hours-${employee.id}` : `hours-${employee.id}`
    )
  ).toContainText('Plan 5:15 h')
  if (isMobile) {
    await page.getByTestId('agenda-day-2027-01-09').click()
    await expect(
      page
        .getByTestId('agenda-2027-01-09')
        .getByTestId(`agenda-row-${employee.id}`)
    ).toHaveCount(0)
  } else {
    await expect(
      page.getByTestId(`cell-${employee.id}-2027-01-09`).getByText('23:45')
    ).toHaveCount(0)
  }
})

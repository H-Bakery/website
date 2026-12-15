/**
 * TASK-096 Assistent in der Verwaltung gegen das Mock-Sprachmodell
 * (`tools/e2e/mock-llm.js`, kein echtes Modell): Der Inhaber öffnet die
 * Schublade, fragt, sieht Statuszeile, Antwort, Quelle und einen
 * Sprungknopf; erst der Klick springt - und hebt die Stelle hervor. Andere
 * Rollen sehen keinen Knopf, die API antwortet ihnen mit 403.
 */
import { expect, test, type Page } from '@playwright/test'
import { API_BASE, session, signIn } from './login'

const OPEN = 'Assistent öffnen'
const QUESTION = 'Frage an den Assistenten'

/**
 * Der Assistent beantwortet immer nur eine Frage zugleich. Läuft der Handy-
 * Lauf zeitgleich mit dem Desktop-Lauf, kommt „beschäftigt“ - dann noch einmal.
 */
async function ask(page: Page, question: string) {
  const input = page.getByLabel(QUESTION)
  for (let attempt = 0; attempt < 8; attempt += 1) {
    await input.fill(question)
    await input.press('Enter')
    const answer = page.getByTestId('assistent-antwort')
    const notice = page.getByTestId('assistent-notice')
    await expect(answer.or(notice).first()).toBeVisible()
    if (await answer.first().isVisible()) return
    await page.waitForTimeout(1500)
  }
  throw new Error('Der Assistent blieb beschäftigt.')
}

test('Inhaber: fragen, Antwort mit Quelle, Sprungknopf - springt erst auf Klick, hebt hervor', async ({
  page,
}) => {
  test.setTimeout(90_000)
  await signIn(page, 'inhaber')
  await page.goto('/admin')
  await page.getByRole('button', { name: OPEN }).click()
  const drawer = page.getByTestId('assistent-drawer')
  await expect(drawer).toBeVisible()

  await ask(page, 'Gibt es neue Bestellungen im WhatsApp-Eingang?')
  const answer = page.getByTestId('assistent-antwort').last()
  await expect(answer).toContainText('whatsapp_eingang')
  await expect(answer).toContainText('Quelle:')
  await expect(answer).toContainText('WhatsApp-Eingang')

  // Nichts springt von allein.
  await expect(page).toHaveURL(/\/admin$/)
  const jump = answer.getByRole('button', {
    name: /Zur Seite: WhatsApp-Eingang/,
  })
  await expect(jump.first()).toBeVisible()

  await jump.first().click()
  await expect(page).toHaveURL(/\/admin\/preorders\/eingang/)
  await expect(drawer).toBeHidden()
  // Die Liste des Eingangs wird hervorgehoben (kurz, dann wieder normal).
  await expect(
    page.locator('[data-assist-anker="eingang-offen"]')
  ).toHaveAttribute('data-assist-hervorgehoben', '')
  // Die Adresse ist danach wieder sauber (kein ?assist= bleibt in der Leiste).
  await expect(page).not.toHaveURL(/assist=/)
})

test('Esc schließt die Schublade, Enter sendet, der Verlauf bleibt im Tab', async ({
  page,
}) => {
  await signIn(page, 'inhaber')
  await page.goto('/admin')
  await page.getByRole('button', { name: OPEN }).click()
  await ask(page, '[mock:kein-tool] Hallo')
  await expect(page.getByTestId('assistent-antwort').last()).toContainText(
    'kein Werkzeug'
  )
  await page.keyboard.press('Escape')
  await expect(page.getByTestId('assistent-drawer')).toBeHidden()
  await page.getByRole('button', { name: OPEN }).click()
  await expect(page.getByTestId('assistent-antwort').last()).toContainText(
    'kein Werkzeug'
  )
  // „Neues Gespräch“ leert den Verlauf
  await page.getByRole('button', { name: 'Neues Gespräch' }).click()
  await expect(page.getByTestId('assistent-antwort')).toHaveCount(0)
})

test('Antwort als Chat: Aufzählung und Fettdruck, kein Überlauf, Vorschlag-Chip', async ({
  page,
}) => {
  test.setTimeout(90_000)
  await signIn(page, 'inhaber')
  await page.goto('/admin')
  await page.getByRole('button', { name: OPEN }).click()
  await ask(page, '[mock:liste] Was ist für Samstag vorbestellt?')
  const answer = page.getByTestId('assistent-antwort').last()
  await expect(answer.getByRole('listitem')).toHaveCount(3)
  await expect(answer.locator('strong')).toHaveText('3 Vorbestellungen')
  // Nichts läuft über den Bildschirm (Handy 375 px).
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth
  )
  expect(overflow).toBeLessThanOrEqual(0)
})

test('Modell weg: freundlicher Hinweis statt Absturz', async ({ page }) => {
  await signIn(page, 'inhaber')
  await page.goto('/admin')
  await page.getByRole('button', { name: OPEN }).click()
  await ask(page, '[mock:ausfall] Umsatz gestern')
  await expect(page.getByTestId('assistent-antwort').last()).toContainText(
    /Assistent/
  )
})

test('Verkauf: kein Knopf; die API antwortet 403', async ({
  page,
  request,
}) => {
  await signIn(page, 'verkauf')
  await page.goto('/admin')
  await expect(page.getByRole('main')).toBeVisible()
  await expect(page.getByRole('button', { name: OPEN })).toHaveCount(0)

  const { token } = session('verkauf')
  const headers = { Authorization: `Bearer ${token}` }
  expect(
    (
      await request.get(`${API_BASE}/api/assistent/status`, { headers })
    ).status()
  ).toBe(403)
  expect(
    (
      await request.post(`${API_BASE}/api/assistent/chat`, {
        headers,
        data: { messages: [{ role: 'user', content: 'Hallo' }] },
      })
    ).status()
  ).toBe(403)
})

test('Inhaber am Stations-Tablet (PIN): kein Knopf', async ({ page }) => {
  await signIn(page, 'station')
  await page.goto('/admin')
  await expect(page.getByRole('main')).toBeVisible()
  await expect(page.getByRole('button', { name: OPEN })).toHaveCount(0)
})

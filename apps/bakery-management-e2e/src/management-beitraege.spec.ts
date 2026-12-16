/**
 * TASK-101 Beiträge: Der Marketing-Agent legt über sein Token einen Entwurf an,
 * der Verkauf gibt ihn in der Verwaltung frei, der Job veröffentlicht ihn im
 * Test-Adapter. Dazu: der Agent kann nichts freigeben, Upload eines Fotos und
 * „WhatsApp-Status“ von Hand teilen. Erfundene Texte, ein 1×1-Pixel-Bild.
 */
import {
  expect,
  request as playwrightRequest,
  test,
  type Page,
} from '@playwright/test'
import { API_BASE, apiGet, apiStatus, signIn } from './login'

// eslint-disable-next-line @typescript-eslint/no-var-requires
const { E2E_AGENT_TOKEN } = require('../../../tools/e2e/servers') as {
  E2E_AGENT_TOKEN: string
}

interface Entwurf {
  id: number
  status: string
  ergebnisse: Record<string, { ok: boolean; manuell?: boolean }> | null
}

const PIXEL_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64'
)

async function agentPost(path: string, data: unknown) {
  const api = await playwrightRequest.newContext({ baseURL: API_BASE })
  try {
    const response = await api.post(path, {
      headers: { Authorization: `Bearer ${E2E_AGENT_TOKEN}` },
      data,
    })
    return { status: response.status(), body: await response.json() }
  } finally {
    await api.dispose()
  }
}

async function beitrag(id: number): Promise<Entwurf> {
  const { data } = await apiGet<{ data: Entwurf }>(
    `/api/beitraege/${id}`,
    'verkauf'
  )
  return data
}

async function openPage(page: Page) {
  await signIn(page, 'verkauf')
  await page.goto('/admin/beitraege')
  await expect(
    page.getByRole('heading', { name: 'Beiträge', level: 1 })
  ).toBeVisible()
}

test('Entwurf vom Agenten → Freigabe durch den Verkauf → veröffentlicht im Test-Adapter', async ({
  page,
}, testInfo) => {
  test.setTimeout(120_000)
  const run = `${testInfo.project.name}-${Date.now().toString(36)}`
  const text = `Guten Morgen aus der Backstube! (${run})`

  const created = await agentPost('/api/beitraege/agent/entwuerfe', {
    art: 'story',
    texte: { whatsapp: text },
  })
  expect(created.status).toBe(201)
  expect(created.body.data.status).toBe('entwurf')
  const id = created.body.data.id as number

  await test.step('Der Agent kann nichts freigeben', async () => {
    const wrongToken = await playwrightRequest.newContext({ baseURL: API_BASE })
    expect(
      (
        await wrongToken.post(`/api/beitraege/${id}/freigeben`, {
          headers: { Authorization: `Bearer ${E2E_AGENT_TOKEN}` },
        })
      ).status()
    ).toBe(401)
    await wrongToken.dispose()
    expect(
      await apiStatus('POST', `/api/beitraege/${id}/freigeben`, 'fahrer')
    ).toBe(403)
    expect((await beitrag(id)).status).toBe('entwurf')
  })

  await test.step('Der Verkauf sieht den Entwurf und gibt ihn frei', async () => {
    await openPage(page)
    const card = page.getByTestId(`beitrag-card-${id}`)
    await expect(card).toBeVisible()
    await expect(card.getByText(text)).toBeVisible()
    await card.getByRole('button', { name: 'Freigeben' }).click()
    await expect(page.getByTestId(`beitrag-status-${id}`)).not.toHaveText(
      'Entwurf'
    )
  })

  await test.step('Der Job veröffentlicht ihn im Test-Adapter', async () => {
    await expect
      .poll(async () => (await beitrag(id)).status, { timeout: 30_000 })
      .toBe('veroeffentlicht')
    expect((await beitrag(id)).ergebnisse?.['whatsapp']?.ok).toBe(true)
    await page.getByRole('tab', { name: 'Erledigt' }).click()
    await expect(page.getByTestId(`beitrag-status-${id}`)).toHaveText(
      'Veröffentlicht'
    )
  })
})

test('Foto hochladen, Ausverkauf melden: beides liegt für den Agenten bereit', async ({
  page,
}) => {
  test.setTimeout(120_000)
  await openPage(page)
  await page.getByTestId('beitraege-datei').setInputFiles({
    name: 'brot.png',
    mimeType: 'image/png',
    buffer: PIXEL_PNG,
  })
  const dialog = page.getByRole('dialog', { name: 'Foto/Video hochladen' })
  await dialog.getByLabel('Kurze Notiz (optional)').fill('Frische Brote')
  await dialog.getByRole('button', { name: 'Hochladen' }).click()
  await expect(dialog).toBeHidden()

  await page.getByRole('button', { name: 'Ausverkauf melden' }).click()
  const sold = page.getByRole('dialog', { name: 'Ausverkauf melden' })
  await sold.getByRole('checkbox').first().check()
  await sold.getByRole('button', { name: 'Melden' }).click()
  await expect(sold).toBeHidden()

  const api = await playwrightRequest.newContext({ baseURL: API_BASE })
  try {
    const response = await api.get('/api/beitraege/agent/anlaesse', {
      headers: { Authorization: `Bearer ${E2E_AGENT_TOKEN}` },
    })
    const { data } = (await response.json()) as {
      data: { typ: string; nutzerText: string | null }[]
    }
    expect(
      data.some((a) => a.typ === 'upload' && a.nutzerText === 'Frische Brote')
    ).toBe(true)
    expect(data.some((a) => a.typ === 'ausverkauf')).toBe(true)
  } finally {
    await api.dispose()
  }
})

test('WhatsApp-Status: teilen (Web Share) und von Hand als geteilt markieren', async ({
  page,
}, testInfo) => {
  test.setTimeout(120_000)
  const run = `${testInfo.project.name}-${Date.now().toString(36)}`
  const text = `Status von Hand (${run})`
  // Freigegeben, aber in der Zukunft: der Job fasst ihn nicht an.
  const created = await agentPost('/api/beitraege/agent/entwuerfe', {
    art: 'sonstiges',
    texte: { whatsapp: text },
    geplantFuer: new Date(Date.now() + 5 * 24 * 3600 * 1000).toISOString(),
  })
  expect(created.status).toBe(201)
  const id = created.body.data.id as number

  await page.addInitScript(() => {
    ;(window as unknown as { __geteilt: unknown[] }).__geteilt = []
    Object.defineProperty(navigator, 'share', {
      configurable: true,
      value: async (data: unknown) => {
        ;(window as unknown as { __geteilt: unknown[] }).__geteilt.push(data)
      },
    })
    Object.defineProperty(navigator, 'canShare', {
      configurable: true,
      value: () => true,
    })
  })
  await openPage(page)
  // Ein Entwurf steht immer unter „Heute“; nach der Freigabe liegt er unter „Geplant“.
  const card = page.getByTestId(`beitrag-card-${id}`)
  await expect(card).toBeVisible()
  await card.getByRole('button', { name: 'Freigeben' }).click()
  await page.getByRole('tab', { name: 'Geplant' }).click()
  await expect(card).toBeVisible()
  await card.getByRole('button', { name: 'Für WhatsApp-Status teilen' }).click()
  await expect(card.getByText(/Geteilt\. Wenn der Status steht/)).toBeVisible()
  const shared = await page.evaluate(
    () => (window as unknown as { __geteilt: { text: string }[] }).__geteilt
  )
  expect(shared[0].text).toBe(text)
  await card.getByRole('button', { name: 'Als geteilt markieren' }).click()
  await expect
    .poll(async () => (await beitrag(id)).status)
    .toBe('veroeffentlicht')
  expect((await beitrag(id)).ergebnisse?.['whatsapp']).toMatchObject({
    ok: true,
    manuell: true,
  })
})

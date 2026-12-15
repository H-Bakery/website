/**
 * TASK-094 WhatsApp-Antworten: Bestätigungsdialog nach dem Speichern,
 * Rückfrage am Eintrag (inkl. abgelehntem Link) und der Verlauf mit der Antwort
 * der Kundschaft. Die Suite spielt den Empfänger auf der Box: sie ruft die
 * Token-Endpunkte (`/api/eingang/whatsapp/...`) auf. Die API läuft mit
 * `WHATSAPP_ANTWORTEN=an` (tools/e2e/servers.js). Erfundene Namen/Nummern.
 */
import {
  expect,
  request as playwrightRequest,
  test,
  type Locator,
  type Page,
} from '@playwright/test'
import { API_BASE, apiGet, signIn } from './login'

// eslint-disable-next-line @typescript-eslint/no-var-requires
const { E2E_EINGANG_TOKEN } = require('../../../tools/e2e/servers') as {
  E2E_EINGANG_TOKEN: string
}

interface Verlauf {
  richtung: string
  art: string
  kind: string | null
  emoji: string | null
  text: string
  status: string | null
}
interface Entry {
  id: number
  reference: string
  status: string
  whatsapp: { canSend: boolean; replyUnseen: boolean; questionOpen: boolean }
  verlauf?: Verlauf[]
}

const QUICK_NAV = 'Schnellnavigation'
const isNarrow = (page: Page) => (page.viewportSize()?.width ?? 900) < 900

async function press(page: Page, target: Locator) {
  await expect(target).toBeVisible()
  if (isNarrow(page)) {
    await target.evaluate((el) =>
      el.scrollIntoView({ block: 'center', behavior: 'instant' })
    )
    const free = await target.evaluate((el, quickNav) => {
      const rect = el.getBoundingClientRect()
      const nav = document.querySelector(`nav[aria-label="${quickNav}"]`)
      return (
        rect.left >= 0 &&
        rect.right <= document.documentElement.clientWidth &&
        (!nav || rect.bottom <= nav.getBoundingClientRect().top + 0.5)
      )
    }, QUICK_NAV)
    expect(free, 'Ziel im Bild und frei von der Schnellnavigation').toBe(true)
  }
  await target.click()
}

let counter = 0
function reference(): string {
  counter += 1
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
  let n = Date.now() + counter * 104729
  let out = 'W-'
  for (let i = 0; i < 4; i += 1, n = Math.floor(n / 31)) {
    out += alphabet[n % alphabet.length]
  }
  return out
}

async function pickupDay(offset: number): Promise<string> {
  const { pickupDays } = await apiGet<{
    pickupDays: { closed: { date: string }[] }
  }>('/api/preorders/pickup-points', 'verkauf')
  const closed = new Set(pickupDays.closed.map((c) => c.date))
  const day = new Date()
  day.setDate(day.getDate() + 10 + offset)
  for (;;) {
    const iso = `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(
      2,
      '0'
    )}-${String(day.getDate()).padStart(2, '0')}`
    if (day.getDay() !== 1 && !closed.has(iso)) return iso
    day.setDate(day.getDate() + 1)
  }
}

function cartText(ref: string, name: string, date: string): string {
  const [y, m, d] = date.split('-')
  return [
    'Hallo, ich möchte vorbestellen:',
    '',
    '2× Kornbrot 500g',
    '',
    `Abholung: Samstag, ${d}.${m}.${y}, 09:30 Uhr`,
    'Abholort: Laden',
    `Name: ${name}`,
    '',
    'Summe ca. 4,80 € (bezahlt wird bei Abholung)',
    `Bestell-Nr. ${ref}`,
  ].join('\n')
}

/** Der Empfänger: eine Bestellung mit Chat-Kennung, wie der neue Empfänger sie schickt. */
async function receiveOrder(options: {
  ref: string
  name: string
  date: string
  chat: string
  messageId: string
  from: string
}) {
  const api = await playwrightRequest.newContext({ baseURL: API_BASE })
  try {
    const res = await api.post('/api/eingang/whatsapp', {
      headers: { Authorization: `Bearer ${E2E_EINGANG_TOKEN}` },
      data: {
        messageId: options.messageId,
        from: options.from,
        pushName: 'Erika B.',
        text: cartText(options.ref, options.name, options.date),
        receivedAt: new Date().toISOString(),
        chatJid: options.chat,
        messageKey: { id: options.messageId, remoteJid: options.chat },
      },
    })
    expect(res.status()).toBe(201)
    return (await res.json()).data.id as number
  } finally {
    await api.dispose()
  }
}

/** Der Empfänger holt Aufträge ab und meldet sie als gesendet. */
async function drainOutbox(): Promise<
  { id: number; art: string; chatJid: string; text?: string; emoji?: string }[]
> {
  const api = await playwrightRequest.newContext({ baseURL: API_BASE })
  const all: {
    id: number
    art: string
    chatJid: string
    text?: string
    emoji?: string
  }[] = []
  try {
    for (let round = 0; round < 6; round += 1) {
      const res = await api.get('/api/eingang/whatsapp/ausgang', {
        headers: { Authorization: `Bearer ${E2E_EINGANG_TOKEN}` },
      })
      expect(res.status()).toBe(200)
      const jobs = (await res.json()).data as typeof all
      if (jobs.length === 0) break
      for (const job of jobs) {
        const done = await api.post(`/api/eingang/whatsapp/ausgang/${job.id}`, {
          headers: { Authorization: `Bearer ${E2E_EINGANG_TOKEN}` },
          data: { ergebnis: 'gesendet', waMessageId: `E2E-${job.id}` },
        })
        expect(done.status()).toBe(200)
      }
      all.push(...jobs)
    }
  } finally {
    await api.dispose()
  }
  return all
}

async function incoming(chat: string, text: string, messageId: string) {
  const api = await playwrightRequest.newContext({ baseURL: API_BASE })
  try {
    const res = await api.post('/api/eingang/whatsapp/nachricht', {
      headers: { Authorization: `Bearer ${E2E_EINGANG_TOKEN}` },
      data: {
        messageId,
        chatJid: chat,
        messageKey: { id: messageId, remoteJid: chat },
        from: '+4915100000031',
        text,
        receivedAt: new Date().toISOString(),
      },
    })
    return res.status()
  } finally {
    await api.dispose()
  }
}

const entryOf = async (id: number) =>
  (await apiGet<{ data: Entry }>(`/api/eingang/${id}`, 'verkauf')).data

test('Bestätigung: Dialog nach dem Speichern mit vorbereitetem Text, bearbeitet, gesendet', async ({
  page,
}, testInfo) => {
  test.setTimeout(120_000)
  const mobile = testInfo.project.name === 'mobile'
  const run = Date.now().toString(36)
  const name = `${mobile ? 'Erika' : 'Elke'} Antworttest ${run}`
  const ref = reference().slice(0, 4) + 'A' + (mobile ? 'M' : 'D')
  const chat = `4915100${mobile ? '0301' : '0302'}${
    Date.now() % 1000
  }@s.whatsapp.net`
  const date = await pickupDay(mobile ? 4 : 5)
  const id = await receiveOrder({
    ref,
    name,
    date,
    chat,
    messageId: `3EB0A${run}${mobile ? 'M' : 'D'}`,
    from: mobile ? '+4915100000031' : '+4915100000041',
  })

  await signIn(page, 'verkauf')
  await page.goto(`/admin/preorders/neu?eingang=${id}`)
  await expect(page.getByRole('textbox', { name: /^Name/ })).toHaveValue(name)
  await press(
    page,
    page.getByRole('button', { name: 'Vorbestellung speichern' })
  )

  const dialog = page.getByRole('dialog', {
    name: 'Bestätigung an den Kunden senden?',
  })
  await expect(dialog).toBeVisible()
  const field = dialog.getByLabel('Text an die Kundschaft')
  await expect(field).toHaveValue(new RegExp(`Bestellung ${ref} ist bestätigt`))
  await expect(field).toHaveValue(/• 2× Kornbrot 500g/)
  await expect(field).toHaveValue(
    /Abholung: [A-Za-zäöü]+, \d\d\.\d\d\., 09:30 Uhr/
  )
  await expect(field).toHaveValue(/Wir freuen uns auf Sie/)

  // Ein Link wird abgelehnt - mit deutscher Meldung, der Dialog bleibt offen
  await field.fill('Mehr unter www.beispiel.de')
  await press(page, dialog.getByRole('button', { name: 'Senden', exact: true }))
  await expect(dialog.getByRole('alert')).toContainText(
    'Bitte keine Links oder Web-Adressen'
  )
  await expect(dialog).toBeVisible()

  await field.fill(`Danke, ${ref} ist notiert. Bis Samstag!`)
  await press(page, dialog.getByRole('button', { name: 'Senden', exact: true }))
  await expect(dialog).toBeHidden()
  await expect(
    page.getByText('Die Bestätigung wird an die Kundschaft gesendet.')
  ).toBeVisible()

  await test.step('Der Empfänger holt Reaktion ✅ und Text ab; der Verlauf zeigt „gesendet“', async () => {
    await drainOutbox()
    await expect
      .poll(async () => {
        const entry = await entryOf(id)
        return (entry.verlauf ?? [])
          .filter((v) => v.richtung === 'aus')
          .map((v) => `${v.art}:${v.emoji ?? v.kind}:${v.status}`)
          .sort()
      })
      .toEqual(
        expect.arrayContaining([
          'reaktion:✅:gesendet',
          'text:bestaetigung:gesendet',
        ])
      )
    const entry = await entryOf(id)
    expect(entry.verlauf?.find((v) => v.art === 'text')?.text).toBe(
      `Danke, ${ref} ist notiert. Bis Samstag!`
    )
  })
})

test('Rückfrage und Antwort: Schnellvorlage, Link abgelehnt, „Rückfrage offen“, dann „Antwort da“ im Verlauf', async ({
  page,
}, testInfo) => {
  test.setTimeout(120_000)
  const mobile = testInfo.project.name === 'mobile'
  const run = Date.now().toString(36)
  const name = `${mobile ? 'Marta' : 'Martha'} Rückfragetest ${run}`
  const ref = reference().slice(0, 4) + 'R' + (mobile ? 'M' : 'D')
  const chat = `4915100${mobile ? '0311' : '0312'}${
    Date.now() % 1000
  }@s.whatsapp.net`
  const date = await pickupDay(mobile ? 6 : 7)
  const id = await receiveOrder({
    ref,
    name,
    date,
    chat,
    messageId: `3EB0R${run}${mobile ? 'M' : 'D'}`,
    from: mobile ? '+4915100000033' : '+4915100000043',
  })

  await signIn(page, 'verkauf')
  await page.goto('/admin/preorders/eingang')
  const card = page.getByTestId('eingang-entry').filter({ hasText: ref })
  await expect(card).toHaveCount(1)
  await press(page, card.getByRole('button', { name: 'Rückfrage stellen' }))
  await expect(card.getByTestId('eingang-verlauf')).toBeVisible()

  const question = card.getByLabel('Rückfrage an die Kundschaft')
  await question.fill('Siehe bit.do/x')
  await press(page, card.getByRole('button', { name: 'Rückfrage senden' }))
  await expect(card.getByRole('alert')).toContainText(
    'Bitte keine Links oder Web-Adressen'
  )

  await press(page, card.getByText('Welche Sorte möchten Sie?'))
  await expect(question).toHaveValue('Welche Sorte möchten Sie?')
  await press(page, card.getByRole('button', { name: 'Rückfrage senden' }))
  await expect(
    card.getByText(/Rückfrage an den Kunden · .*(wartet|gesendet)/)
  ).toBeVisible()
  await expect(card.getByText('Rückfrage offen')).toBeVisible()

  await drainOutbox()

  await test.step('Die Kundschaft antwortet: Eintrag wird hervorgehoben, Verlauf zeigt die Antwort', async () => {
    expect(
      await incoming(
        chat,
        'Die mit Mohn bitte',
        `3EB0N${run}${mobile ? 'M' : 'D'}`
      )
    ).toBe(201)
    // dieselbe Nachricht noch einmal: kein zweiter Eintrag im Verlauf
    expect(
      await incoming(
        chat,
        'Die mit Mohn bitte',
        `3EB0N${run}${mobile ? 'M' : 'D'}`
      )
    ).toBe(201)
    // fremder Chat: 204, nichts gespeichert
    expect(
      await incoming(
        `4915109999${Date.now() % 1000}@s.whatsapp.net`,
        'Hallo?',
        `3EB0X${run}`
      )
    ).toBe(204)
    await page.goto('/admin/preorders/eingang')
    const again = page.getByTestId('eingang-entry').filter({ hasText: ref })
    await expect(again.getByText('Antwort da')).toBeVisible()
    await expect(again.getByText('Rückfrage offen')).toBeHidden()
    await page.goto('/admin')
    await expect(page.getByText(/\d+ Antwort(en)? da/)).toBeVisible()
    await page.goto('/admin/preorders/eingang')
    const open = page.getByTestId('eingang-entry').filter({ hasText: ref })
    await press(page, open.getByRole('button', { name: 'Verlauf' }))
    const verlauf = open.getByTestId('eingang-verlauf')
    await expect(verlauf.getByText('Die mit Mohn bitte')).toHaveCount(1)
    await expect(verlauf.getByText('Welche Sorte möchten Sie?')).toBeVisible()
    await expect(verlauf.getByText(/Reaktion 👀/)).toBeVisible()
    // Verlauf geöffnet = gesehen
    await expect
      .poll(async () => (await entryOf(id)).whatsapp.replyUnseen)
      .toBe(false)
  })

  await test.step('Ohne Chat-Kennung (alter Empfänger) erklärt die App, warum nichts geht', async () => {
    const api = await playwrightRequest.newContext({ baseURL: API_BASE })
    const oldRef = reference().slice(0, 4) + (mobile ? 'XM' : 'XD')
    const res = await api.post('/api/eingang/whatsapp', {
      headers: { Authorization: `Bearer ${E2E_EINGANG_TOKEN}` },
      data: {
        messageId: `3EB0O${run}${mobile ? 'M' : 'D'}`,
        from: mobile ? '+4915100000032' : '+4915100000042',
        text: cartText(oldRef, `Alt ${name}`, date),
        receivedAt: new Date().toISOString(),
      },
    })
    expect(res.status()).toBe(201)
    await api.dispose()
    await page.goto('/admin/preorders/eingang')
    const old = page.getByTestId('eingang-entry').filter({ hasText: oldRef })
    await press(page, old.getByRole('button', { name: 'Rückfrage stellen' }))
    await expect(old.getByTestId('eingang-no-send')).toContainText(
      'vor der Antwort-Funktion'
    )
    await expect(
      old.getByRole('button', { name: 'Rückfrage senden' })
    ).toHaveCount(0)
  })
})

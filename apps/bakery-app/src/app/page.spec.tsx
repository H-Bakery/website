import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

import Home from './page'

// eslint-disable-next-line @typescript-eslint/no-var-requires, @nx/enforce-module-boundaries
const core = require('../../../bakery-api/src/services/kundenkarte.core')

const KEY = 'AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8'

const stand = {
  kartennummer: 'K7Q4-M2',
  qrSchluessel: KEY,
  karten: [
    {
      regelId: 1,
      name: 'Tagesbrot-Karte',
      beschreibung: 'Heute ist Tagesbrot: Roggenmischbrot, 750 g',
      stempelZiel: 10,
      tageslimit: 2,
      praemie: '1 Tagesbrot gratis',
      stand: 3,
      praemieBereit: false,
    },
  ],
  gutscheine: [
    {
      id: 5,
      titel: 'auf alle Brötchen',
      wert: '10 %',
      bedingung: 'ab 5 Brötchen',
      gueltigVon: '2026-12-01',
      gueltigBis: '2026-12-31',
      eingeloestAm: null,
    },
  ],
  verlauf: [],
  stand: '2026-12-16T08:00:00.000Z',
}

const mockClient = {
  get: jest.fn(),
  post: jest.fn(),
  adopt: jest.fn(),
  isLoggedIn: jest.fn(() => true),
}

jest.mock('../lib/api', () => ({
  get client() {
    return mockClient
  },
  API_URL: 'http://localhost:5000',
  BASE_PATH: '',
}))

function karteAufHandy() {
  window.localStorage.setItem(
    'bakery-kunde-karte',
    JSON.stringify({
      kartennummer: 'K7Q4M2',
      geheimnis: 'g'.repeat(43),
      qrSchluessel: KEY,
      stand,
    })
  )
}

beforeEach(() => {
  window.localStorage.clear()
  window.history.replaceState(null, '', '/')
  jest.clearAllMocks()
  mockClient.isLoggedIn.mockReturnValue(true)
  mockClient.get.mockImplementation(async (path: string) => {
    if (path === '/kunde/karte') return { data: stand }
    if (path === '/kunde/bestellungen') return { data: [] }
    throw new Error(`unerwartet: ${path}`)
  })
})

it('ohne Karte: Willkommen, „Karte anlegen“ legt sie an und zeigt die Stempelkarte', async () => {
  mockClient.post.mockResolvedValue({
    data: {
      kartennummer: 'K7Q4M2',
      geheimnis: 'g'.repeat(43),
      qrSchluessel: KEY,
      sitzung: { token: 't', refreshToken: 'r', expiresIn: 900 },
    },
  })
  render(<Home />)
  await userEvent.click(
    await screen.findByRole('button', { name: 'Karte anlegen' })
  )
  expect(mockClient.post).toHaveBeenCalledWith(
    '/kunde/karte',
    {},
    { auth: false }
  )
  expect(mockClient.adopt).toHaveBeenCalled()
  expect(
    await screen.findByText('Heute ist Tagesbrot: Roggenmischbrot, 750 g')
  ).toBeVisible()
  expect(screen.getByText('3 von 10')).toBeVisible()
  // Das Geheimnis liegt nur auf dem Handy
  expect(
    JSON.parse(window.localStorage.getItem('bakery-kunde-karte') ?? '{}')
  ).toMatchObject({ kartennummer: 'K7Q4M2', geheimnis: 'g'.repeat(43) })
})

it('QR-Vollbild: Prüfcode wie in der API gerechnet, auch ohne Netz', async () => {
  karteAufHandy()
  mockClient.get.mockRejectedValue(new Error('offline'))
  render(<Home />)
  await userEvent.click(
    await screen.findByRole('button', { name: 'Karte an der Theke zeigen' })
  )
  const dialog = within(screen.getByRole('dialog', { name: 'Karte zeigen' }))
  const code = core.currentCode(KEY, Date.now())
  expect(dialog.getByTestId('pruefcode')).toHaveTextContent(
    `${code.slice(0, 3)} ${code.slice(3)}`
  )
  expect(dialog.getByText('K7Q4-M2')).toBeVisible()
  await userEvent.click(dialog.getByRole('button', { name: 'Schließen' }))
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
})

it('Gutscheine: Coupon öffnet das Vollbild mit Rabatt', async () => {
  karteAufHandy()
  act(() => {
    window.history.replaceState(null, '', '/#/gutscheine')
  })
  render(<Home />)
  await userEvent.click(
    await screen.findByRole('button', { name: /auf alle Brötchen/ })
  )
  const dialog = screen.getByRole('dialog', { name: 'Gutschein zeigen' })
  expect(
    within(dialog).getByRole('heading', { name: '10 % auf alle Brötchen' })
  ).toBeVisible()
})

it('Übertragen-Link meldet die Karte auf dem neuen Handy an und löscht ihn aus der Adresse', async () => {
  mockClient.post.mockResolvedValue({
    data: {
      kartennummer: 'K7Q4M2',
      qrSchluessel: KEY,
      sitzung: { token: 't', refreshToken: 'r', expiresIn: 900 },
    },
  })
  window.history.replaceState(null, '', `/#karte=K7Q4M2.${'g'.repeat(43)}`)
  render(<Home />)
  await waitFor(() =>
    expect(mockClient.post).toHaveBeenCalledWith(
      '/kunde/anmelden',
      { kartennummer: 'K7Q4M2', geheimnis: 'g'.repeat(43) },
      { auth: false }
    )
  )
  expect(await screen.findByText('3 von 10')).toBeVisible()
  expect(window.location.hash).toBe('')
})

describe('Übertragen-Link einer anderen Karte (Review #274)', () => {
  const FREMD = `/#karte=ZZ99XX.${'f'.repeat(43)}`

  beforeEach(() => {
    karteAufHandy()
    window.localStorage.setItem(
      'bakery-kunde-karte',
      JSON.stringify({
        ...JSON.parse(
          window.localStorage.getItem('bakery-kunde-karte') ?? '{}'
        ),
        kontakt: { name: 'Erika Beispiel', telefon: '+49 000 000000' },
      })
    )
    window.history.replaceState(null, '', FREMD)
  })

  it('fragt zuerst, meldet nicht an und lässt die Karte auf dem Handy', async () => {
    render(<Home />)
    const dialog = await screen.findByRole('alertdialog', {
      name: 'Auf diesem Handy ist schon eine Karte',
    })
    expect(within(dialog).getByText('K7Q4-M2')).toBeVisible()
    expect(within(dialog).getByText('ZZ99-XX')).toBeVisible()
    expect(mockClient.post).not.toHaveBeenCalled()
    expect(window.location.hash).toBe('')

    await userEvent.click(
      screen.getByRole('button', { name: 'Bisherige Karte behalten' })
    )
    expect(await screen.findByText('3 von 10')).toBeVisible()
    expect(mockClient.post).not.toHaveBeenCalled()
    expect(
      JSON.parse(window.localStorage.getItem('bakery-kunde-karte') ?? '{}')
    ).toMatchObject({ kartennummer: 'K7Q4M2', geheimnis: 'g'.repeat(43) })
  })

  it('„Link der alten Karte sichern“ kopiert den Link der bisherigen Karte', async () => {
    const writeText = jest.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText },
      configurable: true,
    })
    render(<Home />)
    await userEvent.click(
      await screen.findByRole('button', {
        name: 'Link der alten Karte sichern',
      })
    )
    expect(writeText).toHaveBeenCalledWith(
      expect.stringContaining(`#karte=K7Q4M2.${'g'.repeat(43)}`)
    )
    expect(await screen.findByText('Link kopiert.')).toBeVisible()
  })

  it('ersetzt erst nach Bestätigung - ohne Name und Telefon der alten Karte', async () => {
    mockClient.post.mockResolvedValue({
      data: {
        kartennummer: 'ZZ99XX',
        qrSchluessel: KEY,
        sitzung: { token: 't', refreshToken: 'r', expiresIn: 900 },
      },
    })
    render(<Home />)
    await userEvent.click(
      await screen.findByRole('button', { name: 'Karte ZZ99-XX übernehmen' })
    )
    await waitFor(() =>
      expect(mockClient.post).toHaveBeenCalledWith(
        '/kunde/anmelden',
        { kartennummer: 'ZZ99XX', geheimnis: 'f'.repeat(43) },
        { auth: false }
      )
    )
    await waitFor(() =>
      expect(
        JSON.parse(window.localStorage.getItem('bakery-kunde-karte') ?? '{}')
          .kartennummer
      ).toBe('ZZ99XX')
    )
    const gespeichert = JSON.parse(
      window.localStorage.getItem('bakery-kunde-karte') ?? '{}'
    )
    expect(gespeichert.kontakt).toBeUndefined()
    expect(gespeichert.geheimnis).toBe('f'.repeat(43))
  })
})

it('ein fremder Link im schon offenen Tab fragt ebenfalls zuerst', async () => {
  karteAufHandy()
  render(<Home />)
  expect(await screen.findByText('3 von 10')).toBeVisible()
  act(() => {
    window.history.replaceState(null, '', `/#karte=ZZ99XX.${'f'.repeat(43)}`)
    window.dispatchEvent(new HashChangeEvent('hashchange'))
  })
  expect(
    await screen.findByRole('alertdialog', {
      name: 'Auf diesem Handy ist schon eine Karte',
    })
  ).toBeVisible()
  expect(mockClient.post).not.toHaveBeenCalled()
})

it('erfindet beim ersten Start weder Stempel noch eine Prämie', async () => {
  render(<Home />)
  expect(
    await screen.findByRole('button', { name: 'Karte anlegen' })
  ).toBeEnabled()
  expect(
    screen.queryByText(/Stempel für|gratis|Tagesbrot/)
  ).not.toBeInTheDocument()
  expect(mockClient.post).not.toHaveBeenCalled()
})

it('zeigt den letzten Stand bei einem Fehler und lädt die volle Karte auf Wunsch nach', async () => {
  karteAufHandy()
  mockClient.get
    .mockRejectedValueOnce(new Error('offline'))
    .mockResolvedValueOnce({
      data: {
        ...stand,
        karten: [{ ...stand.karten[0], stand: 10, praemieBereit: true }],
      },
    })
  render(<Home />)
  expect(await screen.findByRole('alert')).toHaveTextContent(
    'gespeicherte Stand'
  )
  expect(screen.getByText('3 von 10')).toBeVisible()
  await userEvent.click(
    screen.getByRole('button', { name: 'Erneut versuchen' })
  )
  expect(await screen.findByText('10 von 10')).toBeVisible()
  expect(screen.getByText(/Karte voll/)).toHaveTextContent('1 Tagesbrot gratis')
  expect(
    screen.getByRole('listitem', { name: 'Feld 10, Prämie, gestempelt' })
  ).toBeVisible()
})

it('meldet nur die neu hinzugekommenen Stempel der jeweiligen Karte', async () => {
  karteAufHandy()
  const frisch = {
    ...stand,
    karten: [
      { ...stand.karten[0], stand: 5 },
      { ...stand.karten[0], regelId: 2, name: 'Kaffee-Karte', stand: 1 },
    ],
  }
  mockClient.get.mockResolvedValue({ data: frisch })
  render(<Home />)
  expect(await screen.findByText('2 neue Stempel')).toBeVisible()
  expect(screen.queryByText('1 neuer Stempel')).not.toBeInTheDocument()
  await userEvent.click(
    screen.getByRole('button', { name: 'Karte an der Theke zeigen' })
  )
  await userEvent.click(screen.getByRole('button', { name: 'Schließen' }))
  await waitFor(() =>
    expect(screen.queryByText('2 neue Stempel')).not.toBeInTheDocument()
  )
})

it('zeigt auch bei einem Stand über dem Ziel keine negative Restzahl', async () => {
  karteAufHandy()
  mockClient.get.mockResolvedValue({
    data: { ...stand, karten: [{ ...stand.karten[0], stand: 11 }] },
  })
  render(<Home />)
  expect(await screen.findByText(/Noch 0 Stempel für/)).toBeVisible()
})

it('schließt den QR-Code per Escape und gibt den Fokus an den Auslöser zurück', async () => {
  karteAufHandy()
  render(<Home />)
  const zeigen = await screen.findByRole('button', {
    name: 'Karte an der Theke zeigen',
  })
  await userEvent.click(zeigen)
  expect(screen.getByRole('button', { name: 'Schließen' })).toHaveFocus()
  await userEvent.keyboard('{Escape}')
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  expect(zeigen).toHaveFocus()
})

it('unterscheidet beim Laden der Gutscheine einen fehlenden Stand von einer leeren Liste', async () => {
  karteAufHandy()
  const key = 'bakery-kunde-karte'
  window.localStorage.setItem(
    key,
    JSON.stringify({
      ...JSON.parse(window.localStorage.getItem(key) ?? '{}'),
      stand: null,
    })
  )
  window.history.replaceState(null, '', '/#/gutscheine')
  mockClient.get.mockResolvedValueOnce({ data: { ...stand, gutscheine: [] } })
  render(<Home />)
  expect(screen.getByRole('status')).toHaveTextContent(
    'Kartenstand wird geladen'
  )
  expect(screen.queryByText('Gerade keine Gutscheine')).not.toBeInTheDocument()
  expect(await screen.findByText('Gerade keine Gutscheine')).toBeVisible()
  expect(
    screen.getByRole('link', { name: 'Zur Stempelkarte' })
  ).toHaveAttribute('href', '#/karte')
})

it('zeigt einen eingelösten Gutschein ohne Möglichkeit zum erneuten Öffnen', async () => {
  karteAufHandy()
  window.history.replaceState(null, '', '/#/gutscheine')
  mockClient.get.mockResolvedValueOnce({
    data: {
      ...stand,
      gutscheine: [{ ...stand.gutscheine[0], eingeloestAm: stand.stand }],
    },
  })
  render(<Home />)
  expect(
    await screen.findByRole('button', { name: /Eingelöst/ })
  ).toBeDisabled()
})

it('zeigt auch eine Bestellung mit einem unbekannten Status', async () => {
  karteAufHandy()
  window.history.replaceState(null, '', '/#/bestellungen')
  mockClient.get.mockImplementation(async (path: string) => ({
    data:
      path === '/kunde/karte'
        ? stand
        : [
            {
              id: 8,
              reference: 'A-NEU',
              status: 'in_bearbeitung',
              eingegangenAm: stand.stand,
              positionen: [{ name: 'Testbrot', menge: 1 }],
              abholtag: null,
              abholzeit: null,
              summe: null,
              rueckfrage: null,
              bestaetigt: null,
            },
          ],
  }))
  render(<Home />)
  const bestellung = await screen.findByRole('article')
  expect(bestellung).toHaveTextContent('Unbekannt')
  expect(bestellung).toHaveTextContent('A-NEU')
  expect(bestellung).toHaveTextContent('Testbrot')
})

it('stellt die nächste bestätigte Abholung vor Wünsche und stornierte Termine', async () => {
  karteAufHandy()
  window.history.replaceState(null, '', '/#/bestellungen')
  const basis = {
    positionen: [],
    abholtag: '2099-01-01',
    abholzeit: '10:00',
    summe: null,
    rueckfrage: null,
    status: 'bestaetigt',
    eingegangenAm: stand.stand,
  }
  const termin = {
    abholtag: '2099-02-01',
    abholzeit: '11:00',
    storniert: false,
  }
  mockClient.get.mockImplementation(async (path: string) => ({
    data:
      path === '/kunde/karte'
        ? stand
        : [
            {
              ...basis,
              id: 1,
              reference: 'A-TEST',
              status: 'eingegangen',
              bestaetigt: null,
            },
            {
              ...basis,
              id: 2,
              reference: 'A-ABCD',
              bestaetigt: { ...termin, storniert: true },
            },
            {
              ...basis,
              id: 3,
              reference: 'A-EFGH',
              bestaetigt: { ...termin, abholzeit: '12:00' },
            },
            { ...basis, id: 4, reference: 'A-DEMO', bestaetigt: termin },
          ],
  }))
  render(<Home />)
  const [erste] = await screen.findAllByRole('article')
  expect(erste).toHaveTextContent('A-DEMO')
  expect(erste).toHaveTextContent('Nächste Abholung')
  expect(erste).toHaveTextContent('11:00 Uhr')
  expect(screen.getByText('Storniert')).toBeVisible()
})

describe('Vorbestellung', () => {
  const produkt = {
    id: 'demo1',
    name: 'Testbrot',
    category: 'brot',
    price: 2.55,
    short_description: '',
    allergens: null,
    vegan: null,
    image: null,
  }
  function oeffnen(produkte: import('../lib/kunde').Produkt[]) {
    karteAufHandy()
    window.history.replaceState(null, '', '/#/bestellen')
    const zeiten = Object.fromEntries(
      [1, 2, 3, 4, 5, 6, 7].map((i) => [i, { opens: '08:30', closes: '12:30' }])
    )
    mockClient.get.mockImplementation(async (path: string) => {
      if (path === '/oeffentlich/sortiment') return { data: produkte }
      if (path === '/oeffentlich/oeffnungszeiten') return { data: { zeiten } }
      if (path === '/kunde/bestellungen') return { data: [] }
      return { data: stand }
    })
    render(<Home />)
  }
  it.each([
    'Menge',
    'Abholtag',
    'Uhrzeit',
    'Name',
    'Telefon',
    'Anmerkung',
    'unverändert',
  ])(
    'ordnet nach einem Timeout die Bestellkennung dem gesendeten Inhalt zu (%s)',
    async (aenderung) => {
      oeffnen([produkt])
      mockClient.post.mockRejectedValue(new Error('Zeitüberschreitung'))
      const klick = async (name: string | RegExp) =>
        userEvent.click(await screen.findByRole('button', { name }))
      const tag = () =>
        screen.getByRole<HTMLSelectElement>('combobox', { name: 'Abholtag' })
      const zeit = () => screen.getByRole('combobox', { name: 'Uhrzeit' })
      const senden = async () => {
        await klick('Bestellung prüfen')
        await klick('Bestellung senden')
        expect(await screen.findByRole('alert')).toBeVisible()
      }
      await klick('Testbrot: eins mehr')
      await klick(/Zum Warenkorb/)
      await userEvent.selectOptions(tag(), tag().options[2].value)
      await userEvent.selectOptions(zeit(), '10:30')
      await userEvent.type(screen.getByLabelText('Name'), 'Mika Muster')
      await userEvent.type(screen.getByLabelText(/Telefon/), '0000 000000')
      await senden()
      await klick('Warenkorb')
      if (aenderung === 'Menge') await klick('Testbrot: eins mehr')
      if (aenderung === 'Abholtag') {
        await userEvent.selectOptions(tag(), tag().options[3].value)
        await userEvent.selectOptions(zeit(), '10:30')
      }
      if (aenderung === 'Uhrzeit')
        await userEvent.selectOptions(zeit(), '11:00')
      if (aenderung === 'Name')
        await userEvent.type(screen.getByLabelText('Name'), 'mann')
      if (aenderung === 'Telefon')
        await userEvent.type(screen.getByLabelText(/Telefon/), '1')
      if (aenderung === 'Anmerkung')
        await userEvent.type(screen.getByLabelText(/Anmerkung/), 'Test')
      await senden()
      const [[, erster], [, zweiter]] = mockClient.post.mock.calls
      expect(zweiter.bestellId).toEqual(expect.any(String))
      if (aenderung === 'unverändert') expect(zweiter).toEqual(erster)
      else expect(zweiter.bestellId).not.toBe(erster.bestellId)
      if (aenderung === 'Menge') {
        expect(erster.positionen).toEqual([{ produktId: 'demo1', menge: 1 }])
        expect(zweiter.positionen).toEqual([{ produktId: 'demo1', menge: 2 }])
      }
      mockClient.post.mockResolvedValueOnce({
        data: { id: 8, reference: 'A-NEU' },
      })
      await klick('Bestellung senden')
      expect(mockClient.post).toHaveBeenNthCalledWith(
        3,
        '/kunde/bestellungen',
        zweiter
      )
      expect(
        await screen.findByText(/Ihre Bestellung A-NEU ist eingegangen/)
      ).toBeVisible()
    }
  )
  it('zeigt ein leeres Sortiment ohne Warenkorb', async () => {
    oeffnen([])
    expect(
      await screen.findByText('Zurzeit ist das Sortiment leer')
    ).toBeVisible()
    expect(
      screen.queryByRole('button', { name: /Zum Warenkorb/ })
    ).not.toBeInTheDocument()
  })
  it('behält den Warenkorb beim Suchen und wechselt nach dem letzten Entfernen zum Sortiment', async () => {
    oeffnen([produkt])
    await userEvent.click(
      await screen.findByRole('button', { name: 'Testbrot: eins mehr' })
    )
    await userEvent.type(screen.getByRole('searchbox'), 'zzz')
    expect(screen.getByText('Keine passenden Artikel')).toBeVisible()
    await userEvent.click(screen.getByRole('button', { name: /Zum Warenkorb/ }))
    await userEvent.click(
      screen.getByRole('button', { name: 'Testbrot: eins weniger' })
    )
    expect(screen.getByRole('heading', { name: 'Vorbestellen' })).toHaveFocus()
    expect(
      screen.queryByRole('button', { name: /Zum Warenkorb/ })
    ).not.toBeInTheDocument()
  })
  it('prüft vor dem Senden, übernimmt Korrekturen und behält bei einem Fehler die Bestellkennung', async () => {
    oeffnen([{ ...produkt, price: null }])
    mockClient.post
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce({ data: { id: 42, reference: 'A-TEST' } })
    await userEvent.click(
      await screen.findByRole('button', { name: 'Testbrot: eins mehr' })
    )
    await userEvent.click(screen.getByRole('button', { name: /Zum Warenkorb/ }))
    const pruefen = screen.getByRole('button', { name: 'Bestellung prüfen' })
    await userEvent.click(pruefen)
    expect(await screen.findByRole('alert')).toHaveTextContent('Abholzeit')
    const tag = screen.getByRole<HTMLSelectElement>('combobox', {
      name: 'Abholtag',
    })
    const datum = tag.options[2].value
    await userEvent.selectOptions(tag, datum)
    await userEvent.selectOptions(
      screen.getByRole('combobox', { name: 'Uhrzeit' }),
      '10:30'
    )
    await userEvent.type(screen.getByLabelText('Name'), 'Mika Muster')
    await userEvent.type(
      screen.getByLabelText('Telefon für Rückfragen'),
      '0000 000000'
    )
    await userEvent.type(screen.getByLabelText(/Anmerkung/), '  Testhinweis  ')
    await userEvent.click(pruefen)
    expect(
      screen.getByRole('heading', { name: 'Zusammenfassung' })
    ).toHaveFocus()
    expect(screen.getByText('Gesamt').parentElement).toHaveTextContent(
      'Preis offen'
    )
    expect(screen.getByText('10:30 Uhr')).toBeVisible()
    expect(mockClient.post).not.toHaveBeenCalled()
    await userEvent.click(screen.getByRole('button', { name: 'Warenkorb' }))
    await userEvent.click(
      screen.getByRole('button', { name: 'Testbrot: eins mehr' })
    )
    await userEvent.click(
      screen.getByRole('button', { name: 'Bestellung prüfen' })
    )
    expect(screen.getByText('2×')).toBeVisible()
    expect(screen.getByText('Kontakt').nextElementSibling).toHaveTextContent(
      'Mika Muster'
    )
    const senden = screen.getByRole('button', { name: 'Bestellung senden' })
    await userEvent.click(senden)
    expect(await screen.findByRole('alert')).toBeVisible()
    expect(mockClient.post).toHaveBeenCalledWith('/kunde/bestellungen', {
      bestellId: expect.any(String),
      positionen: [{ produktId: 'demo1', menge: 2 }],
      name: 'Mika Muster',
      telefon: '0000 000000',
      abholtag: datum,
      abholzeit: '10:30',
      anmerkung: 'Testhinweis',
    })
    await userEvent.click(senden)
    expect(mockClient.post.mock.calls[1]).toEqual(mockClient.post.mock.calls[0])
    expect(
      await screen.findByText(/Ihre Bestellung A-TEST ist eingegangen/)
    ).toBeVisible()
    expect(window.location.hash).toBe('#/bestellungen')
    expect(
      JSON.parse(window.localStorage.getItem('bakery-kunde-karte') ?? '{}')
        .kontakt
    ).toEqual({ name: 'Mika Muster', telefon: '0000 000000' })
  })
})

it('lässt die Karte nach Abbruch des Entfernens auf dem Gerät', async () => {
  karteAufHandy()
  window.history.replaceState(null, '', '/#/mehr')
  mockClient.get.mockImplementation(async (path: string) => ({
    data: path === '/kunde/karte' ? stand : { zeiten: {} },
  }))
  const nachfrage = jest.spyOn(window, 'confirm').mockReturnValue(false)
  try {
    render(<Home />)
    await userEvent.click(await screen.findByText('Ihre Daten und Karte'))
    await userEvent.click(
      screen.getByRole('button', { name: 'Karte von diesem Handy entfernen' })
    )
    expect(nachfrage).toHaveBeenCalledTimes(1)
    expect(
      JSON.parse(window.localStorage.getItem('bakery-kunde-karte') ?? '{}')
        .kartennummer
    ).toBe('K7Q4M2')
    expect(
      screen.queryByRole('button', { name: 'Karte anlegen' })
    ).not.toBeInTheDocument()
  } finally {
    nachfrage.mockRestore()
  }
})

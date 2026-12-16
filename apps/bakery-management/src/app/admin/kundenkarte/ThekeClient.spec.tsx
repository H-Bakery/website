import React from 'react'
import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { ApiError } from '@bakery/shared/data-access'
import { renderWithTheme } from '@bakery/shared/test-utils'
import ThekeClient from './ThekeClient'
import {
  gutscheinEinloesen,
  heuteLaden,
  praemieEinloesen,
  rueckgaengig,
  scanKarte,
  stempelGeben,
  type ThekenKarte,
} from '../../../lib/kundenkarteApi'
import { WithSession, fakeSession } from '../../../lib/testing/fakeSession'

jest.mock('../../../lib/kundenkarteApi', () => ({
  ...jest.requireActual('../../../lib/kundenkarteApi'),
  scanKarte: jest.fn(),
  stempelGeben: jest.fn(),
  praemieEinloesen: jest.fn(),
  gutscheinEinloesen: jest.fn(),
  rueckgaengig: jest.fn(),
  heuteLaden: jest.fn(),
}))

function karte(
  overrides: Partial<ThekenKarte['karten'][number]> = {}
): ThekenKarte {
  return {
    kartennummer: 'K7Q4-M2',
    karten: [
      {
        regelId: 1,
        name: 'Tagesbrot-Karte',
        beschreibung: null,
        stempelZiel: 10,
        tageslimit: 2,
        praemie: '1 Tagesbrot gratis',
        stand: 4,
        praemieBereit: false,
        heute: 0,
        erlaubtJetzt: 2,
        stempelHinweis: null,
        kassenHinweis: 'Tagesbrot mit Rabatt 100 % buchen',
        ...overrides,
      },
    ],
    gutscheine: [
      {
        id: 3,
        titel: 'auf alle Brötchen',
        wert: '10 %',
        bedingung: null,
        gueltigVon: '2026-12-01',
        gueltigBis: '2026-12-31',
        eingeloestAm: null,
        kassenHinweis: 'Taste Rabatt 10 %',
        einloesbar: true,
        grund: null,
      },
    ],
    gewaehlterGutschein: null,
  }
}

function renderIt(role: 'verkauf' | 'inhaber' = 'verkauf') {
  return renderWithTheme(
    <WithSession value={fakeSession({ role })}>
      <ThekeClient />
    </WithSession>
  )
}

const ergebnis = (kasse: {
  titel: string
  hinweis: string | null
  nichtsExtra: boolean
}) => ({
  buchung: {
    id: 42,
    art: 'stempel' as const,
    anzahl: 1,
    am: new Date().toISOString(),
    rueckgaengigBis: new Date(Date.now() + 60_000).toISOString(),
  },
  kasse,
  karte: karte({ stand: 5, heute: 1, erlaubtJetzt: 1 }),
})

beforeEach(() => {
  jest.clearAllMocks()
  ;(heuteLaden as jest.Mock).mockResolvedValue([])
})

it('Hand-Scanner: QR-Text + Enter öffnet die Karte, +1 Stempel zeigt „Nichts extra“ und rückgängig', async () => {
  ;(scanKarte as jest.Mock).mockResolvedValue({
    karte: karte(),
    scanToken: 'tok',
    gueltigBis: new Date(Date.now() + 300_000).toISOString(),
  })
  ;(stempelGeben as jest.Mock).mockResolvedValue(
    ergebnis({
      titel: 'Nichts extra',
      hinweis: 'Den Artikel ganz normal buchen.',
      nichtsExtra: true,
    })
  )
  ;(rueckgaengig as jest.Mock).mockResolvedValue({ karte: karte() })
  renderIt()
  await userEvent.type(
    screen.getByTestId('scan-eingabe'),
    'HK1:K7Q4M2:123456{Enter}'
  )
  expect(scanKarte).toHaveBeenCalledWith({ qr: 'HK1:K7Q4M2:123456' })
  const box = within(await screen.findByTestId('karte'))
  expect(box.getByText('Karte K7Q4-M2')).toBeVisible()
  expect(
    box.getByText(/4 von 10 Stempeln · heute 0 von höchstens 2/)
  ).toBeVisible()
  await userEvent.click(box.getByRole('button', { name: '+1 Stempel' }))
  expect(stempelGeben).toHaveBeenCalledWith('tok', 1, 1)
  const kasse = within(await screen.findByTestId('kasse-box'))
  expect(kasse.getByText('Nichts extra')).toBeVisible()
  await userEvent.click(kasse.getByRole('button', { name: /Rückgängig/ }))
  await waitFor(() => expect(rueckgaengig).toHaveBeenCalledWith(42))
  await waitFor(() =>
    expect(screen.queryByTestId('kasse-box')).not.toBeInTheDocument()
  )
})

it('Kartennummer + Prüfcode von Hand; Fehler der API steht da', async () => {
  ;(scanKarte as jest.Mock).mockRejectedValue(
    new ApiError(
      'Der Prüfcode passt nicht oder ist abgelaufen.',
      422,
      'code_abgelaufen'
    )
  )
  renderIt()
  await userEvent.type(screen.getByLabelText('Kartennummer'), 'k7q4-m2')
  await userEvent.type(screen.getByLabelText('Prüfcode (6 Ziffern)'), '482 913')
  await userEvent.click(screen.getByRole('button', { name: 'Karte öffnen' }))
  expect(scanKarte).toHaveBeenCalledWith({
    kartennummer: 'K7Q4M2',
    code: '482913',
  })
  expect(await screen.findByRole('alert')).toHaveTextContent(
    'Der Prüfcode passt nicht'
  )
})

it('Prämie bei voller Karte: der Kassen-Text des Inhabers steht groß da', async () => {
  ;(scanKarte as jest.Mock).mockResolvedValue({
    karte: karte({ stand: 10, praemieBereit: true, erlaubtJetzt: 0 }),
    scanToken: 'tok',
    gueltigBis: new Date(Date.now() + 300_000).toISOString(),
  })
  ;(praemieEinloesen as jest.Mock).mockResolvedValue(
    ergebnis({
      titel: '1 Tagesbrot gratis',
      hinweis: 'Tagesbrot mit Rabatt 100 % buchen',
      nichtsExtra: false,
    })
  )
  renderIt()
  await userEvent.type(
    screen.getByTestId('scan-eingabe'),
    'HK1:K7Q4M2:123456{Enter}'
  )
  await userEvent.click(
    await screen.findByRole('button', { name: /Prämie einlösen/ })
  )
  const kasse = within(await screen.findByTestId('kasse-box'))
  expect(kasse.getByText('Jetzt in die Kasse')).toBeVisible()
  expect(kasse.getByText('Tagesbrot mit Rabatt 100 % buchen')).toBeVisible()
})

it('Gutschein einlösen; ohne Stempel-Erlaubnis kein Stempel-Knopf', async () => {
  ;(scanKarte as jest.Mock).mockResolvedValue({
    karte: karte({ heute: 2, erlaubtJetzt: 0 }),
    scanToken: 'tok',
    gueltigBis: new Date(Date.now() + 300_000).toISOString(),
  })
  ;(gutscheinEinloesen as jest.Mock).mockResolvedValue(
    ergebnis({
      titel: '10 % auf alle Brötchen',
      hinweis: 'Taste Rabatt 10 %',
      nichtsExtra: false,
    })
  )
  renderIt()
  await userEvent.type(
    screen.getByTestId('scan-eingabe'),
    'HK1:K7Q4M2:123456:G3{Enter}'
  )
  const box = within(await screen.findByTestId('karte'))
  expect(box.queryByRole('button', { name: /Stempel/ })).not.toBeInTheDocument()
  expect(box.getByText(/Heute schon 2 Stempel/)).toBeVisible()
  await userEvent.click(box.getByRole('button', { name: 'Einlösen' }))
  expect(gutscheinEinloesen).toHaveBeenCalledWith('tok', 3)
  expect(await screen.findByText('Taste Rabatt 10 %')).toBeVisible()
})

it('Einstellungen nur für den Inhaber', async () => {
  const { unmount } = renderIt('verkauf')
  expect(
    screen.queryByRole('link', { name: /Einstellungen/ })
  ).not.toBeInTheDocument()
  unmount()
  renderIt('inhaber')
  expect(screen.getByRole('link', { name: /Einstellungen/ })).toHaveAttribute(
    'href',
    '/admin/kundenkarte/einstellungen'
  )
})

it('Inhaber nimmt eine Buchung von heute nachträglich zurück; Verkauf sieht den Knopf nicht', async () => {
  const buchung = {
    id: 7,
    am: new Date().toISOString(),
    kartennummer: 'K7Q4-M2',
    art: 'stempel',
    anzahl: 1,
    text: '1 Stempel',
    storniert: false,
  }
  jest.mocked(heuteLaden).mockResolvedValue([buchung])
  const view = renderIt('verkauf')
  expect(await screen.findByText(/1 Stempel/)).toBeVisible()
  expect(
    screen.queryByRole('button', { name: /zurücknehmen/ })
  ).not.toBeInTheDocument()
  view.unmount()

  jest.spyOn(window, 'confirm').mockReturnValue(true)
  jest.mocked(rueckgaengig).mockResolvedValue({ karte: karte() })
  renderIt('inhaber')
  await userEvent.click(
    await screen.findByRole('button', {
      name: '1 Stempel auf Karte K7Q4-M2 zurücknehmen',
    })
  )
  await waitFor(() => expect(rueckgaengig).toHaveBeenCalledWith(7))
})

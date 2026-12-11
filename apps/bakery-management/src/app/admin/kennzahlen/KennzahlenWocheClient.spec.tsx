import React from 'react'
import { fireEvent, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { renderWithTheme } from '@bakery/shared/test-utils'
import { apiClient } from '@bakery/shared/data-access'
import KennzahlenWocheClient from './KennzahlenWocheClient'
import type {
  KennzahlenWoche,
  WochenKachel,
  WochenTrend,
} from '../../../lib/kennzahlenWocheApi'

jest.mock('@bakery/shared/data-access', () => ({
  ...jest.requireActual('@bakery/shared/data-access'),
  apiClient: {
    get: jest.fn(),
    post: jest.fn(),
    put: jest.fn(),
    delete: jest.fn(),
  },
}))
jest.mock('../../../lib/session', () => ({
  useSession: () => ({ isAuthenticated: true, isLoading: false }),
}))

const missingTrend: WochenTrend = {
  week: '2026-W02',
  wert: null,
  differenz_prozent: null,
  fehlt: 'Daten fehlen: kein Kassenbericht in der Woche.',
}
const tile: WochenKachel = {
  key: 'umsatz',
  titel: 'Umsatz pro Woche',
  einheit: 'EUR',
  wert: 125,
  status: 'ok',
  fehlt: null,
  hinweis: null,
  zielstatus: 'kein_ziel',
  zielband: null,
  vorwoche: { week: '2027-W01', wert: 100, differenz_prozent: 25, fehlt: null },
  vorjahreswoche: missingTrend,
  quellen: ['Kassenberichte'],
  zeitraum: { von: '2027-01-11', bis: '2027-01-17' },
}

function fixture(week = '2027-W02'): KennzahlenWoche {
  return {
    week,
    von: '2027-01-11',
    bis: '2027-01-17',
    vorherige_woche: '2027-W01',
    naechste_woche: '2027-W03',
    letzte_abgeschlossene_woche: '2027-W02',
    datenstand: [
      {
        key: 'letzte_kasse',
        titel: 'Letzter Kassentag',
        status: 'ok',
        text: 'Liegt vor bis 17.01.2027.',
      },
    ],
    kacheln: [
      tile,
      {
        ...tile,
        key: 'umsatz_personalstunde',
        titel: 'Umsatz je Personalstunde',
        einheit: 'EUR/h',
        wert: null,
        status: 'no-data',
        fehlt: 'Daten fehlen: kein Dienstplan.',
        vorwoche: missingTrend,
      },
    ],
    hinweise: [],
    treiber: {
      wochentage: [
        {
          datum: '2027-01-12',
          tag: 'Dienstag',
          umsatz: 125,
          bons: 25,
          historie_tage: 4,
          umsatz_mittel: 100,
          bons_mittel: 20,
          hinweis: null,
        },
      ],
      stunden: [{ stunde: '08', umsatz: 125 }],
      positionen: {
        top: [{ name: 'Musterbrot', typ: 'position', umsatz: 125 }],
        flop: [],
        gruppen_ohne_produktrangliste: [],
        fehlt: null,
      },
    },
    empfehlungen: [],
    empfehlungen_hinweis: 'Keine Regel ausgelöst.',
  }
}

beforeEach(() => {
  jest.clearAllMocks()
  jest.mocked(apiClient.get).mockImplementation(async (endpoint, params) => ({
    success: true,
    data: endpoint === '/api/kennzahlen/woche' ? fixture(params?.['week']) : [],
  }))
})

it('zeigt Datenstand, Trends, Treiber und Lücken, wenn die Empfehlungsliste leer ist', async () => {
  renderWithTheme(<KennzahlenWocheClient />)
  expect(
    await screen.findByText('Liegt vor bis 17.01.2027.')
  ).toBeInTheDocument()
  expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(
    'Kennzahlen & Handlungsempfehlungen'
  )
  expect(screen.getByTestId('wochen-kachel-umsatz')).toHaveTextContent(
    '+25,0 %'
  )
  expect(screen.getByTestId('wochen-kachel-umsatz')).toHaveTextContent(
    'Kein Ziel gesetzt'
  )
  const missing = screen.getByTestId('wochen-kachel-umsatz_personalstunde')
  expect(missing).toHaveTextContent('Daten fehlen: kein Dienstplan.')
  expect(missing).not.toHaveTextContent('0,00')
  expect(
    screen.getByRole('table', { name: 'Stundenprofil' })
  ).toHaveTextContent('08:00 Uhr')
  expect(screen.getByText('Keine Regel ausgelöst.')).toBeInTheDocument()
  expect(screen.getByText('Musterbrot')).toBeInTheDocument()
})

it.each([
  [0, null, /0,00\s€ netto/],
  [null, 'Netto fehlt für 13.01.2027.', /Netto fehlt für 13\.01\.2027\./],
])(
  'zeigt Wochenbrutto und den Netto-Stand %p',
  async (netto, netto_hinweis, expected) => {
    const data = fixture()
    data.kacheln[0] = { ...tile, netto, netto_hinweis }
    data.datenstand.push({
      key: 'sammeltasten',
      titel: 'Sammeltasten-Anteil',
      status: 'unvollstaendig',
      text: '25 % des Positionsumsatzes.',
      hinweis:
        '2 PLUs der Woche ohne Eintrag. 1 Einzel-PLU der Woche ohne Produktzuordnung. 1 Zuordnung unsicher.',
      gruppenanteile: [{ gruppe: 'Brot', wert: 25, teilwert: true }],
    })
    jest.mocked(apiClient.get).mockImplementation(async (endpoint) => ({
      success: true,
      data: endpoint === '/api/kennzahlen/woche' ? data : [],
    }))
    renderWithTheme(<KennzahlenWocheClient />)

    const revenue = await screen.findByTestId('wochen-kachel-umsatz')
    expect(revenue).toHaveTextContent(/125,00\s€ brutto/)
    expect(revenue).toHaveTextContent(expected)
    expect(screen.getByText('Brot · 25,0 % (Teilwert)')).toBeInTheDocument()
    expect(
      screen.getByText(
        '2 PLUs der Woche ohne Eintrag. 1 Einzel-PLU der Woche ohne Produktzuordnung. 1 Zuordnung unsicher.'
      )
    ).toBeInTheDocument()
  }
)

it('lädt die Vorwoche anhand der Serverantwort', async () => {
  const user = userEvent.setup()
  renderWithTheme(<KennzahlenWocheClient />)
  await screen.findByText('Keine Regel ausgelöst.')
  await user.click(screen.getByRole('button', { name: 'Vorherige Woche' }))
  expect(apiClient.get).toHaveBeenCalledWith('/api/kennzahlen/woche', {
    week: '2027-W01',
  })
  expect(await screen.findByDisplayValue('2027-W01')).toBeInTheDocument()
})

it('legt ein Experiment ohne Erfolgsschwelle an und übernimmt die Serverantwort in die Liste', async () => {
  const user = userEvent.setup()
  jest.mocked(apiClient.post).mockImplementation(async (_endpoint, input) => ({
    success: true,
    data: { ...input, id: 7 },
  }))
  renderWithTheme(<KennzahlenWocheClient />)
  await screen.findByText('Noch keine Experimente erfasst.')
  await user.click(screen.getByRole('button', { name: 'Experiment anlegen' }))
  const dialog = within(screen.getByRole('dialog'))
  await user.type(
    dialog.getByRole('textbox', { name: /Hypothese/ }),
    'Musterbrot bringt mehr Bons'
  )
  await user.type(
    dialog.getByRole('textbox', { name: /Messgröße/ }),
    'Bons am Testtag'
  )
  fireEvent.change(dialog.getByLabelText(/Start/), {
    target: { value: '2027-01-19' },
  })
  fireEvent.change(dialog.getByLabelText(/Ende/), {
    target: { value: '2027-03-16' },
  })
  await user.click(dialog.getByRole('button', { name: 'Experiment speichern' }))
  expect(apiClient.post).toHaveBeenCalledWith('/api/kennzahlen/experimente', {
    hypothese: 'Musterbrot bringt mehr Bons',
    messgroesse: 'Bons am Testtag',
    start: '2027-01-19',
    ende: '2027-03-16',
    status: 'geplant',
    ergebnis: null,
    bewertung: null,
  })
  expect(
    await screen.findByRole('table', { name: 'Experiment-Log' })
  ).toHaveTextContent('Musterbrot bringt mehr Bons')
})

it('zeigt den Freigabestatus je Öffnungstag und die Erfolgsschwelle im Testplan', async () => {
  const data = fixture()
  data.datenstand.push({
    key: 'backzettel',
    titel: 'Backzettel',
    status: 'unvollstaendig',
    text: '2 von 3 Öffnungstagen freigegeben.',
    freigaben: [
      { datum: '2027-01-12', status: 'freigegeben' },
      { datum: '2027-01-13', status: 'fehlt' },
      { datum: '2027-01-14', status: 'freigegeben' },
    ],
  })
  data.empfehlungen = [
    {
      titel: 'Eine kleinere Backmenge erproben.',
      warum: 'Die Restquote lag wiederholt über dem Wochenmittel.',
      evidenz: 'Hinweis, kein Beweis',
      testplan: {
        design: 'Testtage und Vergleichstage abwechseln.',
        dauer_wochen: 8,
        messgroesse: 'Restquote in Stück am Testtag',
        erfolgsschwelle:
          'Die Restquote liegt mindestens 2 Prozentpunkte unter der Vergleichsquote.',
        leitplanken: 'Bons und Umsatz beobachten.',
        abbruch: 'Bei wiederholtem vorzeitigem Ausverkauf abbrechen.',
      },
    },
  ]
  jest.mocked(apiClient.get).mockImplementation(async (endpoint) => ({
    success: true,
    data: endpoint === '/api/kennzahlen/woche' ? data : [],
  }))

  renderWithTheme(<KennzahlenWocheClient />)
  await screen.findByText('2 von 3 Öffnungstagen freigegeben.')
  expect(
    screen.getAllByRole('listitem').map((item) => item.textContent)
  ).toEqual([
    '12.01.2027 · Freigegeben',
    '13.01.2027 · Kein Backzettel',
    '14.01.2027 · Freigegeben',
  ])
  expect(screen.getByText('Erfolgsschwelle').parentElement).toHaveTextContent(
    'Die Restquote liegt mindestens 2 Prozentpunkte unter der Vergleichsquote.'
  )
})

it('speichert ein einseitiges Zielband mit Dezimalkomma', async () => {
  const user = userEvent.setup()
  jest.mocked(apiClient.put).mockResolvedValue({ success: true })
  renderWithTheme(<KennzahlenWocheClient />)
  await user.click(
    await screen.findByRole('button', {
      name: 'Zielband bearbeiten: Umsatz pro Woche',
    })
  )
  const dialog = within(screen.getByRole('dialog'))
  await user.type(
    dialog.getByRole('textbox', { name: 'Untergrenze' }),
    '125,50'
  )
  await user.click(dialog.getByRole('button', { name: 'Ziel speichern' }))
  expect(apiClient.put).toHaveBeenCalledWith('/api/kennzahlen/ziele/umsatz', {
    min: 125.5,
    max: null,
  })
  expect(await screen.findByText('Keine Regel ausgelöst.')).toBeInTheDocument()
})

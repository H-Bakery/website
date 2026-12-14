import React from 'react'
import { act, render, screen, within } from '@testing-library/react'
import * as dienstplanApi from '../../../lib/dienstplanApi'
import type { Anwesenheit, AnwesendPerson } from '../../../lib/dienstplanApi'
import {
  aged,
  formatAlter,
  leerText,
  formatDauer,
  formatTagZeit,
  personTexts,
  REFRESH_MS,
  splitPeople,
  statusHinweis,
  summaryText,
  vergessenText,
  WerIstDaCard,
} from './WerIstDaCard'

jest.mock('../../../lib/dienstplanApi', () => ({
  ...jest.requireActual('../../../lib/dienstplanApi'),
  fetchAnwesenheit: jest.fn(),
}))
const api = jest.mocked(dienstplanApi)

// 10:00 Berliner Zeit, synthetische Personen
const NOW = '2026-12-05T09:00:00.000Z'

function person(over: Partial<AnwesendPerson> = {}): AnwesendPerson {
  return {
    sessionId: 'ws_a',
    employeeId: 7,
    name: 'Vera Beispiel',
    personKurz: null,
    state: 'anwesend',
    since: '2026-12-05T05:02:00+01:00',
    startAt: '2026-12-05T05:02:00+01:00',
    breakSince: null,
    workedMinutes: 221,
    breakMinutes: 0,
    openMinutes: 298,
    breaksUnknown: false,
    forgotten: false,
    ...over,
  }
}

function data(over: Partial<Anwesenheit> = {}): Anwesenheit {
  return {
    status: 'ok',
    error: null,
    message: null,
    stand: '2026-12-05T08:59:00.000Z',
    ageMinutes: 1,
    stale: false,
    staleAt: '2026-12-05T09:02:00.000Z',
    pollMs: 60_000,
    now: NOW,
    thresholdMinutes: 660,
    people: [person()],
    unreadable: 0,
    ...over,
  }
}

function setVisibility(state: 'visible' | 'hidden') {
  Object.defineProperty(document, 'visibilityState', {
    configurable: true,
    get: () => state,
  })
}

describe('Texte', () => {
  const now = new Date(NOW)

  it('Dauer als H:MM h', () => {
    expect(formatDauer(221)).toBe('3:41 h')
    expect(formatDauer(5)).toBe('0:05 h')
    expect(formatDauer(-3)).toBe('0:00 h')
  })

  it('Stand relativ, ab einer Stunde mit Uhrzeit', () => {
    expect(formatAlter(NOW, 0, now)).toBe('gerade eben')
    expect(formatAlter(NOW, 1, now)).toBe('vor 1 min')
    expect(formatAlter('2026-12-05T07:30:00.000Z', 90, now)).toBe('08:30')
    expect(formatAlter(null, null, now)).toBeNull()
  })

  it('anwesend, in Pause, Vortag, ohne Zuordnung', () => {
    expect(personTexts(person(), now)).toEqual({
      name: 'Vera Beispiel',
      main: 'seit 05:02 · 3:41 h',
      detail: null,
    })
    expect(
      personTexts(
        person({
          state: 'in_pause',
          since: '2026-12-05T09:30:00+01:00',
          breakSince: '2026-12-05T09:30:00+01:00',
        }),
        now
      )
    ).toEqual({
      name: 'Vera Beispiel',
      main: 'Pause seit 09:30',
      detail: 'da seit 05:02 · 3:41 h',
    })
    expect(
      personTexts(
        person({
          employeeId: null,
          name: 'ohne Zuordnung',
          personKurz: '…x7k2',
          startAt: '2026-12-04T19:30:00+01:00',
          since: '2026-12-04T19:30:00+01:00',
          breaksUnknown: true,
        }),
        now
      )
    ).toEqual({
      name: 'ohne Zuordnung (…x7k2)',
      main: 'seit 04.12. 19:30 · 3:41 h',
      detail: 'Pausen unbekannt',
    })
  })

  it('vergessene Sitzung: wann eingestempelt, nicht wie lange (TASK-092)', () => {
    const lang = person({
      startAt: '2026-12-04T05:13:00+01:00',
      since: '2026-12-04T05:13:00+01:00',
      workedMinutes: 1680,
      forgotten: true,
    })
    expect(formatTagZeit('2026-12-04T05:13:00+01:00')).toBe('Fr 04.12., 05:13')
    expect(vergessenText(lang)).toBe('eingestempelt seit Fr 04.12., 05:13')
    expect(splitPeople([person(), lang])).toEqual({
      present: [person()],
      forgotten: [lang],
    })
  })

  it('Zusammenfassung: wie viele da, davon in Pause - Vergessene zählen nicht', () => {
    const pause = person({ sessionId: 'ws_b', state: 'in_pause' })
    const lang = person({ sessionId: 'ws_c', forgotten: true })
    expect(summaryText([person(), pause, lang])).toBe('2 da, davon 1 in Pause')
    expect(summaryText([person()])).toBe('1 da')
    expect(summaryText([lang])).toBeNull()
    expect(leerText(data({ people: [lang] }), now)).toBe(
      'Gerade ist niemand da.'
    )
  })

  it('Hinweise: nicht eingerichtet, verbindet, nicht erreichbar, veraltet', () => {
    expect(statusHinweis(data(), now)).toBeNull()
    expect(
      statusHinweis(data({ status: 'no-config', stand: null }), now)?.text
    ).toMatch(/nicht eingerichtet/)
    expect(
      statusHinweis(data({ status: 'pending', stand: null }), now)?.text
    ).toMatch(/wird verbunden/)
    expect(
      statusHinweis(
        data({
          status: 'error',
          error: 'network',
          message: 'Die Zeiterfassung ist nicht erreichbar.',
          stand: '2026-12-05T08:53:00.000Z',
          ageMinutes: 7,
          stale: true,
        }),
        now
      )
    ).toEqual({
      severity: 'warning',
      text: 'Die Zeiterfassung ist nicht erreichbar. Letzter erfolgreicher Abruf: vor 7 min.',
    })
    expect(
      statusHinweis(
        data({
          stand: '2026-12-05T08:53:00.000Z',
          ageMinutes: 7,
          stale: true,
        }),
        now
      )?.text
    ).toMatch(/^Die Daten sind veraltet - letzter Abruf vor 7 min\./)
  })
})

describe('leerText', () => {
  const now = new Date(NOW)

  it('nur bei frischem Stand „niemand eingestempelt“', () => {
    expect(leerText(data({ people: [] }), now)).toBe(
      'Gerade ist niemand eingestempelt.'
    )
    expect(leerText(data(), now)).toBeNull()
    // Nachladen gescheitert: nicht „gerade“
    expect(leerText(data({ people: [] }), now, true)).toBe(
      'Beim letzten Abruf (vor 1 min) war niemand eingestempelt.'
    )
    // unlesbare Sitzung: nie „niemand“
    expect(leerText(data({ people: [], unreadable: 1 }), now)).toBeNull()
  })

  it('veraltet oder Fehler: mit dem Alter des Stands, ohne Stand gar nicht', () => {
    expect(
      leerText(
        data({
          people: [],
          stale: true,
          stand: '2026-12-05T08:53:00.000Z',
          ageMinutes: 7,
        }),
        now
      )
    ).toBe('Beim letzten Abruf (vor 7 min) war niemand eingestempelt.')
    expect(
      leerText(
        data({
          status: 'error',
          error: 'unauthorized',
          stand: null,
          ageMinutes: null,
          staleAt: null,
          people: [],
        }),
        now
      )
    ).toBeNull()
    expect(
      leerText(data({ status: 'no-config', stand: null, people: [] }), now)
    ).toBeNull()
  })
})

describe('aged', () => {
  it('Uhr und Alter laufen weiter, ab staleAt veraltet', () => {
    expect(aged(data(), 0)).toEqual(data())
    const later = aged(data(), 2 * 60_000)
    expect(later).toMatchObject({
      now: '2026-12-05T09:02:00.000Z',
      ageMinutes: 3,
      stale: false,
    })
    expect(aged(data(), 2 * 60_000 + 1000)).toMatchObject({
      ageMinutes: 3,
      stale: true,
    })
    expect(
      aged(data({ stand: null, ageMinutes: null, staleAt: null }), 600_000)
    ).toMatchObject({ ageMinutes: null, stale: false })
  })
})

describe('WerIstDaCard', () => {
  beforeEach(() => {
    api.fetchAnwesenheit.mockReset()
    setVisibility('visible')
  })
  afterEach(() => {
    jest.useRealTimers()
  })

  it('zeigt Anwesende, Pause und vergessene Sitzungen getrennt, dazu den Stand', async () => {
    api.fetchAnwesenheit.mockResolvedValue(
      data({
        people: [
          person(),
          person({
            sessionId: 'ws_b',
            name: 'Udo Muster',
            employeeId: 8,
            state: 'in_pause',
            since: '2026-12-05T09:30:00+01:00',
            breakSince: '2026-12-05T09:30:00+01:00',
          }),
          person({
            sessionId: 'ws_c',
            name: 'ohne Zuordnung',
            employeeId: null,
            personKurz: '…x7k2',
            startAt: '2026-12-04T19:30:00+01:00',
            since: '2026-12-04T19:30:00+01:00',
            forgotten: true,
          }),
        ],
      })
    )
    render(<WerIstDaCard />)
    const row = await screen.findByTestId('anwesend-ws_a')
    expect(within(row).getByText('Vera Beispiel')).toBeInTheDocument()
    expect(within(row).getByText('seit 05:02 · 3:41 h')).toBeInTheDocument()
    const pause = screen.getByTestId('anwesend-ws_b')
    expect(within(pause).getByText('Pause seit 09:30')).toBeInTheDocument()
    expect(
      within(pause).getByText('da seit 05:02 · 3:41 h')
    ).toBeInTheDocument()
    expect(screen.getByTestId('wer-ist-da-summary')).toHaveTextContent(
      '2 da, davon 1 in Pause'
    )
    // Vergessen: eigene Gruppe, nicht unter „da“, ohne die lange Dauer.
    const da = screen.getByRole('list', { name: 'Da' })
    expect(within(da).queryByTestId('anwesend-ws_c')).not.toBeInTheDocument()
    const vergessen = screen.getByTestId('wer-ist-da-vergessen')
    expect(vergessen).toHaveTextContent('Ausstempeln fehlt')
    const lang = within(vergessen).getByTestId('anwesend-ws_c')
    expect(within(lang).getByText('ohne Zuordnung (…x7k2)')).toBeInTheDocument()
    expect(lang).toHaveTextContent('eingestempelt seit Fr 04.12., 19:30')
    expect(lang).not.toHaveTextContent('3:41 h')
    expect(screen.getByTestId('wer-ist-da-stand')).toHaveTextContent(
      'Stand: vor 1 min'
    )
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('leer: „Gerade ist niemand eingestempelt.“', async () => {
    api.fetchAnwesenheit.mockResolvedValue(data({ people: [] }))
    render(<WerIstDaCard />)
    expect(
      await screen.findByText('Gerade ist niemand eingestempelt.')
    ).toBeInTheDocument()
  })

  it('nicht eingerichtet: Hinweis statt Liste, kein Leer-Text', async () => {
    api.fetchAnwesenheit.mockResolvedValue(
      data({ status: 'no-config', stand: null, ageMinutes: null, people: [] })
    )
    render(<WerIstDaCard />)
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Die Zeiterfassung ist nicht eingerichtet'
    )
    expect(
      screen.queryByText('Gerade ist niemand eingestempelt.')
    ).not.toBeInTheDocument()
    expect(screen.queryByTestId('wer-ist-da-stand')).not.toBeInTheDocument()
  })

  it('veraltet: Warnung, Liste bleibt', async () => {
    api.fetchAnwesenheit.mockResolvedValue(
      data({ stand: '2026-12-05T08:53:00.000Z', ageMinutes: 7, stale: true })
    )
    render(<WerIstDaCard />)
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Die Daten sind veraltet - letzter Abruf vor 7 min.'
    )
    expect(screen.getByTestId('anwesend-ws_a')).toBeInTheDocument()
  })

  it('Fehler vor dem ersten Abruf: Fehlertext, kein „niemand eingestempelt“', async () => {
    api.fetchAnwesenheit.mockResolvedValue(
      data({
        status: 'error',
        error: 'unauthorized',
        message:
          'Die Zeiterfassung lehnt den Zugangsschlüssel ab - bitte den Token prüfen.',
        stand: null,
        ageMinutes: null,
        staleAt: null,
        people: [],
      })
    )
    render(<WerIstDaCard />)
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Die Zeiterfassung lehnt den Zugangsschlüssel ab'
    )
    expect(screen.queryByText(/niemand eingestempelt/)).not.toBeInTheDocument()
    expect(screen.getByTestId('wer-ist-da-stand')).toHaveTextContent(
      'Stand: noch kein Abruf'
    )
  })

  it('Nachladen scheitert: das Alter läuft weiter und wird zur Warnung', async () => {
    jest.useFakeTimers({ now: new Date(NOW) })
    api.fetchAnwesenheit
      .mockResolvedValueOnce(data())
      .mockRejectedValue(new Error('offline'))
    render(<WerIstDaCard />)
    await act(async () => {
      await Promise.resolve()
    })
    expect(screen.getByTestId('wer-ist-da-stand')).toHaveTextContent(
      'Stand: vor 1 min'
    )
    await act(async () => {
      jest.advanceTimersByTime(10 * REFRESH_MS)
    })
    expect(screen.getByTestId('wer-ist-da-stand')).toHaveTextContent(
      'Stand: vor 6 min'
    )
    const alerts = screen.getAllByRole('alert').map((a) => a.textContent)
    expect(alerts).toEqual(
      expect.arrayContaining([
        expect.stringContaining('konnte nicht aktualisiert werden'),
        expect.stringContaining(
          'Die Daten sind veraltet - letzter Abruf vor 6 min.'
        ),
      ])
    )
  })

  it('unlesbare Sitzung: Warnung statt „niemand eingestempelt“', async () => {
    api.fetchAnwesenheit.mockResolvedValue(data({ people: [], unreadable: 1 }))
    render(<WerIstDaCard />)
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Eine laufende Sitzung hat eine unlesbare Startzeit'
    )
    expect(screen.queryByText(/niemand eingestempelt/)).not.toBeInTheDocument()
  })

  it('API nicht erreichbar: deutscher Hinweis', async () => {
    api.fetchAnwesenheit.mockRejectedValue(new Error('offline'))
    render(<WerIstDaCard />)
    expect(await screen.findByRole('alert')).toHaveTextContent(
      '„Wer ist da“ konnte nicht geladen werden.'
    )
  })

  it('lädt alle 30 s nach, nur solange die Seite sichtbar ist, und sofort beim Zurückkommen', async () => {
    jest.useFakeTimers()
    api.fetchAnwesenheit.mockResolvedValue(data())
    const { unmount } = render(<WerIstDaCard />)
    await act(async () => {
      await Promise.resolve()
    })
    expect(api.fetchAnwesenheit).toHaveBeenCalledTimes(1)

    await act(async () => {
      jest.advanceTimersByTime(REFRESH_MS)
    })
    expect(api.fetchAnwesenheit).toHaveBeenCalledTimes(2)

    setVisibility('hidden')
    await act(async () => {
      document.dispatchEvent(new Event('visibilitychange'))
      jest.advanceTimersByTime(3 * REFRESH_MS)
    })
    expect(api.fetchAnwesenheit).toHaveBeenCalledTimes(2)

    setVisibility('visible')
    await act(async () => {
      document.dispatchEvent(new Event('visibilitychange'))
    })
    expect(api.fetchAnwesenheit).toHaveBeenCalledTimes(3)

    unmount()
    await act(async () => {
      jest.advanceTimersByTime(3 * REFRESH_MS)
    })
    expect(api.fetchAnwesenheit).toHaveBeenCalledTimes(3)
  })
})

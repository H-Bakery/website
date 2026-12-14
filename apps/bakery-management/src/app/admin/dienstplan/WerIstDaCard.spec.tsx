import React from 'react'
import { act, render, screen, within } from '@testing-library/react'
import * as dienstplanApi from '../../../lib/dienstplanApi'
import type { Anwesenheit, AnwesendPerson } from '../../../lib/dienstplanApi'
import {
  formatAlter,
  formatDauer,
  personTexts,
  REFRESH_MS,
  statusHinweis,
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
    pollMs: 60_000,
    now: NOW,
    thresholdMinutes: 720,
    people: [person()],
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
      main: 'da seit 05:02 · 3:41 h',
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
      main: 'da seit 04.12. 19:30 · 3:41 h',
      detail: 'Pausen noch nicht geladen',
    })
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
      text: 'Die Zeiterfassung ist nicht erreichbar. Angezeigt wird der letzte Stand (vor 7 min).',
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

describe('WerIstDaCard', () => {
  beforeEach(() => {
    api.fetchAnwesenheit.mockReset()
    setVisibility('visible')
  })
  afterEach(() => {
    jest.useRealTimers()
  })

  it('zeigt Personen mit Chips und den Stand', async () => {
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
    expect(within(row).getByText('da seit 05:02 · 3:41 h')).toBeInTheDocument()
    const pause = screen.getByTestId('anwesend-ws_b')
    expect(within(pause).getByText('Pause seit 09:30')).toBeInTheDocument()
    const lang = screen.getByTestId('anwesend-ws_c')
    expect(within(lang).getByText('Gehen vergessen?')).toBeInTheDocument()
    expect(within(lang).getByText('ohne Zuordnung (…x7k2)')).toBeInTheDocument()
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

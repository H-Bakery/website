import React from 'react'
import { render, screen } from '@testing-library/react'
import * as dienstplanApi from '../../../../lib/dienstplanApi'
import type { ZeiterfassungStatus } from '../../../../lib/dienstplanApi'
import {
  formatStand,
  ZeiterfassungStatusLine,
  zeiterfassungTexts,
} from './ZeiterfassungStatusLine'

jest.mock('../../../../lib/dienstplanApi', () => ({
  ...jest.requireActual('../../../../lib/dienstplanApi'),
  fetchZeiterfassungStatus: jest.fn(),
}))
const api = jest.mocked(dienstplanApi)

const NOW = new Date('2026-12-09T15:00:00Z')

function status(over: Partial<ZeiterfassungStatus> = {}): ZeiterfassungStatus {
  return {
    status: 'ok',
    error: null,
    message: null,
    lastAttemptAt: '2026-12-09T13:20:00.000Z',
    lastSuccessAt: '2026-12-09T13:20:00.000Z',
    failingSince: null,
    coverage: { from: '2026-11-02', to: '2026-12-09' },
    unmatchedPersons: { count: 0, personIds: [] },
    ...over,
  }
}

describe('zeiterfassungTexts', () => {
  it('verbunden mit Stand in Berliner Zeit', () => {
    expect(zeiterfassungTexts(status(), NOW)).toEqual({
      line: 'Zeiterfassung: verbunden, Stand 14:20',
      detail: null,
      unmatched: null,
    })
  })

  it('nicht eingerichtet', () => {
    expect(
      zeiterfassungTexts(
        status({ status: 'no-config', lastSuccessAt: null, coverage: null }),
        NOW
      ).line
    ).toBe('Zeiterfassung: nicht eingerichtet')
  })

  it('nicht erreichbar seit … mit dem Text der API und dem letzten Stand', () => {
    const texts = zeiterfassungTexts(
      status({
        status: 'error',
        error: 'unauthorized',
        message:
          'Die Zeiterfassung lehnt den Zugangsschlüssel ab - bitte den Token prüfen.',
        failingSince: '2026-12-08T09:05:00.000Z',
        lastSuccessAt: '2026-12-08T08:55:00.000Z',
      }),
      NOW
    )
    expect(texts.line).toBe('Zeiterfassung: nicht erreichbar seit 08.12. 10:05')
    expect(texts.detail).toBe(
      'Die Zeiterfassung lehnt den Zugangsschlüssel ab - bitte den Token prüfen. Letzter Stand: 08.12. 09:55.'
    )
  })

  it('Personen ohne Zuordnung: Einzahl und Mehrzahl', () => {
    expect(
      zeiterfassungTexts(
        status({ unmatchedPersons: { count: 1, personIds: ['p_a'] } }),
        NOW
      ).unmatched
    ).toBe(
      'In der Zeiterfassung ohne Zuordnung: 1 Person - dort externalRef „bakery-employee:<Nr.>“ setzen'
    )
    expect(
      zeiterfassungTexts(
        status({ unmatchedPersons: { count: 2, personIds: ['p_a', 'p_b'] } }),
        NOW
      ).unmatched
    ).toMatch(/^In der Zeiterfassung ohne Zuordnung: 2 Personen/)
  })

  it('formatStand: anderer Tag mit Datum, Sommerzeit richtig', () => {
    expect(formatStand('2026-07-01T10:00:00Z', NOW)).toBe('01.07. 12:00')
    expect(formatStand('kaputt', NOW)).toBe('')
  })
})

describe('ZeiterfassungStatusLine', () => {
  beforeEach(() => api.fetchZeiterfassungStatus.mockReset())

  it('zeigt „verbunden“', async () => {
    // Stand von heute: die Komponente rechnet mit der echten Uhr und zeigt
    // an anderen Tagen zusätzlich das Datum.
    const now = new Date().toISOString()
    api.fetchZeiterfassungStatus.mockResolvedValue(
      status({ lastAttemptAt: now, lastSuccessAt: now })
    )
    render(<ZeiterfassungStatusLine />)
    expect(
      await screen.findByText(
        /^Zeiterfassung: verbunden, Stand (\d\d\.\d\d\. )?\d\d:\d\d$/
      )
    ).toBeVisible()
  })

  it('zeigt „nicht eingerichtet“', async () => {
    api.fetchZeiterfassungStatus.mockResolvedValue(
      status({ status: 'no-config', lastSuccessAt: null })
    )
    render(<ZeiterfassungStatusLine />)
    expect(
      await screen.findByText('Zeiterfassung: nicht eingerichtet')
    ).toBeVisible()
  })

  it('zeigt „nicht erreichbar“ und den Hinweis auf fehlende Zuordnungen', async () => {
    api.fetchZeiterfassungStatus.mockResolvedValue(
      status({
        status: 'error',
        error: 'network',
        message: 'Die Zeiterfassung ist nicht erreichbar.',
        failingSince: '2026-12-08T09:05:00.000Z',
        unmatchedPersons: { count: 2, personIds: ['p_a', 'p_b'] },
      })
    )
    render(<ZeiterfassungStatusLine />)
    expect(
      await screen.findByText(/^Zeiterfassung: nicht erreichbar seit /)
    ).toBeVisible()
    expect(
      screen.getByText(/Die Zeiterfassung ist nicht erreichbar\./)
    ).toBeVisible()
    expect(screen.getByText(/ohne Zuordnung: 2 Personen/)).toBeVisible()
  })

  it('Status nicht abrufbar → eigene Zeile statt nichts', async () => {
    api.fetchZeiterfassungStatus.mockRejectedValue(new Error('offline'))
    render(<ZeiterfassungStatusLine />)
    expect(
      await screen.findByText('Zeiterfassung: Stand nicht abrufbar')
    ).toBeVisible()
  })
})

import React from 'react'
import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { renderWithTheme } from '@bakery/shared/test-utils'
import EinstellungenClient from './EinstellungenClient'
import {
  auswertungLaden,
  gutscheineLaden,
  hinweiseLaden,
  regelnLaden,
  sperreAufheben,
} from '../../../../lib/kundenkarteApi'
import { externSyncStatusLaden } from '../../../../lib/externSyncApi'
import { WithSession, fakeSession } from '../../../../lib/testing/fakeSession'

jest.mock('../../../../lib/kundenkarteApi', () => ({
  ...jest.requireActual('../../../../lib/kundenkarteApi'),
  regelnLaden: jest.fn(),
  gutscheineLaden: jest.fn(),
  auswertungLaden: jest.fn(),
  hinweiseLaden: jest.fn(),
  sperreAufheben: jest.fn(),
}))

jest.mock('../../../../lib/externSyncApi', () => ({
  ...jest.requireActual('../../../../lib/externSyncApi'),
  externSyncStatusLaden: jest.fn(),
  externSyncJetzt: jest.fn(),
}))

const AUSWERTUNG = {
  von: '2026-12-01',
  bis: '2026-12-31',
  karten: { gesamt: 0, neu: 0, mitBuchung: 0 },
  stempel: 0,
  praemien: 0,
  gutscheine: [],
  bestellungen: { eingegangen: 0, uebernommen: 0, verworfen: 0 },
}

const SPERRE = {
  art: 'scan_gesperrt',
  am: '2026-12-10T09:00:00.000Z',
  text: 'Testkonto: 10 falsche Prüfcodes in einer Stunde - Scannen eine Stunde gesperrt.',
  userId: 7,
}

beforeEach(() => {
  jest.mocked(regelnLaden).mockResolvedValue([])
  jest.mocked(gutscheineLaden).mockResolvedValue([])
  jest.mocked(auswertungLaden).mockResolvedValue(AUSWERTUNG)
  jest.mocked(sperreAufheben).mockResolvedValue(undefined)
  // EXTERN_SYNC aus: die Seite sieht aus wie vorher
  jest.mocked(externSyncStatusLaden).mockResolvedValue({
    aktiv: false,
    laeuft: false,
    gestoert: false,
    letzterErfolg: null,
    hinweis: null,
  })
})

function renderIt() {
  return renderWithTheme(
    <WithSession value={fakeSession({ role: 'inhaber' })}>
      <EinstellungenClient />
    </WithSession>
  )
}

it('hebt eine laufende Scan-Sperre auf und lädt die Hinweise neu', async () => {
  jest
    .mocked(hinweiseLaden)
    .mockResolvedValueOnce([
      { ...SPERRE, gesperrt: true },
      // ältere Meldung desselben Kontos: kein zweiter Knopf
      { ...SPERRE, am: '2026-12-09T09:00:00.000Z', gesperrt: true },
    ])
    .mockResolvedValue([{ ...SPERRE, gesperrt: false }])
  renderIt()
  const knopf = await screen.findByRole('button', { name: 'Sperre aufheben' })
  expect(
    screen.getAllByRole('button', { name: 'Sperre aufheben' })
  ).toHaveLength(1)
  await userEvent.click(knopf)
  expect(sperreAufheben).toHaveBeenCalledWith(7)
  expect(await screen.findByText(/Sperre aufgehoben/)).toBeInTheDocument()
  await waitFor(() =>
    expect(
      screen.queryByRole('button', { name: 'Sperre aufheben' })
    ).not.toBeInTheDocument()
  )
})

it('zeigt keinen Knopf, wenn die Sperre schon abgelaufen ist', async () => {
  jest.mocked(hinweiseLaden).mockResolvedValue([{ ...SPERRE, gesperrt: false }])
  renderIt()
  expect(await screen.findByText(/Testkonto: 10 falsche/)).toBeInTheDocument()
  expect(
    screen.queryByRole('button', { name: 'Sperre aufheben' })
  ).not.toBeInTheDocument()
})

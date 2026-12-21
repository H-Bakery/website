import React from 'react'
import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { renderWithTheme } from '@bakery/shared/test-utils'
import ExternSyncKachel from './ExternSyncKachel'
import {
  externSyncJetzt,
  externSyncStatusLaden,
  type ExternSyncStatus,
} from '../../../../lib/externSyncApi'

jest.mock('../../../../lib/externSyncApi', () => ({
  ...jest.requireActual('../../../../lib/externSyncApi'),
  externSyncStatusLaden: jest.fn(),
  externSyncJetzt: jest.fn(),
}))

const OK: ExternSyncStatus = {
  aktiv: true,
  laeuft: true,
  gestoert: false,
  letzterErfolg: '2027-03-02T11:58:00.000Z',
  hinweis: null,
  letzterFehler: null,
  alarme: [],
  wartend: { karten: 1, bestellungen: 2 },
  vm: {
    freierPlatzMb: 4000,
    medien: { anzahl: 0, belegtMb: 0 },
    zeit: '2027-03-02T11:58:00.000Z',
  },
  ereignisse: [
    {
      tag: '2027-03-02',
      eingang_voll: 1,
      heute_nicht_online: 2,
      nicht_bereit: 0,
      signatur_abgewiesen: 0,
    },
  ],
  kartenKonflikte: 0,
}

it('zeigt nichts, wenn der Abgleich aus ist', async () => {
  jest
    .mocked(externSyncStatusLaden)
    .mockResolvedValue({ ...OK, aktiv: false, laeuft: false })
  const { container } = renderWithTheme(<ExternSyncKachel />)
  await waitFor(() => expect(externSyncStatusLaden).toHaveBeenCalled())
  expect(container).toBeEmptyDOMElement()
})

it('zeigt den Stand ohne Kundendaten und stößt einen Lauf an', async () => {
  jest.mocked(externSyncStatusLaden).mockResolvedValue(OK)
  jest.mocked(externSyncJetzt).mockResolvedValue({ ok: true })
  renderWithTheme(<ExternSyncKachel />)
  expect(
    await screen.findByRole('heading', { name: 'Online-Bestellungen' })
  ).toBeVisible()
  expect(screen.getByText('In Ordnung')).toBeVisible()
  expect(screen.getByText('2 Bestellungen, 1 Karten')).toBeVisible()
  expect(screen.getByText('4000 MB')).toBeVisible()
  const davor = jest.mocked(externSyncStatusLaden).mock.calls.length
  await userEvent.click(
    screen.getByRole('button', { name: 'Jetzt abgleichen' })
  )
  expect(externSyncJetzt).toHaveBeenCalledTimes(1)
  // danach wird der Stand neu geladen
  await waitFor(() =>
    expect(externSyncStatusLaden).toHaveBeenCalledTimes(davor + 1)
  )
})

it('zeigt eine Störung mit Hinweis, letztem Fehler und Alarmen', async () => {
  jest.mocked(externSyncStatusLaden).mockResolvedValue({
    ...OK,
    gestoert: true,
    hinweis:
      'Online-Bestellungen kommen gerade nicht an (letzter Abgleich 11:40).',
    letzterFehler: {
      code: 'netz',
      text: 'Der öffentliche Server ist nicht erreichbar.',
      at: '2027-03-02T12:00:00.000Z',
    },
    alarme: [
      { code: 'deckel', text: 'Ungewöhnlich viele offene Bestellungen.' },
    ],
  })
  renderWithTheme(<ExternSyncKachel />)
  expect(await screen.findByText('Gestört')).toBeVisible()
  expect(screen.getByText(/letzter Abgleich 11:40/)).toBeVisible()
  expect(
    screen.getByText(/Der öffentliche Server ist nicht erreichbar/)
  ).toBeVisible()
  expect(screen.getByText(/Ungewöhnlich viele offene/)).toBeVisible()
})

it('zeigt Konflikt-Hinweis, Signaturzähler und einen Fehler nach „Jetzt abgleichen“ ohne Erfolg', async () => {
  jest.mocked(externSyncStatusLaden).mockResolvedValue({
    ...OK,
    kartenKonflikte: 2,
    ereignisse: [
      {
        tag: '2027-03-02',
        eingang_voll: 0,
        heute_nicht_online: 0,
        nicht_bereit: 0,
        signatur_abgewiesen: 4,
      },
    ],
  })
  jest.mocked(externSyncJetzt).mockResolvedValue({ ok: false })
  renderWithTheme(<ExternSyncKachel />)
  expect(await screen.findByText(/4 abgewiesene Signaturen/)).toBeVisible()
  expect(screen.getByText(/an der Theke gesperrt/)).toBeVisible()
  await userEvent.click(
    screen.getByRole('button', { name: 'Jetzt abgleichen' })
  )
  expect(await screen.findByText(/gerade fehlgeschlagen/)).toBeVisible()
})

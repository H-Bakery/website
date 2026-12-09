import React from 'react'
import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react'
import { ApiError } from '@bakery/shared/data-access'
import { Stundenmeldung } from './Stundenmeldung'
import * as api from './stundenmeldungApi'

jest.mock('./stundenmeldungApi', () => ({
  fetchHoursReport: jest.fn(),
  confirmHoursReport: jest.fn(),
  downloadHoursReport: jest.fn(),
}))
const mock = jest.mocked(api)

const report: api.HoursReport = {
  month: '2027-01',
  sourceLabel: 'aus dem Dienstplan (Plan)',
  pauseNote: 'Pause in der Schichtmitte angenommen',
  columns: ['Grundstunden', 'Nachtstunden 25 %', 'Sachbezug Frühstück'],
  rows: [
    {
      employeeId: 1,
      displayName: 'Bernd Muster',
      cells: ['7,50', '3,75', 'ja'],
      nightWindows: [[1200, 360, true]],
      absenceConflicts: [{ date: '2027-01-09', type: 'urlaub' }],
      nightWorkWarning:
        'Nachtarbeitnehmer haben nach § 6 Abs. 5 ArbZG Anspruch auf einen Zuschlag oder bezahlte freie Tage.',
    },
    {
      employeeId: 2,
      displayName: 'Mia Test',
      cells: ['keine Schichten geplant', '–', 'nein'],
      nightWindows: [],
      absenceConflicts: [],
      nightWorkWarning: null,
    },
  ],
  checksum: 'a'.repeat(64),
  status: 'open',
  confirmation: null,
}

const confirmed: api.HoursReport = {
  ...report,
  status: 'confirmed',
  confirmation: {
    confirmedBy: 42,
    confirmedAt: '2027-02-01T10:00:00Z',
    displayName: 'Vera Beispiel',
  },
}

async function openReport() {
  render(<Stundenmeldung month={report.month} />)
  fireEvent.click(screen.getByRole('button', { name: 'Stundenmeldung' }))
  return within(
    await screen.findByRole('dialog', { name: 'Stundenmeldung 01/2027' })
  )
}

beforeEach(() => {
  jest.resetAllMocks()
  mock.fetchHoursReport.mockResolvedValue(report)
  mock.confirmHoursReport.mockResolvedValue(confirmed)
  mock.downloadHoursReport.mockResolvedValue(undefined)
})

it('zeigt Planquelle, Nachtfenster, Prüfhinweis und den Bestätigungsstatus und bietet CSV und Druck an', async () => {
  const print = jest.spyOn(window, 'print').mockImplementation(() => undefined)
  try {
    const dialog = await openReport()
    expect(await dialog.findByText('offen')).toBeVisible()
    expect(dialog.getByText('Bernd Muster')).toBeVisible()
    expect(dialog.getByText('3,75')).toBeVisible()
    expect(dialog.getByText('keine Schichten geplant')).toBeVisible()
    expect(
      dialog.getByText(
        /aus dem Dienstplan \(Plan\).*Pause in der Schichtmitte angenommen/
      )
    ).toBeVisible()
    expect(dialog.getByText(/20:00–06:00 Uhr/)).toBeVisible()
    expect(
      dialog.getByText(/am Folgetag bei Beginn vor Mitternacht/)
    ).toBeVisible()
    expect(
      dialog.getByText(
        /09\.01\.2027 \(Urlaub\).*Für diese Tage zählen die Schichtstunden/
      )
    ).toBeVisible()
    expect(dialog.getByText(/§ 6 Abs\. 5 ArbZG/)).toBeVisible()
    expect(mock.fetchHoursReport).toHaveBeenCalledWith('2027-01')

    fireEvent.click(dialog.getByRole('button', { name: 'Bestätigen' }))
    expect(
      await dialog.findByText(/bestätigt am .* von Vera Beispiel/)
    ).toBeVisible()
    expect(mock.confirmHoursReport).toHaveBeenCalledWith(
      '2027-01',
      report.checksum
    )
    expect(dialog.getByRole('button', { name: 'Bestätigen' })).toBeDisabled()

    fireEvent.click(dialog.getByRole('button', { name: 'CSV herunterladen' }))
    await waitFor(() =>
      expect(mock.downloadHoursReport).toHaveBeenCalledWith(
        '2027-01',
        confirmed.checksum
      )
    )
    const printButton = dialog.getByRole('button', {
      name: 'Drucken / als PDF speichern',
    })
    await waitFor(() => expect(printButton).toBeEnabled())
    fireEvent.click(printButton)
    expect(print).toHaveBeenCalledTimes(1)
    const sheet = screen.getByTestId('stundenmeldung-druck')
    expect(sheet).toHaveTextContent(
      'Stundenmeldung 01/2027 - für den Steuerberater'
    )
    expect(sheet.querySelector('style')?.textContent).toEqual(
      expect.stringContaining(
        'content: "Seite " counter(page) " von " counter(pages)'
      )
    )
    expect(sheet.querySelector('style')?.textContent).toMatch(
      /Erstellt am .* · bestätigt am /
    )
  } finally {
    print.mockRestore()
  }
})

it('lädt bei einem veralteten CSV-Stand neu und verwendet beim nächsten Download die neue Prüfsumme', async () => {
  const changed: api.HoursReport = {
    ...confirmed,
    status: 'changed',
    checksum: 'b'.repeat(64),
  }
  mock.fetchHoursReport
    .mockResolvedValueOnce(confirmed)
    .mockResolvedValue(changed)
  mock.downloadHoursReport.mockRejectedValueOnce(
    new ApiError(
      'Bitte prüfe die aktuelle Fassung.',
      409,
      'stundenmeldung_changed'
    )
  )
  const dialog = await openReport()
  await dialog.findByText(/bestätigt am .* von Vera Beispiel/)
  const csv = dialog.getByRole('button', { name: 'CSV herunterladen' })
  fireEvent.click(csv)
  expect(await dialog.findByText('geändert seit Bestätigung')).toBeVisible()
  expect(dialog.getByRole('alert')).toHaveTextContent(
    'Bitte prüfe die aktuelle Fassung.'
  )
  expect(mock.downloadHoursReport).toHaveBeenCalledTimes(1)
  expect(mock.downloadHoursReport).toHaveBeenCalledWith(
    '2027-01',
    confirmed.checksum
  )
  fireEvent.click(csv)
  await waitFor(() =>
    expect(mock.downloadHoursReport).toHaveBeenLastCalledWith(
      '2027-01',
      changed.checksum
    )
  )
})

it('lädt nach einer zwischenzeitlichen Änderung die Meldung neu und lässt sie erneut prüfen', async () => {
  mock.confirmHoursReport.mockRejectedValue(
    new ApiError(
      'Bitte prüfe die aktuelle Fassung.',
      409,
      'hours_report_changed'
    )
  )
  mock.fetchHoursReport.mockResolvedValueOnce(report).mockResolvedValue({
    ...confirmed,
    status: 'changed',
    checksum: 'b'.repeat(64),
  })
  const dialog = await openReport()
  await dialog.findByText('offen')
  fireEvent.click(dialog.getByRole('button', { name: 'Bestätigen' }))
  expect(await dialog.findByText('geändert seit Bestätigung')).toBeVisible()
  expect(dialog.getByRole('alert')).toHaveTextContent(
    'Bitte prüfe die aktuelle Fassung.'
  )
  expect(dialog.getByRole('button', { name: 'Bestätigen' })).toBeEnabled()
})

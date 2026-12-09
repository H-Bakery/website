import React from 'react'
import { fireEvent, render, screen, within } from '@testing-library/react'
import { apiClient } from '@bakery/shared/data-access'
import { AbrechnungSection } from './AbrechnungSection'
import {
  STATEMENT_FIELDS,
  type Field,
  type PayrollMonth,
} from './lohnAbrechnungApi'

const base = '/api/dienstplan/abrechnung'
const month = '2027-01'
const timestamp = '2027-02-01T10:00:00.000Z'
const blank = Object.fromEntries(
  STATEMENT_FIELDS.map(({ name }) => [name, null])
) as Record<Field, null>
const noChecks = {
  checks: [],
  checkStatuses: {
    netto: 'nicht-pruefbar',
    auszahlung: 'nicht-pruefbar',
    arbeitgeber: 'nicht-pruefbar',
  } as const,
  checkMissing: {
    netto: [] as Field[],
    auszahlung: [] as Field[],
    arbeitgeber: [] as Field[],
  },
}

const statement = {
  ...blank,
  id: 21,
  employeeId: 2,
  month,
  hours: null,
  grossCents: 85000,
  netCents: 84000,
  payoutCents: 84000,
  source: 'manuell',
  enteredAt: timestamp,
  updatedAt: timestamp,
} satisfies NonNullable<PayrollMonth['employees'][number]['statement']>

const data: PayrollMonth = {
  month,
  employees: [
    {
      ...noChecks,
      checks: [],
      id: 1,
      displayName: 'Vera Beispiel',
      statement: null,
    },
    { ...noChecks, checks: [], id: 2, displayName: 'Bernd Muster', statement },
  ],
  months: [
    { month, count: 1 },
    { month: '2027-03', count: 1 },
  ],
  audit: [],
}

function audit(message: string, employee: PayrollMonth['employees'][number]) {
  return {
    id: 1,
    employeeId: employee.id,
    employeeName: employee.displayName,
    userId: 1,
    actorName: 'Mia Test',
    createdAt: timestamp,
    message,
  }
}

async function open() {
  render(<AbrechnungSection month={month} />)
  fireEvent.click(
    await screen.findByRole('button', { name: 'Abrechnung erfassen' })
  )
  return within(screen.getByRole('dialog', { name: 'Abrechnung 01/2027' }))
}

const originalMatchMedia = window.matchMedia
beforeEach(() => {
  jest.spyOn(apiClient, 'get').mockResolvedValue({ success: true, data })
  jest.spyOn(apiClient, 'put')
  jest.spyOn(apiClient, 'delete')
})
afterEach(() => {
  window.matchMedia = originalMatchMedia
  jest.restoreAllMocks()
})

it('zeigt Personenstatus und erfasste Monate, sendet Cent und zeigt den Hinweis aus dem PUT', async () => {
  const hint =
    'Auszahlung weicht um 2,34 € ab (Netto − Sachbezüge − sonstige Abzüge).'
  const savedFields = {
    ...statement,
    id: 22,
    employeeId: 1,
    hours: 74.25,
    grossCents: 123456,
    netCents: 105000,
    payoutCents: 104500,
    deductionsCents: -1234,
    soliCents: 0,
  }
  jest.mocked(apiClient.put).mockResolvedValueOnce({
    success: true,
    data: {
      statement: savedFields,
      checks: [
        {
          code: 'auszahlung',
          message: hint,
          differenceCents: 234,
          missing: [],
        },
      ],
      checkStatuses: {
        netto: 'ok',
        auszahlung: 'abweichung',
        arbeitgeber: 'nicht-pruefbar',
      },
      checkMissing: {
        netto: [],
        auszahlung: [],
        arbeitgeber: ['employerTotalCents'],
      },
      audit: audit('Abrechnung 01/2027 erfasst', data.employees[0]),
    },
  })
  const dialog = await open()
  expect(apiClient.get).toHaveBeenCalledWith(base, { monat: month })
  expect(
    screen.getByText('Abrechnung 01/2027: 1 von 2 erfasst')
  ).toBeInTheDocument()
  expect(
    screen.getByText('Erfasste Monate 2027: 01/2027, 03/2027')
  ).toBeInTheDocument()
  expect(
    dialog.getByText(
      'Zahlen vom Gehaltszettel des Steuerberaters. Leere Felder = nicht ausgewiesen.'
    )
  ).toBeVisible()

  const list = within(
    dialog.getByRole('navigation', { name: 'Personen des Monats' })
  )
  expect(
    list.getByRole('button', { name: /Vera Beispiel.*Fehlt/ })
  ).toBeVisible()
  expect(
    list.getByRole('button', { name: /Bernd Muster.*Erfasst/ })
  ).toBeVisible()
  const fill = (name: RegExp, value: string) => {
    fireEvent.change(dialog.getByRole('textbox', { name }), {
      target: { value },
    })
  }
  fill(/^Gesamtbrutto/, '1.234,56')
  fill(/^Netto/, '1.050,00')
  fill(/^Auszahlung/, '1045')
  fill(/^Stunden/, '74,25')
  // Typografisches Minus, wie aus einem PDF kopiert.
  fill(/^Sonstige Abzüge/, '\u221212,34')
  fill(/^Solidaritätszuschlag/, '0')
  fireEvent.click(dialog.getByRole('button', { name: 'Speichern' }))

  expect(await dialog.findByText(hint)).toBeVisible()
  expect(
    dialog.getByText(
      'Nicht prüfbar: Arbeitgeberanteile (nicht ausgewiesen: Arbeitgeberanteile gesamt)'
    )
  ).toBeVisible()
  expect(apiClient.put).toHaveBeenCalledWith(`${base}/1/${month}`, {
    ...blank,
    grossCents: 123456,
    netCents: 105000,
    payoutCents: 104500,
    deductionsCents: -1234,
    hours: 74.25,
    soliCents: 0,
  })
  expect(
    list.getByRole('button', { name: /Vera Beispiel.*Erfasst.*Prüfhinweise/ })
  ).toBeVisible()
  fireEvent.click(dialog.getByText('Audit-Protokoll'))
  expect(dialog.getByText('Abrechnung 01/2027 erfasst')).toBeVisible()
  fireEvent.click(dialog.getByRole('button', { name: 'Schließen' }))
  expect(
    await screen.findByText('Abrechnung 01/2027: 2 von 2 erfasst')
  ).toBeVisible()
})

it('markiert leere Pflichtfelder und blockiert die Anfrage', async () => {
  const dialog = await open()
  fireEvent.click(dialog.getByRole('button', { name: 'Speichern' }))
  for (const field of ['Gesamtbrutto', 'Netto', 'Auszahlung']) {
    expect(dialog.getByText(`${field} fehlt.`)).toBeVisible()
  }
  expect(apiClient.put).not.toHaveBeenCalled()
})

it('löscht erst nach Bestätigung und zeigt die Änderung im Audit-Protokoll', async () => {
  jest.mocked(apiClient.delete).mockResolvedValueOnce({
    success: true,
    data: {
      ...noChecks,
      stillEmployedInMonth: true,
      audit: audit('Abrechnung 01/2027 gelöscht', data.employees[1]),
    },
  })
  const dialog = await open()
  fireEvent.click(dialog.getByRole('button', { name: /Bernd Muster.*Erfasst/ }))
  fireEvent.click(dialog.getByRole('button', { name: 'Löschen' }))
  expect(dialog.getByText('Abrechnung für Bernd Muster löschen?')).toBeVisible()
  expect(apiClient.delete).not.toHaveBeenCalled()
  fireEvent.click(dialog.getByRole('button', { name: 'Endgültig löschen' }))
  expect(
    await dialog.findByRole('button', { name: /Bernd Muster.*Fehlt/ })
  ).toBeVisible()
  expect(apiClient.delete).toHaveBeenCalledWith(`${base}/2/${month}`)
  expect(dialog.getByRole('textbox', { name: /^Gesamtbrutto/ })).toHaveValue('')
  fireEvent.click(dialog.getByText('Audit-Protokoll'))
  expect(dialog.getByText('Abrechnung gelöscht.')).toBeVisible()
  expect(dialog.getByText('Abrechnung 01/2027 gelöscht')).toBeVisible()
  fireEvent.click(dialog.getByRole('button', { name: 'Schließen' }))
  expect(await screen.findByText('Erfasste Monate 2027: 03/2027')).toBeVisible()
})

it('zeigt am Handy eine Person je Schritt und behält Eingaben beim Blättern', async () => {
  window.matchMedia = jest.fn().mockImplementation((query) => ({
    matches: true,
    media: query,
    addListener: jest.fn(),
    removeListener: jest.fn(),
  }))
  const dialog = await open()
  expect(screen.getByRole('dialog')).toHaveClass('MuiDialog-paperFullScreen')
  expect(dialog.getByText('Person 1 von 2')).toBeVisible()
  expect(dialog.getByRole('heading', { name: 'Vera Beispiel' })).toBeVisible()
  expect(
    dialog.queryByRole('heading', { name: 'Bernd Muster' })
  ).not.toBeInTheDocument()
  expect(dialog.getByRole('button', { name: 'Zurück' })).toBeDisabled()
  fireEvent.change(dialog.getByRole('textbox', { name: /^Gesamtbrutto/ }), {
    target: { value: '610,23' },
  })
  fireEvent.click(dialog.getByRole('button', { name: 'Weiter' }))
  expect(dialog.getByText('Person 2 von 2')).toBeVisible()
  expect(dialog.getByRole('heading', { name: 'Bernd Muster' })).toBeVisible()
  expect(
    dialog.queryByRole('heading', { name: 'Vera Beispiel' })
  ).not.toBeInTheDocument()
  expect(dialog.getByRole('textbox', { name: /^Gesamtbrutto/ })).toHaveValue(
    '850,00'
  )
  expect(dialog.getByRole('button', { name: 'Weiter' })).toBeDisabled()
  fireEvent.click(dialog.getByRole('button', { name: 'Zurück' }))
  expect(dialog.getByText('Person 1 von 2')).toBeVisible()
  expect(dialog.getByRole('textbox', { name: /^Gesamtbrutto/ })).toHaveValue(
    '610,23'
  )
})

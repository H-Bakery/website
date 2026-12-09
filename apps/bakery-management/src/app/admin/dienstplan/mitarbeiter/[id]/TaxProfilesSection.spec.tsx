import React from 'react'
import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react'
import TaxProfilesSection from './TaxProfilesSection'
import {
  deleteTaxProfile,
  listTaxProfiles,
  putTaxProfile,
  type EmployeeTaxProfile,
} from '../../../../../lib/dienstplanApi'

jest.mock('../../../../../lib/dienstplanApi', () => ({
  ...jest.requireActual('../../../../../lib/dienstplanApi'),
  deleteTaxProfile: jest.fn(),
  listTaxProfiles: jest.fn(),
  putTaxProfile: jest.fn(),
}))

const employee = { id: 21, entryDate: '2027-01-01', exitDate: null }
const spring: EmployeeTaxProfile = {
  employeeId: employee.id,
  validFrom: '2027-01-01',
  taxClass: 4,
  factor: 0.673,
  childAllowances: null,
  churchTax: false,
  healthInsurance: null,
  kvAdditionalRate: null,
  pvChildless: null,
  pvChildrenUnder25: null,
  rvExemptMinijob: null,
  minijobFlatTax: null,
  monthlyAllowanceCents: null,
  otherMinijobCents: 0,
}
const winter = { ...spring, validFrom: '2027-12-01', otherMinijobCents: 62800 }

function renderSection() {
  const onDone = jest.fn()
  render(
    <TaxProfilesSection
      employee={employee}
      today="2027-11-15"
      disabled={false}
      onDone={onDone}
    />
  )
  return onDone
}

beforeEach(() => {
  jest.mocked(deleteTaxProfile).mockReset()
  jest.mocked(putTaxProfile).mockReset()
  jest.mocked(listTaxProfiles).mockReset()
  jest.mocked(listTaxProfiles).mockResolvedValue([spring, winter])
})

it('zeigt den Verlauf mit dem neuesten Stand zuerst und erklärt die Felder', async () => {
  renderSection()
  await screen.findByText('Noch nicht gültig')
  const rows = screen.getAllByRole('listitem')
  expect(rows[0]).toHaveTextContent('Gültig ab 01.12.2027')
  expect(rows[1]).toHaveTextContent('Gültig ab 01.01.2027')
  expect(rows[1]).toHaveTextContent('Aktuell')
  expect(rows[1]).toHaveTextContent('Kirchensteuerpflicht nein')

  fireEvent.click(
    screen.getByRole('button', { name: 'Stand ab 01.01.2027 bearbeiten' })
  )
  expect(screen.getByRole('textbox', { name: 'Faktor' })).toHaveValue('0,673')
  fireEvent.click(
    screen.getByRole('button', { name: 'Erklärung: Steuerklasse' })
  )
  expect(
    screen.getByText(
      'Die Steuerklasse steht auf dem Gehaltszettel oben rechts, meist als StKl.'
    )
  ).toBeVisible()
})

it('legt einen neuen Stand mit Datumsschnellwahl und offenen Angaben an', async () => {
  const onDone = renderSection()
  await screen.findByText('Aktuell')
  fireEvent.click(
    screen.getByRole('button', { name: 'Steuermerkmale eintragen' })
  )
  const dialog = within(screen.getByRole('dialog'))
  fireEvent.click(dialog.getByRole('button', { name: '1. nächsten Monats' }))
  fireEvent.click(dialog.getByRole('button', { name: 'Speichern' }))
  expect(dialog.getByText(/bereits einen Stand/)).toBeVisible()
  expect(putTaxProfile).not.toHaveBeenCalled()

  fireEvent.click(dialog.getByRole('button', { name: 'heute' }))
  fireEvent.change(
    dialog.getByRole('textbox', {
      name: 'Verdienst aus anderem Minijob (€/Monat)',
    }),
    {
      target: { value: '612,35' },
    }
  )
  fireEvent.click(dialog.getByRole('button', { name: 'Speichern' }))
  await waitFor(() => expect(onDone).toHaveBeenCalledTimes(1))
  expect(putTaxProfile).toHaveBeenCalledWith(
    21,
    '2027-11-15',
    {
      taxClass: null,
      factor: null,
      childAllowances: null,
      churchTax: null,
      healthInsurance: null,
      kvAdditionalRate: null,
      pvChildless: null,
      pvChildrenUnder25: null,
      rvExemptMinijob: null,
      minijobFlatTax: null,
      monthlyAllowanceCents: null,
      otherMinijobCents: 61235,
    },
    { createOnly: true }
  )
})

it('meldet einen inzwischen angelegten Stand und lädt den Verlauf neu', async () => {
  const message =
    'Für dieses Datum gibt es bereits einen Stand. Öffne ihn über „Bearbeiten“.'
  jest
    .mocked(putTaxProfile)
    .mockRejectedValueOnce(
      Object.assign(new Error(message), { code: 'tax_profile_exists' })
    )
  const onDone = renderSection()
  await screen.findByText('Aktuell')
  fireEvent.click(
    screen.getByRole('button', { name: 'Steuermerkmale eintragen' })
  )
  const dialog = within(screen.getByRole('dialog'))
  fireEvent.click(dialog.getByRole('button', { name: 'heute' }))
  const field = dialog.getByRole('textbox', {
    name: 'Verdienst aus anderem Minijob (€/Monat)',
  })
  fireEvent.change(field, { target: { value: '612,35' } })
  jest
    .mocked(listTaxProfiles)
    .mockResolvedValueOnce([
      spring,
      { ...spring, validFrom: '2027-11-15' },
      winter,
    ])
  fireEvent.click(dialog.getByRole('button', { name: 'Speichern' }))

  expect(await dialog.findByRole('alert')).toHaveTextContent(message)
  expect(field).toHaveValue('612,35')
  expect(onDone).not.toHaveBeenCalled()
  fireEvent.click(dialog.getByRole('button', { name: 'Abbrechen' }))
  expect(
    await screen.findByRole('button', {
      name: 'Stand ab 15.11.2027 bearbeiten',
    })
  ).toBeVisible()
})

it('prüft den Faktor beim Bearbeiten und kann einen Stand nach Rückfrage löschen', async () => {
  const onDone = renderSection()
  await screen.findByText('Aktuell')
  fireEvent.click(
    screen.getByRole('button', { name: 'Stand ab 01.01.2027 bearbeiten' })
  )
  let dialog = within(screen.getByRole('dialog'))
  fireEvent.change(dialog.getByRole('textbox', { name: 'Steuerklasse' }), {
    target: { value: '3' },
  })
  fireEvent.click(dialog.getByRole('button', { name: 'Speichern' }))
  expect(dialog.getByText(/Faktor ist nur bei Steuerklasse 4/)).toBeVisible()
  expect(putTaxProfile).not.toHaveBeenCalled()
  fireEvent.change(dialog.getByRole('textbox', { name: 'Faktor' }), {
    target: { value: '' },
  })
  fireEvent.click(dialog.getByRole('button', { name: 'Speichern' }))
  await waitFor(() => expect(onDone).toHaveBeenCalledTimes(1))
  expect(putTaxProfile).toHaveBeenCalledWith(
    21,
    '2027-01-01',
    expect.objectContaining({
      taxClass: 3,
      factor: null,
      churchTax: false,
      otherMinijobCents: 0,
    }),
    { createOnly: false }
  )

  await screen.findByText('Aktuell')
  fireEvent.click(
    screen.getByRole('button', { name: 'Stand ab 01.01.2027 löschen' })
  )
  dialog = within(screen.getByRole('dialog'))
  expect(dialog.getByText('Den Stand ab 01.01.2027 löschen?')).toBeVisible()
  jest.mocked(listTaxProfiles).mockResolvedValueOnce([winter])
  fireEvent.click(dialog.getByRole('button', { name: 'Löschen' }))
  await waitFor(() => expect(onDone).toHaveBeenCalledTimes(2))
  expect(deleteTaxProfile).toHaveBeenCalledWith(21, '2027-01-01')
  await screen.findByText('Noch nicht gültig')
  expect(screen.queryByText('Gültig ab 01.01.2027')).not.toBeInTheDocument()
})

import React from 'react'
import { fireEvent, render, screen, within } from '@testing-library/react'
import TrainingsSection from './TrainingsSection'
import {
  createTraining,
  deleteTraining,
  fetchTrainingProfile,
  type Training,
  type TrainingProfile,
} from '../../../../../lib/trainingsApi'

jest.mock('../../../../../lib/trainingsApi', () => ({
  ...jest.requireActual('../../../../../lib/trainingsApi'),
  createTraining: jest.fn(),
  deleteTraining: jest.fn(),
  fetchTrainingProfile: jest.fn(),
}))

const today = '2026-11-15'
const employee = { id: 8, area: 'verkauf', entryDate: '2025-01-10' } as const
const training: Training = {
  id: 23,
  employeeId: employee.id,
  kind: 'sonstige',
  title: 'Probeunterweisung',
  date: today,
  createdAt: `${today}T10:00:00.000Z`,
}
const status: TrainingProfile = {
  today,
  required: true,
  obligations: [
    {
      kind: 'ifsg_belehrung',
      last: '2025-01-10',
      due: '2027-01-10',
      state: 'bald',
    },
    { kind: 'hygieneschulung', last: null, due: null, state: 'offen' },
  ],
  warnings: [
    {
      code: 'ifsg_certificate_too_old',
      message: 'Bescheinigung bei Arbeitsbeginn älter als 3 Monate',
    },
  ],
  alert: 'bald',
  trainings: [],
}

beforeEach(() => {
  jest.mocked(fetchTrainingProfile).mockReset().mockResolvedValue(status)
  jest.mocked(createTraining).mockReset().mockResolvedValue(undefined)
  jest.mocked(deleteTraining).mockReset().mockResolvedValue(undefined)
})

it('zeigt Pflichten, Fälligkeit, Zustände und den Hinweis zur Erstbelehrung', async () => {
  render(<TrainingsSection employee={employee} disabled={false} />)
  expect(screen.getByRole('heading', { name: 'Schulungen' })).toBeVisible()
  expect(await screen.findByText(/Fällig am 10\.01\.2027/)).toBeVisible()
  expect(screen.getByText('Fällig', { exact: true })).toBeVisible()
  expect(screen.getByText('Offen', { exact: true })).toBeVisible()
  expect(screen.getByRole('alert')).toHaveTextContent(
    status.warnings[0].message
  )
})

it('fragt den Titel nur bei Sonstige ab und lädt nach dem Eintragen und Löschen neu', async () => {
  const load = jest.mocked(fetchTrainingProfile)
  load
    .mockResolvedValueOnce(status)
    .mockResolvedValueOnce({ ...status, trainings: [training] })
  render(<TrainingsSection employee={employee} disabled={false} />)
  await screen.findByText('Keine Schulungen eingetragen.')
  fireEvent.click(screen.getByRole('button', { name: 'Schulung eintragen' }))
  const form = within(
    screen.getByRole('dialog', { name: 'Schulung eintragen' })
  )
  expect(form.getByLabelText(/^Datum/)).toHaveValue(today)
  expect(form.queryByLabelText(/^Titel/)).not.toBeInTheDocument()
  fireEvent.mouseDown(form.getByRole('combobox', { name: 'Art' }))
  fireEvent.click(screen.getByRole('option', { name: 'Sonstige' }))
  expect(form.getByRole('button', { name: 'Speichern' })).toBeDisabled()
  fireEvent.change(form.getByLabelText(/^Titel/), {
    target: { value: training.title },
  })
  fireEvent.click(form.getByRole('button', { name: 'Speichern' }))

  const remove = await screen.findByRole('button', {
    name: 'Sonstige · Probeunterweisung am 15.11.2026 löschen',
  })
  expect(createTraining).toHaveBeenCalledWith(employee.id, {
    kind: 'sonstige',
    date: today,
    title: training.title,
  })
  fireEvent.click(remove)
  expect(deleteTraining).not.toHaveBeenCalled()
  const confirmation = within(
    screen.getByRole('dialog', { name: 'Schulung löschen?' })
  )
  fireEvent.click(confirmation.getByRole('button', { name: 'Löschen' }))
  expect(await screen.findByText('Schulung gelöscht.')).toBeVisible()
  expect(await screen.findByText('Keine Schulungen eingetragen.')).toBeVisible()
  expect(deleteTraining).toHaveBeenCalledWith(employee.id, training.id)
})

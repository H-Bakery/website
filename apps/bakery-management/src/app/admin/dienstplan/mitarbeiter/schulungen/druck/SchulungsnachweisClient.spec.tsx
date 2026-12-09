import React from 'react'
import { render, screen, within } from '@testing-library/react'
import { fetchTrainingOverview } from '../../../../../../lib/trainingsApi'
import SchulungsnachweisClient from './SchulungsnachweisClient'

jest.mock('../../../../../../lib/trainingsApi', () => ({
  ...jest.requireActual('../../../../../../lib/trainingsApi'),
  fetchTrainingOverview: jest.fn(),
}))

it('zeigt im Nachweis alle aktiven Personen samt Pflichtstatus und erfassten Schulungen', async () => {
  const today = '2026-11-15'
  jest.mocked(fetchTrainingOverview).mockResolvedValue({
    today,
    employees: [
      {
        id: 8,
        displayName: 'Vera Beispiel',
        area: 'verkauf',
        warnings: [],
        alert: 'bald',
        required: true,
        obligations: [
          {
            kind: 'ifsg_belehrung',
            last: '2025-01-10',
            due: '2027-01-10',
            state: 'bald',
          },
        ],
        trainings: [
          {
            id: 23,
            employeeId: 8,
            kind: 'ifsg_erstbelehrung',
            title: null,
            date: '2025-01-10',
            createdAt: today,
          },
        ],
      },
      {
        id: 9,
        displayName: 'Max Muster',
        area: 'backstube',
        warnings: [],
        alert: 'offen',
        required: true,
        obligations: [
          { kind: 'hygieneschulung', last: null, due: null, state: 'offen' },
        ],
        trainings: [],
      },
      {
        id: 10,
        displayName: 'Toni Test',
        area: 'buero',
        warnings: [],
        alert: null,
        required: false,
        obligations: [],
        trainings: [],
      },
    ],
  })
  render(<SchulungsnachweisClient />)
  const sheet = within(await screen.findByTestId('schulungsnachweis'))
  expect(
    screen.getByRole('heading', { name: 'Schulungsnachweis' })
  ).toBeVisible()
  expect(sheet.getByText('Stand 15.11.2026')).toBeVisible()
  expect(
    sheet
      .getAllByRole('heading', { level: 2 })
      .map(({ textContent }) => textContent)
  ).toEqual([
    'Vera Beispiel · Verkauf',
    'Max Muster · Backstube',
    'Toni Test · Büro',
  ])
  expect(sheet.getByText('10.01.2027')).toBeVisible()
  expect(sheet.getByText('Fällig', { exact: true })).toBeVisible()
  expect(sheet.getByText('Offen', { exact: true })).toBeVisible()
  expect(sheet.getByText('10.01.2025 · IfSG-Erstbelehrung')).toBeVisible()
  // Nur im Büro (keine Pflicht) steht der Hinweis, und es gibt keine Pflichttabelle.
  expect(
    sheet.getAllByText(
      'Für diesen Bereich sind keine Pflichtschulungen hinterlegt.'
    )
  ).toHaveLength(1)
  expect(
    sheet.queryByRole('table', { name: 'Pflichtschulungen für Toni Test' })
  ).not.toBeInTheDocument()
})

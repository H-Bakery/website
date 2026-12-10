import React from 'react'
import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react'
import { apiClient } from '@bakery/shared/data-access'
import { AbgleichSection } from './AbgleichSection'
import type { Aggregate, MonthData, Payment, YearData } from './abgleichApi'

const base = '/api/dienstplan/lohn/abgleich'
const windowBefore = window.matchMedia
const month = '2026-01'
const payment: Payment = {
  id: '0710000000000001',
  bookedOn: '2026-01-27',
  amountCents: 48001,
  counterparty: 'Beispel Vera',
  month,
  automaticMonth: month,
  purposeMonth: '2026-02',
  employeeId: null,
  suggestedEmployeeId: 1,
  manual: false,
  canLinkPayee: true,
}
const contribution: Aggregate = {
  period: month,
  dueOn: '2026-01-28',
  from: '2026-01-23',
  to: '2026-02-02',
  planCents: 19203,
  statementCents: null,
  actualCents: 19067,
  refundsCents: 1251,
  bankDifference: null,
  cleared: null,
  hints: ['open-statement-total'],
}
const months: MonthData = {
  month,
  bankStatus: 'ok',
  wageWindow: { from: '2026-01-06', to: '2026-02-05' },
  employees: [{ id: 1, displayName: 'Vera Beispiel' }],
  rows: [
    {
      employeeId: 1,
      displayName: 'Vera Beispiel',
      planCents: 48000,
      statementCents: 48960,
      transferredCents: null,
      cashCents: null,
      cash: null,
      cleared: null,
      payments: [],
      hints: ['no-payment'],
      bankDifference: null,
      planDifference: { cents: 960, flagged: true },
    },
  ],
  unassigned: [payment],
  frequency: 'vierteljaehrlich',
  sv: { ...contribution, compensatedWith: [] },
  tax: {
    ...contribution,
    dueOn: '2026-04-10',
    end: '2026-03',
    actualCents: null,
    refundsCents: null,
  },
}
const year: YearData = {
  year: 2026,
  payouts: {
    plan: { cents: 48000, monthsWithAmounts: 1, complete: false },
    statement: { cents: 48960, monthsWithAmounts: 1, complete: false },
    actual: { cents: null, monthsWithAmounts: 0, complete: false },
  },
  bg: { planCents: null, actualCents: 19840, bankMonths: 2 },
}

afterEach(() => {
  jest.restoreAllMocks()
  window.matchMedia = windowBefore
})

function mockApi(data = months) {
  jest.spyOn(apiClient, 'get').mockImplementation(async (_path, params) => ({
    success: true,
    data: ('jahr' in (params ?? {}) ? year : data) as never,
  }))
  return jest.spyOn(apiClient, 'put').mockResolvedValue({ success: true })
}

it('zeigt Plan, Abrechnung, fehlende Auszahlung, offene Zuordnung, SV, Steuer und Jahresbalken', async () => {
  mockApi()
  render(<AbgleichSection month={month} />)
  const table = within(await screen.findByRole('table', { name: 'Abgleich' }))
  expect(table.getByRole('rowheader', { name: 'Vera Beispiel' })).toBeVisible()
  expect(table.getByText('Auszahlung fehlt')).toBeVisible()
  expect(table.getByText(/Plan → Abrechnung/)).toBeVisible()
  expect(table.queryByText(/Abrechnung → Ist/)).not.toBeInTheDocument()
  expect(screen.getByText('Nicht zugeordnete Lohnbuchungen')).toBeVisible()
  expect(screen.getByText('U1/U2-Erstattungen')).toBeVisible()
  expect(screen.getByText('Lohnsteuer · Januar 2026 – März 2026')).toBeVisible()
  fireEvent.click(screen.getByRole('button', { name: 'Jahresübersicht 2026' }))
  expect(
    await screen.findByRole('list', { name: 'Auszahlungen im Jahr' })
  ).toBeVisible()
  expect(screen.getByText('Berufsgenossenschaft · 2026')).toBeVisible()
  expect(screen.getByText('Ist zugeordnet · offen')).toBeVisible()
  expect(apiClient.get).toHaveBeenLastCalledWith(base, { jahr: '2026' })
})

it('bestätigt eine vorgeschlagene Person und speichert eine Korrektur für einen früheren Monat', async () => {
  const put = mockApi()
  render(<AbgleichSection month={month} />)
  fireEvent.click(
    await screen.findByRole('button', { name: 'Person zuordnen' })
  )
  const dialog = within(screen.getByRole('dialog', { name: 'Person zuordnen' }))
  expect(
    dialog.getByText('Vorschlag nach Namen. Bitte prüfe die Zuordnung.')
  ).toBeVisible()
  expect(dialog.getByRole('combobox', { name: 'Person' })).toHaveTextContent(
    'Vera Beispiel'
  )
  fireEvent.change(dialog.getByLabelText(/^Lohnmonat/), {
    target: { value: '2025-12' },
  })
  fireEvent.click(dialog.getByRole('button', { name: 'Speichern' }))
  await waitFor(() =>
    expect(put).toHaveBeenCalledWith(
      `${base}/payment-assignments/${payment.id}`,
      { employeeId: 1, month: '2025-12' }
    )
  )
})

it('speichert Barauszahlung und Klärvermerk über getrennte Routen', async () => {
  const put = mockApi()
  render(<AbgleichSection month={month} />)
  fireEvent.click(
    await screen.findByRole('button', { name: 'Bar oder anders ausgezahlt' })
  )
  const cash = within(
    screen.getByRole('dialog', { name: 'Bar oder anders ausgezahlt' })
  )
  fireEvent.change(cash.getByLabelText(/^Betrag in Euro/), {
    target: { value: '1234,20' },
  })
  fireEvent.change(cash.getByLabelText(/^Ausgezahlt am/), {
    target: { value: '2026-01-27' },
  })
  fireEvent.change(cash.getByLabelText('Vermerk (optional)'), {
    target: { value: 'Anderes Testkonto' },
  })
  fireEvent.click(cash.getByRole('button', { name: 'Speichern' }))
  await waitFor(() =>
    expect(put).toHaveBeenCalledWith(`${base}/bar/1/${month}`, {
      amountCents: 123420,
      paidOn: '2026-01-27',
      note: 'Anderes Testkonto',
    })
  )
  await waitFor(() =>
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  )
  fireEvent.click(
    await screen.findByRole('button', { name: 'Als geklärt markieren' })
  )
  const clearing = within(
    screen.getByRole('dialog', { name: 'Als geklärt markieren' })
  )
  fireEvent.change(clearing.getByLabelText('Vermerk (optional)'), {
    target: { value: 'Mit Steuerberater geprüft' },
  })
  fireEvent.click(clearing.getByRole('button', { name: 'Speichern' }))
  await waitFor(() =>
    expect(put).toHaveBeenCalledWith(`${base}/geklaert/person/${month}/1`, {
      note: 'Mit Steuerberater geprüft',
    })
  )
})

it('zeigt bei schmalem Bildschirm Karten mit Beschriftungen und Bankdatenstatus', async () => {
  window.matchMedia = jest.fn().mockImplementation((query) => ({
    matches: true,
    media: query,
    addEventListener: jest.fn(),
    removeEventListener: jest.fn(),
    addListener: jest.fn(),
    removeListener: jest.fn(),
  }))
  mockApi({ ...months, bankStatus: 'no-bank-data' })
  render(<AbgleichSection month={month} />)
  const card = within(await screen.findByRole('article'))
  expect(card.getByRole('heading', { name: 'Vera Beispiel' })).toBeVisible()
  expect(card.getByText('Überwiesen')).toBeVisible()
  expect(screen.queryByRole('table')).not.toBeInTheDocument()
  expect(screen.getByText('Keine Bankdaten')).toBeVisible()
})

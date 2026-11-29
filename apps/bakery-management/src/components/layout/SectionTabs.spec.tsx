import React from 'react'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { FINANCE_TABS } from '../../app/admin/navigationTabs'
import { fakeSession, WithSession } from '../../lib/testing/fakeSession'
import { SectionTabs, type SectionTab } from './SectionTabs'

let mockPathname = '/admin/finance'
jest.mock('next/navigation', () => ({ usePathname: () => mockPathname }))

const originalPilotMode = process.env.NEXT_PUBLIC_PILOT_MODE

beforeEach(() => {
  mockPathname = '/admin/finance'
  process.env.NEXT_PUBLIC_PILOT_MODE = '1'
})

afterEach(() => {
  if (originalPilotMode === undefined) delete process.env.NEXT_PUBLIC_PILOT_MODE
  else process.env.NEXT_PUBLIC_PILOT_MODE = originalPilotMode
})

function renderTabs(
  session = fakeSession({ role: 'inhaber' }),
  tabs: readonly SectionTab[] = FINANCE_TABS
) {
  return render(
    <WithSession value={session}>
      <SectionTabs ariaLabel="Testreiter" tabs={tabs} />
    </WithSession>
  )
}

it.each([
  ['/admin/finance', 'Übersicht', '/admin/finance'],
  ['/admin/finance/belege/7', 'Belege', '/admin/finance/belege'],
  ['/admin/finance/monat/2026-01', 'Monat', '/admin/finance/monat'],
])('markiert auf %s nur den passenden Reiter', (path, label, href) => {
  mockPathname = path
  renderTabs()
  expect(
    screen.getByRole('tab', { name: label, selected: true })
  ).toHaveAttribute('href', href)
  expect(screen.getByRole('tab', { selected: true })).toHaveAttribute(
    'aria-current',
    'page'
  )
  expect(document.querySelectorAll('[aria-current="page"]')).toHaveLength(1)
})

it('lässt die Auswahl auf einem unpassenden Pfad leer', () => {
  mockPathname = '/admin/finance/belege-archiv'
  renderTabs()
  expect(screen.queryByRole('tab', { selected: true })).not.toBeInTheDocument()
})

it('ordnet einen weiteren Pfad dem genauesten passenden Reiter zu', () => {
  mockPathname = '/admin/reports/2026-01-01'
  renderTabs(fakeSession({ role: 'inhaber' }), [
    { label: 'Start', href: '/admin' },
    { label: 'Kasse', href: '/admin/analytics', match: ['/admin/reports'] },
  ])
  expect(screen.getByRole('tab', { selected: true })).toHaveTextContent('Kasse')
})

it('fokussiert den aktiven Link mit Tab und wechselt den Fokus mit Pfeiltasten', async () => {
  const user = userEvent.setup()
  renderTabs()

  await user.tab()
  expect(screen.getByRole('tab', { name: 'Übersicht' })).toHaveFocus()
  await user.keyboard('{ArrowRight}')
  const bookings = screen.getByRole('tab', { name: 'Buchungen' })
  expect(bookings).toHaveFocus()
  expect(bookings).toHaveAttribute('href', '/admin/finance/buchungen')
  expect(bookings).not.toHaveAttribute('aria-current')
})

it.each([
  ['inhaber', 'station'],
  ['verkauf', 'personal'],
  ['backstube', 'station'],
  ['backstubenleiter', 'station'],
  ['fahrer', 'personal'],
] as const)('zeigt für %s (%s) keine Finanzen-Reiter', (role, sessionKind) => {
  renderTabs(fakeSession({ role, sessionKind }))
  expect(screen.queryByRole('navigation')).not.toBeInTheDocument()
})

it('blendet Reiter ohne Sitzung aus', () => {
  render(<SectionTabs ariaLabel="Testreiter" tabs={FINANCE_TABS} />)
  expect(screen.queryByRole('navigation')).not.toBeInTheDocument()
})

it('filtert nach Rolle, Sitzung und Pilotbetrieb', () => {
  renderTabs(fakeSession({ role: 'inhaber', sessionKind: 'station' }), [
    { label: 'Kasse (Demo)', href: '/admin/cash' },
    { label: 'Finanzen', href: '/admin/finance' },
    { label: 'Berichte', href: '/admin/reports' },
    { label: 'Einstellungen', href: '/admin/settings' },
  ])
  expect(screen.getAllByRole('tab').map((tab) => tab.textContent)).toEqual([
    'Berichte',
    'Einstellungen',
  ])
})

it('blendet die Reiterleiste bei nur einem erlaubten Ziel aus', () => {
  renderTabs(fakeSession({ role: 'verkauf' }), [
    { label: 'Finanzen', href: '/admin/finance' },
    { label: 'Einstellungen', href: '/admin/settings' },
  ])
  expect(screen.queryByRole('navigation')).not.toBeInTheDocument()
})

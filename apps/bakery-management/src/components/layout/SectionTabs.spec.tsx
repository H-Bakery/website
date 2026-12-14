import React from 'react'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import {
  ABGLEICH_TABS,
  DIENSTPLAN_TABS,
  FINANCE_TABS,
  KASSE_TABS,
  PREORDER_TABS,
} from '../../app/admin/navigationTabs'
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
  const nav = screen.getByRole('navigation', { name: 'Testreiter' })
  const list = within(nav).getByRole('list')
  const links = within(list).getAllByRole('link')
  const current = within(list).getByRole('link', { current: 'page' })
  expect(current).toHaveTextContent(label)
  expect(current).toHaveAttribute('href', href)
  for (const link of links.filter((link) => link !== current)) {
    expect(link).not.toHaveAttribute('aria-current')
  }
})

it('lässt die Auswahl auf einem unpassenden Pfad leer', () => {
  mockPathname = '/admin/finance/belege-archiv'
  renderTabs()
  expect(
    screen.queryByRole('link', { current: 'page' })
  ).not.toBeInTheDocument()
})

it('ordnet einen weiteren Pfad dem genauesten passenden Reiter zu', () => {
  mockPathname = '/admin/reports/2026-01-01'
  renderTabs(fakeSession({ role: 'inhaber' }), [
    { label: 'Start', href: '/admin' },
    { label: 'Kasse', href: '/admin/analytics', match: ['/admin/reports'] },
  ])
  expect(screen.getByRole('link', { current: 'page' })).toHaveTextContent(
    'Kasse'
  )
})

it('erreicht alle Links der Reihe nach mit der Tabulatortaste', async () => {
  mockPathname = '/admin/finance/tagesziel'
  const user = userEvent.setup()
  renderTabs()

  for (const { label } of FINANCE_TABS) {
    await user.tab()
    expect(screen.getByRole('link', { name: label })).toHaveFocus()
  }
  expect(
    screen.getByRole('link', { name: 'Tagesziel', current: 'page' })
  ).toHaveFocus()
})

it('blendet die Reiterleiste im Druck aus', () => {
  renderTabs()
  const nav = screen.getByRole('navigation', { name: 'Testreiter' })
  const printRules = Array.from(document.styleSheets)
    .flatMap((sheet) => Array.from(sheet.cssRules))
    .filter((rule): rule is CSSMediaRule => rule.type === CSSRule.MEDIA_RULE)
    .filter((rule) => rule.media.mediaText === 'print')
    .flatMap((rule) => Array.from(rule.cssRules))

  expect(
    printRules.some(
      (rule) =>
        rule.type === CSSRule.STYLE_RULE &&
        nav.matches((rule as CSSStyleRule).selectorText) &&
        (rule as CSSStyleRule).style.display === 'none'
    )
  ).toBe(true)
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

describe.each([
  {
    name: 'Kasse',
    tabs: KASSE_TABS,
    labels: ['Tage', 'Übersicht', 'Umsatz', 'Produkte'],
  },
  {
    name: 'Rest & Abgleich',
    tabs: ABGLEICH_TABS,
    labels: ['Abgleich', 'Rest-Auswertung'],
  },
])('$name', ({ tabs, labels }) => {
  it.each(['personal', 'station'] as const)(
    'zeigt dem Inhaber (%s) alle Reiter in der vorgesehenen Reihenfolge',
    (sessionKind) => {
      mockPathname = tabs[0].href
      renderTabs(fakeSession({ role: 'inhaber', sessionKind }), tabs)
      expect(screen.getAllByRole('link').map((tab) => tab.textContent)).toEqual(
        labels
      )
    }
  )

  it.each([
    ['verkauf', 'station'],
    ['backstube', 'station'],
    ['backstubenleiter', 'station'],
    ['fahrer', 'personal'],
  ] as const)('blendet die Reiter für %s (%s) aus', (role, sessionKind) => {
    mockPathname = tabs[0].href
    renderTabs(fakeSession({ role, sessionKind }), tabs)
    expect(screen.queryByRole('navigation')).not.toBeInTheDocument()
  })
})

it('filtert nach Rolle, Sitzung und Pilotbetrieb', () => {
  renderTabs(fakeSession({ role: 'inhaber', sessionKind: 'station' }), [
    { label: 'Kasse (Demo)', href: '/admin/cash' },
    { label: 'Finanzen', href: '/admin/finance' },
    { label: 'Berichte', href: '/admin/reports' },
    { label: 'Einstellungen', href: '/admin/settings' },
  ])
  expect(screen.getAllByRole('link').map((link) => link.textContent)).toEqual([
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

it.each([
  ['inhaber', 'personal', true],
  ['inhaber', 'station', true],
  ['verkauf', 'station', true],
  ['fahrer', 'personal', true],
  ['backstube', 'station', false],
  ['backstubenleiter', 'station', false],
] as const)(
  'zeigt die Vorbestellungen-Reiter für %s (%s) gemäß Rollenfreigabe',
  (role, sessionKind, visible) => {
    mockPathname = '/admin/delivery/preorders'
    renderTabs(fakeSession({ role, sessionKind }), PREORDER_TABS)
    const nav = screen.queryByRole('navigation')
    if (!visible) {
      expect(nav).not.toBeInTheDocument()
      return
    }
    expect(screen.getAllByRole('link').map((tab) => tab.textContent)).toEqual([
      'Liste',
      'Tagesübersicht',
      // der Eingang ist Sache von Verkauf und Inhaber, nicht des Fahrers
      ...(role === 'fahrer' ? [] : ['WhatsApp-Eingang']),
      'Sammelstelle Mörsbach',
    ])
    expect(screen.getByRole('link', { current: 'page' })).toHaveTextContent(
      'Sammelstelle Mörsbach'
    )
  }
)

it.each([
  ['/admin/preorders', 'Liste'],
  ['/admin/preorders/17', 'Liste'],
  ['/admin/preorders/neu', 'Liste'],
  ['/admin/preorders/tag', 'Tagesübersicht'],
  ['/admin/preorders/eingang', 'WhatsApp-Eingang'],
  ['/admin/delivery/preorders/backliste', 'Sammelstelle Mörsbach'],
  ['/admin/delivery/preorders/lieferstelle', 'Sammelstelle Mörsbach'],
  ['/admin/delivery/preorders/new', 'Sammelstelle Mörsbach'],
  ['/admin/delivery/preorders/17', 'Sammelstelle Mörsbach'],
])('markiert auf %s den Reiter %s', (path, label) => {
  mockPathname = path
  renderTabs(fakeSession({ role: 'inhaber' }), PREORDER_TABS)
  expect(screen.getByRole('link', { current: 'page' })).toHaveTextContent(label)
})

it.each([
  ['/admin/dienstplan', 'Plan'],
  ['/admin/dienstplan/stunden', 'Stunden & Lohn'],
  ['/admin/dienstplan/mitarbeiter', 'Mitarbeiter'],
  ['/admin/dienstplan/mitarbeiter/3', 'Mitarbeiter'],
])('markiert auf %s den Dienstplan-Reiter %s', (path, label) => {
  mockPathname = path
  renderTabs(fakeSession({ role: 'inhaber' }), DIENSTPLAN_TABS)
  expect(screen.getAllByRole('link').map((link) => link.textContent)).toEqual([
    'Plan',
    'Stunden & Lohn',
    'Mitarbeiter',
  ])
  expect(screen.getByRole('link', { current: 'page' })).toHaveTextContent(label)
})

it('markiert Plan nur auf der genauen Adresse', () => {
  mockPathname = '/admin/dienstplan/unbekannt'
  renderTabs(fakeSession({ role: 'inhaber' }), DIENSTPLAN_TABS)
  expect(
    screen.queryByRole('link', { current: 'page' })
  ).not.toBeInTheDocument()
})

it('blendet die Dienstplan-Reiter an der PIN-Station aus', () => {
  mockPathname = '/admin/dienstplan/stunden'
  renderTabs(
    fakeSession({ role: 'inhaber', sessionKind: 'station' }),
    DIENSTPLAN_TABS
  )
  expect(screen.queryByRole('navigation')).not.toBeInTheDocument()
})

import { screen, fireEvent, act } from '@testing-library/react'
import { renderWithTheme } from '@bakery/shared/test-utils'
import type { OpenStatus } from '../../../utils/openingHours'
import EnhancedHero from './EnhancedHero'

jest.mock('next/image', () => 'img')

// Each badge test picks a status (synthetic times). Without one the real
// getOpenStatus runs against the fake clock set in the test - never against
// the real date.
let mockStatus: OpenStatus | null = null

jest.mock('../../../utils/openingHours', () => {
  const actual = jest.requireActual('../../../utils/openingHours')
  return {
    ...actual,
    getOpenStatus: (now?: Date) => mockStatus ?? actual.getOpenStatus(now),
  }
})

const NEXT = { day: 'Donnerstag', time: '6:00' }

describe('EnhancedHero Component', () => {
  beforeEach(() => {
    mockStatus = {
      kind: 'open',
      todayHours: '6:00 - 13:30 Uhr',
      opens: '6:00',
      next: NEXT,
    }
  })

  afterEach(() => {
    jest.useRealTimers()
  })

  it('renders bakery name as headline', () => {
    renderWithTheme(<EnhancedHero />)

    expect(
      screen.getByRole('heading', { name: 'Bäckerei Heusser' })
    ).toBeInTheDocument()
  })

  it('renders tagline', () => {
    renderWithTheme(<EnhancedHero />)

    expect(
      screen.getByText(/Täglich frisch aus der Backstube/)
    ).toBeInTheDocument()
  })

  it('displays opening status badge after hydration', () => {
    renderWithTheme(<EnhancedHero />)

    expect(
      screen.getByText('Jetzt geöffnet — 6:00 - 13:30 Uhr')
    ).toBeInTheDocument()
  })

  it('shows the opening time when the bakery opens later today', () => {
    mockStatus = {
      kind: 'opens-later',
      todayHours: '6:00 - 13:30 Uhr',
      opens: '6:00',
      next: { day: 'Heute', time: '6:00' },
    }

    renderWithTheme(<EnhancedHero />)

    expect(screen.getByText('Öffnet um 6:00 Uhr')).toBeInTheDocument()
  })

  it('after closing time on an open day it says "Jetzt geschlossen" and names the next opening', () => {
    mockStatus = {
      kind: 'closed-for-today',
      todayHours: '6:00 - 13:30 Uhr',
      opens: '6:00',
      next: NEXT,
    }

    renderWithTheme(<EnhancedHero />)

    expect(
      screen.getByText('Jetzt geschlossen — öffnet Donnerstag 6:00 Uhr')
    ).toBeInTheDocument()
    expect(screen.queryByText(/Heute geschlossen/)).not.toBeInTheDocument()
  })

  it('on the Ruhetag it says so and names the next opening', () => {
    mockStatus = { kind: 'ruhetag', next: { day: 'Dienstag', time: '6:00' } }

    renderWithTheme(<EnhancedHero />)

    expect(
      screen.getByText('Heute Ruhetag — öffnet Dienstag 6:00 Uhr')
    ).toBeInTheDocument()
  })

  it('falls back to the plain closed label when no next opening is known', () => {
    mockStatus = {
      kind: 'closed-for-today',
      todayHours: '6:00 - 13:30 Uhr',
      opens: '6:00',
      next: null,
    }

    renderWithTheme(<EnhancedHero />)

    expect(screen.getByText('Jetzt geschlossen')).toBeInTheDocument()
  })

  it('on a holiday it names the holiday and claims neither open nor closed', () => {
    mockStatus = { kind: 'feiertag', name: 'Testfeiertag', next: NEXT }

    renderWithTheme(<EnhancedHero />)

    expect(
      screen.getByText(
        'Heute Feiertag (Testfeiertag) — Öffnungszeiten bitte telefonisch erfragen'
      )
    ).toBeInTheDocument()
    expect(screen.queryByText(/geöffnet|geschlossen/i)).not.toBeInTheDocument()
  })

  it('on 2026-12-25 at 09:00 German time (real status) it does not say "Jetzt geöffnet"', () => {
    mockStatus = null
    jest.useFakeTimers().setSystemTime(new Date('2026-12-25T08:00:00Z'))

    renderWithTheme(<EnhancedHero />)

    expect(
      screen.getByText(
        'Heute Feiertag (1. Weihnachtstag) — Öffnungszeiten bitte telefonisch erfragen'
      )
    ).toBeInTheDocument()
    expect(screen.queryByText(/Jetzt geöffnet/)).not.toBeInTheDocument()
  })

  it('on a normal Tuesday at 09:00 German time (real status) it is open', () => {
    mockStatus = null
    jest.useFakeTimers().setSystemTime(new Date('2026-11-17T08:00:00Z'))

    renderWithTheme(<EnhancedHero />)

    expect(screen.getByText(/^Jetzt geöffnet — /)).toBeInTheDocument()
  })

  it('verlinkt Sortiment, vegane Auswahl und Öffnungszeiten', () => {
    renderWithTheme(<EnhancedHero />)
    expect(
      screen.getByRole('link', { name: 'Sortiment entdecken' })
    ).toHaveAttribute('href', '/products')
    expect(screen.getByRole('link', { name: 'Vegan' })).toHaveAttribute(
      'href',
      '#vegan'
    )
    expect(
      screen.getByRole('link', { name: /Jetzt geöffnet/ })
    ).toHaveAttribute('href', '#location-hours')
  })

  it('aktualisiert den Öffnungsstatus bei längerem Besuch', () => {
    jest.useFakeTimers()
    renderWithTheme(<EnhancedHero />)
    mockStatus = { kind: 'ruhetag', next: NEXT }
    act(() => {
      jest.advanceTimersByTime(60000)
    })
    expect(screen.getByText(/Heute Ruhetag/)).toBeInTheDocument()
  })

  it('blättert nur auf Wunsch, in beide Richtungen auch über das Ende hinaus', () => {
    jest.useFakeTimers()
    renderWithTheme(<EnhancedHero />)
    act(() => {
      jest.advanceTimersByTime(30000)
    })
    expect(screen.getByRole('img')).toHaveAccessibleName(/Brotlaib/)
    fireEvent.click(screen.getByRole('button', { name: 'Vorheriges Bild' }))
    expect(screen.getByRole('img')).toHaveAccessibleName(/Laugenbrezeln/)
    fireEvent.click(screen.getByRole('button', { name: 'Nächstes Bild' }))
    expect(screen.getByRole('img')).toHaveAccessibleName(/Brotlaib/)
  })
})

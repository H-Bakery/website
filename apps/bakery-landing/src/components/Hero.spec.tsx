import { render, screen } from '@testing-library/react'
import { ThemeProvider, createTheme } from '@mui/material/styles'
import Hero from './Hero'

// Create a theme for testing
const theme = createTheme()

// Simple wrapper to provide theme context
function renderWithTheme(component: React.ReactElement) {
  return render(<ThemeProvider theme={theme}>{component}</ThemeProvider>)
}

describe('Hero Component', () => {
  const defaultProps = {
    title: 'Willkommen bei Bäckerei Heusser',
  }

  it('zeigt die ergänzende Information unter dem Seitentitel', () => {
    renderWithTheme(
      <Hero {...defaultProps} current="Start">
        Unser Laden
      </Hero>
    )

    expect(screen.getByText('Unser Laden')).toBeInTheDocument()
  })

  it('renders title as h1 element (page heading)', () => {
    renderWithTheme(<Hero {...defaultProps} current="Start" />)

    const title = screen.getByRole('heading', { level: 1 })
    expect(title).toHaveTextContent('Willkommen bei Bäckerei Heusser')
  })

  it('verlinkt vom Seitenpfad zur Startseite und kennzeichnet die aktuelle Seite', () => {
    renderWithTheme(
      <Hero {...defaultProps} current="Sortiment" image="brezeln" />
    )
    const nav = screen.getByRole('navigation', { name: 'Seitenpfad' })
    expect(nav.querySelector('[aria-current="page"]')).toHaveTextContent(
      'Sortiment'
    )
    expect(screen.getByRole('link', { name: 'Startseite' })).toHaveAttribute(
      'href',
      '/'
    )
  })
})

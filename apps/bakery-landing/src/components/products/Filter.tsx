import React from 'react'
import { Box, ButtonBase } from '@mui/material'
import Brot from '../icons/products/Brot'
import Broetchen from '../icons/products/Broetchen'
import Teilchen from '../icons/products/Teilchen'
import Kuchen from '../icons/products/Kuchen'
import Torten from '../icons/products/Torten'
import GridViewIcon from '@mui/icons-material/GridView'
import LunchDiningIcon from '@mui/icons-material/LunchDining'

/** Die Kachel, die keine Kategorie auswählt. */
export const ALL_CATEGORIES = 'Alle'

/** Kategorie-Kacheln; `label` ist die Kategorie, wie sie am Produkt steht. */
export const FILTERS = [
  { label: ALL_CATEGORIES, icon: <GridViewIcon /> },
  { label: 'Brot', icon: <Brot /> },
  { label: 'Baguette', icon: <Broetchen /> },
  {
    label: 'Brötchen',
    icon: (
      <svg viewBox="0 0 24 24" fill="currentColor">
        <path
          fillRule="evenodd"
          d="M1 14a11 10 0 0 1 22 0c0 3-2 5-5 5H6c-3 0-5-2-5-5Zm5-5q3 1 5 3l-3 4 4-3 4 3-3-4q2-2 5-3-3 0-6 2-3-2-6-2Z"
        />
      </svg>
    ),
  },
  { label: 'Teilchen', icon: <Teilchen /> },
  { label: 'Snacks', icon: <LunchDiningIcon /> },
  { label: 'Kuchen', icon: <Kuchen /> },
  { label: 'Torten', icon: <Torten /> },
]

interface Props {
  /** Die gewählte Kategorie (`ALL_CATEGORIES` = alle). */
  value: string
  onChange: (category: string) => void
}

/**
 * Kategorie-Auswahl des Sortiments: echte Umschalt-Buttons (`aria-pressed`)
 * in einer Gruppe „Kategorie“ - per Tab erreichbar, mit Enter/Leertaste
 * auslösbar. Den Zustand hält die Produktliste, die damit Kategorie und
 * Suche zusammen kennt.
 */
const Filter: React.FC<Props> = ({ value, onChange }) => (
  <Box role="group" aria-label="Kategorie" sx={styles.root}>
    {FILTERS.map((item) => {
      const active = item.label === value
      return (
        <ButtonBase
          key={item.label}
          aria-pressed={active}
          onClick={() => onChange(item.label)}
          className={active ? 'active' : undefined}
          sx={styles.item}
        >
          <Box component="span" aria-hidden="true" sx={styles.icon}>
            {item.icon}
          </Box>
          <span>{item.label}</span>
        </ButtonBase>
      )
    })}
  </Box>
)

const styles = {
  root: {
    display: 'grid',
    gridTemplateColumns: {
      xs: 'repeat(4, minmax(0, 1fr))',
      md: 'repeat(8, minmax(0, 1fr))',
    },
    gap: { xs: 0.75, sm: 1.5 },
    mb: 3.5,
  },
  item: {
    width: '100%',
    height: '100%',
    borderRadius: '14px',
    border: '1px solid #e1d3c3',
    font: '600 clamp(.78rem, 3.45vw, 1rem)/1.35 var(--bakery-sans)',
    overflowWrap: 'anywhere',
    px: 0.25,
    py: { xs: 1.2, sm: 1.75 },
    display: 'flex',
    flexDirection: 'column',
    justifyContent: 'center',
    alignItems: 'center',
    gap: 0.75,
    bgcolor: '#fffcf6',
    color: 'text.primary',
    transition: 'all ease-in-out 200ms',

    '&:hover': {
      bgcolor: 'action.hover',
      transform: 'translateY(-2px)',
    },

    '&.Mui-focusVisible': {
      outline: '3px solid',
      outlineColor: 'primary.main',
      outlineOffset: '2px',
    },

    '&.active': {
      bgcolor: 'primary.main',
      color: 'primary.contrastText',
      fontWeight: 'bold',
    },

    '@media (prefers-reduced-motion: reduce)': {
      transition: 'none',
      '&:hover': { transform: 'none' },
    },
  },
  // Feste Symbolbox: die eigenen Symbole sind 16px, die MUI-Symbole 24px -
  // ohne festen Rahmen wären die Kacheln unterschiedlich hoch.
  icon: {
    width: 24,
    height: 24,
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    '& svg': {
      width: 24,
      height: 24,
    },
  },
}

export default Filter

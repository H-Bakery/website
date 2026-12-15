'use client'
import React from 'react'
import { Box } from '@mui/material'
import PhoneIcon from '@mui/icons-material/Phone'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { HeusserLogo } from '../icons'
import { LEGAL } from '../../config/legal'
import Hamburger from './Hamburger'
import Item from './Item'
import Modal from './Modal'
import MobileItem from './MobileItem'

interface MenuItem {
  label: string
  path: string
  cta?: boolean
}

const items: MenuItem[] = [
  { label: 'Sortiment', path: '/products' },
  { label: 'Vegan', path: '/vegan' },
  { label: 'Neuigkeiten', path: '/news' },
  { label: 'Über uns', path: '/about' },
  { label: 'Kontakt', path: '/contact' },
]

const ctaItems: MenuItem[] = [
  { label: 'Bestellen', path: '/bestellen', cta: true },
]

// Gleicher Abstand für die fixierte Kopfzeile und Sprungziele.
export const HEADER_SPACE = { xs: 68, sm: 84 }

const Header = () => {
  const [open, setOpen] = React.useState(false)
  const pathname = usePathname()

  // Close mobile nav when route changes
  React.useEffect(() => {
    setOpen(false)
  }, [pathname])

  return (
    <Box
      component="header"
      sx={{
        position: 'relative',
        height: HEADER_SPACE,
      }}
    >
      <Box sx={styles.header}>
        <Box sx={styles.logoSlot}>
          <Link href="/" aria-label="Bäckerei Heusser – Startseite">
            <Box sx={styles.logo}>
              <HeusserLogo color="#5A2E2A" />
            </Box>
          </Link>
        </Box>
        {/* Desktop navigation */}
        <Box
          component="nav"
          aria-label="Hauptnavigation"
          sx={styles.desktopNav}
        >
          <Box sx={styles.menu}>
            {items.map((item) => (
              <Item key={item.label} {...item} />
            ))}
          </Box>
          <Box sx={styles.ctas}>
            {ctaItems.map((item) => (
              <Item key={item.label} {...item} />
            ))}
          </Box>
        </Box>
        {/* Mobile hamburger */}
        <Box
          sx={{
            display: { xs: 'flex', md: 'none' },
            alignItems: 'center',
            gap: 1.5,
          }}
        >
          <Item {...ctaItems[0]} />
          <Hamburger setOpen={setOpen} open={open} />
        </Box>
      </Box>
      <Modal setOpen={setOpen} open={open}>
        <Box
          component="nav"
          aria-label="Hauptnavigation"
          sx={styles.mobileMenu}
        >
          {items.map((item) => (
            <MobileItem key={item.label} {...item} />
          ))}
          {ctaItems.map((item) => (
            <MobileItem key={item.label} {...item} />
          ))}
        </Box>
        <Box component="a" href={LEGAL.phoneHref} sx={styles.mobilePhone}>
          <PhoneIcon fontSize="small" aria-hidden="true" />
          Anrufen: {LEGAL.phone}
        </Box>
      </Modal>
    </Box>
  )
}

/**
 * Breite, die Logo und Bestellen-Knopf in der Desktop-Leiste mindestens
 * belegen. Beide Seiten sind gleich breit, damit das Menü dazwischen genau in
 * der Mitte der Leiste steht - und es kann sie nicht überdecken, weil es im
 * normalen Fluss liegt statt absolut darüber.
 */
const SIDE_SLOT = 150

const styles = {
  header: {
    position: 'fixed' as const,
    zIndex: 10001,
    inset: '0 0 auto',
    height: HEADER_SPACE,
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#fdf9f1',
    borderBottom: '1px solid #48271118',
    px: { xs: '5%', md: 'max(6%, (100% - 1344px) / 2)' },
    '& a::after': { display: 'none' },
  },
  logoSlot: {
    display: 'flex',
    flexShrink: 0,
    minWidth: { md: SIDE_SLOT },
  },
  logo: {
    cursor: 'pointer',
    '& svg': {
      display: 'block',
      height: { xs: 31, sm: 42 },
      width: 'auto',
    },
  },
  desktopNav: {
    display: { xs: 'none', md: 'flex' },
    flex: 1,
    alignItems: 'center',
  },
  menu: {
    display: 'flex',
    flex: 1,
    justifyContent: 'center',
    gap: { md: '2vw', lg: '2.8vw' },
    px: 1,
  },
  mobileMenu: {
    display: 'flex',
    flexDirection: 'column' as const,
    gap: 1,
  },
  mobilePhone: {
    display: 'inline-flex',
    alignItems: 'center',
    alignSelf: 'flex-end',
    gap: 1,
    minHeight: 44,
    mt: 2,
    color: 'text.primary',
    textDecoration: 'underline',
    textUnderlineOffset: '4px',
  },
  ctas: {
    display: 'flex',
    flexShrink: 0,
    justifyContent: 'flex-end',
    minWidth: SIDE_SLOT,
  },
}

export { Header }

'use client'

import { Box, Tab, Tabs } from '@mui/material'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { isPilotPathAllowed } from '../../lib/pilotMode'
import { isPathAllowedForRole } from '../../lib/roles'
import { useOptionalSession } from '../../lib/session'

export interface SectionTab {
  label: string
  href: string
  /** Standard: Ziel und Unterseiten. Weitere Pfade können zum selben Reiter gehören. */
  match?: 'exact' | readonly string[]
}

export interface SectionTabsProps {
  tabs: readonly SectionTab[]
  ariaLabel: string
}

export function SectionTabs({ tabs, ariaLabel }: SectionTabsProps) {
  const pathname = usePathname()
  const session = useOptionalSession()
  const allowed = tabs.filter(
    ({ href }) =>
      isPathAllowedForRole(href, session?.user?.role, session?.sessionKind) &&
      isPilotPathAllowed(href)
  )
  if (allowed.length < 2) return null

  // Wenn mehrere Reiter passen, gewinnt der genauere Pfad.
  let active: string | false = false
  let bestMatchLength = 0
  for (const { href, match } of allowed) {
    const paths = match && match !== 'exact' ? [href, ...match] : [href]
    for (const path of paths) {
      if (
        path.length > bestMatchLength &&
        (pathname === path ||
          (match !== 'exact' && pathname?.startsWith(`${path}/`)))
      ) {
        active = href
        bestMatchLength = path.length
      }
    }
  }

  return (
    <Box
      component="nav"
      aria-label={ariaLabel}
      sx={{
        maxWidth: '100%',
        borderBottom: 1,
        borderColor: 'divider',
        '@media print': { display: 'none' },
      }}
    >
      <Tabs
        aria-label={ariaLabel}
        value={active}
        variant="scrollable"
        allowScrollButtonsMobile
        sx={{
          minWidth: 0,
          '& .MuiTabs-scrollButtons': { width: 48 },
        }}
      >
        {allowed.map(({ label, href }) => (
          <Tab
            key={href}
            component={Link}
            href={href}
            label={label}
            value={href}
            aria-current={active === href ? 'page' : undefined}
            sx={{
              minHeight: 48,
              textTransform: 'none',
              '&.Mui-selected': { fontWeight: 600 },
              '&.Mui-focusVisible': { outlineOffset: -2 },
            }}
          />
        ))}
      </Tabs>
    </Box>
  )
}

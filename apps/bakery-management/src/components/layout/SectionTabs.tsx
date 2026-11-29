'use client'

import { Box } from '@mui/material'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { useEffect, useRef } from 'react'
import { isPilotPathAllowed } from '../../lib/pilotMode'
import { isPathAllowedForRole } from '../../lib/roles'
import { useOptionalSession } from '../../lib/session'

export interface SectionTab {
  label: string
  href: string
  /** Optionale Suchparameter für den Link, ohne führendes Fragezeichen. */
  search?: string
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
  const listRef = useRef<HTMLUListElement>(null)
  const allowed = tabs.filter(
    ({ href }) =>
      isPathAllowedForRole(href, session?.user?.role, session?.sessionKind) &&
      isPilotPathAllowed(href)
  )
  const showTabs = allowed.length >= 2

  // Wenn mehrere Reiter passen, gewinnt der genauere Pfad.
  let active: string | undefined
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

  useEffect(() => {
    const list = listRef.current
    const link = list?.querySelector('[aria-current="page"]')
    if (!list || !link) return

    // Nur die Reiterleiste waagrecht verschieben, auch auf Detailseiten.
    const bounds = list.getBoundingClientRect()
    const current = link.getBoundingClientRect()
    if (current.left < bounds.left) {
      list.scrollLeft += current.left - bounds.left
    } else if (current.right > bounds.right) {
      list.scrollLeft += current.right - bounds.right
    }
  }, [active, showTabs])

  if (!showTabs) return null

  return (
    <Box
      component="nav"
      aria-label={ariaLabel}
      sx={{
        minWidth: 0,
        maxWidth: '100%',
        borderBottom: 1,
        borderColor: 'divider',
        '@media print': { display: 'none' },
      }}
    >
      <Box
        component="ul"
        ref={listRef}
        sx={{
          display: 'flex',
          m: 0,
          p: 0,
          listStyle: 'none',
          overflowX: 'auto',
        }}
      >
        {allowed.map(({ label, href, search }) => (
          <Box key={href} component="li" sx={{ flexShrink: 0 }}>
            <Box
              component={Link}
              href={search ? `${href}?${search}` : href}
              aria-current={active === href ? 'page' : undefined}
              sx={{
                display: 'flex',
                alignItems: 'center',
                minHeight: 48,
                px: 2,
                typography: 'body2',
                whiteSpace: 'nowrap',
                textDecoration: 'none',
                color: 'text.secondary',
                borderBottom: '2px solid transparent',
                '&[aria-current="page"]': {
                  borderBottomColor: 'primary.main',
                  color: 'text.primary',
                  fontWeight: 600,
                },
                '&:hover': { bgcolor: 'action.hover' },
                '&:focus-visible': {
                  outline: '2px solid',
                  outlineColor: 'text.primary',
                  outlineOffset: -2,
                },
              }}
            >
              {label}
            </Box>
          </Box>
        ))}
      </Box>
    </Box>
  )
}

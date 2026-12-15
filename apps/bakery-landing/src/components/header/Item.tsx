import React from 'react'
import Link from 'next/link'
import { Box } from '@mui/material'
import { usePathname } from 'next/navigation'
import ShoppingBagOutlined from '@mui/icons-material/ShoppingBagOutlined'
import Leaf from '../icons/Leaf'

interface Props {
  label: string
  path: string
  cta?: boolean
}

export default function Item({ label, path, cta }: Props) {
  const pathname = usePathname()
  const active = pathname === path
  return (
    <Box
      component={Link}
      href={path}
      aria-current={active ? 'page' : undefined}
      className={[
        'menu-item',
        cta && 'cta',
        (active || pathname?.startsWith(`${path}/`)) && 'active',
      ]
        .filter(Boolean)
        .join(' ')}
      sx={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: 0.7,
        minHeight: 44,
        font: {
          xs: '600 14px var(--bakery-sans)',
          lg: '600 16px var(--bakery-sans)',
        },
        whiteSpace: 'nowrap',
        color: path === '/vegan' ? 'var(--bakery-leaf)' : 'var(--bakery-ink)',
        '&:hover, &.active': {
          textDecoration: 'underline',
          textUnderlineOffset: '6px',
        },
        '&.cta': {
          textDecoration: 'none',
          px: { xs: 1.75, md: 2.75 },
          gap: 1,
          minHeight: { xs: 44, md: 48 },
          borderRadius: 999,
          bgcolor: 'primary.main',
          color: 'primary.contrastText',
          transition: 'background-color 200ms',
          '&:hover, &.active': { bgcolor: 'primary.dark' },
        },
      }}
    >
      {cta && <ShoppingBagOutlined fontSize="small" />}
      {path === '/vegan' && <Leaf fontSize="small" />}
      {label}
    </Box>
  )
}

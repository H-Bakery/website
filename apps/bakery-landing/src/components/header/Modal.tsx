import React from 'react'
import Link from 'next/link'
import { IconButton, Modal as MuiModal } from '@mui/material'
import CloseIcon from '@mui/icons-material/Close'
import { HeusserLogo } from '../icons'
import styles from './mobile.module.css'

interface Props {
  open: boolean
  setOpen: (status: boolean) => void
  children: React.ReactNode
}

export default function Modal({ open, setOpen, children }: Props) {
  return (
    <MuiModal
      open={open}
      onClose={() => setOpen(false)}
      sx={{
        zIndex: 10010,
        '& .MuiBackdrop-root': { bgcolor: 'rgba(32, 18, 11, 0.62)' },
      }}
    >
      <div
        id="mobile-menu"
        role="dialog"
        aria-modal="true"
        aria-label="Hauptmenü"
        className={styles.panel}
      >
        <div className={styles.head}>
          <Link
            href="/"
            aria-label="Bäckerei Heusser – Startseite"
            onNavigate={() => setOpen(false)}
          >
            <HeusserLogo color="#5a2e2a" />
          </Link>
          <IconButton
            aria-label="Menü schließen"
            onClick={() => setOpen(false)}
            sx={{
              width: 44,
              height: 44,
              color: 'primary.main',
              border: '1px solid #d5c6b3',
            }}
          >
            <CloseIcon />
          </IconButton>
        </div>
        {children}
      </div>
    </MuiModal>
  )
}

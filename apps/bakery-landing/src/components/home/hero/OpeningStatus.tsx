'use client'

import { useState, useEffect } from 'react'
import AccessTimeRounded from '@mui/icons-material/AccessTimeRounded'
import KeyboardArrowDownRounded from '@mui/icons-material/KeyboardArrowDownRounded'
import { getOpenStatus, type OpenStatus } from '../../../utils/openingHours'
import styles from './hero.module.css'

function getStatusLabel(status: OpenStatus | null) {
  switch (status?.kind) {
    case undefined:
      return { title: 'Öffnungszeiten ansehen' }
    case 'open':
      return { title: 'Jetzt geöffnet', detail: `Heute ${status.todayHours}` }
    case 'opens-later':
      return {
        title: 'Jetzt geschlossen',
        detail: `Öffnet heute um ${status.opens}\u00a0Uhr`,
      }
    case 'feiertag':
      // Für Feiertage sind keine Öffnungszeiten hinterlegt.
      return {
        title: `Heute Feiertag (${status.name})`,
        detail: 'Öffnungszeiten bitte telefonisch erfragen',
      }
    case 'ruhetag':
    case 'closed-for-today':
      return {
        title:
          status.kind === 'ruhetag' ? 'Heute Ruhetag' : 'Jetzt geschlossen',
        detail: status.next
          ? `Öffnet ${status.next.day} um ${status.next.time}\u00a0Uhr`
          : undefined,
      }
  }
}

export default function OpeningStatus({
  href,
  onClick,
}: {
  href: string
  onClick?: () => void
}) {
  const [status, setStatus] = useState<OpenStatus | null>(null)
  const { title, detail } = getStatusLabel(status)

  useEffect(() => {
    const update = () => setStatus(getOpenStatus())
    update()
    const timer = window.setInterval(update, 60000)
    return () => window.clearInterval(timer)
  }, [])

  return (
    <a
      className={styles.hours}
      data-status={status?.kind}
      href={href}
      onClick={onClick}
    >
      <AccessTimeRounded />
      <span aria-live="polite" aria-atomic="true">
        <strong>{title}</strong>
        {detail && <span>{detail}</span>}
      </span>
      <KeyboardArrowDownRounded />
      <span className={styles.srOnly}>Zu den Öffnungszeiten</span>
    </a>
  )
}

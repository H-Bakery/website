import React from 'react'
import PhoneOutlined from '@mui/icons-material/PhoneOutlined'
import PlaceOutlined from '@mui/icons-material/PlaceOutlined'
import WhatsApp from '@mui/icons-material/WhatsApp'
import CalendarMonthOutlined from '@mui/icons-material/CalendarMonthOutlined'
import { LEGAL } from '../../config/legal'
import { createWhatsAppLink } from '../../config/contact'
import styles from './home.module.css'

export default function QuickInfoBar() {
  return (
    <nav className={styles.quick} aria-label="Schnellzugriff">
      <a href="#brotplan">
        <CalendarMonthOutlined />
        <span>
          <strong>Brotplan</strong>Was gibt’s wann?
        </span>
      </a>
      <a href="#location-hours">
        <PlaceOutlined />
        <span>
          <strong>Adresse & Zeiten</strong>
          {LEGAL.address.street}, Kirrberg
        </span>
      </a>
      <a href={LEGAL.phoneHref}>
        <PhoneOutlined />
        <span>
          <strong>Telefon</strong>
          {LEGAL.phone}
        </span>
      </a>
      <a
        href={createWhatsAppLink(null)}
        target="_blank"
        rel="noopener noreferrer"
      >
        <WhatsApp />
        <span>
          <strong>WhatsApp</strong>Nachricht schreiben
        </span>
      </a>
    </nav>
  )
}

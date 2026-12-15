'use client'
import React, { useEffect, useState } from 'react'
import { Box, Button } from '@mui/material'
import type { ResponsiveStyleValue } from '@mui/system'
import MapIcon from '@mui/icons-material/MapOutlined'
import styles from './visit.module.css'

export const MAP_CONSENT_KEY = 'osm-map-consent'

interface MapConsentProps {
  children: React.ReactNode
  /**
   * Höhe der geladenen Karte - Leaflet braucht eine feste Höhe. Der Hinweis
   * davor ist nur *mindestens* so hoch und wächst mit seinem Inhalt, damit auf
   * schmalen Bildschirmen weder Knopf noch Datenschutzhinweis abgeschnitten
   * werden. Standard: die Höhe des umgebenden Rahmens.
   */
  height?: ResponsiveStyleValue<number | string>
}

/**
 * Zwei-Klick-Lösung für die OpenStreetMap-Einbindung (DSGVO / § 25 TDDDG):
 * Kartenkacheln werden erst nach ausdrücklicher Zustimmung geladen.
 * Die Entscheidung wird im Local Storage gespeichert.
 */
export function MapConsent({ children, height = '100%' }: MapConsentProps) {
  const [consented, setConsented] = useState<boolean>(false)

  useEffect(() => {
    try {
      setConsented(window.localStorage.getItem(MAP_CONSENT_KEY) === 'true')
    } catch {
      /* Local Storage nicht verfügbar → jedes Mal fragen */
    }
  }, [])

  const accept = () => {
    try {
      window.localStorage.setItem(MAP_CONSENT_KEY, 'true')
    } catch {
      /* ignore */
    }
    setConsented(true)
  }

  if (consented) {
    return <Box sx={{ height, width: '100%' }}>{children}</Box>
  }

  return (
    <Box
      role="region"
      aria-label="Kartenhinweis"
      className={styles.consent}
      sx={{ minHeight: height }}
    >
      <MapIcon sx={{ fontSize: 38 }} />
      <p className={styles.title}>Karte anzeigen</p>
      <p>
        Mit dem Laden der Karte wird eine Verbindung zu OpenStreetMap
        (OpenStreetMap Foundation, Vereinigtes Königreich) hergestellt und dabei
        Ihre IP-Adresse übertragen. Weitere Informationen finden Sie in unserer{' '}
        <a href="/datenschutz">Datenschutzerklärung</a>.
      </p>
      <Button
        sx={{
          minHeight: 46,
          borderRadius: 999,
          textTransform: 'none',
          font: '600 1rem var(--bakery-sans)',
          px: 3,
          boxShadow: 'none',
        }}
        variant="contained"
        onClick={accept}
        startIcon={<MapIcon />}
      >
        Karte laden
      </Button>
      <small>Ihre Entscheidung wird lokal in Ihrem Browser gespeichert.</small>
    </Box>
  )
}

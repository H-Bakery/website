import React from 'react'
import GeschaeftskundenClient from './GeschaeftskundenClient'

/**
 * Partnerportal (nur Inhaber, TASK-106): Anfragen aus dem Portal und die
 * Geschäftskunden samt Zugängen. Daten über `/api/geschaeftskunden`.
 */
export default function GeschaeftskundenPage() {
  return <GeschaeftskundenClient />
}

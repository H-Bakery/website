'use client'

import { useEffect, useState } from 'react'
import {
  fetchMediumBlob,
  mediumFileName,
  type Medium,
} from '../../../lib/beitraegeApi'

/**
 * Lädt ein Medium mit der Sitzung (ein `<img src>` trägt kein Token) und gibt
 * eine Objekt-URL und die fertige Datei zurück - die Datei liegt schon bereit,
 * wenn jemand „Teilen“ drückt (die Web Share API verlangt die Klick-Geste).
 */
export function useMedium(
  beitragId: number,
  medium: Medium | undefined
): { url: string | null; file: File | null; failed: boolean } {
  const [state, setState] = useState<{
    url: string | null
    file: File | null
    failed: boolean
  }>({ url: null, file: null, failed: false })
  const id = medium?.id
  useEffect(() => {
    if (!medium) {
      setState({ url: null, file: null, failed: false })
      return undefined
    }
    let active = true
    let objectUrl: string | null = null
    fetchMediumBlob(medium).then(
      (blob) => {
        if (!active) return
        objectUrl = URL.createObjectURL(blob)
        setState({
          url: objectUrl,
          file: new File([blob], mediumFileName(beitragId, medium), {
            type: medium.mime,
          }),
          failed: false,
        })
      },
      () => active && setState({ url: null, file: null, failed: true })
    )
    return () => {
      active = false
      if (objectUrl) URL.revokeObjectURL(objectUrl)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, beitragId])
  return state
}

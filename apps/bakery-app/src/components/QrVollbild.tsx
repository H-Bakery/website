'use client'

import { QRCodeSVG } from 'qrcode.react'
import { useEffect, useRef, useState } from 'react'

import { core, Gutschein } from '../lib/kunde'

/** Uhr, die jede Sekunde tickt (Prüfcode wechselt jede Minute). */
function useJetzt(): number {
  const [jetzt, setJetzt] = useState(() => Date.now())
  useEffect(() => {
    const t = setInterval(() => setJetzt(Date.now()), 1000)
    return () => clearInterval(t)
  }, [])
  return jetzt
}

/** Bildschirm bleibt an, solange der Code gezeigt wird (wo der Browser es kann). */
function useWachBleiben() {
  useEffect(() => {
    let lock: { release: () => Promise<void> } | null = null
    const nav = navigator as Navigator & {
      wakeLock?: {
        request: (t: 'screen') => Promise<{ release: () => Promise<void> }>
      }
    }
    nav.wakeLock
      ?.request('screen')
      .then((l) => {
        lock = l
      })
      .catch(() => undefined)
    return () => {
      lock?.release().catch(() => undefined)
    }
  }, [])
}

/**
 * Karte (oder ein Gutschein) zum Scannen an der Theke. Der QR-Code trägt
 * Kartennummer + Prüfcode der aktuellen Minute - offline gerechnet, ohne Netz.
 */
export function QrVollbild({
  kartennummer,
  qrSchluessel,
  gutschein,
  onClose,
}: {
  kartennummer: string
  qrSchluessel: string
  gutschein?: Gutschein | null
  onClose: () => void
}) {
  const jetzt = useJetzt()
  useWachBleiben()
  const zu = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    zu.current?.focus()
    const esc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', esc)
    return () => window.removeEventListener('keydown', esc)
  }, [onClose])
  const nummer = core.normalizeCardNumber(kartennummer) ?? kartennummer
  const code = core.currentCode(qrSchluessel, jetzt) ?? '------'
  const payload = core.buildQrPayload(nummer, code, gutschein?.id) ?? ''
  const rest = core.secondsUntilNextCode(jetzt)
  return (
    <div
      className={`vollbild${gutschein ? ' rabatt' : ''}`}
      role="dialog"
      aria-modal="true"
      aria-label={gutschein ? 'Gutschein zeigen' : 'Karte zeigen'}
    >
      <button
        ref={zu}
        type="button"
        className="knopf hell klein zu"
        onClick={onClose}
      >
        Schließen
      </button>
      {gutschein ? (
        <>
          <h2>
            {gutschein.wert} {gutschein.titel}
          </h2>
          {gutschein.bedingung ? (
            <p className="neben">{gutschein.bedingung}</p>
          ) : null}
        </>
      ) : (
        <h2>Meine Karte</h2>
      )}
      <div className="qr-rahmen">
        <QRCodeSVG
          value={payload}
          size={320}
          level="M"
          includeMargin
          role="img"
          aria-label="QR-Code der Kundenkarte"
        />
      </div>
      <div className="pruefcode" aria-live="off">
        <div className="ziffern" data-testid="pruefcode">
          {code.slice(0, 3)} {code.slice(3)}
        </div>
        <p className="neben">Prüfcode · wechselt in {rest} s</p>
      </div>
      <div className="kartennr">{core.formatCardNumber(nummer)}</div>
      <p className="neben" style={{ textAlign: 'center', maxWidth: 320 }}>
        {gutschein
          ? 'Zeigen Sie diesen Code an der Kasse, bevor bezahlt wird. Einmal einlösbar.'
          : 'An der Theke scannen lassen - für Stempel und Prämie. Bildschirm hell stellen hilft.'}
      </p>
    </div>
  )
}

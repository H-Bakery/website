'use client'

import { QRCodeSVG } from 'qrcode.react'
import { useEffect, useRef, useState } from 'react'

import { core, Gutschein } from '../lib/kunde'
import { Marke, Zeichen } from './Zeichen'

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
    let aktiv = true
    let lock: { release: () => Promise<void> } | null = null
    const nav = navigator as Navigator & {
      wakeLock?: {
        request: (t: 'screen') => Promise<{ release: () => Promise<void> }>
      }
    }
    nav.wakeLock
      ?.request('screen')
      .then((l) => {
        if (aktiv) lock = l
        else void l.release().catch(() => undefined)
      })
      .catch(() => undefined)
    return () => {
      aktiv = false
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
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const element = dialog.current
    if (!element) return
    const vorher = document.activeElement
    if (element.showModal) element.showModal()
    else element.setAttribute('open', '')
    element.querySelector('button')?.focus()
    const esc = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        onClose()
      }
    }
    window.addEventListener('keydown', esc)
    return () => {
      window.removeEventListener('keydown', esc)
      element.close?.()
      if (vorher instanceof HTMLElement) vorher.focus({ preventScroll: true })
    }
  }, [onClose])
  const nummer = core.normalizeCardNumber(kartennummer) ?? kartennummer
  const code = core.currentCode(qrSchluessel, jetzt) ?? '------'
  const payload = core.buildQrPayload(nummer, code, gutschein?.id) ?? ''
  const rest = core.secondsUntilNextCode(jetzt)
  return (
    <dialog
      ref={dialog}
      onCancel={onClose}
      className={`vollbild${gutschein ? ' rabatt' : ''}`}
      role="dialog"
      aria-modal="true"
      aria-label={gutschein ? 'Gutschein zeigen' : 'Karte zeigen'}
    >
      <div className="scan">
        <div className="scan-kopf">
          <Marke />
          <button type="button" className="zu" onClick={onClose}>
            Schließen <Zeichen name="zu" />
          </button>
        </div>
        <div className="scan-papier">
          <div className="qr-rahmen">
            <QRCodeSVG
              value={payload}
              size={320}
              level="M"
              includeMargin
              role="img"
              aria-label={
                gutschein ? 'QR-Code des Gutscheins' : 'QR-Code der Kundenkarte'
              }
            />
          </div>
          <div className="pruefcode" aria-live="off">
            <span className="neben">Prüfcode</span>
            <strong data-testid="pruefcode">
              {code.slice(0, 3)} {code.slice(3)}
            </strong>
            <span className="neben">Wechselt in {rest} s</span>
          </div>
        </div>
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
        <p className="neben">
          {gutschein
            ? 'Vor dem Bezahlen an der Theke zeigen.'
            : 'An der Theke scannen lassen.'}
        </p>
        <p className="kartennr">
          Karte <strong>{core.formatCardNumber(nummer)}</strong>
        </p>
      </div>
    </dialog>
  )
}

'use client'
import React, { useCallback, useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import {
  Alert,
  Box,
  Button,
  Chip,
  Paper,
  Stack,
  TextField,
  Typography,
} from '@mui/material'
import {
  QrCodeScanner as ScanIcon,
  Undo as UndoIcon,
  Settings as SettingsIcon,
} from '@mui/icons-material'
import { ApiError } from '@bakery/shared/data-access'
import { PageLayout } from '../../../components/layout'
import { useOptionalSession } from '../../../lib/session'
import {
  gutscheinEinloesen,
  heuteLaden,
  istKartenQr,
  normalisiereNummer,
  praemieEinloesen,
  rueckgaengig,
  scanKarte,
  stempelGeben,
  type BuchungErgebnis,
  type HeuteBuchung,
  type ScanEingabe,
  type ThekenKarte,
} from '../../../lib/kundenkarteApi'

function fehlerText(error: unknown): string {
  if (error instanceof ApiError) return error.message
  return 'Etwas ist schiefgelaufen. Bitte erneut versuchen.'
}

function fehlerCode(error: unknown): string | null {
  return error instanceof ApiError ? error.code ?? null : null
}

function datum(iso: string): string {
  const [y, m, d] = iso.slice(0, 10).split('-')
  return `${d}.${m}.${y}`
}

function uhr(iso: string): string {
  return new Date(iso).toLocaleTimeString('de-DE', {
    hour: '2-digit',
    minute: '2-digit',
  })
}

/** Kamera nur, wo der Browser QR-Codes selbst lesen kann (und HTTPS). */
function kameraMoeglich(): boolean {
  return (
    typeof window !== 'undefined' &&
    window.isSecureContext &&
    'BarcodeDetector' in window &&
    Boolean(navigator.mediaDevices?.getUserMedia)
  )
}

type Detector = {
  detect: (src: CanvasImageSource) => Promise<Array<{ rawValue: string }>>
}

/** Kamera-Scan mit dem eingebauten `BarcodeDetector` (Android/Chrome). */
function Kamera({
  onCode,
  onClose,
}: {
  onCode: (text: string) => void
  onClose: () => void
}) {
  const video = useRef<HTMLVideoElement>(null)
  const [fehler, setFehler] = useState<string | null>(null)
  useEffect(() => {
    let stream: MediaStream | null = null
    let stop = false
    const Ctor = (
      window as unknown as {
        BarcodeDetector: new (o: { formats: string[] }) => Detector
      }
    ).BarcodeDetector
    const detector = new Ctor({ formats: ['qr_code'] })
    navigator.mediaDevices
      .getUserMedia({ video: { facingMode: 'environment' } })
      .then(async (s) => {
        stream = s
        if (!video.current) return
        video.current.srcObject = s
        await video.current.play()
        while (!stop) {
          try {
            const codes = await detector.detect(video.current)
            const hit = codes.find((c) => istKartenQr(c.rawValue))
            if (hit) {
              onCode(hit.rawValue)
              return
            }
          } catch {
            // nächstes Bild
          }
          await new Promise((r) => setTimeout(r, 200))
        }
      })
      .catch(() =>
        setFehler('Kamera nicht verfügbar. Bitte die Nummer eintippen.')
      )
    return () => {
      stop = true
      stream?.getTracks().forEach((t) => t.stop())
    }
  }, [onCode])
  return (
    <Stack spacing={1}>
      {fehler ? <Alert severity="warning">{fehler}</Alert> : null}
      <Box
        component="video"
        ref={video}
        muted
        playsInline
        sx={{
          width: '100%',
          maxHeight: 320,
          borderRadius: 2,
          bgcolor: 'black',
          objectFit: 'cover',
        }}
      />
      <Button onClick={onClose}>Kamera schließen</Button>
    </Stack>
  )
}

/**
 * Theke „Kundenkarte scannen“ (TASK-105): QR-Code (Kamera, Hand-Scanner) oder
 * Kartennummer + Prüfcode → Stempel, Prämie, Gutschein. Danach steht groß da,
 * was in die Kasse kommt; 60 Sekunden lang lässt sich die Buchung zurücknehmen.
 */
export default function ThekeClient() {
  const session = useOptionalSession()
  const istInhaber = session?.user?.role === 'inhaber'
  const [eingabe, setEingabe] = useState('')
  const [nummer, setNummer] = useState('')
  const [code, setCode] = useState('')
  const [kamera, setKamera] = useState(false)
  const [laeuft, setLaeuft] = useState(false)
  const [fehler, setFehler] = useState<string | null>(null)
  const [karte, setKarte] = useState<ThekenKarte | null>(null)
  const [scanToken, setScanToken] = useState<string | null>(null)
  const [ergebnis, setErgebnis] = useState<BuchungErgebnis | null>(null)
  const [jetzt, setJetzt] = useState(() => Date.now())
  const [heute, setHeute] = useState<HeuteBuchung[]>([])
  const feld = useRef<HTMLInputElement>(null)

  const heuteNeu = useCallback(() => {
    heuteLaden()
      .then(setHeute)
      .catch(() => undefined)
  }, [])
  useEffect(heuteNeu, [heuteNeu])
  useEffect(() => {
    const t = setInterval(() => setJetzt(Date.now()), 1000)
    return () => clearInterval(t)
  }, [])

  const zuruecksetzen = useCallback(() => {
    setKarte(null)
    setScanToken(null)
    setErgebnis(null)
    setFehler(null)
    setEingabe('')
    setNummer('')
    setCode('')
    setTimeout(() => feld.current?.focus(), 0)
  }, [])

  const scannen = useCallback(async (was: ScanEingabe) => {
    setLaeuft(true)
    setFehler(null)
    setErgebnis(null)
    try {
      const res = await scanKarte(was)
      setKarte(res.karte)
      setScanToken(res.scanToken)
      setEingabe('')
      setNummer('')
      setCode('')
    } catch (error) {
      setKarte(null)
      setScanToken(null)
      setFehler(fehlerText(error))
    } finally {
      setLaeuft(false)
    }
  }, [])

  const ausKamera = useCallback(
    (text: string) => {
      setKamera(false)
      void scannen({ qr: text })
    },
    [scannen]
  )

  async function buchen(run: () => Promise<BuchungErgebnis>) {
    setLaeuft(true)
    setFehler(null)
    try {
      const res = await run()
      setErgebnis(res)
      setKarte(res.karte)
      heuteNeu()
    } catch (error) {
      if (fehlerCode(error) === 'scan_ungueltig') setScanToken(null)
      setFehler(fehlerText(error))
    } finally {
      setLaeuft(false)
    }
  }

  /** Inhaber: eine Buchung von heute nachträglich zurücknehmen (Korrektur). */
  async function korrigieren(b: HeuteBuchung) {
    if (
      !window.confirm(
        `${b.text} auf Karte ${b.kartennummer} zurücknehmen? Das steht im Protokoll.`
      )
    ) {
      return
    }
    setLaeuft(true)
    setFehler(null)
    try {
      const res = await rueckgaengig(b.id)
      if (karte && res.karte.kartennummer === karte.kartennummer) {
        setKarte(res.karte)
      }
      heuteNeu()
    } catch (error) {
      setFehler(fehlerText(error))
    } finally {
      setLaeuft(false)
    }
  }

  async function zuruecknehmen() {
    if (!ergebnis) return
    setLaeuft(true)
    try {
      const res = await rueckgaengig(ergebnis.buchung.id)
      setKarte(res.karte)
      setErgebnis(null)
      setFehler(null)
      heuteNeu()
    } catch (error) {
      setFehler(fehlerText(error))
    } finally {
      setLaeuft(false)
    }
  }

  function absenden(e: React.FormEvent) {
    e.preventDefault()
    const text = eingabe.trim()
    if (istKartenQr(text)) {
      void scannen({ qr: text })
      return
    }
    const n = normalisiereNummer(nummer || text)
    if (n.length !== 6) {
      setFehler('Die Kartennummer hat 6 Zeichen, z. B. K7Q4-M2.')
      return
    }
    void scannen({ kartennummer: n, code: code.replace(/\D/g, '') })
  }

  const restUndo = ergebnis
    ? Math.max(
        0,
        Math.ceil(
          (new Date(ergebnis.buchung.rueckgaengigBis).getTime() - jetzt) / 1000
        )
      )
    : 0
  const stempelkarte = karte?.karten[0] ?? null

  return (
    <PageLayout
      title="Kundenkarte scannen"
      subtitle="Stempel geben, Prämien und Gutscheine einlösen"
      width="narrow"
      actions={
        istInhaber ? (
          <Button
            component={Link}
            href="/admin/kundenkarte/einstellungen"
            variant="outlined"
            startIcon={<SettingsIcon />}
          >
            Einstellungen
          </Button>
        ) : undefined
      }
    >
      <Stack spacing={2}>
        {!karte ? (
          <Paper variant="outlined" sx={{ p: 2 }}>
            <Stack spacing={2} component="form" onSubmit={absenden}>
              {kamera ? (
                <Kamera onCode={ausKamera} onClose={() => setKamera(false)} />
              ) : kameraMoeglich() ? (
                <Button
                  variant="contained"
                  size="large"
                  startIcon={<ScanIcon />}
                  onClick={() => setKamera(true)}
                  sx={{ minHeight: 56 }}
                >
                  Mit der Kamera scannen
                </Button>
              ) : null}
              <TextField
                inputRef={feld}
                autoFocus
                label="QR-Code (Hand-Scanner) oder Kartennummer"
                value={eingabe}
                onChange={(e) => setEingabe(e.target.value)}
                inputProps={{
                  autoComplete: 'off',
                  autoCapitalize: 'characters',
                  'data-testid': 'scan-eingabe',
                }}
                helperText="Ein Hand-Scanner tippt den QR-Code hier ein. Ohne Scanner: Kartennummer und Prüfcode vom Handy abtippen."
              />
              {!istKartenQr(eingabe) ? (
                <Stack direction="row" spacing={2} flexWrap="wrap" useFlexGap>
                  <TextField
                    label="Kartennummer"
                    value={nummer}
                    onChange={(e) => setNummer(e.target.value)}
                    inputProps={{
                      autoComplete: 'off',
                      autoCapitalize: 'characters',
                    }}
                    sx={{ flex: '1 1 160px' }}
                  />
                  <TextField
                    label="Prüfcode (6 Ziffern)"
                    value={code}
                    onChange={(e) => setCode(e.target.value)}
                    inputProps={{ inputMode: 'numeric', autoComplete: 'off' }}
                    sx={{ flex: '1 1 160px' }}
                  />
                </Stack>
              ) : null}
              <Button
                type="submit"
                variant="outlined"
                size="large"
                disabled={laeuft}
              >
                Karte öffnen
              </Button>
            </Stack>
          </Paper>
        ) : null}

        {fehler ? (
          <Alert severity="error" role="alert">
            {fehler}
          </Alert>
        ) : null}

        {ergebnis ? (
          <Paper
            data-testid="kasse-box"
            sx={{
              p: 3,
              border: 3,
              borderColor: ergebnis.kasse.nichtsExtra
                ? 'success.main'
                : 'warning.main',
            }}
          >
            <Typography variant="overline">Jetzt in die Kasse</Typography>
            <Typography variant="h4" component="p" sx={{ fontWeight: 700 }}>
              {ergebnis.kasse.titel}
            </Typography>
            {ergebnis.kasse.hinweis ? (
              <Typography sx={{ mt: 1, fontSize: 20 }}>
                {ergebnis.kasse.hinweis}
              </Typography>
            ) : null}
            {ergebnis.kasse.hinweis && !ergebnis.kasse.nichtsExtra ? (
              <Typography variant="caption" color="text.secondary">
                Text vom Inhaber („In die Kasse“)
              </Typography>
            ) : null}
            {!ergebnis.kasse.hinweis && !ergebnis.kasse.nichtsExtra ? (
              <Typography sx={{ mt: 1 }} color="text.secondary">
                Für diese Aktion steht noch kein Kassen-Text. Bitte wie
                besprochen buchen.
              </Typography>
            ) : null}
            <Stack
              direction="row"
              spacing={1}
              sx={{ mt: 2 }}
              flexWrap="wrap"
              useFlexGap
            >
              {restUndo > 0 ? (
                <Button
                  variant="outlined"
                  startIcon={<UndoIcon />}
                  onClick={zuruecknehmen}
                  disabled={laeuft}
                >
                  Rückgängig ({restUndo} s)
                </Button>
              ) : null}
              <Button variant="contained" onClick={zuruecksetzen}>
                Nächste Karte
              </Button>
            </Stack>
          </Paper>
        ) : null}

        {karte ? (
          <Paper variant="outlined" sx={{ p: 2 }} data-testid="karte">
            <Stack
              direction="row"
              justifyContent="space-between"
              alignItems="center"
              flexWrap="wrap"
              useFlexGap
              spacing={1}
            >
              <Typography variant="h6" component="h2">
                Karte {karte.kartennummer}
              </Typography>
              {!scanToken ? (
                <Chip
                  color="warning"
                  label="Scan abgelaufen - bitte neu scannen"
                />
              ) : null}
              {!ergebnis ? (
                <Button onClick={zuruecksetzen}>Andere Karte</Button>
              ) : null}
            </Stack>

            {stempelkarte ? (
              <Box sx={{ mt: 2 }}>
                <Typography sx={{ fontWeight: 700 }}>
                  {stempelkarte.name}
                </Typography>
                <Typography>
                  {stempelkarte.stand} von {stempelkarte.stempelZiel} Stempeln ·
                  heute {stempelkarte.heute} von höchstens{' '}
                  {stempelkarte.tageslimit}
                </Typography>
                {stempelkarte.stempelHinweis ? (
                  <Typography variant="body2" color="text.secondary">
                    {stempelkarte.stempelHinweis}
                  </Typography>
                ) : null}
                <Stack
                  direction="row"
                  spacing={1}
                  sx={{ mt: 1.5 }}
                  flexWrap="wrap"
                  useFlexGap
                >
                  {stempelkarte.praemieBereit ? (
                    <Button
                      variant="contained"
                      size="large"
                      disabled={laeuft || !scanToken}
                      onClick={() =>
                        buchen(() =>
                          praemieEinloesen(
                            scanToken as string,
                            stempelkarte.regelId
                          )
                        )
                      }
                      sx={{ minHeight: 56 }}
                    >
                      Prämie einlösen: {stempelkarte.praemie}
                    </Button>
                  ) : (
                    Array.from(
                      { length: Math.min(stempelkarte.erlaubtJetzt, 3) },
                      (_, i) => i + 1
                    ).map((n) => (
                      <Button
                        key={n}
                        variant={n === 1 ? 'contained' : 'outlined'}
                        size="large"
                        disabled={laeuft || !scanToken}
                        onClick={() =>
                          buchen(() =>
                            stempelGeben(
                              scanToken as string,
                              stempelkarte.regelId,
                              n
                            )
                          )
                        }
                        sx={{ minHeight: 56, minWidth: 140 }}
                      >
                        +{n} {n === 1 ? 'Stempel' : 'Stempel'}
                      </Button>
                    ))
                  )}
                  {!stempelkarte.praemieBereit &&
                  stempelkarte.erlaubtJetzt === 0 ? (
                    <Alert severity="info" sx={{ flex: 1 }}>
                      {stempelkarte.heute >= stempelkarte.tageslimit
                        ? `Heute schon ${stempelkarte.heute} Stempel - mehr gibt es morgen.`
                        : 'Die Karte ist voll.'}
                    </Alert>
                  ) : null}
                </Stack>
              </Box>
            ) : (
              <Alert severity="info" sx={{ mt: 2 }}>
                Es ist noch keine Stempelkarte eingerichtet.
              </Alert>
            )}

            {karte.gutscheine.length > 0 ? (
              <Box sx={{ mt: 3 }}>
                <Typography sx={{ fontWeight: 700, mb: 1 }}>
                  Gutscheine
                </Typography>
                <Stack spacing={1}>
                  {karte.gutscheine.map((g) => (
                    <Paper
                      key={g.id}
                      variant="outlined"
                      sx={{
                        p: 1.5,
                        borderWidth: karte.gewaehlterGutschein === g.id ? 3 : 1,
                        borderColor:
                          karte.gewaehlterGutschein === g.id
                            ? '#a02e94'
                            : undefined,
                      }}
                    >
                      <Stack
                        direction="row"
                        justifyContent="space-between"
                        alignItems="center"
                        spacing={1}
                        flexWrap="wrap"
                        useFlexGap
                      >
                        <Box>
                          <Typography sx={{ fontWeight: 700 }}>
                            {g.wert} {g.titel}
                          </Typography>
                          <Typography variant="body2" color="text.secondary">
                            {g.bedingung ? `${g.bedingung} · ` : ''}gültig bis{' '}
                            {datum(g.gueltigBis)}
                          </Typography>
                        </Box>
                        {g.einloesbar ? (
                          <Button
                            variant={
                              karte.gewaehlterGutschein === g.id
                                ? 'contained'
                                : 'outlined'
                            }
                            disabled={laeuft || !scanToken}
                            onClick={() =>
                              buchen(() =>
                                gutscheinEinloesen(scanToken as string, g.id)
                              )
                            }
                          >
                            Einlösen
                          </Button>
                        ) : (
                          <Chip
                            label={
                              g.grund === 'eingeloest'
                                ? `Eingelöst am ${datum(g.eingeloestAm ?? '')}`
                                : g.grund === 'abgelaufen'
                                ? 'Abgelaufen'
                                : g.grund === 'noch_nicht'
                                ? `Ab ${datum(g.gueltigVon ?? '')}`
                                : 'Nicht aktiv'
                            }
                          />
                        )}
                      </Stack>
                    </Paper>
                  ))}
                </Stack>
              </Box>
            ) : null}
          </Paper>
        ) : null}

        <Paper variant="outlined" sx={{ p: 2 }}>
          <Typography variant="h6" component="h2" sx={{ mb: 1 }}>
            Heute an der Theke
          </Typography>
          {heute.length === 0 ? (
            <Typography color="text.secondary">
              Noch keine Buchungen heute.
            </Typography>
          ) : (
            <Box component="ul" sx={{ m: 0, pl: 2.5 }}>
              {heute.slice(0, 20).map((b) => (
                <li
                  key={b.id}
                  style={{
                    textDecoration: b.storniert ? 'line-through' : undefined,
                  }}
                >
                  {uhr(b.am)} · {b.kartennummer} · {b.text}
                  {b.storniert ? ' (zurückgenommen)' : ''}
                  {istInhaber && !b.storniert ? (
                    <Button
                      size="small"
                      disabled={laeuft}
                      onClick={() => void korrigieren(b)}
                      sx={{ ml: 1, py: 0 }}
                      aria-label={`${b.text} auf Karte ${b.kartennummer} zurücknehmen`}
                    >
                      Zurücknehmen
                    </Button>
                  ) : null}
                </li>
              ))}
            </Box>
          )}
        </Paper>
      </Stack>
    </PageLayout>
  )
}

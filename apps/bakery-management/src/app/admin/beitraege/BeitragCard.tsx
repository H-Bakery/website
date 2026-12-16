'use client'

import React, { useState } from 'react'
import {
  Alert,
  Box,
  Button,
  Chip,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Paper,
  Stack,
  TextField,
  Typography,
} from '@mui/material'
import {
  actOnBeitrag,
  confirmKanalGeprueft,
  KANAL_LABELS,
  markBeitragShared,
  STATUS_LABELS,
  updateBeitrag,
  type Beitrag,
  type BeitragAktion,
  type BeitragKanal,
} from '../../../lib/beitraegeApi'
import { shareForStatus, type ShareOutcome } from '../../../lib/beitraegeShare'
import { preorderErrorMessage } from '../../../lib/preordersApi'
import { BeitragVorschau } from './BeitragVorschau'
import { useMedium } from './useMedium'

const BUTTON_SX = { minHeight: 44 } as const

const STATUS_COLOR: Record<
  Beitrag['status'],
  'default' | 'info' | 'warning' | 'success' | 'error'
> = {
  entwurf: 'warning',
  freigegeben: 'info',
  geplant: 'info',
  veroeffentlicht: 'success',
  fehler: 'error',
  verworfen: 'default',
}

const NOT_COPIED =
  'Der Text konnte nicht kopiert werden - bitte aus der Vorschau von Hand kopieren.'

function shareMessage(outcome: ShareOutcome, textKopiert: boolean): string {
  switch (outcome) {
    case 'geteilt':
      return `Geteilt. Wenn der Status steht, unten „Als geteilt markieren“ drücken.${
        textKopiert ? '' : ` ${NOT_COPIED}`
      }`
    case 'abgebrochen':
      return textKopiert
        ? 'Teilen abgebrochen. Der Text ist trotzdem kopiert.'
        : `Teilen abgebrochen. ${NOT_COPIED}`
    case 'heruntergeladen':
      return textKopiert
        ? 'Die Datei wurde heruntergeladen und der Text kopiert. In WhatsApp unter „Status“ beides einfügen.'
        : `Die Datei wurde heruntergeladen. ${NOT_COPIED}`
    case 'kopiert':
      return 'Der Text ist kopiert. In WhatsApp unter „Status“ einfügen.'
    default:
      return 'Teilen und Kopieren sind auf diesem Gerät nicht möglich. Bitte den Text aus der Vorschau von Hand kopieren.'
  }
}

export function formatPlan(iso: string | null): string {
  if (!iso) return 'sofort nach Freigabe'
  return new Date(iso).toLocaleString('de-DE', {
    weekday: 'short',
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'Europe/Berlin',
  })
}

/** ISO → Wert für `<input type="datetime-local">` (Berliner Zeit). */
function toLocalInput(iso: string | null): string {
  if (!iso) return ''
  const parts = new Intl.DateTimeFormat('sv-SE', {
    timeZone: 'Europe/Berlin',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(iso))
  return parts.replace(' ', 'T')
}

/** `YYYY-MM-DDTHH:MM` (Berlin) → ISO. */
function fromLocalInput(value: string): string | null {
  if (!value) return null
  const guess = Date.parse(`${value}:00Z`)
  for (const offset of [120, 60]) {
    const t = new Date(guess - offset * 60000)
    if (toLocalInput(t.toISOString()) === value) return t.toISOString()
  }
  return new Date(guess - 3600000).toISOString()
}

function EditDialog({
  beitrag,
  onClose,
  onSaved,
}: {
  beitrag: Beitrag
  onClose: () => void
  onSaved: (b: Beitrag) => void
}) {
  const [texte, setTexte] = useState<Partial<Record<BeitragKanal, string>>>({
    ...beitrag.texte,
  })
  const [plan, setPlan] = useState(toLocalInput(beitrag.geplantFuer))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const save = async () => {
    setBusy(true)
    setError(null)
    try {
      onSaved(
        await updateBeitrag(beitrag.id, {
          texte,
          geplantFuer: fromLocalInput(plan),
        })
      )
    } catch (err) {
      setError(preorderErrorMessage(err, 'Das Speichern hat nicht geklappt.'))
      setBusy(false)
    }
  }
  return (
    <Dialog open onClose={onClose} fullWidth maxWidth="sm">
      <DialogTitle>Beitrag ändern</DialogTitle>
      <DialogContent>
        <Stack spacing={2} sx={{ pt: 1 }}>
          {beitrag.status !== 'entwurf' && (
            <Alert severity="info">
              Wer den Text ändert, muss den Beitrag danach neu freigeben.
            </Alert>
          )}
          {error && <Alert severity="error">{error}</Alert>}
          {beitrag.kanaele.map((kanal) => (
            <TextField
              key={kanal}
              label={`Text für ${KANAL_LABELS[kanal]}`}
              value={texte[kanal] ?? ''}
              onChange={(e) =>
                setTexte((prev) => ({ ...prev, [kanal]: e.target.value }))
              }
              multiline
              minRows={3}
              fullWidth
              helperText={`${(texte[kanal] ?? '').length} / 2200 Zeichen`}
            />
          ))}
          <TextField
            label="Veröffentlichen am"
            type="datetime-local"
            value={plan}
            onChange={(e) => setPlan(e.target.value)}
            InputLabelProps={{ shrink: true }}
            helperText="Leer: gleich nach der Freigabe."
            fullWidth
          />
        </Stack>
      </DialogContent>
      <DialogActions sx={{ px: 3, pb: 2 }}>
        <Button onClick={onClose} sx={BUTTON_SX}>
          Abbrechen
        </Button>
        <Button
          variant="contained"
          onClick={save}
          disabled={busy}
          sx={BUTTON_SX}
        >
          Speichern
        </Button>
      </DialogActions>
    </Dialog>
  )
}

/** Ein Beitrag: Vorschau, Status, und was die Rolle damit tun darf. */
export function BeitragCard({
  beitrag,
  canApprove,
  canApprovePublic = canApprove,
  onChanged,
}: {
  beitrag: Beitrag
  canApprove: boolean
  /** Darf für Instagram/Facebook freigeben und bestätigen (strengere Liste). */
  canApprovePublic?: boolean
  onChanged: (b: Beitrag) => void
}) {
  const media = useMedium(beitrag.id, beitrag.medien[0])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [info, setInfo] = useState<string | null>(null)
  const [editing, setEditing] = useState(false)

  const run = async (fn: () => Promise<Beitrag>, failure: string) => {
    setBusy(true)
    setError(null)
    try {
      onChanged(await fn())
    } catch (err) {
      setError(preorderErrorMessage(err, failure))
    } finally {
      setBusy(false)
    }
  }
  const act = (action: BeitragAktion, failure: string) =>
    run(() => actOnBeitrag(beitrag.id, action), failure)

  const waShared = beitrag.ergebnisse?.whatsapp?.ok
  const canShareWa =
    canApprove &&
    beitrag.kanaele.includes('whatsapp') &&
    (beitrag.status === 'freigegeben' || beitrag.status === 'fehler') &&
    !waShared

  const share = async () => {
    setInfo(null)
    // Die Datei liegt schon bereit (useMedium): share() muss im Klick laufen.
    const { outcome, textKopiert } = await shareForStatus({
      text: beitrag.texte.whatsapp ?? '',
      file: media.file,
    })
    setInfo(shareMessage(outcome, textKopiert))
  }

  return (
    <Paper
      variant="outlined"
      sx={{ p: 2 }}
      data-testid={`beitrag-card-${beitrag.id}`}
    >
      <Stack spacing={1.5}>
        <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap>
          <Chip label={beitrag.artLabel} size="small" />
          <Chip
            label={STATUS_LABELS[beitrag.status]}
            size="small"
            color={STATUS_COLOR[beitrag.status]}
            data-testid={`beitrag-status-${beitrag.id}`}
          />
          {beitrag.quelle === 'agent' && (
            <Chip
              label="vom Marketing-Assistenten"
              size="small"
              variant="outlined"
            />
          )}
        </Stack>
        <Typography variant="body2" color="text.secondary">
          {beitrag.status === 'veroeffentlicht'
            ? `Veröffentlicht: ${formatPlan(beitrag.veroeffentlichtAm)}`
            : `Geplant: ${formatPlan(beitrag.geplantFuer)}`}
          {beitrag.freigegebenVon
            ? ` · freigegeben von ${beitrag.freigegebenVon}`
            : beitrag.freigabeAutomatisch
            ? ' · ohne Freigabe (Einstellung)'
            : ''}
        </Typography>
        {['entwurf', 'fehler'].includes(beitrag.status) &&
          beitrag.geplantFuer &&
          new Date(beitrag.geplantFuer).getTime() < Date.now() && (
            <Alert
              severity="warning"
              data-testid={`beitrag-vergangen-${beitrag.id}`}
            >
              Die geplante Zeit ist schon vorbei.{' '}
              {Date.now() - new Date(beitrag.geplantFuer).getTime() >
              2 * 3600 * 1000
                ? 'Sie liegt mehr als 2 Stunden zurück: bitte zuerst eine neue Zeit wählen („Text oder Zeit ändern“).'
                : 'Nach der Freigabe wird der Beitrag sofort veröffentlicht.'}
            </Alert>
          )}
        {media.failed && (
          <Alert severity="warning">Das Bild oder Video lädt nicht.</Alert>
        )}
        <BeitragVorschau beitrag={beitrag} mediaUrl={media.url} />
        {beitrag.ergebnisse && (
          <Box component="ul" sx={{ m: 0, pl: 2.5 }}>
            {[
              ...beitrag.kanaele,
              // abgewählte Kanäle mit unklarem Ausgang bleiben sichtbar
              ...(Object.keys(beitrag.ergebnisse) as BeitragKanal[]).filter(
                (k) =>
                  !beitrag.kanaele.includes(k) &&
                  beitrag.ergebnisse?.[k] &&
                  !beitrag.ergebnisse[k]?.ok &&
                  (beitrag.ergebnisse[k]?.unsicher ||
                    beitrag.ergebnisse[k]?.zustand?.unsicher)
              ),
            ].map((kanal) => {
              const r = beitrag.ergebnisse?.[kanal]
              if (!r) return null
              const abgewaehlt = !beitrag.kanaele.includes(kanal)
              const oeffentlich = kanal === 'instagram' || kanal === 'facebook'
              const mayConfirm = oeffentlich ? canApprovePublic : canApprove
              return (
                <li key={kanal}>
                  <Typography variant="body2">
                    {KANAL_LABELS[kanal]}
                    {abgewaehlt ? ' (abgewählt)' : ''}:{' '}
                    {r.ok
                      ? r.manuell
                        ? 'von Hand geteilt'
                        : 'veröffentlicht'
                      : r.uebersprungen
                      ? 'übersprungen (Kanal aus)'
                      : 'fehlgeschlagen'}
                  </Typography>
                  {!r.ok &&
                    (r.unsicher || r.warnung || r.zustand?.unsicher) && (
                      <Alert
                        severity="warning"
                        sx={{ mt: 0.5 }}
                        action={
                          mayConfirm ? (
                            <Button
                              color="inherit"
                              size="small"
                              disabled={busy}
                              onClick={() =>
                                run(
                                  () => confirmKanalGeprueft(beitrag.id, kanal),
                                  'Die Bestätigung hat nicht geklappt.'
                                )
                              }
                            >
                              Geprüft – nicht veröffentlicht
                            </Button>
                          ) : undefined
                        }
                      >
                        {r.warnung ??
                          'Möglicherweise schon veröffentlicht – bitte auf Instagram/Facebook prüfen.'}
                      </Alert>
                    )}
                </li>
              )
            })}
          </Box>
        )}
        {beitrag.fehler && <Alert severity="error">{beitrag.fehler}</Alert>}
        {error && <Alert severity="error">{error}</Alert>}
        {info && <Alert severity="info">{info}</Alert>}
        {canApprove ? (
          <Stack
            direction={{ xs: 'column', sm: 'row' }}
            spacing={1}
            flexWrap="wrap"
            useFlexGap
          >
            {beitrag.status === 'entwurf' && (
              <Button
                variant="contained"
                disabled={busy}
                onClick={() =>
                  act('freigeben', 'Die Freigabe hat nicht geklappt.')
                }
                sx={BUTTON_SX}
              >
                Freigeben
              </Button>
            )}
            {beitrag.status === 'fehler' && (
              <Button
                variant="contained"
                disabled={busy}
                onClick={() =>
                  act('erneut', 'Der neue Versuch hat nicht geklappt.')
                }
                sx={BUTTON_SX}
              >
                Erneut versuchen
              </Button>
            )}
            {beitrag.status === 'freigegeben' && (
              <Button
                disabled={busy}
                onClick={() =>
                  act('zurueckziehen', 'Das Zurückziehen hat nicht geklappt.')
                }
                sx={BUTTON_SX}
              >
                Freigabe zurückziehen
              </Button>
            )}
            {['entwurf', 'freigegeben', 'fehler'].includes(beitrag.status) && (
              <Button
                disabled={busy}
                onClick={() => setEditing(true)}
                sx={BUTTON_SX}
              >
                Text oder Zeit ändern
              </Button>
            )}
            {canShareWa && (
              <Button
                variant="outlined"
                disabled={
                  busy ||
                  (beitrag.medien.length > 0 && !media.file && !media.failed)
                }
                onClick={share}
                sx={BUTTON_SX}
              >
                Für WhatsApp-Status teilen
              </Button>
            )}
            {canShareWa && (
              <Button
                disabled={busy}
                onClick={() =>
                  run(
                    () => markBeitragShared(beitrag.id, 'whatsapp'),
                    'Das Markieren hat nicht geklappt.'
                  )
                }
                sx={BUTTON_SX}
              >
                Als geteilt markieren
              </Button>
            )}
            {['entwurf', 'freigegeben', 'fehler'].includes(beitrag.status) && (
              <Button
                color="error"
                disabled={busy}
                onClick={() =>
                  act('verwerfen', 'Das Verwerfen hat nicht geklappt.')
                }
                sx={BUTTON_SX}
              >
                Verwerfen
              </Button>
            )}
          </Stack>
        ) : (
          beitrag.status === 'entwurf' && (
            <Typography variant="body2" color="text.secondary">
              Diese Rolle darf Beiträge nicht freigeben.
            </Typography>
          )
        )}
      </Stack>
      {editing && (
        <EditDialog
          beitrag={beitrag}
          onClose={() => setEditing(false)}
          onSaved={(b) => {
            setEditing(false)
            onChanged(b)
          }}
        />
      )}
    </Paper>
  )
}

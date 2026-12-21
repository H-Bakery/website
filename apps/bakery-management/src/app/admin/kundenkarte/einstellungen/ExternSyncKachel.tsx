'use client'
import React, { useCallback, useEffect, useState } from 'react'
import {
  Alert,
  Box,
  Button,
  Chip,
  Paper,
  Stack,
  Typography,
} from '@mui/material'
import {
  externSyncJetzt,
  externSyncStatusLaden,
  type ExternSyncStatus,
} from '../../../../lib/externSyncApi'

function zeit(iso: string | null | undefined): string {
  if (!iso) return '–'
  return new Date(iso).toLocaleString('de-DE', {
    dateStyle: 'short',
    timeStyle: 'short',
    timeZone: 'Europe/Berlin',
  })
}

/**
 * Kachel „Online-Bestellungen“ (TASK-111, Design §8.3): Stand des Abgleichs mit
 * dem öffentlichen Server, Wartende und Ereignisse der letzten Tage. Nur für
 * den Inhaber. Ohne `EXTERN_SYNC=an` erscheint nichts - die Seite bleibt wie
 * zuvor. Keine Kundendaten.
 */
export default function ExternSyncKachel() {
  const [status, setStatus] = useState<ExternSyncStatus | null>(null)
  const [laeuft, setLaeuft] = useState(false)
  const [fehler, setFehler] = useState<string | null>(null)

  const laden = useCallback(() => {
    externSyncStatusLaden().then(setStatus, () => setStatus(null))
  }, [])
  useEffect(laden, [laden])

  if (!status?.aktiv) return null

  const jetzt = () => {
    setLaeuft(true)
    setFehler(null)
    externSyncJetzt()
      .then((r) => {
        if (r && r.ok === false) {
          setFehler(
            'Der Abgleich ist gerade fehlgeschlagen - Näheres steht oben beim letzten Lauf.'
          )
        }
        laden()
      })
      .catch(() => setFehler('Der Abgleich konnte nicht angestoßen werden.'))
      .finally(() => setLaeuft(false))
  }
  const ereignisse = (status.ereignisse ?? []).reduce(
    (summe, tag) => ({
      eingangVoll: summe.eingangVoll + tag.eingang_voll,
      heuteNichtOnline: summe.heuteNichtOnline + tag.heute_nicht_online,
      nichtBereit: summe.nichtBereit + tag.nicht_bereit,
      signatur: summe.signatur + tag.signatur_abgewiesen,
    }),
    { eingangVoll: 0, heuteNichtOnline: 0, nichtBereit: 0, signatur: 0 }
  )

  return (
    <Paper variant="outlined" sx={{ p: 2 }} data-testid="extern-sync-kachel">
      <Stack
        direction="row"
        justifyContent="space-between"
        alignItems="center"
        spacing={1}
      >
        <Typography variant="h6" component="h2">
          Online-Bestellungen
        </Typography>
        <Chip
          size="small"
          label={status.gestoert ? 'Gestört' : 'In Ordnung'}
          color={status.gestoert ? 'warning' : 'success'}
        />
      </Stack>
      <Typography variant="body2" color="text.secondary">
        Abgleich mit dem öffentlichen Server (Kunden-App und Bestellungen) -
        ohne Kundendaten
      </Typography>
      {status.hinweis ? (
        <Alert severity="warning" sx={{ mt: 1.5 }}>
          {status.hinweis}
        </Alert>
      ) : null}
      {status.letzterFehler ? (
        <Alert severity="error" sx={{ mt: 1.5 }}>
          Letzter Lauf fehlgeschlagen ({zeit(status.letzterFehler.at)}):{' '}
          {status.letzterFehler.text}
        </Alert>
      ) : null}
      {(status.alarme ?? []).map((a) => (
        <Alert key={a.code} severity="warning" sx={{ mt: 1.5 }}>
          {a.text}
        </Alert>
      ))}
      {fehler ? (
        <Alert severity="error" sx={{ mt: 1.5 }}>
          {fehler}
        </Alert>
      ) : null}
      <Box
        component="dl"
        sx={{
          display: 'grid',
          gridTemplateColumns: 'auto 1fr',
          columnGap: 3,
          rowGap: 0.5,
          mt: 1.5,
          '& dd': { m: 0, fontWeight: 700 },
        }}
      >
        <dt>Letzter Abgleich</dt>
        <dd>{zeit(status.letzterErfolg)}</dd>
        <dt>Wartend auf dem Server</dt>
        <dd>
          {status.wartend
            ? `${status.wartend.bestellungen} Bestellungen, ${status.wartend.karten} Karten`
            : '–'}
        </dd>
        {status.vm ? (
          <>
            <dt>Freier Platz auf dem Server</dt>
            <dd>{status.vm.freierPlatzMb} MB</dd>
          </>
        ) : null}
        {status.kartenKonflikte ? (
          <>
            <dt>Karten mit Nummernkonflikt</dt>
            <dd>{status.kartenKonflikte}</dd>
          </>
        ) : null}
        <dt>Ereignisse (7 Tage)</dt>
        <dd>
          {ereignisse.eingangVoll} Eingang voll, {ereignisse.heuteNichtOnline}{' '}
          „heute nicht online“, {ereignisse.nichtBereit} „nicht bereit“,{' '}
          {ereignisse.signatur} abgewiesene Signaturen
        </dd>
      </Box>
      {status.kartenKonflikte ? (
        <Typography variant="body2" color="text.secondary" sx={{ mt: 1 }}>
          Bei einem Nummernkonflikt ruhen Bestellungen und Stände dieser Karte,
          und die Theke scannt sie nicht. Der Eintrag fällt weg, sobald der
          öffentliche Server die Nummer 7 Tage lang nicht mehr anbietet.
        </Typography>
      ) : null}
      <Button sx={{ mt: 1 }} onClick={jetzt} disabled={laeuft}>
        Jetzt abgleichen
      </Button>
    </Paper>
  )
}

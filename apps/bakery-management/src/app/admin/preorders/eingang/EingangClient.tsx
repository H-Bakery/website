'use client'

import React, { useCallback, useEffect, useState } from 'react'
import NextLink from 'next/link'
import {
  Alert,
  Box,
  Button,
  Chip,
  Paper,
  Stack,
  Typography,
} from '@mui/material'
import { PreordersPageLayout } from '../PreordersPageLayout'
import {
  EmptyState,
  ErrorState,
  LoadingState,
} from '../../../../components/layout'
import {
  discardInboxEntry,
  formatAgo,
  listInbox,
  type InboxEntry,
} from '../../../../lib/eingangApi'
import { preorderErrorMessage } from '../../../../lib/preordersApi'
import { formatDateWithWeekday } from '../../../../lib/preordersTypes'

/** Wie oft die Liste von selbst nachlädt. */
export const INBOX_REFRESH_MS = 60_000

function pickupLabel(entry: InboxEntry): string {
  const order = entry.order
  if (!order?.pickupDate) return 'Abholtag unklar'
  return `${formatDateWithWeekday(order.pickupDate)}${
    order.pickupTime ? `, ${order.pickupTime} Uhr` : ''
  }`
}

function EntryCard({
  entry,
  now,
  onDiscarded,
}: {
  entry: InboxEntry
  now: number
  onDiscarded: () => void
}) {
  const [confirming, setConfirming] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const order = entry.order
  const name = order?.name || entry.pushName || 'Name unbekannt'
  const unmatched = order
    ? order.items.filter((item) => item.match.status !== 'matched').length
    : 0

  const discard = async () => {
    setBusy(true)
    setError(null)
    try {
      await discardInboxEntry(entry.id)
      onDiscarded()
    } catch (err) {
      setError(preorderErrorMessage(err, 'Das Verwerfen ist fehlgeschlagen.'))
      setBusy(false)
    }
  }

  return (
    <Paper
      variant="outlined"
      sx={{ p: 2 }}
      data-testid="eingang-entry"
      aria-label={`WhatsApp-Bestellung ${entry.reference} von ${name}`}
    >
      <Stack spacing={1.5}>
        <Stack
          direction="row"
          spacing={1}
          alignItems="flex-start"
          justifyContent="space-between"
          flexWrap="wrap"
          useFlexGap
        >
          <Box sx={{ minWidth: 0 }}>
            <Typography
              variant="h3"
              component="h2"
              sx={{ wordBreak: 'break-word' }}
            >
              {name}
            </Typography>
            <Typography color="text.secondary">
              {entry.reference} · {formatAgo(entry.receivedAt, now)}
            </Typography>
          </Box>
          {entry.attention && (
            <Chip
              color="warning"
              label={
                unmatched > 0 ? `${unmatched} nicht zugeordnet` : 'Bitte prüfen'
              }
              sx={{ minHeight: 32 }}
            />
          )}
        </Stack>
        <Typography>
          {pickupLabel(entry)} · {order?.items.length ?? 0}{' '}
          {order?.items.length === 1 ? 'Position' : 'Positionen'}
        </Typography>
        {error && <Alert severity="error">{error}</Alert>}
        <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1}>
          <Button
            component={NextLink}
            href={`/admin/preorders/neu?eingang=${entry.id}`}
            variant="contained"
            sx={{ minHeight: 48 }}
          >
            Übernehmen
          </Button>
          {confirming ? (
            <>
              <Button
                color="error"
                variant="contained"
                onClick={discard}
                disabled={busy}
                sx={{ minHeight: 48 }}
              >
                Ja, verwerfen
              </Button>
              <Button
                onClick={() => setConfirming(false)}
                disabled={busy}
                sx={{ minHeight: 48 }}
              >
                Abbrechen
              </Button>
            </>
          ) : (
            <Button
              variant="outlined"
              color="inherit"
              onClick={() => setConfirming(true)}
              sx={{ minHeight: 48 }}
            >
              Verwerfen
            </Button>
          )}
        </Stack>
      </Stack>
    </Paper>
  )
}

/**
 * Offene WhatsApp-Bestellungen. „Übernehmen“ öffnet die Erfassungsmaske
 * vorausgefüllt - erst dort, mit „Speichern“, entsteht die Vorbestellung.
 * Bis dahin zählen die Einträge nirgends (nicht im Backzettel).
 */
export default function EingangClient() {
  const [entries, setEntries] = useState<InboxEntry[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [now, setNow] = useState(() => Date.now())

  const load = useCallback(() => {
    listInbox('neu').then(
      (list) => {
        setEntries(list)
        setError(null)
        setNow(Date.now())
      },
      (err) =>
        setError(
          preorderErrorMessage(
            err,
            'Der WhatsApp-Eingang konnte nicht geladen werden.'
          )
        )
    )
  }, [])

  useEffect(() => {
    load()
    const timer = window.setInterval(load, INBOX_REFRESH_MS)
    return () => window.clearInterval(timer)
  }, [load])

  return (
    <PreordersPageLayout
      title="WhatsApp-Eingang"
      subtitle="Bestellungen aus dem Warenkorb der Website, noch nicht gespeichert"
    >
      {error && !entries ? (
        <ErrorState message={error} onRetry={load} />
      ) : !entries ? (
        <LoadingState label="Eingang wird geladen …" />
      ) : entries.length === 0 ? (
        <EmptyState
          title="Nichts offen"
          description="Neue WhatsApp-Bestellungen erscheinen hier von selbst."
        />
      ) : (
        <Stack spacing={1.5}>
          {error && <Alert severity="warning">{error}</Alert>}
          <Typography variant="body2" color="text.secondary">
            „Übernehmen“ öffnet die Erfassungsmaske vorausgefüllt. Erst mit
            „Vorbestellung speichern“ zählt die Bestellung - die Bestätigung an
            die Kundschaft schreibt ihr weiter von Hand im WhatsApp.
          </Typography>
          {entries.map((entry) => (
            <EntryCard
              key={entry.id}
              entry={entry}
              now={now}
              onDiscarded={() =>
                setEntries(
                  (list) => list?.filter((e) => e.id !== entry.id) ?? []
                )
              }
            />
          ))}
        </Stack>
      )}
    </PreordersPageLayout>
  )
}

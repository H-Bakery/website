'use client'

import React, { useEffect, useRef, useState } from 'react'
import NextLink from 'next/link'
import {
  Alert,
  Button,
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
  AddCircleOutline as NewIcon,
  CheckCircle as DoneIcon,
} from '@mui/icons-material'
import PreorderForm from '../PreorderForm'
import { ErrorState, LoadingState } from '../../../../components/layout'
import {
  getInboxEntry,
  sendInboxText,
  type InboxEntry,
} from '../../../../lib/eingangApi'
import {
  blockReasonText,
  buildConfirmationText,
} from '../../../../lib/eingangAntwort'
import { SELLER } from '../../../../lib/seller'
import type { PrefillSource } from '../../../../lib/eingangPrefill'
import { preorderErrorMessage } from '../../../../lib/preordersApi'
import ItemsSummary from '../../../../components/preorders/ItemsSummary'
import { PageLayout } from '../../../../components/layout'
import {
  formatCurrency,
  formatDateWithWeekday,
  formatPickupPlace,
  type Preorder,
} from '../../../../lib/preordersTypes'

export interface PreorderEntryClientProps {
  initialDate?: string
  initialPickupPointId?: string
  /** Eintrag des WhatsApp-Eingangs, aus dem die Maske vorbelegt wird. */
  inboxId?: number
}

/**
 * P1: Vorbestellung erfassen. Nach dem Speichern steht der Code groß da (für
 * den Abholzettel oder zum Durchsagen am Telefon) und „Nächste Bestellung“ -
 * Enter genügt, der Knopf hat den Fokus. Keine zusätzliche Snackbar mehr: sie
 * wiederholte Meldung und Knopf der Karte (UI-Runde 2).
 */
export default function PreorderEntryClient({
  initialDate,
  initialPickupPointId,
  inboxId,
}: PreorderEntryClientProps) {
  const [saved, setSaved] = useState<Preorder | null>(null)
  // Neuer Schlüssel = frische Maske (alle Felder leer, Fokus auf Name).
  const [formKey, setFormKey] = useState(0)
  const nextRef = useRef<HTMLButtonElement>(null)
  // TASK-093: der Eintrag des Eingangs, bevor die Maske öffnet.
  const [source, setSource] = useState<PrefillSource | null>(null)
  const [sourceError, setSourceError] = useState<string | null>(null)
  const [sourceTry, setSourceTry] = useState(0)
  const waiting = inboxId !== undefined && !source && !sourceError
  // TASK-094: „Bestätigung an den Kunden senden?“ nach dem Speichern
  const [reply, setReply] = useState<InboxEntry | null>(null)
  const [dialogOpen, setDialogOpen] = useState(false)
  const [confirmText, setConfirmText] = useState('')
  const [sending, setSending] = useState(false)
  const [sendError, setSendError] = useState<string | null>(null)
  const [sentNote, setSentNote] = useState<string | null>(null)

  const handleSaved = (preorder: Preorder) => {
    setSaved(preorder)
    setReply(null)
    setSentNote(null)
    setSendError(null)
    const linked = source?.inboxId
    if (!linked) return
    getInboxEntry(linked).then(
      (entry) => {
        setReply(entry)
        if (entry.whatsapp?.canSend) {
          setConfirmText(
            buildConfirmationText({
              shopName: SELLER.name,
              reference: entry.reference,
              pickupDate: preorder.pickupDate,
              pickupTime: preorder.pickupTime,
              items: preorder.items,
            })
          )
          setDialogOpen(true)
        }
      },
      () => undefined // ohne den Eintrag gibt es nur keine Rückfrage - gespeichert ist es
    )
  }

  const sendConfirmation = async () => {
    if (!reply) return
    setSending(true)
    setSendError(null)
    try {
      await sendInboxText(reply.id, 'bestaetigung', confirmText)
      setDialogOpen(false)
      setSentNote('Die Bestätigung wird an die Kundschaft gesendet.')
    } catch (err) {
      setSendError(
        preorderErrorMessage(
          err,
          'Die Bestätigung konnte nicht gesendet werden.'
        )
      )
    } finally {
      setSending(false)
    }
  }

  useEffect(() => {
    if (inboxId === undefined) return
    let active = true
    getInboxEntry(inboxId).then(
      (entry) => {
        if (!active) return
        if (entry.status !== 'neu' || !entry.order) {
          setSourceError(
            entry.status === 'uebernommen'
              ? 'Diese WhatsApp-Bestellung ist schon als Vorbestellung übernommen.'
              : 'Diese WhatsApp-Bestellung ist nicht mehr offen (verworfen oder abgelaufen).'
          )
          return
        }
        setSource({
          inboxId: entry.id,
          order: entry.order,
          reference: entry.reference,
          phone: entry.phone,
          rawText: entry.rawText,
          ...(entry.ki ? { ki: true, kontext: entry.kontext ?? [] } : {}),
          ...(entry.app ? { app: true } : {}),
        })
      },
      (err) => {
        if (active) {
          setSourceError(
            preorderErrorMessage(
              err,
              'Der WhatsApp-Eingang konnte nicht geladen werden.'
            )
          )
        }
      }
    )
    return () => {
      active = false
    }
  }, [inboxId, sourceTry])

  useEffect(() => {
    if (saved) nextRef.current?.focus()
  }, [saved])

  const next = () => {
    setSaved(null)
    setReply(null)
    setDialogOpen(false)
    setSentNote(null)
    setFormKey((k) => k + 1)
  }

  return (
    <PageLayout
      title="Neue Vorbestellung"
      back={{ href: '/admin/preorders', label: 'Alle Vorbestellungen' }}
    >
      {waiting ? (
        <LoadingState label="WhatsApp-Bestellung wird geladen …" />
      ) : sourceError ? (
        <ErrorState
          message={sourceError}
          onRetry={() => {
            setSourceError(null)
            setSourceTry((n) => n + 1)
          }}
        />
      ) : saved ? (
        <Paper
          sx={{ p: { xs: 2, sm: 4 }, textAlign: 'center' }}
          data-testid="preorder-saved"
        >
          <DoneIcon color="success" sx={{ fontSize: 56 }} />
          <Typography variant="h2" sx={{ mt: 1 }}>
            Gespeichert
          </Typography>
          <Typography
            component="p"
            sx={{
              fontSize: { xs: '1.6rem', sm: '2.25rem' },
              fontWeight: 700,
              fontFamily: 'monospace',
              letterSpacing: 1,
              my: 1,
              wordBreak: 'break-all',
            }}
            aria-label={`Code ${saved.code}`}
          >
            {saved.code}
          </Typography>
          <Typography>
            {saved.customerName} · {formatDateWithWeekday(saved.pickupDate)} ·{' '}
            {formatPickupPlace(saved)}
          </Typography>
          <Typography
            color="text.secondary"
            component="div"
            sx={{ mt: 0.5, display: 'inline-block', textAlign: 'left' }}
          >
            <ItemsSummary items={saved.items} max={4} />
          </Typography>
          <Typography sx={{ mt: 0.5, fontWeight: 600 }}>
            {formatCurrency(saved.total)} ·{' '}
            {saved.paid ? 'bezahlt' : 'noch nicht bezahlt'}
          </Typography>
          {saved.afterDeadline && (
            <Alert severity="info" sx={{ mt: 2, textAlign: 'left' }}>
              Nach dem Bestellschluss der Sammelstelle erfasst - bitte mit der
              Backstube abstimmen.
            </Alert>
          )}
          {sentNote && (
            <Alert severity="success" sx={{ mt: 2, textAlign: 'left' }}>
              {sentNote}
            </Alert>
          )}
          {reply?.whatsapp &&
            !reply.whatsapp.canSend &&
            reply.whatsapp.reason && (
              <Alert
                severity="info"
                sx={{ mt: 2, textAlign: 'left' }}
                data-testid="preorder-no-confirmation"
              >
                Keine Bestätigung per WhatsApp möglich:{' '}
                {blockReasonText(reply.whatsapp.reason)}
              </Alert>
            )}
          {reply?.whatsapp?.canSend && !dialogOpen && !sentNote && (
            <Button sx={{ mt: 2 }} onClick={() => setDialogOpen(true)}>
              Bestätigung an den Kunden senden
            </Button>
          )}
          <Stack
            direction={{ xs: 'column', sm: 'row' }}
            spacing={1.5}
            justifyContent="center"
            sx={{ mt: 3 }}
          >
            <Button
              ref={nextRef}
              variant="contained"
              size="large"
              startIcon={<NewIcon />}
              onClick={next}
              sx={{ minHeight: 52, px: 3 }}
            >
              Nächste Bestellung
            </Button>
            <Button
              component={NextLink}
              href={`/admin/preorders/${saved.id}`}
              variant="outlined"
              size="large"
              sx={{ minHeight: 52 }}
            >
              Bestellung öffnen
            </Button>
          </Stack>
        </Paper>
      ) : (
        <PreorderForm
          key={formKey}
          initialDate={formKey === 0 ? initialDate : undefined}
          initialPickupPointId={
            formKey === 0 ? initialPickupPointId : undefined
          }
          source={formKey === 0 ? source ?? undefined : undefined}
          onSaved={handleSaved}
        />
      )}
      <Dialog
        open={dialogOpen}
        onClose={() => !sending && setDialogOpen(false)}
        fullWidth
        maxWidth="sm"
        aria-labelledby="confirm-title"
      >
        <DialogTitle id="confirm-title">
          Bestätigung an den Kunden senden?
        </DialogTitle>
        <DialogContent>
          <Stack spacing={1.5} sx={{ pt: 1 }}>
            <Typography variant="body2" color="text.secondary">
              Dieser Text geht per WhatsApp an die Kundschaft. Ihr könnt ihn
              vorher ändern.
            </Typography>
            {sendError && <Alert severity="error">{sendError}</Alert>}
            <TextField
              label="Text an die Kundschaft"
              value={confirmText}
              onChange={(event) => setConfirmText(event.target.value)}
              multiline
              minRows={8}
              fullWidth
              helperText={`${confirmText.length} / 1000 Zeichen - ohne Links`}
              inputProps={{ maxLength: 1000 }}
            />
          </Stack>
        </DialogContent>
        <DialogActions sx={{ p: 2, gap: 1 }}>
          <Button
            onClick={() => setDialogOpen(false)}
            disabled={sending}
            sx={{ minHeight: 48 }}
          >
            Nicht senden
          </Button>
          <Button
            variant="contained"
            onClick={sendConfirmation}
            disabled={sending || confirmText.trim() === ''}
            sx={{ minHeight: 48 }}
          >
            Senden
          </Button>
        </DialogActions>
      </Dialog>
    </PageLayout>
  )
}

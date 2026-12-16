'use client'

import React, { useCallback, useEffect, useState } from 'react'
import {
  Alert,
  Button,
  Chip,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  FormControlLabel,
  MenuItem,
  Stack,
  Switch,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  TextField,
  Typography,
} from '@mui/material'
import { Add as AddIcon } from '@mui/icons-material'
import {
  EmptyState,
  ErrorState,
  LoadingState,
  PageLayout,
  SectionTabs,
  PageSection,
} from '../../../components/layout'
import {
  assignInvoice,
  createKunde,
  getKunde,
  inviteZugang,
  KUNDE_ART_LABELS,
  kundenErrorMessage,
  listAnfragen,
  listKunden,
  removeZugang,
  setZugangGesperrt,
  uebernehmen,
  unassignInvoice,
  updateKunde,
  verwerfen,
  type Einladung,
  type KundeArt,
  type KundeDetail,
  type KundeInput,
  type KundeListItem,
  type PortalAnfrage,
} from '../../../lib/geschaeftskundenApi'
import {
  formatEuro,
  formatInvoiceDate,
  listInvoices,
  type InvoiceListItem,
} from '../../../lib/invoicesApi'
import { RECHNUNGEN_TABS } from '../navigationTabs'

const euro = (value: number) => formatEuro(Math.round(value * 100))

/**
 * Partnerportal: oben die Anfragen, die Partner im Portal gestellt haben (sie
 * zählen nirgends, bis „Übernehmen“ eine Vorbestellung daraus macht), darunter
 * die Geschäftskunden. Funktional, ohne Feinschliff (Design folgt separat).
 */
export default function GeschaeftskundenClient() {
  const [anfragen, setAnfragen] = useState<PortalAnfrage[] | null>(null)
  const [kunden, setKunden] = useState<KundeListItem[] | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [editing, setEditing] = useState<number | 'neu' | null>(null)
  const [rejecting, setRejecting] = useState<PortalAnfrage | null>(null)

  const load = useCallback(async () => {
    setLoadError(null)
    try {
      const [a, k] = await Promise.all([listAnfragen('neu'), listKunden()])
      setAnfragen(a)
      setKunden(k)
    } catch (err) {
      setLoadError(
        kundenErrorMessage(err, 'Die Daten konnten nicht geladen werden.')
      )
    }
  }, [])
  useEffect(() => {
    load()
  }, [load])

  const adopt = async (anfrage: PortalAnfrage) => {
    setError(null)
    setNotice(null)
    try {
      const done = await uebernehmen(anfrage.id)
      setNotice(
        `Übernommen: Vorbestellung ${done.preorderCode ?? ''} für ${
          anfrage.geschaeftskunde ?? 'den Kunden'
        }.`
      )
      await load()
    } catch (err) {
      setError(
        kundenErrorMessage(err, 'Die Anfrage konnte nicht übernommen werden.')
      )
    }
  }

  return (
    <PageLayout
      title="Partnerportal"
      subtitle="Geschäftskunden, Zugänge und Anfragen"
      tabs={
        <SectionTabs tabs={RECHNUNGEN_TABS} ariaLabel="Rechnungen-Reiter" />
      }
      actions={
        <Button
          variant="contained"
          startIcon={<AddIcon />}
          onClick={() => setEditing('neu')}
        >
          Neuer Geschäftskunde
        </Button>
      }
    >
      {notice && (
        <Alert severity="success" onClose={() => setNotice(null)}>
          {notice}
        </Alert>
      )}
      {error && (
        <Alert severity="error" onClose={() => setError(null)}>
          {error}
        </Alert>
      )}
      {loadError ? (
        <ErrorState message={loadError} onRetry={load} />
      ) : anfragen === null || kunden === null ? (
        <LoadingState label="Wird geladen …" />
      ) : (
        <>
          <PageSection title="Anfragen aus dem Portal">
            {anfragen.length === 0 ? (
              <EmptyState
                title="Keine offenen Anfragen."
                description="Bestellt ein Partner im Portal, erscheint die Anfrage hier. Sie zählt erst, wenn Sie sie übernehmen."
                data-testid="anfragen-empty"
              />
            ) : (
              <TableContainer>
                <Table aria-label="Offene Anfragen">
                  <TableHead>
                    <TableRow>
                      <TableCell>Kunde</TableCell>
                      <TableCell>Abholung</TableCell>
                      <TableCell>Positionen</TableCell>
                      <TableCell align="right">Summe</TableCell>
                      <TableCell />
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    {anfragen.map((a) => (
                      <TableRow key={a.id}>
                        <TableCell>
                          {a.geschaeftskunde}
                          <Typography variant="caption" display="block">
                            {a.reference}
                          </Typography>
                        </TableCell>
                        <TableCell>
                          {formatInvoiceDate(a.pickupDate)}
                          {a.pickupTime ? `, ${a.pickupTime} Uhr` : ''}
                        </TableCell>
                        <TableCell>
                          {a.items
                            .map((i) => `${i.quantity} × ${i.name}`)
                            .join(', ')}
                          {a.note ? (
                            <Typography variant="caption" display="block">
                              Anmerkung: {a.note}
                            </Typography>
                          ) : null}
                        </TableCell>
                        <TableCell align="right">{euro(a.total)}</TableCell>
                        <TableCell align="right">
                          <Stack
                            direction="row"
                            spacing={1}
                            justifyContent="flex-end"
                          >
                            <Button
                              size="small"
                              variant="contained"
                              onClick={() => adopt(a)}
                            >
                              Übernehmen
                            </Button>
                            <Button
                              size="small"
                              onClick={() => setRejecting(a)}
                            >
                              Verwerfen
                            </Button>
                          </Stack>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </TableContainer>
            )}
          </PageSection>

          <PageSection title="Geschäftskunden" disablePadding>
            {kunden.length === 0 ? (
              <EmptyState
                title="Noch keine Geschäftskunden."
                description="Legen Sie einen Geschäftskunden an und laden Sie dann eine Ansprechperson ein."
                data-testid="kunden-empty"
              />
            ) : (
              <TableContainer>
                <Table aria-label="Geschäftskunden">
                  <TableHead>
                    <TableRow>
                      <TableCell>Name</TableCell>
                      <TableCell>Art</TableCell>
                      <TableCell align="right">Zugänge</TableCell>
                      <TableCell align="right">Offene Anfragen</TableCell>
                      <TableCell>Status</TableCell>
                      <TableCell />
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    {kunden.map((k) => (
                      <TableRow key={k.id} hover>
                        <TableCell sx={{ fontWeight: 600 }}>{k.name}</TableCell>
                        <TableCell>{k.artLabel}</TableCell>
                        <TableCell align="right">{k.zugaenge}</TableCell>
                        <TableCell align="right">{k.openRequests}</TableCell>
                        <TableCell>
                          <Chip
                            size="small"
                            label={k.active ? 'aktiv' : 'inaktiv'}
                            color={k.active ? 'success' : 'default'}
                          />
                        </TableCell>
                        <TableCell align="right">
                          <Button size="small" onClick={() => setEditing(k.id)}>
                            Öffnen
                          </Button>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </TableContainer>
            )}
          </PageSection>
        </>
      )}

      {editing !== null && (
        <KundeDialog
          id={editing}
          onClose={() => setEditing(null)}
          onChanged={load}
        />
      )}
      {rejecting && (
        <RejectDialog
          anfrage={rejecting}
          onClose={() => setRejecting(null)}
          onDone={async () => {
            setRejecting(null)
            await load()
          }}
        />
      )}
    </PageLayout>
  )
}

function RejectDialog(props: {
  anfrage: PortalAnfrage
  onClose: () => void
  onDone: () => Promise<void>
}) {
  const [reason, setReason] = useState('')
  const [error, setError] = useState<string | null>(null)
  return (
    <Dialog open onClose={props.onClose} fullWidth maxWidth="sm">
      <DialogTitle>Anfrage verwerfen</DialogTitle>
      <DialogContent>
        <Typography gutterBottom>
          {props.anfrage.geschaeftskunde} · {props.anfrage.reference}
        </Typography>
        <TextField
          label="Grund (sieht der Partner)"
          fullWidth
          multiline
          inputProps={{ maxLength: 300 }}
          value={reason}
          onChange={(e) => setReason(e.target.value)}
        />
        {error && <Alert severity="error">{error}</Alert>}
      </DialogContent>
      <DialogActions>
        <Button onClick={props.onClose}>Abbrechen</Button>
        <Button
          variant="contained"
          onClick={async () => {
            try {
              await verwerfen(props.anfrage.id, reason)
              await props.onDone()
            } catch (err) {
              setError(
                kundenErrorMessage(err, 'Das Verwerfen ist fehlgeschlagen.')
              )
            }
          }}
        >
          Verwerfen
        </Button>
      </DialogActions>
    </Dialog>
  )
}

const EMPTY: KundeInput = {
  name: '',
  art: 'sonstige',
  contactName: '',
  email: '',
  phone: '',
  street: '',
  zip: '',
  city: '',
  notes: '',
  active: true,
}

function KundeDialog(props: {
  id: number | 'neu'
  onClose: () => void
  onChanged: () => Promise<void>
}) {
  const isNew = props.id === 'neu'
  const [detail, setDetail] = useState<KundeDetail | null>(null)
  const [form, setForm] = useState<KundeInput>(EMPTY)
  const [invoices, setInvoices] = useState<InvoiceListItem[]>([])
  const [error, setError] = useState<string | null>(null)
  const [saved, setSaved] = useState<string | null>(null)
  const [invite, setInvite] = useState<Einladung | null>(null)
  const [login, setLogin] = useState('')
  const [personName, setPersonName] = useState('')
  const [invoiceId, setInvoiceId] = useState('')

  const reload = useCallback(async () => {
    if (props.id === 'neu') return
    const d = await getKunde(props.id)
    setDetail(d)
    setForm({ ...d })
  }, [props.id])

  useEffect(() => {
    reload().catch((err) =>
      setError(
        kundenErrorMessage(
          err,
          'Der Geschäftskunde konnte nicht geladen werden.'
        )
      )
    )
    if (!isNew)
      listInvoices()
        .then(setInvoices)
        .catch(() => undefined)
  }, [reload, isNew])

  const run = async (fn: () => Promise<void>, fallback: string) => {
    setError(null)
    setSaved(null)
    try {
      await fn()
      await props.onChanged()
    } catch (err) {
      setError(kundenErrorMessage(err, fallback))
    }
  }

  const field = (key: keyof KundeInput, label: string, extra = {}) => (
    <TextField
      key={key}
      label={label}
      size="small"
      fullWidth
      value={(form[key] as string | null | undefined) ?? ''}
      onChange={(e) => setForm((f) => ({ ...f, [key]: e.target.value }))}
      {...extra}
    />
  )

  const assignable = invoices.filter(
    (i) =>
      i.status === 'ausgestellt' && !detail?.invoices.some((d) => d.id === i.id)
  )

  return (
    <Dialog open onClose={props.onClose} fullWidth maxWidth="md">
      <DialogTitle>
        {isNew ? 'Neuer Geschäftskunde' : detail?.name ?? 'Geschäftskunde'}
      </DialogTitle>
      <DialogContent>
        <Stack spacing={2} sx={{ mt: 1 }}>
          {error && <Alert severity="error">{error}</Alert>}
          {saved && <Alert severity="success">{saved}</Alert>}
          {field('name', 'Name')}
          <TextField
            select
            size="small"
            label="Art"
            value={form.art ?? 'sonstige'}
            onChange={(e) =>
              setForm((f) => ({ ...f, art: e.target.value as KundeArt }))
            }
          >
            {Object.entries(KUNDE_ART_LABELS).map(([value, label]) => (
              <MenuItem key={value} value={value}>
                {label}
              </MenuItem>
            ))}
          </TextField>
          {form.art === 'backschrank' &&
            field(
              'partnerId',
              'Backschrank-Partner (Nummer, siehe „Backschrank“)',
              {
                type: 'number',
                value: form.partnerId ?? '',
                onChange: (e: React.ChangeEvent<HTMLInputElement>) =>
                  setForm((f) => ({
                    ...f,
                    partnerId: e.target.value ? Number(e.target.value) : null,
                  })),
              }
            )}
          {field('contactName', 'Ansprechperson')}
          {field('email', 'E-Mail')}
          {field('phone', 'Telefon')}
          {field('street', 'Straße')}
          <Stack direction="row" spacing={2}>
            {field('zip', 'PLZ')}
            {field('city', 'Ort')}
          </Stack>
          {field('notes', 'Notiz (intern)', { multiline: true })}
          {!isNew && (
            <FormControlLabel
              control={
                <Switch
                  checked={form.active ?? true}
                  onChange={(e) =>
                    setForm((f) => ({ ...f, active: e.target.checked }))
                  }
                />
              }
              label="Aktiv (inaktiv = alle Zugänge sofort gesperrt)"
            />
          )}
          <Button
            variant="contained"
            onClick={() =>
              run(async () => {
                const body: KundeInput = { ...form }
                if (isNew) {
                  await createKunde(body)
                  props.onClose()
                } else {
                  await updateKunde(props.id as number, body)
                  setSaved('Gespeichert.')
                  await reload()
                }
              }, 'Das Speichern ist fehlgeschlagen.')
            }
          >
            Speichern
          </Button>

          {!isNew && detail && (
            <>
              <Typography variant="h6">Zugänge</Typography>
              {detail.zugaenge.length === 0 && (
                <Typography color="text.secondary">
                  Noch kein Zugang.
                </Typography>
              )}
              {detail.zugaenge.map((z) => (
                <Stack
                  key={z.id}
                  direction="row"
                  spacing={1}
                  alignItems="center"
                  flexWrap="wrap"
                >
                  <Typography sx={{ flex: 1, minWidth: 200 }}>
                    {z.displayName} ({z.login})
                  </Typography>
                  <Chip size="small" label={z.status} />
                  {z.status !== 'eingeladen' && (
                    <Button
                      size="small"
                      onClick={() =>
                        run(async () => {
                          await setZugangGesperrt(z.id, z.status !== 'gesperrt')
                          await reload()
                        }, 'Die Änderung ist fehlgeschlagen.')
                      }
                    >
                      {z.status === 'gesperrt' ? 'Entsperren' : 'Sperren'}
                    </Button>
                  )}
                  <Button
                    size="small"
                    color="error"
                    onClick={() =>
                      run(async () => {
                        await removeZugang(z.id)
                        await reload()
                      }, 'Das Entfernen ist fehlgeschlagen.')
                    }
                  >
                    Entfernen
                  </Button>
                </Stack>
              ))}
              <Stack direction="row" spacing={1} flexWrap="wrap">
                <TextField
                  size="small"
                  label="E-Mail oder Benutzername"
                  value={login}
                  onChange={(e) => setLogin(e.target.value)}
                />
                <TextField
                  size="small"
                  label="Name der Person"
                  value={personName}
                  onChange={(e) => setPersonName(e.target.value)}
                />
                <Button
                  variant="outlined"
                  disabled={!login.trim()}
                  onClick={() =>
                    run(async () => {
                      setInvite(
                        await inviteZugang(detail.id, {
                          login,
                          displayName: personName || undefined,
                        })
                      )
                      setLogin('')
                      setPersonName('')
                      await reload()
                    }, 'Die Einladung ist fehlgeschlagen.')
                  }
                >
                  Einladen / Einladung erneuern
                </Button>
              </Stack>
              {invite && (
                <Alert severity="info" data-testid="invite-result">
                  Einladungslink für {invite.zugang.login} (7 Tage gültig,
                  einmal nutzbar, wird nur jetzt angezeigt):
                  <Typography
                    component="div"
                    sx={{
                      wordBreak: 'break-all',
                      fontFamily: 'monospace',
                      mt: 1,
                    }}
                  >
                    {invite.inviteUrl ?? `#einladung=${invite.token}`}
                  </Typography>
                  {!invite.inviteUrl && (
                    <Typography variant="caption" display="block">
                      Adresse der Partner-App davorsetzen (PARTNER_APP_URL ist
                      nicht gesetzt).
                    </Typography>
                  )}
                </Alert>
              )}

              <Typography variant="h6">Rechnungen</Typography>
              {detail.invoices.length === 0 && (
                <Typography color="text.secondary">
                  Keine Rechnung zugeordnet.
                </Typography>
              )}
              {detail.invoices.map((i) => (
                <Stack
                  key={i.id}
                  direction="row"
                  spacing={1}
                  alignItems="center"
                >
                  <Typography sx={{ flex: 1 }}>
                    {i.number ?? 'ohne Nummer'} ·{' '}
                    {formatInvoiceDate(i.invoiceDate)} · {i.status}
                  </Typography>
                  <Button
                    size="small"
                    onClick={() =>
                      run(async () => {
                        await unassignInvoice(detail.id, i.id)
                        await reload()
                      }, 'Das Lösen ist fehlgeschlagen.')
                    }
                  >
                    Lösen
                  </Button>
                </Stack>
              ))}
              <Stack direction="row" spacing={1}>
                <TextField
                  select
                  size="small"
                  label="Rechnung zuordnen"
                  value={invoiceId}
                  onChange={(e) => setInvoiceId(e.target.value)}
                  sx={{ minWidth: 280 }}
                >
                  {assignable.map((i) => (
                    <MenuItem key={i.id} value={String(i.id)}>
                      {i.number} · {i.buyerName || '–'}
                    </MenuItem>
                  ))}
                </TextField>
                <Button
                  variant="outlined"
                  disabled={!invoiceId}
                  onClick={() =>
                    run(async () => {
                      try {
                        await assignInvoice(detail.id, Number(invoiceId))
                      } catch (err) {
                        // Gehört schon einem anderen Kunden: nur nach Rückfrage umhängen.
                        if (
                          (err as { code?: string }).code ===
                            'already_assigned' &&
                          window.confirm((err as Error).message)
                        ) {
                          await assignInvoice(
                            detail.id,
                            Number(invoiceId),
                            true
                          )
                        } else {
                          throw err
                        }
                      }
                      setInvoiceId('')
                      await reload()
                    }, 'Das Zuordnen ist fehlgeschlagen.')
                  }
                >
                  Zuordnen
                </Button>
              </Stack>
              <Typography variant="caption" color="text.secondary">
                Der Partner sieht ausgestellte Rechnungen mit Status „offen“
                oder „bezahlt“ aus der Rechnung selbst (Zahlung unter „Zahlung“
                der Rechnung eintragen).
              </Typography>
            </>
          )}
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={props.onClose}>Schließen</Button>
      </DialogActions>
    </Dialog>
  )
}

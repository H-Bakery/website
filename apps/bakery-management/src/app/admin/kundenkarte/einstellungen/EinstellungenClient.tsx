'use client'
import React, { useCallback, useEffect, useState } from 'react'
import {
  Alert,
  Box,
  Button,
  Chip,
  FormControlLabel,
  Paper,
  Stack,
  Switch,
  TextField,
  Typography,
} from '@mui/material'
import { ApiError } from '@bakery/shared/data-access'
import { PageLayout } from '../../../../components/layout'
import ExternSyncKachel from './ExternSyncKachel'
import {
  auswertungLaden,
  hinweiseLaden,
  gutscheineLaden,
  gutscheinSpeichern,
  REGEL_VORSCHLAG,
  regelnLaden,
  regelSpeichern,
  sperreAufheben,
  type Auswertung,
  type Hinweis,
  type Gutschein,
  type GutscheinEingabe,
  type Regel,
  type RegelEingabe,
} from '../../../../lib/kundenkarteApi'

function fehlerText(error: unknown): string {
  if (error instanceof ApiError) return error.message
  return 'Etwas ist schiefgelaufen. Bitte erneut versuchen.'
}

function datum(iso: string | null): string {
  if (!iso) return ''
  const [y, m, d] = iso.split('-')
  return `${d}.${m}.${y}`
}

function heute(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Berlin' }).format(
    new Date()
  )
}

const leer = (v: string) => (v.trim() === '' ? null : v.trim())

// ------------------------------------------------------------ Stempelkarte

function RegelFormular({
  start,
  id,
  onGespeichert,
  onAbbrechen,
}: {
  start: RegelEingabe
  id: number | null
  onGespeichert: () => void
  onAbbrechen: () => void
}) {
  const [f, setF] = useState(start)
  const [fehler, setFehler] = useState<string | null>(null)
  const [laeuft, setLaeuft] = useState(false)
  const text = (k: keyof RegelEingabe) => (f[k] as string | null) ?? ''
  async function speichern(e: React.FormEvent) {
    e.preventDefault()
    setLaeuft(true)
    setFehler(null)
    try {
      await regelSpeichern(id, {
        ...f,
        stempelZiel: Number(f.stempelZiel),
        tageslimit: Number(f.tageslimit),
        beschreibung: leer(text('beschreibung')),
        stempelHinweis: leer(text('stempelHinweis')),
        kassenHinweis: leer(text('kassenHinweis')),
      })
      onGespeichert()
    } catch (error) {
      setFehler(fehlerText(error))
    } finally {
      setLaeuft(false)
    }
  }
  return (
    <Stack component="form" spacing={2} onSubmit={speichern} sx={{ mt: 1 }}>
      <TextField
        label="Name der Karte"
        value={f.name}
        onChange={(e) => setF({ ...f, name: e.target.value })}
        required
      />
      <Stack direction="row" spacing={2}>
        <TextField
          label="Felder bis zur Prämie"
          type="number"
          value={f.stempelZiel}
          onChange={(e) => setF({ ...f, stempelZiel: Number(e.target.value) })}
          inputProps={{ min: 2, max: 20 }}
          sx={{ flex: 1 }}
        />
        <TextField
          label="Höchstens Stempel am Tag"
          type="number"
          value={f.tageslimit}
          onChange={(e) => setF({ ...f, tageslimit: Number(e.target.value) })}
          inputProps={{ min: 1, max: 10 }}
          sx={{ flex: 1 }}
        />
      </Stack>
      <TextField
        label="Prämie"
        value={f.praemie}
        onChange={(e) => setF({ ...f, praemie: e.target.value })}
        required
      />
      <TextField
        label="Beschreibung für die App (freiwillig)"
        value={text('beschreibung')}
        onChange={(e) => setF({ ...f, beschreibung: e.target.value })}
        helperText="Zum Beispiel: „Heute ist Tagesbrot: Roggenmischbrot“"
      />
      <TextField
        label="Hinweis beim Stempeln (Theke, freiwillig)"
        value={text('stempelHinweis')}
        onChange={(e) => setF({ ...f, stempelHinweis: e.target.value })}
        helperText="Erscheint an der Theke, z. B. „Ein Stempel je Tagesbrot“."
      />
      <TextField
        label="In die Kasse (bei der Prämie)"
        value={text('kassenHinweis')}
        onChange={(e) => setF({ ...f, kassenHinweis: e.target.value })}
        helperText="Wörtlich, was die Verkäuferin an der Kasse tippt - z. B. Taste und Rabatt."
      />
      <FormControlLabel
        control={
          <Switch
            checked={f.aktiv}
            onChange={(e) => setF({ ...f, aktiv: e.target.checked })}
          />
        }
        label="Aktiv (in der App und an der Theke)"
      />
      {fehler ? <Alert severity="error">{fehler}</Alert> : null}
      <Stack direction="row" spacing={1}>
        <Button type="submit" variant="contained" disabled={laeuft}>
          Speichern
        </Button>
        <Button onClick={onAbbrechen}>Abbrechen</Button>
      </Stack>
    </Stack>
  )
}

// --------------------------------------------------------------- Gutscheine

function GutscheinFormular({
  start,
  id,
  onGespeichert,
  onAbbrechen,
}: {
  start: GutscheinEingabe
  id: number | null
  onGespeichert: () => void
  onAbbrechen: () => void
}) {
  const [f, setF] = useState(start)
  const [fehler, setFehler] = useState<string | null>(null)
  const [laeuft, setLaeuft] = useState(false)
  async function speichern(e: React.FormEvent) {
    e.preventDefault()
    setLaeuft(true)
    setFehler(null)
    try {
      await gutscheinSpeichern(id, {
        ...f,
        bedingung: leer(f.bedingung ?? ''),
        kassenHinweis: leer(f.kassenHinweis ?? ''),
        gueltigVon: leer(f.gueltigVon ?? ''),
      })
      onGespeichert()
    } catch (error) {
      setFehler(fehlerText(error))
    } finally {
      setLaeuft(false)
    }
  }
  return (
    <Stack component="form" spacing={2} onSubmit={speichern} sx={{ mt: 1 }}>
      <Stack direction="row" spacing={2}>
        <TextField
          label="Rabatt"
          value={f.wert}
          onChange={(e) => setF({ ...f, wert: e.target.value })}
          helperText="z. B. „10 %“ oder „2 für 1“"
          required
          sx={{ flex: '0 0 160px' }}
        />
        <TextField
          label="Worauf"
          value={f.titel}
          onChange={(e) => setF({ ...f, titel: e.target.value })}
          required
          sx={{ flex: 1 }}
          helperText="z. B. „auf alle Brötchen“"
        />
      </Stack>
      <TextField
        label="Bedingung (freiwillig)"
        value={f.bedingung ?? ''}
        onChange={(e) => setF({ ...f, bedingung: e.target.value })}
        helperText="z. B. „ab 5 Brötchen“"
      />
      <Stack direction="row" spacing={2}>
        <TextField
          label="Gültig ab"
          type="date"
          value={f.gueltigVon ?? ''}
          onChange={(e) => setF({ ...f, gueltigVon: e.target.value })}
          InputLabelProps={{ shrink: true }}
          sx={{ flex: 1 }}
        />
        <TextField
          label="Gültig bis"
          type="date"
          value={f.gueltigBis}
          onChange={(e) => setF({ ...f, gueltigBis: e.target.value })}
          InputLabelProps={{ shrink: true }}
          required
          sx={{ flex: 1 }}
        />
      </Stack>
      <TextField
        label="In die Kasse"
        value={f.kassenHinweis ?? ''}
        onChange={(e) => setF({ ...f, kassenHinweis: e.target.value })}
        helperText="Wörtlich, was die Verkäuferin an der Kasse tippt (die Kassentasten kennt nur der Inhaber)."
      />
      <FormControlLabel
        control={
          <Switch
            checked={f.aktiv}
            onChange={(e) => setF({ ...f, aktiv: e.target.checked })}
          />
        }
        label="Aktiv"
      />
      {fehler ? <Alert severity="error">{fehler}</Alert> : null}
      <Stack direction="row" spacing={1}>
        <Button type="submit" variant="contained" disabled={laeuft}>
          Speichern
        </Button>
        <Button onClick={onAbbrechen}>Abbrechen</Button>
      </Stack>
    </Stack>
  )
}

/** Kundenkarte - Einstellungen (nur Inhaber). */
export default function EinstellungenClient() {
  const [regeln, setRegeln] = useState<Regel[] | null>(null)
  const [gutscheine, setGutscheine] = useState<Gutschein[] | null>(null)
  const [auswertung, setAuswertung] = useState<Auswertung | null>(null)
  const [hinweise, setHinweise] = useState<Hinweis[]>([])
  const [fehler, setFehler] = useState<string | null>(null)
  const [regelEdit, setRegelEdit] = useState<{
    id: number | null
    start: RegelEingabe
  } | null>(null)
  const [gutscheinEdit, setGutscheinEdit] = useState<{
    id: number | null
    start: GutscheinEingabe
  } | null>(null)

  const laden = useCallback(() => {
    Promise.all([regelnLaden(), gutscheineLaden(), auswertungLaden()])
      .then(([r, g, a]) => {
        setRegeln(r)
        setGutscheine(g)
        setAuswertung(a)
        setFehler(null)
      })
      .catch((error) => setFehler(fehlerText(error)))
    hinweiseLaden()
      .then(setHinweise)
      .catch(() => setHinweise([]))
  }, [])
  useEffect(laden, [laden])

  const [entsperrt, setEntsperrt] = useState<string | null>(null)
  const entsperren = (userId: number) => {
    sperreAufheben(userId)
      .then(() => {
        setEntsperrt('Sperre aufgehoben - das Konto kann wieder scannen.')
        laden()
      })
      .catch((error) => setFehler(fehlerText(error)))
  }
  // Der Knopf steht nur am neuesten Hinweis je Konto, solange die Sperre gilt.
  const knopfBei = new Set<string>()
  const gesehen = new Set<number>()
  for (const h of hinweise) {
    if (h.art !== 'scan_gesperrt' || h.userId === undefined) continue
    if (!gesehen.has(h.userId) && h.gesperrt) knopfBei.add(`${h.art}-${h.am}`)
    gesehen.add(h.userId)
  }

  const neuerGutschein = (): GutscheinEingabe => ({
    titel: '',
    wert: '',
    bedingung: null,
    kassenHinweis: null,
    gueltigVon: heute(),
    gueltigBis: heute(),
    aktiv: true,
  })

  return (
    <PageLayout
      title="Kundenkarte: Einstellungen"
      subtitle="Stempelkarte, Gutscheine und Auswertung der Kunden-App"
      width="narrow"
      back={{ href: '/admin/kundenkarte', label: 'Kundenkarte scannen' }}
    >
      <Stack spacing={3}>
        {fehler ? <Alert severity="error">{fehler}</Alert> : null}
        {entsperrt ? (
          <Alert severity="success" onClose={() => setEntsperrt(null)}>
            {entsperrt}
          </Alert>
        ) : null}
        {hinweise.length > 0 ? (
          <Alert severity="warning" role="status">
            <strong>Hinweise (letzte 14 Tage)</strong>
            <Box component="ul" sx={{ m: 0, pl: 2.5 }}>
              {hinweise.map((h) => (
                <li key={`${h.art}-${h.am}`}>
                  {new Date(h.am).toLocaleString('de-DE', {
                    dateStyle: 'short',
                    timeStyle: 'short',
                    timeZone: 'Europe/Berlin',
                  })}
                  : {h.text}
                  {knopfBei.has(`${h.art}-${h.am}`) &&
                  h.userId !== undefined ? (
                    <Button
                      size="small"
                      color="inherit"
                      sx={{ ml: 1 }}
                      onClick={() => entsperren(h.userId as number)}
                    >
                      Sperre aufheben
                    </Button>
                  ) : null}
                </li>
              ))}
            </Box>
          </Alert>
        ) : null}

        <ExternSyncKachel />

        <Paper variant="outlined" sx={{ p: 2 }}>
          <Typography variant="h6" component="h2">
            Stempelkarte
          </Typography>
          {regeln === null ? (
            <Typography color="text.secondary">Wird geladen …</Typography>
          ) : regelEdit ? (
            <RegelFormular
              start={regelEdit.start}
              id={regelEdit.id}
              onAbbrechen={() => setRegelEdit(null)}
              onGespeichert={() => {
                setRegelEdit(null)
                laden()
              }}
            />
          ) : regeln.length === 0 ? (
            <Stack spacing={1} sx={{ mt: 1 }} alignItems="flex-start">
              <Typography color="text.secondary">
                Noch keine Stempelkarte. Die App zeigt bis dahin „kommt bald“.
              </Typography>
              <Button
                variant="contained"
                onClick={() =>
                  setRegelEdit({ id: null, start: REGEL_VORSCHLAG })
                }
              >
                Vorschlag übernehmen: Tagesbrot-Karte
              </Button>
            </Stack>
          ) : (
            <Stack spacing={1} sx={{ mt: 1 }}>
              {regeln.map((r) => (
                <Box key={r.id} data-testid="regel">
                  <Stack direction="row" spacing={1} alignItems="center">
                    <Typography sx={{ fontWeight: 700 }}>{r.name}</Typography>
                    <Chip
                      size="small"
                      label={r.aktiv ? 'Aktiv' : 'Aus'}
                      color={r.aktiv ? 'success' : 'default'}
                    />
                  </Stack>
                  <Typography>
                    {r.stempelZiel} Felder · höchstens {r.tageslimit} am Tag ·
                    Prämie: {r.praemie}
                  </Typography>
                  <Typography variant="body2" color="text.secondary">
                    In die Kasse: {r.kassenHinweis ?? '– noch kein Text –'}
                  </Typography>
                  <Button
                    sx={{ mt: 0.5 }}
                    onClick={() => {
                      const { id, ...start } = r
                      setRegelEdit({ id, start })
                    }}
                  >
                    Ändern
                  </Button>
                </Box>
              ))}
            </Stack>
          )}
        </Paper>

        <Paper variant="outlined" sx={{ p: 2 }}>
          <Stack
            direction="row"
            justifyContent="space-between"
            alignItems="center"
          >
            <Typography variant="h6" component="h2">
              Gutscheine
            </Typography>
            {!gutscheinEdit ? (
              <Button
                variant="outlined"
                onClick={() =>
                  setGutscheinEdit({ id: null, start: neuerGutschein() })
                }
              >
                Neuer Gutschein
              </Button>
            ) : null}
          </Stack>
          <Typography variant="body2" color="text.secondary">
            Rabatte für alle Karten, je Karte einmal einlösbar. Keine
            Wertgutscheine.
          </Typography>
          {gutscheinEdit ? (
            <GutscheinFormular
              start={gutscheinEdit.start}
              id={gutscheinEdit.id}
              onAbbrechen={() => setGutscheinEdit(null)}
              onGespeichert={() => {
                setGutscheinEdit(null)
                laden()
              }}
            />
          ) : gutscheine && gutscheine.length > 0 ? (
            <Stack spacing={1.5} sx={{ mt: 1.5 }}>
              {gutscheine.map((g) => {
                const abgelaufen = g.gueltigBis < heute()
                return (
                  <Box key={g.id} data-testid="gutschein">
                    <Stack
                      direction="row"
                      spacing={1}
                      alignItems="center"
                      flexWrap="wrap"
                      useFlexGap
                    >
                      <Typography sx={{ fontWeight: 700 }}>
                        {g.wert} {g.titel}
                      </Typography>
                      <Chip
                        size="small"
                        label={
                          abgelaufen ? 'Abgelaufen' : g.aktiv ? 'Aktiv' : 'Aus'
                        }
                        color={!abgelaufen && g.aktiv ? 'success' : 'default'}
                      />
                      <Chip
                        size="small"
                        variant="outlined"
                        label={`${g.einloesungen ?? 0}× eingelöst`}
                      />
                    </Stack>
                    <Typography variant="body2" color="text.secondary">
                      {g.gueltigVon ? `${datum(g.gueltigVon)} bis ` : 'bis '}
                      {datum(g.gueltigBis)}
                      {g.bedingung ? ` · ${g.bedingung}` : ''} · In die Kasse:{' '}
                      {g.kassenHinweis ?? '–'}
                    </Typography>
                    <Button
                      onClick={() => {
                        const { id, einloesungen: _e, ...start } = g
                        void _e
                        setGutscheinEdit({ id, start })
                      }}
                    >
                      Ändern
                    </Button>
                  </Box>
                )
              })}
            </Stack>
          ) : gutscheine ? (
            <Typography color="text.secondary" sx={{ mt: 1 }}>
              Noch keine Gutscheine.
            </Typography>
          ) : null}
        </Paper>

        <Paper variant="outlined" sx={{ p: 2 }}>
          <Typography variant="h6" component="h2">
            Auswertung
          </Typography>
          {auswertung ? (
            <>
              <Typography variant="body2" color="text.secondary">
                {datum(auswertung.von)} bis {datum(auswertung.bis)} - ohne
                Personendaten
              </Typography>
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
                <dt>Karten insgesamt</dt>
                <dd>{auswertung.karten.gesamt}</dd>
                <dt>Neue Karten</dt>
                <dd>{auswertung.karten.neu}</dd>
                <dt>Karten mit Buchung</dt>
                <dd>{auswertung.karten.mitBuchung}</dd>
                <dt>Stempel</dt>
                <dd>{auswertung.stempel}</dd>
                <dt>Prämien</dt>
                <dd>{auswertung.praemien}</dd>
                <dt>Bestellungen aus der App</dt>
                <dd>
                  {auswertung.bestellungen.eingegangen} (
                  {auswertung.bestellungen.uebernommen} übernommen,{' '}
                  {auswertung.bestellungen.verworfen} verworfen)
                </dd>
                {auswertung.gutscheine.map((g) => (
                  <React.Fragment key={g.id}>
                    <dt>Gutschein {g.titel}</dt>
                    <dd>{g.einloesungen}× eingelöst</dd>
                  </React.Fragment>
                ))}
              </Box>
            </>
          ) : (
            <Typography color="text.secondary">Wird geladen …</Typography>
          )}
        </Paper>
      </Stack>
    </PageLayout>
  )
}

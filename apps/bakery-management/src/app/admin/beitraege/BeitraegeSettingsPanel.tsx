'use client'

import React, { useEffect, useState } from 'react'
import {
  Alert,
  Button,
  Divider,
  FormControlLabel,
  IconButton,
  Stack,
  Switch,
  TextField,
  Typography,
} from '@mui/material'
import { Delete as DeleteIcon } from '@mui/icons-material'
import {
  ARTEN,
  ART_LABELS,
  KANAELE,
  KANAL_LABELS,
  getKanalStatus,
  saveBeitraegeSettings,
  type KanalStatus,
  type Aktion,
  type BeitraegeSettings,
} from '../../../lib/beitraegeApi'
import { preorderErrorMessage } from '../../../lib/preordersApi'

/** Einstellungen (nur Inhaber): Kanäle, feste Zeiten, Freigabe-Rollen, Aktionen. */
export function BeitraegeSettingsPanel({
  settings,
  onSaved,
}: {
  settings: BeitraegeSettings
  onSaved: (s: BeitraegeSettings) => void
}) {
  const [draft, setDraft] = useState<BeitraegeSettings>(settings)
  const autoArten = settings.automatisch?.arten ?? [
    'morgengruss',
    'verkaufsstart',
  ]
  const limit = settings.automatisch?.limit ?? 5
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [done, setDone] = useState(false)
  const [status, setStatus] = useState<KanalStatus[]>([])

  useEffect(() => {
    let alive = true
    getKanalStatus()
      .then((s) => alive && setStatus(s))
      .catch(() => undefined) // Zustand ist nur eine Anzeige
    return () => {
      alive = false
    }
  }, [])

  const save = async () => {
    setBusy(true)
    setError(null)
    setDone(false)
    try {
      const { darfFreigeben: _ignored, ...payload } = draft
      void _ignored
      onSaved(await saveBeitraegeSettings(payload))
      setDone(true)
    } catch (err) {
      setError(preorderErrorMessage(err, 'Das Speichern hat nicht geklappt.'))
    } finally {
      setBusy(false)
    }
  }
  const setAktion = (index: number, patch: Partial<Aktion>) =>
    setDraft((d) => ({
      ...d,
      aktionen: d.aktionen.map((a, i) =>
        i === index ? { ...a, ...patch } : a
      ),
    }))

  return (
    <Stack spacing={3} data-testid="beitraege-einstellungen">
      {error && <Alert severity="error">{error}</Alert>}
      {done && <Alert severity="success">Gespeichert.</Alert>}

      <Stack spacing={0.5}>
        <Typography variant="h3" sx={{ fontSize: '1.1rem' }}>
          Kanäle
        </Typography>
        <Typography variant="body2" color="text.secondary">
          Instagram und Facebook werden automatisch bedient, sobald sie
          eingerichtet sind; WhatsApp-Status wird von Hand geteilt.
        </Typography>
        {KANAELE.map((k) => {
          const st = status.find((s) => s.kanal === k)
          return (
            <React.Fragment key={k}>
              <FormControlLabel
                control={
                  <Switch
                    checked={draft.kanaele[k]}
                    onChange={(e) =>
                      setDraft((d) => ({
                        ...d,
                        kanaele: { ...d.kanaele, [k]: e.target.checked },
                      }))
                    }
                  />
                }
                label={KANAL_LABELS[k]}
              />
              {st && (
                <Typography
                  variant="body2"
                  data-testid={`kanal-status-${k}`}
                  color={
                    st.zustand === 'abgelaufen' || st.zustand === 'fehler'
                      ? 'error'
                      : st.zustand === 'laeuft_ab'
                      ? 'warning.main'
                      : 'text.secondary'
                  }
                  sx={{ pl: 6, mt: -0.5 }}
                >
                  {st.text}
                </Typography>
              )}
            </React.Fragment>
          )
        })}
      </Stack>

      <Divider />
      <Stack spacing={0.5}>
        <Typography variant="h3" sx={{ fontSize: '1.1rem' }}>
          Wer darf freigeben?
        </Typography>
        <Typography variant="body2" color="text.secondary">
          Der Inhaber immer. Freigeben heißt auch: Text ändern, Zeit ändern,
          verwerfen.
        </Typography>
        {(['backstube', 'verkauf'] as const).map((role) => (
          <FormControlLabel
            key={role}
            control={
              <Switch
                checked={draft.freigabeRollen.includes(role)}
                onChange={(e) =>
                  setDraft((d) => ({
                    ...d,
                    freigabeRollen: (['backstube', 'verkauf'] as const).filter(
                      (r) =>
                        r === role
                          ? e.target.checked
                          : d.freigabeRollen.includes(r)
                    ),
                  }))
                }
              />
            }
            label={role === 'backstube' ? 'Backstube' : 'Verkauf'}
          />
        ))}
      </Stack>

      <Divider />
      <Stack spacing={0.5}>
        <Typography variant="h3" sx={{ fontSize: '1.1rem' }}>
          Wer darf für Instagram und Facebook freigeben?
        </Typography>
        <Typography variant="body2" color="text.secondary">
          Diese Beiträge sind öffentlich. Der Inhaber immer; Standard: nur er.
        </Typography>
        {(['backstube', 'verkauf'] as const).map((role) => {
          const list = draft.freigabeRollenOeffentlich ?? ['inhaber']
          return (
            <FormControlLabel
              key={role}
              control={
                <Switch
                  checked={list.includes(role)}
                  onChange={(e) =>
                    setDraft((d) => ({
                      ...d,
                      freigabeRollenOeffentlich: (
                        ['inhaber', 'backstube', 'verkauf'] as const
                      ).filter((r) =>
                        r === 'inhaber'
                          ? true
                          : r === role
                          ? e.target.checked
                          : (
                              d.freigabeRollenOeffentlich ?? ['inhaber']
                            ).includes(r)
                      ),
                    }))
                  }
                />
              }
              label={role === 'backstube' ? 'Backstube' : 'Verkauf'}
            />
          )
        })}
        <Typography variant="body2" color="text.secondary" sx={{ pt: 1 }}>
          Morgengruß und Verkaufsstart ohne Freigabe auch auf diese Kanäle
          (Standard: aus):
        </Typography>
        {(['instagram', 'facebook'] as const).map((kanal) => (
          <FormControlLabel
            key={kanal}
            control={
              <Switch
                checked={draft.autoOeffentlich?.[kanal] ?? false}
                onChange={(e) =>
                  setDraft((d) => ({
                    ...d,
                    autoOeffentlich: {
                      instagram: false,
                      facebook: false,
                      ...d.autoOeffentlich,
                      [kanal]: e.target.checked,
                    },
                  }))
                }
              />
            }
            label={kanal === 'instagram' ? 'Instagram' : 'Facebook'}
          />
        ))}
      </Stack>

      <Divider />
      <Stack spacing={1}>
        <Typography variant="h3" sx={{ fontSize: '1.1rem' }}>
          Je Art: feste Zeit und Freigabe
        </Typography>
        {ARTEN.map((art) => (
          <Stack
            key={art}
            direction={{ xs: 'column', sm: 'row' }}
            spacing={1.5}
            alignItems={{ sm: 'center' }}
          >
            <Typography sx={{ minWidth: 160 }}>{ART_LABELS[art]}</Typography>
            <TextField
              label="Feste Zeit"
              type="time"
              size="small"
              value={draft.zeiten[art] ?? ''}
              onChange={(e) =>
                setDraft((d) => ({
                  ...d,
                  zeiten: { ...d.zeiten, [art]: e.target.value || null },
                }))
              }
              InputLabelProps={{ shrink: true }}
              inputProps={{ 'aria-label': `Feste Zeit ${ART_LABELS[art]}` }}
              sx={{ maxWidth: 160 }}
            />
            <FormControlLabel
              control={
                <Switch
                  checked={draft.freigabeNoetig[art]}
                  disabled={!autoArten.includes(art)}
                  onChange={(e) =>
                    setDraft((d) => ({
                      ...d,
                      freigabeNoetig: {
                        ...d.freigabeNoetig,
                        [art]: e.target.checked,
                      },
                    }))
                  }
                  inputProps={{
                    'aria-label': `Freigabe nötig ${ART_LABELS[art]}`,
                  }}
                />
              }
              label="Freigabe nötig"
            />
          </Stack>
        ))}
        <Typography variant="body2" color="text.secondary">
          Ohne „Freigabe nötig“ gilt ein Entwurf als freigegeben - nur für
          Morgengruß und Verkaufsstart, höchstens {limit} am Tag (heute{' '}
          {settings.automatisch?.heute ?? 0}), nie mit Freitext aus einem Anlass
          und frühestens {settings.automatisch?.wartenMinuten ?? 5} Minuten nach
          dem Entwurf, damit noch Zeit zum Verwerfen bleibt. Alle anderen Arten
          brauchen immer eine Freigabe.
        </Typography>
      </Stack>

      <Divider />
      <Stack spacing={1.5}>
        <Typography variant="h3" sx={{ fontSize: '1.1rem' }}>
          Aktionen
        </Typography>
        <Typography variant="body2" color="text.secondary">
          Sie stehen im Tageskontext des Marketing-Assistenten, solange sie
          laufen.
        </Typography>
        {draft.aktionen.map((a, i) => (
          <Stack
            key={i}
            spacing={1}
            sx={{ borderLeft: 3, borderColor: 'divider', pl: 1.5 }}
          >
            <TextField
              label="Titel"
              size="small"
              value={a.titel}
              onChange={(e) => setAktion(i, { titel: e.target.value })}
              inputProps={{ maxLength: 80 }}
            />
            <TextField
              label="Text"
              size="small"
              value={a.text}
              onChange={(e) => setAktion(i, { text: e.target.value })}
              inputProps={{ maxLength: 280 }}
            />
            <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1}>
              <TextField
                label="Von"
                type="date"
                size="small"
                value={a.von ?? ''}
                onChange={(e) => setAktion(i, { von: e.target.value || null })}
                InputLabelProps={{ shrink: true }}
              />
              <TextField
                label="Bis"
                type="date"
                size="small"
                value={a.bis ?? ''}
                onChange={(e) => setAktion(i, { bis: e.target.value || null })}
                InputLabelProps={{ shrink: true }}
              />
              <IconButton
                aria-label="Aktion entfernen"
                onClick={() =>
                  setDraft((d) => ({
                    ...d,
                    aktionen: d.aktionen.filter((_x, j) => j !== i),
                  }))
                }
                sx={{ width: 44, height: 44 }}
              >
                <DeleteIcon />
              </IconButton>
            </Stack>
          </Stack>
        ))}
        <Button
          onClick={() =>
            setDraft((d) => ({
              ...d,
              aktionen: [
                ...d.aktionen,
                { titel: '', text: '', von: null, bis: null },
              ],
            }))
          }
          sx={{ alignSelf: 'flex-start', minHeight: 44 }}
        >
          Aktion hinzufügen
        </Button>
      </Stack>

      <Button
        variant="contained"
        onClick={save}
        disabled={busy}
        sx={{ alignSelf: 'flex-start', minHeight: 44 }}
      >
        Einstellungen speichern
      </Button>
    </Stack>
  )
}

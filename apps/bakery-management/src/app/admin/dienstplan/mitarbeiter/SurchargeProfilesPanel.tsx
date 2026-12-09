'use client'

import React from 'react'
import {
  Alert,
  Box,
  Button,
  Checkbox,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  FormControlLabel,
  MenuItem,
  Stack,
  TextField,
  Typography,
} from '@mui/material'
import {
  ErrorState,
  LoadingState,
  PageSection,
} from '../../../../components/layout'
import {
  SURCHARGE_KIND_LABELS,
  deleteSurchargeProfile,
  fetchSurchargeProposal,
  formatDateDe,
  isIsoDate,
  listSurchargeProfiles,
  numberToInput,
  saveSurchargeProfile,
  type SurchargeKind,
  type SurchargeProfile,
  type SurchargeRuleInput,
} from '../../../../lib/dienstplanApi'
import { useFullScreenDialog } from '../AbsenceDialog'
import { messageOf } from './EmployeeDialog'

const kinds = Object.keys(SURCHARGE_KIND_LABELS) as SurchargeKind[]
const touch = { minHeight: 44 }
type Editor = { profile?: SurchargeProfile; remove?: true }

function ruleText(rule: SurchargeRuleInput) {
  const window =
    rule.fromTime && rule.toTime && rule.fromTime !== rule.toTime
      ? `${rule.fromTime}–${rule.toTime}`
      : 'ganztägiges Fenster'
  const condition = rule.requiresStartBeforeMidnight
    ? ' · nur bei Beginn vor 0 Uhr'
    : ''
  return `${SURCHARGE_KIND_LABELS[rule.kind]} · ${window} · ${numberToInput(
    rule.percent
  )} %${condition}`
}

export default function SurchargeProfilesPanel() {
  const [profiles, setProfiles] = React.useState<SurchargeProfile[]>()
  const [error, setError] = React.useState<string>()
  const [editor, setEditor] = React.useState<Editor>()

  const load = React.useCallback(async () => {
    setError(undefined)
    try {
      setProfiles(await listSurchargeProfiles())
    } catch (err) {
      setError(
        messageOf(err, 'Die Zuschlagsprofile konnten nicht geladen werden.')
      )
    }
  }, [])

  React.useEffect(() => {
    void load()
  }, [load])

  return (
    <PageSection title="Zuschlagsprofile" anchorId="zuschlagsprofile">
      {error && <ErrorState message={error} onRetry={() => void load()} />}
      {!profiles && !error && (
        <LoadingState label="Zuschlagsprofile werden geladen …" />
      )}
      {profiles && (
        <Stack spacing={2}>
          <Box>
            <Button sx={touch} onClick={() => setEditor({})}>
              Neues Zuschlagsprofil
            </Button>
          </Box>
          {!profiles.length && (
            <Typography>
              Es sind noch keine Zuschlagsprofile angelegt.
            </Typography>
          )}
          {profiles.map((profile) => (
            <Box
              key={profile.id}
              sx={{ borderTop: 1, borderColor: 'divider', pt: 1 }}
            >
              <Typography component="h3" variant="subtitle1">
                {profile.name}
              </Typography>
              <Box component="ul" sx={{ my: 1, pl: 3 }}>
                {[...profile.rules].reverse().map((rule) => (
                  <Typography key={rule.id} component="li" variant="body2">
                    Ab {formatDateDe(rule.validFrom)} · {ruleText(rule)}
                  </Typography>
                ))}
              </Box>
              <Button sx={touch} onClick={() => setEditor({ profile })}>
                Bearbeiten
              </Button>
              <Button
                sx={touch}
                color="error"
                onClick={() => setEditor({ profile, remove: true })}
              >
                Löschen
              </Button>
            </Box>
          ))}
        </Stack>
      )}
      {editor && (
        <ProfileEditor
          editor={editor}
          onClose={() => setEditor(undefined)}
          onSaved={() => {
            setEditor(undefined)
            void load()
          }}
        />
      )}
    </PageSection>
  )
}

type DraftRule = Omit<SurchargeRuleInput, 'validFrom' | 'percent'> & {
  percent: string
}

function draftRule(rule: SurchargeRuleInput): DraftRule {
  const { kind, fromTime, toTime, percent, requiresStartBeforeMidnight } = rule
  return {
    kind,
    fromTime,
    toTime,
    percent: numberToInput(percent),
    requiresStartBeforeMidnight,
  }
}

function rulePercent(value: string) {
  const normalized = value.trim().replace(',', '.')
  return /^\d{1,3}(\.\d{1,2})?$/.test(normalized) ? Number(normalized) : NaN
}

function ProfileEditor({
  editor,
  onClose,
  onSaved,
}: {
  editor: Editor
  onClose: () => void
  onSaved: () => void
}) {
  const { profile, remove } = editor
  const fullScreen = useFullScreenDialog()
  const titleId = React.useId()
  const [name, setName] = React.useState(profile?.name ?? '')
  const [date, setDate] = React.useState('')
  const [proposedRules, setProposedRules] = React.useState<DraftRule[]>([])
  // null hält eine bewusst entfernte Regel auch beim Laden eines neuen Vorschlags entfernt.
  const [manualRules, setManualRules] = React.useState<
    Partial<Record<SurchargeKind, DraftRule | null>>
  >({})
  const proposalRequest = React.useRef(0)
  const [proposal, setProposal] = React.useState<
    'loading' | 'ok' | 'no-config' | 'error'
  >(profile ? 'ok' : 'loading')
  const [busy, setBusy] = React.useState(false)
  const [error, setError] = React.useState<string>()
  const [kind, setKind] = React.useState<SurchargeKind>('nacht')
  const latest = profile?.rules.at(-1)?.validFrom

  const loadProposal = React.useCallback(async (validFrom?: string) => {
    const request = ++proposalRequest.current
    setProposal('loading')
    setProposedRules([])
    try {
      const result = await fetchSurchargeProposal(validFrom)
      if (request !== proposalRequest.current) return
      if (validFrom === undefined) setDate(result.validFrom)
      setProposedRules(result.rules?.map(draftRule) ?? [])
      setProposal(result.status)
    } catch {
      if (request === proposalRequest.current) setProposal('error')
    }
  }, [])

  React.useEffect(() => {
    if (!profile) void loadProposal()
    return () => {
      proposalRequest.current += 1
    }
  }, [profile, loadProposal])

  const drafts = kinds.flatMap((ruleKind) => {
    const manual = manualRules[ruleKind]
    const rule =
      manual === undefined
        ? proposedRules.find((row) => row.kind === ruleKind)
        : manual
    return rule ? [rule] : []
  })
  const changeRule = (rule: DraftRule, fields: Partial<DraftRule>) =>
    setManualRules((rows) => ({ ...rows, [rule.kind]: { ...rule, ...fields } }))
  const addRule = () => {
    if (drafts.some((rule) => rule.kind === kind)) return
    const previous =
      profile && [...profile.rules].reverse().find((rule) => rule.kind === kind)
    setManualRules((rows) => ({
      ...rows,
      [kind]: previous
        ? draftRule(previous)
        : {
            kind,
            fromTime: null,
            toTime: null,
            percent: '',
            requiresStartBeforeMidnight: kind === 'nacht_0_4',
          },
    }))
  }
  const changeDate = (nextDate: string) => {
    setDate(nextDate)
    if (
      !profile &&
      isIsoDate(nextDate) &&
      nextDate.slice(0, 4) !== date.slice(0, 4)
    ) {
      void loadProposal(nextDate)
    }
  }

  const rules = drafts.map((rule) => ({
    ...rule,
    percent: rulePercent(rule.percent),
    validFrom: date,
  }))
  const dateInvalid =
    rules.length > 0 &&
    (!isIsoDate(date) || (latest !== undefined && date <= latest))
  const invalid =
    !name.trim() ||
    (!profile && !rules.length) ||
    dateInvalid ||
    rules.some((rule) => !Number.isFinite(rule.percent))

  async function submit(event: React.FormEvent) {
    event.preventDefault()
    if (busy || proposal === 'loading' || (!remove && invalid)) return
    setBusy(true)
    setError(undefined)
    try {
      if (remove && profile) await deleteSurchargeProfile(profile.id)
      else await saveSurchargeProfile({ name: name.trim(), rules }, profile?.id)
      onSaved()
    } catch (err) {
      setError(
        messageOf(err, 'Das Zuschlagsprofil konnte nicht gespeichert werden.')
      )
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog
      open
      fullWidth
      maxWidth="sm"
      fullScreen={fullScreen}
      aria-labelledby={titleId}
      onClose={busy ? undefined : onClose}
    >
      <Box
        component="form"
        onSubmit={submit}
        noValidate
        sx={{ display: 'flex', flexDirection: 'column', minHeight: 0 }}
      >
        <DialogTitle id={titleId}>
          {remove
            ? 'Zuschlagsprofil löschen?'
            : profile
            ? 'Zuschlagsprofil bearbeiten'
            : 'Neues Zuschlagsprofil'}
        </DialogTitle>
        <DialogContent>
          {remove ? (
            <Typography>
              {profile?.name} und den zugehörigen Regelverlauf löschen?
            </Typography>
          ) : (
            <Stack spacing={2} sx={{ pt: 1 }}>
              <TextField
                label="Profilname"
                value={name}
                onChange={(event) => setName(event.target.value)}
                disabled={busy}
                inputProps={{ maxLength: 80 }}
              />
              {!profile && proposal === 'ok' && (
                <Alert severity="info">
                  Vorschlag für Nacht, Sonntag und Feiertage. Prüfe die Regeln
                  vor dem Speichern.
                </Alert>
              )}
              {proposal === 'loading' && (
                <LoadingState label="Vorschlag wird geladen …" />
              )}
              {proposal === 'error' && (
                <Alert severity="warning">
                  Der Vorschlag konnte nicht geladen werden.
                </Alert>
              )}
              {proposal === 'no-config' && (
                <Alert severity="info">
                  Für das gewählte Jahr sind keine Parameter für einen Vorschlag
                  hinterlegt.
                </Alert>
              )}
              {profile && latest && (
                <Typography variant="body2">
                  Letzter Regelstand ab {formatDateDe(latest)}. Neue Regeln
                  können ab einem späteren Datum gelten. Mit 0 % endet ein
                  Zuschlag ab diesem Datum.
                </Typography>
              )}
              <TextField
                label="Gültig ab"
                type="date"
                InputLabelProps={{ shrink: true }}
                value={date}
                onChange={(event) => changeDate(event.target.value)}
                disabled={busy || proposal === 'loading'}
                error={Boolean(date && dateInvalid)}
              />
              {!profile &&
                (proposal === 'no-config' || proposal === 'error') && (
                  <Button
                    sx={touch}
                    disabled={busy || (!!date && !isIsoDate(date))}
                    onClick={() => void loadProposal(date || undefined)}
                  >
                    Vorschlag laden
                  </Button>
                )}
              {drafts.map((rule) => (
                <Stack
                  key={rule.kind}
                  component="fieldset"
                  spacing={1.5}
                  disabled={busy}
                  sx={{
                    minWidth: 0,
                    m: 0,
                    border: 1,
                    borderColor: 'divider',
                    borderRadius: 1,
                  }}
                >
                  <Typography component="legend">
                    {SURCHARGE_KIND_LABELS[rule.kind]}
                  </Typography>
                  <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5}>
                    <TextField
                      label="Von"
                      type="time"
                      value={rule.fromTime ?? ''}
                      InputLabelProps={{ shrink: true }}
                      onChange={(event) =>
                        changeRule(rule, {
                          fromTime: event.target.value || null,
                        })
                      }
                    />
                    <TextField
                      label="Bis"
                      type="time"
                      value={rule.toTime ?? ''}
                      InputLabelProps={{ shrink: true }}
                      onChange={(event) =>
                        changeRule(rule, {
                          toTime: event.target.value || null,
                        })
                      }
                    />
                    <TextField
                      label="Prozent"
                      value={rule.percent}
                      inputProps={{ inputMode: 'decimal' }}
                      onChange={(event) =>
                        changeRule(rule, { percent: event.target.value })
                      }
                      error={
                        !!rule.percent &&
                        Number.isNaN(rulePercent(rule.percent))
                      }
                    />
                  </Stack>
                  <FormControlLabel
                    label="Nur bei Beginn vor 0 Uhr"
                    control={
                      <Checkbox
                        checked={rule.requiresStartBeforeMidnight}
                        onChange={(_, checked) =>
                          changeRule(rule, {
                            requiresStartBeforeMidnight: checked,
                          })
                        }
                      />
                    }
                  />
                  <Box>
                    <Button
                      sx={touch}
                      onClick={() =>
                        setManualRules((rows) => ({
                          ...rows,
                          [rule.kind]: null,
                        }))
                      }
                    >
                      Aus Entwurf entfernen
                    </Button>
                  </Box>
                </Stack>
              ))}
              {drafts.length > 0 && (
                <Typography variant="body2" color="text.secondary">
                  Leere oder gleiche Uhrzeiten gelten für den ganzen Tag.
                </Typography>
              )}
              <Stack direction="row" spacing={1}>
                <TextField
                  select
                  fullWidth
                  label="Zuschlagsart"
                  value={kind}
                  onChange={(event) =>
                    setKind(event.target.value as SurchargeKind)
                  }
                  disabled={busy || proposal === 'loading'}
                >
                  {kinds.map((entry) => (
                    <MenuItem key={entry} value={entry}>
                      {SURCHARGE_KIND_LABELS[entry]}
                    </MenuItem>
                  ))}
                </TextField>
                <Button
                  sx={touch}
                  disabled={
                    busy ||
                    proposal === 'loading' ||
                    drafts.some((rule) => rule.kind === kind)
                  }
                  onClick={addRule}
                >
                  Regel ergänzen
                </Button>
              </Stack>
            </Stack>
          )}
          {error && (
            <Alert severity="error" sx={{ mt: 2 }}>
              {error}
            </Alert>
          )}
        </DialogContent>
        <DialogActions>
          <Button sx={touch} disabled={busy} onClick={onClose}>
            Abbrechen
          </Button>
          <Button
            sx={touch}
            variant="contained"
            color={remove ? 'error' : 'primary'}
            type="submit"
            disabled={busy || proposal === 'loading' || (!remove && invalid)}
          >
            {remove
              ? 'Löschen'
              : profile
              ? 'Speichern'
              : 'Profil bestätigen und speichern'}
          </Button>
        </DialogActions>
      </Box>
    </Dialog>
  )
}

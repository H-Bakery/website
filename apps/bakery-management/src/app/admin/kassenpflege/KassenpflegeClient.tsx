'use client'

import { useCallback, useEffect, useState } from 'react'
import {
  Alert,
  Button,
  Checkbox,
  List,
  ListItem,
  ListItemButton,
  ListItemIcon,
  ListItemText,
  Typography,
} from '@mui/material'
import {
  ErrorState,
  LoadingState,
  PageLayout,
  PageSection,
} from '../../../components/layout'
import { backzettelErrorText } from '../../../lib/backstubeErrors'
import {
  ART_GRUPPEN,
  KENNTNIS_GRUPPEN,
  fetchKassenpflege,
  setErledigt,
  type Kassenpflege,
  type KassenpflegeErledigt,
  type KassenpflegePunkt,
} from '../../../lib/kassenpflegeApi'
import { formatReportDate } from '../../../lib/reportFormat'
import { useSession } from '../../../lib/session'

const TITLE = 'Kassenpflege'

/** `2027-01-05T08:00:00.000Z` → `05.01.2027, 09:00 Uhr` (Berliner Zeit). */
function formatErledigtAm(iso: string): string {
  return `${new Date(iso).toLocaleString('de-DE', {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: 'Europe/Berlin',
  })} Uhr`
}

function Punkte({
  punkte,
  busy,
  onToggle,
}: {
  punkte: (KassenpflegePunkt | KassenpflegeErledigt)[]
  busy: string | null
  onToggle: (key: string, erledigt: boolean) => void
}) {
  return (
    <List disablePadding>
      {punkte.map((p) => {
        const done = 'erledigtAm' in p
        return (
          <ListItem key={p.key} disablePadding divider>
            <ListItemButton
              disabled={busy !== null}
              onClick={() => onToggle(p.key, !done)}
              sx={{ minHeight: 48 }}
            >
              <ListItemIcon>
                <Checkbox
                  edge="start"
                  checked={done}
                  tabIndex={-1}
                  disableRipple
                  inputProps={{
                    'aria-label': done
                      ? `Haken zurücknehmen: ${p.titel}`
                      : `Erledigt: ${p.titel}`,
                  }}
                />
              </ListItemIcon>
              <ListItemText
                primary={p.titel}
                secondary={
                  done
                    ? `Erledigt am ${formatErledigtAm(p.erledigtAm)}${
                        p.erledigtVon ? ` von ${p.erledigtVon}` : ''
                      }`
                    : undefined
                }
              />
            </ListItemButton>
          </ListItem>
        )
      })}
    </List>
  )
}

export default function KassenpflegeClient() {
  const { isLoading: authLoading, isAuthenticated } = useSession()
  const [data, setData] = useState<Kassenpflege | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [actionError, setActionError] = useState('')
  const [busy, setBusy] = useState<string | null>(null)
  const [request, setRequest] = useState(0)

  useEffect(() => {
    if (authLoading) return
    let stale = false
    setLoading(true)
    setError('')
    void fetchKassenpflege().then(
      (result) => {
        if (stale) return
        setData(result)
        setLoading(false)
      },
      (e: unknown) => {
        if (stale) return
        setError(
          backzettelErrorText(
            e,
            'Die Kassenpflege-Liste konnte nicht geladen werden.'
          )
        )
        setLoading(false)
      }
    )
    return () => {
      stale = true
    }
  }, [authLoading, isAuthenticated, request])

  const toggle = useCallback(async (key: string, erledigt: boolean) => {
    setBusy(key)
    setActionError('')
    try {
      setData(await setErledigt(key, erledigt))
    } catch (e) {
      setActionError(
        backzettelErrorText(e, 'Der Haken konnte nicht gespeichert werden.')
      )
    } finally {
      setBusy(null)
    }
  }, [])

  return (
    <PageLayout title={TITLE} width="wide">
      <Typography color="text.secondary">
        Was in der Kasse zu ändern oder anzulegen ist, damit sie zum Sortiment
        in hq passt. Die App schreibt nichts in die Kasse - das machen Sie dort
        selbst und haken es hier ab. Ein Punkt kommt wieder, sobald sich Kassen-
        oder Sortimentswert ändert.
      </Typography>
      {loading ? (
        <LoadingState label="Kassenpflege wird geladen" />
      ) : error ? (
        <ErrorState message={error} onRetry={() => setRequest((n) => n + 1)} />
      ) : data && data.status !== 'ok' ? (
        <Alert severity="warning">{data.message}</Alert>
      ) : (
        data && (
          <>
            {actionError && <Alert severity="error">{actionError}</Alert>}
            <Typography variant="body2" color="text.secondary" role="status">
              {data.kassendaten.von && data.kassendaten.bis
                ? `Kassendaten ${formatReportDate(
                    data.kassendaten.von
                  )} bis ${formatReportDate(data.kassendaten.bis)}. `
                : ''}
              {data.anzahlOffen === 0
                ? 'Nichts mehr offen.'
                : `${data.anzahlOffen} ${
                    data.anzahlOffen === 1 ? 'Punkt' : 'Punkte'
                  } offen.`}
            </Typography>
            {ART_GRUPPEN.map(({ art, titel }) => {
              const punkte = data.offen.filter((p) => p.art === art)
              if (punkte.length === 0) return null
              return (
                <PageSection
                  key={art}
                  title={`${titel} (${punkte.length})`}
                  disablePadding
                >
                  <Punkte punkte={punkte} busy={busy} onToggle={toggle} />
                </PageSection>
              )
            })}
            {data.zurKenntnis.length > 0 && (
              <PageSection
                title={`Zur Kenntnis (${data.zurKenntnis.length})`}
                description="Kein Auftrag und nichts abzuhaken: Tasten ohne Produkt in hq (z. B. Getränke, Pfand) und unsichere Zuordnungen."
              >
                {KENNTNIS_GRUPPEN.map(({ art, titel }) => {
                  const punkte = data.zurKenntnis.filter((p) => p.art === art)
                  if (punkte.length === 0) return null
                  return (
                    <div key={art}>
                      <Typography variant="subtitle2" component="h3">
                        {titel} ({punkte.length})
                      </Typography>
                      <List dense disablePadding>
                        {punkte.map((p) => (
                          <ListItem key={p.key} disableGutters>
                            <ListItemText primary={p.titel} />
                          </ListItem>
                        ))}
                      </List>
                    </div>
                  )
                })}
              </PageSection>
            )}
            {data.erledigt.length > 0 && (
              <PageSection
                title={`Erledigt (${data.erledigt.length})`}
                description="Bleibt hier, bis sich der Wert wieder ändert."
                disablePadding
              >
                <Punkte punkte={data.erledigt} busy={busy} onToggle={toggle} />
              </PageSection>
            )}
            <Button
              sx={{ alignSelf: 'flex-start' }}
              onClick={() => setRequest((n) => n + 1)}
            >
              Neu laden
            </Button>
          </>
        )
      )}
    </PageLayout>
  )
}

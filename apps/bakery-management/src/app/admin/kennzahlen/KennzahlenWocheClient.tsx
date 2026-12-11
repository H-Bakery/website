'use client'

import { useEffect, useState } from 'react'
import { ChevronLeft, ChevronRight } from '@mui/icons-material'
import {
  Button,
  IconButton,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  TextField,
  Typography,
} from '@mui/material'
import {
  ErrorState,
  LoadingState,
  PageLayout,
  PageSection,
} from '../../../components/layout'
import {
  EXPERIMENT_OUTCOMES,
  EXPERIMENT_STATUS,
  fetchExperimente,
  fetchKennzahlenWoche,
  type Experiment,
  type KennzahlenWoche,
  type WochenKachel,
} from '../../../lib/kennzahlenWocheApi'
import { backzettelErrorText } from '../../../lib/backstubeErrors'
import { formatReportDate } from '../../../lib/reportFormat'
import { useSession } from '../../../lib/session'
import { ExperimentDialog, ZielbandDialog } from './EditDialogs'
import {
  Datenstand,
  Empfehlungen,
  KennzahlenKacheln,
  Treiber,
} from './WochenDetails'

const TITLE = 'Kennzahlen & Handlungsempfehlungen'

function ExperimentTable({
  items,
  edit,
}: {
  items: Experiment[]
  edit: (item: Experiment) => void
}) {
  if (!items.length)
    return (
      <Typography color="text.secondary">
        Noch keine Experimente erfasst.
      </Typography>
    )
  return (
    <TableContainer>
      <Table size="small" aria-label="Experiment-Log" sx={{ minWidth: 720 }}>
        <TableHead>
          <TableRow>
            <TableCell>Hypothese und Messgröße</TableCell>
            <TableCell>Zeitraum</TableCell>
            <TableCell>Status</TableCell>
            <TableCell>Ergebnis</TableCell>
            <TableCell>Aktion</TableCell>
          </TableRow>
        </TableHead>
        <TableBody>
          {items.map((item) => (
            <TableRow key={item.id}>
              <TableCell
                component="th"
                scope="row"
                sx={{ overflowWrap: 'anywhere' }}
              >
                {item.hypothese}
                <Typography variant="body2" color="text.secondary">
                  {item.messgroesse}
                </Typography>
              </TableCell>
              <TableCell sx={{ whiteSpace: 'nowrap' }}>
                {formatReportDate(item.start)} bis {formatReportDate(item.ende)}
              </TableCell>
              <TableCell>{EXPERIMENT_STATUS[item.status]}</TableCell>
              <TableCell
                sx={{ overflowWrap: 'anywhere', whiteSpace: 'pre-wrap' }}
              >
                {item.bewertung ? EXPERIMENT_OUTCOMES[item.bewertung] : 'Offen'}
                {item.ergebnis && (
                  <Typography variant="body2">{item.ergebnis}</Typography>
                )}
              </TableCell>
              <TableCell>
                <Button
                  size="small"
                  onClick={() => edit(item)}
                  aria-label={`Experiment bearbeiten: ${item.hypothese}`}
                >
                  Bearbeiten
                </Button>
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </TableContainer>
  )
}

export default function KennzahlenWocheClient() {
  const { isLoading: authLoading, isAuthenticated } = useSession()
  const [request, setRequest] = useState<{ week?: string }>({})
  const [entry, setEntry] = useState('')
  const [data, setData] = useState<KennzahlenWoche | null>(null)
  const [weekLoading, setWeekLoading] = useState(true)
  const [weekError, setWeekError] = useState('')
  const [experiments, setExperiments] = useState<Experiment[] | null>(null)
  const [experimentError, setExperimentError] = useState('')
  const [experimentRequest, setExperimentRequest] = useState(0)
  const [editTile, setEditTile] = useState<WochenKachel | null>(null)
  const [editExperiment, setEditExperiment] = useState<{
    item: Experiment | null
  } | null>(null)

  useEffect(() => {
    if (authLoading) return
    let stale = false
    setWeekLoading(true)
    setWeekError('')
    void fetchKennzahlenWoche(request.week).then(
      (result) => {
        if (stale) return
        setData(result)
        setEntry(result.week)
        setWeekLoading(false)
      },
      (error: unknown) => {
        if (stale) return
        setWeekError(
          backzettelErrorText(
            error,
            'Die Wochenkennzahlen konnten nicht geladen werden.'
          )
        )
        setWeekLoading(false)
      }
    )
    return () => {
      stale = true
    }
  }, [authLoading, isAuthenticated, request])

  useEffect(() => {
    if (authLoading) return
    let stale = false
    setExperimentError('')
    void fetchExperimente().then(
      (result) => {
        if (!stale) setExperiments(result)
      },
      (error: unknown) => {
        if (!stale)
          setExperimentError(
            backzettelErrorText(
              error,
              'Das Experiment-Log konnte nicht geladen werden.'
            )
          )
      }
    )
    return () => {
      stale = true
    }
  }, [authLoading, isAuthenticated, experimentRequest])

  function showWeek(week?: string) {
    setRequest({ week })
  }

  return (
    <PageLayout title={TITLE} width="wide">
      <Stack spacing={1}>
        <Stack
          component="form"
          direction="row"
          flexWrap="wrap"
          useFlexGap
          alignItems="center"
          spacing={1}
          onSubmit={(event) => {
            event.preventDefault()
            showWeek(entry.trim())
          }}
        >
          <IconButton
            aria-label="Vorherige Woche"
            disabled={weekLoading || !data}
            onClick={() => showWeek(data?.vorherige_woche)}
          >
            <ChevronLeft />
          </IconButton>
          <TextField
            size="small"
            label="ISO-Woche"
            placeholder="JJJJ-Www"
            value={entry}
            disabled={weekLoading}
            onChange={(event) => setEntry(event.target.value)}
          />
          <IconButton
            aria-label="Nächste Woche"
            disabled={weekLoading || !data?.naechste_woche}
            onClick={() => showWeek(data?.naechste_woche ?? undefined)}
          >
            <ChevronRight />
          </IconButton>
          <Button
            type="submit"
            variant="outlined"
            disabled={weekLoading || !entry.trim()}
          >
            Anzeigen
          </Button>
          <Button
            disabled={
              weekLoading ||
              (data?.week === data?.letzte_abgeschlossene_woche && !weekError)
            }
            onClick={() => showWeek()}
          >
            Letzte abgeschlossene Woche
          </Button>
        </Stack>
        {data && !weekLoading && !weekError && (
          <Typography role="status" variant="body2" color="text.secondary">
            {formatReportDate(data.von)} bis {formatReportDate(data.bis)}
          </Typography>
        )}
      </Stack>

      {weekLoading ? (
        <LoadingState label="Wochenkennzahlen werden geladen" />
      ) : weekError ? (
        <ErrorState
          message={weekError}
          onRetry={() => showWeek(request.week)}
        />
      ) : (
        data && (
          <>
            <Datenstand sources={data.datenstand} />
            <KennzahlenKacheln data={data} editTarget={setEditTile} />
            <Treiber data={data.treiber} />
            <Empfehlungen data={data} />
          </>
        )
      )}

      <PageSection
        title="Experiment-Log"
        actions={
          <Button
            variant="contained"
            disabled={experiments === null || !!experimentError}
            onClick={() => setEditExperiment({ item: null })}
          >
            Experiment anlegen
          </Button>
        }
      >
        {experimentError ? (
          <ErrorState
            message={experimentError}
            onRetry={() => setExperimentRequest((n) => n + 1)}
          />
        ) : experiments ? (
          <ExperimentTable
            items={experiments}
            edit={(item) => setEditExperiment({ item })}
          />
        ) : (
          <LoadingState dense label="Experimente werden geladen" />
        )}
      </PageSection>

      {editTile && (
        <ZielbandDialog
          tile={editTile}
          close={() => setEditTile(null)}
          saved={() => {
            setEditTile(null)
            showWeek(data?.week)
          }}
        />
      )}
      {editExperiment && (
        <ExperimentDialog
          experiment={editExperiment.item}
          close={() => setEditExperiment(null)}
          saved={(item) => {
            setExperiments((old) =>
              [item, ...(old ?? []).filter((row) => row.id !== item.id)].sort(
                (a, b) => b.start.localeCompare(a.start) || b.id - a.id
              )
            )
            setEditExperiment(null)
          }}
        />
      )}
    </PageLayout>
  )
}

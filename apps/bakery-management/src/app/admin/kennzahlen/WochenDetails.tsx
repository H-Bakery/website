'use client'

import {
  Alert,
  Box,
  Button,
  Chip,
  Paper,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  Typography,
} from '@mui/material'
import { PageSection } from '../../../components/layout'
import {
  type KennzahlenWoche,
  type Positionsrang,
  type WochenKachel,
  type WochenTrend,
} from '../../../lib/kennzahlenWocheApi'
import {
  formatEuro,
  formatPercent,
  formatQuantity,
  formatReportDate,
} from '../../../lib/reportFormat'

const CARD_GRID = {
  display: 'grid',
  gridTemplateColumns: {
    xs: '1fr',
    sm: 'repeat(2, minmax(0, 1fr))',
    lg: 'repeat(3, minmax(0, 1fr))',
  },
  gap: 2,
}

const FREIGABESTATUS = {
  freigegeben: 'Freigegeben',
  geplant: 'Geplant, Freigabe offen',
  fehlt: 'Kein Backzettel',
  zukuenftig: 'Tag steht bevor',
  unbekannt: 'Freigabe nicht prüfbar',
}

export function Datenstand({
  sources,
}: {
  sources: KennzahlenWoche['datenstand']
}) {
  return (
    <PageSection title="Datenstand">
      <Box component="dl" sx={{ ...CARD_GRID, m: 0 }}>
        {sources.map((source) => (
          <Box
            key={source.key}
            sx={{ borderLeft: 2, borderColor: 'divider', pl: 1.5 }}
          >
            <Typography component="dt" variant="subtitle2">
              {source.titel}
            </Typography>
            <Typography
              component="dd"
              variant="body2"
              color="text.secondary"
              sx={{ m: 0 }}
            >
              {source.text}
              {source.hinweis && (
                <Box component="span" sx={{ display: 'block' }}>
                  {source.hinweis}
                </Box>
              )}
              {!!source.gruppenanteile?.length && (
                <Box component="ul" sx={{ mt: 1, mb: 0, pl: 2 }}>
                  {source.gruppenanteile.map(({ gruppe, wert, teilwert }) => (
                    <li key={gruppe}>
                      {gruppe}
                      {' · '}
                      {formatValue(wert, '%')}
                      {teilwert && ' (Teilwert)'}
                    </li>
                  ))}
                </Box>
              )}
              {!!source.freigaben?.length && (
                <Box component="ul" sx={{ mt: 1, mb: 0, pl: 2 }}>
                  {source.freigaben.map(({ datum, status }) => (
                    <li key={datum}>
                      <time dateTime={datum}>{formatReportDate(datum)}</time>
                      {' · '}
                      {FREIGABESTATUS[status]}
                    </li>
                  ))}
                </Box>
              )}
            </Typography>
          </Box>
        ))}
      </Box>
    </PageSection>
  )
}

const ZIELSTATUS = {
  im_band: 'Im Zielband',
  darunter: 'Unter dem Zielband',
  darueber: 'Über dem Zielband',
  kein_ziel: 'Kein Ziel gesetzt',
}

function formatValue(value: number, unit: WochenKachel['einheit']): string {
  if (unit === '%')
    return `${value.toLocaleString('de-DE', {
      minimumFractionDigits: 1,
      maximumFractionDigits: 2,
    })} %`
  if (unit === 'EUR/h') return `${formatEuro(value)}/h`
  if (unit === 'EUR') return formatEuro(value)
  return `${formatQuantity(value)} Bons`
}

function Trend({
  label,
  trend,
  unit,
}: {
  label: string
  trend: WochenTrend
  unit: WochenKachel['einheit']
}) {
  return (
    <Typography variant="body2" color="text.secondary">
      <Box component="span" sx={{ fontWeight: 600, color: 'text.primary' }}>
        {label}{' '}
      </Box>
      {trend.wert !== null && formatValue(trend.wert, unit)}
      {trend.differenz_prozent !== null && (
        <>
          {' '}
          ({trend.differenz_prozent > 0 ? '+' : ''}
          {formatPercent(trend.differenz_prozent)})
        </>
      )}
      {trend.fehlt && (
        <Box component="span" sx={{ display: 'block' }}>
          {trend.fehlt}
        </Box>
      )}
    </Typography>
  )
}

function bandText(tile: WochenKachel) {
  const band = tile.zielband
  if (!band) return 'Kein Ziel gesetzt'
  const min = band.min === null ? null : formatValue(band.min, tile.einheit)
  const max = band.max === null ? null : formatValue(band.max, tile.einheit)
  if (min === null) return `Bis ${max}`
  if (max === null) return `Ab ${min}`
  return `${min} bis ${max}`
}

export function KennzahlenKacheln({
  data,
  editTarget,
}: {
  data: KennzahlenWoche
  editTarget: (tile: WochenKachel) => void
}) {
  return (
    <PageSection
      title="Kennzahlen der Woche"
      data-assist-anker="kennzahlen-kacheln"
    >
      <Stack spacing={2}>
        <Box sx={CARD_GRID}>
          {data.kacheln.map((tile) => (
            <Paper
              key={tile.key}
              variant="outlined"
              component="article"
              sx={{ p: 2 }}
              data-testid={`wochen-kachel-${tile.key}`}
            >
              <Stack spacing={1} sx={{ height: '100%' }}>
                <Typography component="h3" variant="subtitle1" fontWeight={600}>
                  {tile.titel}
                </Typography>
                {tile.wert === null ? (
                  <Typography color="text.secondary">{tile.fehlt}</Typography>
                ) : (
                  <Typography variant="h4" component="p">
                    {formatValue(tile.wert, tile.einheit)}
                    {tile.key === 'umsatz' && ' brutto'}
                  </Typography>
                )}
                {tile.netto != null && (
                  <Typography variant="body2">
                    {formatEuro(tile.netto)} netto
                  </Typography>
                )}
                {tile.netto_hinweis && (
                  <Typography variant="body2">{tile.netto_hinweis}</Typography>
                )}
                {tile.hinweis && (
                  <Typography variant="body2">{tile.hinweis}</Typography>
                )}
                <Trend
                  label="Vorwoche"
                  trend={tile.vorwoche}
                  unit={tile.einheit}
                />
                <Trend
                  label="Vorjahreswoche"
                  trend={tile.vorjahreswoche}
                  unit={tile.einheit}
                />
                <Box sx={{ flexGrow: 1 }} />
                <Stack
                  direction="row"
                  useFlexGap
                  flexWrap="wrap"
                  spacing={1}
                  alignItems="center"
                >
                  <Typography variant="body2">{bandText(tile)}</Typography>
                  {tile.zielband && tile.status === 'ok' && tile.zielstatus && (
                    <Chip
                      size="small"
                      variant="outlined"
                      label={ZIELSTATUS[tile.zielstatus]}
                    />
                  )}
                </Stack>
                <Box>
                  <Button
                    size="small"
                    aria-label={`Zielband bearbeiten: ${tile.titel}`}
                    onClick={() => editTarget(tile)}
                  >
                    Zielband bearbeiten
                  </Button>
                </Box>
                <Typography variant="caption" color="text.secondary">
                  {tile.quellen.join(' · ')}
                </Typography>
              </Stack>
            </Paper>
          ))}
        </Box>
        {data.hinweise.map((hint) => (
          <Typography variant="body2" color="text.secondary" key={hint}>
            {hint}
          </Typography>
        ))}
      </Stack>
    </PageSection>
  )
}

function DisplayNumber({
  value,
  currency = false,
}: {
  value: number | null
  currency?: boolean
}) {
  if (value === null)
    return (
      <Box component="span" aria-label="Daten fehlen">
        –
      </Box>
    )
  return <>{currency ? formatEuro(value) : formatQuantity(value)}</>
}

function RankTable({ label, rows }: { label: string; rows: Positionsrang[] }) {
  return (
    <TableContainer>
      <Table size="small" aria-label={label}>
        <caption>{label}</caption>
        <TableHead>
          <TableRow>
            <TableCell>Warengruppe oder Position</TableCell>
            <TableCell align="right">Umsatz</TableCell>
          </TableRow>
        </TableHead>
        <TableBody>
          {rows.map((row, i) => (
            <TableRow key={`${row.typ}-${row.name}-${i}`}>
              <TableCell component="th" scope="row">
                {row.name}
              </TableCell>
              <TableCell align="right">{formatEuro(row.umsatz)}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </TableContainer>
  )
}

export function Treiber({ data }: { data: KennzahlenWoche['treiber'] }) {
  const { positionen } = data
  return (
    <PageSection title="Treiber">
      <Stack spacing={3}>
        <Box>
          <Typography component="h3" variant="subtitle1" fontWeight={600}>
            Umsatz und Bons je Wochentag
          </Typography>
          <TableContainer>
            <Table
              size="small"
              aria-label="Umsatz und Bons je Wochentag"
              sx={{ minWidth: 620 }}
            >
              <caption>
                Mittel aus den vergleichbaren Tagen der vier Vorwochen.
              </caption>
              <TableHead>
                <TableRow>
                  <TableCell>Wochentag</TableCell>
                  <TableCell align="right">Umsatz</TableCell>
                  <TableCell align="right">Umsatz Ø</TableCell>
                  <TableCell align="right">Bons</TableCell>
                  <TableCell align="right">Bons Ø</TableCell>
                  <TableCell align="right">Vergleichstage</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {data.wochentage.map((row) => (
                  <TableRow key={row.datum}>
                    <TableCell component="th" scope="row">
                      {row.tag}, {formatReportDate(row.datum)}
                      {row.hinweis && (
                        <Typography
                          display="block"
                          variant="caption"
                          color="text.secondary"
                        >
                          {row.hinweis}
                        </Typography>
                      )}
                    </TableCell>
                    <TableCell align="right">
                      <DisplayNumber currency value={row.umsatz} />
                    </TableCell>
                    <TableCell align="right">
                      <DisplayNumber currency value={row.umsatz_mittel} />
                    </TableCell>
                    <TableCell align="right">
                      <DisplayNumber value={row.bons} />
                    </TableCell>
                    <TableCell align="right">
                      <DisplayNumber value={row.bons_mittel} />
                    </TableCell>
                    <TableCell align="right">{row.historie_tage}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </TableContainer>
        </Box>
        <Box>
          <Typography component="h3" variant="subtitle1" fontWeight={600}>
            Stundenprofil
          </Typography>
          {data.stunden.length ? (
            <TableContainer>
              <Table
                size="small"
                aria-label="Stundenprofil"
                sx={{ width: 'auto', minWidth: 220 }}
              >
                <TableHead>
                  <TableRow>
                    <TableCell>Stunde ab</TableCell>
                    <TableCell align="right">Bruttoumsatz</TableCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {data.stunden.map((row) => (
                    <TableRow key={row.stunde}>
                      <TableCell component="th" scope="row">
                        {row.stunde}:00 Uhr
                      </TableCell>
                      <TableCell align="right">
                        {formatEuro(row.umsatz)}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </TableContainer>
          ) : (
            <Typography variant="body2" color="text.secondary">
              Daten fehlen: keine Bons mit Uhrzeit.
            </Typography>
          )}
        </Box>
        <Box>
          <Typography component="h3" variant="subtitle1" fontWeight={600}>
            Warengruppen und Kassenpositionen
          </Typography>
          {positionen.gruppen_ohne_produktrangliste.length > 0 && (
            <Alert severity="info" sx={{ mt: 1 }}>
              Keine Produktrangliste wegen hohem Sammeltasten-Anteil bei{' '}
              {positionen.gruppen_ohne_produktrangliste.join(', ')}.
            </Alert>
          )}
          {positionen.fehlt ? (
            <Typography variant="body2" color="text.secondary">
              {positionen.fehlt}
            </Typography>
          ) : (
            <Box
              sx={{
                display: 'grid',
                gridTemplateColumns: {
                  xs: '1fr',
                  md: 'repeat(2, minmax(0, 1fr))',
                },
                gap: 2,
              }}
            >
              <RankTable label="Höchste Umsätze" rows={positionen.top} />
              <RankTable label="Niedrigste Umsätze" rows={positionen.flop} />
            </Box>
          )}
        </Box>
      </Stack>
    </PageSection>
  )
}

export function Empfehlungen({ data }: { data: KennzahlenWoche }) {
  return (
    <PageSection title="Handlungsempfehlungen">
      {data.empfehlungen.length === 0 ? (
        <Typography color="text.secondary">
          {data.empfehlungen_hinweis}
        </Typography>
      ) : (
        <Box sx={CARD_GRID}>
          {data.empfehlungen.map(({ titel, warum, evidenz, testplan }) => (
            <Paper
              component="article"
              key={titel}
              variant="outlined"
              sx={{ p: 2 }}
            >
              <Stack spacing={1.25} alignItems="flex-start">
                <Chip variant="outlined" size="small" label={evidenz} />
                <Typography component="h3" variant="subtitle1" fontWeight={600}>
                  {titel}
                </Typography>
                <Typography variant="body2">{warum}</Typography>
                <Typography variant="subtitle2">
                  Testplan für {testplan.dauer_wochen} Wochen
                </Typography>
                <Typography variant="body2">{testplan.design}</Typography>
                <Typography variant="body2">
                  <strong>Messgröße</strong> · {testplan.messgroesse}
                </Typography>
                <Typography variant="body2">
                  <strong>Erfolgsschwelle</strong> · {testplan.erfolgsschwelle}
                </Typography>
                <Typography variant="body2">
                  <strong>Leitplanken</strong> · {testplan.leitplanken}
                </Typography>
                <Typography variant="body2">
                  <strong>Abbruch</strong> · {testplan.abbruch}
                </Typography>
              </Stack>
            </Paper>
          ))}
        </Box>
      )}
    </PageSection>
  )
}

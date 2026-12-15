'use client'

import React, { useCallback, useEffect, useRef, useState } from 'react'
import NextLink from 'next/link'
import { useRouter } from 'next/navigation'
import {
  Alert,
  Box,
  Button,
  Card,
  CardActionArea,
  CardContent,
  GlobalStyles,
  IconButton,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  TextField,
  Tooltip,
  Typography,
  useMediaQuery,
  useTheme,
} from '@mui/material'
import {
  AddCircleOutline as NewIcon,
  ChevronLeft as PrevIcon,
  ChevronRight as NextIcon,
  Checklist as PickupIcon,
  ExpandMore as ExpandMoreIcon,
  Print as PrintIcon,
} from '@mui/icons-material'
import ItemsSummary from '../../../../components/preorders/ItemsSummary'
import {
  EmptyState,
  ErrorState,
  KeyFigures,
  LoadingState,
  PageSection,
  useContentWide,
  type KeyFigure,
} from '../../../../components/layout'
import { PreordersPageLayout } from '../PreordersPageLayout'
import PaymentNote from '../../../../components/preorders/PaymentNote'
import PreorderStatusChip from '../../../../components/preorders/PreorderStatusChip'
import {
  fetchPickupPointInfo,
  fetchPreorderDay,
  preorderErrorMessage,
} from '../../../../lib/preordersApi'
import { useOptionalSession } from '../../../../lib/session'
import { abhollisteHref } from '../../../../lib/abholliste'
import {
  CHANNEL_LABELS,
  LADEN_PICKUP,
  canWritePreorders,
  formatCurrency,
  formatDateWithWeekday,
  formatItems,
  formatPickupPlace,
  isBusinessDate,
  closedPickupDay,
  isProductionDay,
  nextProductionDate,
  paymentState,
  shiftDate,
  toBusinessDate,
  variantLabel,
  type PreorderChannel,
  type PickupDays,
  type Preorder,
  type PreorderDay,
} from '../../../../lib/preordersTypes'
import { TOUCH_LINK_STYLE } from '../../../../lib/muiTheme'
import { useIsPrinting } from '../../../../lib/printMode'

/**
 * Druckbild A4, schwarz auf weiß - der Admin-Bereich ist dunkel. Die Farben
 * stehen hier und nicht im `sx`: `TableCell` setzt seine Textfarbe selbst
 * (wie in der Mörsbach-Backliste). AppBar, Navigation, Pfad und Bedien-
 * elemente fallen weg.
 */
const printStyles = (
  <GlobalStyles
    styles={{
      '@page': { size: 'A4', margin: '12mm' },
      '@media print': {
        'html, body': {
          background: '#fff !important',
          color: '#000 !important',
        },
        '.MuiAppBar-root, nav, .MuiDrawer-root, [aria-label="Pfad"]': {
          display: 'none !important',
        },
        main: { padding: '0 !important', width: '100% !important' },
        'main > .MuiToolbar-root': { display: 'none !important' },
        '.preorder-day-root, .preorder-day-root *': {
          color: '#000 !important',
          backgroundColor: 'transparent !important',
          // Paper im Dunkelmodus: Elevation-Verlauf als backgroundImage.
          backgroundImage: 'none !important',
          boxShadow: 'none !important',
        },
        '.preorder-day-root .MuiPaper-root': {
          border: '1px solid #bbb !important',
        },
        // Die Fläche eines Abschnitts nicht umranden: über mehrere Seiten
        // blieb von ihr je Seite nur eine einzelne linke Linie stehen
        // (UI-Runde 2). Die Tabellen tragen ihre eigenen Linien.
        '.preorder-day-root section > .MuiPaper-root': {
          border: 'none !important',
          borderRadius: '0 !important',
        },
        '.preorder-day-root .MuiChip-root': {
          border: '1px solid #000 !important',
        },
        '.preorder-day-root .MuiTableCell-root': {
          borderBottom: '1px solid #bbb',
          padding: '3px 6px',
        },
        // Die Fußnote passt noch aufs Blatt, statt allein eine zweite Seite
        // zu füllen (UI-Runde 2, Sonntag 08.11.).
        '.preorder-day-root .preorder-day-legend': {
          padding: '1.5mm 6px 0 !important',
          fontSize: '8pt',
          lineHeight: 1.3,
        },
        '.preorder-day-root tr': { pageBreakInside: 'avoid' },
        '.preorder-day-root thead': { display: 'table-header-group' },
        '.preorder-day-noprint': { display: 'none !important' },
        // Am Handy zugeklappt - gedruckt wird die Liste immer, mit allen
        // Artikeln statt der Kurzform.
        '.preorder-day-orders-wrap': { display: 'block !important' },
        '.preorder-day-root [aria-controls="preorder-day-orders"]': {
          display: 'none !important',
        },
        // Bestellungen auf A4 (W4-verify r4): feste Spalten, Artikel bekommt
        // den Rest - vorher 13 % Breite, 13 Seiten für 56 Bestellungen, und
        // ein langer Name schob den Status-Chip über den Rand.
        '.preorder-day-orders': { tableLayout: 'fixed', width: '100%' },
        '.preorder-day-orders .preorder-day-items-short': {
          display: 'none !important',
        },
        '.preorder-day-orders .preorder-day-items-full': {
          display: 'inline !important',
        },
        // Silbentrennung statt Bruch an beliebiger Stelle („Gänsefingerkrau|t“,
        // UI-Runde 2); nur ein Wort, das gar nicht passt, bricht noch hart.
        '.preorder-day-orders td, .preorder-day-orders th': {
          overflowWrap: 'break-word',
          hyphens: 'auto',
          fontSize: '9pt',
        },
        // Code | Status | Kunde | Abholung | Artikel (Rest) | Summe - der
        // Status steht vorn (UI-Runde 1: rechts war er am Tablet quer
        // abgeschnitten).
        // Code: 16 Zeichen in 8 pt brauchen 31 mm, der Status-Chip
        // „Storniert“ 22 mm; Kunde und Abholung etwas breiter, die Summe
        // schmaler (UI-Runde 2: „Gemeindeha|us Oberdorf“ bei 22 mm).
        '.preorder-day-orders th:nth-of-type(1)': { width: '31mm' },
        '.preorder-day-orders th:nth-of-type(2)': { width: '22mm' },
        '.preorder-day-orders th:nth-of-type(3)': { width: '29mm' },
        '.preorder-day-orders th:nth-of-type(4)': { width: '24mm' },
        '.preorder-day-orders th:nth-of-type(6)': { width: '22mm' },
        // Namen nicht silbentrennen (wie auf der Abholliste).
        '.preorder-day-orders td:nth-of-type(3)': { hyphens: 'manual' },
        // Codes sind am Bildschirm Links - auf Papier nicht unterstreichen.
        '.preorder-day-orders a': { textDecoration: 'none !important' },
        '.preorder-day-orders td:first-of-type': {
          fontSize: '8pt',
          overflowWrap: 'normal',
          hyphens: 'manual',
        },
        // Der Code-Link ist am Bildschirm 44 px hoch (Touch) - auf Papier
        // stand er dadurch tiefer als die Nachbarzellen.
        '.preorder-day-orders td:first-of-type a': {
          display: 'inline !important',
          minHeight: '0 !important',
        },
        // „nicht bezahlt“ in einer Zeile unter dem Betrag, nicht in drei.
        '.preorder-day-orders .preorder-money [data-payment]': {
          fontSize: '8pt !important',
          hyphens: 'manual',
        },
        '.preorder-day-orders .preorder-money [data-payment="unpaid"]': {
          whiteSpace: 'nowrap !important',
        },
        '.preorder-day-orders .MuiChip-root': {
          height: 'auto',
          maxWidth: '100%',
        },
        '.preorder-day-orders .MuiChip-label': {
          padding: '0 4px',
          whiteSpace: 'normal',
          // „Abgeh|olt“: Status nur an Wortgrenzen umbrechen.
          overflowWrap: 'normal',
        },
        // Telefon und Zahlungshinweis (Typography body2) nicht größer als
        // der Name daneben.
        '.preorder-day-orders td .MuiTypography-root': {
          fontSize: 'inherit',
        },
      },
    }}
  />
)

/**
 * Schmalere Zellen am Telefon; die Summen-Tabelle passt so auf 390 px. Am
 * Bildschirm stehen die Artikel kurz (erste drei), gedruckt alle.
 */
const COMPACT_TABLE = {
  '& td, & th': { px: { xs: 1, sm: 2 } },
  '& td:first-of-type, & th:first-of-type': { pl: { xs: 2, md: 3 } },
  '& td:last-of-type, & th:last-of-type': { pr: { xs: 2, md: 3 } },
  '& .preorder-day-items-full': { display: 'none' },
} as const

/**
 * Die Bestellungen als Karten, solange die Tabelle nicht neben die
 * Seitenleiste passt (Handy, Tablet quer bis knapp 1250 px): Status, Abholung und
 * Summe bleiben sichtbar statt seitlich außer Sicht. Wie in der Tabelle:
 * Stornierte grau und durchgestrichen - die Erstattung daneben nicht.
 */
function DayOrderCards({ preorders }: { preorders: Preorder[] }) {
  return (
    <Stack
      component="ul"
      spacing={1}
      aria-label="Bestellungen des Tages"
      sx={{ listStyle: 'none', p: 0, m: 0 }}
    >
      {preorders.map((p) => {
        const cancelled = p.status === 'storniert'
        const struck = cancelled
          ? { textDecoration: 'line-through', color: 'text.secondary' }
          : undefined
        return (
          <Card
            key={p.id}
            component="li"
            data-testid="preorder-day-card"
            sx={
              cancelled
                ? { border: 1, borderStyle: 'dashed', borderColor: 'divider' }
                : undefined
            }
          >
            <CardActionArea
              component={NextLink}
              href={`/admin/preorders/${p.id}`}
            >
              <CardContent sx={{ p: 1.5, '&:last-child': { pb: 1.5 } }}>
                <Stack
                  direction="row"
                  justifyContent="space-between"
                  alignItems="flex-start"
                  spacing={1}
                >
                  <Box sx={{ minWidth: 0 }}>
                    <Typography
                      sx={{
                        fontWeight: 600,
                        overflowWrap: 'anywhere',
                        ...struck,
                      }}
                    >
                      {p.customerName}
                    </Typography>
                    {p.customerPhone && (
                      <Typography variant="body2" color="text.secondary">
                        {p.customerPhone}
                      </Typography>
                    )}
                  </Box>
                  <PreorderStatusChip preorder={p} />
                </Stack>
                <Typography variant="body2" color="text.secondary">
                  {formatPickupPlace(p)}
                </Typography>
                <Typography
                  variant="body2"
                  component="div"
                  sx={{ mt: 0.5, ...struck }}
                >
                  <ItemsSummary items={p.items} max={3} />
                </Typography>
                <Stack
                  direction="row"
                  justifyContent="space-between"
                  alignItems="baseline"
                  spacing={1}
                  sx={{ mt: 0.5 }}
                >
                  <Typography
                    variant="body2"
                    color="text.secondary"
                    sx={{ fontFamily: 'monospace' }}
                  >
                    {p.code}
                  </Typography>
                  <Box className="preorder-money" sx={{ textAlign: 'right' }}>
                    <Typography
                      component="span"
                      variant="body2"
                      className="preorder-total"
                      sx={{ fontWeight: 600, ...struck }}
                    >
                      {formatCurrency(p.total)}
                    </Typography>
                    {paymentState(p).kind === 'paid' ? (
                      ' ✓'
                    ) : (
                      <PaymentNote preorder={p} />
                    )}
                  </Box>
                </Stack>
              </CardContent>
            </CardActionArea>
          </Card>
        )
      })}
    </Stack>
  )
}

/** Vorheriger/nächster Produktionstag (Montag übersprungen). */
function stepDay(date: string, direction: 1 | -1): string {
  let day = shiftDate(date, direction)
  while (!isProductionDay(day)) day = shiftDate(day, direction)
  return day
}

/**
 * P3: Tagesübersicht - was an einem Abholtag vorbestellt ist, summiert je
 * Produkt und Sorte (für die Backstube), dazu die Bestellungen und ein
 * A4-Druck. Gerechnet wird auf dem Server (`GET /api/preorders/day`);
 * stornierte zählen nirgends mit.
 */
export default function PreorderDayClient({
  initialDate,
}: {
  initialDate?: string
}) {
  const router = useRouter()
  const session = useOptionalSession()
  const canWrite = canWritePreorders(session?.user?.role ?? null)
  const theme = useTheme()
  const wide = useMediaQuery(theme.breakpoints.up('md'))
  // Tabelle nur, wenn sie neben der Seitenleiste ganz passt - quer am
  // Tablet lag die Summe sonst seitlich außer Sicht. Gedruckt wird immer
  // die Tabelle.
  const contentWide = useContentWide()
  const printing = useIsPrinting()
  const ordersAsTable = contentWide || printing
  // Leer starten: der Vorgabetag kommt aus der Uhr (Hydration).
  const [date, setDate] = useState(initialDate ?? '')
  // Der Tag merkt sich, für welches Datum er geladen wurde: nach einem
  // Tageswechsel steht bis zur Antwort „wird geladen“ da - nie der alte Tag
  // unter dem neuen Titel (und „Drucken“ druckte ihn so).
  const [loaded, setLoaded] = useState<{
    date: string
    day: PreorderDay
  } | null>(null)
  const day = loaded?.date === date ? loaded.day : null
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  // Gesperrte Abholtage vom Server (Z14); `null` = nur der Ruhetag.
  const [pickupDays, setPickupDays] = useState<PickupDays | null>(null)

  // Vorgabetag: der nächste Tag, an dem abgeholt werden kann - Schließtage
  // des Kalenders übersprungen. Ohne Antwort des Servers gilt nur der Montag.
  useEffect(() => {
    let active = true
    const today = toBusinessDate(new Date())
    const applyDays = (days: PickupDays | null) => {
      if (!active) return
      setPickupDays(days)
      setDate((current) =>
        isBusinessDate(current) ? current : nextProductionDate(today, days)
      )
    }
    fetchPickupPointInfo()
      .then((info) => applyDays(info.pickupDays))
      .catch(() => applyDays(null))
    return () => {
      active = false
    }
  }, [])
  const closedDay = closedPickupDay(pickupDays, date, false)

  // Nur die letzte Anfrage zählt (wie Liste und Abholliste): beim schnellen
  // Blättern kam die Antwort des Vortags sonst nach der des neuen Tags an
  // und blieb stehen.
  const requestRef = useRef(0)
  const load = useCallback(async () => {
    const id = ++requestRef.current
    if (!isBusinessDate(date)) {
      setLoading(false)
      return
    }
    setLoading(true)
    setError(null)
    try {
      const next = await fetchPreorderDay(date)
      if (id !== requestRef.current) return
      setLoaded({ date, day: next })
    } catch (err) {
      if (id !== requestRef.current) return
      setLoaded(null)
      setError(
        preorderErrorMessage(
          err,
          'Die Tagesübersicht konnte nicht geladen werden.'
        )
      )
    } finally {
      if (id === requestRef.current) setLoading(false)
    }
  }, [date])

  useEffect(() => {
    load()
  }, [load])

  const changeDate = (next: string) => {
    setDate(next)
    if (isBusinessDate(next)) {
      router.replace(`/admin/preorders/tag?date=${next}`, { scroll: false })
    }
  }

  const summary = day?.summary
  /** Gar nichts bestellt (auch nichts storniert): ein Satz statt vier Flächen voller Nullen. */
  const emptyDay = day !== null && day.preorders.length === 0
  const ladenCount = day
    ? day.preorders.filter((p) => !p.pickupPointId && p.status !== 'storniert')
        .length
    : 0
  const places: Array<{
    key: string
    name: string
    count: number
    detail: string | null
  }> = day
    ? [
        ...(ladenCount > 0 || !day.pickupPointId
          ? [{ key: 'laden', name: 'Laden', count: ladenCount, detail: null }]
          : []),
        ...day.pickupPoints.map((p) => ({
          key: `point-${p.id}`,
          name: p.name,
          count: p.preorderCount,
          detail:
            [
              p.window ? `Übergabe ${p.window} Uhr` : null,
              p.active === false ? 'inaktiv' : null,
            ]
              .filter(Boolean)
              .join(' · ') || null,
        })),
      ]
    : []
  const cancelledCount = day
    ? day.preorders.filter((p) => p.status === 'storniert').length
    : 0
  const channels = summary
    ? (Object.entries(summary.byChannel) as Array<[PreorderChannel, number]>)
        .filter(([, n]) => n > 0)
        .map(([c, n]) => `${CHANNEL_LABELS[c] ?? c} ${n}`)
        .join(' · ')
    : ''
  // Bestellungen am Handy erst auf Tipp (die Summen sind die Hauptsache,
  // die Liste war dort ~10.000 px lang). Gedruckt wird sie immer.
  const [ordersChoice, setOrdersChoice] = useState<boolean | null>(null)
  const ordersOpen = ordersChoice ?? wide

  const figures: KeyFigure[] = summary
    ? [
        {
          label: 'Bestellungen',
          value: String(summary.count),
          hint: `${summary.byStatus.offen} offen · ${summary.byStatus.bereit} bereit · ${summary.byStatus.abgeholt} abgeholt`,
        },
        { label: 'Summe', value: formatCurrency(summary.total) },
        {
          label: 'Noch zu kassieren',
          value: formatCurrency(summary.unpaidTotal),
          tone: summary.unpaidTotal > 0 ? 'warning' : 'default',
          hint:
            [
              (summary.topUpTotal ?? 0) > 0
                ? `davon ${formatCurrency(
                    summary.topUpTotal ?? 0
                  )} Rest aus schon bezahlten Bestellungen`
                : null,
              (summary.handedOverUnpaidTotal ?? 0) > 0
                ? `+ ${formatCurrency(
                    summary.handedOverUnpaidTotal ?? 0
                  )} ohne Zahlung übergeben`
                : null,
            ]
              .filter(Boolean)
              .join(' · ') || undefined,
        },
        ...((summary.refundTotal ?? 0) > 0
          ? [
              {
                label: 'Zu erstatten',
                value: formatCurrency(summary.refundTotal ?? 0),
                tone: 'warning' as const,
                hint: `${
                  summary.refundCount ?? 0
                } bezahlt und storniert oder billiger geworden`,
              },
            ]
          : []),
      ]
    : []

  const dateNav = (
    <Stack
      direction="row"
      spacing={0.5}
      alignItems="center"
      sx={{ flex: { xs: '1 1 100%', sm: 'none' } }}
    >
      <Tooltip title="Vorheriger Backtag">
        <span>
          <IconButton
            aria-label="Vorheriger Backtag"
            onClick={() => changeDate(stepDay(date, -1))}
            disabled={!isBusinessDate(date)}
          >
            <PrevIcon />
          </IconButton>
        </span>
      </Tooltip>
      <TextField
        label="Abholtag"
        type="date"
        size="small"
        value={date}
        onChange={(event) => changeDate(event.target.value)}
        InputLabelProps={{ shrink: true }}
        sx={{ minWidth: 160, flex: { xs: 1, sm: 'none' } }}
      />
      <Tooltip title="Nächster Backtag">
        <span>
          <IconButton
            aria-label="Nächster Backtag"
            onClick={() => changeDate(stepDay(date, 1))}
            disabled={!isBusinessDate(date)}
          >
            <NextIcon />
          </IconButton>
        </span>
      </Tooltip>
    </Stack>
  )

  return (
    <Box className="preorder-day-root">
      {printStyles}
      <PreordersPageLayout
        // Das Datum bleibt zusammen („Mi, 18.11.2026“) - bei 1180 px brach
        // der Titel sonst nach „Mi,“ um (UI-Runde 2).
        title={`Vorbestellungen ${
          isBusinessDate(date)
            ? formatDateWithWeekday(date).replace(/ /g, '\u00a0')
            : ''
        }`.trim()}
        actions={
          <>
            {dateNav}
            {isBusinessDate(date) && (
              <Button
                component={NextLink}
                href={abhollisteHref(date, LADEN_PICKUP)}
                variant="outlined"
                startIcon={<PickupIcon />}
              >
                Abholliste
              </Button>
            )}
            <Button
              variant="outlined"
              startIcon={<PrintIcon />}
              onClick={() => window.print()}
              disabled={!day || emptyDay}
            >
              Drucken
            </Button>
          </>
        }
      >
        {isBusinessDate(date) && !isProductionDay(date) ? (
          <Alert severity="info" className="preorder-day-noprint">
            Montag ist Ruhetag - an diesem Tag wird nicht gebacken.
          </Alert>
        ) : (
          closedDay?.code === 'geschlossen' && (
            <Alert
              severity="info"
              className="preorder-day-noprint"
              data-testid="preorder-day-closed"
            >
              An diesem Tag ist die Bäckerei geschlossen
              {closedDay.reason ? ` (${closedDay.reason})` : ''} - neue
              Vorbestellungen sind für diesen Tag nicht möglich.
            </Alert>
          )
        )}

        {error && (
          <Box className="preorder-day-noprint">
            <ErrorState message={error} onRetry={load} />
          </Box>
        )}

        {!day && (loading || (!error && isBusinessDate(date))) ? (
          <LoadingState label="Tagesübersicht wird geladen …" />
        ) : emptyDay ? (
          <EmptyState
            data-testid="preorder-day-empty"
            title="Für diesen Tag ist nichts vorbestellt."
            action={
              canWrite && !closedDay ? (
                <Button
                  component={NextLink}
                  href={`/admin/preorders/neu?date=${date}`}
                  variant="contained"
                  startIcon={<NewIcon />}
                >
                  Vorbestellung erfassen
                </Button>
              ) : undefined
            }
          />
        ) : (
          day &&
          summary && (
            <>
              <KeyFigures items={figures} aria-label="Kennzahlen des Tages" />

              {places.length > 0 && (
                // W4-Verifikation Runde 5: Abholorte samt Laden - „Laden 18“
                // im Bestellweg ist nicht die Zahl an der Theke. Seit UI-Runde 1
                // ein eigener Abschnitt statt eines losen Textblocks.
                <PageSection
                  title="Abholorte"
                  data-testid="preorder-day-places"
                >
                  <Box
                    component="ul"
                    aria-label="Abholorte"
                    className="preorder-day-places"
                    sx={{ listStyle: 'none', m: 0, p: 0 }}
                  >
                    {places.map((place) => (
                      <Box
                        component="li"
                        key={place.key}
                        sx={{
                          display: 'flex',
                          alignItems: 'baseline',
                          justifyContent: 'space-between',
                          gap: 2,
                          py: 0.75,
                          '&:not(:last-of-type)': {
                            borderBottom: 1,
                            borderColor: 'divider',
                          },
                        }}
                      >
                        <Box sx={{ minWidth: 0 }}>
                          <Typography component="span">{place.name}</Typography>
                          {place.detail && (
                            <Typography
                              component="span"
                              variant="body2"
                              color="text.secondary"
                            >
                              {' '}
                              · {place.detail}
                            </Typography>
                          )}
                        </Box>
                        <Typography
                          component="span"
                          sx={{ fontWeight: 600, whiteSpace: 'nowrap' }}
                        >
                          {place.count}{' '}
                          {place.count === 1 ? 'Bestellung' : 'Bestellungen'}
                        </Typography>
                      </Box>
                    ))}
                  </Box>
                </PageSection>
              )}

              <PageSection
                data-assist-anker="vorbestellungen-summen"
                title="Summen je Produkt"
                description="Stornierte zählen nicht mit."
                disablePadding={day.sums.length > 0}
              >
                {day.sums.length === 0 ? (
                  // Nur noch, wenn alles storniert ist - ein Tag ganz ohne
                  // Bestellungen zeigt oben den Leerzustand.
                  <Typography color="text.secondary">
                    Nichts zu backen - alle Bestellungen sind storniert.
                  </Typography>
                ) : (
                  <TableContainer>
                    <Table
                      size="small"
                      aria-label="Summen je Produkt und Sorte"
                      sx={COMPACT_TABLE}
                    >
                      <TableHead>
                        <TableRow>
                          <TableCell>Produkt</TableCell>
                          <TableCell>Sorte</TableCell>
                          <TableCell align="right">Menge</TableCell>
                          <TableCell align="right">Bestellungen</TableCell>
                        </TableRow>
                      </TableHead>
                      <TableBody>
                        {day.sums.map((sum) => (
                          <TableRow key={`${sum.productId}|${sum.variant}`}>
                            <TableCell>{sum.name}</TableCell>
                            <TableCell>
                              {variantLabel(sum.variant) || '–'}
                            </TableCell>
                            <TableCell
                              align="right"
                              sx={{
                                fontWeight: 700,
                                fontSize: '1.05rem',
                                fontVariantNumeric: 'tabular-nums',
                              }}
                            >
                              {sum.quantity}
                              {sum.unit === 'Stück' ? '' : ` ${sum.unit}`}
                            </TableCell>
                            <TableCell align="right">{sum.preorders}</TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </TableContainer>
                )}
              </PageSection>

              <PageSection
                // Wie die Kachel ohne Stornierte; die stehen grau in der
                // Tabelle und als „dazu … storniert“ (UI-Runde 1: 62 gegen 69).
                title={`Bestellungen (${
                  day.preorders.length - cancelledCount
                })`}
                description={
                  [
                    cancelledCount > 0
                      ? `dazu ${cancelledCount} storniert`
                      : null,
                    channels ? `Bestellweg: ${channels}` : null,
                  ]
                    .filter(Boolean)
                    .join(' · ') || undefined
                }
                // Karten stehen selbst auf Flächen - keine Fläche in der Fläche.
                variant={ordersAsTable ? 'card' : 'plain'}
                disablePadding={day.preorders.length > 0 && ordersOpen}
                actions={
                  day.preorders.length > 0 ? (
                    <Button
                      onClick={() => setOrdersChoice(!ordersOpen)}
                      aria-expanded={ordersOpen}
                      aria-controls="preorder-day-orders"
                      endIcon={
                        <ExpandMoreIcon
                          sx={{
                            transition: 'transform 0.2s',
                            transform: ordersOpen ? 'rotate(180deg)' : 'none',
                          }}
                        />
                      }
                    >
                      {ordersOpen ? 'Ausblenden' : 'Anzeigen'}
                    </Button>
                  ) : undefined
                }
              >
                {day.preorders.length === 0 ? (
                  <Typography color="text.secondary">Keine.</Typography>
                ) : (
                  <Box
                    id="preorder-day-orders"
                    className="preorder-day-orders-wrap"
                    sx={{ display: ordersOpen ? 'block' : 'none' }}
                  >
                    {ordersAsTable ? (
                      <TableContainer>
                        <Table
                          size="small"
                          aria-label="Bestellungen des Tages"
                          className="preorder-day-orders"
                          sx={COMPACT_TABLE}
                        >
                          <TableHead>
                            <TableRow>
                              <TableCell>Code</TableCell>
                              <TableCell>Status</TableCell>
                              <TableCell>Kunde</TableCell>
                              <TableCell>Abholung</TableCell>
                              <TableCell>Artikel</TableCell>
                              <TableCell align="right">Summe</TableCell>
                            </TableRow>
                          </TableHead>
                          <TableBody>
                            {day.preorders.map((p) => (
                              <TableRow
                                key={p.id}
                                sx={{
                                  verticalAlign: 'top',
                                  ...(p.status === 'storniert' && {
                                    '& td': { color: 'text.secondary' },
                                    // Durchgestrichen wird die Bestellung, nicht
                                    // die Erstattung daneben: „37,00 € erstatten“
                                    // ist eine offene Aufgabe (W4-verify r4).
                                    '& td:not(.preorder-money), & .preorder-total':
                                      { textDecoration: 'line-through' },
                                  }),
                                }}
                              >
                                <TableCell
                                  sx={{
                                    fontFamily: 'monospace',
                                    fontSize: '0.8125rem',
                                    whiteSpace: 'nowrap',
                                  }}
                                >
                                  <NextLink
                                    href={`/admin/preorders/${p.id}`}
                                    style={{
                                      color: 'inherit',
                                      ...TOUCH_LINK_STYLE,
                                      // Text oben wie in den Nachbarzellen,
                                      // die Tippfläche bleibt 44 px.
                                      alignItems: 'flex-start',
                                    }}
                                  >
                                    {p.code}
                                  </NextLink>
                                </TableCell>
                                <TableCell>
                                  <PreorderStatusChip preorder={p} />
                                </TableCell>
                                {/* Schmaler als vorher, damit die Tabelle quer am
                                  Laden-Tablet (1180 px) bis „Summe“ passt
                                  (UI-Runde 1); lange Namen brechen um. */}
                                <TableCell
                                  sx={{
                                    minWidth: 120,
                                    overflowWrap: 'anywhere',
                                  }}
                                >
                                  {p.customerName}
                                  {p.customerPhone && (
                                    <Typography
                                      variant="body2"
                                      color="text.secondary"
                                    >
                                      {p.customerPhone}
                                    </Typography>
                                  )}
                                </TableCell>
                                <TableCell>{formatPickupPlace(p)}</TableCell>
                                <TableCell sx={{ minWidth: 160 }}>
                                  <span className="preorder-day-items-full">
                                    {formatItems(p.items)}
                                  </span>
                                  <span className="preorder-day-items-short">
                                    <ItemsSummary items={p.items} max={3} />
                                  </span>
                                </TableCell>
                                <TableCell
                                  align="right"
                                  className="preorder-money"
                                  sx={{ whiteSpace: 'nowrap' }}
                                >
                                  <span className="preorder-total">
                                    {formatCurrency(p.total)}
                                  </span>
                                  {paymentState(p).kind === 'paid' ? (
                                    ' ✓'
                                  ) : (
                                    <PaymentNote preorder={p} />
                                  )}
                                </TableCell>
                              </TableRow>
                            ))}
                          </TableBody>
                        </Table>
                      </TableContainer>
                    ) : (
                      <DayOrderCards preorders={day.preorders} />
                    )}
                    <Typography
                      variant="caption"
                      color="text.secondary"
                      className="preorder-day-legend"
                      sx={{
                        px: ordersAsTable ? { xs: 2, md: 3 } : 0,
                        py: 1.5,
                        display: 'block',
                      }}
                    >
                      ✓ = bezahlt, Betrag stimmt. Ein offener Rest oder eine
                      Erstattung steht mit Betrag in der Zeile. Stornierte
                      stehen grau in der Liste und zählen in keiner Summe -
                      außer schon Bezahltes unter „Zu erstatten“.
                    </Typography>
                  </Box>
                )}
              </PageSection>
            </>
          )
        )}
      </PreordersPageLayout>
    </Box>
  )
}

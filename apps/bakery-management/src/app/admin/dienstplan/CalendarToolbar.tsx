'use client'
import React from 'react'
import {
  Box,
  Button,
  IconButton,
  ListItemIcon,
  ListItemText,
  Menu,
  MenuItem,
  Popover,
  TextField,
  ToggleButton,
  ToggleButtonGroup,
  Tooltip,
  Typography,
} from '@mui/material'
import {
  CalendarMonth as PickIcon,
  ChevronLeft as PrevIcon,
  ChevronRight as NextIcon,
  History as BatchesIcon,
  MoreHoriz as MoreIcon,
  Repeat as RepeatIcon,
  Schedule as TemplatesIcon,
} from '@mui/icons-material'
import {
  CALENDAR_VIEWS,
  CALENDAR_VIEW_LABELS,
  formatPeriodTitle,
  periodStart,
  stepPeriod,
  YEAR_MAX,
  YEAR_MIN,
  type AreaFilter,
  type CalendarView,
} from '../../../lib/dienstplanCalendar'
import { TOUCH_MEDIA } from '../../../lib/muiTheme'
import { AreaFilterButtons } from './AreaFilterButtons'
import { InfoPopoverButton } from './HoursInfo'
import { visuallyHidden } from './weekParts'

/** Beschriftung der Navigation je Ansicht. */
const PERIOD_NAV: Record<
  CalendarView,
  { label: string; prev: string; next: string; testId: string }
> = {
  woche: {
    label: 'Woche',
    prev: 'Vorige Woche',
    next: 'Nächste Woche',
    testId: 'week-navigator',
  },
  monat: {
    label: 'Monat',
    prev: 'Voriger Monat',
    next: 'Nächster Monat',
    testId: 'month-navigator',
  },
  jahr: {
    label: 'Jahr',
    prev: 'Voriges Jahr',
    next: 'Nächstes Jahr',
    testId: 'year-navigator',
  },
}

/** Testkennung des Titels je Ansicht. */
const TITLE_TEST_ID: Record<CalendarView, string> = {
  woche: 'week-title',
  monat: 'month-title',
  jahr: 'year-title',
}

/** Bedienhinweis je Ansicht - hinter dem Info-Knopf, nicht dauernd da. */
export const SECTION_HINT: Record<CalendarView, string> = {
  woche:
    'Leere Zelle antippen: Schicht oder Abwesenheit anlegen. Eintrag antippen: bearbeiten. Personen ohne Eintrag in der Woche stehen je Bereich in einer Zeile - „Einblenden“ zeigt sie.',
  monat:
    'Tag einer Person antippen: Schicht oder Abwesenheit anlegen oder bearbeiten. Datum im Kopf antippen: Woche. Punkt = Schicht.',
  jahr: 'Monat im Kopf antippen: Monatsansicht. Abwesenheit antippen: bearbeiten, leeren Monat: Abwesenheit eintragen. Rechts das Urlaubskonto des Jahres.',
}

/** Woche am Handy: Tag für Tag statt Raster (`WeekAgenda`). */
export const AGENDA_HINT =
  'Oben einen Tag wählen. Name ohne Eintrag antippen: Schicht oder Abwesenheit anlegen. Eintrag antippen: bearbeiten, „+“ neben der Person: weiteren Eintrag anlegen.'

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/

/** Ohne Großbuchstaben: die Knöpfe der Leiste sind Wörter, keine Schilder. */
const PLAIN = { textTransform: 'none' } as const

/**
 * Die eine Leiste über dem Kalender (TASK-092): Zeitraum blättern mit dem
 * Titel („KW 51 · 14.12. – 20.12.2026“) in der Mitte, Woche wählen,
 * „Heute“; Ansicht und Bereich; Seltenes (Schichtvorlagen, Wiederholen,
 * Letzte Wiederholungen) hinter „Mehr“; der Bedienhinweis hinter dem
 * Info-Knopf. Breit steht alles in einer Zeile, schmal bricht der Filter in
 * eine zweite.
 */
export function CalendarToolbar({
  view,
  start,
  today,
  area,
  titleId,
  showHint,
  agenda = false,
  onPeriod,
  onView,
  onArea,
  onTemplates,
  onRepeat,
  onBatches,
  batchesDisabled,
}: {
  view: CalendarView
  start: string
  today: string
  area: AreaFilter
  titleId: string
  showHint: boolean
  /** Woche am Handy als Tagesansicht - eigener Hinweis. */
  agenda?: boolean
  onPeriod: (start: string) => void
  onView: (view: CalendarView) => void
  onArea: (area: AreaFilter) => void
  onTemplates: () => void
  onRepeat: () => void
  onBatches: () => void
  batchesDisabled: boolean
}) {
  const nav = PERIOD_NAV[view]
  const min = view === 'jahr' ? `${YEAR_MIN}-01-01` : undefined
  const max = view === 'jahr' ? `${YEAR_MAX}-01-01` : undefined
  const go = (direction: 1 | -1) => {
    const target = stepPeriod(view, start, direction)
    if (!target) return null
    if ((min && target < min) || (max && target > max)) return null
    return target
  }
  const prev = go(-1)
  const next = go(1)
  const todayStart = periodStart(view, today)
  const title = formatPeriodTitle(view, start)
  const [weekPart, rangePart] =
    view === 'woche' ? title.split(' · ') : [title, null]

  const arrow = (
    target: string | null,
    text: string,
    icon: React.ReactNode
  ) => (
    <Tooltip title={text}>
      {/* span: ein gesperrter Knopf löst keinen Tooltip aus */}
      <span>
        <IconButton
          aria-label={text}
          disabled={!target}
          onClick={() => target && onPeriod(target)}
        >
          {icon}
        </IconButton>
      </span>
    </Tooltip>
  )

  return (
    <Box
      sx={{
        display: 'flex',
        flexWrap: 'wrap',
        alignItems: 'center',
        columnGap: { xs: 1, sm: 2 },
        rowGap: 1,
        px: { xs: 1, sm: 2 },
        py: 1.5,
        '@media print': { px: 0 },
      }}
    >
      <Box
        role="group"
        aria-label={`${nav.label} wechseln`}
        data-testid={nav.testId}
        sx={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: { xs: 'space-between', sm: 'flex-start' },
          gap: 0.5,
          flex: { xs: '1 1 100%', sm: '0 1 auto' },
          minWidth: 0,
          order: 1,
        }}
      >
        <Box sx={{ '@media print': { display: 'none' } }}>
          {arrow(prev, nav.prev, <PrevIcon />)}
        </Box>
        <Typography
          id={titleId}
          variant="h2"
          component="h2"
          data-testid={TITLE_TEST_ID[view]}
          sx={{
            minWidth: { xs: 0, sm: view === 'woche' ? 150 : 140 },
            textAlign: 'center',
            fontVariantNumeric: 'tabular-nums',
            lineHeight: 1.2,
          }}
        >
          {view === 'jahr' && (
            <Box component="span" sx={visuallyHidden}>
              Jahr{' '}
            </Box>
          )}
          <Box
            component="span"
            aria-live="polite"
            data-testid={`${nav.testId}-value`}
          >
            {view === 'jahr' ? start.slice(0, 4) : weekPart}
          </Box>
          {rangePart && (
            <>
              <Box component="span" sx={visuallyHidden}>
                {' · '}
              </Box>
              <Box
                component="span"
                sx={{
                  display: 'block',
                  typography: 'body2',
                  color: 'text.secondary',
                  whiteSpace: 'nowrap',
                }}
              >
                {rangePart}
              </Box>
            </>
          )}
        </Typography>
        <Box sx={{ '@media print': { display: 'none' } }}>
          {arrow(next, nav.next, <NextIcon />)}
        </Box>
        {view === 'woche' && (
          <WeekPicker value={start} onChange={(date) => onPeriod(date)} />
        )}
        <Button
          variant="text"
          disabled={start === todayStart}
          onClick={() => onPeriod(todayStart)}
          sx={{ ...PLAIN, '@media print': { display: 'none' } }}
        >
          Heute
        </Button>
      </Box>

      <ToggleButtonGroup
        exclusive
        size="small"
        value={view}
        onChange={(_, value: CalendarView | null) => value && onView(value)}
        aria-label="Ansicht"
        sx={{ order: 2, '@media print': { display: 'none' } }}
      >
        {CALENDAR_VIEWS.map((v) => (
          <ToggleButton
            key={v}
            value={v}
            sx={{ ...PLAIN, px: 1.5, [TOUCH_MEDIA]: { minWidth: 44 } }}
          >
            {CALENDAR_VIEW_LABELS[v]}
          </ToggleButton>
        ))}
      </ToggleButtonGroup>
      <Box
        sx={{
          order: { xs: 4, sm: 3 },
          flex: { xs: '1 1 100%', sm: '0 1 auto' },
          '@media print': { display: 'none' },
        }}
      >
        <AreaFilterButtons area={area} onChange={onArea} />
      </Box>
      <Box
        sx={{
          display: 'flex',
          alignItems: 'center',
          gap: 0.5,
          ml: 'auto',
          // Handy: neben der Ansicht (Zeile 2), sonst nach dem Bereich wie im DOM.
          order: { xs: 3, sm: 4 },
          '@media print': { display: 'none' },
        }}
      >
        {showHint && (
          <InfoPopoverButton
            text={{
              title: 'So geht’s',
              paragraphs: [
                agenda && view === 'woche' ? AGENDA_HINT : SECTION_HINT[view],
              ],
            }}
            label="Hinweis zur Bedienung"
          />
        )}
        <MoreMenu
          onTemplates={onTemplates}
          onRepeat={onRepeat}
          onBatches={onBatches}
          batchesDisabled={batchesDisabled}
        />
      </Box>
    </Box>
  )
}

/**
 * Woche wählen: das Kalender-Symbol öffnet ein sichtbares Datumsfeld,
 * „Anzeigen“ (oder Enter) springt in die Woche des Tags (Montag rechnet die
 * Seite). Erst beim Bestätigen - beim Tippen wäre jedes halbe Jahr („0002“)
 * schon ein gültiges Datum und ein Sprung.
 */
function WeekPicker({
  value,
  onChange,
}: {
  value: string
  onChange: (date: string) => void
}) {
  const [anchor, setAnchor] = React.useState<HTMLElement | null>(null)
  const [draft, setDraft] = React.useState(value)
  const fieldId = React.useId()
  const valid = ISO_DATE.test(draft)
  return (
    <>
      <Tooltip title="Woche wählen">
        <IconButton
          aria-label="Woche wählen"
          aria-haspopup="dialog"
          aria-expanded={anchor !== null}
          onClick={(event) => {
            setDraft(value)
            setAnchor(event.currentTarget)
          }}
          sx={{
            [TOUCH_MEDIA]: { width: 44, height: 44 },
            '@media print': { display: 'none' },
          }}
        >
          <PickIcon fontSize="small" />
        </IconButton>
      </Tooltip>
      <Popover
        open={anchor !== null}
        anchorEl={anchor}
        onClose={() => setAnchor(null)}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'left' }}
        slotProps={{
          paper: { role: 'dialog', 'aria-label': 'Woche wählen' },
        }}
      >
        <Box
          component="form"
          onSubmit={(event: React.FormEvent) => {
            event.preventDefault()
            if (!valid) return
            setAnchor(null)
            onChange(draft)
          }}
          sx={{ display: 'flex', alignItems: 'center', gap: 1, p: 1.5 }}
        >
          <TextField
            id={fieldId}
            type="date"
            size="small"
            label="Tag in der Woche"
            autoFocus
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            InputLabelProps={{ shrink: true }}
          />
          <Button
            type="submit"
            variant="contained"
            disabled={!valid}
            sx={PLAIN}
          >
            Anzeigen
          </Button>
        </Box>
      </Popover>
    </>
  )
}

/** Selten gebraucht: Schichtvorlagen, Wiederholen, Letzte Wiederholungen. */
function MoreMenu({
  onTemplates,
  onRepeat,
  onBatches,
  batchesDisabled,
}: {
  onTemplates: () => void
  onRepeat: () => void
  onBatches: () => void
  batchesDisabled: boolean
}) {
  const [anchor, setAnchor] = React.useState<HTMLElement | null>(null)
  const menuId = React.useId()
  const buttonId = React.useId()
  const pick = (action: () => void) => () => {
    setAnchor(null)
    action()
  }
  return (
    <>
      <Button
        id={buttonId}
        aria-haspopup="menu"
        aria-expanded={anchor !== null}
        aria-controls={anchor ? menuId : undefined}
        onClick={(e) => setAnchor(e.currentTarget)}
        startIcon={<MoreIcon />}
        variant="outlined"
        sx={{ ...PLAIN, borderColor: 'divider', color: 'text.primary' }}
      >
        Mehr
      </Button>
      <Menu
        id={menuId}
        anchorEl={anchor}
        open={anchor !== null}
        onClose={() => setAnchor(null)}
        MenuListProps={{ 'aria-labelledby': buttonId }}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }}
        transformOrigin={{ vertical: 'top', horizontal: 'right' }}
      >
        <MenuItem onClick={pick(onTemplates)}>
          <ListItemIcon>
            <TemplatesIcon fontSize="small" />
          </ListItemIcon>
          <ListItemText>Schichtvorlagen</ListItemText>
        </MenuItem>
        <MenuItem onClick={pick(onRepeat)}>
          <ListItemIcon>
            <RepeatIcon fontSize="small" />
          </ListItemIcon>
          <ListItemText>Schichten wiederholen</ListItemText>
        </MenuItem>
        <MenuItem onClick={pick(onBatches)} disabled={batchesDisabled}>
          <ListItemIcon>
            <BatchesIcon fontSize="small" />
          </ListItemIcon>
          <ListItemText>Letzte Wiederholungen</ListItemText>
        </MenuItem>
      </Menu>
    </>
  )
}

'use client'
import React from 'react'
import {
  Alert,
  Box,
  Button,
  Collapse,
  IconButton,
  Popover,
  Typography,
} from '@mui/material'
import {
  ExpandLess as LessIcon,
  ExpandMore as MoreIcon,
  InfoOutlined as InfoIcon,
} from '@mui/icons-material'
import {
  HOURS_INFO_ORDER,
  hoursInfo,
  dienstplanInfo,
  type HoursInfoContext,
  type HoursInfo,
  type DienstplanInfoKey,
} from '../../../lib/dienstplanInfo'
import {
  formatDateDe,
  type MinimumWageCheck,
  type PeriodHours,
} from '../../../lib/dienstplanApi'
import { TOUCH_MEDIA } from '../../../lib/muiTheme'

/**
 * Kleiner (i)-Knopf neben einer Bezeichnung: antippen oder klicken öffnet
 * die Erklärung der Regel (`dienstplanInfo.ts`) als Popover - kein Tooltip,
 * weil Touch kein Hover kennt. Escape oder ein Tipp daneben schließt.
 */
export function InfoButton({
  info,
  context,
}: {
  info: DienstplanInfoKey
  context?: HoursInfoContext
}) {
  return (
    <InfoPopoverButton text={dienstplanInfo(info, context)} infoKey={info} />
  )
}

export function InfoPopoverButton({
  text,
  infoKey,
  label = `Erklärung: ${text.title}`,
}: {
  text: HoursInfo
  infoKey?: DienstplanInfoKey
  label?: string
}) {
  const [anchor, setAnchor] = React.useState<HTMLElement | null>(null)
  const id = React.useId()
  return (
    <>
      <IconButton
        size="small"
        aria-label={label}
        aria-haspopup="dialog"
        aria-expanded={anchor !== null}
        aria-controls={anchor ? id : undefined}
        data-testid={infoKey ? `info-${infoKey}` : undefined}
        onClick={(e) => {
          // nicht die Zeile/Karte darunter auslösen
          e.stopPropagation()
          setAnchor(e.currentTarget)
        }}
        sx={
          infoKey
            ? {
                p: 0.25,
                ml: 0.25,
                // die Zeile nicht höher machen als der Text
                my: '-4px',
                verticalAlign: 'middle',
                color: 'text.secondary',
                // Touch: 44 px Trefferfläche, ohne die Bezeichnung umzubrechen -
                // die Fläche wächst unsichtbar über den kleinen Knopf hinaus.
                [TOUCH_MEDIA]: {
                  '&::after': {
                    content: '""',
                    position: 'absolute',
                    inset: -12,
                  },
                },
              }
            : { width: 44, height: 44, color: 'text.secondary' }
        }
      >
        <InfoIcon sx={{ fontSize: 16 }} />
      </IconButton>
      <Popover
        id={id}
        open={anchor !== null}
        anchorEl={anchor}
        onClose={() => setAnchor(null)}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'left' }}
        transformOrigin={{ vertical: 'top', horizontal: 'left' }}
        slotProps={{
          paper: {
            role: 'dialog',
            'aria-label': text.title,
            sx: { p: 2, maxWidth: 340 },
          } as object,
        }}
      >
        <Box data-testid={infoKey ? `info-popover-${infoKey}` : undefined}>
          <InfoContent text={text} />
        </Box>
      </Popover>
    </>
  )
}

export function MinimumWageNote({ check }: { check?: MinimumWageCheck }) {
  if (check?.warning)
    return (
      <Typography variant="caption" display="block" color="warning.main">
        {check.warning.message}
      </Typography>
    )
  if (check?.status === 'no-config')
    return (
      <Typography variant="caption" display="block" color="text.secondary">
        Mindestlohn nicht hinterlegt
      </Typography>
    )
  return null
}

export function PeriodMinimumWageNotes({ period }: { period: PeriodHours }) {
  return (
    <>
      {period.minimumWageWarnings?.map((warning) => (
        <Alert key={warning.date} severity="warning" sx={{ my: 0.5 }}>
          {formatDateDe(warning.date)} · {warning.message}
        </Alert>
      ))}
      {period.minimumWageConfigured === false && (
        <MinimumWageNote
          check={{ status: 'no-config', limitCents: null, warning: null }}
        />
      )}
    </>
  )
}

export function MonthEndWageLabel() {
  return (
    <Typography
      component="span"
      variant="caption"
      color="text.secondary"
      sx={{ display: 'block' }}
    >
      {hoursInfo('monatsletzter').title} <InfoButton info="monatsletzter" />
    </Typography>
  )
}

function InfoContent({
  text,
  headingComponent = 'h2',
}: {
  text: HoursInfo
  headingComponent?: 'h2' | 'h4'
}) {
  return (
    <>
      <Typography
        variant="subtitle2"
        component={headingComponent}
        sx={{ mb: 0.5 }}
      >
        {text.title}
      </Typography>
      {text.paragraphs.map((p) => (
        <Typography
          key={p}
          variant="body2"
          color="text.secondary"
          sx={{ mb: 0.75, '&:last-of-type': { mb: 0 } }}
        >
          {p}
        </Typography>
      ))}
    </>
  )
}

/**
 * „So rechnet die App“: alle Regeln der Stunden auf einen Blick,
 * eingeklappt - dieselben Texte wie die (i)-Knöpfe.
 */
export function HowItWorks({ context }: { context: HoursInfoContext }) {
  const [open, setOpen] = React.useState(false)
  const id = React.useId()
  return (
    <Box data-testid="hours-how-it-works">
      <Button
        size="small"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        aria-controls={id}
        startIcon={<InfoIcon />}
        endIcon={open ? <LessIcon /> : <MoreIcon />}
        sx={{ [TOUCH_MEDIA]: { minHeight: 44 } }}
      >
        So rechnet die App
      </Button>
      <Collapse in={open} unmountOnExit>
        <Box
          id={id}
          sx={{
            mt: 1,
            p: { xs: 1.5, md: 2 },
            borderRadius: 1,
            bgcolor: 'action.hover',
            display: 'grid',
            gap: 2,
            gridTemplateColumns: {
              xs: '1fr',
              md: 'repeat(2, minmax(0, 1fr))',
              lg: 'repeat(3, minmax(0, 1fr))',
            },
          }}
        >
          {HOURS_INFO_ORDER.map((key) => (
            <Box key={key}>
              <InfoContent
                text={hoursInfo(key, context)}
                headingComponent="h4"
              />
            </Box>
          ))}
        </Box>
      </Collapse>
    </Box>
  )
}

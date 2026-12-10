'use client'

import React from 'react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { Box, Button, ToggleButton, ToggleButtonGroup } from '@mui/material'
import { DayNavigator } from '../../../../components/layout'
import {
  dienstplanHref,
  formatMonthTitle,
  initialDienstplanMonth,
  parseAreaFilter,
  parseMonth,
  parseStundenView,
  parseYear,
  periodStart,
  stepPeriod,
  stundenHref,
  STUNDEN_VIEWS,
  STUNDEN_VIEW_LABELS,
  YEAR_MAX,
  YEAR_MIN,
  type AreaFilter,
  type StundenView,
} from '../../../../lib/dienstplanCalendar'
import { AreaFilterButtons } from '../AreaFilterButtons'
import { DienstplanPageLayout } from '../DienstplanPageLayout'
import { HoursDrawer, HoursOverviewSection } from '../HoursOverview'
import { useHoursOverview } from '../useHoursOverview'
import { AbrechnungSection } from './AbrechnungSection'
import { AbgleichSection } from './abgleich/AbgleichSection'
import { PayrollOverviewSection } from './PayrollOverview'
import { Stundenmeldung } from './Stundenmeldung'
import { PlanIstPanel } from './PlanIstPanel'
import { ZeiterfassungStatusLine } from './ZeiterfassungStatusLine'
import { usePayrollOverview } from './usePayrollOverview'

export default function StundenClient({
  month,
  area,
  view,
}: {
  month?: string
  area?: string
  view?: string
}) {
  const router = useRouter()
  const monthFromUrl = parseYear(month?.slice(0, 4)) ? parseMonth(month) : null
  const areaFromUrl = parseAreaFilter(area)
  const viewFromUrl = parseStundenView(view)
  const [search, setSearch] = React.useState({
    month: monthFromUrl,
    area: areaFromUrl,
    view: viewFromUrl,
  })
  const [employeeId, setEmployeeId] = React.useState<number | null>(null)

  React.useEffect(() => {
    setSearch({ month: monthFromUrl, area: areaFromUrl, view: viewFromUrl })
    setEmployeeId(null)
  }, [monthFromUrl, areaFromUrl, viewFromUrl])

  const activeView = search.view ?? 'stunden'
  const monthKey = search.month?.slice(0, 7)
  const { state, today, retry } = useHoursOverview({
    month: monthKey,
    area: search.area,
    enabled: activeView === 'stunden',
  })
  const payroll = usePayrollOverview(
    activeView === 'lohn',
    monthKey,
    search.area
  )
  const overview = state.status === 'ok' ? state.value : null
  const payrollOverview =
    payroll.state.status === 'ok' ? payroll.state.value : null
  const boxToday = payrollOverview?.today ?? today
  const todayMonth = boxToday ? periodStart('monat', boxToday) : undefined
  const start =
    search.month ??
    overview?.periods.month.from ??
    payrollOverview?.period.from ??
    (activeView === 'abgleich' ? `${initialDienstplanMonth()}-01` : undefined)
  const planSearch = start
    ? dienstplanHref({ view: 'monat', start, area: search.area }).split('?')[1]
    : undefined
  const navigate = (
    nextMonth: string | undefined,
    nextArea: AreaFilter,
    nextView = search.view
  ) => {
    setSearch({ month: nextMonth ?? null, area: nextArea, view: nextView })
    setEmployeeId(null)
    router.replace(stundenHref(nextMonth, nextArea, nextView), {
      scroll: false,
    })
  }

  return (
    <DienstplanPageLayout
      title="Stunden & Lohn"
      tabSearch={{ '/admin/dienstplan': planSearch }}
    >
      <ToggleButtonGroup
        exclusive
        size="small"
        value={activeView}
        onChange={(_, nextView: StundenView | null) =>
          nextView && navigate(start, search.area, nextView)
        }
        aria-label="Ansicht Stunden & Lohn"
        sx={{ alignSelf: 'flex-start', '@media print': { display: 'none' } }}
      >
        {STUNDEN_VIEWS.map((option) => (
          <ToggleButton key={option} value={option} sx={{ minHeight: 44 }}>
            {STUNDEN_VIEW_LABELS[option]}
          </ToggleButton>
        ))}
      </ToggleButtonGroup>
      <Box
        sx={{
          display: 'flex',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: 1,
          '@media print': { display: 'none' },
        }}
      >
        {start && (
          <DayNavigator
            value={start}
            label="Monat"
            display={formatMonthTitle(start)}
            onChange={(date) => navigate(date, search.area)}
            step={(date, direction) => stepPeriod('monat', date, direction)}
            min={`${YEAR_MIN}-01-01`}
            max={`${YEAR_MAX}-12-01`}
            prevLabel="Voriger Monat"
            nextLabel="Nächster Monat"
            today={todayMonth}
            data-testid="month-navigator"
          />
        )}
        {activeView !== 'abgleich' && (
          <AreaFilterButtons
            area={search.area}
            onChange={(nextArea) => navigate(start, nextArea)}
          />
        )}
        <Button
          component={Link}
          href={`/admin/dienstplan/stunden/rechner${
            start ? `?monat=${start.slice(0, 7)}` : ''
          }`}
          sx={{ minHeight: 44 }}
        >
          Brutto-Netto-Rechner
        </Button>
        {start && activeView === 'stunden' && (
          <Stundenmeldung key={start.slice(0, 7)} month={start.slice(0, 7)} />
        )}
      </Box>
      {activeView === 'abgleich' ? (
        start && (
          <AbgleichSection key={start.slice(0, 7)} month={start.slice(0, 7)} />
        )
      ) : activeView === 'lohn' ? (
        <PayrollOverviewSection state={payroll.state} onRetry={payroll.retry} />
      ) : (
        <>
          {start && (
            <AbrechnungSection
              key={start.slice(0, 7)}
              month={start.slice(0, 7)}
            />
          )}
          <ZeiterfassungStatusLine />
          <HoursOverviewSection
            state={state}
            onRetry={retry}
            onOpen={setEmployeeId}
          />
          {start && (
            <PlanIstPanel
              key={`${start}:${search.area}`}
              month={start.slice(0, 7)}
              area={search.area}
            />
          )}
          <HoursDrawer
            employee={overview?.employees.find((e) => e.id === employeeId)}
            state={state}
            onRetry={retry}
            onClose={() => setEmployeeId(null)}
            onBenefitSaved={retry}
          />
        </>
      )}
    </DienstplanPageLayout>
  )
}

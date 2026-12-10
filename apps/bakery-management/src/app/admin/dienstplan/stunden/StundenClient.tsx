'use client'

import React from 'react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { Box, Button } from '@mui/material'
import { DayNavigator } from '../../../../components/layout'
import {
  dienstplanHref,
  formatMonthTitle,
  parseAreaFilter,
  parseMonth,
  parseYear,
  periodStart,
  stepPeriod,
  stundenHref,
  YEAR_MAX,
  YEAR_MIN,
  type AreaFilter,
} from '../../../../lib/dienstplanCalendar'
import { AreaFilterButtons } from '../AreaFilterButtons'
import { DienstplanPageLayout } from '../DienstplanPageLayout'
import { HoursDrawer, HoursOverviewSection } from '../HoursOverview'
import { useHoursOverview } from '../useHoursOverview'
import { AbrechnungSection } from './AbrechnungSection'
import { Stundenmeldung } from './Stundenmeldung'
import { ZeiterfassungStatusLine } from './ZeiterfassungStatusLine'

export default function StundenClient({
  month,
  area,
}: {
  month?: string
  area?: string
}) {
  const router = useRouter()
  const monthFromUrl = parseYear(month?.slice(0, 4)) ? parseMonth(month) : null
  const areaFromUrl = parseAreaFilter(area)
  const [search, setSearch] = React.useState({
    month: monthFromUrl,
    area: areaFromUrl,
  })
  const [employeeId, setEmployeeId] = React.useState<number | null>(null)

  React.useEffect(() => {
    setSearch({ month: monthFromUrl, area: areaFromUrl })
    setEmployeeId(null)
  }, [monthFromUrl, areaFromUrl])

  const { state, today, retry } = useHoursOverview({
    month: search.month?.slice(0, 7),
    area: search.area,
  })
  const overview = state.status === 'ok' ? state.value : null
  const todayMonth = today ? periodStart('monat', today) : undefined
  const start = search.month ?? overview?.periods.month.from
  const planSearch = start
    ? dienstplanHref({ view: 'monat', start, area: search.area }).split('?')[1]
    : undefined
  const navigate = (nextMonth: string | undefined, nextArea: AreaFilter) => {
    setSearch({ month: nextMonth ?? null, area: nextArea })
    setEmployeeId(null)
    router.replace(stundenHref(nextMonth, nextArea), { scroll: false })
  }

  return (
    <DienstplanPageLayout
      title="Stunden & Lohn"
      tabSearch={{ '/admin/dienstplan': planSearch }}
    >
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
        <AreaFilterButtons
          area={search.area}
          onChange={(nextArea) => navigate(start, nextArea)}
        />
        <Button
          component={Link}
          href={`/admin/dienstplan/stunden/rechner${
            start ? `?monat=${start.slice(0, 7)}` : ''
          }`}
          sx={{ minHeight: 44 }}
        >
          Brutto-Netto-Rechner
        </Button>
        {start && (
          <Stundenmeldung key={start.slice(0, 7)} month={start.slice(0, 7)} />
        )}
      </Box>
      {start && (
        <AbrechnungSection key={start.slice(0, 7)} month={start.slice(0, 7)} />
      )}
      <ZeiterfassungStatusLine />
      <HoursOverviewSection
        state={state}
        onRetry={retry}
        onOpen={setEmployeeId}
      />
      <HoursDrawer
        employee={overview?.employees.find((e) => e.id === employeeId)}
        state={state}
        onRetry={retry}
        onClose={() => setEmployeeId(null)}
        onBenefitSaved={retry}
      />
    </DienstplanPageLayout>
  )
}

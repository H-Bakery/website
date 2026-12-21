'use client'

import React, { useEffect, useState } from 'react'
import Link from 'next/link'
import { Box, Button, Stack, Typography } from '@mui/material'
import { apiClient } from '@bakery/shared/data-access'
import {
  ErrorState,
  KeyFigures,
  LoadingState,
  PageLayout,
  PageSection,
} from '../../components/layout'
import TargetsTile from '../../components/targets/TargetsTile'
import ExternSyncHinweis from './ExternSyncHinweis'
import { abhollisteHref, waitingForPickup } from '../../lib/abholliste'
import {
  DELTAS_PENDING_MAX_RELOADS,
  DELTAS_PENDING_RELOAD_MS,
  fetchBackzettelDay,
} from '../../lib/backzettelApi'
import { openDeltas } from '../../lib/backzettelFormat'
import { fetchPartners, fetchVisits } from '../../lib/partnerApi'
import {
  formatEuro,
  formatPercent,
  formatReportDate,
  formatReportDateLong,
} from '../../lib/reportFormat'
import { shiftDate, toBusinessDate } from '../../lib/partnerTypes'
import { isPilotPathAllowed } from '../../lib/pilotMode'
import { APP_EINGANG_VOLL, countInboxAttention } from '../../lib/eingangApi'
import { fetchPreorderDay } from '../../lib/preordersApi'
import { fetchExpensesWithoutReceipt } from '../../lib/receiptsApi'
import { fetchRestDay } from '../../lib/restApi'
import { hasBackstubeRights, isPathAllowedForRole } from '../../lib/roles'
import { useOptionalSession } from '../../lib/session'

/** Kennzahlen des jüngsten Kassentags, vom Server geladen. */
export interface LatestReportTile {
  date: string
  weekday: string
  revenue: number
  receiptCount: number
  avgReceipt: number
  cashShare: number
  cardShare: number
}

interface Props {
  latestReport: LatestReportTile | null
  reportsAvailable: boolean
}

type CardLoader = (
  today: string,
  reload: { count: number; after: (delay: number) => void }
) => Promise<React.ReactNode>

function TodayCard({
  today,
  title,
  description,
  href,
  action,
  load,
}: {
  today: string
  title: string
  description?: string
  href: string
  action: string
  load: CardLoader
}) {
  const [state, setState] = useState<
    { content: React.ReactNode } | { error: true } | null
  >(null)
  const [retry, setRetry] = useState(0)

  useEffect(() => {
    let active = true
    let timer: ReturnType<typeof setTimeout> | undefined
    function request(count: number) {
      load(today, {
        count,
        after: (delay) => {
          if (active) timer = setTimeout(() => request(count + 1), delay)
        },
      }).then(
        (content) => {
          if (active) setState({ content })
        },
        () => {
          if (active) setState({ error: true })
        }
      )
    }
    request(0)
    return () => {
      active = false
      clearTimeout(timer)
    }
  }, [load, today, retry])

  return (
    <PageSection
      title={title}
      description={description}
      actions={<CardLink href={href}>{action}</CardLink>}
    >
      {!state ? (
        <LoadingState dense />
      ) : 'error' in state ? (
        <ErrorState
          message="Nicht geladen."
          onRetry={() => {
            setState(null)
            setRetry((value) => value + 1)
          }}
        />
      ) : typeof state.content === 'string' ? (
        <Typography variant="body2">{state.content}</Typography>
      ) : (
        state.content
      )}
    </PageSection>
  )
}

function CardLink({
  href,
  children,
}: {
  href: string
  children: React.ReactNode
}) {
  return (
    <Button
      component={Link}
      href={href}
      variant="outlined"
      sx={{ minHeight: 48 }}
    >
      {children}
    </Button>
  )
}

const loadBackzettel: CardLoader = async (today, reload) => {
  const result = await fetchBackzettelDay(shiftDate(today, 1))
  switch (result.status) {
    case 'no-config':
      return 'Offen – die Stammdaten fehlen.'
    case 'ruhetag':
      return result.message
    case 'draft':
      return 'Noch nicht freigegeben.'
    case 'confirmed': {
      let deltas = 'Keine erfasst'
      if (result.deltasPending === null) {
        deltas = 'Offen – die Stammdaten fehlen.'
      } else if (result.deltasPending === true) {
        if (reload.count < DELTAS_PENDING_MAX_RELOADS) {
          const delay = reload.count === 0 ? 1 : 2
          reload.after(DELTAS_PENDING_RELOAD_MS * delay)
          deltas = 'Nachträge werden noch ermittelt.'
        } else {
          deltas = 'Offen – Nachträge noch nicht vollständig ermittelt.'
        }
      } else if (result.deltas.length) {
        const open = openDeltas(result).length
        deltas = `${result.deltas.length} seit Freigabe, davon ${open} offen`
      }
      return (
        <KeyFigures
          variant="plain"
          dense
          items={[
            { label: 'Status', value: 'Freigegeben' },
            { label: 'Nachträge', value: deltas },
          ]}
        />
      )
    }
  }
}

async function loadPreorders(today: string): Promise<React.ReactNode> {
  const day = await fetchPreorderDay(today)
  if (!day?.summary) throw new Error('Die Tagesübersicht fehlt.')
  const { summary, preorders } = day
  if (summary.count === 0) return 'Keine Vorbestellungen für heute.'
  return (
    <KeyFigures
      variant="plain"
      dense
      items={[
        { label: 'Bestellungen', value: summary.count },
        {
          label: 'Noch abzuholen',
          value: waitingForPickup(preorders).length,
        },
        {
          label: 'Offene Zahlungen',
          value: formatEuro(summary.unpaidTotal),
          hint: summary.handedOverUnpaidTotal
            ? `Zusätzlich ohne Zahlung übergeben: ${formatEuro(
                summary.handedOverUnpaidTotal
              )}`
            : undefined,
        },
      ]}
    />
  )
}

async function loadInbox(): Promise<React.ReactNode> {
  const { open, replies, appOpen } = await countInboxAttention()
  if (open === 0 && replies === 0) return 'Nichts offen.'
  const parts = []
  if (open > 0) parts.push(`${open} neu`)
  if (replies > 0) {
    parts.push(replies === 1 ? '1 Antwort da' : `${replies} Antworten da`)
  }
  if (appOpen >= APP_EINGANG_VOLL) {
    // Die API nimmt dann keine App-Bestellungen mehr an (Review #274)
    parts.push(
      `Kunden-App: ${appOpen} offen - neue Bestellungen werden abgelehnt, bitte abarbeiten`
    )
  }
  return parts.join(' · ')
}

const VISIT_LOOKBACK_DAYS = 60

async function loadLastVisit(today: string): Promise<React.ReactNode> {
  const partners = await fetchPartners()
  const range = { from: shiftDate(today, -VISIT_LOOKBACK_DAYS), to: today }
  // Die Besuchsliste ist je Partner bereits chronologisch sortiert.
  const dates = await Promise.all(
    partners.map(
      async ({ id }) => (await fetchVisits(id, range)).at(-1)?.businessDate
    )
  )
  const latest = dates.reduce<string | undefined>(
    (last, date) => (date && (!last || date > last) ? date : last),
    undefined
  )
  return latest
    ? `Letzter Besuch: ${formatReportDate(latest)}`
    : `Kein Besuch in den letzten ${VISIT_LOOKBACK_DAYS} Tagen.`
}

async function loadRest(today: string): Promise<React.ReactNode> {
  const day = await fetchRestDay(today)
  if (day.status === 'no-config') return 'Offen – die Stammdaten fehlen.'
  if (day.status === 'ruhetag' || day.status === 'geschlossen') {
    return 'Heute geschlossen.'
  }
  const { countedRows, rows } = day.summary
  if (countedRows === 0) return 'Heute noch keine Zählung gespeichert.'
  if (countedRows < rows) return 'Heute teilweise gezählt.'
  return 'Heute gezählt.'
}

async function loadReceipts(today: string): Promise<React.ReactNode> {
  const result = await fetchExpensesWithoutReceipt(today.slice(0, 7))
  if (!result.available)
    return 'Für diesen Monat sind keine Bankbuchungen verfügbar.'
  if (!result.transactions.length)
    return 'Diesen Monat sind alle Ausgaben belegt.'
  return (
    <KeyFigures
      variant="plain"
      dense
      items={[
        {
          label: 'Ausgaben ohne Beleg in diesem Monat',
          value: result.transactions.length,
        },
      ]}
    />
  )
}

function ProductStatus() {
  const [status, setStatus] = useState<string | null>(null)
  useEffect(() => {
    let active = true
    apiClient.get<unknown[]>('/api/products').then(
      ({ success, data }) => {
        if (!active) return
        const products =
          success && Array.isArray(data) && data.length
            ? `${data.length} Produkte`
            : 'Kein Sortiment verfügbar'
        setStatus(
          success ? `API erreichbar · ${products}` : 'API nicht erreichbar'
        )
      },
      () => {
        if (active) setStatus('API nicht erreichbar')
      }
    )
    return () => {
      active = false
    }
  }, [])
  return (
    <Typography variant="caption" color="text.secondary" role="status">
      {status ?? 'API wird geprüft …'}
    </Typography>
  )
}

export default function HeuteClient({ latestReport, reportsAvailable }: Props) {
  const session = useOptionalSession()
  const role = session?.user?.role
  const sessionKind = session?.sessionKind
  const allowed = (href: string) =>
    Boolean(sessionKind) &&
    isPathAllowedForRole(href, role, sessionKind) &&
    isPilotPathAllowed(href)

  // Browser-Ortszeit wie in Vorbestellungen und Backschrank.
  const [date, setDate] = useState<Date | null>(null)
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>
    function updateDate() {
      const now = new Date()
      setDate(now)
      const midnight = new Date(now)
      midnight.setHours(24, 0, 0, 0)
      timer = setTimeout(updateDate, midnight.getTime() - now.getTime())
    }
    updateDate()
    return () => clearTimeout(timer)
  }, [])

  const today = date ? toBusinessDate(date) : ''
  const tomorrow = today && shiftDate(today, 1)
  const backzettel = `/admin/backzettel/${tomorrow}`
  const pickup = abhollisteHref(today)
  const rest = `/admin/rest?date=${today}`
  const report = latestReport && `/admin/reports/${latestReport.date}`
  const receiptPhoto = '/admin/finance/belege?foto=1'

  if (!allowed('/admin')) return null

  return (
    <PageLayout
      title="Heute"
      subtitle={date?.toLocaleDateString('de-DE', {
        weekday: 'long',
        day: 'numeric',
        month: 'long',
        year: 'numeric',
      })}
    >
      {(role === 'inhaber' || role === 'verkauf') && <ExternSyncHinweis />}
      {today && (
        <Box
          key={today}
          data-assist-anker="heute-karten"
          sx={{
            display: 'grid',
            gridTemplateColumns: {
              xs: 'minmax(0, 1fr)',
              sm: 'repeat(2, minmax(0, 1fr))',
            },
            gap: 2,
          }}
        >
          {allowed(backzettel) && (
            <TodayCard
              today={today}
              title="Backzettel morgen"
              href={backzettel}
              action={hasBackstubeRights(role) ? 'Planen/Freigeben' : 'Ansehen'}
              load={loadBackzettel}
            />
          )}
          {allowed(pickup) && (
            <TodayCard
              today={today}
              title="Vorbestellungen heute"
              description="Alle Abholorte"
              href={pickup}
              action="Abholliste"
              load={loadPreorders}
            />
          )}
          {allowed('/admin/preorders/eingang') &&
            (role === 'inhaber' || role === 'verkauf') && (
              <TodayCard
                today={today}
                title="WhatsApp-Eingang"
                description="Bestellungen aus dem Warenkorb, noch nicht gespeichert"
                href="/admin/preorders/eingang"
                action="Eingang öffnen"
                load={loadInbox}
              />
            )}
          {allowed('/admin/partners') && (
            <TodayCard
              today={today}
              title="Backschrank"
              href="/admin/partners"
              action="Backschrank öffnen"
              load={loadLastVisit}
            />
          )}
          {allowed(rest) && (role === 'inhaber' || role === 'verkauf') && (
            <TodayCard
              today={today}
              title="Rest am Abend"
              href={rest}
              action="Zählung öffnen"
              load={loadRest}
            />
          )}
          {allowed('/admin/reports') && (
            <PageSection
              title="Kasse"
              description={
                latestReport
                  ? `Stand: ${formatReportDateLong(
                      latestReport.date,
                      latestReport.weekday
                    )}`
                  : undefined
              }
              actions={
                report && allowed(report) ? (
                  <CardLink href={report}>Tagesbericht öffnen</CardLink>
                ) : (
                  <CardLink href="/admin/reports">Kasse öffnen</CardLink>
                )
              }
            >
              <Stack spacing={2}>
                {latestReport ? (
                  <KeyFigures
                    variant="plain"
                    dense
                    aria-label="Letzter Tagesabschluss"
                    items={[
                      {
                        label: 'Tagesumsatz',
                        value: formatEuro(latestReport.revenue),
                      },
                      { label: 'Bons', value: latestReport.receiptCount },
                      {
                        label: 'Ø Bon',
                        value: formatEuro(latestReport.avgReceipt),
                        hint: `${formatPercent(
                          latestReport.cashShare
                        )} bar · ${formatPercent(
                          latestReport.cardShare
                        )} Karte`,
                      },
                    ]}
                  />
                ) : (
                  <Typography variant="body2">
                    {reportsAvailable
                      ? 'Noch kein Kassenbericht.'
                      : 'Kassenberichte nicht geladen.'}
                  </Typography>
                )}
                {allowed('/admin/finance/tagesziel') && (
                  <TargetsTile level={3} />
                )}
              </Stack>
            </PageSection>
          )}
          {allowed('/admin/abgleich') && (
            <PageSection
              title="Rest & Abgleich"
              actions={
                <CardLink href="/admin/abgleich">
                  Rest &amp; Abgleich öffnen
                </CardLink>
              }
            />
          )}
          {allowed(receiptPhoto) && (
            <TodayCard
              today={today}
              title="Belege"
              href={receiptPhoto}
              action="Beleg fotografieren"
              load={loadReceipts}
            />
          )}
        </Box>
      )}
      {allowed('/admin/products') && <ProductStatus />}
    </PageLayout>
  )
}

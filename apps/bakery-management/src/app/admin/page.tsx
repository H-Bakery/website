import React from 'react'
import type { Metadata } from 'next'
import { headers } from 'next/headers'
import { isPilotPathAllowed } from '../../lib/pilotMode'
import { getLatestDailyReport, reportsAvailable } from '../../lib/reports'
import { ROLE_HEADER, SESSION_KIND_HEADER } from '../../lib/sessionCookie'
import { mayLoadCashTile } from '../../lib/serverSession'
import HeuteClient, { type LatestReportTile } from './HeuteClient'

export const metadata: Metadata = { title: 'Heute - Bäckerei Heusser' }
export const dynamic = 'force-dynamic'

export default async function HeutePage() {
  const requestHeaders = await headers()
  // Kassenzahlen nur mit der vom Proxy geprüften Rolle in den Payload geben.
  if (
    !isPilotPathAllowed('/admin/reports') ||
    !mayLoadCashTile(
      requestHeaders.get(ROLE_HEADER),
      requestHeaders.get(SESSION_KIND_HEADER)
    )
  ) {
    return <HeuteClient latestReport={null} reportsAvailable={false} />
  }

  try {
    const latest = getLatestDailyReport()
    const tile: LatestReportTile | null =
      latest?.status === 'ok'
        ? {
            date: latest.date,
            weekday: latest.weekday,
            revenue: latest.revenue,
            receiptCount: latest.receiptCount,
            avgReceipt: latest.avgReceipt,
            cashShare: latest.cashShare,
            cardShare: latest.cardShare,
          }
        : null
    return (
      <HeuteClient latestReport={tile} reportsAvailable={reportsAvailable()} />
    )
  } catch {
    return <HeuteClient latestReport={null} reportsAvailable={false} />
  }
}

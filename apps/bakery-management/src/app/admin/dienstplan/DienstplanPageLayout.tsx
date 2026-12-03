import {
  PageLayout,
  SectionTabs,
  type PageLayoutProps,
} from '../../../components/layout'
import { DIENSTPLAN_TABS } from '../navigationTabs'

type DienstplanTabHref = (typeof DIENSTPLAN_TABS)[number]['href']

export function DienstplanPageLayout({
  tabSearch,
  ...props
}: Omit<PageLayoutProps, 'tabs'> & {
  tabSearch?: Partial<Record<DienstplanTabHref, string>>
}) {
  const tabs = DIENSTPLAN_TABS.map((tab) => ({
    ...tab,
    search: tabSearch?.[tab.href],
  }))

  return (
    <PageLayout
      {...props}
      tabs={<SectionTabs tabs={tabs} ariaLabel="Dienstplan-Reiter" />}
    />
  )
}

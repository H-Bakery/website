import {
  PageLayout,
  SectionTabs,
  type PageLayoutProps,
} from '../../../components/layout'
import { PREORDER_TABS } from '../navigationTabs'

interface PreordersPageLayoutProps extends Omit<PageLayoutProps, 'tabs'> {
  dayDate?: string
}

export function PreordersPageLayout({
  dayDate,
  ...props
}: PreordersPageLayoutProps) {
  const tabs = dayDate
    ? PREORDER_TABS.map((tab) =>
        tab.href === '/admin/preorders/tag'
          ? { ...tab, search: `date=${dayDate}` }
          : tab
      )
    : PREORDER_TABS

  return (
    <PageLayout
      {...props}
      tabs={<SectionTabs tabs={tabs} ariaLabel="Vorbestellungen-Reiter" />}
    />
  )
}

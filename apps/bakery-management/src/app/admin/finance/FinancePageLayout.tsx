import {
  PageLayout,
  SectionTabs,
  type PageLayoutProps,
} from '../../../components/layout'
import { FINANCE_TABS } from '../navigationTabs'

export function FinancePageLayout(props: Omit<PageLayoutProps, 'tabs'>) {
  return (
    <PageLayout
      {...props}
      tabs={<SectionTabs tabs={FINANCE_TABS} ariaLabel="Finanzen-Reiter" />}
    />
  )
}

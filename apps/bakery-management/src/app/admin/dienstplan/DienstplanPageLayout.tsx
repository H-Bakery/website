import {
  PageLayout,
  SectionTabs,
  type PageLayoutProps,
} from '../../../components/layout'
import { DIENSTPLAN_TABS } from '../navigationTabs'

export function DienstplanPageLayout(props: Omit<PageLayoutProps, 'tabs'>) {
  return (
    <PageLayout
      {...props}
      tabs={
        <SectionTabs tabs={DIENSTPLAN_TABS} ariaLabel="Dienstplan-Reiter" />
      }
    />
  )
}

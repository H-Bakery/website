import {
  PageLayout,
  SectionTabs,
  type PageLayoutProps,
} from '../../../components/layout'
import { BACKZETTEL_TABS } from '../navigationTabs'

export function BackzettelTabs() {
  return <SectionTabs tabs={BACKZETTEL_TABS} ariaLabel="Backzettel-Reiter" />
}

export function BackzettelPageLayout(props: Omit<PageLayoutProps, 'tabs'>) {
  return <PageLayout {...props} tabs={<BackzettelTabs />} />
}

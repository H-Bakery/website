import {
  PageLayout,
  SectionTabs,
  type PageLayoutProps,
} from '../../../components/layout'
import { KASSE_TABS } from '../navigationTabs'

export function KassePageLayout(props: Omit<PageLayoutProps, 'tabs'>) {
  return (
    <PageLayout
      {...props}
      tabs={<SectionTabs tabs={KASSE_TABS} ariaLabel="Kassenberichte-Reiter" />}
    />
  )
}

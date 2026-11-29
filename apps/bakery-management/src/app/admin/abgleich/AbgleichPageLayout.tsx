import {
  PageLayout,
  SectionTabs,
  type PageLayoutProps,
} from '../../../components/layout'
import { ABGLEICH_TABS } from '../navigationTabs'

export function AbgleichPageLayout(props: Omit<PageLayoutProps, 'tabs'>) {
  return (
    <PageLayout
      {...props}
      tabs={
        <SectionTabs tabs={ABGLEICH_TABS} ariaLabel="Rest & Abgleich-Reiter" />
      }
    />
  )
}

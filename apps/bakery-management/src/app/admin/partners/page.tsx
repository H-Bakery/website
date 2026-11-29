import PartnerOverviewClient from './PartnerOverviewClient'

/**
 * Übersicht über den Backschrank und die zugehörigen Partner.
 *
 * Reine Server-Hülle - die Daten kommen über die API, nicht aus dem Dateisystem,
 * deshalb braucht der Client keine Props.
 */
export default function AdminPartnersPage() {
  return <PartnerOverviewClient />
}

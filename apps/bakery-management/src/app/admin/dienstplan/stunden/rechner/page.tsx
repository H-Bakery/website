import RechnerClient from './RechnerClient'

export const metadata = { title: 'Brutto-Netto-Rechner - Bäckerei Heusser' }

export default async function RechnerPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  const { monat } = await searchParams
  return (
    <RechnerClient initialMonth={Array.isArray(monat) ? monat[0] : monat} />
  )
}

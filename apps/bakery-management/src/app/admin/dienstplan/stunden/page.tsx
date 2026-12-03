import StundenClient from './StundenClient'

export const metadata = {
  title: 'Stunden & Lohn - Bäckerei Heusser',
}

export default async function StundenPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  const { monat, bereich } = await searchParams
  return (
    <StundenClient
      month={Array.isArray(monat) ? monat[0] : monat}
      area={Array.isArray(bereich) ? bereich[0] : bereich}
    />
  )
}

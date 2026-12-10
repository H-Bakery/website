import StundenClient from './StundenClient'

export const metadata = {
  title: 'Stunden & Lohn - Bäckerei Heusser',
}

export default async function StundenPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  const { monat, bereich, sicht } = await searchParams
  return (
    <StundenClient
      month={Array.isArray(monat) ? monat[0] : monat}
      area={Array.isArray(bereich) ? bereich[0] : bereich}
      view={Array.isArray(sicht) ? sicht[0] : sicht}
    />
  )
}

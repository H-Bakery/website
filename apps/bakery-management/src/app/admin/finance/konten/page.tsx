import KontenClient from './KontenClient'

export default async function KontenPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  const { jahr } = await searchParams
  const year = Array.isArray(jahr) ? jahr[0] : jahr
  return <KontenClient year={year && /^\d{4}$/.test(year) ? year : undefined} />
}

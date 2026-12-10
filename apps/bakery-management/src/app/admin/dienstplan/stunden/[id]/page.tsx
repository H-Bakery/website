import { notFound } from 'next/navigation'
import PayrollDetailClient from './PayrollDetailClient'

export const metadata = {
  title: 'Lohn-Detail - Bäckerei Heusser',
}

export default async function PayrollDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>
  searchParams: Promise<{ monat?: string | string[] }>
}) {
  const { id } = await params
  if (!/^\d{1,9}$/.test(id)) notFound()
  const { monat } = await searchParams
  return (
    <PayrollDetailClient
      id={Number(id)}
      month={Array.isArray(monat) ? monat[0] : monat}
    />
  )
}

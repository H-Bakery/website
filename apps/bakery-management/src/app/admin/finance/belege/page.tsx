import React from 'react'
import ReceiptsClient from './ReceiptsClient'

export default async function ReceiptsPage({
  searchParams,
}: {
  searchParams: Promise<{ foto?: string | string[] }>
}) {
  const { foto } = await searchParams
  return <ReceiptsClient photo={foto === '1'} />
}

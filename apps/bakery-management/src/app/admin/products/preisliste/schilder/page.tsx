import React from 'react'
import { priceListOptionsFromQuery } from '../../../../../lib/priceListApi'
import PriceListClient from '../PriceListClient'

export default async function PriceSignsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  const options = priceListOptionsFromQuery({
    ...(await searchParams),
    audience: 'laden',
  })
  return (
    <PriceListClient
      key={JSON.stringify(options)}
      options={options}
      output="schilder"
    />
  )
}

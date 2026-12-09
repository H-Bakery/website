import ProductInfoClient from '../ProductInfoClient'

export default async function ProductInfoPrintPage({
  searchParams,
}: {
  searchParams: Promise<{ categories?: string | string[] }>
}) {
  const { categories } = await searchParams
  const value = typeof categories === 'string' ? categories : categories?.[0]
  const selected = value?.split(',') ?? []
  return <ProductInfoClient key={value} printCategories={selected} />
}

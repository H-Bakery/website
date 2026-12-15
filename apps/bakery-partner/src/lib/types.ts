/** Antworten der Partner-API (`/api/extern/partner/*`, docs/api/partner-portal.md). */

export interface Me {
  displayName: string
  geschaeftskunde: { name: string; art: string; artLabel: string }
  hasBackschrank: boolean
}

export interface OrderItem {
  productId: string
  name: string
  unitPrice: number
  quantity: number
}

export type OrderStatus =
  | 'angefragt'
  | 'bestaetigt'
  | 'bereit'
  | 'abgeholt'
  | 'abgelehnt'
  | 'storniert'

export interface Order {
  ref: string
  reference: string | null
  source: 'portal' | 'bestaetigt'
  status: OrderStatus
  statusLabel: string
  rejectReason: string | null
  pickupDate: string
  pickupTime: string | null
  note: string | null
  items: OrderItem[]
  total: number
  createdAt: string | null
}

export interface Invoice {
  id: number
  number: string | null
  invoiceDate: string | null
  dueDate: string | null
  status: 'bezahlt' | 'offen' | 'ueberfaellig' | 'storniert'
  statusLabel: string
  paidOn: string | null
  amount: number
  open: number
}

export interface Summary {
  geschaeftskunde: string
  nextOrder: Order | null
  openRequests: number
  unpaidInvoices: { count: number; overdue: number; amount: number }
  hasBackschrank: boolean
}

export interface AssortmentProduct {
  id: string
  name: string
  category: string
  price: number
  leadHours: number
}

export interface Assortment {
  products: AssortmentProduct[]
  earliest: string
  lastDate: string | null
  closedDays: Array<{ date: string; message: string }>
}

export interface Template {
  items: OrderItem[]
  unavailable: string[]
  earliest: string
}

export interface Backschrank {
  range: { from: string; to: string }
  isProvisional: boolean
  totals: {
    deliveredQty: number
    soldQty: number
    returnedQty: number
    revenue: number
    sellThroughRate: number | null
  }
  weeks: Array<{
    weekStart: string
    dayCount: number
    deliveredQty: number
    soldQty: number
    returnedQty: number
    revenue: number
    isProvisional: boolean
  }>
  products: Array<{
    name: string
    deliveredQty: number
    soldQty: number
    returnedQty: number
    revenue: number
  }>
}

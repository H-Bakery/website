'use client'

import ShoppingBagOutlined from '@mui/icons-material/ShoppingBagOutlined'
import { Button } from '@mui/material'
import { useOrder } from './OrderContext'

export function OpenCartButton() {
  const order = useOrder()
  return (
    <Button
      variant="outlined"
      aria-haspopup="dialog"
      disabled={!order?.ready}
      onClick={order?.openCart}
      startIcon={<ShoppingBagOutlined />}
      sx={{
        minHeight: 48,
        borderRadius: 999,
        textTransform: 'none',
        font: '600 1rem var(--bakery-sans)',
        px: 2.5,
        borderColor: 'primary.main',
      }}
    >
      Korb öffnen
    </Button>
  )
}

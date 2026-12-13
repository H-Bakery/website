import { Box, Tooltip } from '@mui/material'
import type { FinanceAccountIdentity } from '../../lib/financeTypes'

const ACCOUNT_COLORS = new Map([
  ['ksk', { badge: '#d32f2f', dark: '#ff8a80' }],
  ['bank1saar', { badge: '#1565c0', dark: '#82b1ff' }],
])

export function accountColor(key: string, dark = false): string {
  const colors = ACCOUNT_COLORS.get(key)
  return dark ? colors?.dark ?? '#bdbdbd' : colors?.badge ?? '#616161'
}

export function AccountBadge({
  account,
  testId,
}: {
  account: FinanceAccountIdentity
  testId?: string
}) {
  const title = `Konto: ${account.label}`
  return (
    <Tooltip title={title}>
      <Box
        component="span"
        aria-label={title}
        data-testid={testId}
        data-account={account.key}
        sx={(theme) => ({
          display: 'inline-block',
          px: 0.75,
          borderRadius: 1,
          fontSize: '0.7rem',
          fontWeight: 700,
          lineHeight: '1.4rem',
          letterSpacing: 0.3,
          color: theme.palette.getContrastText(accountColor(account.key)),
          bgcolor: accountColor(account.key),
          whiteSpace: 'nowrap',
        })}
      >
        {account.short}
      </Box>
    </Tooltip>
  )
}

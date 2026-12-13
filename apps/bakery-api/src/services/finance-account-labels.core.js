'use strict'

/** Konto-Bezeichnungen zu den Ordnern unter `hq/data/finance/bank/`. */
const ACCOUNT_LABELS = {
  ksk: { label: 'Sparkasse', short: 'SPK' },
  bank1saar: { label: 'Bank 1 Saar', short: 'B1S' },
}
const ACCOUNT_KEY_RE = /^[a-z0-9][a-z0-9_-]{0,31}$/

/** Kontonummern/IBANs sind nie ein Schlüssel - sie würden sonst in `key`/`label` erscheinen. */
const MAX_KEY_DIGITS = 6

function isValidAccountKey(key) {
  return (
    typeof key === 'string' &&
    ACCOUNT_KEY_RE.test(key) &&
    (key.match(/[0-9]/g) ?? []).length <= MAX_KEY_DIGITS
  )
}

function accountFromKey(key) {
  if (!isValidAccountKey(key)) return null
  const known = Object.hasOwn(ACCOUNT_LABELS, key) ? ACCOUNT_LABELS[key] : null
  return {
    key,
    label: known?.label ?? key,
    short: known?.short ?? key.slice(0, 4).toUpperCase(),
  }
}

function accountFromSource(source) {
  if (typeof source !== 'string') return null
  return accountFromKey(source.split('/', 1)[0].trim().toLowerCase())
}

module.exports = { accountFromKey, accountFromSource, isValidAccountKey }

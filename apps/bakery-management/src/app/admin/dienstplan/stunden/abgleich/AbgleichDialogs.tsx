import React from 'react'
import {
  Alert,
  Button,
  Checkbox,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  FormControlLabel,
  MenuItem,
  Stack,
  TextField,
  Typography,
  useMediaQuery,
  useTheme,
} from '@mui/material'
import { ABGLEICH_TEXT as text } from '../../../../../lib/dienstplanInfo'
import { parseWageInput, wageToInput } from '../../../../../lib/dienstplanApi'
import { formatMonth, formatReportDate } from '../../../../../lib/reportFormat'
import {
  abgleichApi,
  euro,
  requestError,
  type Cash,
  type ClearTarget,
  type Clearing,
  type Payment,
  type Person,
} from './abgleichApi'

type DialogProps = {
  onClose: () => void
  onSaved: () => void
}
type FormProps = DialogProps & {
  title: string
  children: React.ReactNode
  save: () => Promise<unknown>
  remove?: () => Promise<unknown>
  removeLabel?: string
  disabled?: boolean
}
const target = { minHeight: 44 }
const noteProps = { maxLength: 300 }

function FormDialog({
  title,
  children,
  save,
  remove,
  removeLabel,
  disabled,
  onClose,
  onSaved,
}: FormProps) {
  const fullScreen = useMediaQuery(useTheme().breakpoints.down('sm'))
  const titleId = React.useId()
  const [busy, setBusy] = React.useState(false)
  const [error, setError] = React.useState<string | null>(null)
  async function submit(action: () => Promise<unknown>) {
    setBusy(true)
    setError(null)
    try {
      await action()
      onSaved()
    } catch (error) {
      setError(requestError(error, text.saveError))
      setBusy(false)
    }
  }

  return (
    <Dialog
      open
      fullWidth
      maxWidth="xs"
      fullScreen={fullScreen}
      onClose={busy ? undefined : onClose}
      aria-labelledby={titleId}
    >
      <DialogTitle id={titleId}>{title}</DialogTitle>
      <DialogContent>
        <Stack
          component="fieldset"
          disabled={busy}
          spacing={2}
          sx={{ border: 0, m: 0, px: 0, pt: 1, minWidth: 0 }}
        >
          {error && <Alert severity="error">{error}</Alert>}
          {children}
        </Stack>
      </DialogContent>
      <DialogActions sx={{ flexWrap: 'wrap' }}>
        {remove && (
          <Button
            sx={target}
            color="error"
            disabled={busy}
            onClick={() => void submit(remove)}
          >
            {removeLabel ?? text.remove}
          </Button>
        )}
        <Button sx={target} disabled={busy} onClick={onClose}>
          {text.cancel}
        </Button>
        <Button
          sx={target}
          variant="contained"
          disabled={busy || disabled}
          onClick={() => void submit(save)}
        >
          {text.save}
        </Button>
      </DialogActions>
    </Dialog>
  )
}

export function CashDialog({
  employeeId,
  name,
  month,
  cash,
  ...props
}: DialogProps & {
  employeeId: number
  name: string | null
  month: string
  cash: Cash | null
}) {
  const [amount, setAmount] = React.useState(
    cash ? wageToInput(cash.amountCents) : ''
  )
  const [paidOn, setPaidOn] = React.useState(cash?.paidOn ?? '')
  const [note, setNote] = React.useState(cash?.note ?? '')
  const amountCents = parseWageInput(amount, Number.MAX_SAFE_INTEGER)
  return (
    <FormDialog
      {...props}
      title={text.cashDialog}
      disabled={!amountCents || !paidOn}
      save={() => {
        if (!amountCents || !paidOn)
          return Promise.reject(new Error(text.invalidCash))
        return abgleichApi.saveCash(employeeId, month, {
          amountCents,
          paidOn,
          note: note || null,
        })
      }}
      remove={
        cash ? () => abgleichApi.removeCash(employeeId, month) : undefined
      }
    >
      <Typography>
        {name ?? text.person} · {formatMonth(month)}
      </Typography>
      <TextField
        required
        label={text.amount}
        value={amount}
        inputProps={{ inputMode: 'decimal' }}
        onChange={(event) => setAmount(event.target.value)}
      />
      <TextField
        required
        type="date"
        label={text.paidOn}
        value={paidOn}
        InputLabelProps={{ shrink: true }}
        onChange={(event) => setPaidOn(event.target.value)}
      />
      <TextField
        label={text.note}
        value={note}
        inputProps={noteProps}
        onChange={(event) => setNote(event.target.value)}
      />
    </FormDialog>
  )
}

export function PaymentDialog({
  payment,
  employees,
  ...props
}: DialogProps & { payment: Payment; employees: Person[] }) {
  const [employeeId, setEmployeeId] = React.useState(
    payment.employeeId ?? payment.suggestedEmployeeId ?? ''
  )
  const [month, setMonth] = React.useState(payment.month)
  const [remember, setRemember] = React.useState(false)
  return (
    <FormDialog
      {...props}
      title={payment.employeeId == null ? text.assign : text.changeAssignment}
      disabled={employeeId === '' || (!remember && !month)}
      save={() =>
        remember
          ? abgleichApi.linkPayee(payment.id, Number(employeeId))
          : abgleichApi.assign(payment.id, Number(employeeId), month)
      }
      remove={
        payment.manual
          ? () => abgleichApi.resetAssignment(payment.id)
          : undefined
      }
      removeLabel={text.reset}
    >
      <Typography>
        {payment.counterparty} · {formatReportDate(payment.bookedOn)} ·{' '}
        {euro(payment.amountCents)}
      </Typography>
      {payment.purposeMonth && (
        <Typography color="text.secondary">
          {text.purposeMonth(formatMonth(payment.purposeMonth))}
        </Typography>
      )}
      <TextField
        select
        required
        label={text.person}
        value={employeeId}
        helperText={
          payment.suggestedEmployeeId != null ? text.suggestedPerson : undefined
        }
        SelectProps={{
          MenuProps: {
            MenuListProps: { sx: { '& .MuiMenuItem-root': target } },
          },
        }}
        onChange={(event) => setEmployeeId(Number(event.target.value))}
      >
        {employees.map((person) => (
          <MenuItem key={person.id} value={person.id}>
            {person.displayName}
          </MenuItem>
        ))}
      </TextField>
      <TextField
        required
        type="month"
        label={text.targetMonth}
        value={remember ? payment.automaticMonth : month}
        disabled={remember}
        InputLabelProps={{ shrink: true }}
        onChange={(event) => setMonth(event.target.value)}
      />
      {payment.canLinkPayee && !payment.manual && (
        <FormControlLabel
          control={
            <Checkbox
              checked={remember}
              onChange={(_, checked) => setRemember(checked)}
            />
          }
          label={text.rememberPayee}
          sx={target}
        />
      )}
    </FormDialog>
  )
}

export function ClearingDialog({
  clearing,
  target: key,
  name,
  ...props
}: DialogProps & {
  clearing: Clearing | null
  target: ClearTarget
  name: string
}) {
  const [note, setNote] = React.useState(clearing?.note ?? '')
  return (
    <FormDialog
      {...props}
      title={clearing ? text.saved : text.clear}
      save={() => abgleichApi.clear(key, note || null)}
      remove={clearing ? () => abgleichApi.unclear(key) : undefined}
      removeLabel={text.unclear}
    >
      <Typography>
        {name} · {formatMonth(key.period)}
      </Typography>
      <TextField
        label={text.note}
        value={note}
        inputProps={noteProps}
        onChange={(event) => setNote(event.target.value)}
      />
    </FormDialog>
  )
}

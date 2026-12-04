'use client'

import React from 'react'
import {
  Alert,
  Box,
  Button,
  Chip,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Stack,
  Typography,
} from '@mui/material'
import { Add as AddIcon } from '@mui/icons-material'
import {
  EMPLOYMENT_TYPE_LABELS,
  deleteContract,
  formatDateDe,
  formatDays,
  formatWage,
  listContracts,
  type DienstplanWarning,
  type Employee,
  type EmployeeContract,
} from '../../../../../lib/dienstplanApi'
import {
  ErrorState,
  LoadingState,
  PageSection,
} from '../../../../../components/layout'
import { useSubmit } from '../../AbsenceDialog'
import { InfoButton } from '../../HoursInfo'
import { messageOf } from '../EmployeeDialog'
import ContractDialog from './ContractDialog'

type DialogState =
  | { kind: 'new' }
  | { kind: 'edit' | 'delete'; contract: EmployeeContract }

export default function ContractsSection({
  employee,
  today,
  revision,
  onDone,
}: {
  employee: Employee
  today: string
  revision: number
  onDone: (message: string, warnings: DienstplanWarning[]) => void
}) {
  const [attempt, setAttempt] = React.useState(0)
  const [result, setResult] = React.useState<{
    key: string
    contracts?: EmployeeContract[]
    error?: string
  }>()
  const [dialog, setDialog] = React.useState<DialogState | null>(null)
  const id = employee.id
  const key = `${id}:${revision}:${attempt}`
  const current = result?.key === key ? result : undefined
  const contracts = current?.contracts

  React.useEffect(() => {
    let cancelled = false
    listContracts(id).then(
      (rows) => {
        if (!cancelled) {
          setResult({
            key,
            contracts: [...rows].sort((a, b) =>
              b.validFrom.localeCompare(a.validFrom)
            ),
          })
        }
      },
      (err) => {
        if (!cancelled) {
          setResult({
            key,
            error: messageOf(
              err,
              'Die Vertragsstände konnten nicht geladen werden.'
            ),
          })
        }
      }
    )
    return () => {
      cancelled = true
    }
  }, [id, key])

  const close = () => setDialog(null)
  const done = (message: string, warnings: DienstplanWarning[]) => {
    close()
    onDone(message, warnings)
  }

  return (
    <PageSection
      id="vertragsstaende"
      title={
        <>
          Vertragsstände <InfoButton info="gueltigAb" />
        </>
      }
      actions={
        <Button
          size="small"
          startIcon={<AddIcon />}
          sx={{ minHeight: 44 }}
          disabled={!contracts}
          onClick={() => setDialog({ kind: 'new' })}
        >
          Neuer Stand
        </Button>
      }
    >
      {!current && <LoadingState label="Vertragsstände werden geladen …" />}
      {current?.error && (
        <ErrorState
          message={current.error}
          onRetry={() => setAttempt((n) => n + 1)}
        />
      )}
      {contracts?.length === 0 && (
        <Typography color="text.secondary">
          Kein Vertragsstand erfasst.
        </Typography>
      )}
      {contracts && (
        <Stack
          component="ul"
          spacing={1}
          sx={{ listStyle: 'none', p: 0, m: 0 }}
        >
          {contracts.map((contract) => {
            const date = formatDateDe(contract.validFrom)
            const description = [
              `ab ${date}${
                contract.validFrom > today ? ', noch nicht gültig' : ''
              }`,
              contract.employmentType
                ? EMPLOYMENT_TYPE_LABELS[contract.employmentType]
                : 'offen',
              contract.weeklyHours === null
                ? 'offen'
                : `${formatDays(contract.weeklyHours)} h`,
              formatWage(contract.hourlyWageCents),
            ].join(' · ')
            return (
              <Stack
                key={contract.id}
                component="li"
                direction={{ xs: 'column', sm: 'row' }}
                sx={{
                  alignItems: { sm: 'center' },
                  justifyContent: 'space-between',
                  gap: 1,
                  border: 1,
                  borderColor: 'divider',
                  borderRadius: 1,
                  p: { xs: 1, sm: 1.5 },
                }}
              >
                <Box sx={{ minWidth: 0 }}>
                  <Typography variant="body2">{description}</Typography>
                  {(contract.current || contract.employmentConfirmed) && (
                    <Stack
                      direction="row"
                      useFlexGap
                      flexWrap="wrap"
                      spacing={0.75}
                      sx={{ mt: 0.75 }}
                    >
                      {contract.current && (
                        <Chip
                          size="small"
                          label="gilt heute"
                          color="primary"
                          variant="outlined"
                        />
                      )}
                      {contract.employmentConfirmed && (
                        <Chip
                          size="small"
                          label="bestätigt"
                          variant="outlined"
                        />
                      )}
                    </Stack>
                  )}
                </Box>
                <Box
                  sx={{
                    display: 'flex',
                    gap: 0.5,
                    flexWrap: 'wrap',
                    '@media print': { display: 'none' },
                  }}
                >
                  <Button
                    size="small"
                    sx={{ minHeight: 44 }}
                    aria-label={`Stand ab ${date} bearbeiten`}
                    onClick={() => setDialog({ kind: 'edit', contract })}
                  >
                    Bearbeiten
                  </Button>
                  {contracts.length > 1 && (
                    <Button
                      size="small"
                      color="error"
                      sx={{ minHeight: 44 }}
                      aria-label={`Stand ab ${date} löschen`}
                      onClick={() => setDialog({ kind: 'delete', contract })}
                    >
                      Löschen
                    </Button>
                  )}
                </Box>
              </Stack>
            )
          })}
        </Stack>
      )}
      {dialog?.kind === 'delete' ? (
        <DeleteContractDialog
          contract={dialog.contract}
          onClose={close}
          onDone={(warnings) => done('Vertragsstand gelöscht.', warnings)}
        />
      ) : (
        dialog &&
        contracts && (
          <ContractDialog
            employee={employee}
            today={today}
            contracts={contracts}
            contract={dialog.kind === 'edit' ? dialog.contract : undefined}
            onClose={close}
            onDone={(warnings) => done('Vertragsstand gespeichert.', warnings)}
          />
        )
      )}
    </PageSection>
  )
}

function DeleteContractDialog({
  contract,
  onClose,
  onDone,
}: {
  contract: EmployeeContract
  onClose: () => void
  onDone: (warnings: DienstplanWarning[]) => void
}) {
  const titleId = React.useId()
  const { busy, error, submit } = useSubmit(
    () => deleteContract(contract.employeeId, contract.id),
    (result) => onDone(result.warnings)
  )
  return (
    <Dialog
      open
      onClose={busy ? undefined : onClose}
      fullWidth
      maxWidth="xs"
      aria-labelledby={titleId}
    >
      <DialogTitle id={titleId}>Vertragsstand löschen?</DialogTitle>
      <DialogContent>
        <Typography variant="body2">
          Willst du den Stand ab {formatDateDe(contract.validFrom)} löschen?
          Dadurch können sich Soll und Lohnkosten ab diesem Datum ändern.
        </Typography>
      </DialogContent>
      {error && (
        <Alert severity="error" sx={{ mx: 2 }}>
          {error}
        </Alert>
      )}
      <DialogActions>
        <Button
          sx={{ minHeight: 44 }}
          onClick={onClose}
          disabled={busy}
          autoFocus
        >
          Abbrechen
        </Button>
        <Button
          sx={{ minHeight: 44 }}
          color="error"
          onClick={() => void submit()}
          disabled={busy}
        >
          Löschen
        </Button>
      </DialogActions>
    </Dialog>
  )
}

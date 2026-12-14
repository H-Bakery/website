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
  isUnpaidEmploymentType,
  formatDateDe,
  formatDays,
  formatWage,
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
import { InfoButton, MinimumWageNote } from '../../HoursInfo'
import ContractDialog from './ContractDialog'

const SECTION_ID = 'vertragsstaende'

type DialogState =
  | { kind: 'new' }
  | { kind: 'edit' | 'correction' | 'delete'; contract: EmployeeContract }

export default function ContractsSection({
  employee,
  today,
  contracts,
  error,
  disabled,
  onRetry,
  onDone,
}: {
  employee: Employee
  today: string
  contracts?: EmployeeContract[]
  error?: string
  disabled: boolean
  onRetry: () => void
  onDone: (message: string, warnings: DienstplanWarning[]) => void
}) {
  const [dialog, setDialog] = React.useState<DialogState | null>(null)

  React.useEffect(() => {
    if (window.location.hash === `#${SECTION_ID}`) {
      document
        .getElementById(`${SECTION_ID}-title`)
        ?.scrollIntoView({ block: 'center' })
    }
  }, [])

  const close = () => setDialog(null)
  const done = (message: string, warnings: DienstplanWarning[]) => {
    close()
    onDone(message, warnings)
  }

  return (
    <PageSection
      anchorId={SECTION_ID}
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
          disabled={disabled || !contracts}
          onClick={() => setDialog({ kind: 'new' })}
        >
          Neuer Stand
        </Button>
      }
    >
      {!contracts && !error && (
        <LoadingState label="Vertragsstände werden geladen …" />
      )}
      {error && <ErrorState message={error} onRetry={onRetry} />}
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
              isUnpaidEmploymentType(contract.employmentType)
                ? 'kein Lohn'
                : contract.wageMode === 'grundlohn'
                ? 'Grundlohn'
                : formatWage(contract.hourlyWageCents),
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
                  <MinimumWageNote check={contract.minimumWage} />
                  {contract.benefitWarnings?.map(({ code, message }) => (
                    <Typography
                      key={code}
                      variant="body2"
                      color="text.secondary"
                    >
                      {message}
                    </Typography>
                  ))}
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
                    disabled={disabled}
                    aria-label={`Stand ab ${date} bearbeiten`}
                    onClick={() => setDialog({ kind: 'edit', contract })}
                  >
                    Bearbeiten
                  </Button>
                  {contract.current && (
                    <Button
                      size="small"
                      sx={{ minHeight: 44 }}
                      disabled={disabled}
                      onClick={() =>
                        setDialog({ kind: 'correction', contract })
                      }
                    >
                      Korrektur
                    </Button>
                  )}
                  {contracts.length > 1 && (
                    <Button
                      size="small"
                      color="error"
                      sx={{ minHeight: 44 }}
                      disabled={disabled}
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
            contract={dialog.kind === 'new' ? undefined : dialog.contract}
            correction={dialog.kind === 'correction'}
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

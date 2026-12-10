import React from 'react'
import { Box } from '@mui/material'
import {
  PrintDocument,
  PrintHeader,
  printDate,
} from '../../../../../components/finance/FinancePrint'
import { formatMonthTitle } from '../../../../../lib/dienstplanCalendar'
import { PAYROLL_DETAIL_COPY as COPY } from '../../../../../lib/dienstplanInfo'
import type { PayrollDetail } from '../../../../../lib/lohnApi'
import {
  PayrollCalculation,
  PayrollContracts,
  PayrollSummary,
  PayrollWork,
  payrollParameterText,
} from './PayrollDetailContent'

export function PayrollPreview({ detail }: { detail: PayrollDetail }) {
  return (
    <Box
      sx={{
        display: 'none',
        '@media print': { display: 'block', width: '182mm', maxWidth: '100%' },
        '& .fin-print-doc .fp-meta': {
          minWidth: 0,
          whiteSpace: 'normal',
          overflowWrap: 'anywhere',
        },
        '& .fin-print-doc .fp-section': { mt: '9px' },
        '& .fin-print-doc .payroll-table': {
          tableLayout: 'fixed',
          '& .fp-label': { width: '48%', fontWeight: 600 },
          '& th, & td': {
            py: '1.25px',
            whiteSpace: 'normal',
            overflowWrap: 'anywhere',
          },
        },
        '& .payroll-reason, & .payroll-caption': {
          display: 'block',
          fontSize: '7.5pt',
          color: '#4a4a4a',
        },
        '& .payroll-caption': { mt: '4px' },
        '& .payroll-parameters': { mt: '8px', fontSize: '8pt' },
        '& .payroll-postings': {
          display: 'grid',
          gridTemplateColumns: '88mm 88mm',
          gap: '6mm',
        },
        '& .fin-print-doc .payroll-postings .payroll-table .fp-label': {
          width: '74%',
        },
      }}
    >
      <PrintDocument
        footer={`Erstellt am ${printDate()}`}
        data-testid="payroll-preview"
      >
        <PrintHeader
          title={`${COPY.printTitle} – geschätzt`}
          stamp={COPY.printStamp}
          subtitle="Grundlage ist der Dienstplan für den ganzen Monat."
          meta={[
            ['Person', detail.displayName],
            ['Monat', formatMonthTitle(detail.period.from)],
          ]}
        />
        <PayrollSummary period={detail.full} print />
        <PayrollContracts period={detail.full} print />
        <PayrollWork period={detail.full} print />
        <PayrollCalculation period={detail.full} print />
        <div className="payroll-parameters">
          {payrollParameterText(detail.full)}
        </div>
      </PrintDocument>
    </Box>
  )
}

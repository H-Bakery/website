import React from 'react'
import { Box, Paper, Typography } from '@mui/material'
import { PrintSection } from '../../../../../components/finance/FinancePrint'
import {
  EMPLOYMENT_TYPE_LABELS,
  SURCHARGE_KIND_LABELS,
  formatCents,
  formatDateDe,
  formatTargetMinutes,
  formatWage,
} from '../../../../../lib/dienstplanApi'
import {
  PAYROLL_COPY,
  PAYROLL_DETAIL_COPY as COPY,
  PAYROLL_LABELS as LABEL,
  payrollAmountInfo,
  payrollMinijobHint,
  type PayrollField,
} from '../../../../../lib/dienstplanInfo'
import type {
  PayrollComparison,
  PayrollDetailPeriod,
} from '../../../../../lib/lohnApi'
import { InfoPopoverButton } from '../../HoursInfo'

const percentFormat = new Intl.NumberFormat('de-DE', {
  maximumFractionDigits: 3,
})
const decimalMinutes = new Intl.NumberFormat('de-DE', {
  maximumFractionDigits: 4,
})
const statutoryWindows = {
  estg_night_25: 'Nacht 20–6 Uhr (25 %)',
  estg_night_40: 'Nacht 0–4 Uhr (40 %)',
  estg_sunday_50: SURCHARGE_KIND_LABELS.sonntag,
  estg_holiday_125: SURCHARGE_KIND_LABELS.feiertag,
  estg_holiday_150: SURCHARGE_KIND_LABELS.feiertag_hoch,
} as const
const branches = { kv: 'KV', rv: 'RV', av: 'AV', pv: 'PV' } as const

function money(value: number | null, minimum = false) {
  if (value === null) return PAYROLL_COPY.open
  return `${minimum ? PAYROLL_COPY.minimum + ' ' : ''}${formatCents(value)}`
}

function duration(minutes: number | null) {
  if (minutes === null || Number.isInteger(minutes))
    return formatTargetMinutes(minutes)
  return `${decimalMinutes.format(minutes)} min`
}

type Line = {
  label: string
  value: number | null
  reasonField: PayrollField
  minimum?: boolean
  note?: string
}

function amount(
  label: string,
  value: number | null,
  reasonField: PayrollField
): Line {
  return { label, value, reasonField }
}

function summaryLines(
  period: PayrollDetailPeriod
): (Line & { key: keyof PayrollComparison })[] {
  return [
    {
      ...amount(
        LABEL.gross,
        period.grossCents ?? period.grossMinimumCents,
        'gross'
      ),
      key: 'grossCents',
      minimum: period.grossCents === null && period.grossMinimumCents !== null,
    },
    { ...amount(LABEL.net, period.netCents, 'net'), key: 'netCents' },
    {
      ...amount(COPY.payout, period.payoutCents, 'net'),
      key: 'payoutCents',
      note: period.payoutDeductions.otherOmission,
    },
    {
      ...amount(
        LABEL.employerTotal,
        period.employerTotalCents,
        'employerTotal'
      ),
      key: 'employerTotalCents',
      minimum: period.minimum,
    },
  ]
}

function reasons(line: Line, period: PayrollDetailPeriod) {
  return line.value === null || line.minimum
    ? payrollAmountInfo(line.reasonField, period).paragraphs
    : []
}

export function PayrollSection({
  title,
  print,
  children,
}: {
  title: string
  print?: boolean
  children: React.ReactNode
}) {
  if (print) return <PrintSection title={title}>{children}</PrintSection>
  return (
    <Paper component="section" variant="outlined" sx={{ p: 2, minWidth: 0 }}>
      <Typography component="h2" variant="h6" sx={{ mb: 1 }}>
        {title}
      </Typography>
      {children}
    </Paper>
  )
}

export function PayrollSummary({
  period,
  statement,
  print,
}: {
  period: PayrollDetailPeriod
  statement?: PayrollComparison | null
  print?: boolean
}) {
  return (
    <PayrollSection title="Monatsbeträge" print={print}>
      {!print && !statement && (
        <Typography sx={{ mb: 1 }}>{COPY.noStatement}</Typography>
      )}
      <table className="fp-table payroll-table">
        <thead>
          <tr>
            <th scope="col" className="fp-label">
              Posten
            </th>
            <th scope="col">Geschätzt</th>
            {statement && <th scope="col">{COPY.statement}</th>}
          </tr>
        </thead>
        <tbody>
          {summaryLines(period).map((line) => {
            const explanation = reasons(line, period).join(' ')
            return (
              <tr key={line.key}>
                <th scope="row" className="fp-label">
                  {line.label}
                </th>
                <td>
                  {money(line.value, line.minimum)}
                  {explanation && (
                    <span className="payroll-reason">{explanation}</span>
                  )}
                  {line.note && (
                    <span className="payroll-reason">{line.note}</span>
                  )}
                </td>
                {statement && <td>{money(statement[line.key])}</td>}
              </tr>
            )
          })}
        </tbody>
      </table>
    </PayrollSection>
  )
}

export function payrollParameterText({ parameters }: PayrollDetailPeriod) {
  const { year, stand, wageTax } = parameters
  const label = stand
    ? `Parameter ${year}, Stand ${formatDateDe(stand)}`
    : `Parameter ${year} offen`
  return [label, wageTax].filter(Boolean).join(' · ')
}

export function PayrollContracts({
  period,
  print,
}: {
  period: PayrollDetailPeriod
  print?: boolean
}) {
  return (
    <PayrollSection title={COPY.contracts} print={print}>
      {period.contracts.length ? (
        <table className="fp-table payroll-table">
          <thead>
            <tr>
              <th scope="col" className="fp-label">
                Zeitraum im Monat
              </th>
              <th scope="col">Gültig ab</th>
              <th scope="col">Beschäftigung</th>
              <th scope="col">Wochenstunden</th>
            </tr>
          </thead>
          <tbody>
            {period.contracts.map(
              ({ from, to, validFrom, employmentType, weeklyHours }) => (
                <tr key={from}>
                  <th scope="row" className="fp-label">
                    {formatDateDe(from)} – {formatDateDe(to)}
                  </th>
                  {validFrom ? (
                    <>
                      <td>{formatDateDe(validFrom)}</td>
                      <td>
                        {employmentType
                          ? EMPLOYMENT_TYPE_LABELS[employmentType]
                          : PAYROLL_COPY.open}
                      </td>
                      <td>
                        {weeklyHours === null
                          ? PAYROLL_COPY.open
                          : percentFormat.format(weeklyHours)}
                      </td>
                    </>
                  ) : (
                    <td colSpan={3}>offen – kein gültiger Vertragsstand</td>
                  )}
                </tr>
              )
            )}
          </tbody>
        </table>
      ) : (
        <div>In diesem Monat liegt keine Beschäftigung vor.</div>
      )}
    </PayrollSection>
  )
}

export function PayrollWork({
  period,
  print,
}: {
  period: PayrollDetailPeriod
  print?: boolean
}) {
  const {
    baseWork,
    paidAbsence,
    hours,
    overtimeMode,
    overtimeRateCents,
    surcharges,
  } = period
  const rates = [
    ...baseWork.rates.map((item) => ({
      ...item,
      label: baseWork.allPlanned
        ? 'Planstunden bei offenem Soll'
        : 'Normalstunden',
    })),
    ...(paidAbsence ?? []).map((item) => ({
      ...item,
      label: 'Bezahlte Abwesenheit und Feiertag',
    })),
  ]
  return (
    <PayrollSection title="Stunden und Rechenweg" print={print}>
      <table className="fp-table payroll-table">
        <thead>
          <tr>
            <th scope="col" className="fp-label">
              Zeitfenster oder Stundenart
            </th>
            <th scope="col">Dauer</th>
            <th scope="col">Stundensatz</th>
            <th scope="col">Zuschlag</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <th scope="row" className="fp-label">
              Planstunden gesamt
            </th>
            <td>{duration(hours.plannedMinutes)}</td>
            <td colSpan={2}>–</td>
          </tr>
          {rates.map(({ label, hourlyRateCents, minutes }) => (
            <tr key={`${label}-${hourlyRateCents}`}>
              <th scope="row" className="fp-label">
                {label}
              </th>
              <td>{duration(minutes)}</td>
              <td>{formatWage(hourlyRateCents)}</td>
              <td>–</td>
            </tr>
          ))}
          {paidAbsence === null && (
            <tr>
              <th scope="row" className="fp-label">
                Bezahlte Abwesenheit
              </th>
              <td colSpan={3}>offen – Austrittsdatum fehlt</td>
            </tr>
          )}
          {hours.overtimeMinutes !== 0 && (
            <tr>
              <th scope="row" className="fp-label">
                {LABEL.overtime}
                {overtimeMode === 'freizeit' && ' (Freizeitausgleich)'}
              </th>
              <td>{duration(hours.overtimeMinutes)}</td>
              <td>
                {overtimeMode === 'freizeit'
                  ? '–'
                  : formatWage(overtimeRateCents)}
              </td>
              <td>–</td>
            </tr>
          )}
          {surcharges.taxStatus === 'no-config' ? (
            <tr>
              <th scope="row" className="fp-label">
                Steuerliche Zeitfenster (§ 3b)
              </th>
              <td colSpan={3}>offen – Jahresparameter fehlen</td>
            </tr>
          ) : (
            Object.entries(statutoryWindows).map(([key, label]) => {
              const minutes =
                surcharges.minutes[key as keyof typeof statutoryWindows]
              if (minutes === 0) return null
              return (
                <tr key={key}>
                  <th scope="row" className="fp-label">
                    {label} (§ 3b)
                  </th>
                  <td>{duration(minutes)}</td>
                  <td colSpan={2}>–</td>
                </tr>
              )
            })
          )}
          {surcharges.paidWindows.map(
            (
              { kind, fromTime, toTime, percent, hourlyBaseCents, minutes },
              index
            ) => (
              <tr key={index}>
                <th scope="row" className="fp-label">
                  {SURCHARGE_KIND_LABELS[kind]}
                  {fromTime && toTime && ` · ${fromTime}–${toTime}`}
                </th>
                <td>{duration(minutes)}</td>
                <td>{formatWage(hourlyBaseCents)}</td>
                <td>{percentFormat.format(percent)} %</td>
              </tr>
            )
          )}
        </tbody>
      </table>
      {surcharges.paidWindows.length > 0 && (
        <div className="payroll-caption">
          Zeitfenster können sich überschneiden. Angezeigte Stundensätze sind
          auf Cent gerundet.
        </div>
      )}
      {rates.some(
        ({ minutes }) => minutes !== null && !Number.isInteger(minutes)
      ) && (
        <div className="payroll-caption">
          Gebrochene Minuten sind mit bis zu vier Nachkommastellen angegeben.
        </div>
      )}
    </PayrollSection>
  )
}

function PayrollAmountsTable({
  lines,
  period,
  print,
  children,
}: {
  lines: Line[]
  period: PayrollDetailPeriod
  print?: boolean
  children?: React.ReactNode
}) {
  return (
    <table className="fp-table payroll-table">
      <tbody>
        {lines.map((line) => {
          const info = reasons(line, period)
          return (
            <tr key={line.label}>
              <th scope="row" className="fp-label">
                {line.label}
                {line.note && (
                  <span className="payroll-reason">{line.note}</span>
                )}
                {!print && info.length > 0 && (
                  <InfoPopoverButton
                    label={`Erklärung für ${line.label}`}
                    text={{ title: line.label, paragraphs: info }}
                  />
                )}
              </th>
              <td>{money(line.value, line.minimum)}</td>
            </tr>
          )
        })}
        {children}
      </tbody>
    </table>
  )
}

export function PayrollCalculation({
  period,
  print,
}: {
  period: PayrollDetailPeriod
  print?: boolean
}) {
  const { components, tax, sv, payoutDeductions } = period
  const { baseAndOvertimeCents, surchargeUnsplitCents } = components
  const gross = [
    ...(baseAndOvertimeCents === null
      ? [
          amount(LABEL.base, components.base, 'base'),
          amount(LABEL.overtime, components.overtime, 'overtime'),
        ]
      : [
          {
            ...amount(
              'Grundlohn und Überstunden',
              baseAndOvertimeCents,
              'base'
            ),
            note: 'Aufteilung in Grundlohn und Überstunden offen.',
          },
        ]),
    amount('Monatszulage', components.allowance, 'allowance'),
    ...(surchargeUnsplitCents === null
      ? [
          amount(
            LABEL.surchargeTaxFree,
            components.surchargeTaxFree,
            'surchargeTaxFree'
          ),
          amount(
            LABEL.surchargeTaxable,
            components.surchargeTaxable,
            'surchargeTaxable'
          ),
        ]
      : [
          {
            ...amount(
              'Vertragliche Zuschläge',
              surchargeUnsplitCents,
              'surchargeTaxFree'
            ),
            note: 'Steuerfreie und steuerpflichtige Anteile offen.',
          },
        ]),
    amount('Verpflegung', components.mealBenefit, 'benefitsTotal'),
    amount('Weiterer Sachbezug', components.benefit, 'benefitsTotal'),
  ]
  const deductions = [
    amount('Lohnsteuer', tax.lohnsteuer, 'lohnsteuer'),
    amount('Solidaritätszuschlag', tax.soli, 'soli'),
    amount('Kirchensteuer', tax.kirchensteuer, 'kirchensteuer'),
    ...Object.entries(branches).map(([branch, label]) =>
      amount(
        `SV-AN · ${label}`,
        sv.an?.[branch as keyof typeof branches] ?? null,
        'employeeInsurance'
      )
    ),
    amount('Abzug Verpflegung', payoutDeductions.meal, 'benefitsTotal'),
    amount(
      'Abzug weiterer Sachbezug',
      payoutDeductions.benefit,
      'benefitsTotal'
    ),
  ]
  const employer = [
    ...Object.entries(branches).map(([branch, label]) =>
      amount(
        `SV-AG · ${label}`,
        sv.ag?.[branch as keyof typeof branches] ?? null,
        'employerContributions'
      )
    ),
    amount('Umlage U1', sv.levies?.u1 ?? null, 'employerContributions'),
    amount('Umlage U2', sv.levies?.u2 ?? null, 'employerContributions'),
    amount(
      'Insolvenzgeldumlage',
      sv.levies?.insolvency ?? null,
      'employerContributions'
    ),
    amount('Minijob-Pauschsteuer', sv.flatTaxCents, 'employerContributions'),
  ]
  return (
    <div className="payroll-postings">
      <div>
        <PayrollSection title="Brutto-Aufbau" print={print}>
          <PayrollAmountsTable lines={gross} period={period} print={print} />
        </PayrollSection>
        <PayrollSection title="Arbeitgeberanteile" print={print}>
          <PayrollAmountsTable lines={employer} period={period} print={print} />
        </PayrollSection>
      </div>
      <PayrollSection title="Abzüge" print={print}>
        <PayrollAmountsTable lines={deductions} period={period} print={print}>
          <tr>
            <th scope="row" className="fp-label">
              Sonstige Abzüge
            </th>
            <td>nicht berücksichtigt</td>
          </tr>
        </PayrollAmountsTable>
        {print && (
          <div className="payroll-caption">
            {Array.from(
              new Set(
                [...gross, ...deductions, ...employer].flatMap((line) =>
                  reasons(line, period)
                )
              )
            ).join(' ')}
          </div>
        )}
      </PayrollSection>
    </div>
  )
}

export function PayrollChecks({ period }: { period: PayrollDetailPeriod }) {
  const {
    checks,
    minimumWageOpen,
    assumptions,
    notes,
    surcharges,
    payoutDeductions,
  } = period
  return (
    <PayrollSection title="Prüfungen und Hinweise">
      <Box component="ul" sx={{ my: 0, pl: 2.5 }}>
        {checks.minimumWage.map(({ date, message }) => (
          <li key={date}>
            {PAYROLL_COPY.minimumWage} · {formatDateDe(date)} – {message}
          </li>
        ))}
        {minimumWageOpen.map((status) => (
          <li key={status}>
            {PAYROLL_COPY.minimumWage} offen –{' '}
            {status === 'no-config'
              ? 'Jahresparameter fehlen.'
              : 'Grundlohn fehlt.'}
          </li>
        ))}
        {period.contracts.length > 0 &&
          checks.minimumWage.length === 0 &&
          minimumWageOpen.length === 0 && (
            <li>{PAYROLL_COPY.minimumWage} eingehalten</li>
          )}
        {checks.minijob && (
          <li>
            {PAYROLL_COPY.minijob} ·{' '}
            {payrollMinijobHint(checks.minijob) ?? 'Monatsgrenze eingehalten'}
          </li>
        )}
        {checks.benefitLimit.warnings.map(({ code, message }) => (
          <li key={code}>{message}</li>
        ))}
        {Array.from(
          new Map(
            [...checks.nightWithoutSurcharge, ...surcharges.warnings].map(
              ({ date, message }) => [
                `${date} · ${message}`,
                `${formatDateDe(date)} · ${message}`,
              ]
            )
          ).values()
        ).map((message) => (
          <li key={message}>{message}</li>
        ))}
        {Array.from(new Set([...assumptions, ...notes]))
          .filter((message) => message !== payoutDeductions.otherOmission)
          .map((message) => (
            <li key={message}>{message}</li>
          ))}
      </Box>
    </PayrollSection>
  )
}

'use client'

import { ToggleButton, ToggleButtonGroup } from '@mui/material'
import { AREAS, AREA_LABELS } from '../../../lib/dienstplanApi'
import type { AreaFilter } from '../../../lib/dienstplanCalendar'
import { TOUCH_MEDIA } from '../../../lib/muiTheme'

const FILTERS: AreaFilter[] = ['alle', ...AREAS]

export function AreaFilterButtons({
  area,
  onChange,
}: {
  area: AreaFilter
  onChange: (area: AreaFilter) => void
}) {
  return (
    <ToggleButtonGroup
      exclusive
      size="small"
      value={area}
      onChange={(_, value: AreaFilter | null) => value && onChange(value)}
      aria-label="Bereich"
      sx={{
        flexWrap: 'wrap',
        gap: 0.5,
        '& .MuiToggleButtonGroup-grouped': {
          m: 0,
          border: 1,
          borderColor: 'divider',
          borderRadius: 1,
        },
      }}
    >
      {FILTERS.map((filter) => (
        <ToggleButton
          key={filter}
          value={filter}
          sx={{ textTransform: 'none', [TOUCH_MEDIA]: { minWidth: 44 } }}
        >
          {filter === 'alle' ? 'Alle' : AREA_LABELS[filter]}
        </ToggleButton>
      ))}
    </ToggleButtonGroup>
  )
}

import SvgIcon, { type SvgIconProps } from '@mui/material/SvgIcon'

export default function Leaf(props: SvgIconProps) {
  return (
    <SvgIcon {...props} viewBox="0 0 24 24">
      <path
        d="M5 18C.5 6 14 7 20 3C22 14 16 22 7 18M3 21C5 17 10 13 15 10"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </SvgIcon>
  )
}

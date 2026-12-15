import Link from 'next/link'
import { usePathname } from 'next/navigation'
import ArrowForward from '@mui/icons-material/ArrowForward'
import ShoppingBagOutlined from '@mui/icons-material/ShoppingBagOutlined'
import Leaf from '../icons/Leaf'
import styles from './mobile.module.css'

interface Props {
  label: string
  path: string
  cta?: boolean
  onNavigate: () => void
}

export default function MobileItem({ label, path, cta, onNavigate }: Props) {
  const pathname = usePathname()
  const current = pathname === path
  const vegan = path === '/vegan'

  return (
    <Link
      href={path}
      onNavigate={onNavigate}
      aria-current={current ? 'page' : undefined}
      className={[
        styles.item,
        vegan && styles.vegan,
        cta && 'cta',
        (current || pathname?.startsWith(`${path}/`)) && 'active',
      ]
        .filter(Boolean)
        .join(' ')}
    >
      {cta && <ShoppingBagOutlined />}
      {label}
      {vegan && <Leaf />}
      {!cta && <ArrowForward />}
    </Link>
  )
}

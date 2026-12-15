import CategoryArt, { CATEGORIES } from './CategoryArt'
import styles from './category.module.css'

interface Props {
  value: string
  onChange: (category: string) => void
}

export default function Filter({ value, onChange }: Props) {
  return (
    <div role="group" aria-label="Kategorie" className={styles.categories}>
      {CATEGORIES.map((label) => (
        <button
          type="button"
          key={label}
          aria-pressed={value === label}
          onClick={() => onChange(label)}
        >
          <CategoryArt label={label} />
          {label}
        </button>
      ))}
    </div>
  )
}

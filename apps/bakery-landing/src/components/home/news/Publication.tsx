import {
  type NewsItem,
  parsePublishedDate,
} from '../../../services/newsService'
import styles from './news.module.css'

const longDate = new Intl.DateTimeFormat('de-DE', { dateStyle: 'long' })

export default function Publication({ item }: { item: NewsItem }) {
  const date = parsePublishedDate(item.published)
  const valid = Number.isFinite(date.getTime())
  const iso = valid
    ? [
        date.getFullYear(),
        String(date.getMonth() + 1).padStart(2, '0'),
        String(date.getDate()).padStart(2, '0'),
      ].join('-')
    : undefined
  return (
    <p className={styles.publication}>
      {item.archived && <span>Archiv</span>}
      {valid ? (
        <time dateTime={iso}>{longDate.format(date)}</time>
      ) : (
        item.published
      )}
      {item.category && <span>{item.category}</span>}
    </p>
  )
}

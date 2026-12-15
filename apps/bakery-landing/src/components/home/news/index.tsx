import type { NewsItem } from '../../../services/newsService'
import Card from './Card'
import styles from './news.module.css'

export default function News({
  news,
  more = false,
}: {
  news: NewsItem[]
  more?: boolean
}) {
  if (!news.length)
    return more ? null : (
      <p className={styles.empty}>Derzeit gibt es keine Beiträge.</p>
    )
  return (
    <div className={styles.grid}>
      {more && <h2 className={styles.more}>Weitere Beiträge</h2>}
      {news.map((item, index) => (
        <Card
          key={item.slug}
          item={item}
          lead={!more && index === 0}
          more={more}
        />
      ))}
    </div>
  )
}

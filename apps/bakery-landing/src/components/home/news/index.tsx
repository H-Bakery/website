import type { NewsItem } from '../../../services/newsService'
import Card from './Card'
import styles from './news.module.css'

export default function News({ news }: { news: NewsItem[] }) {
  if (!news.length) return <p>Derzeit gibt es keine Beiträge.</p>
  return (
    <div className={styles.grid}>
      {news.map((item, index) => (
        <Card key={item.slug} item={item} priority={index === 0} />
      ))}
    </div>
  )
}

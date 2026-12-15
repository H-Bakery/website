import type { NewsItem } from '../../../services/newsService'
import InstagramSection from '../InstagramSection'
import Wheat from '../../icons/Wheat'
import Card from './Card'
import styles from './news.module.css'

export default function News({
  news,
  more = false,
}: {
  news: NewsItem[]
  more?: boolean
}) {
  if (more) {
    if (!news.length) return null
    return (
      <div className={`${styles.grid} ${styles.related}`}>
        <h2 className={styles.more}>Weitere Beiträge</h2>
        {news.map((item) => (
          <Card key={item.slug} item={item} variant="related" />
        ))}
      </div>
    )
  }

  const current = news.filter((item) => !item.archived)
  const archive = news.filter((item) => item.archived)

  return (
    <div className={styles.overview}>
      {current.length > 0 && (
        <div className={styles.grid}>
          {current.map((item, index) => (
            <Card
              key={item.slug}
              item={item}
              variant={index === 0 ? 'lead' : 'secondary'}
            />
          ))}
        </div>
      )}
      <InstagramSection />
      {archive.length > 0 && (
        <section aria-labelledby="archive-title">
          <h2 className={styles.archiveTitle} id="archive-title">
            Aus dem <em>Archiv</em>
            <Wheat className={styles.wheat} />
          </h2>
          <div className={styles.archiveGrid}>
            {archive.map((item) => (
              <Card key={item.slug} item={item} variant="archive" />
            ))}
          </div>
        </section>
      )}
      {!news.length && <p>Derzeit gibt es keine Beiträge.</p>}
    </div>
  )
}

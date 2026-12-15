import Link from 'next/link'
import Image from 'next/image'
import ArrowForward from '@mui/icons-material/ArrowForward'
import type { NewsItem } from '../../../services/newsService'
import Publication from './Publication'
import styles from './news.module.css'

export default function Card({
  item,
  lead,
  more,
}: {
  item: NewsItem
  lead: boolean
  more: boolean
}) {
  const { name, image, shortDescription, slug } = item
  const Heading = more ? 'h3' : 'h2'
  return (
    <article className={lead ? styles.lead : styles.secondary}>
      <Link href={`/news/${slug}`} className={styles.card}>
        {image && (
          <div className={styles.image}>
            <Image
              src={image}
              alt=""
              fill
              sizes={
                lead
                  ? '(max-width: 760px) 90vw, 48vw'
                  : '(max-width: 960px) 30vw, 16vw'
              }
              priority={lead}
            />
          </div>
        )}
        <div className={styles.copy}>
          <Publication item={item} />
          <Heading>{name}</Heading>
          {lead && shortDescription && (
            <p className={styles.intro}>{shortDescription}</p>
          )}
          <span className={styles.read}>
            Beitrag lesen <ArrowForward />
          </span>
        </div>
      </Link>
    </article>
  )
}

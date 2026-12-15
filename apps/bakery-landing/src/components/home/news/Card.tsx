import Link from 'next/link'
import Image from 'next/image'
import ArrowForward from '@mui/icons-material/ArrowForward'
import type { NewsItem } from '../../../services/newsService'
import Publication from './Publication'
import styles from './news.module.css'

export default function Card({
  item,
  variant,
}: {
  item: NewsItem
  variant: 'lead' | 'secondary' | 'archive' | 'related'
}) {
  const { name, image, shortDescription, slug } = item
  const lead = variant === 'lead'
  const archive = variant === 'archive'
  const Heading = archive || variant === 'related' ? 'h3' : 'h2'
  return (
    <article
      className={
        lead ? styles.lead : archive ? styles.archive : styles.secondary
      }
    >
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
                  : archive
                  ? '(max-width: 599px) 90vw, (max-width: 959px) 32vw, 28vw'
                  : '(max-width: 1100px) 30vw, 16vw'
              }
              priority={lead}
            />
          </div>
        )}
        <div className={styles.copy}>
          <Publication item={item} />
          <Heading>{name}</Heading>
          {(lead || archive) && shortDescription && (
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

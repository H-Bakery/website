import Image from 'next/image'
import Link from 'next/link'
import ArrowForward from '@mui/icons-material/ArrowForward'
import ArrowDownward from '@mui/icons-material/ArrowDownward'
import Grain from '@mui/icons-material/Grain'
import PeopleOutline from '@mui/icons-material/PeopleOutline'
import Leaf from '../../components/icons/Leaf'
import BakerySeal from '../../components/BakerySeal'
import { Breadcrumbs } from '../../components/Hero'
import page from '../../components/subpage.module.css'
import styles from './about.module.css'
import DigitaleBaeckereiTeaser from '../../components/home/DigitaleBaeckereiTeaser'
import { Metadata } from 'next'

export const metadata: Metadata = {
  alternates: { canonical: '/about' },
  title: 'Über uns - Bäckerei Heusser',
  description:
    'Erfahren Sie mehr über unsere Bäckerei-Familie und über 90 Jahre Tradition und Handwerkskunst seit 1933.',
  keywords: 'Über uns, Geschichte, Familie, Tradition, Handwerk, Bäckerei',
}

const historyTimeline = [
  {
    year: '1933',
    title: 'Gründung der Bäckerei',
    description:
      'Heinrich Heusser gründet die Bäckerei in Kirrberg und setzt von Anfang an auf traditionelle Rezepte und hochwertige Zutaten.',
  },
  {
    year: '1968',
    title: 'Übernahme durch die zweite Generation',
    description:
      'Heinrich "Heiner" Heusser übernimmt mit seiner Frau Hildegard den Familienbetrieb und baut das Sortiment kontinuierlich aus.',
  },
  {
    year: '1985',
    title: 'Ausbau der Backstube',
    description:
      'Die Backstube wird modernisiert und erweitert, um der steigenden Nachfrage gerecht zu werden, ohne dabei Kompromisse bei der Qualität einzugehen.',
  },
  {
    year: '2000',
    title: 'Renovierung des Verkaufsraums',
    description:
      'Der Verkaufsraum wird renoviert und neu gestaltet, um den Kunden ein noch angenehmeres Einkaufserlebnis zu bieten.',
  },
  {
    year: '2022',
    title: 'Übergang zur dritten Generation',
    description:
      'Karl-Heinrich Heusser übernimmt die Bäckerei in dritter Generation und führt die Familientradition mit neuen Ideen und bewährter Qualität fort.',
  },
  {
    year: 'Heute',
    title: 'Tradition bewahren, Zukunft gestalten',
    description:
      'Wir setzen weiterhin auf traditionelles Handwerk und regionale Zutaten, während wir behutsam neue Wege gehen, um unsere Backkunst zukunftsfähig zu halten.',
  },
]

export default function AboutPage() {
  return (
    <div className={page.page}>
      <div className={page.width}>
        <Breadcrumbs current="Über uns" />
        <div className={styles.story}>
          <div className={styles.intro}>
            <p className={page.kicker}>Bäckerhandwerk seit 1933</p>
            <h1 className={page.title}>
              Über <em>uns</em>
            </h1>
            <p>Drei Generationen in der Kirrberger Backstube</p>
          </div>
          <figure>
            <Image
              src="/assets/images/bakery/1933.jpg"
              width={1000}
              height={999}
              alt="Bäcker mit frischen Broten vor dem Backofen im Jahr 1933"
              loading="eager"
              decoding="async"
            />
            <span className={styles.stamp}>
              <BakerySeal eager />
            </span>
            <figcaption>In der Backstube, 1933</figcaption>
          </figure>
          <div className={styles.prose}>
            <p>
              Seit über neun Jahrzehnten backt unsere Familie in Kirrberg. Im
              Jahr 1933 öffnete hier die erste Generation die Türen der
              Bäckerei.
            </p>
            <p>
              Mit der zweiten Generation wuchs das Sortiment. Die Backstube
              bekam mehr Platz und der Laden wurde ein Treffpunkt im Dorf.
            </p>
            <p>
              Seit 2022 führen wir die Bäckerei in dritter Generation. Was wir
              von unseren Eltern und Großeltern gelernt haben, steckt bis heute
              in unseren Broten und Brötchen.
            </p>
            <a className={page.link} href="#geschichte">
              Zur Geschichte <ArrowDownward />
            </a>
          </div>
        </div>
      </div>
      <DigitaleBaeckereiTeaser />
      <div className={page.width}>
        <div className={`${styles.timeline} ${page.block}`} id="geschichte">
          <div>
            <p className={page.kicker}>Drei Generationen</p>
            <h2 className={page.heading}>Unsere Geschichte</h2>
            <p>
              Über 90 Jahre Bäckerhandwerk und Familientradition in Kirrberg.
            </p>
          </div>
          <ol>
            {historyTimeline.map(({ year, title, description }) => (
              <li key={year}>
                <span>{year}</span>
                <div>
                  <h3>{title}</h3>
                  <p>{description}</p>
                </div>
              </li>
            ))}
          </ol>
        </div>
      </div>
      <div className={styles.values}>
        <div className={`${page.width} ${page.block}`}>
          <h2 className={page.heading}>Unsere Werte</h2>
          <div className={styles.columns}>
            <div>
              <Grain />
              <h3>Qualität</h3>
              <p>
                Wir wählen unsere Zutaten sorgfältig aus und arbeiten mit
                traditionellen Backverfahren.
              </p>
            </div>
            <div>
              <Leaf />
              <h3>Nachhaltigkeit</h3>
              <p>
                Regionale Herkunft und kurze Lieferwege sind uns bei der Auswahl
                der Zutaten wichtig.
              </p>
            </div>
            <div>
              <PeopleOutline />
              <h3>Gemeinschaft</h3>
              <p>
                Bei uns im Laden treffen sich Menschen aus dem Dorf und kommen
                an der Theke ins Gespräch.
              </p>
            </div>
          </div>
          <div className={styles.principles}>
            <p>
              <strong>Unsere Vision</strong> Wir möchten das Bäckerhandwerk in
              Kirrberg für kommende Generationen bewahren.
            </p>
            <p>
              <strong>Unsere Mission</strong> Wir backen für die Menschen vor
              Ort und geben die Rezepte und Techniken unserer Familie weiter.
            </p>
          </div>
        </div>
      </div>
      <div className={`${page.width} ${page.block}`}>
        <h2 className={page.heading}>Unser Team</h2>
        <div className={styles.columns}>
          {[
            {
              name: 'Karl Heinrich Heusser',
              role: 'Geschäftsführer und Diplom Ingenieur',
              description:
                'Leitet den Betrieb mit technischem Know-how und Leidenschaft für die Bäckertradition.',
            },
            {
              name: 'Florian Hein',
              role: 'Backstubenleiter',
              description:
                'Verantwortlich für unsere hochwertigen Backwaren mit handwerklichem Geschick und Kreativität.',
            },
            {
              name: 'Daniela Fricke',
              role: 'Bäckereifachverkäuferin',
              description:
                'Sorgt mit ihrer Expertise für eine kompetente Beratung und herzlichen Service am Verkaufstresen.',
            },
          ].map((member) => (
            <div key={member.name}>
              <h3>{member.name}</h3>
              <strong>{member.role}</strong>
              <p>{member.description}</p>
            </div>
          ))}
        </div>
        <div className={styles.visit}>
          <h2 className={page.heading}>Besuchen Sie uns</h2>
          <div className={page.actions}>
            <Link href="/contact" className={page.button}>
              Kontakt aufnehmen <ArrowForward />
            </Link>
            <Link href="/products" className={page.secondary}>
              Unser Angebot entdecken
            </Link>
          </div>
        </div>
      </div>
    </div>
  )
}

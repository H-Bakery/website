/**
 * Zentrale rechtliche Angaben (Impressum / Datenschutz).
 * Alle Pflichtangaben an einer Stelle pflegen.
 *
 * Gelesen von der Landing Page (`apps/bakery-landing/src/config/legal.ts`
 * reicht sie durch), von der Verwaltung als Absender ihrer Dokumente
 * (`apps/bakery-management/src/lib/seller.ts`, Preisliste) und von der API als
 * Verkäufer auf den Rechnungen (`apps/bakery-api/src/services/
 * invoice-seller.ts`).
 *
 * Diese Datei bleibt ohne Importe: die API bindet sie einzeln ein
 * (`@bakery/shared/legal` in tsconfig.base.json), nicht das Barrel
 * `@bakery/shared/utils`, das React mitbringt. Die Bankverbindung steht nicht
 * hier - sie ist nicht öffentlich und kommt aus der Umgebung der Box
 * (`INVOICE_IBAN` …, docs/runbook.md).
 */
export const SITE_URL = 'https://xn--bckerei-heusser-0kb.de' // = https://bäckerei-heusser.de
export const SITE_DOMAIN_DISPLAY = 'bäckerei-heusser.de'

export const LEGAL = {
  /** Kurzer Markenname für Anzeige (Kontakt, Karte, Kopfzeile) - nicht der rechtliche Name. */
  companyName: 'Bäckerei Heusser',
  /** Rechtlicher Name (Impressum, Datenschutz, Rechnungen). Gilt ab 21.12.2026. */
  legalName: 'Bäckerei Heusser GbR',
  legalForm: 'GbR',
  /** Gesellschafter der GbR (Schreibweise wie vom Inhaber vorgegeben). */
  partners: ['Karl-Heinz Heusser', 'Sebastian Heußer'],
  address: {
    street: 'Eckstraße 3',
    postalCode: '66424',
    city: 'Homburg/Kirrberg',
    country: 'Deutschland',
    /** ISO 3166-1 alpha-2, für die Rechnungs-XML (BT-40). */
    countryCode: 'DE',
  },
  phone: '06841 2229',
  phoneHref: 'tel:+4968412229',
  mobile: '0170 6133279',
  mobileHref: 'tel:+491706133279',
  email: 'baeckerei@heusserk.de',
  vatId: 'DE356803905',
  /** Verantwortlich für den Inhalt nach § 18 Abs. 2 MStV */
  editorial: {
    name: 'Sebastian Heußer',
    street: 'Collingstraße 104',
    postalCode: '66424',
    city: 'Homburg/Kirrberg',
  },
  /** Bäckerhandwerk = zulassungspflichtiges Handwerk (Anlage A HwO) */
  craft: {
    profession: 'Bäckermeister',
    awardedIn: 'Bundesrepublik Deutschland',
    chamber: 'Handwerkskammer des Saarlandes',
    chamberAddress: 'Hohenzollernstraße 47–49, 66117 Saarbrücken',
    chamberUrl: 'https://www.hwk-saarland.de',
    regulation: 'Handwerksordnung (HwO)',
    regulationUrl: 'https://www.gesetze-im-internet.de/hwo/',
  },
  /** Zuständige Datenschutz-Aufsichtsbehörde (Saarland) */
  supervisoryAuthority: {
    name: 'Unabhängiges Datenschutzzentrum Saarland',
    subtitle: 'Landesbeauftragte für Datenschutz und Informationsfreiheit',
    street: 'Fritz-Dobisch-Straße 12',
    postalCode: '66111',
    city: 'Saarbrücken',
    url: 'https://www.datenschutz.saarland.de',
  },
  /** Offizielle Social-Media-Profile (einzige Quelle, siehe Socials.tsx) */
  social: {
    instagram: 'https://www.instagram.com/baeckereiheusser/',
    facebook: 'https://www.facebook.com/profile.php?id=100068876322773',
  },
} as const

export const LEGAL_LAST_UPDATED = '21.12.2026'

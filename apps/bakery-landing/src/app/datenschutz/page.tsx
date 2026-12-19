import React from 'react'
import { Metadata } from 'next'
import { Link, Typography, Box } from '@mui/material'
import PrivacyTipIcon from '@mui/icons-material/PrivacyTip'
import { LegalPage, LegalSection, P } from '../../components/legal/LegalPage'
import {
  LEGAL,
  LEGAL_LAST_UPDATED,
  SITE_DOMAIN_DISPLAY,
} from '../../config/legal'

export const metadata: Metadata = {
  alternates: { canonical: '/datenschutz' },
  title: 'Datenschutzerklärung - Bäckerei Heusser',
  description:
    'Datenschutzerklärung der Bäckerei Heusser: Informationen zur Verarbeitung personenbezogener Daten auf dieser Website gemäß DSGVO.',
  robots: { index: true, follow: true },
}

function Ul({ items }: { items: React.ReactNode[] }) {
  return (
    <Box component="ul" sx={{ pl: 3, mb: 2, '& li': { mb: 0.5 } }}>
      {items.map((item, i) => (
        <Typography component="li" variant="body1" key={i}>
          {item}
        </Typography>
      ))}
    </Box>
  )
}

export default function DatenschutzPage() {
  const { address, supervisoryAuthority: sa } = LEGAL

  return (
    <LegalPage
      title="Datenschutzerklärung"
      links={{
        ueberblick: 'Überblick',
        verantwortung: 'Verantwortung',
        hosting: 'Hosting',
        apps: 'Apps',
        kontakt: 'Kontakt',
        karte: 'Karte',
        speicherung: 'Speicherung',
        rechte: 'Ihre Rechte',
      }}
      icon={<PrivacyTipIcon sx={{ mr: 0.5 }} fontSize="small" />}
    >
      <Typography variant="body2" color="text.secondary">
        Stand: {LEGAL_LAST_UPDATED}
      </Typography>

      {/* 1 */}
      <LegalSection id="ueberblick" title="1. Datenschutz auf einen Blick">
        <P>
          Der Schutz Ihrer persönlichen Daten ist uns wichtig. Wir behandeln
          Ihre personenbezogenen Daten vertraulich und entsprechend der
          gesetzlichen Datenschutzvorschriften (insbesondere der
          Datenschutz-Grundverordnung – DSGVO – und des
          Bundesdatenschutzgesetzes – BDSG) sowie dieser Datenschutzerklärung.
        </P>
        <P>
          Diese Website ist eine reine Informationsseite. Wir setzen{' '}
          <strong>keine Cookies, keine Analyse- oder Tracking-Tools</strong> und
          keine Werbenetzwerke ein. Personenbezogene Daten werden nur in dem
          Umfang verarbeitet, der für den technischen Betrieb der Website
          erforderlich ist, oder wenn Sie selbst mit uns Kontakt aufnehmen.
        </P>
        <P>
          Unter derselben Adresse betreiben wir außerdem die Kunden-App und das
          Partnerportal. Dort verarbeiten wir mehr Daten, etwa Ihre Kundenkarte,
          Bestellungen oder ein Partnerkonto; das beschreibt Ziffer 4. Auch
          diese Apps verwenden keine Cookies und keine Analyse- oder
          Tracking-Tools.
        </P>
      </LegalSection>

      {/* 2 */}
      <LegalSection id="verantwortung" title="2. Verantwortliche Stelle">
        <P>
          Verantwortlich für die Datenverarbeitung auf dieser Website im Sinne
          von Art. 4 Nr. 7 DSGVO ist:
        </P>
        <P>
          {LEGAL.companyName}
          <br />
          Inhaber: {LEGAL.owner}
          <br />
          {address.street}
          <br />
          {address.postalCode} {address.city}
          <br />
          Telefon: <Link href={LEGAL.phoneHref}>{LEGAL.phone}</Link>
          <br />
          E-Mail: <Link href={`mailto:${LEGAL.email}`}>{LEGAL.email}</Link>
        </P>
        <P>
          Ein Datenschutzbeauftragter ist nach Art. 37 DSGVO i. V. m. § 38 BDSG
          nicht zu benennen. Bei Fragen zum Datenschutz wenden Sie sich bitte
          direkt an die oben genannte verantwortliche Stelle.
        </P>
      </LegalSection>

      {/* 3 */}
      <LegalSection id="hosting" title="3. Hosting und Server-Logfiles">
        <LegalSection title="GitHub Pages" level="h3">
          <P>
            Diese Website wird als statische Website bei GitHub Pages gehostet.
            Anbieter ist GitHub, Inc., 88 Colin P. Kelly Jr. Street, San
            Francisco, CA 94107, USA (nachfolgend „GitHub“). Beim Aufruf unserer
            Website erhebt GitHub automatisch Informationen in sogenannten
            Server-Logfiles, die Ihr Browser übermittelt. Dies sind
            insbesondere:
          </P>
          <Ul
            items={[
              'IP-Adresse des anfragenden Geräts',
              'Datum und Uhrzeit der Anfrage',
              'aufgerufene Seite bzw. Datei und übertragene Datenmenge',
              'Referrer-URL (zuvor besuchte Seite)',
              'Browsertyp und -version sowie verwendetes Betriebssystem',
            ]}
          />
          <P>
            Die Verarbeitung erfolgt auf Grundlage von Art. 6 Abs. 1 lit. f
            DSGVO. Unser berechtigtes Interesse liegt in der sicheren, stabilen
            und effizienten Bereitstellung unserer Website sowie in der Abwehr
            von Angriffen. Eine Zusammenführung dieser Daten mit anderen
            Datenquellen findet durch uns nicht statt. GitHub nutzt die Logdaten
            nach eigenen Angaben ausschließlich zu Sicherheitszwecken.
          </P>
          <P>
            GitHub kann personenbezogene Daten in die USA übermitteln. GitHub
            ist unter dem EU-US Data Privacy Framework (DPF) zertifiziert; die
            Übermittlung ist damit auf Grundlage des Angemessenheitsbeschlusses
            der EU-Kommission (Art. 45 DSGVO) zulässig. Ergänzend gelten die
            Standardvertragsklauseln der EU-Kommission (Art. 46 Abs. 2 lit. c
            DSGVO). Weitere Informationen finden Sie in der Datenschutzerklärung
            von GitHub:{' '}
            <Link
              href="https://docs.github.com/de/site-policy/privacy-policies/github-general-privacy-statement"
              target="_blank"
              rel="noopener noreferrer"
            >
              docs.github.com/de/site-policy/privacy-policies/github-general-privacy-statement
            </Link>{' '}
            sowie speziell zu GitHub Pages:{' '}
            <Link
              href="https://docs.github.com/de/pages/getting-started-with-github-pages/what-is-github-pages#data-collection"
              target="_blank"
              rel="noopener noreferrer"
            >
              docs.github.com/de/pages/…/what-is-github-pages#data-collection
            </Link>
            .
          </P>
        </LegalSection>

        <LegalSection title="SSL-/TLS-Verschlüsselung" level="h3">
          <P>
            Diese Website nutzt aus Sicherheitsgründen und zum Schutz der
            Übertragung vertraulicher Inhalte eine SSL- bzw.
            TLS-Verschlüsselung. Eine verschlüsselte Verbindung erkennen Sie
            daran, dass die Adresszeile des Browsers von „http://“ auf
            „https://“ wechselt und an dem Schloss-Symbol in Ihrer Browserzeile.
          </P>
        </LegalSection>
      </LegalSection>

      {/* 4 */}
      <LegalSection id="apps" title="4. Kunden-App und Partnerportal">
        <P>
          Zusätzlich zur Website bieten wir zwei Web-Apps an, die unter
          denselben Adressen laufen: die <strong>Kunden-App</strong> (unter
          „/app/“) und das <strong>Partnerportal</strong> (unter „/partner/“).
          Die Seiten der Apps werden wie diese Website bei GitHub Pages
          ausgeliefert (siehe Ziffer 3). Die Daten, die Sie in den Apps eingeben
          oder die dort entstehen, werden dagegen nicht bei GitHub Pages,
          sondern auf einem eigenen Server der Bäckerei in Deutschland
          verarbeitet. Die Apps erreichen diesen Server über eine verschlüsselte
          Verbindung (siehe „Tailscale Funnel“ unten).
        </P>

        <LegalSection
          title="Kunden-App (Tagesbrot-Karte und Vorbestellung)"
          level="h3"
        >
          <P>
            Die Kunden-App funktioniert ohne Registrierung. Wir verarbeiten
            folgende Daten:
          </P>
          <Ul
            items={[
              <>
                <strong>Kundenkarte:</strong> Beim ersten Öffnen legt der Server
                eine zufällige Kartennummer und ein Geheimnis an. Auf dem Server
                gespeichert werden die Kartennummer, nur ein Prüfwert (Hash) des
                Geheimnisses, der Kartenstand mit den einzelnen Stempeln,
                Prämien und eingelösten Gutscheinen samt Zeitpunkt sowie
                technische Sitzungsdaten (Zeitpunkt, Ablauf und der gekürzte
                Browsertyp „User-Agent“ der Sitzung). Die Karte enthält keinen
                Namen und keine E-Mail-Adresse.
              </>,
              <>
                <strong>Stempeln und Einlösen:</strong> Stempel, Prämien und
                Gutscheine werden nur in der Bäckerei gebucht, wenn Sie den
                QR-Code Ihrer Karte vorzeigen. Der Code ändert sich im
                Minutentakt. Falsche Codes an der Theke werden gezählt, um
                Missbrauch zu begrenzen.
              </>,
              <>
                <strong>Vorbestellung:</strong> Wenn Sie in der App
                vorbestellen, verarbeiten wir die bestellten Artikel, Ihren
                Namen, Ihre Telefonnummer, den Abholtag und die Abholzeit sowie
                Ihre optionale Anmerkung. Die Bestellung gelangt in den
                Bestell-Eingang der Bäckerei und wird erst nach Prüfung durch
                unser Personal übernommen. Wir bestätigen Ihnen die Bestellung
                oder fragen bei Bedarf in der App zurück.
              </>,
            ]}
          />
          <P>
            Zweck ist die Bereitstellung der Kundenkarte, das Einlösen Ihrer
            Stempel und Gutscheine sowie die Entgegennahme und Abwicklung Ihrer
            Vorbestellung. Rechtsgrundlage ist Art. 6 Abs. 1 lit. b DSGVO
            (Erfüllung eines Vertrags bzw. vorvertragliche Maßnahmen auf Ihre
            Anfrage). Die Nutzung der Kundenkarte ist freiwillig; Sie können
            weiterhin ohne App bei uns einkaufen und bestellen.
          </P>
          <P>
            <strong>Speicherdauer:</strong> Daten einer Vorbestellung (Name,
            Telefonnummer, Anmerkung und Artikel im Bestell-Eingang) werden
            automatisch anonymisiert, und zwar 14 Tage nachdem wir die
            Bestellung bearbeitet haben bzw. spätestens 30 Tage nach ihrem
            Eingang, wenn sie unbearbeitet blieb; danach besteht auch keine
            Verbindung mehr zu Ihrer Karte. Soweit eine bearbeitete Bestellung
            als Verkauf oder Rechnung in unsere Buchführung eingeht, gelten für
            diese Unterlagen die gesetzlichen Aufbewahrungsfristen. Die
            Kartendaten (Kartennummer, Kartenstand und Buchungen) bewahren wir
            auf, solange die Karte genutzt wird.
            {/* PRÜFEN: Die Kunden-App sagt unter „Mehr › Ihre Daten“: „wir löschen sie nach der Abholung“; technisch läuft die Anonymisierung nach 14/30 Tagen (docs/domains/kundenkarte.md). App-Text oder diese Erklärung angleichen. */}
            {/* OFFEN: Löschfrist ungenutzter Karten – Entscheidung des Inhabers */}
            {/* PRÜFEN: Aufbewahrung der Buchungen (Stempel/Einlösungen) einer Karte nach Sperrung oder Löschung durch den Inhaber, und ob die Anonymisierung nach 14/30 Tagen auch nachträglich genutzte Karten-Verknüpfungen (Bestell-Nr.) in der Buchführung erfasst – im Code/Docs nicht eindeutig. */}
            Sitzungsdaten werden spätestens 30 Tage nach Ablauf der Sitzung
            (Gültigkeit 14 Tage) gelöscht.
          </P>
        </LegalSection>

        <LegalSection title="Partnerportal für Geschäftskunden" level="h3">
          <P>
            Das Partnerportal richtet sich an Geschäftskunden der Bäckerei, zum
            Beispiel Vereine oder Märkte. Ein Konto entsteht nur auf Einladung:
            Wir legen den Geschäftskunden an und senden einen einmaligen
            Einladungslink (7 Tage gültig), über den die eingeladene Person ihr
            Passwort selbst festlegt. Wir verarbeiten:
          </P>
          <Ul
            items={[
              'Stammdaten des Geschäftskunden (Name, Art, Kontakt, Anschrift, Notizen der Bäckerei),',
              'Zugangsdaten der Kontoinhaberin bzw. des Kontoinhabers (Anmeldename, Anzeigename, das Passwort nur als Prüfwert/Hash, den Prüfwert des Einladungslinks),',
              'Bestellanfragen aus dem Portal (Artikel, Mengen, Wunschtermin, Anmerkung) samt Status und, bei Ablehnung, dem Grund,',
              'zugeordnete Rechnungen und deren Zahlungsstatus sowie technische Sitzungsdaten (Zeitpunkt, Ablauf, gekürzter Browsertyp).',
            ]}
          />
          <P>
            Zweck ist die Abwicklung der Geschäftsbeziehung: Bestellungen
            aufgeben und nachverfolgen, Rechnungen einsehen. Rechtsgrundlage ist
            Art. 6 Abs. 1 lit. b DSGVO; soweit Daten von Ansprechpersonen eines
            Unternehmens oder Vereins betroffen sind, Art. 6 Abs. 1 lit. f DSGVO
            (berechtigtes Interesse an der Geschäftsabwicklung). Jeder
            Geschäftskunde sieht nur seine eigenen Daten.
          </P>
          <P>
            <strong>Speicherdauer:</strong> Konto- und Stammdaten bewahren wir
            auf, solange die Geschäftsbeziehung besteht; ein gesperrter oder
            entfernter Zugang wirkt sofort. Bestellungen und Rechnungen bewahren
            wir so lange auf, wie es handels- und steuerrechtliche
            Aufbewahrungspflichten verlangen. Sitzungsdaten werden wie bei der
            Kunden-App spätestens 30 Tage nach Ablauf der Sitzung gelöscht.
            {/* PRÜFEN: konkrete Löschfrist für Stammdaten und Portal-Bestellanfragen (Eingang) nach Ende der Geschäftsbeziehung – im Code gibt es dafür keine automatische Frist. */}
          </P>
        </LegalSection>

        <LegalSection title="Sicherheit, Weitergabe und Werbung" level="h3">
          <P>
            Zum Schutz vor Missbrauch (zum Beispiel automatisiertes
            Durchprobieren von Zugangsdaten oder Massenbestellungen) begrenzen
            wir die Zahl von Anmeldungen und Anfragen. Dafür wird die
            IP-Adresse, soweit sie beim Server ankommt, nur im Arbeitsspeicher
            des Servers für die Dauer des jeweiligen Zeitfensters (Minuten bis
            eine Stunde) ausgewertet und nicht gespeichert. Das
            Zugriffsprotokoll des Servers für diese Schnittstelle enthält nur
            Methode, Pfad und Antwortcode, aber keine IP-Adresse, keine
            Parameter und keine Inhalte. Fehlgeschlagene Anmeldungen werden nur
            als Zahl ohne Namen im Protokoll festgehalten. Rechtsgrundlage ist
            Art. 6 Abs. 1 lit. f DSGVO; unser berechtigtes Interesse ist die
            Sicherheit und Verfügbarkeit der Apps.
            {/* PRÜFEN: Ob hinter Tailscale Funnel die echte Besucher-IP beim Server ankommt (die Tailscale-Doku sagt dazu nichts; laut Runbook sonst alle Besucher als 127.0.0.1) und ob Caddy/systemd für diesen Pfad zusätzlich Zugriffslogs mit IP schreiben (Caddyfile „log“-Direktive, Journal-Aufbewahrung). Text ggf. anpassen. */}
          </P>
          <P>
            Wir verwenden Ihre Daten aus den Apps{' '}
            <strong>nicht für Werbung</strong>, erstellen keine Profile und
            geben sie nicht an Dritte weiter. Eine Weitergabe erfolgt nur an die
            technischen Dienstleister, die für den Betrieb nötig sind (GitHub
            Pages für die Auslieferung der Seiten, Tailscale für die Verbindung,
            siehe unten).
          </P>
        </LegalSection>

        <LegalSection title="Tailscale Funnel" level="h3">
          <P>
            Der öffentliche Zugang der Apps zu unserem Server läuft über den
            Dienst „Tailscale Funnel“. Ihr Browser verbindet sich dabei mit
            Relay-Servern von Tailscale, die die Verbindung an unseren Server
            weiterleiten. Die TLS-Verschlüsselung wird erst auf unserem Server
            beendet. Nach den Angaben von Tailscale entschlüsseln die
            Funnel-Relay-Server den Datenverkehr nicht; Tailscale kann den
            Inhalt (zum Beispiel Ihre Bestellung) daher nicht lesen.
          </P>
          <P>
            Anbieter ist Tailscale Inc. bzw. Tailscale US Inc.
            {/* PRÜFEN: Vertragspartner und Anschrift. Laut Tailscale-Nutzungsbedingungen (Schedule A) ist es für Konten bis 2. September 2024 „Tailscale Inc.“ (Kanada, 100 King Street West, Suite 6200, Toronto, ON M5X 1B8) und für Konten ab 3. September 2024 „Tailscale US Inc.“ (Delaware, 447 Sutter St Ste 405 #543, San Francisco, CA 94108, USA). Das Eröffnungsdatum unseres Kontos prüfen und genau eine Variante eintragen. */}{' '}
            Tailscale verarbeitet technische Verbindungsdaten, insbesondere Ihre
            IP-Adresse und Angaben zur Verbindung (zum Beispiel Zeitpunkt), um
            die Verbindung herzustellen. Inhalte der Anfragen sieht Tailscale
            nach eigenen Angaben nicht.
          </P>
          <P>
            Rechtsgrundlage ist Art. 6 Abs. 1 lit. f DSGVO: Wir haben ein
            berechtigtes Interesse daran, die Apps ohne eigene öffentlich
            erreichbare Server-Adresse und ohne Freigabe in unserem Netzwerk
            sicher bereitzustellen. Sie können dieser Verarbeitung nach Art. 21
            DSGVO widersprechen (siehe Ziffer 9).
          </P>
          <P>
            Tailscale ist ein Unternehmen mit Sitz in Nordamerika; eine
            Verarbeitung außerhalb der EU ist möglich. Tailscale stützt
            Übermittlungen aus der EU/dem EWR nach eigenen Angaben auf
            Standardvertragsklauseln (Art. 46 Abs. 2 lit. c DSGVO), die Teil
            seiner Auftragsverarbeitungsvereinbarung sind. Weitere
            Informationen:{' '}
            <Link
              href="https://tailscale.com/privacy-policy"
              target="_blank"
              rel="noopener noreferrer"
            >
              tailscale.com/privacy-policy
            </Link>{' '}
            und{' '}
            <Link
              href="https://tailscale.com/kb/1223/funnel"
              target="_blank"
              rel="noopener noreferrer"
            >
              tailscale.com/kb/1223/funnel
            </Link>
            .
            {/* PRÜFEN: (1) Ob mit Tailscale eine Auftragsverarbeitungsvereinbarung (DPA, tailscale.com/dpa) tatsächlich abgeschlossen ist bzw. automatisch gilt. (2) Die Datenschutzerklärung von Tailscale nennt kein EU-US Data Privacy Framework; die DPA nennt nur SCCs (EU, UK, CH). Ein Angemessenheitsbeschluss für Kanada wird von Tailscale nicht erwähnt und hier daher nicht behauptet; ob er für die kanadische Gesellschaft angeführt werden soll, rechtlich prüfen. (3) Ob die Relay-Server im Einzelfall außerhalb der EU stehen, ist nicht belegt. (4) Tailscale-Hinweis: Vertreter in der EU laut Privacy Policy: European Data Protection Office (EDPO), Dublin. */}
          </P>
        </LegalSection>
      </LegalSection>

      {/* 5 */}
      <LegalSection id="kontakt" title="5. Kontaktaufnahme">
        <LegalSection title="Telefon und E-Mail" level="h3">
          <P>
            Wenn Sie uns per Telefon oder E-Mail kontaktieren – zum Beispiel um
            eine Bestellung aufzugeben oder eine Anfrage zu stellen –, werden
            die von Ihnen mitgeteilten Daten (z. B. Name, Telefonnummer,
            E-Mail-Adresse, Inhalt der Anfrage bzw. Bestellung) zum Zweck der
            Bearbeitung Ihres Anliegens bei uns gespeichert und verarbeitet.
            Diese Daten geben wir nicht ohne Ihre Einwilligung weiter.
          </P>
          <P>
            Rechtsgrundlage ist Art. 6 Abs. 1 lit. b DSGVO, sofern Ihre Anfrage
            mit der Erfüllung eines Vertrags (z. B. einer Bestellung)
            zusammenhängt oder zur Durchführung vorvertraglicher Maßnahmen
            erforderlich ist. In allen übrigen Fällen beruht die Verarbeitung
            auf unserem berechtigten Interesse an der effektiven Bearbeitung der
            an uns gerichteten Anfragen (Art. 6 Abs. 1 lit. f DSGVO).
          </P>
          <P>
            Die Daten verbleiben bei uns, bis Sie uns zur Löschung auffordern,
            der Zweck der Datenspeicherung entfällt (z. B. nach abgeschlossener
            Bearbeitung Ihrer Bestellung) oder gesetzliche Aufbewahrungsfristen
            (insbesondere handels- und steuerrechtliche Aufbewahrungspflichten)
            ablaufen.
          </P>
        </LegalSection>

        <LegalSection title="WhatsApp" level="h3">
          <P>
            Der Warenkorb und der letzte Abholort werden im lokalen Speicher
            Ihres Browsers (localStorage) gespeichert. Der Korb verfällt sieben
            Tage nach der letzten Änderung seiner Artikel. Wenn „Auf diesem
            Gerät merken“ angekreuzt ist, wird auch Ihr Name auf diesem Gerät
            gespeichert. „Angaben vergessen“ löscht den Korb und die
            gespeicherten Angaben. Für den Warenkorb setzen wir kein Tracking
            ein.
          </P>
          <P>
            Ihre Bestellangaben bleiben auf Ihrem Gerät, solange Sie den
            Warenkorb auf unserer Website nutzen. Die Website bereitet den
            Nachrichtentext und den QR-Code lokal vor. Wenn Sie den Link öffnen
            oder den QR-Code scannen, wird der vorbereitete Text an WhatsApp
            übergeben. Wir erhalten die Nachricht, wenn Sie sie selbst in
            WhatsApp abschicken.
          </P>
          <P>
            Wir bieten Ihnen die Möglichkeit, Bestellungen und Anfragen per
            WhatsApp an uns zu richten. Wenn Sie auf einen WhatsApp-Link auf
            unserer Website klicken, werden Sie zu WhatsApp weitergeleitet.
            Anbieter ist WhatsApp Ireland Limited, 4 Grand Canal Square, Grand
            Canal Harbour, Dublin 2, Irland (Teil der Meta-Unternehmensgruppe).
          </P>
          <P>
            Bei der Kommunikation über WhatsApp verarbeitet WhatsApp Ihre
            Telefonnummer, Metadaten der Kommunikation (z. B. Zeitpunkt) und –
            Ende-zu-Ende-verschlüsselt – die Inhalte Ihrer Nachrichten. Dabei
            kann es zu einer Übermittlung von Daten an Meta Platforms, Inc. in
            die USA kommen. Meta ist unter dem EU-US Data Privacy Framework
            zertifiziert. Wir haben keinen Einfluss auf die Datenverarbeitung
            durch WhatsApp. Näheres entnehmen Sie bitte der
            Datenschutzrichtlinie von WhatsApp:{' '}
            <Link
              href="https://www.whatsapp.com/legal/privacy-policy-eea"
              target="_blank"
              rel="noopener noreferrer"
            >
              www.whatsapp.com/legal/privacy-policy-eea
            </Link>
            .
          </P>
          <P>
            Die Nutzung von WhatsApp ist freiwillig; Sie können uns jederzeit
            auch telefonisch oder per E-Mail erreichen. Rechtsgrundlage für die
            Verarbeitung der über WhatsApp übermittelten Daten durch uns ist
            Art. 6 Abs. 1 lit. b DSGVO (Bestellungen) bzw. Art. 6 Abs. 1 lit. f
            DSGVO (allgemeine Anfragen). Wir speichern die über WhatsApp
            erhaltenen Bestelldaten nur so lange, wie es für die Abwicklung
            erforderlich ist bzw. gesetzliche Aufbewahrungspflichten bestehen.
          </P>
        </LegalSection>
      </LegalSection>

      {/* 6 */}
      <LegalSection id="karte" title="6. Kartendienst OpenStreetMap">
        <P>
          Auf unserer Website binden wir zur Anfahrtsbeschreibung eine Karte des
          Kartendienstes OpenStreetMap ein. Anbieter ist die OpenStreetMap
          Foundation (OSMF), St John&apos;s Innovation Centre, Cowley Road,
          Cambridge, CB4 0WS, Vereinigtes Königreich.
        </P>
        <P>
          Die Karte wird{' '}
          <strong>erst nach Ihrer ausdrücklichen Zustimmung</strong> („Karte
          laden“) geladen. Erst dann stellt Ihr Browser eine Verbindung zu den
          Servern der OpenStreetMap Foundation her und übermittelt dabei Ihre
          IP-Adresse sowie technische Verbindungsdaten (Browsertyp, Zeitpunkt,
          angeforderte Kartenausschnitte). Ohne Ihre Zustimmung werden keine
          Daten an OpenStreetMap übertragen.
        </P>
        <P>
          Rechtsgrundlage ist Ihre Einwilligung nach Art. 6 Abs. 1 lit. a DSGVO
          und § 25 Abs. 1 TDDDG. Ihre Entscheidung wird lokal in Ihrem Browser
          (Local Storage) gespeichert, damit Sie sie nicht bei jedem Besuch
          erneut treffen müssen. Sie können Ihre Einwilligung jederzeit mit
          Wirkung für die Zukunft widerrufen, indem Sie die Website-Daten dieser
          Seite in Ihrem Browser löschen.
        </P>
        <P>
          Für das Vereinigte Königreich besteht ein Angemessenheitsbeschluss der
          EU-Kommission (Art. 45 DSGVO). Weitere Informationen finden Sie in der
          Datenschutzerklärung von OpenStreetMap:{' '}
          <Link
            href="https://osmfoundation.org/wiki/Privacy_Policy"
            target="_blank"
            rel="noopener noreferrer"
          >
            osmfoundation.org/wiki/Privacy_Policy
          </Link>
          .
        </P>
      </LegalSection>

      {/* 7 */}
      <LegalSection
        id="speicherung"
        title="7. Lokale Speicherung im Browser, Schriftarten und Cookies"
      >
        <P>
          Diese Website verwendet <strong>keine Cookies</strong>. Um bestimmte
          Funktionen bereitzustellen, werden folgende Informationen
          ausschließlich lokal in Ihrem Browser (Local Storage) gespeichert und
          nicht an uns oder Dritte übertragen:
        </P>
        <Ul
          items={[
            'Ihre gewählte Darstellungseinstellung (helles/dunkles Design),',
            'Ihre Entscheidung zum Laden der OpenStreetMap-Karte,',
            'der Warenkorb, der letzte Abholort und, wenn Sie „Auf diesem Gerät merken“ ankreuzen, Ihr Name (siehe Ziffer 5, WhatsApp).',
          ]}
        />
        <P>
          Diese Speicherung ist für die Bereitstellung des von Ihnen
          ausdrücklich gewünschten Dienstes unbedingt erforderlich und daher
          nach § 25 Abs. 2 Nr. 2 TDDDG ohne Einwilligung zulässig. Sie können
          diese Daten jederzeit über die Einstellungen Ihres Browsers löschen.
        </P>

        <LegalSection title="Kunden-App und Partnerportal" level="h3">
          <P>
            Auch die beiden Apps verwenden <strong>keine Cookies</strong>. Sie
            speichern aber Informationen auf Ihrem Gerät. Die Karte und die
            Anmeldedaten gehen nur an unseren Server (nicht an Dritte), wenn die
            App sich anmeldet oder Daten abruft.
          </P>
          <Ul
            items={[
              <>
                <strong>Kunden-App, dauerhaft (Local Storage):</strong> Ihre
                Kartennummer, das Geheimnis der Karte, der Schlüssel für den
                QR-Code, der zuletzt abgerufene Kartenstand (damit die Karte
                auch ohne Netz angezeigt werden kann) und, nach einer
                Bestellung, Name und Telefonnummer der letzten Bestellung zum
                Vorausfüllen. Wer das Geheimnis kennt, kann die Karte nutzen;
                geben Sie den Übertragen-Link daher nur an Personen weiter,
                denen Sie vertrauen.
              </>,
              <>
                <strong>
                  Beide Apps, nur bis der Tab geschlossen wird (Session
                  Storage):
                </strong>{' '}
                ein Erneuerungs-Token für die Anmeldung beim Server und eine
                zufällige Kennung des Tabs. Das kurzlebige Zugriffs-Token liegt
                nur im Arbeitsspeicher.
              </>,
              <>
                <strong>Beide Apps (Local Storage):</strong> ein kleines
                Verzeichnis geöffneter Tabs (nur zufällige Kennungen mit
                Zeitstempel, keine Tokens), damit ein kopierter Tab die
                Anmeldung nicht doppelt nutzt.
              </>,
              <>
                <strong>
                  Beide Apps (Zwischenspeicher des Browsers, „Cache Storage“,
                  über einen Service Worker):
                </strong>{' '}
                die statischen Dateien der App (Seiten, Symbol,
                Offline-Hinweis), damit sie schneller und teilweise ohne Netz
                startet. Daten der Schnittstelle und Anmeldedaten werden dort
                nicht abgelegt.
              </>,
            ]}
          />
          <P>
            Diese Speicherung und der Zugriff darauf sind erforderlich, um den
            von Ihnen ausdrücklich gewünschten Dienst (Karte anzeigen,
            angemeldet bleiben, App offline öffnen) bereitzustellen, und daher
            nach § 25 Abs. 2 Nr. 2 TDDDG ohne Einwilligung zulässig. Die weitere
            Verarbeitung richtet sich nach Ziffer 4. Sie können die Daten
            jederzeit löschen: in der Kunden-App unter „Mehr“ mit „Karte von
            diesem Handy entfernen“ oder über die Website-Daten Ihres Browsers.
            Ohne den Übertragen-Link ist die Karte danach nicht mehr auf diesem
            Gerät.
          </P>
        </LegalSection>
        <P>
          Die auf dieser Website verwendeten Schriftarten werden{' '}
          <strong>lokal von unserem eigenen Server</strong> geladen. Eine
          Verbindung zu Servern von Google (Google Fonts) oder anderen
          Schriftanbietern findet nicht statt.
        </P>
      </LegalSection>

      {/* 8 */}
      <LegalSection title="8. Links zu sozialen Netzwerken und externen Seiten">
        <P>
          Unsere Website enthält Links zu unseren Profilen bei Instagram und
          Facebook (Meta Platforms Ireland Ltd.) sowie zu unserem
          Google-Unternehmensprofil (Google Ireland Ltd.). Dabei handelt es sich
          um einfache Verlinkungen – es sind keine Social-Media-Plugins
          eingebunden, sodass beim bloßen Besuch unserer Website keine Daten an
          diese Anbieter übertragen werden. Erst wenn Sie einen solchen Link
          anklicken, verlassen Sie unsere Website; es gelten dann die
          Datenschutzbestimmungen des jeweiligen Anbieters.
        </P>
      </LegalSection>

      {/* 9 */}
      <LegalSection id="rechte" title="9. Ihre Rechte als betroffene Person">
        <P>
          Ihnen stehen hinsichtlich Ihrer personenbezogenen Daten folgende
          Rechte zu:
        </P>
        <Ul
          items={[
            <>
              <strong>Auskunft</strong> (Art. 15 DSGVO) über die von uns
              verarbeiteten Daten,
            </>,
            <>
              <strong>Berichtigung</strong> unrichtiger Daten (Art. 16 DSGVO),
            </>,
            <>
              <strong>Löschung</strong> (Art. 17 DSGVO), soweit keine
              gesetzlichen Aufbewahrungspflichten entgegenstehen,
            </>,
            <>
              <strong>Einschränkung der Verarbeitung</strong> (Art. 18 DSGVO),
            </>,
            <>
              <strong>Datenübertragbarkeit</strong> (Art. 20 DSGVO),
            </>,
            <>
              <strong>Widerruf</strong> einer erteilten Einwilligung jederzeit
              mit Wirkung für die Zukunft (Art. 7 Abs. 3 DSGVO); die
              Rechtmäßigkeit der bis zum Widerruf erfolgten Verarbeitung bleibt
              unberührt.
            </>,
          ]}
        />
        <Box
          sx={{
            p: 2,
            mb: 2,
            border: '1px solid',
            borderColor: 'divider',
            borderRadius: 1,
          }}
        >
          <Typography variant="body1" sx={{ fontWeight: 700 }} gutterBottom>
            Widerspruchsrecht (Art. 21 DSGVO)
          </Typography>
          <Typography variant="body1">
            Soweit wir Ihre Daten auf Grundlage von Art. 6 Abs. 1 lit. f DSGVO
            (berechtigtes Interesse) verarbeiten, haben Sie das Recht, aus
            Gründen, die sich aus Ihrer besonderen Situation ergeben, jederzeit
            Widerspruch gegen diese Verarbeitung einzulegen. Wir verarbeiten die
            Daten dann nicht mehr, es sei denn, wir können zwingende
            schutzwürdige Gründe für die Verarbeitung nachweisen, die Ihre
            Interessen, Rechte und Freiheiten überwiegen, oder die Verarbeitung
            dient der Geltendmachung, Ausübung oder Verteidigung von
            Rechtsansprüchen.
          </Typography>
        </Box>
        <P>
          Zur Ausübung Ihrer Rechte genügt eine formlose Mitteilung an die unter
          Ziffer 2 genannte verantwortliche Stelle.
        </P>

        <LegalSection
          title="Beschwerderecht bei der Aufsichtsbehörde"
          level="h3"
        >
          <P>
            Sie haben gemäß Art. 77 DSGVO das Recht, sich bei einer
            Datenschutz-Aufsichtsbehörde zu beschweren, insbesondere in dem
            Mitgliedstaat Ihres gewöhnlichen Aufenthalts, Ihres Arbeitsplatzes
            oder des Orts des mutmaßlichen Verstoßes. Die für uns zuständige
            Aufsichtsbehörde ist:
          </P>
          <P>
            {sa.name}
            <br />
            {sa.subtitle}
            <br />
            {sa.street}
            <br />
            {sa.postalCode} {sa.city}
            <br />
            <Link href={sa.url} target="_blank" rel="noopener noreferrer">
              {sa.url.replace('https://', '')}
            </Link>
          </P>
        </LegalSection>
      </LegalSection>

      {/* 10 */}
      <LegalSection title="10. Keine automatisierte Entscheidungsfindung">
        <P>
          Wir verwenden keine automatisierte Entscheidungsfindung oder Profiling
          im Sinne von Art. 22 DSGVO.
        </P>
      </LegalSection>

      {/* 11 */}
      <LegalSection title="11. Änderung dieser Datenschutzerklärung">
        <P>
          Wir behalten uns vor, diese Datenschutzerklärung anzupassen, damit sie
          stets den aktuellen rechtlichen Anforderungen entspricht oder um
          Änderungen unserer Leistungen umzusetzen. Für Ihren erneuten Besuch
          gilt dann die jeweils aktuelle Fassung unter{' '}
          <Link href="/datenschutz">{SITE_DOMAIN_DISPLAY}/datenschutz</Link>.
        </P>
      </LegalSection>
    </LegalPage>
  )
}

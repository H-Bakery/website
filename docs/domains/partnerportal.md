# Partnerportal „Bäckerei Heusser Partner“

Geschäftskunden (Backschrank-Markt, Vereine, später Gastro und Kantinen) sehen unter `/partner/`
(Pages, TASK-104) ihre Bestellungen und Rechnungen, bestellen neu oder wiederholen eine Bestellung. Der
Inhaber pflegt sie in der Verwaltung unter **Rechnungen › Partnerportal** (`/admin/geschaeftskunden`).

**Code:** Regeln `apps/bakery-api/src/services/partner-portal.core.js` · Dienst
`partner-portal.service.ts` · Routen `src/routes/partner-portal.routes.ts` · App `apps/bakery-partner` ·
Verwaltung `apps/bakery-management/src/app/admin/geschaeftskunden/`. API: [partner-portal.md](../api/partner-portal.md).

## Regeln

- **Geschäftskunde ist eine eigene Tabelle**, nicht `Partners` erweitert: `Partners` trägt die Regeln des
  Backschranks (Liefertage, Abrechnungsmodell, Besuche); ein Verein hat sie nicht. Bei Art `backschrank`
  verweist `partnerId` auf den bestehenden Partner; dessen Daten bleiben unverändert.
- **Eine Anfrage zählt nirgends**, bis „Übernehmen“: erst dann entsteht die Vorbestellung (Backzettel,
  Abholliste). Wie beim WhatsApp-Eingang.
- **Eigene Daten:** jede Abfrage der Partner-Seite filtert auf den Geschäftskunden des Tokens.
- **Zugang:** Einladungslink (7 Tage, einmalig) → Partner setzt sein Passwort selbst. Sperren, neuer Link
  und Deaktivieren des Kunden wirken sofort (Sitzungen enden). Sperren macht auch einen noch nicht
  eingelösten Link unbrauchbar. **„Erneut einladen“ entsperrt:** wer einen gesperrten Zugang neu einlädt,
  setzt ihn auf „eingeladen“; der neue Link (und das neue Passwort) gelten wieder.
- **Anmelde-Bremse:** der gemeinsame Baustein `loginGate` aus TASK-104 (je IP + Login, je Login über alle
  IPs 20 in 30 min, je IP); der Login wird vorher normalisiert; Fehlversuche stehen aggregiert als
  `extern_login_failed` im Protokoll. Neue Bestellungen: höchstens 20 offene Anfragen und 2000 Stück je 24 h
  je Partner; Prüfen und Anlegen laufen in einer Sofort-Transaktion.
- **Zuordnung:** Umhängen einer schon zugeordneten Rechnung/Vorbestellung braucht eine Bestätigung (409
  `already_assigned`, dann `confirm: true`); Lösen nur beim richtigen Kunden. Der Eingang ist wie die Seite
  nur für den Inhaber (offen: Kachel „offene Partner-Anfragen“ auf „Heute“ und Zugriff für `verkauf`).
- **Beträge:** der Partner sieht `dueCents` (zu zahlender Betrag); stornierte Rechnungen liefern das PDF in der Storno-Fassung.
- **Zahlenstatus der Rechnung** kommt aus der Rechnung (`paid`, Fälligkeit); der Inhaber trägt die
  Zahlung wie bisher dort ein. Kein Bankabgleich.
- **Preise für Partner:** die Katalogpreise (Ladenpreise); es gibt keine Partner-Preislisten (offene Frage).
- **Backschrank:** Summen und Wochen aus `partner-stats.core.js` (`computeStats`), keine eigene Formel;
  der Partner sieht keine Mitarbeiternamen oder Notizen der Besuche.
- **Nicht gebaut:** E-Mail-Versand der Einladung, Passwort vergessen (Inhaber lädt neu ein), Partner-
  Preislisten, Wiederkehrende Bestellungen, Bankabgleich, Benachrichtigung bei neuer Anfrage.

## Betrieb

`EXTERN_API=an` (docs/runbook.md §7.1), `PARTNER_APP_URL=https://<seite>/partner` (Basis der Einladungs-
Links in der Verwaltung; ohne sie zeigt die Verwaltung nur das Fragment `#einladung=…`).

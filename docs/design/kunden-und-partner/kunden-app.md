# Kunden-App im statischen Export

Die [Gestaltungsvorlage](spec.md) wird in `apps/bakery-app/src/styles/` umgesetzt.
`kunde.css` enthält Farben, Schriftgrößen, Navigation und gemeinsame Bedienelemente.
`karte.css` gestaltet Stempelkarte, Gutscheine und QR-Ansicht. `bestellen.css`
enthält Sortiment, Warenkorb, Zusammenfassung und Abholungen.

## Orientierung

- **Karte** zeigt den letzten gespeicherten Stand und die Schaltfläche für den
  QR-Code. Stempelziel und Prämie kommen aus der jeweiligen Aktion. Die Zahl
  bleibt auch ohne Animation lesbar. Das Schließen der QR-Ansicht gibt den
  Fokus an die auslösende Schaltfläche zurück.
- **Gutscheine** nennt Bedingungen und Gültigkeit. Eingelöste Gutscheine lassen
  sich nicht mehr zum Scannen öffnen.
- **Bestellen** führt vom Sortiment über den Warenkorb zur Zusammenfassung.
  Änderungen an der Auswahl behalten die Eingaben zur Abholung bei. Erst
  „Bestellung senden“ übermittelt die Bestellung. Die Preisangabe folgt der
  Schätzung aus `kundenkarte.core.js`. Fehlt ein Preis, bleibt die Summe offen.
- **Abholung** öffnet weiterhin `#/bestellungen`. Der nächste bestätigte Termin
  steht oben. Ein Terminwunsch ist als solcher gekennzeichnet.
- **Mehr** enthält die Öffnungszeiten und die Verwaltung der Karte.

## Prüfung auf kleinen Bildschirmen

Bei 320 Pixeln Breite und doppelter Schriftgröße prüfen, ob alle Felder und
Schaltflächen erreichbar bleiben. Die Navigation darf bei wenig Platz in den
Seitenfluss wechseln. Bei aktivierter Einstellung „Bewegung reduzieren“ müssen
Seitenwechsel, Stempel und Bestätigungen ohne Animation funktionieren.

## Offline-Prüfung

Den Export mit `EXTERN_BASE_PATH=/app npx nx build bakery-app` erstellen und
`apps/bakery-app/out/` lokal unter `/app/` ausliefern. Der Entwicklungsserver
registriert keinen Service Worker.

1. In einem frischen Browserprofil mit synthetischen API-Antworten eine Karte
   anlegen. Die Installation des Workers abwarten.
2. Die Verbindung trennen und die Seite neu laden. Offline-Hinweis, gespeicherten
   Stand, QR-Code und Prüfcode kontrollieren.
3. Nach einem neuen Export die Verbindung wiederherstellen, den aktualisierten
   Worker aktivieren lassen und den Offline-Start wiederholen.

Der gemeinsame PWA-Generator bleibt die Grundlage. `scripts/pwa-marke.mjs` setzt
Symbol und Farben. Nach dem Next-Build ergänzt `scripts/pwa-export.mjs` die
Dateiliste des exportierten Workers um die Skripte und Styles der Startseite
sowie die lokalen Grafiken. Damit sind diese Dateien schon bei der Installation
im Cache. API-Antworten gehören nicht in diesen Cache.

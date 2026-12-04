---
id: TASK-081
title: Produktinfo für den Verkauf - Ansicht und Infoblatt zum Drucken
slug: produktinfo-fuer-den-verkauf
status: backlog
priority: 2
owner: ''
projects: []
customers: []
tags:
  - verwaltung
  - produkte
  - verkauf
sprint: ''
depends_on: []
due_date: ''
created: 2026-12-04
updated: 2026-12-04
---

# Produktinfo für den Verkauf - Ansicht und Infoblatt zum Drucken

## Kontext

Aus dem Mitarbeitergespräch vom 03.12.2026: Der Verkauf weiß oft nicht, was die Bäcker gemacht
haben. Er braucht je Produkt: was es ist, Zutaten, Allergene, ob vegan - am Handy/Tablet und als
Infoblatt in einem Ordner im Laden. Allergenangaben bei loser Ware sind Pflicht (LMIV Art. 44,
VorlLMIEV); bei mündlicher Auskunft muss eine schriftliche Dokumentation im Laden vorliegen.

Heute sieht `verkauf` nur die Produktliste mit Preis (`/admin/products`, exakt) und die Preisliste
(mit Allergenen wählbar). Beschreibung und Allergene stehen in hq (`products/*.md`: Body,
`allergens`, `allergen_recipe`), aber nicht in einer Ansicht für den Verkauf. Rezepte darf
`verkauf` nicht lesen (`docs/domains/rezepte.md`).

## Umfang

- **Ansicht** `/admin/products/info` (Name offen, Vorschlag „Produktinfo“) für `verkauf` und
  `inhaber` (in `ROLE_ACCESS`, Pilot freigeben): Suche nach Name, Kategorien als Chips, je Produkt
  eine Karte mit Name, Preis, Kurztext und Beschreibung (`rawDescription`/Body), Allergenen (Texte
  aus `@bakery/shared/utils`; ohne Eintrag „bitte nachfragen“ mit `NO_DECLARATION_NOTE`, nie
  „keine“), „vegan“ (nach TASK-080; ohne Angabe nichts), „nicht verfügbar“ gekennzeichnet.
  Freigegebener Stand (`hq-catalogue.ts`). Am Handy gut lesbar, Touch-Flächen ≥ 44 px.
- **Zutaten** (Vorgabe, Inhaber bestätigen): wenn `allergen_recipe` auf ein Rezept zeigt, die
  **Zutatennamen ohne Mengen** in Rezeptreihenfolge, über den einen Parser
  (`recipe-file.core.js`), mit dem Hinweis „aus dem Rezept, Stand …“. Dafür ein eigener
  Lese-Endpunkt (z. B. `GET /api/products/:id/info`) für `verkauf`; Mengen, Schritte und Notizen
  verlassen ihn nie. Ohne Rezept: „Zutaten: bitte in der Backstube nachfragen“.
- **Infoblatt drucken:** Druckansicht A4 hoch, je Produkt ein Block (Name, Beschreibung, Zutaten,
  Allergene, vegan, „Stand“), Auswahl ganzes Sortiment oder Kategorien; ein Block wird nie über
  zwei Seiten getrennt; immer hell; „Drucken / als PDF speichern“ wie bei der Preisliste.
- `docs/domains/produkte.md` nachziehen.

**Nicht-Ziel:** Allergene ableiten oder ergänzen (fehlende Angaben pflegt der Inhaber in hq),
Nährwerte, belegte Brötchen (deren Festlegung ist Inhalt in hq, kein App-Teil).

## Abnahme

- [ ] Integrationstest: `verkauf` liest die Info eines Produkts mit Rezept → Zutatennamen ohne
      Mengen; Antwort enthält keine Menge, keinen Schritt; Produkt ohne Rezept → Zutaten `null`.
- [ ] Integrationstest: `fahrer`/`backstube` nach Rolle wie festgelegt (Vorgabe: nur
      `verkauf`, `inhaber`; sonst 403).
- [ ] Komponenten-Test: Produkt ohne Allergene zeigt „bitte nachfragen“, nie „keine“; Suche filtert.
- [ ] Druck-Test (`page.pdf()` wie bei der Preisliste): kein Block über zwei Seiten.
- [ ] `npx nx test bakery-api`, `npx nx test bakery-management`, Lint, Typprüfung grün; nur
      erfundene Produkte und Rezepte (`tools/e2e/hq-recipes/`).

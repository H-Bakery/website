---
id: TASK-080
title: Produkte - Angabe „vegan“ (nur bestätigt, nie geraten)
slug: produktfeld-vegan
status: done
priority: 3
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
updated: 2026-12-09
---

# Produkte - Angabe „vegan“ (nur bestätigt, nie geraten)

## Kontext

Aus dem Mitarbeitergespräch vom 03.12.2026: Der Verkauf soll wissen, welche Produkte vegan sind,
und am Produkt soll ein kleines Schild „vegan“ stehen (Druck: TASK-082, Info: TASK-081). In hq gibt
es dafür kein Feld - weder in `products/*.md` noch als Tag.

„vegan“ ist eine freiwillige Angabe, muss aber stimmen (Irreführungsverbot; Maßstab sind die
Leitsätze der Deutschen Lebensmittelbuch-Kommission für vegane und vegetarische Lebensmittel).
Aus Rezept und Allergenen lässt es sich **nicht** sicher ableiten (Trennmittel, Streiche,
Glasur, Füllung, Zusatzstoffe). Darum: nur, was der Inhaber ausdrücklich bestätigt.

Domänen-Doku: [`docs/domains/produkte.md`](../../../docs/domains/produkte.md).

## Umfang

- hq-Frontmatter: optionales `vegan: true`. Fehlt der Schlüssel, ist die Angabe **offen** - nie
  „nicht vegan“. `vegan: false` ist erlaubt („geprüft, nicht vegan“) und wird so angezeigt.
  Im Request entfernt `null` die Angabe. Andere Werte → 400 `validation` mit deutscher `message`.
- Serialisierung (`product-file.core.js`, `FRONTMATTER_ORDER`): `vegan` nach `allergen_recipe`.
  **Null-Diff:** ein Speichern ohne Änderung an einer Datei ohne `vegan` schreibt den Schlüssel
  nicht (Test).
- API: `hq-products.core.js` (`managedFields`) und `/api/products`, `/api/hq-products[/:id]`
  liefern `vegan: true | false | null`; `PUT`/`POST` nehmen es an (nur `inhaber`, wie bisher).
- Bearbeiten-Formular (`ProductForm.tsx`): Auswahl „vegan: offen / ja, geprüft / nein“ mit dem
  Hinweis „Nur ankreuzen, wenn alle Zutaten einschließlich Trennmittel, Streiche und Füllung
  geprüft sind.“
- Produktliste: kleiner Chip „vegan“ bei `true`.
- hq-Prüfung: `vegan` muss in `OPTIONAL_KEYS` von hq `scripts/validate/validate-products.js`
  (sonst Warnung „unbekannter Schlüssel“) - das ist ein eigener kleiner PR in hq; im PR-Text
  darauf hinweisen, nicht selbst in `../hq` schreiben.
- `docs/domains/produkte.md` (und `docs/api/hq-products.md`) nachziehen.

**Nicht-Ziel:** automatische Ableitung aus Rezepten, „vegetarisch“, Schilder (TASK-082).

## Abnahme

- [x] Unit-Tests Serialisierung: Datei ohne `vegan` → No-op-Save ohne Diff; `vegan: true` bleibt
      byte-gleich; Setzen und Entfernen ändern genau eine Zeile.
- [x] Integrationstest: `PUT` mit `vegan: "ja"` → 400 mit `message`; mit `true` → gespeichert,
      `GET /api/hq-products/:id` liefert `true`; Datei ohne Schlüssel liefert `null`.
- [x] Vertragstest `hqProducts.contract.test.ts` weiter grün (Mock-Antworten ohne `vegan`
      unverändert).
- [x] Komponenten-Test Formular: „offen“ als Vorgabe, Hinweistext sichtbar.
- [x] Gezielte Jest-Suiten für API und Verwaltung, Lint und Typprüfung grün. Die Tests verwenden
      erfundene Produkte.

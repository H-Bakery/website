---
id: TASK-107
title: Migrationen - down() unter SQLite ohne Datenverlust
slug: migrationen-down-sqlite
status: todo
priority: 3
owner: ''
projects: []
customers: []
tags:
  - api
  - datenbank
  - betrieb
sprint: ''
depends_on: []
due_date: ''
created: 2026-12-16
updated: 2026-12-16
---

# Migrationen: down() unter SQLite ohne Datenverlust

## Kontext

Die Sicherheitsprüfung von PR #272 (Partnerportal) hat gezeigt: Unter SQLite baut Sequelize
`queryInterface.removeColumn` als „Tabelle neu anlegen und Daten kopieren“ nach. Wenn dabei
Fremdschlüssel mit `ON DELETE CASCADE` auf die Tabelle zeigen (und `PRAGMA foreign_keys` an ist),
löscht das Neuanlegen die abhängigen Zeilen, z. B. `preorder_items` beim Rückbau einer Spalte von
`preorders`. Auch Indizes und Constraints der Tabelle können verloren gehen.

`deploy.sh` führt beim Rückweg kein `down()` aus (Rollback = vorheriges Release + DB-Sicherung), das
Risiko ist also **latent**: Es trifft nur, wer `db:migrate:undo` von Hand ausführt, oder künftige
Werkzeuge, die das tun.

Betroffen (origin/main, 2026-12-16; `git grep -l removeColumn -- '*migrations*'`):

- 20261106000000-auth-sessions-stations.js
- 20261112000000-backzettel-z3.js
- 20261113000000-preorders-b7.js
- 20261114000000-preorders-paid-amount.js
- 20261116000000-preorders-request-id.js
- 20270106000000-rest-count-line-rows.js
- 20270201000000-backzettel-dough-day.js
- 20270210000000-backzettel-baked.js
- 20270310000000-backzettel-none-today.js
- 20270325000000-invoices-pdf-paid.js
- 20270401000000-dienstplan-hourly-wage.js
- 20270910000000-whatsapp-antworten.js
- 20270920000000-whatsapp-ki.js
- (archive/ ausgenommen, wird nicht ausgeführt)

## Vorschlag

1. Eine gemeinsame Hilfe `safeRemoveColumn(qi, table, column)` für SQLite:
   `PRAGMA foreign_keys=OFF` → Neuaufbau in einer Transaktion → Indizes wiederherstellen →
   `PRAGMA foreign_key_check` → `PRAGMA foreign_keys=ON`. Unter SQLite ≥ 3.35 alternativ
   `ALTER TABLE … DROP COLUMN` direkt (die Pi-Version 3.52 kann das), wenn die Spalte weder
   indiziert noch Teil eines Constraints ist.
2. Alle `down()` oben darauf umstellen.
3. Test je betroffener Tabelle mit abhängigen Zeilen: `up` → Daten anlegen → `down` → abhängige
   Zeilen und Indizes sind noch da (Migrations-Suite, synthetische Daten).
4. In `docs/development.md` (Abschnitt Migrationen) die Regel festhalten: kein nacktes
   `removeColumn` in neuen Migrationen.

## Fertig, wenn

- Kein `down()` in `apps/bakery-api/migrations/*.js` ruft mehr `removeColumn` direkt auf.
- Die Migrations-Suite prüft für preorders, invoices und backzettel, dass `down()` keine
  abhängigen Zeilen löscht.
- Doku-Regel steht.

---
id: TASK-096
title: Assistent in der Verwaltung - Chat über die lokale KI, der Antworten gibt und auf Seiten zeigt
slug: assistent-in-der-verwaltung
status: done
priority: 3
owner: ''
projects: []
customers: []
tags:
  - verwaltung
  - ki
  - assistent
sprint: ''
depends_on: []
due_date: ''
created: 2026-12-15
updated: 2026-12-15
---

# Assistent in der Verwaltung - Chat über die lokale KI, der Antworten gibt und auf Seiten zeigt

## Kontext

Inhaber, 2026-12-15: In der Verwaltung soll es einen kleinen Chat geben, in dem man „quasi alles
fragen kann“. Er läuft über die lokale KI (Qwen4-35B-A3B auf einem eigenen Rechner des Inhabers im
Tailnet, OpenAI-kompatibel; derselbe Client wie TASK-095). Er soll **interaktiv** sein: Passt eine
Seite der Verwaltung zur Frage, **schlägt** er sie vor („Hier können Sie auch nachsehen“) - erst auf
Knopfdruck springt die App dorthin und hebt die passende Stelle hervor. Er springt nie von selbst.
Er kann zusammenfassen (Tag, Woche, Vorbestellungen, Eingang, Dienstplan …).

Abgrenzung zu [TASK-046](TASK-046-agentische-baeckerei-beratung.md): dort ein Agenten-Team, das
analysiert und berät; hier ein Werkzeug in der App für schnelle Fragen und Navigation.

## Entscheidungen des Inhabers (2026-12-15)

- **Zuerst nur für die Rolle `inhaber`.** Später ggf. weitere Rollen, dann strikt nach Rolle.
- Hausregel bleibt: **nie eine Zahl erfinden** - Zahlen kommen aus der App-API, das Modell formuliert.

## Erster Schritt: Recherche (diese Aufgabe)

Ergebnis: `docs/research/assistent-verwaltung.md` mit Empfehlung und Plan, dann diese Aufgabe
in umsetzbare Schritte aufteilen. Zu klären, jeweils mit Belegen (Code-Stellen, Messungen):

1. **Architektur:** Modell ruft Werkzeuge auf (tool calling), die die **bestehende API mit der
   Sitzung des Nutzers** lesen - nur lesend, keine Schreibaktionen in v1. Welche Endpunkte decken die
   häufigsten Fragen ab? Wo läuft die Schleife (API-Server vs. Next.js-Route)? Streaming der Antwort?
2. **Kann das lokale Modell das?** Tool calling, JSON-Schema-Antworten, deutsche Antworten, Dauer -
   mit einem kleinen Probelauf gegen das echte Modell (synthetische Werkzeuge/Daten, eine Anfrage
   zur Zeit).
3. **Navigation + Hervorheben:** Wie beschreibt das Modell Ziele sicher (feste Liste von Seiten/
   Ankern statt freier URLs)? Wie markiert die Verwaltung Stellen (`data-assist-anker`?), wie wird
   nach dem Sprung hervorgehoben (Scroll + kurze Markierung), wie bleiben Filter/Datum erhalten?
4. **Zusammenfassen:** welche Zusammenfassungen sind mit vorhandenen Endpunkten machbar, welche
   brauchen einen neuen, deterministisch rechnenden Endpunkt (Hausregel)?
5. **Datenschutz und Betrieb:** Was verlässt die Box (Umsätze, Personaldaten) und landet auf dem
   Modell-Rechner? Verhalten, wenn der Rechner aus ist. Protokollierung ohne Inhalte.
6. **UI-Entwurf:** Platz in der Verwaltung (Seitenleiste/Schublade), mobil, Tastatur, Verlauf.

## Nicht-Ziele (v1)

- Schreibende Aktionen (Bestellung anlegen, Backzettel ändern) - höchstens als Vorschlag mit Sprung.
- Cloud-Modelle; Zugriff für Kunden.

## Ergebnis der Recherche (2026-12-15)

Vollständig: [docs/research/assistent-verwaltung.md](../../../docs/research/assistent-verwaltung.md).
Status: Recherche fertig, Umsetzung wartet auf die Antworten des Inhabers (§9 der Recherche).

- **Machbar** mit dem lokalen Modell: Werkzeugwahl 22/22 richtig, parallele Werkzeugaufrufe und
  Streaming (auch mit Werkzeugaufrufen) funktionieren, JSON-Schema immer gültig, Deutsch gut.
- **Schwächen:** Wartezeit 8-20 s je Antwort (gemessen bei fremd ausgelastetem Rechner);
  ohne Nachdenken 2 von 11 Datumsargumente mit falschem Jahr; das Modell kennt die Fachwörter des
  Betriebs nicht (Glossar im Prompt) und rechnet von selbst nach (Differenz/Prozent).
- **Architektur:** Schleife in der API (`/api/assistent/chat`, SSE), Werkzeuge = feste Tabelle auf
  vorhandene GET-Endpunkte mit dem Token des Nutzers; Zeiträume und Vergleiche rechnet neue,
  deterministische Endpunkte; Navigation über feste Ziele-Registry + `data-assist-anker` +
  `?assist=` in der URL; Vorschläge in v1 deterministisch aus den benutzten Werkzeugen.
- **Betrieb:** höchstens ein gleichzeitiger Lauf (geteilter GPU-Rechner), Verlauf nur im Browser,
  Protokoll ohne Inhalte, Rechner aus = Hinweis + Seitensuche ohne Modell.

## Umsetzungsschritte

1. LLM-Client (`src/services/llm/`) mit Tools, Streaming, Abbruch - abgestimmt mit TASK-095; Mock-LLM.
2. Ziele-Registry (`assistent-ziele.core.js`) + `data-assist-anker` + `AssistHighlight` + Drift-Tests.
3. API `/api/assistent` (`status`, `chat` per SSE, Werkzeugtabelle v1, Limits, Log/Zähler ohne Inhalt).
4. Deterministische Endpunkte: Zeitraum-Aliasse, `tagesuebersicht`, `vergleich`.
5. Verwaltung: Schublade rechts (nur `inhaber`), SSE-Leser, Sprungknöpfe, Quellen, mobil; Playwright mit Mock-LLM.
6. Probelauf-Skript gegen das echte Modell (`tools/`, nicht in CI).
7. Betrieb: Runbook, `docs/api/assistent.md`, Hilfe, Caddy `flush_interval`, Tailnet-Regel.

Offene Fragen an den Inhaber: Wartezeit akzeptabel? Protokolliert der Modell-Server Prompts?
Dienstplan-Namen an das Modell ja/nein? Schublade oder eigene Seite? Sie-Form? Client zuerst mit
TASK-095 oder hier?

## Ergebnis (Umsetzung, 2026-12-15)

Gebaut nach den Umsetzungsschritten oben; Vertrag und Grenzen in [docs/api/assistent.md](../../../docs/api/assistent.md),
Einrichtung im [Runbook](../../../docs/runbook.md) („Assistent in der Verwaltung“).

- **LLM-Client** (`services/llm`): Werkzeuge, Streaming, Abbruch, `health()`; die Tests der KI-Vorschläge (TASK-095) laufen unverändert.
- **Zieltabelle** `assistent-ziele.core.js` (20 Ziele, Anker `data-assist-anker`, `?assist=<anker>` + `AssistHighlight`), Drift-Test in der Verwaltung.
- **API** `/api/assistent`: `status`, `chat` (SSE), `sprung`, `zeitraum`, `tagesuebersicht`, `vergleich`; nur `inhaber` mit persönlicher Sitzung;
  ein Lauf zugleich, 20 Fragen/Stunde, 5 Runden, 90 s; 14 Werkzeuge über eine Pfad-Allowlist, Schlüssel-Sperrliste, kein Inhalt im Journal.
- **Verwaltung:** Schublade über den Knopf „Assistent“ (Strg/Cmd+K), Statuszeile, Quellen, Sprungknöpfe nur auf Klick, Seitensuche ohne Modell
  wenn das Modell nicht antwortet, Verlauf nur im `sessionStorage` (beim Abmelden gelöscht).
- **Entscheidungen:** Anrede „du“ (wie Dienstplan/Lohn); Lohn, Steuern, Bank, IBAN, Passwörter, Telefon, Adressen, Notizen gehen nie an das Modell;
  Dienstplan-Namen und -zeiten schon. Caddy: eigener Block mit `flush_interval -1` für `/api/assistent/*`.
- **Prüfung am echten Modell** (`tools/assistent-probe`, erfundene Daten): 13/13 Fragen mit dem richtigen Werkzeug, die Lohnfrage ohne Werkzeug
  und ohne Zahl, Dauer je Frage unter 1,2 s (Rechner gerade ruhig, Prompts klein).
- Offen: in `HilfeClient` (Spickzettel je Rolle) steht der Assistent nicht - der Hinweis „Antworten kommen von einer lokalen KI …“
  steht in der Schublade selbst.

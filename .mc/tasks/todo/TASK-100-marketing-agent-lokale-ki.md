---
id: TASK-100
title: Marketing-Agent auf der lokalen KI - eigener OpenClaw-Agent, schreibt Entwürfe nach Zeitplan
slug: marketing-agent-lokale-ki
status: todo
priority: 2
owner: ''
projects: []
customers: []
tags:
  - marketing
  - ki
  - openclaw
sprint: ''
depends_on:
  - TASK-101
due_date: ''
created: 2026-12-15
updated: 2026-12-15
---

# Marketing-Agent auf der lokalen KI

## Kontext

Inhaber, 2026-12-15: OpenClaw soll einen eigenen Agenten auf der lokalen KI (Qwen4-35B-A3B auf dem
Rechner des Inhabers, OpenAI-kompatibel, wie TASK-095/096) bekommen, der das Marketing macht. Anna
und Robin bleiben auf OpenAI.

Warum ein eigener Agent: Er sieht **keine** Kunden-, Personal- oder Geldzahlen, nur Sortiment,
Backzettel des Tages, Aktionen und Uploads. Das passt zu einem kleineren lokalen Modell und hält
das Risiko klein.

## Umfang (Pi-Seite, `agent/fleet/`, kein Code im website-Repo außer Doku)

- OpenClaw: Anbieter „lokale KI“ (OpenAI-kompatibel, eigener Schlüssel-Pfad), Agent `marketing`
  mit Persona (Name z. B. „Mia 📣“, änderbar), Workspace, Skill `bakery-marketing`.
- Skill: Ton der Bäckerei (deutsch, herzlich, kurz, Emojis sparsam), feste Regeln (keine erfundenen
  Preise/Produkte - nur aus dem Tageskontext; keine Kundendaten; keine Heilsversprechen), Längen je
  Kanal, Hashtag-Liste.
- Werkzeug-Skript, das nur die Agent-Schnittstelle aus TASK-101 nutzt (Tageskontext lesen, Entwurf
  anlegen, Video rendern lassen mit TASK-103).
- Cron-Jobs (Vorschlag, Zeiten in der Verwaltung änderbar): 05:45 Morgengruß-Entwurf (mit dem
  neuesten Backstuben-Upload, sonst Foto aus der Bibliothek), 06:45 Verkaufsstart, bei
  „Ausverkauf melden“ sofort; Ruhetage überspringen.
- Wenn die lokale KI nicht antwortet: kein Entwurf, eine Telegram-Zeile an den Inhaber.

## Hinweise

- Der Rechner mit der KI hat eine Abmachung über einen festen Platz für „OpenClaw auf dem Pi“. Lange
  Prompts (> 8192 Token) landen dort im Gesprächs-Cache auf der SSD; Marketing-Kontext enthält keine
  personenbezogenen Daten, das ist vertretbar. Prompt trotzdem schlank halten.

## Fertig, wenn

- Agent antwortet über die lokale KI, legt auf Probe einen Entwurf in der Verwaltung an, Cron-Jobs
  registriert (zuerst deaktiviert), CLAUDE.md im agent-Ordner aktualisiert.

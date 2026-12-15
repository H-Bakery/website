# llm-probe (TASK-095)

Manuelles Prüfskript für die KI-Vorschläge im WhatsApp-Eingang - **nicht in CI**, kein Test.

```bash
node tools/llm-probe/probe.js --base-url http://<modell>:8080/v1 --model <name> --key-file /pfad/zum/schluessel
```

- Schickt zehn **erfundene** Nachrichten (erfundener Katalog, keine Kundendaten, kein echter Katalog) durch
  dieselben Regeln wie die API (`order-freitext.core.js`) und gibt je Nachricht und gesamt Trefferquoten
  (Bestellung erkannt, Positionen + Menge, Abholtag, wörtliche Uhrzeit) und die Dauer (p50/p90/max) aus.
- Der Schlüssel kommt aus einer Datei (Pfad als Argument), wird nie ausgegeben; Anfragen laufen nacheinander.
- Optionen: `--effort none|low|…|omit` (Standard `none`), `--now <ISO-Zeit>` (Standard: Mittwoch 2026-12-16).
- Die Zahlen sind eine Obergrenze: erfundene Nachrichten sind leichter als echte. Die echte Messung liefern die
  Zähler im WhatsApp-Eingang (Inhaber).

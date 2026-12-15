# assistent-probe (TASK-096)

Manuelles Prüfskript für den Assistenten in der Verwaltung - **nicht in CI**, kein Test.

```bash
node tools/assistent-probe/probe.js --base-url http://llm-host:8080/v1 --model <name> --key-file /pfad/zum/schluessel
```

- Lässt dieselbe Werkzeugschleife und Werkzeugtabelle laufen wie die API (die TypeScript-Quellen werden mit
  esbuild gebündelt), aber gegen **erfundene** Daten statt der Verwaltung. 13 Fragen nacheinander (eine Anfrage
  zur Zeit, insgesamt etwa 25 Modellaufrufe).
- Ausgabe je Frage: gewähltes Werkzeug (richtig/falsch), Argumente, Dauer, Anfang der Antwort. Am Ende
  Trefferquote der Werkzeugwahl, Dauer p50/p90/max, Fehler. Die Frage nach einem Stundenlohn muss **ohne**
  Werkzeug und ohne Zahl enden (Lohn geht nie an das Modell).
- Der Schlüssel kommt aus einer Datei (Pfad als Argument), nie von der Kommandozeile, und wird nie ausgegeben.
- Optionen: `--effort none|low|…|omit` (Standard `none`), `--today JJJJ-MM-TT` (Standard 2026-12-16, ein Mittwoch).
- Der Modell-Rechner wird geteilt: nicht in Schleifen starten.

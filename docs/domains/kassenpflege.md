# Kassenpflege

Eine Liste für den Inhaber unter `/admin/kassenpflege`: was in der Kasse zu ändern oder anzulegen
ist, weil Preise oder Sortiment in hq anders sind als an der Kasse. **Nur lesen** - die App
schreibt nichts in die Kasse und nichts nach hq. Sie ist die Wochenaufgabe „Kasse pflegen“. Der
Montagsplan (TASK-097) bekommt die offenen Aufgaben als `data.kassenpflege` in `GET /api/wochenplan/:kw`
(Inhaber und Bot-Konto, siehe `docs/api/wochenplan.md`); `GET /api/kassenpflege` ist die Verwaltungsansicht.

## Woher die Liste kommt

Die Rechnung steht **einmal**, in hq: `data/reports/scripts/kassenpflege.py --json`
(Tests dort: `tests/test_kassenpflege.py`). Es vergleicht den aktuellen Kassenpreis je Taste (PLU,
Abschlüsse der letzten 14 Tage in `converted/`) mit dem Preis der Produkte in `products/*.md`. Die
Zuordnung Taste ↔ Produkt steht in `config/plu-produkte.yaml` (Felder `produkte`, `unsicher`,
`sammeltaste`, `stueck`, Abschnitt `ohne_plu`). Die API ruft das Skript im hq-Lese-Klon
(`HQ_DIR`) mit `python3` auf (30 s Zeitlimit, 60 s Zwischenspeicher, gleichzeitige Anfragen teilen sich einen Lauf; das Skript bekommt nur `PATH`, `LANG` und `HOME`, nicht die Umgebung der API) und prüft die Ausgabe
(`kassenpflege.core.js`); ohne `HQ_DIR` antwortet sie `no-config`, bei fehlendem oder
fehlgeschlagenem Skript `no-data` - nie mit erfundenen Punkten.

Arten (`art`): `hq_geaendert` (Preis in hq diese Woche per `git log` geändert, die Kasse hat noch
den alten), `preis` (Kasse ≠ hq), `hq_fehlt` (verkaufbar, keine Taste), `kasse_ohne_hq` (Taste
ohne Produkt in hq - Getränke, Zeitungen, Pfand; nur zur Kenntnis; Tasten mit `kein_produkt: true` in
`plu-produkte.yaml` fehlen hier, das setzt der Inhaber), `unklar` (Zuordnung als
`unsicher` markiert und Preis weicht ab, oder Taste fehlt in der Tabelle).

**Aufgaben und „zur Kenntnis“:** `hq_geaendert`, `preis` und `hq_fehlt` sind Aufgaben (`offen`, zählen
in `anzahlOffen`, abhakbar). `kasse_ohne_hq` und `unklar` stehen getrennt in `zurKenntnis` - ohne
Haken, ohne Zählung. Die Schlüssel (`key`) sind Slugs (`art:[a-z0-9._-]`), die API lehnt andere ab.

## Abhaken

Jeder Punkt hat einen stabilen `key` und einen `wert` (Kassen- und hq-Wert). Abhaken
(`PUT /api/kassenpflege/erledigt/:key`) speichert den aktuellen `wert`, die Person und die Zeit in
`kassenpflege_erledigt` und schreibt eine Audit-Zeile. Ein abgehakter Punkt verschwindet aus der
offenen Liste (er steht unter „Erledigt“) und **kommt wieder, sobald sich `wert` ändert**, z. B. weil
der Preis in hq erneut angepasst wird. `DELETE` nimmt den Haken zurück.

## Rechte

Lesen: `inhaber`. Abhaken und Zurücknehmen: `inhaber` mit persönlicher Sitzung
(`requirePersonalSession`, wegen „wer, wann“); die Seite ist an der Station gesperrt
(`PERSONAL_ONLY_ROUTES`).

**Code:** `apps/bakery-api/src/services/kassenpflege.{core.js,service.ts}`,
`src/routes/kassenpflege.routes.ts` (`/api/kassenpflege`), Migration `20270925000000-kassenpflege.js` ·
Management-App `src/lib/kassenpflegeApi.ts`, `src/app/admin/kassenpflege/KassenpflegeClient.tsx`.

## Antwort von `GET /api/kassenpflege`

```json
{
  "success": true,
  "data": {
    "status": "ok",
    "stand": "2099-01-05",
    "kassendaten": { "von": "2098-12-23", "bis": "2099-01-05" },
    "anzahlOffen": 1,
    "offen": [
      {
        "art": "preis",
        "key": "preis:201",
        "titel": "…",
        "wert": "kasse=1;hq=2"
      }
    ],
    "erledigt": [
      {
        "key": "…",
        "erledigtAm": "2099-01-05T08:00:00.000Z",
        "erledigtVon": "Anzeigename"
      }
    ]
  }
}
```

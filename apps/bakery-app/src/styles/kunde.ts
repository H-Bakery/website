/**
 * Aussehen der Kunden-App (TASK-105) nach `docs/design/kunden-und-partner`
 * (Charakter „Kunde“): Schriften der Webseite (Georgia für Überschriften,
 * Helvetica Neue für alles andere), Mehl-Grund, Espresso-Kopf, Stempelkarte
 * aus Tütenpapier mit Zackenrand, Himbeere **nur** für Rabatte.
 */
export const kundeStyles = `
:root {
  --hb-ofen: #2a1812; --hb-ofen-2: #3a241c; --hb-kruste: #5a2e2a; --hb-rinde: #87461d;
  --hb-text: #3b2b28; --hb-text-2: #6b5a4e; --hb-aprikose: #ffce83;
  --hb-tuete: #e9d3ae; --hb-tuete-tief: #d4b88a; --hb-tuete-hell: #f4e6cc;
  --hb-mehl: #fdf9f1; --hb-papier: #ffffff; --hb-linie: #e4dbcf; --hb-linie-stark: #cbbda9;
  --hb-himbeere: #d038ba; --hb-himbeere-tief: #a02e94; --hb-himbeere-hell: #fbe6f6;
  --hb-blatt: #375336; --hb-ok: #2f6b3a; --hb-ok-grund: #e8f3e6;
  --hb-hinweis: #8a5a00; --hb-hinweis-grund: #fff4dc; --hb-fehler: #b3261e; --hb-fehler-grund: #fdecea;
  --t-display: Georgia, 'Times New Roman', serif;
  --t-ui: 'Helvetica Neue', Arial, sans-serif;
  --fs-xs: 13px; --fs-s: 15px; --fs-m: 17px; --fs-l: 20px; --fs-xl: 24px; --fs-2xl: 30px;
  --r-s: 10px; --r-m: 16px; --r-l: 24px;
  --ziel: 48px; --ziel-gross: 56px;
  --sh-papier: 0 1px 0 rgba(42,24,18,.06), 0 14px 28px -16px rgba(42,24,18,.55);
  --ease-teig: cubic-bezier(.34,1.4,.5,1);
}
* { box-sizing: border-box; }
html, body { margin: 0; background: var(--hb-mehl); }
body { font: 400 var(--fs-m)/1.5 var(--t-ui); color: var(--hb-text); -webkit-text-size-adjust: 100%; }
h1, h2, h3, .display { font-family: var(--t-display); font-weight: 400; color: var(--hb-kruste); margin: 0; line-height: 1.15; }
p { margin: 0; }
button, input, select, textarea { font: inherit; color: inherit; }
:focus-visible { outline: none; box-shadow: 0 0 0 3px var(--hb-mehl), 0 0 0 6px var(--hb-himbeere-tief); border-radius: 8px; }
.sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }

.hb-app { min-height: 100vh; display: flex; flex-direction: column; max-width: 560px; margin: 0 auto; background: var(--hb-mehl); }
.kopf { background: var(--hb-ofen); color: var(--hb-mehl); padding: 18px 20px 112px; }
.kopf.flach { padding-bottom: 22px; }
.kopf .marke { font: 700 var(--fs-xs)/1 var(--t-ui); letter-spacing: .14em; text-transform: uppercase; color: var(--hb-aprikose); }
.kopf h1 { color: var(--hb-mehl); font-size: var(--fs-2xl); margin-top: 14px; }
.kopf p { color: #e7cfae; margin-top: 6px; }
.offline { margin: 12px 16px 0; padding: 10px 14px; border-radius: var(--r-s); background: var(--hb-hinweis-grund); color: var(--hb-hinweis); font-size: var(--fs-s); }
.inhalt { flex: 1; padding: 0 16px 120px; display: flex; flex-direction: column; gap: 18px; }
.inhalt.oben { padding-top: 18px; }

/* Stempelkarte: Tütenpapier mit Zackenrand */
.stempelkarte-huelle { margin-top: -96px; filter: drop-shadow(0 16px 20px rgba(42,24,18,.28)); }
.stempelkarte {
  position: relative; background: var(--hb-tuete);
  background-image: radial-gradient(rgba(90,46,42,.07) .8px, transparent 1px), radial-gradient(rgba(255,255,255,.25) .8px, transparent 1px);
  background-size: 7px 7px, 11px 11px; background-position: 0 0, 3px 5px;
  border-radius: var(--r-l) var(--r-l) 0 0; padding: 20px 20px 30px; color: var(--hb-kruste);
  -webkit-mask: radial-gradient(9px at 50% 100%, transparent 98%, #000) 50% 100% / 18px 100% repeat-x;
          mask: radial-gradient(9px at 50% 100%, transparent 98%, #000) 50% 100% / 18px 100% repeat-x;
}
.karte-kopf { display: flex; align-items: baseline; justify-content: space-between; gap: 12px; }
.karte-kopf h2 { font-size: var(--fs-xl); }
.zaehler { font: 700 var(--fs-s)/1 var(--t-ui); background: rgba(255,248,238,.6); padding: 6px 10px; border-radius: 99px; white-space: nowrap; }
.felder { display: grid; grid-template-columns: repeat(5, 1fr); gap: 10px 8px; margin: 18px 0 14px; padding: 0; list-style: none; }
.feld { aspect-ratio: 1; display: grid; place-items: center; border-radius: 50%; position: relative; font: 600 14px/1 var(--t-ui); }
.feld.leer { border: 1.5px dashed rgba(90,46,42,.38); color: #6e4a40; }
.feld.voll { color: #6b2a22; }
.feld.voll svg { width: 100%; height: 100%; transform: rotate(var(--dreh, 0deg)); opacity: .92; mix-blend-mode: multiply; }
.feld.praemie { border: 2px solid var(--hb-kruste); color: var(--hb-kruste); font-size: 11px; text-align: center; padding: 2px; }
.feld.praemie.bereit { background: var(--hb-kruste); color: var(--hb-mehl); }
.karte-fuss { display: flex; align-items: center; justify-content: space-between; gap: 12px; }
.karte-fuss p { font-size: var(--fs-s); line-height: 1.35; }
.tagesbrot { font-size: var(--fs-s); color: var(--hb-text-2); padding: 0 4px; }

.knopf { display: inline-flex; align-items: center; justify-content: center; gap: 8px; min-height: var(--ziel); padding: 0 20px; border-radius: 99px; border: 0; cursor: pointer; text-decoration: none; font: 700 var(--fs-m)/1 var(--t-ui); background: var(--hb-kruste); color: var(--hb-mehl); }
.knopf.gross { min-height: var(--ziel-gross); width: 100%; font-size: var(--fs-l); }
.knopf.hell { background: var(--hb-papier); color: var(--hb-kruste); border: 1.5px solid var(--hb-linie-stark); }
.knopf.klein { min-height: 40px; padding: 0 14px; font-size: var(--fs-s); }
.knopf.himbeere { background: var(--hb-himbeere-tief); color: #fff; }
.knopf:disabled { opacity: .5; cursor: default; }
.link { background: none; border: 0; padding: 8px 0; color: var(--hb-rinde); font-weight: 700; text-decoration: underline; cursor: pointer; }

.blatt { background: var(--hb-papier); border-radius: var(--r-m); box-shadow: var(--sh-papier); padding: 18px; }
.blatt h2 { font-size: var(--fs-l); margin-bottom: 8px; }
.abschnitt-titel { font: 700 var(--fs-xs)/1 var(--t-ui); letter-spacing: .12em; text-transform: uppercase; color: var(--hb-rinde); margin: 6px 4px -6px; }
.neben { color: var(--hb-text-2); font-size: var(--fs-s); }
.hinweis { padding: 12px 14px; border-radius: var(--r-s); background: var(--hb-hinweis-grund); color: var(--hb-hinweis); font-size: var(--fs-s); }
.fehler { padding: 12px 14px; border-radius: var(--r-s); background: var(--hb-fehler-grund); color: var(--hb-fehler); font-size: var(--fs-s); }
.ok { padding: 12px 14px; border-radius: var(--r-s); background: var(--hb-ok-grund); color: var(--hb-ok); font-size: var(--fs-s); }

/* Gutschein: gezackter Coupon in Himbeere (nur Rabatte) */
.gutschein { display: grid; grid-template-columns: 96px 1fr; background: var(--hb-papier); border-radius: var(--r-m); box-shadow: var(--sh-papier); overflow: hidden; text-align: left; border: 0; padding: 0; width: 100%; cursor: pointer; }
.gutschein .wert { background: var(--hb-himbeere-tief); color: #fff; display: grid; place-items: center; font: 400 var(--fs-xl)/1.05 var(--t-display); padding: 14px 8px; text-align: center; border-right: 2px dashed rgba(255,255,255,.6); }
.gutschein .text { padding: 14px 16px; display: flex; flex-direction: column; gap: 4px; }
.gutschein .text strong { color: var(--hb-text); font-size: var(--fs-m); }
.gutschein.eingeloest { opacity: .6; cursor: default; }
.gutschein.eingeloest .wert { background: var(--hb-text-2); }
.stempel-eingeloest { display: inline-block; border: 2px solid var(--hb-text-2); color: var(--hb-text-2); border-radius: 6px; padding: 2px 8px; font: 700 var(--fs-xs)/1.3 var(--t-ui); text-transform: uppercase; letter-spacing: .08em; transform: rotate(-4deg); align-self: flex-start; }

/* Vollbild: QR an der Theke */
.vollbild { position: fixed; inset: 0; z-index: 20; background: var(--hb-mehl); display: flex; flex-direction: column; align-items: center; padding: 20px 20px 32px; gap: 18px; overflow-y: auto; }
.vollbild.rabatt { background: var(--hb-himbeere-hell); }
.vollbild .zu { align-self: flex-end; }
.vollbild h2 { font-size: var(--fs-2xl); text-align: center; }
.qr-rahmen { background: #fff; padding: 18px; border-radius: var(--r-l); box-shadow: var(--sh-papier); }
.qr-rahmen svg { display: block; width: min(72vw, 320px); height: auto; }
.pruefcode { text-align: center; }
.pruefcode .ziffern { font: 700 var(--fs-2xl)/1 var(--t-ui); letter-spacing: .12em; color: var(--hb-kruste); font-variant-numeric: tabular-nums; }
.pruefcode .neben { margin-top: 6px; }
.kartennr { font: 700 var(--fs-l)/1 var(--t-ui); letter-spacing: .1em; color: var(--hb-text); }

/* Bestellen */
.kategorie { display: flex; gap: 8px; overflow-x: auto; padding: 4px 2px 8px; margin: 0 -16px; padding-left: 16px; scrollbar-width: none; }
.kategorie button { flex: none; min-height: 40px; padding: 0 14px; border-radius: 99px; border: 1.5px solid var(--hb-linie-stark); background: var(--hb-papier); font-weight: 700; font-size: var(--fs-s); color: var(--hb-kruste); cursor: pointer; }
.kategorie button[aria-pressed='true'] { background: var(--hb-kruste); color: var(--hb-mehl); border-color: var(--hb-kruste); }
.produkte { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 10px; }
.produkt { display: grid; grid-template-columns: 1fr auto; gap: 10px; align-items: center; background: var(--hb-papier); border-radius: var(--r-m); padding: 12px 14px; box-shadow: var(--sh-papier); }
.produkt .name { font-weight: 700; }
.produkt .preis { color: var(--hb-rinde); font-weight: 700; font-size: var(--fs-s); }
.menge { display: inline-flex; align-items: center; gap: 6px; }
.menge button { width: 44px; height: 44px; border-radius: 50%; border: 1.5px solid var(--hb-linie-stark); background: var(--hb-mehl); font-size: 22px; font-weight: 700; color: var(--hb-kruste); cursor: pointer; }
.menge output { min-width: 24px; text-align: center; font-weight: 700; font-variant-numeric: tabular-nums; }
.korb-leiste { position: fixed; left: 50%; transform: translateX(-50%); bottom: 84px; width: min(528px, calc(100% - 32px)); z-index: 6; }
.feld-gruppe { display: flex; flex-direction: column; gap: 6px; }
.feld-gruppe label { font-weight: 700; font-size: var(--fs-s); }
.feld-gruppe input, .feld-gruppe textarea, .feld-gruppe select { min-height: var(--ziel); border-radius: var(--r-s); border: 1.5px solid var(--hb-linie-stark); background: #fff; padding: 10px 12px; font-size: var(--fs-m); }
.wahl { display: flex; flex-wrap: wrap; gap: 8px; }
.wahl button { min-height: 44px; padding: 0 14px; border-radius: var(--r-s); border: 1.5px solid var(--hb-linie-stark); background: #fff; cursor: pointer; font-weight: 700; font-size: var(--fs-s); color: var(--hb-kruste); }
.wahl button[aria-pressed='true'] { background: var(--hb-kruste); color: var(--hb-mehl); border-color: var(--hb-kruste); }
.zettel { background: var(--hb-tuete-hell); border-radius: var(--r-m); padding: 16px 18px; box-shadow: var(--sh-papier); }
.zettel ul { margin: 8px 0 0; padding-left: 18px; }

/* Bestellstatus */
.status { display: inline-flex; align-items: center; gap: 6px; font: 700 var(--fs-xs)/1 var(--t-ui); padding: 6px 10px; border-radius: 99px; text-transform: uppercase; letter-spacing: .06em; }
.status.eingegangen { background: var(--hb-tuete-hell); color: var(--hb-kruste); }
.status.rueckfrage { background: var(--hb-hinweis-grund); color: var(--hb-hinweis); }
.status.bestaetigt { background: var(--hb-ok-grund); color: var(--hb-ok); }
.status.abgelehnt { background: var(--hb-fehler-grund); color: var(--hb-fehler); }
.bestellung { display: flex; flex-direction: column; gap: 8px; }
.bestellung .kopfzeile { display: flex; justify-content: space-between; align-items: center; gap: 10px; }

/* Leiste unten */
.leiste { position: fixed; bottom: 0; left: 50%; transform: translateX(-50%); width: min(560px, 100%); background: var(--hb-papier); border-top: 1px solid var(--hb-linie); display: grid; grid-template-columns: repeat(5, 1fr); padding: 6px 6px calc(6px + env(safe-area-inset-bottom)); z-index: 5; }
.leiste a { display: flex; flex-direction: column; align-items: center; gap: 2px; min-height: 56px; justify-content: center; color: var(--hb-text-2); text-decoration: none; font: 700 11px/1.1 var(--t-ui); border-radius: 12px; min-width: 0; }
.leiste a[aria-current='page'] { color: var(--hb-kruste); background: var(--hb-tuete-hell); }
.leiste svg { width: 24px; height: 24px; }

.willkommen { padding: 0 16px 40px; display: flex; flex-direction: column; gap: 18px; }
.willkommen .stempelkarte-huelle { margin-top: -80px; }
.vorteile { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 10px; }
.vorteile li { display: flex; gap: 10px; align-items: flex-start; }
.vorteile li::before { content: ''; flex: none; width: 10px; height: 10px; margin-top: 8px; border-radius: 50%; background: var(--hb-rinde); }

.ex-muted { color: var(--hb-text-2); font-size: var(--fs-s); }
.ex-card { background: var(--hb-papier); border-radius: var(--r-m); box-shadow: var(--sh-papier); padding: 18px; display: flex; flex-direction: column; gap: 12px; }
.ex-error { color: var(--hb-fehler); }
.ex-btn { align-self: flex-start; min-height: var(--ziel); padding: 0 18px; border-radius: 99px; border: 0; background: var(--hb-kruste); color: var(--hb-mehl); font-weight: 700; cursor: pointer; }

@media (prefers-reduced-motion: no-preference) {
  .feld.neu svg { animation: stempeln 620ms var(--ease-teig) both; }
}
@keyframes stempeln { 0% { transform: scale(1.9) rotate(-28deg); opacity: 0; } 55% { transform: scale(.9) rotate(var(--dreh,0deg)); opacity: 1; } 100% { transform: scale(1) rotate(var(--dreh,0deg)); opacity: .92; } }
`

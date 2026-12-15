// Baut aus Vorlage + Daten + (vorbereiteten) Medien ein HyperFrames-Projekt (index.html + assets/).
// Alle Masse sind Entwurfs-Pixel fuer 1080 Breite; u() skaliert sie fuer kleine Smoke-Renders.

import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { findeGsap } from './gsap.mjs'
import { FORMATE } from './schema.mjs'

const HIER = dirname(fileURLToPath(import.meta.url))
const ASSETS = join(HIER, '..', 'assets')

// Markenfarben aus docs/brand-identity.md
const FARBEN = {
  highlight: '#d038ba',
  highlightDunkel: '#A02E94',
  macchiato: '#928168',
  creme: '#FFF3E6',
  beige: '#E6D8C3',
  braun: '#5A2E2A',
  text: '#3B2B28',
}

// GSAP kommt zur Laufzeit aus dem HyperFrames-Paket (lib/gsap.mjs) und liegt dann im Projekt: kein Netzabruf beim Rendern.
export const GSAP_PFAD = 'assets/vendor/gsap.min.js'

const esc = (s) =>
  String(s).replace(
    /[&<>"']/g,
    (c) =>
      ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[
        c
      ])
  )

// Schriftgroesse nach Textlaenge: tabelle = [[maxZeichen, px], ...] aufsteigend
const gr = (len, tabelle) =>
  (tabelle.find(([max]) => len <= max) ?? tabelle[tabelle.length - 1])[1]

function logoSvg(datei, farbe) {
  const svg = readFileSync(join(ASSETS, 'brand', datei), 'utf8')
    .replace(/<\?xml[^>]*\?>\s*/, '')
    // Inline im HTML braucht das SVG keinen Namensraum; so steht keine http-Adresse im Dokument.
    .replace(/\s+xmlns="[^"]*"/, '')
    .replace(/fill="#[0-9A-Fa-f]{3,8}"/g, `fill="${farbe}"`)
  return svg
}

export function ctxFuer(formatName, klein) {
  const f = FORMATE[formatName]
  const S = klein ? 1 / 3 : 1
  const u = (n) => Math.round(n * S * 100) / 100
  const vert = f.hoehe / f.breite > 1.5
  // 9:16: Text nur in dem Band, das TikTok/Reels/Shorts frei lassen (288-1248 px). 4:5: Rand.
  const oben = vert ? 300 : 90
  const unten = vert ? 1248 : f.hoehe - 90
  return { W: f.breite, H: f.hoehe, S, u, vert, oben, unten }
}

const BASIS_CSS = (c) => {
  const { u, W, H } = c
  return `
@font-face{font-family:'Cinzel';font-weight:400 900;src:url('assets/fonts/cinzel-latin.woff2') format('woff2')}
@font-face{font-family:'Merriweather';font-weight:400 900;src:url('assets/fonts/merriweather-latin.woff2') format('woff2')}
@font-face{font-family:'Pacifico';font-weight:400;src:url('assets/fonts/pacifico-latin.woff2') format('woff2')}
*{margin:0;padding:0;box-sizing:border-box}
html,body{width:${W * c.S}px;height:${H * c.S}px;overflow:hidden;background:${
    FARBEN.braun
  }}
body{font-family:'Merriweather',Georgia,serif;color:${FARBEN.creme}}
#main{position:absolute;left:0;top:0;width:${W * c.S}px;height:${
    H * c.S
  }px;overflow:hidden}
.medium{position:absolute;left:0;top:0;width:${W * c.S}px;height:${
    H * c.S
  }px;object-fit:cover}
#hintergrund{position:absolute;inset:0;background:linear-gradient(160deg,${
    FARBEN.braun
  } 0%,#7a5240 55%,${FARBEN.macchiato} 100%)}
.ring{position:absolute;border-radius:50%;border:${u(
    3
  )}px solid rgba(255,243,230,.16)}
#scrim{position:absolute;inset:0;background:linear-gradient(180deg,rgba(58,30,27,.55) 0%,rgba(58,30,27,.42) 38%,rgba(58,30,27,.5) 62%,rgba(58,30,27,.82) 100%)}
.band{position:absolute;left:${u(100)}px;right:${u(100)}px;top:${u(
    c.oben
  )}px;bottom:${u(
    H - c.unten
  )}px;display:flex;flex-direction:column;align-items:center;text-align:center}
.logo{display:flex;align-items:center;justify-content:center;gap:${u(
    26
  )}px;height:${u(76)}px}
.logo .wappen{width:${u(
    100
  )}px}.logo .wappen svg{width:100%;height:auto;display:block}
.logo .schrift{width:${u(
    240
  )}px}.logo .schrift svg{width:100%;height:auto;display:block}
.cinzel{font-family:'Cinzel',Georgia,serif;font-weight:900;line-height:1.08;text-shadow:0 ${u(
    3
  )}px ${u(18)}px rgba(40,20,18,.55)}
.script{font-family:'Pacifico',cursive;line-height:1.2;text-shadow:0 ${u(
    2
  )}px ${u(12)}px rgba(40,20,18,.55)}
.serif{font-family:'Merriweather',Georgia,serif;line-height:1.4}
.pille{display:inline-block;background:${FARBEN.highlight};color:${
    FARBEN.creme
  };font-family:'Cinzel',Georgia,serif;font-weight:700;letter-spacing:${u(
    3
  )}px;border-radius:${u(60)}px;padding:${u(14)}px ${u(40)}px;font-size:${u(
    42
  )}px;line-height:1.1}
.spacer{flex:1}
`
}

function medienHtml(c, medien, D) {
  // medien: [{ src, art }] - vorbereitet auf Formatgroesse; gleichmaessig ueber die Dauer verteilt
  if (!medien.length) {
    return {
      html: `<div id="hintergrund" class="clip" data-start="0" data-duration="${D}" data-track-index="0"></div>
<div class="ring clip" id="ring1" data-start="0" data-duration="${D}" data-track-index="1" style="width:${c.u(
        900
      )}px;height:${c.u(900)}px;left:${c.u(-300)}px;top:${c.u(
        c.H * 0.55
      )}px"></div>
<div class="ring clip" id="ring2" data-start="0" data-duration="${D}" data-track-index="1" style="width:${c.u(
        560
      )}px;height:${c.u(560)}px;right:${c.u(-200)}px;top:${c.u(
        c.H * 0.08
      )}px"></div>`,
      js: `tl.fromTo("#ring1",{scale:0.9},{scale:1.08,duration:${D},ease:"none"},0);tl.fromTo("#ring2",{scale:1.1},{scale:0.92,duration:${D},ease:"none"},0);`,
    }
  }
  const teil = D / medien.length
  let html = ''
  let js = ''
  medien.forEach((m, i) => {
    const start = Math.round(teil * i * 100) / 100
    const dauer =
      Math.round((i === medien.length - 1 ? D - start : teil) * 100) / 100
    const attr = `id="medium${
      i + 1
    }" class="clip medium" data-start="${start}" data-duration="${dauer}" data-track-index="0"`
    html +=
      m.art === 'video'
        ? `<video ${attr} src="${esc(
            m.src
          )}" muted playsinline data-media-start="0"></video>\n`
        : `<img ${attr} src="${esc(m.src)}" alt="" />\n`
    js += `tl.fromTo("#medium${
      i + 1
    }",{scale:1},{scale:1.07,duration:${dauer},ease:"none"},${start});\n`
  })
  return { html, js }
}

function logoHtml(c, D) {
  return `<div id="logo" class="logo clip" data-start="0" data-duration="${D}" data-track-index="3">
<div class="wappen">${logoSvg(
    'wappen.svg',
    FARBEN.creme
  )}</div><div class="schrift">${logoSvg(
    'heusser.svg',
    FARBEN.creme
  )}</div></div>`
}

// ---------------------------------------------------------------- Vorlagen
// Jede liefert { css, html, js }. Texte kommen nur aus d (JSON), esc() schuetzt das HTML.

const VORLAGEN_BAU = {
  morgengruss(c, d, D) {
    const { u } = c
    const tg = gr(d.titel.length, [
      [22, 118],
      [36, 96],
      [60, 78],
    ])
    return {
      css: `.k{display:flex;flex-direction:column;align-items:center;gap:${u(
        22
      )}px;width:100%;padding-bottom:${u(c.vert ? 20 : 10)}px}
.linie{width:${u(170)}px;height:${u(5)}px;background:${
        FARBEN.highlight
      };border-radius:${u(3)}px}`,
      html: `<div class="band">${logoHtml(c, D)}<div class="spacer"></div>
<div class="k">
<div id="datum" class="clip script" data-start="0" data-duration="${D}" data-track-index="4" style="font-size:${u(
        gr(d.datum.length, [
          [24, 60],
          [40, 48],
        ])
      )}px">${esc(d.datum)}</div>
<div id="linie" class="clip linie" data-start="0" data-duration="${D}" data-track-index="4"></div>
<h1 id="titel" class="clip cinzel" data-start="0" data-duration="${D}" data-track-index="4" style="font-size:${u(
        tg
      )}px">${esc(d.titel)}</h1>
${
  d.untertitel
    ? `<p id="untertitel" class="clip serif" data-start="0" data-duration="${D}" data-track-index="4" style="font-size:${u(
        38
      )}px;color:${FARBEN.beige}">${esc(d.untertitel)}</p>`
    : ''
}
</div></div>`,
      js: `tl.fromTo("#logo",{opacity:0,y:${u(
        -20
      )}},{opacity:1,y:0,duration:0.7,ease:"power3.out"},0.2);
tl.fromTo("#datum",{opacity:0,y:${u(
        30
      )}},{opacity:1,y:0,duration:0.8,ease:"power3.out"},0.9);
tl.fromTo("#linie",{opacity:0,scaleX:0},{opacity:1,scaleX:1,duration:0.7,ease:"power3.out"},1.5);
tl.fromTo("#titel",{opacity:0,y:${u(
        50
      )}},{opacity:1,y:0,duration:0.9,ease:"power3.out"},1.8);
${
  d.untertitel
    ? `tl.fromTo("#untertitel",{opacity:0,y:${u(
        30
      )}},{opacity:1,y:0,duration:0.8,ease:"power3.out"},2.8);`
    : ''
}`,
    }
  },

  verkaufsstart(c, d, D) {
    const { u } = c
    const n = d.produkte.length
    const hoehe = c.vert ? (n > 4 ? 92 : 104) : n > 4 ? 84 : 100
    const karten = d.produkte
      .map(
        (p, i) => `<div id="karte${
          i + 1
        }" class="clip karte" data-start="0" data-duration="${D}" data-track-index="4">
<span class="name" style="font-size:${u(
          gr(p.name.length, [
            [22, 40],
            [30, 34],
            [36, 30],
          ])
        )}px">${esc(p.name)}</span>${
          p.preis ? `<span class="preis">${esc(p.preis)}</span>` : ''
        }</div>`
      )
      .join('\n')
    return {
      css: `.liste{width:100%;display:flex;flex-direction:column;gap:${u(
        14
      )}px;margin-top:${u(26)}px}
.karte{display:flex;align-items:center;justify-content:space-between;gap:${u(
        20
      )}px;height:${u(hoehe)}px;padding:0 ${u(
        38
      )}px;background:rgba(255,243,230,.95);color:${
        FARBEN.text
      };border-radius:${u(26)}px;border-left:${u(12)}px solid ${
        FARBEN.highlight
      };text-align:left}
.karte .name{font-family:'Merriweather',Georgia,serif;font-weight:700;line-height:1.2}
.karte .preis{font-family:'Cinzel',Georgia,serif;font-weight:900;font-size:${u(
        46
      )}px;color:${FARBEN.highlightDunkel};white-space:nowrap}`,
      html: `<div class="band">${logoHtml(c, D)}<div class="spacer"></div>
<h1 id="titel" class="clip cinzel" data-start="0" data-duration="${D}" data-track-index="4" style="margin-top:${u(
        30
      )}px;font-size:${u(
        gr(d.titel.length, [
          [14, 128],
          [26, 104],
          [40, 82],
        ])
      )}px">${esc(d.titel)}</h1>
${
  d.untertitel
    ? `<p id="untertitel" class="clip script" data-start="0" data-duration="${D}" data-track-index="4" style="font-size:${u(
        48
      )}px;color:${FARBEN.beige}">${esc(d.untertitel)}</p>`
    : ''
}
<div class="liste">${karten}</div><div class="spacer"></div></div>`,
      js: `tl.fromTo("#logo",{opacity:0,y:${u(
        -20
      )}},{opacity:1,y:0,duration:0.7,ease:"power3.out"},0.2);
tl.fromTo("#titel",{opacity:0,y:${u(
        40
      )}},{opacity:1,y:0,duration:0.8,ease:"power3.out"},0.6);
${
  d.untertitel
    ? `tl.fromTo("#untertitel",{opacity:0,y:${u(
        24
      )}},{opacity:1,y:0,duration:0.7,ease:"power3.out"},1.1);`
    : ''
}
${d.produkte
  .map(
    (_, i) =>
      `tl.fromTo("#karte${i + 1}",{opacity:0,x:${u(
        -90
      )}},{opacity:1,x:0,duration:0.6,ease:"power3.out"},${(
        1.6 +
        i * 0.5
      ).toFixed(2)});`
  )
  .join('\n')}`,
    }
  },

  angebot(c, d, D) {
    const { u } = c
    const pg = gr(d.preis_neu.length, [
      [7, 210],
      [10, 170],
      [16, 124],
    ])
    return {
      css: `.preiskarte{width:100%;background:rgba(255,243,230,.96);color:${
        FARBEN.text
      };border-radius:${u(36)}px;padding:${u(34)}px ${u(30)}px ${u(
        40
      )}px;display:flex;flex-direction:column;align-items:center;gap:${u(
        6
      )}px;box-shadow:0 ${u(10)}px ${u(40)}px rgba(40,20,18,.4)}
.alt{font-family:'Merriweather',Georgia,serif;font-size:${u(50)}px;color:${
        FARBEN.macchiato
      };text-decoration:line-through;text-decoration-thickness:${u(
        5
      )}px;text-decoration-color:${FARBEN.highlight}}
.neu{font-family:'Cinzel',Georgia,serif;font-weight:900;font-size:${u(
        pg
      )}px;line-height:1.05;color:${FARBEN.highlightDunkel}}
.zeitraum{font-family:'Merriweather',Georgia,serif;font-weight:700;font-size:${u(
        40
      )}px;border:${u(4)}px solid ${FARBEN.creme};border-radius:${u(
        60
      )}px;padding:${u(14)}px ${u(36)}px;background:rgba(58,30,27,.55)}`,
      html: `<div class="band">${logoHtml(c, D)}
<div class="spacer"></div>
<div id="pille" class="clip pille" data-start="0" data-duration="${D}" data-track-index="4" style="margin-top:${u(
        24
      )}px">${esc(d.titel)}</div>
<h1 id="produkt" class="clip cinzel" data-start="0" data-duration="${D}" data-track-index="4" style="margin:${u(
        26
      )}px 0 ${u(30)}px;font-size:${u(
        gr(d.produkt.length, [
          [14, 126],
          [24, 104],
          [36, 84],
          [48, 70],
        ])
      )}px">${esc(d.produkt)}</h1>
<div id="preis" class="clip preiskarte" data-start="0" data-duration="${D}" data-track-index="4">${
        d.preis_alt ? `<span class="alt">${esc(d.preis_alt)}</span>` : ''
      }<span class="neu">${esc(d.preis_neu)}</span></div>
<div id="zeitraum" class="clip zeitraum" data-start="0" data-duration="${D}" data-track-index="4" style="margin-top:${u(
        30
      )}px">${esc(d.zeitraum)}</div>
${
  d.hinweis
    ? `<p id="hinweis" class="clip serif" data-start="0" data-duration="${D}" data-track-index="4" style="margin-top:${u(
        22
      )}px;font-size:${u(32)}px;color:${FARBEN.beige}">${esc(d.hinweis)}</p>`
    : ''
}
</div>`,
      js: `tl.fromTo("#logo",{opacity:0,y:${u(
        -20
      )}},{opacity:1,y:0,duration:0.7,ease:"power3.out"},0.2);
tl.fromTo("#pille",{opacity:0,scale:0.7},{opacity:1,scale:1,duration:0.6,ease:"back.out(1.6)"},0.7);
tl.fromTo("#produkt",{opacity:0,y:${u(
        50
      )}},{opacity:1,y:0,duration:0.8,ease:"power3.out"},1.1);
tl.fromTo("#preis",{opacity:0,scale:0.85},{opacity:1,scale:1,duration:0.7,ease:"back.out(1.4)"},2.0);
tl.fromTo("#zeitraum",{opacity:0,y:${u(
        30
      )}},{opacity:1,y:0,duration:0.7,ease:"power3.out"},2.9);
${
  d.hinweis
    ? `tl.fromTo("#hinweis",{opacity:0},{opacity:1,duration:0.7,ease:"power2.out"},3.5);`
    : ''
}`,
    }
  },

  ausverkauf(c, d, D) {
    const { u } = c
    const n = d.reste.length
    const zeilen = d.reste
      .map(
        (r, i) =>
          `<div id="rest${
            i + 1
          }" class="clip zeile" data-start="0" data-duration="${D}" data-track-index="4"><span class="rname" style="font-size:${u(
            gr(r.name.length, [
              [24, 38],
              [36, 32],
            ])
          )}px">${esc(r.name)}</span>${
            r.rest ? `<span class="rmenge">${esc(r.rest)}</span>` : ''
          }</div>`
      )
      .join('\n')
    const bd = c.vert ? 290 : 250
    return {
      css: `.kopf{display:flex;align-items:center;justify-content:space-between;gap:${u(
        24
      )}px;width:100%;margin-top:${u(24)}px}
.kopf .frist{flex:1;text-align:left}
.badge{flex:none;width:${u(bd)}px;height:${u(
        bd
      )}px;border-radius:50%;background:${FARBEN.highlight};border:${u(
        8
      )}px solid ${
        FARBEN.creme
      };display:flex;align-items:center;justify-content:center;box-shadow:0 ${u(
        8
      )}px ${u(30)}px rgba(40,20,18,.45)}
.badge span{display:block;white-space:nowrap;transform:rotate(-8deg);font-family:'Cinzel',Georgia,serif;font-weight:900;color:${
        FARBEN.creme
      };line-height:1;text-align:center}
.reste{width:100%;margin-top:${u(
        28
      )}px;background:rgba(58,30,27,.68);border-radius:${u(28)}px;padding:${u(
        16
      )}px ${u(34)}px}
.zeile{display:flex;align-items:baseline;justify-content:space-between;gap:${u(
        20
      )}px;height:${u(n > 4 ? 66 : 74)}px;align-items:center;border-bottom:${u(
        2
      )}px dotted rgba(255,243,230,.5);text-align:left}
.zeile:last-child{border-bottom:none}
.rname{font-family:'Merriweather',Georgia,serif;font-weight:700}
.rmenge{font-family:'Cinzel',Georgia,serif;font-weight:700;font-size:${u(
        34
      )}px;color:${FARBEN.beige};white-space:nowrap}`,
      html: `<div class="band">${logoHtml(c, D)}<div class="spacer"></div>
<div id="pille" class="clip pille" data-start="0" data-duration="${D}" data-track-index="4" style="margin-top:${u(
        28
      )}px">${esc(d.titel)}</div>
<div class="kopf"><h1 id="frist" class="clip cinzel frist" data-start="0" data-duration="${D}" data-track-index="4" style="font-size:${u(
        gr(d.frist.length, [
          [18, 88],
          [30, 70],
          [48, 56],
        ])
      )}px">${esc(d.frist)}</h1>
<div id="rabatt" class="clip badge" data-start="0" data-duration="${D}" data-track-index="4"><span style="font-size:${u(
        (gr(d.rabatt.length, [
          [4, 120],
          [6, 96],
          [9, 74],
          [12, 58],
        ]) *
          bd) /
          290
      )}px">${esc(d.rabatt)}</span></div></div>
<div class="reste">${zeilen}</div>
${
  d.hinweis
    ? `<p id="hinweis" class="clip serif" data-start="0" data-duration="${D}" data-track-index="4" style="margin-top:${u(
        22
      )}px;font-size:${u(32)}px;color:${FARBEN.beige}">${esc(d.hinweis)}</p>`
    : ''
}
<div class="spacer"></div></div>`,
      js: `tl.fromTo("#logo",{opacity:0,y:${u(
        -20
      )}},{opacity:1,y:0,duration:0.7,ease:"power3.out"},0.2);
tl.fromTo("#pille",{opacity:0,scale:0.7},{opacity:1,scale:1,duration:0.6,ease:"back.out(1.6)"},0.6);
tl.fromTo("#frist",{opacity:0,x:${u(
        -60
      )}},{opacity:1,x:0,duration:0.8,ease:"power3.out"},1.0);
tl.fromTo("#rabatt",{opacity:0,scale:0.4},{opacity:1,scale:1,duration:0.8,ease:"back.out(1.8)"},1.5);
${d.reste
  .map(
    (_, i) =>
      `tl.fromTo("#rest${i + 1}",{opacity:0,x:${u(
        60
      )}},{opacity:1,x:0,duration:0.5,ease:"power3.out"},${(
        2.3 +
        i * 0.4
      ).toFixed(2)});`
  )
  .join('\n')}
${
  d.hinweis
    ? `tl.fromTo("#hinweis",{opacity:0},{opacity:1,duration:0.7,ease:"power2.out"},4.6);`
    : ''
}`,
    }
  },
}

// Fuellt das Projektverzeichnis: index.html + assets/fonts. Medien (schon passend zugeschnitten)
// liegen dort bereits und werden hier nur per Pfad (relativ zum Projekt) referenziert.
export function schreibeProjekt({
  vorlage,
  format,
  daten,
  dauer,
  medien,
  ordner,
  klein = false,
  gsapDatei,
}) {
  const bau = VORLAGEN_BAU[vorlage]
  if (!bau) throw new Error(`Keine Vorlage "${vorlage}".`)
  const c = ctxFuer(format, klein)
  const m = medienHtml(c, medien, dauer)
  const t = bau(c, daten, dauer)

  mkdirSync(join(ordner, 'assets', 'fonts'), { recursive: true })
  mkdirSync(join(ordner, 'assets', 'vendor'), { recursive: true })
  copyFileSync(gsapDatei ?? findeGsap(), join(ordner, GSAP_PFAD))
  for (const f of [
    'cinzel-latin.woff2',
    'merriweather-latin.woff2',
    'pacifico-latin.woff2',
  ]) {
    copyFileSync(join(ASSETS, 'fonts', f), join(ordner, 'assets', 'fonts', f))
  }

  const B = c.W * c.S
  const H = c.H * c.S
  const html = `<!doctype html>
<html lang="de">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=${B}, height=${H}" />
<script src="${GSAP_PFAD}"></script>
<style>${BASIS_CSS(c)}${t.css}</style>
</head>
<body>
<div id="main" data-composition-id="main" data-start="0" data-duration="${dauer}" data-width="${B}" data-height="${H}">
${m.html}
<div id="scrim" class="clip" data-start="0" data-duration="${dauer}" data-track-index="2"></div>
${t.html}
</div>
<script>
const tl = gsap.timeline({ paused: true });
${m.js}
${t.js}
window.__timelines["main"] = tl;
</script>
</body>
</html>
`
  writeFileSync(join(ordner, 'index.html'), html)
  writeFileSync(
    join(ordner, 'hyperframes.json'),
    JSON.stringify({ name: `${vorlage}-${format}` }, null, 2)
  )
  return { breite: B, hoehe: H, dauer }
}

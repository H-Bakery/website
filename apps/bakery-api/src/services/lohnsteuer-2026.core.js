/* eslint-disable */
// Erzeugt mit tools/lohnsteuer/generate.mjs – nicht von Hand ändern.
// Quelle: https://www.bmf-steuerrechner.de/jakarta.faces.resource/daten/xmls/Lohnsteuer2026.xml.xhtml
// PAP: Lohnsteuer2026, version=1.0, versionNummer=1.0
// Stand: 2025-10-23 12:40
// SHA-256: 63d8981646d139eba2f4dd990c13b43c4fb3883b402a5a40cddf253aa7aa96b4

'use strict'

const { BigDecimal } = require('./pap-decimal.core')

// Tabelle für die Prozentsätze des Versorgungsfreibetrags
const TAB1 = [
  BigDecimal.ZERO,
  BigDecimal.valueOfDouble(0.4),
  BigDecimal.valueOfDouble(0.384),
  BigDecimal.valueOfDouble(0.368),
  BigDecimal.valueOfDouble(0.352),
  BigDecimal.valueOfDouble(0.336),
  BigDecimal.valueOfDouble(0.32),
  BigDecimal.valueOfDouble(0.304),
  BigDecimal.valueOfDouble(0.288),
  BigDecimal.valueOfDouble(0.272),
  BigDecimal.valueOfDouble(0.256),
  BigDecimal.valueOfDouble(0.24),
  BigDecimal.valueOfDouble(0.224),
  BigDecimal.valueOfDouble(0.208),
  BigDecimal.valueOfDouble(0.192),
  BigDecimal.valueOfDouble(0.176),
  BigDecimal.valueOfDouble(0.16),
  BigDecimal.valueOfDouble(0.152),
  BigDecimal.valueOfDouble(0.144),
  BigDecimal.valueOfDouble(0.14),
  BigDecimal.valueOfDouble(0.136),
  BigDecimal.valueOfDouble(0.132),
  BigDecimal.valueOfDouble(0.128),
  BigDecimal.valueOfDouble(0.124),
  BigDecimal.valueOfDouble(0.12),
  BigDecimal.valueOfDouble(0.116),
  BigDecimal.valueOfDouble(0.112),
  BigDecimal.valueOfDouble(0.108),
  BigDecimal.valueOfDouble(0.104),
  BigDecimal.valueOfDouble(0.1),
  BigDecimal.valueOfDouble(0.096),
  BigDecimal.valueOfDouble(0.092),
  BigDecimal.valueOfDouble(0.088),
  BigDecimal.valueOfDouble(0.084),
  BigDecimal.valueOfDouble(0.08),
  BigDecimal.valueOfDouble(0.076),
  BigDecimal.valueOfDouble(0.072),
  BigDecimal.valueOfDouble(0.068),
  BigDecimal.valueOfDouble(0.064),
  BigDecimal.valueOfDouble(0.06),
  BigDecimal.valueOfDouble(0.056),
  BigDecimal.valueOfDouble(0.052),
  BigDecimal.valueOfDouble(0.048),
  BigDecimal.valueOfDouble(0.044),
  BigDecimal.valueOfDouble(0.04),
  BigDecimal.valueOfDouble(0.036),
  BigDecimal.valueOfDouble(0.032),
  BigDecimal.valueOfDouble(0.028),
  BigDecimal.valueOfDouble(0.024),
  BigDecimal.valueOfDouble(0.02),
  BigDecimal.valueOfDouble(0.016),
  BigDecimal.valueOfDouble(0.012),
  BigDecimal.valueOfDouble(0.008),
  BigDecimal.valueOfDouble(0.004),
  BigDecimal.valueOf(0),
]
// Tabelle für die Höchstbeträge des Versorgungsfreibetrags
const TAB2 = [
  BigDecimal.ZERO,
  BigDecimal.valueOf(3000),
  BigDecimal.valueOf(2880),
  BigDecimal.valueOf(2760),
  BigDecimal.valueOf(2640),
  BigDecimal.valueOf(2520),
  BigDecimal.valueOf(2400),
  BigDecimal.valueOf(2280),
  BigDecimal.valueOf(2160),
  BigDecimal.valueOf(2040),
  BigDecimal.valueOf(1920),
  BigDecimal.valueOf(1800),
  BigDecimal.valueOf(1680),
  BigDecimal.valueOf(1560),
  BigDecimal.valueOf(1440),
  BigDecimal.valueOf(1320),
  BigDecimal.valueOf(1200),
  BigDecimal.valueOf(1140),
  BigDecimal.valueOf(1080),
  BigDecimal.valueOf(1050),
  BigDecimal.valueOf(1020),
  BigDecimal.valueOf(990),
  BigDecimal.valueOf(960),
  BigDecimal.valueOf(930),
  BigDecimal.valueOf(900),
  BigDecimal.valueOf(870),
  BigDecimal.valueOf(840),
  BigDecimal.valueOf(810),
  BigDecimal.valueOf(780),
  BigDecimal.valueOf(750),
  BigDecimal.valueOf(720),
  BigDecimal.valueOf(690),
  BigDecimal.valueOf(660),
  BigDecimal.valueOf(630),
  BigDecimal.valueOf(600),
  BigDecimal.valueOf(570),
  BigDecimal.valueOf(540),
  BigDecimal.valueOf(510),
  BigDecimal.valueOf(480),
  BigDecimal.valueOf(450),
  BigDecimal.valueOf(420),
  BigDecimal.valueOf(390),
  BigDecimal.valueOf(360),
  BigDecimal.valueOf(330),
  BigDecimal.valueOf(300),
  BigDecimal.valueOf(270),
  BigDecimal.valueOf(240),
  BigDecimal.valueOf(210),
  BigDecimal.valueOf(180),
  BigDecimal.valueOf(150),
  BigDecimal.valueOf(120),
  BigDecimal.valueOf(90),
  BigDecimal.valueOf(60),
  BigDecimal.valueOf(30),
  BigDecimal.valueOf(0),
]
// Tabelle für die Zuschläge zum Versorgungsfreibetrag
const TAB3 = [
  BigDecimal.ZERO,
  BigDecimal.valueOf(900),
  BigDecimal.valueOf(864),
  BigDecimal.valueOf(828),
  BigDecimal.valueOf(792),
  BigDecimal.valueOf(756),
  BigDecimal.valueOf(720),
  BigDecimal.valueOf(684),
  BigDecimal.valueOf(648),
  BigDecimal.valueOf(612),
  BigDecimal.valueOf(576),
  BigDecimal.valueOf(540),
  BigDecimal.valueOf(504),
  BigDecimal.valueOf(468),
  BigDecimal.valueOf(432),
  BigDecimal.valueOf(396),
  BigDecimal.valueOf(360),
  BigDecimal.valueOf(342),
  BigDecimal.valueOf(324),
  BigDecimal.valueOf(315),
  BigDecimal.valueOf(306),
  BigDecimal.valueOf(297),
  BigDecimal.valueOf(288),
  BigDecimal.valueOf(279),
  BigDecimal.valueOf(270),
  BigDecimal.valueOf(261),
  BigDecimal.valueOf(252),
  BigDecimal.valueOf(243),
  BigDecimal.valueOf(234),
  BigDecimal.valueOf(225),
  BigDecimal.valueOf(216),
  BigDecimal.valueOf(207),
  BigDecimal.valueOf(198),
  BigDecimal.valueOf(189),
  BigDecimal.valueOf(180),
  BigDecimal.valueOf(171),
  BigDecimal.valueOf(162),
  BigDecimal.valueOf(153),
  BigDecimal.valueOf(144),
  BigDecimal.valueOf(135),
  BigDecimal.valueOf(126),
  BigDecimal.valueOf(117),
  BigDecimal.valueOf(108),
  BigDecimal.valueOf(99),
  BigDecimal.valueOf(90),
  BigDecimal.valueOf(81),
  BigDecimal.valueOf(72),
  BigDecimal.valueOf(63),
  BigDecimal.valueOf(54),
  BigDecimal.valueOf(45),
  BigDecimal.valueOf(36),
  BigDecimal.valueOf(27),
  BigDecimal.valueOf(18),
  BigDecimal.valueOf(9),
  BigDecimal.valueOf(0),
]
// Tabelle für die Höchstbeträge des Altersentlastungsbetrags
const TAB4 = [
  BigDecimal.ZERO,
  BigDecimal.valueOfDouble(0.4),
  BigDecimal.valueOfDouble(0.384),
  BigDecimal.valueOfDouble(0.368),
  BigDecimal.valueOfDouble(0.352),
  BigDecimal.valueOfDouble(0.336),
  BigDecimal.valueOfDouble(0.32),
  BigDecimal.valueOfDouble(0.304),
  BigDecimal.valueOfDouble(0.288),
  BigDecimal.valueOfDouble(0.272),
  BigDecimal.valueOfDouble(0.256),
  BigDecimal.valueOfDouble(0.24),
  BigDecimal.valueOfDouble(0.224),
  BigDecimal.valueOfDouble(0.208),
  BigDecimal.valueOfDouble(0.192),
  BigDecimal.valueOfDouble(0.176),
  BigDecimal.valueOfDouble(0.16),
  BigDecimal.valueOfDouble(0.152),
  BigDecimal.valueOfDouble(0.144),
  BigDecimal.valueOfDouble(0.14),
  BigDecimal.valueOfDouble(0.136),
  BigDecimal.valueOfDouble(0.132),
  BigDecimal.valueOfDouble(0.128),
  BigDecimal.valueOfDouble(0.124),
  BigDecimal.valueOfDouble(0.12),
  BigDecimal.valueOfDouble(0.116),
  BigDecimal.valueOfDouble(0.112),
  BigDecimal.valueOfDouble(0.108),
  BigDecimal.valueOfDouble(0.104),
  BigDecimal.valueOfDouble(0.1),
  BigDecimal.valueOfDouble(0.096),
  BigDecimal.valueOfDouble(0.092),
  BigDecimal.valueOfDouble(0.088),
  BigDecimal.valueOfDouble(0.084),
  BigDecimal.valueOfDouble(0.08),
  BigDecimal.valueOfDouble(0.076),
  BigDecimal.valueOfDouble(0.072),
  BigDecimal.valueOfDouble(0.068),
  BigDecimal.valueOfDouble(0.064),
  BigDecimal.valueOfDouble(0.06),
  BigDecimal.valueOfDouble(0.056),
  BigDecimal.valueOfDouble(0.052),
  BigDecimal.valueOfDouble(0.048),
  BigDecimal.valueOfDouble(0.044),
  BigDecimal.valueOfDouble(0.04),
  BigDecimal.valueOfDouble(0.036),
  BigDecimal.valueOfDouble(0.032),
  BigDecimal.valueOfDouble(0.028),
  BigDecimal.valueOfDouble(0.024),
  BigDecimal.valueOfDouble(0.02),
  BigDecimal.valueOfDouble(0.016),
  BigDecimal.valueOfDouble(0.012),
  BigDecimal.valueOfDouble(0.008),
  BigDecimal.valueOfDouble(0.004),
  BigDecimal.valueOf(0),
]
// Tabelle fuer die Hächstbeträge des Altersentlastungsbetrags
const TAB5 = [
  BigDecimal.ZERO,
  BigDecimal.valueOf(1900),
  BigDecimal.valueOf(1824),
  BigDecimal.valueOf(1748),
  BigDecimal.valueOf(1672),
  BigDecimal.valueOf(1596),
  BigDecimal.valueOf(1520),
  BigDecimal.valueOf(1444),
  BigDecimal.valueOf(1368),
  BigDecimal.valueOf(1292),
  BigDecimal.valueOf(1216),
  BigDecimal.valueOf(1140),
  BigDecimal.valueOf(1064),
  BigDecimal.valueOf(988),
  BigDecimal.valueOf(912),
  BigDecimal.valueOf(836),
  BigDecimal.valueOf(760),
  BigDecimal.valueOf(722),
  BigDecimal.valueOf(684),
  BigDecimal.valueOf(665),
  BigDecimal.valueOf(646),
  BigDecimal.valueOf(627),
  BigDecimal.valueOf(608),
  BigDecimal.valueOf(589),
  BigDecimal.valueOf(570),
  BigDecimal.valueOf(551),
  BigDecimal.valueOf(532),
  BigDecimal.valueOf(513),
  BigDecimal.valueOf(494),
  BigDecimal.valueOf(475),
  BigDecimal.valueOf(456),
  BigDecimal.valueOf(437),
  BigDecimal.valueOf(418),
  BigDecimal.valueOf(399),
  BigDecimal.valueOf(380),
  BigDecimal.valueOf(361),
  BigDecimal.valueOf(342),
  BigDecimal.valueOf(323),
  BigDecimal.valueOf(304),
  BigDecimal.valueOf(285),
  BigDecimal.valueOf(266),
  BigDecimal.valueOf(247),
  BigDecimal.valueOf(228),
  BigDecimal.valueOf(209),
  BigDecimal.valueOf(190),
  BigDecimal.valueOf(171),
  BigDecimal.valueOf(152),
  BigDecimal.valueOf(133),
  BigDecimal.valueOf(114),
  BigDecimal.valueOf(95),
  BigDecimal.valueOf(76),
  BigDecimal.valueOf(57),
  BigDecimal.valueOf(38),
  BigDecimal.valueOf(19),
  BigDecimal.valueOf(0),
]
// Zahlenkonstanten fuer im Plan oft genutzte BigDecimal Werte
const ZAHL1 = BigDecimal.ONE
const ZAHL2 = BigDecimal.valueOf(2)
const ZAHL5 = BigDecimal.valueOf(5)
const ZAHL7 = BigDecimal.valueOf(7)
const ZAHL12 = BigDecimal.valueOf(12)
const ZAHL100 = BigDecimal.valueOf(100)
const ZAHL360 = BigDecimal.valueOf(360)
const ZAHL500 = BigDecimal.valueOf(500)
const ZAHL700 = BigDecimal.valueOf(700)
const ZAHL1000 = BigDecimal.valueOf(1000)
const ZAHL10000 = BigDecimal.valueOf(10000)

const INPUT_NAMES = new Set(["af","AJAHR","ALTER1","ALV","f","JFREIB","JHINZU","JRE4","JRE4ENT","JVBEZ","KRV","KVZ","LZZ","LZZFREIB","LZZHINZU","MBV","PKPV","PKPVAGZ","PKV","PVA","PVS","PVZ","R","RE4","SONSTB","SONSTENT","STERBE","STKL","VBEZ","VBEZM","VBEZS","VBS","VJAHR","ZKF","ZMVB"])

function readInput(input, name, type, fallback) {
  const value = Object.hasOwn(input, name) ? input[name] : undefined
  if (value === undefined && fallback !== undefined) return fallback
  if (type === 'BigDecimal') return BigDecimal.from(value, name)
  if (typeof value !== 'number' || !Number.isFinite(value) ||
      (type === 'int' && (!Number.isInteger(value) || value < -2147483648 || value > 2147483647))) {
    throw new TypeError(`PAP-Eingabe ${name} muss als ${type} angegeben werden.`)
  }
  return value
}

/**
 * Berechnet die STANDARD- und DBA-Ausgaben des PAP in ganzen Cent.
 * @param {object} input
 * @param {number} [input.af]
 * @param {number} [input.AJAHR]
 * @param {number} [input.ALTER1]
 * @param {number} [input.ALV]
 * @param {number} [input.f]
 * @param {number | string} [input.JFREIB]
 * @param {number | string} [input.JHINZU]
 * @param {number | string} [input.JRE4]
 * @param {number | string} [input.JRE4ENT]
 * @param {number | string} [input.JVBEZ]
 * @param {number} [input.KRV]
 * @param {number | string} [input.KVZ]
 * @param {number} [input.LZZ]
 * @param {number | string} [input.LZZFREIB]
 * @param {number | string} [input.LZZHINZU]
 * @param {number | string} [input.MBV]
 * @param {number | string} [input.PKPV]
 * @param {number | string} [input.PKPVAGZ]
 * @param {number} [input.PKV]
 * @param {number | string} [input.PVA]
 * @param {number} [input.PVS]
 * @param {number} [input.PVZ]
 * @param {number} input.R
 * @param {number | string} [input.RE4]
 * @param {number | string} [input.SONSTB]
 * @param {number | string} [input.SONSTENT]
 * @param {number | string} [input.STERBE]
 * @param {number} [input.STKL]
 * @param {number | string} [input.VBEZ]
 * @param {number | string} [input.VBEZM]
 * @param {number | string} [input.VBEZS]
 * @param {number | string} [input.VBS]
 * @param {number} [input.VJAHR]
 * @param {number | string} [input.ZKF]
 * @param {number} [input.ZMVB]
 */
function lohnsteuer2026(input) {
  if (input === null || typeof input !== 'object' || Array.isArray(input)) {
    throw new TypeError('PAP-Eingaben müssen als Objekt angegeben werden.')
  }
  for (const name of Object.keys(input)) {
    if (!INPUT_NAMES.has(name)) throw new TypeError(`Unbekannte PAP-Eingabe ${name}.`)
  }
  const state = {
    // Stand: 2025-10-23 12:40
    // ITZBund Berlin
    // EINGABEPARAMETER
    // 1, wenn die Anwendung des Faktorverfahrens gewählt wurden (nur in Steuerklasse IV)
    af: readInput(input, 'af', 'int', 1),
    // Auf die Vollendung des 64. Lebensjahres folgende
    // Kalenderjahr (erforderlich, wenn ALTER1=1)
    AJAHR: readInput(input, 'AJAHR', 'int', 0),
    // 1, wenn das 64. Lebensjahr zu Beginn des Kalenderjahres vollendet wurde, in dem
    // der Lohnzahlungszeitraum endet (§ 24 a EStG), sonst = 0
    ALTER1: readInput(input, 'ALTER1', 'int', 0),
    // Merker für die Vorsorgepauschale
    // 0 = der Arbeitnehmer ist in der Arbeitslosenversicherung pflichtversichert; es gilt die allgemeine Beitragsbemessungsgrenze
    // 1 = wenn nicht 0
    ALV: readInput(input, 'ALV', 'int', 0),
    // eingetragener Faktor mit drei Nachkommastellen
    f: readInput(input, 'f', 'double', 1.0),
    // Jahresfreibetrag für die Ermittlung der Lohnsteuer für die sonstigen Bezüge
    // sowie für Vermögensbeteiligungen nach § 19a Absatz 1 und 4 EStG nach Maßgabe der
    // elektronischen Lohnsteuerabzugsmerkmale nach § 39e EStG oder der Eintragung
    // auf der Bescheinigung für den Lohnsteuerabzug 2026 in Cent (ggf. 0)
    JFREIB: readInput(input, 'JFREIB', 'BigDecimal', BigDecimal.ZERO),
    // Jahreshinzurechnungsbetrag für die Ermittlung der Lohnsteuer für die sonstigen Bezüge
    // sowie für Vermögensbeteiligungen nach § 19a Absatz 1 und 4 EStG nach Maßgabe der
    // elektronischen Lohnsteuerabzugsmerkmale nach § 39e EStG oder der Eintragung auf der
    // Bescheinigung für den Lohnsteuerabzug 2026 in Cent (ggf. 0)
    JHINZU: readInput(input, 'JHINZU', 'BigDecimal', BigDecimal.ZERO),
    // Voraussichtlicher Jahresarbeitslohn ohne sonstige Bezüge (d.h. auch ohne
    // die zu besteuernden Vorteile bei Vermögensbeteiligungen,
    // § 19a Absatz 4 EStG) in Cent.
    // Anmerkung: Die Eingabe dieses Feldes (ggf. 0) ist erforderlich bei Eingaben zu sonstigen
    // Bezügen (Feld SONSTB).
    // Sind in einem vorangegangenen Abrechnungszeitraum bereits sonstige Bezüge gezahlt worden,
    // so sind sie dem voraussichtlichen Jahresarbeitslohn hinzuzurechnen. Gleiches gilt für zu
    // besteuernde Vorteile bei Vermögensbeteiligungen (§ 19a Absatz 4 EStG).
    JRE4: readInput(input, 'JRE4', 'BigDecimal', BigDecimal.ZERO),
    // In JRE4 enthaltene Entschädigungen nach § 24 Nummer 1 EStG und zu besteuernde
    // Vorteile bei Vermögensbeteiligungen (§ 19a Absatz 4 EStG) in Cent
    JRE4ENT: readInput(input, 'JRE4ENT', 'BigDecimal', BigDecimal.ZERO),
    // In JRE4 enthaltene Versorgungsbezüge in Cent (ggf. 0)
    JVBEZ: readInput(input, 'JVBEZ', 'BigDecimal', BigDecimal.ZERO),
    // Merker für die Vorsorgepauschale
    // 0 = der Arbeitnehmer ist in der gesetzlichen Rentenversicherung oder einer
    // berufsständischen Versorgungseinrichtung pflichtversichert oder bei Befreiung von der
    // Versicherungspflicht freiwillig versichert; es gilt die allgemeine Beitragsbemessungsgrenze
    //
    // 1 = wenn nicht 0
    KRV: readInput(input, 'KRV', 'int', 0),
    // Kassenindividueller Zusatzbeitragssatz bei einem gesetzlich krankenversicherten Arbeitnehmer
    // in Prozent (bspw. 2,50 für 2,50 %) mit 2 Dezimalstellen.
    // Es ist der volle Zusatzbeitragssatz anzugeben. Die Aufteilung in Arbeitnehmer- und Arbeitgeber-
    // anteil erfolgt im Programmablauf.
    KVZ: readInput(input, 'KVZ', 'BigDecimal', BigDecimal.ZERO),
    // Lohnzahlungszeitraum:
    // 1 = Jahr
    // 2 = Monat
    // 3 = Woche
    // 4 = Tag
    LZZ: readInput(input, 'LZZ', 'int', 1),
    // Der als elektronisches Lohnsteuerabzugsmerkmal für den Arbeitgeber nach § 39e EStG festgestellte
    // oder in der Bescheinigung für den Lohnsteuerabzug 2026 eingetragene Freibetrag für den
    // Lohnzahlungszeitraum in Cent
    LZZFREIB: readInput(input, 'LZZFREIB', 'BigDecimal', BigDecimal.ZERO),
    // Der als elektronisches Lohnsteuerabzugsmerkmal für den Arbeitgeber nach § 39e EStG festgestellte
    // oder in der Bescheinigung für den Lohnsteuerabzug 2026 eingetragene Hinzurechnungsbetrag für den
    // Lohnzahlungszeitraum in Cent
    LZZHINZU: readInput(input, 'LZZHINZU', 'BigDecimal', BigDecimal.ZERO),
    // Nicht zu besteuernde Vorteile bei Vermögensbeteiligungen
    // (§ 19a Absatz 1 Satz 4 EStG) in Cent
    MBV: readInput(input, 'MBV', 'BigDecimal', BigDecimal.ZERO),
    // Dem Arbeitgeber mitgeteilte Beiträge des Arbeitnehmers für eine private
    // Basiskranken- bzw. Pflege-Pflichtversicherung im Sinne des
    // § 10 Absatz 1 Nummer 3 EStG in Cent; der Wert ist unabhängig vom Lohnzahlungszeitraum
    // immer als Monatsbetrag anzugeben
    PKPV: readInput(input, 'PKPV', 'BigDecimal', BigDecimal.ZERO),
    // Arbeitgeberzuschuss für eine private Basiskranken- bzw. Pflege-Pflichtversicherung im
    // Sinne des § 10 Absatz 1 Nummer 3 EStG in Cent; der Wert ist unabhängig vom
    // Lohnzahlungszeitraum immer als Monatsbetrag anzugeben
    PKPVAGZ: readInput(input, 'PKPVAGZ', 'BigDecimal', BigDecimal.ZERO),
    // Krankenversicherung:
    // 0 = gesetzlich krankenversicherte Arbeitnehmer
    // 1 = ausschließlich privat krankenversicherte Arbeitnehmer
    PKV: readInput(input, 'PKV', 'int', 0),
    // Zahl der beim Arbeitnehmer zu berücksichtigenden Beitragsabschläge in der sozialen Pflegeversicherung
    // bei mehr als einem Kind
    // 0 = kein Abschlag
    // 1 = Beitragsabschlag für das 2. Kind
    // 2 = Beitragsabschläge für das 2. und 3. Kind
    // 3 = Beitragsabschläge für 2. bis 4. Kinder
    // 4 = Beitragsabschläge für 2. bis 5. oder mehr Kinder
    PVA: readInput(input, 'PVA', 'BigDecimal', BigDecimal.ZERO),
    // 1, wenn bei der sozialen Pflegeversicherung die Besonderheiten in Sachsen zu berücksichtigen sind bzw.
    // zu berücksichtigen wären
    PVS: readInput(input, 'PVS', 'int', 0),
    // 1, wenn er der Arbeitnehmer den Zuschlag zur sozialen Pflegeversicherung
    // zu zahlen hat
    PVZ: readInput(input, 'PVZ', 'int', 0),
    // Religionsgemeinschaft des Arbeitnehmers lt. elektronischer Lohnsteuerabzugsmerkmale oder der
    // Bescheinigung für den Lohnsteuerabzug 2026 (bei keiner Religionszugehörigkeit = 0)
    R: readInput(input, 'R', 'int'),
    // Steuerpflichtiger Arbeitslohn für den Lohnzahlungszeitraum vor Berücksichtigung des
    // Versorgungsfreibetrags und des Zuschlags zum Versorgungsfreibetrag, des Altersentlastungsbetrags
    // und des als elektronisches Lohnsteuerabzugsmerkmal festgestellten oder in der Bescheinigung für
    // den Lohnsteuerabzug 2026 für den Lohnzahlungszeitraum eingetragenen Freibetrags bzw.
    // Hinzurechnungsbetrags in Cent
    RE4: readInput(input, 'RE4', 'BigDecimal', BigDecimal.ZERO),
    // Sonstige Bezüge einschließlich zu besteuernde Vorteile bei Vermögensbeteiligungen und Sterbegeld bei Versorgungsbezügen sowie
    // Kapitalauszahlungen/Abfindungen, in Cent (ggf. 0)
    SONSTB: readInput(input, 'SONSTB', 'BigDecimal', BigDecimal.ZERO),
    // In SONSTB enthaltene Entschädigungen nach § 24 Nummer 1 EStG sowie zu besteuernde Vorteile bei Vermögensbeteiligungen (§ 19a
    // Absatz 4 EStG), in Cent
    SONSTENT: readInput(input, 'SONSTENT', 'BigDecimal', BigDecimal.ZERO),
    // Sterbegeld bei Versorgungsbezügen sowie Kapitalauszahlungen/Abfindungen
    // (in SONSTB enthalten), in Cent
    STERBE: readInput(input, 'STERBE', 'BigDecimal', BigDecimal.ZERO),
    // Steuerklasse:
    // 1 = I
    // 2 = II
    // 3 = III
    // 4 = IV
    // 5 = V
    // 6 = VI
    STKL: readInput(input, 'STKL', 'int', 1),
    // In RE4 enthaltene Versorgungsbezüge in Cent (ggf. 0) ggf. unter Berücksichtigung
    // einer geänderten Bemessungsgrundlage nach  § 19 Absatz 2 Satz 10 und 11 EStG
    VBEZ: readInput(input, 'VBEZ', 'BigDecimal', BigDecimal.ZERO),
    // Versorgungsbezug im Januar 2005 bzw. für den ersten vollen Monat, wenn der
    // Versorgungsbezug erstmalig nach Januar 2005 gewährt  wurde, in Cent
    VBEZM: readInput(input, 'VBEZM', 'BigDecimal', BigDecimal.ZERO),
    // Voraussichtliche Sonderzahlungen von Versorgungsbezügen im
    // Kalenderjahr des Versorgungsbeginns bei Versorgungsempfängern
    // ohne Sterbegeld, Kapitalauszahlungen/Abfindungen in Cent
    VBEZS: readInput(input, 'VBEZS', 'BigDecimal', BigDecimal.ZERO),
    // In SONSTB enthaltene Versorgungsbezüge einschließlich Sterbegeld in Cent (ggf. 0)
    VBS: readInput(input, 'VBS', 'BigDecimal', BigDecimal.ZERO),
    // Jahr, in dem der Versorgungsbezug erstmalig gewährt wurde;
    // werden mehrere Versorgungsbezüge gezahlt, wird aus
    // Vereinfachungsgründen für die Berechnung das Jahr des ältesten
    // erstmaligen Bezugs herangezogen; auf die Möglichkeit der
    // getrennten Abrechnung verschiedenartiger Bezüge (§ 39e Absatz 5a
    // EStG) wird im Übrigen verwiesen
    VJAHR: readInput(input, 'VJAHR', 'int', 0),
    // Zahl der Freibeträge für Kinder (eine Dezimalstelle, nur bei Steuerklassen
    // I, II, III und IV)
    ZKF: readInput(input, 'ZKF', 'BigDecimal', BigDecimal.ZERO),
    // Zahl der Monate, für die Versorgungsbezüge gezahlt werden [nur
    // erforderlich bei Jahresberechnung (LZZ = 1)]
    ZMVB: readInput(input, 'ZMVB', 'int', 0),
    // AUSGABEPARAMETER
    // Bemessungsgrundlage für die Kirchenlohnsteuer in Cent
    BK: BigDecimal.ZERO,
    // Bemessungsgrundlage der sonstigen Bezüge  für die Kirchenlohnsteuer in Cent.
    // Hinweis: Negativbeträge, die aus nicht zu besteuernden Vorteilen bei
    // Vermögensbeteiligungen (§ 19a Absatz 1 Satz 4 EStG) resultieren, mindern BK
    // (maximal bis 0). Der Sonderausgabenabzug für tatsächlich erbrachte Vorsorgeaufwendungen
    // im Rahmen der Veranlagung zur Einkommensteuer bleibt unberührt.
    BKS: BigDecimal.ZERO,
    // Für den Lohnzahlungszeitraum einzubehaltende Lohnsteuer in Cent
    LSTLZZ: BigDecimal.ZERO,
    // Für den Lohnzahlungszeitraum einzubehaltender Solidaritätszuschlag
    // in Cent
    SOLZLZZ: BigDecimal.ZERO,
    // Solidaritätszuschlag für sonstige Bezüge in Cent.
    // Hinweis: Negativbeträge, die aus nicht zu besteuernden Vorteilen bei
    // Vermögensbeteiligungen (§ 19a Absatz 1 Satz 4 EStG) resultieren,
    // mindern SOLZLZZ (maximal bis 0). Der Sonderausgabenabzug für
    // tatsächlich erbrachte Vorsorgeaufwendungen im Rahmen der
    // Veranlagung zur Einkommensteuer bleibt unberührt.
    SOLZS: BigDecimal.ZERO,
    // Lohnsteuer für sonstige Bezüge in Cent
    // Hinweis: Negativbeträge, die aus nicht zu besteuernden Vorteilen bei Vermögensbeteiligungen
    // (§ 19a Absatz 1 Satz 4 EStG) resultieren, mindern LSTLZZ (maximal bis 0). Der
    // Sonderausgabenabzug für tatsächlich erbrachte Vorsorgeaufwendungen im Rahmen der
    // Veranlagung zur Einkommensteuer bleibt unberührt.
    STS: BigDecimal.ZERO,
    // AUSGABEPARAMETER DBA
    // Verbrauchter Freibetrag bei Berechnung des laufenden Arbeitslohns, in Cent
    VFRB: BigDecimal.ZERO,
    // Verbrauchter Freibetrag bei Berechnung des voraussichtlichen Jahresarbeitslohns, in Cent
    VFRBS1: BigDecimal.ZERO,
    // Verbrauchter Freibetrag bei Berechnung der sonstigen Bezüge, in Cent
    VFRBS2: BigDecimal.ZERO,
    // Für die weitergehende Berücksichtigung des Steuerfreibetrags nach dem DBA Türkei verfügbares ZVE über
    // dem Grundfreibetrag bei der Berechnung des laufenden Arbeitslohns, in Cent
    WVFRB: BigDecimal.ZERO,
    // Für die weitergehende Berücksichtigung des Steuerfreibetrags nach dem DBA Türkei verfügbares ZVE über dem Grundfreibetrag
    // bei der Berechnung des voraussichtlichen Jahresarbeitslohns, in Cent
    WVFRBO: BigDecimal.ZERO,
    // Für die weitergehende Berücksichtigung des Steuerfreibetrags nach dem DBA Türkei verfügbares ZVE
    // über dem Grundfreibetrag bei der Berechnung der sonstigen Bezüge, in Cent
    WVFRBM: BigDecimal.ZERO,
    // INTERNE FELDER
    // Altersentlastungsbetrag in Euro, Cent (2 Dezimalstellen)
    ALTE: BigDecimal.ZERO,
    // Arbeitnehmer-Pauschbetrag/Werbungskosten-Pauschbetrag in Euro
    ANP: BigDecimal.ZERO,
    // Auf den Lohnzahlungszeitraum entfallender Anteil von Jahreswerten
    // auf ganze Cent abgerundet
    ANTEIL1: BigDecimal.ZERO,
    // Beitragssatz des Arbeitnehmers zur Arbeitslosenversicherung (4 Dezimalstellen)
    AVSATZAN: BigDecimal.ZERO,
    // Beitragsbemessungsgrenze in der gesetzlichen Krankenversicherung
    // und der sozialen Pflegeversicherung in Euro
    BBGKVPV: BigDecimal.ZERO,
    // Allgemeine Beitragsbemessungsgrenze in der allgemeinen Rentenversicherung und Arbeitslosenversicherung in Euro
    BBGRVALV: BigDecimal.ZERO,
    // Bemessungsgrundlage für Altersentlastungsbetrag in Euro, Cent
    // (2 Dezimalstellen)
    BMG: BigDecimal.ZERO,
    // Differenz zwischen ST1 und ST2 in Euro
    DIFF: BigDecimal.ZERO,
    // Entlastungsbetrag für Alleinerziehende in Euro
    EFA: BigDecimal.ZERO,
    // Versorgungsfreibetrag in Euro, Cent (2 Dezimalstellen)
    FVB: BigDecimal.ZERO,
    // Versorgungsfreibetrag in Euro, Cent (2 Dezimalstellen) für die Berechnung
    // der Lohnsteuer beim sonstigen Bezug
    FVBSO: BigDecimal.ZERO,
    // Zuschlag zum Versorgungsfreibetrag in Euro
    FVBZ: BigDecimal.ZERO,
    // Zuschlag zum Versorgungsfreibetrag in Euro für die Berechnung
    // der Lohnsteuer beim sonstigen Bezug
    FVBZSO: BigDecimal.ZERO,
    // Grundfreibetrag in Euro
    GFB: BigDecimal.ZERO,
    // Maximaler Altersentlastungsbetrag in Euro
    HBALTE: BigDecimal.ZERO,
    // Maßgeblicher maximaler Versorgungsfreibetrag in Euro, Cent (2 Dezimalstellen)
    HFVB: BigDecimal.ZERO,
    // Maßgeblicher maximaler Zuschlag zum Versorgungsfreibetrag in Euro, Cent
    // (2 Dezimalstellen)
    HFVBZ: BigDecimal.ZERO,
    // Maßgeblicher maximaler Zuschlag zum Versorgungsfreibetrag in Euro, Cent (2 Dezimalstellen)
    // für die Berechnung der Lohnsteuer für den sonstigen Bezug
    HFVBZSO: BigDecimal.ZERO,
    // Zwischenfeld zu X für die Berechnung der Steuer nach § 39b
    // Absatz 2 Satz 7 EStG in Euro
    HOCH: BigDecimal.ZERO,
    // Nummer der Tabellenwerte für Versorgungsparameter
    J: 0,
    // Jahressteuer nach § 51a EStG, aus der Solidaritätszuschlag und
    // Bemessungsgrundlage für die Kirchenlohnsteuer ermittelt werden in Euro
    JBMG: BigDecimal.ZERO,
    // Auf einen Jahreslohn hochgerechneter LZZFREIB in Euro, Cent
    // (2 Dezimalstellen)
    JLFREIB: BigDecimal.ZERO,
    // Auf einen Jahreslohn hochgerechnete LZZHINZU in Euro, Cent
    // (2 Dezimalstellen)
    JLHINZU: BigDecimal.ZERO,
    // Jahreswert, dessen Anteil für einen Lohnzahlungszeitraum in
    // UPANTEIL errechnet werden soll in Cent
    JW: BigDecimal.ZERO,
    // Nummer der Tabellenwerte für Parameter bei Altersentlastungsbetrag
    K: 0,
    // Summe der Freibeträge für Kinder in Euro
    KFB: BigDecimal.ZERO,
    // Beitragssatz des Arbeitnehmers zur Krankenversicherung
    // (5 Dezimalstellen)
    KVSATZAN: BigDecimal.ZERO,
    // Kennzahl für die Einkommensteuer-Tabellenart:
    // 1 = Grundtarif
    // 2 = Splittingverfahren
    KZTAB: 0,
    // Jahreslohnsteuer in Euro
    LSTJAHR: BigDecimal.ZERO,
    // Zwischenfelder der Jahreslohnsteuer in Cent
    LSTOSO: BigDecimal.ZERO,
    LSTSO: BigDecimal.ZERO,
    // Mindeststeuer für die Steuerklassen V und VI in Euro
    MIST: BigDecimal.ZERO,
    // Auf einen Jahreswert hochgerechneter Arbeitgeberzuschuss für eine private Basiskranken-
    // bzw. Pflege-Pflichtversicherung im Sinne des § 10 Absatz 1 Nummer 3 EStG in Euro, Cent (2 Dezimalstellen)
    PKPVAGZJ: BigDecimal.ZERO,
    // Beitragssatz des Arbeitnehmers zur Pflegeversicherung (6 Dezimalstellen)
    PVSATZAN: BigDecimal.ZERO,
    // Beitragssatz des Arbeitnehmers in der allgemeinen gesetzlichen Rentenversicherung (4 Dezimalstellen)
    RVSATZAN: BigDecimal.ZERO,
    // Rechenwert in Gleitkommadarstellung
    RW: BigDecimal.ZERO,
    // Sonderausgaben-Pauschbetrag in Euro
    SAP: BigDecimal.ZERO,
    // Freigrenze für den Solidaritätszuschlag in Euro
    SOLZFREI: BigDecimal.ZERO,
    // Solidaritätszuschlag auf die Jahreslohnsteuer in Euro, Cent (2 Dezimalstellen)
    SOLZJ: BigDecimal.ZERO,
    // Zwischenwert für den Solidaritätszuschlag auf die Jahreslohnsteuer
    // in Euro, Cent (2 Dezimalstellen)
    SOLZMIN: BigDecimal.ZERO,
    // Bemessungsgrundlage des Solidaritätszuschlags zur Prüfung der Freigrenze beim Solidaritätszuschlag für sonstige Bezüge in Euro
    SOLZSBMG: BigDecimal.ZERO,
    // Zu versteuerndes Einkommen für die Ermittlung der
    // Bemessungsgrundlage des Solidaritätszuschlags zur Prüfung der
    // Freigrenze beim Solidaritätszuschlag für sonstige Bezüge in Euro,
    // Cent (2 Dezimalstellen)
    SOLZSZVE: BigDecimal.ZERO,
    // Tarifliche Einkommensteuer in Euro
    ST: BigDecimal.ZERO,
    // Tarifliche Einkommensteuer auf das 1,25-fache ZX in Euro
    ST1: BigDecimal.ZERO,
    // Tarifliche Einkommensteuer auf das 0,75-fache ZX in Euro
    ST2: BigDecimal.ZERO,
    // Bemessungsgrundlage für den Versorgungsfreibetrag in Cent
    VBEZB: BigDecimal.ZERO,
    // Bemessungsgrundlage für den Versorgungsfreibetrag in Cent für
    // den sonstigen Bezug
    VBEZBSO: BigDecimal.ZERO,
    // Zwischenfeld zu X für die Berechnung der Steuer nach § 39b
    // Absatz 2 Satz 7 EStG in Euro
    VERGL: BigDecimal.ZERO,
    // Auf den Höchstbetrag begrenzte Beiträge zur Arbeitslosenversicherung
    // einschließlich Kranken- und Pflegeversicherung in Euro, Cent (2 Dezimalstellen)
    VSPHB: BigDecimal.ZERO,
    // Vorsorgepauschale mit Teilbeträgen für die Rentenversicherung
    // sowie die gesetzliche Kranken- und soziale Pflegeversicherung nach
    // fiktiven Beträgen oder ggf. für die private Basiskrankenversicherung
    // und private Pflege-Pflichtversicherung in Euro, Cent (2 Dezimalstellen)
    VSP: BigDecimal.ZERO,
    // Vorsorgepauschale mit Teilbeträgen für die Rentenversicherung sowie auf den Höchstbetrag
    // begrenzten Teilbeträgen für die Arbeitslosen-, Kranken- und Pflegeversicherung in
    // Euro, Cent (2 Dezimalstellen)
    VSPN: BigDecimal.ZERO,
    // Teilbetrag für die Arbeitslosenversicherung bei der Berechnung der
    // Vorsorgepauschale in Euro, Cent (2 Dezimalstellen)
    VSPALV: BigDecimal.ZERO,
    // Vorsorgepauschale mit Teilbeträgen für die gesetzliche Kranken- und soziale Pflegeversicherung
    // nach fiktiven Beträgen oder ggf. für die private Basiskrankenversicherung und private
    // Pflege-Pflichtversicherung in Euro, Cent (2 Dezimalstellen)
    VSPKVPV: BigDecimal.ZERO,
    // Teilbetrag für die Rentenversicherung bei der Berechnung der Vorsorgepauschale
    // in Euro, Cent (2 Dezimalstellen)
    VSPR: BigDecimal.ZERO,
    // Erster Grenzwert in Steuerklasse V/VI in Euro
    W1STKL5: BigDecimal.ZERO,
    // Zweiter Grenzwert in Steuerklasse V/VI in Euro
    W2STKL5: BigDecimal.ZERO,
    // Dritter Grenzwert in Steuerklasse V/VI in Euro
    W3STKL5: BigDecimal.ZERO,
    // Zu versteuerndes Einkommen gem. § 32a Absatz 1 und 5 EStG in Euro, Cent
    // (2 Dezimalstellen)
    X: BigDecimal.ZERO,
    // Gem. § 32a Absatz 1 EStG (6 Dezimalstellen)
    Y: BigDecimal.ZERO,
    // Auf einen Jahreslohn hochgerechnetes RE4 in Euro, Cent (2 Dezimalstellen)
    // nach Abzug der Freibeträge nach § 39 b Absatz 2 Satz 3 und 4 EStG
    ZRE4: BigDecimal.ZERO,
    // Auf einen Jahreslohn hochgerechnetes RE4 in Euro, Cent (2 Dezimalstellen)
    ZRE4J: BigDecimal.ZERO,
    // Auf einen Jahreslohn hochgerechnetes RE4, ggf. nach Abzug der
    // Entschädigungen i.S.d. § 24 Nummer 1 EStG in Euro, Cent
    // (2 Dezimalstellen)
    ZRE4VP: BigDecimal.ZERO,
    // Zwischenfeld zu ZRE4VP für die Begrenzung auf die jeweilige
    // Beitragsbemessungsgrenze in Euro, Cent (2 Dezimalstellen)"
    ZRE4VPR: BigDecimal.ZERO,
    // Feste Tabellenfreibeträge (ohne Vorsorgepauschale) in Euro, Cent
    // (2 Dezimalstellen)
    ZTABFB: BigDecimal.ZERO,
    // Auf einen Jahreslohn hochgerechnetes VBEZ abzüglich FVB in
    // Euro, Cent (2 Dezimalstellen)
    ZVBEZ: BigDecimal.ZERO,
    // Auf einen Jahreslohn hochgerechnetes VBEZ in Euro, Cent (2 Dezimalstellen)
    ZVBEZJ: BigDecimal.ZERO,
    // Zu versteuerndes Einkommen in Euro, Cent (2 Dezimalstellen)
    ZVE: BigDecimal.ZERO,
    // Zwischenfeld zu X für die Berechnung der Steuer nach § 39b
    // Absatz 2 Satz 7 EStG in Euro
    ZX: BigDecimal.ZERO,
    // Zwischenfeld zu X für die Berechnung der Steuer nach § 39b
    // Absatz 2 Satz 7 EStG in Euro
    ZZX: BigDecimal.ZERO,
  }
  MAIN(state)
  return {
    BK: state.BK.toSafeInteger(),
    BKS: state.BKS.toSafeInteger(),
    LSTLZZ: state.LSTLZZ.toSafeInteger(),
    SOLZLZZ: state.SOLZLZZ.toSafeInteger(),
    SOLZS: state.SOLZS.toSafeInteger(),
    STS: state.STS.toSafeInteger(),
    VFRB: state.VFRB.toSafeInteger(),
    VFRBS1: state.VFRBS1.toSafeInteger(),
    VFRBS2: state.VFRBS2.toSafeInteger(),
    WVFRB: state.WVFRB.toSafeInteger(),
    WVFRBO: state.WVFRBO.toSafeInteger(),
    WVFRBM: state.WVFRBM.toSafeInteger(),
  }
}

// PROGRAMMABLAUFPLAN 2026
// Steueruung, PAP Seite 13
function MAIN(state) {
  MPARA(state)
  MRE4JL(state)
  state.VBEZBSO = BigDecimal.ZERO
  MRE4(state)
  MRE4ABZ(state)
  MBERECH(state)
  MSONST(state)
}

// Zuweisung von Werten für bestimmte Steuer- und Sozialversicherungsparameter  PAP Seite 14
function MPARA(state) {
  state.BBGRVALV = BigDecimal.valueOf(101400)
  state.AVSATZAN = BigDecimal.valueOfDouble(0.013)
  state.RVSATZAN = BigDecimal.valueOfDouble(0.093)
  state.BBGKVPV = BigDecimal.valueOf(69750)
  state.KVSATZAN = (state.KVZ.divide(ZAHL2).divide(ZAHL100)).add(BigDecimal.valueOfDouble(0.07))
  if (state.PVS === 1) {
    state.PVSATZAN = BigDecimal.valueOfDouble(0.023)
  } else {
    state.PVSATZAN = BigDecimal.valueOfDouble(0.018)
  }
  if (state.PVZ === 1) {
    state.PVSATZAN = state.PVSATZAN.add(BigDecimal.valueOfDouble(0.006))
  } else {
    state.PVSATZAN = state.PVSATZAN.subtract(state.PVA.multiply(BigDecimal.valueOfDouble(0.0025)))
  }
  state.W1STKL5 = BigDecimal.valueOf(14071)
  state.W2STKL5 = BigDecimal.valueOf(34939)
  state.W3STKL5 = BigDecimal.valueOf(222260)
  state.GFB = BigDecimal.valueOf(12348)
  state.SOLZFREI = BigDecimal.valueOf(20350)
}

// Ermittlung des Jahresarbeitslohns nach § 39 b Absatz 2 Satz 2 EStG, PAP Seite 15
function MRE4JL(state) {
  if (state.LZZ === 1) {
    state.ZRE4J = state.RE4.divide(ZAHL100, 2, BigDecimal.ROUND_DOWN)
    state.ZVBEZJ = state.VBEZ.divide(ZAHL100, 2, BigDecimal.ROUND_DOWN)
    state.JLFREIB = state.LZZFREIB.divide(ZAHL100, 2, BigDecimal.ROUND_DOWN)
    state.JLHINZU = state.LZZHINZU.divide(ZAHL100, 2, BigDecimal.ROUND_DOWN)
  } else {
    if (state.LZZ === 2) {
      state.ZRE4J = (state.RE4.multiply(ZAHL12)).divide(ZAHL100, 2, BigDecimal.ROUND_DOWN)
      state.ZVBEZJ = (state.VBEZ.multiply(ZAHL12)).divide(ZAHL100, 2, BigDecimal.ROUND_DOWN)
      state.JLFREIB = (state.LZZFREIB.multiply(ZAHL12)).divide(ZAHL100, 2, BigDecimal.ROUND_DOWN)
      state.JLHINZU = (state.LZZHINZU.multiply(ZAHL12)).divide(ZAHL100, 2, BigDecimal.ROUND_DOWN)
    } else {
      if (state.LZZ === 3) {
        state.ZRE4J = (state.RE4.multiply(ZAHL360)).divide(ZAHL700, 2, BigDecimal.ROUND_DOWN)
        state.ZVBEZJ = (state.VBEZ.multiply(ZAHL360)).divide(ZAHL700, 2, BigDecimal.ROUND_DOWN)
        state.JLFREIB = (state.LZZFREIB.multiply(ZAHL360)).divide(ZAHL700, 2, BigDecimal.ROUND_DOWN)
        state.JLHINZU = (state.LZZHINZU.multiply(ZAHL360)).divide(ZAHL700, 2, BigDecimal.ROUND_DOWN)
      } else {
        state.ZRE4J = (state.RE4.multiply(ZAHL360)).divide(ZAHL100, 2, BigDecimal.ROUND_DOWN)
        state.ZVBEZJ = (state.VBEZ.multiply(ZAHL360)).divide(ZAHL100, 2, BigDecimal.ROUND_DOWN)
        state.JLFREIB = (state.LZZFREIB.multiply(ZAHL360)).divide(ZAHL100, 2, BigDecimal.ROUND_DOWN)
        state.JLHINZU = (state.LZZHINZU.multiply(ZAHL360)).divide(ZAHL100, 2, BigDecimal.ROUND_DOWN)
      }
    }
  }
  if (state.af === 0) {
    state.f = 1
  }
}

// Freibeträge für Versorgungsbezüge, Altersentlastungsbetrag (§ 39b Absatz 2 Satz 3 EStG), PAP Seite 16
function MRE4(state) {
  if (state.ZVBEZJ.compareTo(BigDecimal.ZERO) === 0) {
    state.FVBZ = BigDecimal.ZERO
    state.FVB = BigDecimal.ZERO
    state.FVBZSO = BigDecimal.ZERO
    state.FVBSO = BigDecimal.ZERO
  } else {
    if (state.VJAHR < 2006) {
      state.J = 1
    } else {
      if (state.VJAHR < 2058) {
        state.J = state.VJAHR - 2004
      } else {
        state.J = 54
      }
    }
    if (state.LZZ === 1) {
      state.VBEZB = (state.VBEZM.multiply(BigDecimal.valueOf(state.ZMVB))).add(state.VBEZS)
      state.HFVB = TAB2[state.J].divide(ZAHL12).multiply(BigDecimal.valueOf(state.ZMVB)).setScale(0, BigDecimal.ROUND_UP)
      state.FVBZ = TAB3[state.J].divide(ZAHL12).multiply(BigDecimal.valueOf(state.ZMVB)).setScale(0, BigDecimal.ROUND_UP)
    } else {
      state.VBEZB = ((state.VBEZM.multiply(ZAHL12)).add(state.VBEZS)).setScale(2, BigDecimal.ROUND_DOWN)
      state.HFVB = TAB2[state.J]
      state.FVBZ = TAB3[state.J]
    }
    state.FVB = ((state.VBEZB.multiply(TAB1[state.J]))).divide(ZAHL100).setScale(2, BigDecimal.ROUND_UP)
    if (state.FVB.compareTo(state.HFVB) === 1) {
      state.FVB = state.HFVB
    }
    if (state.FVB.compareTo(state.ZVBEZJ) === 1) {
      state.FVB = state.ZVBEZJ
    }
    state.FVBSO = (state.FVB.add((state.VBEZBSO.multiply(TAB1[state.J])).divide(ZAHL100))).setScale(2, BigDecimal.ROUND_UP)
    if (state.FVBSO.compareTo(TAB2[state.J]) === 1) {
      state.FVBSO = TAB2[state.J]
    }
    state.HFVBZSO = (((state.VBEZB.add(state.VBEZBSO)).divide(ZAHL100)).subtract(state.FVBSO)).setScale(2, BigDecimal.ROUND_DOWN)
    state.FVBZSO = (state.FVBZ.add((state.VBEZBSO).divide(ZAHL100))).setScale(0, BigDecimal.ROUND_UP)
    if (state.FVBZSO.compareTo(state.HFVBZSO) === 1) {
      state.FVBZSO = state.HFVBZSO.setScale(0, BigDecimal.ROUND_UP)
    }
    if (state.FVBZSO.compareTo(TAB3[state.J]) === 1) {
      state.FVBZSO = TAB3[state.J]
    }
    state.HFVBZ = ((state.VBEZB.divide(ZAHL100)).subtract(state.FVB)).setScale(2, BigDecimal.ROUND_DOWN)
    if (state.FVBZ.compareTo(state.HFVBZ) === 1) {
      state.FVBZ = state.HFVBZ.setScale(0, BigDecimal.ROUND_UP)
    }
  }
  MRE4ALTE(state)
}

// Altersentlastungsbetrag (§ 39b Absatz 2 Satz 3 EStG), PAP Seite 17
function MRE4ALTE(state) {
  if (state.ALTER1 === 0) {
    state.ALTE = BigDecimal.ZERO
  } else {
    if (state.AJAHR < 2006) {
      state.K = 1
    } else {
      if (state.AJAHR < 2058) {
        state.K = state.AJAHR - 2004
      } else {
        state.K = 54
      }
    }
    state.BMG = state.ZRE4J.subtract(state.ZVBEZJ)
    state.ALTE = (state.BMG.multiply(TAB4[state.K])).setScale(0, BigDecimal.ROUND_UP)
    state.HBALTE = TAB5[state.K]
    if (state.ALTE.compareTo(state.HBALTE) === 1) {
      state.ALTE = state.HBALTE
    }
  }
}

// Ermittlung des Jahresarbeitslohns nach Abzug der Freibeträge nach § 39 b Absatz 2 Satz 3 und 4 EStG, PAP Seite 20
function MRE4ABZ(state) {
  state.ZRE4 = (state.ZRE4J.subtract(state.FVB).subtract(state.ALTE).subtract(state.JLFREIB).add(state.JLHINZU)).setScale(2, BigDecimal.ROUND_DOWN)
  if (state.ZRE4.compareTo(BigDecimal.ZERO) === (-1)) {
    state.ZRE4 = BigDecimal.ZERO
  }
  state.ZRE4VP = state.ZRE4J
  state.ZVBEZ = state.ZVBEZJ.subtract(state.FVB).setScale(2, BigDecimal.ROUND_DOWN)
  if (state.ZVBEZ.compareTo(BigDecimal.ZERO) === (-1)) {
    state.ZVBEZ = BigDecimal.ZERO
  }
}

// Berechnung fuer laufende Lohnzahlungszeitraueme Seite 21
function MBERECH(state) {
  MZTABFB(state)
  state.VFRB = ((state.ANP.add(state.FVB.add(state.FVBZ))).multiply(ZAHL100)).setScale(0, BigDecimal.ROUND_DOWN)
  MLSTJAHR(state)
  state.WVFRB = ((state.ZVE.subtract(state.GFB)).multiply(ZAHL100)).setScale(0, BigDecimal.ROUND_DOWN)
  if (state.WVFRB.compareTo(BigDecimal.ZERO) === (-1)) {
    state.WVFRB = BigDecimal.ZERO
  }
  state.LSTJAHR = (state.ST.multiply(BigDecimal.valueOfDouble(state.f))).setScale(0, BigDecimal.ROUND_DOWN)
  UPLSTLZZ(state)
  if (state.ZKF.compareTo(BigDecimal.ZERO) === 1) {
    state.ZTABFB = state.ZTABFB.add(state.KFB)
    MRE4ABZ(state)
    MLSTJAHR(state)
    state.JBMG = (state.ST.multiply(BigDecimal.valueOfDouble(state.f))).setScale(0, BigDecimal.ROUND_DOWN)
  } else {
    state.JBMG = state.LSTJAHR
  }
  MSOLZ(state)
}

// Ermittlung der festen Tabellenfreibeträge (ohne Vorsorgepauschale), PAP Seite 22
function MZTABFB(state) {
  state.ANP = BigDecimal.ZERO
  if (state.ZVBEZ.compareTo(BigDecimal.ZERO) >= 0 && state.ZVBEZ.compareTo(state.FVBZ) === (-1)) {
    state.FVBZ = BigDecimal.valueOf(state.ZVBEZ.longValue())
  }
  if (state.STKL < 6) {
    if (state.ZVBEZ.compareTo(BigDecimal.ZERO) === 1) {
      if ((state.ZVBEZ.subtract(state.FVBZ)).compareTo(BigDecimal.valueOf(102)) === (-1)) {
        state.ANP = (state.ZVBEZ.subtract(state.FVBZ)).setScale(0, BigDecimal.ROUND_UP)
      } else {
        state.ANP = BigDecimal.valueOf(102)
      }
    }
  } else {
    state.FVBZ = BigDecimal.ZERO
    state.FVBZSO = BigDecimal.ZERO
  }
  if (state.STKL < 6) {
    if (state.ZRE4.compareTo(state.ZVBEZ) === 1) {
      if (state.ZRE4.subtract(state.ZVBEZ).compareTo(BigDecimal.valueOf(1230)) === (-1)) {
        state.ANP = state.ANP.add(state.ZRE4).subtract(state.ZVBEZ).setScale(0, BigDecimal.ROUND_UP)
      } else {
        state.ANP = state.ANP.add(BigDecimal.valueOf(1230))
      }
    }
  }
  state.KZTAB = 1
  if (state.STKL === 1) {
    state.SAP = BigDecimal.valueOf(36)
    state.KFB = (state.ZKF.multiply(BigDecimal.valueOf(9756))).setScale(0, BigDecimal.ROUND_DOWN)
  } else {
    if (state.STKL === 2) {
      state.EFA = BigDecimal.valueOf(4260)
      state.SAP = BigDecimal.valueOf(36)
      state.KFB = (state.ZKF.multiply(BigDecimal.valueOf(9756))).setScale(0, BigDecimal.ROUND_DOWN)
    } else {
      if (state.STKL === 3) {
        state.KZTAB = 2
        state.SAP = BigDecimal.valueOf(36)
        state.KFB = (state.ZKF.multiply(BigDecimal.valueOf(9756))).setScale(0, BigDecimal.ROUND_DOWN)
      } else {
        if (state.STKL === 4) {
          state.SAP = BigDecimal.valueOf(36)
          state.KFB = (state.ZKF.multiply(BigDecimal.valueOf(4878))).setScale(0, BigDecimal.ROUND_DOWN)
        } else {
          if (state.STKL === 5) {
            state.SAP = BigDecimal.valueOf(36)
            state.KFB = BigDecimal.ZERO
          } else {
            state.KFB = BigDecimal.ZERO
          }
        }
      }
    }
  }
  state.ZTABFB = (state.EFA.add(state.ANP).add(state.SAP).add(state.FVBZ)).setScale(2, BigDecimal.ROUND_DOWN)
}

// Ermittlung Jahreslohnsteuer, PAP Seite 23
function MLSTJAHR(state) {
  UPEVP(state)
  state.ZVE = state.ZRE4.subtract(state.ZTABFB).subtract(state.VSP)
  UPMLST(state)
}

// PAP Seite 24
function UPLSTLZZ(state) {
  state.JW = state.LSTJAHR.multiply(ZAHL100)
  UPANTEIL(state)
  state.LSTLZZ = state.ANTEIL1
}

// PAP Seite 25
function UPMLST(state) {
  if (state.ZVE.compareTo(ZAHL1) === (-1)) {
    state.ZVE = BigDecimal.ZERO
    state.X = BigDecimal.ZERO
  } else {
    state.X = (state.ZVE.divide(BigDecimal.valueOf(state.KZTAB))).setScale(0, BigDecimal.ROUND_DOWN)
  }
  if (state.STKL < 5) {
    UPTAB26(state)
  } else {
    MST5_6(state)
  }
}

// Vorsorgepauschale (§ 39b Absatz 2 Satz 5 Nummer 3 EStG) PAP Seite 26
function UPEVP(state) {
  if (state.KRV === 1) {
    state.VSPR = BigDecimal.ZERO
  } else {
    if (state.ZRE4VP.compareTo(state.BBGRVALV) === 1) {
      state.ZRE4VPR = state.BBGRVALV
    } else {
      state.ZRE4VPR = state.ZRE4VP
    }
    state.VSPR = (state.ZRE4VPR.multiply(state.RVSATZAN)).setScale(2, BigDecimal.ROUND_DOWN)
  }
  MVSPKVPV(state)
  if (state.ALV === 1) {
    // NOP
  } else {
    if (state.STKL === 6) {
      // NOP
    } else {
      MVSPHB(state)
    }
  }
}

// Vorsorgepauschale (§ 39b Absatz 2 Satz 5 Nummer 3 Buchstaben b bis d EStG), PAP Seite 27
function MVSPKVPV(state) {
  if (state.ZRE4VP.compareTo(state.BBGKVPV) === 1) {
    state.ZRE4VPR = state.BBGKVPV
  } else {
    state.ZRE4VPR = state.ZRE4VP
  }
  if (state.PKV > 0) {
    if (state.STKL === 6) {
      state.VSPKVPV = BigDecimal.ZERO
    } else {
      state.PKPVAGZJ = state.PKPVAGZ.multiply(ZAHL12).divide(ZAHL100).setScale(2, BigDecimal.ROUND_DOWN)
      state.VSPKVPV = state.PKPV.multiply(ZAHL12).divide(ZAHL100).setScale(2, BigDecimal.ROUND_DOWN)
      state.VSPKVPV = state.VSPKVPV.subtract(state.PKPVAGZJ)
      if (state.VSPKVPV.compareTo(BigDecimal.ZERO) === (-1)) {
        state.VSPKVPV = BigDecimal.ZERO
      }
    }
  } else {
    state.VSPKVPV = state.ZRE4VPR.multiply(state.KVSATZAN.add(state.PVSATZAN)).setScale(2, BigDecimal.ROUND_DOWN)
  }
  state.VSP = state.VSPKVPV.add(state.VSPR).setScale(0, BigDecimal.ROUND_UP)
}

// Höchstbetragsberechnung zur Arbeitslosenversicherung (§ 39b Absatz 2 Satz 5 Nummer 3 Buchstabe e EStG), PAP Seite 28
function MVSPHB(state) {
  if (state.ZRE4VP.compareTo(state.BBGRVALV) === 1) {
    state.ZRE4VPR = state.BBGRVALV
  } else {
    state.ZRE4VPR = state.ZRE4VP
  }
  state.VSPALV = state.AVSATZAN.multiply(state.ZRE4VPR).setScale(2, BigDecimal.ROUND_DOWN)
  state.VSPHB = state.VSPALV.add(state.VSPKVPV).setScale(2, BigDecimal.ROUND_DOWN)
  if (state.VSPHB.compareTo(BigDecimal.valueOf(1900)) === 1) {
    state.VSPHB = BigDecimal.valueOf(1900)
  }
  state.VSPN = state.VSPR.add(state.VSPHB).setScale(0, BigDecimal.ROUND_UP)
  if (state.VSPN.compareTo(state.VSP) === 1) {
    state.VSP = state.VSPN
  }
}

// Lohnsteuer fuer die Steuerklassen V und VI (§ 39b Absatz 2 Satz 7 EStG), PAP Seite 29
function MST5_6(state) {
  state.ZZX = state.X
  if (state.ZZX.compareTo(state.W2STKL5) === 1) {
    state.ZX = state.W2STKL5
    UP5_6(state)
    if (state.ZZX.compareTo(state.W3STKL5) === 1) {
      state.ST = (state.ST.add((state.W3STKL5.subtract(state.W2STKL5)).multiply(BigDecimal.valueOfDouble(0.42)))).setScale(0, BigDecimal.ROUND_DOWN)
      state.ST = (state.ST.add((state.ZZX.subtract(state.W3STKL5)).multiply(BigDecimal.valueOfDouble(0.45)))).setScale(0, BigDecimal.ROUND_DOWN)
    } else {
      state.ST = (state.ST.add((state.ZZX.subtract(state.W2STKL5)).multiply(BigDecimal.valueOfDouble(0.42)))).setScale(0, BigDecimal.ROUND_DOWN)
    }
  } else {
    state.ZX = state.ZZX
    UP5_6(state)
    if (state.ZZX.compareTo(state.W1STKL5) === 1) {
      state.VERGL = state.ST
      state.ZX = state.W1STKL5
      UP5_6(state)
      state.HOCH = (state.ST.add((state.ZZX.subtract(state.W1STKL5)).multiply(BigDecimal.valueOfDouble(0.42)))).setScale(0, BigDecimal.ROUND_DOWN)
      if (state.HOCH.compareTo(state.VERGL) === (-1)) {
        state.ST = state.HOCH
      } else {
        state.ST = state.VERGL
      }
    }
  }
}

// Unterprogramm zur Lohnsteuer fuer die Steuerklassen V und VI (§ 39b Absatz 2 Satz 7 EStG), PAP Seite 30
function UP5_6(state) {
  state.X = (state.ZX.multiply(BigDecimal.valueOfDouble(1.25))).setScale(0, BigDecimal.ROUND_DOWN)
  UPTAB26(state)
  state.ST1 = state.ST
  state.X = (state.ZX.multiply(BigDecimal.valueOfDouble(0.75))).setScale(0, BigDecimal.ROUND_DOWN)
  UPTAB26(state)
  state.ST2 = state.ST
  state.DIFF = (state.ST1.subtract(state.ST2)).multiply(ZAHL2)
  state.MIST = (state.ZX.multiply(BigDecimal.valueOfDouble(0.14))).setScale(0, BigDecimal.ROUND_DOWN)
  if (state.MIST.compareTo(state.DIFF) === 1) {
    state.ST = state.MIST
  } else {
    state.ST = state.DIFF
  }
}

// Solidaritätszuschlag, PAP Seite 31
function MSOLZ(state) {
  state.SOLZFREI = (state.SOLZFREI.multiply(BigDecimal.valueOf(state.KZTAB)))
  if (state.JBMG.compareTo(state.SOLZFREI) === 1) {
    state.SOLZJ = (state.JBMG.multiply(BigDecimal.valueOfDouble(5.5))).divide(ZAHL100).setScale(2, BigDecimal.ROUND_DOWN)
    state.SOLZMIN = (state.JBMG.subtract(state.SOLZFREI)).multiply(BigDecimal.valueOfDouble(11.9)).divide(ZAHL100).setScale(2, BigDecimal.ROUND_DOWN)
    if (state.SOLZMIN.compareTo(state.SOLZJ) === (-1)) {
      state.SOLZJ = state.SOLZMIN
    }
    state.JW = state.SOLZJ.multiply(ZAHL100).setScale(0, BigDecimal.ROUND_DOWN)
    UPANTEIL(state)
    state.SOLZLZZ = state.ANTEIL1
  } else {
    state.SOLZLZZ = BigDecimal.ZERO
  }
  if (state.R > 0) {
    state.JW = state.JBMG.multiply(ZAHL100)
    UPANTEIL(state)
    state.BK = state.ANTEIL1
  } else {
    state.BK = BigDecimal.ZERO
  }
}

// Anteil von Jahresbeträgen fuer einen LZZ (§ 39b Absatz 2 Satz 9 EStG), PAP Seite 32
function UPANTEIL(state) {
  if (state.LZZ === 1) {
    state.ANTEIL1 = state.JW
  } else {
    if (state.LZZ === 2) {
      state.ANTEIL1 = state.JW.divide(ZAHL12, 0, BigDecimal.ROUND_DOWN)
    } else {
      if (state.LZZ === 3) {
        state.ANTEIL1 = (state.JW.multiply(ZAHL7)).divide(ZAHL360, 0, BigDecimal.ROUND_DOWN)
      } else {
        state.ANTEIL1 = state.JW.divide(ZAHL360, 0, BigDecimal.ROUND_DOWN)
      }
    }
  }
}

// Berechnung sonstiger Bezüge nach § 39b Absatz 3 Sätze 1 bis 8 EStG, PAP Seite 33
function MSONST(state) {
  state.LZZ = 1
  if (state.ZMVB === 0) {
    state.ZMVB = 12
  }
  if (state.SONSTB.compareTo(BigDecimal.ZERO) === 0 && state.MBV.compareTo(BigDecimal.ZERO) === 0) {
    state.LSTSO = BigDecimal.ZERO
    state.STS = BigDecimal.ZERO
    state.SOLZS = BigDecimal.ZERO
    state.BKS = BigDecimal.ZERO
  } else {
    MOSONST(state)
    state.ZRE4J = ((state.JRE4.add(state.SONSTB)).divide(ZAHL100)).setScale(2, BigDecimal.ROUND_DOWN)
    state.ZVBEZJ = ((state.JVBEZ.add(state.VBS)).divide(ZAHL100)).setScale(2, BigDecimal.ROUND_DOWN)
    state.VBEZBSO = state.STERBE
    MRE4SONST(state)
    MLSTJAHR(state)
    state.WVFRBM = (state.ZVE.subtract(state.GFB)).multiply(ZAHL100).setScale(2, BigDecimal.ROUND_DOWN)
    // WVFRBM < 0
    if (state.WVFRBM.compareTo(BigDecimal.ZERO) === (-1)) {
      state.WVFRBM = BigDecimal.ZERO
    }
    state.LSTSO = state.ST.multiply(ZAHL100)
    // lt. PAP:  "Hinweis: negative Zahlen werden nach ihrem Betrag gerundet!"
    // Fallunterscheidung bzgl. negativer Zahlen nicht nötig, da die Java-Klasse BigDecimal.ROUND_DOWN
    // die Ziffer und nicht die Zahl abrundet, also aus -4.5 wird -4 und aus 4.5 wird 4
    state.STS = state.LSTSO.subtract(state.LSTOSO).multiply(BigDecimal.valueOfDouble(state.f)).divide(ZAHL100, 0, BigDecimal.ROUND_DOWN).multiply(ZAHL100)
    STSMIN(state)
  }
}

// PAP Seite 34
function STSMIN(state) {
  if (state.STS.compareTo(BigDecimal.ZERO) === (-1)) {
    if (state.MBV.compareTo(BigDecimal.ZERO) === 0) {
      // NOP
    } else {
      state.LSTLZZ = state.LSTLZZ.add(state.STS)
      if (state.LSTLZZ.compareTo(BigDecimal.ZERO) === (-1)) {
        state.LSTLZZ = BigDecimal.ZERO
      }
      state.SOLZLZZ = state.SOLZLZZ.add(state.STS.multiply(BigDecimal.valueOfDouble(5.5).divide(ZAHL100))).setScale(0, BigDecimal.ROUND_DOWN)
      if (state.SOLZLZZ.compareTo(BigDecimal.ZERO) === (-1)) {
        state.SOLZLZZ = BigDecimal.ZERO
      }
      state.BK = state.BK.add(state.STS)
      if (state.BK.compareTo(BigDecimal.ZERO) === (-1)) {
        state.BK = BigDecimal.ZERO
      }
    }
    state.STS = BigDecimal.ZERO
    state.SOLZS = BigDecimal.ZERO
  } else {
    MSOLZSTS(state)
  }
  if (state.R > 0) {
    state.BKS = state.STS
  } else {
    state.BKS = BigDecimal.ZERO
  }
}

// Berechnung des SolZ auf sonstige Bezüge, PAP Seite 35
function MSOLZSTS(state) {
  if (state.ZKF.compareTo(BigDecimal.ZERO) === 1) {
    state.SOLZSZVE = state.ZVE.subtract(state.KFB)
  } else {
    state.SOLZSZVE = state.ZVE
  }
  if (state.SOLZSZVE.compareTo(BigDecimal.ONE) === (-1)) {
    state.SOLZSZVE = BigDecimal.ZERO
    state.X = BigDecimal.ZERO
  } else {
    state.X = state.SOLZSZVE.divide(BigDecimal.valueOf(state.KZTAB), 0, BigDecimal.ROUND_DOWN)
  }
  if (state.STKL < 5) {
    UPTAB26(state)
  } else {
    MST5_6(state)
  }
  state.SOLZSBMG = state.ST.multiply(BigDecimal.valueOfDouble(state.f)).setScale(0, BigDecimal.ROUND_DOWN)
  if (state.SOLZSBMG.compareTo(state.SOLZFREI) === 1) {
    state.SOLZS = state.STS.multiply(BigDecimal.valueOfDouble(5.5)).divide(ZAHL100, 0, BigDecimal.ROUND_DOWN)
  } else {
    state.SOLZS = BigDecimal.ZERO
  }
}

// Sonderberechnung ohne sonstige Bezüge für Berechnung bei sonstigen Bezügen, PAP Seite 36
function MOSONST(state) {
  state.ZRE4J = (state.JRE4.divide(ZAHL100)).setScale(2, BigDecimal.ROUND_DOWN)
  state.ZVBEZJ = (state.JVBEZ.divide(ZAHL100)).setScale(2, BigDecimal.ROUND_DOWN)
  state.JLFREIB = state.JFREIB.divide(ZAHL100, 2, BigDecimal.ROUND_DOWN)
  state.JLHINZU = state.JHINZU.divide(ZAHL100, 2, BigDecimal.ROUND_DOWN)
  MRE4(state)
  MRE4ABZ(state)
  state.ZRE4VP = state.ZRE4VP.subtract(state.JRE4ENT.divide(ZAHL100))
  MZTABFB(state)
  state.VFRBS1 = ((state.ANP.add(state.FVB.add(state.FVBZ))).multiply(ZAHL100)).setScale(2, BigDecimal.ROUND_DOWN)
  MLSTJAHR(state)
  state.WVFRBO = ((state.ZVE.subtract(state.GFB)).multiply(ZAHL100)).setScale(2, BigDecimal.ROUND_DOWN)
  if (state.WVFRBO.compareTo(BigDecimal.ZERO) === (-1)) {
    state.WVFRBO = BigDecimal.ZERO
  }
  state.LSTOSO = state.ST.multiply(ZAHL100)
}

// Sonderberechnung mit sonstigen Bezüge für Berechnung bei sonstigen Bezügen, PAP Seite 37
function MRE4SONST(state) {
  MRE4(state)
  state.FVB = state.FVBSO
  MRE4ABZ(state)
  state.ZRE4VP = state.ZRE4VP.add(state.MBV.divide(ZAHL100)).subtract(state.JRE4ENT.divide(ZAHL100)).subtract(state.SONSTENT.divide(ZAHL100))
  state.FVBZ = state.FVBZSO
  MZTABFB(state)
  state.VFRBS2 = ((((state.ANP.add(state.FVB).add(state.FVBZ))).multiply(ZAHL100))).subtract(state.VFRBS1)
}

// Tarifliche Einkommensteuer §32a EStG, PAP Seite 38
function UPTAB26(state) {
  if (state.X.compareTo(state.GFB.add(ZAHL1)) === (-1)) {
    state.ST = BigDecimal.ZERO
  } else {
    if (state.X.compareTo(BigDecimal.valueOf(17800)) === (-1)) {
      state.Y = (state.X.subtract(state.GFB)).divide(ZAHL10000, 6, BigDecimal.ROUND_DOWN)
      state.RW = state.Y.multiply(BigDecimal.valueOfDouble(914.51))
      state.RW = state.RW.add(BigDecimal.valueOf(1400))
      state.ST = (state.RW.multiply(state.Y)).setScale(0, BigDecimal.ROUND_DOWN)
    } else {
      if (state.X.compareTo(BigDecimal.valueOf(69879)) === (-1)) {
        state.Y = (state.X.subtract(BigDecimal.valueOf(17799))).divide(ZAHL10000, 6, BigDecimal.ROUND_DOWN)
        state.RW = state.Y.multiply(BigDecimal.valueOfDouble(173.1))
        state.RW = state.RW.add(BigDecimal.valueOf(2397))
        state.RW = state.RW.multiply(state.Y)
        state.ST = (state.RW.add(BigDecimal.valueOfDouble(1034.87))).setScale(0, BigDecimal.ROUND_DOWN)
      } else {
        if (state.X.compareTo(BigDecimal.valueOf(277826)) === (-1)) {
          state.ST = ((state.X.multiply(BigDecimal.valueOfDouble(0.42))).subtract(BigDecimal.valueOfDouble(11135.63))).setScale(0, BigDecimal.ROUND_DOWN)
        } else {
          state.ST = ((state.X.multiply(BigDecimal.valueOfDouble(0.45))).subtract(BigDecimal.valueOfDouble(19470.38))).setScale(0, BigDecimal.ROUND_DOWN)
        }
      }
    }
  }
  state.ST = state.ST.multiply(BigDecimal.valueOf(state.KZTAB))
}

module.exports = { lohnsteuer2026 }

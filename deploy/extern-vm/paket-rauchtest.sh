#!/usr/bin/env bash
# Rauchtest des Pakets der VM-App (CI-Job `extern-vm-paket`, Design §2.2): entpackt es wie die VM
# (nur das Paket, kein node_modules des Repos), startet vm.js mit Temp-DB, Testschlüsseln und Port
# aus dem Dienst-Aufbau und prüft:
#   - `vm.js --migrieren` läuft und ist beim zweiten Mal ein No-op (Exit 0)
#   - GET /gesund -> 200 mit ok:true
#   - GET /api/extern/oeffentlich/sortiment -> 503 nicht_bereit (noch kein Sortiment der Box)
#   - signiertes POST /api/sync/v1/hallo -> 200, Antwort trägt X-Bakery-Instanz + gültige Signatur
#   - ein unsigniertes hallo -> 401
#   - mit --ohne-netz (Linux, sudo): all das in einem leeren Netz-Namensraum (nur Loopback). Dann
#     ist bewiesen, dass beim Start nichts aus dem Netz nachgeladen wird.
#
#   bash deploy/extern-vm/paket-rauchtest.sh <bakery-extern-<sha>-linux-x64.tar.gz> [--ohne-netz]
#
# Läuft aus dem Repo (nutzt apps/bakery-api/src/services/extern-sync.core.js zum Signieren, damit
# Box und Test dieselbe Umsetzung haben).
#
# ANNAHME (Schnittstelle zu T2): vm.js liest die Schlüsseldateien der Box (box.pub) aus dem Ordner
# $EXTERN_KEY_DIR (Vorgabe /etc/bakery-extern) und die Geheimnisse aus $CREDENTIALS_DIRECTORY
# (jwt-secret, vm-sync-key), Einstellungen aus PORT, DB_PATH, MEDIEN_DIR, EXTERN_BASIS_URL, PARTNER.
set -euo pipefail
REPO="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
PAKET="${1:-}"
[ -f "$PAKET" ] || { echo "Aufruf: $0 <paket.tar.gz> [--ohne-netz]" >&2; exit 2; }
PAKET="$(cd "$(dirname "$PAKET")" && pwd)/$(basename "$PAKET")"

if [ "${2:-}" = "--ohne-netz" ] && [ -z "${RAUCHTEST_IM_LEEREN_NETZ:-}" ]; then
  if ! command -v unshare >/dev/null 2>&1 || ! command -v ip >/dev/null 2>&1; then echo "FEHLER: --ohne-netz braucht unshare und ip (Linux)" >&2; exit 1; fi
  NODE_BIN="$(command -v node)"
  # Leerer Netz-Namensraum, nur Loopback. Jede ausgehende Verbindung scheitert.
  # (die erneute Ausführung bekommt "--isoliert" als 2. und den Pfad zu node als 3. Argument)
  exec sudo -E env "PATH=$PATH" RAUCHTEST_IM_LEEREN_NETZ=1 unshare --net -- bash -c \
    'ip link set lo up && exec "$0" "$@"' "$0" "$PAKET" --isoliert "$NODE_BIN"
fi

WORK="$(mktemp -d "${TMPDIR:-/tmp}/bakery-extern-rauch.XXXXXX")"
PID=""
cleanup() {
  [ -z "$PID" ] || kill "$PID" 2>/dev/null || true
  [ -z "$PID" ] || wait "$PID" 2>/dev/null || true
  rm -rf "$WORK"
}
trap cleanup EXIT
fail() { echo "✗ $*" >&2; [ -f "$WORK/server.log" ] && sed 's/^/    | /' "$WORK/server.log" | tail -n 25 >&2; exit 1; }

mkdir -p "$WORK/rel" "$WORK/cred" "$WORK/etc" "$WORK/medien"
tar -xzf "$PAKET" -C "$WORK/rel"
for f in vm.js migrations-vm node_modules/sqlite3 VERSION; do [ -e "$WORK/rel/$f" ] || fail "Paket unvollständig: $f fehlt"; done
echo "✓ Paket entpackt ($(cat "$WORK/rel/VERSION"))"

# Testschlüssel (nur für diesen Lauf)
node -e '
const c = require("crypto"), fs = require("fs"), w = process.argv[1]
const box = c.generateKeyPairSync("ed25519"), vm = c.generateKeyPairSync("ed25519")
fs.writeFileSync(w + "/etc/box.pub", box.publicKey.export({ type: "spki", format: "pem" }))
fs.writeFileSync(w + "/box.key", box.privateKey.export({ type: "pkcs8", format: "pem" }), { mode: 0o600 })
fs.writeFileSync(w + "/vm.pub", vm.publicKey.export({ type: "spki", format: "pem" }))
fs.writeFileSync(w + "/cred/vm-sync-key", vm.privateKey.export({ type: "pkcs8", format: "pem" }), { mode: 0o600 })
fs.writeFileSync(w + "/cred/jwt-secret", c.randomBytes(64).toString("base64url"), { mode: 0o600 })
' "$WORK"

PORT="${RAUCHTEST_PORT:-5010}"
export NODE_ENV=production PORT DB_PATH="$WORK/extern.db" MEDIEN_DIR="$WORK/medien" \
  EXTERN_BASIS_URL=https://api.example.test MEDIEN_MAX_MB=64 BOX_STILL_MIN=15 SNAPSHOT_MAX_ALTER_TAGE=7 PARTNER=aus \
  CREDENTIALS_DIRECTORY="$WORK/cred" EXTERN_KEY_DIR="$WORK/etc"
# NODE_PATH und das Arbeitsverzeichnis des Repos bleiben draußen: nur das Paket zählt.
cd "$WORK/rel"
NODE="${3:-node}"

"$NODE" vm.js --migrieren >"$WORK/migr1.log" 2>&1 || { cat "$WORK/migr1.log" >&2; fail "vm.js --migrieren schlägt fehl"; }
"$NODE" vm.js --migrieren >"$WORK/migr2.log" 2>&1 || { cat "$WORK/migr2.log" >&2; fail "zweites --migrieren schlägt fehl (nicht idempotent)"; }
echo "✓ Migration läuft, zweiter Lauf ohne Fehler"

"$NODE" --enable-source-maps vm.js >"$WORK/server.log" 2>&1 &
PID=$!
ok=0
for _ in $(seq 1 100); do
  if curl -fsS -m 2 "http://127.0.0.1:$PORT/gesund" 2>/dev/null | grep -Eq '"ok"[[:space:]]*:[[:space:]]*true'; then ok=1; break; fi
  kill -0 "$PID" 2>/dev/null || fail "vm.js ist beendet, bevor /gesund antwortet"
  sleep 0.3
done
[ "$ok" = 1 ] || fail "/gesund wird nicht grün"
echo "✓ /gesund grün"

c="$(curl -s -m 5 -o "$WORK/s.json" -w '%{http_code}' "http://127.0.0.1:$PORT/api/extern/oeffentlich/sortiment")"
if [ "$c" != 503 ] || ! grep -q 'nicht_bereit' "$WORK/s.json"; then fail "/api/extern/oeffentlich/sortiment: erwartet 503 nicht_bereit, war $c"; fi
echo "✓ Sortiment ohne Box: 503 nicht_bereit"

# Signiertes hallo mit dem Testschlüssel der Box; Antwort der VM prüfen.
node - "$REPO" "$WORK" "$PORT" <<'JS' || fail "signiertes hallo schlägt fehl"
const [repo, w, port] = process.argv.slice(2)
const fs = require('fs'), c = require('crypto')
const core = require(repo + '/apps/bakery-api/src/services/extern-sync.core.js')
const boxKey = core.ladeSchluessel(fs.readFileSync(w + '/box.key', 'utf8'), 'private')
const vmPub = core.ladeSchluessel(fs.readFileSync(w + '/vm.pub', 'utf8'), 'public')
const body = JSON.stringify({ client: 'box' })
const inhalt = c.createHash('sha256').update(body).digest('hex')
async function post(signiert) {
  const zeit = Math.floor(Date.now() / 1000)
  const nonce = c.randomBytes(16).toString('base64url')
  const pfad = '/api/sync/v1/hallo'
  const text = core.signaturText('anfrage', { methode: 'POST', pfad, zeit, nonce, inhalt })
  const h = { 'content-type': 'application/json', 'x-bakery-zeit': String(zeit), 'x-bakery-nonce': nonce, 'x-bakery-inhalt': inhalt,
    'x-bakery-signatur': signiert ? core.signiere(boxKey, text) : 'A'.repeat(86) }
  const r = await fetch('http://127.0.0.1:' + port + pfad, { method: 'POST', headers: h, body })
  return { r, nonce, bytes: Buffer.from(await r.arrayBuffer()) }
}
;(async () => {
  const ok = await post(true)
  if (ok.r.status !== 200) throw new Error('hallo: ' + ok.r.status)
  const headers = {}
  ok.r.headers.forEach((v, k) => { headers[k] = v })
  const pr = core.pruefeAntwort({ headers, status: 200, nonce: ok.nonce, bodyBytes: ok.bytes, schluessel: [vmPub] })
  if (!pr.ok) throw new Error('Antwortsignatur der VM ungültig')
  const bad = await post(false)
  if (bad.r.status !== 401) throw new Error('unsigniertes hallo: ' + bad.r.status + ' statt 401')
})().catch((e) => { console.error(e.message); process.exit(1) })
JS
echo "✓ signiertes hallo -> 200 mit gültiger Antwortsignatur; unsigniert -> 401"
kill "$PID" 2>/dev/null || true
wait "$PID" 2>/dev/null || true
PID=""
echo "✓ Rauchtest bestanden"

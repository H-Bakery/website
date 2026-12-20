#!/usr/bin/env bash
# run-tests.sh - lokale Tests der Box-Skripte (läuft auf macOS und Linux, ohne
# root, ohne systemd, ohne Netz). Alle Daten sind synthetisch und liegen in
# einem Temp-Verzeichnis.
#
#   deploy/tests/run-tests.sh
#
# Umgebung:
#   TEST_TMP        Arbeitsverzeichnis (Vorgabe: mktemp -d, wird am Ende gelöscht;
#                   KEEP_TEST_TMP=1 behält es zur Fehlersuche)
#   TEST_PORT_BASE  fünf Ports ab hier: API-Stub, Verwaltungs-Stub, Telegram-Stub
#                   (davor die GitHub-Attrappe), zwei garantiert geschlossene (Vorgabe 5120)
#   TEST_PID_DIR    wohin die PID-Dateien der Stubs geschrieben werden
#
# Nicht abgedeckt (braucht die Box): install.sh (nur caddy_mode aus lib.sh),
# systemd-Units, Caddy selbst, restic gegen ein echtes Repository, npm ci/Build
# im Release, GitHub (hq-token.sh läuft gegen tests/fake_github_app.mjs).
set -uo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
SCRIPTS="$(cd "$HERE/../scripts" && pwd)"
REPO_ROOT="$(cd "$HERE/../.." && pwd)"

CREATED_TMP=0
if [ -z "${TEST_TMP:-}" ]; then
  TEST_TMP="$(mktemp -d "${TMPDIR:-/tmp}/bakery-deploy-tests.XXXXXX")"
  CREATED_TMP=1
fi
TEST_PID_DIR="${TEST_PID_DIR:-$TEST_TMP}"
BASE="${TEST_PORT_BASE:-5120}"
P_API=$BASE
P_MGMT=$((BASE + 1))
P_TG=$((BASE + 2))
P_CLOSED=$((BASE + 3))
P_CLOSED2=$((BASE + 4))
# Nach dem Test "Telegram nicht erreichbar" wird P_CLOSED2 zum HTTPS-Stub.
P_TLS=$P_CLOSED2

mkdir -p "$TEST_TMP" "$TEST_PID_DIR"
pass=0
fail=0
STUB_PIDS=""

cleanup() {
  local pid
  for pid in $STUB_PIDS; do
    kill "$pid" 2>/dev/null || true
  done
  STUB_PIDS=""
  rm -f "$TEST_PID_DIR"/stub-*.pid
  if [ "$CREATED_TMP" -eq 1 ] && [ "${KEEP_TEST_TMP:-0}" != "1" ] && [ -d "$TEST_TMP" ]; then
    rm -rf "$TEST_TMP"
  fi
}
# Auch bei Abbruch (Strg-C, SIGPIPE durch `| head`) Stubs beenden und aufräumen.
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
trap 'exit 129' HUP
trap 'exit 141' PIPE

ok() {
  pass=$((pass + 1))
  printf '  ok    %s\n' "$1"
}

nok() {
  fail=$((fail + 1))
  printf '  FAIL  %s\n' "$1"
  if [ -n "${2:-}" ] && [ -f "$2" ]; then
    sed 's/^/        | /' "$2" | tail -n 15
  fi
}

# expect CODE NAME CMD... - führt CMD aus, Ausgabe nach $TEST_TMP/last.log
expect() {
  local want="$1" name="$2"
  shift 2
  local rc=0
  "$@" >"$TEST_TMP/last.log" 2>&1 || rc=$?
  if [ "$rc" -eq "$want" ]; then
    ok "$name (exit $rc)"
  else
    nok "$name: exit $rc, erwartet $want" "$TEST_TMP/last.log"
  fi
}

check() {
  local name="$1"
  shift
  if "$@"; then ok "$name"; else nok "$name" "$TEST_TMP/last.log"; fi
}

log_has() {
  grep -q -- "$1" "$TEST_TMP/last.log"
}

port_open() {
  (exec 3<>"/dev/tcp/127.0.0.1/$1") 2>/dev/null
}

start_stub() {
  local port="$1" logfile="$2"
  shift 2
  python3 "$HERE/stub_server.py" "$port" "$logfile" "$@" &
  wait_stub "$port" $!
}

wait_stub() {
  local port="$1" pid="$2"
  STUB_PIDS="$STUB_PIDS $pid"
  echo "$pid" >"$TEST_PID_DIR/stub-$port.pid"
  local _
  for _ in 1 2 3 4 5 6 7 8 9 10 11 12 13 14 15; do
    port_open "$port" && return 0
    sleep 0.2
  done
  echo "Stub auf Port $port startet nicht" >&2
  exit 1
}

stop_stub() {
  local port="$1" pid
  pid="$(cat "$TEST_PID_DIR/stub-$port.pid" 2>/dev/null || true)"
  [ -n "$pid" ] || return 0
  kill "$pid" 2>/dev/null || true
  wait "$pid" 2>/dev/null || true
  rm -f "$TEST_PID_DIR/stub-$port.pid"
}

# Datei-Rechte als Oktalzahl (GNU- und BSD-stat).
file_mode() {
  stat -c %a "$1" 2>/dev/null || stat -f %Lp "$1"
}

# gemeinsame Umgebung: nichts aus /etc/bakery laden, alles im Temp-Verzeichnis
export BAKERY_ENV_LOADED=1
export BAKERY_ETC="$TEST_TMP/etc"
export BAKERY_VAR="$TEST_TMP/var"
export STATE_DIR="$BAKERY_VAR/state"
export GIT_AUTHOR_NAME="Test" GIT_AUTHOR_EMAIL="test@example.invalid"
export GIT_COMMITTER_NAME="Test" GIT_COMMITTER_EMAIL="test@example.invalid"
export GIT_CONFIG_NOSYSTEM=1
export HOME="$TEST_TMP/home"
mkdir -p "$BAKERY_ETC" "$BAKERY_VAR" "$HOME"
unset TELEGRAM_BOT_TOKEN TELEGRAM_CHAT_ID RESTIC_REPOSITORY RESTIC_PASSWORD RESTIC_PASSWORD_FILE HQ_GITHUB_TOKEN \
  HQ_GITHUB_TOKEN_FILE GITHUB_TOKEN GH_APP_ID GH_APP_KEY GH_APP_PERMISSIONS GITHUB_API_URL HQ_TOKEN_REPO \
  HQ_REPO_URL BAKERY_LAN_HTTP CADDY_ENV_FILE BAKERY_HQ_GIT_TOKEN

for p in "$P_CLOSED" "$P_CLOSED2"; do
  if port_open "$p"; then
    echo "Port $p ist belegt - TEST_PORT_BASE anders setzen" >&2
    exit 1
  fi
done

echo "Arbeitsverzeichnis: $TEST_TMP"

# ---------------------------------------------------------------------------
echo "sqlite-tool.js"

# CADDY_ONLY (CI-Job test-caddy): ohne npm-Module, nur die Caddy-Abschnitte.
if [ "${CADDY_ONLY:-0}" != 1 ]; then

DB="$TEST_TMP/sample.db"
node -e "
const sqlite3 = require(require.resolve('sqlite3', { paths: ['$REPO_ROOT'] }));
const db = new sqlite3.Database('$DB');
db.serialize(() => {
  db.run('PRAGMA journal_mode=WAL');
  db.run('CREATE TABLE users (id INTEGER PRIMARY KEY, name TEXT)');
  db.run(\"INSERT INTO users (name) VALUES ('Testperson A'), ('Testperson B')\");
  db.run('CREATE TABLE preorders (id INTEGER PRIMARY KEY, qty INTEGER)');
  db.run('INSERT INTO preorders (qty) VALUES (3)');
});
db.close();
" >"$TEST_TMP/last.log" 2>&1 || {
  echo "Test-DB lässt sich nicht anlegen (npm-Modul sqlite3 im Repo?)" >&2
  cat "$TEST_TMP/last.log" >&2
  exit 1
}

expect 0 "selftest im Repo" node "$SCRIPTS/sqlite-tool.js" selftest "$REPO_ROOT"
expect 3 "selftest ohne node_modules -> Modul fehlt" env APP_DIR= node "$SCRIPTS/sqlite-tool.js" selftest "$TEST_TMP/leer"
expect 0 "backup (VACUUM INTO) einer WAL-DB" node "$SCRIPTS/sqlite-tool.js" backup "$DB" "$TEST_TMP/copy.db" "$REPO_ROOT"
expect 0 "check der Kopie" node "$SCRIPTS/sqlite-tool.js" check "$TEST_TMP/copy.db" "$REPO_ROOT"
check "check zählt Zeilen" log_has "users .* 2"
printf 'kein sqlite' >"$TEST_TMP/broken.db"
expect 1 "check einer kaputten Datei" node "$SCRIPTS/sqlite-tool.js" check "$TEST_TMP/broken.db" "$REPO_ROOT"
fi

# ---------------------------------------------------------------------------
echo "lib.sh"

ETC2="$TEST_TMP/etc2"
mkdir -p "$ETC2"
cat >"$ETC2/bakery.env" <<'ENVFILE'
NEXT_PUBLIC_API_URL=https://intern.baeckerei.test
NEXT_PUBLIC_PILOT_MODE=1
CORS_ORIGIN=https://intern.baeckerei.test
API_URL=http://127.0.0.1:5000
JWT_SECRET=sentinel-jwt-0815
HQ_GITHUB_TOKEN=sentinel-hq-0815
ENVFILE
cat >"$ETC2/ops.env" <<'ENVFILE'
TELEGRAM_CHAT_ID=7
AWS_SECRET_ACCESS_KEY=sentinel-aws-0815
RESTIC_PASSWORD_FILE=/nirgends
DEPLOY_REF="mit Leer zeichen"
ENVFILE
# shellcheck disable=SC2016
expect 0 "load_env_files mit Präfixen" env -u BAKERY_ENV_LOADED BAKERY_ETC="$ETC2" bash -c '
  . "$1"; load_env_files TELEGRAM_ DEPLOY_
  echo "chat=${TELEGRAM_CHAT_ID:-} aws=${AWS_SECRET_ACCESS_KEY:-leer} pw=${RESTIC_PASSWORD_FILE:-leer} ref=${DEPLOY_REF:-} api=${NEXT_PUBLIC_API_URL:-}"' _ "$SCRIPTS/lib.sh"
check "ops.env: nur TELEGRAM_/DEPLOY_ übernommen" log_has "chat=7 aws=leer pw=leer ref=mit Leer zeichen api=https://intern.baeckerei.test"
# shellcheck disable=SC2016
expect 0 "load_env_files ohne Präfixe lädt alles" env -u BAKERY_ENV_LOADED BAKERY_ETC="$ETC2" bash -c '
  . "$1"; load_env_files; echo "aws=${AWS_SECRET_ACCESS_KEY:-leer}"' _ "$SCRIPTS/lib.sh"
check "ops.env vollständig" log_has "aws=sentinel-aws-0815"

# GitHub-Token für hq (Q3): HQ_GITHUB_TOKEN > HQ_GITHUB_TOKEN_FILE, Datei bei jeder Verwendung gelesen
TOKF="$TEST_TMP/tok/hq-token"
mkdir -p "$TEST_TMP/tok"
# shellcheck disable=SC2016
tok() { env HQ_GITHUB_TOKEN="${1:-}" HQ_GITHUB_TOKEN_FILE="$TOKF" bash -c '. "$1"; if t="$(hq_github_token)"; then echo "token=[$t]"; else echo "kein Token: $(hq_github_token_hint)"; fi' _ "$SCRIPTS/lib.sh"; }
expect 0 "Token-Datei fehlt" tok
check "kein Token, Hinweis nennt die Datei und den Timer" log_has "kein Token: HQ_GITHUB_TOKEN_FILE $TOKF fehlt (bakery-hq-token.timer"
: >"$TOKF"
expect 0 "Token-Datei leer" tok
check "leer = kein Token" log_has "kein Token: .*ist leer oder enthält kein gültiges Token"
printf '  ghs_synthetic_lib1\r\n\n' >"$TOKF"
expect 0 "Token-Datei mit Leerraum" tok
check "Leerraum und CRLF entfernt" log_has "token=\[ghs_synthetic_lib1\]"
expect 0 "fester Token gewinnt" tok fest-0815
check "HQ_GITHUB_TOKEN vor der Datei" log_has "token=\[fest-0815\]"
printf 'ghs_eins\nusername=zwei\n' >"$TOKF"
expect 0 "zweite Zeile in der Datei" tok
check "zwei Zeilen = kein Token (Credential-Protokoll)" log_has "kein Token"
printf 'ghs eins' >"$TOKF"
expect 0 "Leerzeichen im Token" tok
check "Leerzeichen = kein Token" log_has "kein Token"
printf 'ghs_synthetic_helper\n' >"$TOKF"
# Der Credential-Helper gibt git das Token aus der Umgebung, nie aus argv/.git/config.
# shellcheck disable=SC2016
expect 0 "Credential-Helper liefert das Token" env HQ_GITHUB_TOKEN_FILE="$TOKF" bash -c '
  . "$1"; hq_git_auth_args || exit 9
  case "${HQ_GIT_AUTH[*]}" in *ghs_synthetic_helper*) echo "TOKEN IN ARGV"; exit 8 ;; esac
  printf "protocol=https\nhost=github.com\npath=H-Bakery/hq.git\n\n" | git "${HQ_GIT_AUTH[@]}" credential fill' _ "$SCRIPTS/lib.sh"
check "username=x-access-token, password aus der Datei" sh -c "grep -q '^username=x-access-token' '$TEST_TMP/last.log' && grep -q '^password=ghs_synthetic_helper' '$TEST_TMP/last.log'"
# shellcheck disable=SC2016
expect 1 "ohne Token keine Credential-Optionen" env HQ_GITHUB_TOKEN_FILE="$TEST_TMP/tok/nix" bash -c '
  . "$1"; hq_git_auth_args && exit 0; echo "args=${#HQ_GIT_AUTH[@]} env=${BAKERY_HQ_GIT_TOKEN:-leer}"; exit 1' _ "$SCRIPTS/lib.sh"
check "keine Optionen, keine Variable" log_has "args=0 env=leer"

# Caddy-Betriebsart (Q2): LAN-HTTP bis Domain + Zertifikat da sind
CADDY_ENV="$TEST_TMP/caddy.env"
# shellcheck disable=SC2016
cmode() { bash -c '. "$1"; caddy_mode "$2"' _ "$SCRIPTS/lib.sh" "$CADDY_ENV"; }
check_mode() {
  local want="$1" content="$2" got
  printf '%b' "$content" >"$CADDY_ENV"
  got="$(cmode)"
  if [ "$got" = "$want" ]; then ok "caddy_mode $want: $(printf '%b' "$content" | tr '\n' ' ')"; else nok "caddy_mode: $got statt $want bei $(printf '%b' "$content" | tr '\n' ' ')"; fi
}
check_mode lan-http 'BAKERY_LAN_HTTP=1\nBAKERY_DOMAIN=baeckerei.test\n'
check_mode lan-http 'BAKERY_LAN_HTTP=0\nBAKERY_DOMAIN=example.de\n'
check_mode lan-http 'BAKERY_DOMAIN=\n'
check_mode https 'BAKERY_LAN_HTTP=0\nBAKERY_DOMAIN=baeckerei.test\n'
check_mode https 'BAKERY_DOMAIN="baeckerei.test"\n'
check_mode https '# BAKERY_LAN_HTTP=1\nBAKERY_LAN_HTTP=1\nBAKERY_LAN_HTTP=0\nBAKERY_DOMAIN=baeckerei.test\n'
rm -f "$CADDY_ENV"
check "caddy_mode ohne Datei: lan-http" test "$(cmode)" = "lan-http"
check "Vorlage caddy.env.example: lan-http" test "$(bash -c '. "$1"; caddy_mode "$2"' _ "$SCRIPTS/lib.sh" "$REPO_ROOT/deploy/caddy/caddy.env.example")" = "lan-http"

# Beide Caddyfiles: dieselbe Weiterleitung und dieselben Header, HSTS nur bei HTTPS
CADDY_DIR="$REPO_ROOT/deploy/caddy"
check "gemeinsamer Block in beiden Caddyfiles gleich" sh -c "test -n \"\$(sed -n '/^# >>> gemeinsam/,/^# <<< gemeinsam/p' '$CADDY_DIR/Caddyfile')\" && test \"\$(sed -n '/^# >>> gemeinsam/,/^# <<< gemeinsam/p' '$CADDY_DIR/Caddyfile')\" = \"\$(sed -n '/^# >>> gemeinsam/,/^# <<< gemeinsam/p' '$CADDY_DIR/Caddyfile.lan-http')\""
check "gemeinsamer Block: /api -> 5000, sonst -> 4201" sh -c "sed -n '/^# >>> gemeinsam/,/^# <<< gemeinsam/p' '$CADDY_DIR/Caddyfile' | grep -q 'reverse_proxy 127.0.0.1:5000' && sed -n '/^# >>> gemeinsam/,/^# <<< gemeinsam/p' '$CADDY_DIR/Caddyfile' | grep -q 'reverse_proxy 127.0.0.1:4201'"
check "Mikrofon nur für dieselbe Origin" grep -Fq 'Permissions-Policy "camera=(), microphone=(self), geolocation=(), payment=(), usb=()"' "$CADDY_DIR/Caddyfile"
check "HTTPS-Caddyfile setzt HSTS" sh -c "grep -v '^[[:space:]]*#' '$CADDY_DIR/Caddyfile' | grep -q 'Strict-Transport-Security'"
check "LAN-HTTP ohne HSTS, ohne TLS, auf :80" sh -c "! grep -v '^[[:space:]]*#' '$CADDY_DIR/Caddyfile.lan-http' | grep -q 'Strict-Transport-Security\|tls ' && grep -q '^:80 {' '$CADDY_DIR/Caddyfile.lan-http' && grep -q 'auto_https off' '$CADDY_DIR/Caddyfile.lan-http'"
# Tunnel-Ausgang (TASK-104): derselbe Block in beiden Caddyfiles, nur auf Loopback, nur /api/extern/*
check "extern-Block in beiden Caddyfiles gleich" sh -c "test -n \"\$(sed -n '/^# >>> extern/,/^# <<< extern/p' '$CADDY_DIR/Caddyfile')\" && test \"\$(sed -n '/^# >>> extern/,/^# <<< extern/p' '$CADDY_DIR/Caddyfile')\" = \"\$(sed -n '/^# >>> extern/,/^# <<< extern/p' '$CADDY_DIR/Caddyfile.lan-http')\""
for cf in Caddyfile Caddyfile.lan-http; do
  EXTERN_BLOCK="$(sed -n '/^# >>> extern/,/^# <<< extern/p' "$CADDY_DIR/$cf" | grep -v '^[[:space:]]*#')"
  check "$cf: Tunnel-Ausgänge 8081 (Cloudflare) und 8082 (Funnel) ohne Host, nur Loopback" sh -c "printf '%s' '$EXTERN_BLOCK' | grep -Fq 'http://:8081 {' && printf '%s' '$EXTERN_BLOCK' | grep -Fq 'http://:8082 {' && printf '%s' '$EXTERN_BLOCK' | grep -Fq 'bind 127.0.0.1'"
  check "$cf: Tunnel-Ausgang: Positivliste auf der rohen URI, jedes Ziel nur der extern-Listener :5001" sh -c "printf '%s' '$EXTERN_BLOCK' | grep -Fq '@extern expression' && printf '%s' '$EXTERN_BLOCK' | grep -Fq '{http.request.uri}.matches(' && ! printf '%s' '$EXTERN_BLOCK' | grep -Eq '@extern path' && test \"\$(printf '%s' '$EXTERN_BLOCK' | grep -c 'reverse_proxy')\" -ge 1 && test \"\$(printf '%s' '$EXTERN_BLOCK' | grep -c 'reverse_proxy')\" = \"\$(printf '%s' '$EXTERN_BLOCK' | grep -Ec '^[[:space:]]*reverse_proxy 127\\.0\\.0\\.1:5001 \\{\$')\" && printf '%s' '$EXTERN_BLOCK' | grep -Fq 'respond \"Nicht gefunden.\" 404'"
  check "$cf: Tunnel-Ausgang ohne Zugriffsprotokoll" sh -c "! printf '%s' '$EXTERN_BLOCK' | grep -Eq '^[[:space:]]*log'"
done
# X-Forwarded-* nur von einem Proxy auf der Box (tailscale serve -> 127.0.0.1:80), sonst
# überschreibt Caddy X-Forwarded-Proto mit http und die Spracheingabe antwortet 403.
# `abort` sortiert Caddy NACH `handle`: nur `handle @x { abort }` greift wirklich (siehe Caddyfile).
for cf in Caddyfile Caddyfile.lan-http; do
  check "$cf: abort nur innerhalb von handle @matcher" sh -c "! grep -v '^[[:space:]]*#' '$CADDY_DIR/$cf' | grep -Eq '^[[:space:]]*abort[[:space:]]+@' && grep -v '^[[:space:]]*#' '$CADDY_DIR/$cf' | grep -Fq 'handle @outside {' && grep -v '^[[:space:]]*#' '$CADDY_DIR/$cf' | grep -Fq 'handle @tunnel_cf_ip {'"
done
for cf in Caddyfile Caddyfile.lan-http; do
  check "$cf: trusted_proxies nur loopback, im globalen Block" sh -c "sed -n '1,/^}/p' '$CADDY_DIR/$cf' | grep -v '^[[:space:]]*#' | grep -Eq '^[[:space:]]+trusted_proxies static 127\.0\.0\.1/32 ::1\$' && test \"\$(grep -v '^[[:space:]]*#' '$CADDY_DIR/$cf' | grep -c 'trusted_proxies')\" = 1"
done
if command -v caddy >/dev/null 2>&1; then
  expect 0 "caddy adapt Caddyfile.lan-http" caddy adapt --adapter caddyfile --config "$CADDY_DIR/Caddyfile.lan-http"
  check "caddy adapt Caddyfile.lan-http: Tunnel-Ausgänge lauschen nur auf 127.0.0.1:8081 und :8082" sh -c "caddy adapt --adapter caddyfile --config '$CADDY_DIR/Caddyfile.lan-http' 2>/dev/null | grep -Fq '127.0.0.1:8081' && caddy adapt --adapter caddyfile --config '$CADDY_DIR/Caddyfile.lan-http' 2>/dev/null | grep -Fq '127.0.0.1:8082'"
  # Geladene Konfiguration statt Text: genau zwei Tunnel-Sites, jede nur auf Loopback, jeder
  # reverse_proxy genau ein festes Ziel 127.0.0.1:5001 (keine dynamischen Ziele), nur erlaubte
  # Handler, X-Forwarded-For je Site aus der richtigen Quelle. (Die HTTPS-Caddyfile braucht ein
  # DNS-Modul zum Adaptieren; dass ihr extern-Block gleich ist, prüft der Vergleich oben.)
  check "caddy adapt Caddyfile.lan-http: Tunnel-Sites erreichen nur :5001, XFF aus der richtigen Quelle" sh -c "caddy adapt --adapter caddyfile --config '$CADDY_DIR/Caddyfile.lan-http' 2>/dev/null | node -e '
const c = JSON.parse(require(\"fs\").readFileSync(0, \"utf8\"))
const want = { \"127.0.0.1:8081\": \"{http.request.header.Cf-Connecting-Ip}\", \"127.0.0.1:8082\": \"{http.request.header.X-Forwarded-For}\" }
const erlaubt = new Set([\"subroute\", \"reverse_proxy\", \"static_response\", \"headers\", \"request_body\"])
const bad = []
let sites = 0
for (const srv of Object.values(c.apps.http.servers)) {
  const l = srv.listen || []
  if (!l.some((a) => /:808[12]\$/.test(a))) continue
  if (l.length !== 1 || !(l[0] in want)) { bad.push(\"listen \" + l); continue }
  sites++
  let proxies = 0
  const walk = (o) => {
    if (Array.isArray(o)) return o.forEach(walk)
    if (!o || typeof o !== \"object\") return
    if (o.handler) {
      if (!erlaubt.has(o.handler)) bad.push(l[0] + \" Handler \" + o.handler)
      if (o.handler === \"reverse_proxy\") {
        proxies++
        if (o.dynamic_upstreams) bad.push(l[0] + \" dynamische Ziele\")
        const d = (o.upstreams || []).map((u) => u.dial)
        if (d.length !== 1 || d[0] !== \"127.0.0.1:5001\") bad.push(l[0] + \" Ziel \" + d)
        const x = (((o.headers || {}).request || {}).set || {})[\"X-Forwarded-For\"]
        if (JSON.stringify(x) !== JSON.stringify([want[l[0]]])) bad.push(l[0] + \" XFF \" + x)
      }
    }
    Object.values(o).forEach(walk)
  }
  walk(srv.routes)
  walk(srv.errors)
  if (proxies !== 1) bad.push(l[0] + \" reverse_proxy: \" + proxies)
}
if (sites !== 2) bad.push(\"Tunnel-Sites: \" + sites)
if (bad.length) { console.error(bad.join(\"\\n\")); process.exit(1) }
'"
  check "caddy adapt Caddyfile.lan-http: trusted_proxies 127.0.0.1/32 + ::1" sh -c "caddy adapt --adapter caddyfile --config '$CADDY_DIR/Caddyfile.lan-http' 2>/dev/null | grep -o '\"trusted_proxies\":{[^}]*}' | grep -Fq '\"ranges\":[\"127.0.0.1/32\",\"::1\"]'"
fi

# ---------------------------------------------------------------------------
echo "Caddy echt: Tunnel-Ausgang und Umgehungspfade (TASK-104)"

# Mit echtem `caddy run`: die Caddyfile.lan-http, nur Ports verschoben und drei
# Attrappen als Ziel (5000 Verwaltung-API, 5001 extern-Listener, 4201 Verwaltung).
# `curl --path-as-is`, damit curl die Pfade nicht vorher bereinigt - genau so
# schickt ein Angreifer sie. In der CI fehlt Caddy ggf.: dann wird übersprungen.
if ! command -v caddy >/dev/null 2>&1; then
  if [ "${CADDY_REQUIRED:-0}" = 1 ]; then
    nok "caddy nicht installiert, obwohl CADDY_REQUIRED=1"
  else
    echo "  skip  caddy nicht installiert - echter Caddy-Test übersprungen (brew install caddy / apt install caddy)"
  fi
else
  CP_SITE=$((BASE + 10)); CP_EXT=$((BASE + 11)); CP_5000=$((BASE + 12)); CP_5001=$((BASE + 13)); CP_4201=$((BASE + 14)); CP_FUN=$((BASE + 17))
  CADDY_CF="$TEST_TMP/Caddyfile.echt"
  {
    CP_SITE=$CP_SITE CP_EXT=$CP_EXT CP_FUN=$CP_FUN CP_5000=$CP_5000 CP_5001=$CP_5001 CP_4201=$CP_4201 perl -pe '
      s{^:80 \{}{http://:$ENV{CP_SITE} \{\n\tbind 127.0.0.1};
      s{:8081 \{}{:$ENV{CP_EXT} \{};
      s{:8082 \{}{:$ENV{CP_FUN} \{};
      s{127\.0\.0\.1:5000}{127.0.0.1:$ENV{CP_5000}}g;
      s{127\.0\.0\.1:5001}{127.0.0.1:$ENV{CP_5001}}g;
      s{127\.0\.0\.1:4201}{127.0.0.1:$ENV{CP_4201}}g;
      s{^\tauto_https off}{\tauto_https off\n\tadmin off};
    ' "$CADDY_DIR/Caddyfile.lan-http"
    # extern-Stub: /api/extern/xff gibt das ankommende X-Forwarded-For zurück
    printf 'http://:%s {\n\tbind 127.0.0.1\n\thandle /api/extern/xff {\n\t\trespond "XFF={http.request.header.X-Forwarded-For}" 200\n\t}\n\thandle {\n\t\trespond "EXT5001 {http.request.uri}" 200\n\t}\n}\n' "$CP_5001"
    for pair in "$CP_5000:API5000" "$CP_4201:VERW4201"; do
      printf 'http://:%s {\n\tbind 127.0.0.1\n\trespond "%s {http.request.uri}" 200\n}\n' "${pair%%:*}" "${pair##*:}"
    done
  } >"$CADDY_CF"
  caddy run --config "$CADDY_CF" --adapter caddyfile >"$TEST_TMP/caddy-echt.log" 2>&1 &
  CADDY_PID=$!
  STUB_PIDS="$STUB_PIDS $CADDY_PID"
  up=0
  for _ in $(seq 1 50); do
    if curl -s -o /dev/null "http://127.0.0.1:$CP_EXT/x" 2>/dev/null; then up=1; break; fi
    sleep 0.2
  done
  if [ "$up" != 1 ]; then
    nok "Caddy startet mit der Test-Konfiguration" "$TEST_TMP/caddy-echt.log"
  else
    check "Tunnel: /api/extern/auth/refresh -> extern-Listener" sh -c "test \"\$(curl -s --path-as-is http://127.0.0.1:$CP_EXT/api/extern/auth/refresh)\" = 'EXT5001 /api/extern/auth/refresh'"
    check "Tunnel: Pfad mit Query erlaubt" sh -c "curl -s --path-as-is 'http://127.0.0.1:$CP_EXT/api/extern/partner/x?a=%2f..&b=1' | grep -Fq 'EXT5001 /api/extern/partner/x?a=%2f..&b=1'"
    check "Tunnel: signierter Medien-Link (Token mit einem Punkt) erlaubt" sh -c "curl -s --path-as-is 'http://127.0.0.1:$CP_EXT/api/extern/medien/eyJtIjo3LCJlIjoxfQ_-9.AbC-d_E123' | grep -Fq 'EXT5001 /api/extern/medien/eyJtIjo3LCJlIjoxfQ_-9.AbC-d_E123'"
    check "Tunnel: /api/extern und /api/extern/ erlaubt" sh -c "curl -s --path-as-is http://127.0.0.1:$CP_EXT/api/extern | grep -q EXT5001 && curl -s --path-as-is http://127.0.0.1:$CP_EXT/api/extern/ | grep -q EXT5001"
    check "Tunnel: X-Forwarded-For = Cf-Connecting-Ip, ein mitgeschicktes XFF wird ersetzt" sh -c "test \"\$(curl -s --path-as-is -H 'Cf-Connecting-Ip: 203.0.113.7' -H 'X-Forwarded-For: 6.6.6.6' http://127.0.0.1:$CP_EXT/api/extern/xff)\" = 'XFF=203.0.113.7'"
    check "Tunnel: ohne Cf-Connecting-Ip kommt kein gefälschtes XFF durch" sh -c "test \"\$(curl -s --path-as-is -H 'X-Forwarded-For: 6.6.6.6' http://127.0.0.1:$CP_EXT/api/extern/xff)\" = 'XFF='"
    check "Cloudflare-Port: ein mitgeschicktes Tailscale-Funnel-Request + XFF zählt nicht" sh -c "test \"\$(curl -s --path-as-is -H 'Tailscale-Funnel-Request: ?1' -H 'X-Forwarded-For: 6.6.6.6' http://127.0.0.1:$CP_EXT/api/extern/xff)\" = 'XFF='"
    # Funnel-Port: tailscaled ERSETZT X-Forwarded-For durch die Absender-Adresse; der Test spielt
    # tailscaled mit dieser Kopfzeile nach (das Verhalten von tailscaled selbst: Caddyfile-Kommentar).
    check "Funnel-Port: X-Forwarded-For von tailscaled wird weitergegeben" sh -c "test \"\$(curl -s --path-as-is -H 'X-Forwarded-For: 198.51.100.4' http://127.0.0.1:$CP_FUN/api/extern/xff)\" = 'XFF=198.51.100.4'"
    check "Funnel-Port: ein mitgeschicktes Cf-Connecting-Ip zählt nicht" sh -c "test \"\$(curl -s --path-as-is -H 'X-Forwarded-For: 198.51.100.4' -H 'Cf-Connecting-Ip: 6.6.6.6' http://127.0.0.1:$CP_FUN/api/extern/xff)\" = 'XFF=198.51.100.4'"
    check "Funnel-Port: /api/extern/* -> extern-Listener" sh -c "test \"\$(curl -s --path-as-is http://127.0.0.1:$CP_FUN/api/extern/auth/refresh)\" = 'EXT5001 /api/extern/auth/refresh'"
    check "Tunnel: fremder Host-Header (api.<domain> vom Tunnel) wird bedient" sh -c "curl -s --path-as-is -H 'Host: api.example.test' http://127.0.0.1:$CP_EXT/api/extern/oeffentlich/sortiment | grep -q EXT5001"
    for port in "$CP_EXT" "$CP_FUN"; do
    for p in "/api/users/..%2fextern%2fx" "/health/../api/extern/x" "/api/auth/login;/../../extern/x" "//api/extern/x" "/api/extern%2fx" \
             "/api/extern/../users" "/api/extern/%2e%2e/users" "/API/extern/x" "/api/extern/.x" "/api/extern//x" "/api/auth/me" "/health" "/" "/api/extern/x%00" "/api/extern/a%2fb" "/api/externe"; do
      body="$(curl -s --path-as-is "http://127.0.0.1:$port$p")"; code="$(curl -s -o /dev/null -w '%{http_code}' --path-as-is "http://127.0.0.1:$port$p")"
      if [ "$code" = 404 ] && [ "$body" = "Nicht gefunden." ]; then ok "Tunnel :$port: $p -> 404 Nicht gefunden."; else nok "Tunnel :$port: $p -> 404 Nicht gefunden. (war $code '$body')"; fi
    done
    done
    # Hauptsite: Kopfzeilen aus dem Internet und rohe Pfade
    site() { curl -s -o /dev/null -w '%{http_code}' --path-as-is "$@"; }
    check "Hauptsite: normale Anfrage -> Verwaltung" sh -c "curl -s http://127.0.0.1:$CP_SITE/ | grep -q VERW4201"
    for h in "Cf-Connecting-Ip: 203.0.113.9" "Cf-Ray: 8a1b2c3d4e5f-FRA" "Tailscale-Funnel-Request: ?1"; do
      rc=0; code="$(site -H "$h" "http://127.0.0.1:$CP_SITE/")" || rc=$?
      if [ "$code" = 000 ]; then ok "Hauptsite: $h -> getrennt ohne Antwort"; else nok "Hauptsite: $h -> getrennt ohne Antwort (war $code)"; fi
    done
    for p in /api/eingang/whatsapp /api/eingang/whatsapp/x "/api/users/..%2feingang/whatsapp" "/api/eingang%2fwhatsapp" "/health/../api/eingang/whatsapp" "//api/eingang/whatsapp" "/api/EINGANG/whatsapp"; do
      code="$(site "http://127.0.0.1:$CP_SITE$p")"
      if [ "$code" = 404 ]; then ok "Hauptsite: $p -> 404"; else nok "Hauptsite: $p -> 404 (war $code)"; fi
    done
    check "Hauptsite: normale API-Anfrage -> :5000" sh -c "curl -s http://127.0.0.1:$CP_SITE/api/products?x=1 | grep -Fq 'API5000 /api/products?x=1'"
  fi
  kill "$CADDY_PID" 2>/dev/null || true
fi

# Notaus (EXTERN_API=aus): der Listener :5001 läuft nicht -> Caddy muss 404
# antworten (nicht 502). Eigene Caddy-Instanz mit totem Ziel.
if command -v caddy >/dev/null 2>&1; then
  CP_DEAD_EXT=$((BASE + 15)); CP_DEAD_UP=$((BASE + 16)); CP_DEAD_FUN=$((BASE + 18))
  DEAD_CF="$TEST_TMP/Caddyfile.dead"
  {
    printf '{\n\tauto_https off\n\tadmin off\n}\n'
    sed -n '/^# >>> extern/,/^# <<< extern/p' "$CADDY_DIR/Caddyfile.lan-http" \
      | CP_DEAD_EXT=$CP_DEAD_EXT CP_DEAD_FUN=$CP_DEAD_FUN CP_DEAD_UP=$CP_DEAD_UP perl -pe 's{:8081 \{}{:$ENV{CP_DEAD_EXT} \{}; s{:8082 \{}{:$ENV{CP_DEAD_FUN} \{}; s{127\.0\.0\.1:5001}{127.0.0.1:$ENV{CP_DEAD_UP}}g;'
  } >"$DEAD_CF"
  caddy run --config "$DEAD_CF" --adapter caddyfile >"$TEST_TMP/caddy-dead.log" 2>&1 &
  DEAD_PID=$!
  STUB_PIDS="$STUB_PIDS $DEAD_PID"
  up=0
  for _ in $(seq 1 50); do
    if curl -s -o /dev/null "http://127.0.0.1:$CP_DEAD_EXT/x" 2>/dev/null; then up=1; break; fi
    sleep 0.2
  done
  if [ "$up" != 1 ]; then
    nok "Caddy (Notaus-Test) startet" "$TEST_TMP/caddy-dead.log"
  else
    for port in "$CP_DEAD_EXT" "$CP_DEAD_FUN"; do
      code="$(curl -s -o /dev/null -w '%{http_code}' --path-as-is "http://127.0.0.1:$port/api/extern/oeffentlich/sortiment")"
      body="$(curl -s --path-as-is "http://127.0.0.1:$port/api/extern/oeffentlich/sortiment")"
      if [ "$code" = 404 ] && [ "$body" = "Nicht gefunden." ]; then ok "Notaus :$port: extern-Listener aus -> 404 statt 502"; else nok "Notaus :$port: extern-Listener aus -> 404 statt 502 (war $code '$body')"; fi
    done
  fi
  kill "$DEAD_PID" 2>/dev/null || true
fi

# ---------------------------------------------------------------------------
echo "Relay (deploy/relay/Caddyfile): gleiche Positivliste, X-Forwarded-For vom Relay, Fehlerfälle"

RELAY_CF="$REPO_ROOT/deploy/relay/Caddyfile"
relay_extern_line() { grep -F '@extern expression ' "$1"; }
check "Relay: Positivliste (@extern) Byte für Byte wie auf der Box (Caddyfile)" sh -c "test -n \"\$(grep -F '@extern expression ' '$RELAY_CF')\" && test \"\$(grep -F '@extern expression ' '$RELAY_CF')\" = \"\$(grep -F '@extern expression ' '$CADDY_DIR/Caddyfile')\""
check "Relay: Positivliste wie in Caddyfile.lan-http" sh -c "test \"\$(grep -F '@extern expression ' '$RELAY_CF')\" = \"\$(grep -F '@extern expression ' '$CADDY_DIR/Caddyfile.lan-http')\""
check "Relay: Site-Adresse aus RELAY_HOST, kein Zugriffsprotokoll, kein E-Mail-Eintrag" sh -c "grep -v '^[[:space:]]*#' '$RELAY_CF' | grep -Eq '^\\{\\\$RELAY_HOST\\} \\{' && ! grep -v '^[[:space:]]*#' '$RELAY_CF' | grep -Eq '^[[:space:]]*(email|access_log)' && test \"\$(grep -v '^[[:space:]]*#' '$RELAY_CF' | grep -c 'log {')\" = 1"
if command -v caddy >/dev/null 2>&1; then
  expect 0 "caddy adapt Relay-Caddyfile" env RELAY_HOST=api.example.test caddy adapt --adapter caddyfile --config "$RELAY_CF"
  check "Relay (geladene Konfiguration): eine Site, nur reverse_proxy auf 127.0.0.1:9000, XFF = remote_host, keine Weitergabe von Tunnel-Kopfzeilen" sh -c "RELAY_HOST=api.example.test caddy adapt --adapter caddyfile --config '$RELAY_CF' 2>/dev/null | node -e '
const c = JSON.parse(require(\"fs\").readFileSync(0, \"utf8\"))
const bad = []
const servers = Object.values(c.apps.http.servers)
if (servers.length !== 1) bad.push(\"Server: \" + servers.length)
const srv = servers[0]
const hosts = srv.routes.flatMap((r) => (r.match || []).flatMap((m) => m.host || []))
if (JSON.stringify(hosts) !== JSON.stringify([\"api.example.test\"])) bad.push(\"Sites: \" + hosts)
const erlaubt = new Set([\"subroute\", \"reverse_proxy\", \"static_response\", \"headers\", \"request_body\"])
let proxies = 0
const walk = (o) => {
  if (Array.isArray(o)) return o.forEach(walk)
  if (!o || typeof o !== \"object\") return
  if (o.handler) {
    if (!erlaubt.has(o.handler)) bad.push(\"Handler \" + o.handler)
    if (o.handler === \"reverse_proxy\") {
      proxies++
      if (o.dynamic_upstreams) bad.push(\"dynamische Ziele\")
      const d = (o.upstreams || []).map((u) => u.dial)
      if (d.length !== 1 || d[0] !== \"127.0.0.1:9000\") bad.push(\"Ziel \" + d)
      const h = o.headers.request
      if (JSON.stringify(h.set[\"X-Forwarded-For\"]) !== JSON.stringify([\"{http.request.remote.host}\"])) bad.push(\"XFF \" + JSON.stringify(h.set))
      for (const n of [\"Cf-Connecting-Ip\", \"Cf-Ray\", \"Tailscale-*\", \"Forwarded\", \"X-Real-Ip\"]) if (!(h.delete || []).includes(n)) bad.push(\"nicht entfernt: \" + n)
    }
  }
  Object.values(o).forEach(walk)
}
walk(srv.routes)
walk(srv.errors)
if (proxies !== 1) bad.push(\"reverse_proxy: \" + proxies)
if (bad.length) { console.error(bad.join(\"\\n\")); process.exit(1) }
'"

  # Echter Caddy: Site-Adresse auf einen Test-Port, Ziel auf den Echo-Stub.
  RP_SITE=$((BASE + 19)); RP_UP=$((BASE + 20))
  RELAY_TEST_CF="$TEST_TMP/Caddyfile.relay"
  RP_SITE=$RP_SITE RP_UP=$RP_UP perl -0pe '
    s{^\{\n}{\{\n\tauto_https off\n\tadmin off\n}m;
    s{^\{\$RELAY_HOST\} \{}{http://:$ENV{RP_SITE} \{\n\tbind 127.0.0.1}m;
    s{127\.0\.0\.1:9000}{127.0.0.1:$ENV{RP_UP}}g;
  ' "$RELAY_CF" >"$RELAY_TEST_CF"
  RELAY_UP_LOG="$TEST_TMP/relay-upstream.log"
  : >"$RELAY_UP_LOG"
  python3 "$HERE/echo_upstream.py" "$RP_UP" "$RELAY_UP_LOG" &
  wait_stub "$RP_UP" $!
  caddy run --config "$RELAY_TEST_CF" --adapter caddyfile >"$TEST_TMP/caddy-relay.log" 2>&1 &
  RELAY_PID=$!
  STUB_PIDS="$STUB_PIDS $RELAY_PID"
  up=0
  for _ in $(seq 1 50); do
    if curl -s -o /dev/null "http://127.0.0.1:$RP_SITE/x" 2>/dev/null; then up=1; break; fi
    sleep 0.2
  done
  if [ "$up" != 1 ]; then
    nok "Relay-Caddy startet mit der Test-Konfiguration" "$TEST_TMP/caddy-relay.log"
  else
    R="http://127.0.0.1:$RP_SITE"
    check "Relay: /api/extern/x kommt am Ziel an" sh -c "curl -s --path-as-is '$R/api/extern/oeffentlich/sortiment?a=1' | grep -Fq 'UP GET /api/extern/oeffentlich/sortiment?a=1 '"
    check "Relay: ein mitgeschicktes X-Forwarded-For wird ersetzt, das Ziel sieht nur die echte Client-Adresse" sh -c "test \"\$(curl -s --path-as-is -H 'X-Forwarded-For: 6.6.6.6' -H 'X-Forwarded-For: 7.7.7.7' '$R/api/extern/x' | grep -o 'xff=[^ ]*')\" = 'xff=127.0.0.1'"
    check "Relay: Cf-*, Tailscale-*, Forwarded, X-Real-Ip werden nicht weitergereicht" sh -c "test \"\$(curl -s --path-as-is -H 'Cf-Connecting-Ip: 6.6.6.6' -H 'Cf-Ray: abc' -H 'Tailscale-Funnel-Request: ?1' -H 'Tailscale-User-Login: x@example.test' -H 'Forwarded: for=6.6.6.6' -H 'X-Real-Ip: 6.6.6.6' '$R/api/extern/x' | sed 's/^.*xff=[^ ]* //')\" = 'Cf-Connecting-Ip=- Cf-Ray=- Tailscale-Funnel-Request=- Tailscale-User-Login=- Forwarded=- X-Real-Ip=- body=0'"
    check "Relay: POST mit kleinem Körper kommt durch" sh -c "curl -s --path-as-is -X POST --data-binary 'abc' '$R/api/extern/auth/login' | grep -Fq 'UP POST /api/extern/auth/login ' && curl -s --path-as-is -X POST --data-binary 'abc' '$R/api/extern/auth/login' | grep -Fq 'body=3'"
    check "Relay: Pfad mit Query, Medien-Token mit Punkt, /api/extern und /api/extern/ erlaubt" sh -c "curl -s --path-as-is '$R/api/extern/partner/x?a=%2f..&b=1' | grep -Fq 'UP GET /api/extern/partner/x?a=%2f..&b=1 ' && curl -s --path-as-is '$R/api/extern/medien/eyJtIjo3fQ_-9.AbC-d_E123' | grep -Fq UP && curl -s --path-as-is '$R/api/extern' | grep -Fq UP && curl -s --path-as-is '$R/api/extern/' | grep -Fq UP"
    for p in "/api/x" "/api/users/..%2fextern%2fx" "/health/../api/extern/x" "/api/auth/login;/../../extern/x" "//api/extern/x" "/api/extern%2fx" \
             "/api/extern/../users" "/api/extern/%2e%2e/users" "/API/extern/x" "/api/extern/.x" "/api/extern//x" "/api/auth/me" "/health" "/" "/api/extern/x%00" "/api/extern/a%2fb" "/api/externe"; do
      body="$(curl -s --path-as-is "$R$p")"; code="$(curl -s -o /dev/null -w '%{http_code}' --path-as-is "$R$p")"
      if [ "$code" = 404 ] && [ "$body" = "Nicht gefunden." ]; then ok "Relay: $p -> 404 Nicht gefunden."; else nok "Relay: $p -> 404 Nicht gefunden. (war $code '$body')"; fi
    done
    check "Relay: keine der abgewiesenen Anfragen hat das Ziel erreicht" sh -c "! grep -Eq ' /(api/x|health|api/users|api/auth|API|api/externe|\\.\\.)' '$RELAY_UP_LOG' && ! grep -Eq 'UP [A-Z]+ (//|/api/extern(%|/\\.|/\\.\\.|//))' '$RELAY_UP_LOG'"
    check "Relay: Sicherheits-Kopfzeilen, kein Server-Header" sh -c "h=\$(curl -s -D - -o /dev/null --path-as-is '$R/api/extern/x'); echo \"\$h\" | grep -qi '^x-content-type-options: nosniff' && echo \"\$h\" | grep -qi '^referrer-policy: no-referrer' && echo \"\$h\" | grep -qi '^strict-transport-security: max-age=31536000' && ! echo \"\$h\" | grep -qi '^server:'"
    # Zu großer Körper: mehr als 64 KB -> nicht weitergeleitet (404 über handle_errors).
    : >"$RELAY_UP_LOG"
    head -c 70000 /dev/zero | tr '\0' 'a' >"$TEST_TMP/gross.bin"
    code="$(curl -s -o /dev/null -w '%{http_code}' --path-as-is -X POST --data-binary "@$TEST_TMP/gross.bin" "$R/api/extern/auth/login")"
    if [ "$code" = 413 ] || [ "$code" = 404 ]; then ok "Relay: Körper > 64 KB abgewiesen (HTTP $code)"; else nok "Relay: Körper > 64 KB abgewiesen (war $code)"; fi
    check "Relay: zu großer Körper erreicht das Ziel nicht" sh -c "! grep -q 'auth/login' '$RELAY_UP_LOG'"
    : >"$RELAY_UP_LOG"
    curl -s -o /dev/null --path-as-is -X POST -H 'Transfer-Encoding: chunked' --data-binary "@$TEST_TMP/gross.bin" "$R/api/extern/auth/login" || true
    check "Relay: zu großer Körper ohne Content-Length erreicht das Ziel höchstens gekappt (< 70000 Byte)" sh -c "! grep -Eq 'body=(7[0-9]{4}|[89][0-9]{4}|[0-9]{6,})' '$RELAY_UP_LOG'"
    # Ziel (Tunnel) weg: 503 mit Wartezeit, kein Absturz, und das Protokoll nennt den Pfad nicht.
    stop_stub "$RP_UP"
    sleep 0.3
    h="$(curl -s -D - --path-as-is "$R/api/extern/pfad-geheim-4711")"
    check "Relay: Ziel nicht erreichbar -> 503 'Gerade nicht erreichbar.' mit Retry-After 30" sh -c "echo \"\$1\" | head -1 | grep -q ' 503' && echo \"\$1\" | grep -qi '^retry-after: 30' && echo \"\$1\" | grep -Fq 'Gerade nicht erreichbar.'" _ "$h"
    check "Relay: Fehlerprotokoll von Caddy enthält den angefragten Pfad nicht" sh -c "test -s '$TEST_TMP/caddy-relay.log' && ! grep -q 'pfad-geheim-4711' '$TEST_TMP/caddy-relay.log'"
    code="$(curl -s -o /dev/null -w '%{http_code}' --path-as-is "$R/api/auth/me")"
    if [ "$code" = 404 ]; then ok "Relay: Ziel weg, andere Pfade bleiben 404 (nicht 503)"; else nok "Relay: Ziel weg, andere Pfade bleiben 404 (war $code)"; fi
  fi
  kill "$RELAY_PID" 2>/dev/null || true
fi

if [ "${CADDY_ONLY:-0}" = 1 ]; then
  echo
  echo "Ergebnis (nur Caddy): $pass ok, $fail fehlgeschlagen"
  [ "$fail" -eq 0 ]
  exit $?
fi

# ---------------------------------------------------------------------------
echo "hq-sync.sh"

ORIGIN="$TEST_TMP/hq-origin.git"
SEED="$TEST_TMP/hq-seed"
export HQ_DIR="$BAKERY_VAR/hq"
git init --quiet --bare --initial-branch=main "$ORIGIN"
git init --quiet --initial-branch=main "$SEED"
mkdir -p "$SEED/products"
printf -- '---\nid: testbrot\nname: Testbrot\nprice: 1.00\n---\nSynthetisch.\n' >"$SEED/products/1-testbrot.md"
git -C "$SEED" add -A && git -C "$SEED" commit --quiet -m "seed"
git -C "$SEED" remote add origin "$ORIGIN" && git -C "$SEED" push --quiet origin main
git clone --quiet "$ORIGIN" "$HQ_DIR"

expect 2 "ohne Markierung bakery.role -> Abbruch" "$SCRIPTS/hq-sync.sh"
check "Meldung nennt den Befehl" log_has "config bakery.role read-clone"
git -C "$HQ_DIR" config bakery.role read-clone
expect 0 "erster Sync" "$SCRIPTS/hq-sync.sh"
check "Statusdatei geschrieben" test -f "$STATE_DIR/hq-sync.ok"
check "unverändert gemeldet" log_has "unverändert"

printf 'neu\n' >"$SEED/products/2-neu.md"
git -C "$SEED" add -A && git -C "$SEED" commit --quiet -m "zweites Produkt" && git -C "$SEED" push --quiet origin main
printf 'lokal geändert\n' >>"$HQ_DIR/products/1-testbrot.md"
printf 'unversioniert\n' >"$HQ_DIR/products/99-fremd.md"
expect 0 "Sync nach neuem Commit + lokale Änderungen" "$SCRIPTS/hq-sync.sh"
check "auf origin/main" test "$(git -C "$HQ_DIR" rev-parse HEAD)" = "$(git -C "$ORIGIN" rev-parse main)"
check "lokale Änderung verworfen" sh -c "! grep -q 'lokal geändert' '$HQ_DIR/products/1-testbrot.md'"
check "unversionierte Datei entfernt" test ! -e "$HQ_DIR/products/99-fremd.md"
check "aktualisiert gemeldet" log_has "aktualisiert .*1 Commit"

git -C "$HQ_DIR" commit --quiet --allow-empty -m "verbotener lokaler Commit"
expect 4 "lokaler Commit im Lese-Klon -> Abbruch" "$SCRIPTS/hq-sync.sh"
check "lokaler Commit bleibt erhalten" sh -c "git -C '$HQ_DIR' log -1 --format=%s | grep -q verboten"
expect 0 "HQ_SYNC_FORCE=1 verwirft ihn" env HQ_SYNC_FORCE=1 "$SCRIPTS/hq-sync.sh"

expect 2 "HQ_WRITE_DIR = HQ_DIR -> Abbruch" env HQ_WRITE_DIR="$HQ_DIR" "$SCRIPTS/hq-sync.sh"

git -C "$HQ_DIR" checkout --quiet -b irgendwas
expect 0 "anderer Branch ausgecheckt -> zurück auf main" "$SCRIPTS/hq-sync.sh"
check "Branch ist main" test "$(git -C "$HQ_DIR" rev-parse --abbrev-ref HEAD)" = "main"

# Q3: Token-Datei fehlt -> Warnung, Sync versucht es ohne (hier lokales origin)
expect 0 "Token-Datei fehlt -> Sync ohne Token" env HQ_GITHUB_TOKEN_FILE="$TEST_TMP/tok/nix" "$SCRIPTS/hq-sync.sh"
check "Warnung nennt die fehlende Datei" log_has "kein GitHub-Token: HQ_GITHUB_TOKEN_FILE .*fehlt"
printf 'ghs_synthetic_sync\n' >"$TOKF"
expect 0 "Sync mit Token-Datei" env HQ_GITHUB_TOKEN_FILE="$TOKF" "$SCRIPTS/hq-sync.sh"
check "keine Token-Warnung, Token nicht im Log" sh -c "! grep -q 'kein GitHub-Token' '$TEST_TMP/last.log' && ! grep -q ghs_synthetic_sync '$TEST_TMP/last.log'"
check "Token nicht in .git/config" sh -c "! grep -rq ghs_synthetic_sync '$HQ_DIR/.git/config'"

mv "$ORIGIN" "$ORIGIN.weg"
expect 3 "origin nicht erreichbar -> exit 3" "$SCRIPTS/hq-sync.sh"
mv "$ORIGIN.weg" "$ORIGIN"

expect 2 "HQ_DIR ohne Klon -> exit 2" env HQ_DIR="$TEST_TMP/nix" "$SCRIPTS/hq-sync.sh"

# ---------------------------------------------------------------------------
echo "gh-app-token.mjs / hq-token.sh"

# Synthetischer App-Schlüssel; die GitHub-Attrappe läuft vorübergehend auf P_TG
# (der Telegram-Stub startet erst danach).
GH_DIR="$TEST_TMP/gh"
mkdir -p "$GH_DIR"
openssl genrsa -out "$GH_DIR/app.pem" 2048 >/dev/null 2>&1
openssl rsa -in "$GH_DIR/app.pem" -pubout -out "$GH_DIR/app.pub" >/dev/null 2>&1
openssl genrsa -out "$GH_DIR/fremd.pem" 2048 >/dev/null 2>&1
openssl ecparam -name prime256v1 -genkey -noout -out "$GH_DIR/ec.pem" >/dev/null 2>&1
chmod 600 "$GH_DIR"/*.pem
GH_LOG="$GH_DIR/github.log"
GH_MODE="$GH_DIR/mode"
FAKE_TOKEN="ghs_syntheticFakeToken0815"
: >"$GH_LOG"
node "$HERE/fake_github_app.mjs" "$P_TG" "$GH_LOG" "$GH_DIR/app.pub" "$GH_MODE" &
wait_stub "$P_TG" $!
GH_ENV=(GH_APP_ID=123456 GH_APP_KEY="$GH_DIR/app.pem" GITHUB_API_URL="http://127.0.0.1:$P_TG")
gh_mode() { printf '%s\n' "$1" >"$GH_MODE"; }

gh_mode ok
# stdout (das Token) in eine eigene Datei, stderr landet in last.log
gh_token_to_file() { env "${GH_ENV[@]}" node "$SCRIPTS/gh-app-token.mjs" H-Bakery/hq >"$GH_DIR/out"; }
expect 0 "gh-app-token.mjs holt ein Token" gh_token_to_file
check "stdout ist genau das Token" test "$(cat "$GH_DIR/out")" = "$FAKE_TOKEN"
check "stderr ohne Token" sh -c "! grep -q '$FAKE_TOKEN' '$TEST_TMP/last.log' && grep -q 'gültig bis' '$TEST_TMP/last.log'"
check "GET /repos/H-Bakery/hq/installation mit gültigem RS256-JWT" grep -q "^GET /repos/H-Bakery/hq/installation jwt=ok iss=123456 span=600 backdated=6[01] " "$GH_LOG"
check "Header: Accept, API-Version, User-Agent" grep -q "accept=application/vnd.github+json api=2022-11-28 ua=bakery-box-hq-token" "$GH_LOG"
check "POST access_tokens nur für hq, nur Contents + PRs" grep -q '^POST /app/installations/4242/access_tokens jwt=ok .*type=application/json body={"repositories":\["hq"\],"permissions":{"contents":"write","pull_requests":"write"}}$' "$GH_LOG"
: >"$GH_LOG"
expect 0 "GH_APP_PERMISSIONS=- (alle Rechte der Installation)" env "${GH_ENV[@]}" GH_APP_PERMISSIONS=- node "$SCRIPTS/gh-app-token.mjs" H-Bakery/hq
check "Body ohne permissions" grep -q 'body={"repositories":\["hq"\]}$' "$GH_LOG"
expect 2 "GH_APP_PERMISSIONS ungültig" env "${GH_ENV[@]}" GH_APP_PERMISSIONS="contents=write" node "$SCRIPTS/gh-app-token.mjs" H-Bakery/hq
expect 2 "Aufruf ohne OWNER/REPO" env "${GH_ENV[@]}" node "$SCRIPTS/gh-app-token.mjs" hq
expect 2 "GH_APP_ID leer" env "${GH_ENV[@]}" GH_APP_ID= node "$SCRIPTS/gh-app-token.mjs" H-Bakery/hq
expect 2 "Schlüssel fehlt" env "${GH_ENV[@]}" GH_APP_KEY="$GH_DIR/nix.pem" node "$SCRIPTS/gh-app-token.mjs" H-Bakery/hq
expect 2 "kein RSA-Schlüssel" env "${GH_ENV[@]}" GH_APP_KEY="$GH_DIR/ec.pem" node "$SCRIPTS/gh-app-token.mjs" H-Bakery/hq
expect 2 "falscher Schlüssel -> GitHub 401" env "${GH_ENV[@]}" GH_APP_KEY="$GH_DIR/fremd.pem" node "$SCRIPTS/gh-app-token.mjs" H-Bakery/hq
check "Attrappe hat die Signatur abgelehnt" grep -q "jwt=FEHLER(signatur)" "$GH_LOG"
check "Meldung: App-ID und Schlüssel" log_has "passen GH_APP_ID und Schlüssel zusammen"

HQT_OUT="$BAKERY_ETC/hq-token"
HQT_ENV=("${GH_ENV[@]}" HQ_GITHUB_TOKEN_FILE="$HQT_OUT" HQ_TOKEN_GROUP="$(id -gn)" NODE_BIN="$(command -v node)")
expect 0 "hq-token.sh ohne GH_APP_ID: nichts zu tun" env "${HQT_ENV[@]}" GH_APP_ID= "$SCRIPTS/hq-token.sh"
check "Log: nicht eingerichtet, keine Datei" sh -c "grep -q 'nicht eingerichtet' '$TEST_TMP/last.log' && test ! -e '$HQT_OUT'"
: >"$GH_LOG"
expect 0 "hq-token.sh erneuert das Token" env "${HQT_ENV[@]}" "$SCRIPTS/hq-token.sh"
check "Token-Datei enthält das Token" test "$(cat "$HQT_OUT")" = "$FAKE_TOKEN"
check "Token-Datei 0640" test "$(file_mode "$HQT_OUT")" = "640"
check "Token-Datei Gruppe $(id -gn)" test "$(stat -c %G "$HQT_OUT" 2>/dev/null || stat -f %Sg "$HQT_OUT")" = "$(id -gn)"
check "Token nicht im Log" sh -c "! grep -q '$FAKE_TOKEN' '$TEST_TMP/last.log' && grep -q 'erneuert' '$TEST_TMP/last.log'"
check "Repo aus HQ_REPO_URL-Vorgabe: H-Bakery/hq" grep -q "^GET /repos/H-Bakery/hq/installation jwt=ok" "$GH_LOG"
check "keine Temp-Datei übrig" sh -c "! ls -A '$BAKERY_ETC' | grep -q '^\.hq-token\.'"
: >"$GH_LOG"
expect 0 "Repo aus SSH-URL" env "${HQT_ENV[@]}" HQ_REPO_URL=git@github.com:Beispiel-Org/hq-test.git "$SCRIPTS/hq-token.sh"
check "GET /repos/Beispiel-Org/hq-test/installation" grep -q "^GET /repos/Beispiel-Org/hq-test/installation " "$GH_LOG"
check "repositories: [hq-test]" grep -q 'body={"repositories":\["hq-test"\]' "$GH_LOG"
expect 2 "HQ_REPO_URL ohne GitHub" env "${HQT_ENV[@]}" HQ_REPO_URL=https://git.example.invalid/hq.git "$SCRIPTS/hq-token.sh"

touch -t 202001010000 "$HQT_OUT"
gh_mode not-installed
expect 4 "App nicht installiert -> exit 4" env "${HQT_ENV[@]}" "$SCRIPTS/hq-token.sh"
check "alte Datei bleibt, Log nennt ihr Alter" sh -c "test \"\$(cat '$HQT_OUT')\" = '$FAKE_TOKEN' && grep -q 'bleibt (vor [0-9]* min erneuert' '$TEST_TMP/last.log'"
gh_mode forbidden
expect 4 "Rechte fehlen (422) -> exit 4" env "${HQT_ENV[@]}" "$SCRIPTS/hq-token.sh"
gh_mode bad-token
expect 3 "zweizeiliges Token von GitHub -> exit 3" env "${HQT_ENV[@]}" "$SCRIPTS/hq-token.sh"
check "Datei unverändert (alt)" sh -c "test \"\$(cat '$HQT_OUT')\" = '$FAKE_TOKEN' && ! grep -q zwei '$HQT_OUT'"
gh_mode error
expect 3 "GitHub 502 -> exit 3" env "${HQT_ENV[@]}" "$SCRIPTS/hq-token.sh"
gh_mode ok
expect 3 "GitHub nicht erreichbar -> exit 3" env "${HQT_ENV[@]}" GITHUB_API_URL="http://127.0.0.1:$P_CLOSED" "$SCRIPTS/hq-token.sh"
check "keine Temp-Datei nach Fehlern" sh -c "! ls -A '$BAKERY_ETC' | grep -q '^\.hq-token\.'"
chmod 640 "$GH_DIR/app.pem"
expect 2 "Schlüssel für die Gruppe lesbar -> exit 2" env "${HQT_ENV[@]}" "$SCRIPTS/hq-token.sh"
check "Meldung: chmod 600" log_has "chmod 600"
chmod 600 "$GH_DIR/app.pem"
expect 2 "Schlüssel fehlt -> exit 2" env "${HQT_ENV[@]}" GH_APP_KEY="$GH_DIR/nix.pem" "$SCRIPTS/hq-token.sh"
expect 0 "danach wieder frisch" env "${HQT_ENV[@]}" "$SCRIPTS/hq-token.sh"
check "Datei wieder jung" test "$(bash -c '. "$1"; file_age_min "$2"' _ "$SCRIPTS/lib.sh" "$HQT_OUT")" -lt 2
check "Attrappe hat das Token nie geloggt" sh -c "! grep -q '$FAKE_TOKEN' '$GH_LOG'"
stop_stub "$P_TG"
rm -f "$HQT_OUT"

# ---------------------------------------------------------------------------
echo "health.sh"

TG_LOG="$TEST_TMP/telegram.log"
: >"$TG_LOG"
start_stub "$P_API" "$TEST_TMP/api-stub.log"
start_stub "$P_MGMT" "$TEST_TMP/mgmt-stub.log"
start_stub "$P_TG" "$TG_LOG"

export HEALTH_API_URL="http://127.0.0.1:$P_API/health"
export HEALTH_MGMT_URL="http://127.0.0.1:$P_MGMT/"
export HEALTH_RETRY_DELAY=0
export HEALTH_CHECKS="api management"
export HEALTH_HOST_LABEL="testbox"
TG_ENV=(TELEGRAM_BOT_TOKEN=123:geheim TELEGRAM_CHAT_ID=42 TELEGRAM_API_URL="http://127.0.0.1:$P_TG")
rm -f "$STATE_DIR/health.state"

tg_count() { grep -c '^POST' "$TG_LOG" 2>/dev/null || true; }

expect 0 "alles gesund" env "${TG_ENV[@]}" "$SCRIPTS/health.sh"
check "keine Nachricht beim ersten gesunden Lauf" test "$(tg_count)" = "0"

expect 1 "API aus -> Störung" env "${TG_ENV[@]}" HEALTH_API_URL="http://127.0.0.1:$P_CLOSED/health" "$SCRIPTS/health.sh"
check "eine Telegram-Nachricht" test "$(tg_count)" = "1"
check "Nachricht nennt die API" grep -q "STÖRUNG Bäckerei-Box testbox" "$TG_LOG"
check "Token nicht im Stub-Log" sh -c "! grep -q geheim '$TG_LOG'"

expect 1 "API weiter aus -> keine zweite Nachricht" env "${TG_ENV[@]}" HEALTH_API_URL="http://127.0.0.1:$P_CLOSED/health" "$SCRIPTS/health.sh"
check "weiterhin eine Nachricht" test "$(tg_count)" = "1"

expect 0 "API wieder da -> Entwarnung" env "${TG_ENV[@]}" "$SCRIPTS/health.sh"
check "zweite Nachricht: WIEDER OK" sh -c "test \"\$(grep -c '^POST' '$TG_LOG')\" = 2 && grep -q 'WIEDER OK auf testbox' '$TG_LOG'"

expect 1 "Telegram nicht erreichbar bei Störung" env TELEGRAM_BOT_TOKEN=1 TELEGRAM_CHAT_ID=1 TELEGRAM_API_URL="http://127.0.0.1:$P_CLOSED2" HEALTH_MGMT_URL="http://127.0.0.1:$P_CLOSED/" "$SCRIPTS/health.sh"
check "Zustand bleibt ok, damit erneut gemeldet wird" grep -q "management=ok" "$STATE_DIR/health.state"
expect 1 "nächster Lauf meldet nach" env "${TG_ENV[@]}" HEALTH_MGMT_URL="http://127.0.0.1:$P_CLOSED/" "$SCRIPTS/health.sh"
check "Nachricht nennt die Verwaltung" grep -q "Verwaltung (Web-App): keine Verbindung" "$TG_LOG"
expect 0 "zurück auf gesund" env "${TG_ENV[@]}" "$SCRIPTS/health.sh"

before="$(tg_count)"
touch "$STATE_DIR/maintenance"
expect 1 "Wartung: Störung ohne Nachricht" env "${TG_ENV[@]}" HEALTH_API_URL="http://127.0.0.1:$P_CLOSED/health" "$SCRIPTS/health.sh"
check "keine Nachricht während Wartung" test "$(tg_count)" = "$before"
check "Zustand während Wartung unverändert" grep -q "api=ok" "$STATE_DIR/health.state"
rm -f "$STATE_DIR/maintenance"

expect 1 "ohne Telegram: Störung nur im Log" env HEALTH_API_URL="http://127.0.0.1:$P_CLOSED/health" "$SCRIPTS/health.sh"
check "Log sagt, dass Telegram fehlt" log_has "Telegram nicht konfiguriert"
# Fehlender Alarmkanal: eigener Zustand OFFEN, einmal gemeldet, macht keinen Lauf rot
check "Log: Alarmkanal OFFEN" log_has "Alarmkanal: OFFEN - Telegram nicht eingerichtet"
check "einmal als NICHT EINGERICHTET im Log" log_has "NICHT EINGERICHTET auf testbox"
expect 0 "ohne Telegram: wieder gesund" "$SCRIPTS/health.sh"
check "fehlender Alarmkanal wird nicht erneut gemeldet" sh -c "! grep -q 'NICHT EINGERICHTET' '$TEST_TMP/last.log' && grep -q 'Alarmkanal: OFFEN' '$TEST_TMP/last.log'"
check "Zustand alarm=open" grep -q "^alarm=open" "$STATE_DIR/health.state"
before="$(tg_count)"
expect 0 "Telegram eingerichtet -> Bestätigung über den neuen Kanal" env "${TG_ENV[@]}" "$SCRIPTS/health.sh"
check "eine Nachricht: Alarmkanal jetzt eingerichtet" sh -c "test \"\$(grep -c '^POST' '$TG_LOG')\" = $((before + 1)) && grep -q 'Alarmkanal (jetzt eingerichtet)' '$TG_LOG'"

mkdir -p "$BAKERY_VAR/backup"
expect 1 "Backup-Prüfung: noch nie gesichert" env HEALTH_CHECKS="backup" "$SCRIPTS/health.sh"
touch -t 202001010000 "$BAKERY_VAR/backup/last-success"
expect 1 "Backup-Prüfung: zu alt" env HEALTH_CHECKS="backup" "$SCRIPTS/health.sh"
# Off-site-Ziel nicht eingerichtet (Q4): entsteht die lokale Kopie der Nacht,
# ist das OFFEN - einmal gemeldet, der Lauf bleibt grün (sonst wäre die Unit
# bis zur Antwort des Inhabers alle 5 Minuten rot und ein echter Ausfall unsichtbar).
mkdir -p "$BAKERY_VAR/backup/current"
touch "$BAKERY_VAR/backup/current/bakery.db"
rm -f "$STATE_DIR/health.state"
before="$(tg_count)"
expect 0 "Backup ohne Off-site-Ziel, lokale Kopie frisch -> offen, nicht rot" env "${TG_ENV[@]}" HEALTH_CHECKS="backup" "$SCRIPTS/health.sh"
check "Log: Backup OFFEN, nennt Q4" log_has "Backup: OFFEN - Off-site-Backup nicht eingerichtet .*Q4"
check "Zustand backup=open" grep -q "^backup=open" "$STATE_DIR/health.state"
check "einmal gemeldet: NICHT EINGERICHTET" sh -c "test \"\$(grep -c '^POST' '$TG_LOG')\" = $((before + 1)) && grep -q 'NICHT EINGERICHTET auf testbox' '$TG_LOG'"
expect 0 "nächster Lauf: weiter offen" env "${TG_ENV[@]}" HEALTH_CHECKS="backup" "$SCRIPTS/health.sh"
check "keine zweite Nachricht" test "$(tg_count)" = "$((before + 1))"
expect 1 "mit Off-site-Ziel zählt nur last-success -> gestört" env "${TG_ENV[@]}" HEALTH_CHECKS="backup" RESTIC_REPOSITORY="$TEST_TMP/repo" "$SCRIPTS/health.sh"
check "Meldung: STÖRUNG Backup" grep -q "Backup: Backup: letzter Erfolg vor" "$TG_LOG"
touch -t 202001010000 "$BAKERY_VAR/backup/current/bakery.db"
expect 1 "ohne Off-site-Ziel, lokale Kopie zu alt -> gestört" env "${TG_ENV[@]}" HEALTH_CHECKS="backup" "$SCRIPTS/health.sh"
check "Log nennt die lokale Kopie und journalctl" log_has "lokale DB-Kopie: letzter Erfolg vor .*journalctl -u bakery-backup"
rm -rf "$BAKERY_VAR/backup/current"
touch "$BAKERY_VAR/backup/last-success"
expect 0 "Backup-Prüfung: frisch" env HEALTH_CHECKS="backup" "$SCRIPTS/health.sh"
expect 0 "hq-Sync-Prüfung: frisch" env HEALTH_CHECKS="hq-sync" "$SCRIPTS/health.sh"
expect 0 "Platten-Prüfung" env HEALTH_CHECKS="disk" "$SCRIPTS/health.sh"
expect 1 "Platten-Prüfung mit Grenze 0 %" env HEALTH_CHECKS="disk" DISK_MAX_PERCENT=0 "$SCRIPTS/health.sh"
expect 2 "unbekannte Prüfung" env HEALTH_CHECKS="quatsch" "$SCRIPTS/health.sh"
expect 0 "hq-token-Prüfung ohne GitHub-App übersprungen" env HEALTH_CHECKS="hq-token" HQ_GITHUB_TOKEN_FILE="$TOKF" "$SCRIPTS/health.sh"
check "Log: übersprungen" log_has "GitHub-Token-Prüfung übersprungen"
expect 1 "hq-token: Datei fehlt" env HEALTH_CHECKS="hq-token" GH_APP_ID=123456 HQ_GITHUB_TOKEN_FILE="$TEST_TMP/tok/nix" "$SCRIPTS/health.sh"
check "Meldung nennt journalctl -u bakery-hq-token" log_has "GitHub-Token (hq): GESTÖRT - GitHub-App-Token: noch nie erfolgreich .*journalctl -u bakery-hq-token"
touch -t 202001010000 "$TOKF"
expect 1 "hq-token: älter als 70 min" env HEALTH_CHECKS="hq-token" GH_APP_ID=123456 HQ_GITHUB_TOKEN_FILE="$TOKF" "$SCRIPTS/health.sh"
expect 0 "hq-token: fester HQ_GITHUB_TOKEN -> übersprungen" env HEALTH_CHECKS="hq-token" GH_APP_ID=123456 HQ_GITHUB_TOKEN=fest HQ_GITHUB_TOKEN_FILE="$TOKF" "$SCRIPTS/health.sh"
touch "$TOKF"
expect 0 "hq-token: frisch" env HEALTH_CHECKS="hq-token" GH_APP_ID=123456 HQ_GITHUB_TOKEN_FILE="$TOKF" "$SCRIPTS/health.sh"
check "Token nicht im Log" sh -c "! grep -q ghs_synthetic '$TEST_TMP/last.log'"

# HTTPS über "Caddy" (Stub mit selbst signiertem Zertifikat auf P_TLS)
TLS_HOST="intern.baeckerei.test"
openssl req -x509 -newkey rsa:2048 -nodes -days 200 -subj "/CN=$TLS_HOST" \
  -addext "subjectAltName=DNS:$TLS_HOST" -keyout "$TEST_TMP/tls.key" -out "$TEST_TMP/tls.crt" >/dev/null 2>&1
start_stub "$P_TLS" "$TEST_TMP/tls-stub.log" "$TEST_TMP/tls.crt" "$TEST_TMP/tls.key"
TLS_ENV=(HEALTH_CHECKS=tls HEALTH_TLS_HOST="$TLS_HOST" HEALTH_TLS_PORT="$P_TLS" HEALTH_TLS_CAFILE="$TEST_TMP/tls.crt")
expect 0 "TLS ohne HEALTH_TLS_HOST übersprungen" env HEALTH_CHECKS=tls HEALTH_TLS_HOST= "$SCRIPTS/health.sh"
check "Log: übersprungen" log_has "TLS-Prüfung übersprungen"
expect 0 "TLS gültig, Restlaufzeit reicht" env "${TLS_ENV[@]}" "$SCRIPTS/health.sh"
expect 1 "TLS: Zertifikat läuft bald ab (Grenze 300 Tage)" env "${TLS_ENV[@]}" HEALTH_TLS_MIN_DAYS=300 "$SCRIPTS/health.sh"
check "Meldung nennt Ablauf und acme" sh -c "grep -q 'weniger als 300 Tagen' '$TEST_TMP/last.log' && grep -q 'acme' '$TEST_TMP/last.log'"
expect 1 "TLS: Zertifikat nicht vertrauenswürdig" env "${TLS_ENV[@]}" HEALTH_TLS_CAFILE= "$SCRIPTS/health.sh"
check "Meldung: keine gültige HTTPS-Verbindung" log_has "keine gültige HTTPS-Verbindung"
expect 1 "TLS: Caddy aus" env "${TLS_ENV[@]}" HEALTH_TLS_PORT="$P_CLOSED" "$SCRIPTS/health.sh"
expect 0 "TLS wieder gut" env "${TLS_ENV[@]}" "$SCRIPTS/health.sh"

# ---------------------------------------------------------------------------
echo "backup.sh / restore.sh"

export DB_PATH="$BAKERY_VAR/bakery.db"
export BACKUP_DIR="$BAKERY_VAR/backup"
cp "$DB" "$DB_PATH"
rm -f "$BACKUP_DIR/last-success"
NO_RESTIC_PATH="/usr/bin:/bin:/usr/sbin:/sbin:$(dirname "$(command -v node)")"

expect 2 "DB fehlt" env DB_PATH="$TEST_TMP/gibtsnicht.db" "$SCRIPTS/backup.sh"
expect 10 "CLI-Kopie ok, restic fehlt -> exit 10" env PATH="$NO_RESTIC_PATH" BACKUP_SQLITE_METHOD=cli "$SCRIPTS/backup.sh"
check "Meldung: restic nicht installiert" log_has "restic ist nicht installiert"
check "lokale Kopie trotzdem da" sh -c "ls '$BACKUP_DIR'/snapshots/bakery-nightly-*.db >/dev/null"
check "kein last-success ohne Off-site" test ! -e "$BACKUP_DIR/last-success"
expect 10 "node-Kopie (ohne sqlite3-CLI) ok, restic fehlt" env PATH="$NO_RESTIC_PATH" BACKUP_SQLITE_METHOD=node APP_DIR="$REPO_ROOT" "$SCRIPTS/backup.sh"
check "Log nennt Methode node" log_has "lokale Kopie ok (node"
expect 5 "node-Kopie ohne sqlite3-Modul -> exit 5" env PATH="$NO_RESTIC_PATH" BACKUP_SQLITE_METHOD=node APP_DIR="$TEST_TMP/leer" "$SCRIPTS/backup.sh"

for _ in 1 2 3; do
  env BACKUP_KEEP_LOCAL=2 "$SCRIPTS/backup.sh" --local-only --label probe >"$TEST_TMP/last.log" 2>&1
  sleep 1
done
check "lokale Aufbewahrung: 2 von 3 behalten" test "$(find "$BACKUP_DIR/snapshots" -name 'bakery-probe-*.db' | wc -l | tr -d ' ')" = "2"
expect 2 "ungültiges Label" "$SCRIPTS/backup.sh" --local-only --label 'a b'

# Aufruf aus einem Verzeichnis, das der ausführende Benutzer nicht betreten darf
# (auf der Box: `sudo deploy.sh` aus /home/<admin>, backup.sh läuft als bakery).
# GNU find bricht dort ab ("Failed to restore initial working directory"); die
# Attrappe verhält sich auf macOS genauso. Die Skripte wechseln deshalb nach /.
NOCWD="$TEST_TMP/nocwd"
CWDBIN="$TEST_TMP/cwdbin"
REAL_FIND="$(command -v find)"
mkdir -p "$NOCWD" "$CWDBIN"
cat >"$CWDBIN/find" <<EOF
#!/bin/sh
if ! ls . >/dev/null 2>&1; then
  echo "find: Failed to restore initial working directory: Permission denied" >&2
  exit 1
fi
exec "$REAL_FIND" "\$@"
EOF
chmod +x "$CWDBIN/find"
from_nocwd() {
  local rc=0
  (cd "$NOCWD" && chmod 000 "$NOCWD" && PATH="$CWDBIN:$PATH" "$@") || rc=$?
  chmod 755 "$NOCWD"
  return "$rc"
}
if [ "$(id -u)" -ne 0 ]; then
  expect 1 "Attrappe: find scheitert im unlesbaren Verzeichnis" from_nocwd find "$BACKUP_DIR/snapshots" -maxdepth 1 -name 'bakery-probe-*.db'
fi
expect 0 "backup.sh --local-only aus unlesbarem Verzeichnis" from_nocwd "$SCRIPTS/backup.sh" --local-only --label cwd
check "Kopie angelegt und als ok gemeldet" sh -c "grep -q 'lokale Kopie ok' '$TEST_TMP/last.log' && ! grep -q 'Failed to restore' '$TEST_TMP/last.log' && ls '$BACKUP_DIR'/snapshots/bakery-cwd-*.db >/dev/null"

# restic-Attrappe: protokolliert die Aufrufe
FAKEBIN="$TEST_TMP/fakebin"
mkdir -p "$FAKEBIN"
cat >"$FAKEBIN/restic" <<EOF
#!/bin/sh
echo "restic \$*" >>"$TEST_TMP/restic.log"
exit \${FAKE_RESTIC_EXIT:-0}
EOF
chmod +x "$FAKEBIN/restic"
printf 'testpasswort\n' >"$BAKERY_ETC/restic-password"
printf 'TELEGRAM_CHAT_ID=1\n' >"$BAKERY_ETC/ops.env"
printf 'PORT=5000\n' >"$BAKERY_ETC/bakery.env"
printf 'ghs_synthetic_backup\n' >"$BAKERY_ETC/hq-token"
printf 'kein echter Schlüssel\n' >"$BAKERY_ETC/github-app.pem"
printf 'ghs_synthetic_backup2\n' >"$BAKERY_ETC/anderes-token"

expect 11 "restic da, Ziel fehlt -> exit 11" env PATH="$FAKEBIN:$PATH" "$SCRIPTS/backup.sh"
check "Meldung nennt Q4" log_has "Q4"
expect 11 "Passwortdatei fehlt -> exit 11" env PATH="$FAKEBIN:$PATH" RESTIC_REPOSITORY="$TEST_TMP/repo" RESTIC_PASSWORD_FILE="$TEST_TMP/nix" "$SCRIPTS/backup.sh"
rm -f "$BACKUP_DIR/last-success" "$TEST_TMP/restic.log"
expect 0 "voller Lauf mit restic-Attrappe" env PATH="$FAKEBIN:$PATH" RESTIC_REPOSITORY="$TEST_TMP/repo" RESTIC_PASSWORD_FILE="$BAKERY_ETC/restic-password" "$SCRIPTS/backup.sh"
check "restic backup mit current/bakery.db" grep -q "restic backup .*backup/current/bakery.db" "$TEST_TMP/restic.log"
check "Backup klappt ohne Belegordner" sh -c "! grep -q '/belege' '$TEST_TMP/restic.log'"
mkdir -p "$BAKERY_VAR/belege" "$TEST_TMP/eigene belege" "$TEST_TMP/extra"
expect 0 "Belegordner im Off-site-Backup" env PATH="$FAKEBIN:$PATH" RESTIC_REPOSITORY="$TEST_TMP/repo" RESTIC_PASSWORD_FILE="$BAKERY_ETC/restic-password" "$SCRIPTS/backup.sh"
check "Standardordner im restic-Aufruf" grep -Fq "$BAKERY_VAR/belege" "$TEST_TMP/restic.log"
expect 0 "eigener Belegordner neben BACKUP_EXTRA_PATHS" env PATH="$FAKEBIN:$PATH" RECEIPTS_DIR="$TEST_TMP/eigene belege" BACKUP_EXTRA_PATHS="$TEST_TMP/extra" RESTIC_REPOSITORY="$TEST_TMP/repo" RESTIC_PASSWORD_FILE="$BAKERY_ETC/restic-password" "$SCRIPTS/backup.sh"
check "eigener Belegordner im restic-Aufruf" grep -Fq "$TEST_TMP/eigene belege" "$TEST_TMP/restic.log"
check "Zusatzpfad weiterhin im restic-Aufruf" grep -Fq "$TEST_TMP/extra" "$TEST_TMP/restic.log"

check "Passwortdatei nicht im Backup" sh -c "! grep -q 'restic-password' '$TEST_TMP/restic.log'"
check "ops.env nicht im Backup" sh -c "! grep -q 'ops.env' '$TEST_TMP/restic.log'"
check "GitHub-App-Schlüssel und Token nicht im Backup" sh -c "! grep -q 'github-app.pem\|hq-token' '$TEST_TMP/restic.log'"
: >"$TEST_TMP/restic.log"
expect 0 "abweichende HQ_GITHUB_TOKEN_FILE/GH_APP_KEY nicht im Backup" env PATH="$FAKEBIN:$PATH" HQ_GITHUB_TOKEN_FILE="$BAKERY_ETC/anderes-token" RESTIC_REPOSITORY="$TEST_TMP/repo" RESTIC_PASSWORD_FILE="$BAKERY_ETC/restic-password" "$SCRIPTS/backup.sh"
check "anderes-token fehlt im restic-Aufruf" sh -c "grep -q 'restic backup' '$TEST_TMP/restic.log' && ! grep -q 'anderes-token' '$TEST_TMP/restic.log'"
check "bakery.env im Backup" grep -q "restic backup .*$BAKERY_ETC/bakery.env" "$TEST_TMP/restic.log"
check "forget --keep-daily 14 --keep-weekly 8 --prune" grep -q "restic forget .*--keep-daily 14 --keep-weekly 8 --prune" "$TEST_TMP/restic.log"
check "last-success geschrieben" test -f "$BACKUP_DIR/last-success"
: >"$TEST_TMP/restic.log"
mkdir -p "$TEST_TMP/creds" && printf 'credpw\n' >"$TEST_TMP/creds/restic-password"
expect 0 "RESTIC_FORGET=0 + Credential aus systemd" env PATH="$FAKEBIN:$PATH" RESTIC_FORGET=0 CREDENTIALS_DIRECTORY="$TEST_TMP/creds" RESTIC_REPOSITORY="$TEST_TMP/repo" RESTIC_PASSWORD_FILE="$TEST_TMP/nix" "$SCRIPTS/backup.sh"
check "kein forget bei RESTIC_FORGET=0" sh -c "! grep -q 'restic forget' '$TEST_TMP/restic.log'"
check "Log: Append-only" log_has "RESTIC_FORGET=0"
expect 12 "restic backup schlägt fehl -> exit 12" env PATH="$FAKEBIN:$PATH" FAKE_RESTIC_EXIT=1 RESTIC_REPOSITORY="$TEST_TMP/repo" RESTIC_PASSWORD_FILE="$BAKERY_ETC/restic-password" "$SCRIPTS/backup.sh"

# Eine Kopie mit registrierten Originalen braucht einen vollständigen Belegordner.
RECEIPT_DB="$TEST_TMP/mit-belegen.db"
RECEIPT_BACKUP="$TEST_TMP/backup-belege"
RECEIPT_DIR="$TEST_TMP/registrierte belege"
RECEIPT_A="2026/11/$(printf 'a%.0s' {1..64}).pdf"
RECEIPT_B="2026/11/$(printf 'b%.0s' {1..64}).xml"
cp "$DB_PATH" "$RECEIPT_DB"
sqlite3 "$RECEIPT_DB" "CREATE TABLE receipt_files (path TEXT NOT NULL)"
receipt_backup() {
  env PATH="$FAKEBIN:$PATH" APP_DIR="$REPO_ROOT" DB_PATH="$RECEIPT_DB" BACKUP_DIR="$RECEIPT_BACKUP" \
    RECEIPTS_DIR="$RECEIPT_DIR" RESTIC_REPOSITORY="$TEST_TMP/repo" RESTIC_PASSWORD_FILE="$BAKERY_ETC/restic-password" "$@" "$SCRIPTS/backup.sh"
}
expect 0 "leere Belegtabelle ohne Ordner bleibt sicherbar" receipt_backup BACKUP_SQLITE_METHOD=cli
sqlite3 "$RECEIPT_DB" "INSERT INTO receipt_files VALUES ('$RECEIPT_A'), ('$RECEIPT_B')"
cp "$RECEIPT_BACKUP/last-success" "$TEST_TMP/receipt-last-success"
: >"$TEST_TMP/restic.log"
expect 15 "registrierte Originale ohne Ordner stoppen Off-site" receipt_backup BACKUP_SQLITE_METHOD=cli
check "Meldung nennt fehlenden Belegordner" log_has "Belegordner fehlt"
mkdir -p "$RECEIPT_DIR/2026/11"
printf 'synthetisches Original' >"$RECEIPT_DIR/$RECEIPT_A"
expect 15 "ein fehlendes Original stoppt Off-site trotz Ordner (Node-SQLite)" receipt_backup BACKUP_SQLITE_METHOD=node
check "fehlende Dateien starten weder restic backup noch forget" test ! -s "$TEST_TMP/restic.log"
check "fehlende Originale lassen last-success stehen" cmp "$TEST_TMP/receipt-last-success" "$RECEIPT_BACKUP/last-success"
check "lokale DB-Kopie bleibt bei Exit 15 erhalten" sh -c "ls '$RECEIPT_BACKUP'/snapshots/bakery-nightly-*.db >/dev/null"
printf 'zweites synthetisches Original' >"$RECEIPT_DIR/$RECEIPT_B"
expect 0 "vollständiger registrierter Belegbestand erlaubt wieder Off-site" receipt_backup BACKUP_SQLITE_METHOD=node
check "vollständige Belegablage wird übernommen und Aufbewahrung läuft" sh -c "grep -Fq '$RECEIPT_DIR' '$TEST_TMP/restic.log' && grep -q 'restic forget' '$TEST_TMP/restic.log'"

SNAP="$(find "$BACKUP_DIR/snapshots" -name 'bakery-nightly-*.db' | sort | tail -n 1)"
expect 0 "restore --from-file prüft die Kopie" "$SCRIPTS/restore.sh" --from-file "$SNAP" --target "$TEST_TMP/restore1"
check "restore zeigt Tabellen" log_has "users"
expect 6 "restore einer kaputten Datei" "$SCRIPTS/restore.sh" --from-file "$TEST_TMP/broken.db" --target "$TEST_TMP/restore2"
# relative Pfade gelten ab dem Verzeichnis des Aufrufers, obwohl das Skript nach / wechselt
restore_relative() { (cd "$TEST_TMP" && "$SCRIPTS/restore.sh" --from-file "${SNAP#"$TEST_TMP"/}" --target restore-relativ); }
expect 0 "restore mit relativen Pfaden" restore_relative
check "Kopie liegt im Verzeichnis des Aufrufers" test -f "$TEST_TMP/restore-relativ/bakery.db"

STUB_SYSTEMCTL="$FAKEBIN/systemctl"
cat >"$STUB_SYSTEMCTL" <<EOF
#!/bin/sh
if [ -e "$STATE_DIR/maintenance" ]; then m=ja; else m=nein; fi
echo "systemctl \$* wartung=\$m" >>"$TEST_TMP/systemctl.log"
EOF
chmod +x "$STUB_SYSTEMCTL"
printf 'wal' >"$DB_PATH-wal"
printf 'shm' >"$DB_PATH-shm"
expect 0 "restore --apply (Attrappe systemctl)" env RESTORE_ALLOW_NONROOT=1 SYSTEMCTL="$STUB_SYSTEMCTL" "$SCRIPTS/restore.sh" --from-file "$SNAP" --target "$TEST_TMP/restore3" --apply
check "API gestoppt und gestartet" sh -c "grep -q 'stop bakery-api' '$TEST_TMP/systemctl.log' && grep -q 'start bakery-api' '$TEST_TMP/systemctl.log'"
check "Wartung während stop/start gesetzt" sh -c "grep -q 'stop bakery-api.service wartung=ja' '$TEST_TMP/systemctl.log' && grep -q 'start bakery-api.service wartung=ja' '$TEST_TMP/systemctl.log'"
check "Wartung danach entfernt" test ! -e "$STATE_DIR/maintenance"
check "alte -wal/-shm beiseite gelegt" sh -c "test ! -e '$DB_PATH-wal' && test ! -e '$DB_PATH-shm' && ls '$DB_PATH'.vor-restore-*-wal >/dev/null"
expect 0 "eingespielte DB ist gültig" node "$SCRIPTS/sqlite-tool.js" check "$DB_PATH" "$REPO_ROOT"
expect 2 "--apply ohne root verweigert" "$SCRIPTS/restore.sh" --from-file "$SNAP" --apply
# laufendes Backup hält die Sperre -> kein Einspielen
if command -v flock >/dev/null 2>&1; then
  (flock 9 && sleep 5) 9>"$STATE_DIR/backup.lock" &
  holder=$!
  sleep 0.5
else
  mkdir "$STATE_DIR/backup.lockdir"
  holder=""
fi
: >"$TEST_TMP/systemctl.log"
expect 2 "--apply während eines Backups verweigert" env RESTORE_ALLOW_NONROOT=1 SYSTEMCTL="$STUB_SYSTEMCTL" "$SCRIPTS/restore.sh" --from-file "$SNAP" --target "$TEST_TMP/restore4" --apply
check "API nicht angefasst" test ! -s "$TEST_TMP/systemctl.log"
if [ -n "$holder" ]; then
  kill "$holder" 2>/dev/null
  wait "$holder" 2>/dev/null
else
  rmdir "$STATE_DIR/backup.lockdir"
fi

# ---------------------------------------------------------------------------
echo "deploy.sh"

W_ORIGIN="$TEST_TMP/website-origin.git"
W_SEED="$TEST_TMP/website-seed"
export BAKERY_ROOT="$TEST_TMP/opt"
git init --quiet --bare --initial-branch=main "$W_ORIGIN"
git init --quiet --initial-branch=main "$W_SEED"
printf '{"lockfileVersion": 3}\n' >"$W_SEED/package-lock.json"
# Attrappe von install.sh: deploy.sh ruft sie aus dem root-eigenen Klon auf.
mkdir -p "$W_SEED/deploy/scripts"
cat >"$W_SEED/deploy/scripts/install.sh" <<STUB
#!/bin/sh
echo "units \$* \$(git -C "\$(dirname "\$0")/../.." rev-parse HEAD)" >>"$TEST_TMP/units.log"
STUB
chmod +x "$W_SEED/deploy/scripts/install.sh"
git -C "$W_SEED" add -A && git -C "$W_SEED" commit --quiet -m "Release eins"
git -C "$W_SEED" remote add origin "$W_ORIGIN" && git -C "$W_SEED" push --quiet origin main
mkdir -p "$BAKERY_ROOT/releases"
git clone --quiet --bare "$W_ORIGIN" "$BAKERY_ROOT/repo.git"
git --git-dir="$BAKERY_ROOT/repo.git" config remote.origin.fetch '+refs/heads/*:refs/remotes/origin/*'
ln -s "$BAKERY_VAR/hq" "$BAKERY_ROOT/releases/hq"
git clone --quiet "$W_ORIGIN" "$TEST_TMP/src"

: >"$TEST_TMP/systemctl.log"
DEPLOY_ENV=(APP_USER="$(id -un)" SYSTEMCTL="$STUB_SYSTEMCTL" DEPLOY_SKIP_NATIVE_CHECK=1
  DEPLOY_HEALTH_TIMEOUT=3 DB_PATH="$TEST_TMP/keine.db" NEXT_PUBLIC_API_URL="https://intern.baeckerei.test"
  DEPLOY_UPDATE_UNITS=1 DEPLOY_SRC_DIR="$TEST_TMP/src"
  DEPLOY_INSTALL_CMD="mkdir -p node_modules && echo installiert > node_modules/.marker && env > '$TEST_TMP/install-env.txt'"
  DEPLOY_BUILD_CMD="mkdir -p dist/apps/bakery-api/bundle dist/apps/bakery-management/.next && echo '//' > dist/apps/bakery-api/bundle/main.js && echo test > dist/apps/bakery-management/.next/BUILD_ID && env > '$TEST_TMP/build-env.txt'")

# Release-Verzeichnisse heißen <sha12>-<Zeit>; verglichen wird der Commit-Teil.
rel() { basename "$(readlink "$BAKERY_ROOT/current")" | cut -c1-12; }
active_ok() { test -f "$(readlink "$BAKERY_ROOT/current")/.bakery-release" && test -f "$(readlink "$BAKERY_ROOT/current")/dist/apps/bakery-api/bundle/main.js"; }
sha12() { git -C "$W_SEED" rev-parse HEAD | cut -c1-12; }

# F4: leer = gleiche Origin (Caddy) - kein Abbruch, es geht bis zur REF-Suche.
expect 3 "leeres NEXT_PUBLIC_API_URL ist erlaubt (gleiche Origin)" env "${DEPLOY_ENV[@]}" NEXT_PUBLIC_API_URL= "$SCRIPTS/deploy.sh" gibtsnicht
expect 2 "NEXT_PUBLIC_API_URL aus der Vorlage -> Abbruch" env "${DEPLOY_ENV[@]}" NEXT_PUBLIC_API_URL=https://intern.example.de "$SCRIPTS/deploy.sh" main
check "Meldung nennt den Platzhalter" log_has "Platzhalter aus der Vorlage"
expect 2 "CORS_ORIGIN aus der Vorlage -> Abbruch" env "${DEPLOY_ENV[@]}" CORS_ORIGIN=https://intern.example.de "$SCRIPTS/deploy.sh" main
check "Meldung nennt den LAN-HTTP-Weg" log_has "LAN-HTTP-Betrieb (bis Q2) http://<IP oder Name der Box>"
# Q2: LAN-HTTP ohne Domain - CORS_ORIGIN http://<Box> bricht nicht ab (bis zur REF-Suche)
expect 3 "CORS_ORIGIN=http://<Box> (LAN-HTTP) ist erlaubt" env "${DEPLOY_ENV[@]}" NEXT_PUBLIC_API_URL= CORS_ORIGIN=http://192.0.2.10 "$SCRIPTS/deploy.sh" gibtsnicht
check "bis zur REF-Suche gekommen" log_has "REF nicht gefunden"
expect 2 "ungültiger REF" env "${DEPLOY_ENV[@]}" "$SCRIPTS/deploy.sh" "main;rm"
expect 3 "unbekannter REF" env "${DEPLOY_ENV[@]}" "$SCRIPTS/deploy.sh" gibtsnicht
# Erstes Deploy liest bakery.env/ops.env aus ETC2 (mit Geheimnis-Attrappen)
# und bekommt zusätzlich Geheimnisse aus der aufrufenden Umgebung.
expect 0 "erstes Deploy" env -u BAKERY_ENV_LOADED "${DEPLOY_ENV[@]}" BAKERY_ETC="$ETC2" \
  TELEGRAM_BOT_TOKEN=sentinel-tg-0815 RESTIC_PASSWORD=sentinel-restic-0815 "$SCRIPTS/deploy.sh" main
FIRST="$(sha12)"
check "npm ci sieht keine Geheimnisse" sh -c "test -s '$TEST_TMP/install-env.txt' && ! grep -q sentinel '$TEST_TMP/install-env.txt'"
check "Build sieht keine Geheimnisse" sh -c "test -s '$TEST_TMP/build-env.txt' && ! grep -q sentinel '$TEST_TMP/build-env.txt'"
check "Build sieht NEXT_PUBLIC_*/API_URL aus bakery.env" sh -c "grep -q '^NEXT_PUBLIC_API_URL=https://intern.baeckerei.test' '$TEST_TMP/build-env.txt' && grep -q '^NEXT_PUBLIC_PILOT_MODE=1' '$TEST_TMP/build-env.txt' && grep -q '^API_URL=' '$TEST_TMP/build-env.txt' && grep -q '^NODE_ENV=production' '$TEST_TMP/build-env.txt'"
check "npm ci ohne Build-Schlüssel" sh -c "! grep -q '^NEXT_PUBLIC_' '$TEST_TMP/install-env.txt' && grep -q '^HUSKY=0' '$TEST_TMP/install-env.txt'"
check "Units aus dem root-eigenen Klon, gleicher Commit" grep -q "units --units-only $(git -C "$W_SEED" rev-parse HEAD)" "$TEST_TMP/units.log"
check "current zeigt auf Release eins" test "$(rel)" = "$FIRST"
check "Dienste neu gestartet" grep -q "restart bakery-api.service" "$TEST_TMP/systemctl.log"
check "Wartungsmarkierung wieder entfernt" test ! -e "$STATE_DIR/maintenance"

printf 'zwei\n' >"$W_SEED/README.md"
git -C "$W_SEED" add -A && git -C "$W_SEED" commit --quiet -m "Release zwei" && git -C "$W_SEED" push --quiet origin main
SECOND="$(sha12)"
expect 0 "zweites Deploy (Lockfile gleich -> node_modules kopiert)" env "${DEPLOY_ENV[@]}" DEPLOY_INSTALL_CMD= "$SCRIPTS/deploy.sh"
check "Log: node_modules kopiert" log_has "kopiere node_modules"
check "node_modules im neuen Release" test -f "$BAKERY_ROOT/current/node_modules/.marker"
check "current zeigt auf Release zwei" test "$(rel)" = "$SECOND"
check "vorheriges Release vermerkt" test "$(cut -c1-12 "$STATE_DIR/deploy-previous")" = "$FIRST"
expect 0 "--status" env "${DEPLOY_ENV[@]}" "$SCRIPTS/deploy.sh" --status
check "Status nennt beide Releases" sh -c "grep -q '$FIRST' '$TEST_TMP/last.log' && grep -q '$SECOND' '$TEST_TMP/last.log'"
check "Status listet den hq-Symlink nicht" sh -c "! grep -q '  hq ' '$TEST_TMP/last.log'"

expect 0 "--rollback" env "${DEPLOY_ENV[@]}" "$SCRIPTS/deploy.sh" --rollback
check "current wieder Release eins" test "$(rel)" = "$FIRST"
expect 0 "erneut main (schon gebaut, kein Build)" env "${DEPLOY_ENV[@]}" "$SCRIPTS/deploy.sh" main
check "Log: schon gebaut" log_has "schon gebaut"
check "current wieder Release zwei" test "$(rel)" = "$SECOND"

ACTIVE_DIR="$(readlink "$BAKERY_ROOT/current")"
sleep 1
expect 0 "--no-restart --rebuild des aktiven Commits baut daneben" env "${DEPLOY_ENV[@]}" "$SCRIPTS/deploy.sh" --no-restart --rebuild main
check "current unverändert" test "$(readlink "$BAKERY_ROOT/current")" = "$ACTIVE_DIR"
check "laufendes Release beim Rebuild unangetastet" active_ok
check "zweiter Build desselben Commits liegt daneben" test "$(find "$BAKERY_ROOT/releases" -maxdepth 1 -name "$SECOND-*" | wc -l | tr -d ' ')" = "2"

printf 'drei\n' >"$W_SEED/README.md"
git -C "$W_SEED" add -A && git -C "$W_SEED" commit --quiet -m "Release drei" && git -C "$W_SEED" push --quiet origin main
THIRD="$(sha12)"
expect 7 "Health-Check schlägt fehl -> exit 7" env "${DEPLOY_ENV[@]}" HEALTH_API_URL="http://127.0.0.1:$P_CLOSED/health" "$SCRIPTS/deploy.sh" main
check "Rollback-Hinweis" log_has "deploy.sh --rollback"
check "Hinweis: erst Rollback, dann restore" awk '/1\. sudo .*deploy\.sh --rollback/ { r = NR } /restore\.sh --from-file/ { s = NR } END { exit !(r && s && r < s) }' "$TEST_TMP/last.log"
check "fehlgeschlagenes Release vermerkt" test "$(cut -c1-12 "$STATE_DIR/deploy-failed")" = "$THIRD"
expect 2 "restore --apply auf dem fehlgeschlagenen Release verweigert" env RESTORE_ALLOW_NONROOT=1 SYSTEMCTL="$STUB_SYSTEMCTL" "$SCRIPTS/restore.sh" --from-file "$SNAP" --target "$TEST_TMP/restore5" --apply
check "Meldung: erst --rollback" log_has "Erst: sudo .*deploy.sh --rollback"
check "kein automatisches Zurückschalten" test "$(rel)" = "$THIRD"
check "Wartungsmarkierung entfernt" test ! -e "$STATE_DIR/maintenance"
expect 0 "Rollback nach fehlgeschlagenem Deploy" env "${DEPLOY_ENV[@]}" "$SCRIPTS/deploy.sh" --rollback
check "zurück auf Release zwei" test "$(rel)" = "$SECOND"
check "deploy-failed nach Rollback entfernt" test ! -e "$STATE_DIR/deploy-failed"
expect 0 "restore --apply nach dem Rollback erlaubt" env RESTORE_ALLOW_NONROOT=1 SYSTEMCTL="$STUB_SYSTEMCTL" "$SCRIPTS/restore.sh" --from-file "$SNAP" --target "$TEST_TMP/restore6" --apply

sleep 1
expect 5 "Build ohne API-Bundle -> exit 5" env "${DEPLOY_ENV[@]}" DEPLOY_BUILD_CMD='mkdir -p dist' "$SCRIPTS/deploy.sh" --rebuild main
check "aktives Release unberührt" sh -c "test \"\$(basename \"\$(readlink '$BAKERY_ROOT/current')\" | cut -c1-12)\" = '$SECOND'"
check "aktives Release noch vollständig" active_ok

for n in vier fuenf; do
  printf '%s\n' "$n" >"$W_SEED/README.md"
  git -C "$W_SEED" add -A && git -C "$W_SEED" commit --quiet -m "Release $n" && git -C "$W_SEED" push --quiet origin main
  sleep 1
  env "${DEPLOY_ENV[@]}" KEEP_RELEASES=2 "$SCRIPTS/deploy.sh" main >"$TEST_TMP/last.log" 2>&1
done
count="$(find "$BAKERY_ROOT/releases" -mindepth 1 -maxdepth 1 -type d | wc -l | tr -d ' ')"
check "alte Releases aufgeräumt (2 behalten, $count da)" test "$count" = "2"
check "hq-Symlink unter releases/ bleibt" test -L "$BAKERY_ROOT/releases/hq"
check "Worktree-Liste aufgeräumt" sh -c "test \"\$(git --git-dir='$BAKERY_ROOT/repo.git' worktree list | grep -c releases/)\" = 2"

# DB vorhanden -> Kopie vor dem Umschalten
cp "$DB" "$TEST_TMP/live.db"
expect 0 "Deploy mit DB legt pre-deploy-Kopie an" env "${DEPLOY_ENV[@]}" DB_PATH="$TEST_TMP/live.db" APP_DIR="$REPO_ROOT" BACKUP_SQLITE_METHOD=cli "$SCRIPTS/deploy.sh" main
check "pre-deploy-Kopie vorhanden" sh -c "ls '$BACKUP_DIR'/snapshots/bakery-pre-deploy-*.db >/dev/null"
check "Pfad der Kopie vermerkt" sh -c "test -f \"\$(cat '$STATE_DIR/deploy-pre-db')\""
# ... auch wenn deploy.sh aus einem Verzeichnis gestartet wird, das der
# App-Benutzer nicht betreten darf (Deploy vom 12.11.: "DB-Kopie fehlgeschlagen",
# obwohl sie geschrieben war)
PRE_BEFORE="$(cat "$STATE_DIR/deploy-pre-db")"
sleep 1
expect 0 "Deploy aus unlesbarem Verzeichnis" from_nocwd env "${DEPLOY_ENV[@]}" DB_PATH="$TEST_TMP/live.db" APP_DIR="$REPO_ROOT" BACKUP_SQLITE_METHOD=cli "$SCRIPTS/deploy.sh" main
check "DB-Kopie zählt als gelungen" sh -c "! grep -q 'DB-Kopie vor dem Deploy fehlgeschlagen' '$TEST_TMP/last.log' && grep -q 'DB-Kopie vor dem Umschalten' '$TEST_TMP/last.log'"
check "neue Kopie vermerkt" sh -c "test -f \"\$(cat '$STATE_DIR/deploy-pre-db')\" && test \"\$(cat '$STATE_DIR/deploy-pre-db')\" != '$PRE_BEFORE'"

# Ein Commit, den es nur im Code-Repository der Box gibt (nicht auf origin),
# wird gebaut, aber nie aktiviert: der root-eigene Klon kennt ihn nicht.
EVIL="$TEST_TMP/evil"
git clone --quiet "$W_ORIGIN" "$EVIL"
printf 'manipuliert\n' >"$EVIL/README.md"
git -C "$EVIL" commit --quiet -am "nur lokal"
git -C "$EVIL" push --quiet "$BAKERY_ROOT/repo.git" HEAD:refs/heads/lokal
BEFORE_EVIL="$(readlink "$BAKERY_ROOT/current")"
expect 3 "Commit nicht auf origin -> nicht umgeschaltet" env "${DEPLOY_ENV[@]}" "$SCRIPTS/deploy.sh" lokal
check "current unverändert" test "$(readlink "$BAKERY_ROOT/current")" = "$BEFORE_EVIL"
check "Meldung nennt origin" log_has "nicht vorhanden"

# ---------------------------------------------------------------------------
# bakery-management.service (W4-Verifikation Runde 5): mit
# `--hostname 127.0.0.1` hielt Next die Rewrites des Proxys für externe URLs
# (es schreibt Loopback-Ziele auf `localhost` um) - 500 auf jeder Seite ohne
# gültiges Cookie. Gebunden wird über `localhost`, IPv4 zuerst.
UNIT_MGMT="$REPO_ROOT/deploy/systemd/bakery-management.service"
check "Verwaltung bindet über localhost, nicht 127.0.0.1" sh -c "grep '^ExecStart=' '$UNIT_MGMT' | grep -q -- '--hostname localhost ' && ! grep '^ExecStart=' '$UNIT_MGMT' | grep -q -- '--hostname 127.0.0.1'"
check "Verwaltung: localhost wird 127.0.0.1 (ipv4first)" sh -c "grep '^ExecStart=' '$UNIT_MGMT' | grep -q -- '/usr/bin/node --dns-result-order=ipv4first '"

# ---------------------------------------------------------------------------
# Optionale Whisper-Unit: Installation in der Kopierliste, Aktivierung von Hand.
check "Whisper-Unit vorhanden" test -f "$REPO_ROOT/deploy/systemd/bakery-whisper.service"
check "install.sh kopiert Whisper" grep -q '^UNITS=".*bakery-whisper\.service' "$SCRIPTS/install.sh"
check "install.sh aktiviert Whisper nicht" sh -c '
  ! grep -E "^TIMERS=|systemctl (enable|start|restart)" "$1" | grep -Eq "bakery-whisper|UNITS"
' _ "$SCRIPTS/install.sh"

# ---------------------------------------------------------------------------
echo "Relay: cloud-init.yaml (Hetzner-VM)"

CI_YAML="$REPO_ROOT/deploy/relay/cloud-init.yaml"
RELAY_FILES=("$CI_YAML" "$REPO_ROOT/deploy/relay/Caddyfile" "$REPO_ROOT/deploy/systemd/bakery-extern-tunnel.service" "$SCRIPTS/relay-tunnel.sh")
check "cloud-init: beginnt mit #cloud-config" sh -c "head -1 '$CI_YAML' | grep -qx '#cloud-config'"
no_owner_data() {
  # keine privaten Schlüssel, keine öffentlichen Schlüssel, keine ts.net-Namen, keine IP außer 127.0.0.1
  ! grep -Eq 'PRIVATE KEY|ssh-(ed25519|rsa|ecdsa) AAAA|\.ts\.net' "${RELAY_FILES[@]}" || return 1
  [ -z "$(grep -Eoh '[0-9]{1,3}(\.[0-9]{1,3}){3}' "${RELAY_FILES[@]}" | grep -vx '127\.0\.0\.1')" ]
}
check "Relay-Dateien: keine Schlüssel, ts.net-Namen oder fremden IP-Adressen" no_owner_data
CI_LOAD="$TEST_TMP/cloud-init.json"
if node -e "
const Y = require(require.resolve('yaml', { paths: ['$REPO_ROOT'] }))
const d = Y.parse(require('fs').readFileSync('$CI_YAML', 'utf8'))
const fs = require('fs')
fs.writeFileSync('$CI_LOAD', JSON.stringify(d))
for (const x of d.write_files) fs.writeFileSync('$TEST_TMP/ci-' + x.path.replace(/\//g, '_'), x.content)
" >"$TEST_TMP/last.log" 2>&1; then
  ok "cloud-init: YAML lässt sich lesen"
  CI_SSHD="$TEST_TMP/ci-_etc_ssh_sshd_config.d_00-relay.conf"
  CI_NFT="$TEST_TMP/ci-_etc_nftables.conf"
  CI_INST="$TEST_TMP/ci-_usr_local_sbin_relay-caddy-installieren"
  CI_APT="$TEST_TMP/ci-_etc_apt_apt.conf.d_52relay-unattended"
  check "cloud-init: eingebettetes Caddyfile = deploy/relay/Caddyfile" cmp -s "$TEST_TMP/ci-_usr_local_share_relay_Caddyfile" "$REPO_ROOT/deploy/relay/Caddyfile"
  check "cloud-init: Caddy-Drop-in setzt RELAY_HOST" grep -qx 'Environment=RELAY_HOST=api.baeckerei-heusser.de' "$TEST_TMP/ci-_etc_systemd_system_caddy.service.d_relay.conf"
  check "cloud-init: eingebettete Skripte haben gültige Bash-Syntax" sh -c "bash -n '$CI_INST' && bash -n '$TEST_TMP/ci-_usr_local_sbin_relay-selbsttest'"
  caddy_key_pinned() {
    grep -Eq '^CADDY_KEY_FPR="[0-9A-F]{40}"$' "$CI_INST" && grep -Fq 'exit 1' "$CI_INST" &&
      grep -Fq 'signed-by=/etc/apt/keyrings/caddy-stable.asc' "$CI_INST" &&
      ! grep -Eq 'curl .*(--insecure| -k )|trusted=yes|apt-key|allow-insecure' "$CI_INST"
  }
  check "cloud-init: Caddy-Schlüssel mit festem Fingerabdruck, Abbruch bei Abweichung, kein --insecure/trusted=yes" caddy_key_pinned
  caddy_order() {
    node -e "
const d = JSON.parse(require('fs').readFileSync('$CI_LOAD', 'utf8'))
const c = d.runcmd.map((x) => (Array.isArray(x) ? x.join(' ') : x)).filter((x) => x.includes('relay-caddy-installieren'))
// Installation, bei Fehler Abbruch VOR dem Einspielen des Caddyfiles und dem Start
const ok = c.length === 1 && /relay-caddy-installieren[^;]*\|\| \{ touch [^;]*; exit 0; \}; install [^;]*Caddyfile[^;]*&& [^;]*restart caddy/.test(c[0]) && !d.packages.includes('caddy')
process.exit(ok ? 0 : 1)"
  }
  check "cloud-init: Caddy wird nur nach bestandener Schlüsselprüfung installiert und gestartet" caddy_order
  nft_rules() {
    grep -Fq 'hook input priority 0; policy drop;' "$CI_NFT" && grep -Fq 'iif lo accept' "$CI_NFT" &&
      grep -Fq 'ct state established,related accept' "$CI_NFT" && grep -Fq 'meta l4proto { icmp, ipv6-icmp } accept' "$CI_NFT" &&
      grep -Fq 'tcp dport { 22, 80, 443 } accept' "$CI_NFT" && grep -Fq 'udp dport 443 accept' "$CI_NFT" &&
      ! grep -Eq 'dport (9000|2019)' "$CI_NFT"
  }
  check "cloud-init: nftables: Eingang verboten außer lo, established, ICMP, tcp 22/80/443, udp 443" nft_rules
  apt_rules() {
    grep -Fq 'Automatic-Reboot "true"' "$CI_APT" && grep -Fq 'Automatic-Reboot-Time "03:30"' "$CI_APT" && grep -Fq 'Unattended-Upgrade "1"' "$CI_APT"
  }
  check "cloud-init: unattended-upgrades mit Neustart um 03:30" apt_rules
  tunnel_user() {
    node -e "
const d = JSON.parse(require('fs').readFileSync('$CI_LOAD', 'utf8'))
const c = d.runcmd.map((x) => (Array.isArray(x) ? x.join(' ') : x)).join('\n')
process.exit(/useradd --system[^\n]*--shell \/usr\/sbin\/nologin tunnel/.test(c) && /install -m 0600 -o tunnel -g tunnel \/dev\/null \/home\/tunnel\/.ssh\/authorized_keys/.test(c) ? 0 : 1)"
  }
  check "cloud-init: Benutzer tunnel ohne Shell, leere authorized_keys (600)" tunnel_user
  if command -v sshd >/dev/null 2>&1 && command -v ssh-keygen >/dev/null 2>&1; then
    # sshd -T mit der echten Drop-in-Datei, eingebunden wie in Debian (Include vor dem Rest).
    ssh-keygen -q -t ed25519 -N '' -f "$TEST_TMP/hostkey" >/dev/null 2>&1 <<<y || true
    printf 'Include %s\nKbdInteractiveAuthentication no\nUsePAM yes\nX11Forwarding yes\nHostKey %s\n' "$CI_SSHD" "$TEST_TMP/hostkey" >"$TEST_TMP/sshd_config.test"
    sshd_want() { # BENUTZER SCHLÜSSEL WERT
      local got
      got="$(sshd -T -f "$TEST_TMP/sshd_config.test" -C "user=$1,host=localhost,addr=127.0.0.1" 2>"$TEST_TMP/last.log" | awk -v k="$2" '$1 == k { $1 = ""; sub(/^ /, ""); print }')"
      if [ "$got" = "$3" ]; then ok "sshd ($1): $2 = $3"; else nok "sshd ($1): $2 = '$got', erwartet '$3'" "$TEST_TMP/last.log"; fi
    }
    sshd_want root passwordauthentication no
    sshd_want root kbdinteractiveauthentication no
    sshd_want root permitrootlogin prohibit-password
    sshd_want root allowtcpforwarding no
    sshd_want root allowagentforwarding no
    sshd_want root x11forwarding no
    sshd_want tunnel allowtcpforwarding remote
    sshd_want tunnel permitlisten 127.0.0.1:9000
    sshd_want tunnel gatewayports no
    sshd_want tunnel permittty no
    sshd_want tunnel forcecommand /usr/sbin/nologin
    sshd_want tunnel clientaliveinterval 15
    sshd_want tunnel clientalivecountmax 3
    sshd_want tunnel passwordauthentication no
    sshd_want tunnel allowagentforwarding no
  else
    echo "  skip  sshd/ssh-keygen nicht vorhanden - sshd -T-Prüfung des Drop-ins übersprungen"
  fi
else
  echo "  skip  npm-Modul yaml fehlt - cloud-init-Prüfung übersprungen (npm ci)"
fi

# ---------------------------------------------------------------------------
echo "SSH-Tunnel der Box: Unit, install.sh, relay-tunnel.sh"

UNIT_TUN="$REPO_ROOT/deploy/systemd/bakery-extern-tunnel.service"
for l in 'User=bakery-tunnel' 'EnvironmentFile=/etc/bakery-tunnel/tunnel.env' 'Restart=always' 'RestartSec=10' 'StartLimitIntervalSec=0' \
         NoNewPrivileges=yes ProtectSystem=strict ProtectHome=yes PrivateTmp=yes PrivateDevices=yes 'CapabilityBoundingSet=' \
         'RestrictAddressFamilies=AF_INET AF_INET6 AF_UNIX' RestrictNamespaces=yes ProtectKernelTunables=yes LockPersonality=yes; do
  check "Tunnel-Unit: $l" grep -qxF "$l" "$UNIT_TUN"
done
# Fortsetzungszeilen (\) zusammenziehen, dann die ssh-Zeile prüfen
UNIT_EXEC="$(sed -e ':a' -e '/\\$/N; s/\\\n//; ta' "$UNIT_TUN" | grep '^ExecStart=' | tr -s ' ')"
for opt in "-NT" "-F /dev/null" "-i /etc/bakery-tunnel/id_ed25519" "IdentitiesOnly=yes" "BatchMode=yes" "StrictHostKeyChecking=yes" \
           "UserKnownHostsFile=/etc/bakery-tunnel/known_hosts" "ExitOnForwardFailure=yes" "ServerAliveInterval=15" "ServerAliveCountMax=3" \
           "PermitLocalCommand=no" '-p ${RELAY_SSH_PORT}' "-R 127.0.0.1:9000:127.0.0.1:8082" '${RELAY_SSH}'; do
  check "Tunnel-Unit: ssh-Option $opt" sh -c 'printf "%s" "$1" | grep -Fq -- "$2"' _ "$UNIT_EXEC" "$opt"
done
one_forward() { [ "$(printf '%s' "$UNIT_EXEC" | grep -oE -- ' -[RLD] ' | wc -l | tr -d ' ')" = 1 ]; }
check "Tunnel-Unit: genau eine Weiterleitung (-R), kein -L/-D" one_forward
check "Tunnel-Unit: nichts schreibbar, kein PrivateNetwork" sh -c "! grep -Eq '^(ReadWritePaths|PrivateNetwork)' '$UNIT_TUN'"
check "install.sh kopiert die Tunnel-Unit" grep -q '^UNITS=".*bakery-extern-tunnel\.service' "$SCRIPTS/install.sh"
check "install.sh schaltet die Tunnel-Unit nicht ein (nicht in TIMERS, kein enable/start)" sh -c '
  ! grep -E "^TIMERS=|systemctl (enable|start|restart)" "$1" | grep -Eq "bakery-extern-tunnel"
' _ "$SCRIPTS/install.sh"
tunnel_install() {
  grep -Fq 'TUNNEL_USER="${TUNNEL_USER:-bakery-tunnel}"' "$SCRIPTS/install.sh" && grep -Fq -- '--shell /usr/sbin/nologin' "$SCRIPTS/install.sh" &&
    grep -Fq 'install -d -m 0750 -o root -g "$TUNNEL_USER" "$TUNNEL_ETC"' "$SCRIPTS/install.sh"
}
check "install.sh legt bakery-tunnel (nologin) und /etc/bakery-tunnel (0750 root:bakery-tunnel) an" tunnel_install
check "relay-tunnel.sh ist ausführbar, Bash-Syntax ok" sh -c "test -x '$SCRIPTS/relay-tunnel.sh' && bash -n '$SCRIPTS/relay-tunnel.sh'"

RT="$SCRIPTS/relay-tunnel.sh"
TUN_ETC="$TEST_TMP/bakery-tunnel"
mkdir -p "$TUN_ETC"
chmod 750 "$TUN_ETC"
export TUNNEL_ETC="$TUN_ETC"
# Synthetische Hostschlüssel des "Relays"
ssh-keygen -q -t ed25519 -N '' -f "$TEST_TMP/relay-hostkey" >/dev/null 2>&1 <<<y || true
RELAY_PUB="$(awk '{print $2}' "$TEST_TMP/relay-hostkey.pub")"
ssh-keygen -q -t rsa -b 2048 -N '' -f "$TEST_TMP/relay-hostkey-rsa" >/dev/null 2>&1 <<<y || true
RSA_PUB="$(awk '{print $2}' "$TEST_TMP/relay-hostkey-rsa.pub")"
KH="$TEST_TMP/kh-gut"
printf '# relay.example.test:22 SSH-2.0-OpenSSH_9.2\nrelay.example.test ssh-ed25519 %s\n' "$RELAY_PUB" >"$KH"

expect 2 "relay-tunnel: ohne Befehl" "$RT"
expect 2 "relay-tunnel: unbekannter Befehl" "$RT" start
expect 2 "ziel: ohne Argumente" "$RT" ziel
expect 2 "ziel: zu viele Argumente" "$RT" ziel tunnel@relay.example.test 22 "$KH" extra
for bad in "relay.example.test" "@relay.example.test" "tunnel@" "-oProxyCommand=x@relay.example.test" "Tunnel@relay.example.test" "tunnel@-relay.example.test" \
           "tunnel@relay.example.test;id" "tunnel@relay.example.test x" "tunnel@relay" "tunnel@300.1.1.1" "tunnel@1.2.3" "tunnel@relay.example.test:22" 'tunnel@$(id).example.test' "tun nel@relay.example.test" \
           "tunnel@rel_ay.example.test" "$(printf 'tunnel@relay.example.test\nRELAY_X=1')"; do
  expect 2 "ziel: ungültiges Ziel abgelehnt: $(printf '%s' "$bad" | tr '\n' ' ')" "$RT" ziel "$bad" 22 "$KH"
done
for bad in 0 65536 99999 -1 22a 022 "" " 22" "22 " 2.2 0x16; do
  expect 2 "ziel: ungültiger Port abgelehnt: '$bad'" "$RT" ziel tunnel@relay.example.test "$bad" "$KH"
done
expect 2 "ziel: known_hosts-Datei fehlt" "$RT" ziel tunnel@relay.example.test 22 "$TEST_TMP/gibt-es-nicht"
ln -sf "$KH" "$TEST_TMP/kh-link"
expect 2 "ziel: known_hosts als Symlink abgelehnt" "$RT" ziel tunnel@relay.example.test 22 "$TEST_TMP/kh-link"
printf 'relay.example.test ssh-rsa %s\n' "$RSA_PUB" >"$TEST_TMP/kh-rsa"
expect 2 "ziel: nur ssh-ed25519 erlaubt (ssh-rsa abgelehnt)" "$RT" ziel tunnel@relay.example.test 22 "$TEST_TMP/kh-rsa"
printf '@cert-authority relay.example.test ssh-ed25519 %s\n' "$RELAY_PUB" >"$TEST_TMP/kh-ca"
expect 2 "ziel: @cert-authority abgelehnt" "$RT" ziel tunnel@relay.example.test 22 "$TEST_TMP/kh-ca"
printf '* ssh-ed25519 %s\n' "$RELAY_PUB" >"$TEST_TMP/kh-wild"
expect 2 "ziel: Platzhalter-Host abgelehnt" "$RT" ziel tunnel@relay.example.test 22 "$TEST_TMP/kh-wild"
printf 'andere.example.test ssh-ed25519 %s\n' "$RELAY_PUB" >"$TEST_TMP/kh-fremd"
expect 2 "ziel: Host-Feld passt nicht zum Ziel" "$RT" ziel tunnel@relay.example.test 22 "$TEST_TMP/kh-fremd"
printf '[relay.example.test]:2222 ssh-ed25519 %s\n' "$RELAY_PUB" >"$TEST_TMP/kh-port"
expect 2 "ziel: Host-Feld mit Port passt nicht zu Port 22" "$RT" ziel tunnel@relay.example.test 22 "$TEST_TMP/kh-port"
printf 'relay.example.test ssh-ed25519 %s extra\n' "$RELAY_PUB" >"$TEST_TMP/kh-extra"
expect 2 "ziel: zusätzliche Felder abgelehnt" "$RT" ziel tunnel@relay.example.test 22 "$TEST_TMP/kh-extra"
printf '# nur ein Kommentar\n' >"$TEST_TMP/kh-leer"
expect 2 "ziel: ohne Schlüsselzeile abgelehnt" "$RT" ziel tunnel@relay.example.test 22 "$TEST_TMP/kh-leer"
head -c 5000 /dev/zero | tr '\0' 'x' >"$TEST_TMP/kh-gross"
expect 2 "ziel: Datei über 4 kB abgelehnt" "$RT" ziel tunnel@relay.example.test 22 "$TEST_TMP/kh-gross"
check "ziel: nach Fehlern nichts geschrieben" test -z "$(ls -A "$TUN_ETC")"

expect 0 "ziel: gültiges Ziel (Port 22)" "$RT" ziel tunnel@relay.example.test 22 "$KH"
check "ziel: tunnel.env genau RELAY_SSH + RELAY_SSH_PORT" test "$(cat "$TUN_ETC/tunnel.env")" = "$(printf 'RELAY_SSH=tunnel@relay.example.test\nRELAY_SSH_PORT=22')"
check "ziel: known_hosts nur die Schlüsselzeile (ohne Kommentar)" test "$(cat "$TUN_ETC/known_hosts")" = "relay.example.test ssh-ed25519 $RELAY_PUB"
check "ziel: Rechte 640 für tunnel.env und known_hosts" test "$(file_mode "$TUN_ETC/tunnel.env")$(file_mode "$TUN_ETC/known_hosts")" = 640640
check "ziel: keine temporären Reste im Verzeichnis" test "$(ls -A "$TUN_ETC" | tr '\n' ' ')" = "known_hosts tunnel.env "
printf '[192.0.2.10]:2222 ssh-ed25519 %s\n' "$RELAY_PUB" >"$TEST_TMP/kh-ip"
expect 0 "ziel: IP-Adresse mit Port 2222 ([host]:port)" "$RT" ziel root@192.0.2.10 2222 "$TEST_TMP/kh-ip"
check "ziel: neuer Port in tunnel.env" grep -qx 'RELAY_SSH_PORT=2222' "$TUN_ETC/tunnel.env"
printf '2001:db8::10 ssh-ed25519 %s\n' "$RELAY_PUB" >"$TEST_TMP/kh-v6"
expect 0 "ziel: IPv6-Adresse" "$RT" ziel tunnel@2001:db8::10 22 "$TEST_TMP/kh-v6"
# Ein Fehler lässt die vorherige Einrichtung unangetastet
cp "$TUN_ETC/tunnel.env" "$TEST_TMP/env-vorher"
expect 2 "ziel: Fehler nach erfolgreicher Einrichtung" "$RT" ziel tunnel@relay.example.test 22 "$TEST_TMP/kh-fremd"
check "ziel: bei einem Fehler bleibt tunnel.env unverändert" cmp -s "$TUN_ETC/tunnel.env" "$TEST_TMP/env-vorher"

# schluessel: Schlüssel anlegen, genau eine Zeile für authorized_keys, nie der private Schlüssel
"$RT" schluessel >"$TEST_TMP/schluessel.out" 2>"$TEST_TMP/schluessel.err"
check "schluessel: genau eine Ausgabezeile mit restrict, port-forwarding, permitlisten" sh -c "test \"\$(wc -l <'$TEST_TMP/schluessel.out' | tr -d ' ')\" = 1 && grep -Eq '^restrict,port-forwarding,permitlisten=\"127\\.0\\.0\\.1:9000\" ssh-ed25519 AAAA[A-Za-z0-9+/]+=* bakery-tunnel\$' '$TEST_TMP/schluessel.out'"
check "schluessel: privater Schlüssel 600 und nirgends ausgegeben" sh -c "test '$(file_mode "$TUN_ETC/id_ed25519")' = 600 && grep -q 'BEGIN OPENSSH PRIVATE KEY' '$TUN_ETC/id_ed25519' && ! grep -rq 'PRIVATE KEY' '$TEST_TMP/schluessel.out' '$TEST_TMP/schluessel.err'"
check "schluessel: keine .pub-Datei auf der Box" test ! -e "$TUN_ETC/id_ed25519.pub"
"$RT" schluessel >"$TEST_TMP/schluessel2.out" 2>/dev/null
check "schluessel: zweiter Aufruf legt keinen neuen Schlüssel an (gleiche Zeile)" cmp -s "$TEST_TMP/schluessel.out" "$TEST_TMP/schluessel2.out"
expect 2 "schluessel: mit Argument abgelehnt" "$RT" schluessel foo

# status: Unit-Zustand (ohne systemd nur Hinweis) und ob 127.0.0.1:8082 antwortet (hier: Stub bzw. geschlossener Port)
start_stub "$P_API" "$TEST_TMP/status-stub.log"
expect 0 "status: Ausgang antwortet" env TUNNEL_LOCAL_URL="http://127.0.0.1:$P_API" "$RT" status
check "status: nennt Ziel und Antwort, nie den Schlüssel" sh -c "grep -q 'antwortet (HTTP 200)' '$TEST_TMP/last.log' && grep -q 'RELAY_SSH=' '$TEST_TMP/last.log' && ! grep -q 'PRIVATE' '$TEST_TMP/last.log'"
stop_stub "$P_API"
expect 1 "status: Ausgang antwortet nicht -> Exit 1" env TUNNEL_LOCAL_URL="http://127.0.0.1:$P_CLOSED" "$RT" status
unset TUNNEL_ETC

# ---------------------------------------------------------------------------
echo
echo "Ergebnis: $pass ok, $fail fehlgeschlagen"
[ "$fail" -eq 0 ]

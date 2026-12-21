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
  check "$cf: Tunnel-Ausgang auf Port 8081 ohne Host, nur Loopback" sh -c "printf '%s' '$EXTERN_BLOCK' | grep -Fq 'http://:8081 {' && printf '%s' '$EXTERN_BLOCK' | grep -Fq 'bind 127.0.0.1'"
  check "$cf: Tunnel-Ausgang: Positivliste auf der rohen URI, Ziel nur der extern-Listener :5001" sh -c "printf '%s' '$EXTERN_BLOCK' | grep -Fq '@extern expression' && printf '%s' '$EXTERN_BLOCK' | grep -Fq '{http.request.uri}.matches(' && ! printf '%s' '$EXTERN_BLOCK' | grep -Eq '@extern path' && test \"\$(printf '%s' '$EXTERN_BLOCK' | grep -c 'reverse_proxy')\" = 1 && printf '%s' '$EXTERN_BLOCK' | grep -Fq 'reverse_proxy 127.0.0.1:5001' && printf '%s' '$EXTERN_BLOCK' | grep -Fq 'respond \"Nicht gefunden.\" 404'"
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
  check "caddy adapt Caddyfile.lan-http: Tunnel-Ausgang lauscht nur auf 127.0.0.1:8081" sh -c "caddy adapt --adapter caddyfile --config '$CADDY_DIR/Caddyfile.lan-http' 2>/dev/null | grep -Fq '127.0.0.1:8081'"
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
  CP_SITE=$((BASE + 10)); CP_EXT=$((BASE + 11)); CP_5000=$((BASE + 12)); CP_5001=$((BASE + 13)); CP_4201=$((BASE + 14))
  CADDY_CF="$TEST_TMP/Caddyfile.echt"
  {
    CP_SITE=$CP_SITE CP_EXT=$CP_EXT CP_5000=$CP_5000 CP_5001=$CP_5001 CP_4201=$CP_4201 perl -pe '
      s{^:80 \{}{http://:$ENV{CP_SITE} \{\n\tbind 127.0.0.1};
      s{:8081 \{}{:$ENV{CP_EXT} \{};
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
    ext_body() { curl -s --path-as-is -H "${2:-X-Test: 1}" "http://127.0.0.1:$CP_EXT$1"; }
    ext_code() { curl -s -o /dev/null -w '%{http_code}' --path-as-is -H "${2:-X-Test: 1}" "http://127.0.0.1:$CP_EXT$1"; }
    check "Tunnel: /api/extern/auth/refresh -> extern-Listener" sh -c "test \"\$(curl -s --path-as-is http://127.0.0.1:$CP_EXT/api/extern/auth/refresh)\" = 'EXT5001 /api/extern/auth/refresh'"
    check "Tunnel: Pfad mit Query erlaubt" sh -c "curl -s --path-as-is 'http://127.0.0.1:$CP_EXT/api/extern/partner/x?a=%2f..&b=1' | grep -Fq 'EXT5001 /api/extern/partner/x?a=%2f..&b=1'"
    check "Tunnel: signierter Medien-Link (Token mit einem Punkt) erlaubt" sh -c "curl -s --path-as-is 'http://127.0.0.1:$CP_EXT/api/extern/medien/eyJtIjo3LCJlIjoxfQ_-9.AbC-d_E123' | grep -Fq 'EXT5001 /api/extern/medien/eyJtIjo3LCJlIjoxfQ_-9.AbC-d_E123'"
    check "Tunnel: /api/extern und /api/extern/ erlaubt" sh -c "curl -s --path-as-is http://127.0.0.1:$CP_EXT/api/extern | grep -q EXT5001 && curl -s --path-as-is http://127.0.0.1:$CP_EXT/api/extern/ | grep -q EXT5001"
    check "Tunnel: X-Forwarded-For = Cf-Connecting-Ip, ein mitgeschicktes XFF wird ersetzt" sh -c "test \"\$(curl -s --path-as-is -H 'Cf-Connecting-Ip: 203.0.113.7' -H 'X-Forwarded-For: 6.6.6.6' http://127.0.0.1:$CP_EXT/api/extern/xff)\" = 'XFF=203.0.113.7'"
    check "Tunnel: ohne Cf-Connecting-Ip kommt kein gefälschtes XFF durch" sh -c "test \"\$(curl -s --path-as-is -H 'X-Forwarded-For: 6.6.6.6' http://127.0.0.1:$CP_EXT/api/extern/xff)\" = 'XFF='"
    check "Tunnel: fremder Host-Header (api.<domain> vom Tunnel) wird bedient" sh -c "curl -s --path-as-is -H 'Host: api.example.test' http://127.0.0.1:$CP_EXT/api/extern/oeffentlich/sortiment | grep -q EXT5001"
    for p in "/api/users/..%2fextern%2fx" "/health/../api/extern/x" "/api/auth/login;/../../extern/x" "//api/extern/x" "/api/extern%2fx" \
             "/api/extern/../users" "/api/extern/%2e%2e/users" "/API/extern/x" "/api/extern/.x" "/api/extern//x" "/api/auth/me" "/health" "/" "/api/extern/x%00" "/api/extern/a%2fb" "/api/externe"; do
      body="$(ext_body "$p")"; code="$(ext_code "$p")"
      if [ "$code" = 404 ] && [ "$body" = "Nicht gefunden." ]; then ok "Tunnel: $p -> 404 Nicht gefunden."; else nok "Tunnel: $p -> 404 Nicht gefunden. (war $code '$body')"; fi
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
  CP_DEAD_EXT=$((BASE + 15)); CP_DEAD_UP=$((BASE + 16))
  DEAD_CF="$TEST_TMP/Caddyfile.dead"
  {
    printf '{\n\tauto_https off\n\tadmin off\n}\n'
    sed -n '/^# >>> extern/,/^# <<< extern/p' "$CADDY_DIR/Caddyfile.lan-http" \
      | CP_DEAD_EXT=$CP_DEAD_EXT CP_DEAD_UP=$CP_DEAD_UP perl -pe 's{:8081 \{}{:$ENV{CP_DEAD_EXT} \{}; s{127\.0\.0\.1:5001}{127.0.0.1:$ENV{CP_DEAD_UP}}g;'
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
    code="$(curl -s -o /dev/null -w '%{http_code}' --path-as-is "http://127.0.0.1:$CP_DEAD_EXT/api/extern/oeffentlich/sortiment")"
    body="$(curl -s --path-as-is "http://127.0.0.1:$CP_DEAD_EXT/api/extern/oeffentlich/sortiment")"
    if [ "$code" = 404 ] && [ "$body" = "Nicht gefunden." ]; then ok "Notaus: extern-Listener aus -> 404 statt 502"; else nok "Notaus: extern-Listener aus -> 404 statt 502 (war $code '$body')"; fi
  fi
  kill "$DEAD_PID" 2>/dev/null || true
fi

# ---------------------------------------------------------------------------
echo "Öffentlicher Server (deploy/relay/Caddyfile): App der VM, CORS nur für /api/extern, Körpergrenzen je Pfad, 503 bei fehlender App, Umgehungspfade"

RELAY_CF="$REPO_ROOT/deploy/relay/Caddyfile"
check "vm-check.sh: Bash-Syntax" bash -n "$REPO_ROOT/deploy/relay/vm-check.sh"
check "vm-check.sh: ausführbar, fasst die Box nicht an (kein connect.sh, kein bakery.env)" sh -c "test -x '$REPO_ROOT/deploy/relay/vm-check.sh' && ! grep -Eq 'connect\.sh|bakery\.env|systemctl (enable|start)' '$REPO_ROOT/deploy/relay/vm-check.sh'"
APP_ORIGIN="https://xn--bckerei-heusser-0kb.de"
check "VM-Caddyfile: Positivliste (@extern) Byte für Byte wie auf der Box (Caddyfile)" sh -c "test -n \"\$(grep -F '@extern expression ' '$RELAY_CF')\" && test \"\$(grep -F '@extern expression ' '$RELAY_CF')\" = \"\$(grep -F '@extern expression ' '$CADDY_DIR/Caddyfile')\""
check "VM-Caddyfile: Positivliste wie in Caddyfile.lan-http" sh -c "test \"\$(grep -F '@extern expression ' '$RELAY_CF')\" = \"\$(grep -F '@extern expression ' '$CADDY_DIR/Caddyfile.lan-http')\""
check "VM-Caddyfile: Positivliste @sync = dieselbe Regel mit Präfix /api/sync/v1" sh -c "test -n \"\$(grep -F '@sync expression ' '$RELAY_CF')\" && test \"\$(grep -F '@sync expression ' '$RELAY_CF')\" = \"\$(grep -F '@extern expression ' '$RELAY_CF' | sed 's#@extern#@sync#; s#/api/extern#/api/sync/v1#')\""
check "VM-Caddyfile: Site aus RELAY_HOST, kein Zugriffsprotokoll, kein E-Mail-Eintrag" sh -c "grep -v '^[[:space:]]*#' '$RELAY_CF' | grep -Eq '^\\{\\\$RELAY_HOST\\} \\{' && ! grep -v '^[[:space:]]*#' '$RELAY_CF' | grep -Eq '^[[:space:]]*(email|access_log)' && test \"\$(grep -v '^[[:space:]]*#' '$RELAY_CF' | grep -c 'log {')\" = 1"
check "VM-Caddyfile: genau ein reverse_proxy (Snippet zur_app), Upstream 127.0.0.1:5010" sh -c "test \"\$(grep -v '^[[:space:]]*#' '$RELAY_CF' | grep -c 'reverse_proxy')\" = 1 && grep -v '^[[:space:]]*#' '$RELAY_CF' | grep -qF 'reverse_proxy 127.0.0.1:5010 {'"
check "VM-Caddyfile: Admin-API nie auf 127.0.0.1:2019 (kein Treffer außerhalb von Kommentaren)" sh -c "! grep -v '^[[:space:]]*#' '$RELAY_CF' | grep -q '2019'"
check "VM-Caddyfile: Admin-API als Unix-Socket 0600 unter /run/caddy" grep -Fxq $'\tadmin unix//run/caddy/admin.sock|0600' "$RELAY_CF"
if ! command -v caddy >/dev/null 2>&1; then
  if [ "${CADDY_REQUIRED:-0}" = 1 ]; then
    nok "caddy nicht installiert, obwohl CADDY_REQUIRED=1 (VM-Caddyfile)"
  else
    echo "  skip  caddy nicht installiert - VM-Caddyfile-Tests mit echtem Caddy übersprungen"
  fi
else
  expect 0 "caddy adapt VM-Caddyfile" env RELAY_HOST=api.example.test caddy adapt --adapter caddyfile --config "$RELAY_CF"
  check "caddy validate VM-Caddyfile (Admin-Socket, nur Let's Encrypt)" env RELAY_HOST=api.example.test caddy validate --adapter caddyfile --config "$RELAY_CF"
  relay_adapted() {
    RELAY_HOST=api.example.test caddy adapt --adapter caddyfile --config "$RELAY_CF" 2>/dev/null | node -e '
const c = JSON.parse(require("fs").readFileSync(0, "utf8"))
const srv = Object.values(c.apps.http.servers)
const bad = []
// Admin-API: Unix-Socket 0600, kein TCP
if (!c.admin || c.admin.listen !== "unix//run/caddy/admin.sock|0600") bad.push("admin.listen = " + JSON.stringify(c.admin))
// Genau ein Aussteller: ACME mit Let'"'"'s Encrypt, kein ZeroSSL
const pol = (c.apps.tls && c.apps.tls.automation && c.apps.tls.automation.policies) || []
const issuers = pol.flatMap((p) => p.issuers || [])
if (issuers.length !== 1 || issuers[0].module !== "acme" || issuers[0].ca !== "https://acme-v02.api.letsencrypt.org/directory") bad.push("Aussteller: " + JSON.stringify(issuers))
if (/zerossl/i.test(JSON.stringify(c))) bad.push("ZeroSSL taucht auf")
// Zeitlimits (Nanosekunden) auf jedem Server
for (const s of srv) {
  if (s.read_header_timeout !== 10e9) bad.push("read_header " + s.read_header_timeout)
  // Caddy führt `read_body` als read_timeout
  if (s.read_timeout !== 30e9) bad.push("read_body " + s.read_timeout)
  if (s.idle_timeout !== 120e9) bad.push("idle " + s.idle_timeout)
}
const txt = JSON.stringify(c)
for (const n of [64000, 1048576, 5242880]) if (!txt.includes("\"max_size\":" + n)) bad.push("request_body max_size " + n + " fehlt")
// Auf Ebene der Site (oberste Routen im Host-Block) weder request_body noch CORS
const host = srv.flatMap((s) => s.routes).find((r) => JSON.stringify(r.match || []).includes("api.example.test"))
const oben = host.handle[0].routes.flatMap((r) => r.handle)
if (oben.some((h) => h.handler === "request_body")) bad.push("request_body auf Site-Ebene")
if (oben.some((h) => h.handler === "headers" && Object.keys((h.response && h.response.set) || {}).some((k) => /^Access-Control/i.test(k)))) bad.push("CORS auf Site-Ebene")
// Jeder Upstream ist die App der VM
const dials = [...txt.matchAll(/"dial":"([^"]*)"/g)].map((m) => m[1])
if (dials.length !== 3 || dials.some((d) => d !== "127.0.0.1:5010")) bad.push("Upstreams: " + dials.join(","))
if (txt.includes("2019")) bad.push("Port 2019 kommt in der Konfiguration vor")
if (bad.length) { console.error(bad.join("; ")); process.exit(1) }'
  }
  check "VM-Caddyfile (geladene Konfiguration): admin.listen = Unix-Socket 0600, genau ein ACME-Aussteller (Let's Encrypt), Zeitlimits, Körper 64 KB/1 MiB/5 MiB, kein CORS/request_body auf Site-Ebene, nur Upstream 127.0.0.1:5010" relay_adapted

  # Echter Caddy mit lokalem Zertifikat auf Test-Ports; RELAY_HOST=localhost; Attrappe als App der VM.
  RP_HTTP=$((BASE + 30)); RP_HTTPS=$((BASE + 31)); RP_BACK=$((BASE + 32))
  RELAY_TEST_CF="$TEST_TMP/Caddyfile.relay"
  RP_HTTP=$RP_HTTP RP_HTTPS=$RP_HTTPS RP_BACK=$RP_BACK perl -0pe '
    s{^\tadmin unix//\S+\n}{\tadmin off\n}m;
    s{^\tcert_issuer acme \{\n.*?^\t\}\n}{}ms;
    s{^\{\n}{\{\n\tlocal_certs\n\tskip_install_trust\n\thttp_port $ENV{RP_HTTP}\n\thttps_port $ENV{RP_HTTPS}\n}m;
    s{^http://:80 \{}{http://:$ENV{RP_HTTP} \{}m;
    s{127\.0\.0\.1:5010}{127.0.0.1:$ENV{RP_BACK}}g;
  ' "$RELAY_CF" >"$RELAY_TEST_CF"
  python3 "$HERE/vm_stubs.py" backend "$RP_BACK" &
  BACK_PID=$!
  STUB_PIDS="$STUB_PIDS $BACK_PID"
  wait_stub_port=0
  for _ in $(seq 1 30); do port_open "$RP_BACK" && { wait_stub_port=1; break; }; sleep 0.2; done
  [ "$wait_stub_port" = 1 ] || nok "Attrappe der VM-App startet nicht"
  mkdir -p "$TEST_TMP/caddy-xdg"
  RELAY_HOST=localhost XDG_DATA_HOME="$TEST_TMP/caddy-xdg/data" XDG_CONFIG_HOME="$TEST_TMP/caddy-xdg/config" \
    caddy run --config "$RELAY_TEST_CF" --adapter caddyfile >"$TEST_TMP/caddy-relay.log" 2>&1 &
  RELAY_PID=$!
  STUB_PIDS="$STUB_PIDS $RELAY_PID"
  up=0
  for _ in $(seq 1 75); do
    if curl -sk -o /dev/null "https://localhost:$RP_HTTPS/x" 2>/dev/null; then up=1; break; fi
    sleep 0.2
  done
  if [ "$up" != 1 ]; then
    nok "VM-Caddy startet mit der Test-Konfiguration" "$TEST_TMP/caddy-relay.log"
  else
    R="https://localhost:$RP_HTTPS"
    rhead() { curl -sk --path-as-is -o /dev/null -D - "$@" | tr -d '\r'; }
    rcode() { curl -sk --path-as-is -o /dev/null -w '%{http_code}' "$@"; }
    rbody() { curl -sk --path-as-is "$@"; }
    has_h() { printf '%s\n' "$1" | grep -iq -- "^$2"; }   # has_h "<Kopfzeilen>" "name: wert"
    no_cors() { ! printf '%s\n' "$1" | grep -iq '^access-control-'; }

    # --- /api/extern/*: durchgereicht, CORS nur von Caddy und nur für den App-Origin
    h="$(rhead -H "Origin: $APP_ORIGIN" "$R/api/extern/oeffentlich/sortiment")"
    check "VM: /api/extern/* kommt bei der App an (200)" sh -c "test \"\$(curl -sk --path-as-is -o /dev/null -w '%{http_code}' '$R/api/extern/oeffentlich/sortiment')\" = 200 && curl -sk --path-as-is '$R/api/extern/oeffentlich/sortiment' | grep -q '\"pfad\": \"/api/extern/oeffentlich/sortiment\"'"
    check "VM: App-Origin bekommt genau seinen Origin als Access-Control-Allow-Origin (nicht das * der App)" sh -c "printf '%s\n' \"\$1\" | grep -iq '^access-control-allow-origin: $APP_ORIGIN\$' && test \"\$(printf '%s\n' \"\$1\" | grep -ic '^access-control-allow-origin:')\" = 1" _ "$h"
    check "VM: Access-Control-Allow-Credentials der App wird entfernt" sh -c "! printf '%s\n' \"\$1\" | grep -iq '^access-control-allow-credentials'" _ "$h"
    check "VM: Vary: Origin, Cache-Control no-store" sh -c "printf '%s\n' \"\$1\" | grep -iq '^vary: origin\$' && printf '%s\n' \"\$1\" | grep -iq '^cache-control: no-store\$'" _ "$h"
    check "VM: Sicherheits-Kopfzeilen (HSTS, nosniff), kein Server-Header" sh -c "printf '%s\n' \"\$1\" | grep -iq '^strict-transport-security: max-age=31536000' && printf '%s\n' \"\$1\" | grep -iq '^x-content-type-options: nosniff' && ! printf '%s\n' \"\$1\" | grep -iq '^server:'" _ "$h"
    for o in "https://evil.test" "http://xn--bckerei-heusser-0kb.de" "$APP_ORIGIN.evil.test" "https://sub.xn--bckerei-heusser-0kb.de" "$APP_ORIGIN/" "null" "*"; do
      h="$(rhead -H "Origin: $o" "$R/api/extern/x")"
      check "VM: fremder Origin '$o' bekommt keine Access-Control-* (auch das * der App ist weg)" sh -c "printf '%s\n' \"\$1\" | head -1 | grep -q ' 200' && ! printf '%s\n' \"\$1\" | grep -iq '^access-control-' && printf '%s\n' \"\$1\" | grep -iq '^vary: origin\$'" _ "$h"
    done
    h="$(rhead "$R/api/extern/x")"
    check "VM: ohne Origin keine CORS-Kopfzeilen" no_cors "$h"
    check "VM: X-Forwarded-For wird ersetzt (die App sieht nie den vom Client gesetzten Wert)" sh -c "v=\$(curl -sk -H 'X-Forwarded-For: 6.6.6.6' '$R/api/extern/echo' | sed -n 's/.*\"x-forwarded-for\": \"\\([^\"]*\\)\".*/\\1/p'); test -n \"\$v\" && ! printf '%s' \"\$v\" | grep -q '6.6.6.6' && ! printf '%s' \"\$v\" | grep -q ','"

    # --- /api/sync/v1/*: durchgereicht, NIE CORS (auch nicht das * der App)
    h="$(rhead -X POST -H "Origin: $APP_ORIGIN" --data-binary '{}' "$R/api/sync/v1/hallo")"
    check "VM: /api/sync/v1/hallo kommt bei der App an, ohne Access-Control-*" sh -c "printf '%s\n' \"\$1\" | head -1 | grep -q ' 200' && ! printf '%s\n' \"\$1\" | grep -iq '^access-control-'" _ "$h"
    for p in /api/sync/v1 /api/sync/v1/ /api/sync/v1/medien/abc/teil/3 /api/sync/v1/medien/abc/teil/3/ '/api/sync/v1/karten/register?a=%2f..&b=1'; do
      code="$(rcode -H "Origin: $APP_ORIGIN" "$R$p")"
      if [ "$code" = 200 ]; then ok "VM: erlaubter Sync-Pfad $p -> App (200)"; else nok "VM: erlaubter Sync-Pfad $p -> App (war $code)"; fi
    done
    h="$(rhead -X OPTIONS -H "Origin: $APP_ORIGIN" -H 'Access-Control-Request-Method: POST' "$R/api/sync/v1/hallo")"
    check "VM: Preflight für /api/sync: kein 204 von Caddy, keine CORS-Kopfzeilen" sh -c "! printf '%s\n' \"\$1\" | head -1 | grep -q ' 204' && ! printf '%s\n' \"\$1\" | grep -iq '^access-control-'" _ "$h"

    # --- sonst 404, kein CORS auf Site-Ebene mehr
    h="$(rhead -H "Origin: $APP_ORIGIN" "$R/irgendwas")"
    check "VM: sonst 404 'Nicht gefunden.' ohne CORS (auch für den App-Origin)" sh -c "printf '%s\n' \"\$1\" | head -1 | grep -q ' 404' && ! printf '%s\n' \"\$1\" | grep -iq '^access-control-' && test \"\$(curl -sk '$R/irgendwas')\" = 'Nicht gefunden.'" _ "$h"
    check "VM: /gesund ist von außen nicht erreichbar (404, nur Loopback der App)" sh -c "test \"\$(curl -sk -o /dev/null -w '%{http_code}' '$R/gesund')\" = 404"

    # --- Preflight
    h="$(rhead -X OPTIONS -H "Origin: $APP_ORIGIN" -H 'Access-Control-Request-Method: POST' "$R/api/extern/auth/login")"
    check "VM: Preflight vom App-Origin -> 204" sh -c "printf '%s\n' \"\$1\" | head -1 | grep -q ' 204'" _ "$h"
    check "VM: Preflight: Methoden, Kopfzeilen, Max-Age 600, Origin" sh -c "
      printf '%s\n' \"\$1\" | grep -iq '^access-control-allow-methods: GET, POST, PUT, PATCH, DELETE, OPTIONS\$' &&
      printf '%s\n' \"\$1\" | grep -iq '^access-control-allow-headers: Authorization, Content-Type\$' &&
      printf '%s\n' \"\$1\" | grep -iq '^access-control-max-age: 600\$' &&
      printf '%s\n' \"\$1\" | grep -iq '^access-control-allow-origin: $APP_ORIGIN\$'" _ "$h"
    h="$(rhead -X OPTIONS -H "Origin: https://evil.test" "$R/api/extern/auth/login")"
    check "VM: Preflight von fremdem Origin -> kein 204, keine CORS-Kopfzeilen" sh -c "! printf '%s\n' \"\$1\" | head -1 | grep -q ' 204' && ! printf '%s\n' \"\$1\" | grep -iq '^access-control-'" _ "$h"
    h="$(rhead -X OPTIONS -H "Origin: $APP_ORIGIN" "$R/api/users")"
    check "VM: Preflight für andere Pfade -> 404, kein Allow-Methods" sh -c "printf '%s\n' \"\$1\" | head -1 | grep -q ' 404' && ! printf '%s\n' \"\$1\" | grep -iq '^access-control-allow-methods'" _ "$h"
    h="$(rhead -X OPTIONS "$R/api/extern/x")"
    check "VM: OPTIONS ohne Origin -> kein 204" sh -c "! printf '%s\n' \"\$1\" | head -1 | grep -q ' 204'" _ "$h"

    # --- Umgehungspfade der Positivlisten: nie bei der App, immer 404
    for p in /api/x /health / /api /api/externe /API/extern/x /api/extern/.hidden /api/extern/../x /api/extern/%2e%2e/x '/api/extern%2fx' //api/extern/x /api/extern//x '/api/users/..%2fextern%2fx' '/health/../api/extern/x' '/api/extern/a%2fb' \
      /api/sync /api/sync/ /api/sync/x /api/sync/v2/x /api/sync/v1x /API/sync/v1/x /api/sync/v1/.hidden '/api/sync/v1/../extern/x' '/api/sync/v1/%2e%2e/x' '/api/sync%2fv1/x' //api/sync/v1/x /api/sync/v1//x '/api/sync/v1/a%2fb' /gesund /api/extern/../gesund '/api/extern/..%2fgesund'; do
      code="$(rcode "$R$p")"; body="$(rbody "$R$p")"
      if [ "$code" = 404 ] && [ "$body" = "Nicht gefunden." ]; then ok "VM: $p -> 404 Nicht gefunden."; else nok "VM: $p -> 404 Nicht gefunden. (war $code '$body')"; fi
    done
    for p in /api/extern /api/extern/ '/api/extern/partner/x?a=%2f..&b=1' /api/extern/medien/eyJtIjo3fQ_-9.AbC-d_E123; do
      code="$(rcode "$R$p")"
      if [ "$code" = 200 ]; then ok "VM: erlaubter Pfad $p -> App (200)"; else nok "VM: erlaubter Pfad $p -> App (war $code)"; fi
    done

    # --- Körpergrenzen je Pfad: 64 KB / 1 MB / 5 MB (Teile)
    head -c 100000 /dev/zero >"$TEST_TMP/gross.bin"
    head -c 60000 /dev/zero >"$TEST_TMP/kb60.bin"
    head -c 900000 /dev/zero >"$TEST_TMP/kb900.bin"
    head -c 2000000 /dev/zero >"$TEST_TMP/mb2.bin"
    head -c 4900000 /dev/zero >"$TEST_TMP/mb49.bin"
    head -c 5300000 /dev/zero >"$TEST_TMP/mb52.bin"
    code="$(rcode -X POST --data-binary @"$TEST_TMP/gross.bin" -H "Origin: $APP_ORIGIN" "$R/api/extern/auth/login")"
    if [ "$code" = 413 ]; then ok "VM: /api/extern Körper 100 KB -> 413 (Grenze 64 KB)"; else nok "VM: /api/extern Körper 100 KB -> 413 (war $code)"; fi
    h="$(rhead -X POST --data-binary @"$TEST_TMP/gross.bin" -H "Origin: $APP_ORIGIN" "$R/api/extern/auth/login")"
    check "VM: 413 auf /api/extern trägt CORS für den App-Origin (die App kann die Meldung anzeigen)" sh -c "printf '%s\n' \"\$1\" | grep -iq '^access-control-allow-origin: $APP_ORIGIN\$'" _ "$h"
    code="$(rcode -X POST --data-binary @"$TEST_TMP/kb60.bin" "$R/api/extern/auth/login")"
    if [ "$code" = 200 ]; then ok "VM: /api/extern Körper 60 KB geht durch"; else nok "VM: /api/extern Körper 60 KB (war $code)"; fi
    code="$(rcode -X POST --data-binary @"$TEST_TMP/gross.bin" "$R/api/sync/v1/karten")"
    if [ "$code" = 200 ]; then ok "VM: /api/sync/v1 Körper 100 KB geht durch (Grenze 1 MB, nicht 64 KB)"; else nok "VM: /api/sync/v1 Körper 100 KB (war $code)"; fi
    code="$(rcode -X POST --data-binary @"$TEST_TMP/kb900.bin" "$R/api/sync/v1/karten")"
    if [ "$code" = 200 ]; then ok "VM: /api/sync/v1 Körper 900 KB geht durch"; else nok "VM: /api/sync/v1 Körper 900 KB (war $code)"; fi
    code="$(rcode -X POST --data-binary @"$TEST_TMP/mb2.bin" -H "Origin: $APP_ORIGIN" "$R/api/sync/v1/karten")"
    if [ "$code" = 413 ]; then ok "VM: /api/sync/v1 Körper 2 MB -> 413 (Grenze 1 MB)"; else nok "VM: /api/sync/v1 Körper 2 MB -> 413 (war $code)"; fi
    h="$(rhead -X POST --data-binary @"$TEST_TMP/mb2.bin" -H "Origin: $APP_ORIGIN" "$R/api/sync/v1/karten")"
    check "VM: 413 auf /api/sync trägt nie CORS" no_cors "$h"
    code="$(rcode -X PUT --data-binary @"$TEST_TMP/mb49.bin" "$R/api/sync/v1/medien/abc/teil/3")"
    if [ "$code" = 200 ]; then ok "VM: Medien-Teil 4,9 MB geht durch (Grenze 5 MB)"; else nok "VM: Medien-Teil 4,9 MB (war $code)"; fi
    code="$(rcode -X PUT --data-binary @"$TEST_TMP/mb52.bin" "$R/api/sync/v1/medien/abc/teil/3")"
    if [ "$code" = 413 ]; then ok "VM: Medien-Teil 5,2 MB -> 413"; else nok "VM: Medien-Teil 5,2 MB -> 413 (war $code)"; fi
    code="$(rcode -X PUT --data-binary @"$TEST_TMP/mb49.bin" "$R/api/sync/v1/medien/abc/teil/x")"
    if [ "$code" = 413 ]; then ok "VM: 5 MB gelten nur für .../teil/<Zahl>; sonst gilt 1 MB (413)"; else nok "VM: 4,9 MB auf .../teil/x -> 413 (war $code)"; fi
    code="$(rcode -X POST --data-binary @"$TEST_TMP/mb49.bin" "$R/api/extern/medien/teil/3")"
    if [ "$code" = 413 ]; then ok "VM: 5 MB gelten nie unter /api/extern (413)"; else nok "VM: 4,9 MB unter /api/extern -> 413 (war $code)"; fi

    # --- HTTP: echter Host -> Umleitung, alles andere 404 (keine leere 200), auch die nackte IP
    H="http://127.0.0.1:$RP_HTTP"
    code="$(rcode "$H/")"; body="$(rbody "$H/")"
    if [ "$code" = 404 ] && [ "$body" = "Nicht gefunden." ]; then ok "VM: nackte IP über HTTP -> 404 Nicht gefunden."; else nok "VM: nackte IP über HTTP -> 404 (war $code '$body')"; fi
    code="$(rcode -H 'Host: fremd.example.test' "$H/api/extern/x")"
    if [ "$code" = 404 ]; then ok "VM: fremder Host über HTTP -> 404"; else nok "VM: fremder Host über HTTP -> 404 (war $code)"; fi
    h="$(rhead "http://localhost:$RP_HTTP/api/extern/x")"
    check "VM: echter Host über HTTP wird auf HTTPS umgeleitet" sh -c "printf '%s\n' \"\$1\" | head -1 | grep -Eq ' 30[78]' && printf '%s\n' \"\$1\" | grep -iq '^location: https://localhost'" _ "$h"
    check "VM: HTTP-404 ohne Server-Header" sh -c "! curl -s -D - -o /dev/null '$H/' | grep -iq '^server:'"

    # --- App weg (nicht gestartet / abgestürzt): 503 mit Retry-After, CORS nur für /api/extern
    kill "$BACK_PID" 2>/dev/null || true
    wait "$BACK_PID" 2>/dev/null || true
    sleep 0.3
    h="$(rhead -H "Origin: $APP_ORIGIN" "$R/api/extern/oeffentlich/sortiment")"
    check "VM: App weg -> /api/extern: 503 'Gerade nicht erreichbar.' mit Retry-After 60" sh -c "printf '%s\n' \"\$1\" | head -1 | grep -q ' 503' && printf '%s\n' \"\$1\" | grep -iq '^retry-after: 60\$' && test \"\$(curl -sk -H 'Origin: $APP_ORIGIN' '$R/api/extern/oeffentlich/sortiment')\" = 'Gerade nicht erreichbar.'" _ "$h"
    check "VM: App weg -> /api/extern: 503 trägt CORS für den App-Origin, Cache-Control no-store" sh -c "printf '%s\n' \"\$1\" | grep -iq '^access-control-allow-origin: $APP_ORIGIN\$' && printf '%s\n' \"\$1\" | grep -iq '^cache-control: no-store\$'" _ "$h"
    h="$(rhead -H "Origin: https://evil.test" "$R/api/extern/oeffentlich/sortiment")"
    check "VM: App weg -> fremder Origin: 503 ohne CORS" sh -c "printf '%s\n' \"\$1\" | head -1 | grep -q ' 503' && ! printf '%s\n' \"\$1\" | grep -iq '^access-control-'" _ "$h"
    h="$(rhead -X POST --data-binary '{}' -H "Origin: $APP_ORIGIN" "$R/api/sync/v1/hallo")"
    check "VM: App weg -> /api/sync: 503 mit Retry-After 60, NIE CORS" sh -c "printf '%s\n' \"\$1\" | head -1 | grep -q ' 503' && printf '%s\n' \"\$1\" | grep -iq '^retry-after: 60\$' && ! printf '%s\n' \"\$1\" | grep -iq '^access-control-'" _ "$h"
    code="$(rcode "$R/irgendwas")"
    if [ "$code" = 404 ]; then ok "VM: App weg -> andere Pfade bleiben 404"; else nok "VM: App weg -> andere Pfade 404 (war $code)"; fi
    code="$(rcode -X POST --data-binary @"$TEST_TMP/gross.bin" -H "Origin: $APP_ORIGIN" "$R/api/extern/auth/login")"
    if [ "$code" = 413 ]; then ok "VM: App weg -> zu großer Körper bleibt 413 (Caddy lehnt ihn vorher ab)"; else nok "VM: App weg -> 413 (war $code)"; fi
    h="$(rhead -X OPTIONS -H "Origin: $APP_ORIGIN" -H 'Access-Control-Request-Method: POST' "$R/api/extern/auth/login")"
    check "VM: App weg -> Preflight antwortet weiter 204 (von Caddy)" sh -c "printf '%s\n' \"\$1\" | head -1 | grep -q ' 204'" _ "$h"
    check "VM: Fehlerprotokoll von Caddy enthält den angefragten Pfad nicht" sh -c "curl -sk '$R/api/extern/pfad-geheim-4711' >/dev/null; curl -sk '$R/api/sync/v1/pfad-geheim-4711' >/dev/null; curl -sk '$R/pfad-geheim-4711' >/dev/null; curl -sk -X POST --data-binary @'$TEST_TMP/gross.bin' '$R/pfad-geheim-4711' >/dev/null; test -s '$TEST_TMP/caddy-relay.log' && ! grep -q 'pfad-geheim-4711' '$TEST_TMP/caddy-relay.log'"
  fi
  kill "$RELAY_PID" 2>/dev/null || true
fi

# ---------------------------------------------------------------------------
echo "VM-App (deploy/extern-vm): Unit, Skripte, Einspielen gegen eine Attrappe"

EV="$REPO_ROOT/deploy/extern-vm"
for f in vm-lib.sh vm-einrichten.sh vm-deploy.sh einrichten-auf-vm.sh node-installieren.sh bakery-extern-installieren paket-bauen.sh paket-rauchtest.sh; do
  check "extern-vm/$f: Bash-Syntax" bash -n "$EV/$f"
  if command -v shellcheck >/dev/null 2>&1; then check "extern-vm/$f: shellcheck" sh -c "cd '$EV' && shellcheck -x '$f'"; fi
done
UNIT="$EV/bakery-extern.service"
unit_hardening() {
  local k
  for k in 'User=bakery-extern' 'NoNewPrivileges=yes' 'ProtectSystem=strict' 'ReadWritePaths=/var/lib/bakery-extern' 'ProtectHome=yes' 'PrivateTmp=yes' 'PrivateDevices=yes' \
    'ProtectKernelTunables=yes' 'ProtectKernelModules=yes' 'ProtectKernelLogs=yes' 'ProtectControlGroups=yes' 'ProtectClock=yes' 'ProtectHostname=yes' \
    'RestrictNamespaces=yes' 'RestrictRealtime=yes' 'RestrictSUIDSGID=yes' 'LockPersonality=yes' 'CapabilityBoundingSet=' 'SystemCallFilter=@system-service' \
    'SystemCallArchitectures=native' 'RestrictAddressFamilies=AF_INET AF_INET6 AF_UNIX' 'IPAddressDeny=any' 'IPAddressAllow=localhost' 'MemoryMax=1G' 'UMask=0077' \
    'LoadCredential=jwt-secret:/etc/bakery-extern/jwt-secret' 'LoadCredential=vm-sync-key:/etc/bakery-extern/vm-sync.key' 'EnvironmentFile=/etc/bakery-extern/env' \
    'ExecStart=/usr/bin/node --enable-source-maps /opt/bakery-extern/current/vm.js' 'Restart=on-failure'; do
    grep -Fxq "$k" "$UNIT" || { echo "fehlt: $k"; return 1; }
  done
  ! grep -Eq '^MemoryDenyWriteExecute=yes' "$UNIT"
}
check "Unit: Härtung nach Design §2.3 (IPAddressDeny=any + nur Loopback, LoadCredential, ProtectSystem=strict, …)" unit_hardening
check "Unit: kein Zugriff auf /etc/bakery-extern außer über LoadCredential (kein ReadWritePaths dort)" sh -c "! grep -E '^(ReadWritePaths|ReadOnlyPaths|BindPaths)=.*/etc' '$UNIT'"
if command -v systemd-analyze >/dev/null 2>&1; then
  systemd-analyze verify "$UNIT" >"$TEST_TMP/last.log" 2>&1 || true
  check "Unit: systemd-analyze verify meldet keine unbekannten Schlüssel" sh -c "! grep -Eqi 'unknown (key|section|lvalue)|bad (unit|assignment)' '$TEST_TMP/last.log'"
else
  echo "  skip  systemd-analyze nicht vorhanden - Unit-Prüfung übersprungen"
fi
check "journald-Drop-in: 200 MB, 14 Tage" sh -c "grep -Fxq 'SystemMaxUse=200M' '$EV/journald-bakery-extern.conf' && grep -Fxq 'MaxRetentionSec=14day' '$EV/journald-bakery-extern.conf'"
check "Einrichtung: env-Vorgaben nach Design §2.3 (PORT 5010, Pfade, BOX_STILL_MIN 15, PARTNER aus)" sh -c "for k in PORT=5010 DB_PATH=/var/lib/bakery-extern/extern.db MEDIEN_DIR=/var/lib/bakery-extern/medien MEDIEN_MAX_MB=2048 BOX_STILL_MIN=15 SNAPSHOT_MAX_ALTER_TAGE=7 PARTNER=aus 'EXTERN_BASIS_URL=https://api.xn--bckerei-heusser-0kb.de'; do grep -Fxq \"\$k\" '$EV/einrichten-auf-vm.sh' || exit 1; done"
check "Einrichtung: JWT-Geheimnis = 64 Byte als base64url-Text (86 Zeichen), 0600; Schlüsselpaar auf der VM erzeugt" sh -c "grep -q 'head -c 64 /dev/urandom' '$EV/einrichten-auf-vm.sh' && grep -q \"tr '+/' '-_'\" '$EV/einrichten-auf-vm.sh' && grep -q 'openssl genpkey -algorithm ed25519' '$EV/einrichten-auf-vm.sh'"
check "Einrichtung: der private Schlüssel der VM wird nie ausgegeben (nur 'openssl pkey … -pubout')" sh -c "! grep -E 'cat .*vm-sync(-neu)?\.key|echo .*PRIVATE' '$EV/einrichten-auf-vm.sh' && grep -q 'pkey -in \"\$1\" -pubout' '$EV/einrichten-auf-vm.sh'"
check "Einrichtung: lehnt private Schlüssel als Argument ab (Mac und VM)" sh -c "grep -q \"grep -q 'PRIVATE'\" '$EV/vm-einrichten.sh' && grep -q \"grep -q 'PRIVATE'\" '$EV/einrichten-auf-vm.sh'"
check "node-installieren.sh: NodeSource-Schlüssel mit festem Fingerabdruck, Abbruch bei Abweichung, kein trusted=yes/--insecure" sh -c "grep -Eq '^NODESOURCE_KEY_FPR=\"[0-9A-F]{40}\"\$' '$EV/node-installieren.sh' && grep -Fq 'exit 1' '$EV/node-installieren.sh' && grep -Fq 'signed-by=/etc/apt/keyrings/nodesource.gpg' '$EV/node-installieren.sh' && grep -Fq -e '--export \"\$NODESOURCE_KEY_FPR\"' '$EV/node-installieren.sh' && grep -Fq '\"\$n\" != 1' '$EV/node-installieren.sh' && grep -Fq 'nodistro main' '$EV/node-installieren.sh' && ! grep -Eq 'curl .*(--insecure| -k )|trusted=yes|apt-key|allow-insecure' '$EV/node-installieren.sh'"
check "Mac-Skripte: nur SSH zur VM, strenge Hostschlüssel-Prüfung, nie die Box (kein connect.sh/bakery.env/robot0/Tailscale)" sh -c "grep -q 'StrictHostKeyChecking=yes' '$EV/vm-lib.sh' && ! grep -Eq 'StrictHostKeyChecking=(no|accept-new)' '$EV'/*.sh && ! grep -Eqi 'connect\.sh|bakery\.env|robot0|tailscale|192\.168\.|\.ts\.net' '$EV'/vm-*.sh '$EV/einrichten-auf-vm.sh'"
check "bakery-extern-installieren: VACUUM über runuser, Migration in eigener Einheit als Dienstbenutzer ohne Netz, nie als root; nichts aus dem Netz" sh -c "! grep -Eq '^[[:space:]]*(\"\\\$NODE\"|\"\\\$SQLITE3\"|node |sqlite3 )' '$EV/bakery-extern-installieren' && grep -q 'RUNUSER\" -u \"\$SVC_USER\" -- sh -c' '$EV/bakery-extern-installieren' && grep -Fq 'p \"User=\$SVC_USER\" -p IPAddressDeny=any -p ProtectSystem=strict' '$EV/bakery-extern-installieren' && ! grep -Eq 'wget|npm |https://' '$EV/bakery-extern-installieren'"
check "bakery-extern-installieren: SIGPIPE ignoriert, EXIT-Trap, reset-failed, Port-/Einheiten-Prüfung nach dem Stoppen" sh -c "grep -Fq \"trap '' PIPE\" '$EV/bakery-extern-installieren' && grep -Fq 'trap ende EXIT' '$EV/bakery-extern-installieren' && grep -Fq 'reset-failed' '$EV/bakery-extern-installieren' && grep -Fq 'port_frei' '$EV/bakery-extern-installieren'"
check "vm-deploy.sh: KillMode=mixed, TimeoutStopSec=300" grep -Fq 'KillMode=mixed -p TimeoutStopSec=300' "$EV/vm-deploy.sh"
check "vm-deploy.sh: Installer läuft in einer eigenen systemd-Einheit (überlebt einen SSH-Abbruch); SSH mit ServerAlive" sh -c "grep -Fq 'systemd-run --unit=bakery-extern-deploy --wait --pipe' '$EV/vm-deploy.sh' && grep -Fq 'ServerAliveInterval=15' '$EV/vm-lib.sh'"
check "Skripte der VM: keine Schlüssel, ts.net-Namen oder fremden IP-Adressen" sh -c "! grep -Eq 'PRIVATE KEY|ssh-(ed25519|rsa|ecdsa) AAAA|\\.ts\\.net' '$EV'/* && test -z \"\$(grep -Eoh '[0-9]{1,3}(\\.[0-9]{1,3}){3}' '$EV'/* | grep -vx '127\\.0\\.0\\.1')\""

if ! command -v sqlite3 >/dev/null 2>&1 || ! command -v python3 >/dev/null 2>&1; then
  echo "  skip  sqlite3/python3 nicht vorhanden - Einspielen gegen die Attrappe übersprungen"
else
  SB="$TEST_TMP/vmsb"
  P_VMGESUND=$((BASE + 40))
  rm -rf "$SB"
  mkdir -p "$SB/bin" "$SB/opt" "$SB/var" "$SB/etc" "$SB/up" "$SB/dl" "$SB/pk"
  : >"$SB/log"
  : >"$SB/ssh.log"
  # --- Attrappen: systemctl, runuser, node (Migration), ssh, scp, gh
  cat >"$SB/bin/systemctl" <<SC
#!/bin/bash
echo "systemctl \$*" >>"$SB/log"
case "\$1" in
  start) touch "$SB/running"; [ -e "$SB/gleicher-pid" ] || echo \$((\$(cat "$SB/pid" 2>/dev/null || echo 100) + 1)) >"$SB/pid" ;;
  stop) rm -f "$SB/running" ;;
  is-active) [ -e "$SB/running" ] && exit 0 || exit 3 ;;
  show) case "\$*" in *InvocationID*) cat "$SB/pid" 2>/dev/null || echo 100 ;; *) echo 0 ;; esac ;;
esac
exit 0
SC
  cat >"$SB/bin/systemd-run" <<SC
#!/bin/bash
# Attrappe: systemd-run [Optionen] -- BEFEHL...  -> führt BEFEHL aus; --setenv=K=V gelten für ihn
echo "systemd-run \$*" >>"$SB/log"
envs=()
while [ "\$#" -gt 0 ]; do case "\$1" in --setenv=*) envs+=("\${1#--setenv=}"); shift ;; --) shift; break ;; *) shift ;; esac; done
exec env "\${envs[@]}" "\$@"
SC
  cat >"$SB/bin/runuser" <<SC
#!/bin/bash
# runuser -u USER -- BEFEHL...
echo "runuser:\$2:\${*:4}" >>"$SB/log"
shift 3
exec "\$@"
SC
  cat >"$SB/bin/node" <<SC
#!/bin/bash
# Attrappe: vm.js --migrieren. "MIGRATIONSFEHLER" im vm.js = halb gelaufen, dann Fehler.
echo "node \$*" >>"$SB/log"
vm="\$1"
[ -f "\$FAKE_DB" ] || sqlite3 "\$FAKE_DB" "pragma journal_mode=wal; create table t(x);" >/dev/null
if grep -q MIGRATIONSFEHLER "\$vm"; then sqlite3 "\$FAKE_DB" "insert into t values('halb');"; exit 1; fi
sqlite3 "\$FAKE_DB" "insert into t values('\$(basename "\$(dirname "\$vm")")');"
SC
  cat >"$SB/bin/ssh" <<SC
#!/bin/bash
# Attrappe: ssh [-i X] [-o Y] ... ZIEL BEFEHL  -> führt BEFEHL lokal aus
while [ "\$#" -gt 0 ]; do case "\$1" in -i|-o) shift 2 ;; -*) shift ;; *) break ;; esac; done
shift
echo "ssh \$*" >>"$SB/ssh.log"
exec bash -c "\$*"
SC
  cat >"$SB/bin/scp" <<SC
#!/bin/bash
while [ "\$#" -gt 0 ]; do case "\$1" in -i|-o) shift 2 ;; -*) shift ;; *) break ;; esac; done
echo "scp \$*" >>"$SB/ssh.log"
cp "\$1" "\${2#*:}"
SC
  cat >"$SB/bin/gh" <<SC
#!/bin/bash
# Attrappe: gh api (Lauf-Daten aus gh-view), gh attestation verify, gh run download <id> ... -D <dir>
echo "gh \$*" >>"$SB/ssh.log"
if [ "\$1" = api ]; then cat "$SB/gh-view"; exit 0; fi
if [ "\$1" = attestation ]; then [ ! -e "$SB/att-rot" ] || exit 1; exit 0; fi
dir=""; while [ "\$#" -gt 0 ]; do [ "\$1" = -D ] && dir="\$2"; shift; done
mkdir -p "\$dir"; cp "$SB/dl/run"/* "\$dir"/
SC
  chmod +x "$SB"/bin/*
  printf 'PORT=5010\nFAKE_DB=%s/var/extern.db\nPARTNER=aus\n' "$SB" >"$SB/etc/env"
  for f in jwt-secret vm-sync.key box.pub; do echo x >"$SB/etc/$f"; done
  python3 "$HERE/vm_stubs.py" gesund "$P_VMGESUND" "$SB" &
  GESUND_PID=$!
  STUB_PIDS="$STUB_PIDS $GESUND_PID"
  for _ in $(seq 1 30); do port_open "$P_VMGESUND" && break; sleep 0.2; done

  export BAKERY_EXTERN_OPT="$SB/opt" BAKERY_EXTERN_VAR="$SB/var" BAKERY_EXTERN_ETC="$SB/etc" BAKERY_EXTERN_USER="$(id -un)" \
    BAKERY_EXTERN_HEALTH_URL="http://127.0.0.1:$P_VMGESUND/gesund" BAKERY_EXTERN_HEALTH_TRIES=4 BAKERY_EXTERN_HEALTH_SLEEP=0.2 \
    BAKERY_EXTERN_LOCK="$SB/lock" BAKERY_EXTERN_SYSTEMCTL="$SB/bin/systemctl" BAKERY_EXTERN_RUNUSER="$SB/bin/runuser" \
    BAKERY_EXTERN_SQLITE3="$(command -v sqlite3)" BAKERY_EXTERN_NODE="$SB/bin/node" BAKERY_EXTERN_NICHT_ROOT=1 \
    BAKERY_EXTERN_SYSTEMD_RUN="$SB/bin/systemd-run" BAKERY_EXTERN_PORT=$((BASE + 41)) BAKERY_EXTERN_LOG="$SB/deploy.log"
  export VM_KEY="$SB/key" VM_KNOWN_HOSTS="$SB/known_hosts" VM_SSH="$SB/bin/ssh" VM_SCP="$SB/bin/scp" GH="$SB/bin/gh" \
    VM_INSTALLER="$EV/bakery-extern-installieren" VM_UPLOAD_DIR="$SB/up" VM_RUN_PREFIX=""
  echo key >"$SB/key"
  echo "127.0.0.1 ssh-ed25519 AAAAattrappe" >"$SB/known_hosts"

  # Paket bauen (wie CI, nur mit Attrappen-Inhalt). $1 = git-sha, $2 = Inhalt von vm.js
  mkpaket() {
    local sha="$1" d="$SB/pk/$1"
    rm -rf "$d"; mkdir -p "$d/migrations-vm" "$d/node_modules/sqlite3"
    printf '// %s\n' "$2" >"$d/vm.js"
    echo "// m" >"$d/migrations-vm/001.js"
    echo '{}' >"$d/node_modules/sqlite3/package.json"
    echo "$sha" >"$d/VERSION"
    mkdir -p "$SB/dl/$sha"
    (cd "$d" && tar -czf "$SB/dl/$sha/bakery-extern-$sha-linux-x64.tar.gz" vm.js migrations-vm node_modules VERSION)
    (cd "$SB/dl/$sha" && { if command -v sha256sum >/dev/null 2>&1; then sha256sum "bakery-extern-$sha-linux-x64.tar.gz"; else shasum -a 256 "bakery-extern-$sha-linux-x64.tar.gz"; fi; } >SHA256SUMS)
  }
  pkg() { printf '%s' "$SB/dl/$1/bakery-extern-$1-linux-x64.tar.gz"; }
  rows() { sqlite3 "$SB/var/extern.db" 'select count(*) from t'; }
  cur() { basename "$(readlink "$SB/opt/current")"; }
  prev() { basename "$(readlink "$SB/opt/previous")"; }
  deploy() { bash "$EV/vm-deploy.sh" 127.0.0.1 --paket "$(pkg "$1")"; }

  # 1. falsche Prüfsumme auf dem Mac: nichts geht zur VM
  mkpaket aaaaaaa GRUEN
  sed -i.bak 's/^[0-9a-f]\{4\}/0000/' "$SB/dl/aaaaaaa/SHA256SUMS"
  n0="$(wc -l <"$SB/ssh.log" 2>/dev/null || echo 0)"
  expect 1 "vm-deploy: falsche Prüfsumme in SHA256SUMS -> Abbruch" deploy aaaaaaa
  check "vm-deploy: bei falscher Prüfsumme wurde nichts zur VM geschickt (kein ssh/scp)" test "$(wc -l <"$SB/ssh.log" 2>/dev/null || echo 0)" = "$n0"
  check "vm-deploy: Meldung nennt die Prüfsumme" log_has "Prüfsumme stimmt NICHT"
  # 1b. Datei verändert, SHA256SUMS stimmt nicht mehr
  mkpaket aaaaaaa GRUEN
  printf 'x' >>"$(pkg aaaaaaa)"
  expect 1 "vm-deploy: veränderte Paketdatei -> Abbruch" deploy aaaaaaa
  # 1c. VM-Seite prüft selbst nochmals
  mkpaket aaaaaaa GRUEN
  expect 3 "Installer: falsche Prüfsumme -> Exit 3, nichts angefasst" "$EV/bakery-extern-installieren" "$(pkg aaaaaaa)" "$(printf '0%.0s' $(seq 1 64))"
  check "Installer: bei falscher Prüfsumme kein Release, kein Dienst-Stopp" sh -c "test ! -d '$SB/opt/releases/aaaaaaa' && ! grep -q 'systemctl stop' '$SB/log'"
  # 1d. unsichere Pfade im Paket
  python3 - "$SB/dl/unsicher" <<'PY'
import io, sys, tarfile, os, hashlib
d = sys.argv[1]; os.makedirs(d, exist_ok=True)
name = "bakery-extern-bbbbbbb-linux-x64.tar.gz"
with tarfile.open(os.path.join(d, name), "w:gz") as t:
    for n in ("vm.js", "../boese"):
        i = tarfile.TarInfo(n); data = b"GRUEN"; i.size = len(data); t.addfile(i, io.BytesIO(data))
open(os.path.join(d, "SHA256SUMS"), "w").write(hashlib.sha256(open(os.path.join(d, name), "rb").read()).hexdigest() + "  " + name + "\n")
PY
  expect 3 "Installer: Paket mit '..'-Pfad -> abgelehnt" "$EV/bakery-extern-installieren" "$SB/dl/unsicher/bakery-extern-bbbbbbb-linux-x64.tar.gz" "$(awk '{print $1}' "$SB/dl/unsicher/SHA256SUMS")"
  check "Installer: abgelehntes Paket nicht entpackt" test ! -e "$SB/opt/releases/bbbbbbb" -a ! -e "$SB/boese"

  # 2. erste Einrichtung (noch keine DB, kein Release)
  mkpaket 1111111 GRUEN
  expect 0 "Erster Deploy (keine DB, kein voriges Release) -> grün" deploy 1111111
  check "Erster Deploy: current -> 1111111, Dienst läuft, Migration lief" sh -c "test \"\$(basename \"\$(readlink '$SB/opt/current')\")\" = 1111111 && test -e '$SB/running' && grep -q '^node .*1111111/vm.js --migrieren' '$SB/log'"
  check "Erster Deploy: keine Sicherungskopie angelegt (es gab keine DB)" test ! -e "$SB/var/vor-deploy.db"

  # 3. zweiter Deploy, grün: Kopie davor, danach weg
  mkpaket 2222222 GRUEN
  : >"$SB/log"
  expect 0 "Zweiter Deploy (grün) -> Exit 0" deploy 2222222
  check "Grüner Deploy: current -> 2222222, previous -> 1111111" sh -c "test \"\$(basename \"\$(readlink '$SB/opt/current')\")\" = 2222222 && test \"\$(basename \"\$(readlink '$SB/opt/previous')\")\" = 1111111"
  check "Grüner Deploy: vor-deploy.db ist gelöscht, keine Kopie bleibt liegen" sh -c "test ! -e '$SB/var/vor-deploy.db' && test -z \"\$(ls '$SB/var' | grep -v '^extern.db')\""
  check "Grüner Deploy: Datenbank migriert (2 Einträge)" test "$(rows)" = 2
  check "Grüner Deploy: Reihenfolge Stop -> VACUUM INTO (Dienstbenutzer) -> Migration (Dienstbenutzer) -> Start" sh -c "
    s=\$(grep -n '^systemctl stop' '$SB/log' | head -1 | cut -d: -f1)
    v=\$(grep -n \"^runuser:$(id -un):sh -c umask 077\" '$SB/log' | head -1 | cut -d: -f1)
    m=\$(grep -n '^systemd-run .*--migrieren' '$SB/log' | head -1 | cut -d: -f1)
    a=\$(grep -n '^systemctl start' '$SB/log' | tail -1 | cut -d: -f1)
    test -n \"\$s\" && test -n \"\$v\" && test -n \"\$m\" && test -n \"\$a\" && test \$s -lt \$v && test \$v -lt \$m && test \$m -lt \$a"
  check "Grüner Deploy: die Migration bekam die Einstellungen aus env (nicht die Geheimnisse), läuft ohne Netz, Dateisystem nur lesbar" sh -c "grep -q 'FAKE_DB=' '$SB/log' && ! grep -q 'jwt-secret' '$SB/log' && grep -q 'systemd-run .*User=$(id -un) -p IPAddressDeny=any -p ProtectSystem=strict -p ReadWritePaths=$SB/var' '$SB/log'"
check "Grüner Deploy: vor dem Start reset-failed, Stopp geprüft" sh -c "grep -q '^systemctl reset-failed' '$SB/log' && grep -q '^systemctl is-active' '$SB/log'"
  check "Grüner Deploy: das hochgeladene Paket ist von der VM entfernt" sh -c "test -z \"\$(ls '$SB/up')\""

  # 4. rote /gesund: Kopie und voriges Release zurück
  mkpaket 3333333 ROT
  expect 5 "Dritter Deploy (/gesund rot) -> Exit 5" deploy 3333333
  check "Roter Deploy: current wieder 2222222, previous 1111111" sh -c "test \"\$(basename \"\$(readlink '$SB/opt/current')\")\" = 2222222 && test \"\$(basename \"\$(readlink '$SB/opt/previous')\")\" = 1111111"
  check "Roter Deploy: Datenbank wie vor dem Deploy (2 Einträge), keine Kopie mehr" sh -c "test \"\$(sqlite3 '$SB/var/extern.db' 'select count(*) from t')\" = 2 && test ! -e '$SB/var/vor-deploy.db'"
  check "Roter Deploy: das alte Release läuft wieder (gesund)" sh -c "test -e '$SB/running' && curl -fs http://127.0.0.1:$P_VMGESUND/gesund | grep -q true"
  # 5. Migration schlägt fehl (halb gelaufen)
  mkpaket 4444444 "GRUEN MIGRATIONSFEHLER"
  expect 5 "Migration schlägt fehl -> Exit 5" deploy 4444444
  check "Migrationsfehler: Datenbank zurückgespielt (2 Einträge, nicht 'halb'), keine Kopie, current unverändert" sh -c "test \"\$(sqlite3 '$SB/var/extern.db' 'select count(*) from t')\" = 2 && test ! -e '$SB/var/vor-deploy.db' && test \"\$(basename \"\$(readlink '$SB/opt/current')\")\" = 2222222 && test -e '$SB/running'"

  # 6. --rollback (nur Code)
  expect 0 "vm-deploy --rollback -> Exit 0" bash "$EV/vm-deploy.sh" 127.0.0.1 --rollback
  check "--rollback: current -> 1111111, previous -> 2222222, Datenbank unverändert" sh -c "test \"\$(basename \"\$(readlink '$SB/opt/current')\")\" = 1111111 && test \"\$(basename \"\$(readlink '$SB/opt/previous')\")\" = 2222222 && test \"\$(sqlite3 '$SB/var/extern.db' 'select count(*) from t')\" = 2"

  # 7. 3 Releases bleiben (current und previous nie gelöscht)
  for s in 5555555 6666666 7777777 8888888; do
    mkpaket "$s" GRUEN
    sleep 1
    deploy "$s" >"$TEST_TMP/last.log" 2>&1 || nok "Deploy $s" "$TEST_TMP/last.log"
  done
  check "Aufräumen: höchstens 3 Releases (plus current/previous), neueste da" sh -c "test \$(ls '$SB/opt/releases' | wc -l) -le 4 && test -d '$SB/opt/releases/8888888' && test -d '$SB/opt/releases/7777777' && test ! -d '$SB/opt/releases/1111111'"
  check "Aufräumen: current und previous existieren" sh -c "test -d \"\$(readlink '$SB/opt/current')\" && test -d \"\$(readlink '$SB/opt/previous')\""

  # 8. --run: Lauf grün + main -> Paket aus 'gh run download'
  mkpaket 9999999 GRUEN
  mkdir -p "$SB/dl/run"; cp "$SB/dl/9999999"/* "$SB/dl/run"/
  gh_view() { printf '%s\t%s\t%s\t%s\t%s\t%s\t%s\n' "${1:-success}" "${2:-main}" "${3:-push}" "${4:-CI}" "${5:-9999999abcdef0123456789abcdef0123456789a}" "${6:-H-Bakery/website}" "${7:-.github/workflows/ci.yml}" >"$SB/gh-view"; }
  gh_view
  expect 0 "vm-deploy --run <id> (Lauf grün, main) -> Exit 0" bash "$EV/vm-deploy.sh" 127.0.0.1 --run 12345
  check "--run: 9999999 ist aktiv" test "$(cur)" = 9999999
  gh_view failure
  expect 1 "vm-deploy --run: Lauf nicht grün -> Abbruch" bash "$EV/vm-deploy.sh" 127.0.0.1 --run 12345
  gh_view success feat/x
  expect 1 "vm-deploy --run: Lauf nicht von main -> Abbruch" bash "$EV/vm-deploy.sh" 127.0.0.1 --run 12345
  gh_view success main pull_request
  expect 1 "vm-deploy --run: Lauf von einem Pull Request -> Abbruch" bash "$EV/vm-deploy.sh" 127.0.0.1 --run 12345
  gh_view success main push CI 9999999abcdef0123456789abcdef0123456789a someone/website
  expect 1 "vm-deploy --run: Lauf aus einem Fork -> Abbruch" bash "$EV/vm-deploy.sh" 127.0.0.1 --run 12345
  gh_view success main push Deploy
  expect 1 "vm-deploy --run: anderer Workflow -> Abbruch" bash "$EV/vm-deploy.sh" 127.0.0.1 --run 12345
  gh_view success main push CI 1234567abcdef0123456789abcdef0123456789a
  expect 1 "vm-deploy --run: Paket gehört nicht zum Commit des Laufs -> Abbruch" bash "$EV/vm-deploy.sh" 127.0.0.1 --run 12345
  check "vm-deploy --run: Meldung nennt den Commit" log_has "gehört nicht zum Commit"
  gh_view
  : >"$SB/att-rot"
  n0="$(grep -c '^ssh\|^scp' "$SB/ssh.log" || true)"
  expect 1 "vm-deploy --run: Attestierung schlägt fehl -> Abbruch" bash "$EV/vm-deploy.sh" 127.0.0.1 --run 12345
  check "vm-deploy --run: bei Attestierungsfehler nichts zur VM geschickt" test "$(grep -c '^ssh\|^scp' "$SB/ssh.log" || true)" = "$n0"
  rm -f "$SB/att-rot"
  check "vm-deploy --run: gh attestation verify mit --repo und --signer-workflow" grep -q 'attestation verify .* --repo H-Bakery/website --signer-workflow H-Bakery/website/.github/workflows/ci.yml' "$SB/ssh.log"

  # 9. Abbrüche mitten im Deploy (SSH weg, SIGPIPE, Signal): Dienst läuft wieder, keine Kopie liegt herum
  mkpaket 0a0a0a0 GRUEN
  : >"$SB/log"
  # Migration, die den Installer mit SIGPIPE-artigem Ende / TERM trifft: der Aufrufer schließt die Ausgabe.
  cat >"$SB/bin/systemd-run-kill" <<SC
#!/bin/bash
echo "systemd-run-kill \$*" >>"$SB/log"
kill -TERM "\$PPID"
sleep 1
exit 0
SC
  chmod +x "$SB/bin/systemd-run-kill"
  : >"$SB/term.log"
  BAKERY_EXTERN_SYSTEMD_RUN="$SB/bin/systemd-run-kill" "$EV/bakery-extern-installieren" "$(pkg 0a0a0a0)" "$(sha256sum "$(pkg 0a0a0a0)" 2>/dev/null | awk '{print $1}' || shasum -a 256 "$(pkg 0a0a0a0)" | awk '{print $1}')" >"$SB/term.log" 2>&1
  rc9=$?
  check "TERM in PHASE 1: Exit <> 0, vorheriges Release läuft wieder, Dienst läuft, keine Kopie" sh -c "test $rc9 -ne 0 && test \"\$(basename \"\$(readlink '$SB/opt/current')\")\" = 9999999 && test -e '$SB/running' && test ! -e '$SB/var/vor-deploy.db'"
  # Ausgabe-Pipe geschlossen (SSH weg): SIGPIPE darf den Installer nicht töten
  mkpaket 0b0b0b0 GRUEN
  sum9="$(cd "$SB/dl/0b0b0b0" && awk '{print $1}' SHA256SUMS)"
  rc9=0
  ( "$EV/bakery-extern-installieren" "$(pkg 0b0b0b0)" "$sum9" 2>&1 | head -c 1 >/dev/null ) || true
  check "Pipe nach dem ersten Byte geschlossen (SIGPIPE): Deploy läuft trotzdem fertig, current -> 0b0b0b0, Dienst läuft, keine Kopie" sh -c "test \"\$(basename \"\$(readlink '$SB/opt/current')\")\" = 0b0b0b0 && test -e '$SB/running' && test ! -e '$SB/var/vor-deploy.db'"
  # --ohne-attestierung: Bestätigung per Terminal
  printf 'nein\n' >"$SB/tty-falsch"; printf 'OHNE-NACHWEIS\n' >"$SB/tty-richtig"
  mkpaket 0f0f0f0 GRUEN
  n0="$(grep -c '^ssh\|^scp' "$SB/ssh.log" || true)"
  expect 1 "--ohne-attestierung: falsche Bestätigung -> Abbruch" env VM_TTY_DATEI="$SB/tty-falsch" bash "$EV/vm-deploy.sh" 127.0.0.1 --paket "$(pkg 0f0f0f0)" --ohne-attestierung
  expect 1 "--ohne-attestierung: kein Terminal -> Abbruch" env VM_TTY_DATEI="$SB/nix" bash "$EV/vm-deploy.sh" 127.0.0.1 --paket "$(pkg 0f0f0f0)" --ohne-attestierung
  check "--ohne-attestierung: bei Abbruch nichts zur VM geschickt, Warnung gezeigt" sh -c "test \"\$(grep -c '^ssh\|^scp' '$SB/ssh.log' || true)\" = '$n0'" && log_has "NICHT geprüft"
  expect 0 "--ohne-attestierung: mit OHNE-NACHWEIS -> eingespielt" env VM_TTY_DATEI="$SB/tty-richtig" bash "$EV/vm-deploy.sh" 127.0.0.1 --paket "$(pkg 0f0f0f0)" --ohne-attestierung
  check "gh attestation verify mit --source-ref und --deny-self-hosted-runners" grep -q -e '--source-ref refs/heads/main --deny-self-hosted-runners' "$SB/ssh.log"
  # unerwarteter Fehler (set -e) nach dem Stopp: EXIT-Trap stellt zurück
  mkpaket 0c0c0c0 GRUEN
  sum9="$(cd "$SB/dl/0c0c0c0" && awk '{print $1}' SHA256SUMS)"
  BAKERY_EXTERN_LOG=/nonexistent/dir/x.log "$EV/bakery-extern-installieren" "$(pkg 0c0c0c0)" "$sum9" >/dev/null 2>&1 || true
  check "Log-Datei nicht schreibbar: Ausgaben scheitern nie, Deploy trotzdem grün" sh -c "test \"\$(basename \"\$(readlink '$SB/opt/current')\")\" = 0c0c0c0 && test -e '$SB/running'"
  # neuer Prozess läuft nicht (gleicher MainPID): rot -> zurück
  mkpaket 0d0d0d0 GRUEN
  sum9="$(cd "$SB/dl/0d0d0d0" && awk '{print $1}' SHA256SUMS)"
  : >"$SB/gleicher-pid"
  expect 5 "Dienst startet nicht neu (gleicher MainPID) -> Exit 5" "$EV/bakery-extern-installieren" "$(pkg 0d0d0d0)" "$sum9"
  rm -f "$SB/gleicher-pid"
  check "gleicher MainPID: vorheriges Release wieder aktiv, keine Kopie" sh -c "test \"\$(basename \"\$(readlink '$SB/opt/current')\")\" = 0c0c0c0 && test ! -e '$SB/var/vor-deploy.db'"
  # wiederverwendetes Release mit anderem Inhalt wird neu entpackt
  mkpaket 0e0e0e0 GRUEN
  sum9="$(cd "$SB/dl/0e0e0e0" && awk '{print $1}' SHA256SUMS)"
  mkdir -p "$SB/opt/releases/0e0e0e0" && echo falsch >"$SB/opt/releases/0e0e0e0/vm.js"
  expect 0 "Release-Ordner mit fremdem Inhalt -> neu entpackt, Deploy grün" "$EV/bakery-extern-installieren" "$(pkg 0e0e0e0)" "$sum9"
  check "Wiederverwendung: Inhalt stammt aus dem Paket" sh -c "grep -q GRUEN '$SB/opt/releases/0e0e0e0/vm.js'"
  expect 1 "vm-deploy: unbekannter Host (nicht in known_hosts) -> Abbruch" env VM_KNOWN_HOSTS="$SB/leer" bash "$EV/vm-deploy.sh" 127.0.0.1 --rollback
  unset BAKERY_EXTERN_OPT BAKERY_EXTERN_VAR BAKERY_EXTERN_ETC BAKERY_EXTERN_USER BAKERY_EXTERN_HEALTH_URL BAKERY_EXTERN_HEALTH_TRIES BAKERY_EXTERN_HEALTH_SLEEP \
    BAKERY_EXTERN_LOCK BAKERY_EXTERN_SYSTEMCTL BAKERY_EXTERN_RUNUSER BAKERY_EXTERN_SQLITE3 BAKERY_EXTERN_NODE BAKERY_EXTERN_NICHT_ROOT \
    VM_KEY VM_KNOWN_HOSTS VM_SSH VM_SCP GH VM_INSTALLER VM_UPLOAD_DIR
  kill "$GESUND_PID" 2>/dev/null || true
fi

# Paket bauen + Rauchtest (Skriptlogik; die echte vm.js kommt aus T2): nur wenn node_modules/sqlite3 da ist.
if [ -f "$REPO_ROOT/node_modules/sqlite3/build/Release/node_sqlite3.node" ] && command -v node >/dev/null 2>&1; then
  PB="$TEST_TMP/paket"
  mkdir -p "$PB/m"
  echo "// leer" >"$PB/m/001.js"
  echo "// vm" >"$PB/vm.js"
  check "paket-bauen.sh: baut bakery-extern-<sha>-linux-x64.tar.gz + SHA256SUMS" env PAKET_ARCH_PRUEFEN=0 bash "$EV/paket-bauen.sh" "$PB/vm.js" "$PB/m" abc1234 "$PB/out" "$REPO_ROOT/node_modules"
  check "Paket: vm.js, migrations-vm/, node_modules/sqlite3 mit Binärdatei, VERSION; keine Bau-Pakete (node-gyp, tar, prebuild-install)" sh -c "l=\$(tar -tzf '$PB/out/bakery-extern-abc1234-linux-x64.tar.gz') && for f in vm.js migrations-vm/001.js node_modules/sqlite3/build/Release/node_sqlite3.node node_modules/bindings/bindings.js VERSION; do printf '%s\n' \"\$l\" | grep -qx \"\$f\" || exit 1; done; ! printf '%s\n' \"\$l\" | grep -Eq '^node_modules/(node-gyp|tar|prebuild-install|node-addon-api)/'"
  mkdir -p "$PB/entpackt" && tar -xzf "$PB/out/bakery-extern-abc1234-linux-x64.tar.gz" -C "$PB/entpackt"
  check "Paket: sqlite3 lädt aus dem Paket allein (ohne node_modules des Repos, ohne Netz)" sh -c "cd '$PB/entpackt' && NODE_PATH= node -e \"const s=require('sqlite3');new s.Database(':memory:').get('select 1 as a',(e,r)=>process.exit(e||r.a!==1?1:0))\""
  check "paket-bauen.sh: wiederholbar (gleiche Prüfsumme bei gleichem Inhalt, GNU tar)" sh -c "if tar --version 2>/dev/null | grep -q 'GNU tar'; then a=\$(awk '{print \$1}' '$PB/out/SHA256SUMS'); PAKET_ARCH_PRUEFEN=0 bash '$EV/paket-bauen.sh' '$PB/vm.js' '$PB/m' abc1234 '$PB/out2' '$REPO_ROOT/node_modules' >/dev/null && test \"\$a\" = \"\$(awk '{print \$1}' '$PB/out2/SHA256SUMS')\"; else true; fi"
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

# Abgleich mit der VM (TASK-111): nur mit EXTERN_SYNC=an; Alter von extern-sync.ok
rm -f "$STATE_DIR/extern-sync.ok" "$STATE_DIR/extern-sync.fehler"
expect 0 "extern-sync: ohne EXTERN_SYNC=an übersprungen (auch ohne Datei)" env -u EXTERN_SYNC HEALTH_CHECKS="extern-sync" "$SCRIPTS/health.sh"
check "Log: übersprungen" log_has "Abgleich-Prüfung übersprungen"
expect 0 "extern-sync: EXTERN_SYNC=aus übersprungen" env EXTERN_SYNC=aus HEALTH_CHECKS="extern-sync" "$SCRIPTS/health.sh"
expect 1 "extern-sync: ' An ' mit Leerzeichen wird geprüft (gestört ohne ok-Datei)" env EXTERN_SYNC=" An " HEALTH_CHECKS="extern-sync" "$SCRIPTS/health.sh"
check "Log: ' An ' gestört" log_has "Abgleich mit dem öffentlichen Server: GESTÖRT"
expect 1 "extern-sync: an, aber noch nie gelaufen -> gestört" env EXTERN_SYNC=an HEALTH_CHECKS="extern-sync" "$SCRIPTS/health.sh"
check "Log: noch nie erfolgreich" log_has "Abgleich mit dem öffentlichen Server: GESTÖRT - Abgleich mit dem öffentlichen Server: noch nie erfolgreich"
echo "2027-03-02T12:00:00.000Z" >"$STATE_DIR/extern-sync.ok"
expect 0 "extern-sync: frisch" env EXTERN_SYNC=an HEALTH_CHECKS="extern-sync" "$SCRIPTS/health.sh"
touch -t 202001010000 "$STATE_DIR/extern-sync.ok"
printf 'Der öffentliche Server ist nicht erreichbar.\nZweiter Satz.\n' >"$STATE_DIR/extern-sync.fehler"
expect 1 "extern-sync: zu alt -> gestört" env EXTERN_SYNC=an HEALTH_CHECKS="extern-sync" "$SCRIPTS/health.sh"
check "Log nennt Alter und den ersten Satz des Fehlers" log_has "Abgleich mit dem öffentlichen Server: letzter Erfolg vor .* - Der öffentliche Server ist nicht erreichbar\\."
log_lacks() { ! log_has "$1"; }
check "Log nennt nicht den zweiten Satz" log_lacks "Zweiter Satz"
expect 0 "extern-sync: eigene Grenze (EXTERN_SYNC_MAX_AGE_MIN) hoch genug -> ok" env EXTERN_SYNC=an EXTERN_SYNC_MAX_AGE_MIN=99999999 HEALTH_CHECKS="extern-sync" "$SCRIPTS/health.sh"
rm -f "$STATE_DIR/extern-sync.ok" "$STATE_DIR/extern-sync.fehler"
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
printf 'kein echter Sync-Schluessel\n' >"$BAKERY_ETC/extern-sync.key"
printf 'kein echter Sync-Schluessel alt\n' >"$BAKERY_ETC/extern-sync.key.alt"
printf 'kein echter Sync-Schluessel neu\n' >"$BAKERY_ETC/extern-sync.key.neu"
printf 'öffentlich\n' >"$BAKERY_ETC/extern-sync.pub"
printf 'eigener Pfad\n' >"$BAKERY_ETC/eigener-sync-schluessel"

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
check "Abgleich-Schlüssel (extern-sync.key, .alt, .neu) nicht im Backup" sh -c "! grep -q 'extern-sync.key' '$TEST_TMP/restic.log'"
check "öffentlicher Teil im Backup" grep -q "restic backup .*$BAKERY_ETC/extern-sync.pub" "$TEST_TMP/restic.log"
: >"$TEST_TMP/restic.log"
expect 0 "abweichende EXTERN_SYNC_KEY_FILE nicht im Backup" env PATH="$FAKEBIN:$PATH" EXTERN_SYNC_KEY_FILE="$BAKERY_ETC/eigener-sync-schluessel" RESTIC_REPOSITORY="$TEST_TMP/repo" RESTIC_PASSWORD_FILE="$BAKERY_ETC/restic-password" "$SCRIPTS/backup.sh"
check "eigener Schlüsselpfad fehlt im restic-Aufruf" sh -c "grep -q 'restic backup' '$TEST_TMP/restic.log' && ! grep -q 'eigener-sync-schluessel' '$TEST_TMP/restic.log'"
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
echo "Öffentlicher Server: cloud-init.yaml (Hetzner-VM, Ubuntu 26.04 LTS)"

CI_YAML="$REPO_ROOT/deploy/relay/cloud-init.yaml"
RELAY_FILES=("$CI_YAML" "$REPO_ROOT/deploy/relay/Caddyfile" "$REPO_ROOT"/deploy/extern-vm/*)
check "cloud-init: beginnt mit #cloud-config" sh -c "head -1 '$CI_YAML' | grep -qx '#cloud-config'"
no_owner_data() {
  # keine privaten Schlüssel, keine öffentlichen Schlüssel, keine ts.net-Namen, keine IP außer 127.0.0.1
  ! grep -Eq 'PRIVATE KEY|ssh-(ed25519|rsa|ecdsa) AAAA|\.ts\.net' "${RELAY_FILES[@]}" || return 1
  [ -z "$(grep -Eoh '[0-9]{1,3}(\.[0-9]{1,3}){3}' "${RELAY_FILES[@]}" | grep -vx '127\.0\.0\.1')" ]
}
check "VM-Dateien: keine Schlüssel, ts.net-Namen oder fremden IP-Adressen" no_owner_data
check "cloud-init: kein Tunnel-Benutzer, keine authorized_keys, kein Match-Block" sh -c "! grep -Eiq 'useradd|PermitListen|ForceCommand|Match User|home/tunnel|ssh -R|AllowTcpForwarding remote' '$CI_YAML'"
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
  CI_SELF="$TEST_TMP/ci-_usr_local_sbin_relay-selbsttest"
  check "cloud-init: eingebettetes Caddyfile = deploy/relay/Caddyfile" cmp -s "$TEST_TMP/ci-_usr_local_share_relay_Caddyfile" "$REPO_ROOT/deploy/relay/Caddyfile"
  check "cloud-init: Caddy-Drop-in setzt RELAY_HOST" grep -qx 'Environment=RELAY_HOST=api.xn--bckerei-heusser-0kb.de' "$TEST_TMP/ci-_etc_systemd_system_caddy.service.d_relay.conf"
  check "cloud-init: eingebettete Skripte haben gültige Bash-Syntax" sh -c "bash -n '$CI_INST' && bash -n '$CI_SELF'"
  check "cloud-init: relay-selbsttest ist byte-gleich zu deploy/extern-vm/relay-selbsttest (vm-einrichten.sh bringt ihn auf ältere VMs)" cmp -s "$CI_SELF" "$REPO_ROOT/deploy/extern-vm/relay-selbsttest"
  check "cloud-init: Caddy-Drop-in legt /run/caddy für den Admin-Socket an (RuntimeDirectory=caddy, 0700)" sh -c "grep -qx 'RuntimeDirectory=caddy' '$TEST_TMP/ci-_etc_systemd_system_caddy.service.d_relay.conf' && grep -qx 'RuntimeDirectoryMode=0700' '$TEST_TMP/ci-_etc_systemd_system_caddy.service.d_relay.conf'"
  check "cloud-init: Selbsttest prüft Admin-Socket 0600 und dass 127.0.0.1:2019 zu ist (auch für den Dienstbenutzer)" sh -c "grep -Fq '600 caddy' '$CI_SELF' && grep -Fq '127.0.0.1/2019' '$CI_SELF' && grep -Fq 'runuser -u \"\$svc\"' '$CI_SELF'"
  check "cloud-init: Pakete sqlite3 und openssl für die App der VM" sh -c "node -e \"const d=JSON.parse(require('fs').readFileSync('$CI_LOAD','utf8'));process.exit(['sqlite3','openssl'].every((p)=>d.packages.includes(p))?0:1)\""
  caddy_key_pinned() {
    grep -Eq '^CADDY_KEY_FPR="65760C51EDEA2017CEA2CA15155B6D79CA56EA34"$' "$CI_INST" && grep -Fq 'exit 1' "$CI_INST" &&
      grep -Fq 'signed-by=/etc/apt/keyrings/caddy-stable.gpg' "$CI_INST" && grep -Fq 'gpg --homedir "$gnupghome" --batch --export "$CADDY_KEY_FPR"' "$CI_INST" && grep -Fq '"$n" != 1' "$CI_INST" &&
      ! grep -Eq 'curl .*(--insecure| -k )|trusted=yes|apt-key|allow-insecure' "$CI_INST"
  }
  check "cloud-init: Caddy-Schlüssel mit festem Fingerabdruck 6576…EA34, Abbruch bei Abweichung, kein --insecure/trusted=yes" caddy_key_pinned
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
      grep -Fq 'table inet ' "$CI_NFT" && ! grep -Eq 'dport (9000|2019)' "$CI_NFT"
  }
  check "cloud-init: nftables (IPv4+IPv6): Eingang verboten außer lo, established, ICMP/ICMPv6, tcp 22/80/443, udp 443" nft_rules
  apt_rules() {
    grep -Fq 'Automatic-Reboot "true"' "$CI_APT" && grep -Fq 'Automatic-Reboot-Time "03:30"' "$CI_APT" && grep -Fq 'Unattended-Upgrade "1"' "$CI_APT" &&
      grep -Fq 'Origins-Pattern:: "site=dl.cloudsmith.io"' "$CI_APT"
  }
  check "cloud-init: unattended-upgrades mit Neustart um 03:30 (auch für die Caddy-Quelle)" apt_rules
  # Jede Härtung steht im Drop-in UND wird vom Selbsttest geprüft.
  for kv in "allowtcpforwarding no" "allowstreamlocalforwarding no" "allowagentforwarding no" "x11forwarding no" "permittunnel no" "gatewayports no" "passwordauthentication no" "kbdinteractiveauthentication no" "permitrootlogin prohibit-password"; do
    k="${kv%% *}"; v="${kv#* }"
    check "cloud-init: Drop-in setzt $k $v" sh -c "grep -iEq '^$k $v\$' '$CI_SSHD'"
    check "cloud-init: Selbsttest prüft $k = $v" sh -c "grep -Eq '^ *want .* root $k $v\$' '$CI_SELF'"
  done
  check "cloud-init: Selbsttest hat keine tunnel-Prüfungen" sh -c "! grep -Eqi 'want .* tunnel |permitlisten|forcecommand' '$CI_SELF'"
  if command -v sshd >/dev/null 2>&1 && command -v ssh-keygen >/dev/null 2>&1; then
    # sshd -T mit der echten Drop-in-Datei, eingebunden wie in Debian (Include vor dem Rest, der
    # Rest versucht, die Härtung wieder aufzuweichen: der erste Wert gewinnt).
    ssh-keygen -q -t ed25519 -N '' -f "$TEST_TMP/hostkey" >/dev/null 2>&1 <<<y || true
    printf 'Include %s\nKbdInteractiveAuthentication yes\nPasswordAuthentication yes\nAllowTcpForwarding yes\nAllowStreamLocalForwarding yes\nAllowAgentForwarding yes\nPermitTunnel yes\nGatewayPorts yes\nUsePAM yes\nX11Forwarding yes\nHostKey %s\n' "$CI_SSHD" "$TEST_TMP/hostkey" >"$TEST_TMP/sshd_config.test"
    sshd_want() { # BENUTZER SCHLÜSSEL WERT
      local got
      got="$(sshd -T -f "$TEST_TMP/sshd_config.test" -C "user=$1,host=localhost,addr=127.0.0.1" 2>"$TEST_TMP/last.log" | awk -v k="$2" '$1 == k { $1 = ""; sub(/^ /, ""); print }')"
      if [ "$got" = "$3" ]; then ok "sshd ($1): $2 = $3"; else nok "sshd ($1): $2 = '$got', erwartet '$3'" "$TEST_TMP/last.log"; fi
    }
    for u in root admin; do
      sshd_want $u passwordauthentication no
      sshd_want $u kbdinteractiveauthentication no
      sshd_want $u allowtcpforwarding no
      sshd_want $u allowstreamlocalforwarding no
      sshd_want $u allowagentforwarding no
      sshd_want $u x11forwarding no
      sshd_want $u permittunnel no
      sshd_want $u gatewayports no
    done
    sshd_want root permitrootlogin prohibit-password
    sshd_want root maxauthtries 3
  else
    echo "  skip  sshd/ssh-keygen nicht vorhanden - sshd -T-Prüfung des Drop-ins übersprungen"
  fi
else
  echo "  skip  npm-Modul yaml fehlt - cloud-init-Prüfung übersprungen (npm ci)"
fi

# ---------------------------------------------------------------------------
echo
echo "Ergebnis: $pass ok, $fail fehlgeschlagen"
[ "$fail" -eq 0 ]

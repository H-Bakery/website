#!/usr/bin/env bash
# relay-tunnel.sh - richtet den SSH-Reverse-Tunnel zum Hetzner-Relay ein
# (docs/runbook.md §7.1). Als root: sudo /opt/bakery/bin/relay-tunnel.sh <Befehl>
#
#   schluessel                       Schlüsselpaar anlegen (falls es fehlt) und GENAU EINE
#                                    Zeile für authorized_keys des Relays ausgeben. Den
#                                    privaten Schlüssel gibt das Skript nie aus.
#   ziel <user@host> <port> <known_hosts-datei>
#                                    Ziel eintragen: tunnel.env und known_hosts. Die Datei
#                                    stammt aus `ssh-keyscan -t ed25519 [-p <port>] <host>`
#                                    und wird vorher mit der Hetzner-Konsole verglichen.
#   status                           Zustand der Unit, letzte Journal-Zeilen, antwortet
#                                    127.0.0.1:8082?
#
# Umgebung (nur für Tests): TUNNEL_ETC (Vorgabe /etc/bakery-tunnel), TUNNEL_USER
# (bakery-tunnel), TUNNEL_UNIT, TUNNEL_LOCAL_URL (http://127.0.0.1:8082).
# Exit-Codes: 0 ok · 1 Fehler · 2 falsche Eingabe oder Umgebung
set -euo pipefail

SCRIPT_NAME="relay-tunnel"
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=deploy/scripts/lib.sh
. "$SCRIPT_DIR/lib.sh"

TUNNEL_ETC="${TUNNEL_ETC:-/etc/bakery-tunnel}"
TUNNEL_USER="${TUNNEL_USER:-bakery-tunnel}"
TUNNEL_UNIT="${TUNNEL_UNIT:-bakery-extern-tunnel.service}"
TUNNEL_LOCAL_URL="${TUNNEL_LOCAL_URL:-http://127.0.0.1:8082}"
# Der Port auf dem Relay ist in der Unit und in der Zeile für authorized_keys derselbe.
RELAY_LISTEN="127.0.0.1:9000"

usage() {
  sed -n '2,15p' "${BASH_SOURCE[0]}" | sed 's/^# \{0,1\}//'
}

is_root() { [ "$(id -u)" -eq 0 ]; }

# Datei für root schreiben, für die Gruppe des Tunnel-Benutzers lesbar (640).
install_group_readable() {
  local src="$1" dst="$2"
  if is_root; then
    install -m 0640 -o root -g "$TUNNEL_USER" "$src" "$dst"
  else
    install -m 0640 "$src" "$dst"
  fi
}

# --- Eingaben prüfen -------------------------------------------------------

# user@host: Benutzername wie bei Linux üblich, Host ein DNS-Name, eine IPv4- oder
# eine IPv6-Adresse. Beginnt nie mit "-", enthält kein Leerzeichen, kein Zeilenende.
valid_target() {
  local t="$1" user host
  case "$t" in *@*) ;; *) return 1 ;; esac
  user="${t%%@*}"
  host="${t#*@}"
  [[ "$user" =~ ^[a-z_][a-z0-9_-]{0,31}$ ]] || return 1
  if [[ "$host" =~ ^([0-9]{1,3})\.([0-9]{1,3})\.([0-9]{1,3})\.([0-9]{1,3})$ ]]; then
    local o
    for o in "${BASH_REMATCH[@]:1}"; do
      [ "$((10#$o))" -le 255 ] || return 1
    done
    return 0
  fi
  if [[ "$host" =~ ^[0-9A-Fa-f:]{2,45}$ ]] && [[ "$host" == *:* ]]; then
    return 0
  fi
  [[ "$host" =~ ^([A-Za-z0-9]([A-Za-z0-9-]{0,61}[A-Za-z0-9])?\.)+[A-Za-z]{2,63}$ ]]
}

valid_port() {
  [[ "$1" =~ ^[1-9][0-9]{0,4}$ ]] && [ "$1" -le 65535 ]
}

# --- Befehle -----------------------------------------------------------------

cmd_schluessel() {
  [ $# -eq 0 ] || die 2 "schluessel nimmt keine Argumente"
  command -v ssh-keygen >/dev/null 2>&1 || die 2 "ssh-keygen fehlt (apt install openssh-client)"
  local key="$TUNNEL_ETC/id_ed25519" pub
  if [ ! -d "$TUNNEL_ETC" ]; then
    die 2 "$TUNNEL_ETC fehlt - zuerst sudo /opt/bakery/bin/install.sh"
  fi
  if [ ! -f "$key" ]; then
    (umask 0077 && ssh-keygen -q -t ed25519 -N '' -C bakery-tunnel -f "$key")
    rm -f "$key.pub"
    log "Schlüssel angelegt: $key"
  else
    log "Schlüssel vorhanden: $key"
  fi
  if is_root; then
    chown "$TUNNEL_USER:$TUNNEL_USER" "$key"
  fi
  chmod 0600 "$key"
  # ssh-keygen -y liest den privaten Schlüssel und gibt nur den öffentlichen Teil aus.
  pub="$(ssh-keygen -y -f "$key" | awk '$1 == "ssh-ed25519" { print $1 " " $2; exit }')"
  [ -n "$pub" ] || die 1 "öffentlichen Schlüssel nicht lesbar ($key)"
  log "Diese eine Zeile auf dem Relay in /home/tunnel/.ssh/authorized_keys eintragen:"
  printf 'restrict,port-forwarding,permitlisten="%s" %s bakery-tunnel\n' "$RELAY_LISTEN" "$pub"
}

cmd_ziel() {
  [ $# -eq 3 ] || die 2 "Aufruf: ziel <user@host> <port> <known_hosts-datei>"
  local target="$1" port="$2" khfile host expect line n=0 tmp_env tmp_kh
  khfile="$(caller_path "$3")"
  valid_target "$target" || die 2 "ungültiges Ziel '$target' (erwartet user@host mit DNS-Name oder IP)"
  valid_port "$port" || die 2 "ungültiger Port '$port' (1-65535)"
  [ -f "$khfile" ] && [ ! -L "$khfile" ] || die 2 "known_hosts-Datei fehlt oder ist kein regulärer Pfad: $khfile"
  [ "$(wc -c <"$khfile")" -le 4096 ] || die 2 "known_hosts-Datei ist größer als 4 kB: $khfile"
  [ -d "$TUNNEL_ETC" ] || die 2 "$TUNNEL_ETC fehlt - zuerst sudo /opt/bakery/bin/install.sh"
  host="${target#*@}"
  if [ "$port" = 22 ]; then expect="$host"; else expect="[$host]:$port"; fi

  tmp_env="$(mktemp "$TUNNEL_ETC/.tunnel.env.XXXXXX")"
  tmp_kh="$(mktemp "$TUNNEL_ETC/.known_hosts.XXXXXX")"
  # shellcheck disable=SC2064
  trap "rm -f '$tmp_env' '$tmp_kh'" EXIT
  # Jede Zeile: <Host> ssh-ed25519 <Schlüssel> - sonst nichts (keine Marker wie @cert-authority,
  # keine Kommentare, keine Hashes). Das Host-Feld muss das Ziel nennen, sonst würde ssh den
  # Eintrag nie nutzen oder ein fremder Eintrag würde stillschweigend mitgeschrieben.
  while IFS= read -r line || [ -n "$line" ]; do
    case "$line" in '' | '#'*) continue ;; esac
    [[ "$line" =~ ^([^[:space:]]+)[[:space:]]+ssh-ed25519[[:space:]]+(AAAA[A-Za-z0-9+/]+=*)[[:space:]]*$ ]] ||
      die 2 "known_hosts: nur Zeilen '<host> ssh-ed25519 <schlüssel>' erlaubt (ssh-keyscan -t ed25519): $(printf '%.40s' "$line")"
    case ",${BASH_REMATCH[1]}," in
    *",$expect,"*) ;;
    *) die 2 "known_hosts: Host-Feld '${BASH_REMATCH[1]}' passt nicht zu '$expect' (mit demselben Namen und Port scannen)" ;;
    esac
    printf '%s ssh-ed25519 %s\n' "${BASH_REMATCH[1]}" "${BASH_REMATCH[2]}" >>"$tmp_kh"
    n=$((n + 1))
  done <"$khfile"
  [ "$n" -ge 1 ] || die 2 "known_hosts enthält keinen ssh-ed25519-Schlüssel für $expect"

  printf 'RELAY_SSH=%s\nRELAY_SSH_PORT=%s\n' "$target" "$port" >"$tmp_env"
  install_group_readable "$tmp_kh" "$TUNNEL_ETC/known_hosts"
  install_group_readable "$tmp_env" "$TUNNEL_ETC/tunnel.env"
  log "Ziel eingetragen: $target Port $port ($n Hostschlüssel)"
  log "Fingerabdruck vor dem Einschalten mit der Hetzner-Konsole vergleichen: ssh-keygen -lf $TUNNEL_ETC/known_hosts"
  log "Einschalten: sudo systemctl enable --now ${TUNNEL_UNIT%.service}"
}

cmd_status() {
  [ $# -eq 0 ] || die 2 "status nimmt keine Argumente"
  local code
  if command -v systemctl >/dev/null 2>&1; then
    log "Unit $TUNNEL_UNIT: aktiviert=$(systemctl is-enabled "$TUNNEL_UNIT" 2>/dev/null || true) aktiv=$(systemctl is-active "$TUNNEL_UNIT" 2>/dev/null || true)"
  else
    log "systemctl nicht vorhanden"
  fi
  if command -v journalctl >/dev/null 2>&1; then
    log "letzte Zeilen des Journals:"
    journalctl -u "$TUNNEL_UNIT" -n 10 --no-pager 2>&1 | sed 's/^/    /' >&2 || true
  fi
  if [ -f "$TUNNEL_ETC/tunnel.env" ]; then
    log "Ziel: $(grep -E '^RELAY_SSH=' "$TUNNEL_ETC/tunnel.env" || echo 'RELAY_SSH fehlt')"
  else
    log "$TUNNEL_ETC/tunnel.env fehlt (relay-tunnel.sh ziel)"
  fi
  # 127.0.0.1:8082 ist der Ausgang von Caddy; ohne EXTERN_API=an antwortet er mit 404 - auch das ist "da".
  code="$(curl -s -o /dev/null -m 5 -w '%{http_code}' "$TUNNEL_LOCAL_URL/api/extern/" 2>/dev/null || true)"
  if [ -n "$code" ] && [ "$code" != 000 ]; then
    log "127.0.0.1:8082 antwortet (HTTP $code)"
  else
    warn "127.0.0.1:8082 antwortet nicht - läuft Caddy mit dem Block extern (install.sh, systemctl reload caddy)?"
    return 1
  fi
}

[ $# -ge 1 ] || {
  usage >&2
  exit 2
}
cmd="$1"
shift
case "$cmd" in
schluessel | ziel)
  # Ohne root nur mit anderem TUNNEL_ETC (Tests); /etc/bakery-tunnel schreibt nur root.
  is_root || [ "$TUNNEL_ETC" != "/etc/bakery-tunnel" ] || die 2 "bitte als root ausführen (sudo)"
  ;;
esac
case "$cmd" in
schluessel) cmd_schluessel "$@" ;;
ziel) cmd_ziel "$@" ;;
status) cmd_status "$@" ;;
-h | --help | help) usage ;;
*)
  usage >&2
  die 2 "unbekannter Befehl: $cmd"
  ;;
esac

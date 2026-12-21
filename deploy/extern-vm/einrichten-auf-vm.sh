#!/bin/bash
# Richtet die VM für die App ein (TASK-111, Design §2.2/§2.3/§2.6). Läuft AUF DER VM als root und
# wird von vm-einrichten.sh (Mac) per SSH gestartet; die Dateien daneben (Unit, journald-Drop-in,
# Installer, Caddyfile, node-installieren.sh) hat der Mac vorher in dasselbe Verzeichnis gelegt.
#
#   einrichten-auf-vm.sh einrichten            # stdin: öffentlicher Schlüssel der Box (PEM)
#   einrichten-auf-vm.sh box-pub-neu <tage>    # stdin: neuer öffentlicher Schlüssel der Box, gilt <tage> (1-14)
#   einrichten-auf-vm.sh box-pub-uebernehmen   # box-neu.pub wird box.pub
#   einrichten-auf-vm.sh vm-schluessel-neu     # neues Schlüsselpaar der VM (noch nicht aktiv), gibt den öffentlichen Teil aus
#   einrichten-auf-vm.sh vm-schluessel-aktivieren
#
# Idempotent: ein zweiter Lauf ändert nichts, was schon stimmt. Es werden keine Geheimnisse
# ausgegeben - nur der öffentliche Schlüssel der VM (auf der Box nach /etc/bakery/extern-vm.pub).
set -euo pipefail
umask 022

HIER="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ETC=/etc/bakery-extern
VAR=/var/lib/bakery-extern
OPT=/opt/bakery-extern
SVC=bakery-extern

say() { printf '%s\n' "$*" >&2; }
die() { printf 'FEHLER: %s\n' "$*" >&2; exit 1; }
[ "$(id -u)" -eq 0 ] || die "nur als root"

# Ein öffentlicher Ed25519-Schlüssel (PEM, SPKI) - nichts anderes, schon gar kein privater.
pruefe_pub_pem() { # DATEI
  grep -q 'PRIVATE' "$1" && die "das ist ein PRIVATER Schlüssel - nur den öffentlichen Teil übergeben"
  openssl pkey -pubin -in "$1" -noout -text 2>/dev/null | grep -q 'ED25519' || die "kein öffentlicher Ed25519-Schlüssel (PEM, '-----BEGIN PUBLIC KEY-----')"
}

vm_pub_ausgeben() { # DATEI mit privatem Schlüssel
  openssl pkey -in "$1" -pubout
}

dienst_user() {
  if ! id -u "$SVC" >/dev/null 2>&1; then
    useradd --system --user-group --home-dir /nonexistent --no-create-home --shell /usr/sbin/nologin "$SVC"
    say "Benutzer $SVC angelegt"
  fi
}

datei_installieren() { # QUELLE ZIEL MODUS -> 0 wenn geändert
  if [ -f "$2" ] && cmp -s "$1" "$2"; then
    chmod "$3" "$2"
    return 1
  fi
  install -m "$3" -o root -g root "$1" "$2"
  return 0
}

neu_start_pruefen() {
  if systemctl is-enabled --quiet "$SVC" 2>/dev/null && [ -L "$OPT/current" ]; then
    systemctl restart "$SVC"
    say "Dienst neu gestartet"
  fi
}

modus="${1:-}"
case "$modus" in
  einrichten)
    tmpbox="$(mktemp)"
    trap 'rm -f "$tmpbox"' EXIT
    cat >"$tmpbox"
    pruefe_pub_pem "$tmpbox"

    # shellcheck disable=SC1091
    say "== System: $(. /etc/os-release && echo "${PRETTY_NAME:-?}") ($(uname -m))"
    case "$(uname -m)" in x86_64 | aarch64) ;; *) die "unbekannte Architektur $(uname -m)" ;; esac
    DEBIAN_FRONTEND=noninteractive apt-get update >&2
    DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends ca-certificates curl gnupg openssl sqlite3 >&2

    say "== Node 22 (NodeSource, fester Schlüssel)"
    if command -v node >/dev/null 2>&1 && [ "$(node --version | sed -E 's/^v([0-9]+)\..*/\1/')" = 22 ] && [ -f /etc/apt/keyrings/nodesource.asc ]; then
      say "Node $(node --version) ist schon da"
    else
      bash "$HIER/node-installieren.sh" >&2
    fi
    cat >/etc/apt/apt.conf.d/53bakery-extern-unattended <<'APT'
// Node kommt von NodeSource (deploy/extern-vm/node-installieren.sh); Sicherheitsupdates von selbst.
Unattended-Upgrade::Origins-Pattern:: "site=deb.nodesource.com";
APT

    say "== Benutzer, Ordner, Einstellungen"
    dienst_user
    install -d -m 0755 -o root -g root "$OPT" "$OPT/releases" "$ETC"
    install -d -m 0700 -o "$SVC" -g "$SVC" "$VAR" "$VAR/medien"
    if [ ! -f "$ETC/env" ]; then
      cat >"$ETC/env" <<'ENV'
# Nicht geheime Einstellungen der App der VM (Design §2.3). Geheimnisse: jwt-secret, vm-sync.key
# (per LoadCredential), nie hier.
NODE_ENV=production
PORT=5010
DB_PATH=/var/lib/bakery-extern/extern.db
MEDIEN_DIR=/var/lib/bakery-extern/medien
EXTERN_BASIS_URL=https://api.xn--bckerei-heusser-0kb.de
MEDIEN_MAX_MB=2048
BOX_STILL_MIN=15
SNAPSHOT_MAX_ALTER_TAGE=7
PARTNER=aus
ENV
      chmod 0644 "$ETC/env"
      say "$ETC/env angelegt"
    else
      say "$ETC/env besteht schon - unverändert"
    fi

    say "== Schlüssel (nur auf der VM erzeugt, nie ausgegeben außer dem öffentlichen Teil)"
    if [ ! -s "$ETC/jwt-secret" ]; then
      # 64 Byte Zufall als base64url-Text (86 Zeichen): die App verlangt Text >= 32 Zeichen.
      ( umask 077; head -c 64 /dev/urandom | base64 | tr -d '\n=' | tr '+/' '-_' >"$ETC/jwt-secret" )
      say "JWT-Geheimnis erzeugt"
    fi
    chmod 0600 "$ETC/jwt-secret"
    if [ ! -s "$ETC/vm-sync.key" ]; then
      ( umask 077; openssl genpkey -algorithm ed25519 -out "$ETC/vm-sync.key" )
      say "Schlüsselpaar der VM erzeugt"
    fi
    chmod 0600 "$ETC/vm-sync.key"
    chown root:root "$ETC/jwt-secret" "$ETC/vm-sync.key"
    if [ -s "$ETC/box.pub" ] && ! cmp -s "$tmpbox" "$ETC/box.pub"; then
      die "$ETC/box.pub besteht schon und ist ein anderer Schlüssel. Wechsel der Box: vm-einrichten.sh <vm> --box-pub-neu <datei>"
    fi
    install -m 0644 -o root -g root "$tmpbox" "$ETC/box.pub"

    say "== Dienst, journald, Installer"
    datei_installieren "$HIER/bakery-extern.service" /etc/systemd/system/bakery-extern.service 0644 && say "Unit installiert" || true
    install -d -m 0755 /etc/systemd/journald.conf.d
    if datei_installieren "$HIER/journald-bakery-extern.conf" /etc/systemd/journald.conf.d/bakery-extern.conf 0644; then
      systemctl restart systemd-journald
      say "journald-Drop-in installiert"
    fi
    install -m 0755 -o root -g root "$HIER/bakery-extern-installieren" /usr/local/sbin/bakery-extern-installieren
    # Der Selbsttest ist dieselbe Datei wie in cloud-init.yaml (ein Test vergleicht beide); so bekommt
    # auch eine VM, deren cloud-init älter ist, die neuen Prüfungen (Admin-Socket, Port 2019).
    install -m 0755 -o root -g root "$HIER/relay-selbsttest" /usr/local/sbin/relay-selbsttest
    systemctl daemon-reload
    systemctl enable bakery-extern >&2

    say "== Caddy (Admin-Socket, Positivliste, Weiterleitung zur App)"
    install -d -m 0755 /etc/systemd/system/caddy.service.d
    cat >/etc/systemd/system/caddy.service.d/runtime.conf <<'RT'
[Service]
# Ordner für den Admin-Socket (Caddyfile: admin unix//run/caddy/admin.sock|0600).
RuntimeDirectory=caddy
RuntimeDirectoryMode=0700
RT
    host="$(systemctl show caddy -p Environment --value | tr ' ' '\n' | sed -n 's/^RELAY_HOST=//p' | head -1)"
    [ -n "$host" ] || die "RELAY_HOST ist im Caddy-Drop-in nicht gesetzt (cloud-init.yaml)"
    RELAY_HOST="$host" caddy validate --config "$HIER/Caddyfile" --adapter caddyfile >&2 || die "Caddyfile ungültig - nichts geändert"
    datei_installieren "$HIER/Caddyfile" /etc/caddy/Caddyfile 0644 && cf_neu=1 || cf_neu=0
    systemctl daemon-reload
    if [ "$cf_neu" = 1 ] || [ ! -S /run/caddy/admin.sock ]; then
      # `restart`, nicht `reload`: die laufende Caddy-Instanz hört noch auf 127.0.0.1:2019.
      systemctl restart caddy
      say "Caddy neu gestartet"
    fi

    if [ -x /usr/local/sbin/relay-selbsttest ]; then
      say "== Selbsttest"
      /usr/local/sbin/relay-selbsttest >&2 || say "ACHTUNG: relay-selbsttest meldet Abweichungen (siehe oben)"
    fi
    say "== Fertig. Öffentlicher Schlüssel der VM (auf der Box nach /etc/bakery/extern-vm.pub, bzw. extern-vm-neu.pub beim Neuaufbau):"
    vm_pub_ausgeben "$ETC/vm-sync.key"
    ;;

  box-pub-neu)
    tage="${2:-}"
    [[ "$tage" =~ ^[0-9]+$ ]] && [ "$tage" -ge 1 ] && [ "$tage" -le 14 ] || die "Tage: 1 bis 14"
    [ -s "$ETC/box.pub" ] || die "erst einrichten"
    tmpbox="$(mktemp)"
    trap 'rm -f "$tmpbox"' EXIT
    cat >"$tmpbox"
    pruefe_pub_pem "$tmpbox"
    bis="$(date -u -d "+$tage days" +%F)"
    install -m 0644 -o root -g root "$tmpbox" "$ETC/box-neu.pub"
    printf '%s\n' "$bis" >"$ETC/box-neu.bis"
    chmod 0644 "$ETC/box-neu.bis"
    say "box-neu.pub gilt bis $bis (UTC). Danach ignoriert die VM ihn."
    neu_start_pruefen
    ;;

  box-pub-uebernehmen)
    [ -s "$ETC/box-neu.pub" ] || die "es gibt keinen $ETC/box-neu.pub"
    pruefe_pub_pem "$ETC/box-neu.pub"
    mv "$ETC/box-neu.pub" "$ETC/box.pub"
    rm -f "$ETC/box-neu.bis"
    chmod 0644 "$ETC/box.pub"
    say "box-neu.pub ist jetzt box.pub (der alte Schlüssel der Box ist weg)"
    neu_start_pruefen
    ;;

  vm-schluessel-neu)
    ( umask 077; openssl genpkey -algorithm ed25519 -out "$ETC/vm-sync-neu.key" )
    chown root:root "$ETC/vm-sync-neu.key"
    say "Neues Schlüsselpaar der VM erzeugt, noch NICHT aktiv. Öffentlicher Teil (auf der Box nach /etc/bakery/extern-vm-neu.pub):"
    vm_pub_ausgeben "$ETC/vm-sync-neu.key"
    ;;

  vm-schluessel-aktivieren)
    [ -s "$ETC/vm-sync-neu.key" ] || die "erst vm-schluessel-neu"
    mv "$ETC/vm-sync-neu.key" "$ETC/vm-sync.key"
    chmod 0600 "$ETC/vm-sync.key"
    say "Neuer Schlüssel der VM ist aktiv (der alte ist gelöscht)."
    neu_start_pruefen
    vm_pub_ausgeben "$ETC/vm-sync.key"
    ;;

  *)
    die "Aufruf: $0 einrichten | box-pub-neu <tage> | box-pub-uebernehmen | vm-schluessel-neu | vm-schluessel-aktivieren"
    ;;
esac

#!/usr/bin/env bash
# Prüft die neue Hetzner-VM von außen und per SSH (docs/runbook.md §7.1). Läuft auf dem Mac des
# Inhabers, fasst die Box nicht an. Startet auf der VM nur Caddy neu (holt das Zertifikat).
#
# Vorher:
#   1. Hetzner-Konto mit 2FA, SSH-Schlüssel hochgeladen, VM CX23 (oder CAX11), Ubuntu 26.04 LTS, IPv4+IPv6,
#      deploy/relay/cloud-init.yaml als Cloud config eingefügt
#   2. Hetzner-Webkonsole: ED25519-Zeile unter "SSH HOST KEY FINGERPRINTS" abschreiben
#      (oder dort: ssh-keygen -lf /etc/ssh/ssh_host_ed25519_key.pub)
#   3. STRATO: A + AAAA für api.xn--bckerei-heusser-0kb.de auf die VM
#
# Danach (TASK-111): legt die geprüfte known_hosts-Datei an (VM_KNOWN_HOSTS, Vorgabe
# ~/.config/bakery-vm/known_hosts). deploy/extern-vm/vm-einrichten.sh und vm-deploy.sh melden sich
# nur mit dieser Datei an (StrictHostKeyChecking=yes). Läuft auch nach dem Deploy der App weiter:
# /api/extern/* antwortet dann 200 oder 503 'nicht_bereit' statt des Platzhalters.
#
# Aufruf: VM_KEY=~/.ssh/<schlüssel-für-hetzner> bash deploy/relay/vm-check.sh <vm-ipv4> SHA256:<fingerabdruck-aus-der-konsole>
set -euo pipefail
VM="${1:-}"; FP_CONSOLE="${2:-}"
HOST=api.xn--bckerei-heusser-0kb.de
ORIGIN=https://xn--bckerei-heusser-0kb.de
VM_KEY="${VM_KEY:-}"
fail() { echo "✗ $*"; exit 1; }

[[ "$VM" =~ ^[0-9]+\.[0-9]+\.[0-9]+\.[0-9]+$ ]] || fail "Aufruf: VM_KEY=~/.ssh/<schlüssel> bash $0 <vm-ipv4> SHA256:<fingerabdruck>"
[[ "$FP_CONSOLE" =~ ^SHA256:[A-Za-z0-9+/]{43}$ ]] || fail "Fingerabdruck aus der Hetzner-Webkonsole fehlt (Form SHA256:…)"
[ -n "$VM_KEY" ] && [ -f "$VM_KEY" ] || fail "VM_KEY zeigt nicht auf deinen privaten SSH-Schlüssel für Hetzner"

echo "== Host-Schlüssel der VM"
KH=$(mktemp); trap 'rm -f "$KH"' EXIT
ssh-keyscan -T 10 -t ed25519 "$VM" 2>/dev/null | grep -E "^${VM//./\\.} ssh-ed25519 " > "$KH" || true
[ -s "$KH" ] || fail "VM antwortet nicht auf Port 22 (läuft sie? cloud-init fertig?)"
FP=$(ssh-keygen -lf "$KH" | awk '{print $2}')
[ "$FP" = "$FP_CONSOLE" ] || fail "Schlüssel $FP passt NICHT zur Konsole ($FP_CONSOLE) - nicht einloggen, prüfen"
echo "✓ $FP = Konsole"
# Geprüften Hostschlüssel für vm-einrichten.sh/vm-deploy.sh festhalten (nur nach dem Vergleich oben).
KNOWN="${VM_KNOWN_HOSTS:-$HOME/.config/bakery-vm/known_hosts}"
mkdir -p "$(dirname "$KNOWN")" && chmod 700 "$(dirname "$KNOWN")"
{ grep -v "^${VM//./\\.} " "$KNOWN" 2>/dev/null || true; cat "$KH"; } > "$KNOWN.neu" && chmod 600 "$KNOWN.neu" && mv "$KNOWN.neu" "$KNOWN"
echo "  geprüfter Hostschlüssel gespeichert: $KNOWN"
VMSSH=(ssh -i "$VM_KEY" -o IdentitiesOnly=yes -o BatchMode=yes -o ConnectTimeout=10
       -o UserKnownHostsFile="$KH" -o StrictHostKeyChecking=yes "root@$VM")

echo "== DNS (öffentlich, 1.1.1.1)"
# grep ohne Treffer = Exit 1; mit pipefail bräche das Skript sonst stumm ab
A=$(dig +short @1.1.1.1 "$HOST" A | { grep -E '^[0-9.]+$' || true; } | sort | tr '\n' ' ')
AAAA=$(dig +short @1.1.1.1 "$HOST" AAAA | { grep ':' || true; } | sort | tr '\n' ' ')
echo "    A    ${A:-—}"; echo "    AAAA ${AAAA:-—}"
[ "$A" = "$VM " ] || fail "A-Eintrag zeigt nicht (nur) auf $VM - STRATO prüfen (bis zu 1 h)"
[ -n "$AAAA" ] || echo "    ! kein AAAA: geht, aber reine IPv6-Handys erreichen die VM dann nicht"
echo "✓ DNS"

echo "== VM: cloud-init, Selbsttest, Caddy neu starten (Zertifikat)"
"${VMSSH[@]}" 'bash -s' <<'VMCHECK' || fail "VM-Prüfung fehlgeschlagen"
set -euo pipefail
fail() { echo "✗ $*"; exit 1; }
s=$(cloud-init status --wait 2>/dev/null | awk '/status:/{print $2}')
[ "$s" = done ] || fail "cloud-init: $s (Log: /var/log/cloud-init-output.log, /var/log/relay-setup.log)"
echo "✓ cloud-init fertig"
if ls /root/RELAY-FEHLER-* 2>/dev/null; then fail "Einrichtung meldet Fehler (siehe /var/log/relay-setup.log)"; fi
if ! /usr/local/sbin/relay-selbsttest | sed 's/^/    /'; then fail "Selbsttest fehlgeschlagen"; fi
systemctl restart caddy
echo "✓ Caddy neu gestartet (holt jetzt das Zertifikat)"
echo "    offene Ports:"; ss -ltnH | awk '{print $4}' | grep -vE '^(127\.0\.0\.1|\[::1\]):' | sed 's/^/      /' || true
VMCHECK

echo "== Von außen"
c=000
for _ in $(seq 1 36); do
  c=$(curl -s -m 15 -o /dev/null -w '%{http_code}' "https://$HOST/api/extern/oeffentlich/sortiment" || true)
  { [ "$c" = 503 ] || [ "$c" = 200 ]; } && break; sleep 5
done
{ [ "$c" = 503 ] || [ "$c" = 200 ]; } || fail "https://$HOST antwortet nicht mit 503/200 (sondern $c) - Zertifikat? journalctl -u caddy auf der VM"
echo "✓ Zertifikat da, /api/extern antwortet $c (503 = noch keine App oder Box nicht bereit)"
ACAO=$(curl -s -m 15 -D - -o /dev/null -H "Origin: $ORIGIN" "https://$HOST/api/extern/oeffentlich/sortiment" | tr -d '\r' | awk -F': ' 'tolower($1)=="access-control-allow-origin"{print $2}')
if [ "$ACAO" = "$ORIGIN" ]; then echo "✓ CORS für die App"; else fail "CORS-Header fehlt ($ACAO)"; fi
chk() { local want="$1"; shift; local got; got=$(curl -s -m 10 -o /dev/null -w '%{http_code}' "$@" || true); echo "    $* -> $got (soll $want)"; [ "$got" = "$want" ]; }
ok=1
chk 404 "https://$HOST/" || ok=0
chk 404 "https://$HOST/api/auth/me" || ok=0
chk 404 --path-as-is "https://$HOST/health/../api/extern/x" || ok=0
r=$(curl -s -m 10 -o /dev/null -w '%{http_code} %{redirect_url}' "http://$HOST/api/extern/oeffentlich/sortiment" || true)
echo "    http://$HOST/… -> $r (soll 301/308 auf https)"; [[ "$r" =~ ^30[18]\ https://$HOST/ ]] || ok=0
chk 404 "http://$VM/" || ok=0
chk 000 -m 5 "http://$VM:2019/config/" || ok=0
[ "$ok" = 1 ] || fail "mindestens eine Antwort weicht ab (siehe oben)"
cat <<'TXT'

Fertig: Die VM steht und hat ein Zertifikat. Mit dem Pi ist sie NICHT verbunden.
Noch zu tun (du): AVV in der Hetzner Console abschließen; optional Port 22 in der Hetzner-Firewall einschränken.
TXT

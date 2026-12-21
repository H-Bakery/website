#!/usr/bin/env bash
# Richtet die VM für die App ein (TASK-111, Design §2.2, §2.6; Runbook §7.1). Läuft auf dem MAC
# des Inhabers und spricht nur per SSH mit der VM - nie mit der Box.
#
#   VM_KEY=~/.ssh/<schlüssel> bash deploy/extern-vm/vm-einrichten.sh <vm-ipv4> <box-pub-datei>
#       Ersteinrichtung bzw. Wiederholung (idempotent): Node 22 (NodeSource, fester Schlüssel),
#       Benutzer, Ordner, Unit, journald, JWT-Geheimnis + Schlüsselpaar der VM (entstehen auf der
#       VM), Caddyfile. <box-pub-datei> = öffentlicher Schlüssel der Box (PEM), den die Box mit
#       `install.sh --extern-sync-neu`/`install.sh` erzeugt und ausgegeben hat. Ausgabe auf stdout: NUR der
#       öffentliche Schlüssel der VM; er kommt auf der Box nach /etc/bakery/extern-vm.pub.
#   … <vm> --box-pub-neu <datei> [--tage N]   Schlüsselwechsel der Box: neuer Schlüssel gilt N Tage
#                                              (1-14, Vorgabe 14) neben dem alten
#   … <vm> --box-pub-uebernehmen               danach: der neue Schlüssel wird der einzige
#   … <vm> --vm-schluessel-neu                 neues Schlüsselpaar der VM erzeugen (noch nicht aktiv),
#                                              gibt den öffentlichen Teil aus (Box: extern-vm-neu.pub)
#   … <vm> --vm-schluessel-aktivieren          wenn die Box ihn kennt: umstellen, Dienst neu starten
#
# Voraussetzung: deploy/relay/vm-check.sh lief für diese VM (legt die geprüfte known_hosts an).
set -euo pipefail
HIER="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=./vm-lib.sh
. "$HIER/vm-lib.sh"

usage() { sed -n '2,/^set -euo/p' "$0" | sed '$d' | sed 's/^# \{0,1\}//' >&2; exit 2; }
[ "$#" -ge 2 ] || usage
VM="$1"
shift
vm_pruefe_aufruf "$VM"

pub_datei() { # DATEI
  [ -f "$1" ] || vm_fail "Datei $1 nicht gefunden"
  grep -q 'PRIVATE' "$1" && vm_fail "$1 enthält einen PRIVATEN Schlüssel - nur den öffentlichen Teil übergeben"
  grep -q 'BEGIN PUBLIC KEY' "$1" || vm_fail "$1 ist kein öffentlicher Schlüssel im PEM-Format"
  return 0
}

remote() { vm_ssh "$VM" "bash /root/extern-vm-einrichten/einrichten-auf-vm.sh $*"; }

bereitstellen() {
  local repo
  repo="$(cd "$HIER/../.." && pwd)"
  vm_ssh "$VM" 'rm -rf /root/extern-vm-einrichten && install -d -m 0700 /root/extern-vm-einrichten'
  # Alles Nötige in einem Strom (kein scp-Zwischenschritt): Skripte, Unit, Drop-in, Caddyfile.
  COPYFILE_DISABLE=1 tar -cf - -C "$HIER" einrichten-auf-vm.sh node-installieren.sh bakery-extern-installieren relay-selbsttest bakery-extern.service journald-bakery-extern.conf \
    -C "$repo/deploy/relay" Caddyfile |
    vm_ssh "$VM" 'tar -xf - -C /root/extern-vm-einrichten --no-same-owner'
}

case "$1" in
  --box-pub-neu)
    [ "$#" -ge 2 ] || usage
    pub_datei "$2"
    tage=14
    if [ "${3:-}" = "--tage" ]; then tage="${4:-}"; fi
    [[ "$tage" =~ ^[0-9]+$ ]] && [ "$tage" -ge 1 ] && [ "$tage" -le 14 ] || vm_fail "--tage: 1 bis 14"
    bereitstellen
    vm_ssh "$VM" "bash /root/extern-vm-einrichten/einrichten-auf-vm.sh box-pub-neu $tage" <"$2"
    ;;
  --box-pub-uebernehmen)
    bereitstellen
    remote box-pub-uebernehmen
    ;;
  --vm-schluessel-neu)
    bereitstellen
    remote vm-schluessel-neu
    ;;
  --vm-schluessel-aktivieren)
    bereitstellen
    remote vm-schluessel-aktivieren
    ;;
  -*) usage ;;
  *)
    pub_datei "$1"
    bereitstellen
    vm_ssh "$VM" 'bash /root/extern-vm-einrichten/einrichten-auf-vm.sh einrichten' <"$1"
    ;;
esac

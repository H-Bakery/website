#!/usr/bin/env bash
# Spielt ein Paket der VM-App ein (TASK-111, Design §2.2; Runbook §7.1). Läuft auf dem MAC des
# Inhabers und spricht nur per SSH mit der VM - nie mit der Box. Die VM zieht nichts aus dem Netz.
#
#   VM_KEY=~/.ssh/<schlüssel> bash deploy/extern-vm/vm-deploy.sh <vm-ipv4> --run <CI-Lauf-ID>
#       holt das Paket des CI-Jobs `extern-vm-paket` (Artefakt bakery-extern-paket) per
#       `gh run download`, vergleicht die Prüfsumme (SHA256SUMS), kopiert es per SCP und startet
#       auf der VM `bakery-extern-installieren`: Prüfsumme nochmals, entpacken, Dienst stoppen,
#       VACUUM INTO als Dienstbenutzer, Migration nur als Dienstbenutzer, starten, /gesund;
#       grün -> Kopie löschen, rot -> Kopie und voriges Release zurück.
#   … <vm> --paket <datei> [--sums <SHA256SUMS>]   ein bereits geladenes Paket (SHA256SUMS liegt
#                                                  sonst neben der Datei)
#   … <vm> --rollback                              zurück auf das vorige Release (nur Code)
#
# Optionen: --repo <owner/name> (Vorgabe H-Bakery/website), --auch-nicht-main (CI-Lauf von einem
# anderen Zweig als main zulassen).
# Voraussetzung: deploy/relay/vm-check.sh lief für diese VM (legt die geprüfte known_hosts an) und
# vm-einrichten.sh lief einmal.
set -euo pipefail
HIER="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=./vm-lib.sh
. "$HIER/vm-lib.sh"

VM_INSTALLER="${VM_INSTALLER:-/usr/local/sbin/bakery-extern-installieren}"
VM_UPLOAD_DIR="${VM_UPLOAD_DIR:-/root/extern-upload}"
GH="${GH:-gh}"
ARTEFAKT=bakery-extern-paket

usage() { sed -n '2,/^set -euo/p' "$0" | sed '$d' | sed 's/^# \{0,1\}//' >&2; exit 2; }
[ "$#" -ge 2 ] || usage
VM="$1"
shift
vm_pruefe_aufruf "$VM"

MODUS="" RUN="" PAKET="" SUMS="" REPO="H-Bakery/website" NICHT_MAIN=0
while [ "$#" -gt 0 ]; do
  case "$1" in
    --run) MODUS=run; RUN="${2:-}"; shift 2 || usage ;;
    --paket) MODUS=paket; PAKET="${2:-}"; shift 2 || usage ;;
    --sums) SUMS="${2:-}"; shift 2 || usage ;;
    --rollback) MODUS=rollback; shift ;;
    --repo) REPO="${2:-}"; shift 2 || usage ;;
    --auch-nicht-main) NICHT_MAIN=1; shift ;;
    *) usage ;;
  esac
done
[ -n "$MODUS" ] || usage

if [ "$MODUS" = rollback ]; then
  echo "== Rollback auf das vorige Release (nur Code)"
  vm_ssh "$VM" "$VM_INSTALLER --rollback"
  exit $?
fi

TMP="$(mktemp -d "${TMPDIR:-/tmp}/bakery-extern-deploy.XXXXXX")"
trap 'rm -rf "$TMP"' EXIT

if [ "$MODUS" = run ]; then
  [[ "$RUN" =~ ^[0-9]+$ ]] || vm_fail "CI-Lauf-ID fehlt oder ist keine Zahl"
  [[ "$REPO" =~ ^[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+$ ]] || vm_fail "--repo muss <owner>/<name> sein"
  echo "== CI-Lauf $RUN prüfen"
  info="$("$GH" run view "$RUN" -R "$REPO" --json conclusion,headBranch --jq '.conclusion + " " + .headBranch')" || vm_fail "CI-Lauf $RUN nicht lesbar (gh angemeldet?)"
  [ "${info%% *}" = success ] || vm_fail "CI-Lauf $RUN ist nicht grün ($info)"
  if [ "$NICHT_MAIN" != 1 ] && [ "${info#* }" != main ]; then vm_fail "CI-Lauf $RUN ist nicht von main (${info#* }); mit --auch-nicht-main erzwingen"; fi
  echo "== Paket holen"
  "$GH" run download "$RUN" -R "$REPO" -n "$ARTEFAKT" -D "$TMP/dl" >/dev/null || vm_fail "Artefakt $ARTEFAKT aus Lauf $RUN nicht ladbar"
  PAKET="$(find "$TMP/dl" -maxdepth 1 -type f -name 'bakery-extern-*-linux-x64.tar.gz' | head -1)"
  [ -n "$PAKET" ] || vm_fail "im Artefakt liegt kein bakery-extern-*-linux-x64.tar.gz"
  SUMS="$TMP/dl/SHA256SUMS"
fi

[ -f "$PAKET" ] || vm_fail "Paket $PAKET nicht gefunden"
NAME="$(basename "$PAKET")"
[[ "$NAME" =~ ^bakery-extern-[0-9a-f]{7,40}-linux-x64\.tar\.gz$ ]] || vm_fail "Dateiname muss bakery-extern-<git-sha>-linux-x64.tar.gz sein"
[ -n "$SUMS" ] || SUMS="$(dirname "$PAKET")/SHA256SUMS"
[ -f "$SUMS" ] || vm_fail "SHA256SUMS fehlt ($SUMS)"

echo "== Prüfsumme (Mac)"
SOLL="$(awk -v n="$NAME" '{ f = $2; sub(/^\*/, "", f); if (f == n) print $1 }' "$SUMS" | head -1)"
[[ "$SOLL" =~ ^[0-9a-f]{64}$ ]] || vm_fail "$NAME steht nicht in $SUMS"
IST="$(vm_sha256 "$PAKET")"
[ "$IST" = "$SOLL" ] || vm_fail "Prüfsumme stimmt NICHT (SHA256SUMS: $SOLL, Datei: $IST) - nichts wurde zur VM geschickt"
echo "✓ $NAME  $IST"

echo "== Zur VM"
vm_ssh "$VM" "install -d -m 0700 '$VM_UPLOAD_DIR' && rm -f '$VM_UPLOAD_DIR'/bakery-extern-*.tar.gz"
vm_scp "$VM" "$PAKET" "$VM_UPLOAD_DIR/$NAME"

echo "== Einspielen auf der VM"
rc=0
vm_ssh "$VM" "$VM_INSTALLER '$VM_UPLOAD_DIR/$NAME' '$IST'" || rc=$?
vm_ssh "$VM" "rm -f '$VM_UPLOAD_DIR/$NAME'" || true
if [ "$rc" -ne 0 ]; then
  echo "✗ Deploy fehlgeschlagen (Exit $rc). Die VM ist auf dem vorigen Stand (siehe Meldungen oben)." >&2
  exit "$rc"
fi
echo "✓ Deploy fertig"

#!/usr/bin/env bash
# Baut das Paket der VM-App (CI-Job `extern-vm-paket`, Design §2.2). Nichts wird aus dem Netz geladen:
# vm.js kommt aus dem Bündel (nx run bakery-api:bundle), sqlite3 samt vorgebauter Binärdatei aus dem
# `npm ci` des CI-Laufs.
#
#   bash deploy/extern-vm/paket-bauen.sh <vm.js> <migrations-vm-ordner> <git-sha> <ausgabe-ordner> [node_modules]
#
# Ergebnis im Ausgabe-Ordner: bakery-extern-<sha>-linux-x64.tar.gz und SHA256SUMS.
# Inhalt: vm.js (+ vm.js.map, falls vorhanden), migrations-vm/, node_modules/sqlite3 + Abhängigkeiten,
# VERSION. Der Name sagt linux-x64: die Binärdatei ist für x86_64 gebaut (CX23). Der Lauf prüft das.
set -euo pipefail
HIER="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
[ "$#" -ge 4 ] || { sed -n '2,/^set -euo/p' "$0" | sed '$d' | sed 's/^# \{0,1\}//' >&2; exit 2; }
VMJS="$1" MIGR="$2" SHA="$3" OUT="$4" NM="${5:-node_modules}"
[ -f "$VMJS" ] || { echo "FEHLER: $VMJS fehlt (nx run bakery-api:bundle)" >&2; exit 1; }
[ -d "$MIGR" ] || { echo "FEHLER: $MIGR fehlt" >&2; exit 1; }
[[ "$SHA" =~ ^[0-9a-f]{7,40}$ ]] || { echo "FEHLER: git-sha ungültig" >&2; exit 1; }
if [ "${PAKET_ARCH_PRUEFEN:-1}" = 1 ]; then
  [ "$(uname -s)" = Linux ] && [ "$(uname -m)" = x86_64 ] || { echo "FEHLER: das Paket ist für linux-x64 und muss dort gebaut werden (sonst stimmt die sqlite3-Binärdatei nicht)" >&2; exit 1; }
fi

NAME="bakery-extern-$SHA-linux-x64.tar.gz"
WORK="$(mktemp -d "${TMPDIR:-/tmp}/bakery-extern-paket.XXXXXX")"
trap 'rm -rf "$WORK"' EXIT
mkdir -p "$WORK/p" "$OUT"
cp "$VMJS" "$WORK/p/vm.js"
[ -f "$VMJS.map" ] && cp "$VMJS.map" "$WORK/p/vm.js.map"
cp -R "$MIGR" "$WORK/p/migrations-vm"
node "$HIER/paket-module.mjs" "$NM" "$WORK/p/node_modules"
printf '%s\n' "$SHA" >"$WORK/p/VERSION"
# Feste Reihenfolge und Zeiten, damit dasselbe Paket dieselbe Prüfsumme hat.
(cd "$WORK/p" && find . -mindepth 1 | LC_ALL=C sort | sed 's|^\./||' >"$WORK/liste")
if tar --version 2>/dev/null | grep -q 'GNU tar'; then
  tar --sort=name --mtime='2000-01-01 00:00:00' --owner=0 --group=0 --numeric-owner -czf "$OUT/$NAME" -C "$WORK/p" --no-recursion -T "$WORK/liste"
else
  COPYFILE_DISABLE=1 tar -czf "$OUT/$NAME" -C "$WORK/p" -T "$WORK/liste" --no-recursion
fi
(cd "$OUT" && if command -v sha256sum >/dev/null 2>&1; then sha256sum "$NAME" >SHA256SUMS; else shasum -a 256 "$NAME" >SHA256SUMS; fi)
echo "Paket: $OUT/$NAME"
cat "$OUT/SHA256SUMS"

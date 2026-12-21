#!/bin/bash
# Node 22 LTS aus NodeSource (nodistro) - mit festgeschriebenem Schlüssel (Design §2.1).
# Läuft AUF DER VM als root (von einrichten-auf-vm.sh). Bricht ab und installiert NICHTS,
# wenn der Fingerabdruck des Schlüssels nicht stimmt.
#
# Der Fingerabdruck wurde am 2026-12-21 vom Inhaber gegen den NodeSource-Schlüssel geprüft,
# der schon auf der Pi (robot0) im Schlüsselbund liegt. Weicht er je ab: hier ändern, nicht den
# Abbruch umgehen.
#
# Es wird NICHT die heruntergeladene Datei installiert, sondern nur der Schlüssel mit genau diesem
# Fingerabdruck: Die Datei wird in einen frischen, temporären Schlüsselbund importiert, dort muss
# es genau EINEN Hauptschlüssel geben (der mit dem festen Fingerabdruck); nur dieser wird
# exportiert und als signed-by-Datei installiert. Weitere Schlüssel in der Datei fallen weg.
set -euo pipefail
NODESOURCE_KEY_FPR="6F71F525282841EEDAF851B42F59B5F99B1BE0B4"
NODE_MAJOR=22

install -d -m 0755 /etc/apt/keyrings
tmp="$(mktemp)"
gnupghome="$(mktemp -d)"
trap 'gpgconf --homedir "$gnupghome" --kill all 2>/dev/null || true; rm -rf "$tmp" "$gnupghome"' EXIT
chmod 700 "$gnupghome"
curl -fsSL --proto '=https' --tlsv1.2 https://deb.nodesource.com/gpgkey/nodesource-repo.gpg.key -o "$tmp"
gpg --homedir "$gnupghome" --batch --quiet --import "$tmp"
colons="$(gpg --homedir "$gnupghome" --batch --list-keys --with-colons)"
n="$(printf '%s\n' "$colons" | awk -F: '$1 == "pub" { n++ } END { print n + 0 }')"
got="$(printf '%s\n' "$colons" | awk -F: '$1 == "pub" { p = 1; next } p && $1 == "fpr" { print $10; exit }')"
if [ "$n" != 1 ] || [ "$got" != "$NODESOURCE_KEY_FPR" ]; then
  echo "FEHLER: NodeSource-Schlüssel stimmt nicht (Hauptschlüssel: $n, erwartet 1; Fingerabdruck erwartet $NODESOURCE_KEY_FPR, erhalten ${got:-nichts}) - Node wird NICHT installiert" >&2
  exit 1
fi
gpg --homedir "$gnupghome" --batch --export "$NODESOURCE_KEY_FPR" >"$tmp.gpg"
trap 'gpgconf --homedir "$gnupghome" --kill all 2>/dev/null || true; rm -rf "$tmp" "$tmp.gpg" "$gnupghome"' EXIT
install -m 0644 "$tmp.gpg" /etc/apt/keyrings/nodesource.gpg
echo "deb [signed-by=/etc/apt/keyrings/nodesource.gpg] https://deb.nodesource.com/node_${NODE_MAJOR}.x nodistro main" \
  >/etc/apt/sources.list.d/nodesource.list
# Die Pakete von NodeSource sollen vor denen der Distribution gewinnen (gleiche Hauptversion wie die Box).
cat >/etc/apt/preferences.d/nodesource <<'PIN'
Package: nodejs
Pin: origin deb.nodesource.com
Pin-Priority: 600
PIN
apt-get update
DEBIAN_FRONTEND=noninteractive apt-get install -y nodejs
major="$(node --version | sed -E 's/^v([0-9]+)\..*/\1/')"
if [ "$major" != "$NODE_MAJOR" ]; then
  echo "FEHLER: installiert ist Node $major, erwartet $NODE_MAJOR (Quelle oder Pin prüfen)" >&2
  exit 1
fi
echo "Node $(node --version) aus NodeSource installiert"

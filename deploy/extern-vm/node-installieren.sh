#!/bin/bash
# Node 22 LTS aus NodeSource (nodistro) - mit festgeschriebenem Schlüssel (Design §2.1).
# Läuft AUF DER VM als root (von einrichten-auf-vm.sh). Bricht ab und installiert NICHTS,
# wenn der Fingerabdruck des Schlüssels nicht stimmt.
#
# NICHT GEGENGEPRÜFT: Der Fingerabdruck unten ist der Schlüssel, den
# https://deb.nodesource.com/gpgkey/nodesource-repo.gpg.key am 2026-12-21 auslieferte
# (Berechnung aus dem Schlüsselpaket, ohne Netz-Abgleich). Er wurde NICHT gegen den Schlüssel
# verglichen, der auf der Box des Inhabers aus dieser Quelle installiert ist (die Box ist hier
# nicht erreichbar). Vor dem ersten Lauf prüfen:
#   gpg --show-keys --with-colons /etc/apt/keyrings/nodesource.asc   (auf der Box, falls NodeSource dort eingerichtet ist)
# Weicht er ab: hier ändern, nicht den Abbruch umgehen.
set -euo pipefail
NODESOURCE_KEY_FPR="6F71F525282841EEDAF851B42F59B5F99B1BE0B4"
NODE_MAJOR=22

install -d -m 0755 /etc/apt/keyrings
tmp="$(mktemp)"
trap 'rm -f "$tmp"' EXIT
curl -fsSL --proto '=https' --tlsv1.2 https://deb.nodesource.com/gpgkey/nodesource-repo.gpg.key -o "$tmp"
got="$(gpg --batch --show-keys --with-colons "$tmp" | awk -F: '$1 == "fpr" { print $10; exit }')"
if [ "$got" != "$NODESOURCE_KEY_FPR" ]; then
  echo "FEHLER: Fingerabdruck des NodeSource-Schlüssels stimmt nicht (erwartet $NODESOURCE_KEY_FPR, erhalten ${got:-nichts}) - Node wird NICHT installiert" >&2
  exit 1
fi
install -m 0644 "$tmp" /etc/apt/keyrings/nodesource.asc
echo "deb [signed-by=/etc/apt/keyrings/nodesource.asc] https://deb.nodesource.com/node_${NODE_MAJOR}.x nodistro main" \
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

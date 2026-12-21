#!/usr/bin/env bash
# Gemeinsame Helfer für vm-einrichten.sh und vm-deploy.sh (laufen auf dem MAC des Inhabers).
# Wird nur eingebunden (source). Kein Weg von der Box oder zur Box: nur SSH vom Mac zur VM.
#
# Umgebung:
#   VM_KEY          privater SSH-Schlüssel für Hetzner (Pflicht)
#   VM_KNOWN_HOSTS  geprüfte known_hosts-Datei (Vorgabe ~/.config/bakery-vm/known_hosts); legt
#                   deploy/relay/vm-check.sh an, nachdem es den Hostschlüssel mit der
#                   Hetzner-Konsole verglichen hat. Es wird NIE ein unbekannter Schlüssel
#                   akzeptiert (StrictHostKeyChecking=yes).
#   VM_USER         Vorgabe root
#   VM_SSH, VM_SCP  Programme (nur für Tests: eine Attrappe statt echtem ssh/scp)

vm_fail() { echo "✗ $*" >&2; exit 1; }

vm_pruefe_aufruf() { # VM_HOST
  local vm="$1"
  [[ "$vm" =~ ^[0-9]+\.[0-9]+\.[0-9]+\.[0-9]+$ ]] || vm_fail "VM-Adresse (IPv4) fehlt oder ist ungültig: '$vm'"
  VM_KEY="${VM_KEY:-}"
  [ -n "$VM_KEY" ] && [ -f "$VM_KEY" ] || vm_fail "VM_KEY zeigt nicht auf deinen privaten SSH-Schlüssel für Hetzner"
  VM_KNOWN_HOSTS="${VM_KNOWN_HOSTS:-$HOME/.config/bakery-vm/known_hosts}"
  [ -s "$VM_KNOWN_HOSTS" ] || vm_fail "$VM_KNOWN_HOSTS fehlt. Erst deploy/relay/vm-check.sh laufen lassen (es prüft den Hostschlüssel gegen die Konsole und legt die Datei an)."
  grep -q "^${vm//./\\.} ssh-ed25519 " "$VM_KNOWN_HOSTS" || vm_fail "$VM_KNOWN_HOSTS enthält keinen Schlüssel für $vm (vm-check.sh für diese VM laufen lassen)"
  VM_USER="${VM_USER:-root}"
  VM_SSH="${VM_SSH:-ssh}"
  VM_SCP="${VM_SCP:-scp}"
  VM_SSH_OPTS=(-i "$VM_KEY" -o IdentitiesOnly=yes -o BatchMode=yes -o ConnectTimeout=10
    -o UserKnownHostsFile="$VM_KNOWN_HOSTS" -o StrictHostKeyChecking=yes -o ForwardAgent=no
    -o ForwardX11=no -o ClearAllForwardings=yes -o ServerAliveInterval=15 -o ServerAliveCountMax=4)
}

vm_ssh() { # VM BEFEHL... (stdin wird durchgereicht)
  local vm="$1"
  shift
  "$VM_SSH" "${VM_SSH_OPTS[@]}" "$VM_USER@$vm" "$@"
}

vm_scp() { # VM LOKAL ENTFERNT
  local vm="$1"
  "$VM_SCP" "${VM_SSH_OPTS[@]}" -q "$2" "$VM_USER@$vm:$3"
}

vm_sha256() {
  if command -v sha256sum >/dev/null 2>&1; then sha256sum "$1" | awk '{print $1}'; else shasum -a 256 "$1" | awk '{print $1}'; fi
}

#!/bin/sh
# Startet oder aktualisiert Fiona. Fragt beim ersten Mal nach dem Familien-Passwort.
set -e
cd "$(dirname "$0")"
if [ ! -f .env ]; then
  printf 'Familien-Passwort (mind. 6 Zeichen, nur Buchstaben/Zahlen): '
  read -r pw
  case "$pw" in *[!A-Za-z0-9]*) echo 'Bitte nur Buchstaben und Zahlen.'; exit 1;; esac
  [ "${#pw}" -ge 6 ] || { echo 'Zu kurz.'; exit 1; }
  (umask 077; echo "FIONA_PASSWORT=$pw" > .env)
fi
sudo docker compose up -d --build
sudo docker compose ps
echo
echo '--- Bitte Screenshot von dieser Liste an Claude schicken (Proxy) ---'
sudo docker ps --format '{{.Names}}  {{.Image}}'

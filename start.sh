#!/bin/sh
# Startet oder aktualisiert Fiona.
set -e
cd "$(dirname "$0")"
sudo docker compose up -d --build
sudo docker compose ps
echo
echo '--- Bitte Screenshot von dieser Liste an Claude schicken (Proxy) ---'
sudo docker ps --format '{{.Names}}  {{.Image}}'

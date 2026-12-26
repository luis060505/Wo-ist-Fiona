# Wo ist Fiona?

Handy-App für die Familie: Ist Fiona zuhause oder draußen auf Erkundung? Mit 3D-Katze, Statistik, Leveln und Gesundheits-Check.

**Ohne Anmeldung:** Wer die Adresse kennt, kann alles sehen und ändern.

## Starten (auf dem Server)

    sh start.sh

Die App hört im Docker-Netz `proxy` als `fiona:8780`. Der Reverse Proxy muss eine Adresse mit HTTPS dorthin leiten.

## Aktualisieren

    git pull && sh start.sh

Status und Ausflüge liegen im Volume `fiona-data` (`status.json`, `ausfluege.csv`, `tabletten.csv`, `gesundheit.json`).

## Benachrichtigungen

Web Push, je Gerät in der Gesundheitsseite ein- und ausschaltbar (iPhone: ab iOS 16.4, nur als App vom Home-Bildschirm, HTTPS nötig). Der Container braucht ausgehende Verbindungen zu den Push-Diensten. Fehler: `sudo docker compose logs`.

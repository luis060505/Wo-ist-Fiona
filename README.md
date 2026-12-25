# Wo ist Fiona?

Handy-App für die Familie: Ist Fiona zuhause oder draußen auf Erkundung? Mit 3D-Katze, Statistik und Leveln.

## Starten (auf dem Server)

    sh start.sh

Die App hört im Docker-Netz `proxy` als `fiona:8780`. Der Reverse Proxy muss eine Adresse mit HTTPS dorthin leiten.

## Aktualisieren

    git pull && sh start.sh

Neues Passwort: `.env` löschen und `start.sh` erneut ausführen. Status und Ausflüge liegen im Volume `fiona-data` (`status.json`, `ausfluege.csv`).

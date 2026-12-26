"""Kleiner Server für „Wo ist Fiona?“: gemeinsamer Status, Ausflüge, Tablette und Gesundheit. Ohne Anmeldung."""
import json, math, os, re, threading, time
from datetime import date, datetime, timedelta, timezone
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

import push

WEB = Path(__file__).parent / "web"
DATEN = Path(os.environ.get("FIONA_DATEN", "daten"))
TYPEN = {".html": "text/html; charset=utf-8", ".js": "text/javascript", ".webmanifest": "application/manifest+json", ".png": "image/png"}
sperre = threading.Lock()
MAX_LOG = 500_000  # Bytes; ohne Anmeldung darf niemand die Platte vollschreiben

CHECKS = ("fressen", "trinken", "klo", "laune")
ZEICHEN = ("Erbrechen", "Durchfall", "Humpelt", "Kratzt sich viel", "Niest / hustet", "Zecke", "Wunde",
           "Atmet schwer", "Presst auf dem Klo", "Giftiges gefressen?")
TERMINE = ("Impfung", "Wurmkur", "Zecken- und Flohschutz", "Tierarzt-Check")


def jetzt():
    return int(time.time() * 1000)


def lies_status():
    try:
        return json.loads((DATEN / "status.json").read_text())
    except (OSError, ValueError):
        return {"out": False, "since": jetzt()}


def antwort_status():
    try:
        log = (DATEN / "ausfluege.csv").read_text()
    except OSError:
        log = ""
    return {**lies_status(), "now": jetzt(), "log": log, "tabletten": lies_tabletten(), "gesundheit": lies_gesundheit(), "foto": foto_stand()}


def foto_stand():
    """Ändert sich mit jedem neuen Foto, 0 heißt: keins."""
    try:
        return (DATEN / "foto.jpg").stat().st_mtime_ns // 1_000_000
    except OSError:
        return 0


def lies_tabletten():
    try:
        return [int(z) for z in (DATEN / "tabletten.csv").read_text().split()]
    except (OSError, ValueError):
        return []


def tablette(gegeben, tagesbeginn):
    """Höchstens ein Eintrag pro Tag, auch wenn zwei gleichzeitig tippen. Den Tag bestimmt das Handy."""
    with sperre:
        alle = lies_tabletten()
        heute = [t for t in alle if t >= tagesbeginn]
        if gegeben and not heute:
            alle.append(jetzt())
            um = datetime.fromtimestamp(alle[-1] / 1000, push.ZEITZONE).strftime("%H:%M")
            meldung = ("Fiona hat die Pille genommen. 💊", f"Um {um} Uhr.")
        elif not gegeben and heute:
            alle = [t for t in alle if t < tagesbeginn]
            meldung = ("Pille zurückgenommen ⚠️", "Der Eintrag von heute wurde gelöscht.")
        else:
            return
        tmp = DATEN / "tabletten.tmp"
        tmp.write_text("".join(f"{t}\n" for t in alle))
        tmp.replace(DATEN / "tabletten.csv")
        push.melde(*meldung)


def setze_status(draussen):
    """Setzt den gewünschten Zustand. Zweimal dasselbe ändert nichts."""
    with sperre:
        alt = lies_status()
        if alt["out"] == draussen:
            return
        t = jetzt()
        if alt["out"]:  # Ausflug beendet: eine CSV-Zeile
            datei = DATEN / "ausfluege.csv"
            if not datei.exists() or datei.stat().st_size < MAX_LOG:
                with open(datei, "a") as f:
                    f.write(f"{alt['since']},{t}\n")
        tmp = DATEN / "status.tmp"
        tmp.write_text(json.dumps({"out": draussen, "since": t}))
        tmp.replace(DATEN / "status.json")


def lies_gesundheit():
    try:
        return json.loads((DATEN / "gesundheit.json").read_text())
    except (OSError, ValueError):
        return {"tage": {}, "gewicht": {}, "termine": {}}


def als_tag(wert):
    """'JJJJ-MM-TT' als Datum, sonst None."""
    if not isinstance(wert, str) or not re.fullmatch(r"\d{4}-\d\d-\d\d", wert):
        return None
    try:
        return date.fromisoformat(wert)
    except ValueError:
        return None


def setze_gesundheit(d):
    """Eine einzelne Änderung. Gibt False zurück, wenn die Anfrage ungültig ist."""
    aktion = d.get("aktion")
    heute = datetime.now(timezone.utc).date()
    with sperre:
        g = lies_gesundheit()
        if aktion == "termin":
            name, wert = d.get("name"), d.get("datum")
            if name not in TERMINE or not (wert == "" or als_tag(wert)):
                return False
            if wert:
                g["termine"][name] = wert
            else:
                g["termine"].pop(name, None)
        elif aktion == "gewicht_loeschen":
            if g["gewicht"].pop(d.get("tag"), None) is None:
                return False
        else:
            tag = als_tag(d.get("tag"))
            if not tag or abs((tag - heute).days) > 1:  # nur "heute" aus Sicht des Handys
                return False
            eintrag = g["tage"].setdefault(d["tag"], {"check": None, "zeichen": []})
            if aktion == "allesgut":
                eintrag["check"] = dict.fromkeys(CHECKS, 0)
            elif aktion == "check_leeren":
                eintrag["check"] = None
            elif aktion == "check" and d.get("feld") in CHECKS and (d.get("wert") is None or type(d["wert"]) is int and 0 <= d["wert"] <= 2):
                werte = dict(eintrag["check"] or {})
                if d["wert"] is None:  # zweites Tippen: Eintrag entfernen
                    werte.pop(d["feld"], None)
                else:
                    werte[d["feld"]] = d["wert"]
                eintrag["check"] = werte or None
            elif aktion == "zeichen" and d.get("name") in ZEICHEN and isinstance(d.get("an"), bool):
                rest = [z for z in eintrag["zeichen"] if z != d["name"]]
                eintrag["zeichen"] = rest + [d["name"]] if d["an"] else rest
            elif aktion == "gewicht" and type(d.get("kg")) in (int, float) and math.isfinite(d["kg"]) and 1 <= d["kg"] <= 12:
                g["gewicht"][d["tag"]] = round(d["kg"], 2)
            else:
                return False
        grenze = (heute - timedelta(days=400)).isoformat()
        g["tage"] = {k: v for k, v in g["tage"].items() if k >= grenze}
        g["gewicht"] = dict(sorted(g["gewicht"].items())[-200:])
        tmp = DATEN / "gesundheit.tmp"
        tmp.write_text(json.dumps(g, ensure_ascii=False))
        tmp.replace(DATEN / "gesundheit.json")
    return True


class Anfrage(BaseHTTPRequestHandler):
    timeout = 20

    def sende(self, code, inhalt=b"", typ="application/json", extra=()):
        self.send_response(code)
        self.send_header("Content-Type", typ)
        self.send_header("Content-Length", str(len(inhalt)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("X-Robots-Tag", "noindex, nofollow")
        for name, wert in extra:
            self.send_header(name, wert)
        self.end_headers()
        self.wfile.write(inhalt)

    def do_GET(self):
        pfad = self.path.split("?")[0]
        if pfad == "/":
            pfad = "/index.html"
        if pfad == "/foto.jpg" and foto_stand():
            return self.sende(200, (DATEN / "foto.jpg").read_bytes(), "image/jpeg")
        if pfad == "/api/push":
            return self.sende(200, json.dumps({"key": push.schluessel()}).encode())
        if pfad == "/api/status":
            return self.sende(200, json.dumps(antwort_status()).encode())
        datei = WEB / pfad.lstrip("/")
        if datei.parent != WEB or not datei.is_file():
            return self.sende(404)
        self.sende(200, datei.read_bytes(), TYPEN.get(datei.suffix, "application/octet-stream"))

    def nimm_foto(self):
        # "image/jpeg" kann eine fremde Seite nicht ohne Erlaubnis senden.
        try:
            laenge = int(self.headers.get("Content-Length", 0))
        except ValueError:
            return self.sende(400)
        if not 0 < laenge <= 600_000:
            return self.sende(413)
        bild = self.rfile.read(laenge)
        if not bild.startswith(b"\xff\xd8\xff"):
            return self.sende(415)
        with sperre:
            (DATEN / "foto.tmp").write_bytes(bild)
            (DATEN / "foto.tmp").replace(DATEN / "foto.jpg")
        self.sende(200, json.dumps(antwort_status()).encode())

    def do_DELETE(self):
        if self.path != "/api/foto":
            return self.sende(404)
        with sperre:
            (DATEN / "foto.jpg").unlink(missing_ok=True)
        self.sende(200, json.dumps(antwort_status()).encode())

    def do_POST(self):
        if self.path == "/api/foto" and self.headers.get("Content-Type") == "image/jpeg":
            return self.nimm_foto()
        # Nur JSON: fremde Seiten können so nichts auslösen.
        if self.headers.get("Content-Type", "").split(";")[0] != "application/json":
            return self.sende(415)
        try:
            laenge = int(self.headers.get("Content-Length", 0))
            if not 0 < laenge < 2000:
                return self.sende(400)
            daten = json.loads(self.rfile.read(laenge))
            if not isinstance(daten, dict):
                return self.sende(400)
        except ValueError:
            return self.sende(400)
        if self.path == "/api/status" and isinstance(daten.get("out"), bool):
            setze_status(daten["out"])
            return self.sende(200, json.dumps(antwort_status()).encode())
        if self.path == "/api/push":
            if daten.get("an") is False:
                push.abmelden(str(daten.get("endpoint")))
                return self.sende(200, b"{}")
            if push.anmelden(daten.get("abo"), daten.get("herkunft")):
                return self.sende(200, b"{}")
            return self.sende(400)
        if self.path == "/api/gesundheit" and setze_gesundheit(daten):
            return self.sende(200, json.dumps(antwort_status()).encode())
        gegeben, beginn = daten.get("gegeben"), daten.get("tagesbeginn")
        # Nur der heutige Tag (mit Spielraum für die Zeitumstellung) ist änderbar.
        if self.path == "/api/tablette" and isinstance(gegeben, bool) and type(beginn) is int and 0 <= jetzt() - beginn < 26 * 3600_000:
            tablette(gegeben, beginn)
            return self.sende(200, json.dumps(antwort_status()).encode())
        self.sende(400)


if __name__ == "__main__":
    DATEN.mkdir(parents=True, exist_ok=True)
    push.starte(DATEN, lies_tabletten, lies_gesundheit)
    ThreadingHTTPServer(("0.0.0.0", int(os.environ.get("FIONA_PORT", 8780))), Anfrage).serve_forever()

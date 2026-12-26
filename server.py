"""Kleiner Server für „Wo ist Fiona?“: gemeinsamer Status, Ausflüge als CSV, Familien-Passwort."""
import hashlib, hmac, json, os, threading, time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

WEB = Path(__file__).parent / "web"
DATEN = Path(os.environ.get("FIONA_DATEN", "daten"))
PASSWORT = os.environ.get("FIONA_PASSWORT", "")
TOKEN = hmac.new(PASSWORT.encode(), b"fiona", hashlib.sha256).hexdigest()
TYPEN = {".html": "text/html; charset=utf-8", ".js": "text/javascript", ".webmanifest": "application/manifest+json", ".png": "image/png"}
OFFEN = {"/login.html", "/manifest.webmanifest", "/icon.png", "/apple-touch-icon.png"}
sperre, login_sperre = threading.Lock(), threading.Lock()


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
    return {**lies_status(), "now": jetzt(), "log": log, "tabletten": lies_tabletten()}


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
        elif not gegeben and heute:
            alle = [t for t in alle if t < tagesbeginn]
        else:
            return
        tmp = DATEN / "tabletten.tmp"
        tmp.write_text("".join(f"{t}\n" for t in alle))
        tmp.replace(DATEN / "tabletten.csv")


def setze_status(draussen):
    """Setzt den gewünschten Zustand. Zweimal dasselbe ändert nichts."""
    with sperre:
        alt = lies_status()
        if alt["out"] == draussen:
            return
        t = jetzt()
        if alt["out"]:  # Ausflug beendet: eine CSV-Zeile
            with open(DATEN / "ausfluege.csv", "a") as f:
                f.write(f"{alt['since']},{t}\n")
        tmp = DATEN / "status.tmp"
        tmp.write_text(json.dumps({"out": draussen, "since": t}))
        tmp.replace(DATEN / "status.json")


class Anfrage(BaseHTTPRequestHandler):
    timeout = 20

    def angemeldet(self):
        teile = (c.strip().partition("=") for c in self.headers.get("Cookie", "").split(";"))
        return any(n == "fiona" and hmac.compare_digest(w.encode(), TOKEN.encode()) for n, _, w in teile)

    def sende(self, code, inhalt=b"", typ="application/json", extra=()):
        self.send_response(code)
        self.send_header("Content-Type", typ)
        self.send_header("Content-Length", str(len(inhalt)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        for name, wert in extra:
            self.send_header(name, wert)
        self.end_headers()
        self.wfile.write(inhalt)

    def do_GET(self):
        pfad = self.path.split("?")[0]
        if pfad == "/":
            pfad = "/index.html"
        if pfad not in OFFEN and not self.angemeldet():
            if pfad == "/index.html":
                return self.sende(302, extra=[("Location", "login.html")])
            return self.sende(401)
        if pfad == "/api/status":
            return self.sende(200, json.dumps(antwort_status()).encode())
        datei = WEB / pfad.lstrip("/")
        if datei.parent != WEB or not datei.is_file():
            return self.sende(404)
        self.sende(200, datei.read_bytes(), TYPEN.get(datei.suffix, "application/octet-stream"))

    def do_POST(self):
        # Nur JSON: fremde Seiten können so nichts auslösen.
        if self.headers.get("Content-Type", "").split(";")[0] != "application/json":
            return self.sende(415)
        try:
            laenge = int(self.headers.get("Content-Length", 0))
            if not 0 < laenge < 1000:
                return self.sende(400)
            daten = json.loads(self.rfile.read(laenge))
            if not isinstance(daten, dict):
                return self.sende(400)
        except ValueError:
            return self.sende(400)
        if self.path == "/api/login":
            with login_sperre:  # bremst das Durchprobieren von Passwörtern
                if not hmac.compare_digest(str(daten.get("passwort", "")).encode(), PASSWORT.encode()):
                    time.sleep(1)
                    return self.sende(401)
            sicher = "; Secure" if self.headers.get("X-Forwarded-Proto") == "https" else ""
            cookie = f"fiona={TOKEN}; Path=/; Max-Age=31536000; HttpOnly; SameSite=Lax{sicher}"
            return self.sende(200, b"{}", extra=[("Set-Cookie", cookie)])
        if not self.angemeldet():
            return self.sende(401)
        if self.path == "/api/status" and isinstance(daten.get("out"), bool):
            setze_status(daten["out"])
            return self.sende(200, json.dumps(antwort_status()).encode())
        gegeben, beginn = daten.get("gegeben"), daten.get("tagesbeginn")
        # Nur der heutige Tag (mit Spielraum für die Zeitumstellung) ist änderbar.
        if self.path == "/api/tablette" and isinstance(gegeben, bool) and type(beginn) is int and 0 <= jetzt() - beginn < 26 * 3600_000:
            tablette(gegeben, beginn)
            return self.sende(200, json.dumps(antwort_status()).encode())
        self.sende(400)


if __name__ == "__main__":
    if len(PASSWORT) < 6:
        raise SystemExit("FIONA_PASSWORT fehlt oder ist kürzer als 6 Zeichen.")
    DATEN.mkdir(parents=True, exist_ok=True)
    ThreadingHTTPServer(("0.0.0.0", int(os.environ.get("FIONA_PORT", 8780))), Anfrage).serve_forever()

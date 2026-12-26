"""Push-Benachrichtigungen (Web Push): Abos verwalten, senden, erinnern."""
import json, queue, re, threading, time
from datetime import datetime, timedelta
from pathlib import Path
from urllib.parse import urlsplit
from zoneinfo import ZoneInfo

from cryptography.hazmat.primitives import serialization
from py_vapid import Vapid01, b64urlencode
from pywebpush import WebPushException, webpush

ZEITZONE = ZoneInfo("Europe/Berlin")
STUNDEN_24 = 24 * 3600_000
MAX_ABOS = 30
# Ohne Anmeldung darf niemand den Server an beliebige Adressen schicken: nur echte Push-Dienste.
DIENSTE = (".push.apple.com", "fcm.googleapis.com", ".push.services.mozilla.com", ".notify.windows.com")

sperre = threading.Lock()
post = queue.Queue(maxsize=50)
DATEN = None


def starte(daten, tabletten, gesundheit):
    """tabletten() und gesundheit() liefern den aktuellen Stand für die Erinnerungen."""
    global DATEN
    DATEN = Path(daten)
    schluessel()
    threading.Thread(target=versende, daemon=True).start()
    threading.Thread(target=wecker, args=(tabletten, gesundheit), daemon=True).start()


def lies(name, leer):
    try:
        return json.loads((DATEN / name).read_text())
    except (OSError, ValueError):
        return leer


def schreibe(name, wert):
    tmp = DATEN / (name + ".tmp")
    tmp.write_text(json.dumps(wert))
    tmp.replace(DATEN / name)


def schluessel():
    """Erzeugt beim ersten Start das Schlüsselpaar und gibt den öffentlichen Schlüssel zurück."""
    pfad = DATEN / "vapid.pem"
    with sperre:
        if not pfad.exists():
            v = Vapid01()
            v.generate_keys()
            v.save_key(str(pfad))
    punkt = Vapid01.from_file(str(pfad)).public_key.public_bytes(
        serialization.Encoding.X962, serialization.PublicFormat.UncompressedPoint)
    return b64urlencode(punkt)


def erlaubt(endpoint):
    if not isinstance(endpoint, str) or len(endpoint) > 600:
        return False
    try:
        u = urlsplit(endpoint)
        host, port = u.hostname or "", u.port
    except ValueError:
        return False
    return u.scheme == "https" and port in (None, 443) and "@" not in u.netloc and "\\" not in endpoint and any(
        host.endswith(d) if d.startswith(".") else host == d for d in DIENSTE)


def anmelden(abo, herkunft):
    """Speichert ein Abo. herkunft ist die Adresse der App, die Push-Dienste als Absender verlangen."""
    if not isinstance(abo, dict) or not erlaubt(abo.get("endpoint")):
        return False
    k = abo.get("keys")
    muster = r"[A-Za-z0-9_\-+/=]{10,120}"
    if not isinstance(k, dict) or not all(isinstance(k.get(n), str) and re.fullmatch(muster, k[n]) for n in ("p256dh", "auth")):
        return False
    if not isinstance(herkunft, str) or not re.fullmatch(r"https://[A-Za-z0-9.\-]{3,100}", herkunft):
        return False
    with sperre:
        abos = lies("abos.json", {})
        neu = abo["endpoint"] not in abos
        if neu and len(abos) >= MAX_ABOS:
            return False
        abos[abo["endpoint"]] = {"keys": {n: k[n] for n in ("p256dh", "auth")}, "herkunft": herkunft}
        schreibe("abos.json", abos)
    if neu:
        melde("Benachrichtigungen sind an 🐾", "So meldet sich Fiona ab jetzt.", nur=abo["endpoint"])
    return True


def abmelden(endpoint):
    with sperre:
        abos = lies("abos.json", {})
        if abos.pop(endpoint, None) is not None:
            schreibe("abos.json", abos)


def melde(titel, text="", nur=None):
    """Reiht eine Nachricht ein, ohne die laufende Anfrage aufzuhalten."""
    try:
        post.put_nowait((titel, text, nur))
    except queue.Full:
        pass


def sende_jetzt(titel, text, nur=None):
    for endpoint, abo in lies("abos.json", {}).items():
        if nur and endpoint != nur:
            continue
        try:
            webpush({"endpoint": endpoint, "keys": abo["keys"]}, json.dumps({"titel": titel, "text": text}),
                    vapid_private_key=str(DATEN / "vapid.pem"), vapid_claims={"sub": abo["herkunft"]},
                    ttl=12 * 3600, timeout=10)
        except WebPushException as e:
            code = getattr(e.response, "status_code", None)
            if code in (404, 410):  # App gelöscht oder Erlaubnis entzogen
                abmelden(endpoint)
            else:
                print("Push fehlgeschlagen:", urlsplit(endpoint).hostname, code, flush=True)
        except Exception as e:  # ein kaputtes Abo darf die anderen nicht aufhalten
            print("Push fehlgeschlagen:", urlsplit(endpoint).hostname, type(e).__name__, flush=True)


def versende():
    while True:
        sende_jetzt(*post.get())


def faellig(jetzt_ms, tabletten, gesundheit):
    """Alle Erinnerungen, die gerade gelten: Liste aus (Schlüssel, Titel, Text)."""
    jetzt = datetime.fromtimestamp(jetzt_ms / 1000, ZEITZONE)
    liste = []
    if tabletten:
        mal = int((jetzt_ms - tabletten[-1]) // STUNDEN_24)
        if 1 <= mal <= 7:  # alle 24 Stunden einmal, höchstens eine Woche lang
            seit = datetime.fromtimestamp(tabletten[-1] / 1000, ZEITZONE).strftime("%d.%m. um %H:%M")
            liste.append((f"pille:{tabletten[-1]}:{mal}", "Fiona muss die Pille noch nehmen! 💊", f"Zuletzt am {seit} Uhr."))
    if jetzt.hour >= 9:
        morgen = (jetzt.date() + timedelta(days=1)).isoformat()
        for name, datum in gesundheit.get("termine", {}).items():
            if datum == morgen:
                titel = "Arzttermin morgen 🩺" if name == "Tierarzt-Check" else f"Morgen: {name} 🗓️"
                liste.append((f"termin:{name}:{datum}", titel, "Denkt an Fiona."))
    return liste


def pruefe(jetzt_ms, tabletten, gesundheit):
    if not lies("abos.json", {}):
        return
    gesendet = lies("gesendet.json", [])
    for key, titel, text in faellig(jetzt_ms, tabletten, gesundheit):
        if key not in gesendet:
            gesendet.append(key)
            schreibe("gesendet.json", gesendet[-200:])
            melde(titel, text)


def wecker(tabletten, gesundheit):
    while True:
        try:
            pruefe(int(time.time() * 1000), tabletten(), gesundheit())
        except Exception as e:
            print("Erinnerung fehlgeschlagen:", type(e).__name__, e, flush=True)
        time.sleep(60)

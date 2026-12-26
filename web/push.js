// Knopf „Benachrichtigung aktivieren / deaktivieren“, gilt jeweils für dieses Gerät
(async () => {
  const knopf = document.getElementById('push'), info = document.getElementById('pushinfo');
  const ios = /iPhone|iPad|iPod/.test(navigator.userAgent);
  const installiert = navigator.standalone || matchMedia('(display-mode: standalone)').matches;
  if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) {
    info.textContent = ios && !installiert
      ? 'Auf dem iPhone zuerst „Zum Home-Bildschirm“ hinzufügen und die App von dort öffnen.'
      : 'Dieser Browser kann keine Benachrichtigungen empfangen (beim iPhone ab iOS 16.4).';
    return;
  }
  const senden = body => fetch('api/push', {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(body)})
    .then(r => { if (!r.ok) throw new Error(r.status); });
  const bytes = s => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
  let reg, key, abo;
  const zeige = () => { knopf.textContent = abo ? '🔕 Benachrichtigung deaktivieren' : '🔔 Benachrichtigung aktivieren'; knopf.disabled = false; };
  try {
    await navigator.serviceWorker.register('sw.js');
    reg = await navigator.serviceWorker.ready;
    key = bytes((await (await fetch('api/push')).json()).key);
    abo = await reg.pushManager.getSubscription();
    if (abo) await senden({abo: abo.toJSON(), herkunft: location.origin});  // falls der Server es nicht mehr kennt
  } catch (e) { info.textContent = 'Benachrichtigungen sind gerade nicht erreichbar.'; if (!key) return; }
  zeige();
  knopf.onclick = async () => {
    knopf.disabled = true; info.textContent = '';
    try {
      if (abo) {
        await senden({an: false, endpoint: abo.endpoint});
        await abo.unsubscribe(); abo = null;
      } else if (await Notification.requestPermission() !== 'granted') {
        info.textContent = 'Nicht erlaubt. Ändern könnt ihr das in den Einstellungen unter „Mitteilungen“.';
      } else {
        const neu = await reg.pushManager.subscribe({userVisibleOnly: true, applicationServerKey: key});
        try { await senden({abo: neu.toJSON(), herkunft: location.origin}); abo = neu; }
        catch (e) { await neu.unsubscribe(); throw e; }
      }
    } catch (e) { info.textContent = 'Das hat nicht geklappt. Bitte nochmal versuchen.'; }
    zeige();
  };
})();

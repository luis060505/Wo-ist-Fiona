// Zeigt Push-Benachrichtigungen an und öffnet beim Antippen die App.
self.addEventListener('push', e => {
  let d = {};
  try { d = e.data.json(); } catch (x) {}
  e.waitUntil(self.registration.showNotification(d.titel || 'Wo ist Fiona?', {body: d.text || '', icon: 'apple-touch-icon.png'}));
});
self.addEventListener('notificationclick', e => {
  e.notification.close();
  e.waitUntil(clients.matchAll({type: 'window'}).then(w => w.length ? w[0].focus() : clients.openWindow('./')));
});

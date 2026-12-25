/* Clean Dog Club · service worker. It has one job: show the Club's notifications on the phone, also when the app is closed. */
// version 2
self.addEventListener('install', function () { self.skipWaiting(); });
self.addEventListener('activate', function (ev) { ev.waitUntil(self.clients.claim()); });

// The phone tells the database what it did with each notification (received, shown, failed), so a missing one can be traced.
function receipt(tag, stage) {
  return fetch('https://jilmvzvcrgrkzygfshew.supabase.co/rest/v1/rpc/push_received', {
    method: 'POST', headers: { 'Content-Type': 'application/json', apikey: 'sb_publishable_NkSalk4opup9Qucx-pcS7Q_DGGs1jZw' },
    body: JSON.stringify({ p_tag: String(tag || ''), p_stage: stage, p_ua: navigator.userAgent })
  }).catch(function () {});
}

self.addEventListener('push', function (ev) {
  var d = {};
  try { d = ev.data ? ev.data.json() : {}; } catch (e) { d = {}; }
  var opts = {
    body: d.body || '',
    icon: '/img/icon-192.png',
    badge: '/img/icon-192.png',
    tag: d.tag || undefined,
    renotify: !!d.tag,
    vibrate: [200, 100, 200],
    data: { url: d.url || '/' }
  };
  ev.waitUntil(receipt(d.tag, 'got').then(function () {
    return self.registration.showNotification(d.title || 'Clean Dog Club', opts);
  }).then(function () { return receipt(d.tag, 'shown ' + Notification.permission); },
          function (e) { return receipt(d.tag, 'error ' + (e && e.message || e)); }));
});

// A tap opens the app on the list of messages (or brings the open app to the front).
self.addEventListener('notificationclick', function (ev) {
  ev.notification.close();
  var url = (ev.notification.data && ev.notification.data.url) || '/';
  ev.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(function (list) {
    for (var i = 0; i < list.length; i++) {
      var c = list[i];
      if ('focus' in c) { if ('navigate' in c) c.navigate(url); return c.focus(); }
    }
    return self.clients.openWindow(url);
  }));
});

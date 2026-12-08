/* Tami Chat Service Worker Push Handler (Imported by Workbox & fallback in dev) */

self.addEventListener('push', (event) => {
  if (!event.data) return;

  let payload = {};
  try {
    payload = event.data.json();
  } catch {
    payload = { body: event.data.text() };
  }

  if (payload && payload.type === 'TAMI_INCOMING_CALL' && payload.callId) {
    const title = payload.isVideo
      ? 'Cuộc gọi Video đến · Tami Chat'
      : 'Cuộc gọi Thoại đến · Tami Chat';
    const body = `${payload.callerName || 'Thành viên Tami'} đang gọi cho bạn`;
    const callId = String(payload.callId);

    event.waitUntil(
      self.registration.showNotification(title, {
        body,
        icon: payload.callerAvatar || '/pwa-192x192.png',
        badge: '/pwa-192x192.png',
        tag: `tami-call-${callId}`,
        renotify: true,
        requireInteraction: true,
        vibrate: [500, 250, 500, 250, 500],
        data: {
          type: 'TAMI_INCOMING_CALL',
          callId,
          callerId: payload.callerId || '',
          isVideo: Boolean(payload.isVideo),
          sentAtMs: payload.sentAtMs || Date.now(),
        },
        actions: [
          { action: 'accept', title: 'Chấp nhận' },
          { action: 'reject', title: 'Từ chối' },
        ],
      })
    );
    return;
  }

  const fallbackTitle = payload.title || 'Tami Chat';
  event.waitUntil(
    self.registration.showNotification(fallbackTitle, {
      body: payload.body || 'Bạn có thông báo mới trên Tami Chat',
      icon: payload.icon || '/pwa-192x192.png',
      badge: '/pwa-192x192.png',
      tag: payload.tag || 'tami-general',
      data: payload.data || {},
    })
  );
});

self.addEventListener('notificationclick', (event) => {
  const notif = event.notification;
  const data = (notif && notif.data) || {};
  const action = event.action || 'open';
  notif.close();

  if (data.type !== 'TAMI_INCOMING_CALL' || !data.callId) {
    event.waitUntil(
      self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientsList) => {
        for (const client of clientsList) {
          if ('focus' in client) return client.focus();
        }
        if (self.clients.openWindow) return self.clients.openWindow('/');
        return undefined;
      })
    );
    return;
  }

  const callId = encodeURIComponent(String(data.callId));
  const targetUrl = `/#/calls?incomingCallId=${callId}&action=${encodeURIComponent(action)}`;

  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(async (clientsList) => {
      for (const client of clientsList) {
        if (client.url && client.url.startsWith(self.location.origin)) {
          client.postMessage({
            type: 'TAMI_CALL_NOTIFICATION_ACTION',
            callId: String(data.callId),
            action,
          });
          if ('focus' in client) {
            return client.focus();
          }
        }
      }
      if (self.clients.openWindow) {
        return self.clients.openWindow(targetUrl);
      }
      return undefined;
    })
  );
});

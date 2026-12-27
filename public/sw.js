// Shows a friendly page when there is no connection, and saves nothing. Pages hold parents' emails and
// children's details, so no copy is ever kept on the device.
const OFFLINE_PAGE = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>You're offline</title>
<style>
body { margin: 0; min-height: 100vh; display: grid; place-content: center; justify-items: center; gap: 12px; padding: 24px; box-sizing: border-box; text-align: center; background: #e7efea; color: #12372a; font: 18px/1.5 Figtree, Arial, sans-serif; }
h1 { margin: 0; font-size: 36px; line-height: 1.1; letter-spacing: -0.03em; }
p { margin: 0; color: #3b5a4c; }
a { margin-top: 12px; padding: 14px 28px; border-radius: 999px; background: #12372a; color: #fff; font-weight: 600; text-decoration: none; }
</style>
</head>
<body>
<h1>You're offline</h1>
<p>Check your connection, then try again.</p>
<a href="">Try again</a>
</body>
</html>`;

self.addEventListener("install", () => self.skipWaiting());

// Earlier versions did save pages: delete whatever they left behind.
self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.map((key) => caches.delete(key))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  if (event.request.mode !== "navigate") return;
  event.respondWith(
    fetch(event.request).catch(() => new Response(OFFLINE_PAGE, { status: 503, headers: { "Content-Type": "text/html; charset=utf-8" } }))
  );
});

// A notification from our server, with the app open or closed (see lib/push.ts).
self.addEventListener("push", (event) => {
  let notice = {};
  try {
    notice = event.data.json();
  } catch {
    // Safari takes the permission away if nothing is shown, so show something.
  }
  event.waitUntil(
    self.registration.showNotification(notice.title || "Something new is waiting", {
      body: notice.body || "Tap to open the app.",
      tag: notice.tag,
      renotify: Boolean(notice.tag),
      icon: "/icons/icon-192.png",
      data: { href: notice.href },
    })
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  // Only ever a page of this app.
  const url = new URL((event.notification.data && event.notification.data.href) || "/dashboard", self.location.origin);
  if (url.origin !== self.location.origin) return;
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then(async (windows) => {
      const open = windows.find((w) => new URL(w.url).origin === self.location.origin);
      if (!open) return self.clients.openWindow(url.href);
      await open.focus();
      return open.navigate(url.href).catch(() => self.clients.openWindow(url.href));
    })
  );
});

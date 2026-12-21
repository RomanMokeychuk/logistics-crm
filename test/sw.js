/* FURA — фоновий помічник браузера: сповіщення + кеш файлів із версією (?v=…).
 * Сторінки (HTML) і дані завжди свіжі з мережі; кешуються лише JS/CSS/картинки з номером версії —
 * при оновленні номер змінюється, і береться новий файл. */
const STATIC = "fura-test-static-v4";
self.addEventListener("fetch", (e) => {
    const req = e.request;
    if (req.method !== "GET") return;
    const u = new URL(req.url);
    if (!u.href.startsWith(self.registration.scope)) return;
    if (u.origin !== self.location.origin || !u.searchParams.has("v") || !/\.(js|css|png|svg|ico|webp|jpg|woff2?)$/i.test(u.pathname)) return;
    e.respondWith((async () => {
        const cache = await caches.open(STATIC);
        const hit = await cache.match(req);
        if (hit) return hit;
        const res = await fetch(req);
        if (res.ok) {
            // старі версії того самого файлу — прибираємо
            for (const k of await cache.keys()) if (new URL(k.url).pathname === u.pathname) await cache.delete(k);
            await cache.put(req, res.clone());
        }
        return res;
    })());
});
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));

function safeNotificationUrl(value) {
    const scope = new URL(self.registration.scope);
    const fallback = new URL("home.html", scope).href;

    try {
        const url = new URL(value || "home.html", scope);

        if (url.origin !== scope.origin) return fallback;
        if (!url.pathname.startsWith(scope.pathname)) return fallback;
        if (!["http:", "https:"].includes(url.protocol)) return fallback;
        if (url.username || url.password) return fallback;
        if (/%2f|%5c|%2e/i.test(url.pathname)) return fallback;

        return url.href;
    } catch (_) {
        return fallback;
    }
}

self.addEventListener("push", (e) => {
    let d = {};
    try { d = e.data ? e.data.json() : {}; } catch (_) { d = { title: "FURA", body: e.data ? e.data.text() : "" }; }
    e.waitUntil(self.registration.showNotification(d.title || "FURA", {
        body: d.body || "",
        icon: "icon-192.png",
        badge: "icon-192.png",
        tag: d.tag || undefined,
        renotify: !!d.tag,
        data: { url: safeNotificationUrl(d.url) },
    }));
});

self.addEventListener("notificationclick", (e) => {
    e.notification.close();
    const url = safeNotificationUrl(e.notification.data?.url);
    e.waitUntil((async () => {
        const all = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
        // лише головне вікно FURA, не вбудоване (картка перевізника в «Черзі» — це iframe; туди пошту відкривати не можна)
        const mine = all.find((c) => c.frameType !== "nested" && c.url.startsWith(self.registration.scope) && c.focused)
            || all.find((c) => c.frameType !== "nested" && c.url.startsWith(self.registration.scope));
        if (mine) {
            try { await mine.focus(); } catch (_) { /* */ }
            try { return await mine.navigate(url); } catch (_) { /* */ }
        }
        return self.clients.openWindow(url);
    })());
});

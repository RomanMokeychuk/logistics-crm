/* FURA · модулі «за потреби»: не вантажимо разом зі сторінкою, а лише коли вони знадобились.
 * Розсилка (broadcast), карта маршруту (route-map), «Зворотні» (return-hints). */
(function () {
    const SRC = { broadcast: "broadcast.js?v=202611302205-p20261221", routeMap: "route-map.js?v=202611302205-p20261221", returnHints: "return-hints.js?v=12091614-p20261221" };
    const loading = {};
    const load = (k) => loading[k] || (loading[k] = new Promise((ok, fail) => {
        const s = document.createElement("script");
        s.src = SRC[k];
        s.onload = () => ok();
        s.onerror = () => { delete loading[k]; fail(new Error("Не вдалося завантажити " + SRC[k])); };
        document.head.appendChild(s);
    }));
    window.furaLazy = load;
    // заглушки: перший виклик довантажує модуль і передає виклик справжньому
    window.furaBroadcast = { open: (...a) => load("broadcast").then(() => window.furaBroadcast.open(...a)) };
    window.furaRouteMap = { render: (...a) => load("routeMap").then(() => window.furaRouteMap.render(...a)) };
    window.furaReturnHints = { lazy: true, open: (...a) => load("returnHints").then(() => window.furaReturnHints.open(...a)) };
    // кнопка «Зворотні» в картці: перший клік — довантажити й повторити клік
    document.addEventListener("click", (e) => {
        const b = e.target.closest("[data-rh-open]");
        if (!b || !window.furaReturnHints?.lazy) return;
        e.preventDefault(); e.stopPropagation();
        load("returnHints").then(() => b.click());
    }, true);
    // через кілька секунд простою — тихо довантажуємо карту (її видно в кожній картці)
    const idle = window.requestIdleCallback || ((f) => setTimeout(f, 2500));
    window.addEventListener("load", () => idle(() => load("routeMap").catch(() => {})));
})();

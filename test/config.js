/* FURA — єдині налаштування підключення (замість копій у кожному файлі).
 * Ключ тут публічний (anon) — він і так видимий у браузері; доступ до даних обмежують правила бази (RLS). */
window.FURA_CFG = {
    url: "https://prbfscwmemshwigiftha.supabase.co",
    key:
        "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InByYmZzY3dtZW1zaHdpZ2lmdGhhIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTA0MjA4MzEsImV4cCI6MjEwNTk5NjgzMX0.3o4STZHL9hpamTCNofPemPTDWyWfR3xOK6TZnUXlWyE",
};

/* Пауза у фоні: коли вкладка схована, періодичні перевірки (setInterval) виконуються не частіше
 * ніж раз на 5 хв — менше навантаження на базу, а сповіщення про пошту все одно приходять. */
(function () {
    const orig = window.setInterval.bind(window);
    window.setInterval = function (fn, ms, ...args) {
        if (typeof fn !== "function") return orig(fn, ms, ...args);
        let last = 0;
        return orig(function () {
            if (document.hidden) {
                const now = Date.now();
                if (now - last < 300000) return;
                last = now;
            } else last = Date.now();
            return fn.apply(this, args);
        }, ms);
    };
})();

/* Журнал помилок: коли на сторінці щось ламається — тихо записуємо в базу (таблиця client_errors).
 * Не більше 5 записів на сторінку, однакові — один раз. Бачать розробник і адмін у «Співробітниках». */
(function () {
    const seen = new Set();
    let sent = 0;
    const token = () => {
        try {
            for (let i = 0; i < localStorage.length; i++) {
                const k = localStorage.key(i);
                if (/^sb-.*-auth-token$/.test(k)) return JSON.parse(localStorage.getItem(k))?.access_token || "";
            }
        } catch (_) { /* */ }
        return "";
    };
    const report = (message, source) => {
        const msg = String(message || "").slice(0, 500);
        if (!msg || seen.has(msg) || sent >= 5 || /ResizeObserver loop|Script error\.?$/.test(msg)) return;
        const t = token();
        if (!t) return; // не увійшов — не пишемо
        seen.add(msg); sent++;
        fetch(window.FURA_CFG.url + "/rest/v1/client_errors", {
            method: "POST",
            headers: { apikey: window.FURA_CFG.key, Authorization: "Bearer " + t, "Content-Type": "application/json", Prefer: "return=minimal" },
            body: JSON.stringify({ page: location.pathname.split("/").pop() + location.search.slice(0, 80), message: msg, source: String(source || "").slice(0, 200), agent: navigator.userAgent.slice(0, 160) }),
            keepalive: true,
        }).catch(() => {});
    };
    window.addEventListener("error", (e) => report(e.message, e.filename ? `${e.filename.split("/").pop()}:${e.lineno}` : ""));
    window.addEventListener("unhandledrejection", (e) => report(e.reason?.message || e.reason, "promise"));
    window.furaReportError = report;
})();

/* FURA — єдині налаштування підключення (замість копій у кожному файлі).
 * Ключ тут публічний (anon) — він і так видимий у браузері; доступ до даних обмежують правила бази (RLS). */
window.FURA_CFG = {
    url: "https://prbfscwmemshwigiftha.supabase.co",
    key:
        "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InByYmZzY3dtZW1zaHdpZ2lmdGhhIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTA0MjA4MzEsImV4cCI6MjEwNTk5NjgzMX0.3o4STZHL9hpamTCNofPemPTDWyWfR3xOK6TZnUXlWyE",
};

/* FURA TEST — усі розділи відкриваються всередині робочого простору (вкладки без перезавантаження).
 * Звичайна сторінка, відкрита напряму (закладка, посилання, нова вкладка браузера), одразу
 * переходить у workspace.html з цим розділом. Вимкнути для сесії: додати ?classic=1 до адреси. */
(function () {
    try {
        if (window.top !== window.self) return; // уже всередині робочого простору / вікна картки
        const m = location.pathname.match(/\/test\/([a-z][a-z0-9-]*\.html)?$/);
        if (!m) return;
        const page = m[1] || "home.html";
        const SECTIONS = ["home.html", "requests.html", "notebook.html", "deals.html", "mail.html", "containers.html",
            "leads.html", "clients.html", "carriers.html", "echerha.html", "lardi.html", "lardi-trucks.html",
            "forecast.html", "dispatch.html", "reports.html", "staff.html", "rop.html", "comms.html", "trips.html",
            "guide.html", "translate.html", "sales-agent.html"];
        const q = new URLSearchParams(location.search);
        if (q.get("classic") === "1") { sessionStorage.setItem("fura_test_classic", "1"); return; }
        if (sessionStorage.getItem("fura_test_classic") === "1" || !SECTIONS.includes(page) || q.has("embed")) return;
        const section = page + location.search + location.hash;
        location.replace("workspace.html" + (section === "home.html" ? "" : "?section=" + encodeURIComponent(section)));
        document.documentElement.style.visibility = "hidden"; // не блимати старою сторінкою
    } catch (e) { /* без переходу */ }
})();

/* FURA TEST — тема (світла / темна / як у системі). Ставиться ДО показу сторінки, тому світла не блимає.
 * Вибір — у меню профілю; зберігається на цьому комп'ютері й одразу діє в усіх вкладках. */
(function () {
    const KEY = "fura_test_theme", CSS = "fura-dark.css?v=20261217d2";
    const mq = window.matchMedia ? matchMedia("(prefers-color-scheme: dark)") : null;
    const mode = () => { try { return localStorage.getItem(KEY) || "light"; } catch (e) { return "light"; } };
    const resolve = (m) => (m === "system" ? (mq && mq.matches ? "dark" : "light") : m === "dark" ? "dark" : m === "karpaty" ? "karpaty" : "light"); // «Карпати» — світла основа + скло на пейзажі (fura-v12.css)
    function ensureCss(sync) {
        if (document.getElementById("furaDarkCss")) return;
        if (sync && document.readyState === "loading") {
            document.write('<link rel="stylesheet" id="furaDarkCss" href="' + CSS + '">'); // блокує показ, доки темні стилі не завантажені
        } else {
            const l = document.createElement("link");
            l.rel = "stylesheet"; l.id = "furaDarkCss"; l.href = CSS;
            document.head.appendChild(l);
        }
    }
    function apply(sync) {
        const t = resolve(mode());
        const root = document.documentElement;
        if (t === "dark") ensureCss(sync);
        const css = document.getElementById("furaDarkCss");
        if (css && css.media !== "all") css.media = "all";
        if (root.dataset.theme && root.dataset.theme !== t) {
            // миттєва зміна: на мить вимикаємо всі плавні переходи кольорів (інакше сотні елементів «перетікають» по черзі)
            const st = document.createElement("style");
            st.textContent = "*,*::before,*::after{transition:none!important;animation-duration:0s!important}";
            document.head.appendChild(st);
            root.dataset.theme = t;
            requestAnimationFrame(() => requestAnimationFrame(() => st.remove()));
        } else root.dataset.theme = t;
        document.dispatchEvent(new CustomEvent("fura-theme", { detail: { mode: mode(), theme: t } }));
    }
    // Світла тема: темні стилі тихо завантажуються у фоні, щоб перемикання було миттєвим
    // (лише в головному вікні: у вкладках робочого простору файл уже буде в кеші, а розбирати 240 КБ у кожній — зайве)
    if (window.top === window.self) window.addEventListener("load", () => {
        const idle = window.requestIdleCallback || ((f) => setTimeout(f, 1500));
        idle(() => {
            if (document.getElementById("furaDarkCss")) return;
            const l = document.createElement("link");
            l.rel = "stylesheet"; l.id = "furaDarkCss"; l.href = CSS; l.media = "not all"; // не діє, доки не увімкнуть темну
            document.head.appendChild(l);
        }, { timeout: 4000 });
    });
    window.furaTheme = () => ({ mode: mode(), theme: resolve(mode()) });
    window.furaSetTheme = (m) => {
        try { localStorage.setItem(KEY, m); } catch (e) { /* без пам'яті */ }
        apply(false);
    };
    window.addEventListener("storage", (e) => { if (e.key === KEY) apply(false); });
    if (mq && mq.addEventListener) mq.addEventListener("change", () => { if (mode() === "system") apply(false); });
    apply(true);
})();

/* Усі рядки таблиці порціями по 1000: Supabase за один раз віддає не більше 1000 рядків,
 * тож без цього після 1000 запитів чи угод старіші мовчки зникали зі списків і підсумків.
 * build — функція, що щоразу будує новий запит (з order). Повертає { data, error }, як звичайний запит. */
window.furaAll = async function (build, size = 1000) {
    let all = [];
    for (let from = 0; from < 300000; from += size) {
        const { data, error } = await build().range(from, from + size - 1);
        if (error) return { data: all.length ? all : null, error };
        all = all.concat(data || []);
        if (!data || data.length < size) break;
    }
    return { data: all, error: null };
};

/* Пауза у фоні: коли вкладка схована, періодичні перевірки (setInterval) виконуються не частіше
 * ніж раз на 5 хв — менше навантаження на базу, а сповіщення про пошту все одно приходять. */
(function () {
    const orig = window.setInterval.bind(window);
    window.setInterval = function (fn, ms, ...args) {
        if (typeof fn !== "function") return orig(fn, ms, ...args);
        let last = 0;
        return orig(function () {
            // схована вкладка браузера АБО неактивна вкладка робочого простору FURA
            let off = document.hidden;
            if (!off && ms >= 1000) try { off = window.furaWorkspaceActive?.() === false; } catch (_) { /* */ }
            if (off) {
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
                // Етап 18: вхід ТЕСТ зберігається під «fura-test-auth» (раніше шукали лише sb-…-auth-token — журнал мовчав)
                if (k === "fura-test-auth" || /^sb-.*-auth-token$/.test(k)) { const t = JSON.parse(localStorage.getItem(k))?.access_token; if (t) return t; }
            }
        } catch (_) { /* */ }
        return "";
    };
    const report = (message, source) => {
        // ключі й токени в журнал не пишемо
        const msg = String(message || "").replace(/eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/g, "[token]").replace(/(Bearer|apikey)[\s:=]+\S+/gi, "$1 [hidden]").slice(0, 500);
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

/* Миттєве відкриття сторінок: останній завантажений список зберігається в пам'яті ЦІЄЇ вкладки браузера
 * (sessionStorage — зникає, коли вкладку закрили; при виході з CRM чиститься). Сторінка спершу малює його
 * одразу, а свіжі дані з бази підставляє, щойно вони прийдуть. */
window.furaCache = {
    get(k) { try { const v = sessionStorage.getItem("fc:" + k); return v ? JSON.parse(v) : null; } catch (e) { return null; } },
    set(k, v) { try { sessionStorage.setItem("fc:" + k, JSON.stringify(v)); } catch (e) { try { sessionStorage.removeItem("fc:" + k); } catch (_) { /* */ } } },
    clear() { try { Object.keys(sessionStorage).filter((k) => k.startsWith("fc:")).forEach((k) => sessionStorage.removeItem(k)); } catch (e) { /* */ } },
};
// сторінка входу — новий вхід: старі збережені списки прибираємо
if (/\/login\.html$/.test(location.pathname)) window.furaCache.clear();

/* Етап 4 · Співробітники: один запит на все вікно FURA (усі вкладки-сторінки беруть звідси).
 * Дані тримаються лише в пам'яті вікна (не в сховищі браузера), оновлюються раз на 5 хв або після змін на сторінці «Співробітники». */
(function () {
    const TTL = 5 * 60 * 1000;
    function hub() {
        try { if (window.top !== window && window.top.location.origin === location.origin && window.top.__furaClient) return window.top; } catch (e) { /* інше вікно */ }
        return window;
    }
    function copy(rows) { const out = []; if (rows) for (let i = 0; i < rows.length; i++) out.push(Object.assign({}, rows[i])); return out; }
    window.furaStaff = async function (opts) {
        const own = typeof sbClient !== "undefined" ? sbClient : null;
        if (own && window.top === window) window.__furaClient = own; // головне вікно ділиться з’єднанням
        const h = hub();
        const c = h.__furaClient || own;
        if (!c) return { data: null, error: new Error("no client") };
        let s = h.__furaStaff;
        if (!s || Date.now() - s.t > TTL || (opts && opts.fresh && Date.now() - s.t > 3000)) {
            const p = Promise.resolve(c.from("staff").select("*").order("full_name"));
            s = h.__furaStaff = { t: Date.now(), p };
        }
        try {
            const r = await s.p;
            if (r.error) { if (h.__furaStaff === s) h.__furaStaff = null; return { data: null, error: r.error }; }
            return { data: copy(r.data), error: null };
        } catch (e) {
            if (h.__furaStaff === s) h.__furaStaff = null;
            return { data: null, error: e };
        }
    };
    window.furaStaffMe = async function (email, opts) {
        const e = String(email || "").toLowerCase();
        const r = await window.furaStaff(opts);
        return { data: (r.data || []).filter((x) => String(x.email || "").toLowerCase() === e).slice(0, 1), error: r.error };
    };
    window.furaStaffReset = function () { try { hub().__furaStaff = null; } catch (e) { /* */ } };
})();

/* Етап 3 · Дозавантаження лише змін. Перший раз у вкладці браузера — уся таблиця; далі — лише рядки,
 * що змінилися (updated_at), і легкий список id (щоб прибрати видалені/сховані). Результат — у пам'яті вкладки.
 * Якщо щось не так (немає updated_at, помилка, забагато змін) — звичайне повне завантаження. */
window.furaSync = async function (key, table, select, sort) {
    const c = typeof sbClient !== "undefined" ? sbClient : null;
    if (!c) return { data: null, error: new Error("no client") };
    const order = (rows) => (sort ? rows.sort(sort) : rows);
    const maxOf = (rows) => rows.reduce((m, r) => (String(r.updated_at || "") > m ? String(r.updated_at) : m), "");
    const cached = window.furaCache.get("sync:" + key);
    if (cached && cached.max && Array.isArray(cached.rows) && /(^|,|\*)\s*(updated_at|\*)/.test(select + ",*")) {
        try {
            const [{ data: ch, error: e1 }, { data: ids, error: e2 }] = await Promise.all([
                c.from(table).select(select).gt("updated_at", cached.max).limit(1000),
                window.furaAll(() => c.from(table).select("id").order("id")),
            ]);
            if (!e1 && !e2 && ch && ids && ch.length < 1000) {
                const map = new Map(cached.rows.map((r) => [String(r.id), r]));
                ch.forEach((r) => map.set(String(r.id), r));
                const alive = new Set(ids.map((x) => String(x.id)));
                const rows = [...map.values()].filter((r) => alive.has(String(r.id)));
                if (rows.length === alive.size) {
                    const max = maxOf(rows) || cached.max;
                    window.furaCache.set("sync:" + key, { rows, max });
                    return { data: order(rows), error: null, delta: true, changed: ch.length };
                }
            }
        } catch (e) { /* повне завантаження нижче */ }
    }
    const { data, error } = await window.furaAll(() => c.from(table).select(select).order("id"));
    if (!error && data) {
        const max = data.length && "updated_at" in data[0] ? maxOf(data) : "";
        if (max) window.furaCache.set("sync:" + key, { rows: data, max });
    }
    return { data: data ? order(data) : data, error };
};

/* Етап 5 · Компактні таблиці — однаково в усіх вкладках CRM */
(function () {
    const KEY = "fura_test_density2"; // типово — звичайні рядки, як у робочій CRM; "1" — компактно
    const apply = () => { try { document.documentElement.classList.toggle("fura-compact", localStorage.getItem(KEY) === "1"); } catch (e) { /* */ } };
    apply();
    addEventListener("storage", (e) => { if (e.key === KEY) apply(); });
    window.furaSetCompact = (on) => { try { localStorage.setItem(KEY, on ? "1" : "0"); } catch (e) { /* */ } apply(); };
})();

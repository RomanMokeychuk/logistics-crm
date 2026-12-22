/* FURA TEST V11 — persistent, same-origin workspace.
   Only section URLs provided by the authenticated shell menu are accepted.
   Existing page code and Supabase authorization execute in each document. */
const SUPABASE_URL = window.FURA_CFG.url;
const SUPABASE_KEY = window.FURA_CFG.key;
const sbClient = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY, { auth: { storageKey: "fura-test-auth" } });

(function () {
    "use strict";
    const STORE = "fura_test_workspace_v8";
    const stage = document.getElementById("fwLiveStage");
    const status = document.getElementById("fwLiveStatus");
    const root = new URL("./", location.href);
    let allowed = new Map(), tabs = new Map(), active = null, owner = null, dept = "", authUser = null;
    let locked = true, configured = false, ended = false, nav = null, trail = [], cursor = -1;
    let messageTimer;
    function notice(message, transient = false) {
        clearTimeout(messageTimer);
        status.textContent = message;
        status.hidden = !message;
        if (transient) messageTimer = setTimeout(() => { status.hidden = true; }, 3500);
    }
    function route(value) {
        try {
            const u = new URL(value, root);
            u.searchParams.delete("_b"); // службова позначка версії (див. withBuild) — не частина адреси розділу
            const filter = u.searchParams.get("f"); // перехід з показника: той самий розділ, лише з фільтром (не нова вкладка)
            u.searchParams.delete("f");
            if (u.origin !== root.origin || !u.pathname.startsWith(root.pathname)) return null;
            const page = u.pathname.slice(root.pathname.length);
            if (!/^[a-z][a-z0-9-]*\.html$/.test(page) || !allowed.has(page)) return null;
            // A query/hash is an explicit record navigation, not a reload of an existing section.
            return { page, key: page + u.search + u.hash, url: u.href, detail: !!(u.search || u.hash), filter };
        } catch (_) { return null; }
    }
    // «Ринок»: Черга, Радар і Ларді — одна вкладка вгорі; усередині кожна сторінка живе окремо (свій стан)
    const GROUPS = { market: { label: "Ринок", pages: ["echerha.html", "forecast.html", "lardi.html", "lardi-trucks.html"] } };
    const groupCur = {};
    function groupOf(t) {
        if (!t || t.detail) return null;
        for (const [g, def] of Object.entries(GROUPS)) if (def.pages.includes(t.page)) return g;
        return null;
    }
    function groupKeys(g) { return [...tabs.values()].filter(t => groupOf(t) === g).map(t => t.key); }
    function persist() {
        if (!owner) return;
        try {
            sessionStorage.setItem(STORE, JSON.stringify({ owner, dept, paths: [...new Set([...tabs.values()].map(t => t.page))] }));
        } catch (_) {}
    }
    function stored() {
        try {
            const v = JSON.parse(sessionStorage.getItem(STORE) || "null");
            return v?.owner === owner && v?.dept === dept && Array.isArray(v.paths) ? v.paths.filter(p => typeof p === "string" && allowed.has(p)) : [];
        } catch (_) { return []; }
    }
    function updateAddress(page) {
        const url = new URL(location.href);
        url.search = "";
        if (page !== "home.html") url.searchParams.set("section", page);
        url.hash = "";
        history.replaceState(history.state, "", url.pathname + url.search);
    }
    function updateMenu() {
        const t = tabs.get(active);
        if (!t) return;
        const g = groupOf(t);
        document.querySelectorAll(".fura-nav .fura-nav-item[href]").forEach(a => {
            const current = a.dataset.group ? a.dataset.group === g : a.getAttribute("href") === t.page;
            a.classList.toggle("active", current);
            if (current && a.closest(".fura-nav-branch")) a.closest(".fura-nav-branch").classList.add("open");
        });
        window.furaSetCrumbs?.(t.crumbs || [allowed.get(t.page)?.title || "FURA"]);
        document.title = "FURA — " + (allowed.get(t.page)?.title || "Робочий простір");
        updateAddress(t.page);
    }
    function paint() {
        if (!nav) return;
        const scroll = nav.scrollLeft;
        nav.replaceChildren();
        for (const [key, t] of tabs) {
            const g = groupOf(t);
            if (g) {
                const keys = groupKeys(g);
                const shown = keys.includes(groupCur[g]) ? groupCur[g] : keys[0];
                if (key !== shown) continue;
            }
            const def = allowed.get(t.page), label = g ? GROUPS[g].label + " · " + def.title : def.title + (t.detail ? " · запис" : "");
            const box = document.createElement("div");
            const pinned = isPinned(t.page) && !t.detail;
            const dirty = g ? groupKeys(g).some(k => tabs.get(k)?.edited) : t.edited;
            box.className = "fw-worktab" + (key === active ? " is-current" : "") + (pinned ? " is-pinned" : "") + (dirty ? " is-dirty" : "");
            if (dirty) box.title = "Можуть бути незбережені зміни";
            box.addEventListener("contextmenu", e => { e.preventDefault(); tabMenu(key, g, e.clientX, e.clientY); });
            box.addEventListener("auxclick", e => { if (e.button === 1) { e.preventDefault(); g ? closeGroup(g) : closeTab(key); } });
            if (g) box.dataset.group = g;
            const a = document.createElement("a");
            a.className = "fw-worktab-link";
            a.href = t.url; a.title = label;
            const i = document.createElement("i"); i.className = def.icon; i.setAttribute("aria-hidden", "true");
            const title = document.createElement("span"); title.textContent = label;
            a.append(i, title);
            if (key === active) a.setAttribute("aria-current", "page");
            a.addEventListener("click", e => {
                if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
                e.preventDefault(); activate(key);
            });
            const x = document.createElement("button");
            x.type = "button"; x.className = "fw-worktab-close"; x.textContent = "×";
            x.title = "Закрити: " + label; x.setAttribute("aria-label", x.title);
            x.disabled = key === "home.html" && tabs.size === 1;
            x.addEventListener("click", () => g ? closeGroup(g) : closeTab(key));
            box._k = { key, g, label, icon: def.icon };
            box.append(a, x); nav.append(box);
        }
        if (tabs.size > 4) {
            const more = document.createElement("button");
            more.type = "button"; more.className = "fw-tabs-more"; more.title = "Усі відкриті вкладки"; more.setAttribute("aria-label", more.title);
            more.innerHTML = `<i class="bx bx-chevron-down"></i><span>${nav.querySelectorAll(".fw-worktab").length}</span>`;
            more.addEventListener("click", e => { e.stopPropagation(); const r = more.getBoundingClientRect(); listMenu(r.right, r.bottom + 4); });
            nav.append(more);
        }
        nav.classList.toggle("is-tight", nav.querySelectorAll(".fw-worktab").length > 6);
        nav.scrollLeft = scroll;
        const item = nav.querySelector(".is-current");
        if (item) {
            const a = item.getBoundingClientRect(), b = nav.getBoundingClientRect();
            if (a.left < b.left) nav.scrollLeft += a.left - b.left;
            const edge = b.right - (nav.querySelector(".fw-tabs-more")?.offsetWidth + 6 || 0); // не ховаємо активну під кнопкою списку
            if (a.right > edge) nav.scrollLeft += a.right - edge;
        }
        const back = document.getElementById("furaBack"), fwd = document.getElementById("furaFwd");
        if (back) back.disabled = cursor <= 0;
        if (fwd) fwd.disabled = cursor >= trail.length - 1;
    }
    // Закріплені вкладки: стоять першими, без ✕, відкриваються самі при вході
    const PIN_KEY = () => "fura_test_pins:" + owner;
    const pins = () => { try { const v = JSON.parse(localStorage.getItem(PIN_KEY()) || "[]"); return Array.isArray(v) ? v.filter(p => allowed.has(p)) : []; } catch (_) { return []; } };
    const isPinned = page => pins().includes(page);
    function setPin(page, on) {
        const v = pins().filter(p => p !== page);
        if (on) v.push(page);
        try { localStorage.setItem(PIN_KEY(), JSON.stringify(v)); } catch (_) {}
        sortPins(); paint(); persist();
    }
    function sortPins() {
        const v = pins(), rank = t => (!t.detail && v.includes(t.page) ? v.indexOf(t.page) : 999);
        const list = [...tabs.entries()].map((e, i) => [e, i]).sort((a, b) => rank(a[0][1]) - rank(b[0][1]) || a[1] - b[1]).map(x => x[0]);
        tabs.clear(); list.forEach(([k, t]) => tabs.set(k, t));
    }
    const closed = []; // нещодавно закриті — щоб повернути
    let menuEl = null;
    function hideMenu() { menuEl?.remove(); menuEl = null; }
    function showMenu(items, x, y, right) {
        hideMenu();
        const m = menuEl = document.createElement("div");
        m.className = "fw-tab-menu"; m.setAttribute("role", "menu");
        items.filter(Boolean).forEach(it => {
            if (it === "-") return m.append(document.createElement("hr"));
            const b = document.createElement("button");
            b.type = "button"; b.setAttribute("role", "menuitem"); b.disabled = !!it.off;
            if (it.cur) b.classList.add("is-current");
            const i = document.createElement("i"); i.className = it.icon || "bx"; const s = document.createElement("span"); s.textContent = it.text;
            b.append(i, s);
            b.addEventListener("click", () => { hideMenu(); it.run(); });
            m.append(b);
        });
        document.body.append(m);
        const w = m.offsetWidth, h = m.offsetHeight;
        m.style.left = Math.max(8, Math.min(right ? x - w : x, innerWidth - w - 8)) + "px";
        m.style.top = Math.max(8, Math.min(y, innerHeight - h - 8)) + "px";
        m.querySelector("button:not(:disabled)")?.focus();
    }
    document.addEventListener("mousedown", e => { if (menuEl && !menuEl.contains(e.target)) hideMenu(); });
    document.addEventListener("keydown", e => {
        if (!menuEl) return;
        if (e.key === "Escape") return hideMenu();
        if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
        e.preventDefault();
        const l = [...menuEl.querySelectorAll("button:not(:disabled)")], n = l.indexOf(document.activeElement);
        l[(n + (e.key === "ArrowDown" ? 1 : -1) + l.length) % l.length]?.focus();
    });
    window.addEventListener("blur", () => setTimeout(() => { if (document.activeElement?.tagName === "IFRAME") hideMenu(); }, 0));
    window.addEventListener("resize", hideMenu);
    function reloadTab(key) {
        const t = tabs.get(key);
        if (!t || locked || ended) return;
        if (t.edited && !confirm("У вкладці могли залишитися незбережені зміни. Оновити її?")) return;
        t.frame?.remove(); t.frame = null; t.ready = false; t.edited = false;
        if (key === active) activate(key, false); else paint();
    }
    // видимі вкладки по порядку: [ключ, група]
    const shownTabs = () => [...nav.querySelectorAll(".fw-worktab")].map(b => b._k);
    function closeMany(list) {
        list = list.filter(({ key }) => { const t = tabs.get(key); return t && !(isPinned(t.page) && !t.detail); });
        const keys = list.flatMap(({ key, g }) => g ? groupKeys(g) : [key]);
        const dirty = keys.filter(k => tabs.get(k)?.edited).length;
        if (dirty && !confirm(`Незбережені зміни можуть бути у вкладках: ${dirty}. Закрити їх?`)) return;
        keys.forEach(k => { const t = tabs.get(k); if (t) t.edited = false; });
        keys.sort((a, b) => (a === active) - (b === active)).forEach(k => closeTab(k));
    }
    function reopen() { const r = closed.pop(); if (r) openUrl(r); }
    function tabMenu(key, g, x, y) {
        const t = tabs.get(key); if (!t || locked || ended) return;
        const all = shownTabs(), i = all.findIndex(v => v.key === key), pin = isPinned(t.page) && !t.detail;
        showMenu([
            { text: "Оновити вкладку", icon: "bx bx-refresh", run: () => reloadTab(key) },
            t.detail ? null : { text: pin ? "Відкріпити" : "Закріпити", icon: "bx bx-pin", run: () => setPin(t.page, !pin) },
            "-",
            { text: "Закрити", icon: "bx bx-x", run: () => g ? closeGroup(g) : closeTab(key), off: key === "home.html" && tabs.size === 1 },
            { text: "Закрити інші", icon: "bx", run: () => { activate(key); closeMany(all.filter(v => v.key !== key)); }, off: all.length < 2 },
            { text: "Закрити праворуч", icon: "bx", run: () => closeMany(all.slice(i + 1)), off: i >= all.length - 1 },
            "-",
            { text: "Відновити закриту вкладку", icon: "bx bx-undo", run: reopen, off: !closed.length },
        ], x, y);
    }
    function listMenu(x, y) {
        showMenu([...shownTabs().map(({ key, label, icon }) => ({ text: label, icon, cur: key === active, run: () => activate(key) })),
            "-", { text: "Відновити закриту вкладку", icon: "bx bx-undo", run: reopen, off: !closed.length }], x, y, true);
    }
    function syncFrames() {
        stage.inert = locked || ended;
        stage.classList.toggle("fw-live-locked", locked || ended);
        for (const [key, t] of tabs) {
            if (!t.frame) continue;
            const visible = !locked && !ended && key === active;
            t.frame.classList.toggle("is-active", visible);
            t.frame.inert = !visible;
            t.frame.tabIndex = visible ? 0 : -1;
            t.frame.setAttribute("aria-hidden", String(!visible));
        }
    }
    function frameTab(win) {
        return [...tabs.values()].find(t => t.frame?.contentWindow === win);
    }
    // Сторінка у вкладці завжди свіжа після оновлення CRM: до адреси додається номер збірки
    // (<meta name="fura-build"> у workspace.html, ставить build-min.py). Інакше браузер до 10 хв
    // показував стару копію сторінки навіть після Cmd+Shift+R.
    const BUILD = document.querySelector('meta[name="fura-build"]')?.content || "";
    function withBuild(url) {
        if (!BUILD) return url;
        try { const u = new URL(url, root); u.searchParams.set("_b", BUILD); return u.href; } catch (_) { return url; }
    }
    function create(t) {
        if (t.frame || locked || ended) return;
        const f = document.createElement("iframe");
        f.className = "fw-live-frame";
        f.title = allowed.get(t.page).title;
        f.referrerPolicy = "same-origin";
        f.tabIndex = -1; f.inert = true; f.setAttribute("aria-hidden", "true");
        t.frame = f; t.ready = false;
        f.addEventListener("load", () => {
            if (ended || !tabs.has(t.key) || t.frame !== f) return;
            try {
                const href = f.contentWindow.location.href;
                if (href === "about:blank") return;
                const u = new URL(href);
                if (u.origin === root.origin && u.pathname === root.pathname + "login.html") { endSession(); return; }
                const got = route(href);
                if (!got || got.page !== t.page) {
                    // This is a fallback for programmatic navigation in browsers without Navigation API.
                    f.remove(); t.frame = null; t.ready = false;
                    if (active === t.key) {
                        if (got) openUrl(href);
                        else notice("Цю сторінку не можна відкрити у робочому просторі. Скористайтеся звичайним режимом FURA.", true);
                    }
                    return;
                }
                t.ready = true;
                if (active === t.key && !locked) notice("");
                whenPainted(f, () => { if (active === t.key && t.frame === f) skeleton(false); });
            } catch (_) {
                f.remove(); t.frame = null; t.ready = false;
                if (active === t.key) notice("Не вдалося відкрити сторінку. Виберіть вкладку ще раз.", true);
            }
        });
        f.src = withBuild(t.url);
        stage.append(f);
    }
    function activate(key, record = true) {
        if (!configured || locked || ended || !tabs.has(key)) return false;
        const t = tabs.get(key);
        if (record && key !== active) {
            trail = trail.slice(0, cursor + 1); trail.push(key); cursor = trail.length - 1;
        }
        active = key;
        t.used = Date.now();
        const g = groupOf(t);
        if (g) groupCur[g] = key;
        // Existing documents stay attached and retain DOM, scroll position, inputs, and listeners.
        if (!t.frame) create(t);
        sleepOld();
        syncFrames();
        notice("");
        skeleton(!t.ready);
        updateMenu(); paint(); persist();
        document.body.classList.remove("fura-menu-open");
        return true;
    }
    // Вкладки самі не закриваються. Коли їх багато — звужуються, повний список під кнопкою ⌄;
    // у пам'яті лишаються тільки LIVE_MAX останніх (див. sleepOld). Після TAB_HINT радимо закрити зайві.
    const TAB_HINT = 12;
    // Завантаження вкладки: замість крутилки — «скелет» сторінки (сірі рядки, що мерехтять),
    // поки сторінка не намалює свої дані. Перший — уже в workspace.html (видно одразу при оновленні).
    const SK_TPL = document.getElementById("fwSkeleton")?.outerHTML || "";
    function skeleton(on) {
        const stage = document.getElementById("fwLiveStage");
        let sk = document.getElementById("fwSkeleton");
        // поки скелет — сама сторінка схована (інакше крізь скелет просвічує напівготова сторінка)
        stage?.classList.toggle("fw-sk-on", !!on);
        if (on) {
            if (!sk && stage && SK_TPL) { stage.insertAdjacentHTML("beforeend", SK_TPL); sk = document.getElementById("fwSkeleton"); }
            sk?.classList.remove("is-out");
        } else if (sk && !sk.classList.contains("is-out")) {
            sk.classList.add("is-out");
            setTimeout(() => { if (sk.classList.contains("is-out")) sk.remove(); }, 320);
        }
    }
    // Сторінка «намалювалась»: є рядки таблиці/картки або вміст вищий за порожню шапку (не довше 4 с)
    function whenPainted(f, done) {
        const t0 = Date.now();
        const tick = () => {
            let ok = Date.now() - t0 > 4000;
            try {
                const d = f.contentDocument, m = d && d.querySelector(".main-content");
                if (d && (d.querySelector("tbody tr") || (m && m.querySelectorAll("*").length > 250))) ok = true;
            } catch (_) { ok = true; }
            if (ok) done(); else setTimeout(tick, 80);
        };
        tick();
    }
    // Швидкість: «живими» (зі сторінкою в пам'яті) лишаються 5 останніх вкладок. Старші — лише назва;
    // сторінка вивантажується і відкривається заново при кліку. Не чіпаємо активну, «Мої справи» і незбережені.
    const LIVE_MAX = 5;
    function sleepOld() {
        const live = [...tabs.values()].filter(t => t.frame).sort((a, b) => (b.used || 0) - (a.used || 0));
        live.slice(LIVE_MAX).forEach((t) => {
            if (t.key === active || t.key === "home.html" || t.edited) return;
            t.frame.remove(); t.frame = null; t.ready = false;
        });
    }
    function add(r) {
        if (tabs.has(r.key)) return true;
        tabs.set(r.key, { ...r, frame: null, ready: false, edited: false, crumbs: null, used: Date.now() });
        if (configured && active && tabs.size > TAB_HINT) tabsHint(tabs.size);
        return true;
    }
    // М'яке попередження: вкладок не обмежуємо, лише радимо закрити зайві (кожна — окрема сторінка в пам'яті).
    function tabsHint(n) {
        let el = document.getElementById("fwTabsHint");
        if (!el) {
            el = document.createElement("div"); el.id = "fwTabsHint"; el.setAttribute("role", "status");
            el.style.cssText = "position:fixed;right:18px;bottom:64px;z-index:2500;max-width:340px;padding:12px 14px;border-radius:10px;background:#17212b;color:#fff;font:500 13px/1.4 Inter,system-ui,sans-serif;box-shadow:0 8px 24px rgba(15,23,42,.25);border-left:3px solid #c9973a";
            document.body.append(el);
        }
        el.textContent = `Відкрито ${n} вкладок. Закрийте непотрібні — так FURA працюватиме швидше.`;
        el.hidden = false; clearTimeout(tabsHint._t); tabsHint._t = setTimeout(() => { el.hidden = true; }, 7000);
    }
    function openUrl(value) {
        if (!configured || locked || ended) return false;
        const r = route(value);
        if (!r) return false;
        if (r.filter && r.page === "requests.html") { // показник → відповідний фільтр у «Запитах»
            const w = tabs.get(r.key)?.ready ? tabs.get(r.key).frame?.contentWindow : null;
            if (w?.furaSetReqFilter) w.furaSetReqFilter(r.filter);
            else try { sessionStorage.setItem("fura_test_reqf", r.filter); } catch (_) {}
        }
        if (add(r)) activate(r.key);
        return true; // handled without full-document navigation
    }
    function closeTab(key) {
        const t = tabs.get(key);
        if (!t || locked || ended || (key === "home.html" && tabs.size === 1)) return;
        if (t.edited && !confirm("У вкладці могли залишитися незбережені зміни. Закрити її?")) return;
        const keys = [...tabs.keys()], index = keys.indexOf(key), wasActive = active === key;
        t.frame?.remove(); tabs.delete(key);
        closed.push(t.url); if (closed.length > 15) closed.shift();
        trail = trail.filter(v => v !== key); cursor = trail.lastIndexOf(active);
        if (!tabs.size) add(route("home.html"));
        if (wasActive) {
            active = null;
            const next = [...tabs.keys()][Math.min(index, tabs.size - 1)];
            activate(next);
        } else { paint(); persist(); }
    }
    function closeGroup(g) {
        const keys = groupKeys(g);
        if (keys.some(k => tabs.get(k)?.edited) && !confirm("У вкладці могли залишитися незбережені зміни. Закрити її?")) return;
        keys.forEach(k => { const t = tabs.get(k); if (t) t.edited = false; });
        // спершу неактивні, активну — останньою (так closeTab вибере сусідню вкладку)
        keys.sort((a, b) => (a === active) - (b === active)).forEach(k => closeTab(k));
    }
    function step(dir) {
        if (locked || ended) return;
        const n = cursor + dir;
        if (n >= 0 && n < trail.length && tabs.has(trail[n])) {
            cursor = n; activate(trail[n], false);
        }
    }
    function firstOpen() {
        if (!configured || !authUser || authUser !== owner || locked || ended || active) return;
        const requested = new URLSearchParams(location.search).get("section");
        // section may carry a record query (requests.html?open=…), e.g. after a redirect from a plain page
        const initial = (requested && route(requested)) || route("home.html");
        if (!initial) { notice("Немає доступних розділів."); return; }
        // Restored entries open lazily. Never preload all sections.
        if (initial.filter) try { sessionStorage.setItem("fura_test_reqf", initial.filter); } catch (_) {}
        for (const page of [...pins(), ...stored()]) add(route(page)); // порядок вкладок — як був
        add(initial);
        activate(initial.key);
    }
    function configure(userId, department, menu) {
        if (ended || !userId || !(menu instanceof Map) || !menu.has("home.html")) return;
        if (owner && owner !== userId) { endSession(); return; }
        if (configured) return;
        owner = userId; dept = department; allowed = new Map(menu);
        configured = true;
        const topbar = document.querySelector(".fura-topbar");
        if (!topbar) return;
        nav = document.createElement("nav");
        nav.className = "fw-worktabs"; nav.setAttribute("aria-label", "Відкриті розділи FURA");
        topbar.append(nav);
        nav.addEventListener("wheel", e => {
            if (nav.scrollWidth <= nav.clientWidth || Math.abs(e.deltaY) <= Math.abs(e.deltaX)) return;
            const before = nav.scrollLeft;
            nav.scrollLeft += e.deltaY * (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? nav.clientWidth : 1);
            if (nav.scrollLeft !== before) e.preventDefault();
        }, { passive: false });
        firstOpen();
    }
    function setLocked(value) {
        locked = !!value;
        if (locked) { if (document.activeElement?.tagName === "IFRAME") document.activeElement.blur(); }
        syncFrames();
        if (!locked) firstOpen();
    }
    function endSession() {
        if (ended) return;
        ended = true; locked = true;
        for (const t of tabs.values()) t.frame?.remove();
        tabs.clear(); syncFrames();
        try { sessionStorage.removeItem(STORE); } catch (_) {}
        location.replace("login.html");
    }
    function acceptChild(win) {
        try {
            const t = frameTab(win);
            return !!t && !ended && win.location.origin === root.origin && win.location.pathname === root.pathname + t.page;
        } catch (_) { return false; }
    }
    let lastChildActivity = 0;
    function childActivity(win) {
        if (!childActive(win) || Date.now() - lastChildActivity < 1000) return;
        lastChildActivity = Date.now();
        window.dispatchEvent(new Event("fura-workspace-activity"));
    }
    function childOpen(win, value) {
        if (!acceptChild(win) || locked || ended) return false;
        return openUrl(value);
    }
    function childActive(win) { return !locked && !ended && frameTab(win)?.key === active; }
    function childCrumbs(win, parts) {
        const t = frameTab(win);
        if (!t || !Array.isArray(parts)) return;
        t.crumbs = parts;
        if (t.key === active && !locked) window.furaSetCrumbs?.(parts);
    }
    function childEdited(win) { const t = frameTab(win); if (t && !t.edited) { t.edited = true; paint(); } }
    function childClean(win) { const t = frameTab(win); if (t && t.edited) { t.edited = false; paint(); } } // вікно з вводом закрили (зберегли чи скасували)
    function relay(name, args) {
        for (const t of tabs.values()) {
            try { if (t.frame && t.ready) t.frame.contentWindow[name]?.(...args); } catch (_) {}
        }
    }
    window.furaNbReload = () => relay("furaNbReload", []);
    window.furaOnRequestsChanged = (...args) => relay("furaOnRequestsChanged", args);
    window.furaOnRequestMessage = (...args) => relay("furaOnRequestMessage", args);
    window.FuraWorkspace = { configure, setLocked, acceptChild, childOpen, childActive, childCrumbs, childEdited, childClean, childActivity, openUrl, step,
        currentPage: () => tabs.get(active)?.page || "home.html", endSession };
    document.addEventListener("click", e => {
        if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
        const a = e.target.closest?.("a[href]");
        if (!a || a.hasAttribute("download") || (a.target && a.target !== "_self")) return;
        if (route(a.href) && (locked || ended)) { e.preventDefault(); return; }
        const grp = a.dataset.group;
        if (grp && configured && tabs.has(groupCur[grp])) { e.preventDefault(); activate(groupCur[grp]); return; }
        if (openUrl(a.href)) e.preventDefault();
    });
    window.navigation?.addEventListener("navigate", e => {
        if (!e.cancelable || e.destination.sameDocument || e.navigationType === "traverse" || e.hashChange || e.downloadRequest != null || !configured || locked || ended || !route(e.destination.url)) return;
        e.preventDefault(); openUrl(e.destination.url);
    });
    // The auth event callback is synchronous; it does not make Supabase calls.
    sbClient.auth.onAuthStateChange((event, session) => {
        if (event === "SIGNED_OUT" || (authUser && session?.user?.id !== authUser)) endSession();
    });
    sbClient.auth.getSession().then(({ data, error }) => {
        if (ended || error || !data?.session?.user?.id) { endSession(); return; }
        authUser = data.session.user.id;
        document.body.style.visibility = "visible";
        firstOpen();
    }).catch(() => endSession());
    // Запобіжник: якщо через рідкісний збіг у часі (вхід, PIN, меню готові в «незручному» порядку)
    // перша вкладка не відкрилась — пробуємо ще раз кожні 0,7 с упродовж 20 с.
    const firstOpenWatch = setInterval(() => { if (active || ended) { clearInterval(firstOpenWatch); return; } firstOpen(); }, 700);
    setTimeout(() => clearInterval(firstOpenWatch), 20000);
    // No access until both authenticated staff menu and existing PIN lock are ready.
    setTimeout(() => { if (!configured && !ended) notice("Не вдалося завантажити права доступу. Оновіть сторінку або відкрийте звичайну FURA TEST."); }, 15000);
})();
async function logout() {
    await sbClient.auth.signOut({ scope: "local" });
    window.FuraWorkspace.endSession();
}
function toggleSidebar() {
    document.body.classList.toggle("sidebar-collapsed");
    const icon = document.querySelector("#sidebarToggleBtn i");
    if (icon) { icon.classList.toggle("bx-chevron-left"); icon.classList.toggle("bx-chevron-right"); }
}

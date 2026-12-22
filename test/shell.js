/* ================================================================= *
 * FURA — СПІЛЬНА "ОБОЛОНКА" ВСІХ СТОРІНОК                             *
 * • бічне меню з групами (Робота / Довідники / Система)               *
 * • блок користувача внизу меню (ініціали, ім'я, ролі, вихід)          *
 * • верхня смуга: «FURA / Назва сторінки» + сьогоднішня дата           *
 * Меню тепер змінюється ТІЛЬКИ тут — в одному файлі.                   *
 * ================================================================= */

(function () {
    // Не малюємо оболонку, коли сторінка відкрита всередині іншої (вкладка «Трекінг» в угоді)
    let workspaceHost = null;
    try {
        if (window.parent !== window && window.parent === window.top && window.parent.FuraWorkspace?.acceptChild(window)) {
            workspaceHost = window.parent.FuraWorkspace;
        }
    } catch (_) {}
    if (workspaceHost) {
        document.documentElement.classList.add("fura-workspace-child");
        window.__furaWorkspaceChild = true;
        window.furaWorkspaceActive = () => workspaceHost.childActive(window);
        window.furaSetMailUnseen = n => window.parent.furaSetMailUnseen?.(n);
        window.furaPushEnable = (...args) => window.parent.furaPushEnable?.(...args);
        function follow(value) {
            try {
                const u = new URL(value, location.href);
                if (u.origin !== location.origin || u.href === location.href) return false;
                if (u.pathname === location.pathname && u.search === location.search) return false;
                return workspaceHost.childOpen(window, u.href);
            } catch (_) { return false; }
        }
        // Child-to-child navigation stays inside the host. Native anchors, external
        // links, downloads and each module's own click handlers are unchanged.
        document.addEventListener("click", e => {
            if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
            const a = e.target.closest?.("a[href]");
            if (!a || a.hasAttribute("download") || (a.target && a.target !== "_self")) return;
            if (follow(a.href)) e.preventDefault();
        });
        window.navigation?.addEventListener("navigate", e => {
            if (!e.cancelable || e.destination.sameDocument || e.navigationType === "traverse" || e.hashChange || e.downloadRequest != null) return;
            if (follow(e.destination.url)) e.preventDefault();
        });
        document.addEventListener("input", e => {
            if (e.target.closest?.("form,textarea,[contenteditable=true],[role=dialog],.modal")) workspaceHost.childEdited(window);
        }, true);
        ["pointerdown","keydown","scroll","mousemove"].forEach(type =>
            window.addEventListener(type, () => workspaceHost.childActivity(window), { passive:true,capture:true }));
    }
    if (window.top !== window.self && !workspaceHost) {
        document.documentElement.classList.add("fura-embed");
        // Картка перевізника у вікні поверх іншої сторінки (carrier-popup.js)
        if (new URLSearchParams(location.search).get("cpop") === "1") {
            document.documentElement.classList.add("fura-cpop");
            const css = document.createElement("link");
            css.rel = "stylesheet";
            css.href = "mobile.css?v=202612010915";
            document.head.appendChild(css);
            // Номер телефону → дзвінок / Viber / WhatsApp / Telegram — і в картці у вікні
            const pl = document.createElement("script");
            pl.src = "phone-links.js?v=202612010915";
            document.head.appendChild(pl);
            // Картка на телефоні: закріплена шапка «назва + ✕»
            const mc = document.createElement("script");
            mc.src = "mobile-card.js?v=1";
            document.head.appendChild(mc);
            // Посилання з картки на інші сторінки CRM відкриваємо в головному вікні, а не всередині картки
            document.addEventListener(
                "click",
                (e) => {
                    const a = e.target.closest && e.target.closest("a[href]");
                    if (!a || (a.target && a.target !== "_self")) return;
                    const href = a.getAttribute("href") || "";
                    if (!href || href.startsWith("#") || /^(tel|mailto|javascript):/i.test(href)) return;
                    const url = new URL(a.href, location.href);
                    if (url.origin !== location.origin) return;
                    e.preventDefault();
                    if (!window.top.FuraWorkspace?.openUrl(url.href)) window.top.location.href = url.href;
                },
                true,
            );
        }
        return;
    }

    /* ---------- Кнопка «Скинути фільтри» на сторінках з фільтрами ----------
     * На Блокноті, Черзі й Ларді вона вже є своя. Тут — для решти сторінок. */
    (function resetFiltersButton() {
        const PAGES = {
            "requests.html": { box: ".rq-topbar .rq-head-search", after: true, inputs: ["#requestsSearch"], fn: "resetAllFilters",
                has: () => { try { return Object.keys(activeFilters).length > 0 || fwReqFilter !== "all"; } catch (e) { return false; } } }, // eslint-disable-line no-undef
            "carriers.html": { box: ".carriers-tools", inputs: ["#searchInput"], fn: "resetCarriersFilters", has: () => typeof hasCarriersFilters === "function" && hasCarriersFilters() }, // eslint-disable-line no-undef
            "leads.html": { box: ".lead-filters", inputs: ["#leadsSearch", "#leadsTradeFilter", "#leadsCountryFilter", "#leadsSalesFilter", "#leadsTodayOnly"], fn: "furaColFiltersReset", has: () => !!window.furaColFiltersActive?.() },
            "deals.html": { box: ".lead-filters", inputs: ["#dealsSearch"] },
            "trips.html": { box: ".trips-filters", inputs: ["#tripsSearch"] },
            "clients.html": { box: ".lead-filters", inputs: ["#clientsSearch", "#clientsTradeFilter", "#clientsSalesFilter"], fn: "furaColFiltersReset", has: () => !!window.furaColFiltersActive?.() },
            "comms.html": { box: ".cm-filters", inputs: ["#cmSearch", "#cmChannel", "#cmStaff"] },
            "reports.html": { box: ".an-filters", inputs: ["#fSales", "#fLogist", "#fKind", "#fQ"] },
        };
        let page = (location.pathname.split("/").pop() || "home.html").toLowerCase();
        if (!page.includes(".")) page += ".html"; // Cloudflare скорочує адреси: «/home» = home.html
        const cfg = PAGES[page];
        if (!cfg) return;
        const els = () => (cfg.inputs || []).map((q) => document.querySelector(q)).filter(Boolean);
        const dirty = (el) => (el.type === "checkbox" ? el.checked : el.tagName === "SELECT" ? el.selectedIndex > 0 && el.value !== "" : !!el.value.trim());
        const hasAny = () => els().some(dirty) || !!(cfg.has && cfg.has());
        function reset() {
            els().forEach((el) => {
                if (!dirty(el)) return;
                if (el.type === "checkbox") el.checked = false; else if (el.tagName === "SELECT") el.selectedIndex = 0; else el.value = "";
                el.dispatchEvent(new Event("input", { bubbles: true }));
                el.dispatchEvent(new Event("change", { bubbles: true }));
            });
            if (cfg.fn && typeof window[cfg.fn] === "function") window[cfg.fn]();
            paint();
        }
        let btn = null;
        // Пошук і фільтри запам'ятовуються між заходами — тож показуємо це помітно: золота кнопка
        // «Активні фільтри · скинути» і золота рамка навколо заповненого поля, щоб не дивуватись «чому так мало».
        if (!document.getElementById("furaDirtyCss")) {
            const st = document.createElement("style");
            st.id = "furaDirtyCss";
            st.textContent = ".fura-dirty{outline:2px solid #d6b36a!important;outline-offset:1px;background:#fffaf0!important}" +
                "html[data-theme='dark'] .fura-dirty{background:#2a2414!important}" +
                ".fura-reset-filters.on{background:#d6b36a!important;border-color:#d6b36a!important;color:#17212b!important;font-weight:700}";
            document.head.appendChild(st);
        }
        function paint() {
            if (!btn) return;
            const on = hasAny();
            btn.classList.toggle("on", on);
            const label = btn.querySelector("span");
            if (label) label.textContent = on ? " Активні фільтри · скинути" : " Скинути фільтри";
            els().forEach((el) => el.classList.toggle("fura-dirty", el.type !== "checkbox" && dirty(el)));
        }
        function mount() {
            if (btn?.isConnected) return;
            const box = document.querySelector(cfg.box);
            if (!box) return;
            btn = document.createElement("button");
            btn.type = "button";
            btn.className = "fura-reset-filters";
            btn.title = "Скинути всі фільтри й пошук";
            btn.innerHTML = "<i class='bx bx-filter-alt'></i><span> Скинути фільтри</span>";
            btn.addEventListener("click", reset);
            if (cfg.after) box.after(btn); else box.appendChild(btn);
            paint();
        }
        // Швидкість: замість перевірки кожні 0,8 с — лише коли щось змінилося (ввід, вибір, нові елементи на сторінці)
        let raf = 0;
        const tick = () => { if (raf) return; raf = requestAnimationFrame(() => { raf = 0; mount(); paint(); }); };
        const start = () => {
            mount();
            ["input", "change", "click"].forEach((t) => document.addEventListener(t, () => setTimeout(tick, 0), true));
            new MutationObserver(() => { if (!btn?.isConnected) tick(); }).observe(document.body, { childList: true, subtree: true });
            setInterval(() => { if (!document.hidden) tick(); }, 5000); // поле заповнила сама сторінка (збережений пошук)
        };
        if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start); else start();
    })();

    /* ---------- Посилання на профіль у Lardi — завжди через кабінет (/log/user/…) ----------
     * Стара адреса lardi-trans.com/user/ID показує «Нет доступа», навіть коли ви увійшли в Lardi;
     * адреса кабінету lardi-trans.com/log/user/ID відкриває профіль одразу. Виправляємо перед переходом. */
    (function fixLardiLinks() {
        const RX = /^https?:\/\/(?:www\.)?lardi-trans\.(?:com|ua)\/(?:(?:uk|ru|en|pl)\/)?user\/(\d+)\/?(.*)$/i;
        const fix = (e) => {
            const a = e.target.closest?.("a[href]");
            if (!a) return;
            const m = a.href.match(RX);
            if (m) a.href = `https://lardi-trans.com/log/user/${m[1]}/${m[2] || ""}`;
        };
        document.addEventListener("pointerdown", fix, true);
        document.addEventListener("keydown", (e) => { if (e.key === "Enter") fix(e); }, true);
        document.addEventListener("click", fix, true);
        // Виділяли текст у вікні й відпустили мишку на темному тлі навколо — це не «клік повз», вікно не закриваємо
        let downAt = null;
        document.addEventListener("mousedown", (e) => { downAt = e.target; }, true);
        document.addEventListener("click", (e) => {
            const t = e.target, d = downAt;
            downAt = null;
            if (!d || d === t || !(t instanceof Element) || !t.contains(d)) return;
            if (t.matches('.modal-overlay, [class*="overlay"], [class*="Overlay"], [id$="Overlay"], .fura-cpop, [class*="backdrop"]')) {
                e.stopImmediatePropagation();
                e.preventDefault();
            }
        }, true);
        // Усі посилання на Lardi відкриваються в ОДНІЙ вкладці «Lardi»: наступне посилання просто оновлює її, а не плодить нові.
        // Cmd/Ctrl/Shift + клік — як завжди, нова вкладка.
        document.addEventListener("click", (e) => {
            if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
            const a = e.target.closest?.("a[href]");
            if (!a || a.hasAttribute("download") || !/^https?:\/\/(?:www\.)?lardi-trans\.(?:com|ua)\//i.test(a.href)) return;
            e.preventDefault();
            const w = window.open(a.href, "fura_lardi");
            try { w?.focus(); } catch (_) { /* */ }
        });
    })();

    /* ---------- Згорнуте бічне меню пам'ятаємо між оновленнями й сторінками ---------- */
    (function rememberSidebar() {
        if (workspaceHost) return;
        const KEY = "furaTestSidebarCollapsed";
        const syncIcon = () => {
            const collapsed = document.body.classList.contains("sidebar-collapsed");
            document.querySelectorAll("#sidebarToggleBtn i, .sidebar-toggle-btn i").forEach((i) => {
                i.classList.toggle("bx-chevron-left", !collapsed);
                i.classList.toggle("bx-chevron-right", collapsed);
            });
        };
        let saved = false;
        try { saved = localStorage.getItem(KEY) === "1"; } catch (e) { /* без збереження */ }
        if (saved) document.body.classList.add("sidebar-collapsed");
        syncIcon();
        // кнопка на кожній сторінці лише перемикає клас — ловимо зміну й запам'ятовуємо
        // Згорнуте меню: навели мишку — розгортається у власному місці, прибрали — згортається
        let peekT = 0;
        let inside = false;

        const peek = (on) => {
            return; // FURA TEST: меню розгортається лише кнопкою й зсуває вміст — не перекриває верхню панель
            clearTimeout(peekT);
            peekT = setTimeout(() => {
                const sidebar = document.querySelector(".fura-sidebar");
                if (!sidebar) return;

                if (on && (!inside ||
                    !document.body.classList.contains("sidebar-collapsed"))) return;

                sidebar.classList.toggle("sb-peek", on);
            }, on ? 180 : 280);
        };

        document.addEventListener("mouseover", (e) => {
            if (matchMedia("(max-width: 900px)").matches) return;

            const next = !!e.target.closest?.(
                ".fura-sidebar, #sidebarToggleBtn, .sidebar-toggle-btn"
            );

            if (next === inside) return;
            inside = next;
            peek(next);
        }, true);

        document.documentElement.addEventListener("mouseleave", () => {
            inside = false;
            peek(false);
        });

        document.addEventListener("click", (e) => {
            if (e.target.closest?.(
                ".fura-sidebar a, #sidebarToggleBtn, .sidebar-toggle-btn"
            )) {
                clearTimeout(peekT);
                document.querySelector(".fura-sidebar")?.classList.remove("sb-peek");
            }
        }, true);

        new MutationObserver(() => {
            const collapsed = document.body.classList.contains("sidebar-collapsed");
            try { localStorage.setItem(KEY, collapsed ? "1" : "0"); } catch (e) { /* без збереження */ }
        }).observe(document.body, { attributes: true, attributeFilter: ["class"] });
    })();

    // Меню за ролями (загальний план): кожна роль бачить лише своє; керівник, адмін і розробник — усе.
    const BOSS = ["head", "admin", "dev"];
    const MENU = [
        {
            group: "Робота",
            items: [
                { href: "home.html", icon: "bx-home-alt", label: "Мої справи" },
                { href: "reports.html", icon: "bx-bar-chart-alt-2", label: "Підсумки" },
                { href: "rop.html", icon: "bx-crown", label: "РОП", only: ["head", "admin", "dev"] },
                { href: "dispatch.html", icon: "bx-bolt-circle", label: "Автопідбір", only: BOSS },
                { href: "requests.html", icon: "bx-list-ul", label: "Запити" },
                { href: "notebook.html", icon: "bx-notepad", label: "Блокнот", only: ["logist", ...BOSS] },
                { href: "deals.html", icon: "bx-file", label: "Угоди" },
                // «Контейнери» — лише в меню контейнерного відділу (CONT_MENU); в авто-відділі не потрібні (17.12)
                // «Ринок» (17.12) — один пункт замість Черги, Радару й Ларді; перемикач розділів — угорі сторінки
                { href: "echerha.html", icon: "bx-line-chart", label: "Ринок", group: "market", only: ["logist", ...BOSS] },
                { href: "mail.html", icon: "bx-mail-send", label: "Пошта" },
                // «Пошук клієнтів» (колишні «AI-продажі») — тепер у групі «База» для Sales
                // { href: "comms.html", icon: "bx-chat", label: "Переписка", only: ["head", "admin"] }, // поки канали не підключено — лише керівнику; потім прибрати only  // сховано з меню до підключення (аудит, 13.12)
            ],
        },
        {
            group: "Довідники",
            items: [
                { href: "clients.html", icon: "bx-buildings", label: "Клієнти", only: ["sales", ...BOSS] },
                { href: "leads.html", icon: "bx-briefcase-alt-2", label: "Ліди", only: ["sales", ...BOSS] },
                { href: "sales-agent.html", icon: "bx-search-alt", label: "Пошук клієнтів", only: ["sales", ...BOSS] },
                { href: "carriers.html", icon: "bx-group", label: "Перевізники", only: ["logist", ...BOSS] },
            ],
        },
        {
            group: "Система",
            items: [
                { href: "staff.html", icon: "bx-id-card", label: "Співробітники" },
                { href: "guide.html", icon: "bx-help-circle", label: "Як працювати" },
            ],
        },
    ];

    // Розділи «Ринку»: один пункт меню, усередині — перемикач (порядок = порядок кнопок)
    const MARKET = [
        { href: "echerha.html", icon: "bx-time-five", label: "Черга" },
        { href: "forecast.html", icon: "bx-radar", label: "Радар", only: ["dev"] },
        { href: "lardi.html", icon: "bx-package", label: "Ларді · Вантажі" },
        { href: "lardi-trucks.html", icon: "bxs-truck", label: "Ларді · Авто" },
    ];
    window.FURA_MARKET_PAGES = MARKET.map((m) => m.href);

    // Рідко потрібні розділи — у меню профілю (клік на своє ім'я внизу), а не в загальному списку
    const PROFILE_LINKS = [
        { href: "staff.html", icon: "bx-id-card", label: "Співробітники" },
        { href: "guide.html", icon: "bx-help-circle", label: "Як працювати" },
    ];
    const PROFILE_PAGES = PROFILE_LINKS.map((p) => p.href);

    // Меню КОНТЕЙНЕРНОГО відділу (поки бачить лише «Розробник» — перемикач унизу меню).
    // Без Перевізників і Черги — їм не потрібні.
    const CONT_MENU = [
        {
            group: "Контейнерний відділ",
            items: [
                { href: "home.html", icon: "bx-home-alt", label: "Мої справи" },
                { href: "reports.html", icon: "bx-bar-chart-alt-2", label: "Підсумки" },
                { href: "containers.html", icon: "bx-cube", label: "Контейнери" },
                { href: "requests.html", icon: "bx-list-ul", label: "Запити" },
                { href: "mail.html", icon: "bx-mail-send", label: "Пошта" },
            ],
        },
        {
            group: "Клієнти і ліди",
            items: [
                { href: "clients.html", icon: "bx-buildings", label: "Клієнти" },
                { href: "leads.html", icon: "bx-briefcase-alt-2", label: "Ліди" },
            ],
        },
        {
            group: "Система",
            items: [
                { href: "staff.html", icon: "bx-id-card", label: "Співробітники" },
                { href: "guide.html", icon: "bx-help-circle", label: "Як працювати" },
            ],
        },
    ];
    // Режим «Контейнерний відділ»: увімкнений перемикачем і лише для ролі «Розробник»
    function cachedRoles() {
        try { return JSON.parse(sessionStorage.getItem("fura_test_me") || "null")?.roles || []; } catch (e) { return []; }
    }
    // Відділ людини: роль «cont» (Контейнерний відділ) у Співробітниках.
    // Перемикатися між відділами можуть: Розробник, а також керівник/адмін із позначкою контейнерного відділу (напр. комерційний директор обох відділів).
    // Керівник контейнерного відділу (Контейнерний + Керівник) бачить ЛИШЕ свій відділ — без перемикача.
    // Перемикаються: Розробник і керівники авто-відділу (напр. комерційний директор обох відділів — роль «Керівник» без «Контейнерний»).
    const canSwitchDept = (r) => r.includes("dev") || (!r.includes("cont") && (r.includes("head") || r.includes("admin")));
    function deptMode(roles) {
        const r = roles || cachedRoles();
        const mine = r.includes("cont") ? "cont" : "";
        if (!canSwitchDept(r)) return mine;
        let v = "";
        try { v = localStorage.getItem("fura_test_dept") || ""; } catch (e) { /* без пам'яті */ }
        return v === "cont" ? "cont" : v === "auto" ? "" : mine;
    }
    let builtDept = "";
    // Для сторінок (Головна, Підсумки): у якому відділі зараз людина — "cont" або ""
    window.furaDept = (roles) => deptMode(roles);

    // Логотип FURA (той самий, що logo.svg), але в помаранчевому квадраті
    const LOGO_SVG = `<svg viewBox="0 0 64 64" width="40" height="40" aria-hidden="true" class="fl-svg">
        <defs>
            <linearGradient id="furaLg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fff3c4"/><stop offset=".35" stop-color="#e9c46a"/><stop offset=".7" stop-color="#c9973a"/><stop offset="1" stop-color="#8f6a1f"/></linearGradient>
            <linearGradient id="furaGloss" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".5"/><stop offset=".5" stop-color="#fff" stop-opacity="0"/></linearGradient>
            <linearGradient id="furaBody" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#4a5355"/><stop offset="1" stop-color="#2b3133"/></linearGradient>
        </defs>
        <rect width="64" height="64" rx="14" fill="url(#furaLg)"/>
        <rect width="64" height="64" rx="14" fill="url(#furaGloss)"/>
        <g class="fl-speed" fill="none" stroke="#3a4244" stroke-width="3" stroke-linecap="round" opacity="0.7"><path d="M5 22h6"/><path d="M3 29h8"/><path d="M6 36h5"/></g>
        <g class="fl-truck">
            <rect x="14" y="16" width="27" height="22" rx="3" fill="url(#furaBody)"/>
            <rect x="15" y="17" width="25" height="5" rx="2" fill="#fff" opacity=".14"/>
            <path d="M43 22h7.6a2 2 0 0 1 1.6 .8l5.3 7a2 2 0 0 1 .5 1.3V36a2 2 0 0 1-2 2H43z" fill="url(#furaBody)"/>
            <path d="M46 25.5h4.3l3.6 4.8H46z" fill="#f0cd78"/>
        </g>
        <g class="fl-wheel" style="transform-origin:21px 41px"><circle cx="21" cy="41" r="4.6" fill="#e9c46a" stroke="#2b3133" stroke-width="3"/><path d="M21 37.6v6.8M17.6 41h6.8" stroke="#2b3133" stroke-width="1.3"/></g>
        <g class="fl-wheel" style="transform-origin:34px 41px"><circle cx="34" cy="41" r="4.6" fill="#e9c46a" stroke="#2b3133" stroke-width="3"/><path d="M34 37.6v6.8M30.6 41h6.8" stroke="#2b3133" stroke-width="1.3"/></g>
        <g class="fl-wheel" style="transform-origin:50px 41px"><circle cx="50" cy="41" r="4.6" fill="#e9c46a" stroke="#2b3133" stroke-width="3"/><path d="M50 37.6v6.8M46.6 41h6.8" stroke="#2b3133" stroke-width="1.3"/></g>
        <path class="fl-road" d="M10 52h44" stroke="#3a4244" stroke-width="3" stroke-linecap="round" stroke-dasharray="7 5" opacity="0.7"/>
    </svg>`;

    // Своя іконка «Черга»: квадратик з літерою «Ч» (колір — як у тексту пункту меню)
    const ICONS = {
        cherga: `<svg class="fura-nav-svg" viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
            <rect x="2.5" y="2.5" width="19" height="19" rx="5" fill="none" stroke="currentColor" stroke-width="2"/>
            <path d="M8.5 7v4.2a2.6 2.6 0 0 0 2.6 2.6H15.5M15.5 7v10" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>
        </svg>`,
    };

    const ROLE_LABELS = { admin: "Адмін", head: "Керівник", sales: "Sales", logist: "Логіст", dev: "Розробник", cont: "Контейнери" };

    const esc = (s) =>
        String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#039;" })[c]);

    function currentPage() {
        if (window.FuraWorkspace) return window.FuraWorkspace.currentPage();
        let f = (location.pathname.split("/").pop() || "home.html").toLowerCase();
        if (!f.includes(".")) f += ".html";
        return f || "carriers.html";
    }

    function buildSidebar() {
        const aside = document.querySelector("aside.sidebar");
        if (!aside) return null;
        const page = currentPage();
        let activeLabel = "";
        builtDept = deptMode();
        // V4: reorganize the existing entries only. Keep every role restriction.
        const items = MENU.flatMap(g => g.items);
        const byKey = key => items.find(it => (it.href || it.key) === key);
        const grouped = [
            ["Робота", ["home.html","requests.html","notebook.html","deals.html","mail.html","containers.html"]],
            ["База", ["leads.html","clients.html","sales-agent.html","carriers.html"]],
            ["Ринок", ["echerha.html","dispatch.html"]],
            ["Аналітика", ["reports.html","rop.html"]],
        ].map(([group, keys]) => ({group, items:keys.map(byKey).filter(Boolean)}));
        // Do not silently lose a future menu item.
        const remainder=items.filter(it=>!grouped.some(g=>g.items.includes(it)) && !PROFILE_PAGES.includes(it.href));
        if(remainder.length) grouped.push({group:"Інше",items:remainder});
        const MENU_NOW = (builtDept === "cont" ? CONT_MENU : grouped).filter((g) => g.group !== "Система");
        const groups = MENU_NOW.map((g) => {
            const links = g.items
                .map((it) => {
                    // Пункт з підпунктами (напр. «Ларді» → «Вантажі», «Авто»): клік розгортає список
                    if (it.children) {
                        const child = it.children.find((c) => c.href === page);
                        if (child) activeLabel = `${it.label} · ${child.label}`;
                        let open = !!child;
                        try { open = open || localStorage.getItem("fura_test_nav_open_v4_" + it.key) === "1"; } catch (e) { /* без пам'яті */ }
                        const subs = it.children.map((c) =>
                            `<a href="${c.href}" class="fura-nav-item fura-nav-subitem${c.href === page ? " active" : ""}" title="${c.label}"><i class="bx ${c.icon}"></i><span>${c.label}</span></a>`).join("");
                        return `<div class="fura-nav-branch${open ? " open" : ""}${child ? " has-active" : ""}" data-branch="${it.key}">
                            <a href="#" class="fura-nav-item fura-nav-parent" data-branch-toggle="${it.key}" title="${it.label}"><i class="bx ${it.icon}"></i><span>${it.label}</span><i class="bx bx-chevron-down fura-nav-caret"></i></a>
                            <div class="fura-nav-sub">${subs}</div></div>`;
                    }
                    if (it.group) {
                        const subs = MARKET.filter((m) => m.href);
                        const cur = subs.find((m) => m.href === page);
                        if (cur) activeLabel = cur.label;
                        const hidden = subs.map((m) => `<a href="${m.href}" class="fura-nav-item fura-nav-groupsub" style="display:none !important"${m.only ? ` data-only="${m.only.join(",")}" hidden` : ""} tabindex="-1" aria-hidden="true"><i class="bx ${m.icon}"></i><span>${m.label}</span></a>`).join("");
                        return `<a href="${it.href}" class="fura-nav-item${cur ? " active" : ""}" data-group="${it.group}"${it.only ? ` data-only="${it.only.join(",")}" hidden` : ""} title="${it.label}: Черга, Радар, Ларді"><i class="bx ${it.icon}"></i><span>${it.label}</span></a>${hidden}`;
                    }
                    const active = it.href === page;
                    if (active) activeLabel = it.label;
                    if (it.href === "#shlyah") {
                        return `<a href="#" class="fura-nav-item" data-shlyah="1" title="${it.label}"><i class="bx ${it.icon}"></i><span>${it.label}</span></a>`;
                    }
                    const ico = it.svg ? ICONS[it.svg] : `<i class="bx ${it.icon}"></i>`;
                    // Пункти лише для певних ролей — сховані, доки fillUser() не дізнається ролі
                    const only = it.only ? ` data-only="${it.only.join(",")}" hidden` : "";
                    return `<a href="${it.href}" class="fura-nav-item${active ? " active" : ""}"${only} title="${it.label}">${ico}<span>${it.label}</span></a>`;
                })
                .join("");
            // Групи «Довідники» і «Система» за замовчуванням згорнуті; клік по назві — розгорнути/згорнути (пам'ятаємо)
            // Компактне меню (17.12): замість назви групи — тонка лінія; групи не згортаються
            return `<div class="fura-nav-group" data-grp="${g.group}" aria-label="${g.group}">${links}</div>`;
        }).join("");

        aside.classList.add("fura-sidebar");
        aside.classList.toggle("fura-dept-cont", builtDept === "cont");
        const homeHref = "home.html";
        aside.innerHTML = `
            <a href="${homeHref}" class="fura-brand" title="Головна сторінка">
                <span class="fura-brand-icon">${LOGO_SVG}</span>
                <span class="fura-brand-name">FURA</span>
                ${builtDept === "cont" ? `<span class="fura-dept-tag">Контейнери</span>` : ""}
            </a>
            <nav class="fura-nav">${groups}</nav>
            <div class="fura-user-menu" id="furaUserMenu" hidden role="menu">
                ${PROFILE_LINKS.map((p) => `<a href="${p.href}" class="fura-nav-item fura-um-item${p.href === page ? " active" : ""}" role="menuitem" title="${p.label}"><i class="bx ${p.icon}"></i><span>${p.label}</span></a>`).join("")}
                <button type="button" class="fura-dept-sw fura-um-item" hidden role="menuitem" title="Подивитися FURA очима іншого відділу (бачите лише ви)">
                    <i class="bx bx-transfer-alt"></i><span>${builtDept === "cont" ? "Перейти в Авто-відділ" : "Контейнерний відділ"}</span>
                </button>
                <button type="button" class="fura-logout fura-um-item" role="menuitem" title="Вийти"><i class="bx bx-log-out"></i><span>Вийти</span></button>
            </div>
            <div class="fura-user" id="furaUser" role="button" tabindex="0" aria-haspopup="menu" title="Профіль: Співробітники, Як працювати, Вийти">
                <span class="fura-avatar">…</span>
                <span class="fura-user-text">
                    <span class="fura-user-name">&nbsp;</span>
                    <span class="fura-user-roles">&nbsp;</span>
                </span>
                <i class="bx bx-chevron-up fura-user-caret"></i>
            </div>`;

        // Меню профілю: відкривається над рядком користувача (у згорнутому меню — праворуч від аватарки)
        // меню профілю живе в <body>, щоб бокова панель його не обрізала
        document.querySelectorAll("body > #furaUserMenu").forEach((x) => x.remove());
        const um = aside.querySelector("#furaUserMenu"), ubox = aside.querySelector("#furaUser");
        document.body.append(um);
        const umClose = () => { um.hidden = true; ubox.classList.remove("open"); };
        const umToggle = () => {
            if (!um.hidden) return umClose();
            const r = ubox.getBoundingClientRect();
            um.style.left = Math.round(r.left + 6) + "px";
            um.style.bottom = Math.round(window.innerHeight - r.top + 6) + "px";
            um.hidden = false; ubox.classList.add("open");
        };
        ubox.addEventListener("click", (e) => { e.stopPropagation(); umToggle(); });
        ubox.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); umToggle(); } });
        um.addEventListener("click", (e) => { if (e.target.closest(".fura-um-item")) setTimeout(umClose, 0); });
        document.addEventListener("click", (e) => { if (!um.hidden && !um.contains(e.target)) umClose(); });
        document.addEventListener("keydown", (e) => { if (e.key === "Escape" && !um.hidden) umClose(); });
        aside.querySelectorAll("[data-branch-toggle]").forEach((a) => a.addEventListener("click", (e) => {
            e.preventDefault();
            const br = a.closest(".fura-nav-branch");
            const open = br.classList.toggle("open");
            try { localStorage.setItem("fura_test_nav_open_v4_" + br.dataset.branch, open ? "1" : "0"); } catch (err) { /* без пам'яті */ }
        }));
        aside.querySelector("[data-shlyah]")?.addEventListener("click", (e) => {
            e.preventDefault();
            if (typeof openShlyahModal === "function") openShlyahModal();
            else window.open("https://shlyah.dsbt.gov.ua/lc.html", "_blank", "noopener");
        });
        um.querySelector(".fura-dept-sw").addEventListener("click", () => {
            const toCont = builtDept !== "cont";
            try { localStorage.setItem("fura_test_dept", toCont ? "cont" : "auto"); sessionStorage.removeItem("fura_test_sb_v5"); } catch (e) { /* без пам'яті */ }
            location.href = window.FuraWorkspace ? "workspace.html" : "home.html";
        });
        um.querySelector(".fura-logout").addEventListener("click", () => {
            forgetWorkspace();
            if (typeof logout === "function") logout();
        });
        return activeLabel;
    }

    // Перемикач «Черга | Радар | Ларді · Вантажі | Ларді · Авто» угорі кожної сторінки Ринку
    function mountMarketSwitch() {
        const page = (location.pathname.split("/").pop() || "").toLowerCase();
        if (!MARKET.some((m) => m.href === page)) return;
        const main = document.querySelector("main.main-content");
        if (!main || main.querySelector(".fura-market-sw")) return;
        const roles = cachedRoles();
        const bar = document.createElement("nav");
        bar.className = "fura-market-sw";
        bar.setAttribute("aria-label", "Розділи ринку");
        bar.innerHTML = MARKET.map((m) => `<a href="${m.href}" class="fura-market-item${m.href === page ? " active" : ""}"${m.only ? ` data-only="${m.only.join(",")}"` : ""}${m.only && !m.only.some((r) => roles.includes(r)) ? " hidden" : ""}${m.href === page ? ' aria-current="page"' : ""}><i class="bx ${m.icon}"></i><span>${m.label}</span></a>`).join("");
        const top = main.querySelector(":scope > .fura-topbar");
        if (top) top.after(bar); else main.prepend(bar);
    }

    function buildTopbar(activeLabel) {
        const main = document.querySelector("main.main-content");
        if (!main || main.querySelector(".fura-topbar")) return;
        const bar = document.createElement("div");
        bar.className = "fura-topbar";
        const dateText = new Date().toLocaleDateString("uk-UA", { weekday: "long", day: "numeric", month: "long" });
        bar.innerHTML = `
            <div class="fura-left">
                <button type="button" class="fura-burger" id="furaBurger" aria-label="Меню"><i class="bx bx-menu"></i></button>
                <div class="fura-nav-arrows">
                    <button type="button" id="furaBack" title="Назад">←</button>
                    <button type="button" id="furaFwd" title="Вперед">→</button>
                </div>
                <div class="fura-crumbs" id="furaCrumbs"></div>
            </div>
            <a class="fura-tr-btn${/translate(\.html)?$/.test(location.pathname) ? " on" : ""}" href="translate.html" title="Перекладач: текст, фото або PDF" aria-label="Перекладач"><i class="bx bx-globe"></i></a>
            <a href="home.html" class="fw-day-pill" title="Перейти до моїх справ"><span class="fw-day-dot"></span> Мій день <i class="bx bx-chevron-right"></i></a>
            <div class="fura-theme-sw" role="radiogroup" aria-label="Тема оформлення">
                <button type="button" data-theme-set="light" role="radio" title="Світла тема"><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg></button>
                <button type="button" data-theme-set="system" role="radio" title="Як у системі (macOS)"><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8M12 16v4"/></svg></button>
                <button type="button" data-theme-set="dark" role="radio" title="Темна тема"><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/></svg></button>
                <button type="button" data-theme-set="karpaty" role="radio" title="Тема «Карпати» — скло на пейзажі"><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 19l6-9 4 5 3-4 5 8z"/><circle cx="17" cy="6" r="2"/></svg></button>
            </div>
            <button type="button" class="fura-compact-btn" title="Компактні таблиці — більше рядків на екрані"><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M4 6h16M4 10h16M4 14h16M4 18h16"/></svg></button>
            <div class="fura-date" title="${esc(dateText)}" aria-label="${esc(dateText)}"><i class="bx bx-calendar"></i> ${esc(dateText)}</div>`;
        main.prepend(bar);
        // Перемикач теми: ☀ світла · 🖥 як у системі · ☾ темна
        const paintTheme = () => {
            const m = window.furaTheme?.().mode || "light";
            bar.querySelectorAll("[data-theme-set]").forEach((x) => { const on = x.dataset.themeSet === m; x.classList.toggle("on", on); x.setAttribute("aria-checked", String(on)); });
        };
        bar.querySelectorAll("[data-theme-set]").forEach((x) => x.addEventListener("click", () => { window.furaSetTheme?.(x.dataset.themeSet); paintTheme(); }));
        document.addEventListener("fura-theme", paintTheme);
        paintTheme();
        // Компактні таблиці: вмикається для всієї CRM (усі вкладки) і запам'ятовується
        const cBtn = bar.querySelector(".fura-compact-btn");
        const paintCompact = () => cBtn?.classList.toggle("on", document.documentElement.classList.contains("fura-compact"));
        cBtn?.addEventListener("click", () => { window.furaSetCompact?.(!document.documentElement.classList.contains("fura-compact")); paintCompact(); });
        addEventListener("storage", (e) => { if (e.key === "fura_test_density2") paintCompact(); });
        paintCompact();
        // 🌐 тримаємо поруч із дзвіночком (пошук і дзвіночок додаються пізніше)
        const placeTr = () => {
            const tr = bar.querySelector(".fura-tr-btn");
            const anchor = bar.querySelector(".fura-bell") || bar.querySelector(".fura-date");
            if (tr && anchor && tr.nextElementSibling !== anchor) anchor.before(tr);
        };
        new MutationObserver(placeTr).observe(bar, { childList: true });
        // Стрілки «назад / вперед» — як у браузері, тільки всередині CRM
        bar.querySelector("#furaBack").addEventListener("click", () => {
            if (window.FuraWorkspace) return window.FuraWorkspace.step(-1);
            // відкрили одразу на цій сторінці (з іконки, сповіщення, посилання) — «назад» веде на Головну
            if (history.length > 1) history.back();
            else location.href = "home.html";
        });
        bar.querySelector("#furaFwd").addEventListener("click", () => window.FuraWorkspace ? window.FuraWorkspace.step(1) : history.forward());
        const nav = window.navigation;
        const sync = () => {
            if (window.FuraWorkspace || !nav || typeof nav.canGoBack !== "boolean") return;
            bar.querySelector("#furaBack").disabled = !nav.canGoBack;
            bar.querySelector("#furaFwd").disabled = !nav.canGoForward;
        };
        sync();
        nav?.addEventListener?.("currententrychange", sync);
        // Сторінка могла вже попросити свої «крихти» (напр. № угоди) раніше, ніж з'явилася смуга
        setCrumbs(pendingCrumbs || [activeLabel || document.title.replace(/^FURA\s*—\s*/, "")]);
    }

    /* FURA TEST V8 — browser-like workspace history (sections, not live documents).
       Only verified menu entries. No database calls and no stored message/record IDs. */
    const WORKSPACE_KEY = "fura_test_workspace_v8";
    function forgetWorkspace() {
        try { sessionStorage.removeItem(WORKSPACE_KEY); } catch (_) { /* no storage */ }
    }
    function mountWorkspaceTabs(owner, dept) {
        if (!owner) return;
        const topbar = document.querySelector("main.main-content > .fura-topbar");
        if (!topbar) return;
        const allowed = new Map();
        document.querySelectorAll(".fura-nav .fura-nav-item[href], .fura-user-menu .fura-nav-item[href]").forEach(a => {
            const page = a.getAttribute("href");
            if (a.hidden || !/^[a-z][a-z0-9-]*\.html$/.test(page || "")) return;
            const label = a.querySelector("span")?.textContent?.trim();
            if (!label) return;
            const branch = a.closest(".fura-nav-branch");
            const title = branch ? (branch.querySelector(".fura-nav-parent span")?.textContent + " · " + label) : label;
            allowed.set(page, { title, icon: a.querySelector("i.bx")?.className || "bx bx-grid-alt" });
        });
        if (topbar.querySelector('a[href="translate.html"]')) allowed.set("translate.html", { title: "Перекладач", icon: "bx bx-globe" });
        if (!allowed.has("home.html")) return;
        if (window.FuraWorkspace) { window.FuraWorkspace.configure(owner, dept, allowed); return; }
        const page = currentPage();
        const key = { owner, dept };
        const read = () => {
            try {
                const data = JSON.parse(sessionStorage.getItem(WORKSPACE_KEY) || "null");
                if (data?.owner === owner && data?.dept === dept && Array.isArray(data.paths)) return data.paths;
            } catch (_) { /* malformed or unavailable storage */ }
            return [];
        };
        const clean = paths => [...new Set(paths.filter(p => typeof p === "string" && allowed.has(p)))];
        let paths = clean(read());
        if (allowed.has(page) && !paths.includes(page)) paths.push(page);
        if (!paths.length) paths.push("home.html");
        const save = () => {
            try { sessionStorage.setItem(WORKSPACE_KEY, JSON.stringify({ ...key, paths })); } catch (_) { /* tabs work for this page */ }
        };
        let nav = topbar.querySelector(".fw-worktabs");
        if (!nav) {
            nav = document.createElement("nav");
            nav.className = "fw-worktabs";
            nav.setAttribute("aria-label", "Відкриті розділи FURA");
            topbar.append(nav);
            // A mouse wheel can scroll the tab strip when it runs out of room.
            nav.addEventListener("wheel", e => {
                if (nav.scrollWidth <= nav.clientWidth || Math.abs(e.deltaX) >= Math.abs(e.deltaY)) return;
                const before = nav.scrollLeft;
                nav.scrollLeft += e.deltaY * (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? nav.clientWidth : 1);
                if (nav.scrollLeft !== before) e.preventDefault();
            }, { passive: false });
        }
        function render() {
            const scroll = nav.scrollLeft;
            nav.replaceChildren();
            for (const path of paths) {
                const item = allowed.get(path);
                const tab = document.createElement("div");
                tab.className = "fw-worktab" + (path === page ? " is-current" : "");
                const link = document.createElement("a");
                link.className = "fw-worktab-link";
                link.href = path;
                link.title = item.title;
                const icon = document.createElement("i");
                icon.className = item.icon;
                icon.setAttribute("aria-hidden", "true");
                const title = document.createElement("span");
                title.textContent = item.title;
                link.append(icon, title);
                if (path === page) link.setAttribute("aria-current", "page");
                link.addEventListener("click", e => {
                    if (path === page && !e.ctrlKey && !e.metaKey && !e.shiftKey && !e.altKey) e.preventDefault();
                });
                const close = document.createElement("button");
                close.type = "button";
                close.className = "fw-worktab-close";
                close.title = "Закрити: " + item.title;
                close.setAttribute("aria-label", close.title);
                close.textContent = "×";
                close.disabled = paths.length === 1 && path === "home.html";
                close.addEventListener("click", () => {
                    const i = paths.indexOf(path);
                    if (i < 0 || close.disabled) return;
                    paths = paths.filter(p => p !== path);
                    if (!paths.length) paths.push("home.html");
                    save();
                    if (path === page) {
                        location.assign(paths[Math.min(i, paths.length - 1)]);
                        return;
                    }
                    render();
                    nav.querySelector(".is-current .fw-worktab-link")?.focus({ preventScroll: true });
                });
                tab.append(link, close);
                nav.append(tab);
            }
            nav.scrollLeft = scroll;
            const active = nav.querySelector(".is-current");
            if (active) {
                const a = active.getBoundingClientRect(), n = nav.getBoundingClientRect();
                if (a.left < n.left) nav.scrollLeft += a.left - n.left - 4;
                else if (a.right > n.right) nav.scrollLeft += a.right - n.right + 4;
            }
        }
        save();
        render();
        // Back/forward cache may restore an old document; reread the current list.
        window.addEventListener("pageshow", e => {
            if (!e.persisted) return;
            const stored = read();
            if (!stored.length) { nav.remove(); return; }
            paths = clean(stored);
            if (allowed.has(page) && !paths.includes(page)) paths.push(page);
            if (!paths.length) paths.push("home.html");
            save(); render();
        });
    }

    // Сторінки можуть змінити «хлібні крихти»: furaSetCrumbs([{label, href}, "№ 15"])
    let pendingCrumbs = null;
    function setCrumbs(parts) {
        const box = document.getElementById("furaCrumbs");
        if (!box) {
            pendingCrumbs = parts;
            return;
        }
        // Сторінка розділу: «FURA / Угоди»; всередині запису: «Угоди / № 3908»
        const own = parts.map((p) => (typeof p === "string" ? { label: p } : p));
        box.dataset.detail = String(own.length > 1);
        const list = own.length > 1 ? own : [{ label: "FURA", href: "home.html" }, ...own];
        box.innerHTML = list
            .map((p, i) =>
                i === list.length - 1
                    ? `<b>${esc(p.label)}</b>`
                    : p.href
                      ? `<a href="${esc(p.href)}">${esc(p.label)}</a>`
                      : `<span>${esc(p.label)}</span>`,
            )
            .join(`<span class="fura-sep">/</span>`);
    }
    window.furaSetCrumbs = workspaceHost ? parts => workspaceHost.childCrumbs(window, parts) : setCrumbs;

    // Показати користувача й пункти меню одразу з пам'яті вкладки (без «блимання» при переході між сторінками)
    function applyUser(box, name, roles) {
        const initials = String(name || "")
            .split(/\s+/)
            .filter(Boolean)
            .slice(0, 2)
            .map((w) => w[0])
            .join("")
            .toUpperCase();
        box.querySelector(".fura-avatar").textContent = initials || "?";
        box.querySelector(".fura-user-name").textContent = name || "";
        box.querySelector(".fura-user-name").title = name || "";
        box.querySelector(".fura-user-roles").textContent = roles.map((r) => ROLE_LABELS[r] || r).join(" · ") || "—";
        document.querySelectorAll(".fura-nav-item[data-only], .fura-market-item[data-only]").forEach((a) => {
            a.hidden = !a.dataset.only.split(",").some((r) => roles.includes(r));
        });
        // група, де для цієї ролі не лишилось жодного пункту, — ховаємо (без зайвої лінії-розділювача)
        document.querySelectorAll(".fura-nav-group").forEach((g) => {
            g.hidden = !g.querySelector(".fura-nav-item:not([hidden]):not(.fura-nav-groupsub)");
        });
        const sw = document.querySelector(".fura-dept-sw");
        if (sw) sw.hidden = !canSwitchDept(roles);
    }
    // Ролі вже точно відомі: якщо меню побудоване не для того відділу — перебудувати
    function syncDept(name, roles) {
        const want = deptMode(roles);
        if (want === builtDept) return;
        const label = buildSidebar.call(null, roles);
        const box = document.getElementById("furaUser");
        if (box) applyUser(box, name, roles);
        paintNavBadges?.();
        return label;
    }

    async function fillUser() {
        const box = document.getElementById("furaUser");
        if (!box || typeof sbClient === "undefined") return;
        try {
            const c = JSON.parse(sessionStorage.getItem("fura_test_me") || "null");
            if (c && c.name) applyUser(box, c.name, c.roles || []);
        } catch (e) { /* немає кешу */ }
        try {
            const {
                data: { session },
            } = await sbClient.auth.getSession();
            if (!session) return;
            const email = (session.user?.email || "").toLowerCase();
            // у головному вікні — завжди свіжі дані (перевірка «активний»), сторінки беруть їх звідси
            const { data } = await window.furaStaffMe(email, { fresh: !!window.FuraWorkspace && window.top === window });
            const me = data?.[0];
            const name = me?.full_name || email;
            const roles = Array.isArray(me?.roles) && me.roles.length ? me.roles : me?.role ? [me.role] : [];
            applyUser(box, name, roles);
            try { sessionStorage.setItem("fura_test_me", JSON.stringify({ name, roles })); } catch (e) { /* без кешу */ }
            syncDept(name, roles);
            if (window.FuraWorkspace && (!me || !me.active)) { window.FuraWorkspace.endSession(); return; }
            if (me && session.user?.id) mountWorkspaceTabs(session.user.id, builtDept);
        } catch (e) {
            console.warn("FURA shell:", e);
        }
    }

    // AI-помічник — кнопка «Помічник» на кожній сторінці CRM (assistant.js).
    // Потрібен платний ключ ШІ (ANTHROPIC_API_KEY у Supabase). Коли буде — поставте true.
    const ASSISTANT_ENABLED = false;

    function addScript(src) {
        return new Promise((resolve) => {
            const s = document.createElement("script");
            s.src = src;
            s.onload = s.onerror = resolve;
            document.body.appendChild(s);
        });
    }

    // Без ключа — безкоштовний «Помічник»: пошук перевізників звичайними словами (helper.js)
    async function loadAssistant() {
        if (document.querySelector("[data-fura-assistant]")) return;
        const mark = document.createElement("meta");
        mark.dataset.furaAssistant = "1";
        document.head.appendChild(mark);
        if (ASSISTANT_ENABLED) return addScript("assistant.js?v=202610192330");
        // carrier-search.js був потрібен лише «Помічнику»
        // «Помічник» (кнопка внизу справа) вимкнено на прохання — helper.js не завантажуємо
    }

    // Телефон: меню виїжджає зліва по кнопці ☰
    function setupMobileMenu() {
        const css = document.createElement("link");
        css.rel = "stylesheet";
        css.href = "mobile.css?v=202612010915";
        document.head.appendChild(css);
        addScript("mobile-ux.js?v=202612010915");
        addScript("mobile-kit.js?v=20261221s1");

        const backdrop = document.createElement("div");
        backdrop.className = "fura-menu-backdrop";
        document.body.appendChild(backdrop);
        const open = (on) => document.body.classList.toggle("fura-menu-open", on);
        document.getElementById("furaBurger")?.addEventListener("click", () => open(true));
        backdrop.addEventListener("click", () => open(false));
        document.querySelector("aside.sidebar")?.addEventListener("click", (e) => {
            if (e.target.closest("a:not([data-branch-toggle])")) open(false);
        });
        document.addEventListener("keydown", (e) => {
            if (e.key === "Escape") open(false);
        });
    }

    // Телефон: таблиці показуємо картками — кожній клітинці підпис з шапки колонки
    function labelTables() {
        document.querySelectorAll(".table-card table").forEach((table) => {
            const ths = table.querySelectorAll("thead tr:first-child > th");
            if (!ths.length) return;
            const labels = [];
            ths.forEach((th) => {
                const c = th.cloneNode(true);
                c.querySelectorAll(".fura-col-hide, .fura-col-resize, button").forEach((x) => x.remove());
                const t = c.textContent.replace(/[×✕]/g, "").replace(/\s+/g, " ").trim();
                for (let i = 0; i < (th.colSpan || 1); i++) labels.push(t);
            });
            table.querySelectorAll("tbody tr").forEach((tr) => {
                [...tr.children].forEach((td, i) => {
                    if (td.colSpan > 1) {
                        td.classList.add("m-full");
                        return;
                    }
                    const l = labels[i] || "";
                    if (td.dataset.label !== l) td.dataset.label = l;
                    const txt = td.textContent.replace(/\s+/g, " ").trim();
                    const empty = (txt === "" || txt === "—" || txt === "-") && !td.querySelector("img, button, a, input, select, i.bx");
                    td.classList.toggle("m-empty", empty);
                });
            });
        });
    }

    function watchTables() {
        let t = null;
        const run = () => {
            clearTimeout(t);
            t = setTimeout(labelTables, 60);
        };
        new MutationObserver(run).observe(document.body, { childList: true, subtree: true });
        run();
    }

    // Вікна (форми) закриваються кліком по темному фону ТІЛЬКИ якщо і натиснули, і відпустили
    // мишку на фоні. Раніше: виділяєш текст у полі, відпускаєш мишку за межами вікна —
    // і форма закривалась разом з усім введеним.
    let downOnOverlay = null;
    window.addEventListener(
        "pointerdown",
        (e) => {
            downOnOverlay = e.target.classList?.contains("modal-overlay") ? e.target : null;
        },
        true,
    );
    window.addEventListener(
        "click",
        (e) => {
            const t = e.target;
            if (t.classList?.contains("modal-overlay") && downOnOverlay !== t) {
                e.stopImmediatePropagation();
                e.preventDefault();
            }
            downOnOverlay = null;
        },
        true,
    );

    // Вхід у CRM не протерміновується «тихо»: коли комп'ютер прокинувся або повернулись на вкладку,
    // одразу оновлюємо пропуск (інакше запити падають з «JWT expired»)
    function keepSessionFresh() {
        const client = () => (typeof sbClient !== "undefined" ? sbClient : null);
        let busy = false;
        const refresh = async () => {
            const c = client();
            if (!c || busy || document.visibilityState === "hidden") return;
            busy = true;
            try {
                const { data } = await c.auth.getSession(); // протермінований — оновить сам
                const exp = data?.session?.expires_at;
                if (exp && exp * 1000 - Date.now() < 5 * 60 * 1000) await c.auth.refreshSession();
            } catch (e) {
                console.warn("FURA session:", e);
            } finally {
                busy = false;
            }
        };
        document.addEventListener("visibilitychange", refresh);
        window.addEventListener("focus", refresh);
        window.addEventListener("online", refresh);
        setInterval(refresh, 4 * 60 * 1000);
    }

    // Годинник комп'ютера відстає/поспішає (неправильний часовий пояс) — тоді вхід «протерміновується»
    // щогодини з «JWT expired». Порівнюємо з часом сервера й попереджаємо.
    async function checkClock() {
        try {
            const t0 = Date.now();
            const res = await fetch(location.href.split("#")[0], { method: "HEAD", cache: "no-store" });
            const server = Date.parse(res.headers.get("date") || "");
            if (!server) return;
            const skew = Math.round((t0 + (Date.now() - t0) / 2 - server) / 60000);
            if (Math.abs(skew) < 3) return;
            const bar = document.createElement("div");
            bar.style.cssText = "position:fixed;left:50%;top:12px;transform:translateX(-50%);z-index:2147483002;background:#b91c1c;color:#fff;padding:10px 16px;border-radius:10px;font:600 14px/1.35 system-ui,sans-serif;max-width:calc(100% - 24px);box-shadow:0 10px 30px rgba(0,0,0,.25)";
            bar.textContent = `⚠ Годинник цього комп'ютера ${skew > 0 ? "поспішає" : "відстає"} на ~${Math.abs(skew)} хв. Через це CRM може «викидати» з помилкою JWT expired. Увімкніть «Встановлювати час автоматично» й часовий пояс (UTC+02:00) Київ.`;
            bar.addEventListener("click", () => bar.remove());
            document.body.appendChild(bar);
        } catch (e) { /* без перевірки */ }
    }

    // Меню зліва пам'ятає, де було прокручене, — при переході на іншу сторінку не стрибає вгору
    function keepSidebarScroll() {
        const nav = document.querySelector(".fura-nav");
        if (!nav) return;
        try { nav.scrollTop = Number(sessionStorage.getItem("fura_test_nav_scroll") || 0); } catch (e) { /* ні */ }
        addEventListener("pagehide", () => {
            try { sessionStorage.setItem("fura_test_nav_scroll", String(nav.scrollTop)); } catch (e) { /* ні */ }
            // Готове меню — у пам'ять вкладки: наступна сторінка покаже його миттєво, ще до завантаження решти
            try { sessionStorage.setItem("fura_test_sb_v5", document.querySelector("aside.sidebar")?.innerHTML || ""); } catch (e) { /* ні */ }
        });
    }

    // Сторінки FURA підвантажуються заздалегідь, коли наводите мишку на пункт меню, — перехід майже миттєвий
    function prefetchPages() {
        if (window.top !== window.self) return;
        if (!(HTMLScriptElement.supports && HTMLScriptElement.supports("speculationrules"))) return;
        const s = document.createElement("script");
        s.type = "speculationrules";
        s.textContent = JSON.stringify({
            prefetch: [{ where: { and: [{ href_matches: "*.html" }, { selector_matches: ".fura-nav-item" }] }, eagerness: "moderate" }],
        });
        document.head.appendChild(s);
    }

    /* ---------- Лічильники в меню: непрочитані листи (Пошта), запити, що чекають на вас (Запити) ---------- */
    const NAV_BADGES = (() => { try { return JSON.parse(sessionStorage.getItem("fura_test_nav_badges") || "{}") || {}; } catch (e) { return {}; } })();
    function paintNavBadges() {
        document.querySelectorAll("aside.sidebar .fura-nav-item[href]").forEach((a) => {
            if (!a.title) a.title = a.querySelector("span")?.textContent.trim() || ""; // підказка, коли меню згорнуте до значків
            const href = a.getAttribute("href");
            // червоний — чекає на вас; зелений (лише «Запити») — ви відповіли, чекаємо Sales
            [["", "red"], ["|green", "green"]].forEach(([suf, cls]) => {
                const n = Number(NAV_BADGES[href + suf]) || 0;
                let b = a.querySelector(`.fura-nav-badge.nb-${cls}`);
                if (!n) { b?.remove(); return; }
                if (!b) {
                    b = document.createElement("b"); b.className = `fura-nav-badge nb-${cls}`;
                    if (cls === "red" && a.querySelector(".nb-green")) a.querySelector(".nb-green").before(b); else a.appendChild(b);
                }
                b.textContent = n > 99 ? "99+" : String(n);
                b.title = cls === "green" ? `${n} — є прорахунок, чекаємо відповіді Sales` : href === "requests.html" ? `${n} — чекають на вашу відповідь` : "";
            });
            const red = a.querySelector(".nb-red"), green = a.querySelector(".nb-green");
            if (red || green) a.setAttribute("data-badge", (red || green).textContent); else a.removeAttribute("data-badge");
        });
    }
    window.furaNavBadge = (href, n) => {
        if (workspaceHost) return window.parent.furaNavBadge?.(href,n);
        n = Math.max(0, Number(n) || 0);
        if ((NAV_BADGES[href] || 0) === n) return;
        NAV_BADGES[href] = n;
        try { sessionStorage.setItem("fura_test_nav_badges", JSON.stringify(NAV_BADGES)); } catch (e) { /* без пам'яті */ }
        paintNavBadges();
    };

    function init() {
        if (!window.furaCarrierPopup) addScript("carrier-popup.js?v=20261216-v10");
        mountMarketSwitch(); // і у звичайному режимі, і у вкладці робочого простору
        if (!workspaceHost) {
            keepSessionFresh();
            checkClock();
            const label = buildSidebar();
            paintNavBadges();
            keepSidebarScroll();
            buildTopbar(label);
            if (!window.FuraWorkspace) prefetchPages();
            setupMobileMenu();
            fillUser();
            loadAssistant();
        } else {
            const css = document.createElement("link");
            css.rel = "stylesheet"; css.href = "mobile.css?v=202612010915";
            document.head.appendChild(css);
            addScript("mobile-ux.js?v=202612010915");
        }
        watchTables();
        addScript("mobile-card.js?v=1");
        // Номер телефону → дзвінок / Viber / WhatsApp / Telegram (phone-links.js)
        addScript("phone-links.js?v=202612010915");
        // Платні ШІ-функції (Claude API) — поки ВИМКНЕНО, щоб не витрачати кошти.
        // Щоб увімкнути назад: AI_PAID_OFF = false.
        const AI_PAID_OFF = true;
        if (AI_PAID_OFF) {
            // ховаємо: «Т Текст» (розпізнавання PDF/фото) і «Перекласти» лист
            const st = document.createElement("style");
            st.textContent = '.mk-ocr-btn, [data-mr="tr"] { display: none !important; }';
            document.head.appendChild(st);
        } else {
            // ✨ Помічник тексту в полях для листів і повідомлень (ai-writer.js)
            addScript("ai-writer.js?v=202612010915");
        }
        // Один пошук на всю CRM у верхній смузі (global-search.js)
        if (window.top === window.self) {
            addScript("global-search.js?v=202612010915");
            // Фурик (персонаж внизу справа) вимкнено на прохання — furik.js не завантажуємо
            // «Зараз у FURA» — хто з колег онлайн (presence.js)
            addScript("presence.js?v=20261221m1");
            // Сповіщення: обрана (★) машина з «Черги» пройшла кордон (watch-notify.js)
            addScript("watch-notify.js?v=202610251500");
            // Нові листи на пошті → сповіщення (mail-watch.js)
            addScript("mail-watch.js?v=202612010915");
        }
    }

    /* ---------- Вікна закриваються лише хрестиком ---------- *
     * Клік / дотик по затемненому фону довкола вікна більше нічого не закриває,
     * а жест «назад» на трекпаді не дає випадково піти зі сторінки з відкритим вікном. */
    function isBackdrop(el) {
        if (!el || el === document.body || el === document.documentElement || el.nodeType !== 1) return false;
        if (!el.children.length) return false;
        const cs = getComputedStyle(el);
        if (cs.position !== "fixed") return false;
        const r = el.getBoundingClientRect();
        return r.width >= innerWidth * 0.9 && r.height >= innerHeight * 0.9;
    }
    ["mousedown", "click", "pointerdown", "touchstart"].forEach((type) =>
        document.addEventListener(type, (e) => {
            if (isBackdrop(e.target)) { e.stopImmediatePropagation(); if (type === "click") e.preventDefault(); }
        }, { capture: true, passive: false }));
    function modalOpen() {
        return [...document.querySelectorAll('[class*="overlay"], [class*="modal"], [role="dialog"], .fura-cpop, .sa-pv')].some((el) => {
            if (!isBackdrop(el)) return false;
            const cs = getComputedStyle(el);
            return cs.display !== "none" && cs.visibility !== "hidden" && Number(cs.opacity) > 0.05;
        });
    }
    // «Назад» (стрілка FURA, кнопка/жест телефона чи трекпада), поки відкрите вікно, — нічого не закриває і не йде зі сторінки:
    // вікно закривається тільки хрестиком. Без вікна «назад» — рівно на один крок.
    let guarded = false, skipPop = false;
    // Чи ви щось вписали у відкритому вікні (лише ваш ввід, не програмний). Закрили вікно — скидається.
    let typed = false;
    document.addEventListener("input", (e) => { if (e.isTrusted && modalOpen()) typed = true; }, true);
    document.addEventListener("change", (e) => { if (e.isTrusted && modalOpen()) typed = true; }, true);
    function syncGuard() {
        const open = modalOpen();
        if (!open && typed) { typed = false; try { window.__furaWorkspaceChild && window.parent.FuraWorkspace?.childClean?.(window); } catch (_) { /* */ } }
        if (open && !guarded) { guarded = true; try { history.pushState({ ...(history.state || {}), furaGuard: 1 }, ""); } catch (_) { /* */ } }
        else if (!open && guarded) { guarded = false; if (history.state?.furaGuard) { skipPop = true; history.back(); } }
    }
    // Швидкість: замість перевірки кожні 0,4 с — коли на сторінці змінились класи/стилі (відкрилось чи закрилось вікно)
    let guardRaf = 0;
    new MutationObserver(() => {
        if (guardRaf) return;
        guardRaf = requestAnimationFrame(() => { guardRaf = 0; syncGuard(); });
    }).observe(document.documentElement, { subtree: true, childList: true, attributes: true, attributeFilter: ["class", "style", "hidden"] });
    document.addEventListener("click", () => setTimeout(syncGuard, 60), true);
    addEventListener("popstate", (e) => {
        if (skipPop) { skipPop = false; e.stopImmediatePropagation(); return; }
        if (guarded && modalOpen()) { // натиснули «назад» з відкритим вікном — лишаємось
            e.stopImmediatePropagation();
            try { history.pushState({ ...(history.state || {}), furaGuard: 1 }, ""); } catch (_) { /* */ }
        }
    });
    // жест «назад» / перезавантаження з відкритим вікном — спершу питаємо
    // Але якщо ви самі натиснули посилання чи кнопку (перейти до перевізників, відкрити картку…) — не питаємо.
    let lastClick = 0;
    document.addEventListener("pointerdown", () => { lastClick = Date.now(); }, true);
    document.addEventListener("keydown", (e) => { if (e.key === "Enter") lastClick = Date.now(); }, true);
    addEventListener("beforeunload", (e) => {
        if (Date.now() - lastClick < 2500) return;
        // питаємо лише коли у відкритому вікні справді щось вписали (просто відкрита картка — не питаємо)
        if (typed && modalOpen()) { e.preventDefault(); e.returnValue = ""; }
    });
    try {
        document.documentElement.style.overscrollBehaviorX = "none";
        document.addEventListener("DOMContentLoaded", () => (document.body.style.overscrollBehaviorX = "none"));
    } catch (_) { /* старий браузер */ }

    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
    else init();
})();

/* ТЕСТОВА КОПІЯ FURA (папка /test/): помітна смужка зверху — щоб не сплутати з робочою */
(function () {
    if (window.__furaWorkspaceChild || window.top !== window.self || !/\/test\//.test(location.pathname)) return; // лише у головному вікні, не в картці-вікні
    const add = () => {
        if (document.getElementById("furaTestBar")) return;
        const b = document.createElement("div");
        b.id = "furaTestBar";
        b.textContent = "🧪 ТЕСТ";
        b.title = "Тестова копія FURA — дані справжні, перевіряйте обережно";
        const link = document.createElement("a");
        const target = new URL(location.href);
        target.pathname = target.pathname.replace("/test/", "/");
        if (window.FuraWorkspace) { target.pathname = target.pathname.replace(/workspace\.html$/, "home.html"); target.search = ""; }
        target.hash = "";
        link.href = target.href;
        link.textContent = "відкрити робочу версію";
        link.style.cssText = "color:#7a3d06;background:#fff;text-decoration:none;padding:4px 10px;border-radius:999px;font-weight:700;margin-left:8px;white-space:nowrap";
        b.appendChild(link);
        b.style.cssText = "position:fixed;left:50%;transform:translateX(-50%);bottom:8px;z-index:99999;background:#b45309;color:#fff;font:600 13px/1.3 system-ui;padding:4px 4px 4px 12px;border-radius:999px;box-shadow:0 4px 14px rgba(0,0,0,.25);max-width:94vw;display:inline-flex;align-items:center;white-space:nowrap";
        document.body.appendChild(b);
        // Комп'ютер: маленька мітка «ТЕСТ» біля логотипа (раніше смужка внизу закривала таблиці)
        if (!matchMedia("(max-width: 900px)").matches) {
            b.remove();
            const put = () => {
                const side = document.querySelector(".fura-sidebar");
                if (!side || side.querySelector(".fura-test-chip")) return;
                const c = document.createElement("a");
                c.className = "fura-test-chip"; c.textContent = "ТЕСТ"; c.href = target.href; c.target = "_blank"; c.rel = "noopener";
                c.title = "Тестова версія FURA: дані справжні, перевіряйте обережно. Натисніть, щоб відкрити робочу CRM";
                side.appendChild(c);
            };
            put();
            new MutationObserver(put).observe(document.body, { childList: true, subtree: true });
            return;
        }
        // Телефон: не заважати роботі — лише маленький значок 🧪 у лівому верхньому куті;
        // натиснули — розгортається з кнопкою «відкрити робочу версію», за 5 с згортається знову.
        if (matchMedia("(max-width: 900px)").matches) {
            const label = b.firstChild; // текст «🧪 ТЕСТ»
            let timer = 0;
            const fold = () => {
                b.dataset.folded = "1"; label.textContent = "🧪"; link.style.display = "none";
                b.style.cssText = "position:fixed;left:10px;top:calc(env(safe-area-inset-top,0px) + 10px);z-index:99999;background:#b45309;color:#fff;font:600 14px/1 system-ui;width:30px;height:30px;border-radius:50%;display:grid;place-items:center;box-shadow:0 3px 10px rgba(0,0,0,.25);opacity:.85;cursor:pointer";
            };
            const unfold = () => {
                delete b.dataset.folded; label.textContent = "🧪 ТЕСТ"; link.style.display = "";
                b.style.cssText = "position:fixed;left:10px;top:calc(env(safe-area-inset-top,0px) + 10px);z-index:99999;background:#b45309;color:#fff;font:600 13px/1.3 system-ui;padding:4px 4px 4px 12px;border-radius:999px;box-shadow:0 4px 14px rgba(0,0,0,.25);display:inline-flex;align-items:center;white-space:nowrap";
                clearTimeout(timer); timer = setTimeout(fold, 5000);
            };
            b.addEventListener("click", (e) => { if (b.dataset.folded) { e.preventDefault(); unfold(); } });
            fold();
        }
    };
    if (document.body) add(); else document.addEventListener("DOMContentLoaded", add);
    // кеш файлів (sw.js) — лише в тестовій копії, поки перевіряємо
    if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});
})();

/* Прокрутка, якщо сторінка її «загубила»: у вкладці робочого простору .main-content обрізає зайве
 * (overflow: hidden) — для сторінок, де всередині немає власної прокрутки (РОП, Автопідбір…),
 * вміст нижче екрана був недосяжний. Вмикаємо прокрутку самої сторінки лише там, де це потрібно. */
(function () {
    if (window.top === window.self) return;
    const fix = () => {
        const m = document.querySelector(".main-content");
        if (!m) return;
        const cs = getComputedStyle(m);
        if (cs.overflowY !== "hidden" && !m.classList.contains("fura-scroll-fix")) return;
        const over = m.scrollHeight - m.clientHeight > 8;
        const inner = [...m.querySelectorAll("*")].some((e) => e.clientHeight > 150 && e.scrollHeight > e.clientHeight + 4 &&
            /(auto|scroll)/.test(getComputedStyle(e).overflowY));
        const need = over && !inner;
        if (need !== m.classList.contains("fura-scroll-fix")) {
            m.classList.toggle("fura-scroll-fix", need);
            m.style.overflowY = need ? "auto" : "";
        }
    };
    let t = 0;
    const later = () => { clearTimeout(t); t = setTimeout(fix, 300); };
    addEventListener("load", later);
    addEventListener("resize", later);
    const start = () => new MutationObserver(later).observe(document.body, { childList: true, subtree: true });
    if (document.body) start(); else document.addEventListener("DOMContentLoaded", start);
})();

/* Етап 8 · Немає інтернету — помітне повідомлення (лише в головному вікні, щоб не дублювалось у вкладках) */
(() => {
    if (window.top !== window) return;
    let bar = null;
    const show = (off) => {
        if (off && !bar) {
            bar = document.createElement("div");
            bar.id = "furaOffline";
            bar.setAttribute("role", "alert");
            bar.style.cssText = "position:fixed;left:50%;top:12px;transform:translateX(-50%);z-index:3000;max-width:min(92vw,520px);padding:10px 16px;border-radius:12px;background:#7f1d1d;color:#fff;font:600 13.5px/1.4 Onest,Inter,system-ui,sans-serif;box-shadow:0 8px 24px rgba(0,0,0,.25);text-align:center";
            bar.textContent = "Немає інтернету. Дані можуть бути не свіжі, а нові зміни не збережуться — зачекайте, доки зв'язок повернеться.";
            document.body.appendChild(bar);
        } else if (!off && bar) {
            bar.textContent = "Зв'язок відновлено ✓";
            bar.style.background = "#166534";
            const b = bar; bar = null;
            setTimeout(() => b.remove(), 2500);
        }
    };
    addEventListener("offline", () => show(true));
    addEventListener("online", () => show(false));
    const init = () => { if (navigator.onLine === false) show(true); };
    if (document.body) init(); else document.addEventListener("DOMContentLoaded", init);
})();

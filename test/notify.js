/* ================================================================= *
 * FURA — СПОВІЩЕННЯ В CRM (спливаюче вікно збоку + звук)            *
 *                                                                    *
 *  • логісту:  новий запит / вам надіслали запит                     *
 *  • Sales:    логіст відповів на ваш запит                          *
 *  • логісту:  Sales обрав ваш варіант                               *
 *                                                                    *
 * Підключається на кожній сторінці ПІСЛЯ основного скрипта:          *
 *   <script src="notify.js"></script>                                *
 * ================================================================= */

(function () {
    // Сторінка відкрита всередині іншої (вкладка «Трекінг» в угоді) — тут не потрібно
    if (window.top !== window.self) return;

    // sbClient вже створений основним скриптом сторінки
    const client = typeof sbClient !== "undefined" ? sbClient : null;
    if (!client) {
        console.warn("FURA сповіщення: не знайдено sbClient — notify.js має стояти ПІСЛЯ основного скрипта сторінки");
        return;
    }

    const STATUS_CHOSEN = "В роботі";
    let me = null; // запис зі staff для поточного користувача
    const known = new Map(); // id запиту → { logists, answers, status }
    let unread = 0;
    const baseTitle = document.title;

    /* ---------------- Стилі (щоб не чіпати style.css) ---------------- */
    const css = `
    .fura-toasts { position: fixed; right: 20px; bottom: 20px; z-index: 99999;
        display: flex; flex-direction: column-reverse; gap: 10px; width: 360px; max-width: calc(100vw - 32px); }
    .fura-toast { display: flex; gap: 12px; padding: 14px 14px 14px 16px; background: #ffffff;
        border-radius: 12px; border-left: 5px solid #f59e0b; cursor: pointer;
        box-shadow: 0 10px 30px rgba(15, 23, 42, 0.18), 0 2px 6px rgba(15, 23, 42, 0.08);
        animation: fura-toast-in 0.25s ease-out; font-family: inherit; }
    .fura-toast.answer { border-left-color: #10b981; }
    .fura-toast.chosen { border-left-color: #2563eb; }
    .fura-toast.chat { border-left-color: #8b5cf6; }
    .fura-toast-icon { font-size: 26px; line-height: 1; }
    .fura-toast-body { flex: 1; min-width: 0; }
    .fura-toast-title { font-weight: 700; font-size: 14px; color: #0f172a; margin-bottom: 3px; }
    .fura-toast-text { font-size: 13px; color: #334155; line-height: 1.4; word-break: break-word; }
    .fura-toast-hint { font-size: 11px; color: #94a3b8; margin-top: 6px; }
    .fura-toast-close { border: none; background: transparent; color: #94a3b8; font-size: 20px;
        line-height: 1; cursor: pointer; padding: 0 2px; align-self: flex-start; }
    .fura-toast-close:hover { color: #0f172a; }
    @keyframes fura-toast-in { from { transform: translateX(120%); opacity: 0; } to { transform: none; opacity: 1; } }`;
    const style = document.createElement("style");
    style.textContent = css;
    document.head.appendChild(style);

    let box = null;
    function toastBox() {
        if (!box) {
            box = document.createElement("div");
            box.className = "fura-toasts";
            document.body.appendChild(box);
        }
        return box;
    }

    const esc = (s) =>
        String(s ?? "")
            .replace(/&/g, "&amp;")
            .replace(/</g, "&lt;")
            .replace(/>/g, "&gt;")
            .replace(/"/g, "&quot;");

    /* ---------------- Звук ---------------- */
    let audioCtx = null;
    // Браузер дозволяє звук тільки після першого кліку на сторінці
    document.addEventListener(
        "click",
        () => {
            try {
                audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
                audioCtx.resume();
            } catch (_) {}
            if ("Notification" in window && Notification.permission === "default") {
                Notification.requestPermission().catch(() => {});
            }
        },
        { once: true },
    );

    function beep() {
        try {
            audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
            const t = audioCtx.currentTime;
            [880, 1175].forEach((freq, i) => {
                const osc = audioCtx.createOscillator();
                const gain = audioCtx.createGain();
                osc.type = "sine";
                osc.frequency.value = freq;
                gain.gain.setValueAtTime(0.0001, t + i * 0.18);
                gain.gain.exponentialRampToValueAtTime(0.25, t + i * 0.18 + 0.02);
                gain.gain.exponentialRampToValueAtTime(0.0001, t + i * 0.18 + 0.16);
                osc.connect(gain).connect(audioCtx.destination);
                osc.start(t + i * 0.18);
                osc.stop(t + i * 0.18 + 0.17);
            });
        } catch (_) {}
    }

    /* ---------------- Показ сповіщення ---------------- */
    function updateTitle() {
        document.title = unread ? `(${unread}) ${baseTitle}` : baseTitle;
    }

    function openRequest(id) {
        const onRequestsPage = typeof openRequestCard === "function";
        if (onRequestsPage) {
            const show = () => openRequestCard(id);
            if (typeof loadRequests === "function") loadRequests().then(show);
            else show();
        } else {
            window.location.href = `requests.html?open=${encodeURIComponent(id)}`;
        }
    }

    function notify({ kind, icon, title, text, requestId, href }) {
        const el = document.createElement("div");
        el.className = `fura-toast ${kind || ""}`;
        el.innerHTML = `
            <div class="fura-toast-icon">${icon}</div>
            <div class="fura-toast-body">
                <div class="fura-toast-title">${esc(title)}</div>
                <div class="fura-toast-text">${text}</div>
                <div class="fura-toast-hint">Натисніть, щоб відкрити</div>
            </div>
            <button type="button" class="fura-toast-close" title="Закрити">&times;</button>`;

        const close = () => {
            el.remove();
            unread = Math.max(0, unread - 1);
            updateTitle();
        };
        el.querySelector(".fura-toast-close").addEventListener("click", (e) => {
            e.stopPropagation();
            close();
        });
        el.addEventListener("click", () => {
            close();
            if (href) window.location.href = href;
            else openRequest(requestId);
        });

        toastBox().appendChild(el);
        unread++;
        updateTitle();
        beep();

        // Ви не дивитесь на CRM (інша вкладка, інша програма, робочий стіл) —
        // ще й системне сповіщення macOS / Windows у куті екрана
        const away = document.hidden || !document.hasFocus();
        if (away && "Notification" in window && Notification.permission === "granted") {
            try {
                const n = new Notification(`FURA · ${title}`, {
                    body: text.replace(/<br\s*\/?>/gi, "\n").replace(/<[^>]+>/g, "").replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">"),
                    icon: "apple-touch-icon.png",
                    tag: `fura-${requestId}-${kind}-${Date.now()}`,
                });
                n.onclick = () => {
                    window.focus();
                    n.close();
                    close();
                    if (href) window.location.href = href;
                    else if (requestId) openRequest(requestId);
                };
            } catch (_) {}
        }
    }

    /* ---------------- Розбір змін у запитах ---------------- */
    const idsOf = (r) =>
        (Array.isArray(r?.logistician_ids) && r.logistician_ids.length
            ? r.logistician_ids
            : r?.logistician_id
              ? [r.logistician_id]
              : []
        ).map(String);

    const answersOf = (r) => (Array.isArray(r?.answers) ? r.answers : []);

    const snapshot = (r) => ({
        logists: idsOf(r),
        answers: new Map(answersOf(r).map((a) => [String(a.logist_id), String(a.at || "")])),
        status: r.status,
        chosen: r.logistician_id ? String(r.logistician_id) : null,
        sales: String(r.sales_id || ""),
    });

    const sameSnapshot = (a, b) =>
        a.status === b.status &&
        a.chosen === b.chosen &&
        a.logists.join() === b.logists.join() &&
        JSON.stringify([...a.answers]) === JSON.stringify([...b.answers]);

    const route = (r) =>
        [r.load_country, r.unload_country].filter(Boolean).join(" → ") || "маршрут не вказано";

    function priceText(a) {
        const o = (a.offers || []).find((x) => x && x.price);
        return o ? ` · <b>${esc(o.price)} ${esc(o.currency || "")}</b>` : "";
    }

    function handleChange(type, r) {
        if (!me || !r?.id) return;
        const myId = String(me.id);
        const before = known.get(String(r.id));
        known.set(String(r.id), snapshot(r));
        setTimeout(() => window.__furaBadge?.(), 0);

        // Оновлення, а ми цей запит раніше не бачили — запам'ятовуємо і оновлюємо сторінку
        if (type === "UPDATE" && !before) {
            refreshPage();
            return;
        }

        const head = `<b>${esc(r.client || "—")}</b>${r.request_type ? ` · ${esc(r.request_type)}` : ""}<br>${esc(route(r))}`;

        // 1. Мене додали логістом
        const wasMine = before ? before.logists.includes(myId) : false;
        if (idsOf(r).includes(myId) && !wasMine) {
            notify({
                kind: "new",
                icon: "🟡",
                title: type === "INSERT" ? "Новий запит" : "Вам надіслано запит",
                text: `${head}${r.sales ? `<br>Sales: ${esc(r.sales)}` : ""}`,
                requestId: r.id,
            });
        }

        // 2. Я — Sales цього запиту, і логіст дав / змінив відповідь
        if (type === "UPDATE" && String(r.sales_id || "") === myId) {
            answersOf(r).forEach((a) => {
                const lid = String(a.logist_id || "");
                if (!lid || lid === myId) return; // свою відповідь не показуємо
                const hasContent = (a.offers || []).length || a.notes;
                if (hasContent && before.answers.get(lid) !== String(a.at || "")) {
                    notify({
                        kind: "answer",
                        icon: "🟢",
                        title: before.answers.has(lid) ? "Логіст змінив відповідь" : "Логіст відповів",
                        text: `${head}<br>${esc(a.logist || "Логіст")}${priceText(a)}`,
                        requestId: r.id,
                    });
                }
            });
        }

        // 3. Sales обрав мій варіант
        if (
            type === "UPDATE" &&
            r.status === STATUS_CHOSEN &&
            String(r.logistician_id || "") === myId &&
            !(before.status === STATUS_CHOSEN && before.chosen === myId) &&
            String(r.sales_id || "") !== myId
        ) {
            notify({
                kind: "chosen",
                icon: "✅",
                title: "Ваш варіант обрали",
                text: head,
                requestId: r.id,
            });
        }

        // 4. Я — логіст цього запиту, а Sales відповів: клієнт відмовився або обрав іншого логіста
        const amLogist = idsOf(r).map(String).includes(myId) || answersOf(r).some((a) => String(a.logist_id) === myId);
        if (type === "UPDATE" && amLogist && String(r.sales_id || "") !== myId && before) {
            if (r.status === "Відмова" && before.status !== "Відмова") {
                notify({ kind: "chat", icon: "❌", title: "Sales: клієнт відмовився", text: `${head}${r.refusal_reason ? `<br>Причина: ${esc(r.refusal_reason)}` : ""}`, requestId: r.id });
            } else if (r.status === STATUS_CHOSEN && String(r.logistician_id || "") !== myId && before.status !== STATUS_CHOSEN) {
                notify({ kind: "chat", icon: "🤝", title: "Sales обрав інший варіант", text: `${head}${r.logistician ? `<br>Обрано: ${esc(r.logistician)}` : ""}`, requestId: r.id });
            }
        }

        refreshPage();
    }

    // Оновити дані на поточній сторінці (з невеликою затримкою, щоб
    // кілька змін підряд дали одне оновлення)
    let refreshTimer = null;
    function refreshPage() {
        clearTimeout(refreshTimer);
        refreshTimer = setTimeout(() => {
            try {
                if (typeof loadRequests === "function") loadRequests(); // Запити
                if (typeof window.furaOnRequestsChanged === "function") window.furaOnRequestsChanged(); // Головна, Ліди
            } catch (e) {
                console.warn("FURA оновлення сторінки:", e);
            }
        }, 400);
    }

    /* ---------------- Переписка по запиту ---------------- */
    const seenMsgs = new Set();
    let lastMsgAt = new Date().toISOString();

    const isLogist = (s) =>
        (Array.isArray(s?.roles) && s.roles.includes("logist")) || s?.role === "logist";

    async function handleChatMessage(m) {
        if (!me || !m?.id || seenMsgs.has(String(m.id))) return;
        seenMsgs.add(String(m.id));
        if (String(m.created_at || "") > lastMsgAt) lastMsgAt = String(m.created_at);
        if (String(m.author_id || "") === String(me.id)) return;

        // Картка цього запиту відкрита — повідомлення одразу з'являється в ній
        const shownInCard =
            typeof window.furaOnRequestMessage === "function" && window.furaOnRequestMessage(m);

        const { data: r } = await client
            .from("requests")
            .select("id, client, request_type, load_country, unload_country, status, sales_id, logistician_id, logistician_ids")
            .eq("id", m.request_id)
            .maybeSingle();
        if (!r) return;
        const myId = String(me.id);
        // Після вибору логіста — переписка тільки Sales ↔ обраний логіст
        const chosen = r.logistician_id && !["Запит", "Відповідь"].includes(r.status);
        const logists = chosen ? [String(r.logistician_id)] : idsOf(r);
        const mine =
            String(r.sales_id || "") === myId ||
            logists.includes(myId) ||
            (!idsOf(r).length && isLogist(me));
        // Картка відкрита І ви зараз дивитесь на CRM — досить звуку; інакше (інша програма,
        // інший робочий стіл, інша вкладка) — повне сповіщення в кут екрана
        const looking = !document.hidden && document.hasFocus();
        if (!mine || (shownInCard && looking)) {
            if (shownInCard) beep();
            return;
        }
        const preview = String(m.text || "").length > 160 ? String(m.text).slice(0, 160) + "…" : String(m.text || "");
        notify({
            kind: "chat",
            icon: "💬",
            title: `${m.author_name || "Повідомлення"} пише`,
            text: `<b>${esc(r.client || "—")}</b> · ${esc(route(r))}<br>${esc(preview)}`,
            requestId: r.id,
        });
    }

    async function pollChat() {
        const { data, error } = await client
            .from("request_messages")
            .select("*")
            .gt("created_at", lastMsgAt)
            .order("created_at", { ascending: true })
            .limit(50);
        if (error) return;
        for (const m of data || []) await handleChatMessage(m);
    }

    /* ---------------- Старт ---------------- */
    async function start() {
        const {
            data: { session },
        } = await client.auth.getSession();
        if (!session) return;

        const email = (session.user?.email || "").toLowerCase();
        const staff = ((await window.furaStaff()).data || []).filter((s) => s.active);
        me = (staff || []).find((s) => (s.email || "").toLowerCase() === email) || null;
        if (!me) {
            console.warn(`FURA сповіщення: пошти ${email} немає серед активних співробітників`);
            return;
        }
        console.log(`FURA сповіщення: ви — ${me.full_name}`);

        // Запам'ятовуємо поточний стан свіжих запитів, щоб помічати зміни
        const since = new Date(Date.now() - 30 * 86400000).toISOString();
        const { data: recent } = await client
            .from("requests")
            .select("id, status, sales_id, logistician_id, logistician_ids, answers")
            .gte("created_at", since);
        (recent || []).forEach((r) => known.set(String(r.id), snapshot(r)));

        // Лічильник у меню «Запити»: скільки запитів чекають саме на вас
        //  • логіст — новий запит («Запит»), де ви серед логістів (або логістів ще не призначено), а ви ще не відповіли;
        //  • Sales — ваш запит, на який логіст відповів, а ви ще не обрали варіант («Відповідь»).
        const hasRole = (r) => (Array.isArray(me.roles) && me.roles.includes(r)) || me.role === r;
        const paintBadge = () => {
            const myId = String(me.id);
            let n = 0, g = 0;
            // у контейнерному режимі (для тих, хто перемикається) — лише запити контейнерного відділу
            const myRoles = Array.isArray(me.roles) && me.roles.length ? me.roles : [me.role];
            const team = new Set((staff || []).filter((t) => (Array.isArray(t.roles) ? t.roles : []).includes("cont")).map((t) => String(t.id)));
            const contOnly = window.furaDept?.(myRoles) === "cont" && !team.has(myId);
            known.forEach((k) => {
                if (contOnly && !team.has(String(k.sales || ""))) return;
                if (hasRole("logist") && k.status === "Запит" && (!k.logists.length || k.logists.includes(myId)) && !k.answers.has(myId)) n++;
                else if (hasRole("sales") && k.sales === myId && k.status === "Відповідь") n++;
                // зелений: ви (логіст) дали прорахунок — чекаємо рішення Sales
                else if (hasRole("logist") && k.status === "Відповідь" && k.answers.has(myId)) g++;
            });
            window.furaNavBadge?.("requests.html", n);
            window.furaNavBadge?.("requests.html|green", g);
        };
        paintBadge();
        // лічильник — одразу після кожної зміни (handleChange) і про всяк випадок раз на 30 с
        window.__furaBadge = paintBadge;
        setInterval(paintBadge, 30000);

        // Живий канал. Явно передаємо токен входу, щоб база віддавала
        // зміни саме цьому користувачу (з урахуванням RLS).
        try {
            if (client.realtime?.setAuth) client.realtime.setAuth(session.access_token);
        } catch (_) {}

        client
            .channel("fura-requests")
            .on("postgres_changes", { event: "*", schema: "public", table: "requests" }, (p) => {
                if (p.eventType === "DELETE") {
                    known.delete(String(p.old?.id));
                    window.__furaBadge?.();
                    refreshPage();
                    return;
                }
                handleChange(p.eventType, p.new);
            })
            .subscribe((status, err) => {
                console.log("FURA сповіщення (зв'язок з базою):", status, err || "");
            });

        // Переписка: живий канал + запасна перевірка разом із запитами
        client
            .channel("fura-request-messages")
            .on("postgres_changes", { event: "INSERT", schema: "public", table: "request_messages" }, (p) =>
                handleChatMessage(p.new),
            )
            .subscribe();

        // Запасний варіант: раз на хвилину самі перевіряємо свіжі запити.
        // Якщо живий канал уже показав зміну — повтору не буде.
        // Лише коли вкладка на екрані і раз на хвилину (менше навантаження на базу).
        // Швидкість: раз на 5 хв (живий канал і так показує зміни одразу) і лише змінені запити,
        // якщо в базі є updated_at (req_speed.sql); без неї — як раніше, свіжі за 30 днів.
        const FIELDS = "id, created_at, client, request_type, load_country, unload_country, sales, sales_id, status, logistician_id, logistician_ids, answers";
        let pollFrom = new Date().toISOString(), hasUpd = null;
        setInterval(async () => {
            if (document.hidden) return;
            const startedAt = new Date(Date.now() - 60000).toISOString(); // запас на різницю годинників
            if (hasUpd !== false) {
                const { data, error } = await client.from("requests").select(FIELDS + ", updated_at").gt("updated_at", pollFrom);
                if (!error) {
                    hasUpd = true;
                    pollFrom = startedAt;
                    const old30 = new Date(Date.now() - 30 * 86400000).toISOString();
                    (data || []).forEach((r) => {
                        const before = known.get(String(r.id));
                        if (!before && String(r.created_at || "") < old30) { known.set(String(r.id), snapshot(r)); return; }
                        if (!before) handleChange("INSERT", r);
                        else if (!sameSnapshot(before, snapshot(r))) handleChange("UPDATE", r);
                    });
                    pollChat();
                    return;
                }
                hasUpd = false;
            }
            const { data } = await client
                .from("requests")
                .select(FIELDS)
                .gte("created_at", new Date(Date.now() - 30 * 86400000).toISOString());
            const seen = new Set();
            (data || []).forEach((r) => {
                seen.add(String(r.id));
                const before = known.get(String(r.id));
                if (!before) handleChange("INSERT", r);
                else if (!sameSnapshot(before, snapshot(r))) handleChange("UPDATE", r);
            });
            // Запит видалили — прибираємо з пам'яті й оновлюємо сторінку
            let removed = false;
            for (const id of [...known.keys()]) {
                if (!seen.has(id)) {
                    known.delete(id);
                    removed = true;
                }
            }
            if (removed) refreshPage();
            pollChat();
        }, 5 * 60000);

        // Повернулися на вкладку після перерви — одразу оновлюємо
        // (Chrome "присипляє" фонові вкладки, і живий канал може відстати)
        let hiddenAt = 0;
        document.addEventListener("visibilitychange", () => {
            if (document.hidden) hiddenAt = Date.now();
            else if (hiddenAt && Date.now() - hiddenAt > 30000) refreshPage();
        });

        // Перехід з іншої сторінки по кліку на сповіщення: requests.html?open=ID
        const openId = new URLSearchParams(location.search).get("open");
        if (openId && typeof openRequestCard === "function") {
            let tries = 0;
            const timer = setInterval(() => {
                const ready =
                    typeof requestsCache !== "undefined" &&
                    requestsCache.some((x) => String(x.id) === String(openId));
                if (ready || ++tries > 40) {
                    clearInterval(timer);
                    // Картка сама тримає ?open= в адресі (щоб пережити оновлення сторінки) — адресу не чистимо
                    if (ready && String(window.currentCardRequestId ?? (typeof currentCardRequestId !== "undefined" ? currentCardRequestId : "")) !== String(openId)) openRequestCard(openId);
                }
            }, 250);
        }
    }

    // Для інших модулів (напр. «Черга» — обрані машини): furaToast({icon, title, text, href})
    /* ---------------- Кнопка «🔔 Сповіщення на робочий стіл» ---------------- */
    // Показує, чи дозволено системні сповіщення, і допомагає їх увімкнути
    function desktopBell() {
        if (!("Notification" in window)) return;
        const bar = document.querySelector(".fura-topbar");
        if (!bar || bar.querySelector(".fura-bell")) return !!bar;
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "fura-bell";
        const paint = () => {
            const p = Notification.permission;
            btn.innerHTML = p === "granted" ? '<i class="bx bx-bell"></i>' : '<i class="bx bx-bell-off"></i>';
            btn.classList.toggle("off", p !== "granted");
            btn.title = p === "granted"
                ? "Сповіщення на робочий стіл увімкнені. Натисніть — тестове сповіщення"
                : p === "denied"
                  ? "Сповіщення заблоковані в браузері — натисніть, щоб дізнатися, як увімкнути"
                  : "Увімкнути сповіщення на робочий стіл (приходитимуть, навіть коли ви в іншій програмі)";
        };
        btn.addEventListener("click", async () => {
            const p = Notification.permission;
            if (p === "default") {
                await Notification.requestPermission().catch(() => {});
                paint();
                if (Notification.permission !== "granted") return;
            }
            if (Notification.permission === "denied") {
                alert(
                    "Сповіщення заблоковані.\n\n" +
                    "1) Натисніть на значок ліворуч від адреси сайту (замочок / повзунки) → «Сповіщення» → «Дозволити», потім оновіть сторінку.\n\n" +
                    "2) Mac: Системні параметри → Сповіщення → Google Chrome → увімкнути «Дозволити сповіщення» (стиль «Попередження» — не зникатимуть самі).\n" +
                    "   Windows: Параметри → Система → Сповіщення → Google Chrome → Увімкнено.\n\n" +
                    "3) Перевірте, що не ввімкнено режим «Не турбувати» / «Фокусування».",
                );
                return;
            }
            try {
                const n = new Notification("FURA · Перевірка", {
                    body: "Сповіщення працюють ✅ Так виглядатимуть нові запити, відповіді й повідомлення.",
                    icon: "apple-touch-icon.png",
                });
                n.onclick = () => { window.focus(); n.close(); };
            } catch (_) {}
            setTimeout(() => {
                if (confirm("З'явилось сповіщення в куті екрана?\n\nOK — так. Скасувати — ні, показати, що перевірити.")) return;
                alert(
                    "Браузер дозволив, але система ховає сповіщення:\n\n" +
                    "Mac: Системні параметри → Сповіщення → Google Chrome → «Дозволити сповіщення».\n" +
                    "Windows: Параметри → Система → Сповіщення → Google Chrome → Увімкнено.\n\n" +
                    "І вимкніть «Не турбувати» / «Фокусування».",
                );
            }, 1500);
        });
        paint();
        const date = bar.querySelector(".fura-date");
        if (date) date.insertAdjacentElement("beforebegin", btn);
        else bar.appendChild(btn);
        const css = document.createElement("style");
        css.textContent = `.fura-bell{border:1px solid var(--f-line,#e4e8ef);background:#fff;border-radius:10px;width:38px;height:38px;font-size:18px;cursor:pointer;flex:0 0 auto;margin-left:8px}
            .fura-bell.off{background:#fff7ed;border-color:#fdba74;animation:furaBell 2.4s ease-in-out 3}
            @keyframes furaBell{0%,100%{transform:none}10%{transform:rotate(-12deg)}20%{transform:rotate(12deg)}30%{transform:none}}`;
        document.head.appendChild(css);
        return true;
    }
    (function waitBar(n = 0) {
        if (desktopBell() !== false || n > 40) return;
        setTimeout(() => waitBar(n + 1), 250);
    })();

    window.furaToast = (o) => notify({ kind: o.kind || "new", icon: o.icon || "🔔", title: o.title, text: o.text, requestId: o.tag || "", href: o.href });

    // Перевірка вручну: у консолі браузера набрати furaNotifyTest()
    window.furaNotifyTest = () =>
        notify({
            kind: "new",
            icon: "🟡",
            title: "Тестове сповіщення",
            text: "Якщо ви це бачите і чуєте звук — сповіщення працюють.",
            requestId: "",
        });

    document.addEventListener("visibilitychange", () => {
        if (!document.hidden && !document.querySelector(".fura-toast")) {
            unread = 0;
            updateTitle();
        }
    });

    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start);
    else start();
})();

/* ================================================================= *
 * FURA — ↩ ЗВОРОТНІ: кому з перевізників написати про зворотний       *
 * Кнопка «↩ Зворотні» на сторінці «Запити» (логіст, керівник, адмін). *
 *                                                                     *
 * Ідея: машина з вантажем щойно виїхала з України (Черга) → за 1–3 дні *
 * розвантажиться в ЄС і шукатиме вантаж назад. Пропонуємо їй наш       *
 * імпортний запит з тієї ж країни раніше, ніж вона вийде на Lardi.    *
 *                                                                     *
 * Алгоритм (на кожне відкриття, дані Черги оновлюються ~кожні 30 хв): *
 *  1. Запити логіста: імпорт (завантаження за кордоном → Україна),    *
 *     статус «Запит» / «Відповідь» / «В роботі», дата в найближчі 10 дн.*
 *  2. Під кожен — те саме ядро, що «🚚 Машини з черги» (request-match):*
 *     лише машини З ВАНТАЖЕМ, що проїхали кордон за 48 год або в'їдуть *
 *     у найближчі 24 год; українські тягачі.                          *
 *  3. Сильні збіги: встигає (±1 дн.), бал ≥ MIN_SCORE, немає           *
 *     негативних відгуків, є телефон, не «не писати автоматично».     *
 *  4. Один перевізник = одна підказка, до 3 запитів у повідомленні.   *
 *  5. Проти спаму (журнал return_hint_log, спільний для всіх):        *
 *     ≤1 повідомлення перевізнику на добу, ≤2 по одному запиту,       *
 *     «Пропустити» — сховати на 7 днів, уже запитаний по запиту       *
 *     (carrier_bids) — не пропонуємо, номери «не надсилати» — пропуск.*
 * Пише логіст сам, зі свого Viber (ліміт furaViberLimit: 20/15 хв,    *
 * 100/добу). Без підходящого запиту FURA мовчить.                     *
 * ================================================================= */
(function () {
    if (window.furaReturnHints) return;
    const client = () => (typeof sbClient !== "undefined" ? sbClient : null);
    const lib = () => window.furaQueueMatch?.lib;

    // Налаштування алгоритму
    const CFG = {
        passedHours: 48,        // машини, що проїхали кордон за стільки годин
        queueAheadHours: 24,    // … або в'їдуть у найближчі стільки годин
        dateWindowDays: 10,     // запити із завантаженням не пізніше ніж через стільки днів
        minScore: 45,           // поріг балу підбору (той самий бал, що в «Машини з черги»)
        maxOffDays: 1,          // готовність машини ± стільки днів від дати завантаження
        maxRequestsPerCarrier: 3,
        cooldownHours: 24,      // одному перевізнику — не частіше
        maxPerRequest: 2,       // по одному запиту одному перевізнику — не більше
        skipDays: 7,            // «Пропустити» ховає на стільки днів
        workFrom: 8, workTo: 20, // коли писати перевізникам (Київ)
        cacheMin: 10,
        backHours: 20 * 24,     // експорт: хто поїхав туди за останні 20 днів (історія зберігається 21 день)
        backMaxOffDays: 2,      // експорт: повернення ± стільки днів від дати завантаження
    };
    const OPEN = ["Запит", "Відповідь", "В роботі"];
    const DAY = 86400000, HOUR = 3600000;

    const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#039;" })[c]);
    const me = () => (typeof currentStaff !== "undefined" ? currentStaff : null);
    const reqs = () => (typeof requestsCache !== "undefined" ? requestsCache : []);
    const roleOk = (s, list) => (typeof hasRole === "function" ? hasRole(s, list) : list.includes(s?.role));
    const idsOf = (r) => (typeof logistIdsOf === "function" ? logistIdsOf(r) : r.logistician_id ? [String(r.logistician_id)] : []);
    const staffName = (id) => (typeof staffById === "function" ? staffById(id)?.full_name : "") || "";
    // Обраний запит: «Зворотні» рахуються лише під нього (або під усі, якщо обрано «усі мої»)
    const SEL_KEY = "fura_rh_req";
    // Обрані запити: масив id або "all"
    const selGet = () => {
        let v = "";
        try { v = localStorage.getItem(SEL_KEY) || ""; } catch (e) { return []; }
        if (v === "all") return "all";
        try { const a = JSON.parse(v); return Array.isArray(a) ? a.map(String) : []; } catch (e) { return v ? [v] : []; }
    };
    const selSet = (v) => { try { localStorage.setItem(SEL_KEY, v === "all" ? "all" : JSON.stringify(v || [])); } catch (e) { /* без пам'яті */ } };
    const selKeyOf = (v) => (v === "all" ? "all" : (v || []).slice().sort().join(","));

    // «Польща» → «з Польщі»
    const GEN = { "НІДЕРЛАНДИ": "Нідерландів", "ПОЛЬША": "Польщі" };
    function genitive(countryUpper) {
        if (GEN[countryUpper]) return GEN[countryUpper];
        const n = lib().nice(countryUpper);
        if (/ія$/.test(n)) return n.replace(/ія$/, "ії");
        if (/ща$/.test(n)) return n.replace(/ща$/, "щі");
        if (/а$/.test(n)) return n.replace(/а$/, "и");
        return n;
    }

    /* ---------- 1. Які запити ---------- */
    function myRequests() {
        const s = me();
        if (!s) return [];
        const boss = roleOk(s, ["head", "admin"]);
        const today = new Date(); today.setHours(0, 0, 0, 0);
        const until = new Date(today.getTime() + CFG.dateWindowDays * DAY);
        return reqs().filter((r) => {
            if (!OPEN.includes(r.status)) return false;
            const p = lib().paramsOf(r);
            if (!p.importLike && !(p.exportLike && lib().EXITS?.[p.unload])) return false;
            if (r.desired_date && (p.to < today || p.from > until)) return false;
            if (boss) return true;
            const mine = r.status === "В роботі" ? String(r.logistician_id || "") === String(s.id) : idsOf(r).includes(String(s.id));
            return mine;
        });
    }

    /* ---------- 2–3. Підбір під кожен запит ---------- */
    async function matchRequest(r, memo) {
        const L = lib();
        let p = L.paramsOf(r);
        // Експорт (з України): шукаємо тих, хто ПОЇХАВ з вантажем у країну розвантаження й тепер повертається
        if (p.exportLike) p = { ...p, back: true, exits: L.EXITS[p.unload] || [], transit: L.TRANSIT[p.unload] ?? 3 };
        const opt = { bodies: p.bodies, passedHours: p.back ? CFG.backHours : CFG.passedHours, onlyUa: true };
        const key = `${p.back ? "back:" + p.unload : p.load}|${p.bodies.join(",")}`;
        if (!memo.has(key)) {
            memo.set(key, (async () => {
                const t = await L.loadTrucks(p, opt);
                const soon = Date.now() + CFG.queueAheadHours * HOUR;
                // запит у базі вже відфільтрований за пунктом виїзду й кузовом; тут — ще раз, про всяк випадок
                const fits = (x) => (!p.exits.length || p.exits.some((e) => String(x.country || "").toLowerCase().includes(e))) &&
                    (!p.bodies.length || p.bodies.some((b) => String(x.trailer_body || "").toLowerCase().includes(b)));
                const loaded = (x) => !/порожн/i.test(x.qtype || "") && fits(x);
                let trucks = [
                    ...t.passed.filter(loaded),
                    // експорт: і ті, хто ще стоїть у черзі з вантажем у країну розвантаження — повернуться пізніше
                    ...t.queue.filter((x) => loaded(x) && (p.back || (L.parseWhen(x.entry_at)?.getTime() ?? Infinity) <= soon)),
                ];
                const seen = new Set();
                trucks = trucks.filter((x) => (seen.has(x.tractor) ? false : seen.add(x.tractor)));
                const codes = [...new Set(trucks.map((x) => L.keyCode(x.edrpou)).filter(Boolean))];
                const ctx = codes.length ? await L.loadContext(codes, p) : null;
                return { trucks, ctx, error: t.error, passedMissing: t.passedMissing };
            })());
        }
        const m = await memo.get(key);
        if (!m.ctx) return { list: [], error: m.error, passedMissing: m.passedMissing };
        const list = L.rank(m.trucks, m.ctx, p).filter((x) =>
            x.c && !x.hidden && x.g.best.loaded && x.g.best.off <= (p.back ? CFG.backMaxOffDays : CFG.maxOffDays) && !x.badN && x.score >= CFG.minScore);
        return { list, error: m.error, passedMissing: m.passedMissing };
    }

    async function inChunks(arr, fn, size = 150) {
        const out = [];
        for (let i = 0; i < arr.length; i += size) out.push(...((await fn(arr.slice(i, i + size))) || []));
        return out;
    }

    /* ---------- 4–5. Склейка за перевізником + правила проти спаму ---------- */
    async function compute(onProgress, sel) {
        const L = lib();
        const all = myRequests();
        const list = sel === "all" ? all : all.filter((r) => (sel || []).includes(String(r.id)));
        const memo = new Map();
        const by = new Map();
        let errors = [], passedMissing = false, done = 0;
        for (const r of list) {
            const res = await matchRequest(r, memo).catch((e) => ({ list: [], error: e.message }));
            if (res.error) errors.push(res.error);
            passedMissing = passedMissing || res.passedMissing;
            for (const x of res.list) {
                const id = String(x.c.id);
                const g = by.get(id) || { c: x.c, items: [], best: null };
                g.items.push({ r, x });
                if (!g.best || x.score > g.best.score) g.best = x;
                by.set(id, g);
            }
            onProgress?.(++done, list.length);
        }
        const ids = [...by.keys()];
        const reqIds = list.map((r) => r.id);
        const db = client();
        const since = new Date(Date.now() - Math.max(CFG.skipDays, 1) * DAY).toISOString();
        const [extra, logs, bids, optout] = await Promise.all([
            ids.length ? inChunks(ids, async (part) => (await db.from("carriers").select("id, dispatch_blocked").in("id", part)).data) : [],
            ids.length ? inChunks(ids, async (part) => {
                const { data, error } = await db.from("return_hint_log").select("carrier_id, request_id, action, created_at").in("carrier_id", part)
                    .or(`created_at.gte.${since},request_id.in.(${reqIds.join(",") || "00000000-0000-0000-0000-000000000000"})`);
                if (error && /return_hint_log/.test(error.message || "")) throw new Error("Виконайте return_hints.sql у Supabase (журнал підказок).");
                return data;
            }) : [],
            reqIds.length ? inChunks(reqIds, async (part) => (await db.from("carrier_bids").select("request_id, carrier_id").in("request_id", part)).data) : [],
            db.from("broadcast_optout").select("phone").then((x) => x.data || [], () => []),
        ]);
        const blocked = new Set((extra || []).filter((c) => c.dispatch_blocked).map((c) => String(c.id)));
        const asked = new Set((bids || []).map((b) => `${b.carrier_id}|${b.request_id}`));
        const noPhone = new Set((optout || []).map((o) => String(o.phone || "").replace(/\D/g, "")));
        const now = Date.now();

        const out = [], stats = { requests: list.length, cooled: 0, noContact: 0, blocked: 0 };
        for (const [id, g] of by) {
            if (blocked.has(id)) { stats.blocked++; continue; }
            const mine = (logs || []).filter((l) => String(l.carrier_id) === id);
            const lastSent = Math.max(0, ...mine.filter((l) => l.action === "sent").map((l) => Date.parse(l.created_at)));
            if (lastSent && now - lastSent < CFG.cooldownHours * HOUR) { stats.cooled++; continue; }
            g.items = g.items.filter(({ r }) => {
                if (asked.has(`${id}|${r.id}`)) return false;
                const forReq = mine.filter((l) => String(l.request_id) === String(r.id));
                if (forReq.filter((l) => l.action === "sent").length >= CFG.maxPerRequest) return false;
                if (forReq.some((l) => l.action === "skip" && now - Date.parse(l.created_at) < CFG.skipDays * DAY)) return false;
                return true;
            }).sort((a, b) => b.x.score - a.x.score).slice(0, CFG.maxRequestsPerCarrier);
            if (!g.items.length) continue;
            const c = g.c;
            g.phones = [[c.contact_person_1, c.phone_1], [c.contact_person_2, c.phone_2]]
                .flatMap(([who, ph]) => String(ph || "").split(/[,;]/).map((one) => [who || "", L.phoneD(one)]))
                .filter(([, d]) => d && !noPhone.has(d)).slice(0, 3);
            if (!g.phones.length) { stats.noContact++; continue; }
            g.best = g.items[0].x;
            g.score = g.best.score;
            out.push(g);
        }
        out.sort((a, b) => b.score - a.score);
        return { list: out, stats, errors: [...new Set(errors)], passedMissing, at: Date.now() };
    }

    /* ---------- Текст повідомлення ---------- */
    function lineOf(r) {
        const L = lib();
        const city = (addr, cc) => String(addr || "").split(",")[0].trim() || L.nice(String(cc || "").toUpperCase());
        const p = L.paramsOf(r);
        const date = r.desired_date ? L.fmtDay(p.from) + (r.desired_date_to && r.desired_date_to !== r.desired_date ? "–" + L.fmtDay(p.to) : "") : "найближчим часом";
        return [`📍 ${city(r.load_address, r.load_country)} → ${city(r.unload_address, r.unload_country)}`, `📅 ${date}`, r.transport_type, r.weight]
            .filter(Boolean).join(" · ");
    }
    /* ---------- Налаштування тексту (як у «Написати перевізникам») ---------- */
    const LS = (k, d) => { try { const v = localStorage.getItem(k); return v === null ? d : v; } catch (_) { return d; } };
    const LSset = (k, v) => { try { localStorage.setItem(k, v); } catch (_) { /* */ } };
    const MSGR = {
        viber: { name: "Viber", ico: "bxl-viber" },
        whatsapp: { name: "WhatsApp", ico: "bxl-whatsapp" },
        telegram: { name: "Telegram", ico: "bxl-telegram" },
    };
    const opt = {
        get msgr() { const m = LS("fura_rh_msgr", "viber"); return MSGR[m] ? m : "viber"; },
        get sign() { return LS("fura_bc_sign", ""); },
        get price() { return LS("fura_rh_price", ""); },
        get greet() { return LS("fura_vq_pers", "1") !== "0"; },
        get short() { return LS("fura_rh_short", "0") === "1"; },
    };
    function shortLine(r) {
        const L = lib();
        const city = (addr, cc) => String(addr || "").split(",")[0].trim() || L.nice(String(cc || "").toUpperCase());
        const p = L.paramsOf(r);
        const date = r.desired_date ? L.fmtDay(p.from) : "";
        return [`${city(r.load_address, r.load_country)}→${city(r.unload_address, r.unload_country)}`, date, String(r.transport_type || "").toLowerCase()].filter(Boolean).join(" ");
    }
    function textFor(g, items, who) {
        const L = lib();
        const exp = items.every(({ r }) => lib().paramsOf(r).exportLike);
        const countries = [...new Set(items.map(({ r }) => String(r.load_country || "").trim().toUpperCase()))];
        const from = exp ? "" : countries.length === 1 ? ` з ${genitive(countries[0])}` : "";
        const n = L.firstName(who);
        const hi = opt.greet ? `${L.greet()}${n ? ", " + n : ""}! ` : "";
        const price = opt.price.trim();
        if (opt.short) {  // коротко — щоб Viber вставив текст у поле сам (≈ до 95 символів)
            const more = items.length > 1 ? ` (+${items.length - 1})` : "";
            return `${hi}${exp ? "Наступний рейс" : "Зворотне" + from}: ${shortLine(items[0].r)}${more}.${price ? " Ціна: " + price + "." : ""} Цікавить?`;
        }
        const sign = opt.sign.trim() || "Грандар, відділ автоперевезень";
        return `${hi}${exp ? "Коли повернетесь в Україну — маємо наступне завантаження:" : `Якщо шукаєте зворотне завантаження${from} — маємо:`}\n` +
            items.map(({ r }) => lineOf(r)).join("\n") +
            `\n\n${price ? `Ціна: ${price}. Цікавить?` : "Цікаво? Напишіть вашу ставку."}\n${sign}`;
    }

    /* ---------- Вікно ---------- */
    let overlay = null, state = null, busy = null;

    function ensure() {
        if (overlay) return overlay;
        overlay = document.createElement("div");
        overlay.className = "modal-overlay qm-overlay rh-overlay";
        overlay.innerHTML = `<div class="modal qm-modal rh-modal" role="dialog" aria-modal="true" aria-labelledby="rhTitle">
            <div class="qm-head"><div>
                <h2 id="rhTitle">↩ Зворотні — кому написати зараз</h2>
                <div class="qm-sub">Машини з вантажем, що щойно виїхали з України (або виїдуть за добу) у бік ваших завантажень. За 1–3 дні вони розвантажаться й шукатимуть вантаж назад. Пишете ви — зі свого месенджера.</div>
            </div><button type="button" class="qm-close" data-rh="close" title="Закрити"><i class="bx bx-x"></i></button></div>
            <div class="rh-bar"><details class="rh-pick"><summary class="rh-pick-s"></summary><div class="rh-pick-box">
                <div class="rh-pick-acts"><button type="button" class="rh-lnk" data-rh-pick="all">усі</button><button type="button" class="rh-lnk" data-rh-pick="none">жодного</button><input type="search" class="rh-pick-q" placeholder="пошук: місто, №…"></div>
                <div class="rh-pick-list"></div>
                <button type="button" class="btn btn-primary rh-pick-go" data-rh-pick="go">Показати</button></div></details><span class="rh-status"></span><button type="button" class="btn btn-secondary" data-rh="refresh"><i class="bx bx-refresh"></i> Оновити</button></div>
            <div class="rh-opts">
                <div class="rh-msgr" role="group" aria-label="Месенджер">${Object.entries(MSGR).map(([k, m]) => `<button type="button" data-rh-msgr="${k}"><i class="bx ${m.ico}"></i> ${m.name}</button>`).join("")}</div>
                <label class="rh-opt"><input type="checkbox" class="rh-o-short"> ✂️ Коротко</label>
                <label class="rh-opt"><input type="checkbox" class="rh-o-greet"> Привітання на ім'я</label>
                <label class="rh-opt rh-opt-g"><input type="checkbox" class="rh-o-g"> ⌨️ У Viber лише «ґ»</label>
                <input class="rh-o-price" placeholder="Ціна (необов'язково)" title="З ціною в кінці буде «Ціна: …. Цікавить?»">
                <input class="rh-o-sign" placeholder="Підпис: Роман, ТОВ «Грандар», +380…" title="Ваш підпис у кінці повного тексту — щоб дзвонили саме вам">
                <span class="rh-o-note"></span>
            </div>
            <div class="rh-warn" hidden></div>
            <div class="qm-list rh-list"></div>
            <div class="qm-foot"><span class="rh-limit"></span>
                <button type="button" class="btn btn-primary" data-rh="next" disabled>▶ Наступний у Viber</button></div>
        </div>`;
        document.body.appendChild(overlay);
        overlay.addEventListener("click", onClick);
        overlay.addEventListener("change", onChange);
        // Вибір кількох запитів
        const pick = overlay.querySelector(".rh-pick");
        const picked = () => [...pick.querySelectorAll(".rh-pick-list input:checked")].map((x) => x.value);
        const apply = () => {
            const ids = picked(), n = myRequests().length;
            selSet(ids.length && ids.length === n && n > 1 ? "all" : ids);
            pick.open = false; state = null; open();
        };
        pick.addEventListener("click", (e) => {
            const a = e.target.closest("[data-rh-pick]")?.dataset.rhPick;
            if (!a) return;
            if (a === "go") return apply();
            pick.querySelectorAll(".rh-pick-list input").forEach((x) => { if (!x.closest("label").hidden) x.checked = a === "all"; });
            paintPickSum();
        });
        pick.addEventListener("change", (e) => { if (e.target.matches(".rh-pick-list input")) paintPickSum(); });
        pick.querySelector(".rh-pick-q").addEventListener("input", (e) => {
            const q = e.target.value.trim().toLowerCase();
            pick.querySelectorAll(".rh-pick-list label").forEach((l) => { l.hidden = !!q && !l.textContent.toLowerCase().includes(q); });
        });
        overlay.addEventListener("input", (e) => {
            if (e.target.matches(".rh-text")) e.target.dataset.edited = "1";
            if (e.target.matches(".rh-o-price")) { LSset("fura_rh_price", e.target.value); retext(); }
            if (e.target.matches(".rh-o-sign")) { LSset("fura_bc_sign", e.target.value); retext(); }
        });
        overlay.addEventListener("change", (e) => {
            if (e.target.matches(".rh-o-short")) { LSset("fura_rh_short", e.target.checked ? "1" : "0"); retext(); }
            if (e.target.matches(".rh-o-greet")) { LSset("fura_vq_pers", e.target.checked ? "1" : "0"); retext(); }
            if (e.target.matches(".rh-o-g")) window.furaViberG?.(e.target.checked);
            paintOpts();
        });
        paintOpts();
        document.addEventListener("keydown", (e) => { if (e.key === "Escape" && overlay.classList.contains("active")) overlay.classList.remove("active"); });
        return overlay;
    }

    function offHours() {
        const now = new Date(new Date().toLocaleString("en-US", { timeZone: "Europe/Kyiv" }));
        const h = now.getHours();
        return now.getDay() === 0 || h < CFG.workFrom || h >= CFG.workTo;
    }

    async function load(force) {
        if (!lib()) return null;
        const sel = selValid();
        if (!sel) return null;
        if (!force && state && selKeyOf(state.sel) === selKeyOf(sel) && Date.now() - state.at < CFG.cacheMin * 60000) return state;
        if (busy) return busy;
        busy = compute((d, n) => { if (overlay?.classList.contains("active")) overlay.querySelector(".rh-status").textContent = `Перевіряю запити: ${d} з ${n}…`; }, sel)
            .then((s) => ({ ...s, sel }))
            .then((s) => { state = s; badge(); return s; })
            .finally(() => { busy = null; });
        return busy;
    }

    // Обраний запит, якщо він ще серед відкритих; інакше — нічого
    function selValid() {
        const v = selGet();
        if (v === "all") return myRequests().length ? "all" : "";
        const have = new Set(myRequests().map((r) => String(r.id)));
        const ok = v.filter((id) => have.has(id));
        return ok.length ? ok : "";
    }
    function paintPickSum() {
        const box = overlay.querySelector(".rh-pick");
        const n = box.querySelectorAll(".rh-pick-list input:checked").length, all = box.querySelectorAll(".rh-pick-list input").length;
        box.querySelector(".rh-pick-s").textContent = n ? (n === all && all > 1 ? `Усі мої запити (${all})` : `Обрано запитів: ${n} з ${all}`) : `— оберіть запити (${all}) —`;
        box.querySelector(".rh-pick-go").textContent = n ? `Показати (${n})` : "Показати";
    }
    function paintSel() {
        const list = myRequests();
        const v = selValid();
        const on = (id) => v === "all" || (Array.isArray(v) && v.includes(String(id)));
        const exp = (r) => lib().paramsOf(r).exportLike;
        overlay.querySelector(".rh-pick-list").innerHTML = list.map((r) => `<label class="rh-pick-i"><input type="checkbox" value="${esc(r.id)}"${on(r.id) ? " checked" : ""}>
            <span>${r.req_no ? "<b>№ " + esc(r.req_no) + "</b> · " : ""}${esc(lineOf(r))} <small class="rh-pick-t">${exp(r) ? "експорт" : "імпорт"}</small></span></label>`).join("") || `<p class="qm-empty">Немає відкритих міжнародних запитів</p>`;
        overlay.querySelector(".rh-pick-q").value = "";
        paintPickSum();
    }
    async function open(reqId) {
        ensure().classList.add("active");
        if (typeof reqId === "string" && reqId) selSet([reqId]);
        paintSel();
        if (!selValid()) {
            overlay.querySelector(".rh-status").textContent = "";
            overlay.querySelector(".rh-warn").hidden = true;
            const why = typeof reqId === "string" && reqId ? "Цей запит не підходить для «Зворотних»: потрібен відкритий запит (Запит / Відповідь / В роботі) за кордон або з-за кордону, де ви логіст, із завантаженням у найближчі " + CFG.dateWindowDays + " днів. " : "";
            overlay.querySelector(".rh-list").innerHTML = `<p class="qm-empty">${esc(why)}${myRequests().length ? "Оберіть угорі один або кілька запитів і натисніть «Показати». Імпорт — покажу, хто щойно поїхав з вантажем у країну завантаження і шукатиме вантаж назад. Експорт — хто поїхав з вантажем у країну розвантаження і зараз повертається в Україну." : "У вас немає відкритих міжнародних запитів із завантаженням у найближчі " + CFG.dateWindowDays + " днів."}</p>`;
            return updNext();
        }
        overlay.querySelector(".rh-list").innerHTML = `<p class="qm-empty">Шукаю машини в Черзі під цей запит…</p>`;
        try { await load(false); } catch (e) { overlay.querySelector(".rh-list").innerHTML = `<p class="qm-empty">Помилка: ${esc(e.message || e)}</p>`; return; }
        render();
    }

    function render() {
        const L = lib();
        const s = state;
        const box = overlay.querySelector(".rh-list");
        const st = s.stats;
        overlay.querySelector(".rh-status").textContent =
            (st.requests > 1 ? `Запитів: ${st.requests} · ` : "") + `кому написати: ${s.list.length}` +
            (st.cooled ? ` · уже писали за добу: ${st.cooled}` : "") +
            (st.noContact ? ` · без телефону: ${st.noContact}` : "") +
            ` · оновлено ${new Date(s.at).toLocaleTimeString("uk-UA", { hour: "2-digit", minute: "2-digit" })}`;
        const warns = [];
        if (offHours()) warns.push(`⏰ Зараз неробочий час для перевізників (пишемо з ${CFG.workFrom}:00 до ${CFG.workTo}:00, не в неділю). Краще відкласти.`);
        if (s.passedMissing) warns.push("⚠ Історію «проїхали кордон» ще не ввімкнено — виконайте echerha_passed.sql. Зараз видно лише машини в черзі.");
        if (s.errors.length) warns.push("⚠ " + s.errors.join(" · "));
        const w = overlay.querySelector(".rh-warn");
        w.hidden = !warns.length;
        w.innerHTML = warns.map(esc).join("<br>");
        paintLimit();
        if (!s.list.length) {
            box.innerHTML = `<p class="qm-empty">${st.requests ? "Зараз немає машин, які встигають під цей запит. Черга оновлюється кожні ~30 хв — загляньте пізніше." : "У вас немає відкритих міжнародних запитів із завантаженням у найближчі " + CFG.dateWindowDays + " днів."}</p>`;
            return updNext();
        }
        const boss = roleOk(me(), ["head", "admin"]);
        box.innerHTML = s.list.map((g, i) => {
            const c = g.c, b = g.best.g.best, t = b.t;
            const chips = [
                b.passed ? `<span class="qm-chip hot">проїхав ${esc(L.cpShort(t.checkpoint))} ${esc(L.fmtDT(b.crossed))}</span>` : `<span class="qm-chip">у черзі ${esc(L.cpShort(t.checkpoint))}, в'їзд ~${esc(L.fmtDT(b.crossed))}</span>`,
                b.dest ? `<span class="qm-chip">везе → ${esc(L.nice(b.dest.country))} ${Math.round(b.dest.conf * 100)}%</span>` : `<span class="qm-chip">з вантажем</span>`,
                b.sameCountry && !b.back ? `<span class="qm-chip hot">розвантажиться в країні завантаження</span>` : "",
                b.back ? `<span class="qm-chip good">вільний в Україні ~${esc(L.fmtDay(b.ready))}</span>` : `<span class="qm-chip good">вільний ~${esc(L.fmtDay(b.ready))}</span>`,
                g.best.dealsN ? `<span class="qm-chip good">🤝 ${g.best.dealsN} угод</span>` : "",
                g.best.tg ? `<span class="qm-chip good">Telegram</span>` : "",
            ].join("");
            const reqRows = g.items.map(({ r, x }, k) => `<label class="rh-req">
                    <input type="checkbox" data-rh-req="${i}:${k}" checked>
                    <span>${r.req_no ? `<b>№ ${esc(r.req_no)}</b> · ` : ""}${esc(lineOf(r))}${boss ? ` <small>· ${esc(staffName(r.logistician_id) || r.logistician || "")}</small>` : ""}</span>
                    <span class="rh-rs" title="Бал підбору під цей запит">${Math.round(x.score)}</span></label>`).join("");
            const who = g.phones[0]?.[0] || "";
            const M = MSGR[opt.msgr];
            const phones = g.phones.map(([w, d], k) => `<button type="button" class="btn btn-primary rh-go" data-rh-send="${i}" data-rh-ph="${k}"><i class="bx ${M.ico}"></i> ${M.name} ➜ ${esc(L.firstName(w) || "")} +${esc(d)}</button>`).join("");
            return `<div class="qm-card rh-card" data-rh-card="${i}">
                <div class="qm-c-head"><span class="qm-rank">${i + 1}</span>
                    <a href="#" class="qm-cname fura-clink" data-carrier-card="${esc(c.id)}" title="Картка перевізника">${esc(c.name || "—")}</a>
                    <span class="qm-score" title="Найкращий бал підбору">${Math.round(g.score)}</span></div>
                <div class="qm-chips">${chips}</div>
                <div class="rh-reqs">${reqRows}</div>
                <details class="rh-td"><summary>Текст повідомлення</summary><textarea class="rh-text" rows="6">${esc(textFor(g, g.items, who))}</textarea></details>
                <div class="rh-acts">${phones}
                    <button type="button" class="btn btn-secondary" data-rh-skip="${i}" title="Сховати цього перевізника для цих запитів на ${CFG.skipDays} днів">Пропустити</button>
                    <details class="qm-whyd"><summary>чому</summary><div class="qm-why">${g.best.why.map(esc).join(" · ")} · 🚛 ${esc(t.tractor)}</div></details>
                </div>
                <div class="rh-done" hidden></div>
            </div>`;
        }).join("");
        updNext();
    }

    function paintLimit() {
        const L = window.furaViberLimit?.state();
        overlay.querySelector(".rh-limit").textContent = L ? L.text : "";
    }
    function updNext() {
        const next = overlay.querySelector(".rh-card:not(.sent):not(.skipped) [data-rh-send]");
        const b = overlay.querySelector('[data-rh="next"]');
        b.disabled = !next;
        b.textContent = next ? `▶ Наступний у ${MSGR[opt.msgr].name} (${overlay.querySelectorAll(".rh-card.sent").length + 1} з ${overlay.querySelectorAll(".rh-card:not(.skipped)").length})` : "Усім написано ✅";
    }

    function checkedItems(i) {
        const g = state.list[i];
        return g.items.filter((_, k) => overlay.querySelector(`[data-rh-req="${i}:${k}"]`)?.checked);
    }

    async function logRows(i, action, phone) {
        const g = state.list[i];
        const items = action === "sent" ? checkedItems(i) : g.items;
        const rows = items.map(({ r, x }) => ({
            carrier_id: String(g.c.id), edrpou: g.c.edrpou || null, request_id: r.id, action,
            phone: phone || null, plate: x.g.best.t.tractor || null, score: Math.round(x.score * 10) / 10,
            staff_id: me()?.id != null ? String(me().id) : null,
        }));
        if (!rows.length) return null;
        const { error } = await client().from("return_hint_log").insert(rows);
        return error;
    }

    async function send(i, k) {
        const card = overlay.querySelector(`[data-rh-card="${i}"]`);
        const g = state.list[i];
        const items = checkedItems(i);
        if (!items.length) return alert("Позначте хоча б один запит.");
        const L = window.furaViberLimit?.state();
        if (L && !L.ok) { paintLimit(); return alert(L.text + "\nТак Viber не заблокує ваш номер."); }
        const [who, d] = g.phones[k];
        const ta = card.querySelector(".rh-text");
        const text = ta.dataset.edited ? ta.value.trim() : textFor(g, items, who);
        const m = opt.msgr;
        if (m === "whatsapp") {
            // одна вкладка WhatsApp на всі повідомлення — текст уже стоїть у полі, лишається Enter
            window.open(`https://wa.me/${d}?text=${encodeURIComponent(text)}`, "fura_wa");
        } else if (m === "telegram") {
            // Telegram за номером не підставляє текст — копіюємо, у чаті ⌘V і Enter
            window.furaCopyText ? window.furaCopyText(text) : navigator.clipboard?.writeText(text);
            location.href = `tg://resolve?phone=${d}`;
        } else {
            window.furaViber ? window.furaViber(d, text) : (location.href = `viber://chat?number=%2B${d}`);
        }
        window.furaViberLimit?.hit();
        card.classList.add("sent");
        const done = card.querySelector(".rh-done");
        done.hidden = false;
        done.textContent = m === "telegram"
            ? "✓ Відкрито в Telegram, текст скопійовано — у чаті ⌘V і Enter. Якщо чат не відкрився: у людини немає Telegram на цей номер або закрито пошук за номером."
            : `✓ Відкрито у ${MSGR[m].name} — надішліть повідомлення там.`;
        const err = await logRows(i, "sent", d);
        if (err) done.textContent += ` (не записано в журнал: ${err.message})`;
        paintLimit();
        updNext();
        badge();
    }

    async function skip(i) {
        const card = overlay.querySelector(`[data-rh-card="${i}"]`);
        const err = await logRows(i, "skip");
        if (err) return alert("Не вдалося: " + err.message);
        card.classList.add("skipped");
        updNext();
        badge();
    }

    function onChange(e) {
        const m = e.target.dataset?.rhReq;
        if (!m) return;
        const i = Number(m.split(":")[0]);
        const card = overlay.querySelector(`[data-rh-card="${i}"]`);
        const ta = card.querySelector(".rh-text");
        if (!ta.dataset.edited) ta.value = textFor(state.list[i], checkedItems(i), state.list[i].phones[0]?.[0] || "");
    }

    function paintOpts() {
        if (!overlay) return;
        const m = opt.msgr;
        overlay.querySelectorAll("[data-rh-msgr]").forEach((b) => b.classList.toggle("on", b.dataset.rhMsgr === m));
        const q = (c) => overlay.querySelector(c);
        q(".rh-o-short").checked = opt.short;
        q(".rh-o-greet").checked = opt.greet;
        q(".rh-o-g").checked = !!window.furaViberG?.();
        q(".rh-opt-g").hidden = m !== "viber";
        if (document.activeElement !== q(".rh-o-price")) q(".rh-o-price").value = opt.price;
        if (document.activeElement !== q(".rh-o-sign")) q(".rh-o-sign").value = opt.sign;
        q(".rh-o-sign").hidden = opt.short;
        q(".rh-o-note").textContent = m === "viber"
            ? (opt.short ? "Короткий текст Viber вставить у поле сам — лишиться Enter" : window.furaViberG?.() ? "У Viber натисніть «ґ»" : "Довгий текст: у Viber ⌘V і Enter")
            : m === "whatsapp" ? "WhatsApp відкриється з готовим текстом — лишиться Enter"
            : "Telegram: текст копіюється, у чаті ⌘V і Enter";
    }
    function retext() {
        if (!state || !overlay) return;
        overlay.querySelectorAll("[data-rh-card]").forEach((card) => {
            const i = Number(card.dataset.rhCard);
            const ta = card.querySelector(".rh-text");
            if (ta && !ta.dataset.edited) ta.value = textFor(state.list[i], checkedItems(i).length ? checkedItems(i) : state.list[i].items, state.list[i].phones[0]?.[0] || "");
        });
        paintOpts();
    }

    function onClick(e) {
        if (e.target === overlay) return overlay.classList.remove("active");
        const mb = e.target.closest("[data-rh-msgr]");
        if (mb) { LSset("fura_rh_msgr", mb.dataset.rhMsgr); paintOpts(); if (state) render(); return; }
        const act = e.target.closest("[data-rh]")?.dataset.rh;
        if (act === "close") return overlay.classList.remove("active");
        if (act === "refresh") {
            if (!selValid()) return open();
            overlay.querySelector(".rh-list").innerHTML = `<p class="qm-empty">Оновлюю…</p>`;
            return load(true).then(render, (err) => (overlay.querySelector(".rh-list").innerHTML = `<p class="qm-empty">Помилка: ${esc(err.message || err)}</p>`));
        }
        if (act === "next") return overlay.querySelector(".rh-card:not(.sent):not(.skipped) [data-rh-send]")?.click();
        const sb = e.target.closest("[data-rh-send]");
        if (sb) return send(Number(sb.dataset.rhSend), Number(sb.dataset.rhPh));
        const sk = e.target.closest("[data-rh-skip]");
        if (sk) return skip(Number(sk.dataset.rhSkip));
    }

    /* ---------- Кнопка в шапці + лічильник ---------- */
    function badge() {
        const b = document.getElementById("returnHintsBtn");
        if (!b || !state) return;
        const n = overlay ? state.list.length - overlay.querySelectorAll(".rh-card.sent, .rh-card.skipped").length : state.list.length;
        const el = b.querySelector(".rh-badge");
        el.textContent = n > 0 ? String(n) : "";
        el.hidden = !(n > 0);
    }

    function mountButton() {
        const s = me();
        if (!s || !roleOk(s, ["logist", "head", "admin"]) || document.getElementById("returnHintsBtn")) return;
        const anchor = document.getElementById("openRequestModalBtn");
        if (!anchor) return;
        anchor.insertAdjacentHTML("beforebegin", `<button type="button" class="btn btn-secondary rh-btn" id="returnHintsBtn" title="Імпорт: хто щойно поїхав у країну завантаження. Експорт: хто поїхав у країну розвантаження і повертається. Кому написати.">↩ Зворотні <span class="rh-badge" hidden></span></button>`);
        document.getElementById("returnHintsBtn").addEventListener("click", () => open());
        // лічильник — у фоні, лише якщо запит уже обрано
        setTimeout(() => load(false).catch(() => null), 4000);
    }

    // Чекаємо, поки requests.js завантажить співробітника і запити
    let tries = 0;
    const wait = setInterval(() => {
        if ((me() && lib() && reqs().length) || ++tries > 120) {
            clearInterval(wait);
            if (me() && lib()) mountButton();
        }
    }, 500);

    // Кнопка «↩ Зворотні» у картці запиту — одразу під цей запит
    document.addEventListener("click", (e) => {
        const b = e.target.closest("[data-rh-open]");
        if (!b || !lib()) return;
        e.preventDefault();
        open(b.dataset.rhOpen);
    });

    window.furaReturnHints = { open, CFG, _test: { compute, textFor, genitive, myRequests, lineOf } };
})();

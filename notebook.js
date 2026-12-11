/* ================================================================= *
 * FURA — «БЛОКНОТ ЗАПИТІВ»: особисті нотатки по запитах               *
 * Як Google-таблиця «ЗАПРОСИ»: напрямок, адреси, вантаж, авто,         *
 * коментар, статус + скільки завгодно перевізників з ціною.           *
 * Таблиця my_requests (notebook.sql) — кожен бачить лише свої.        *
 * ================================================================= */

const SUPABASE_URL = "https://prbfscwmemshwigiftha.supabase.co";
const SUPABASE_KEY =
    "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InByYmZzY3dtZW1zaHdpZ2lmdGhhIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTA0MjA4MzEsImV4cCI6MjEwNTk5NjgzMX0.3o4STZHL9hpamTCNofPemPTDWyWfR3xOK6TZnUXlWyE";

const sbClient = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY);

/* Аватарка перевізника: фото/логотип з Lardi (logo_url у картці), інакше — перші літери назви */
function nbAvatar(name, logo) {
    const nm = String(name || "").replace(/^(ТОВ|ПП|ФОП|ПРАТ|ТЗОВ|ПАТ|АТ|ФГ)\s+/i, "").replace(/["«»']/g, "").trim();
    const ini = (nm.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join("") || "?").toUpperCase();
    const safe = /^https:\/\//i.test(String(logo || "")) ? String(logo).replace(/"/g, "%22") : "";
    return `<span class="nb-ava" aria-hidden="true">${safe ? `<img src="${safe}" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="this.remove()">` : ""}<span>${ini.replace(/[<>&]/g, "")}</span></span>`;
}

// Керівник переглядає чужий блокнот — будь-яка спроба змінити запис нічого не робить
let NB_VIEW = "";      // user_id колеги, чий блокнот відкрито ("" — свій)
let NB_VIEW_NAME = "";
try { const v = JSON.parse(sessionStorage.getItem("fura_nb_view") || "null"); if (v?.id) { NB_VIEW = v.id; NB_VIEW_NAME = v.name || ""; } } catch (_) { /* */ }
(() => {
    const realFrom = sbClient.from.bind(sbClient);
    const RO_ERR = { data: null, error: { message: "Це блокнот колеги — лише перегляд" } };
    const ro = () => new Proxy(function () {}, {
        get: (_, k) => (k === "then" ? (ok, bad) => Promise.resolve(RO_ERR).then(ok, bad) : () => ro()),
    });
    sbClient.from = (table) => {
        const q = realFrom(table);
        if (table !== "my_requests" || !NB_VIEW) return q;
        return new Proxy(q, { get: (t, k) => (["insert", "update", "delete", "upsert"].includes(k) ? () => ro() : typeof t[k] === "function" ? t[k].bind(t) : t[k]) });
    };
})();

async function logout() {
    await sbClient.auth.signOut();
    window.location.href = "login.html";
}

function toggleSidebar() {
    document.body.classList.toggle("sidebar-collapsed");
    const icon = document.querySelector("#sidebarToggleBtn i");
    if (icon) {
        icon.classList.toggle("bx-chevron-left");
        icon.classList.toggle("bx-chevron-right");
    }
}

const NB = (() => {
    const $ = (s, r = document) => r.querySelector(s);
    const esc = (s) =>
        String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#039;" })[c]);
    const norm = (s) => String(s || "").toLowerCase().replace(/[’'`"]/g, "").replace(/\s+/g, " ").trim();

    const STATUSES = [
        { k: "Актуальне", cls: "ok" },
        { k: "Прорахунок", cls: "calc" },
        { k: "Чекаю відповідь", cls: "wait" },
        { k: "Закрито", cls: "done" },
        { k: "Відмова", cls: "no" },
    ];
    const stCls = (s) => (STATUSES.find((x) => x.k === s) || {}).cls || "none";
    const PAGE = 60;

    let ROWS = [];
    let me = null;
    const NB_EMBED = new URLSearchParams(location.search).get("embed") === "1";
    // перевізник, з картки якого відкрили Блокнот, — підсвічуємо
    const NB_HL = (() => { const u = new URLSearchParams(location.search); const id = u.get("hlid") || "", code = (u.get("hlcode") || "").replace(/\D/g, "").replace(/^0+/, ""); return id || code ? { id, code } : null; })();
    const st = { fav: false, sugFor: "", focus: "", q: "", status: new Set(), dir: new Set(), truck: new Set(), has: new Set(), region: new Set(), city: new Set(), side: "any", period: "", sort: "upd", shown: PAGE };
    const dt = (v) => (v ? new Date(v).toLocaleString("uk-UA", { day: "2-digit", month: "2-digit", year: "2-digit", hour: "2-digit", minute: "2-digit" }) : "");
    const keyC = (c) => [c.id || "", c.name || "", c.edrpou || ""].join("|");
    let editing = null;

    /* ---------- завантаження ---------- */
    /* ---------- запам'ятовуємо, де ви були: фільтри, пошук, прокрутка ---------- */
    const STATE_KEY = "fura_nb_state";
    const SETS = ["status", "dir", "truck", "has", "region", "city"];
    function saveState() {
        try {
            const o = { fav: st.fav, sugFor: st.sugFor, qready: QS.stage === "ready", qopt: QS.opt, focus: st.focus, q: st.q, period: st.period, sort: st.sort, side: st.side, shown: st.shown, scroll: $(".nb-scroll")?.scrollTop || 0 };
            SETS.forEach((k) => (o[k] = [...st[k]]));
            localStorage.setItem(STATE_KEY, JSON.stringify(o));
        } catch (_) { /* без пам'яті */ }
    }
    let savedScroll = 0;
    function restoreState() {
        let o = null;
        try { o = JSON.parse(localStorage.getItem(STATE_KEY) || "null"); } catch (_) { o = null; }
        if (!o) return;
        st.focus = o.focus || "";
        st.fav = !!o.fav;
        st.sugFor = o.sugFor || "";
        QS.wasReady = !!o.qready;
        if (o.qopt && typeof o.qopt === "object") Object.assign(QS.opt, o.qopt); st.q = o.q || ""; st.period = o.period || ""; st.sort = o.sort || "upd"; st.side = o.side || "any";
        st.shown = Math.max(PAGE, Number(o.shown) || PAGE);
        SETS.forEach((k) => (st[k] = new Set(Array.isArray(o[k]) ? o[k] : [])));
        $("#nbQ").value = st.q; $("#nbPeriod").value = st.period; $("#nbSort").value = st.sort; $("#nbSide").value = st.side;
        savedScroll = Number(o.scroll) || 0;
    }
    // список із попереднього відкриття — щоб показати одразу, поки йде свіже завантаження
    const ROWS_KEY = "fura_nb_rows";
    function cacheRows() { try { sessionStorage.setItem(ROWS_KEY, JSON.stringify(ROWS.map(({ _hay, _places, ...r }) => r))); } catch (_) { /* завеликий */ } }
    function scrollBack() { if (savedScroll) $(".nb-scroll").scrollTop = savedScroll; }

    // картка перевізника у вікні поверх Блокнота (глобальний пошук) додала його в запис — оновити
    window.furaNbReload = () => load().catch(() => {});
    async function load() {
        try {
            const cached = NB_VIEW ? null : JSON.parse(sessionStorage.getItem(ROWS_KEY) || "null");
            if (Array.isArray(cached) && cached.length && !ROWS.length) { ROWS = cached; render(); scrollBack(); }
        } catch (_) { /* без кешу */ }
        const { data: s } = await sbClient.auth.getSession();
        me = s?.session?.user || null;
        if (!me) { location.href = "login.html"; return; }
        if (NB_VIEW === me.id) { NB_VIEW = ""; NB_VIEW_NAME = ""; }
        document.body.classList.toggle("nb-readonly", !!NB_VIEW);
        setupWho();
        const all = [];
        for (let from = 0; from < 50000; from += 1000) {
            const { data, error } = await sbClient.from("my_requests").select("*").eq("user_id", NB_VIEW || me.id).order("updated_at", { ascending: false }).range(from, from + 999);
            if (error) {
                $("#nbList").innerHTML = `<div class="nb-empty nb-bad">Немає таблиці «Блокнота»: ${esc(error.message)}.<br>Виконайте <b>notebook.sql</b> у Supabase → SQL Editor.</div>`;
                return;
            }
            all.push(...(data || []));
            if (!data || data.length < 1000) break;
        }
        const sc = $(".nb-scroll"), keep = sc.scrollTop;
        if (NB_VIEW) {  // чужий блокнот: лише показати, нічого не синхронізувати й не кешувати
            ROWS = all;
            render();
            sc.scrollTop = 0;
            loadLinks().then(() => { const k = sc.scrollTop; render(); sc.scrollTop = k; }).catch(() => {});
            return;
        }
        if (ROWS.length) {
            const ids = new Set(all.map((r) => r.id));
            const gone = ROWS.filter((r) => r.id && !ids.has(r.id) && !trashGet().some((x) => x.id === r.id));
            if (gone.length) trashPut(gone);
        }
        ROWS = all;
        cacheRows();
        render();
        sc.scrollTop = savedScroll || keep;
        savedScroll = 0;
        loadLinks().then(() => { const k = sc.scrollTop; render(); sc.scrollTop = k; }).catch(() => {});
        syncRequests().catch((e) => console.warn("Запити → Блокнот:", e));
        geoQueue();
        // підбір з черги був відкритий до оновлення сторінки — відкриваємо знову
        if (st.sugFor && !QS.started) {
            const r = ROWS.find((x) => x.id === st.sugFor);
            QS.started = true;
            if (r) openQueueSuggest(r, true); else st.sugFor = "";
        }
    }

    /* ---------- Керівник: чий блокнот показати (лише перегляд) ---------- */
    let whoReady = false;
    async function setupWho() {
        const sub = $(".nb-sub");
        if (sub) sub.innerHTML = NB_VIEW
            ? `<b class="nb-ro-tag">👀 ${esc(NB_VIEW_NAME || "колега")}</b> · лише перегляд`
            : "мої запити й перевізники · бачите ви і керівник";
        if (whoReady) return;
        whoReady = true;
        const { data, error } = await sbClient.rpc("notebook_owners");
        if (error || !Array.isArray(data) || !data.length) return; // не керівник або ще не виконано notebook_boss.sql
        const sel = document.createElement("select");
        sel.id = "nbWho";
        sel.className = "nb-sel nb-who";
        sel.title = "Чий блокнот показати (керівник бачить усіх, лише перегляд)";
        const mine = data.find((o) => o.user_id === me.id);
        sel.innerHTML = `<option value="">📒 Мій блокнот${mine ? ` (${mine.cnt})` : ""}</option>` +
            data.filter((o) => o.user_id !== me.id).map((o) => `<option value="${esc(o.user_id)}">👀 ${esc(o.name || o.email)} (${o.cnt})</option>`).join("");
        sel.value = NB_VIEW;
        sel.addEventListener("change", () => {
            NB_VIEW = sel.value;
            NB_VIEW_NAME = NB_VIEW ? sel.selectedOptions[0].textContent.replace(/^👀\s*/, "").replace(/\s*\(\d+\)$/, "") : "";
            try { sessionStorage.setItem("fura_nb_view", JSON.stringify(NB_VIEW ? { id: NB_VIEW, name: NB_VIEW_NAME } : null)); } catch (_) { /* */ }
            ROWS = [];
            st.focus = "";
            $("#nbList").innerHTML = '<div class="nb-empty">Завантаження…</div>';
            load();
        });
        $(".nb-title")?.appendChild(sel);
    }

    /* ---------- «Запити» FURA, де я логіст → у Блокнот ---------- */
    let REQS = new Map(); // id запиту → запит (для статусу й посилання)
    const ACTIVE_REQ = ["Запит", "Відповідь", "В роботі"];
    const title = (x) => String(x || "").trim().toLowerCase().replace(/(^|[\s-])([a-zа-яіїєґ])/g, (m, a, b) => a + b.toUpperCase());
    const logistIds = (r) => (Array.isArray(r.logistician_ids) && r.logistician_ids.length ? r.logistician_ids : r.logistician_id ? [r.logistician_id] : []).map(String);
    function fromRequest(q) {
        const d = (v) => (v ? String(v).slice(0, 10).split("-").reverse().join(".") : "");
        const when = q.desired_date ? `${d(q.desired_date)}${q.desired_date_to ? " – " + d(q.desired_date_to) : ""}` : "";
        return {
            request_id: q.id,
            direction: [title(q.load_country), title(q.unload_country)].filter(Boolean).join(" - ") || null,
            addresses: [q.load_address || title(q.load_country), q.unload_address || title(q.unload_country)].filter(Boolean).join(" - ") || null,
            cargo: [q.cargo, q.weight ? `${q.weight}${/т|t|кг/i.test(q.weight) ? "" : " т"}` : ""].filter(Boolean).join(", ") || null,
            truck: q.transport_type || null,
            comment: [when, q.request_type].filter(Boolean).join(" · ") || null,
            status: "Актуальне",
            carriers: [],
        };
    }
    // Дати в записі — завжди з самого запиту (Sales міг змінити дати або повторити запит)
    const dmyFull = (v) => (v ? String(v).slice(0, 10).split("-").reverse().join(".") : "");
    const DATE_RANGE = /\d{2}\.\d{2}\.\d{4}(\s*[–-]\s*\d{2}\.\d{2}\.\d{4})?/;
    function liveComment(r) {
        const q = r.request_id && REQS.get(r.request_id);
        const c = String(r.comment || "");
        if (!q || !("desired_date" in q)) return c;
        const when = q.desired_date ? `${dmyFull(q.desired_date)}${q.desired_date_to ? " – " + dmyFull(q.desired_date_to) : ""}` : "";
        if (DATE_RANGE.test(c)) return when ? c.replace(DATE_RANGE, when) : c.replace(DATE_RANGE, "").replace(/^\s*·\s*/, "");
        return when ? [when, c].filter(Boolean).join(" · ") : c;
    }
    // Перша дата, записана в нотатці («02.11.2026 – 27.11.2026 · …») → "2026-11-02"
    const commentDate = (c) => { const m = String(c || "").match(/(\d{2})\.(\d{2})\.(\d{4})/); return m ? `${m[3]}-${m[2]}-${m[1]}` : ""; };
    async function syncRequests() {
        const { data: staff } = await sbClient.from("staff").select("id, email").ilike("email", me.email).limit(1);
        const sid = staff?.[0]?.id;
        if (!sid) return;
        const { data: reqs, error } = await sbClient.from("requests").select("*").in("status", ACTIVE_REQ).order("created_at", { ascending: false }).limit(2000);
        if (error) return;
        const mine = (reqs || []).filter((q) => logistIds(q).includes(String(sid)));
        // статуси для вже пов'язаних записів (навіть якщо запит уже закрито)
        const linked = ROWS.map((r) => r.request_id).filter(Boolean);
        const map = new Map(mine.map((q) => [q.id, q]));
        const extra = linked.filter((id) => !map.has(id));
        for (let i = 0; i < extra.length; i += 200) {
            const { data } = await sbClient.from("requests").select("id, status, client, created_at, desired_date, desired_date_to, request_type, load_address, unload_address, load_country, unload_country, cargo").in("id", extra.slice(i, i + 200));
            (data || []).forEach((q) => map.set(q.id, q));
        }
        REQS = map;
        const have = new Set(linked);
        const add = mine.filter((q) => !have.has(q.id)).map(fromRequest);
        if (add.length) {
            const { data, error: e2 } = await sbClient.from("my_requests").insert(add).select("*");
            if (e2) {
                if (/request_id/.test(e2.message)) console.warn("Виконайте notebook_requests.sql у Supabase");
                else console.warn(e2.message);
            } else if (data?.length) {
                ROWS = [...data, ...ROWS];
                cacheRows();
            }
        }
        const sc = $(".nb-scroll"), k = sc.scrollTop;
        render();
        sc.scrollTop = k;
    }

    /* ---------- «→» перейти в цей запит у «Запитах» (дати відповідь) ---------- */
    // запис без зв'язку — шукаємо серед моїх запитів той самий маршрут і тихо зв'язуємо
    const cityKey = (v) => norm(String(v || "").split(/[,(]/)[0]).replace(/\s+/g, " ").trim();
    function guessRequest(r) {
        const hay = norm(r.addresses || "");
        if (!hay) return null;
        let best = null, bestScore = 0;
        for (const q of REQS.values()) {
            if (!q.load_address && !q.load_country) continue;
            const a = cityKey(q.load_address || q.load_country), b = cityKey(q.unload_address || q.unload_country);
            if (!a || !b || !hay.includes(a) || !hay.includes(b)) continue;
            // той самий маршрут, але інші дати — це інший (старий або повторений) запит, не зв'язуємо
            const cd = commentDate(r.comment);
            if (cd && q.desired_date && Math.abs(new Date(cd) - new Date(String(q.desired_date).slice(0, 10))) > 3 * 864e5) continue;
            let sc = 2;
            const cw = norm(q.cargo || "").split(" ").filter((w) => w.length >= 4);
            if (cw.some((w) => norm(r.cargo || "").includes(w.slice(0, 5)))) sc += 2;
            if (sc > bestScore) { best = q; bestScore = sc; }
        }
        return best;
    }
    const linking = new Set();
    function reqGoHtml(r) {
        let id = r.request_id;
        if (!id) {
            const q = guessRequest(r);
            if (q) {
                id = q.id;
                if (!linking.has(r.id)) { // запам'ятовуємо зв'язок
                    linking.add(r.id);
                    sbClient.from("my_requests").update({ request_id: q.id }).eq("id", r.id).then(({ error }) => { if (!error) r.request_id = q.id; }).catch(() => {});
                }
            }
        }
        if (!id) return `<span class="nb-rbtn nb-go nb-go-off" title="Цей запис не пов'язаний із запитом у «Запитах» (створений вручну)"><i class="bx bx-right-arrow-alt"></i></span>`;
        const st0 = REQS.get(id)?.status;
        return `<a class="nb-rbtn nb-go" href="requests.html?open=${encodeURIComponent(id)}" title="Перейти в цей запит у «Запитах»${st0 ? " (" + esc(st0) + ")" : ""} — дати відповідь"><i class="bx bx-right-arrow-alt"></i></a>`;
    }

    /* ---------- перевізники: Ларді (профіль з картки FURA) і чи стоять зараз у Черзі ---------- */
    let LINKS = new Map(); // id картки FURA → { lardi }
    let DEALS = new Map(); // id → { n, last }
    let QUEUE = new Map(); // ЄДРПОУ → [{ checkpoint, entry_at, tractor }]
    const qKey = (c) => String(c || "").replace(/\D/g, "").replace(/^0+/, "");
    async function loadLinks() {
        const cs = ROWS.flatMap((r) => r.carriers || []);
        const ids = [...new Set(cs.map((c) => c.id).filter(Boolean))];
        const map = new Map();
        for (let i = 0; i < ids.length; i += 300) {
            const { data } = await sbClient.from("carriers").select("id, name, edrpou, profile_url, region_ukr, city, logo_url").in("id", ids.slice(i, i + 300));
            (data || []).forEach((c) => map.set(String(c.id), { name: c.name || "", lardi: c.profile_url || "", edrpou: c.edrpou || "", region: c.region_ukr || "", city: c.city || "", logo: c.logo_url || "" }));
        }
        // скільки угод уже було з цим перевізником у FURA
        const deals = new Map();
        for (let i = 0; i < ids.length; i += 300) {
            const { data } = await sbClient.from("deals").select("carrier_id, load_date").in("carrier_id", ids.slice(i, i + 300)).limit(5000);
            (data || []).forEach((d) => { const k = String(d.carrier_id); const o = deals.get(k) || { n: 0, last: "" }; o.n++; if ((d.load_date || "") > o.last) o.last = d.load_date || ""; deals.set(k, o); });
        }
        DEALS = deals;
        LINKS = map;
        // хто з цих перевізників зараз у черзі на кордоні (останній знімок «Черги»)
        const codes = [...new Set([...cs.map((c) => c.edrpou), ...[...map.values()].map((x) => x.edrpou)].map(qKey).filter(Boolean))];
        const { data: sync } = await sbClient.from("echerha_sync").select("sync_id").eq("id", 1).maybeSingle();
        const q = new Map();
        if (sync?.sync_id && codes.length) {
            const variants = [...new Set(codes.flatMap((c) => [c, c.padStart(8, "0")]))];
            for (let i = 0; i < variants.length; i += 300) {
                const { data } = await sbClient.from("echerha_queue").select("edrpou, checkpoint, entry_at, tractor").eq("sync_id", sync.sync_id).in("edrpou", variants.slice(i, i + 300));
                (data || []).forEach((x) => { const k = qKey(x.edrpou); (q.get(k) || q.set(k, []).get(k)).push(x); });
            }
        }
        QUEUE = q;
    }
    const lardiOf = (c) => (c.id && LINKS.get(String(c.id))?.lardi) || "";
    // Область перевізника з картки FURA: «ОДЕСЬКА ОБЛ., Ізмаїл»
    const regionOf = (c) => {
        const x = c.id && LINKS.get(String(c.id));
        if (!x || !x.region) return "";
        const city = String(x.city || "").split(",")[0].trim();
        return x.region + (city && !x.region.toLowerCase().includes(city.toLowerCase()) ? ", " + city : "");
    };
    const queueOf = (c) => QUEUE.get(qKey(c.edrpou || (c.id && LINKS.get(String(c.id))?.edrpou))) || [];

    /* ---------- місця: країна / регіон (воєводство, область) / місто ---------- */
    const CC = {
        "україна": "ua", "польща": "pl", "польша": "pl", "німеччина": "de", "литва": "lt", "латвія": "lv", "естонія": "ee", "чехія": "cz",
        "словаччина": "sk", "угорщина": "hu", "румунія": "ro", "молдова": "md", "болгарія": "bg", "австрія": "at", "італія": "it",
        "іспанія": "es", "франція": "fr", "бельгія": "be", "нідерланди": "nl", "голландія": "nl", "данія": "dk", "фінляндія": "fi",
        "швеція": "se", "норвегія": "no", "швейцарія": "ch", "словенія": "si", "хорватія": "hr", "сербія": "rs", "греція": "gr", "македонія": "mk", "північна македонія": "mk",
        "португалія": "pt", "туреччина": "tr", "грузія": "ge", "казахстан": "kz", "велика британія": "gb", "великобританія": "gb",
        "люксембург": "lu", "ірландія": "ie", "європа": "",
    };
    const CNAME = { ua: "Україна", pl: "Польща", de: "Німеччина", lt: "Литва", lv: "Латвія", ee: "Естонія", cz: "Чехія", sk: "Словаччина", hu: "Угорщина",
        ro: "Румунія", md: "Молдова", bg: "Болгарія", at: "Австрія", it: "Італія", es: "Іспанія", fr: "Франція", be: "Бельгія", nl: "Нідерланди",
        dk: "Данія", fi: "Фінляндія", se: "Швеція", no: "Норвегія", ch: "Швейцарія", si: "Словенія", hr: "Хорватія", rs: "Сербія", gr: "Греція", mk: "Північна Македонія",
        pt: "Португалія", tr: "Туреччина", ge: "Грузія", kz: "Казахстан", gb: "Велика Британія", lu: "Люксембург", ie: "Ірландія" };
    const GEO_KEY = "fura_nb_geo";
    let GEO = {};
    try { GEO = JSON.parse(localStorage.getItem(GEO_KEY) || "{}"); } catch (_) { GEO = {}; }
    const saveGeo = () => { try { localStorage.setItem(GEO_KEY, JSON.stringify(GEO)); } catch (_) { /* повна пам'ять */ } };
    const shortReg = (s) => String(s || "").replace(/\s*(воєводство|województwo|область|oblast|region|kraj|județul|megye)\s*/gi, " ").replace(/\s+/g, " ").trim();
    // «Гданськ - Кожичі, Львівська область» → [{side:'from', text:'Гданськ', cc:'pl'}, {side:'to', ...}]
    function placesOf(r) {
        if (r._places) return r._places;
        const ccs = String(r.direction || "").split(/\s*[-–—]\s*/).map((x) => CC[norm(x)] ?? "");
        const txt = String(r.addresses || "").replace(/={3,}/g, "\n");
        const parts = txt.split(/\s+[-–—]\s+|\n+/).map((x) => x.trim()).filter((x) => x.length > 1);
        if (!parts.length) return (r._places = []);
        const pick = parts.length === 1 ? [[parts[0], "from"]] : [[parts[0], "from"], [parts[parts.length - 1], "to"]];
        return (r._places = pick.map(([text, side]) => {
            let cc = side === "from" ? ccs[0] || "" : ccs[ccs.length - 1] || "";
            const named = Object.keys(CC).find((n) => CC[n] && norm(text).includes(n));
            if (named) cc = CC[named];
            const clean = text.replace(/\b\d{2}-?\d{3}\b/g, " ").replace(/\b(ТО|ТЛ|МП)\b/g, " ").replace(/,?\s*(вул|ул|str|ul)\.?\s.*$/i, "").replace(/\s+/g, " ").replace(/^[,\s]+|[,\s]+$/g, "");
            return { side, text: clean, cc };
        }));
    }
    const geoKey = (p) => `${p.cc}|${norm(p.text)}`;
    // Без сервера: «…, Львівська область» → регіон і місто з тексту
    function geoLocal(p) {
        const m = p.text.match(/([A-Za-zА-Яа-яІіЇїЄєҐґ'’-]+)\s+(область|обл\.?|воєводство|województwo)/i);
        const city = p.text.split(",")[0].replace(/^(с\.|м\.|смт|село|місто)\s*/i, "").trim();
        return { cc: p.cc, state: m ? m[1] : "", city };
    }
    function geoOf(p) { return GEO[geoKey(p)] || geoLocal(p); }
    let geoBusy = false;
    async function geoQueue() {
        if (geoBusy) return;
        const todo = [...new Map(ROWS.flatMap(placesOf).filter((p) => p.text && !GEO[geoKey(p)]).map((p) => [geoKey(p), p])).values()];
        if (!todo.length) return;
        geoBusy = true;
        let n = 0;
        for (const p of todo) {
            try {
                const { data } = await sbClient.functions.invoke("fura-geo", { body: { action: "suggest", text: p.text.slice(0, 80), country: p.cc || undefined } });
                const r = (data?.results || [])[0];
                const loc = geoLocal(p);
                GEO[geoKey(p)] = r ? { cc: (r.country_code || p.cc || "").toLowerCase(), state: shortReg(r.state) || loc.state, city: r.city || r.name || loc.city } : { ...loc, miss: 1 };
            } catch (_) {
                GEO[geoKey(p)] = { ...geoLocal(p), miss: 1 };
            }
            if (++n % 10 === 0) { saveGeo(); fillSelects(); }
            await new Promise((ok) => setTimeout(ok, 250));
        }
        saveGeo();
        geoBusy = false;
        render();
    }
    const placeKeys = (r) => placesOf(r).filter((p) => st.side === "any" || p.side === st.side).map((p) => {
        const g = geoOf(p);
        const cn = CNAME[g.cc] || "Інше";
        return { country: `c:${cn}`, region: g.state ? `r:${cn} · ${shortReg(g.state)}` : "", city: g.city ? `m:${g.city}, ${cn}` : "" };
    });

    /* ---------- список ---------- */
    function hay(r) {
        if (!r._hay) r._hay = norm([r.direction, r.addresses, r.cargo, r.truck, r.comment, r.status,
            ...(r.carriers || []).map((c) => [c.name, c.edrpou, c.price, c.note, ...(c.contacts || []).map((k) => `${k.name} ${k.phone} ${String(k.phone || "").replace(/\D/g, "")}`)].join(" "))].join(" "));
        return r._hay;
    }
    // щойно створені / змінені запити показуємо, навіть якщо фільтри їх приховали б,
    // доки ви не зміните фільтри
    // пам'ятаємо і після перезавантаження сторінки (у межах вкладки)
    let KEEP = new Set(), keepSig = "";
    try { const k = JSON.parse(sessionStorage.getItem("fura_nb_keep") || "null"); if (k) { KEEP = new Set(k.ids); keepSig = k.sig; } } catch (_) { /* без пам'яті */ }
    const saveKeep = () => { try { sessionStorage.setItem("fura_nb_keep", JSON.stringify({ ids: [...KEEP], sig: keepSig })); } catch (_) { /* без пам'яті */ } };
    const filtSig = () => JSON.stringify([st.q, st.period, st.side, ...["status", "dir", "truck", "has", "region", "city"].map((k) => [...st[k]].sort())]);
    function filtered() {
        const words = norm(st.q).split(" ").filter(Boolean);
        const since = st.period ? Date.now() - Number(st.period) * 86400000 : 0;
        if (KEEP.size && filtSig() !== keepSig) { KEEP.clear(); saveKeep(); }
        const list = ROWS.filter((r) => KEEP.has(r.id) || match(r));
        return sortList(list);
        function match(r) {
            const cs = r.carriers || [];
            if (st.fav && !r.pinned) return false;
            if (st.status.size && !st.status.has(r.status || "—")) return false;
            if (st.dir.size && !st.dir.has((r.direction || "").trim())) return false;
            if (st.truck.size && !st.truck.has(norm(r.truck))) return false;
            if (st.region.size && !placeKeys(r).some((k) => st.region.has(k.country) || st.region.has(k.region))) return false;
            if (st.city.size && !placeKeys(r).some((k) => st.city.has(k.city))) return false;
            if (st.has.size && ![...st.has].some((h) => (h === "with" ? cs.length : h === "without" ? !cs.length : h === "req" ? r.request_id : cs.some((c) => c.id)))) return false;
            if (since && new Date(r.updated_at || r.created_at).getTime() < since) return false;
            return words.every((w) => hay(r).includes(w));
        }
    }
    function sortList(list) {
        // порядок за датою створення — зміни перевізника чи ціни не переносять запит на інше місце
        const t = (r) => new Date(r.created_at || r.updated_at).getTime() || 0;
        const tie = (a, b) => String(a.id).localeCompare(String(b.id));
        if (st.sort === "old") list.sort((a, b) => t(a) - t(b) || tie(a, b));
        else if (st.sort === "many") list.sort((a, b) => (b.carriers || []).length - (a.carriers || []).length || t(b) - t(a) || tie(a, b));
        else list.sort((a, b) => t(b) - t(a) || tie(a, b));
        // ❤️ постійні запити — завжди вгорі
        list.sort((a, b) => (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0));
        // відкрито з картки перевізника («Вже в Блокноті») — потрібний запис першим
        if (NB_EMBED && st.focus) { const i = list.findIndex((r) => r.id === st.focus); if (i > 0) list.unshift(...list.splice(i, 1)); }
        return list;
    }
    // випадаючий список з галочками — можна обрати кілька
    function msel(id, label, vals, set) {
        const el = $(id);
        const wasOpen = el.classList.contains("open");
        const scroll = el.querySelector(".nb-ms-panel")?.scrollTop || 0;
        const picked = vals.filter(([v]) => set.has(v));
        const txt = !picked.length ? label : picked.length === 1 ? picked[0][1] : `${label}: ${picked.length}`;
        const find = el.querySelector(".nb-ms-find")?.value || "";
        el.innerHTML = `<button type="button" class="nb-ms-btn ${picked.length ? "on" : ""}">${esc(txt)} <i class="bx bx-chevron-down"></i></button>
            <div class="nb-ms-panel">
                ${vals.length > 10 ? `<input class="nb-ms-find" placeholder="Пошук…" value="${esc(find)}" />` : ""}
                ${vals.map(([v, l, n, cls]) => `<label class="${cls || ""}" data-l="${esc(norm(l))}"${find && !norm(l).includes(norm(find)) ? " hidden" : ""}><input type="checkbox" value="${esc(v)}" ${set.has(v) ? "checked" : ""}/> <span>${esc(l)}</span>${n != null ? `<em>${n}</em>` : ""}</label>`).join("") || '<div class="nb-muted">немає</div>'}
                ${picked.length ? '<button type="button" class="nb-ms-clear">Очистити</button>' : ""}
            </div>`;
        el.classList.toggle("open", wasOpen);
        el.querySelector(".nb-ms-panel").scrollTop = scroll;
        el._set = set;
    }
    function fillSelects() {
        const count = (f) => { const m = new Map(); ROWS.forEach((r) => { const k = f(r); if (k) m.set(k, (m.get(k) || 0) + 1); }); return [...m].sort((a, b) => b[1] - a[1]); };
        msel("#nbDir", "Усі напрямки", count((r) => (r.direction || "").trim()).map(([k, n]) => [k, k, n]), st.dir);
        msel("#nbTruck", "Усі авто", count((r) => norm(r.truck)).map(([k, n]) => [k, k.toUpperCase(), n]), st.truck);
        const cn = (f) => ROWS.filter((r) => f(r.carriers || [])).length;
        // місця: країна → її регіони (воєводства / області); окремо міста
        const reg = new Map(), cities = new Map();
        ROWS.forEach((r) => {
            const ks = placeKeys(r);
            new Set(ks.flatMap((k) => [k.country, k.region]).filter(Boolean)).forEach((k) => reg.set(k, (reg.get(k) || 0) + 1));
            new Set(ks.map((k) => k.city).filter(Boolean)).forEach((k) => cities.set(k, (cities.get(k) || 0) + 1));
        });
        const regVals = [...reg].filter(([k]) => k.startsWith("c:")).sort((a, b) => b[1] - a[1]).flatMap(([k, n]) => {
            const cn = k.slice(2);
            return [[k, cn, n, "nb-ms-grp"], ...[...reg].filter(([r]) => r.startsWith(`r:${cn} · `)).sort((a, b) => b[1] - a[1]).map(([r, m]) => [r, r.slice(cn.length + 5), m, "nb-ms-sub"])];
        });
        msel("#nbRegion", "Країна / регіон", regVals, st.region);
        msel("#nbCity", "Місто", [...cities].sort((a, b) => b[1] - a[1]).map(([k, n]) => [k, k.slice(2), n]), st.city);
        msel("#nbHas", "Усі запити", [["with", "З перевізниками", cn((c) => c.length)], ["without", "Без перевізників", cn((c) => !c.length)], ["fura", "Перевізник є у FURA", cn((c) => c.some((x) => x.id))], ["req", "📋 З «Запитів» FURA", ROWS.filter((r) => r.request_id).length]], st.has);
    }
    function renderChips() {
        const n = (k) => ROWS.filter((r) => (k === "—" ? !r.status : r.status === k)).length;
        const chips = [{ k: "", label: `Усі ${ROWS.length}` }, ...STATUSES.map((s) => ({ k: s.k, label: `${s.k} ${n(s.k)}`, cls: s.cls })), { k: "—", label: `Без статусу ${n("—")}` }];
        const favN = ROWS.filter((r) => r.pinned).length;
        $("#nbStatus").innerHTML = `<button type="button" class="nb-chip nb-favchip ${st.fav ? "active" : ""}" data-favchip title="Постійні запити, які ви зараз обробляєте">❤️ Постійні ${favN}</button>` + chips.map((c) => `<button type="button" class="nb-chip ${c.cls ? "st-" + c.cls : ""} ${(c.k ? st.status.has(c.k) : !st.status.size) ? "active" : ""}" data-st="${esc(c.k)}">${esc(c.label)}</button>`).join("");
    }
    const cleanPrice = (p) => String(p || "").replace(/^\d{1,3}\s+(?=\d{3,5}\b)/, "");
    /* ---------- «＋ у відповідь»: обрані перевізники → форма «Дати відповідь» у «Запитах» ---------- */
    const ANS_KEY = "fura_nb_ans";
    const ansGet = () => { try { return JSON.parse(sessionStorage.getItem(ANS_KEY) || "{}"); } catch (_) { return {}; } };
    const ansSel = (rid) => new Set(ansGet()[rid] || []);
    function ansToggle(rid, key) {
        const all = ansGet();
        const set = new Set(all[rid] || []);
        set.has(key) ? set.delete(key) : set.add(key);
        all[rid] = [...set];
        try { sessionStorage.setItem(ANS_KEY, JSON.stringify(all)); } catch (_) { /* */ }
    }
    const ansKey = (c) => String(c.id || c.edrpou || c.name || "");
    // «4200-4300€» → ціна «4200-4300», валюта EUR
    function priceParts(p) {
        const t = cleanPrice(p);
        const cur = /€|eur|євро/i.test(t) ? "EUR" : /\$|usd|дол/i.test(t) ? "USD" : /грн|uah|₴/i.test(t) ? "UAH" : /pln|zł|зл/i.test(t) ? "PLN" : "";
        const m = t.replace(/\s+/g, "").match(/\d+(?:[.,]\d+)?(?:[-–]\d+(?:[.,]\d+)?)?/);
        return { price: m ? m[0].replace("–", "-") : "", currency: cur };
    }
    function sendToAnswer(r) {
        const sel = ansSel(r.id);
        const cs = (r.carriers || []).filter((c) => sel.has(ansKey(c)));
        const reqId = r.request_id || guessRequest(r)?.id;
        if (!reqId) return alert("Цей запис не пов'язаний із запитом у «Запитах».");
        if (!cs.length) return alert("Позначте перевізників кнопкою «＋ у відповідь» на їхніх картках.");
        const offers = cs.map((c) => {
            const pp = priceParts(c.price);
            const ph = (c.contacts || [])[0];
            return { price: pp.price, currency: pp.currency, carrier: c.name || c.edrpou || "", carrier_id: c.id || "",
                comment: [ph?.name, ph?.phone].filter(Boolean).join(" ").slice(0, 80) };
        });
        try { localStorage.setItem("fura_answer_prefill", JSON.stringify({ request_id: reqId, at: Date.now(), offers })); } catch (_) { /* */ }
        const all = ansGet(); delete all[r.id];
        try { sessionStorage.setItem(ANS_KEY, JSON.stringify(all)); } catch (_) { /* */ }
        location.href = `requests.html?open=${encodeURIComponent(reqId)}&answer=1`;
    }
    // назва записалась як заголовок поля («Найменування», «Назва»…) — беремо справжню з реєстру
    const BAD_NAME = /^(найменування|назва|перевізник|компанія|name)\s*:?$/i;
    const nameOf = (c) => { const n = String(c.name || "").trim(); return (!n || BAD_NAME.test(n)) && c.id && LINKS.get(String(c.id))?.name ? LINKS.get(String(c.id)).name : n; };
    function carrierHtml(c, i, r) {
        const name = esc(nameOf(c) || "Перевізник");
        const hl = NB_EMBED && NB_HL && ((NB_HL.id && String(c.id) === NB_HL.id) || (NB_HL.code && String(c.edrpou || LINKS.get(String(c.id))?.edrpou || "").replace(/\D/g, "").replace(/^0+/, "") === NB_HL.code));
        const reg = regionOf(c);
        const nameEl = `<div class="nb-cnrow">${nbAvatar(c.name, c.id && LINKS.get(String(c.id))?.logo)}<span class="nb-cname">${c.id ? '<i class="bx bxs-check-circle nb-infura" title="Є у FURA"></i> ' : ""}${name}</span>${cpBtn(c.name, "Копіювати назву")}</div>`;
        const on = r && ansSel(r.id).has(ansKey(c));
        return `<div class="nb-carrier${on ? " nb-ans-on" : ""}${hl ? " nb-hl" : ""}" data-ci="${i}" title="Натисніть, щоб відкрити">
            ${nameEl}
            ${r ? `<button type="button" class="nb-ansbtn${on ? " on" : ""}" data-ans="${esc(ansKey(c))}" title="${on ? "Прибрати з відповіді" : "Додати в «Дати відповідь» (ціна, перевізник)"}">${on ? "✓ у відповіді" : "＋ у відповідь"}</button>` : ""}
            ${c.edrpou ? `<button type="button" class="nb-code" data-copy="${esc(c.edrpou)}" title="Копіювати">${esc(c.edrpou)} <i class="bx bx-copy"></i></button>` : ""}
            ${reg ? `<div class="nb-creg" title="Область перевізника (з картки FURA)">📍 ${esc(reg)}</div>` : ""}
            ${c.price ? `<div class="nb-price">${esc(cleanPrice(c.price))}</div>` : ""}
            ${(c.contacts || []).slice(0, 2).map((k) => `<div class="nb-cph">📞 ${esc(k.name || "")}${k.name && k.phone ? " · " : ""}${k.phone ? `<button type="button" class="nb-code" data-copy="${esc(k.phone)}" title="Копіювати номер">${esc(k.phone)} <i class="bx bx-copy"></i></button>` : ""}</div>`).join("")}
            ${(c.contacts || []).length > 2 ? `<div class="nb-cph nb-muted">ще ${(c.contacts.length - 2)} контакт(и)</div>` : ""}
            ${c.note ? `<div class="nb-note">${esc(c.note)}</div>` : ""}
            ${(() => {
                const qu = queueOf(c), l = lardiOf(c);
                const d = c.id && DEALS.get(String(c.id));
                if (!qu.length && !l && !d) return "";
                return `<div class="nb-clinks">${d ? `<span class="nb-deals" title="Угод у FURA, остання ${esc(String(d.last).slice(0, 10))}">🤝 угод: ${d.n}</span>` : ""}${qu.length ? `<span class="nb-inq" title="${esc(qu.map((x) => `${x.tractor} — ${x.checkpoint}`).join("\n"))}">🚦 у черзі: ${qu.length}</span>` : ""}${l ? `<a href="${esc(l)}" target="_blank" rel="noopener" class="nb-lardi" title="Профіль на Ларді">Ларді ↗</a>` : ""}</div>`;
            })()}
            ${c.at ? `<div class="nb-cat">${esc(dt(c.at))}</div>` : ""}
        </div>`;
    }
    function rowHtml(r) {
        const cs = r.carriers || [];
        return `<div class="nb-row${st.focus === r.id ? " focus" : ""}" data-id="${esc(r.id)}">
            <div class="nb-main" data-edit title="Клік — зосередитись на цьому запиті · двічі — змінити">
                <div class="nb-top">
                    <button type="button" class="nb-heart${r.pinned ? " on" : ""}" data-rpin title="${r.pinned ? "Прибрати з постійних" : "Постійний запит — завжди вгорі"}">${r.pinned ? "❤️" : "🤍"}</button>
                    <span class="nb-status st-${stCls(r.status)}">${esc(r.status || "без статусу")}</span>
                    <span class="nb-dir">${esc(r.direction || "")}</span>
                    ${r.request_id ? `<a class="nb-req" href="requests.html?open=${encodeURIComponent(r.request_id)}" title="Відкрити запит у «Запитах»">📋 Запит${REQS.get(r.request_id)?.status ? " · " + esc(REQS.get(r.request_id).status) : ""}</a>` : ""}
                    <span class="nb-date" title="Коли запис востаннє змінювали">${new Date(r.updated_at || r.created_at).toLocaleDateString("uk-UA", { day: "2-digit", month: "2-digit" })}</span>
                    ${(() => { const n = (r.carriers || []).filter((c) => ansSel(r.id).has(ansKey(c))).length; return n ? `<button type="button" class="nb-ansgo" data-ansgo title="Відкрити «Дати відповідь» у «Запитах» з обраними перевізниками">✅ Дати відповідь (${n})</button>` : ""; })()}
                    ${reqGoHtml(r)}
                    <button type="button" class="nb-rbtn" data-redit title="Змінити"><i class="bx bx-edit-alt"></i></button>
                    <button type="button" class="nb-rbtn nb-rdel" data-rdel title="Видалити запит"><i class="bx bx-trash"></i></button>
                </div>
                <div class="nb-addr">${esc(r.addresses || "—")}</div>
                ${r.cargo ? `<div class="nb-cargo"><i class="bx bx-package"></i> ${esc(r.cargo)}</div>` : ""}
                <div class="nb-meta">${r.truck ? `<span class="nb-tag">${esc(r.truck)}</span>` : ""}${liveComment(r) ? `<span>${esc(liveComment(r))}</span>` : ""}</div>
            </div>
            <div class="nb-carriers">
                ${cs.map((c, i) => carrierHtml(c, i, r)).join("")}
                <button type="button" class="nb-addc" data-addc title="Додати перевізника"><i class="bx bx-plus"></i><span>${cs.length ? "" : "перевізник"}</span></button>
                ${loadsInUa(r) ? "" : `<button type="button" class="nb-addc nb-qbtn${st.sugFor === r.id ? " on" : ""}" data-qsug title="Машини, що зараз у черзі на виїзд або щойно пройшли кордон у бік завантаження">🚦<span>з черги</span></button>`}
                ${matchLink(r)}
            </div>
            ${st.sugFor === r.id && !loadsInUa(r) ? queueSuggestHtml(r) : ""}
            ${st.mFor === r.id ? matchSuggestHtml(r) : ""}
        </div>`;
    }

    // завантаження в Україні — черга на виїзд з України не допоможе, кнопку «з черги» не показуємо
    function loadsInUa(r) { try { return loadCc(r) === "ua"; } catch (e) { return false; } }

    /* ---------- «🎯 підібрати»: хто реально возить цим напрямком (митні дані + робота з нами) — прямо тут, як «з черги» ---------- */
    const MS = { opt: { body: true, fura: false, deals: false, phone: false, fresh: false, active: false, goods: false } };
    const C_DB = { "ПОЛЬЩА": ["ПОЛЬША", "ПОЛЬЩА"], "ВЕЛИКА БРИТАНІЯ": ["ВЕЛИКОБРИТАНІЯ"], "ОАЕ": ["ОБ ЄДНАНІ АРАБСЬКІ ЕМІРАТИ"] };
    function matchParams(r) {
        const [from, to] = String(r.direction || "").split(/\s*[-–—]\s*/).map((x) => x.trim().toUpperCase());
        const ua = (c) => c === "УКРАЇНА";
        if (to && ua(to) && from && !ua(from)) return { dir: "Імпорт", country: from };
        if (from && ua(from) && to && !ua(to)) return { dir: "Експорт", country: to };
        return null;
    }
    function matchLink(r) {
        if (!matchParams(r)) return "";
        return `<button type="button" class="nb-addc nb-mbtn${st.mFor === r.id ? " on" : ""}" data-msug title="Хто реально возить цим напрямком — за митними даними і роботою з нами">🎯<span>підібрати</span></button>`;
    }
    async function openMatchSuggest(r) {
        st.mFor = st.mFor === r.id ? "" : r.id;
        if (st.mFor) st.sugFor = ""; // одна панель за раз
        MS.r = r; MS.list = null; MS.err = ""; MS.shown = 60;
        if (!st.mFor) return render();
        st.focus = r.id;
        render();
        const p = matchParams(r);
        MS.p = p;
        try {
            const countries = C_DB[p.country] || [p.country];
            const rows = [];
            for (let from = 0; from < 20000; from += 1000) {
                const { data, error } = await sbClient.from("carrier_routes").select("edrpou, month, trucks, records, trailer_types, border, goods, cities, ua_region")
                    .in("country", countries).eq("direction", p.dir).order("id").range(from, from + 999);
                if (error) throw error;
                rows.push(...(data || []));
                if (!data || data.length < 1000) break;
            }
            const latest = rows.reduce((m, x) => (x.month > m ? x.month : m), "");
            const by = new Map();
            for (const x of rows) {
                const k = qKey(x.edrpou);
                const a = by.get(k) || { code: String(x.edrpou), trucks: 0, records: 0, months: new Set(), borders: new Map(), trailers: new Set(), goods: new Set(), cities: new Map() };
                a.trucks += x.trucks || 0; a.records += x.records || 0; a.months.add(x.month);
                if (x.border) a.borders.set(x.border, (a.borders.get(x.border) || 0) + (x.records || 0));
                String(x.trailer_types || "").split(";").map((t) => t.trim()).filter(Boolean).forEach((t) => a.trailers.add(t));
                String(x.goods || "").split(";").map((t) => t.trim()).filter(Boolean).slice(0, 2).forEach((t) => a.goods.add(t));
                String(x.cities || "").split(/,\s*/).forEach((c) => { const m = c.match(/^(.+?)(?:\s*\((\d+)\))?$/); if (m && m[1].trim()) a.cities.set(m[1].trim(), (a.cities.get(m[1].trim()) || 0) + (Number(m[2]) || 1)); });
                by.set(k, a);
            }
            // найактивніші 400 — збагачуємо даними FURA (картка, телефони, угоди)
            const top = [...by.values()].sort((a, b) => b.records - a.records).slice(0, 400);
            MS.fura = new Map(); MS.deals = new Map();
            const variants = [...new Set(top.flatMap((a) => [a.code, qKey(a.code), qKey(a.code).padStart(8, "0")]))];
            const ids = [];
            for (let i = 0; i < variants.length; i += 300) {
                const { data } = await sbClient.from("carriers").select("id, edrpou, name, region_ukr, city, phone_1, contact_person_1, phone_2, contact_person_2, profile_url, logo_url, trailer_type, rating").in("edrpou", variants.slice(i, i + 300));
                (data || []).forEach((c) => { MS.fura.set(qKey(c.edrpou), c); ids.push(c.id); });
            }
            for (let i = 0; i < ids.length; i += 300) {
                const { data } = await sbClient.from("deals").select("carrier_id, load_date").in("carrier_id", ids.slice(i, i + 300)).limit(5000);
                (data || []).forEach((d) => { const o = MS.deals.get(String(d.carrier_id)) || { n: 0, last: "" }; o.n++; if ((d.load_date || "") > o.last) o.last = d.load_date || ""; MS.deals.set(String(d.carrier_id), o); });
            }
            MS.mine = new Map();
            ROWS.forEach((x) => (x.carriers || []).forEach((c) => { const k = qKey(c.edrpou); if (k) MS.mine.set(k, (MS.mine.get(k) || 0) + 1); }));
            MS.latest = latest;
            MS.list = top;
        } catch (e) {
            MS.err = /carrier_routes/.test(e.message || "") ? "Ще не завантажені митні напрямки (carrier_routes)." : "Не вдалося підібрати: " + e.message;
            MS.list = [];
        }
        if (st.mFor === r.id) render();
    }
    function matchSuggestHtml(r) {
        const p = MS.p || matchParams(r);
        const full = p ? `carriers.html?${new URLSearchParams({ match: "1", dir: p.dir, country: (C_DB[p.country] || [p.country])[0], ...(r.truck ? { trailer: String(r.truck).split(/[;,/]/)[0].trim().toUpperCase() } : {}) })}` : "carriers.html";
        const head = `<div class="nb-qhead"><b>🎯 Хто возить${p ? `: ${p.dir === "Імпорт" ? `${esc(p.country.charAt(0) + p.country.slice(1).toLowerCase())} → Україна` : `Україна → ${esc(p.country.charAt(0) + p.country.slice(1).toLowerCase())}`}` : ""}</b> <span class="nb-muted">за митними даними + робота з нами</span> <a class="nb-mfull" href="${esc(full)}">повний підбір у реєстрі ↗</a></div>`;
        if (MS.err) return `<div class="nb-qs">${head}<div class="nb-muted">${esc(MS.err)}</div></div>`;
        if (!MS.list) return `<div class="nb-qs">${head}<div class="nb-muted">🎯 Шукаю в митних даних…</div></div>`;
        const o = MS.opt, want = o.body ? bodyWant(r.truck) : null;
        const added = new Set((r.carriers || []).map((c) => qKey(c.edrpou)));
        const words = String(r.cargo || "").toLowerCase().split(/[^a-zа-яіїєґ']+/i).filter((w) => w.length >= 4 && !/^(коробк|палет|мішк|вага|тонн|рулон|кг)/.test(w)).slice(0, 3).map((w) => w.slice(0, Math.max(4, w.length - 2)));
        const items = MS.list.map((a) => {
            const code = qKey(a.code);
            const fc = MS.fura?.get(code);
            const deals = fc ? MS.deals?.get(String(fc.id)) : null;
            const active = a.months.has(MS.latest);
            const phones = fc ? [[fc.contact_person_1, fc.phone_1], [fc.contact_person_2, fc.phone_2]]
                .flatMap(([n, ph]) => String(ph || "").split(/[,;]\s*/).filter((v) => v.replace(/\D/g, "").length >= 6).map((v) => [n, v.trim()])) : [];
            const trailers = fc?.trailer_type ? String(fc.trailer_type).split(/[;,]/).map((t) => t.trim()).filter(Boolean) : [...a.trailers];
            const goodsHit = words.length && [...a.goods].some((g) => words.some((w) => g.toLowerCase().includes(w)));
            if (want && trailers.length && !trailers.some((t) => want.test(norm(t)))) return null;
            if (o.fura && !fc) return null;
            if (o.deals && !deals) return null;
            if (o.phone && !phones.length) return null;
            if (o.active && !active) return null;
            if (o.goods && !goodsHit) return null;
            if (o.fresh && MS.mine?.get(code)) return null;
            if (o.q) {
                const hq = norm([fc?.name, a.code, ...a.cities.keys()].join(" "));
                if (!norm(o.q).split(" ").every((w) => hq.includes(w))) return null;
            }
            let score = a.records + a.trucks * 3 + (deals ? 200 + deals.n * 25 : 0) + (fc?.rating || 0) * 6 + (active ? 15 : 0) + (phones.length ? 30 : 0) + (goodsHit ? 60 : 0);
            if (!fc) score *= 0.4;
            return { a, code, fc, deals, active, phones, trailers, goodsHit, score, mine: MS.mine?.get(code) || 0, added: added.has(code) };
        }).filter(Boolean).sort((x, y) => (o.sort === "many" ? y.a.trucks - x.a.trucks : o.sort === "deals" ? (y.deals?.n || 0) - (x.deals?.n || 0) || y.score - x.score : y.score - x.score));
        const total = items.length;
        items.length = Math.min(items.length, MS.shown || 60);
        const tg = (k, label, tip) => `<label class="nb-qopt nb-qchip"${tip ? ` title="${esc(tip)}"` : ""}><input type="checkbox" data-mopt="${k}" ${o[k] ? "checked" : ""}/> ${label}</label>`;
        return `<div class="nb-qs nb-mpanel">
            ${head.replace("</b>", `</b> <span class="nb-muted">· перевізників: ${total}</span>`)}
            <div class="nb-qbar">
            <div class="nb-qopts">${r.truck ? tg("body", `лише ${esc(r.truck)}`) : ""}${tg("active", "возили останній місяць")}${tg("phone", "з телефоном")}<span class="nb-qsep"></span>${tg("fura", "у FURA")}${tg("deals", "були угоди")}${words.length ? tg("goods", "возили цей вантаж") : ""}${tg("fresh", "нові для мене", "Ще не в моїх запитах")}</div>
            <div class="nb-qopts nb-qsel">
                <span class="nb-qview" title="Як показувати перевізників"><button type="button" data-qview="tiles" class="${qRows() ? "" : "on"}" title="Квадратиками">▦</button><button type="button" data-qview="rows" class="${qRows() ? "on" : ""}" title="Рядками">☰</button></span>
                <input class="nb-qq nb-mq" data-min="q" placeholder="Пошук: перевізник, ЄДРПОУ, місто…" value="${esc(o.q || "")}" />
                <select data-min="sort" title="Порядок">${[["", "Рекомендовані"], ["many", "Більше машин"], ["deals", "Більше угод з нами"]].map(([v, l]) => `<option value="${v}" ${(o.sort || "") === v ? "selected" : ""}>${l}</option>`).join("")}</select>
            </div>
            </div>
            <div class="nb-qlist${qRows() ? " nb-qrows" : ""}">${items.map((it) => {
                const a = it.a, name = it.fc?.name || "Немає в реєстрі FURA";
                const cities = [...a.cities.entries()].sort((x, y) => y[1] - x[1]).slice(0, 4).map(([c, n]) => `${c}${n > 1 ? ` (${n})` : ""}`).join(", ");
                const border = [...a.borders.entries()].sort((x, y) => y[1] - x[1])[0]?.[0];
                return `<div class="nb-qitem">
                    <div class="nb-qrow nb-qtitle">
                        ${nbAvatar(name, it.fc?.logo_url)}
                        ${it.fc ? '<i class="bx bxs-check-circle nb-infura" title="Є у FURA"></i>' : ""}
                        ${it.fc ? `<a href="#" class="nb-qname" data-carrier-card="${esc(it.fc.id)}" title="Відкрити картку">${esc(name)}</a>` : `<span class="nb-qname nb-muted">${esc(name)}</span>`}
                        ${it.fc ? cpBtn(name, "Копіювати назву") : ""}
                    </div>
                    <div class="nb-qrow nb-qmeta">
                        <span>ЄДРПОУ <b>${esc(a.code)}</b></span>${cpBtn(a.code, "Копіювати ЄДРПОУ")}
                        <span class="nb-qcount" title="Машин за митними даними">🚛 ${a.trucks}</span>
                        ${it.fc?.profile_url ? `<a class="nb-qb nb-lardi" href="${esc(it.fc.profile_url)}" target="_blank" rel="noopener">Ларді ↗</a>` : ""}
                    </div>
                    <div class="nb-qbad">
                        ${it.fc?.region_ukr ? `<span class="nb-qb">📍 ${esc(it.fc.region_ukr)}${it.fc.city ? ", " + esc(String(it.fc.city).split(",")[0]) : ""}</span>` : ""}
                        ${it.active ? '<span class="nb-qb nb-qb-g" title="Возив цим напрямком в останньому місяці даних">активний</span>' : ""}
                        ${it.deals ? `<span class="nb-qb nb-qb-g" title="Остання ${esc(String(it.deals.last).slice(0, 10))}">🤝 угод: ${it.deals.n}</span>` : ""}
                        ${it.goodsHit ? '<span class="nb-qb nb-qb-y">📦 возив цей вантаж</span>' : ""}
                        ${it.mine ? `<span class="nb-qb nb-qb-b" title="Уже є в інших ваших запитах">📝 у ${it.mine} запит.</span>` : ""}
                        ${it.trailers.slice(0, 3).map((t) => `<span class="nb-qb">${esc(t)}</span>`).join("")}
                    </div>
                    ${it.phones.length ? `<div class="nb-qphones">${it.phones.map(([n, ph]) => `<div class="nb-qrow nb-qph"><span class="nb-qphn">📞 ${esc(n || "")}</span><b>${esc(ph)}</b>${cpBtn(ph, "Копіювати номер")}</div>`).join("")}</div>` : ""}
                    <div class="nb-qtrucks">
                        <div class="nb-qtr">📄 ${a.records} відправ. · ${[...a.months].sort().slice(-3).map((m) => m.slice(5, 7) + "." + m.slice(2, 4)).join(", ")}${border ? ` · 🛂 ${esc(border)}` : ""}</div>
                        ${cities ? `<div class="nb-qtr">🏁 ${esc(cities)}</div>` : ""}
                        ${a.goods.size ? `<div class="nb-qtr nb-muted" title="${esc([...a.goods].join("\n"))}">везли: ${esc([...a.goods].slice(0, 2).join("; ").slice(0, 90))}</div>` : ""}
                    </div>
                    <button type="button" class="nb-btn ${it.added ? "nb-btn-ghost" : ""} nb-qadd" data-madd="${esc(it.code)}" ${it.added ? "disabled" : ""}>${it.added ? "✓ уже в запиті" : "+ у запит"}</button>
                </div>`;
            }).join("") || '<div class="nb-muted">Нікого не знайшов — зніміть частину галочок.</div>'}</div>
            ${total > items.length ? `<button type="button" class="nb-more" data-mmore>Показати ще (${total - items.length})</button>` : ""}
        </div>`;
    }
    async function addFromMatch(r, code) {
        const a = (MS.list || []).find((x) => qKey(x.code) === code);
        if (!a) return;
        const fc = MS.fura?.get(code);
        const contacts = fc ? [[fc.contact_person_1, fc.phone_1], [fc.contact_person_2, fc.phone_2]].filter(([n, p]) => n || p).map(([n, p]) => ({ name: n || "", phone: p || "" })) : [];
        const now = new Date().toISOString();
        const cities = [...a.cities.entries()].sort((x, y) => y[1] - x[1]).slice(0, 3).map(([c]) => c).join(", ");
        const note = `підбір: ${a.trucks} маш., ${a.records} відправ. за митними даними${cities ? " · " + cities : ""}`;
        const list = [...(r.carriers || []), { id: fc?.id || null, name: fc?.name || a.code, edrpou: String(a.code), price: "", note, contacts, added: now, at: now }];
        const { data: upd, error } = await sbClient.from("my_requests").update({ carriers: list }).eq("id", r.id).select("*");
        if (error) { alert(error.message); return; }
        const saved = { ...(upd?.[0]?.id === r.id ? upd[0] : r), carriers: list };
        ROWS = ROWS.map((y) => (y.id === r.id ? saved : y));
        MS.r = saved;
        render();
        loadLinks().then(render).catch(() => {});
    }

    /* ---------- Підбір машин з «Черги»: хто зараз їде або щойно виїхав у бік завантаження ---------- */
    // через які кордони їдуть у країну завантаження
    const VIA = { pl: ["Польща"], de: ["Польща"], nl: ["Польща"], be: ["Польща"], fr: ["Польща"], dk: ["Польща"], lt: ["Польща"], lv: ["Польща"], ee: ["Польща"],
        cz: ["Польща", "Словаччина"], sk: ["Словаччина", "Угорщина"], hu: ["Угорщина", "Словаччина"], at: ["Угорщина", "Словаччина"], it: ["Угорщина", "Словаччина"],
        ch: ["Угорщина", "Словаччина"], si: ["Угорщина"], hr: ["Угорщина"], rs: ["Угорщина", "Румунія"], ro: ["Румунія"], bg: ["Румунія", "Молдова"], gr: ["Румунія"],
        md: ["Молдова"], tr: ["Румунія"], es: ["Польща"], pt: ["Польща"], lu: ["Польща"], se: ["Польща"], no: ["Польща"], fi: ["Польща"], gb: ["Польща"], ie: ["Польща"] };
    const QCACHE = new Map(); // країна кордону → { at, rows }
    const QS = { opt: { empty: true, loaded: true, passed: true, waiting: true, body: true, fura: false } };
    const loadCc = (r) => (placesOf(r).find((p) => p.side === "from") ? geoOf(placesOf(r).find((p) => p.side === "from")).cc : "") || (CC[norm(String(r.direction || "").split(/\s*[-–—]\s*/)[0])] || "");
    const bodyWant = (truck) => {
        const t = norm(truck);
        if (/реф|ref|холод|ізотерм/.test(t)) return /реф|холод|ізотерм|ref/;
        if (/тент|штор|шторк/.test(t)) return /тент|штор|curtain/;
        if (/платф|відкр/.test(t)) return /платф|відкр|бортов/;
        if (/конт/.test(t)) return /конт/;
        return null;
    };
    // машини з обраних пунктів: паралельно сторінками, з кешем на поточний знімок Черги
    async function loadQueueCps(names) {
        const { data: sync } = await sbClient.from("echerha_sync").select("sync_id").eq("id", 1).maybeSingle();
        if (!sync?.sync_id) return [];
        const out = [];
        const need = [];
        for (const n of names) {
            let hit = QCACHE.get(n);
            if (!hit) { try { hit = JSON.parse(sessionStorage.getItem("fura_nb_q_" + n) || "null"); } catch (_) { hit = null; } }
            if (hit && hit.sync === sync.sync_id) { QCACHE.set(n, hit); out.push(...hit.rows); } else need.push(n);
        }
        if (need.length) {
            const cols = "checkpoint, country, qtype, entry_at, tractor, carrier, edrpou, trailer_body, ua";
            const base = () => sbClient.from("echerha_queue").select(cols).eq("sync_id", sync.sync_id).in("checkpoint", need);
            const { count } = await sbClient.from("echerha_queue").select("id", { count: "exact", head: true }).eq("sync_id", sync.sync_id).in("checkpoint", need);
            const pages = Math.min(30, Math.ceil((count || 1000) / 1000));
            const res = await Promise.all(Array.from({ length: pages }, (_, i) => base().order("id").range(i * 1000, i * 1000 + 999)));
            const rows = res.flatMap((x) => x.data || []);
            const byCp = new Map(need.map((n) => [n, []]));
            rows.forEach((x) => byCp.get(x.checkpoint)?.push(x));
            byCp.forEach((list, n) => {
                const hit = { sync: sync.sync_id, rows: list };
                QCACHE.set(n, hit);
                try { sessionStorage.setItem("fura_nb_q_" + n, JSON.stringify(hit)); } catch (_) { /* завеликий */ }
            });
            out.push(...rows);
        }
        return out;
    }
    const entryT = (v) => { const m = String(v || "").match(/^(\d{4})-(\d{2})-(\d{2})[ T](\d{1,2}):(\d{2})/); return m ? new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]).getTime() : 0; };
    const fmtE = (v) => { const m = String(v || "").match(/^\d{4}-(\d{2})-(\d{2})[ T](\d{1,2}:\d{2})/); return m ? `${m[2]}.${m[1]} ${m[3]}` : String(v || ""); };
    const isEmptyQ = (x) => /порож/i.test(`${x.qtype} ${x.checkpoint}`);
    async function openQueueSuggest(r, auto) {
        st.sugFor = auto ? r.id : st.sugFor === r.id ? "" : r.id;
        if (st.sugFor) st.mFor = ""; // одна панель за раз
        QS.r = r; QS.list = null; QS.err = ""; QS.allCps = null; QS.stage = "pick";
        if (!st.sugFor) return render();
        st.focus = r.id;
        render();
        const cc = loadCc(r);
        const via = VIA[cc];
        if (!cc || cc === "ua" || !via) {
            QS.err = cc === "ua" ? "Завантаження в Україні — черга на виїзд тут не допоможе." : "Не зрозумів країну завантаження. Вкажіть «Напрямок», напр. «Польща - Україна».";
            QS.list = [];
            return render();
        }
        QS.via = via;
        QS.shown = 60;
        try {
            // усі пункти пропуску — щоб ви могли обрати свої
            const { data: cps } = await sbClient.from("echerha_checkpoints").select("name, country, in_queue, qtype, selected").order("in_queue", { ascending: false });
            QS.allCps = (cps || []).filter((c) => c.name && c.name !== "—");
            // останній ваш вибір пунктів (для цієї країни завантаження); спершу — нічого не вантажимо
            let saved = null;
            try { saved = JSON.parse(localStorage.getItem("fura_nb_qcps_" + cc) || "null"); } catch (_) { saved = null; }
            const names = new Set(QS.allCps.map((c) => c.name));
            QS.cps = new Set((saved || []).filter((n) => names.has(n)));
            QS.cc = cc;
            QS.stage = "pick";
            QS.cpQ = "";
            QS.cpOpen = !QS.cps.size; // ще нічого не обрано — одразу відкриваємо список пунктів
            QS.dirty = false;
            // після оновлення сторінки — одразу показуємо машини з тих самих пунктів
            if (auto && QS.cps.size && QS.wasReady) { await qReload(r); return; }
        } catch (e) { QS.err = "Не вдалося завантажити Чергу: " + e.message; QS.list = []; }
        if (st.sugFor === r.id) render();
    }
    async function qReload(r) {
        QS.stage = "ready";
        QS.dirty = false;
        try { localStorage.setItem("fura_nb_qcps_" + QS.cc, JSON.stringify([...QS.cps])); } catch (_) { /* без пам'яті */ }
        QS.list = null;
        render();
        {
            const seen = new Set();
            const rows = (await loadQueueCps([...QS.cps])).filter((x) => {
                if (!QS.cps.has(x.checkpoint)) return false;
                const k = `${x.tractor}|${x.checkpoint}`;
                if (seen.has(k)) return false;
                seen.add(k);
                return true;
            });
            // групуємо по перевізнику
            const by = new Map();
            rows.filter((x) => x.ua !== false && x.edrpou).forEach((x) => {
                const k = String(x.edrpou).replace(/^0+/, "");
                (by.get(k) || by.set(k, []).get(k)).push(x);
            });
            QS.list = [...by.values()];
            await qEnrich(r, [...by.keys()]);
        }
        if (st.sugFor === r.id) render();
    }
    /* Дані з усієї FURA для кожного перевізника з черги:
     * картка (область, телефон, Ларді), угоди, чи возив цей вантаж (митні дані), чи вже є в моїх запитах */
    async function qEnrich(r, codes) {
        QS.fura = new Map(); QS.deals = new Map(); QS.goods = new Map(); QS.mine = new Map();
        const variants = [...new Set(codes.flatMap((c) => [c, c.padStart(8, "0")]))];
        const ids = [];
        for (let i = 0; i < variants.length; i += 300) {
            const { data } = await sbClient.from("carriers").select("id, edrpou, name, region_ukr, city, phone_1, contact_person_1, phone_2, contact_person_2, profile_url, logo_url, trailer_type").in("edrpou", variants.slice(i, i + 300));
            (data || []).forEach((c) => { QS.fura.set(qKey(c.edrpou), c); FURA_CODES.add(qKey(c.edrpou)); ids.push(c.id); });
        }
        for (let i = 0; i < ids.length; i += 300) {
            const { data } = await sbClient.from("deals").select("carrier_id, load_date").in("carrier_id", ids.slice(i, i + 300)).limit(5000);
            (data || []).forEach((d) => { const o = QS.deals.get(String(d.carrier_id)) || { n: 0, last: "" }; o.n++; if ((d.load_date || "") > o.last) o.last = d.load_date || ""; QS.deals.set(String(d.carrier_id), o); });
        }
        // чи возив подібний вантаж (митна база carrier_goods)
        const words = String(r.cargo || "").toLowerCase().split(/[^a-zа-яіїєґ']+/i).filter((w) => w.length >= 4 && !/^(коробк|палет|мішк|вага|тонн|рулон|кг)/.test(w)).slice(0, 3);
        QS.goodsWords = words;
        if (words.length) {
            const stems = words.map((w) => w.slice(0, Math.max(4, w.length - 2)));
            for (let i = 0; i < variants.length; i += 200) {
                const { data } = await sbClient.from("carrier_goods").select("edrpou, goods, last_month, records")
                    .in("edrpou", variants.slice(i, i + 200)).or(stems.map((w) => `goods.ilike.%${w.replace(/[,()*%]/g, "")}%`).join(",")).limit(2000);
                (data || []).forEach((g) => { const k = qKey(g.edrpou); const o = QS.goods.get(k); if (!o || g.records > o.records) QS.goods.set(k, g); });
            }
        }
        // уже в моїх запитах Блокнота
        ROWS.forEach((x) => (x.carriers || []).forEach((c) => { const k = qKey(c.edrpou); if (k) QS.mine.set(k, (QS.mine.get(k) || 0) + 1); }));
    }
    function cpsBlock() {
        // Пункти пропуску — випадний список, як на сторінці «Черга»: пошук, Усі / Основні / Зняти всі / Готово
        const short = (n) => String(n).replace(/\s*\((для )?/, " (").replace(/вантажівок/g, "ваг.").replace(/\.\s*Товари 1-24 групи УКТЗЕД/, " · 1-24 УКТЗЕД");
        const n = QS.cps.size;
        const label = !n ? "Оберіть пункти пропуску" : n === 1 ? short([...QS.cps][0]) : `Пунктів: ${n}`;
        let panel = "";
        if (QS.cpOpen) {
            const q = norm(QS.cpQ || "");
            const via = QS.via || [];
            const byC = new Map();
            (QS.allCps || []).filter((c) => !q || norm(c.name).includes(q) || norm(c.country).includes(q))
                .forEach((c) => (byC.get(c.country || "Інше") || byC.set(c.country || "Інше", []).get(c.country || "Інше")).push(c));
            // спершу країни, через які їде цей запит
            const groups = [...byC].sort((x, y) => (via.includes(y[0]) - via.includes(x[0])) || x[0].localeCompare(y[0], "uk"));
            panel = `<div class="nb-qpanel">
                <div class="nb-qptop"><input type="search" data-qcpq placeholder="Пошук пункту…" value="${esc(QS.cpQ || "")}" />
                    <button type="button" data-qcpa="all">Усі</button><button type="button" data-qcpa="sel" title="Основні пункти в бік завантаження">Основні</button>
                    <button type="button" data-qcpa="none">Зняти всі</button><button type="button" data-qcpa="ok" class="nb-qpok">Готово</button></div>
                <div class="nb-qplist">${groups.map(([g, list]) => {
                    const all = list.every((c) => QS.cps.has(c.name));
                    return `<label class="nb-qpg"><input type="checkbox" data-qcg="${esc(g)}" ${all ? "checked" : ""}/> <b>${esc(g)}</b>${via.includes(g) ? ' <span class="nb-qpvia">по дорозі</span>' : ""}</label>` +
                        list.map((c) => `<label class="nb-qpi"><input type="checkbox" data-qcp="${esc(c.name)}" ${QS.cps.has(c.name) ? "checked" : ""}/><span>${c.selected ? "★ " : ""}${esc(short(c.name))}</span><em>${c.in_queue || 0}</em></label>`).join("");
                }).join("") || '<div class="nb-muted" style="padding:8px">Немає пунктів</div>'}</div>
            </div>`;
        }
        return `<div class="nb-qgo">
                <div class="nb-qmsel"><button type="button" class="nb-qcpbtn${n ? " on" : ""}" data-qcpbtn>🛂 ${esc(label)} ▾</button>${panel}</div>
                <button type="button" class="nb-btn" data-qgo ${n ? "" : "disabled"}>${QS.list && !QS.dirty ? "🔄 Оновити" : "Показати машини"}</button>
                ${QS.dirty && QS.list ? '<span class="nb-qdirty">пункти змінено — натисніть «Показати машини»</span>' : ""}
            </div>`;
    }
    function queueSuggestHtml(r) {
        if (QS.err) return `<div class="nb-qs"><div class="nb-muted">🚦 ${esc(QS.err)}</div></div>`;
        const head = `<div class="nb-qhead"><b>🚦 Машини з Черги в бік завантаження</b></div>`;
        if (!QS.allCps) return `<div class="nb-qs">${head}<div class="nb-muted">Завантажую пункти пропуску…</div></div>`;
        if (QS.stage === "pick") return `<div class="nb-qs">${head}${cpsBlock()}</div>`;
        if (!QS.list) return `<div class="nb-qs">${head}${cpsBlock()}<div class="nb-muted">🚦 Шукаю машини в Черзі…</div></div>`;
        const o = QS.opt, now = Date.now(), want = o.body ? bodyWant(r.truck) : null;
        const added = new Set((r.carriers || []).map((c) => qKey(c.edrpou)));
        const items = QS.list.map((trucks) => {
            const ok = trucks.filter((x) => {
                const empty = isEmptyQ(x);
                if (!o.empty && empty) return false;
                if (!o.loaded && !empty) return false;
                const t = entryT(x.entry_at), passed = t && now - t > 3 * 3600 * 1000;
                if (!o.passed && passed) return false;
                if (!o.waiting && !passed) return false;
                if (passed && now - t > 3 * 86400000) return false; // проїхали давніше 3 днів — вже не актуально
                if (o.within && t && t - now > o.within * 3600 * 1000) return false; // в'їзд ще не скоро
                if (want && x.trailer_body && !want.test(norm(x.trailer_body))) return false;
                return true;
            });
            if (!ok.length) return null;
            const code = qKey(ok[0].edrpou);
            const fc = QS.fura?.get(code);
            const inFura = !!fc || FURA_CODES.has(code);
            const deals = fc ? QS.deals?.get(String(fc.id)) : null;
            const goods = QS.goods?.get(code);
            const mine = QS.mine?.get(code) || 0;
            if (o.fura && !inFura) return null;
            if (o.deals && !deals) return null;
            if (o.goods && !goods) return null;
            if (o.fresh && mine) return null;
            if (o.minN && ok.length < o.minN) return null;
            if (o.region && (fc?.region_ukr || "") !== o.region) return null;
            if (o.q) {
                const hayq = norm([ok[0].carrier, ok[0].edrpou, fc?.name, ...ok.map((t) => t.tractor)].join(" "));
                if (!norm(o.q).split(" ").every((w) => hayq.includes(w) || hayq.replace(/\s/g, "").includes(w))) return null;
            }
            const first = Math.min(...ok.map((t) => entryT(t.entry_at) || Infinity));
            const score = (inFura ? 1000 : 0) + (deals ? 500 + deals.n * 10 : 0) + (goods ? 400 : 0) + ok.filter(isEmptyQ).length * 50 + ok.length;
            return { trucks: ok, code, inFura, fc, deals, goods, mine, first, score, added: added.has(code) };
        }).filter(Boolean).sort((a, b) =>
            o.sort === "many" ? b.trucks.length - a.trucks.length
            : o.sort === "soon" ? a.first - b.first
            : o.sort === "goods" ? (!!b.goods - !!a.goods) || b.score - a.score
            : b.score - a.score);
        const total = items.length, trucksN = items.reduce((n, it) => n + it.trucks.length, 0);
        items.length = Math.min(items.length, QS.shown || 60);
        const tg = (k, label, tip) => `<label class="nb-qopt nb-qchip"${tip ? ` title="${esc(tip)}"` : ""}><input type="checkbox" data-qopt="${k}" ${o[k] ? "checked" : ""}/> ${label}</label>`;
        return `<div class="nb-qs">
            <div class="nb-qhead"><b>🚦 Машини з Черги в бік завантаження</b> <span class="nb-muted">перевізників: ${total} · машин: ${trucksN}</span></div>
            <div class="nb-qbar">
            ${cpsBlock()}
            <div class="nb-qopts">${tg("empty", "порожні")}${tg("loaded", "з вантажем")}${tg("waiting", "у черзі", "Стоять у черзі")}${tg("passed", "пройшли ≤3 дн", "Щойно пройшли кордон (до 3 днів)")}${r.truck ? tg("body", `лише ${esc(r.truck)}`) : ""}<span class="nb-qsep"></span>${tg("fura", "у FURA", "Є у FURA")}${tg("deals", "були угоди", "Були угоди з нами")}${(QS.goodsWords || []).length ? tg("goods", `возили «${esc(QS.goodsWords.join(", "))}»`, "Возили цей вантаж (митні дані)") : ""}${tg("fresh", "нові для мене", "Ще не в моїх запитах")}</div>
            <div class="nb-qopts nb-qsel">
                <span class="nb-qview" title="Як показувати перевізників"><button type="button" data-qview="tiles" class="${qRows() ? "" : "on"}" title="Квадратиками">▦</button><button type="button" data-qview="rows" class="${qRows() ? "on" : ""}" title="Рядками">☰</button></span>
                <input class="nb-qq" data-qin="q" placeholder="Пошук: перевізник, ЄДРПОУ, номер…" value="${esc(o.q || "")}" />
                <select data-qin="region" title="Область перевізника"><option value="">Область: усі</option>${[...new Set([...(QS.fura?.values() || [])].map((c) => c.region_ukr).filter(Boolean))].sort().map((x) => `<option ${o.region === x ? "selected" : ""}>${esc(x)}</option>`).join("")}</select>
                <select data-qin="minN" title="Скільки машин у перевізника"><option value="0">Машин: усі</option>${[2, 3, 5, 10].map((n) => `<option value="${n}" ${o.minN === n ? "selected" : ""}>від ${n} машин</option>`).join("")}</select>
                <select data-qin="within"><option value="0">В'їзд: будь-коли</option>${[[12, "до 12 год"], [24, "до 24 год"], [48, "до 2 днів"], [72, "до 3 днів"]].map(([n, l]) => `<option value="${n}" ${o.within === n ? "selected" : ""}>В'їзд: ${l}</option>`).join("")}</select>
                <select data-qin="sort" title="Порядок">${[["", "Рекомендовані"], ["many", "Більше машин"], ["soon", "Раніший в'їзд"], ["goods", "Возили цей вантаж"]].map(([v, l]) => `<option value="${v}" ${(o.sort || "") === v ? "selected" : ""}>${l}</option>`).join("")}</select>
            </div>
            </div>
            <div class="nb-qlist${qRows() ? " nb-qrows" : ""}">${items.map((it) => {
                const x = it.trucks[0];
                const lines = it.trucks.slice(0, 3).map((t) => {
                    const tt = entryT(t.entry_at), passed = tt && now - tt > 3 * 3600 * 1000;
                    return `<div class="nb-qtr"><b>${esc(t.tractor || "")}</b>${cpBtn(t.tractor, "Копіювати номер авто")} ${isEmptyQ(t) ? '<span class="nb-qe">порожня</span>' : '<span class="nb-ql">з вантажем</span>'} · ${esc(String(t.checkpoint || "").split("(")[0].replace(/\.\s*Товари.*$/, "").trim())} · ${passed ? `пройшла ~${esc(fmtE(t.entry_at))}` : `в'їзд ${esc(fmtE(t.entry_at))}`}${t.trailer_body ? ` · ${esc(t.trailer_body)}` : ""}</div>`;
                }).join("");
                const name = x.carrier || it.fc?.name || "—";
                const phones = it.fc ? [[it.fc.contact_person_1, it.fc.phone_1], [it.fc.contact_person_2, it.fc.phone_2]]
                    .flatMap(([n, ph]) => String(ph || "").split(/[,;]\s*/).filter((v) => v.replace(/\D/g, "").length >= 6).map((v) => [n, v.trim()])) : [];
                return `<div class="nb-qitem">
                    <div class="nb-qrow nb-qtitle">
                        ${nbAvatar(name, it.fc?.logo_url)}
                        ${it.inFura ? '<i class="bx bxs-check-circle nb-infura" title="Є у FURA"></i>' : ""}
                        ${it.fc ? `<a href="#" class="nb-qname" data-carrier-card="${esc(it.fc.id)}" title="Відкрити картку">${esc(name)}</a>` : `<span class="nb-qname">${esc(name)}</span>`}
                        ${cpBtn(name, "Копіювати назву")}
                    </div>
                    <div class="nb-qrow nb-qmeta">
                        <span>ЄДРПОУ <b>${esc(x.edrpou)}</b></span>${cpBtn(x.edrpou, "Копіювати ЄДРПОУ")}
                        <span class="nb-qcount">🚛 ${it.trucks.length}</span>
                        ${it.fc?.profile_url ? `<a class="nb-qb nb-lardi" href="${esc(it.fc.profile_url)}" target="_blank" rel="noopener">Ларді ↗</a>` : ""}
                    </div>
                    ${it.fc?.region_ukr || it.deals || it.goods || it.mine ? `<div class="nb-qbad">
                        ${it.fc?.region_ukr ? `<span class="nb-qb">📍 ${esc(it.fc.region_ukr)}${it.fc.city ? ", " + esc(String(it.fc.city).split(",")[0]) : ""}</span>` : ""}
                        ${it.deals ? `<span class="nb-qb nb-qb-g" title="Угод з нами, остання ${esc(String(it.deals.last).slice(0, 10))}">🤝 угод: ${it.deals.n}</span>` : ""}
                        ${it.goods ? `<span class="nb-qb nb-qb-y" title="${esc(it.goods.goods)}">📦 возив: ${esc(String(it.goods.goods).slice(0, 40))}${String(it.goods.goods).length > 40 ? "…" : ""}</span>` : ""}
                        ${it.mine ? `<span class="nb-qb nb-qb-b" title="Уже є в інших ваших запитах">📝 у ${it.mine} запит.</span>` : ""}
                    </div>` : ""}
                    ${phones.length ? `<div class="nb-qphones">${phones.map(([n, ph]) => `<div class="nb-qrow nb-qph"><span class="nb-qphn">📞 ${esc(n || "")}</span><b>${esc(ph)}</b>${cpBtn(ph, "Копіювати номер")}</div>`).join("")}</div>` : ""}
                    <div class="nb-qtrucks">${lines}${it.trucks.length > 3 ? `<div class="nb-muted">ще ${it.trucks.length - 3}…</div>` : ""}</div>
                    <button type="button" class="nb-btn ${it.added ? "nb-btn-ghost" : ""} nb-qadd" data-qadd="${esc(it.code)}" ${it.added ? "disabled" : ""}>${it.added ? "✓ уже в запиті" : "+ у запит"}</button>
                </div>`;
            }).join("") || '<div class="nb-muted">Нікого не знайшов — оберіть інші пункти чи зніміть частину галочок.</div>'}</div>
            ${total > items.length ? `<button type="button" class="nb-more" data-qmore>Показати ще (${total - items.length})</button>` : ""}
        </div>`;
    }
    // Вигляд списку «Машини з Черги»: квадратики або рядки (пам'ятаємо)
    const qRows = () => { try { return localStorage.getItem("fura_nb_qview") === "rows"; } catch (_) { return false; } };
    let FURA_CODES = new Set();
    const cpBtn = (text, title) => (text ? `<button type="button" class="nb-cp" data-copy="${esc(String(text).trim())}" title="${esc(title || "Копіювати")}"><i class="bx bx-copy"></i></button>` : "");
    async function addFromQueue(r, code) {
        const grp = (QS.list || []).find((g) => qKey(g[0].edrpou) === code);
        if (!grp) return;
        const x = grp[0];
        let id = null, contacts = [];
        const { data } = await sbClient.from("carriers").select("id, contact_person_1, phone_1, contact_person_2, phone_2").or(`edrpou.eq.${x.edrpou},edrpou.eq.${code}`).limit(1);
        if (data?.[0]) {
            id = data[0].id;
            contacts = [[data[0].contact_person_1, data[0].phone_1], [data[0].contact_person_2, data[0].phone_2]].filter(([n, p]) => n || p).map(([n, p]) => ({ name: n || "", phone: p || "" }));
        }
        const now = new Date().toISOString();
        const note = "з Черги: " + grp.slice(0, 3).map((t) => `${t.tractor} ${isEmptyQ(t) ? "(порожня)" : ""} ${String(t.checkpoint || "").split(" (")[0]} ${fmtE(t.entry_at)}`.replace(/\s+/g, " ").trim()).join("; ");
        const list = [...(r.carriers || []), { id, name: x.carrier || x.edrpou, edrpou: String(x.edrpou), price: "", note, contacts, added: now, at: now }];
        const { data: upd, error } = await sbClient.from("my_requests").update({ carriers: list }).eq("id", r.id).select("*");
        if (error) { alert(error.message); return; }
        const saved = { ...(upd?.[0]?.id === r.id ? upd[0] : r), carriers: list };
        ROWS = ROWS.map((y) => (y.id === r.id ? saved : y));
        QS.r = saved;
        render();
        loadLinks().then(render).catch(() => {});
    }
    function render() {
        renderChips();
        fillSelects();
        const list = filtered();
        // не стрибати: запам'ятовуємо прокрутку списку і кожного ряду перевізників
        const sc = $(".nb-scroll"), top = sc ? sc.scrollTop : 0;
        const lefts = new Map([...document.querySelectorAll(".nb-row")].map((r) => [r.dataset.id, r.querySelector(".nb-carriers")?.scrollLeft || 0]));
        const qTop = document.querySelector(".nb-qlist")?.scrollTop || 0;
        const hiddenN = ROWS.length - list.length;
        $("#nbCount").innerHTML = !hiddenN ? `${ROWS.length} запитів`
            : `знайдено ${list.length} з ${ROWS.length} · <button type="button" class="nb-link nb-hidden-btn" title="Решту ховають фільтри">ще ${hiddenN} приховано фільтрами — показати всі</button>`;
        $("#nbList").innerHTML = list.slice(0, st.shown).map(rowHtml).join("") ||
            `<div class="nb-empty">${ROWS.length ? "Нічого не знайдено" : "Тут поки порожньо. Натисніть «Новий запит» або імпортуйте свою Google-таблицю (Файл → Завантажити → CSV)."}</div>`;
        $("#nbMore").classList.toggle("hidden", list.length <= st.shown);
        const fr = st.focus && ROWS.find((x) => x.id === st.focus);
        if (st.focus && !fr && ROWS.length) st.focus = "";
        $("#nbList").classList.toggle("has-focus", !!fr);
        $("#nbFocus").classList.toggle("hidden", !fr);
        if (fr) $("#nbFocus").innerHTML = `<span>🎯 Зосереджено на: <b>${esc(fr.addresses || fr.cargo || "запит")}</b>${fr.cargo ? ` · ${esc(fr.cargo)}` : ""} · перевізників: ${(fr.carriers || []).length}</span><button type="button" class="nb-link" data-unfocus>Показати всі ✕</button>`;
        document.querySelectorAll(".nb-row").forEach((r) => { const l = lefts.get(r.dataset.id); if (l) r.querySelector(".nb-carriers").scrollLeft = l; });
        if (sc) sc.scrollTop = top;
        const ql = document.querySelector(".nb-qlist");
        if (ql && qTop) ql.scrollTop = qTop;
        saveState();
    }

    /* ---------- форма ---------- */
    function carrierEditor(c = {}) {
        const d = document.createElement("div");
        d.className = "nb-cedit";
        d.dataset.id = c.id || "";
        d.innerHTML = `
            <div class="nb-cpick"><input class="nb-cin" placeholder="Перевізник: назва, ЄДРПОУ або телефон (з FURA або вручну)" value="${esc(c.name || "")}" /><div class="nb-sugg hidden"></div></div>
            <input class="nb-ccode" placeholder="ЄДРПОУ" value="${esc(c.edrpou || "")}" />
            <input class="nb-cprice" placeholder="Ціна (2200 €)" value="${esc(c.price || "")}" />
            <input class="nb-cnote" placeholder="Нотатка: коли може, умови…" value="${esc(c.note || "")}" />
            <button type="button" class="nb-x nb-cdel" title="Прибрати перевізника">&times;</button>
            <div class="nb-cedit-cts">
                <div class="nb-cts-list">${(c.contacts?.length ? c.contacts : [{}]).map(ctRow).join("")}</div>
                <button type="button" class="nb-link" data-addct><i class="bx bx-plus"></i> ще телефон</button>
            </div>`;
        $("#nbCarriers").appendChild(d);
        return d;
    }
    function open(r, focusCarrier) {
        editing = r || null;
        const f = $("#nbForm");
        f.reset();
        f.status.innerHTML = `<option value="">—</option>` + STATUSES.map((s) => `<option>${esc(s.k)}</option>`).join("");
        ["direction", "addresses", "cargo", "truck", "comment", "status"].forEach((k) => (f[k].value = r?.[k] || ""));
        if (!r) f.status.value = "Актуальне";
        $("#nbFormTitle").textContent = r ? "Запит" : "Новий запит";
        $("#nbDelete").classList.toggle("hidden", !r);
        $("#nbCarriers").innerHTML = "";
        (r?.carriers || []).forEach((c) => carrierEditor(c));
        if (!r?.carriers?.length || focusCarrier) carrierEditor();
        $("#nbModal").classList.remove("hidden");
        setTimeout(() => (focusCarrier ? [...document.querySelectorAll(".nb-cin")].pop() : f.direction).focus(), 30);
    }
    const close = () => { $("#nbModal").classList.add("hidden"); editing = null; };

    async function save(e) {
        e.preventDefault();
        const f = $("#nbForm");
        const row = {};
        ["direction", "addresses", "cargo", "truck", "comment", "status"].forEach((k) => (row[k] = f[k].value.trim() || null));
        row.carriers = [...document.querySelectorAll(".nb-cedit")].map((d) => ({
            id: d.dataset.id || null,
            name: $(".nb-cin", d).value.trim(),
            edrpou: $(".nb-ccode", d).value.replace(/\D/g, ""),
            price: $(".nb-cprice", d).value.trim(),
            note: $(".nb-cnote", d).value.trim(),
            contacts: [...d.querySelectorAll(".nb-ct")].map((el) => ({
                name: el.querySelector('[data-ct="name"]').value.trim(),
                phone: el.querySelector('[data-ct="phone"]').value.trim(),
            })).filter((k) => k.name || k.phone),
        })).filter((c) => c.name || c.edrpou || c.price || c.note);
        // час для кожного перевізника: новий або змінений — зараз, без змін — як був
        const prev = new Map((editing?.carriers || []).map((c) => [keyC(c), c]));
        const now = new Date().toISOString();
        row.carriers.forEach((c) => {
            const p = prev.get(keyC(c)) || (editing?.carriers || []).find((x) => (x.edrpou && x.edrpou === c.edrpou) || (x.name && x.name === c.name));
            const same = p && p.price === c.price && p.note === c.note && p.name === c.name && p.edrpou === c.edrpou;
            c.added = p?.added || p?.at || (p ? editing.created_at : now);
            c.at = same ? (p.at || null) : now;
        });
        const btn = f.querySelector("[type=submit]");
        btn.disabled = true;
        const q = editing ? sbClient.from("my_requests").update(row).eq("id", editing.id) : sbClient.from("my_requests").insert(row);
        const { data, error } = await q.select("*");
        btn.disabled = false;
        if (error) { alert("Не вдалося зберегти: " + error.message); return; }
        const saved = data?.[0];
        if (saved) {
            const old = ROWS.find((x) => x.id === saved.id);
            if (old) {
                saved._sortAt = old._sortAt || new Date(old.updated_at || old.created_at).getTime();
                ROWS = ROWS.map((x) => (x.id === saved.id ? saved : x));
            } else ROWS.unshift(saved);
            KEEP.add(saved.id);
            keepSig = filtSig();
            saveKeep();
            if (!old) st.focus = saved.id;
        }
        const isNew = !editing && saved;
        close();
        render();
        if (isNew) {
            document.querySelector(`.nb-row[data-id="${CSS.escape(saved.id)}"]`)?.scrollIntoView({ block: "center", behavior: "smooth" });
            const anyFilter = st.q || st.period || ["status", "dir", "truck", "has", "region", "city"].some((k) => st[k].size);
            toast(anyFilter ? "Запит додано (показую його попри фільтри)" : "Запит додано", anyFilter ? "Скинути фільтри" : "", () => $("#nbReset").click());
        }
        geoQueue();
        loadLinks().then(render).catch(() => {});
    }
    /* ---------- кошик: видалене можна повернути ---------- */
    const TRASH_KEY = "fura_nb_trash";
    const clean = ({ _hay, _places, _sortAt, ...r }) => r;
    const trashGet = () => { try { return JSON.parse(localStorage.getItem(TRASH_KEY) || "[]"); } catch (_) { return []; } };
    const trashSet = (a) => { try { localStorage.setItem(TRASH_KEY, JSON.stringify(a.slice(0, 200))); } catch (_) { /* повна пам'ять */ } };
    function trashPut(rows) {
        const ids = new Set(rows.map((r) => r.id));
        trashSet([...rows.map((r) => ({ ...clean(r), _deleted_at: new Date().toISOString() })), ...trashGet().filter((x) => !ids.has(x.id))]);
        updTrashBtn();
    }
    function updTrashBtn() { const n = trashGet().length; $("#nbTrashBtn").innerHTML = `<i class="bx bx-trash"></i> Кошик${n ? ` (${n})` : ""}`; }
    async function deleteRow(r) {
        trashPut([r]);
        const { error } = await sbClient.from("my_requests").delete().eq("id", r.id);
        if (error) { alert(error.message); return false; }
        ROWS = ROWS.filter((x) => x.id !== r.id);
        cacheRows();
        render();
        toast(`Запит видалено`, "Повернути", () => restoreRows([r.id]));
        return true;
    }
    async function restoreRows(ids) {
        const t = trashGet();
        const back = t.filter((x) => ids.includes(x.id)).map(({ _deleted_at, ...r }) => r);
        if (!back.length) return;
        const { data, error } = await sbClient.from("my_requests").upsert(back).select("*");
        if (error) { alert("Не вдалося повернути: " + error.message); return; }
        trashSet(t.filter((x) => !ids.includes(x.id)));
        ROWS = [...(data || back).filter((r) => !ROWS.some((x) => x.id === r.id)), ...ROWS];
        cacheRows();
        render();
        updTrashBtn();
        if (!$("#nbTrash").classList.contains("hidden")) showTrash();
    }
    function showTrash() {
        const t = trashGet();
        $("#nbTrashList").innerHTML = t.length ? t.map((r) => `<div class="nb-trow">
                <div><b>${esc(r.addresses || r.cargo || "запит")}</b><div class="nb-muted">${esc(r.direction || "")}${r.cargo ? " · " + esc(r.cargo) : ""} · перевізників: ${(r.carriers || []).length} · видалено ${esc(dt(r._deleted_at))}</div></div>
                <button type="button" class="nb-btn" data-restore="${esc(r.id)}">Повернути</button>
            </div>`).join("") : '<div class="nb-empty">Кошик порожній</div>';
        $("#nbTrash").classList.remove("hidden");
    }
    let toastT = 0;
    function toast(text, btn, fn) {
        let el = $("#nbToast");
        if (!el) { el = document.createElement("div"); el.id = "nbToast"; el.className = "nb-toast"; document.body.appendChild(el); }
        el.innerHTML = `<span>${esc(text)}</span>${btn ? `<button type="button">${esc(btn)}</button>` : ""}`;
        el.classList.add("show");
        if (btn) el.querySelector("button").onclick = () => { el.classList.remove("show"); fn(); };
        clearTimeout(toastT);
        toastT = setTimeout(() => el.classList.remove("show"), 12000);
    }
    async function remove() {
        if (!editing || !confirm("Видалити цей запит з блокнота?\n(Його можна буде повернути з «Кошика».)")) return;
        const r = editing;
        close();
        await deleteRow(r);
    }

    /* ---------- перегляд перевізника в запиті ---------- */
    let POP = null; // {r, i} — який перевізник відкритий у віконці
    const ctRow = (k = {}) => `<div class="nb-ct">
        <input class="nb-pin" data-ct="name" value="${esc(k.name || "")}" placeholder="Ім'я (кому дзвонив)" />
        <input class="nb-pin" data-ct="phone" value="${esc(k.phone || "")}" placeholder="+380…" inputmode="tel" />
        <button type="button" class="nb-code" data-ctcopy title="Копіювати номер"><i class="bx bx-copy"></i></button>
        <button type="button" class="nb-x nb-ctdel" data-ctdel title="Прибрати">&times;</button>
    </div>`;
    const readCts = () => [...document.querySelectorAll("#nbCts .nb-ct")].map((el) => ({
        name: el.querySelector('[data-ct="name"]').value.trim(),
        phone: el.querySelector('[data-ct="phone"]').value.trim(),
    })).filter((k) => k.name || k.phone);
    function showCarrier(r, i, anchor) {
        const c = (r.carriers || [])[i];
        if (!c) return;
        POP = { r, i };
        const pop = $("#nbPop");
        pop.innerHTML = `
            <div class="nb-pop-head"><input class="nb-pin nb-pin-name" data-f="name" value="${esc(c.name || "")}" placeholder="Назва перевізника" />${cpBtn(c.name, "Копіювати назву")}<button type="button" class="nb-x" data-pclose>&times;</button></div>
            <div class="nb-pop-req">${esc(r.addresses || "")}${r.cargo ? ` · ${esc(r.cargo)}` : ""}</div>
            <div class="nb-pop-grid">
                <span>ЄДРПОУ</span><span class="nb-pop-code"><input class="nb-pin" data-f="edrpou" value="${esc(c.edrpou || "")}" placeholder="—" />${c.edrpou ? `<button type="button" class="nb-code" data-copy="${esc(c.edrpou)}" title="Копіювати"><i class="bx bx-copy"></i></button>` : ""}</span>
                <span>Ціна</span><input class="nb-pin nb-price" data-f="price" value="${esc(cleanPrice(c.price))}" placeholder="напр. 2200 €" />
                <span>Додано</span><b>${esc(dt(c.added || r.created_at || r.updated_at))}</b>
                ${c.at ? `<span>Змінено</span><b>${esc(dt(c.at))}</b>` : ""}
            </div>
            ${(() => {
                const qu = queueOf(c);
                return qu.length ? `<details class="nb-pop-q"><summary><b>🚦 Зараз у черзі на кордоні: ${qu.length} маш.</b><span class="nb-pop-q-hint">показати</span></summary>${qu.slice(0, 6).map((x) => `<div>${esc(x.tractor || "")} · ${esc(x.checkpoint || "")}${x.entry_at ? ` · в'їзд ${esc(String(x.entry_at).slice(0, 16))}` : ""}</div>`).join("")}<a href="echerha.html?q=${encodeURIComponent(c.edrpou || c.name || "")}">Відкрити в Черзі →</a></details>` : "";
            })()}
            <div class="nb-pop-cts">
                <div class="nb-pop-cth"><b>Контакти</b>
                    <span>${c.id ? '<button type="button" class="nb-link" data-ctfura>з картки FURA</button>' : ""}<button type="button" class="nb-link" data-ctadd><i class="bx bx-plus"></i> контакт</button></span>
                </div>
                <div id="nbCts">${(c.contacts || []).map(ctRow).join("")}</div>
            </div>
            <textarea class="nb-pin nb-pop-note" data-f="note" rows="4" placeholder="Нотатка: коли може, контакт, умови…">${esc(c.note || "")}</textarea>
            <div class="nb-pop-foot">
                <button type="button" class="nb-btn nb-btn-danger" data-pdel title="Прибрати перевізника з цього запиту"><i class="bx bx-trash"></i></button>
                ${c.id ? `<a href="#" class="nb-btn nb-btn-ghost" data-carrier-card="${esc(c.id)}">Картка у FURA</a>` : c.edrpou ? `<a href="#" class="nb-btn nb-btn-ghost" data-carrier-code="${esc(c.edrpou)}">Знайти у FURA</a>` : ""}
                ${lardiOf(c) ? `<a href="${esc(lardiOf(c))}" target="_blank" rel="noopener" class="nb-btn nb-btn-ghost">Ларді ↗</a>` : ""}
                ${c.id && DEALS.get(String(c.id)) ? `<a href="deals.html?q=${encodeURIComponent(c.name || "")}" class="nb-btn nb-btn-ghost" title="Угоди з цим перевізником">Угоди: ${DEALS.get(String(c.id)).n}</a>` : ""}
                <span class="nb-pop-sp"></span>
                <button type="button" class="nb-btn" data-psave>Зберегти</button>
            </div>`;
        pop.classList.remove("hidden");
        const b = anchor.getBoundingClientRect();
        const w = Math.min(400, innerWidth - 24);
        pop.style.width = w + "px";
        pop.style.left = Math.max(12, Math.min(b.left, innerWidth - w - 12)) + "px";
        const h = pop.offsetHeight;
        pop.style.top = (b.bottom + h + 8 < innerHeight ? b.bottom + 6 : Math.max(12, Math.min(b.top - h - 6, innerHeight - h - 12))) + "px";
    }
    // зберегти зміни перевізника з віконця (або прибрати його)
    async function savePop(remove) {
        if (!POP) return;
        const { r, i } = POP;
        const old = r.carriers[i];
        const list = [...(r.carriers || [])];
        if (remove) {
            if (!confirm(`Прибрати «${old.name || "перевізника"}» з цього запиту?`)) return;
            list.splice(i, 1);
        } else {
            const v = {};
            document.querySelectorAll("#nbPop [data-f]").forEach((el) => (v[el.dataset.f] = el.value.trim()));
            v.edrpou = v.edrpou.replace(/\D/g, "");
            v.contacts = readCts();
            const sameCts = JSON.stringify(v.contacts) === JSON.stringify(old.contacts || []);
            if (sameCts && ["name", "edrpou", "price", "note"].every((k) => (v[k] || "") === (old[k] || ""))) { POP = null; $("#nbPop").classList.add("hidden"); return; }
            list[i] = { ...old, ...v, id: v.edrpou !== (old.edrpou || "") ? null : old.id, added: old.added || r.created_at, at: new Date().toISOString() };
            if (!list[i].id && v.edrpou) {
                const { data } = await sbClient.from("carriers").select("id").eq("edrpou", v.edrpou).limit(1);
                list[i].id = data?.[0]?.id || null;
            }
        }
        const { data, error } = await sbClient.from("my_requests").update({ carriers: list }).eq("id", r.id).select("*");
        if (error) { alert("Не вдалося зберегти: " + error.message); return; }
        const saved = { ...(data?.[0]?.id === r.id ? data[0] : r), carriers: list };
        saved._sortAt = r._sortAt || new Date(r.updated_at || r.created_at).getTime();
        ROWS = ROWS.map((x) => (x.id === r.id ? saved : x));
        POP = null;
        $("#nbPop").classList.add("hidden");
        render();
    }
    const hidePop = () => $("#nbPop").classList.add("hidden");

    /* ---------- підказки перевізників з FURA ---------- */
    let sugT = 0, SUGG = new Map();
    async function suggest(input) {
        const box = input.parentElement.querySelector(".nb-sugg");
        const q = input.value.trim();
        input.closest(".nb-cedit").dataset.id = "";
        if (q.length < 2) { box.classList.add("hidden"); return; }
        const digits = q.replace(/\D/g, "");
        const safe = q.replace(/[,()*%]/g, " ");
        let req = sbClient.from("carriers").select("id, name, edrpou, region_ukr, city, contact_person_1, phone_1, contact_person_2, phone_2").limit(8);
        // лише цифри (+, пробіли, дужки) — це ЄДРПОУ або телефон того, хто подзвонив
        const onlyNum = digits.length >= 5 && /^[\d\s+()\-]+$/.test(q);
        const tail = digits.slice(-7);
        req = onlyNum
            ? req.or([`edrpou.ilike.${digits}%`, ...(digits.length >= 6 ? [`phone_1.ilike.%${tail}%`, `phone_2.ilike.%${tail}%`] : [])].join(","))
            : req.or([`name.ilike.%${safe}%`, `contact_person_1.ilike.%${safe}%`, `contact_person_2.ilike.%${safe}%`].join(","));
        const { data } = await req;
        if (input.value.trim() !== q) return;
        if (!data?.length) { box.classList.add("hidden"); return; }
        SUGG = new Map(data.map((c) => [String(c.id), c]));
        box.innerHTML = data.map((c) => `<button type="button" data-id="${esc(c.id)}" data-name="${esc(c.name)}" data-code="${esc(c.edrpou || "")}"><b>${esc(c.name)}</b><span>${[c.edrpou, c.city || c.region_ukr, c.phone_1].filter(Boolean).map(esc).join(" · ")}</span></button>`).join("");
        box.classList.remove("hidden");
    }

    /* ---------- імпорт CSV з Google-таблиці ---------- */
    function parseCsv(text) {
        const rows = [];
        let row = [], cell = "", q = false;
        for (let i = 0; i < text.length; i++) {
            const ch = text[i];
            if (q) {
                if (ch === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += ch;
            } else if (ch === '"') q = true;
            else if (ch === ",") { row.push(cell); cell = ""; }
            else if (ch === "\n") { row.push(cell); rows.push(row); row = []; cell = ""; }
            else if (ch !== "\r") cell += ch;
        }
        if (cell || row.length) { row.push(cell); rows.push(row); }
        return rows;
    }
    function carrierFromText(t) {
        t = String(t || "").trim();
        if (!t) return null;
        const code = (t.match(/\b(\d{10}|\d{8})\b/) || [])[1] || "";
        const price = (t.match(/(\d[\d\s]{2,6}(?:\s*-\s*\d[\d\s]{2,6})?\s*(?:€|євро|евро|eur|\$|грн))/i) || [])[1] || "";
        const name = t.split("\n")[0].replace(/\s+(Підприємець|Юридична особа)\s*$/i, "").trim();
        let note = t.split("\n").slice(1).join(" ")
            .replace(/(Код фірми|ЄДРПОУ|Країна|Область|Місто)\s*:/gi, " ").replace(/Юридична особа|Підприємець/gi, " ")
            .replace(code, " ").replace(price, " ").replace(/\s+/g, " ").trim();
        return { id: null, name: name.length > 120 ? name.slice(0, 120) : name, edrpou: code, price: cleanPrice(price.replace(/\s+/g, " ").trim()), note: note.slice(0, 300) };
    }
    async function importCsv(file) {
        const rows = parseCsv(await file.text());
        const hi = rows.findIndex((r) => r.some((c) => /напрямок/i.test(c)) && r.some((c) => /вантаж/i.test(c)));
        if (hi < 0) { alert("Не знайшов рядок із заголовками «Напрямок», «Вантаж». Завантажте аркуш «Запроси» як CSV."); return; }
        const H = rows[hi].map((c) => c.trim().toLowerCase());
        const col = (re) => H.findIndex((h) => re.test(h));
        const ix = { direction: col(/напрям/), addresses: col(/адрес/), cargo: col(/вантаж/), truck: col(/^авто/), comment: col(/комент/), status: col(/статус/) };
        const carrierCols = H.map((h, i) => (/перевізник/.test(h) ? i : -1)).filter((i) => i >= 0);
        const out = rows.slice(hi + 1).map((r) => {
            const o = {};
            Object.entries(ix).forEach(([k, i]) => (o[k] = i >= 0 ? (r[i] || "").trim() || null : null));
            o.carriers = carrierCols.map((i) => carrierFromText(r[i])).filter(Boolean);
            return o;
        }).filter((o) => o.addresses || o.cargo || o.carriers.length);
        if (!out.length) { alert("У файлі немає запитів."); return; }
        // такі, що вже є в Блокноті (той самий напрямок, адреси, вантаж), — пропускаємо
        const sig = (o) => [o.direction, o.addresses, o.cargo].map(norm).join("|");
        const have = new Set(ROWS.map(sig));
        const fresh = out.filter((o) => !have.has(sig(o)));
        if (!fresh.length) { alert(`Усі ${out.length} запитів уже є в Блокноті — нічого нового.`); return; }
        if (!confirm(`Нових запитів: ${fresh.length} (ще ${out.length - fresh.length} уже є — їх пропущу). Імпортувати?`)) return;
        out.length = 0;
        out.push(...fresh);
        // перевізників з ЄДРПОУ — прив'язуємо до карток FURA
        const codes = [...new Set(out.flatMap((o) => o.carriers.map((c) => c.edrpou)).filter(Boolean))];
        const byCode = new Map();
        for (let i = 0; i < codes.length; i += 300) {
            const { data } = await sbClient.from("carriers").select("id, edrpou").in("edrpou", codes.slice(i, i + 300));
            (data || []).forEach((c) => byCode.set(String(c.edrpou), c.id));
        }
        out.forEach((o) => o.carriers.forEach((c) => (c.id = byCode.get(c.edrpou) || null)));
        $("#nbCount").textContent = "Імпорт…";
        for (let i = 0; i < out.length; i += 300) {
            const { error } = await sbClient.from("my_requests").insert(out.slice(i, i + 300));
            if (error) { alert("Помилка імпорту: " + error.message); break; }
            $("#nbCount").textContent = `Імпорт… ${Math.min(i + 300, out.length)} з ${out.length}`;
        }
        await load();
    }

    /* ---------- події ---------- */
    // зосередитись на одному запиті: він виділений, решта приглушені
    function setFocus(id, quiet) {
        st.focus = id || "";
        render();
        if (st.focus && !quiet) document.querySelector(`.nb-row[data-id="${CSS.escape(st.focus)}"]`)?.scrollIntoView({ block: "nearest", behavior: "smooth" });
    }
    /* ---------- підказки адрес: місто/село → індекс, район, область / воєводство, країна ---------- */
    function setupAddrSuggest() {
        const ta = $("#nbForm").addresses;
        if (!window.furaAddressSuggest || !ta) return;
        const SEG = /\s+[-–—]\s+|\n/;
        // яка частина зараз вводиться: перша — країна завантаження, далі — розвантаження
        const segIndex = () => ta.value.split(SEG).length - 1;
        window.furaAddressSuggest(ta, {
            seg: SEG,
            countryFn: () => {
                const parts = String($("#nbForm").direction.value || "").split(/\s*[-–—]\s*/).map((x) => CC[norm(x)] || "");
                return segIndex() === 0 ? parts[0] : parts[parts.length - 1];
            },
            apply: (r, x) => {
                const cn = CNAME[String(r.country_code || "").toLowerCase()] || r.country || "";
                const place = [x.street ? `${x.street}, ${x.town}` : x.town, r.postcode, x.county, x.region, cn].filter(Boolean).join(", ");
                const v = ta.value;
                const m = [...v.matchAll(/\s+[-–—]\s+|\n/g)].pop();
                const head = m ? v.slice(0, m.index + m[0].length) : "";
                ta.value = head + place;
                // напрямок порожній — підставимо країну
                const dir = $("#nbForm").direction;
                if (!dir.value.trim() && cn) dir.value = cn + " - ";
                ta.focus();
            },
        });
    }
    function init() {
        restoreState();
        setupAddrSuggest();
        updTrashBtn();
        $("#nbTrashBtn").addEventListener("click", showTrash);
        $("#nbTrash").addEventListener("click", (e) => {
            if (e.target.id === "nbTrash" || e.target.closest("[data-close]")) $("#nbTrash").classList.add("hidden");
            const b = e.target.closest("[data-restore]");
            if (b) { b.disabled = true; restoreRows([b.dataset.restore]); }
            if (e.target.closest("[data-trash-clear]") && confirm("Очистити кошик назавжди?")) { trashSet([]); updTrashBtn(); showTrash(); }
        });
        $("#nbCount").addEventListener("click", (e) => { if (e.target.closest(".nb-hidden-btn")) $("#nbReset").click(); });
        $("#nbFocus").addEventListener("click", (e) => { if (e.target.closest("[data-unfocus]")) setFocus(""); });
        let sT = 0;
        $(".nb-scroll").addEventListener("scroll", () => { clearTimeout(sT); sT = setTimeout(saveState, 200); }, { passive: true });
        addEventListener("pagehide", () => { saveState(); cacheRows(); });
        let t = 0;
        $("#nbQ").addEventListener("input", (e) => { clearTimeout(t); t = setTimeout(() => { st.q = e.target.value; st.shown = PAGE; render(); }, 150); });
        $("#nbStatus").addEventListener("click", (e) => {
            if (e.target.closest("[data-favchip]")) { st.fav = !st.fav; st.shown = PAGE; render(); return; }
            const b = e.target.closest("[data-st]");
            if (!b) return;
            const k = b.dataset.st;
            if (!k) st.status.clear();
            else if (st.status.has(k)) st.status.delete(k);
            else st.status.add(k);
            st.shown = PAGE;
            render();
        });
        $("#nbMore").addEventListener("click", () => { st.shown += PAGE; render(); });
        document.querySelectorAll(".nb-ms").forEach((el) => {
            el.addEventListener("click", (e) => {
                if (e.target.closest(".nb-ms-btn")) {
                    document.querySelectorAll(".nb-ms.open").forEach((o) => o !== el && o.classList.remove("open"));
                    el.classList.toggle("open");
                } else if (e.target.closest(".nb-ms-clear")) {
                    el._set.clear(); st.shown = PAGE; render();
                }
            });
            el.addEventListener("change", (e) => {
                const v = e.target.value;
                if (e.target.checked) el._set.add(v); else el._set.delete(v);
                st.shown = PAGE;
                render();
            });
        });
        document.addEventListener("mousedown", (e) => { if (!e.target.closest(".nb-ms")) document.querySelectorAll(".nb-ms.open").forEach((o) => o.classList.remove("open")); });
        document.querySelectorAll(".nb-ms").forEach((el) => el.addEventListener("input", (e) => {
            if (!e.target.classList.contains("nb-ms-find")) return;
            const q = norm(e.target.value);
            el.querySelectorAll("label[data-l]").forEach((l) => (l.hidden = q && !l.dataset.l.includes(q)));
        }));
        [["#nbPeriod", "period"], ["#nbSort", "sort"], ["#nbSide", "side"]].forEach(([sel, k]) =>
            $(sel).addEventListener("change", (e) => { st[k] = e.target.value; st.shown = PAGE; render(); }));
        $("#nbReset").addEventListener("click", () => {
            Object.assign(st, { focus: "", q: "", period: "", sort: "upd", shown: PAGE });
            [st.status, st.dir, st.truck, st.has, st.region, st.city].forEach((x) => x.clear());
            st.side = "any";
            $("#nbSide").value = "any";
            ["#nbQ", "#nbPeriod"].forEach((s) => ($(s).value = ""));
            $("#nbSort").value = "upd";
            render();
        });
        $("#nbPop").addEventListener("click", async (e) => {
            if (e.target.closest("[data-pclose]")) { POP = null; return hidePop(); }
            if (e.target.closest("[data-psave]")) return savePop(false);
            if (e.target.closest("[data-pdel]")) return savePop(true);
            if (e.target.closest("[data-ctadd]")) {
                $("#nbCts").insertAdjacentHTML("beforeend", ctRow());
                [...document.querySelectorAll('#nbCts [data-ct="name"]')].pop().focus();
                return;
            }
            if (e.target.closest("[data-ctdel]")) { e.target.closest(".nb-ct").remove(); return; }
            const cc = e.target.closest("[data-ctcopy]");
            if (cc) {
                const ph = cc.closest(".nb-ct").querySelector('[data-ct="phone"]').value.trim();
                if (ph) { try { await navigator.clipboard.writeText(ph); cc.classList.add("copied"); setTimeout(() => cc.classList.remove("copied"), 900); } catch (_) { /* без буфера */ } }
                return;
            }
            if (e.target.closest("[data-ctfura]") && POP) {
                const c = POP.r.carriers[POP.i];
                const { data } = await sbClient.from("carriers").select("contact_person_1, phone_1, contact_person_2, phone_2, extra_contacts").eq("id", c.id).maybeSingle();
                if (!data) return;
                const have = new Set(readCts().map((k) => String(k.phone).replace(/\D/g, "")));
                const add = [[data.contact_person_1, data.phone_1], [data.contact_person_2, data.phone_2], ...(Array.isArray(data.extra_contacts) ? data.extra_contacts.map((x) => [x.name, x.phone]) : [])]
                    .flatMap(([n, ph]) => String(ph || "").split(/[,;]\s*/).filter(Boolean).map((one) => ({ name: n || "", phone: one.trim() })).concat(!ph && n ? [{ name: n, phone: "" }] : []))
                    .filter((k) => !have.has(String(k.phone).replace(/\D/g, "")) || !k.phone);
                if (!add.length) { e.target.closest("[data-ctfura]").textContent = "уже все є"; return; }
                $("#nbCts").insertAdjacentHTML("beforeend", add.map(ctRow).join(""));
                return;
            }
            const cp = e.target.closest("[data-copy]");
            if (cp) { try { await navigator.clipboard.writeText(cp.dataset.copy); cp.classList.add("copied"); } catch (_) { /* без буфера */ } }
            if (e.target.closest("[data-carrier-card], [data-carrier-code]")) hidePop();
        });
        // клік поза віконцем — зберігаємо, якщо щось змінили
        document.addEventListener("mousedown", (e) => {
            if ($("#nbPop").classList.contains("hidden") || e.target.closest("#nbPop")) return;
            if (e.target.closest(".nb-carrier")) { savePop(false); return; }
            savePop(false);
        });
        $("#nbPop").addEventListener("keydown", (e) => {
            if (e.key === "Enter" && (e.target.tagName === "INPUT" || e.metaKey || e.ctrlKey)) { e.preventDefault(); savePop(false); }
        });

        $("#nbAdd").addEventListener("click", () => open(null));
        $("#nbList").addEventListener("dblclick", (e) => {
            const m = e.target.closest("[data-edit]");
            if (m) { setFocus(m.closest(".nb-row").dataset.id, true); open(ROWS.find((r) => r.id === m.closest(".nb-row").dataset.id)); }
        });
        $("#nbList").addEventListener("click", async (e) => {
            const cp = e.target.closest("[data-copy]");
            if (cp) {
                try { await navigator.clipboard.writeText(cp.dataset.copy); cp.classList.add("copied"); setTimeout(() => cp.classList.remove("copied"), 900); } catch (_) { /* без буфера */ }
                return;
            }
            const rid = e.target.closest(".nb-row")?.dataset.id;
            if (e.target.closest("[data-redit]")) { open(ROWS.find((r) => r.id === rid)); return; }
            if (e.target.closest("[data-rpin]")) {
                const r = ROWS.find((x) => x.id === rid);
                if (!r) return;
                const v = !r.pinned;
                const { error } = await sbClient.from("my_requests").update({ pinned: v }).eq("id", r.id);
                if (error) return alert("Не вдалося: " + error.message + (/pinned|schema cache|column/.test(error.message) ? "\nСпершу виконайте favorites.sql у Supabase." : ""));
                r.pinned = v; render();
                return;
            }
            if (e.target.closest("[data-rdel]")) {
                const r = ROWS.find((x) => x.id === rid);
                if (!r || !confirm(`Видалити запит «${r.addresses || r.cargo || ""}»?\n(Його можна буде повернути з «Кошика».)`)) return;
                await deleteRow(r);
                return;
            }
            const main = e.target.closest(".nb-main");
            if (main && !e.target.closest("a, button, input")) { setFocus(st.focus === rid ? "" : rid); return; }
            const ab = e.target.closest("[data-ans]");
            if (ab) { ansToggle(rid, ab.dataset.ans); render(); return; }
            if (e.target.closest("[data-ansgo]")) { sendToAnswer(ROWS.find((r) => r.id === rid)); return; }
            const ch = e.target.closest(".nb-carrier");
            if (ch && e.target.closest("a.nb-lardi")) return;
            if (ch) {
                const r = ROWS.find((x) => x.id === ch.closest(".nb-row").dataset.id);
                if (r) showCarrier(r, Number(ch.dataset.ci), ch);
                return;
            }
            const qv = e.target.closest("[data-qview]")?.dataset.qview;
            if (qv) { try { localStorage.setItem("fura_nb_qview", qv); } catch (_) { /* */ } render(); return; }
            if (e.target.closest("[data-qcpbtn]")) { QS.cpOpen = !QS.cpOpen; render(); return; }
            const qa2 = e.target.closest("[data-qcpa]")?.dataset.qcpa;
            if (qa2) {
                const q = norm(QS.cpQ || "");
                const shown = (QS.allCps || []).filter((c) => !q || norm(c.name).includes(q) || norm(c.country).includes(q));
                if (qa2 === "all") shown.forEach((c) => QS.cps.add(c.name));
                if (qa2 === "none") shown.forEach((c) => QS.cps.delete(c.name));
                if (qa2 === "sel") {
                    const via = QS.via || [];
                    let main = (QS.allCps || []).filter((c) => c.selected && via.includes(c.country));
                    if (!main.length) main = (QS.allCps || []).filter((c) => via.includes(c.country));
                    QS.cps = new Set(main.map((c) => c.name));
                }
                if (qa2 === "ok") { QS.cpOpen = false; if (QS.cps.size && (QS.dirty || !QS.list)) { QS.shown = 60; qReload(QS.r); return; } }
                else QS.dirty = true;
                render();
                return;
            }
            const qall = e.target.closest("[data-qcall]");
            if (qall) {
                e.preventDefault();
                const list = QS.allCps.filter((c) => c.country === qall.dataset.qcall);
                const allOn = list.every((c) => QS.cps.has(c.name));
                list.forEach((c) => (allOn ? QS.cps.delete(c.name) : QS.cps.add(c.name)));
                QS.dirty = true;
                render();
                return;
            }
            if (e.target.closest("[data-qgo]")) { QS.shown = 60; qReload(QS.r); return; }
            if (e.target.closest("[data-qmore]")) { QS.shown = (QS.shown || 60) + 60; render(); return; }
            if (e.target.closest("[data-qsug]")) { openQueueSuggest(ROWS.find((r) => r.id === rid)); return; }
            if (e.target.closest("[data-msug]")) { openMatchSuggest(ROWS.find((r) => r.id === rid)); return; }
            if (e.target.closest("[data-mmore]")) { MS.shown = (MS.shown || 60) + 60; render(); return; }
            const ma = e.target.closest("[data-madd]");
            if (ma) { ma.disabled = true; ma.textContent = "Додаю…"; addFromMatch(ROWS.find((r) => r.id === rid), ma.dataset.madd); return; }
            const qa = e.target.closest("[data-qadd]");
            if (qa) { qa.disabled = true; qa.textContent = "Додаю…"; addFromQueue(ROWS.find((r) => r.id === rid), qa.dataset.qadd); return; }
            const add = e.target.closest("[data-addc]");
            if (add) open(ROWS.find((r) => r.id === add.closest(".nb-row").dataset.id), true);
        });
        $("#nbList").addEventListener("change", (e) => {
            const cg = e.target.dataset?.qcg;
            if (cg) {
                const q = norm(QS.cpQ || "");
                (QS.allCps || []).filter((c) => (c.country || "Інше") === cg && (!q || norm(c.name).includes(q) || norm(c.country).includes(q)))
                    .forEach((c) => (e.target.checked ? QS.cps.add(c.name) : QS.cps.delete(c.name)));
                QS.dirty = true;
                render();
                return;
            }
            const cp = e.target.dataset?.qcp;
            if (cp) {
                if (e.target.checked) QS.cps.add(cp); else QS.cps.delete(cp);
                QS.dirty = true;
                render();
                return;
            }
            const mi = e.target.dataset?.min;
            if (mi && mi !== "q") { MS.opt[mi] = e.target.value; MS.shown = 60; render(); return; }
            const mo = e.target.dataset?.mopt;
            if (mo) { MS.opt[mo] = e.target.checked; MS.shown = 60; render(); return; }
            const qi = e.target.dataset?.qin;
            if (qi && qi !== "q") {
                QS.opt[qi] = ["minN", "within"].includes(qi) ? Number(e.target.value) || 0 : e.target.value;
                QS.shown = 60;
                render();
                return;
            }
            const k = e.target.dataset?.qopt;
            if (!k) return;
            QS.opt[k] = e.target.checked;
            QS.shown = 60;
            render();
        });
        let qT = 0;
        $("#nbList").addEventListener("input", (e) => {
            if (e.target.matches?.("[data-qcpq]")) {
                QS.cpQ = e.target.value;
                render();
                const inp = document.querySelector("[data-qcpq]");
                if (inp) { inp.focus(); inp.setSelectionRange(inp.value.length, inp.value.length); }
                return;
            }
            if (e.target.dataset?.min === "q") {
                clearTimeout(qT);
                const v = e.target.value;
                qT = setTimeout(() => {
                    MS.opt.q = v; MS.shown = 60;
                    render();
                    const inp = document.querySelector(".nb-mq");
                    if (inp) { inp.focus(); inp.setSelectionRange(v.length, v.length); }
                }, 300);
                return;
            }
            if (e.target.dataset?.qin !== "q") return;
            clearTimeout(qT);
            const v = e.target.value;
            qT = setTimeout(() => {
                QS.opt.q = v; QS.shown = 60;
                render();
                const inp = document.querySelector(".nb-qq");
                if (inp) { inp.focus(); inp.setSelectionRange(v.length, v.length); }
            }, 300);
        });
        document.addEventListener("mousedown", (e) => {
            if (QS.cpOpen && !e.target.closest(".nb-qmsel")) { QS.cpOpen = false; render(); }
        });
        $("#nbForm").addEventListener("submit", save);
        $("#nbDelete").addEventListener("click", remove);
        $("#nbAddCarrier").addEventListener("click", () => $(".nb-cin", carrierEditor()).focus());
        $("#nbModal").addEventListener("click", async (e) => {
            if (e.target.id === "nbModal" || e.target.closest("[data-close]")) close();
            const ac = e.target.closest("[data-addct]");
            if (ac) {
                ac.previousElementSibling.insertAdjacentHTML("beforeend", ctRow());
                [...ac.previousElementSibling.querySelectorAll('[data-ct="name"]')].pop().focus();
                return;
            }
            if (e.target.closest("[data-ctdel]")) { e.target.closest(".nb-ct").remove(); return; }
            const cc = e.target.closest("[data-ctcopy]");
            if (cc) {
                const ph = cc.closest(".nb-ct").querySelector('[data-ct="phone"]').value.trim();
                if (ph) { try { await navigator.clipboard.writeText(ph); } catch (_) { /* без буфера */ } }
                return;
            }
            const del = e.target.closest(".nb-cdel");
            if (del) del.closest(".nb-cedit").remove();
            const s = e.target.closest(".nb-sugg button");
            if (s) {
                const d = s.closest(".nb-cedit");
                d.dataset.id = s.dataset.id;
                $(".nb-cin", d).value = s.dataset.name;
                $(".nb-ccode", d).value = s.dataset.code;
                // контакти з реєстру — якщо ще не вписані вручну
                const c = SUGG.get(String(s.dataset.id));
                const filled = [...d.querySelectorAll('.nb-ct [data-ct="phone"]')].some((x) => x.value.trim());
                const cts = c ? [[c.contact_person_1, c.phone_1], [c.contact_person_2, c.phone_2]].filter(([n, p]) => n || p).map(([n, p]) => ({ name: n || "", phone: p || "" })) : [];
                if (!filled && cts.length) $(".nb-cts-list", d).innerHTML = cts.map(ctRow).join("");
                s.parentElement.classList.add("hidden");
                $(".nb-cprice", d).focus();
            }
        });
        $("#nbModal").addEventListener("input", (e) => {
            if (!e.target.classList.contains("nb-cin")) return;
            clearTimeout(sugT);
            sugT = setTimeout(() => suggest(e.target), 220);
        });
        $("#nbModal").addEventListener("focusout", (e) => {
            if (e.target.classList.contains("nb-cin")) setTimeout(() => e.target.parentElement.querySelector(".nb-sugg")?.classList.add("hidden"), 200);
        });
        document.addEventListener("keydown", (e) => {
            if (e.key !== "Escape") return;
            if (!$("#nbPop").classList.contains("hidden")) { POP = null; hidePop(); }
            else if (!$("#nbModal").classList.contains("hidden")) close();
            else if (st.focus) setFocus("");
        });
        $("#nbImport").addEventListener("change", (e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) importCsv(f); });
        document.body.style.visibility = "visible";
        load();
    }
    return { init, load };
})();

document.addEventListener("DOMContentLoaded", NB.init);

/* ================================================================= *
 * FURA — «РАДАР»: машини з «Черги» (у черзі й ті, що щойно проїхали) *
 * → куди, ймовірно, їдуть (митні дані / картка перевізника),          *
 *   коли будуть там і коли знову в Україні.                          *
 * Для пошуку, хто зможе забрати наш експорт.                         *
 * Поки бачить лише роль «Розробник».                                  *
 * Ядро прогнозу — request-match.js (window.furaQueueMatch.lib).      *
 * ================================================================= */

const SUPABASE_URL = window.FURA_CFG.url;
const SUPABASE_KEY = window.FURA_CFG.key;
const sbClient = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY, { auth: { storageKey: "fura-test-auth" } });

// У «Радарі» картка перевізника після оновлення сторінки сама НЕ відкривається (прибираємо ?carrier= з адреси)
try {
    const u = new URL(location.href);
    if (u.searchParams.has("carrier")) { u.searchParams.delete("carrier"); history.replaceState(history.state, "", u.pathname + u.search + u.hash); }
} catch (e) { /* стара адреса */ }

async function logout() { await sbClient.auth.signOut({ scope: "local" }); window.location.href = "login.html"; }
function toggleSidebar() {
    document.body.classList.toggle("sidebar-collapsed");
    const icon = document.querySelector("#sidebarToggleBtn i");
    if (icon) { icon.classList.toggle("bx-chevron-left"); icon.classList.toggle("bx-chevron-right"); }
}

const FC = (() => {
    const $ = (s) => document.querySelector(s);

    function safeProfileUrl(value) {
        try {
            const url = new URL(String(value || ""));
            return ["https:", "http:"].includes(url.protocol)
                ? url.href : "";
        } catch {
            return "";
        }
    }


    let radarUserId = null;

    function radarStorageKey(key) {
        if (!radarUserId) {
            throw new Error("Radar user not initialized");
        }
        return `fura:test:radar:${radarUserId}:${key}`;
    }

    const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#039;" })[c]);
    const DAY = 86400000;
    const ISO = {
        "УКРАЇНА": "UA", "ПОЛЬША": "PL", "ПОЛЬЩА": "PL", "НІМЕЧЧИНА": "DE", "ЛИТВА": "LT", "ЛАТВІЯ": "LV", "ЕСТОНІЯ": "EE",
        "ЧЕХІЯ": "CZ", "СЛОВАЧЧИНА": "SK", "УГОРЩИНА": "HU", "РУМУНІЯ": "RO", "МОЛДОВА": "MD", "БОЛГАРІЯ": "BG",
        "АВСТРІЯ": "AT", "НІДЕРЛАНДИ": "NL", "БЕЛЬГІЯ": "BE", "ФРАНЦІЯ": "FR", "ІТАЛІЯ": "IT", "ІСПАНІЯ": "ES",
        "ПОРТУГАЛІЯ": "PT", "ДАНІЯ": "DK", "ШВЕЦІЯ": "SE", "ФІНЛЯНДІЯ": "FI", "ВЕЛИКОБРИТАНІЯ": "GB", "ТУРЕЧЧИНА": "TR",
        "ГРУЗІЯ": "GE", "ВІРМЕНІЯ": "AM", "АЗЕРБАЙДЖАН": "AZ", "КАЗАХСТАН": "KZ", "УЗБЕКИСТАН": "UZ", "СЛОВЕНІЯ": "SI",
        "ХОРВАТІЯ": "HR", "СЕРБІЯ": "RS", "БОСНІЯ І ГЕРЦЕГОВИНА": "BA", "БОСНІЯ": "BA", "ГРЕЦІЯ": "GR", "ПІВНІЧНА МАКЕДОНІЯ": "MK", "МАКЕДОНІЯ": "MK", "ШВЕЙЦАРІЯ": "CH",
        "КИРГИЗСТАН": "KG", "ТАДЖИКИСТАН": "TJ", "ТУРКМЕНИСТАН": "TM", "ТУРКМЕНІСТАН": "TM", "УЗБЕКИСТАН": "UZ", "ІРАН": "IR", "ІРАК": "IQ", "КІПР": "CY",
    };
    const EXIT_ISO = { польщ: "PL", словач: "SK", угорщ: "HU", румун: "RO", молдов: "MD", груз: "GE", турец: "TR" };
    const iso = (c) => ISO[String(c || "").toUpperCase()] || String(c || "").slice(0, 2).toUpperCase();
    const exitIso = (c) => { const x = String(c || "").toLowerCase(); const k = Object.keys(EXIT_ISO).find((e) => x.includes(e)); return k ? EXIT_ISO[k] : ""; };
    const nice = (c) => { const x = String(c || "").toLowerCase().replace(/^польша$/, "польща"); return x.charAt(0).toUpperCase() + x.slice(1); };
    const dayStart = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
    const fmt = (d) => (d ? d.toLocaleDateString("uk-UA", { day: "2-digit", month: "2-digit" }) : "—");
    const fmtDT = (d) => (d ? d.toLocaleString("uk-UA", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }) : "—");
    const keyCode = (v) => String(v || "").replace(/\D/g, "").replace(/^0+/, "");
    const cpShort = (n) => String(n || "").replace(/\.\s*Товари.*$/i, "").replace(/\s*\((для|Туреччина|≥)[^)]*\)/gi, "").trim();
    const isoDate = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
    const PAGE = 50;

    let L = null, ROWS = [], SHOWN = [], LIMIT = PAGE, SYNC = null, OPEN = null, HIST = new Map(), MS_T = 0, FAV = new Set(), GROUP = new Map();
    const FIELDS = ["fExit", "fCp", "fDest", "fReg", "fCity", "fBackFrom", "fBackTo", "fArrFrom", "fArrTo", "fBody", "fLoad", "fProb", "fState", "fUa", "fFura", "fPhone", "fOwn", "fFav", "fFresh", "fCheck", "fQ", "fSort"];
    const SAVED_KEY = "fura_radar_filters";
    const LAST_KEY = "fura_radar_last";

    /* ---------- Дані ---------- */
    async function radarFetchAll(build) {
    const rows = [];
    for (let offset = 0; ; offset += 1000) {
      const { data, error } = await build()
        .order("id", { ascending: true })
        .range(offset, offset + 999);
      if (error) throw error;
      rows.push(...(data || []));
      if (!data || data.length < 1000) break;
    }
    return rows;
  }

  async function pageAll(build, max = 20000) {
        const out = [];
        for (let from = 0; from < max; from += 1000) {
            const { data, error } = await build().range(from, from + 999);
            if (error) throw error;
            out.push(...(data || []));
            if (!data || data.length < 1000) break;
        }
        return out;
    }
    // те саме, але по 4 сторінки одночасно (для великих списків — у ~4 рази швидше)
    async function pageAllPar(build, max = 20000, par = 4) {
        const out = [];
        for (let from = 0; from < max; from += 1000 * par) {
            const parts = await Promise.all(Array.from({ length: par }, (_, i) => from + i * 1000).filter((f) => f < max)
                .map((f) => build().range(f, f + 999).then(({ data, error }) => { if (error) throw error; return data || []; })));
            parts.forEach((d) => out.push(...d));
            if (parts.some((d) => d.length < 1000)) break;
        }
        return out;
    }
    async function inChunks(list, size, fn) {
        const parts = [];
        for (let i = 0; i < list.length; i += size) parts.push(list.slice(i, i + size));
        const out = [];
        for (let i = 0; i < parts.length; i += 4) {
            const res = await Promise.all(parts.slice(i, i + 4).map(fn));
            res.forEach((r) => out.push(...(r || [])));
        }
        return out;
    }
    const COLS = "tractor, trailer, checkpoint, country, qtype, carrier, edrpou, trailer_body, trailer_model, ua, entry_at";

    // ❤️ обрані перевізники — стежимо за їхніми машинами (таблиця fav_carriers, favorites.sql)
    async function loadFav() {
        const { data, error } = await sbClient.from("fav_carriers").select("edrpou");
        if (!error) FAV = new Set((data || []).map((r) => keyCode(r.edrpou)));
        const n = $("#fcFavN"); if (n) n.textContent = FAV.size ? `(${FAV.size})` : "";
    }
    const heart = (x) => x.k ? `<button type="button" class="fc-heart${FAV.has(x.k) ? " on" : ""}" data-fav="${esc(x.k)}" data-favname="${esc(x.c?.name || x.t.carrier || "")}" title="${FAV.has(x.k) ? "Прибрати з обраних" : "В обрані — стежити за машинами цього перевізника"}">${FAV.has(x.k) ? "❤️" : "♡"}</button>` : "";
    async function toggleFav(k, name) {
        const on = FAV.has(k);
        const r = on ? await sbClient.from("fav_carriers").delete().eq("edrpou", k) : await sbClient.from("fav_carriers").insert({ edrpou: k, name: name || null });
        if (r.error) return alert("Не вдалося: " + r.error.message + (/relation|does not exist|schema cache/.test(r.error.message) ? "\nСпершу виконайте favorites.sql у Supabase." : ""));
        on ? FAV.delete(k) : FAV.add(k);
        document.querySelectorAll(`[data-fav="${CSS.escape(k)}"]`).forEach((b) => { b.classList.toggle("on", !on); b.textContent = on ? "♡" : "❤️"; b.title = on ? "Стежити за машинами цього перевізника" : "Прибрати з обраних"; });
        const n = $("#fcFavN"); if (n) n.textContent = FAV.size ? `(${FAV.size})` : "";
    }
    document.addEventListener("click", (e) => {
        const b = e.target.closest("[data-fav]");
        if (!b) return;
        e.preventDefault(); e.stopPropagation();
        toggleFav(b.dataset.fav, b.dataset.favname);
    }, true);
    /* ---------- Етап 6 · Пам'ять Радару в браузері (IndexedDB, лише цей комп'ютер і цей користувач) ---------- */
    const IDB = (() => {
        let dbp = null;
        const open = () => dbp || (dbp = new Promise((res, rej) => {
            const r = indexedDB.open("fura-test-radar", 1);
            r.onupgradeneeded = () => r.result.createObjectStore("kv");
            r.onsuccess = () => res(r.result);
            r.onerror = () => rej(r.error);
        }));
        const tx = async (mode, fn) => { const db = await open(); return new Promise((res, rej) => { const t = db.transaction("kv", mode); const q = fn(t.objectStore("kv")); t.oncomplete = () => res(q && q.result); t.onerror = () => rej(t.error); t.onabort = () => rej(t.error); }); };
        return {
            get: (k) => tx("readonly", (st) => st.get(radarStorageKey(k))).catch(() => null),
            set: (k, v) => tx("readwrite", (st) => st.put(v, radarStorageKey(k))).catch(() => null),
        };
    })();
    const PCOLS = "k, tractor, trailer, checkpoint, country, qtype, carrier, edrpou, trailer_body, trailer_model, ua, entry_at, passed_at, hist, updated_at";
    // «Проїхали» за 60 днів — із готового зведення radar_passed_cache (radar_cache.sql); удруге — лише змінене
    async function loadPassedCache() {
        const cut = Date.now() - 60 * DAY;
        const keep = (rows) => rows.filter((r) => r.passed_at && Date.parse(r.passed_at) >= cut)
            .map((r) => (r.hist ? { ...r, hist: r.hist.filter((h) => Date.parse(h[0]) >= cut) } : r));
        const maxOf = (rows) => rows.reduce((m, r) => (String(r.updated_at || "") > m ? String(r.updated_at) : m), "");
        const cached = await IDB.get("passed");
        if (cached && cached.max && Array.isArray(cached.rows) && Date.now() - (cached.at || 0) < 7 * DAY) {
            const ch = await pageAll(() => sbClient.from("radar_passed_cache").select(PCOLS).gt("updated_at", cached.max).order("updated_at").order("k"), 80000);
            const map = new Map(cached.rows.map((r) => [r.k, r]));
            ch.forEach((r) => map.set(r.k, r));
            const rows = keep([...map.values()]);
            IDB.set("passed", { rows, max: maxOf(ch) > cached.max ? maxOf(ch) : cached.max, at: cached.at });
            return { rows, delta: ch.length };
        }
        const all = await pageAllPar(() => sbClient.from("radar_passed_cache").select(PCOLS).order("k"), 120000, 6);
        if (!all.length) throw new Error("radar_passed_cache порожня");
        const rows = keep(all);
        IDB.set("passed", { rows, max: maxOf(all), at: Date.now() });
        return { rows, delta: null };
    }
    // Картки перевізників і митні напрямки: тримаємо в браузері 30 хв, дозавантажуємо лише нові коди
    async function loadDirectory(forms) {
        const TTL = 30 * 60 * 1000;
        let dir = await IDB.get("dir");
        if (!dir || Date.now() - (dir.at || 0) > TTL || !dir.carriers || !dir.routes || !dir.groups) dir = { at: Date.now(), carriers: {}, routes: {}, groups: {} };
        const need = forms.filter((f) => !(f in dir.routes));
        if (need.length) {
            const [routes, carriers] = await Promise.all([
                inChunks(need, 300, async (part) => {
                    const fetchRoutes = async (cols) => radarFetchAll(() => sbClient.from("carrier_routes").select("id, " + cols).eq("direction", "Експорт").in("edrpou", part));
                    try { return await fetchRoutes("edrpou, country, records, border, borders, cities, plates"); }
                    catch (e) { if (!["42703", "PGRST204"].includes(e.code)) throw e; return await fetchRoutes("edrpou, country, records, border, plates"); }
                }),
                inChunks(need, 300, async (part) => radarFetchAll(() => sbClient.from("carriers")
                    .select("id, name, edrpou, phone_1, phone_2, contact_person_1, contact_person_2, region_ukr, city, destinations, logo_url, trailer_type, volume, tonnage, fleet_params, profile_url, extra_contacts, group_id")
                    .in("edrpou", part))),
            ]);
            need.forEach((f) => { dir.routes[f] = []; });
            routes.forEach((r) => { (dir.routes[r.edrpou] || (dir.routes[r.edrpou] = [])).push(r); });
            carriers.forEach((c) => { dir.carriers[c.edrpou] = c; });
        }
        const carriersAll = Object.values(dir.carriers);
        const gids = [...new Set(carriersAll.map((c) => c.group_id).filter(Boolean))].filter((g) => !(g in dir.groups));
        if (gids.length) {
            gids.forEach((g) => { dir.groups[g] = []; });
            await inChunks(gids, 150, async (part) => {
                const data = await radarFetchAll(() => sbClient.from("carriers").select("id, name, edrpou, group_id, phone_1, phone_2, contact_person_1, contact_person_2, extra_contacts").in("group_id", part));
                (data || []).forEach((m) => dir.groups[m.group_id].push(m));
                return [];
            });
        }
        if (need.length || gids.length) IDB.set("dir", dir);
        const fset = new Set(forms);
        return {
            routes: Object.entries(dir.routes).filter(([f]) => fset.has(f)).flatMap(([, v]) => v),
            carriers: carriersAll.filter((c) => fset.has(c.edrpou)),
            groups: dir.groups,
        };
    }

    async function load() {
        const geoP = loadGeo();
        const [, { data: sync }] = await Promise.all([
          loadFav(),
          sbClient.from("echerha_sync").select("sync_id, synced_at").eq("id", 1).maybeSingle()
        ]);
        SYNC = sync;
        const since = new Date(Date.now() - 60 * DAY).toISOString();
        const [queue, passedPack] = await Promise.all([
            pageAll(() => {
                let q = sbClient.from("echerha_queue").select(COLS + ", reg_at");
                return sync?.sync_id ? q.eq("sync_id", sync.sync_id) : q;
            }).catch(() => pageAll(() => sbClient.from("echerha_queue").select(COLS).eq("sync_id", sync?.sync_id ?? 0))),
            // 60 днів «проїхали»: стисло — один рядок на тягач + його виїзди (radar_passed.sql).
            // Без функції — старий спосіб (сирі записи; через ліміт видно лише ~7 останніх днів).
            loadPassedCache().then(({ rows }) => ({ rows, packed: true }))
                .catch(() => pageAllPar(() => sbClient.rpc("radar_passed", { p_days: 60 }), 80000).then((rows) => ({ rows, packed: true })))
                .catch(() => pageAll(() => sbClient.from("echerha_passed").select(COLS + ", passed_at").gte("passed_at", since).order("passed_at", { ascending: false }))
                    .then((rows) => ({ rows, packed: false })).catch(() => ({ rows: [], packed: false }))),
        ]);
        // історія виїздів кожного тягача (усі записи «проїхали»), щоб бачити його попередні рейси
        HIST = new Map();
        const passed = passedPack.rows;
        if (passedPack.packed) {
            passed.forEach((t) => {
                const k = String(t.tractor || "").toUpperCase(); if (!k) return;
                HIST.set(k, (t.hist || []).map(([at, cp, country]) => ({ at: new Date(at), cp, country })));
            });
        } else {
            passed.forEach((t) => { const k = String(t.tractor || "").toUpperCase(); if (!k) return; (HIST.get(k) || HIST.set(k, []).get(k)).push({ at: new Date(t.passed_at), cp: t.checkpoint, country: t.country }); });
        }
        // один тягач — один рядок (свіжіший запис)
        const seen = new Set();
        performance.mark("radar:data"); 
        const trucks = [...queue, ...passed].filter((t) => { const k = String(t.tractor || "").toUpperCase(); if (!k || seen.has(k)) return false; seen.add(k); return true; });

        const codes = [...new Set(trucks.map((t) => keyCode(t.edrpou)).filter(Boolean))];
        const forms = [...new Set(codes.flatMap((c) => [c, c.padStart(8, "0")]))];
        $("#fcRows").innerHTML = `<div class="fc-empty">Машин: ${trucks.length}. Завантажую митні дані й картки перевізників…</div>`;
        const D = await loadDirectory(forms); performance.mark("radar:dir"); 
        const routes = D.routes, carriers = D.carriers;
        const R = new Map();
        routes.forEach((r) => { const k = keyCode(r.edrpou); (R.get(k) || R.set(k, []).get(k)).push(r); });
        const C = new Map(carriers.map((c) => [keyCode(c.edrpou), c]));
        // пов'язані компанії (той самий власник: ТОВ + ФОП…) — carriers.group_id
        GROUP = new Map();
        [...new Set(carriers.map((c) => c.group_id).filter(Boolean))].forEach((g) => GROUP.set(g, D.groups[g] || []));
        await geoP; performance.mark("radar:geo"); 

        ROWS = trucks.map((t) => {
            const k = keyCode(t.edrpou);
            const c = C.get(k) || null;
            let f = null;
            try { f = L.tripForecast(t, R.get(k) || [], c?.destinations || ""); } catch (e) { f = null; }
            const crossed = t.passed_at ? new Date(t.passed_at) : L.parseWhen(t.entry_at);
            const hist = (HIST.get(String(t.tractor || "").toUpperCase()) || []).filter((h) => !crossed || h.at < crossed - DAY / 2).sort((a, b) => b.at - a.at);
            // звичний цикл: середній інтервал між виїздами (від 5 днів — коротші вважаємо дублем)
            const pts = [crossed, ...hist.map((h) => h.at)].filter(Boolean).sort((a, b) => b - a);
            const gaps = []; for (let i = 1; i < pts.length; i++) { const g = (pts[i - 1] - pts[i]) / DAY; if (g >= 5) gaps.push(g); }
            const cycle = gaps.length ? Math.round(gaps.reduce((a, b) => a + b, 0) / gaps.length) : null;
            return { t, c, f, k, crossed, hist, cycle, passed: !!t.passed_at, empty: /порожн/i.test(t.qtype || ""), reg: t.reg_at ? L.parseWhen(t.reg_at) : null };
        });
        performance.mark("radar:rows"); fillSelects(); performance.mark("radar:selects"); 
    }

    // Дати для конкретної країни — як у «Карті маршруту» запиту: норми водія, черги на кордонах, 48 год розвантаження + 48 год завантаження
    // Кузов: з «Черги» (бот: carplates); якщо бот ще не визначив — з марки причепа або з картки перевізника у FURA
    const BODY_UNKNOWN = /^(|інше|невідомо|—|-)$/i;
    function bodyOf(x) {
        const own = String(x.t.trailer_body || "").trim();
        if (!BODY_UNKNOWN.test(own)) return { text: own.toLowerCase(), guess: false, unknown: false };
        const alt = [x.t.trailer_model, x.c?.trailer_type].filter(Boolean).join(" ").toLowerCase();
        return { text: alt, guess: !!alt, unknown: true };
    }
    function datesFor(x, country) {
        if (!x.crossed) return { arrive: null, back: null };
        const plan = L.tripPlan ? L.tripPlan(x.t, country) : null;
        if (plan) return { arrive: plan.arrive, arriveMax: plan.arriveMax, back: plan.back, backMax: plan.backMax, free: plan.free, freeThere: plan.freeThere, depart: plan.depart, plan };
        // немає координат (Кіпр, Британія — пороми): ті самі правила — 2 робочі дні там, 2 на завантаження, 1 день кордон, 1+2 в Україні
        const T = Math.ceil(L.TRANSIT[country] ?? 3);
        const add = (d, n) => dayStart(new Date(d.getTime() + n * DAY));
        const work = (d, n) => { let z = d, k = 0; while (k < n) { z = add(z, 1); const w = z.getDay(); if (w && w !== 6) k++; } return z; };
        const a = add(x.crossed, T), ft = work(a, 2), dep = work(ft, 2), b = add(dep, T + 1), fr = work(add(b, 1), 2);
        return { arrive: a, arriveMax: a, back: b, backMax: b, free: fr, freeThere: ft, depart: dep, plan: null };
    }
    const range = (a, b) => {
        if (!a) return "—";
        const x = fmt(a), y = fmt(b || a);
        if (x === y) return "~" + x;
        return x.slice(3) === y.slice(3) ? `${x.slice(0, 2)}–${y}` : `${x}–${y}`; // 16–18.12 або 30.11–02.12
    };
    const hrs = (min) => { const h = Math.round(min / 60); return h >= 48 ? `${Math.floor(h / 24)} дн ${h % 24 ? (h % 24) + " год" : ""}`.trim() : `${h} год`; };


    /* ---------- Вибір кількох значень (пункти пропуску, країни) ---------- */
    const MS_PH = { fCp: "Усі пункти пропуску", fDest: "Будь-яка країна", fReg: "Усі регіони", fBody: "Тип кузова — усі" };
    const msGet = (id) => { try { return JSON.parse($("#" + id).dataset.v || "[]"); } catch (e) { return []; } };
    function msSet(id, vals) {
        const el = $("#" + id);
        const arr = Array.isArray(vals) ? vals : vals ? [vals] : [];
        el.dataset.v = JSON.stringify(arr);
        const label = (v) => (id === "fDest" ? nice(v) : id === "fReg" ? regLabel(v) : id === "fBody" ? ({ фургон: "Фургон", платформ: "Платформа", контейнер: "Контейнеровоз", цистерн: "Цистерна", бортов: "Бортовий" }[v] || nice(v)) : v);
        el.querySelector("summary").textContent = arr.length ? (arr.length <= 2 ? arr.map(label).join(", ") : `${label(arr[0])} + ще ${arr.length - 1}`) : MS_PH[id];
        el.classList.toggle("on", arr.length > 0);
        el.querySelectorAll(".fc-ms-list input").forEach((c) => { c.checked = arr.includes(c.value); });
    }
    function msOptions(id, list) {
        const el = $("#" + id);
        const cur = msGet(id);
        const all = [...new Set([...cur, ...list.map((o) => o.v)])];
        const byV = new Map(list.map((o) => [o.v, o]));
        el.querySelector(".fc-ms-list").innerHTML = all.map((v) => { const o = byV.get(v) || { v, label: v, n: 0 };
            return `<label class="fc-ms-it"><input type="checkbox" value="${esc(v)}"${cur.includes(v) ? " checked" : ""} /> <span>${esc(o.label)}</span>${o.n ? `<small>${o.n}</small>` : ""}</label>`; }).join("") || `<small class="fc-ms-empty">Немає варіантів</small>`;
    }
    function msWire(id) {
        const el = $("#" + id);
        el.addEventListener("change", (e) => {
            if (!e.target.matches(".fc-ms-list input")) return;
            msSet(id, [...el.querySelectorAll(".fc-ms-list input:checked")].map((c) => c.value));
        });
        el.querySelector(".fc-ms-q").addEventListener("input", (e) => {
            const q = e.target.value.trim().toLowerCase();
            el.querySelectorAll(".fc-ms-it").forEach((it) => { it.style.display = !q || it.textContent.toLowerCase().includes(q) ? "" : "none"; });
        });
        el.addEventListener("click", (e) => {
            if (e.target.closest("[data-ms-all]")) msSet(id, [...el.querySelectorAll(".fc-ms-it")].filter((it) => it.style.display !== "none").map((it) => it.querySelector("input").value));
            if (e.target.closest("[data-ms-none]")) msSet(id, []);
            if (e.target.closest("[data-ms-ok]")) el.open = false;
        });
        el.addEventListener("toggle", () => { if (el.open) el.querySelector(".fc-ms-q").focus(); });
        document.addEventListener("click", (e) => { if (el.open && !el.contains(e.target)) el.open = false; });
    }
    // Пункти пропуску — лише для обраного кордону; з кількістю машин
    function fillCps() {
        const ex = $("#fExit").value;
        const n = new Map();
        ROWS.forEach((x) => { if (ex && String(x.t.country || "").trim() !== ex) return; const k = cpShort(x.t.checkpoint); if (k) n.set(k, (n.get(k) || 0) + 1); });
        msOptions("fCp", [...n.entries()].sort((a, b) => b[1] - a[1]).map(([v, c]) => ({ v, label: v, n: c })));
    }

    function fillSelects() {
        const exits = [...new Set(ROWS.map((x) => String(x.t.country || "").trim()).filter(Boolean))].sort();
        const dn = new Map();
        ROWS.forEach((x) => (x.f?.probs || []).forEach((p) => dn.set(p.country, (dn.get(p.country) || 0) + 1)));
        const keepE = $("#fExit").value;
        $("#fExit").innerHTML = `<option value="">Будь-який кордон</option>` + exits.map((c) => `<option value="${esc(c)}">${esc(nice(c))}</option>`).join("");
        $("#fExit").value = keepE;
        msOptions("fDest", [...dn.entries()].sort((a, b) => a[0].localeCompare(b[0], "uk")).map(([v, c]) => ({ v, label: nice(v), n: c })));
        fillCps();
        fillRegs();
        // кузови — з «Черги», з кількістю машин
        const BODY = [["тент", "Тент"], ["реф", "Реф"], ["ізотерм", "Ізотерм"], ["фургон", "Фургон / цільномет"], ["платформ", "Платформа"], ["контейнер", "Контейнеровоз"],
            ["цистерн", "Цистерна"], ["автовоз", "Автовоз"], ["самоскид", "Самоскид"], ["зерновоз", "Зерновоз"], ["лісовоз", "Лісовоз"], ["бортов", "Бортовий"], ["трал", "Трал"]];
        msOptions("fBody", BODY.map(([v, label]) => ({ v, label, n: ROWS.filter((x) => bodyOf(x).text.includes(v)).length })).filter((o) => o.n));
    }


    /* ---------- Регіони / воєводства / квадрати країни розвантаження ----------
     * Міста з митних даних («Wysoczka — Куявсько-Поморське», «09 440 Starozreby») + спільний довідник geo_places
     * (воєводство й квадрат = перші 2 цифри індексу; його заповнює картка перевізника). */
    let GEO = new Map();
  let PLACE_CACHE = new WeakMap();
    async function loadGeo() {
    PLACE_CACHE = new WeakMap(); PLACE_MEMO.clear();
        try {
            const cacheKey = "radar_geo_v1";
        const ttl = 24 * 60 * 60 * 1000;
        const cached = window.furaCache
            ? await window.furaCache.get(cacheKey)
            : null;

        if (cached && Array.isArray(cached.rows)
            && Date.now() >= cached.savedAt
            && Date.now() - cached.savedAt < ttl) {
            GEO = new Map(cached.rows.map(r => [r.key, r]));
            console.info("[Radar] GEO: cache");
            return;
        }

        const rows = await pageAll(() => sbClient.from("geo_places").select("key, state, kv, found").eq("found", true), 30000);

        if (window.furaCache && rows.length) {
            await window.furaCache.set(cacheKey, {
                rows,
                savedAt: Date.now()
            });
        }

        console.info("[Radar] GEO: network");
            GEO = new Map(rows.map((r) => [r.key, r]));
        } catch (e) { GEO = new Map(); }
    }
    const ccOf = (country) => (ISO[String(country || "").toUpperCase()] || "").toLowerCase();
    const PLACE_MEMO = new Map(); // те саме місто тієї ж країни — розбираємо один раз
    function placeOf(country, raw) {
        const mk = country + "\u0001" + raw;
        let hit = PLACE_MEMO.get(mk);
        if (!hit) { hit = placeOf0(country, raw); PLACE_MEMO.set(mk, hit); }
        return hit;
    }
    function placeOf0(country, raw) {
        const cc = ccOf(country);
        let [name, region] = String(raw || "").split(/\s+—\s+/);
        name = String(name || "").trim(); region = String(region || "").trim();
        let kv = "";
        const m = name.match(/^(\d{2})[\s-]?\d{3}\s+(.*)$/); // «09 440 Starozreby» / «76-200 Słupsk»
        if (m) { kv = m[1]; name = m[2].trim(); }
        const g = GEO.get(`${cc}|${name.toLowerCase()}`);
        if (g) { region = region || g.state || ""; kv = kv || g.kv || ""; }
        return { name, region: region.replace(/\s+(воєводство|województwo)$/i, ""), kv };
    }
    // значення фільтра: «ПОЛЬЩА|r|Поморське» або «ПОЛЬЩА|k|76»
    const regLabel = (v, single = ($("#fDest") && msGet("fDest").length === 1)) => { const [c, t, x] = String(v).split("|"); return `${t === "k" ? "кв. " + x : x}${single ? "" : " · " + nice(c)}`; };
    function placesOfOption(o) {
    if (PLACE_CACHE.has(o)) return PLACE_CACHE.get(o);
    const places = (o.cities || []).map((c) => placeOf(o.country, c));
    PLACE_CACHE.set(o, places);
    return places;
  }
    function fillRegs() {
        const dests = new Set(msGet("fDest"));
        const n = new Map();
        ROWS.forEach((x) => (x.f?.probs || []).forEach((o) => {
            if (dests.size && !dests.has(o.country)) return;
            const seen = new Set();
            placesOfOption(o).forEach((pl) => {
                if (pl.region) seen.add(`${o.country}|r|${pl.region}`);
                if (pl.kv) seen.add(`${o.country}|k|${pl.kv}`);
            });
            seen.forEach((k) => n.set(k, (n.get(k) || 0) + 1));
        }));
        const list = [...n.entries()].sort((a, b) => b[1] - a[1]).slice(0, 400).map(([v, c]) => ({ v, label: regLabel(v, dests.size === 1), n: c }));
        msOptions("fReg", list);
    }
    const placeHit = (o, regs) => placesOfOption(o).some((pl) =>
        regs.has(`${o.country}|r|${pl.region}`) || regs.has(`${o.country}|k|${pl.kv}`));

    /* ---------- Фільтр ---------- */
    function readF() {
        const o = {};
        FIELDS.forEach((id) => { const el = $("#" + id); o[id] = MS_PH[id] ? msGet(id) : el.type === "checkbox" ? el.checked : el.value; });
        return o;
    }
    function writeF(o) {
        FIELDS.forEach((id) => {
            const el = $("#" + id);
            if (!(id in o)) return;
            // старі збережені фільтри: країна була одним рядком, пункт — довільним текстом
            if (MS_PH[id]) { msSet(id, Array.isArray(o[id]) ? o[id] : (id === "fDest" || id === "fBody") && o[id] ? [o[id]] : []); return; }
            if (el.type === "checkbox") el.checked = !!o[id]; else el.value = o[id];
        });
    }
    const DEFAULTS = { fExit: "", fCp: [], fDest: [], fReg: [], fCity: "", fBackFrom: "", fBackTo: "", fArrFrom: "", fArrTo: "", fBody: [], fLoad: "loaded", fProb: "0", fState: "", fUa: true, fFura: false, fPhone: false, fOwn: false, fFav: false, fFresh: true, fCheck: false, fQ: "", fSort: "back" };

    // Коротко, що зараз шукаємо (видно, коли фільтри згорнуті)
    function paintSum() {
        const el = $("#fcSum"); if (!el) return;
        const F = readF(); const p = [];
        const cps = (F.fCp || []).map((c) => c.split(/\s+[–-]\s+/)[0]);
        if (F.fExit || cps.length) p.push("з " + (cps.length ? shortList(cps, (x) => x, 2) : nice(F.fExit)));
        if ((F.fDest || []).length) p.push("→ " + shortList(F.fDest, nice, 2) + ((F.fReg || []).length ? ` (${F.fReg.length} рег.)` : ""));
        const dd = (v) => (v ? v.slice(8, 10) + "." + v.slice(5, 7) : "…");
        if (F.fBackFrom || F.fBackTo) p.push(`📤 вільна в UA ${dd(F.fBackFrom)}–${dd(F.fBackTo)}`);
        if (F.fArrFrom || F.fArrTo) p.push(`📥 вільна там ${dd(F.fArrFrom)}–${dd(F.fArrTo)}`);
        if ((F.fBody || []).length) p.push(shortList(F.fBody, nice, 2));
        if (F.fCity) p.push("📍 " + F.fCity);
        if (F.fQ) p.push("🔎 " + F.fQ);
        if (F.fFav) p.push("❤️ обрані");
        el.textContent = "· " + (p.join(" · ") || "усі машини") + ($("#fcFound")?.textContent ? " — " + $("#fcFound").textContent : "");
    }
    function setFold(on) {
        $(".fc-search-wrap")?.classList.toggle("fc-folded", on);
        const b = $("#fcFold"); if (b) { b.querySelector("span").textContent = on ? "Фільтри" : "Згорнути"; b.title = on ? "Розгорнути фільтри" : "Згорнути фільтри — більше місця для результатів"; }
        try { localStorage.setItem(radarStorageKey("fold"), on ? "1" : ""); } catch (e) { /* */ }
        paintSum();
    }

    function apply() {
        $("#fcGo")?.classList.remove("pending");
        setTimeout(paintSum, 0);
        const F = readF();
        try { localStorage.setItem(radarStorageKey(LAST_KEY), JSON.stringify(F)); } catch (e) { /* без пам'яті */ }
        const q = F.fQ.trim().toLowerCase().replace(/\s+/g, "");
        const cps = new Set(F.fCp || []);
        const dests = new Set(F.fDest || []);
        const regs = new Set(F.fReg || []);
        const bodies = new Set((F.fBody || []).map((b) => String(b).toLowerCase()));
        const city = F.fCity.trim().toLowerCase();
        const minP = Number(F.fProb) || 0;
        const d = (v) => (v ? new Date(v + "T00:00:00") : null);
        const bF = d(F.fBackFrom), bT = d(F.fBackTo), aF = d(F.fArrFrom), aT = d(F.fArrTo);
        const today = dayStart(new Date());
        const out = [];
        for (const x of ROWS) {
            const t = x.t;
            if (F.fUa && t.ua === false) continue;
            if (F.fLoad === "loaded" && x.empty) continue;
            if (F.fLoad === "empty" && !x.empty) continue;
            if (F.fState === "queue" && x.passed) continue;
            if (F.fState === "passed" && !x.passed) continue;
            if (F.fExit && String(t.country || "").trim() !== F.fExit) continue;
            if (cps.size && !cps.has(cpShort(t.checkpoint))) continue;
            // причіп ще не перевірений ботом — показуємо за будь-якого фільтра кузова (з позначкою «?»)
            if (bodies.size && !bodyOf(x).unknown && ![...bodies].some((b) => bodyOf(x).text.includes(b))) continue;
            const hasPhone = phonesOf(x.c).length > 0;
            if (F.fCheck && x.c && hasPhone) continue; // «треба пробити»: немає в FURA або немає телефону
            if (F.fFura && !x.c) continue;
            if (F.fPhone && !hasPhone) continue;
            if (F.fOwn && !x.f?.own) continue;
            if (q) {
                const hay = [t.carrier, t.edrpou, t.tractor, t.trailer, x.c?.name].join(" ").toLowerCase().replace(/\s+/g, "");
                if (!hay.includes(q)) continue;
            }
            // Яка країна (варіант прогнозу) підходить під фільтр «Куди»
            const opts = x.f?.probs || [];
            // кілька країн: беремо найімовірнішу з обраних (opts уже відсортовані за імовірністю)
            let fit = dests.size ? opts.filter((o) => dests.has(o.country)) : opts;
            if (regs.size) fit = fit.filter((o) => placeHit(o, regs));
            let pick = fit[0] || null;
            if ((dests.size || regs.size || city || minP) && !pick) continue;
            if (pick && pick.p < minP) continue;
            const cityHit = (o) => (o.cities || []).some((c) => c.toLowerCase().includes(city)) || (/^\d{2}/.test(city) && placesOfOption(o).some((pl) => pl.kv && city.startsWith(pl.kv)));
            if (city && !(pick && cityHit(pick))) {
                // місто — серед будь-якого з обраних варіантів
                const alt = fit.find(cityHit);
                if (!alt) continue;
                pick = alt;
            }
            const dates = pick ? datesFor(x, pick.country) : { arrive: null, back: null };
            const end = (v) => new Date(v.getTime() + DAY - 1);
            // Експорт з…по: машина вільна в Україні в цей період (звільнилась не раніше ніж за 10 днів до «з» — інакше, мабуть, уже взяла вантаж)
            if (bF || bT) {
                if (!dates.free) continue;
                if (bT && dates.free > end(bT)) continue;
                if (bF && dates.free < new Date(bF.getTime() - 10 * DAY)) continue;
            }
            // Імпорт з…по: машина там уже вільна і ще не поїхала назад
            if (aF || aT) {
                if (!dates.freeThere) continue;
                if (aT && dates.freeThere > end(aT)) continue;
                if (aF && (dates.depart || dates.freeThere) < aF) continue;
            }
            if (F.fFav && !(x.k && FAV.has(x.k))) continue;
            if (F.fFresh && !F.fFav && !(bF || bT) && dates.free && dates.free < today) continue;
            out.push({ ...x, pick, dates });
        }
        const sorters = {
            back: (a, b) => (a.dates.free?.getTime() ?? 9e15) - (b.dates.free?.getTime() ?? 9e15) || (b.pick?.p || 0) - (a.pick?.p || 0),
            prob: (a, b) => (b.pick?.p || 0) - (a.pick?.p || 0) || (a.dates.free?.getTime() ?? 9e15) - (b.dates.free?.getTime() ?? 9e15),
            entry: (a, b) => (a.crossed?.getTime() ?? 9e15) - (b.crossed?.getTime() ?? 9e15),
        };
        // під конкретну дату — спершу ті, хто звільняється найближче до неї
        const eOn = bF || bT, iOn = aF || aT;
        if (F.fSort === "back" && (eOn || iOn)) {
            const tgt = (eOn || iOn).getTime(), key = (x) => (eOn ? x.dates.free : x.dates.freeThere)?.getTime() ?? 9e15;
            out.sort((a, b) => Math.abs(key(a) - tgt) - Math.abs(key(b) - tgt) || (b.pick?.p || 0) - (a.pick?.p || 0));
        } else out.sort(sorters[F.fSort] || sorters.back);
        if (COLF.some(Boolean)) { const kept = out.filter(colOk); out.length = 0; out.push(...kept); }
        if (COLSORT) out.sort((a, b) => { const x = colKey(a, COLSORT.col), y = colKey(b, COLSORT.col); return (x > y ? 1 : x < y ? -1 : 0) * COLSORT.dir; });
        paintColHeads();
        SHOWN = out;
        LIMIT = PAGE;
        render();
    }

    /* ---------- Таблиця ---------- */
    // Телефон → +380…; кнопки Telegram / WhatsApp / Viber
    // номер + значок Viber → phone-links.js сам додає 📞 · Viber · WhatsApp · Telegram (як скрізь у CRM)
    function phIco(ph) { const d = telOf(ph).replace(/\D/g, ""); return d.length >= 10 ? `${esc(ph)} <a href="viber://chat?number=%2B${d}"></a>` : `<a href="tel:${esc(telOf(ph))}">${esc(ph)}</a>`; }
    function telOf(ph) {
        let d = String(ph || "").replace(/\D/g, "");
        if (d.length === 10 && d.startsWith("0")) d = "38" + d;
        if (d.length === 9) d = "380" + d;
        return "+" + d;
    }
    function msgr(ph) {
        const t = telOf(ph), d = t.slice(1);
        return `<span class="fc-msg"><a href="https://t.me/${esc(t)}" target="_blank" rel="noopener" title="Telegram" class="tg"><i class="bx bxl-telegram"></i></a><a href="https://wa.me/${esc(d)}" target="_blank" rel="noopener" title="WhatsApp" class="wa"><i class="bx bxl-whatsapp"></i></a><a href="viber://chat?number=%2B${esc(d)}" title="Viber" class="vb"><i class="bx bx-phone-call"></i></a></span>`;
    }
    // Аватар перевізника: лого з картки, а якщо його немає (чи не завантажилось) — ініціали
    function ava(name, logo) {
        logo = safeProfileUrl(logo);
        const ini = String(name || "").replace(/["«»]/g, "").replace(/^(ТОВ|ПП|ФОП|ФЛП|ПрАТ|ТзОВ|ПАТ|АТ)\s+/i, "").split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join("").toUpperCase() || "?";
        return `<span class="fc-ava">${logo ? `<img src="${esc(logo)}" alt="" loading="lazy" onerror="this.remove()" />` : ""}<b>${esc(ini)}</b></span>`;
    }
    function rowHtml(x) {
        const t = x.t, c = x.c, f = x.f, pick = x.pick;
        const ex = exitIso(t.country);
        const route = ["UA", ex, pick ? iso(pick.country) : "?"].filter((v, i, a) => v && a.indexOf(v) === i).join(" – ");
        const p = pick ? Math.round(pick.p * 100) : 0;
        const tone = !pick ? "none" : p >= 60 ? "hi" : p >= 35 ? "mid" : "lo";
        // Етап 16 (ТЗ 9.3): не показуємо «100%» як гарантію — пояснюємо, на чому тримається прогноз
        const trips = f?.trips || 0, few = f?.src === "customs" && trips < 5;
        const pLabel = !pick ? "" : f?.src === "card" ? "картка" : p >= 100 ? "єдиний" : `${p}%`;
        const pTitle = !pick ? "" : f?.src === "card"
            ? "Митних даних немає — напрямок узято з картки перевізника. Імовірність невідома."
            : `${p >= 100 ? "У митних даних перевізника лише ця країна" : `Частка митних рейсів перевізника в цю країну: ${p}%`} (${trips} ${trips === 1 ? "рейс" : trips < 5 ? "рейси" : "рейсів"}; свої рейси цього тягача рахуються ×4, той самий кордон ×2). Це оцінка, не гарантія.${few ? " Мало даних." : ""}`;
        const why = !f ? "немає даних" : f.src === "card" ? "за напрямками в картці" : f.own ? "цей тягач уже так їздив" : "за митними даними";
        const others = (f?.probs || []).filter((o) => !pick || o.country !== pick.country).slice(0, 3);
        const phones = phonesOf(c);
        const name = c?.name || t.carrier || "—";
        const link = window.furaCarrierPopup?.link
            ? window.furaCarrierPopup.link(name, { id: c?.id, code: t.edrpou, name })
            : esc(name);
        return `<div class="fc-r tone-${tone}${x.passed ? " passed" : ""}${OPEN === x ? " sel" : ""}" data-i="${SHOWN.indexOf(x)}">
            <div class="fc-c c-route"><b>${esc(route)}</b>${pLabel ? `<span class="fc-p${few || f?.src === "card" ? " fc-p-weak" : ""}" title="${esc(pTitle)}">${pLabel}${few ? " · мало даних" : ""}</span>` : ""}<small>${x.passed ? "проїхав кордон" : "у черзі"}</small></div>
            <div class="fc-c">${x.passed ? `<b>${fmtDT(x.crossed)}</b><small>проїхав</small>` : `<b>${fmtDT(x.crossed)}</b><small>в'їзд на кордон</small>${x.reg ? `<small>у черзі з ${fmt(x.reg)}${x.crossed ? ` · ${Math.max(0, Math.round((x.crossed - x.reg) / DAY))} дн` : ""}</small>` : ""}`}</div>
            <div class="fc-c"><i class="bx bxs-truck"></i> ${(() => { const own = String(t.trailer_body || "").trim(); if (!BODY_UNKNOWN.test(own)) return `<b>${esc(nice(own))}</b>`; const bo = bodyOf(x); return `<b class="fc-body-unk" title="Причіп ще не перевірений ботом${bo.guess ? " — за карткою перевізника: " + esc(nice(x.c?.trailer_type || t.trailer_model || "")) : ""}">${bo.guess ? esc(nice(x.c?.trailer_type || t.trailer_model || "")) + " ?" : "не перевірено ?"}</b>`; })()}<small>${x.empty ? "порожній" : "з вантажем"}</small></div>
            <div class="fc-c"><span class="fc-pin"><i class="bx bx-map"></i> ${esc(cpShort(t.checkpoint))}</span><small>${esc(nice(t.country || ""))}</small></div>
            <div class="fc-c">${pick ? `<span class="fc-pin"><i class="bx bx-map"></i> <b>${esc(nice(pick.country))}</b>${pick.cities.length ? ` (${esc(pick.cities.slice(0, 3).join(", "))}${pick.cities.length > 3 ? "…" : ""})` : ""}</span>
                <div class="fc-bar" title="${esc(pTitle)}"><i style="width:${f?.src === "card" ? 0 : p}%"></i></div><small>${esc(why)}${f?.src === "customs" && trips ? ` · ${trips} ${trips === 1 ? "рейс" : trips < 5 ? "рейси" : "рейсів"}` : ""}</small>
                ${others.length ? `<small>або ${others.map((o) => `${esc(nice(o.country))} ${Math.round(o.p * 100)}%`).join(", ")}</small>` : ""}` : `<small>Куди — невідомо: немає митних даних і напрямків у картці</small>`}</div>
            <div class="fc-c"><span class="fc-tag">${esc(t.tractor || "")}${t.trailer ? " / " + esc(t.trailer) : ""}</span>${t.trailer_model ? `<small>${esc(t.trailer_model)}</small>` : ""}</div>
            <div class="fc-c">${pick ? `<span class="fc-chip">там ~${fmt(x.dates.arrive)}</span><span class="fc-chip good">вільний там ~${fmt(x.dates.freeThere)}</span><span class="fc-chip">в Україні ~${fmt(x.dates.back)}</span><span class="fc-chip good">вільний в UA ~${fmt(x.dates.free)}</span>${x.dates.free && x.dates.free < dayStart(new Date()) ? `<span class="fc-chip now" title="За прогнозом машина вже повернулась в Україну">✓ ймовірно в UA</span>` : ""}${x.hist.length ? `<small>раніше виїжджав: ${x.hist.slice(0, 3).map((h) => fmt(h.at)).join(", ")}${x.cycle ? ` · рейс ~${x.cycle} дн` : ""}</small>` : ""}${x.dates.plan ? `<small>≈ ${x.dates.plan.km.toLocaleString("uk-UA")} км в один бік</small>` : ""}` : "—"}</div>
            <div class="fc-c c-contact"><div class="fc-cname">${heart(x)}${ava(name, c?.logo_url)}${link}</div>
                ${!c ? (x.k ? `<span class="fc-probe">🔍 пробити — немає в FURA</span>` : `<span class="fc-probe">🔍 пробити — перевізник невідомий (немає ЄДРПОУ)</span>`) : !phones.length ? `<span class="fc-probe">🔍 пробити — немає телефону</span>` : ""}
                ${phones.map(([n, ph]) => `<small class="fc-phl">${n ? `<span>${esc(n)}:</span>` : ""}${phIco(ph)}</small>`).join("")}
                ${(() => { const rel = relOf(c); return rel.length ? `<small class="fc-rel">🔗 пов'язані: ${rel.slice(0, 3).map(relLink).join(", ")}${rel.length > 3 ? ` +${rel.length - 3}` : ""}${!phones.length && rel.some((m) => phonesOf(m).length) ? " · <b>там є телефон</b>" : ""}</small>` : ""; })()}
                ${c?.region_ukr ? `<small>🏠 ${esc(c.region_ukr)}</small>` : ""}</div>
        </div>`;
    }
    // пов'язані компанії цього перевізника (без нього самого)
    const relOf = (c) => (c?.group_id ? (GROUP.get(c.group_id) || []).filter((m) => m.id !== c.id) : []);
    const relLink = (m) => window.furaCarrierPopup?.link ? window.furaCarrierPopup.link(m.name || m.edrpou, { id: m.id, code: m.edrpou, name: m.name }) : esc(m.name || m.edrpou);
    // усі телефони перевізника: 1-й, 2-й і додаткові (extra_contacts)
    function phonesOf(c) {
        if (!c) return [];
        const ex = Array.isArray(c.extra_contacts) ? c.extra_contacts.map((k) => [k?.name, k?.phone]) : [];
        const seen = new Set();
        return [[c.contact_person_1, c.phone_1], [c.contact_person_2, c.phone_2], ...ex].filter(([, ph]) => {
            const d = String(ph || "").replace(/\D/g, "").slice(-9);
            if (d.length < 9 || seen.has(d)) return false;
            seen.add(d); return true;
        });
    }
    // закрили картку перевізника (могли додати телефони) — оновлюємо його в списку без перезавантаження
    document.addEventListener("fura-carrier-popup-closed", async (e) => {
        const id = e.detail?.id;
        if (!id) return;
        const { data: c } = await sbClient.from("carriers").select("id, name, edrpou, phone_1, phone_2, contact_person_1, contact_person_2, region_ukr, city, destinations, logo_url, trailer_type, volume, tonnage, fleet_params, profile_url, extra_contacts, group_id").eq("id", id).maybeSingle();
        if (!c) return;
        let hit = false;
        [...ROWS, ...SHOWN].forEach((x) => { if (x.c?.id === c.id || (x.k && x.k === keyCode(c.edrpou))) { x.c = c; hit = true; } });
        if (hit) keepPlace(() => { render(); if (OPEN) openDrawer(OPEN); });
    });
    // Перемалювати список, не стрибаючи: рядок, на який ви дивились, лишається на тому самому місці екрана
    function keepPlace(fn) {
        const vis = (r) => { const b = r.getBoundingClientRect(); return b.bottom > 140 && b.top < innerHeight - 40; };
        const sel = document.querySelector(".fc-r.sel");
        const a = sel && vis(sel) ? sel : [...document.querySelectorAll(".fc-r")].find((r) => r.getBoundingClientRect().top >= 120 && vis(r));
        const i = a?.dataset.i, before = a?.getBoundingClientRect().top;
        fn();
        if (i == null) return;
        const fix = () => { const el = document.querySelector(`.fc-r[data-i="${i}"]`); if (!el) return; const d = el.getBoundingClientRect().top - before; if (Math.abs(d) > 1) scroller(el).scrollTop += d; };
        fix(); requestAnimationFrame(fix); setTimeout(fix, 150); setTimeout(fix, 450);
    }
    function render() {
        $("#fcFound").textContent = `Знайдено ${SHOWN.length}`;
        $("#fcTFound").textContent = `Знайдено ${SHOWN.length}`;
        if (!SHOWN.length) { $("#fcRows").innerHTML = `<div class="fc-empty">Нічого не знайдено — послабте фільтр.</div>`; return; }
        $("#fcRows").innerHTML = SHOWN.slice(0, LIMIT).map(rowHtml).join("") +
            (SHOWN.length > LIMIT ? `<button type="button" class="fc-btn ghost fc-moreb" id="fcMore">Показати ще ${Math.min(PAGE, SHOWN.length - LIMIT)} з ${SHOWN.length - LIMIT}</button>` : "");
        $("#fcMore")?.addEventListener("click", () => { LIMIT += PAGE; render(); });
    }


    /* ---------- Панель праворуч (як у Lardi): усе про машину й перевізника ---------- */
    const kv = (k, v) => (v ? `<div class="fd-kv"><span>${esc(k)}</span><b>${v}</b></div>` : "");
    const chips = (v) => String(v || "").split(/[;,]/).map((x) => x.trim()).filter(Boolean).map((x) => `<span class="fd-chip">${esc(x)}</span>`).join(" ");
    function openDrawer(x) {
        // запам'ятати, де на екрані був рядок, — після звуження списку повернути його на те саме місце
        const rowEl = () => document.querySelector(`.fc-r[data-i="${SHOWN.indexOf(x)}"]`);
        const before = rowEl()?.getBoundingClientRect().top ?? null;
        const wasOpen = document.body.classList.contains("fc-drawer-open");
        OPEN = x;
        document.querySelectorAll(".fc-r.sel").forEach((r) => r.classList.remove("sel"));
        document.querySelector(`.fc-r[data-i="${SHOWN.indexOf(x)}"]`)?.classList.add("sel");
        const t = x.t, c = x.c, f = x.f;
        const name = c?.name || t.carrier || "—";
        const same = ROWS.filter((y) => y.k && y.k === x.k && y.t.tractor !== t.tractor);
        const phones = phonesOf(c);
        const fleet = String(c?.fleet_params || "").split("\n").map((l) => l.trim()).filter(Boolean);
        $("#fcDrawer").innerHTML = `
            <div class="fd-head"><button type="button" class="fd-x" data-close title="Закрити (Esc)">✕</button>
                <b>${esc(t.tractor || "")}</b><span>${x.passed ? "проїхав кордон" : "у черзі"}</span>
                ${c ? `<button type="button" class="fc-btn" data-card="${esc(c.id)}"><i class="bx bx-id-card"></i> Картка перевізника</button>` : ""}</div>
            <div class="fd-cols">
                <div class="fd-col">
                    <section><h4>Загальне</h4>
                        ${kv("Кордон", esc(cpShort(t.checkpoint)) + ` <small>(${esc(nice(t.country || ""))})</small>`)}
                        ${x.reg ? kv("У черзі з", fmtDT(x.reg)) : ""}
                        ${kv(x.passed ? "Проїхав" : "В'їзд на кордон", fmtDT(x.crossed))}
                        ${kv("Стан", x.empty ? "порожній — їде під завантаження" : "з вантажем")}
                    </section>
                    <section><h4>Маршрут (прогноз)</h4>
                        <div class="fd-route"><div class="fd-pt"><i class="bx bxs-map" style="color:#2a8bd8"></i><b>Україна</b><small>виїзд через ${esc(cpShort(t.checkpoint))}</small></div>
                        ${(f?.probs || []).slice(0, 5).map((o) => { const d = datesFor(x, o.country); return `<div class="fd-pt"><i class="bx bxs-map" style="color:#d9443b"></i><b>${esc(nice(o.country))} <span class="fd-pp">${f.src === "card" ? "за карткою" : Math.round(o.p * 100) >= 100 ? `єдиний (${f.trips || 0} рейс.)` : Math.round(o.p * 100) + "%"}</span></b>
                            ${o.cities.length ? `<small>${esc(o.cities.slice(0, 6).join(", "))}${o.cities.length > 6 ? ` і ще ${o.cities.length - 6}` : ""}</small>` : ""}<small><b class="fd-lbl">експорт:</b> там ~${fmt(d.arrive)} · вільний там ~${fmt(d.freeThere)}</small><small><b class="fd-lbl">імпорт:</b> в Україні ~${fmt(d.back)} · вільний ~${fmt(d.free)}</small></div>`; }).join("") || `<small>Немає митних даних і напрямків у картці</small>`}</div>
                        <small class="fd-src">${!f ? "" : f.src === "card" ? "Джерело: напрямки з картки перевізника (митних даних немає)" : f.own ? "Джерело: митні дані — цей тягач уже їздив цими напрямками" : "Джерело: митні дані перевізника"}</small>
                    </section>
                    ${(() => { const d = x.pick ? datesFor(x, x.pick.country) : null; const P = d?.plan; if (!P) return "";
                        const D = P.days, dd = (n) => `${n} ${n === 1 ? "день" : n < 5 ? "дні" : "днів"}`;
                        const step = (label, info, date, good) => `<div class="fd-step"><span class="fd-sd${good ? " good" : ""}">${fmt(date)}</span><div><b>${label}</b>${info ? `<small>${info}</small>` : ""}</div></div>`;
                        return `<section><h4>Термін рейсу — ${esc(nice(x.pick.country))}</h4>
                        ${D.queue != null ? `<div class="fd-q">Черга на виїзд (єЧерга): <b>${dd(D.queue)}</b> — у черзі з ${fmt(x.reg)}</div>` : ""}
                        <div class="fd-stage">Туди — з експортом з України</div>
                        ${step(x.passed ? "Проїхав кордон" : "Проходить кордон", esc(cpShort(t.checkpoint)) + (P.startedAbroad ? " — черга вже за кордоном, звідти й рахуємо" : ""), x.crossed)}
                        ${step("Там (на розвантаженні)", `${dd(D.drive)} = за кермом ${dd(D.wheel)} (≈ ${P.km.toLocaleString("uk-UA")} км ÷ ${D.kmDay} км/добу = ${(P.km / D.kmDay).toFixed(1).replace(".", ",")} → ${D.wheel})${D.borders ? ` + кордони ${dd(D.bDays)} (${D.borders} × 1 день: ${esc(P.borders.join(" · "))})` : ""}${D.rest ? ` + відстій водія ${dd(D.rest)} (за кермом понад 6 діб)` : ""}`, d.arrive)}
                        ${step("Вільний там", `розмитнення й розвантаження — 2 робочі дні${D.wkThere ? " (субота й неділя — митниця не працює)" : ""} — може брати імпорт`, P.freeThere, true)}
                        <div class="fd-stage">Назад — з імпортом в Україну</div>
                        ${step("Виїжджає звідти", "завантаження й замитнення — 2 робочі дні", P.depart)}
                        ${step("На кордоні з Україною", `${dd(D.driveBack)} = за кермом ${dd(D.wheelBack)} (≈ ${(P.kmBack || P.km).toLocaleString("uk-UA")} км)${D.bDaysBack ? ` + кордони ${dd(D.bDaysBack)}` : ""}${D.restBack ? ` + відстій ${dd(D.restBack)}` : ""}`, P.atBorder)}
                        ${step("В Україні", "перетин кордону 1 день", P.back)}
                        ${step("Вільний в Україні", `1 день до митниці + розмитнення й розвантаження 2 робочі дні${D.wkUa ? " (з урахуванням вихідних)" : ""} — може брати експорт`, P.free, true)}
                        <small>Днями, з запасом: ~${D.kmDay} км на добу, кожен кордон поза ЄС — 1 день, митниця у вихідні не працює (розмитнення, розвантаження, завантаження — лише в робочі дні), якщо за кермом понад 6 діб — +2 дні відстою водія. Митниця в суботу й неділю не працює — розмитнення, розвантаження й завантаження лише в робочі дні. Відстань — по прямій між точками маршруту ×1,35.</section>`; })()}
                    <section><h4>Транспорт</h4>
                        ${kv("Тягач / причіп", `<span class="fc-tag">${esc(t.tractor || "")}${t.trailer ? " / " + esc(t.trailer) : ""}</span>`)}
                        ${kv("Кузов", esc(nice(t.trailer_body || "")))}
                        ${kv("Модель", esc(t.trailer_model || ""))}
                    </section>
                </div>
                <div class="fd-col">
                    <section><h4>Компанія</h4>
                        <div class="fd-comp">${heart(x)}${ava(name, c?.logo_url).replace('class="fc-ava"', 'class="fc-ava big"')}<div>${window.furaCarrierPopup?.link ? window.furaCarrierPopup.link(name, { id: c?.id, code: t.edrpou, name }) : esc(name)}
                            <small>${[t.edrpou && "ЄДРПОУ " + esc(t.edrpou), c && esc([c.city, c.region_ukr].filter(Boolean).join(", "))].filter(Boolean).join(" · ")}</small></div></div>
                        ${c ? "" : `<small class="fc-nofura">Цього перевізника ще немає в FURA</small>`}
                        ${safeProfileUrl(c?.profile_url) ? `<a class="fd-link" href="${esc(safeProfileUrl(c.profile_url))}" target="_blank" rel="noopener">Профіль Lardi ↗</a>` : ""}
                    </section>
                    <section><h4>Контактна особа</h4>
                        ${phones.length ? phones.map(([n, ph]) => `<div class="fd-ph"><i class="bx bx-user"></i><div><b>${esc(n || "—")}</b><span class="fc-phl">${phIco(ph)}</span></div></div>`).join("") : `<small>Телефонів немає</small>`}
                    </section>
                    ${(() => { const rel = relOf(c); return rel.length ? `<section><h4>🔗 Пов'язані компанії (${rel.length})</h4>
                        <small>Той самий власник — можна дзвонити за будь-яким номером</small>
                        ${rel.map((m) => { const ph = phonesOf(m); return `<div class="fd-rel"><div class="fd-rel-n">${relLink(m)}${m.edrpou ? ` <small>ЄДРПОУ ${esc(m.edrpou)}</small>` : ""}</div>${ph.map(([n, p]) => `<div class="fd-ph"><i class="bx bx-user"></i><div><b>${esc(n || "—")}</b><span class="fc-phl">${phIco(p)}</span></div></div>`).join("") || `<small>телефонів немає</small>`}</div>`; }).join("")}
                    </section>` : ""; })()}
                    <section><h4>Техніка перевізника</h4>
                        ${kv("Тип причепу", chips(c?.trailer_type))}
                        ${kv("Об'єм", chips(c?.volume))}
                        ${kv("Тоннаж", chips(c?.tonnage))}
                        ${fleet.length ? `<div class="fd-fleet">${fleet.slice(0, 8).map((l) => `<div>${esc(l)}</div>`).join("")}${fleet.length > 8 ? `<small>… ще ${fleet.length - 8}</small>` : ""}</div>` : ""}
                        ${!c ? `<small>Немає даних — перевізника немає в FURA</small>` : ""}
                    </section>
                    <section><h4>Попередні виїзди цього тягача (60 днів)</h4>
                        ${x.hist.length ? `${x.cycle ? `<div class="fd-kv"><span>Звичний рейс</span><b>~${x.cycle} дн між виїздами</b></div><div class="fd-kv"><span>За історією знову на кордоні</span><b>~${fmt(new Date(x.crossed.getTime() + x.cycle * DAY))}</b></div>` : ""}
                        ${x.hist.map((h, i) => { const nx = i ? x.hist[i - 1].at : x.crossed; return `<div class="fd-same"><span class="fc-tag">${fmt(h.at)}</span> ${esc(cpShort(h.cp || ""))}${nx ? ` · через ${Math.round((nx - h.at) / DAY)} дн виїхав знову` : ""}</div>`; }).join("")}`
                        : `<small>Раніше за 60 днів цей тягач кордон не перетинав (або історія ще збирається).</small>`}</section>
                    ${same.length ? `<section><h4>Ще машини цього перевізника в «Черзі» (${same.length})</h4>
                        ${same.slice(0, 10).map((y) => `<div class="fd-same"><span class="fc-tag">${esc(y.t.tractor || "")}</span> ${esc(cpShort(y.t.checkpoint))} · ${y.passed ? "проїхав" : "в'їзд"} ${fmtDT(y.crossed)}${y.f?.probs?.[0] ? ` → ${esc(nice(y.f.probs[0].country))}` : ""}</div>`).join("")}</section>` : ""}
                </div>
            </div>`;
        document.body.classList.add("fc-drawer-open");
        if (before != null && !wasOpen) requestAnimationFrame(() => {
            const el = rowEl(), sc = scroller(el);
            if (!el || !sc) return;
            sc.scrollTop += el.getBoundingClientRect().top - Math.max(before, 120);
        });
    }
    // Хто насправді прокручується: .fc-page, а в робочому просторі / на телефоні — може бути вся сторінка
    function scroller(el) {
        for (let n = el?.parentElement; n && n !== document.body; n = n.parentElement) {
            const oy = getComputedStyle(n).overflowY;
            if ((oy === "auto" || oy === "scroll") && n.scrollHeight > n.clientHeight + 1) return n;
        }
        return document.scrollingElement || document.documentElement;
    }
    function closeDrawer() {
        // тримаємо на місці той рядок, на який ви дивитесь: вибраний (якщо видно) або перший видимий зверху
        const vis = (r) => { const b = r.getBoundingClientRect(); return b.bottom > 140 && b.top < innerHeight - 40; };
        const sel = document.querySelector(".fc-r.sel");
        const el = sel && vis(sel) ? sel : [...document.querySelectorAll(".fc-r")].find((r) => r.getBoundingClientRect().top >= 120 && vis(r));
        const before = el?.getBoundingClientRect().top ?? null;
        OPEN = null; document.body.classList.remove("fc-drawer-open"); document.querySelectorAll(".fc-r.sel").forEach((r) => r.classList.remove("sel"));
        if (!el || before == null) return;
        const fix = () => { if (!el.isConnected) return; const d = el.getBoundingClientRect().top - before; if (Math.abs(d) > 1) scroller(el).scrollTop += d; };
        requestAnimationFrame(fix);
        setTimeout(fix, 120); // логотипи й значки телефонів можуть ще змінити висоту рядків
        setTimeout(fix, 400);
    }

    /* ---------- Фільтри в стовпчиках (як у Lardi) ---------- */
    const COLF = Array(8).fill("");
    function colTexts(x) {
        const t = x.t, c = x.c, pick = x.pick, d = x.dates || {};
        const route = ["UA", exitIso(t.country), pick ? iso(pick.country) : ""].join(" – ");
        return [
            `${route} ${x.passed ? "проїхав" : "у черзі"}`,
            `${fmtDT(x.crossed)} ${x.reg ? fmt(x.reg) : ""} ${x.passed ? "проїхав" : "в'їзд у черзі"}`,
            `${t.trailer_body || ""} ${x.empty ? "порожній" : "з вантажем"}`,
            `${t.checkpoint || ""} ${t.country || ""}`,
            (x.f?.probs || []).map((o) => `${o.country} ${nice(o.country)} ${o.cities.join(" ")}`).join(" "),
            `${t.tractor || ""} ${t.trailer || ""} ${t.trailer_model || ""}`,
            [d.arrive, d.freeThere, d.back, d.free].filter(Boolean).map(fmt).join(" "),
            [c?.name, t.carrier, t.edrpou, c?.phone_1, c?.phone_2, c?.contact_person_1, c?.contact_person_2, c?.region_ukr].filter(Boolean).join(" "),
        ].map((v) => String(v).toLowerCase());
    }
    const colOk = (x) => COLF.every((q, i) => !q || colTexts(x)[i].includes(q));
    let COLSORT = null; // { col, dir: 1 | -1 }
    const COL_NAMES = ["Країни (імовірність)", "Кордон (дата)", "Транспорт", "Звідки", "Куди", "Машина", "Прогноз (вільний в UA)", "Контакти"];
    function colKey(x, i) {
        const t = x.t, d = x.dates || {};
        switch (i) {
            case 0: return x.pick?.p || 0;
            case 1: return x.crossed?.getTime() || 0;
            case 2: return String(t.trailer_body || "").toLowerCase();
            case 3: return String(t.checkpoint || "").toLowerCase();
            case 4: return x.pick ? nice(x.pick.country) : "яяя";
            case 5: return String(t.tractor || "");
            case 6: return d.free?.getTime() || 9e15;
            default: return String(x.c?.name || t.carrier || "").toLowerCase();
        }
    }
    function paintColHeads() {
        document.querySelectorAll(".fc-thead:not(.fc-thead2) .fc-fbtn").forEach((b) => {
            const i = +b.dataset.colf;
            b.classList.toggle("on", !!COLF[i] || COLSORT?.col === i);
            b.innerHTML = COLSORT?.col === i ? `<i class="bx ${COLSORT.dir > 0 ? "bx-sort-up" : "bx-sort-down"}"></i>` : `<i class="bx bx-filter-alt"></i>`;
        });
    }

    /* ---------- Мої фільтри ---------- */
    const getSaved = () => { try { return JSON.parse(localStorage.getItem(radarStorageKey(SAVED_KEY)) || "[]") || []; } catch (e) { return []; } };
    const setSaved = (v) => { try { localStorage.setItem(radarStorageKey(SAVED_KEY), JSON.stringify(v)); } catch (e) { /* без пам'яті */ } };
    // Короткий опис фільтра: що в ньому вибрано (рядками-чипами)
    const dmy = (v) => (v ? v.slice(8, 10) + "." + v.slice(5, 7) : "");
    const shortList = (arr, fn = (x) => x, n = 2) => (arr.length <= n ? arr.map(fn).join(", ") : `${arr.slice(0, n).map(fn).join(", ")} +${arr.length - n}`);
    function summary(f) {
        const out = [];
        const cps = f.fCp || [], dests = Array.isArray(f.fDest) ? f.fDest : f.fDest ? [f.fDest] : [];
        if (f.fExit || cps.length) out.push(["bx-log-out", cps.length ? shortList(cps.map((c) => c.split(/\s+[–-]\s+/)[0])) : nice(f.fExit)]);
        if (dests.length) out.push(["bx-map", shortList(dests, nice, 3)]);
        if ((f.fReg || []).length) out.push(["bx-map-pin", shortList(f.fReg, regLabel)]);
        if (f.fCity) out.push(["bx-search", f.fCity]);
        if (f.fBackFrom || f.fBackTo) out.push(["bx-calendar-check", `експорт ${dmy(f.fBackFrom) || "…"}–${dmy(f.fBackTo) || "…"}`]);
        if (f.fArrFrom || f.fArrTo) out.push(["bx-calendar", `імпорт ${dmy(f.fArrFrom) || "…"}–${dmy(f.fArrTo) || "…"}`]);
        const bodies = Array.isArray(f.fBody) ? f.fBody : f.fBody ? [f.fBody] : [];
        if (bodies.length) out.push(["bxs-truck", bodies.map(nice).join(", ")]);
        if (f.fLoad === "empty") out.push(["bx-box", "порожні"]);
        return out;
    }
    function paintSaved() {
        const list = getSaved();
        $("#fcSaved").innerHTML = list.length
            ? list.map((s, i) => `<div class="fc-sv">
                <span class="fc-sv-n">${i + 1}</span>
                <button type="button" data-run="${i}" class="fc-sv-body" title="Запустити">
                    <b>${esc(s.name)}</b>
                    <span class="fc-sv-sum">${summary(s.f).map(([ic, t]) => `<span><i class="bx ${ic}"></i>${esc(t)}</span>`).join("")}</span>
                </button>
                <span class="fc-sv-act"><button type="button" data-ren="${i}" title="Перейменувати"><i class="bx bx-pencil"></i></button><button type="button" data-del="${i}" title="Видалити"><i class="bx bx-trash"></i></button></span>
            </div>`).join("")
            : `<div class="fc-side-empty">Налаштуйте пошук і натисніть «Зберегти фільтр».</div>`;
        $("#fcTabs").innerHTML = list.map((s, i) => `<button type="button" data-run="${i}"><span class="fc-tab-n">${i + 1}</span>${esc(s.name.length > 28 ? s.name.slice(0, 27) + "…" : s.name)}</button>`).join("");
    }
    function onSavedClick(e) {
        const run = e.target.closest("[data-run]"), del = e.target.closest("[data-del]"), ren = e.target.closest("[data-ren]");
        const list = getSaved();
        if (del) { const i = +del.dataset.del; if (list[i] && confirm(`Видалити фільтр «${list[i].name}»?`)) { list.splice(i, 1); setSaved(list); paintSaved(); } return; }
        if (ren) { const i = +ren.dataset.ren; const nm = list[i] && prompt("Нова назва фільтра:", list[i].name); if (nm && nm.trim()) { list[i].name = nm.trim(); setSaved(list); paintSaved(); } return; }
        if (run) { const s = list[+run.dataset.run]; if (s) { writeF({ ...DEFAULTS, ...s.f }); apply(); document.querySelectorAll("[data-run]").forEach((b) => b.classList.toggle("on", b.dataset.run === run.dataset.run)); } }
    }
    function save() {
        const F = readF();
        // коротка назва за замовчуванням: «Порубне +3 → Вірменія, Грузія»
        const cps = (F.fCp || []).map((c) => c.split(/\s+[–-]\s+/)[0]);
        const from = cps.length ? (cps.length > 1 ? `${cps[0]} +${cps.length - 1}` : cps[0]) : F.fExit ? nice(F.fExit) : "";
        const to = (F.fDest || []).length ? shortList(F.fDest, nice, 2) : "";
        const auto = [from, to && "→ " + to].filter(Boolean).join(" ") || "Мій фільтр";
        const name = prompt("Назва фільтра:", auto);
        if (!name) return;
        const list = getSaved().filter((s) => s.name !== name.trim());
        list.push({ name: name.trim(), f: F }); // нові — в кінець, щоб номери не з'їжджали
        setSaved(list.slice(-20));
        paintSaved();
    }

    /* ---------- Старт ---------- */
    async function init() {
        const { data: s } = await sbClient.auth.getSession();
        const user = s?.session?.user;
        if (!user) { location.href = "login.html"; return; }
        const { data: st } = await window.furaStaffMe(user.email || "");
        const roles = Array.isArray(st?.[0]?.roles) ? st[0].roles : [];
        if (!st?.[0]?.active || !roles.includes("dev")) { location.replace("home.html"); return; }
        radarUserId = user.id;
        document.body.style.visibility = "visible";

        L = window.furaQueueMatch?.lib;
        if (!L?.tripForecast) { $("#fcRows").innerHTML = `<div class="fc-empty">Не завантажилось ядро прогнозу (request-match.js). Оновіть сторінку.</div>`; return; }

        let last = null;
        try { last = JSON.parse(localStorage.getItem(radarStorageKey(LAST_KEY)) || "null"); } catch (e) { /* немає */ }
        writeF({ ...DEFAULTS, ...(last || {}) });
        paintSaved();
        $("#fcSaved").addEventListener("click", onSavedClick);
        $("#fcTabs").addEventListener("click", onSavedClick);
        $("#fcGo").addEventListener("click", apply);
        $("#fcFold").addEventListener("click", (e) => { e.stopPropagation(); setFold(!$(".fc-search-wrap").classList.contains("fc-folded")); });
        $(".fc-form-head").addEventListener("click", () => { if ($(".fc-search-wrap").classList.contains("fc-folded")) setFold(false); });
        // на телефоні фільтри спершу згорнуті (вони займали весь екран); далі — як ви лишили
        try { const fo = localStorage.getItem(radarStorageKey("fold")); if (fo === "1" || (fo === null && matchMedia("(max-width: 700px)").matches)) setFold(true); } catch (e) { /* */ }
        $("#fcSave").addEventListener("click", save);
        $("#fcReset").addEventListener("click", () => { writeF(DEFAULTS); apply(); });
        $("#fcForm").addEventListener("keydown", (e) => { if (e.key === "Enter" && e.target.tagName === "INPUT") { e.preventDefault(); apply(); } });
        // Пошук одразу, без кнопки «Знайти»: текст — після паузи у введенні, дати — одразу
        let tq = 0;
        const soon = () => { clearTimeout(tq); tq = setTimeout(apply, 350); };
        // Фільтр стовпчика (як у Lardi): пошук + сортування від меншого до більшого / навпаки
        const pop = $("#fcCPop"); let popCol = null;
        document.body.appendChild(pop);
        document.querySelector(".fc-thead:not(.fc-thead2)").addEventListener("click", (e) => {
            const b = e.target.closest("[data-colf]"); if (!b) return;
            e.stopPropagation();
            popCol = +b.dataset.colf;
            const r = b.getBoundingClientRect();
            pop.hidden = false;
            pop.style.left = Math.min(r.left, innerWidth - 300) + "px";
            pop.style.top = r.bottom + 6 + "px";
            $("#fcCPopQ").value = COLF[popCol] || "";
            $("#fcCPopQ").placeholder = `Пошук: ${COL_NAMES[popCol].replace(/ \(.*\)/, "").toLowerCase()}…`;
            pop.querySelectorAll("[data-sort]").forEach((x) => x.classList.toggle("on", COLSORT?.col === popCol && ((x.dataset.sort === "asc" && COLSORT.dir > 0) || (x.dataset.sort === "desc" && COLSORT.dir < 0))));
            $("#fcCPopQ").focus();
        });
        $("#fcCPopQ").addEventListener("input", (e) => { if (popCol == null) return; COLF[popCol] = e.target.value.trim().toLowerCase(); soon(); });
        pop.addEventListener("click", (e) => {
            const b = e.target.closest("[data-sort]"); if (!b || popCol == null) return;
            if (b.dataset.sort === "clear") { COLF[popCol] = ""; if (COLSORT?.col === popCol) COLSORT = null; }
            else COLSORT = { col: popCol, dir: b.dataset.sort === "asc" ? 1 : -1 };
            pop.hidden = true; apply();
        });
        document.addEventListener("click", (e) => { if (!pop.hidden && !pop.contains(e.target)) pop.hidden = true; });
        document.querySelector(".fc-page").addEventListener("scroll", () => { pop.hidden = true; }, { passive: true });
        $("#fcResetAll").addEventListener("click", () => {
            COLF.fill(""); COLSORT = null;
            document.querySelectorAll(".fc-fbtn.on").forEach((b) => b.classList.remove("on"));
            writeF(DEFAULTS); apply();
        });
        // панель — прямо в <body>: усередині сторінки (вона має transform/прокрутку) «fixed» прилипав до верху сторінки
        document.body.appendChild($("#fcDrawer"));
        $("#fcRows").addEventListener("click", (e) => {
            if (e.target.closest("a, button, .fm-num, .fm-group")) return;
            const r = e.target.closest(".fc-r");
            if (r) openDrawer(SHOWN[+r.dataset.i]);
        });
        $("#fcDrawer").addEventListener("click", (e) => {
            if (e.target.closest("[data-close]")) closeDrawer();
            const b = e.target.closest("[data-card]");
            if (b) window.furaCarrierPopup?.open(b.dataset.card);
        });
        document.addEventListener("keydown", (e) => { if (e.key === "Escape" && OPEN && !document.querySelector(".fura-cpop-ov.active, .modal-overlay.active")) closeDrawer(); });
        msWire("fCp"); msWire("fDest"); msWire("fReg"); msWire("fBody");
        // країни змінились — оновлюємо список регіонів (лишаючи вибрані, що ще є)
        $("#fDest").addEventListener("change", () => { const keep = msGet("fReg"); fillRegs(); msSet("fReg", keep); });
        $("#fDest").addEventListener("click", (e) => { if (e.target.closest("[data-ms-all],[data-ms-none]")) setTimeout(() => { const keep = msGet("fReg"); fillRegs(); msSet("fReg", keep); }); });
        $("#fExit").addEventListener("change", () => { const keep = msGet("fCp"); fillCps(); msSet("fCp", keep.filter((v) => [...document.querySelectorAll("#fCp .fc-ms-list input")].some((c) => c.value === v))); });
        // Шукаємо лише за кнопкою «Знайти» (або Enter); поки є незастосовані зміни — кнопка підсвічена
        const dirty = () => $("#fcGo").classList.add("pending");
        $("#fcForm").addEventListener("change", dirty);
        $("#fcForm").addEventListener("input", dirty);
        $("#fcForm").addEventListener("click", (e) => { if (e.target.closest("[data-ms-all],[data-ms-none]")) dirty(); });

        try {
            await load();
            if (SYNC?.synced_at) $("#fcSync").textContent = `Дані «Черги» на ${fmtDT(new Date(SYNC.synced_at))}`;
            writeF({ ...DEFAULTS, ...(last || {}) }); // країни в списках з'явились після завантаження
            apply(); performance.mark("radar:apply"); 
        } catch (e) {
            $("#fcRows").innerHTML = `<div class="fc-empty">Помилка: ${esc(e.message || e)}</div>`;
        }
    }
    return { init, _iso: isoDate };
})();

document.addEventListener("DOMContentLoaded", FC.init);

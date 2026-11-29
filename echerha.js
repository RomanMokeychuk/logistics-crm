/* ================================================================= *
 * FURA — «ЧЕРГА»: машини в черзі на кордоні зараз                     *
 * Дані: таблиці echerha_* (заповнює застосунок «Черга» з Mac через   *
 * Edge Function fura-echerha). Тут лише перегляд + «Додати у FURA».   *
 * ================================================================= */

const SUPABASE_URL = "https://prbfscwmemshwigiftha.supabase.co";
const SUPABASE_KEY =
    "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InByYmZzY3dtZW1zaHdpZ2lmdGhhIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTA0MjA4MzEsImV4cCI6MjEwNTk5NjgzMX0.3o4STZHL9hpamTCNofPemPTDWyWfR3xOK6TZnUXlWyE";

const sbClient = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY);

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

const EQ = (() => {
    const $ = (s) => document.querySelector(s);
    const esc = (s) =>
        String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#039;" })[c]);
    const codeKey = (v) => String(v || "").replace(/\D/g, "").replace(/^0+/, "");
    // Область перевізника — з його картки у FURA («ЖИТОМИРСЬКА ОБЛ.»)
    const OBLASTS = ["ВІННИЦЬКА", "ВОЛИНСЬКА", "ДНІПРОПЕТРОВСЬКА", "ДОНЕЦЬКА", "ЖИТОМИРСЬКА", "ЗАКАРПАТСЬКА", "ЗАПОРІЗЬКА", "ІВАНО-ФРАНКІВСЬКА",
        "КИЇВСЬКА", "КІРОВОГРАДСЬКА", "ЛУГАНСЬКА", "ЛЬВІВСЬКА", "МИКОЛАЇВСЬКА", "ОДЕСЬКА", "ПОЛТАВСЬКА", "РІВНЕНСЬКА", "СУМСЬКА", "ТЕРНОПІЛЬСЬКА",
        "ХАРКІВСЬКА", "ХЕРСОНСЬКА", "ХМЕЛЬНИЦЬКА", "ЧЕРКАСЬКА", "ЧЕРНІВЕЦЬКА", "ЧЕРНІГІВСЬКА"];
    // «��АРКІВСЬКА ОБЛ.» (зіпсована перша літера в даних) → «ХАРКІВСЬКА ОБЛ.»
    function fixRegion(r) {
        const s = String(r || "").trim();
        if (!s.includes("\uFFFD")) return s;
        const tail = s.replace(/^\uFFFD+/, "").replace(/\s*ОБЛ\.?$/, "");
        const hit = OBLASTS.find((o) => o.endsWith(tail));
        return hit ? `${hit} ОБЛ.` : s.replace(/\uFFFD/g, "");
    }
    const regionOf = (code) => fixRegion((FURA.get(codeKey(code)) || {}).region || "");
    // місто з картки (або пов'язаної компанії), якщо області немає
    const placeOf = (code) => {
        const f = FURA.get(codeKey(code));
        if (!f) return "";
        const reg = regionOf(code), city = String(f.city || "").split(",")[0].trim();
        if (reg || city) return [city, reg].filter(Boolean).join(", ");
        const m = (GROUPS.get(f.group) || []).find((x) => x.id !== f.id && (x.region || x.city));
        return m ? [String(m.city || "").split(",")[0].trim(), fixRegion(m.region)].filter(Boolean).join(", ") : "";
    };
    const regionHtml = (code) => (placeOf(code) ? `<div class="eq-sm eq-region">📍 ${esc(placeOf(code))}</div>` : "");
    const groupText = (code) => { const f = FURA.get(codeKey(code)); return f?.group ? (GROUPS.get(f.group) || []).map((x) => `${x.name} ${x.edrpou}`).join(" ") : ""; };
    // 🔗 інші компанії того самого власника (carriers.group_id)
    const groupHtml = (code) => {
        const f = FURA.get(codeKey(code));
        const others = f?.group ? (GROUPS.get(f.group) || []).filter((x) => x.id !== f.id) : [];
        if (!others.length) return "";
        return `<div class="eq-sm eq-group" title="Пов'язані компанії — той самий власник">🔗 ${others.map((x) => `<a href="carriers.html?open=${encodeURIComponent(x.id)}" data-carrier-card="${esc(x.id)}" class="eq-glink">${esc(x.name)}</a>${x.edrpou ? ` <span class="eq-mono">${esc(x.edrpou)}</span>` : ""}`).join(", ")}</div>`;
    };
    // Пошук не залежить від розкладки: кирилична «АТ4287СА» = латинська «AT4287CA»
    const LOOK = { а: "a", в: "b", е: "e", і: "i", к: "k", м: "m", н: "h", о: "o", р: "p", с: "c", т: "t", х: "x", у: "y" };
    const norm = (s) => String(s || "").toLowerCase().replace(/[\s\-]/g, "").replace(/[авеікмнорстху]/g, (c) => LOOK[c]);
    const PAGE = 100;
    const BODIES = ["тент", "реф", "автовоз", "контейнеровоз", "платформа", "бортовий", "фургон", "самоскид", "цистерна", "інше", "невідомо"];
    const FKEY = "fura_echerha_filters";

    let ROWS = [];
    let CPS = [];
    let FURA = new Map(); // ЄДРПОУ (без нулів спереду) -> {id, name}
    let GROUPS = new Map(); // group_id -> [компанії групи]
    const st = { view: "trucks", q: "", cps: null, country: [], qtype: [], bodies: new Set(), ua: true, notInFura: false, isNew: false, starred: false, showGone: false, fresh: [], oblast: [], page: 0, sort: "entry", chk: "" };
    // «Стали в чергу» — проміжки, що не перетинаються, тому можна обирати кілька
    const FRESH = [
        { k: "до 1 год", from: 0, to: 1 },
        { k: "1–3 год", from: 1, to: 3 },
        { k: "3–6 год", from: 3, to: 6 },
        { k: "6–24 год", from: 6, to: 24 },
        { k: "більше доби", from: 24, to: Infinity },
    ];
    const SORTS = [
        ["entry", "Спершу найближчий в'їзд"],
        ["new", "Спершу ті, що щойно стали в чергу"],
        ["late", "Спершу найпізніший в'їзд"],
    ];
    // старе збереження «6» (за 6 год) → проміжки до 6 год
    const freshList = (v) => (Array.isArray(v) ? v.filter((x) => FRESH.some((f) => f.k === x)) : v ? FRESH.filter((f) => f.to <= Number(v)).map((f) => f.k) : []);
    // Кілька варіантів у фільтрі: порожній список = «усі»
    const asList = (v) => (Array.isArray(v) ? v.filter(Boolean) : v ? [v] : []);
    const pass = (list, v) => !list.length || list.includes(v);
    let WATCH = new Map(); // номер тягача -> мій запис echerha_watch
    const plateKey = (v) =>
        String(v || "").toUpperCase().replace(/\s|-/g, "")
            .replace(/[АВЕІКМНОРСТХ]/g, (c) => ({ А: "A", В: "B", Е: "E", І: "I", К: "K", М: "M", Н: "H", О: "O", Р: "P", С: "C", Т: "T", Х: "X" })[c]);

    /* ---------- дати ---------- */
    const dShort = (v) => {
        const m = String(v || "").match(/^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}:\d{2}))?/);
        return m ? `${m[3]}.${m[2]}${m[4] ? " " + m[4] : ""}` : esc(v || "—");
    };
    // «2026-10-28 13:09» (київський час) → Date
    function entryTime(v) {
        const m = String(v || "").match(/^(\d{4})-(\d{2})-(\d{2})[ T](\d{1,2}):(\d{2})/);
        return m ? new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]) : null;
    }
    // Ймовірно вже проїхала: орієнтовний в'їзд минув понад 3 год тому, а пункт давно не оновлювався
    // (Черга надсилає останній відомий список пункту, поки не перечитає його знову).
    // Стоянки (Hopa тощо) зі статусом не чіпаємо — там час означає «стоїть з».
    const GONE_AFTER = 3 * 3600 * 1000;
    // Коли машина стала в чергу: reg_at з Черги; якщо його немає — номер у черзі (більший = пізніше)
    let HAS_REG = true;
    let PRE_GEO = null; // машини, що пройшли всі фільтри, крім «📍 Регіон / квадрат»
    const regTime = (r) => entryTime(r.reg_at)?.getTime() || null;
    const queueNum = (r) => Number(String(r.queue_no || "").replace(/\D/g, "")) || 0;
    function sortTrucks(list) {
        const byEntry = (a, b) => String(a.entry_at || "").localeCompare(String(b.entry_at || ""));
        if (st.sort === "late") return [...list].sort((a, b) => byEntry(b, a));
        if (st.sort === "new") {
            return [...list].sort((a, b) => {
                const ra = regTime(a), rb = regTime(b);
                if (ra && rb && ra !== rb) return rb - ra;
                if (ra && !rb) return -1;
                if (!ra && rb) return 1;
                return queueNum(b) - queueNum(a) || byEntry(b, a);
            });
        }
        return [...list].sort(byEntry);
    }
    function likelyGone(r) {
        if (r.note) return false;
        const t = entryTime(r.entry_at);
        return !!t && Date.now() - t.getTime() > GONE_AFTER;
    }

    function ago(iso) {
        const min = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
        if (min < 1) return "щойно";
        if (min < 60) return `${min} хв тому`;
        const h = Math.floor(min / 60);
        if (h < 48) return `${h} год тому`;
        return `${Math.floor(h / 24)} дн тому`;
    }
    const cpShort = (name) => String(name || "").replace(/\s*\((для|Туреччина)[^)]*\)\s*$/i, "").replace(/^Hopa:\s*/, "Hopa: ");
    const cpNote = (name) => (String(name || "").match(/\(([^)]*)\)\s*$/) || [])[1] || "";

    /* ---------- збереження фільтрів ---------- */
    function save() {
        try {
            // Текст пошуку не запам'ятовуємо: після оновлення сторінки поле порожнє
            localStorage.setItem(FKEY, JSON.stringify({ ...st, q: "", showGone: false, bodies: [...st.bodies], cps: st.cps ? [...st.cps] : null, page: 0 }));
        } catch (e) { /* без збереження */ }
    }
    function restore() {
        try {
            const s = JSON.parse(localStorage.getItem(FKEY) || "null");
            if (!s) return;
            Object.assign(st, s, { q: "", showGone: false, bodies: new Set(s.bodies || []), cps: Array.isArray(s.cps) ? new Set(s.cps) : null, page: 0,
                country: asList(s.country), qtype: asList(s.qtype), oblast: asList(s.oblast).map(fixRegion), fresh: freshList(s.fresh), sort: SORTS.some(([v]) => v === s.sort) ? s.sort : "entry" });
        } catch (e) { /* ігноруємо */ }
    }

    /* ---------- завантаження ---------- */
    async function fetchAll(table, select, filter) {
        const out = [];
        for (let from = 0; ; from += 1000) {
            let q = sbClient.from(table).select(select).range(from, from + 999);
            if (filter) q = filter(q);
            const { data, error } = await q;
            if (error) throw error;
            out.push(...(data || []));
            if (!data || data.length < 1000) break;
        }
        return out;
    }

    async function loadFura() {
        const { count } = await sbClient.from("carriers").select("id", { count: "exact", head: true });
        const pages = Math.ceil((count || 0) / 1000);
        const COLS = "id, name, edrpou, region_ukr, city, logo_url, profile_url, tonnage, volume, phone_1, phone_2, destinations, checked_at, checked_by, checked_how";
        const get = (cols) => Promise.all(Array.from({ length: pages }, (_, i) => sbClient.from("carriers").select(cols).range(i * 1000, i * 1000 + 999)));
        const BASE = COLS.replace(", checked_at, checked_by, checked_how", "");
        let parts = await get(COLS + ", group_id");
        if (parts.some((p) => p.error)) parts = await get(BASE + ", group_id"); // ще не запущено carriers_checked.sql
        if (parts.some((p) => p.error)) parts = await get(BASE); // ще не запущено carriers_group.sql
        FURA = new Map();
        GROUPS = new Map();
        parts.forEach((p) => (p.data || []).forEach((c) => {
            const k = codeKey(c.edrpou);
            const row = { id: c.id, name: c.name, edrpou: c.edrpou || "", region: c.region_ukr || "", city: c.city || "", logo: c.logo_url || "", tonnage: c.tonnage || "", volume: c.volume || "", destinations: c.destinations || "", group: c.group_id || "", chkAt: ((c.profile_url || c.checked_how === "nolardi") && c.checked_at) || "", // ✓ «пробито» — є посилання на профіль Lardi або позначили «нема на Lardi»
                chkBy: c.checked_by || "", chkHow: c.checked_how || "",
                phones: [c.phone_1, c.phone_2].flatMap((p) => String(p || "").split(/[,;]/)).map((p) => p.replace(/\D/g, "")).filter((d) => d.length >= 9).map((d) => d.slice(-9)).join(" ") };
            if (k && !FURA.has(k)) FURA.set(k, row);
            if (row.group) (GROUPS.get(row.group) || GROUPS.set(row.group, []).get(row.group)).push(row);
        }));
    }

    async function loadWatch() {
        const { data, error } = await sbClient.from("echerha_watch").select("*").order("created_at", { ascending: false });
        if (error) { console.warn("Обрані:", error.message); return; }
        WATCH = new Map((data || []).map((w) => [w.plate, w]));
        const n = $("#eqWatchN");
        if (n) n.textContent = WATCH.size ? WATCH.size : "";
    }

    async function toggleStar(plate) {
        const r = ROWS.find((x) => x.tractor === plate);
        if (WATCH.has(plate)) {
            const w = WATCH.get(plate);
            WATCH.delete(plate);
            renderTable();
            await sbClient.from("echerha_watch").delete().eq("id", w.id);
        } else {
            const row = {
                plate, status: r ? "waiting" : "pending",
                checkpoint: r?.checkpoint || null, entry_at: r?.entry_at || null, queue_no: r?.queue_no || null,
                trailer: r?.trailer || null, carrier: r?.carrier || null, edrpou: r?.edrpou || null, note: r?.note || null,
                last_seen: r ? new Date().toISOString() : null,
            };
            WATCH.set(plate, row);
            renderTable();
            const { data, error } = await sbClient.from("echerha_watch").upsert(row, { onConflict: "user_id,plate" }).select("*");
            if (error) {
                WATCH.delete(plate);
                alert("Не вдалося додати в обрані: " + error.message + (/relation|does not exist|schema cache/.test(error.message) ? "\nВиконайте echerha_watch.sql у Supabase." : ""));
            } else if (data?.[0]) WATCH.set(plate, data[0]);
        }
        await loadWatch();
        renderTable();
    }

    async function load() {
        const { data: sync, error } = await sbClient.from("echerha_sync").select("*").eq("id", 1).maybeSingle();
        if (error && /jwt|token/i.test(error.message || "") && !load.retried) {
            // Вхід протермінувався (комп'ютер спав, вкладка довго відкрита) — оновлюємо й пробуємо ще раз
            load.retried = true;
            const { error: rErr } = await sbClient.auth.refreshSession();
            if (!rErr) return load();
        }
        load.retried = false;
        if (error && /jwt|token/i.test(error.message || "")) {
            $("#eqSync").innerHTML = `<span class="eq-bad">Час входу в CRM закінчився. Оновіть сторінку (F5); якщо не допоможе — вийдіть і увійдіть знову.</span>`;
            return;
        }
        if (error) {
            $("#eqSync").innerHTML = `<span class="eq-bad">Немає доступу до таблиць «Черги»: ${esc(error.message)}. Виконайте echerha.sql у Supabase.</span>`;
            renderTable();
            return;
        }
        if (!sync?.sync_id) {
            $("#eqSync").innerHTML = `<span class="eq-warn">Черга ще не надсилала дані. Увімкніть «Відправляти чергу у FURA» в її налаштуваннях.</span>`;
            renderAll();
            return;
        }
        const header = () => {
            const old = Date.now() - new Date(sync.synced_at).getTime() > 3 * 3600 * 1000;
            $("#eqSync").innerHTML =
                `<i class="bx bx-refresh"></i> Оновлено <b>${esc(new Date(sync.synced_at).toLocaleString("uk-UA", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }))}</b>` +
                ` <span class="${old ? "eq-warn" : "eq-muted"}">(${ago(sync.synced_at)}${old ? " — Mac з Чергою, мабуть, вимкнений" : ""})</span>`;
        };
        // Нічого нового з Черги — не качаємо й не перемальовуємо (тільки «хв тому»)
        if (load.syncId === sync.sync_id && load.at === sync.synced_at) { header(); return; }
        const sameRows = load.syncId === sync.sync_id;
        const furaStale = !load.furaAt || Date.now() - load.furaAt > 30 * 60 * 1000;
        const [rows, cps] = await Promise.all([
            sameRows ? Promise.resolve(ROWS) : fetchAll("echerha_queue", "*", (q) => q.eq("sync_id", sync.sync_id).order("entry_at", { ascending: true })),
            fetchAll("echerha_checkpoints", "*"),
            furaStale ? loadFura().then(() => (load.furaAt = Date.now())).catch((e) => console.warn("FURA carriers:", e)) : null,
            loadWatch(),
        ]);
        load.syncId = sync.sync_id;
        load.at = sync.synced_at;
        ROWS = rows;
        CPS = cps.sort((a, b) => b.in_queue - a.in_queue || String(a.name).localeCompare(b.name, "uk"));
        header();
        fillSelects();
        renderAll();
    }

    /* ---------- фільтри ---------- */
    function fillSelects() {
        const countries = [...new Set(CPS.map((c) => c.country).filter(Boolean))].sort((a, b) => a.localeCompare(b, "uk"));
        const obls = [...new Set([...FURA.values()].map((f) => fixRegion(f.region)).filter(Boolean))].sort((a, b) => a.localeCompare(b, "uk"));
        const qt = [...new Set(CPS.map((c) => c.qtype).filter(Boolean))];
        MULTI.country.options = countries;
        MULTI.oblast.options = obls;
        MULTI.qtype.options = qt;
        Object.keys(MULTI).forEach((k) => paintMulti(k));
        $("#eqBodies").innerHTML = BODIES.map((b) => `<button type="button" data-b="${b}" class="${st.bodies.has(b) ? "on" : ""}">${b}</button>`).join("");
        $("#eqUa").checked = st.ua;
        $("#eqNotInFura").checked = st.notInFura;
        $("#eqNew").checked = st.isNew;
        $("#eqStarred").checked = st.starred;
        if ($("#eqGone")) $("#eqGone").checked = st.showGone;
        HAS_REG = ROWS.some((r) => r.reg_at);
        MULTI.fresh.disabled = ROWS.length > 0 && !HAS_REG;
        Object.keys(MULTI).forEach((k) => paintMulti(k));
        $("#eqQ").value = st.q;
        document.querySelectorAll("#eqViews button").forEach((b) => b.classList.toggle("active", b.dataset.v === st.view));
        paintCp();
    }

    /* ---------- фільтр з кількома варіантами (країни, області, черги) ---------- */
    const MULTI = {
        country: { id: "eqCountryM", all: "Усі країни", many: "Країни", search: false, options: [] },
        oblast: { id: "eqOblastM", all: "Усі області перевізника", many: "Області", search: true, options: [] },
        qtype: { id: "eqQtypeM", all: "Будь-яка черга", many: "Черги", search: false, options: [] },
        fresh: { id: "eqFreshM", all: "Стали в чергу: будь-коли", many: "Стали в чергу", search: false, options: FRESH.map((f) => f.k) },
        sort: { id: "eqSortM", single: true, options: SORTS.map(([v]) => v), names: Object.fromEntries(SORTS) },
    };
    function multiLabel(k) {
        const m = MULTI[k];
        if (m.single) return m.names[st[k]] || "";
        if (k === "fresh" && m.disabled) return "Стали в чергу: немає даних";
        const sel = st[k];
        if (!sel.length) return m.all;
        if (k === "fresh") {
            const idx = FRESH.map((f, i) => (sel.includes(f.k) ? i : -1)).filter((i) => i >= 0);
            const solid = idx.length > 1 && idx[idx.length - 1] - idx[0] === idx.length - 1;
            if (!solid) return `${m.many}: ${idx.map((i) => FRESH[i].k).join(", ")}`;
            const from = FRESH[idx[0]].from, to = FRESH[idx[idx.length - 1]].to;
            const txt = to === Infinity ? `більше ${from} год` : from === 0 ? `до ${to === 24 ? "доби" : to + " год"}` : `${from}–${to} год`;
            return `${m.many}: ${txt}`;
        }
        if (sel.length === 1) return k === "oblast" ? sel[0].replace(/\s*ОБЛ\.?$/, " обл.") : sel[0];
        if (sel.length === 2) return `${m.many}: ${sel.map((x) => (k === "oblast" ? x.replace(/\s*ОБЛ\.?$/, "") : x)).join(", ")}`;
        return `${m.many}: ${sel.length}`;
    }
    function paintMulti(k, search = "") {
        const m = MULTI[k];
        const box = document.getElementById(m.id);
        if (!box) return;
        const open = box.querySelector(".eq-msel-panel") && !box.querySelector(".eq-msel-panel").classList.contains("hidden");
        const s = norm(search);
        const opts = m.options.filter((o) => !s || norm(o).includes(s));
        box.innerHTML =
            `<button type="button" class="eq-msel-btn ${!m.single && st[k].length ? "eq-msel-on" : ""}" data-mbtn="${k}" ${m.disabled ? "disabled" : ""}>${esc(multiLabel(k))} ▾</button>` +
            `<div class="eq-msel-panel ${open && !m.disabled ? "" : "hidden"}" data-mpanel="${k}">` +
            (m.single ? "" : `<div class="eq-mtop">${m.search ? `<input type="search" placeholder="Пошук…" value="${esc(search)}">` : ""}` +
            `<button type="button" data-ma="all">Усі</button><button type="button" data-ma="ok" class="eq-ok">Готово</button></div>`) +
            (opts.map((o) => m.single
                ? `<label class="eq-mitem"><input type="radio" name="eq-${k}" data-mv="${esc(o)}" ${st[k] === o ? "checked" : ""}><span>${esc(m.names[o])}</span></label>`
                : `<label class="eq-mitem"><input type="checkbox" data-mv="${esc(o)}" ${st[k].includes(o) ? "checked" : ""}><span>${esc(o)}</span></label>`).join("") ||
                `<div class="eq-muted" style="padding:8px">Немає варіантів</div>`) +
            `</div>`;
        const inp = box.querySelector("input[type=search]");
        if (inp) {
            inp.addEventListener("input", () => {
                paintMulti(k, inp.value);
                const n = box.querySelector("input[type=search]");
                n.focus();
                n.setSelectionRange(n.value.length, n.value.length);
            });
        }
    }
    function bindMulti() {
        Object.keys(MULTI).forEach((k) => {
            const box = document.getElementById(MULTI[k].id);
            if (!box) return;
            box.addEventListener("click", (e) => {
                e.stopPropagation();
                const t = e.target;
                const panel = box.querySelector(".eq-msel-panel");
                if (t.closest("[data-mbtn]")) {
                    const wasHidden = panel.classList.contains("hidden");
                    document.querySelectorAll(".eq-msel-panel").forEach((p) => p.classList.add("hidden"));
                    panel.classList.toggle("hidden", !wasHidden);
                    return;
                }
                if (t.dataset.ma === "ok") return panel.classList.add("hidden");
                if (t.dataset.ma === "all") st[k] = [];
                else if (t.matches("input[data-mv]") && MULTI[k].single) {
                    st[k] = t.dataset.mv;
                    panel.classList.add("hidden");
                } else if (t.matches("input[data-mv]")) {
                    const v = t.dataset.mv;
                    st[k] = t.checked ? [...new Set([...st[k], v])] : st[k].filter((x) => x !== v);
                } else return;
                st.page = 0;
                paintMulti(k, box.querySelector("input[type=search]")?.value || "");
                if (k === "country") paintCp();
                renderAll();
            });
        });
    }

    function cpLabel() {
        if (!st.cps) return "Усі пункти ▾";
        if (st.cps.size === 1) return cpShort([...st.cps][0]) + " ▾";
        return `${st.cps.size} пунктів ▾`;
    }

    function paintCp(search = "") {
        $("#eqCpBtn").textContent = cpLabel();
        const panel = $("#eqCpPanel");
        const s = norm(search);
        const groups = {};
        CPS.filter((c) => pass(st.country, c.country))
            .filter((c) => !s || norm(c.name).includes(s))
            .forEach((c) => (groups[c.country || "Інше"] ||= []).push(c));
        const checked = (n) => !st.cps || st.cps.has(n);
        panel.innerHTML =
            `<div class="eq-mtop"><input type="search" placeholder="Пошук пункту…" value="${esc(search)}">` +
            `<button type="button" data-a="all">Усі</button><button type="button" data-a="sel">Основні</button>` +
            `<button type="button" data-a="none">Зняти всі</button><button type="button" data-a="ok" class="eq-ok">Готово</button></div>` +
            Object.entries(groups)
                .sort((a, b) => a[0].localeCompare(b[0], "uk"))
                .map(([g, list]) => {
                    const all = list.every((c) => checked(c.name));
                    return `<div class="eq-mgrp"><label><input type="checkbox" data-g="${esc(g)}" ${all ? "checked" : ""}> <b>${esc(g)}</b></label></div>` +
                        list.map((c) => `<label class="eq-mitem"><input type="checkbox" data-n="${esc(c.name)}" ${checked(c.name) ? "checked" : ""}>` +
                            `<span>${c.selected ? "★ " : ""}${esc(c.name)}</span><span class="eq-muted">${c.in_queue}</span></label>`).join("");
                })
                .join("") || `<div class="eq-muted" style="padding:8px">Немає пунктів</div>`;
        const inp = panel.querySelector("input[type=search]");
        inp.addEventListener("input", () => {
            paintCp(inp.value);
            const n = $("#eqCpPanel input[type=search]");
            n.focus();
            n.setSelectionRange(n.value.length, n.value.length);
        });
    }

    function setCps(set) {
        const names = CPS.map((c) => c.name);
        st.cps = set && set.size < names.length ? set : null;
        st.page = 0;
        paintCp($("#eqCpPanel input[type=search]")?.value || "");
        renderAll();
    }

    function onCpClick(e) {
        const t = e.target;
        const names = CPS.map((c) => c.name);
        const cur = st.cps ? new Set(st.cps) : new Set(names);
        if (t.dataset.a === "all") return setCps(null);
        if (t.dataset.a === "none") return setCps(new Set());
        if (t.dataset.a === "sel") return setCps(new Set(CPS.filter((c) => c.selected).map((c) => c.name)));
        if (t.dataset.a === "ok") return $("#eqCpPanel").classList.add("hidden");
        if (t.matches("input[data-n]")) {
            t.checked ? cur.add(t.dataset.n) : cur.delete(t.dataset.n);
            return setCps(cur);
        }
        if (t.matches("input[data-g]")) {
            CPS.filter((c) => (c.country || "Інше") === t.dataset.g).forEach((c) => (t.checked ? cur.add(c.name) : cur.delete(c.name)));
            return setCps(cur);
        }
    }

    function bodyOf(r) {
        return r.trailer_body || "невідомо";
    }

    function filtered() {
        const q = norm(st.q);
        // пошук за телефоном перевізника (з його картки у FURA), будь-який формат, від 6 цифр
        const qd = String(st.q || "").replace(/\D/g, "");
        const qPhone = qd.length >= 6 && !/[a-zа-яіїєґ]/i.test(st.q) ? (qd.length > 9 ? qd.slice(-9) : qd.replace(/^0/, "")) : "";
        let gone = 0;
        const preGeo = [];
        const list = ROWS.filter((r) => {
            if (st.ua && !r.ua) return false;
            if (st.cps && !st.cps.has(r.checkpoint)) return false;
            if (!pass(st.country, r.country)) return false;
            if (!pass(st.oblast, regionOf(r.edrpou))) return false;
            if (!pass(st.qtype, r.qtype)) return false;
            if (st.bodies.size && !st.bodies.has(bodyOf(r))) return false;
            if (st.isNew && !r.is_new) return false;
            if (st.starred && !WATCH.has(r.tractor)) return false;
            if (st.notInFura && (!r.edrpou || FURA.has(codeKey(r.edrpou)))) return false;
            if (st.chk && !chkPass(r.edrpou)) return false;
            if (q && !norm([r.tractor, r.trailer, r.carrier, r.edrpou, r.boss, r.checkpoint, placeOf(r.edrpou), groupText(r.edrpou)].join(" ")).includes(q) && !(qPhone && (FURA.get(codeKey(r.edrpou))?.phones || "").includes(qPhone))) return false;
            if (st.fresh.length && HAS_REG) {
                const t = regTime(r);
                if (!t) return false;
                const h = (Date.now() - t) / 3600000;
                if (!FRESH.some((f) => st.fresh.includes(f.k) && h >= f.from && h < f.to)) return false;
            }
            if (!st.showGone && likelyGone(r)) {
                gone++;
                return false;
            }
            // 📍 Регіон / квадрат (geo-places.js) — останнім; лічильники рахуються з тих, що пройшли решту фільтрів
            preGeo.push(r);
            if (window.furaGeoPass && !window.furaGeoPass(FURA.get(codeKey(r.edrpou)))) return false;
            return true;
        });
        PRE_GEO = preGeo;
        filtered.gone = gone;
        const el = document.getElementById("eqGoneN");
        if (el) el.textContent = gone ? ` (${gone.toLocaleString("uk-UA")})` : "";
        return list;
    }

    /* ---------- відображення ---------- */
    function furaCell(code, name, bodies, extra) {
        const k = codeKey(code);
        if (!k) return `<span class="eq-muted">—</span>`;
        const f = FURA.get(k);
        if (f) return `<a class="eq-in" href="carriers.html?open=${encodeURIComponent(f.id)}" data-carrier-card="${esc(f.id)}" title="Відкрити картку у FURA"><i class="bx bx-check-circle"></i> Картка</a>`;
        return `<button type="button" class="eq-add" data-add="${esc(code)}" data-name="${esc(name)}" data-bodies="${esc(bodies || "")}" data-extra="${esc(extra || "")}"><i class="bx bx-plus"></i> Додати</button>`;
    }

    // Причіп: марка, тип і вага (власна / повна, кг) + скільки бере: тонни «від–до» і об'єм «від–до»
    // Тип кузова → типовий діапазон вантажу (т, при 40 т автопоїзда) і об'єму (м³)
    const BODY = [
        [/мега|mega|jumbo/i, "мега-тент", [22, 24], [96, 100]],
        [/реф|рефриж|холод|ref|kühl|frigo/i, "реф", [20, 22], [80, 88]],
        [/ізотерм|изотерм|isoth/i, "ізотерм", [21, 23], [82, 90]],
        [/зерно|самоскид|самосвал|kipper|tipper/i, "зерновоз / самоскид", [22, 25], [45, 60]],
        [/цистерн|tank/i, "цистерна", [22, 25], null],
        [/контейнер|container/i, "контейнеровоз", [22, 26], [33, 76]],
        [/автовоз|платформа(?! тент)|трал|бортов(?!ий тент)|low/i, "платформа / борт", [22, 25], null],
        [/фургон|box|koffer/i, "фургон", [21, 23], [80, 90]],
        [/тент|штора|curtain|plane|тентован/i, "тент", [22, 24], [82, 92]],
    ];
    const bodyKind = (r) => {
        const src = [r.trailer_body, r.trailer_kind, r.trailer_model].filter(Boolean).join(" ");
        return BODY.find(([re]) => re.test(src)) || null;
    };
    const nf = (x) => Number(x).toLocaleString("uk-UA", { maximumFractionDigits: 1 });
    // Вантаж «від–до», т: 40 т − тягач − причіп − пальне/водій; не більше, ніж дозволяє сам причіп; крок 0,5 т
    function payloadRange(own, full, tractorKg) {
        own = Number(own); full = Number(full);
        if (!own || !full || full <= own || full < 10000) return null; // легкі причепи / помилки — не рахуємо
        const cap = full - own;
        const lo5 = (kg) => Math.floor(kg / 500) / 2;
        // тягач невідомий: від важкого (9,5 т) до легкого (7,8 т); відомий — його вага; мінус 0,3–0,8 т пальне й водій
        const hiKg = Math.min(cap, 40000 - (tractorKg || 7800) - own - 300);
        const loKg = Math.min(cap, 40000 - (tractorKg || 9500) - own - 800);
        const hi = lo5(hiKg), lo = lo5(loKg);
        return hi > 0 ? { lo: Math.max(0, lo), hi, cap: cap < 40000 - (tractorKg || 7800) - own } : null;
    }
    function trailerWeight(r) {
        const src = [r.trailer_weight, r.trailer_kind, r.trailer_model].filter(Boolean).join(" ");
        const m = src.match(/(\d{3,5})\s*\/\s*(\d{4,6})/);
        const body = bodyKind(r);
        const tw = String(r.tractor_weight || "").match(/(\d{4,5})/);
        const trKg = tw ? Number(tw[1]) : 0;
        const t = (kg) => nf(Number(kg) / 1000);
        let out = m ? `<span class="eq-weight" title="Власна маса ${Number(m[1]).toLocaleString("uk-UA")} кг · повна ${Number(m[2]).toLocaleString("uk-UA")} кг">${t(m[1])} / ${t(m[2])} т</span>` : "";
        // тонни
        let tons = "", how = "";
        const pr = m ? payloadRange(m[1], m[2], trKg) : null;
        if (pr) {
            tons = pr.lo === pr.hi ? `${nf(pr.hi)} т` : `${nf(pr.lo)}–${nf(pr.hi)} т`;
            how = `40 т (закон, весь автопоїзд) − тягач ${trKg ? t(trKg) + " т" : "7,8–9,5 т (точна вага невідома)"} − причіп ${t(m[1])} т − пальне й водій 0,3–0,8 т` + (pr.cap ? `; обмежує сам причіп (${t(m[2] - m[1])} т)` : "");
        } else if (body) {
            tons = `${body[2][0]}–${body[2][1]} т`;
            how = `Типово для «${body[1]}» при 40 т автопоїзда (ваги з техпаспорта немає)`;
        }
        // об'єм
        const vol = body && body[3] ? `${body[3][0]}–${body[3][1]} м³` : "";
        const volHow = body && body[3] ? `Об'єм типовий для «${body[1]}»${body[1] === "контейнеровоз" ? " (20' ≈ 33, 40' ≈ 67, 40'HC ≈ 76 м³)" : ""}` : "";
        if (tons || vol) out += ` <span class="eq-payload ${pr ? "" : "approx"}" title="${esc([how, volHow].filter(Boolean).join(". "))}">⚖ ${[tons, vol].filter(Boolean).join(" · ")}</span>`;
        return out;
    }
    function trailerInfo(r) {
        const kind = String(r.trailer_kind || "")
            .split("·")[0]
            .replace(/\d{3,5}\s*\/\s*\d{4,6}.*/, "")
            .trim();
        const w = trailerWeight(r);
        return (
            (r.trailer_model ? `<div class="eq-tr-model eq-clip" title="${esc(r.trailer_model)}">${esc(r.trailer_model)}</div>` : "") +
            (kind || w ? `<div class="eq-tr-meta">${kind ? `<span class="eq-clip" title="${esc(kind)}">${esc(kind)}</span>` : ""}${w}</div>` : "")
        );
    }

    // Перевізник: логотип з картки FURA, назва відкриває картку, тоннаж / об'єм з картки
    /* ---------- ✓ Хто що пробивав: фільтр «не пробиті / мною / колегами / конкретна людина» + хто скільки сьогодні ---------- */
    let ME = "";
    (async () => {
        try {
            const { data } = await sbClient.auth.getSession();
            const email = (data?.session?.user?.email || "").toLowerCase();
            const { data: s2 } = await sbClient.from("staff").select("full_name").ilike("email", email).limit(1);
            ME = s2?.[0]?.full_name || "";
            paintChkBar();
        } catch (_) { /* */ }
    })();
    const isToday = (d) => d && new Date(d).toDateString() === new Date().toDateString();
    function chkPass(code) {
        const f = FURA.get(codeKey(code));
        const by = f?.chkAt ? String(f.chkBy || "") : null;
        if (st.chk === "none") return by === null;
        if (by === null) return false;
        if (st.chk === "me") return !!ME && by === ME;
        if (st.chk === "others") return by !== ME;
        if (st.chk === "today") return isToday(f.chkAt);
        if (st.chk.startsWith("p:")) return by === st.chk.slice(2);
        return true;
    }
    function paintChkBar() {
        let bar = document.getElementById("eqChkBar");
        if (!bar) {
            const after = document.getElementById("eqFilters");
            if (!after) return;
            after.insertAdjacentHTML("afterend", '<div class="eq-chkbar" id="eqChkBar"></div>');
            bar = document.getElementById("eqChkBar");
            bar.addEventListener("click", (e) => {
                if (e.target.closest("[data-rep]")) { // «📋 Звіт» — розгорнути / згорнути
                    const open = !bar.classList.contains("open");
                    try { localStorage.setItem("fura_eq_report", open ? "1" : "0"); } catch (_) { /* */ }
                    paintChkBar();
                    return;
                }
                const b = e.target.closest("[data-chk]");
                if (!b) return;
                st.chk = st.chk === b.dataset.chk ? "" : b.dataset.chk;
                st.page = 0;
                renderAll();
            });
        }
        // хто скільки пробив сьогодні і всього
        const today = new Map(), all = new Map();
        let total = 0;
        for (const f of FURA.values()) {
            if (!f.chkAt) continue;
            total++;
            const who = String(f.chkBy || "—");
            all.set(who, (all.get(who) || 0) + 1);
            if (isToday(f.chkAt)) today.set(who, (today.get(who) || 0) + 1);
        }
        const btn = (k, t, title = "") => `<button type="button" data-chk="${esc(k)}" class="${st.chk === k ? "on" : ""}" title="${esc(title)}">${t}</button>`;
        const short = (n) => esc(String(n).split(/\s+/)[0]);
        const people = [...all.entries()].sort((a, b) => (today.get(b[0]) || 0) - (today.get(a[0]) || 0) || b[1] - a[1]);
        // Згорнуто за замовчуванням — лише непомітна кнопка «📋 Звіт»; розгорнули — увесь звіт
        let open = false;
        try { open = localStorage.getItem("fura_eq_report") === "1"; } catch (_) { /* */ }
        bar.classList.toggle("open", open);
        const todayN = [...today.values()].reduce((a, b) => a + b, 0);
        if (!open) {
            const act = st.chk ? `<button type="button" data-chk="${esc(st.chk)}" class="on" title="Натисніть, щоб зняти фільтр">${st.chk === "none" ? "❌ ще не пробиті" : st.chk === "me" ? "мною" : st.chk === "others" ? "колегами" : st.chk === "today" ? "сьогодні" : short(st.chk.slice(2))} ✕</button>` : "";
            bar.innerHTML = `<button type="button" class="eq-rep-tgl" data-rep title="Хто скільки перевізників пробив через Lardi / відредагував">📋 Звіт${todayN ? ` · сьогодні ${todayN}` : ""} ▸</button>${act}`;
            return;
        }
        bar.innerHTML = `<button type="button" class="eq-rep-tgl on" data-rep title="Згорнути звіт">📋 Звіт ▾</button>` +
            btn("none", "❌ ще не пробиті", "Перевізники, яких ще ніхто не перевіряв через Lardi (і не позначив «нема на Lardi»)") +
            (ME ? btn("me", "мною", "Кого пробивали ви") : "") +
            btn("others", "колегами", "Кого пробивали колеги") +
            btn("today", `сьогодні <b>${[...today.values()].reduce((a, b) => a + b, 0)}</b>`, "Пробиті сьогодні (усіма)") +
            (people.length ? `<span class="eq-chkbar-sep"></span>` + people.map(([who, n]) => btn("p:" + who, `${who === ME ? "👤 " : ""}${short(who)} <b>${today.get(who) ? "+" + today.get(who) + " сьогодні · " : ""}${n}</b>`, `${who}: усього пробито ${n}${today.get(who) ? ", сьогодні " + today.get(who) : ""}. Натисніть — показати лише їх`)).join("") : "") +
            (!total ? `<span class="eq-muted eq-sm">Поки ніхто не пробивав. Відкрийте перевізника → «З Lardi» — тут з'явиться ✓ і ваше ім'я.</span>` : "");
    }
    // Колеги пробивають — підтягуємо їхні ✓ щохвилини (лише змінене, без перезавантаження всіх перевізників)
    let chkSince = new Date(Date.now() - 60 * 1000).toISOString();
    setInterval(async () => {
        if (document.hidden || !FURA?.size) return;
        const from = chkSince;
        chkSince = new Date().toISOString();
        const { data, error } = await sbClient.from("carriers").select("edrpou, checked_at, checked_by, checked_how, profile_url").gt("checked_at", from).limit(500);
        if (error || !data?.length) return;
        let n = 0;
        for (const c of data) {
            const f = FURA.get(codeKey(c.edrpou));
            const at = (c.profile_url || c.checked_how === "nolardi") ? c.checked_at : ""; // без профілю Lardi — не пробито, хіба що позначили «нема на Lardi»
            if (f && f.chkAt !== at) { Object.assign(f, { chkAt: at, chkBy: c.checked_by || "", chkHow: c.checked_how || "" }); n++; }
        }
        if (n) renderAll();
    }, 60 * 1000);

    // 🚫 «Нема на Lardi»: шукали й не знайшли — рахується як пробито, щоб колеги не шукали вдруге
    document.addEventListener("click", async (e) => {
        const b = e.target.closest("[data-nolardi], [data-nolardi-undo]");
        if (!b) return;
        e.preventDefault();
        e.stopPropagation();
        const undo = b.hasAttribute("data-nolardi-undo");
        const id = undo ? b.dataset.nolardiUndo : b.dataset.nolardi;
        if (undo && !confirm("Зняти позначку «нема на Lardi»?")) return;
        b.disabled = true;
        const upd = undo ? { checked_at: null, checked_by: null, checked_how: null } : { checked_at: new Date().toISOString(), checked_by: ME || null, checked_how: "nolardi" };
        const { error } = await sbClient.from("carriers").update(upd).eq("id", id);
        if (error) { b.disabled = false; alert("Не вдалося зберегти: " + error.message); return; }
        for (const f of FURA.values()) if (String(f.id) === String(id)) Object.assign(f, { chkAt: upd.checked_at || "", chkBy: upd.checked_by || "", chkHow: upd.checked_how || "" });
        renderAll();
    }, true);

    // ✓ Пробито — хтось уже перевіряв цього перевізника через Lardi або редагував картку
    function checkedHtml(code) {
        const f = FURA.get(codeKey(code));
        if (!f) return "";
        if (!f.chkAt) return `<button type="button" class="eq-nolardi-btn" data-nolardi="${esc(f.id)}" title="Шукали в Lardi і не знайшли — позначити, щоб не пробивати знову">🚫 нема на Lardi?</button>`;
        if (f.chkHow === "nolardi") {
            const d = new Date(f.chkAt);
            const first = String(f.chkBy || "").trim().split(/\s+/)[0] || "";
            return `<button type="button" class="eq-chk eq-chk-no" data-nolardi-undo="${esc(f.id)}" title="Не знайдено в Lardi — ${esc(f.chkBy || "")} ${esc(d.toLocaleString("uk-UA"))}. Натисніть, щоб зняти позначку">🚫 нема на Lardi ${d.toLocaleDateString("uk-UA", { day: "2-digit", month: "2-digit" })}${first ? " · " + esc(first) : ""}</button>`;
        }
        const d = new Date(f.chkAt);
        const days = (Date.now() - d) / 86400e3;
        const when = d.toLocaleDateString("uk-UA", { day: "2-digit", month: "2-digit" });
        const who = String(f.chkBy || "").trim();
        const first = String(f.chkBy || "").trim().split(/\s+/)[0] || "";
        const what = f.chkHow === "lardi" ? "пробито через Lardi" : "відредаговано";
        return `<span class="eq-chk ${days > 30 ? "old" : ""}" title="${esc(what)} ${esc(d.toLocaleString("uk-UA"))}${who ? " — " + esc(who) : ""}">✓ ${f.chkHow === "lardi" ? "Lardi" : "пробито"} ${when}${first ? " · " + esc(first) : ""}</span>`;
    }
    function carrierCell(r) {
        const f = FURA.get(codeKey(r.edrpou));
        const name = esc(r.carrier || "—");
        if (!f) return name;
        const logo = f.logo && /^https?:\/\//.test(f.logo)
            ? `<img class="eq-clogo" src="${esc(f.logo)}" alt="" loading="lazy" onerror="this.remove()">`
            : "";
        const cap = [f.tonnage ? `${/[–,;-]/.test(f.tonnage) ? "" : "до "}${esc(f.tonnage)} т` : "", f.volume ? `${esc(f.volume)} м³` : ""].filter(Boolean).join(" · ");
        return `<a href="carriers.html?open=${encodeURIComponent(f.id)}" data-carrier-card="${esc(f.id)}" class="eq-carrier" title="Відкрити картку перевізника">${logo}<span>${name}</span></a>` +
            (cap ? `<div class="eq-cap" title="З картки перевізника у FURA">⚖ ${cap}</div>` : "");
    }

    function kpis(list) {
        const ua = list.filter((r) => r.ua);
        const codes = new Set(list.map((r) => codeKey(r.edrpou)).filter(Boolean));
        const cps = new Set(list.map((r) => r.checkpoint)).size;
        const k = (n, l, cls = "") => `<div class="eq-kpi ${cls}"><b>${n.toLocaleString("uk-UA")}</b><span>${l}</span></div>`;
        $("#eqKpis").innerHTML =
            k(list.length, "машин") + k(ua.length, "укр. тягачів") + k(codes.size, "перевізників") +
            k(cps, "пунктів");
    }

    function pager(total) {
        const pages = Math.max(1, Math.ceil(total / PAGE));
        if (st.page >= pages) st.page = pages - 1;
        const html = pages > 1
            ? `<button class="pager-btn" data-p="${st.page - 1}" ${st.page ? "" : "disabled"}><i class="bx bx-chevron-left"></i></button>` +
              `<span class="eq-muted">${st.page + 1} / ${pages}</span>` +
              `<button class="pager-btn" data-p="${st.page + 1}" ${st.page < pages - 1 ? "" : "disabled"}><i class="bx bx-chevron-right"></i></button>`
            : "";
        $("#eqPager").innerHTML = html;
        $("#eqPagerTop").innerHTML = html;
        $("#eqCountTop").textContent = pages > 1 ? `показано ${st.page * PAGE + 1}–${Math.min(total, st.page * PAGE + PAGE)} з ${total.toLocaleString("uk-UA")}` : "";
    }

    const starBtn = (plate) =>
        `<button type="button" class="eq-star ${WATCH.has(plate) ? "on" : ""}" data-star="${esc(plate)}" title="${WATCH.has(plate) ? "Прибрати з обраних" : "Стежити: сповіщу, коли пройде кордон"}">${WATCH.has(plate) ? "★" : "☆"}</button>`;

    function watchStatus(w) {
        if (w.status === "passed") return `<span class="eq-pass">✅ Пройшла кордон</span><div class="eq-muted eq-sm">${w.passed_at ? new Date(w.passed_at).toLocaleString("uk-UA", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }) : ""} · ${esc(cpShort(w.checkpoint))}</div>`;
        if (w.status === "waiting") return `<span class="eq-wait">🚚 У черзі</span><div class="eq-muted eq-sm">${esc(cpShort(w.checkpoint))} · в'їзд ${dShort(w.entry_at)}${w.queue_no ? " · № " + esc(w.queue_no) : ""}</div>${w.note ? `<div class="eq-muted eq-sm">${esc(w.note)}</div>` : ""}`;
        return `<span class="eq-muted">⏳ Ще не в черзі — чекаю, коли з'явиться</span>`;
    }

    function renderWatch() {
        const list = [...WATCH.values()].sort((a, b) => ({ passed: 0, waiting: 1, pending: 2 })[a.status] - ({ passed: 0, waiting: 1, pending: 2 })[b.status] || String(b.passed_at || b.created_at).localeCompare(String(a.passed_at || a.created_at)));
        $("#eqTable").innerHTML =
            `<thead><tr><th class="eq-star-th">★</th><th>Тягач</th><th>Статус</th><th>Причіп</th><th>Перевізник</th><th>Стежу з</th></tr></thead><tbody>` +
            `<tr class="eq-addrow"><td></td><td colspan="5"><form id="eqWatchForm" class="eq-watch-form"><input id="eqWatchPlate" placeholder="Номер тягача, напр. BC1234AB" autocomplete="off"><button type="submit" class="eq-add"><i class="bx bx-plus"></i> Стежити</button><span class="eq-muted eq-sm">Сповіщення прийде в FURA${" "}і в Telegram (якщо підключений до бота FURA), коли машина пройде кордон.</span></form></td></tr>` +
            (list.map((w) => `<tr class="${w.status === "passed" ? "eq-passed" : ""}">
                <td>${starBtn(w.plate)}</td>
                <td class="eq-mono"><b>${esc(w.plate)}</b></td>
                <td>${watchStatus(w)}</td>
                <td class="eq-mono">${esc(w.trailer || "—")}</td>
                <td>${esc(w.carrier || "—")}${w.edrpou ? `<div class="eq-muted eq-sm eq-mono">${esc(w.edrpou)}</div>` : ""}</td>
                <td class="eq-nw eq-muted">${w.created_at ? new Date(w.created_at).toLocaleString("uk-UA", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }) : "—"}</td>
            </tr>`).join("") || `<tr><td colspan="6" class="eq-empty">Ще немає обраних. Натисніть ☆ біля машини у вкладці «Машини» або впишіть номер вище.</td></tr>`) + "</tbody>";
        $("#eqCount").textContent = `Обраних: ${list.length} · у черзі: ${list.filter((w) => w.status === "waiting").length} · пройшли: ${list.filter((w) => w.status === "passed").length}`;
        $("#eqPager").innerHTML = "";
        $("#eqPagerTop").innerHTML = "";
        $("#eqCountTop").textContent = "";
        $("#eqWatchForm").addEventListener("submit", async (e) => {
            e.preventDefault();
            const plate = plateKey($("#eqWatchPlate").value);
            if (!/^[A-Z]{2}\d{4}[A-Z]{2}$/.test(plate) && !confirm(`«${plate}» не схожий на український номер. Все одно стежити?`)) return;
            if (plate && !WATCH.has(plate)) await toggleStar(plate);
        });
        // хто вже пройшов кордон — сповіщення показано
        const unseen = list.filter((w) => w.status === "passed" && !w.seen).map((w) => w.id);
        if (unseen.length) sbClient.from("echerha_watch").update({ seen: true }).in("id", unseen).then(() => {});
    }

    function renderTrucks(list) {
        list = sortTrucks(list);
        const rows = list.slice(st.page * PAGE, st.page * PAGE + PAGE);
        $("#eqTable").innerHTML =
            `<thead><tr><th class="eq-star-th" title="Обрані">★</th><th>Пункт</th><th>В'їзд</th><th>Тягач</th><th>Причіп</th><th>Кузов</th><th>Перевізник</th><th>Керівник</th></tr></thead><tbody>` +
            (rows.map((r) => `<tr class="${WATCH.has(r.tractor) ? "eq-starred" : ""}">
                <td>${starBtn(r.tractor)}</td>
                <td><b>${esc(cpShort(r.checkpoint))}</b><div class="eq-muted eq-sm">${esc(cpNote(r.checkpoint))}${r.note ? " · " + esc(r.note) : ""}</div></td>
                <td class="eq-nw">${dShort(r.entry_at)}${r.reg_at ? `<div class="eq-muted eq-sm" title="Коли стала в чергу">у черзі з ${dShort(r.reg_at)}</div>` : ""}</td>
                <td class="eq-mono">${esc(r.tractor)}</td>
                <td class="eq-mono">${esc(r.trailer || "—")}${trailerInfo(r)}</td>
                <td>${r.trailer_body ? `<span class="eq-body">${esc(r.trailer_body)}</span>` : `<span class="eq-muted">—</span>`}</td>
                <td>${carrierCell(r)}${checkedHtml(r.edrpou)}${r.is_new ? ` <span class="eq-new">новий</span>` : ""}${r.edrpou ? `<div class="eq-muted eq-sm eq-mono">${esc(r.edrpou)}</div>` : ""}${regionHtml(r.edrpou)}${groupHtml(r.edrpou)}${r.edrpou && !FURA.has(codeKey(r.edrpou)) ? `<div class="eq-add-wrap">${furaCell(r.edrpou, r.carrier, r.trailer_body, `${cpShort(r.checkpoint)}, ${r.tractor}${r.trailer ? "/" + r.trailer : ""}`)}</div>` : ""}</td>
                <td>${esc(r.boss || "—")}</td>
            </tr>`).join("") || `<tr><td colspan="8" class="eq-empty">Нічого не знайдено</td></tr>`) + "</tbody>";
        $("#eqCount").textContent = `Машин: ${list.length.toLocaleString("uk-UA")}`;
        pager(list.length);
    }

    function renderCarriers(list) {
        const by = new Map();
        list.filter((r) => r.edrpou).forEach((r) => {
            const k = codeKey(r.edrpou);
            const c = by.get(k) || { code: r.edrpou, name: r.carrier, boss: r.boss, trucks: [], cps: new Set(), bodies: new Set(), first: r.entry_at, isNew: false };
            c.trucks.push(r.tractor + (r.trailer ? " / " + r.trailer : ""));
            c.cps.add(cpShort(r.checkpoint));
            if (r.trailer_body) c.bodies.add(r.trailer_body);
            if (r.entry_at && (!c.first || r.entry_at < c.first)) c.first = r.entry_at;
            c.isNew ||= r.is_new;
            by.set(k, c);
        });
        const all = [...by.values()].sort((a, b) => b.trucks.length - a.trucks.length || String(a.name).localeCompare(b.name, "uk"));
        const rows = all.slice(st.page * PAGE, st.page * PAGE + PAGE);
        $("#eqTable").innerHTML =
            `<thead><tr><th>Перевізник</th><th>ЄДРПОУ</th><th>Керівник</th><th>Машин</th><th>Пункти</th><th>Найближчий в'їзд</th><th>Кузови</th><th>FURA</th></tr></thead><tbody>` +
            (rows.map((c) => `<tr>
                <td><b>${FURA.get(codeKey(c.code)) ? `<a href="#" data-carrier-card="${esc(FURA.get(codeKey(c.code)).id)}" class="fura-clink" title="Відкрити картку перевізника">${esc(c.name)}</a>` : esc(c.name)}</b>${checkedHtml(c.code)}${c.isNew ? ` <span class="eq-new">новий</span>` : ""}${regionHtml(c.code)}${groupHtml(c.code)}</td>
                <td class="eq-mono">${esc(c.code)}</td>
                <td>${esc(c.boss || "—")}</td>
                <td title="${esc(c.trucks.join("\n"))}"><b>${c.trucks.length}</b><div class="eq-muted eq-sm eq-clip eq-mono">${esc(c.trucks.slice(0, 2).join(", "))}${c.trucks.length > 2 ? "…" : ""}</div></td>
                <td>${[...c.cps].map(esc).join("<br>")}</td>
                <td class="eq-nw">${dShort(c.first)}</td>
                <td>${[...c.bodies].map((b) => `<span class="eq-body">${esc(b)}</span>`).join(" ") || "—"}</td>
                <td>${furaCell(c.code, c.name, [...c.bodies].join(";"), `${[...c.cps].join(", ")}; ${c.trucks.join(", ")}`)}</td>
            </tr>`).join("") || `<tr><td colspan="8" class="eq-empty">Нічого не знайдено</td></tr>`) + "</tbody>";
        $("#eqCount").textContent = `Перевізників: ${all.length.toLocaleString("uk-UA")} · машин: ${list.length.toLocaleString("uk-UA")}`;
        pager(all.length);
    }

    // Час очікування на пункті — як в єЧерзі: скільки чекатиме машина, що стає в чергу зараз
    // (орієнтовний в'їзд останньої машини в черзі мінус «зараз»)
    const plural = (n, one, few, many) => {
        const a = n % 10, b = n % 100;
        return `${n} ${a === 1 && b !== 11 ? one : a >= 2 && a <= 4 && (b < 12 || b > 14) ? few : many}`;
    };
    function waitText(ms) {
        if (ms == null) return "—";
        const m = Math.max(0, Math.round(ms / 60000));
        const d = Math.floor(m / 1440), h = Math.floor((m % 1440) / 60), mm = m % 60;
        const parts = [];
        if (d) parts.push(plural(d, "день", "дні", "днів"));
        if (h) parts.push(plural(h, "година", "години", "годин"));
        if (mm || !parts.length) parts.push(plural(mm, "хвилина", "хвилини", "хвилин"));
        return parts.join(" ");
    }
    // Час очікування для машини, яка стає в чергу зараз.
    // Час в'їзду (слот) є лише в машин зі вкладки «Приготуватися до в'їзду»; решта черги («Черга очікування»)
    // ще без часу. Тому: темп проїзду рахуємо за машинами зі слотами, і додаємо час на тих, хто ще без слоту.
    function waitByCp() {
        const times = {};
        ROWS.forEach((r) => {
            const t = entryTime(r.entry_at)?.getTime();
            if (t) (times[r.checkpoint] = times[r.checkpoint] || []).push(t);
        });
        const now = Date.now();
        const out = {};
        WAIT_EST = {};
        Object.keys(times).forEach((k) => {
            const a = times[k].sort((x, y) => x - y);
            const last = a[a.length - 1];
            let wait = Math.max(0, last - now);
            const cp = CPS.find((c) => c.name === k);
            if (cp && cp.wait_min != null) return; // є офіційний час єЧерги — він нижче
            const inQ = Number(cp?.in_queue) || 0;
            const missing = Math.max(0, inQ - a.length);
            // темп: скільки мс на одну машину (за останніми слотами, щонайменше за 3 год)
            const span = last - a[0];
            if (missing > 0 && a.length >= 5 && span >= 3 * 3600000) {
                const perCar = span / (a.length - 1);
                wait += missing * perCar;
                WAIT_EST[k] = missing;
            }
            out[k] = wait;
        });
        // Офіційний «Час очікування» з єЧерги (програма Черги бере його зі сторінки пункту)
        CPS.forEach((c) => {
            if (c.wait_min == null) return;
            out[c.name] = Number(c.wait_min) * 60000;
            WAIT_EST[c.name] = 0;
            WAIT_OFF[c.name] = true;
        });
        return out;
    }
    let WAIT_EST = {};
    let WAIT_OFF = {};
    const waitCls = (ms) => (ms == null ? "eq-muted" : ms < 12 * 3600000 ? "eq-wait-ok" : ms < 3 * 86400000 ? "eq-wait-mid" : "eq-wait-bad");

    function renderCps(list) {
        const n = {};
        list.forEach((r) => (n[r.checkpoint] = (n[r.checkpoint] || 0) + 1));
        const wait = waitByCp();
        // фільтрів по машинах нема — показуємо кількість, як у єЧерзі
        const rowFilt = !!(st.q || st.ua || st.oblast.length || st.fresh.length || st.bodies.size || st.notInFura || st.isNew || st.starred);
        const cps = CPS.filter((c) => (!st.cps || st.cps.has(c.name)) && pass(st.country, c.country) && pass(st.qtype, c.qtype));
        $("#eqTable").innerHTML =
            `<thead><tr><th>Пункт</th><th>Країна</th><th>Черга</th><th title="Скільки машин з цього пункту проходять ваші фільтри FURA (напр. «лише українські»). Без фільтрів — як у єЧерзі">Машин (за фільтром)</th><th title="«Авто в черзі» зі сторінки єЧерги echerha.gov.ua/workload/truck/1">Усього в черзі</th><th title="«Час очікування» зі сторінки єЧерги echerha.gov.ua/workload/truck/1">Час очікування</th><th>Пройдено</th></tr></thead><tbody>` +
            (cps.map((c) => `<tr class="eq-cprow" data-cp="${esc(c.name)}">
                <td><b>${c.selected ? "★ " : ""}${esc(cpShort(c.name))}</b><div class="eq-muted eq-sm">${esc(cpNote(c.name))}</div></td>
                <td>${esc(c.country || "—")}</td><td>${esc(c.qtype || "—")}</td>
                <td><b>${rowFilt ? n[c.name] || 0 : c.in_queue}</b></td><td>${c.in_queue}</td>
                <td class="eq-wait ${waitCls(wait[c.name])}" title="${WAIT_OFF[c.name] ? "Як показує єЧерга (на момент оновлення)" : WAIT_EST[c.name] ? `Оцінка: ${WAIT_EST[c.name]} машин ще без часу в'їзду — додано час за поточним темпом проїзду` : "За часом в'їзду останньої машини"}">${WAIT_EST[c.name] ? "≈ " : ""}${waitText(wait[c.name])}</td>
                <td class="eq-nw eq-muted">${dShort(c.last_scraped)}</td>
            </tr>`).join("") || `<tr><td colspan="7" class="eq-empty">Немає пунктів</td></tr>`) + "</tbody>";
        $("#eqCount").textContent = `Пунктів: ${cps.length} · натисніть на пункт, щоб побачити його машини`;
        $("#eqPager").innerHTML = "";
        $("#eqPagerTop").innerHTML = "";
        $("#eqCountTop").textContent = "";
    }

    function renderTable() {
        const list = filtered();
        kpis(list);
        if (st.view === "watch") renderWatch();
        else if (st.view === "carriers") renderCarriers(list);
        else if (st.view === "cps") renderCps(list);
        else renderTrucks(list);
    }
    // Закрили картку перевізника (могли змінити фото / тоннаж) — оновлюємо дані FURA
    document.addEventListener("fura-carrier-popup-closed", (e) => {
        const id = String(e.detail?.id || "");
        const mark = (scroll) => {
            // показуємо в списку машину цього перевізника, яку щойно відкривали
            const rows = [...document.querySelectorAll(`#eqTable a.eq-carrier[data-carrier-card="${CSS.escape(id)}"]`)].map((a) => a.closest("tr"));
            document.querySelectorAll("#eqTable tr.carrier-last").forEach((r) => r.classList.remove("carrier-last"));
            rows.forEach((r) => r.classList.add("carrier-last"));
            const tr = rows[0];
            if (!tr || !scroll) return;
            tr.scrollIntoView({ block: "center", behavior: "smooth" });
            rows.forEach((r) => { r.classList.remove("row-flash"); void r.offsetWidth; r.classList.add("row-flash"); });
        };
        mark(true);
        loadFura().then(() => { renderAll(); mark(false); }).catch(() => {});
    });
    // Фільтри згортаються; на кнопці — скільки фільтрів увімкнено
    const FT_KEY = "fura_echerha_filters_open";
    function activeFilters() {
        return (st.cps ? 1 : 0) + st.country.length + st.oblast.length + st.qtype.length + st.fresh.length + st.bodies.size +
            (st.notInFura ? 1 : 0) + (st.isNew ? 1 : 0) + (st.starred ? 1 : 0) + (st.showGone ? 1 : 0) + (st.ua ? 0 : 1) + (st.chk ? 1 : 0);
    }
    function paintFiltersToggle() {
        const n = $("#eqFiltersN");
        if (n) n.textContent = activeFilters() || "";
    }
    (function setupFiltersToggle() {
        const btn = $("#eqFiltersToggle"), box = $("#eqFilters");
        if (!btn || !box) return;
        let open = false;
        try { open = localStorage.getItem(FT_KEY) === "1"; } catch (e) { /* */ }
        const set = (v) => {
            open = v;
            box.classList.toggle("eq-collapsed", !v);
            btn.setAttribute("aria-expanded", v ? "true" : "false");
            try { localStorage.setItem(FT_KEY, v ? "1" : "0"); } catch (e) { /* */ }
        };
        set(open);
        btn.addEventListener("click", () => set(!open));
    })();

    // для фільтра «📍 Регіон / квадрат»: картки FURA машин у черзі (по одній на машину — для лічильників)
    window.furaEqGeoItems = () => (PRE_GEO || ROWS).map((r) => FURA.get(codeKey(r.edrpou))).filter(Boolean);
    window.furaEqRender = () => { st.page = 0; renderAll(); };
    function renderAll() {
        paintChkBar();
        paintFiltersToggle();
        save();
        renderTable();
    }

    /* ---------- «Додати у FURA» ---------- */
    async function addCarrier(btn) {
        const code = btn.dataset.add;
        const name = btn.dataset.name;
        const rows = ROWS.filter((r) => codeKey(r.edrpou) === codeKey(code));
        const boss = rows.find((r) => r.boss)?.boss || "";
        if (!confirm(`Додати у FURA перевізника\n«${name}» (ЄДРПОУ ${code})?`)) return;
        const bodies = [...new Set(rows.map((r) => r.trailer_body).filter(Boolean))].map((b) => b.toUpperCase());
        const today = new Date().toLocaleDateString("uk-UA");
        const notes =
            `Додано з «Черги» ${today}.` +
            (boss ? `\nКерівник: ${boss}` : "") +
            `\nБачили на кордоні: ${[...new Set(rows.map((r) => cpShort(r.checkpoint)))].join(", ")}` +
            `\nМашини: ${rows.map((r) => r.tractor + (r.trailer ? "/" + r.trailer : "")).join(", ")}`;
        btn.disabled = true;
        const { data, error } = await sbClient
            .from("carriers")
            .insert([{ name, edrpou: code, trailer_type: bodies.join("; ") || null, notes, notes_updated_at: new Date().toISOString() }])
            .select("id, name, edrpou");
        if (error || !data?.length) {
            btn.disabled = false;
            alert("Не вдалося додати: " + (error?.message || "немає прав на додавання перевізників"));
            return;
        }
        FURA.set(codeKey(code), { id: data[0].id, name });
        renderTable();
    }

    /* ---------- події ---------- */
    function bind() {
        let t = null;
        $("#eqQ").addEventListener("input", (e) => {
            clearTimeout(t);
            t = setTimeout(() => { st.q = e.target.value; st.page = 0; renderAll(); }, 200);
        });
        $("#eqViews").addEventListener("click", (e) => {
            const b = e.target.closest("button");
            if (!b) return;
            st.view = b.dataset.v;
            st.page = 0;
            document.querySelectorAll("#eqViews button").forEach((x) => x.classList.toggle("active", x === b));
            renderAll();
        });
        bindMulti();
        $("#eqBodies").addEventListener("click", (e) => {
            const b = e.target.closest("button");
            if (!b) return;
            st.bodies.has(b.dataset.b) ? st.bodies.delete(b.dataset.b) : st.bodies.add(b.dataset.b);
            b.classList.toggle("on");
            st.page = 0;
            renderAll();
        });
        [["#eqUa", "ua"], ["#eqNotInFura", "notInFura"], ["#eqNew", "isNew"], ["#eqStarred", "starred"], ["#eqGone", "showGone"]].forEach(([id, k]) =>
            $(id).addEventListener("change", (e) => { st[k] = e.target.checked; st.page = 0; renderAll(); }));
        $("#eqReset").addEventListener("click", () => {
            window.furaGeoReset?.();
            Object.assign(st, { q: "", cps: null, country: [], qtype: [], bodies: new Set(), ua: true, notInFura: false, isNew: false, starred: false, showGone: false, fresh: [], sort: "entry", oblast: [], page: 0, chk: "" });
            fillSelects();
            renderAll();
        });
        $("#eqCpBtn").addEventListener("click", (e) => {
            e.stopPropagation();
            $("#eqCpPanel").classList.toggle("hidden");
        });
        $("#eqCpPanel").addEventListener("click", (e) => { e.stopPropagation(); onCpClick(e); });
        const closeAll = () => document.querySelectorAll(".eq-msel-panel").forEach((p) => p.classList.add("hidden"));
        document.addEventListener("click", closeAll);
        document.addEventListener("keydown", (e) => { if (e.key === "Escape") closeAll(); });
        const onPage = (e) => {
            const b = e.target.closest("[data-p]");
            if (!b || b.disabled) return;
            st.page = +b.dataset.p;
            renderTable();
            document.querySelector(".eq-card").scrollIntoView({ block: "start" });
        };
        $("#eqPager").addEventListener("click", onPage);
        $("#eqPagerTop").addEventListener("click", onPage);
        $("#eqTable").addEventListener("click", (e) => {
            const star = e.target.closest("[data-star]");
            if (star) return toggleStar(star.dataset.star);
            const add = e.target.closest("[data-add]");
            if (add) return addCarrier(add);
            const cp = e.target.closest("[data-cp]");
            if (cp) {
                st.cps = new Set([cp.dataset.cp]);
                st.view = "trucks";
                st.page = 0;
                fillSelects();
                renderAll();
            }
        });
    }

    // Зміни моїх обраних (напр. «пройшла кордон») — одразу оновити список
    function live() {
        sbClient.auth.getSession().then(({ data: { session } }) => {
            if (!session) return;
            sbClient
                .channel("eq-watch-page")
                .on("postgres_changes", { event: "*", schema: "public", table: "echerha_watch", filter: `user_id=eq.${session.user.id}` }, async () => {
                    await loadWatch();
                    renderTable();
                })
                .subscribe();
        });
    }

    // echerha.html?q=AT4287CA (з пошуку вгорі) — показати саме цю машину, без фільтрів, що могли б її сховати
    function focusQuery(q) {
        Object.assign(st, { showGone: true, view: "trucks", q, cps: null, country: [], qtype: [], oblast: [], fresh: [], bodies: new Set(), ua: false, notInFura: false, isNew: false, starred: false, page: 0 });
    }
    return { restore, bind, load, fillSelects, live, focusQuery, setView: (v) => { st.view = v; } };
})();

document.addEventListener("DOMContentLoaded", async () => {
    const {
        data: { session },
    } = await sbClient.auth.getSession();
    if (!session) {
        window.location.href = "login.html";
        return;
    }
    document.body.style.visibility = "visible";
    sbClient.auth.onAuthStateChange((event) => {
        if (event === "SIGNED_OUT") window.location.href = "login.html";
    });
    EQ.restore();
    const v = new URLSearchParams(location.search).get("view");
    if (v) EQ.setView(v);
    const q = new URLSearchParams(location.search).get("q");
    if (q) {
        EQ.focusQuery(q);
        // прибираємо ?q з адреси — після оновлення сторінки пошук знову порожній
        const p = new URLSearchParams(location.search);
        p.delete("q");
        history.replaceState(history.state, "", location.pathname + (p.toString() ? "?" + p : "") + location.hash);
    }
    EQ.fillSelects();
    EQ.bind();
    try {
        await EQ.load();
    } catch (e) {
        console.error(e);
        document.getElementById("eqSync").textContent = "Помилка завантаження: " + (e.message || e);
    }
    EQ.live();
    // дані з Черги приходять раз на ~30 хв — підтягуємо раз на 5 хв
    // раз на 5 хв перевіряємо, чи є нове (вкладка у фоні — не чіпаємо)
    setInterval(() => { if (!document.hidden) EQ.load().catch(() => {}); }, 5 * 60 * 1000);
    document.addEventListener("visibilitychange", () => { if (!document.hidden) EQ.load().catch(() => {}); });
});

/* ================================================================= *
 * FURA — ПІДБІР МАШИН З «ЧЕРГИ» ПІД ЗАПИТ                            *
 * Кнопка «🚚 Машини з черги» в картці запиту (requests.html).        *
 *                                                                    *
 * Кого шукаємо для запиту із завантаженням за кордоном:              *
 *   • машини, що ЩОЙНО ПРОЇХАЛИ кордон (echerha_passed) — з вантажем  *
 *     розвантажаться за 1–3 дні й шукатимуть зворотний вантаж;        *
 *   • машини, що СТОЯТЬ У ЧЕРЗІ зараз (echerha_queue) — виїдуть скоро; *
 *   • порожні черги — їдуть під завантаження.                         *
 * Оцінка: чи встигає до дати завантаження + потрібний кузов +         *
 * чи возить цей напрямок (carrier_routes) + угоди з нами + Telegram.  *
 * Обраних — одним кліком у «AI-агенти» → запит ставки.                *
 * ================================================================= */

(function () {
    const client = typeof sbClient !== "undefined" ? sbClient : null;
    if (!client) return;

    const esc = (s) =>
        String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#039;" })[c]);
    const keyCode = (v) => String(v || "").replace(/\D/g, "").replace(/^0+/, "");
    const DAY = 86400000;
    const isUA = (c) => /^УКРА/i.test(String(c || "").trim());
    const nice = (c) => { const x = String(c || "").toLowerCase().replace(/^польша$/, "польща"); return x.charAt(0).toUpperCase() + x.slice(1); };
    const cpShort = (n) => String(n || "").replace(/\.\s*Товари.*$/i, "").replace(/\s*\((для|Туреччина|≥)[^)]*\)/gi, "").trim();

    /* ---------- Довідники ---------- */

    // Країна завантаження → які виїзди з України ведуть туди (за назвою країни пункту в Черзі)
    // Перший у списку — основний (більше балів).
    const EXITS = {
        // Північ і Балтія — лише через Польщу (через Білорусь / Росію не їздимо)
        "ПОЛЬША": ["польщ"], "ПОЛЬЩА": ["польщ"], "ЛИТВА": ["польщ"], "ЛАТВІЯ": ["польщ"], "ЕСТОНІЯ": ["польщ"],
        "ДАНІЯ": ["польщ"], "ШВЕЦІЯ": ["польщ"], "ФІНЛЯНДІЯ": ["польщ"], "НОРВЕГІЯ": ["польщ"],
        // Західна Європа — Польща, Словаччина, Угорщина
        "НІМЕЧЧИНА": ["польщ", "словач", "угорщ"], "НІДЕРЛАНДИ": ["польщ", "словач", "угорщ"], "БЕЛЬГІЯ": ["польщ", "словач", "угорщ"],
        "ЛЮКСЕМБУРГ": ["польщ", "словач", "угорщ"], "ФРАНЦІЯ": ["польщ", "словач", "угорщ"], "ВЕЛИКОБРИТАНІЯ": ["польщ", "словач", "угорщ"],
        "ІРЛАНДІЯ": ["польщ", "словач", "угорщ"], "ШВЕЙЦАРІЯ": ["польщ", "словач", "угорщ"],
        "ЧЕХІЯ": ["польщ", "словач", "угорщ"], "АВСТРІЯ": ["словач", "угорщ", "польщ"], "СЛОВАЧЧИНА": ["словач", "польщ", "угорщ"],
        // Центр і південь ЄС — ще й через Румунію (Порубне, Дякове)
        "УГОРЩИНА": ["угорщ", "словач", "румун"], "СЛОВЕНІЯ": ["угорщ", "словач", "румун"], "ХОРВАТІЯ": ["угорщ", "словач", "румун"],
        "ІТАЛІЯ": ["угорщ", "словач", "польщ", "румун"], "ІСПАНІЯ": ["угорщ", "польщ", "словач", "румун"], "ПОРТУГАЛІЯ": ["угорщ", "польщ", "словач", "румун"],
        // Балкани — Румунія / Молдова, частково Угорщина (через Сербію)
        "РУМУНІЯ": ["румун", "молдов", "угорщ"], "МОЛДОВА": ["молдов", "румун"], "БОЛГАРІЯ": ["румун", "молдов"],
        "ГРЕЦІЯ": ["румун", "молдов", "угорщ"], "ПІВНІЧНА МАКЕДОНІЯ": ["румун", "молдов", "угорщ"], "МАКЕДОНІЯ": ["румун", "молдов", "угорщ"],
        "СЕРБІЯ": ["угорщ", "румун"], "БОСНІЯ І ГЕРЦЕГОВИНА": ["угорщ", "румун"], "ЧОРНОГОРІЯ": ["угорщ", "румун"], "АЛБАНІЯ": ["румун", "угорщ"],
        // Туреччина, Кавказ, Середня Азія — лише через Румунію / Молдову → Болгарію → Туреччину (без Росії)
        "ТУРЕЧЧИНА": ["румун", "молдов", "турец"],
        "ГРУЗІЯ": ["румун", "молдов", "груз", "турец"], "ВІРМЕНІЯ": ["румун", "молдов", "груз", "турец"], "АЗЕРБАЙДЖАН": ["румун", "молдов", "груз", "турец"],
        "КАЗАХСТАН": ["румун", "молдов", "груз", "турец"], "УЗБЕКИСТАН": ["румун", "молдов", "груз", "турец"], "КИРГИЗСТАН": ["румун", "молдов", "груз", "турец"],
        "ТАДЖИКИСТАН": ["румун", "молдов", "груз", "турец"], "ТУРКМЕНИСТАН": ["румун", "молдов", "груз", "турец"],
        "ІРАН": ["румун", "молдов", "турец"], "ІРАК": ["румун", "молдов", "турец"],
    };

    // Орієнтовно днів від кордону до країни завантаження
    const TRANSIT = {
        "ПОЛЬША": 1, "ПОЛЬЩА": 1, "СЛОВАЧЧИНА": 1, "УГОРЩИНА": 1, "РУМУНІЯ": 1, "МОЛДОВА": 1,
        "ЛИТВА": 2, "ЛАТВІЯ": 2, "ЧЕХІЯ": 2, "НІМЕЧЧИНА": 2, "АВСТРІЯ": 2, "БОЛГАРІЯ": 2, "СЛОВЕНІЯ": 2, "ХОРВАТІЯ": 2,
        "ЕСТОНІЯ": 3, "НІДЕРЛАНДИ": 3, "БЕЛЬГІЯ": 3, "ДАНІЯ": 3, "ФРАНЦІЯ": 3, "ІТАЛІЯ": 3, "ГРЕЦІЯ": 3, "ТУРЕЧЧИНА": 3, "СЕРБІЯ": 2,
        "ІСПАНІЯ": 4, "ВЕЛИКОБРИТАНІЯ": 4, "ШВЕЦІЯ": 3, "ФІНЛЯНДІЯ": 4, "ПОРТУГАЛІЯ": 5,
        "ПІВНІЧНА МАКЕДОНІЯ": 3, "МАКЕДОНІЯ": 3, "ГРУЗІЯ": 5, "ВІРМЕНІЯ": 6, "АЗЕРБАЙДЖАН": 6, "КАЗАХСТАН": 8,
        "УЗБЕКИСТАН": 10, "КИРГИЗСТАН": 11, "ТАДЖИКИСТАН": 11, "ТУРКМЕНИСТАН": 9, "ІРАН": 6, "ІРАК": 6, "НОРВЕГІЯ": 4, "ЛЮКСЕМБУРГ": 3, "ІРЛАНДІЯ": 5,
        "БОСНІЯ І ГЕРЦЕГОВИНА": 3, "ЧОРНОГОРІЯ": 3, "АЛБАНІЯ": 3,
    };
    // Тип транспорту в запиті → кузов у Черзі
    const BODY = {
        "ТЕНТ": ["тент"], "МЕГА": ["тент"], "СЦЕПКА": ["тент"], "РЕФ": ["реф"], "ІЗОТЕРМ": ["реф", "фургон"],
        "ЦІЛЬНОМЕТ": ["фургон"], "КОНТЕЙНЕРОВОЗ": ["контейнеровоз"], "ПЛАТФОРМА": ["платформа"], "АВТОВОЗ": ["автовоз"],
        "ЦИСТЕРНА": ["цистерна"], "САМОСКИД": ["самоскид"], "БОРТОВИЙ": ["бортовий"],
    };
    // Орієнтовні «центри» країн (логістичні хаби) — для перегону від місця розвантаження до завантаження
    const COORD = {
        "ПОЛЬША": [52.0, 19.5], "ПОЛЬЩА": [52.0, 19.5], "НІМЕЧЧИНА": [51.0, 10.0], "НІДЕРЛАНДИ": [52.1, 5.3], "БЕЛЬГІЯ": [50.8, 4.4],
        "ФРАНЦІЯ": [47.0, 2.5], "ІТАЛІЯ": [45.4, 10.0], "ІСПАНІЯ": [40.4, -3.7], "ПОРТУГАЛІЯ": [39.5, -8.0], "АВСТРІЯ": [48.2, 15.0],
        "ЧЕХІЯ": [49.8, 15.5], "СЛОВАЧЧИНА": [48.7, 19.5], "УГОРЩИНА": [47.3, 19.2], "РУМУНІЯ": [45.5, 25.0], "БОЛГАРІЯ": [42.7, 25.0],
        "МОЛДОВА": [47.0, 28.8], "ЛИТВА": [55.0, 24.0], "ЛАТВІЯ": [56.9, 24.6], "ЕСТОНІЯ": [59.0, 25.0], "ДАНІЯ": [55.7, 10.0],
        "ШВЕЦІЯ": [59.0, 15.0], "ФІНЛЯНДІЯ": [61.0, 25.0], "ВЕЛИКОБРИТАНІЯ": [52.5, -1.5], "ШВЕЙЦАРІЯ": [47.0, 8.0], "СЛОВЕНІЯ": [46.0, 14.8],
        "ХОРВАТІЯ": [45.5, 16.0], "СЕРБІЯ": [44.5, 20.5], "ГРЕЦІЯ": [39.0, 22.0], "ПІВНІЧНА МАКЕДОНІЯ": [41.6, 21.7], "МАКЕДОНІЯ": [41.6, 21.7], "ТУРЕЧЧИНА": [40.5, 30.5], "ГРУЗІЯ": [41.7, 44.8], "КАЗАХСТАН": [48.0, 67.0],
        "ВІРМЕНІЯ": [40.2, 44.5], "АЗЕРБАЙДЖАН": [40.4, 49.9],
        "КИРГИЗСТАН": [42.87, 74.6], "УЗБЕКИСТАН": [41.3, 69.2], "ТАДЖИКИСТАН": [38.56, 68.78], "ТУРКМЕНИСТАН": [37.95, 58.38],
        "ІРАН": [35.7, 51.4], "ІРАК": [36.19, 44.0], "НОРВЕГІЯ": [59.9, 10.75], "ЛЮКСЕМБУРГ": [49.6, 6.1], "ІРЛАНДІЯ": [53.3, -6.3],
        "БОСНІЯ І ГЕРЦЕГОВИНА": [43.85, 18.4], "ЧОРНОГОРІЯ": [42.44, 19.26], "АЛБАНІЯ": [41.33, 19.82],
    };
    const KM_PER_DAY = 650;
    function distKm(a, b) {
        if (!a || !b) return null;
        const R = 6371, rad = Math.PI / 180;
        const dLat = (b[0] - a[0]) * rad, dLon = (b[1] - a[1]) * rad;
        const h = Math.sin(dLat / 2) ** 2 + Math.cos(a[0] * rad) * Math.cos(b[0] * rad) * Math.sin(dLon / 2) ** 2;
        return 2 * R * Math.asin(Math.sqrt(h)) * 1.25; // ×1.25 — дорогами, а не по прямій
    }
    // Кирилиця, схожа на латиницю → латиниця; без пробілів і дефісів (номери в Черзі й у митниці пишуть по-різному)
    const LOOK = { А: "A", В: "B", Е: "E", І: "I", К: "K", М: "M", Н: "H", О: "O", Р: "P", С: "C", Т: "T", Х: "X", У: "Y" };
    const normPlate = (v) => String(v || "").toUpperCase().replace(/[АВЕІКМНОРСТХУ]/g, (c) => LOOK[c]).replace(/[^A-Z0-9]/g, "");
    // «Ягодин – Дорогуськ (для …)» → «ягодин»; «Рава-Руська – Хребенне» → «рава»
    const cpKey = (n) => String(n || "").toLowerCase().replace(/^пункт пропуску\s+/, "").split(/[\s–—-]+/)[0] || "";
    const countryOfExit = (queueCountry) => String(queueCountry || "").toLowerCase();
    // «Бухарест (3), Констанца» → [[Бухарест,3],[Констанца,1]]
    function counts(txt) {
        return String(txt || "")
            .split(/,\s*(?![^()]*\))/)
            .map((x) => x.trim())
            .filter(Boolean)
            .map((x) => {
                const m = x.match(/^(.*?)\s*\((\d+)\)$/);
                return [(m ? m[1] : x).trim(), m ? Number(m[2]) : 1];
            });
    }
    const simple = (t) => String(t || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-zа-яіїєґ0-9]/g, "");

    const BAD_OUTCOMES = /немає такого причепу|не відповів|не працює|відмов|не наш|шахра|не возить/i;

    /* ---------- Дати ---------- */

    function parseWhen(v) {
        const s = String(v || "").trim();
        let m = s.match(/^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{1,2}):(\d{2}))?/);
        if (m) return new Date(+m[1], +m[2] - 1, +m[3], +(m[4] || 12), +(m[5] || 0));
        m = s.match(/^(\d{1,2})\.(\d{1,2})(?:\.(\d{2,4}))?(?:\s+(\d{1,2}):(\d{2}))?/);
        if (m) {
            const now = new Date();
            let y = m[3] ? +(m[3].length === 2 ? "20" + m[3] : m[3]) : now.getFullYear();
            const d = new Date(y, +m[2] - 1, +m[1], +(m[4] || 12), +(m[5] || 0));
            if (!m[3] && d - now > 200 * DAY) d.setFullYear(y - 1);
            return d;
        }
        const t = Date.parse(s);
        return isNaN(t) ? null : new Date(t);
    }
    const dayStart = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
    const fmtDay = (d) => (d ? d.toLocaleDateString("uk-UA", { day: "2-digit", month: "2-digit" }) : "—");
    const fmtDT = (d) => (d ? d.toLocaleString("uk-UA", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }) : "—");

    /* ---------- Що шукати для запиту ---------- */

    function splitTypes(v) {
        return String(v || "").split(/[;,]/).map((x) => x.trim().toUpperCase()).filter(Boolean);
    }

    function paramsOf(r) {
        const load = String(r.load_country || "").trim().toUpperCase();
        const unload = String(r.unload_country || "").trim().toUpperCase();
        const abroadLoad = load && !isUA(load);
        const bodies = [...new Set(splitTypes(r.transport_type).flatMap((t) => BODY[t] || []))];
        const from = r.desired_date ? dayStart(new Date(r.desired_date + "T00:00:00")) : dayStart(new Date());
        const to = r.desired_date_to ? dayStart(new Date(r.desired_date_to + "T00:00:00")) : new Date(from.getTime() + 2 * DAY);
        return {
            r, load, unload, abroadLoad, bodies,
            exits: EXITS[load] || [],
            transit: TRANSIT[load] ?? 2,
            from, to,
            importLike: abroadLoad && isUA(unload),
            exportLike: isUA(load) && !!unload && !isUA(unload),
        };
    }

    function buttonHtml(r) {
        const p = paramsOf(r);
        if (!p.abroadLoad) return ""; // для експорту з України черга на виїзд не допоможе — є «Підібрати перевізників»
        return `<button type="button" class="btn-match btn-qmatch" data-qmatch="${esc(r.id)}" title="Машини, які зараз виїжджають або щойно виїхали з України в бік завантаження">🚚 Машини з черги</button>`;
    }

    /* ---------- Дані ---------- */

    async function pageAll(build, max = 15000) {
        const rows = [];
        for (let from = 0; from < max; from += 1000) {
            const { data, error } = await build().range(from, from + 999);
            if (error) return { data: rows, error };
            rows.push(...(data || []));
            if (!data || data.length < 1000) break;
        }
        return { data: rows, error: null };
    }

    const COLS = "tractor, trailer, checkpoint, country, qtype, carrier, edrpou, boss, trailer_body, trailer_model, ua, entry_at";

    function applyFilters(q, p, opt) {
        q = q.not("edrpou", "is", null);
        if (opt.onlyUa) q = q.eq("ua", true);
        if (p.exits.length) q = q.or(p.exits.map((x) => `country.ilike.*${x}*`).join(","));
        if (opt.bodies.length) q = q.or(opt.bodies.map((b) => `trailer_body.ilike.*${b}*`).join(","));
        return q;
    }

    async function loadTrucks(p, opt) {
        const since = new Date(Date.now() - opt.passedHours * 3600000).toISOString();
        const [queue, passed] = await Promise.all([
            pageAll(() => applyFilters(client.from("echerha_queue").select(COLS), p, opt).order("id")),
            pageAll(() => applyFilters(client.from("echerha_passed").select(COLS + ", passed_at"), p, opt).gte("passed_at", since).order("passed_at", { ascending: false })),
        ]);
        const passedMissing = passed.error && /echerha_passed/.test(passed.error.message || "");
        return {
            queue: queue.data,
            passed: passedMissing ? [] : passed.data,
            error: queue.error ? queue.error.message : passed.error && !passedMissing ? passed.error.message : null,
            passedMissing,
        };
    }

    async function inChunks(codes, fn) {
        const out = [];
        for (let i = 0; i < codes.length; i += 150) out.push(...((await fn(codes.slice(i, i + 150))) || []));
        return out;
    }
    const codeForms = (codes) => [...new Set(codes.flatMap((c) => [c, c.padStart(8, "0")]))];

    async function loadContext(codes, p) {
        const forms = codeForms(codes);
        const [carriers, routes, deals] = await Promise.all([
            inChunks(forms, async (part) => (await client.from("carriers")
                .select("id, name, edrpou, phone_1, phone_2, contact_person_1, contact_person_2, region_ukr, city, profile_url, tg_chat_id, rating, trailer_type, match_hidden_reason, match_hidden_until")
                .in("edrpou", part)).data),
            p.importLike || p.back
                ? inChunks(forms, async (part) => (await client.from("carrier_routes")
                      .select("edrpou, records, trucks, month").eq("direction", p.back ? "Експорт" : "Імпорт").eq("country", p.back ? p.unload : p.load).in("edrpou", part)).data)
                : Promise.resolve([]),
            client.from("deals").select("carrier_id, carrier_edrpou").limit(10000).then((r) => r.data || []),
        ]);
        // Куди перевізник возить ЕКСПОРТ (митні дані) — щоб передбачити, де розвантажиться машина з вантажем
        let exportRoutes = await inChunks(forms, async (part) => (await client.from("carrier_routes")
            .select("edrpou, country, records, border, borders, cities, plates").eq("direction", "Експорт").in("edrpou", part)).data);
        if (!exportRoutes.length) {
            // старі дані без колонок міст/кордонів
            exportRoutes = await inChunks(forms, async (part) => (await client.from("carrier_routes")
                .select("edrpou, country, records, border, plates").eq("direction", "Експорт").in("edrpou", part)).data);
        }
        const ids = (carriers || []).map((c) => String(c.id));
        const since = new Date(Date.now() - 60 * DAY).toISOString();
        const feedback = ids.length
            ? await inChunks(ids, async (part) => (await client.from("carrier_feedback")
                  .select("carrier_id, outcome, created_at").in("carrier_id", part).gte("created_at", since)).data)
            : [];
        return { carriers: carriers || [], routes: routes || [], deals, feedback, exportRoutes: exportRoutes || [] };
    }



    /* ---------- Термін рейсу так само, як у «Карті маршруту» запиту (route-map.js) ----------
     * Рух за нормами праці водія (ЄС 561/2006) + черги на кордонах поза ЄС (3–12 год; з Україною — 6–36 год)
     * + розвантаження/розмитнення 48 год + завантаження 48 год. Кілометри — по прямій між точками маршруту ×1,2
     * (без платного маршрутизатора: машин у «Черзі» тисячі). */
    // Плануємо БЕЗ максимумів: 9 год за кермом на добу (без «двічі по 10») і повний відпочинок 11 год (без скорочених 9) —
    // так, як реально їде водій, а не «на межі закону»
    function driverTotal(driveMin) {
        const DAY = 540, DAY_EXT = 540, WEEK = 56 * 60, FORTNIGHT = 90 * 60;
        let rem = Math.round(driveMin), total = 0, week = 0, prevWeek = 0, ext = 0, reduced = 0, days = 0, guard = 0;
        const weeklyRest = () => { total += 2700; prevWeek = week; week = 0; ext = 2; reduced = 3; days = 0; };
        while (rem > 0 && guard++ < 200) {
            const cap = Math.min(WEEK, FORTNIGHT - prevWeek) - week;
            if (cap <= 0) { weeklyRest(); continue; }
            const lim = rem > DAY && ext > 0 ? DAY_EXT : DAY;
            const d = Math.min(rem, lim, cap);
            if (d > DAY) ext--;
            total += d + Math.floor((d - 1) / 270) * 45;
            rem -= d; week += d; days++;
            if (rem <= 0) break;
            if (days >= 6 || Math.min(WEEK, FORTNIGHT - prevWeek) - week <= 0) weeklyRest();
            else { total += reduced > 0 ? 540 : 660; if (reduced > 0) reduced--; }
        }
        return total;
    }
    // Пункти пропуску на виїзді з України (координати)
    const CP_COORD = [
        [/ягодин/, [51.24, 23.81]], [/устилуг/, [50.86, 24.16]], [/рава/, [50.25, 23.62]], [/грушів|грушев/, [50.0, 23.05]], [/краковец/, [49.95, 23.13]],
        [/шегин/, [49.8, 22.96]], [/смільниц|смольниц/, [49.32, 22.6]], [/ужгород/, [48.6, 22.27]], [/малий березн/, [48.88, 22.48]],
        [/чоп|тиса/, [48.43, 22.2]], [/лужанк|косин/, [48.27, 22.45]], [/вилок/, [48.1, 22.83]], [/дякове/, [48.07, 23.03]], [/солотвин/, [47.95, 23.86]],
        [/порубн/, [48.06, 25.98]], [/дяківц|дьяківц/, [48.05, 26.03]], [/мамалиг/, [48.25, 26.6]], [/росошан|кельменц|ларга/, [48.35, 27.0]],
        [/могил/, [48.45, 27.8]], [/бронниц/, [48.4, 28.0]], [/велика косниц/, [47.9, 29.1]], [/кучурган/, [46.75, 29.95]], [/паланк|маяки/, [46.4, 30.2]],
        [/старокозач/, [46.32, 29.67]], [/табак|мирнопіл/, [45.8, 28.6]], [/рені/, [45.45, 28.28]], [/орлівк|ісакча/, [45.3, 28.45]],
    ];
    const EXIT_COORD = { польщ: [50.2, 23.6], словач: [48.6, 22.3], угорщ: [48.4, 22.2], румун: [48.06, 25.98], молдов: [46.4, 30.2] };
    function cpCoord(t) {
        const n = String(t.checkpoint || "").toLowerCase();
        const hit = CP_COORD.find(([re]) => re.test(n));
        if (hit) return hit[1];
        const c = countryOfExit(t.country);
        const k = Object.keys(EXIT_COORD).find((e) => c.includes(e));
        return k ? EXIT_COORD[k] : [49.0, 24.0];
    }
    // Через що їдуть поза ЄС: проміжні точки і кордони з чергою (крім українського — він уже в «Черзі»)
    const ISTANBUL = [41.0, 28.9], SARP = [41.52, 41.55], KAPIKULE = [41.72, 26.36];
    const VIA = {
        "ТУРЕЧЧИНА": { pts: [KAPIKULE], borders: ["Болгарія → Туреччина"] },
        "ГРУЗІЯ": { pts: [KAPIKULE, ISTANBUL, SARP], borders: ["Болгарія → Туреччина", "Туреччина → Грузія"] },
        "ВІРМЕНІЯ": { pts: [KAPIKULE, ISTANBUL, SARP, [41.7, 44.8]], borders: ["Болгарія → Туреччина", "Туреччина → Грузія", "Грузія → Вірменія"] },
        "АЗЕРБАЙДЖАН": { pts: [KAPIKULE, ISTANBUL, SARP, [41.7, 44.8]], borders: ["Болгарія → Туреччина", "Туреччина → Грузія", "Грузія → Азербайджан"] },
        "КАЗАХСТАН": { pts: [KAPIKULE, ISTANBUL, SARP, [41.7, 44.8], [40.4, 49.9]], borders: ["Болгарія → Туреччина", "Туреччина → Грузія", "Грузія → Азербайджан", "пором Баку → Актау"] },
        "УЗБЕКИСТАН": { pts: [KAPIKULE, ISTANBUL, SARP, [41.7, 44.8], [40.4, 49.9], [43.65, 51.2]], borders: ["Болгарія → Туреччина", "Туреччина → Грузія", "Грузія → Азербайджан", "пором Баку → Актау", "Казахстан → Узбекистан"] },
        "КИРГИЗСТАН": { pts: [KAPIKULE, ISTANBUL, SARP, [41.7, 44.8], [40.4, 49.9], [43.65, 51.2]], borders: ["Болгарія → Туреччина", "Туреччина → Грузія", "Грузія → Азербайджан", "пором Баку → Актау", "Казахстан → Киргизстан"] },
        "ТАДЖИКИСТАН": { pts: [KAPIKULE, ISTANBUL, SARP, [41.7, 44.8], [40.4, 49.9], [43.65, 51.2]], borders: ["Болгарія → Туреччина", "Туреччина → Грузія", "Грузія → Азербайджан", "пором Баку → Актау", "Казахстан → Узбекистан", "Узбекистан → Таджикистан"] },
        "ТУРКМЕНИСТАН": { pts: [KAPIKULE, ISTANBUL, SARP, [41.7, 44.8], [40.4, 49.9]], borders: ["Болгарія → Туреччина", "Туреччина → Грузія", "Грузія → Азербайджан", "пором Баку → Туркменбаші"] },
        "ІРАН": { pts: [KAPIKULE, ISTANBUL, [39.42, 44.4]], borders: ["Болгарія → Туреччина", "Туреччина → Іран"] },
        "ІРАК": { pts: [KAPIKULE, ISTANBUL, [37.15, 42.6]], borders: ["Болгарія → Туреччина", "Туреччина → Ірак"] },
        "БОСНІЯ І ГЕРЦЕГОВИНА": { pts: [], borders: ["ЄС → Боснія"] }, "ЧОРНОГОРІЯ": { pts: [], borders: ["Сербія → Чорногорія"] }, "АЛБАНІЯ": { pts: [], borders: ["ЄС → Албанія"] },
        "ІРЛАНДІЯ": { pts: [[51.0, 1.9]], borders: ["ЄС → Велика Британія", "пором до Ірландії"] }, "НОРВЕГІЯ": { pts: [], borders: ["Швеція → Норвегія"] },
        "МОЛДОВА": { pts: [], borders: ["Румунія → Молдова"] },
        "СЕРБІЯ": { pts: [], borders: ["ЄС → Сербія"] },
        "ПІВНІЧНА МАКЕДОНІЯ": { pts: [], borders: ["Болгарія → Македонія"] }, "МАКЕДОНІЯ": { pts: [], borders: ["Болгарія → Македонія"] },
        "ШВЕЙЦАРІЯ": { pts: [], borders: ["ЄС → Швейцарія"] }, "ВЕЛИКОБРИТАНІЯ": { pts: [[51.0, 1.9]], borders: ["ЄС → Велика Британія"] },
    };
    // 9 год за кермом на добу (ЄС 561/2006) × ~62 км/год у середньому (міста, гори, ремонти) ≈ 560 км на добу —
    // так і планують рейси на практиці (500–600 км/добу на одного водія)
    const AVG_KMH = 62;
    const ROAD = 1.35;  // по прямій → дорогами (Балкани, гори, об'їзди)
    const H = 60;
    // Повний план рейсу машини t у країну country
    // Одна країна — одна назва (митні дані й картки пишуть по-різному)
    const CANON = { "ПОЛЬША": "ПОЛЬЩА", "ТУРКМЕНІСТАН": "ТУРКМЕНИСТАН", "КИРГИЗІЯ": "КИРГИЗСТАН", "КИРГИЗІЯ (КИРГИЗСТАН)": "КИРГИЗСТАН", "ЧЕСЬКА РЕСПУБЛІКА": "ЧЕХІЯ", "МАКЕДОНІЯ": "ПІВНІЧНА МАКЕДОНІЯ", "БОСНІЯ": "БОСНІЯ І ГЕРЦЕГОВИНА", "ГОЛЛАНДІЯ": "НІДЕРЛАНДИ", "МОЛДОВА, РЕСПУБЛІКА": "МОЛДОВА" };
    const canon = (c) => { const x = String(c || "").trim().toUpperCase().replace(/\s+/g, " "); return CANON[x] || x; };
    const PORUBNE = [48.06, 25.98];
    function tripPlan(t, country) {
        const C = canon(country);
        const dest = COORD[C];
        if (!dest) return null;
        const via = VIA[C] || { pts: [], borders: [] };
        const exitC = countryOfExit(t.country);
        // Черга не на виїзді з України, а далі по маршруту (напр. Туреччина → Грузія, Сарп): машина вже там —
        // туди рахуємо від того кордону, а назад — увесь шлях до України
        const atSarp = /груз/.test(exitC) && !/україн/.test(exitC);
        const atTurkey = !atSarp && /турец|туреч/.test(exitC) && !/україн/.test(exitC);
        let start = cpCoord(t), outPts = via.pts, outBorders = via.borders;
        if (atSarp || atTurkey) {
            const key = atSarp ? SARP : KAPIKULE;
            start = atSarp ? SARP : KAPIKULE;
            const i = via.pts.indexOf(key);
            outPts = i >= 0 ? via.pts.slice(i + 1) : [];
            const bi = via.borders.findIndex((x) => (atSarp ? /Туреччина → Грузія/ : /Болгарія → Туреччина/).test(x));
            outBorders = bi >= 0 ? via.borders.slice(bi + 1) : via.borders;
        }
        const factor = via.pts.length ? 1.17 : ROAD;
        const kmOf = (pts) => { let k = 0; for (let i = 1; i < pts.length; i++) k += (distKm(pts[i - 1], pts[i]) / 1.25) * factor; return Math.round(k); };
        const km = kmOf([start, ...outPts, dest]);
        // назад — завжди до України (до Порубного / того пункту, звідки виїхав)
        const home = atSarp || atTurkey ? PORUBNE : start;
        const kmBack = kmOf([dest, ...[...via.pts].reverse(), home]);
        const driveMin = (km / AVG_KMH) * 60;
        // РАХУЄМО ДНЯМИ, з запасом — так, як планує логіст (приклад: Порубне → Греція, перетин 10.12):
        //   дорога 3 дні → там 13.12 → розмитнення й розвантаження 2 дні → вільний там 15.12
        //   → завантаження й затаможка 2 дні → виїжджає 17.12 → дорога назад 3 дні → на Порубному 20.12
        //   → перетин 1 день → в Україні 21.12 → 1 день до митниці + 2 дні розмитнення й розвантаження → вільний 24.12
        // Плануємо з запасом, по максимуму: ~500 км на добу на одного водія
        const KM_DAY = 500;
        const borderDays = outBorders.length, borderDaysBack = via.borders.length;
        // дорога днями: км / 500 + по пів дня на кожен кордон поза ЄС, округлено вгору;
        // тижневий відпочинок (двохдобовий відстій, 45 год) після кожних 6 діб за кермом — +2 дні
        // окремо й прозоро: дні за кермом = ↑(км / 500); кожен кордон поза ЄС = 1 день; відстій 2 дні — якщо за кермом більше 6 діб
        const daysFor = (k, nb) => {
            const drive = Math.max(1, Math.ceil(k / KM_DAY));
            const border = nb; // кожен кордон поза ЄС — цілий день
            const rest = Math.floor((drive - 1) / 6) * 2;
            return { drive, border, rest, all: drive + border + rest };
        };
        const out = daysFor(km, borderDays), bk = daysFor(kmBack, borderDaysBack);
        const roadDays = out.drive, restDays = out.rest, driveDays = out.all, driveDaysBack = bk.all;
        const crossed = t.passed_at ? new Date(t.passed_at) : parseWhen(t.entry_at) || new Date();
        const day0 = dayStart(crossed);
        const addDays = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
        // Митниця не працює в суботу й неділю: розмитнення / розвантаження / завантаження — лише в робочі дні,
        // починаючи з наступного робочого дня після приїзду. n-й робочий день після дати d:
        const workDay = (d, n) => { let x = d, k = 0; while (k < n) { x = addDays(x, 1); const w = x.getDay(); if (w !== 0 && w !== 6) k++; } return x; };
        const reg = t.reg_at ? parseWhen(t.reg_at) : null;
        const queueDays = reg && crossed > reg ? Math.max(0, Math.round((dayStart(crossed) - dayStart(reg)) / DAY)) : null;
        const arrive = addDays(day0, driveDays);          // там (увечері)
        const freeThere = workDay(arrive, 2);              // розмитнення + розвантаження: 2 робочі дні
        const depart = workDay(freeThere, 2);              // завантаження + замитнення: 2 робочі дні
        const atBorder = addDays(depart, driveDaysBack);   // дорога назад (до кордону України)
        const back = addDays(atBorder, 1);                 // перетин кордону з Україною — 1 день
        const free = workDay(addDays(back, 1), 2);         // 1 день до митниці + розмитнення й розвантаження 2 робочі дні
        const weekend = (a, b) => { let n = 0; for (let x = addDays(a, 1); x <= b; x = addDays(x, 1)) if (x.getDay() === 0 || x.getDay() === 6) n++; return n; };
        return {
            km, kmBack, driveMin: Math.round(driveMin), borders: outBorders, bordersBack: via.borders, startedAbroad: atSarp || atTurkey,
            arrive, arriveMax: arrive, back, backMax: back, freeThere, depart, atBorder, free,
            days: { drive: driveDays, wheel: out.drive, bDays: out.border, wheelBack: bk.drive, bDaysBack: bk.border, driveBack: driveDaysBack, restBack: bk.rest, road: roadDays, rest: restDays, borders: borderDays, bordersBack: borderDaysBack, queue: queueDays, kmDay: KM_DAY,
                wkThere: weekend(arrive, depart), wkUa: weekend(addDays(back, 1), free) },
        };
    }

    /* ---------- Прогноз рейсу машини з черги: куди їде, коли там, коли назад в Україні ---------- */
    function expRow(r) {
        return {
            country: canon(r.country), // одна країна — одна назва
            records: r.records || 1,
            borders: (counts(r.borders).map(([b]) => cpKey(b)).concat(r.border ? [cpKey(r.border)] : [])),
            cities: counts(r.cities),
            plates: new Set(String(r.plates || "").split(/[,;]\s*/).map(normPlate).filter(Boolean)),
        };
    }
    // rows — експортні рейси перевізника (митні дані, expRow); t — машина з черги
    function predictFrom(rows, t) {
        const plate = normPlate(t.tractor), cp = cpKey(t.checkpoint), exitC = countryOfExit(t.country);
        const w = new Map();
        let own = false;
        // Країни, куди цей виїзд НЕ веде (з Порубного в Польщу, з Ягодина в Румунію), — прибираємо зовсім,
        // якщо є хоч одна країна, куди він веде
        const fits = (r) => { const ex = EXITS[r.country]; return !ex || !exitC || ex.some((e) => exitC.includes(e)); };
        if (rows.some(fits)) rows = rows.filter(fits);
        for (const r of rows) {
            let x = r.records;
            if (plate && r.plates.has(plate)) { x *= 4; own = true; }
            if (cp && r.borders.includes(cp)) x *= 2;
            const ex = EXITS[r.country];
            if (ex && exitC && !ex.some((e) => exitC.includes(e))) x *= 0.15; // лише коли інших варіантів немає
            const a = w.get(r.country) || { w: 0, cities: new Map() };
            a.w += x;
            r.cities.forEach(([c, n]) => a.cities.set(c, (a.cities.get(c) || 0) + n));
            w.set(r.country, a);
        }
        const total = [...w.values()].reduce((s, a) => s + a.w, 0);
        const sorted = [...w.entries()].sort((x, y) => y[1].w - x[1].w);
        const [country, a] = sorted[0];
        const cities = [...a.cities.entries()].sort((x, y) => y[1] - x[1]).slice(0, 3).map(([c]) => c);
        const alt = sorted.slice(1, 3).filter(([, b]) => total && b.w / total >= 0.12).map(([c]) => c);
        // усі варіанти з імовірністю та містами — для розділу «Прогноз»
        const probs = sorted.map(([c, b]) => ({ country: c, p: total ? b.w / total : 0, cities: [...b.cities.entries()].sort((x, y) => y[1] - x[1]).slice(0, 12).map(([n]) => n) }));
        // trips — на скількох митних рейсах перевізника тримається прогноз (для чесного пояснення в Радарі)
        return { country, conf: total ? a.w / total : 0, cities, own, alt, probs, src: "customs", trips: rows.reduce((s, r) => s + (Number(r.records) || 0), 0) };
    }
    // Запасний варіант — напрямки з картки перевізника («ГРУЗІЯ;ГРЕЦІЯ - Арта, Салоніки;…»), лише ті, куди веде цей виїзд
    function predictFromCard(destStr, t) {
        const exitC = countryOfExit(t.country);
        const list = String(destStr || "").split(";").map((x) => {
            const i = x.indexOf("-");
            return { country: canon(i >= 0 ? x.slice(0, i) : x), cities: (i >= 0 ? x.slice(i + 1) : "").split(",").map((c) => c.trim()).filter(Boolean) };
        }).filter((x) => x.country && !isUA(x.country));
        const ok = list.filter((x) => { const ex = EXITS[x.country]; return !ex || !exitC || ex.some((e) => exitC.includes(e)); });
        if (!ok.length) return null;
        return { country: ok[0].country, conf: 1 / ok.length, cities: ok[0].cities.slice(0, 3), own: false, alt: ok.slice(1, 3).map((x) => x.country),
            probs: ok.map((x) => ({ country: x.country, p: 1 / ok.length, cities: x.cities.slice(0, 12) })), src: "card" };
    }
    // Повний прогноз: country — куди; arrive — орієнтовно там; back — орієнтовно знову в Україні (на кордоні)
    // Етап 6: розібрані митні рейси перевізника — один раз на список (у Радарі тисячі машин одного перевізника)
    const EXP_MEMO = new WeakMap(), PRED_MEMO = new WeakMap();
    const expRows = (list) => { if (!list || !list.length) return []; let v = EXP_MEMO.get(list); if (!v) { v = list.map(expRow); EXP_MEMO.set(list, v); } return v; };
    function tripForecast(t, exportRows, destStr) {
        const rows = expRows(exportRows);
        let pred = null;
        if (rows.length) {
            // однаковий результат для машин одного перевізника з тим самим виїздом і тими самими «своїми» рейсами
            const plate = normPlate(t.tractor);
            const key = cpKey(t.checkpoint) + "|" + countryOfExit(t.country) + "|" + rows.map((r) => (plate && r.plates.has(plate) ? 1 : 0)).join("");
            let memo = PRED_MEMO.get(rows);
            if (!memo) { memo = new Map(); PRED_MEMO.set(rows, memo); }
            if (memo.has(key)) pred = memo.get(key);
            else { pred = predictFrom(rows, t); memo.set(key, pred); }
        }
        pred = pred || predictFromCard(destStr, t);
        if (!pred) return null;
        const crossed = t.passed_at ? new Date(t.passed_at) : parseWhen(t.entry_at) || new Date();
        const T = TRANSIT[pred.country] ?? 3;
        const empty = /порожн/i.test(t.qtype || "");
        const plan = tripPlan(t, pred.country);
        // без координат країни — як раніше: дорога в днях + ~2 дні
        const arrive = plan ? plan.arrive : dayStart(new Date(crossed.getTime() + T * DAY));
        const back = plan ? plan.back : dayStart(new Date(crossed.getTime() + (2 * T + 2) * DAY));
        return { ...pred, crossed, arrive, back, arriveMax: plan?.arriveMax || arrive, backMax: plan?.backMax || back, freeThere: plan?.freeThere || arrive, free: plan?.free || back, plan, T, empty };
    }

    /* ---------- Оцінка ---------- */

    function rank(trucks, ctx, p) {
        const carriers = new Map(ctx.carriers.map((c) => [keyCode(c.edrpou), c]));
        const lane = new Map();
        ctx.routes.forEach((r) => {
            const k = keyCode(r.edrpou);
            lane.set(k, (lane.get(k) || 0) + (r.records || 0));
        });
        const deals = new Map();
        ctx.deals.forEach((d) => {
            const k = d.carrier_id ? "id:" + d.carrier_id : d.carrier_edrpou ? "code:" + keyCode(d.carrier_edrpou) : null;
            if (k) deals.set(k, (deals.get(k) || 0) + 1);
        });
        const bad = new Map();
        ctx.feedback.forEach((f) => {
            if (BAD_OUTCOMES.test(f.outcome || "")) bad.set(String(f.carrier_id), (bad.get(String(f.carrier_id)) || 0) + 1);
        });
        const today = dayStart(new Date());

        // Експортна історія перевізника: країна → вага, міста, кордони, номери тягачів
        const exp = new Map();
        (ctx.exportRoutes || []).forEach((r) => {
            const k = keyCode(r.edrpou);
            const list = exp.get(k) || [];
            list.push(expRow(r));
            exp.set(k, list);
        });
        const loadCity = simple(String((p.r || current?.r)?.load_address || "").split(/[,(]/)[0]);

        // Куди, ймовірно, їде машина з вантажем: її власні рейси > рейси перевізника через цей кордон > усі рейси перевізника
        function predict(t) {
            const rows = exp.get(keyCode(t.edrpou)) || [];
            return rows.length ? predictFrom(rows, t) : null;
        }

        // Кожна машина: коли орієнтовно зможе бути на завантаженні
        const scored = trucks.map((t) => {
            const crossed = t.passed_at ? new Date(t.passed_at) : parseWhen(t.entry_at) || new Date();
            const loaded = !/порожн/i.test(t.qtype || "");
            const dest = loaded ? predict(t) : null;
            let days = p.transit + (loaded ? 1 : 0), repoKm = null, sameCountry = false, cityHit = null;
            const same = (a, b) => a === b || ([a, b].includes("ПОЛЬЩА") && [a, b].includes("ПОЛЬША"));
            if (p.back) {
                // Експорт: машина поїхала з вантажем у країну розвантаження нашого запиту → туди + розвантаження + назад до кордону
                if (!dest || !same(dest.country, p.unload)) return null;
                const T = TRANSIT[p.unload] ?? p.transit;
                const plan = tripPlan(t, p.unload);
                // як у «Карті маршруту»: норми водія + черги + розвантаження/завантаження (середина діапазону)
                days = plan ? (plan.free - dayStart(crossed)) / DAY : T + 1 + T + 1; // вільний в Україні після розвантаження
                sameCountry = true;
            } else if (dest) {
                repoKm = dest.country === p.load || (dest.country === "ПОЛЬЩА" && p.load === "ПОЛЬША") ? 0 : distKm(COORD[dest.country], COORD[p.load]);
                sameCountry = repoKm === 0;
                const toDest = TRANSIT[dest.country] ?? p.transit;
                if (repoKm !== null) days = toDest + 1 + Math.ceil(repoKm / KM_PER_DAY);
                if (loadCity.length >= 4) cityHit = dest.cities.find((c) => { const sc = simple(c); return sc.length >= 4 && (sc.includes(loadCity) || loadCity.includes(sc)); }) || null;
            }
            const avail = dayStart(new Date(crossed.getTime() + days * DAY));
            if (p.back && avail < today - 2 * DAY) return null; // уже давно повернувся — можливо, вже в новому рейсі
            const ready = avail < today ? today : avail;
            const off = ready < p.from ? Math.round((p.from - ready) / DAY) : ready > p.to ? Math.round((ready - p.to) / DAY) : 0;
            const late = ready > p.to;
            const country = String(t.country || "").toLowerCase();
            const exitIdx = p.exits.findIndex((x) => country.includes(x));
            let s = late ? Math.max(0, 40 - off * 18) : Math.max(0, 40 - off * 8); // запізнення гірше, ніж «зарано»
            if (exitIdx === 0) s += 10;
            else if (exitIdx > 0) s += 4;
            if (loaded) s += 8; // зворотний вантаж — перевізник візьме дешевше
            if (dest && repoKm !== null) {
                const near = sameCountry ? 15 : repoKm < 450 ? 9 : repoKm < 900 ? 4 : repoKm > 1600 ? -6 : 0;
                s += near * Math.min(1, 0.4 + dest.conf); // впевненість прогнозу
                if (cityHit) s += 6;
            }
            return { t, crossed, loaded, ready, off, late, passed: !!t.passed_at, s, dest, repoKm, sameCountry, cityHit, back: !!p.back };
        }).filter(Boolean);

        // Групуємо за перевізником: найкраща машина + скільки ще
        const by = new Map();
        for (const x of scored) {
            const k = keyCode(x.t.edrpou);
            if (!k) continue;
            const g = by.get(k) || { code: k, trucks: [], best: null };
            g.trucks.push(x);
            if (!g.best || x.s > g.best.s) g.best = x;
            by.set(k, g);
        }

        const list = [];
        for (const g of by.values()) {
            const c = carriers.get(g.code) || null;
            const hidden = !!(c && c.match_hidden_reason && (!c.match_hidden_until || String(c.match_hidden_until).slice(0, 10) >= new Date().toISOString().slice(0, 10)));
            const dealsN = c ? deals.get("id:" + c.id) || deals.get("code:" + g.code) || 0 : deals.get("code:" + g.code) || 0;
            const laneN = lane.get(g.code) || 0;
            const badN = c ? bad.get(String(c.id)) || 0 : 0;
            const tg = !!c?.tg_chat_id;
            const phone = !!(c && (String(c.phone_1 || "").replace(/\D/g, "").length >= 9 || String(c.phone_2 || "").replace(/\D/g, "").length >= 9));
            const fit = g.trucks.filter((x) => x.off <= 1).length;
            let score = g.best.s;
            score += Math.min(dealsN * 5, 20);
            score += Math.min(laneN, 30) / 2;
            score += tg ? 8 : 0;
            score += phone ? 3 : 0;
            score += (c?.rating || 0) * 2;
            score += Math.min(Math.max(fit - 1, 0) * 3, 9);
            score -= badN * 10;
            if (!c) score *= 0.6;

            const why = [];
            const b = g.best;
            why.push(b.passed ? `проїхав ${cpShort(b.t.checkpoint)} ${fmtDT(b.crossed)}` : `у черзі ${cpShort(b.t.checkpoint)}, в'їзд ~${fmtDT(b.crossed)}`);
            if (b.loaded && b.dest) {
                const pct = Math.round(b.dest.conf * 100);
                why.push(`везе, ймовірно: ${nice(b.dest.country)}${b.dest.cities.length ? " (" + b.dest.cities.join(", ") + ")" : ""} — ${pct}% ${b.dest.own ? "рейсів цього тягача" : "рейсів перевізника"}`);
                why.push(b.back ? `розвантажиться там, повернеться й розвантажиться в Україні → вільний ~${fmtDay(b.ready)}` : b.sameCountry ? `розвантажиться в країні завантаження → вільний ~${fmtDay(b.ready)}` : `звідти ~${Math.round(b.repoKm)} км до країни завантаження → вільний ~${fmtDay(b.ready)}`);
                if (b.cityHit) why.push(`часто буває в ${b.cityHit} — поруч із завантаженням`);
            } else {
                why.push(b.loaded ? `з вантажем, куди — невідомо → вільний ~${fmtDay(b.ready)}` : `порожній → може бути на завантаженні ~${fmtDay(b.ready)}`);
            }
            if (b.off === 0) why.push("встигає до дати");
            else why.push(b.late ? `запізнення ~${b.off} дн.` : `раніше на ~${b.off} дн.`);
            if (fit > 1) why.push(`ще ${fit - 1} машин(и) у вікні`);
            if (dealsN) why.push(`${dealsN} угод(и) з нами`);
            if (laneN) why.push(p.back ? `возить Україна → ${nice(p.unload)} (${laneN} декл.)` : `возить ${nice(p.load)} → Україна (${laneN} декл.)`);
            if (badN) why.push(`⚠ ${badN} негативн. відгук(и) за 60 дн.`);

            list.push({ g, c, hidden, dealsN, laneN, badN, tg, phone, fit, score, why });
        }
        return list.sort((a, b) => b.score - a.score);
    }

    /* ---------- Вікно ---------- */

    let overlay = null;
    let current = null;
    const picked = new Set();

    function ensureModal() {
        if (overlay) return overlay;
        overlay = document.createElement("div");
        overlay.className = "modal-overlay qm-overlay";
        overlay.innerHTML = `
            <div class="modal qm-modal" role="dialog" aria-modal="true" aria-labelledby="qmTitle">
                <div class="qm-head">
                    <div>
                        <h2 id="qmTitle">🚚 Машини з черги під запит</h2>
                        <div class="qm-sub" id="qmSub"></div>
                    </div>
                    <button type="button" class="qm-close" data-qm="close" title="Закрити"><i class="bx bx-x"></i></button>
                </div>
                <div class="qm-filters">
                    <div class="qm-bodies" id="qmBody"></div>
                    <label>Проїхали кордон за <select id="qmHours"><option value="24">24 год</option><option value="48">48 год</option><option value="72" selected>72 год</option><option value="120">5 днів</option></select></label>
                    <label class="qm-check"><input type="checkbox" id="qmLoaded" checked /> з вантажем</label>
                    <label class="qm-check"><input type="checkbox" id="qmEmpty" checked /> порожні</label>
                    <label class="qm-check"><input type="checkbox" id="qmUa" checked /> лише українські тягачі</label>
                    <label class="qm-check"><input type="checkbox" id="qmFit" /> лише ті, що встигають</label>
                    <button type="button" class="btn btn-secondary" data-qm="refresh"><i class="bx bx-refresh"></i> Оновити</button>
                </div>
                <details class="qm-help"><summary>❓ Що тут що</summary>
                    <div class="qm-help-body">
                        <p><b>Плитка = один перевізник</b>, у якого зараз є машини в черзі на кордоні або щойно її проїхали. Перші — найкращі під ваш запит.</p>
                        <ul>
                            <li><b class="qm-score-ex">59</b> — <b>бал підбору</b>: чим більше, тим краще (встигає на дату, розвантажується поруч, возить цей напрямок, були угоди з нами, є контакти).</li>
                            <li><b>ЄДРПОУ</b> ⧉ — скопіювати код · <b>🚛 3</b> — скільки його машин у черзі зараз · <b>Lardi ↗</b> — профіль у Lardi.</li>
                            <li><span class="qm-chip hot">щойно виїхав</span> — уже проїхав кордон у бік ЄС; <span class="qm-chip">у черзі</span> — ще стоїть.</li>
                            <li><span class="qm-chip">з вантажем → Чехія</span> — везе вантаж, і FURA за його митною історією прогнозує, куди. <span class="qm-chip good">порожній</span> — їде без вантажу.</li>
                            <li><span class="qm-chip hot">зворотний з тієї ж країни</span> — розвантажиться там, де ваше завантаження, і шукатиме вантаж назад — найкращий кандидат.</li>
                            <li><b>Вільний ~26.11</b> — коли орієнтовно зможе бути на завантаженні · <b>запізнення ~2 дн.</b> — наскільки пізніше за вашу дату.</li>
                            <li><b>Возить Чехія → Україна (58 декл.)</b> — скільки разів за митними даними він уже возив цей напрямок.</li>
                            <li><b>Машини</b> внизу плитки: номер ⧉ · порожня / з вантажем · пункт пропуску · коли проїхав або в'їзд.</li>
                            <li><b>+ Обрати</b> — позначити, кому запросити ставку (кнопка «Запросити ставки» внизу вікна). Блідими показані ті, хто сильно не встигає.</li>
                        </ul>
                    </div></details>
                <div class="qm-note" id="qmNote"></div>
                <div id="qmList" class="qm-list"></div>
                <div class="qm-foot">
                    <span id="qmPicked">Оберіть перевізників</span>
                    <button type="button" class="btn btn-secondary qm-vbtn" data-qm="viber" disabled title="Написати обраним у свій Viber по черзі — з готовим текстом"><i class="bx bxs-message-rounded-dots"></i> Написати у Viber</button>
                </div>
            </div>`;
        document.body.appendChild(overlay);
        overlay.addEventListener("click", onClick);
        overlay.addEventListener("change", onChange);
        overlay.addEventListener("submit", (e) => {
            if (!e.target.classList.contains("qm-phone-form")) return;
            e.preventDefault();
            savePhone(e.target);
        });
        document.addEventListener("keydown", (e) => {
            if (e.key === "Escape" && overlay.classList.contains("active")) close();
        });
        return overlay;
    }

    function close() {
        overlay?.classList.remove("active");
    }

    function options() {
        const sel = [...overlay.querySelectorAll("#qmBody input:checked")].map((o) => o.value);
        return {
            bodies: sel,
            passedHours: Number(overlay.querySelector("#qmHours").value) || 72,
            loaded: overlay.querySelector("#qmLoaded").checked,
            empty: overlay.querySelector("#qmEmpty").checked,
            onlyUa: overlay.querySelector("#qmUa").checked,
            onlyFit: overlay.querySelector("#qmFit").checked,
        };
    }

    async function open(id) {
        const r = (typeof requestsCache !== "undefined" ? requestsCache : []).find((x) => String(x.id) === String(id));
        if (!r) return;
        ensureModal();
        current = { r, p: paramsOf(r) };
        picked.clear();
        const p = current.p;
        overlay.querySelector("#qmSub").textContent =
            `${r.client || "Запит"} · ${nice(p.load)}${r.load_address ? " (" + r.load_address + ")" : ""} → ${nice(p.unload) || "—"} · ` +
            `завантаження ${fmtDay(p.from)}${+p.to !== +p.from ? "–" + fmtDay(p.to) : ""}${r.desired_date ? "" : " (дата не вказана — беру 3 дні від сьогодні)"}`;
        const allBodies = ["тент", "реф", "фургон", "платформа", "контейнеровоз", "автовоз", "бортовий", "цистерна", "самоскид"];
        overlay.querySelector("#qmBody").innerHTML = allBodies
            .map((b) => `<label class="qm-body"><input type="checkbox" value="${b}" ${p.bodies.includes(b) ? "checked" : ""} /> ${b}</label>`)
            .join("");
        overlay.classList.add("active");
        await search();
    }

    async function search() {
        const { p } = current;
        const my = (current.seq = (current.seq || 0) + 1); // нові фільтри скасовують попередній пошук
        const opt = options();
        const listBox = overlay.querySelector("#qmList");
        const note = overlay.querySelector("#qmNote");
        listBox.innerHTML = `<p class="qm-empty">Шукаю в черзі…</p>`;
        note.textContent = "";
        if (!p.exits.length) note.textContent = `Для країни «${p.load}» не знаю пунктів виїзду — показую всі пункти.`;

        const t = await loadTrucks(p, opt);
        if (my !== current.seq) return;
        if (t.error) {
            listBox.innerHTML = `<p class="qm-empty">Помилка: ${esc(t.error)}</p>`;
            return;
        }
        let trucks = [...t.passed, ...t.queue].filter((x) => (opt.loaded || /порожн/i.test(x.qtype || "")) && (opt.empty || !/порожн/i.test(x.qtype || "")));
        // Та сама машина могла бути і в «проїхали», і знову в черзі — беремо свіжіший запис
        const seen = new Set();
        trucks = trucks.filter((x) => (seen.has(x.tractor) ? false : seen.add(x.tractor)));

        const codes = [...new Set(trucks.map((x) => keyCode(x.edrpou)).filter(Boolean))];
        if (!codes.length) {
            listBox.innerHTML = `<p class="qm-empty">У черзі зараз немає машин під ці умови. Спробуйте інший кузов або довший період.</p>`;
            note.textContent += t.passedMissing ? " Історію «проїхали кордон» ще не ввімкнено — виконайте echerha_passed.sql." : "";
            return;
        }
        listBox.innerHTML = `<p class="qm-empty">Знайдено ${trucks.length} машин від ${codes.length} перевізників — оцінюю…</p>`;
        const ctx = await loadContext(codes, p);
        if (my !== current.seq) return;
        let list = rank(trucks, ctx, p).filter((x) => !x.hidden);
        if (opt.onlyFit) list = list.filter((x) => x.g.best.off <= 1);
        const total = list.length;
        list = list.slice(0, 60);

        note.textContent =
            `Машин: у черзі ${t.queue.length}, проїхали за ${opt.passedHours} год — ${t.passed.length}. Перевізників: ${total}${total > 60 ? " (показую 60 найкращих)" : ""}. ` +
            `Для машин з вантажем місце розвантаження прогнозується за експортною історією перевізника (номер тягача, пункт пропуску); дата готовності = кордон + дорога до країни розвантаження + 1 дн. + перегін до країни завантаження (~${KM_PER_DAY} км/день).` +
            (t.passedMissing ? " ⚠ Історію «проїхали кордон» ще не ввімкнено — виконайте echerha_passed.sql." : "");
        current.list = list;
        render();
    }

    const phoneD = (v) => {
        let d = String(v || "").replace(/\D/g, "");
        if (d.length === 10 && d.startsWith("0")) d = "38" + d;
        if (d.length === 9) d = "380" + d;
        return d.length >= 11 ? d : "";
    };
    const copyBtn = (v, title) => `<button type="button" class="qm-copy" data-copy="${esc(v)}" title="${esc(title || "Скопіювати")}"><i class="bx bx-copy"></i></button>`;

    function render() {
        const listBox = overlay.querySelector("#qmList");
        const list = current.list || [];
        if (!list.length) {
            listBox.innerHTML = `<p class="qm-empty">Нікого не знайшлося під ці умови.</p>`;
            return updatePicked();
        }
        listBox.innerHTML = list
            .map((x, i) => {
                const c = x.c;
                const best = x.g.best, b = best.t;
                const can = c && (x.tg || x.phone);
                const name = c?.name || b.carrier || "—";
                const code = c?.edrpou || b.edrpou || x.g.code;
                const lardi = c?.profile_url || `https://lardi-trans.com/log/search/?query=${encodeURIComponent(code)}`;
                const place = [c?.region_ukr, String(c?.city || "").split(",")[0]].filter(Boolean).join(", ");
                const chips = [
                    best.passed ? `<span class="qm-chip hot" title="Уже проїхав кордон у бік ЄС">щойно виїхав</span>` : `<span class="qm-chip" title="Ще стоїть у черзі на кордоні">у черзі</span>`,
                    best.loaded ? `<span class="qm-chip" title="Везе вантаж; країна — прогноз за митною історією">з вантажем${best.dest ? " → " + esc(nice(best.dest.country)) : ""}</span>` : `<span class="qm-chip good">порожній</span>`,
                    best.sameCountry ? `<span class="qm-chip hot" title="Розвантажиться в країні вашого завантаження">зворотний з тієї ж країни</span>` : "",
                    b.trailer_body ? `<span class="qm-chip">${esc(b.trailer_body)}</span>` : "",
                    x.tg ? `<span class="qm-chip good">Telegram</span>` : "",
                    !c ? `<span class="qm-chip bad">немає в «Перевізниках»</span>` : "",
                ].join("");
                // головне — коротко
                const ready = `вільний ~${fmtDay(best.ready)}`;
                const late = best.off === 0 ? `<b class="qm-ok">встигає</b>` : best.late ? `<b class="qm-late">запізнення ~${best.off} дн.</b>` : `раніше на ~${best.off} дн.`;
                const lane = x.laneN ? `возить ${esc(nice(current.p.load))} → Україна (${x.laneN} декл.)` : "";
                const dest = best.loaded && best.dest ? `везе, ймовірно: ${esc(nice(best.dest.country))}${best.dest.cities.length ? " (" + esc(best.dest.cities.slice(0, 2).join(", ")) + ")" : ""} — ${Math.round(best.dest.conf * 100)}%` : "";
                // контакти
                const phones = c ? [[c.contact_person_1, c.phone_1], [c.contact_person_2, c.phone_2]]
                    .flatMap(([who, ph]) => String(ph || "").split(/[,;]/).map((one) => [who, phoneD(one)]))
                    .filter(([, d]) => d).slice(0, 3) : [];
                const contacts = phones.length
                    ? `<div class="qm-contacts">${phones.map(([who, d]) => `<div class="qm-ph"><i class="bx bxs-phone"></i>${who ? `<span class="qm-who" title="${esc(who)}">${esc(who)}</span>` : ""}<span class="qm-num">+${d}</span> <a href="viber://chat?number=%2B${d}" title="Viber"></a>${copyBtn("+" + d, "Скопіювати номер")}</div>`).join("")}</div>`
                    : can ? "" : phoneFormHtml(x, i);
                // машини
                const tr = [...x.g.trucks].sort((p, q) => q.s - p.s);
                const trucks = tr.slice(0, 3).map((y) => `<div class="qm-tk">
                        <b class="qm-plate">${esc(y.t.tractor)}</b>${copyBtn(y.t.tractor, "Скопіювати номер машини")}
                        <span class="qm-st ${y.loaded ? "" : "empty"}">${y.loaded ? "з вантажем" : "порожня"}</span>
                        <span class="qm-tk-sub">· ${esc(cpShort(y.t.checkpoint))} · ${y.passed ? "проїхав " + fmtDT(y.crossed) : "в'їзд ~" + fmtDT(y.crossed)}${y.t.trailer_body ? " · " + esc(y.t.trailer_body) : ""}</span>
                    </div>`).join("") + (tr.length > 3 ? `<div class="qm-more">ще ${tr.length - 3}…</div>` : "");
                if (c) (current.byId || (current.byId = {}))[String(c.id)] = { name, phones, plate: tr[0]?.t.tractor || "" };
                const isPicked = c && picked.has(String(c.id));
                return `<div class="qm-card ${best.off > 1 ? "qm-dim" : ""} ${isPicked ? "on" : ""}">
                    <div class="qm-c-head">
                        <span class="qm-rank">${i + 1}</span>
                        ${c ? `<a href="#" class="qm-cname fura-clink" data-carrier-card="${esc(c.id)}" title="Відкрити картку перевізника">${esc(name)}</a>` : `<span class="qm-cname">${esc(name)}</span>`}
                        <span class="qm-score" title="Бал підбору: чим більше — тим краще під цей запит">${Math.round(x.score)}</span>
                    </div>
                    <div class="qm-c-ids">
                        <div class="qm-id"><small>ЄДРПОУ</small><b>${esc(code)}</b>${copyBtn(code, "Скопіювати ЄДРПОУ")}</div>
                        <div class="qm-id qm-id-n" title="Машин цього перевізника в черзі / щойно проїхали">🚛 <b>${tr.length}</b></div>
                        <a class="qm-id qm-id-l" href="${esc(lardi)}" target="_blank" rel="noopener" title="${c?.profile_url ? "Профіль у Lardi" : "Шукати в Lardi за ЄДРПОУ"}">Lardi ↗</a>
                    </div>
                    ${place ? `<div class="qm-place">📍 ${esc(place)}</div>` : ""}
                    <div class="qm-chips">${chips}</div>
                    <div class="qm-sum"><span>${ready}</span> · ${late}${dest ? `<div>${dest}</div>` : ""}${lane ? `<div>📦 ${lane}</div>` : ""}${x.dealsN ? `<div>🤝 ${x.dealsN} угод(и) з нами</div>` : ""}${x.badN ? `<div class="qm-late">⚠ ${x.badN} негативн. відгук(и)</div>` : ""}</div>
                    ${contacts}
                    <div class="qm-trucks">${trucks}</div>
                    <div class="qm-c-foot">
                        ${can ? `<button type="button" class="qm-pickbtn ${isPicked ? "on" : ""}" data-pick-btn="${esc(c.id)}">${isPicked ? "✓ Обрано" : "+ Обрати"}</button>` : `<span class="qm-nopick">Додайте телефон, щоб обрати</span>`}
                        <details class="qm-whyd"><summary>чому</summary><div class="qm-why">${x.why.map(esc).join(" · ")}</div></details>
                    </div>
                </div>`;
            })
            .join("");
        updatePicked();
    }

    // «📞 Додати телефон» — для перевізника без контактів (або якого ще немає в «Перевізниках»)
    function phoneFormHtml(x, i) {
        return `<div class="qm-phone" data-qm-phone="${i}">
            <button type="button" class="qm-phone-btn" data-qm="phone-open">📞 Додати телефон</button>
            <form class="qm-phone-form" hidden>
                <input type="tel" name="phone" placeholder="+380 67 123 45 67" autocomplete="off" required />
                <input type="text" name="person" placeholder="Ім'я контакту (необов'язково)" autocomplete="off" />
                <button type="submit" class="btn btn-primary">Зберегти</button>
                <button type="button" class="btn btn-secondary" data-qm="phone-cancel">Скасувати</button>
                <span class="qm-phone-msg"></span>
            </form>
        </div>`;
    }

    function normPhone(v) {
        const parts = String(v || "").split(/[,;]/).map((p) => {
            let d = p.replace(/\D/g, "");
            if (d.length === 10 && d.startsWith("0")) d = "38" + d;
            if (d.length === 9) d = "380" + d;
            return d.length >= 9 ? "+" + d : "";
        }).filter(Boolean);
        return parts.join(", ");
    }

    async function savePhone(form) {
        const box = form.closest("[data-qm-phone]");
        const x = (current.list || [])[Number(box.dataset.qmPhone)];
        const msg = form.querySelector(".qm-phone-msg");
        const phone = normPhone(form.phone.value);
        const person = form.person.value.trim();
        if (!x) return;
        if (!phone) {
            msg.textContent = "Перевірте номер";
            return;
        }
        const btn = form.querySelector("button[type=submit]");
        btn.disabled = true;
        msg.textContent = "Зберігаю…";
        try {
            let c = x.c;
            if (c) {
                // Перший вільний слот: phone_1, інакше phone_2
                const field = String(c.phone_1 || "").replace(/\D/g, "").length >= 9 ? "phone_2" : "phone_1";
                const patch = { [field]: phone };
                if (person) patch[field === "phone_1" ? "contact_person_1" : "contact_person_2"] = person;
                const { data, error } = await client.from("carriers").update(patch).eq("id", c.id).select("id, phone_1, phone_2");
                if (error) throw error;
                if (!data || !data.length) throw new Error("немає прав змінювати перевізника");
                Object.assign(c, data[0]);
            } else {
                // Перевізника ще немає в реєстрі — додаємо з даними з Черги
                const b = x.g.best.t;
                const code = x.g.code.length < 8 ? x.g.code.padStart(8, "0") : x.g.code;
                const { data, error } = await client.from("carriers").insert([{
                    name: b.carrier || "—",
                    edrpou: code,
                    contact_person_1: person || b.boss || null,
                    phone_1: phone,
                    trailer_type: b.trailer_body ? String(b.trailer_body).toUpperCase() : null,
                }]).select("id, name, edrpou, phone_1, phone_2, tg_chat_id, rating").single();
                if (error) throw error;
                c = data;
                x.c = c;
            }
            x.phone = true;
            picked.add(String(c.id));
            render();
        } catch (err) {
            msg.textContent = "Не вдалося: " + (err.message || err);
            btn.disabled = false;
        }
    }

    function updatePicked() {
        overlay.querySelector('[data-qm="viber"]').disabled = !picked.size;
        overlay.querySelector("#qmPicked").textContent = picked.size
            ? `Обрано перевізників: ${picked.size}. Надішліть їм запит у Viber кнопкою нижче.`
            : "Оберіть перевізників (✓), щоб написати їм у Viber";
    }

    // Повідомлення перевізнику: лише маршрут, дата, транспорт, вантаж — БЕЗ назви клієнта
    function offerText(r) {
        const place = (addr, cc) => [addr, cc && !String(addr || "").toUpperCase().includes(String(cc).toUpperCase()) ? nice(String(cc).toUpperCase()) : ""].filter(Boolean).join(", ");
        const from = place(r.load_address, r.load_country), to = place(r.unload_address, r.unload_country);
        const date = r.desired_date ? fmtDay(new Date(r.desired_date + "T00:00:00")) + (r.desired_date_to && r.desired_date_to !== r.desired_date ? "–" + fmtDay(new Date(r.desired_date_to + "T00:00:00")) : "") : "найближчим часом";
        return [
            "Добрий день! Є вантаж для вашої машини:",
            `📍 ${from || "—"} → ${to || "—"}`,
            `📅 Завантаження: ${date}`,
            r.transport_type ? `🚛 ${r.transport_type}` : "",
            [r.cargo, r.weight].filter(Boolean).length ? `📦 ${[r.cargo, r.weight].filter(Boolean).join(", ")}` : "",
            r.border_crossing ? `🛃 Кордон: ${r.border_crossing}` : "",
            "",
            "Грандар, відділ автоперевезень",
        ].filter((x, i, a) => x !== "" || a[i - 1] !== "").join("\n");
    }
    // Кожне повідомлення трохи інше: ім'я контакту і номер його машини — так Viber не вважає це розсилкою
    const firstName = (who) => {
        const w = String(who || "").replace(/[^\p{L}' -]/gu, " ").trim().split(/\s+/).filter(Boolean);
        if (!w.length) return "";
        // «Прізвище Ім'я По-батькові» → Ім'я; з двох слів прізвище впізнаємо за закінченням
        const SUR = /(енко|ук|юк|чук|ов|ев|єв|ова|ева|ін|іна|ський|цький|ська|цька|ич|як|ак|ко|их|ий)$/i;
        const n = w.length >= 3 ? w[1] : w.length === 2 ? (SUR.test(w[0]) && !SUR.test(w[1]) ? w[1] : w[0]) : w[0];
        return n.charAt(0).toUpperCase() + n.slice(1).toLowerCase();
    };
    // Привітання за годиною: до 11 — «Доброго ранку», до 18 — «Добрий день», далі — «Доброго вечора»
    const greet = () => { const h = new Date().getHours(); return h >= 5 && h < 11 ? "Доброго ранку" : h >= 11 && h < 18 ? "Добрий день" : "Доброго вечора"; };
    const GREET_RE = /^\s*(Добрий день|Доброго дня|Доброго ранку|Добрий ранок|Доброго вечора|Добрий вечір|Вітаю|Привіт)(\s*,\s*[^!\n]{1,30})?\s*[!,.]?\s*\n?/i;
    function personalize(text, who) {
        const n = firstName(who);
        const t = text.replace(GREET_RE, "").trimStart();
        // «Є вантаж…» після привітання лишається в тому ж рядку, як було
        return `${greet()}${n ? ", " + n : ""}! ${t}`.replace(/! (\S)/, (m, c) => (/[📍📅🚛📦🛃]/u.test(c) ? "!\n" + c : m));
    }
    function alertPause(box, text) {
        box.querySelector(".qm-vq-pause")?.remove();
        box.querySelector(".qm-vq-in").insertAdjacentHTML("afterbegin", `<div class="qm-vq-pause">${esc(text)} Так Viber не заблокує ваш номер. <button type="button" onclick="this.parentElement.remove()">Зрозуміло</button></div>`);
    }
    const pers = () => { try { return localStorage.getItem("fura_vq_pers") !== "0"; } catch (_) { return true; } };
    function viberQueue() {
        overlay.querySelector(".qm-vq")?.remove();
        const rows = [...picked].map((id) => ({ id, ...(current.byId?.[id] || {}) })).filter((x) => x.phones?.length);
        const box = document.createElement("div");
        box.className = "qm-vq";
        box.innerHTML = `<div class="qm-vq-in">
            <div class="qm-vq-h"><b>💬 Написати у Viber по черзі</b><button type="button" class="qm-close" data-qm="vq-close" title="Закрити"><i class="bx bx-x"></i></button></div>
            <p class="qm-vq-hint">Перевірте текст. Біля кожного перевізника натисніть <b>«Viber ➜»</b>: відкриється його чат у вашому Viber, текст уже буде скопійований — вставте <b>${/Mac|iPhone|iPad/.test(navigator.platform) ? "⌘V" : "Ctrl+V"}</b> і натисніть <b>Enter</b>. Потім — наступний.</p>
            <div class="qm-vq-tbar"><button type="button" class="qm-vq-mini" data-vq-short title="Стислий текст ~100 символів — Viber вставить його в поле сам">✂️ Коротко</button><button type="button" class="qm-vq-mini" data-vq-long hidden>↩ Повний текст</button><input class="qm-vq-price" data-vq-price placeholder="Ціна (необов'язково)" title="Якщо вкажете — ціна стане перед «Цікавить?»"><span class="qm-vq-len"></span></div>
            <textarea rows="9">${esc(offerText(current.r))}</textarea>
            <label class="qm-vq-opt"><input type="checkbox" data-vq-g ${window.furaViberG?.() ? "checked" : ""}><span>⌨️ У мене налаштована клавіша «ґ» (вставити й надіслати) — тоді в Viber завжди лише «ґ»</span></label>
            <label class="qm-vq-opt"><input type="checkbox" data-vq-pers ${pers() ? "checked" : ""}> Привітання за часом і на ім'я («Доброго ранку / Добрий день / Доброго вечора, Вадим!») — кожне повідомлення різне, Viber не сприйме як спам</label>
            <div class="qm-vq-list">${rows.map((x) => `<div class="qm-vq-row"><div><b>${esc(x.name || "Перевізник")}</b><small>${x.phones.map(([who, d]) => (who ? esc(who) + " " : "") + "+" + d).join(" · ")}${x.plate ? " · 🚛 " + esc(x.plate) : ""}</small></div>
                ${x.phones.map(([who, d], k) => `<button type="button" class="btn btn-primary qm-vq-go" data-vq-send="${d}" data-vq-who="${esc(who || "")}" data-vq-plate="${esc(x.plate || "")}">${x.phones.length > 1 ? "Viber " + (k + 1) : "Viber"} ➜</button>`).join("")}</div>`).join("") || '<p class="qm-empty">В обраних немає телефонів.</p>'}</div>
            <div class="qm-vq-next">${rows.length ? "Почніть з першого ↑" : ""}</div>
            ${rows.length ? `<button type="button" class="btn btn-primary qm-vq-big" data-vq-next>▶ Відкрити наступний у Viber <span>(1 з ${rows.length})</span></button>
            <p class="qm-vq-hint2">Конвеєр: кнопка → у Viber <b>ґ</b> (або ⌘V і Enter) → повернулись сюди → знову кнопка (або клавіша <b>Enter</b> тут). Відправляєте завжди ви самі.</p>` : ""}
        </div>`;
        overlay.querySelector(".qm-modal").appendChild(box);
        box.querySelector("textarea").focus();
        // Enter у вікні (не в тексті) — наступний перевізник
        box.addEventListener("keydown", (e) => {
            if (e.key === "Enter" && !e.shiftKey && !e.target.closest("textarea")) { e.preventDefault(); box.querySelector("[data-vq-next]")?.click(); }
        });
        const ta = box.querySelector("textarea"), lenEl = box.querySelector(".qm-vq-len");
        const finalText = () => {
            const t = ta.value.trim();
            const short = !box.querySelector("[data-vq-long]").hidden;
            return short || !window.furaOfferTail ? t : window.furaOfferTail(t, box.querySelector("[data-vq-price]").value);
        };
        box._finalText = finalText;
        const updLen = () => {
            const n = (pers() ? personalize(finalText(), "Олександр") : finalText()).length;
            lenEl.innerHTML = `з привітанням ≈ <b>${n}</b> — ${window.furaViberG?.() ? '<span class="ok">у Viber натисніть ґ</span>' : n <= 95 ? '<span class="ok">✅ Viber вставить сам</span>' : '<span class="no">довгий: ⌘V і Enter</span>'}`;
        };
        let fullT = "";
        box.querySelector("[data-vq-short]").addEventListener("click", (e) => {
            fullT = ta.value; ta.value = window.furaShortOffer ? window.furaShortOffer(current.r, 66, box.querySelector("[data-vq-price]").value) : ta.value.slice(0, 66);
            e.currentTarget.hidden = true; box.querySelector("[data-vq-long]").hidden = false; updLen();
        });
        box.querySelector("[data-vq-long]").addEventListener("click", (e) => {
            if (fullT) ta.value = fullT;
            e.currentTarget.hidden = true; box.querySelector("[data-vq-short]").hidden = false; updLen();
        });
        ta.addEventListener("input", updLen);
        box.querySelector("[data-vq-price]").addEventListener("input", (e) => {
            if (box.querySelector("[data-vq-short]").hidden && window.furaShortOffer) ta.value = window.furaShortOffer(current.r, 66, e.target.value);
            updLen();
        });
        updLen();
        box.addEventListener("change", (e) => {
            if (e.target.matches("[data-vq-draft]")) window.furaViberLongDraft?.(e.target.checked);
            if (e.target.matches("[data-vq-g]")) { window.furaViberG?.(e.target.checked); updLen(); }
            if (e.target.matches("[data-vq-pers]")) { try { localStorage.setItem("fura_vq_pers", e.target.checked ? "1" : "0"); } catch (_) { /* */ } updLen(); }
        });
    }

    function onChange(e) {
        if (e.target.dataset?.pick) {
            e.target.checked ? picked.add(String(e.target.dataset.pick)) : picked.delete(String(e.target.dataset.pick));
            return updatePicked();
        }
        if (e.target.closest("#qmBody") || ["qmHours", "qmLoaded", "qmEmpty", "qmUa", "qmFit"].includes(e.target.id)) search();
    }

    function onClick(e) {
        if (e.target === overlay) return close();
        const act = e.target.closest("[data-qm]")?.dataset.qm;
        if (act === "close") close();
        if (act === "phone-open" || act === "phone-cancel") {
            const box = e.target.closest("[data-qm-phone]");
            box.querySelector(".qm-phone-btn").hidden = act === "phone-open";
            box.querySelector(".qm-phone-form").hidden = act !== "phone-open";
            if (act === "phone-open") box.querySelector("input[name=phone]").focus();
        }
        if (act === "refresh") search();
        const pb = e.target.closest("[data-pick-btn]");
        if (pb) {
            const id = String(pb.dataset.pickBtn);
            picked.has(id) ? picked.delete(id) : picked.add(id);
            const on = picked.has(id);
            pb.classList.toggle("on", on);
            pb.textContent = on ? "✓ Обрано" : "+ Обрати";
            pb.closest(".qm-card")?.classList.toggle("on", on);
            updatePicked();
        }
        const cb = e.target.closest("[data-copy]");
        if (cb) {
            e.preventDefault();
            navigator.clipboard?.writeText(cb.dataset.copy).then(() => {
                cb.classList.add("done");
                setTimeout(() => cb.classList.remove("done"), 900);
            });
        }
        if (act === "viber" && picked.size) return viberQueue();
        if (act === "vq-close") return overlay.querySelector(".qm-vq")?.remove();
        if (e.target.closest("[data-vq-next]")) {
            const box = overlay.querySelector(".qm-vq");
            const bigB = e.target.closest("[data-vq-next]");
            if (bigB.dataset.again === "1") {
                if (!confirm("Пройти список ще раз? Тим, кому вже писали, повідомлення піде вдруге.")) return;
                box.querySelectorAll(".qm-vq-row.sent").forEach((r) => { r.classList.remove("sent"); r.querySelectorAll("[data-vq-send]").forEach((b, k, all) => (b.textContent = (all.length > 1 ? "Viber " + (k + 1) : "Viber") + " ➜")); });
                bigB.dataset.again = ""; bigB.innerHTML = `▶ Відкрити наступний у Viber <span>(1 з ${box.querySelectorAll(".qm-vq-row").length})</span>`;
                box.querySelector(".qm-vq-next").textContent = "Почніть з першого ↑";
                return;
            }
            const nx = box.querySelector(".qm-vq-row:not(.sent) [data-vq-send]");
            if (nx) nx.click();
            return;
        }
        const vs = e.target.closest("[data-vq-send]");
        if (vs) {
            const box = overlay.querySelector(".qm-vq");
            if (!box.querySelector("textarea").value.trim()) return box.querySelector("textarea").focus();
            const text = box._finalText ? box._finalText() : box.querySelector("textarea").value.trim();
            try { localStorage.setItem("fura_vq_text", text); } catch (_) { /* */ }
            const row = vs.closest(".qm-vq-row");
            const L = window.furaViberLimit?.state();
            if (L && !L.ok) { alertPause(box, L.text); return; }
            const msg = pers() ? personalize(text, vs.dataset.vqWho, vs.dataset.vqPlate) : text;
            window.furaViber ? window.furaViber(vs.dataset.vqSend, msg) : (location.href = `viber://chat?number=%2B${vs.dataset.vqSend}`);
            // після кожних 20 відкритих чатів — нагадування про паузу (захист вашого номера)
            window.furaViberLimit?.hit();
            const L2 = window.furaViberLimit?.state();
            if (L2 && !L2.ok) setTimeout(() => alertPause(box, L2.text), 300);
            row.classList.add("sent");
            vs.textContent = "✓ Відкрито";
            const next = box.querySelector(".qm-vq-row:not(.sent) [data-vq-send]");
            box.querySelector(".qm-vq-next").textContent = next ? "Далі: " + next.closest(".qm-vq-row").querySelector("b").textContent : "Усім відкрито ✅";
            const big = box.querySelector("[data-vq-next]");
            if (big) {
                const all = box.querySelectorAll(".qm-vq-row").length, done = box.querySelectorAll(".qm-vq-row.sent").length;
                big.innerHTML = next ? `▶ Відкрити наступний у Viber <span>(${done + 1} з ${all})</span>` : "✅ Усім відкрито <span>· ↺ пройти ще раз</span>";
                big.dataset.again = next ? "" : "1";
                big.focus();
            }
            return;
        }
    }

    // Кнопка в картці запиту (картка перемальовується — слухаємо на документі)
    document.addEventListener("click", (e) => {
        const b = e.target.closest("[data-qmatch]");
        if (!b) return;
        e.preventDefault();
        open(b.dataset.qmatch);
    });

    // Закрили картку перевізника (могли дописати телефон / Telegram) — оновлюємо рядок
    document.addEventListener("fura-carrier-popup-closed", async (e) => {
        const id = String(e.detail?.id || "");
        if (!id || !overlay?.classList.contains("active") || !current?.list) return;
        const x = current.list.find((y) => y.c && String(y.c.id) === id);
        if (!x) return;
        const { data } = await client.from("carriers").select("id, name, edrpou, phone_1, phone_2, contact_person_1, contact_person_2, region_ukr, city, profile_url, tg_chat_id, rating").eq("id", id).limit(1);
        if (!data || !data[0]) return;
        Object.assign(x.c, data[0]);
        x.tg = !!x.c.tg_chat_id;
        x.phone = [x.c.phone_1, x.c.phone_2].some((p) => String(p || "").replace(/\D/g, "").length >= 9);
        render();
    });

    // Те саме ядро підбору — для «↩ Зворотні» (return-hints.js): підказки по всіх запитах логіста
    const lib = { EXITS, TRANSIT, tripForecast, tripPlan, paramsOf, loadTrucks, loadContext, rank, parseWhen, normPlate, cpKey, cpShort, keyCode, nice, fmtDay, fmtDT, firstName, greet, phoneD, isUA,
        // для «Підібрати» (pick.js)
        canon, COORD, BODY, distKm, dayStart, simple, offerText, personalize, BAD_OUTCOMES };
    window.furaQueueMatch = { buttonHtml, open, lib, _test: { paramsOf, rank, parseWhen, normPlate, cpKey } };
})();

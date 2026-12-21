// @ts-nocheck — файл розгортається вставкою в панелі Supabase, без перевірки типів
// FURA — АВТОПІДБІР (Supabase Edge Function "fura-dispatch")
//
// Що робить сам, без логіста:
//   1. Новий запит → через кілька хвилин бере ЦІЛЬОВУ СТАВКУ перевізнику:
//        • «Своя цільова» логіста з картки запиту (requests.target_price), інакше
//        • та сама «Цільова ставка», що в картці: відповіді логістів + Lardi вантажі + Lardi машини
//          (±напрямок, вага, кузов, свіжі ціни 7–14 днів), інакше
//        • медіана наших угод цим напрямком за пів року (від 3 угод).
//   2. Розсилає запит ставки ХВИЛЯМИ лише ПЕРЕВІРЕНИМ перевізникам (Telegram + кабінет):
//        хвиля 1 — 5 найкращих, через 20 хв без підходящої ставки — хвиля 2 (10), потім 3 (15).
//      Перевірений = є угоди з нами (або позначка «Довірений»), підключений до Telegram,
//      без негативних відгуків, не прихований з підбору, не «Не писати автоматично».
//   3. «Пошук авто» (замовлення вже є): першу ставку ≤ цільової, свіжу, з підходящою датою
//      й не більшу за ліміт — ПІДТВЕРДЖУЄ САМ: перевізнику «Рейс ваш», іншим — «рейс закрито»,
//      створює угоду-чернетку, логісту й Sales — повідомлення.
//      «Прорахунок»: збирає ставки й повідомляє логіста, коли їх достатньо (машину не бронює).
//   Усе записується в журнал (dispatch_events) — у картці запиту видно, що зроблено і чому.
//
// Секрети: нових не потрібно. TELEGRAM_BOT_TOKEN уже є. Розклад і fura-portal заходять
// з токеном з таблиці push_cron (той самий, що в розкладах пошти й гео) — жодних ключів у SQL.
// Розгортання: функція fura-dispatch, «Verify JWT» вимкнено (вхід перевіряється тут).

import { createClient } from "npm:@supabase/supabase-js@2";

// deno-lint-ignore no-explicit-any
type Any = any;

const env = (k: string, d = "") => Deno.env.get(k) ?? d;
const BOT_TOKEN = env("TELEGRAM_BOT_TOKEN");
const APP_URL = env("APP_URL", "https://romanmokeychuk.github.io/logistics-crm").replace(/\/$/, "");
const COMPANY = "Грандар";

const db = createClient(env("SUPABASE_URL"), env("SUPABASE_SERVICE_ROLE_KEY"));

const CORS = {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "content-type, authorization, apikey, x-client-info, x-push-token",
};
const json = (status: number, data: unknown) =>
    new Response(JSON.stringify(data), { status, headers: { ...CORS, "content-type": "application/json" } });
const ok = (data: Any = { ok: true }) => ({ status: 200, data });
const fail = (status: number, error: string) => ({ status, data: { error } });

const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;
const nowIso = () => new Date().toISOString();
const ts = (v: unknown) => (v ? Date.parse(String(v)) : NaN);
const num = (v: unknown) => {
    const n = parseFloat(String(v ?? "").replace(/\s/g, "").replace(",", "."));
    return isFinite(n) ? n : 0;
};
const round = (v: number) => Math.round(v);
const clip = (s: unknown, n: number) => String(s ?? "").trim().slice(0, n);
const esc = (s: unknown) => String(s ?? "").replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[c]!);
const median = (xs: number[]) => {
    if (!xs.length) return null;
    const a = [...xs].sort((x, y) => x - y);
    const m = Math.floor(a.length / 2);
    return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2;
};

/* ================================================================== */
/* Налаштування                                                        */
/* ================================================================== */

export const DEFAULTS: Record<string, Any> = {
    enabled: false, // вмикає керівник на сторінці «Автопідбір»
    auto_start: true,
    start_delay_min: 5,
    wave_sizes: [5, 10, 15],
    wave_wait_min: [20, 30, 40],
    quote_min_bids: 3,
    min_deals: 1,
    max_neg_feedback: 1,
    max_asks_per_day: 6,
    auto_confirm: false, // спершу лише збираємо ставки й дивимось у журналі, кого б обрала система
    confirm_types: ["Пошук авто"],
    max_auto_amount: 4000,
    min_margin: 150,
    bid_valid_hours: 24,
    confirm_text_bids: false,
    create_deal: true,
    work_from: 8,
    work_to: 20,
    work_sunday: false,
    offer_price_to_carrier: true, // у пропозиції перевізнику — наша ціна й кнопка «Беру за …» (offer_buttons.sql)
    raise_hint_min: 3,            // підказка логісту «підніміть ставку»: від стількох відмов…
    raise_hint_share: 0.5,        // …і щонайменше така частка з них — «через ціну»
    // Ескалація (хвилини від старту пошуку) і «30 хвилин на номер авто й водія»
    esc_raise_min: 10,            // багато відмов через ціну → підказати підняти ставку
    esc_next_min: 20,             // немає «Беру» → наступна хвиля раніше
    esc_call_min: 40,             // машини немає → логісту: «подзвоніть 5 найкращим» з телефонами
    details_min: 30,              // переможець має дати номер авто й водія за стільки хвилин
    reserve: true,                // тримати другого перевізника в резерві
    sandbox_speed: 5,             // пісочниця: усе в 5 разів швидше (20 хв → 4 хв)
};
const NUM_LIMITS: Record<string, [number, number]> = {
    start_delay_min: [0, 240],
    quote_min_bids: [1, 20],
    min_deals: [0, 50],
    max_neg_feedback: [0, 10],
    max_asks_per_day: [1, 50],
    max_auto_amount: [0, 100000],
    min_margin: [0, 10000],
    bid_valid_hours: [1, 168],
    work_from: [0, 23],
    work_to: [1, 24],
    raise_hint_min: [1, 50],
    esc_raise_min: [1, 240],
    esc_next_min: [1, 240],
    esc_call_min: [1, 480],
    details_min: [5, 240],
    sandbox_speed: [1, 30],
};
const BOOL_KEYS = ["enabled", "auto_start", "auto_confirm", "confirm_text_bids", "create_deal", "work_sunday", "offer_price_to_carrier", "reserve"];

/* ================================================================== */
/* Пісочниця (sandbox.sql): тестові клієнти ↔ лише тестові перевізники  */
/* ================================================================== */
// Запит тестового клієнта (leads.is_test) пропонуємо ЛИШЕ тестовим перевізникам (carriers.is_test),
// а тестових перевізників ніколи не беремо в справжні розсилки. Працює й при вимкненому автопідборі.
const testLead = new Map<string, boolean>();
async function isTestRequest(r: Any) {
    if (!r?.lead_id) return false;
    const k = String(r.lead_id);
    if (testLead.has(k)) return testLead.get(k)!;
    const { data, error } = await db.from("leads").select("is_test").eq("id", r.lead_id).maybeSingle();
    const v = !error && !!data?.is_test;
    testLead.set(k, v);
    return v;
}
// Налаштування для тестового запиту: усе швидше, без робочих годин, з автопідтвердженням
function sandboxOf(s: Record<string, Any>): Record<string, Any> {
    const k = Math.max(1, num(s.sandbox_speed) || 5);
    const fast = (m: number) => Math.max(1, Math.round(m / k));
    return {
        ...s,
        __sandbox: true,
        wave_sizes: [5, 5, 5],
        wave_wait_min: (s.wave_wait_min || [20, 30, 40]).map(fast),
        esc_raise_min: fast(s.esc_raise_min), esc_next_min: fast(s.esc_next_min), esc_call_min: fast(s.esc_call_min),
        details_min: fast(s.details_min),
        work_from: 0, work_to: 24, work_sunday: true,
        auto_confirm: true, confirm_types: ["Пошук авто", "Прорахунок", "Запит"], max_auto_amount: 0, confirm_text_bids: true,
        raise_hint_min: 1,
        quote_min_bids: 2,
    };
}
async function settingsFor(r: Any, s: Record<string, Any>) {
    return (await isTestRequest(r)) ? sandboxOf(s) : s;
}

function cleanSettings(raw: Any): Record<string, Any> {
    const s: Record<string, Any> = { ...DEFAULTS };
    for (const [k, v] of Object.entries(raw || {})) {
        if (BOOL_KEYS.includes(k)) s[k] = v === true || v === "true";
        else if (k in NUM_LIMITS && isFinite(Number(v))) s[k] = Math.min(NUM_LIMITS[k][1], Math.max(NUM_LIMITS[k][0], Math.round(Number(v))));
        else if ((k === "wave_sizes" || k === "wave_wait_min") && Array.isArray(v)) {
            const arr = v.map(Number).filter((x) => isFinite(x) && x > 0).map(Math.round).slice(0, 5);
            if (arr.length) s[k] = arr.map((x) => Math.min(k === "wave_sizes" ? 30 : 600, x));
        } else if (k === "confirm_types" && Array.isArray(v)) s[k] = v.map(String).slice(0, 5);
        else if (k === "raise_hint_share" && isFinite(Number(v))) s[k] = Math.min(1, Math.max(0, Number(v)));
    }
    return s;
}

async function loadSettings() {
    const { data } = await db.from("dispatch_settings").select("settings").eq("id", 1).maybeSingle();
    return cleanSettings(data?.settings);
}

/* ================================================================== */
/* Час (Київ)                                                          */
/* ================================================================== */

function kyiv(d = new Date()) {
    const p = Object.fromEntries(
        new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Kyiv", hour: "2-digit", minute: "2-digit", weekday: "short", hour12: false })
            .formatToParts(d).map((x) => [x.type, x.value]),
    );
    return { hour: Number(p.hour) % 24, minute: Number(p.minute), sunday: p.weekday === "Sun" };
}
export function inWorkHours(s: Record<string, Any>, d = new Date()) {
    const k = kyiv(d);
    if (k.sunday && !s.work_sunday) return false;
    return k.hour >= s.work_from && k.hour < s.work_to;
}
// Найближчий момент, коли можна надсилати (перевіряємо кожні 15 хв наперед, до 3 діб)
function nextWorkTime(s: Record<string, Any>, from = Date.now()) {
    for (let t = from; t < from + 3 * DAY; t += 15 * MIN) if (inWorkHours(s, new Date(t))) return new Date(t).toISOString();
    return new Date(from + DAY).toISOString();
}
const hhmm = (iso: string) =>
    new Date(iso).toLocaleTimeString("uk-UA", { timeZone: "Europe/Kyiv", hour: "2-digit", minute: "2-digit" });
const ddmm = (v: unknown) => (v ? String(v).slice(0, 10).split("-").reverse().join(".") : "");

/* ================================================================== */
/* Країни й напрямки                                                   */
/* ================================================================== */

// Один ключ для «ПОЛЬЩА» (FURA) і «ПОЛЬША» (митна база)
export const countryKey = (v: unknown) => {
    const s = String(v ?? "").trim().toUpperCase().replace(/\s+/g, " ");
    return s === "ПОЛЬША" ? "ПОЛЬЩА" : s;
};
const ISO: Record<string, string> = {
    "УКРАЇНА": "UA", "ПОЛЬЩА": "PL", "НІМЕЧЧИНА": "DE", "ЛИТВА": "LT", "ЛАТВІЯ": "LV", "ЕСТОНІЯ": "EE", "ЧЕХІЯ": "CZ",
    "СЛОВАЧЧИНА": "SK", "УГОРЩИНА": "HU", "РУМУНІЯ": "RO", "МОЛДОВА": "MD", "БОЛГАРІЯ": "BG", "АВСТРІЯ": "AT",
    "НІДЕРЛАНДИ": "NL", "БЕЛЬГІЯ": "BE", "ФРАНЦІЯ": "FR", "ІТАЛІЯ": "IT", "ІСПАНІЯ": "ES", "ПОРТУГАЛІЯ": "PT",
    "ДАНІЯ": "DK", "ШВЕЦІЯ": "SE", "ФІНЛЯНДІЯ": "FI", "ВЕЛИКОБРИТАНІЯ": "GB", "ТУРЕЧЧИНА": "TR", "ГРУЗІЯ": "GE",
    "ВІРМЕНІЯ": "AM", "АЗЕРБАЙДЖАН": "AZ", "КАЗАХСТАН": "KZ", "УЗБЕКИСТАН": "UZ", "СЛОВЕНІЯ": "SI", "ХОРВАТІЯ": "HR",
    "СЕРБІЯ": "RS", "ГРЕЦІЯ": "GR", "ШВЕЙЦАРІЯ": "CH",
};
const UA = "УКРАЇНА";
export function directionOf(r: Any): { dir: string; country: string } | null {
    const a = countryKey(r.load_country), b = countryKey(r.unload_country);
    if (b === UA && a && a !== UA) return { dir: "Імпорт", country: a };
    if (a === UA && b && b !== UA) return { dir: "Експорт", country: b };
    return null;
}
const routeShort = (r: Any) => `${r.load_country || "?"} → ${r.unload_country || "?"}`;
const bodyWords = (v: unknown) =>
    String(v ?? "").toUpperCase().split(/[,;/+]|\s+І\s+/).map((x) => x.trim()).filter(Boolean)
        .map((x) => (["МЕГА", "СЦЕПКА"].includes(x) ? "ТЕНТ" : x === "ІЗОТЕРМ" ? "РЕФ" : x));

/* ================================================================== */
/* Цільова ставка                                                      */
/* ================================================================== */

// Собівартість перевезення в угоді: сума «наших витрат» по послугах (одна валюта)
export function dealCost(d: Any): { amount: number; currency: string } | null {
    const list = Array.isArray(d.services) ? d.services : [];
    let sum = 0, cur = "";
    for (const x of list) {
        const v = num(x.out_rate) * (num(x.qty) || 1);
        if (!v) continue;
        const c = String(x.out_cur || "EUR").toUpperCase();
        if (cur && c !== cur) return null; // змішані валюти — не беремо
        cur = c;
        sum += v;
    }
    return sum > 0 ? { amount: sum, currency: cur } : null;
}

export function targetFrom(r: Any, deals: Any[], lardi: Any[], s: Record<string, Any>) {
    const details: Any = {};
    const lk = countryKey(r.load_country), uk = countryKey(r.unload_country);
    const body = bodyWords(r.transport_type);

    // 1. Наші угоди цим напрямком
    let est: { price: number; currency: string; source: string } | null = null;
    const same = deals.filter((d) => countryKey(d.load_country) === lk && countryKey(d.unload_country) === uk);
    const costs = same.map((d) => ({ d, c: dealCost(d) })).filter((x) => x.c);
    if (costs.length) {
        const byCur: Record<string, Any[]> = {};
        for (const x of costs) (byCur[x.c!.currency] ||= []).push(x);
        const [cur, list] = Object.entries(byCur).sort((a, b) => b[1].length - a[1].length)[0];
        const sameBody = body.length ? list.filter((x: Any) => bodyWords(x.d.trailer_type).some((w) => body.includes(w))) : [];
        const use = sameBody.length >= 3 ? sameBody : list;
        if (use.length >= 3) {
            const m = median(use.map((x: Any) => x.c.amount))!;
            est = { price: round(m), currency: cur, source: "history" };
            details.history = { deals: use.length, median: round(m), currency: cur, min: round(Math.min(...use.map((x: Any) => x.c.amount))), max: round(Math.max(...use.map((x: Any) => x.c.amount))), same_body: use === sameBody };
        } else details.history = { deals: use.length, note: "менше 3 угод — мало для оцінки" };
    } else details.history = { deals: 0 };

    // 2. Lardi
    if (!est && ISO[lk] && ISO[uk]) {
        const lr = lardi.filter((x) => String(x.from_country).toUpperCase() === ISO[lk] && String(x.to_country).toUpperCase() === ISO[uk] && num(x.price) > 0);
        const byCur: Record<string, Any[]> = {};
        for (const x of lr) (byCur[String(x.currency || "EUR").toUpperCase()] ||= []).push(x);
        const top = Object.entries(byCur).sort((a, b) => b[1].length - a[1].length)[0];
        if (top) {
            const [cur, list] = top;
            const sameBody = body.length ? list.filter((x: Any) => bodyWords(x.body_types).some((w) => body.includes(w))) : [];
            const use = sameBody.length >= 5 ? sameBody : list;
            if (use.length >= 5) {
                const m = median(use.map((x: Any) => num(x.price)))!;
                est = { price: round(m), currency: cur, source: "lardi" };
                details.lardi = { offers: use.length, median: round(m), currency: cur };
            } else details.lardi = { offers: use.length, note: "менше 5 заявок — мало для оцінки" };
        } else details.lardi = { offers: 0 };
    }

    // 3. Ціна клієнта мінус мінімальна маржа — стеля
    const cp = num(r.client_price);
    const cpCur = String(r.client_currency || "EUR").toUpperCase();
    if (cp > 0) {
        const cap = cp - s.min_margin;
        details.client_cap = { client_price: cp, currency: cpCur, min_margin: s.min_margin, cap };
        if (cap <= 0) return { price: null, currency: null, source: null, details: { ...details, note: "ціна клієнта менша за мінімальну маржу" } };
        if (!est) return { price: round(cap), currency: cpCur, source: "client_price", details };
        if (est.currency === cpCur && cap < est.price) return { price: round(cap), currency: cpCur, source: "client_price", details };
    }
    if (est) return { ...est, details };
    return { price: null, currency: null, source: null, details };
}

async function historyTarget(r: Any, s: Record<string, Any>) {
    const since = new Date(Date.now() - 180 * DAY).toISOString();
    const { data: deals } = await db.from("deals").select("load_country, unload_country, trailer_type, services, created_at").gte("created_at", since).limit(5000);
    return targetFrom(r, deals || [], [], s);
}

// Цільова ставка: 1) «Своя цільова» з картки → 2) розрахунок як у картці (логісти + Lardi) → 3) наші угоди
async function computeTarget(r: Any, s: Record<string, Any>) {
    if (num(r.target_price) > 0) {
        return { price: round(num(r.target_price)), currency: String(r.target_currency || "EUR").toUpperCase(), source: "manual", details: { set_by: r.target_by || "логіст" } };
    }
    let t: Any = null;
    try {
        t = await furaTarget(r);
    } catch (e) {
        console.error("furaTarget:", e);
    }
    const src = (x: Any) => (x ? { n: x.n, median: round(x.med), min: round(x.min), max: round(x.max), currency: x.cur, days: x.days, level: x.level, fresh: !!x.fresh } : null);
    if (t?.target && !t.weak) {
        return {
            price: round(t.target), currency: t.cur, source: "fura",
            details: { logists: src(t.logist), lardi: src(t.lardi), trucks: src(t.trucks), lo: t.lo || null, hi: t.hi || null, trend: t.trend || null },
        };
    }
    const h = await historyTarget(r, s);
    if (h.price) return h;
    // мало даних — даємо орієнтир, але з позначкою (машину по ньому автоматично не бронюємо)
    if (t?.target) return { price: null, currency: null, source: null, details: { weak: { price: round(t.target), currency: t.cur }, note: "мало цін — лише орієнтир, без автобронювання" } };
    return h;
}

/* ================================================================== */
/* Розрахунок «Цільової ставки» — той самий, що в картці запиту         */
/* (копія з target-rate.js; міняєте там — поміняйте й тут)             */
/* ================================================================== */

const T_ISO = {
    "УКРАЇНА": "UA", "ПОЛЬША": "PL", "ПОЛЬЩА": "PL", "НІМЕЧЧИНА": "DE", "ЛИТВА": "LT", "ЛАТВІЯ": "LV", "ЕСТОНІЯ": "EE",
    "ЧЕХІЯ": "CZ", "СЛОВАЧЧИНА": "SK", "УГОРЩИНА": "HU", "РУМУНІЯ": "RO", "МОЛДОВА": "MD", "БОЛГАРІЯ": "BG",
    "АВСТРІЯ": "AT", "НІДЕРЛАНДИ": "NL", "БЕЛЬГІЯ": "BE", "ФРАНЦІЯ": "FR", "ІТАЛІЯ": "IT", "ІСПАНІЯ": "ES",
    "ПОРТУГАЛІЯ": "PT", "ДАНІЯ": "DK", "ШВЕЦІЯ": "SE", "ФІНЛЯНДІЯ": "FI", "ВЕЛИКОБРИТАНІЯ": "GB", "ТУРЕЧЧИНА": "TR",
    "ГРУЗІЯ": "GE", "ВІРМЕНІЯ": "AM", "АЗЕРБАЙДЖАН": "AZ", "КАЗАХСТАН": "KZ", "УЗБЕКИСТАН": "UZ", "СЛОВЕНІЯ": "SI",
    "ХОРВАТІЯ": "HR", "СЕРБІЯ": "RS", "ГРЕЦІЯ": "GR", "ШВЕЙЦАРІЯ": "CH",
};
const LOGIST_DAYS = 30;
const LARDI_DAYS = 30;
const MIN_LOGIST = 2; // скільки відповідей треба на рівні, щоб ним користуватися
const MIN_LARDI = 3;
const LEVEL = { 3: "та сама область / воєводство / квадрат", 2: "сусідні області / той самий округ", 1: "та сама частина країни", 0: "ті самі країни" };
const FRESH_DAYS = 7; // ціна міняється щотижня — беремо останні 7 днів; старіші лише якщо свіжих немає (з ⚠)

const tNum = (v) => {
    const m = String(v ?? "").replace(/\s/g, "").replace(",", ".").match(/\d+(\.\d+)?/);
    return m ? Number(m[0]) : 0;
};
const tMedian = (arr) => {
    const a = [...arr].sort((x, y) => x - y);
    if (!a.length) return 0;
    const m = Math.floor(a.length / 2);
    return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2;
};
const r50 = (v) => Math.round(v / 50) * 50;
const norm = (s) => String(s || "").toLowerCase().replace(/ё/g, "е").replace(/^(м\.|с\.|смт\.?|г\.)\s*/, "").replace(/[«»"'`’]/g, "").trim();
const regionKey = (s) => norm(s).replace(/\s*(область|обл\.?|воєводство|воєв\.?|край|земля|регіон|county)\s*$/i, "").split(/[\s-]+/)[0] || "";

// Частина країни: Польща — перша цифра індексу (поштові округи), Україна — захід / південь / центр-схід
const PL_REG = { "поморське": "8", "куявсько": "8", "мазовецьке": "0", "підляське": "1", "вармінсько": "1", "люблінське": "2", "свєнтокшиське": "2", "малопольське": "3", "підкарпатське": "3", "сілезьке": "4", "опольське": "4", "нижньосілезьке": "5", "великопольське": "6", "любуське": "6", "західнопоморське": "7", "лодзинське": "9", "лодзьке": "9" };
function macroOf(cc, p) {
    if (cc === "PL") {
        if (p.zone) return "pl" + p.zone[0];
        const k = Object.keys(PL_REG).find((x) => p.region && p.region.startsWith(x.slice(0, 6)));
        return k ? "pl" + PL_REG[k] : "";
    }
    if (cc === "UA") {
        const r = p.region || "";
        if (/^(львів|волин|рівн|терноп|івано|закарпат|чернів|хмельн)/.test(r)) return "ua-w";
        if (/^(одес|микола|херсон)/.test(r)) return "ua-s";
        if (r || /^київ/.test(p.town)) return "ua-c";
        return "";
    }
    return p.zone ? cc + p.zone[0] : "";
}
function placeOfAddress(addr, cc) {
    const parts = String(addr || "").split(",").map((x) => x.trim()).filter(Boolean);
    const pc = String(addr || "").match(/\b(\d{2})[-\s]?\d{2,4}\b/);
    const reg = parts.find((p) => /(обл|воєв|край|область|земля)/i.test(p)) || (parts.length > 1 ? parts[parts.length - 1] : "");
    const p = { town: norm(parts[0]), zone: pc ? pc[1] : "", region: /\d/.test(reg) ? "" : regionKey(reg) };
    p.macro = macroOf(cc, p);
    return p;
}
const placeOfLardi = (cc, town, region, zone) => {
    const p = { town: norm(town), zone: String(zone || "").slice(0, 2), region: regionKey(region) };
    p.macro = macroOf(cc, p);
    return p;
};

// Області України та їхні сусіди (за початком назви)
const UA_OBL = ["вінниц", "волин", "дніпро", "донец", "житомир", "закарпат", "запоріз", "івано", "київ", "кіровоград", "луган", "львів", "микола", "одес", "полтав", "рівн", "сум", "терноп", "харків", "херсон", "хмельн", "черкас", "чернівец", "черніг"];
const UA_NEAR = {
    вінниц: ["житомир", "київ", "черкас", "кіровоград", "одес", "хмельн", "чернівец"], волин: ["львів", "рівн"],
    дніпро: ["харків", "полтав", "кіровоград", "микола", "херсон", "запоріз", "донец"], донец: ["дніпро", "харків", "луган", "запоріз"],
    житомир: ["рівн", "хмельн", "вінниц", "київ"], закарпат: ["львів", "івано"], запоріз: ["дніпро", "донец", "херсон"],
    івано: ["львів", "закарпат", "чернівец", "терноп"], київ: ["житомир", "вінниц", "черкас", "полтав", "черніг"],
    кіровоград: ["вінниц", "черкас", "полтав", "дніпро", "микола", "одес"], луган: ["донец", "харків"],
    львів: ["волин", "рівн", "терноп", "івано", "закарпат"], микола: ["одес", "кіровоград", "дніпро", "херсон"],
    одес: ["микола", "кіровоград", "вінниц"], полтав: ["київ", "черкас", "кіровоград", "дніпро", "харків", "сум", "черніг"],
    рівн: ["волин", "львів", "терноп", "хмельн", "житомир"], сум: ["черніг", "полтав", "харків"],
    терноп: ["рівн", "львів", "івано", "чернівец", "хмельн"], харків: ["сум", "полтав", "дніпро", "донец", "луган"],
    херсон: ["микола", "дніпро", "запоріз"], хмельн: ["рівн", "терноп", "чернівец", "вінниц", "житомир"],
    черкас: ["київ", "вінниц", "кіровоград", "полтав"], чернівец: ["івано", "терноп", "хмельн", "вінниц"], черніг: ["київ", "полтав", "сум"],
};
const UA_CITY = { "київ": "київ", "львів": "львів", "одеса": "одес", "дніпро": "дніпро", "харків": "харків", "запоріжжя": "запоріз", "вінниця": "вінниц", "луцьк": "волин", "рівне": "рівн", "тернопіль": "терноп", "ужгород": "закарпат", "мукачево": "закарпат", "чернівці": "чернівец", "хмельницький": "хмельн", "житомир": "житомир", "черкаси": "черкас", "полтава": "полтав", "суми": "сум", "чернігів": "черніг", "миколаїв": "микола", "херсон": "херсон", "кропивницький": "кіровоград", "бровари": "київ", "бориспіль": "київ", "біла церква": "київ" };
const uaObl = (p) => UA_OBL.find((k) => (p.region || "").startsWith(k)) || UA_CITY[p.town] || "";

// Україна: та сама область → сусідні області → та сама частина країни.
// Інші країни: не місто, а воєводство / регіон або квадрат (2 цифри індексу) → той самий поштовий округ (1 цифра).
// «Ґданськ (Поморське, 80)» — щоб було видно область / квадрат
const cap1 = (w) => (w ? w.charAt(0).toUpperCase() + w.slice(1) : "");
const placeLabelL = (town, region, zone) => {
    const reg = String(region || "").split(/\s+/)[0];
    const extra = [reg && norm(reg) !== norm(town) ? reg : "", zone ? String(zone).slice(0, 2) : ""].filter(Boolean).join(", ");
    return town ? `${town}${extra ? ` (${extra})` : ""}` : reg;
};
function placeLabel(addr, cc) {
    const parts = String(addr || "").split(",").map((x) => x.trim()).filter(Boolean);
    const p = placeOfAddress(addr, cc);
    const raw = parts.slice(1).find((x) => /(обл|воєв|край|область|земля)/i.test(x)) || (p.region ? cap1(p.region) : "");
    return parts[0] ? placeLabelL(parts[0], raw, p.zone) : "";
}

function closeness(a, b, cc) {
    if (!a || !b) return 0;
    if (cc === "UA") {
        const x = uaObl(a), y = uaObl(b);
        if (x && x === y) return 3;
        if (x && y && (UA_NEAR[x] || []).includes(y)) return 2;
        if (a.macro && a.macro === b.macro) return 1;
        return 0;
    }
    if ((a.zone && a.zone === b.zone) || (a.region && a.region === b.region) || (a.town && a.town === b.town)) return 3;
    if (a.macro && a.macro === b.macro) return 2;
    return 0;
}
const routeLevel = (la, ua, lb, ub, ca, cb) => Math.min(closeness(la, lb, ca), closeness(ua, ub, cb));
const tBodyWords = (s) =>
    String(s || "")
        .toLowerCase()
        .split(/[;,/]+/)
        .map((x) => x.trim().split(/\s+/)[0])
        .filter(Boolean);

const bkey = (ref, name) => (ref ? "r:" + ref : "n:" + String(name || "").trim().toLowerCase());
const tCache = new Map(); // "UA|PL" → { at, reqs, lardi }

async function fetchDir(r) {
    const key = `${r.load_country}|${r.unload_country}`;
    const hit = tCache.get(key);
    if (hit && Date.now() - hit.at < 10 * 60 * 1000) return hit;
    const sinceL = new Date(Date.now() - LOGIST_DAYS * 864e5).toISOString();
    const sinceD = new Date(Date.now() - LARDI_DAYS * 864e5).toISOString();
    const a = T_ISO[String(r.load_country || "").toUpperCase()];
    const b = T_ISO[String(r.unload_country || "").toUpperCase()];
    const [q1, q2, q3, q4, q5] = await Promise.all([
        db
            .from("requests")
            .select("id, created_at, client, load_country, unload_country, load_address, unload_address, transport_type, weight, answers, offers, logistician, logistician_id, logist_notes, answered_at, chosen_offer")
            .eq("load_country", r.load_country)
            .eq("unload_country", r.unload_country)
            .gte("created_at", sinceL)
            .order("created_at", { ascending: false })
            .limit(300),
        a && b
            ? db
                  .from("lardi_cargo")
                  .select("id, seen_first, seen_last, date_from, from_country, to_country, from_town, from_region, from_zone, to_town, to_region, to_zone, price, currency, body_types, mass_t, payment_unit, owner_name, owner_type, owner_ref")
                  .eq("from_country", a)
                  .eq("to_country", b)
                  .gte("seen_last", sinceD)
                  .gt("price", 0)
                  .order("seen_last", { ascending: false })
                  .limit(1000)
            : Promise.resolve({ data: [] }),
        a && b
            ? db
                  .from("lardi_trucks")
                  .select("id, seen_first, seen_last, from_country, to_country, from_town, from_region, from_zone, to_town, to_region, to_zone, price, currency, body_types, mass_t, payment_unit, owner_name, owner_ref, carrier_id")
                  .eq("from_country", a)
                  .eq("to_country", b)
                  .gte("seen_last", sinceD)
                  .gt("price", 0)
                  .order("seen_last", { ascending: false })
                  .limit(300)
                  .then((x) => x, () => ({ data: [] }))
            : Promise.resolve({ data: [] }),
        db.from("lardi_runs").select("finished_at, kind").not("finished_at", "is", null).order("finished_at", { ascending: false }).limit(1).then((x) => x, () => ({ data: [] })),
        db.from("lardi_blocked").select("key, name, blocked_by").then((x) => x, () => ({ data: [] })),
    ]);
    const res = { at: Date.now(), reqs: q1.data || [], lardi: q2.data || [], trucks: q3?.data || [], lardiAt: q4?.data?.[0]?.finished_at || null, blocked: q5?.data || [] };
    tCache.set(key, res);
    return res;
}

// Головна валюта: та, в якій найбільше цін
function mainCurrency(items) {
    const c = {};
    for (const x of items) c[x.cur] = (c[x.cur] || 0) + 1;
    return Object.keys(c).sort((p, q) => c[q] - c[p])[0] || "EUR";
}

// Вікно днів росте поступово: 7 → 14 → 21 → 30 (не більше). Спершу найближчий маршрут (область / сусідні / частина країни)
// у вікні 7 і 14 днів; потім ті самі рівні за 21–30 днів; «ті самі країни» — лише якщо ближчого немає зовсім.
const WINDOWS = [7, 14, 21, 30]; // максимум 30 днів
const IN_TARGET_DAYS = 14; // у підсумок ідуть джерела з цінами не старше 14 днів (якщо такі є)
function pickLevel(items, min) {
    const ageOk = (x, d) => new Date(x.at || 0).getTime() >= Date.now() - d * 864e5;
    const tries = [];
    for (const d of [7, 14]) for (const lv of [3, 2, 1]) tries.push([lv, d]);
    for (const d of [21, 30]) for (const lv of [3, 2, 1]) tries.push([lv, d]);
    for (const d of WINDOWS) tries.push([0, d]);
    const pack = (lv, d, use) => ({ level: lv, use, days: d, fresh: d <= IN_TARGET_DAYS, oldest: use.reduce((m, x) => (x.at && (!m || String(x.at) < m) ? String(x.at) : m), "") });
    for (const [lv, d] of tries) {
        const use = items.filter((x) => x.level >= lv && ageOk(x, d));
        if (use.length >= min) return pack(lv, d, use);
    }
    // замало навіть за 30 днів — показуємо, що є, але в підсумок не беремо
    const d = WINDOWS.find((w) => items.every((x) => ageOk(x, w))) || 30;
    return { ...pack(0, d, items), fresh: false, few: true };
}

// Вага: «22т», «22 000 кг», «до 20 т» → тонни; клас: бус / до 10 т / до 17 т / фура
const tons = (v) => {
    const n = tNum(v);
    if (!n) return 0;
    return /кг|kg/i.test(String(v)) || n > 100 ? n / 1000 : n;
};
const wClass = (t) => (!t ? 0 : t <= 3.5 ? 1 : t <= 10 ? 2 : t <= 17 ? 3 : 4);
const W_LABEL = { 1: "до 3,5 т", 2: "3,5–10 т", 3: "10–17 т", 4: "від 17 т" };
function preferWeight(items, wantT, min) {
    const c = wClass(wantT);
    if (!c) return { use: items, wsame: 0 };
    const same = items.filter((x) => !x.t || wClass(x.t) === c);
    return same.length >= min ? { use: same, wsame: c } : { use: items, wsame: 0 };
}
const pct = (arr, q) => {
    const a = [...arr].sort((x, y) => x - y);
    if (!a.length) return 0;
    const i = (a.length - 1) * q, lo = Math.floor(i), hi = Math.ceil(i);
    return a[lo] + (a[hi] - a[lo]) * (i - lo);
};

function preferBody(items, want, min) {
    if (!want.length) return { use: items, same: false };
    const same = items.filter((x) => x.body.some((w) => want.some((v) => w.startsWith(v.slice(0, 4)))));
    return same.length >= min ? { use: same, same: true } : { use: items, same: false };
}

async function furaTarget(r) {
    if (!r?.load_country || !r?.unload_country) return null;
    const { reqs, lardi, trucks, lardiAt, blocked } = await fetchDir(r);
    const ca = T_ISO[String(r.load_country || "").toUpperCase()], cb = T_ISO[String(r.unload_country || "").toUpperCase()];
    const lp = placeOfAddress(r.load_address, ca);
    const up = placeOfAddress(r.unload_address, cb);
    const want = tBodyWords(r.transport_type);
    const wantT = tons(r.weight);
    const answersOf = (x) => (Array.isArray(x.answers) && x.answers.length ? x.answers : Array.isArray(x.offers) && x.offers.length ? [{ logist_id: x.logistician_id || null, logist: x.logistician || "", offers: x.offers, at: x.answered_at || null }] : []);

    // 1. Відповіді логістів на схожі запити
    let lg = [];
    for (const q of reqs) {
        if (String(q.id) === String(r.id) || q.load_country !== r.load_country || q.unload_country !== r.unload_country) continue;
        const level = routeLevel(lp, up, placeOfAddress(q.load_address, ca), placeOfAddress(q.unload_address, cb), ca, cb);
        const chosen = q.chosen_offer || null;
        for (const a of answersOf(q)) {
            for (const [i, o] of (a.offers || []).entries()) {
                const p = tNum(o.price);
                if (!(p > 50)) continue;
                lg.push({
                    price: p,
                    cur: String(o.currency || "EUR").toUpperCase(),
                    level,
                    body: tBodyWords(q.transport_type),
                    at: a.at || q.answered_at || q.created_at,
                    who: a.logist || "",
                    t: tons(q.weight),
                    route: [[q.load_address, ca], [q.unload_address, cb]].map(([a, c]) => placeLabel(a, c)).filter(Boolean).join(" → "),
                    client: q.client,
                    id: q.id,
                    chosen: !!chosen && String(chosen.logist_id ?? "") === String(a.logist_id ?? "") && Number(chosen.index ?? chosen.offer_index ?? -1) === i,
                });
            }
        }
    }
    // 2. Lardi: вантажі (хто виставив вантаж і за скільки) і машини (за скільки перевізник готовий їхати)
    // Заблоковані компанії (ті самі, що на сторінці «Ларді»: r:<профіль> або n:<назва>) — не рахуємо
    const BL = new Set((blocked || []).map((b) => b.key));
    let hidden = 0;
    const isBl = (x) => BL.has(bkey(x.owner_ref, null)) || BL.has(bkey(null, x.owner_name));
    const lardiRows = (rows) =>
        rows
            .filter((x) => x.from_country === ca && x.to_country === cb)
            .filter((x) => (isBl(x) ? (hidden++, false) : true))
            .filter((x) => !x.payment_unit || /рейс/i.test(String(x.payment_unit)))
            .map((x) => ({
                price: tNum(x.price),
                cur: String(x.currency || "EUR").toUpperCase(),
                level: routeLevel(lp, up, placeOfLardi(ca, x.from_town, x.from_region, x.from_zone), placeOfLardi(cb, x.to_town, x.to_region, x.to_zone), ca, cb),
                body: tBodyWords(x.body_types),
                at: x.seen_last,
                born: x.seen_first || x.seen_last,
                route: `${placeLabelL(x.from_town, x.from_region, x.from_zone) || "?"} → ${placeLabelL(x.to_town, x.to_region, x.to_zone) || "будь-куди"}`,
                mass: x.mass_t,
                t: tNum(x.mass_t),
                who: x.owner_name || "",
                bkey: x.owner_ref ? bkey(x.owner_ref, null) : bkey(null, x.owner_name),
                type: x.owner_type || "",
                carrier_id: x.carrier_id || null,
                id: x.id,
            }))
            .filter((x) => x.price > 50);

    const summarize = (items, min) => {
        if (!items.length) return null;
        const cur = mainCurrency(items);
        items = items.filter((x) => x.cur === cur);
        const w = preferWeight(items, wantT, min);
        const b = preferBody(w.use, want, min);
        const p = pickLevel(b.use, min);
        const prices = p.use.map((x) => x.price);
        const byType = {};
        for (const x of p.use) if (x.type) (byType[x.type] = byType[x.type] || []).push(x.price);
        // Зміна ціни: цей тиждень проти минулого (той самий рівень близькості маршруту)
        const day = 864e5, nowT = Date.now();
        const pool = b.use.filter((x) => x.level >= p.level);
        const when = (x) => new Date(x.born || x.at || 0).getTime();
        const thisW = pool.filter((x) => nowT - when(x) <= 7 * day).map((x) => x.price);
        const prevW = pool.filter((x) => nowT - when(x) > 7 * day && nowT - when(x) <= 14 * day).map((x) => x.price);
        // % рахуємо від тієї ціни, яку показуємо (медіана джерела), щоб знак збігався з цифрами
        const nowMed = tMedian(prices);
        const trend = thisW.length >= 2 && prevW.length >= 2 ? { now: nowMed, prev: tMedian(prevW), pct: Math.round(((nowMed - tMedian(prevW)) / tMedian(prevW)) * 100) } : null;
        return {
            trend,
            cur, med: tMedian(prices), min: Math.min(...prices), max: Math.max(...prices), n: p.use.length, level: p.level, fresh: p.fresh, days: p.days, few: p.few, oldest: p.oldest, same: b.same, wsame: w.wsame, prices,
            types: Object.entries(byType).map(([k, v]) => ({ type: k, med: tMedian(v), n: v.length })),
            list: [...b.use].sort((x, y) => y.level - x.level || String(y.at).localeCompare(String(x.at))),
        };
    };

    const out = { cur: null, lp, up, lardiAt, blocked: blocked || [] };
    out.logist = summarize(lg, MIN_LOGIST);
    out.lardi = summarize(lardiRows(lardi), MIN_LARDI);
    out.trucks = summarize(lardiRows(trucks || []), 2);
    out.hidden = hidden;

    // Підсумок: середнє медіан усіх джерел в одній валюті (валюта — логістів, інакше першого джерела)
    const srcs = [out.logist, out.lardi, out.trucks].filter(Boolean);
    out.cur = srcs[0]?.cur || null;
    let same = srcs.filter((x) => x.cur === out.cur && !x.few);
    if (!same.length) same = srcs.filter((x) => x.cur === out.cur);
    // є свіжі джерела (7 днів) — старі в підсумок не беремо, лише показуємо
    if (same.some((x) => x.fresh)) same.filter((x) => !x.fresh).forEach((x) => (x.skipped = true));
    if (same.some((x) => x.fresh)) same = same.filter((x) => x.fresh);
    out.target = same.length ? r50(same.reduce((s2, x) => s2 + x.med, 0) / same.length) : 0;
    out.used = same.length;
    // Загальна зміна за тиждень: ті самі джерела зараз проти минулого тижня (знак збігається з цифрами джерел)
    const withT = same.filter((x) => x.trend);
    if (withT.length && out.target) {
        const nowA = withT.reduce((a, x) => a + x.med, 0) / withT.length;
        const prevA = withT.reduce((a, x) => a + x.trend.prev, 0) / withT.length;
        if (prevA) out.trend = { pct: Math.round(((nowA - prevA) / prevA) * 100), prev: r50(prevA) };
    }
    // «від – до»: середина ринку (20–80 %) по всіх цінах, що пішли в розрахунок
    const all = same.flatMap((x) => x.prices);
    if (all.length) { out.lo = r50(pct(all, 0.2)); out.hi = r50(pct(all, 0.8)); }
    out.weak = same.reduce((s2, x) => s2 + x.n, 0) < 3 || same.some((x) => !x.fresh);
    return out;
}

/* ---------- Розмітка ---------- */

/* ================================================================== */
/* Пул перевізників і рейтинг                                          */
/* ================================================================== */

export type Cand = { carrier: Any; score: number; reasons: string[]; qualified: boolean; why_not?: string };

export function rankPool(r: Any, ctx: { carriers: Any[]; deals: Any[]; routes: Any[]; feedback: Any[]; bids: Any[]; askedHere: Set<string> }, s: Record<string, Any>): Cand[] {
    const now = Date.now();
    const d = directionOf(r);
    const lk = countryKey(r.load_country), uk = countryKey(r.unload_country);
    const want = bodyWords(r.transport_type);
    const dealsBy = new Map<string, Any[]>();
    for (const x of ctx.deals) if (x.carrier_id) (dealsBy.get(String(x.carrier_id)) || dealsBy.set(String(x.carrier_id), []).get(String(x.carrier_id))!).push(x);
    const routesBy = new Map<string, Any[]>();
    for (const x of ctx.routes) (routesBy.get(String(x.edrpou)) || routesBy.set(String(x.edrpou), []).get(String(x.edrpou))!).push(x);
    const negBy = new Map<string, number>();
    for (const f of ctx.feedback) if (NEGATIVE.test(String(f.outcome))) negBy.set(String(f.carrier_id), (negBy.get(String(f.carrier_id)) || 0) + 1);
    const bidsBy = new Map<string, Any[]>();
    for (const b of ctx.bids) (bidsBy.get(String(b.carrier_id)) || bidsBy.set(String(b.carrier_id), []).get(String(b.carrier_id))!).push(b);
    const dayAgo = now - DAY;

    const out: Cand[] = [];
    for (const c of ctx.carriers) {
        const id = String(c.id);
        if (ctx.askedHere.has(id)) continue;
        const reasons: string[] = [];
        let score = 0;
        let why_not = "";

        const myDeals = dealsBy.get(id) || [];
        const dirDeals = myDeals.filter((x) => countryKey(x.load_country) === lk && countryKey(x.unload_country) === uk);
        const neg = negBy.get(id) || 0;
        const myBids = bidsBy.get(id) || [];
        const asksToday = myBids.filter((b) => ts(b.created_at) > dayAgo && b.dispatch_run_id).length;
        const hiddenUntil = ts(c.match_hidden_until);
        const hidden = c.match_hidden_at && (!isFinite(hiddenUntil) || hiddenUntil > now);

        // Хто взагалі може отримати автоматичний запит
        if (c.dispatch_blocked) why_not = "позначка «Не писати автоматично»";
        else if (!c.tg_chat_id) why_not = "не підключений до Telegram";
        else if (hidden) why_not = "прихований з підбору";
        else if (!c.dispatch_trusted && myDeals.length < s.min_deals) why_not = `угод з нами ${myDeals.length} (треба ${s.min_deals})`;
        else if (neg > s.max_neg_feedback) why_not = `негативних відгуків за 60 днів: ${neg}`;
        else if (asksToday >= s.max_asks_per_day) why_not = `сьогодні вже ${asksToday} автозапитів`;

        // Кузов: якщо в обох вказано й немає збігу — не пропонуємо
        const has = bodyWords(c.trailer_type);
        if (!why_not && want.length && has.length && !has.some((w) => want.includes(w))) why_not = `кузов ${c.trailer_type} ≠ ${r.transport_type}`;

        // Бали
        if (dirDeals.length) {
            score += Math.min(30, dirDeals.length * 10);
            reasons.push(`${dirDeals.length} угод з нами цим напрямком`);
        } else if (myDeals.length) {
            score += Math.min(10, myDeals.length * 2);
            reasons.push(`${myDeals.length} угод з нами`);
        }
        if (c.dispatch_trusted) {
            score += 8;
            reasons.push("довірений");
        }
        if (d) {
            const rr = (routesBy.get(String(c.edrpou || "")) || []).filter((x) => x.direction === d.dir && countryKey(x.country) === d.country);
            const trucks = rr.reduce((a, x) => a + (num(x.trucks) || 1), 0);
            if (trucks) {
                score += Math.min(25, 5 + trucks);
                reasons.push(`митна база: ${trucks} машин ${d.dir === "Імпорт" ? "з" : "в"} ${d.country.toLowerCase()} за пів року`);
            }
        }
        if (want.length && has.some((w) => want.includes(w))) {
            score += 6;
            reasons.push(`кузов ${has.filter((w) => want.includes(w)).join(", ").toLowerCase()}`);
        }
        const asked90 = myBids.length;
        const answered90 = myBids.filter((b) => b.status !== "asked").length;
        if (asked90 >= 3) {
            const rate = answered90 / asked90;
            score += Math.round((rate - 0.5) * 20);
            reasons.push(`відповідає на ${Math.round(rate * 100)}% запитів`);
        }
        const won = myBids.filter((b) => b.won_at).length;
        if (won) {
            score += Math.min(10, won * 3);
            reasons.push(`виграв ${won} автопідборів`);
        }
        if (num(c.rating) > 0) score += num(c.rating) * 2;
        if (neg) {
            score -= neg * 10;
            reasons.push(`негативних відгуків: ${neg}`);
        }
        out.push({ carrier: c, score, reasons, qualified: !why_not, why_not: why_not || undefined });
    }
    return out.sort((a, b) => Number(b.qualified) - Number(a.qualified) || b.score - a.score);
}
const NEGATIVE = /не відпов|немає такого|не взяв|зірвав|запіз|відмов|не подав|погано|обман/i;

// Supabase віддає не більше 1000 рядків за раз — читаємо сторінками
async function pageAll(build: () => Any, max = 30000) {
    const out: Any[] = [];
    for (let from = 0; from < max; from += 1000) {
        const { data, error } = await build().range(from, from + 999);
        if (error) break;
        out.push(...(data || []));
        if (!data || data.length < 1000) break;
    }
    return { data: out };
}

async function poolFor(r: Any, s: Record<string, Any>): Promise<Cand[]> {
    if (s.__sandbox) {
        const { data } = await db.from("carriers").select("*").eq("is_test", true).limit(50);
        const { data: here } = await db.from("carrier_bids").select("carrier_id").eq("request_id", r.id);
        const asked = new Set((here || []).map((x: Any) => String(x.carrier_id)));
        return (data || []).map((c: Any) => ({
            carrier: c, score: 100, reasons: ["тестовий перевізник (пісочниця)"],
            qualified: !asked.has(String(c.id)), why_not: asked.has(String(c.id)) ? "уже запитали" : undefined,
        }));
    }
    const since90 = new Date(Date.now() - 90 * DAY).toISOString();
    const since365 = new Date(Date.now() - 365 * DAY).toISOString();
    const since60 = new Date(Date.now() - 60 * DAY).toISOString();
    const month6 = new Date(Date.now() - 183 * DAY).toISOString().slice(0, 7);
    const d = directionOf(r);
    // Автозапит може отримати лише перевізник з Telegram; без Telegram — лише довірені/заблоковані (щоб показати «чому ні»)
    const [withTg, flagged, deals, feedback, bids, here, routes] = await Promise.all([
        pageAll(() => db.from("carriers").select("*").not("tg_chat_id", "is", null).order("id")),
        db.from("carriers").select("*").is("tg_chat_id", null).or("dispatch_trusted.eq.true,dispatch_blocked.eq.true").limit(500).then((x: Any) => x, () => ({ data: [] })),
        pageAll(() => db.from("deals").select("carrier_id, load_country, unload_country, created_at").gte("created_at", since365).order("created_at")),
        pageAll(() => db.from("carrier_feedback").select("carrier_id, outcome, created_at").gte("created_at", since60).order("created_at")).then((x: Any) => x, () => ({ data: [] })),
        pageAll(() => db.from("carrier_bids").select("carrier_id, status, created_at, won_at, dispatch_run_id").gte("created_at", since90).order("created_at")),
        db.from("carrier_bids").select("carrier_id").eq("request_id", r.id),
        d ? pageAll(() => db.from("carrier_routes").select("edrpou, direction, country, month, trucks").eq("direction", d.dir).gte("month", month6).order("edrpou")).then((x: Any) => x, () => ({ data: [] })) : Promise.resolve({ data: [] }),
    ]);
    // тестові перевізники (пісочниця) ніколи не отримують справжніх запитів
    const carriers = { data: [...(withTg.data || []), ...((flagged as Any).data || [])].filter((c: Any) => !c.is_test) };
    return rankPool(r, {
        carriers: carriers.data || [],
        deals: deals.data || [],
        routes: (routes as Any).data || [],
        feedback: (feedback as Any).data || [],
        bids: bids.data || [],
        askedHere: new Set((here.data || []).map((x: Any) => String(x.carrier_id))),
    }, s);
}

/* ================================================================== */
/* Telegram і журнал                                                   */
/* ================================================================== */

async function tg(chatId: unknown, text: string, button?: { text: string; url: string }) {
    if (!BOT_TOKEN || !chatId) return null;
    try {
        const res = await fetch(`https://api.telegram.org/bot${BOT_TOKEN}/sendMessage`, {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({
                chat_id: Number(chatId),
                text,
                parse_mode: "HTML",
                disable_web_page_preview: true,
                ...(button ? { reply_markup: { inline_keyboard: [[button]] } } : {}),
            }),
        });
        return await res.json();
    } catch (e) {
        console.error("telegram:", e);
        return null;
    }
}

async function logEvent(run: Any, type: string, text: string, data?: Any) {
    await db.from("dispatch_events").insert({ run_id: run?.id ?? null, request_id: run?.request_id ?? null, type, text: clip(text, 1000), data: data ?? null });
}

const staffIdsOf = (r: Any) =>
    [...new Set([r.logistician_id, ...(Array.isArray(r.logistician_ids) ? r.logistician_ids : []), r.sales_id].filter(Boolean).map(String))];

const hasRole = (x: Any, role: string) => (Array.isArray(x.roles) && x.roles.length ? x.roles : [x.role]).map(String).includes(role);
async function notifyStaff(r: Any, text: string) {
    let ids = staffIdsOf(r);
    const { data: staff } = await db.from("staff").select("id, role, roles, telegram_chat_id, active").eq("active", true);
    const list = staff || [];
    // нікого не призначено: справжній запит — керівнику; тестовий (пісочниця) — лише розробнику, не директору
    if (!ids.length) {
        const role = (await isTestRequest(r)) ? "dev" : "head";
        ids = list.filter((x: Any) => hasRole(x, role)).map((x: Any) => String(x.id));
    }
    for (const x of list) if (ids.includes(String(x.id)) && x.telegram_chat_id) await tg(x.telegram_chat_id, text, { text: "Відкрити запит", url: `${APP_URL}/requests.html?open=${r.id}` });
}

// Лише те, що можна казати перевізнику: без клієнта, цін і нотаток
function carrierFacts(r: Any) {
    const rows: [string, unknown][] = [
        ["Завантаження", [r.load_country, r.load_address].filter(Boolean).join(", ")],
        ["Вивантаження", [r.unload_country, r.unload_address].filter(Boolean).join(", ")],
        ["Дата", r.desired_date ? (r.desired_date_to && r.desired_date_to !== r.desired_date ? `${ddmm(r.desired_date)} – ${ddmm(r.desired_date_to)}` : ddmm(r.desired_date)) : ""],
        ["Вантаж", r.cargo],
        ["Авто", r.transport_type],
        ["Вага", r.weight],
        ["Замитнення", r.customs_export],
        ["Кордон", r.border_crossing],
        ["Розмитнення", r.customs_import],
    ];
    return rows.filter(([, v]) => v).map(([k, v]) => `${k}: <b>${esc(v)}</b>`).join("\n");
}

/* ================================================================== */
/* Хвилі                                                               */
/* ================================================================== */

async function getRequest(id: string) {
    const { data } = await db.from("requests").select("*").eq("id", id).maybeSingle();
    return data;
}

async function sendWave(run: Any, r: Any, s: Record<string, Any>) {
    const waveNo = (run.wave || 0) + 1;
    const size = s.wave_sizes[waveNo - 1];
    if (!size) return finishWaves(run, r, s);
    if (!inWorkHours(s)) {
        const next = nextWorkTime(s);
        await db.from("dispatch_runs").update({ next_at: next, updated_at: nowIso() }).eq("id", run.id);
        await logEvent(run, "skip", `Поза робочим часом — хвиля ${waveNo} о ${hhmm(next)}`);
        return;
    }
    const pool = await poolFor(r, s);
    const pick = pool.filter((c) => c.qualified).slice(0, size);
    if (!pick.length) {
        await logEvent(run, "skip", "Більше немає перевірених перевізників для цього напрямку", { not_qualified: pool.slice(0, 10).map((c) => ({ name: c.carrier.name, why: c.why_not })) });
        return finishWaves(run, r, s);
    }
    const wait = s.wave_wait_min[Math.min(waveNo - 1, s.wave_wait_min.length - 1)];
    const deadline = new Date(Date.now() + wait * MIN).toISOString();
    // Етап 1: показуємо перевізнику нашу ціну — він відповідає «Беру» / «Своя ціна» / «Не підходить» в один клік
    const offer = s.offer_price_to_carrier !== false && Number(run.target_price) > 0 ? { price: Number(run.target_price), currency: run.target_currency || "EUR" } : null;
    const text = offer
        ? `🚚 <b>Рейс від ${COMPANY}</b>\n\n${carrierFacts(r)}\n\n💶 Пропонуємо: <b>${offer.price} ${offer.currency}</b>\n\n` +
          `Відкрийте кнопкою нижче й натисніть <b>«Беру»</b>, <b>«Своя ціна»</b> або <b>«Не підходить»</b> — до <b>${hhmm(deadline)}</b>.\n\n${COMPANY}, відділ логістики`
        : `🚚 <b>Новий рейс від ${COMPANY}</b>\n\n${carrierFacts(r)}\n\n` +
          `Ставки приймаємо до <b>${hhmm(deadline)}</b>. Надішліть ставку й дату подачі кнопкою нижче — так ми підтвердимо швидше. ` +
          `Можна й відповіддю в цьому чаті.\n\n${COMPANY}, відділ логістики`;

    let sent = 0;
    for (const c of pick) {
        const { data: bid, error } = await db.from("carrier_bids").insert({
            request_id: r.id, carrier_id: String(c.carrier.id), carrier_name: c.carrier.name || "Перевізник",
            phone: c.carrier.phone_1 || null, status: "asked", currency: run.target_currency || "EUR",
            dispatch_run_id: run.id, wave: waveNo, note: null,
            ...(offer ? { offer_price: offer.price, offer_currency: offer.currency } : {}),
        }).select("id").single();
        if (error || !bid) {
            await logEvent(run, "error", `Не вдалося додати ${c.carrier.name}: ${error?.message || ""}`);
            continue;
        }
        const res = await tg(c.carrier.tg_chat_id, text, { text: offer ? `✅ Беру / відповісти` : "💶 Дати ставку", url: `${APP_URL}/cabinet.html` });
        // Запис для агента ставок: так текстова відповідь перевізника прив'яжеться до цього запиту
        await db.from("agent_messages").insert({
            request_id: r.id, carrier_id: String(c.carrier.id), carrier_name: c.carrier.name, direction: "out",
            status: res?.ok ? "sent" : "failed", channel: "telegram", text: text.replace(/<[^>]+>/g, ""),
            sent_at: res?.ok ? nowIso() : null, tg_message_id: res?.result?.message_id ?? null,
            error: res?.ok ? null : String(res?.description || "Telegram не прийняв повідомлення"),
        });
        if (res?.ok) sent++;
        await logEvent(run, "ask", `${res?.ok ? "Запит ставки" : "Не доставлено"}: ${c.carrier.name} (хвиля ${waveNo})`, {
            carrier_id: c.carrier.id, score: c.score, reasons: c.reasons, error: res?.ok ? null : res?.description || null,
        });
    }
    await db.from("dispatch_runs").update({
        status: "running", wave: waveNo, next_at: deadline, asked_count: (run.asked_count || 0) + pick.length, updated_at: nowIso(),
    }).eq("id", run.id);
    await logEvent(run, "wave", `Хвиля ${waveNo}: надіслано ${sent} з ${pick.length}. Чекаємо ставок до ${hhmm(deadline)}.`);
}

async function finishWaves(run: Any, r: Any, s: Record<string, Any>) {
    if (run.status === "waiting") return;
    const { data: bids } = await db.from("carrier_bids").select("carrier_name, price, currency, load_date, status").eq("request_id", r.id).eq("status", "bid").order("price");
    const best = (bids || []).slice(0, 3).map((b: Any) => `${esc(b.carrier_name)} — <b>${b.price} ${b.currency}</b>${b.load_date ? `, подача ${ddmm(b.load_date)}` : ""}`).join("\n");
    const target = run.target_price ? `${run.target_price} ${run.target_currency}` : "не визначено";
    const reason = (bids || []).length
        ? run.mode === "book"
            ? "Хвилі закінчились: підходящої ставки (≤ цільової) немає. Логіст обирає вручну."
            : "Хвилі закінчились. Ставки зібрано — логіст готує ціну."
        : "Хвилі закінчились: ставок немає. Потрібен ручний пошук.";
    await db.from("dispatch_runs").update({ status: "waiting", next_at: null, reason, updated_at: nowIso() }).eq("id", run.id);
    await logEvent(run, "notify", reason);
    await notifyStaff(r, `⚡ <b>Автопідбір: ${esc(routeShort(r))}</b>\n${esc(reason)}\nЦільова ставка: ${esc(target)}${best ? `\n\nНайкращі ставки:\n${best}` : ""}`);
}

/* ================================================================== */
/* Оцінка ставок і підтвердження                                       */
/* ================================================================== */

// Ставки, які агент «вичитав» з відповіді в Telegram, переносимо в carrier_bids (з позначкою)
async function syncTextBids(run: Any, r: Any) {
    const { data: asked } = await db.from("carrier_bids").select("id, carrier_id, created_at").eq("request_id", r.id).eq("status", "asked").eq("dispatch_run_id", run.id);
    if (!asked?.length) return;
    const { data: msgs } = await db.from("agent_messages").select("carrier_id, extracted, created_at").eq("request_id", r.id).eq("direction", "in").order("created_at", { ascending: false }).limit(200);
    for (const b of asked) {
        const m = (msgs || []).find((x: Any) => String(x.carrier_id) === String(b.carrier_id) && ts(x.created_at) >= ts(b.created_at));
        const x = m?.extracted;
        if (!x) continue;
        if (x.can_do === false && !x.price) {
            await db.from("carrier_bids").update({ status: "refused", source: "telegram", answered_at: m.created_at, updated_at: nowIso() }).eq("id", b.id);
            continue;
        }
        if (!(num(x.price) > 0)) continue;
        await db.from("carrier_bids").update({
            status: "bid", price: num(x.price), currency: ["EUR", "USD", "UAH"].includes(String(x.currency)) ? x.currency : "EUR",
            load_date: x.load_date || null, source: "telegram", answered_at: m.created_at, updated_at: nowIso(),
            note: clip(`з повідомлення: ${x.summary || ""}`, 500),
        }).eq("id", b.id);
        await logEvent(run, "bid", `Ставка з Telegram: ${num(x.price)} ${x.currency || "EUR"} (агент розібрав текст)`, { bid_id: b.id });
    }
}

// Чи можна підтвердити ставку автоматично. Повертає причину відмови або ""
export function autoConfirmBlock(b: Any, run: Any, r: Any, s: Record<string, Any>, now = Date.now()): string {
    if (b.status !== "bid" || !(num(b.price) > 0)) return "немає ставки";
    if (b.won_at || b.lost_at) return "закрита";
    if (!run.target_price) return "немає цільової ставки";
    if (String(b.currency) !== String(run.target_currency)) return `валюта ${b.currency} ≠ ${run.target_currency}`;
    if (num(b.price) > num(run.target_price)) return `${b.price} > цільової ${run.target_price}`;
    if (s.max_auto_amount && num(b.price) > s.max_auto_amount) return `більше ліміту ${s.max_auto_amount}`;
    if (b.source === "telegram" && !s.confirm_text_bids) return "ставка з тексту — підтверджує логіст";
    const at = ts(b.answered_at || b.updated_at || b.created_at);
    if (isFinite(at) && now - at > s.bid_valid_hours * HOUR) return "ставка застаріла";
    if (b.load_date && r.desired_date) {
        const last = String(r.desired_date_to || r.desired_date).slice(0, 10);
        const first = new Date(Date.parse(String(r.desired_date).slice(0, 10)) - DAY).toISOString().slice(0, 10);
        const ld = String(b.load_date).slice(0, 10);
        if (ld > last) return `подача ${ddmm(ld)} пізніше потрібної`;
        if (ld < first) return `подача ${ddmm(ld)} зарано`;
    }
    return "";
}

async function evaluate(run: Any, r: Any, s: Record<string, Any>) {
    await syncTextBids(run, r);
    const { data: bids } = await db.from("carrier_bids").select("*").eq("request_id", r.id);
    const list = bids || [];
    if (list.some((b: Any) => b.won_at)) return; // уже обрано (вручну або раніше)

    if (run.mode === "book") {
        if (!s.auto_confirm) return;
        const blocked = new Set<string>();
        const { data: cs } = await db.from("carriers").select("id, dispatch_blocked").in("id", list.map((b: Any) => b.carrier_id).filter(Boolean));
        for (const c of cs || []) if (c.dispatch_blocked) blocked.add(String(c.id));
        const good = list
            .filter((b: Any) => !autoConfirmBlock(b, run, r, s) && !blocked.has(String(b.carrier_id)))
            .sort((a: Any, b: Any) => num(a.price) - num(b.price) || ts(a.answered_at) - ts(b.answered_at));
        if (good.length) await confirmBid(run, r, good[0], "автопідбір", s);
        return;
    }
    // Прорахунок: достатньо ставок — повідомити логіста й зупинити хвилі
    const priced = list.filter((b: Any) => b.status === "bid" && num(b.price) > 0);
    // пісочниця: хвилі вже закінчились (waiting) — вистачить і однієї ставки
    const enough = priced.length >= s.quote_min_bids || (s.__sandbox && run.status === "waiting" && priced.length >= 1);
    if (enough && (["running", "scheduled"].includes(run.status) || (s.__sandbox && run.status === "waiting"))) {
        const best = [...priced].sort((a: Any, b: Any) => num(a.price) - num(b.price)).slice(0, 3);
        let reason = `Зібрано ${priced.length} ставок — хвилі зупинено, логіст готує ціну.`;
        // Пісочниця: рідкий напрямок — ціна клієнту сама, з найкращої ставки + мінімальна маржа
        if (s.__sandbox && !(num(r.client_price) > 0)) {
            const b0 = [...priced].sort((a: Any, b: Any) => num(a.price) - num(b.price))[0];
            const price = Math.ceil((num(b0.price) + num(s.min_margin || 150)) / 50) * 50;
            await db.from("requests").update({
                client_price: price, client_currency: b0.currency || "EUR", client_price_at: nowIso(), status: "Відповідь",
                client_price_note: `Ціна розрахована за ставками перевізників (${priced.length})`,
            }).eq("id", r.id);
            reason = `Зібрано ${priced.length} ставок — ціну клієнту ${price} ${b0.currency || "EUR"} показано в його кабінеті автоматично.`;
        }
        await db.from("dispatch_runs").update({ status: "done", next_at: null, reason, updated_at: nowIso() }).eq("id", run.id).in("status", ["running", "scheduled", "waiting"]);
        await logEvent(run, "notify", reason);
        await notifyStaff(r, `⚡ <b>Ставки зібрано: ${esc(routeShort(r))}</b>\n` + best.map((b: Any) => `${esc(b.carrier_name)} — <b>${b.price} ${b.currency}</b>${b.load_date ? `, подача ${ddmm(b.load_date)}` : ""}`).join("\n") +
            (run.target_price ? `\n\nЦільова ставка: ${run.target_price} ${run.target_currency}` : ""));
    }
}

// Видалити з payload колонки, яких немає в таблиці (різні версії бази)
async function insertTolerant(table: string, payload: Any) {
    const p = { ...payload };
    for (let i = 0; i < 8; i++) {
        const { data, error } = await db.from(table).insert(p).select("id").single();
        if (!error) return { data, error: null };
        const m = String(error.message || "").match(/'([a-z_0-9]+)' column/);
        if (m && m[1] in p) {
            delete p[m[1]];
            continue;
        }
        return { data: null, error };
    }
    return { data: null, error: { message: "забагато невідомих колонок" } };
}

// Курс НБУ на сьогодні у форматі CRM: скільки одиниць валюти за 1 $ (як рахує угода й «Підсумки»)
async function nbuFx(): Promise<Record<string, number> | null> {
    try {
        const res = await fetch("https://bank.gov.ua/NBUStatService/v1/statdirectory/exchange?json");
        const list = await res.json();
        const uah = (cc: string) => list.find((x: Any) => x.cc === cc)?.rate;
        const u = uah("USD"), e = uah("EUR");
        return u && e ? { USD: 1, UAH: u, EUR: +(u / e).toFixed(4) } : null;
    } catch {
        return null;
    }
}

async function createDeal(r: Any, b: Any, c: Any, s: Record<string, Any>) {
    if (!s.create_deal) return null;
    const fx = await nbuFx(); // без курсу угода показувала «0,00 $» і не йшла в «Підсумки»
    const logist = r.logistician_id || (Array.isArray(r.logistician_ids) ? r.logistician_ids[0] : null);
    let logistRow: Any = null;
    if (logist) logistRow = (await db.from("staff").select("id, full_name, phone").eq("id", logist).maybeSingle()).data;
    const cp = num(r.client_price);
    const payload: Any = {
        deal_kind: "FTL",
        request_id: r.id,
        lead_id: r.lead_id || null,
        client: r.client || null,
        sales_id: r.sales_id || null,
        sales: r.sales || null,
        logist_id: logistRow?.id || null,
        logist_name: logistRow?.full_name || r.logistician || null,
        logist_phone: logistRow?.phone || null,
        carrier_id: c?.id ? String(c.id) : b.carrier_id,
        carrier_name: c?.name || b.carrier_name,
        carrier_edrpou: c?.edrpou || null,
        carrier_phone: c?.phone_1 || b.phone || null,
        truck_plate: b.truck_plate || null,
        load_country: r.load_country || null,
        load_address: r.load_address || null,
        unload_country: r.unload_country || null,
        unload_address: r.unload_address || null,
        cargo: r.cargo || null,
        trailer_type: r.transport_type || null,
        load_date_plan: b.load_date || r.desired_date || null,
        border_crossing: r.border_crossing || null,
        services: [{
            title: "Перевезення", qty: 1,
            in_rate: cp > 0 ? cp : "", in_vat: "Без ПДВ", in_cur: cp > 0 ? String(r.client_currency || "EUR") : "EUR", in_fx: fx?.[cp > 0 ? String(r.client_currency || "EUR") : "EUR"] || "", in_pay: "",
            out_rate: num(b.price), out_vat: "Без ПДВ", out_cur: b.currency || "EUR", out_fx: fx?.[b.currency || "EUR"] || "", out_pay: "",
            note: "Створено автопідбором — перевірте умови й курси",
        }],
    };
    const { data, error } = await insertTolerant("deals", payload);
    return error ? { error: error.message } : { id: String(data!.id) };
}

// Немає логіста на запиті — ставимо сами: найменш завантаженого логіста (у пісочниці — розробника, щоб не турбувати колег)
async function ensureLogist(r: Any, s: Record<string, Any>) {
    if (r.logistician_id || (Array.isArray(r.logistician_ids) && r.logistician_ids.length)) return r;
    const { data: staff } = await db.from("staff").select("id, full_name, role, roles, active").eq("active", true);
    const pool = (staff || []).filter((x: Any) => hasRole(x, s.__sandbox ? "dev" : "logist"));
    if (!pool.length) return r;
    let pick = pool[0];
    if (pool.length > 1) {
        const { data: recent } = await db.from("deals").select("logist_id").gte("created_at", new Date(Date.now() - 14 * DAY).toISOString()).limit(5000);
        const load = new Map<string, number>();
        for (const d of recent || []) if (d.logist_id) load.set(String(d.logist_id), (load.get(String(d.logist_id)) || 0) + 1);
        pick = [...pool].sort((a: Any, b: Any) => (load.get(String(a.id)) || 0) - (load.get(String(b.id)) || 0))[0];
    }
    await db.from("requests").update({ logistician_ids: [pick.id], logistician: pick.full_name }).eq("id", r.id).then(() => {}, () => {});
    return { ...r, logistician_ids: [pick.id], logistician: pick.full_name };
}

async function confirmBid(run: Any, r0: Any, b: Any, by: string, s: Record<string, Any>) {
    const r = await ensureLogist(r0, s);
    // Захист від подвійного підтвердження (розклад і виклик з кабінету можуть збігтися)
    const { data: locked } = await db.from("dispatch_runs")
        .update({ status: "booked", won_bid_id: b.id, next_at: null, updated_at: nowIso(), reason: `Підтверджено: ${b.carrier_name}, ${b.price} ${b.currency} (${by})` })
        .eq("id", run.id).in("status", ["scheduled", "running", "waiting", "done"]).select("id");
    if (!locked?.length) return { ok: false, error: "Перевізника вже підтверджено" };
    const { data: won } = await db.from("carrier_bids").update({ won_at: nowIso(), won_by: by, updated_at: nowIso() }).eq("id", b.id).is("won_at", null).select("id");
    if (!won?.length) return { ok: false, error: "Ставку вже оброблено" };

    const { data: others } = await db.from("carrier_bids").select("id, carrier_id, carrier_name, status, price, currency").eq("request_id", r.id).neq("id", b.id).is("won_at", null);
    // Резерв: наступна найкраща ставка лишається «в запасі», решта — закрито
    const reserve = s.reserve === false ? null : [...(others || [])].filter((o: Any) => o.status === "bid" && num(o.price) > 0).sort((x: Any, y: Any) => num(x.price) - num(y.price))[0] || null;
    const losers = (others || []).filter((o: Any) => o.id !== reserve?.id);
    if (losers.length) await db.from("carrier_bids").update({ lost_at: nowIso(), updated_at: nowIso() }).in("id", losers.map((x: Any) => x.id));
    if (reserve) await db.from("carrier_bids").update({ reserve: true, updated_at: nowIso() }).eq("id", reserve.id).then(() => {}, () => {});
    // 30 хвилин на номер авто й водія (колонки з sandbox.sql; без них — просто пропускаємо)
    const due = new Date(Date.now() + num(s.details_min || 30) * MIN).toISOString();
    await db.from("carrier_bids").update({ details_due: due }).eq("id", b.id).then(() => {}, () => {});

    const ids = [b.carrier_id, ...(others || []).map((x: Any) => x.carrier_id)].filter(Boolean);
    const { data: cs } = await db.from("carriers").select("*").in("id", ids);
    const byId = new Map((cs || []).map((c: Any) => [String(c.id), c]));
    const winner = byId.get(String(b.carrier_id));

    const deal = await createDeal(r, b, winner, s);
    if (deal?.id) await db.from("dispatch_runs").update({ deal_id: deal.id }).eq("id", run.id);

    // Перевізнику — «рейс ваш»
    let logistLine = "";
    const lid = r.logistician_id || (Array.isArray(r.logistician_ids) ? r.logistician_ids[0] : null);
    if (lid) {
        const { data: l } = await db.from("staff").select("full_name, phone").eq("id", lid).maybeSingle();
        if (l) logistLine = `\nЛогіст: <b>${esc(l.full_name)}</b>${l.phone ? `, ${esc(l.phone)}` : ""}`;
    }
    await tg(winner?.tg_chat_id,
        `✅ <b>Рейс ваш!</b>\n${esc(routeShort(r))}\nСтавка: <b>${b.price} ${b.currency}</b>${b.load_date ? ` · подача ${ddmm(b.load_date)}` : ""}${logistLine}\n\n` +
        `Адреси й деталі — у кабінеті, розділ «Мої рейси». <b>Дайте номер авто й дані водія до ${hhmm(due)}</b> — інакше рейс перейде резервному перевізнику.`,
        { text: "Відкрити рейс", url: `${APP_URL}/cabinet.html` });
    // Іншим, хто дав ставку, — ввічливе «закрито»
    if (reserve) await tg(byId.get(String(reserve.carrier_id))?.tg_chat_id, `⏳ Ви в <b>резерві</b> на рейс ${esc(routeShort(r))} (ваша ставка ${reserve.price} ${reserve.currency}). Якщо обрана машина не підтвердиться — рейс ваш, ми одразу напишемо.`);
    for (const o of losers) {
        if (o.status !== "bid") continue;
        await tg(byId.get(String(o.carrier_id))?.tg_chat_id, `Дякуємо за ставку на рейс ${esc(routeShort(r))}. Цього разу обрали іншу машину — наступні рейси надішлемо вам першими.`);
    }

    await logEvent(run, "confirm", `Підтверджено (${by}): ${b.carrier_name} — ${b.price} ${b.currency}${b.load_date ? `, подача ${ddmm(b.load_date)}` : ""}` +
        (deal?.id ? ". Створено угоду." : deal?.error ? `. Угоду не створено: ${deal.error}` : "") +
        (reserve ? ` Резерв: ${reserve.carrier_name} — ${reserve.price} ${reserve.currency}.` : "") + ` Авто й водій — до ${hhmm(due)}.`, { bid_id: b.id, deal, reserve_id: reserve?.id || null });
    await notifyStaff(r,
        `✅ <b>${by === "автопідбір" ? "Автопідбір підтвердив перевізника" : "Перевізника підтверджено"}</b>\n${esc(routeShort(r))}\n` +
        `<b>${esc(b.carrier_name)}</b> — <b>${b.price} ${b.currency}</b>${b.load_date ? `, подача ${ddmm(b.load_date)}` : ""}` +
        (run.target_price ? `\nЦільова: ${run.target_price} ${run.target_currency}` : "") +
        (deal?.id ? `\nУгоду-чернетку створено — перевірте курси, умови оплати й дані авто.` : deal?.error ? `\n⚠️ Угоду не створено: ${esc(deal.error)}` : ""));
    return { ok: true, deal };
}

/* ================================================================== */
/* Запуск і розклад                                                    */
/* ================================================================== */

const CLOSED_STATUSES = ["Відмова", "Виконано"];

async function startRun(r: Any, s: Record<string, Any>, by: string, opts: Any = {}) {
    const mode = opts.mode === "book" || opts.mode === "quote" ? opts.mode : (s.confirm_types || []).includes(r.request_type) ? "book" : "quote";
    let t: Any;
    if (num(opts.target_price) > 0) {
        t = { price: round(num(opts.target_price)), currency: ["EUR", "USD", "UAH"].includes(opts.target_currency) ? opts.target_currency : "EUR", source: "manual", details: { set_by: by } };
    } else t = await computeTarget(r, s);
    const row = {
        request_id: r.id, mode, status: "scheduled", wave: 0, asked_count: 0, next_at: nowIso(),
        target_price: t.price, target_currency: t.currency, target_source: t.source, target_details: t.details,
        started_by: by, stopped_by: null, reason: null, won_bid_id: null, deal_id: null, updated_at: nowIso(),
    };
    const { data: run, error } = await db.from("dispatch_runs").upsert(row, { onConflict: "request_id" }).select("*").single();
    if (error) throw new Error(error.message);
    const tgt = t.price ? `${t.price} ${t.currency} (${SOURCE_LABEL[t.source] || t.source})` : "не визначено — машину не бронюємо, лише збираємо ставки";
    await logEvent(run, "start", `Старт (${by}): ${mode === "book" ? "пошук і бронювання машини" : "збір ставок для ціни"}. Цільова ставка: ${tgt}.`, t.details);
    return run;
}
const SOURCE_LABEL: Record<string, string> = { manual: "вручну", fura: "логісти + Lardi", history: "наші угоди", lardi: "Lardi", client_price: "ціна клієнта − маржа" };

async function step(run: Any, s0: Record<string, Any>) {
    const r = await getRequest(run.request_id);
    const s = r ? await settingsFor(r, s0) : s0;
    if (!s0.enabled && !s.__sandbox) return; // справжні запити — лише коли автопідбір увімкнено
    if (!r || CLOSED_STATUSES.includes(r.status)) {
        await db.from("dispatch_runs").update({ status: "stopped", next_at: null, reason: r ? `запит у статусі «${r.status}»` : "запит видалено", updated_at: nowIso() }).eq("id", run.id);
        return;
    }
    // логіст змінив «Свою цільову» в картці запиту — автопідбір бере її
    if (num(r.target_price) > 0 && (round(num(r.target_price)) !== round(num(run.target_price)) || run.target_source !== "manual") && run.status !== "booked") {
        const cur = String(r.target_currency || "EUR").toUpperCase();
        await db.from("dispatch_runs").update({ target_price: round(num(r.target_price)), target_currency: cur, target_source: "manual", updated_at: nowIso() }).eq("id", run.id);
        await logEvent(run, "start", `Цільову ставку взято з картки запиту: ${round(num(r.target_price))} ${cur}${r.target_by ? ` (${r.target_by})` : ""}`);
        run = { ...run, target_price: round(num(r.target_price)), target_currency: cur, target_source: "manual" };
    }
    await evaluate(run, r, s);
    const { data: fresh } = await db.from("dispatch_runs").select("*").eq("id", run.id).maybeSingle();
    if (!fresh || !["scheduled", "running"].includes(fresh.status)) {
        // waiting: ще 48 год приймаємо й оцінюємо ставки, потім — done
        if (fresh?.status === "waiting" && Date.now() - ts(fresh.updated_at) > 48 * HOUR) {
            await db.from("dispatch_runs").update({ status: "done", updated_at: nowIso() }).eq("id", run.id);
        }
        return;
    }
    await escalate(fresh, r, s);
    const { data: f2 } = await db.from("dispatch_runs").select("*").eq("id", run.id).maybeSingle();
    if (f2 && ["scheduled", "running"].includes(f2.status) && f2.next_at && ts(f2.next_at) <= Date.now()) await sendWave(f2, r, s);
}

/* Ескалація за схемою: 10 хв — багато відмов через ціну → підняти ставку; 20 хв — немає «Беру» → наступна хвиля;
   40 хв — машини немає → логісту список 5 найкращих з телефонами (дзвонить сам). Кожен крок — один раз. */
async function escalate(run: Any, r: Any, s: Record<string, Any>) {
    if (run.mode !== "book" || !["running", "waiting"].includes(run.status)) return;
    const { data: ev } = await db.from("dispatch_events").select("type, at").eq("run_id", run.id).order("at", { ascending: false }).limit(200);
    const start = (ev || []).find((e: Any) => e.type === "start");
    const since = start ? ts(start.at) : ts(run.created_at);
    const mins = (Date.now() - since) / MIN;
    const done = new Set((ev || []).filter((e: Any) => ts(e.at) >= since).map((e: Any) => e.type));
    const { data: bids } = await db.from("carrier_bids").select("*").eq("request_id", r.id);
    const list = bids || [];
    const takes = list.filter((b: Any) => b.status === "bid" && num(b.price) > 0);
    const refused = list.filter((b: Any) => b.status === "refused");
    const byPrice = refused.filter((b: Any) => b.refuse_reason === "price").length;

    if (mins >= s.esc_raise_min && !done.has("esc_raise") && refused.length >= (s.raise_hint_min || 3) && byPrice / refused.length >= (s.raise_hint_share ?? 0.5)) {
        const text = `Відмов ${refused.length}, з них через ціну ${byPrice}. Цільова ${run.target_price || "—"} ${run.target_currency || ""} схоже замала — підніміть ставку в картці запиту.`;
        await logEvent(run, "esc_raise", text);
        await notifyStaff(r, `📈 <b>Підніміть ставку: ${esc(routeShort(r))}</b>
${esc(text)}`);
    }
    if (mins >= s.esc_next_min && !done.has("esc_next") && !takes.length && run.status === "running" && run.next_at && ts(run.next_at) > Date.now()) {
        await db.from("dispatch_runs").update({ next_at: nowIso(), updated_at: nowIso() }).eq("id", run.id);
        await logEvent(run, "esc_next", `${Math.round(mins)} хв без «Беру» — кличемо наступну хвилю раніше`);
    }
    if (mins >= s.esc_call_min && !done.has("esc_call") && !takes.length) {
        const pool = await poolFor(r, { ...s, __sandbox: s.__sandbox });
        const top = pool.filter((c) => !c.why_not || c.qualified).slice(0, 5);
        const lines = top.map((c) => `• ${esc(c.carrier.name)}${c.carrier.phone_1 ? ` — ${esc(c.carrier.phone_1)}` : ""}`).join("\n");
        const text = `${Math.round(mins)} хв — машини немає. Подзвоніть найкращим${top.length ? "" : " (кандидатів немає — ручний пошук)"}.`;
        await logEvent(run, "esc_call", text, { call: top.map((c) => ({ id: c.carrier.id, name: c.carrier.name, phone: c.carrier.phone_1 || null })) });
        await notifyStaff(r, `☎️ <b>Машини немає: ${esc(routeShort(r))}</b>
${esc(text)}${lines ? `

${lines}` : ""}`);
    }
}

/* Після підтвердження: стежимо, чи дав переможець авто й водія вчасно. Ні — логісту: «передайте резерву». */
async function watchBooked(run: Any, s0: Record<string, Any>) {
    const r = await getRequest(run.request_id);
    if (!r) return;
    const s = await settingsFor(r, s0);
    if (!s0.enabled && !s.__sandbox) return;
    if (!run.won_bid_id) return;
    const { data: b } = await db.from("carrier_bids").select("*").eq("id", run.won_bid_id).maybeSingle();
    if (!b || !b.details_due || b.details_at || ts(b.details_due) > Date.now()) return;
    const { data: ev } = await db.from("dispatch_events").select("id").eq("run_id", run.id).eq("type", "esc_details").eq("data->>bid_id", String(b.id)).limit(1);
    if (ev?.length) return;
    const { data: res } = await db.from("carrier_bids").select("carrier_name, price, currency").eq("request_id", r.id).eq("reserve", true).is("won_at", null).is("lost_at", null).limit(1);
    const rs = res?.[0];
    const text = `${b.carrier_name} не дав номер авто й водія вчасно.` + (rs ? ` Резерв: ${rs.carrier_name} — ${rs.price} ${rs.currency}. Натисніть «Передати резерву» в картці запиту.` : " Резерву немає — шукайте іншу машину.");
    await logEvent(run, "esc_details", text, { bid_id: b.id });
    await notifyStaff(r, `⏰ <b>Немає авто й водія: ${esc(routeShort(r))}</b>
${esc(text)}`);
}

async function tick() {
    const s = await loadSettings();
    let started = 0;
    // Пісочниця: тестовий клієнт погодив ціну → система сама починає шукати машину (навіть якщо автопідбір вимкнено)
    {
        const from = new Date(Date.now() - 3 * DAY).toISOString();
        const { data: tl } = await db.from("leads").select("id").eq("is_test", true).limit(50).then((x: Any) => x, () => ({ data: [] }));
        const leadIds = (tl || []).map((x: Any) => x.id);
        if (leadIds.length) {
            const { data: reqs } = await db.from("requests").select("*").in("lead_id", leadIds).gte("created_at", from).limit(50);
            const ids = (reqs || []).map((x: Any) => x.id);
            const { data: existing } = ids.length ? await db.from("dispatch_runs").select("request_id, mode, status").in("request_id", ids) : { data: [] };
            const runOf = new Map((existing || []).map((x: Any) => [String(x.request_id), x]));
            const fresh = Date.now() - 1 * MIN;
            for (const r of reqs || []) {
                if (CLOSED_STATUSES.includes(r.status) || !r.load_country || !r.unload_country) continue;
                const run = runOf.get(String(r.id));
                if (r.client_decision === "accepted") {
                    // клієнт погодив → шукаємо й бронюємо машину (або перемикаємо зі «збору ставок» на бронювання)
                    if (!run || (run.mode === "quote" && run.status !== "booked")) {
                        await startRun(r, sandboxOf(s), "автоматично (тест)", { mode: "book" });
                        started++;
                    }
                } else if (!run && !(num(r.client_price) > 0) && ts(r.created_at) <= fresh) {
                    // рідкий напрямок, ціни немає → спершу збираємо ставки перевізників, з них — ціна клієнту
                    await startRun(r, sandboxOf(s), "автоматично (тест): ціна за ставками", { mode: "quote" });
                    started++;
                }
            }
        }
    }
    if (s.enabled && s.auto_start) {
        const from = new Date(Date.now() - 3 * DAY).toISOString();
        const to = new Date(Date.now() - s.start_delay_min * MIN).toISOString();
        const { data: reqs } = await db.from("requests").select("*").eq("status", "Запит").gte("created_at", from).lte("created_at", to).limit(200);
        const ids = (reqs || []).map((x: Any) => x.id);
        const { data: existing } = ids.length ? await db.from("dispatch_runs").select("request_id").in("request_id", ids) : { data: [] };
        const has = new Set((existing || []).map((x: Any) => String(x.request_id)));
        for (const r of reqs || []) {
            if (has.has(String(r.id)) || !r.load_country || !r.unload_country) continue;
            await startRun(r, s, "автоматично");
            started++;
        }
    }
    const { data: runs } = await db.from("dispatch_runs").select("*").in("status", ["scheduled", "running", "waiting"]).limit(300);
    for (const run of runs || []) {
        try {
            await step(run, s);
        } catch (e) {
            console.error(e);
            await logEvent(run, "error", `Помилка: ${String((e as Error).message || e)}`);
        }
    }
    // Підтверджені за останні 2 доби — чи дали авто й водія вчасно
    const { data: booked } = await db.from("dispatch_runs").select("*").eq("status", "booked").gte("updated_at", new Date(Date.now() - 2 * DAY).toISOString()).limit(200);
    for (const run of booked || []) {
        try {
            await watchBooked(run, s);
        } catch (e) {
            console.error(e);
        }
    }
    return { started, runs: (runs || []).length, booked: (booked || []).length };
}

/* ================================================================== */
/* Дії з сайту                                                         */
/* ================================================================== */

const rolesOf = (x: Any) => (Array.isArray(x?.roles) && x.roles.length ? x.roles.map(String) : x?.role ? [String(x.role)] : []);
const isBoss = (x: Any) => rolesOf(x).some((r: string) => r === "head" || r === "admin");

async function staffFromRequest(req: Request) {
    const jwt = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
    if (!jwt) return null;
    const { data } = await db.auth.getUser(jwt);
    const email = data?.user?.email;
    if (!email) return null;
    const { data: me } = await db.from("staff").select("*").ilike("email", email.replace(/[\\%_]/g, (c) => "\\" + c)).eq("active", true).maybeSingle();
    return me || null;
}

async function actionStart(body: Any, me: Any) {
    const s0 = await loadSettings();
    const r = await getRequest(String(body.request_id || ""));
    if (!r) return fail(404, "Запит не знайдено");
    const s = await settingsFor(r, s0);
    if (!s0.enabled && !s.__sandbox) return fail(400, "Автопідбір вимкнено в налаштуваннях");
    if (CLOSED_STATUSES.includes(r.status)) return fail(400, `Запит у статусі «${r.status}»`);
    const { data: ex } = await db.from("dispatch_runs").select("status").eq("request_id", r.id).maybeSingle();
    if (ex?.status === "booked") return fail(400, "Перевізника вже підтверджено");
    const run = await startRun(r, s, me.full_name, body);
    await step(run, s);
    return ok({ run_id: run.id });
}

async function actionStop(body: Any, me: Any) {
    const { data: run } = await db.from("dispatch_runs").select("*").eq("request_id", body.request_id).maybeSingle();
    if (!run) return fail(404, "Автопідбір не запущено");
    if (!["scheduled", "running", "waiting"].includes(run.status)) return fail(400, "Автопідбір уже не активний");
    await db.from("dispatch_runs").update({ status: "stopped", next_at: null, stopped_by: me.full_name, reason: `зупинив ${me.full_name}`, updated_at: nowIso() }).eq("id", run.id);
    await logEvent(run, "stop", `Зупинив ${me.full_name}`);
    return ok();
}

async function actionTarget(body: Any, me: Any) {
    const { data: run } = await db.from("dispatch_runs").select("*").eq("request_id", body.request_id).maybeSingle();
    if (!run) return fail(404, "Автопідбір не запущено");
    const price = num(body.target_price);
    const cur = ["EUR", "USD", "UAH"].includes(body.target_currency) ? body.target_currency : run.target_currency || "EUR";
    await db.from("dispatch_runs").update({
        target_price: price > 0 ? round(price) : null, target_currency: price > 0 ? cur : null, target_source: price > 0 ? "manual" : null,
        target_details: { ...(run.target_details || {}), set_by: me.full_name }, updated_at: nowIso(),
    }).eq("id", run.id);
    // те саме число — у «Своя цільова» картки запиту, щоб усюди було однаково
    await db.from("requests").update(price > 0 ? { target_price: round(price), target_currency: cur, target_by: me.full_name, target_at: nowIso() } : { target_price: null, target_currency: null, target_by: null, target_at: null }).eq("id", run.request_id);
    await logEvent(run, "start", price > 0 ? `${me.full_name} змінив цільову ставку: ${round(price)} ${cur}` : `${me.full_name} прибрав цільову ставку — машину не бронюємо автоматично`);
    const s = await loadSettings();
    const { data: fresh } = await db.from("dispatch_runs").select("*").eq("id", run.id).single();
    const r = await getRequest(run.request_id);
    if (r && ["scheduled", "running", "waiting"].includes(fresh.status)) await evaluate(fresh, r, s);
    return ok();
}

async function actionConfirm(body: Any, me: Any) {
    const { data: b } = await db.from("carrier_bids").select("*").eq("id", body.bid_id).maybeSingle();
    if (!b || b.status !== "bid" || !(num(b.price) > 0)) return fail(400, "Ставку не знайдено або в ній немає ціни");
    const r = await getRequest(b.request_id);
    if (!r) return fail(404, "Запит не знайдено");
    const s = await settingsFor(r, await loadSettings());
    let { data: run } = await db.from("dispatch_runs").select("*").eq("request_id", r.id).maybeSingle();
    if (!run) run = await startRun(r, s, me.full_name, { mode: "book" });
    const res = await confirmBid(run, r, b, me.full_name, s);
    return res.ok ? ok(res) : fail(409, res.error || "Не вдалося");
}

// «Передати резерву»: переможець не дав авто/водія — рейс отримує резервний перевізник, угода переписується на нього
async function actionReserve(body: Any, me: Any) {
    const { data: run } = await db.from("dispatch_runs").select("*").eq("request_id", body.request_id).maybeSingle();
    if (!run || run.status !== "booked") return fail(400, "Перевізника ще не підтверджено");
    const r = await getRequest(run.request_id);
    if (!r) return fail(404, "Запит не знайдено");
    const s = await settingsFor(r, await loadSettings());
    const { data: res } = await db.from("carrier_bids").select("*").eq("request_id", r.id).eq("reserve", true).is("won_at", null).is("lost_at", null).limit(1);
    const rb = res?.[0];
    if (!rb) return fail(404, "Резерву немає");
    const { data: old } = await db.from("carrier_bids").select("*").eq("id", run.won_bid_id).maybeSingle();
    if (old) await db.from("carrier_bids").update({ won_at: null, lost_at: nowIso(), note: clip(`${old.note ? old.note + " · " : ""}не дав авто/водія вчасно — рейс передано резерву`, 500), updated_at: nowIso() }).eq("id", old.id);
    const due = new Date(Date.now() + num(s.details_min || 30) * MIN).toISOString();
    await db.from("carrier_bids").update({ won_at: nowIso(), won_by: me.full_name, reserve: false, details_due: due, updated_at: nowIso() }).eq("id", rb.id);
    await db.from("dispatch_runs").update({ won_bid_id: rb.id, reason: `Передано резерву: ${rb.carrier_name}, ${rb.price} ${rb.currency} (${me.full_name})`, updated_at: nowIso() }).eq("id", run.id);
    const { data: c } = await db.from("carriers").select("*").eq("id", rb.carrier_id).maybeSingle();
    if (run.deal_id) {
        const { data: d } = await db.from("deals").select("services").eq("id", run.deal_id).maybeSingle();
        const services = Array.isArray(d?.services) ? d!.services.map((x: Any, i: number) => (i === 0 ? { ...x, out_rate: num(rb.price), out_cur: rb.currency || "EUR" } : x)) : d?.services;
        await db.from("deals").update({
            carrier_id: String(rb.carrier_id), carrier_name: c?.name || rb.carrier_name, carrier_edrpou: c?.edrpou || null, carrier_phone: c?.phone_1 || rb.phone || null,
            truck_plate: null, trailer_plate: null, driver_name: null, driver_phone: null, ...(services ? { services } : {}),
        }).eq("id", run.deal_id).then(() => {}, () => {});
    }
    await tg(c?.tg_chat_id, `✅ <b>Рейс ваш!</b> (ви були в резерві)
${esc(routeShort(r))}
Ставка: <b>${rb.price} ${rb.currency}</b>

Дайте номер авто й дані водія до <b>${hhmm(due)}</b> у кабінеті, розділ «Мої рейси».`, { text: "Відкрити рейс", url: `${APP_URL}/cabinet.html` });
    await logEvent(run, "confirm", `${me.full_name} передав рейс резерву: ${rb.carrier_name} — ${rb.price} ${rb.currency}. Авто й водій — до ${hhmm(due)}.`, { bid_id: rb.id });
    return ok();
}

async function actionPreview(body: Any) {
    const r = await getRequest(String(body.request_id || ""));
    if (!r) return fail(404, "Запит не знайдено");
    const s = await settingsFor(r, await loadSettings());
    const [t, pool] = await Promise.all([computeTarget(r, s), poolFor(r, s)]);
    return ok({
        mode: (s.confirm_types || []).includes(r.request_type) ? "book" : "quote",
        target: t,
        pool: pool.slice(0, 40).map((c) => ({ id: c.carrier.id, name: c.carrier.name, score: c.score, reasons: c.reasons, qualified: c.qualified, why_not: c.why_not || null })),
        qualified: pool.filter((c) => c.qualified).length,
    });
}

async function actionSettings(body: Any, me: Any) {
    if (!isBoss(me)) return fail(403, "Лише для керівника");
    const { data } = await db.from("dispatch_settings").select("settings").eq("id", 1).maybeSingle();
    const merged = cleanSettings({ ...(data?.settings || {}), ...(body.settings || {}) });
    const { error } = await db.from("dispatch_settings").upsert({ id: 1, settings: merged, updated_by: me.full_name, updated_at: nowIso() });
    if (error) return fail(500, error.message);
    return ok({ settings: merged });
}

async function actionCarrierFlag(body: Any, me: Any) {
    if (!isBoss(me) && !rolesOf(me).includes("logist")) return fail(403, "Лише для логістів і керівника");
    const patch: Any = {};
    if ("trusted" in body) patch.dispatch_trusted = !!body.trusted;
    if ("blocked" in body) patch.dispatch_blocked = !!body.blocked;
    if (!Object.keys(patch).length) return fail(400, "Нічого змінювати");
    const { error } = await db.from("carriers").update(patch).eq("id", body.carrier_id);
    if (error) return fail(500, error.message);
    return ok();
}

/* ================================================================== */

Deno.serve(handler);

export async function handler(req: Request): Promise<Response> {
    if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
    if (req.method !== "POST") return new Response("FURA dispatch is running");
    let body: Any;
    try {
        body = await req.json();
    } catch {
        return json(400, { error: "bad request" });
    }
    try {
        // розклад і fura-portal: токен з push_cron (як у пошті й гео)
        let secretOk = false;
        const given = req.headers.get("x-push-token") || "";
        if (given) {
            const { data: pc } = await db.from("push_cron").select("token").eq("id", 1).maybeSingle();
            secretOk = !!pc?.token && given === pc.token;
        }
        if (body.action === "tick") {
            if (!secretOk) return json(403, { error: "forbidden" });
            return json(200, await tick());
        }
        // Нова ставка з кабінету перевізника — оцінити одразу, не чекаючи розкладу
        if (body.action === "evaluate") {
            if (!secretOk) return json(403, { error: "forbidden" });
            const s0 = await loadSettings();
            const { data: run } = await db.from("dispatch_runs").select("*").eq("request_id", body.request_id).in("status", ["scheduled", "running", "waiting"]).maybeSingle();
            const r = run ? await getRequest(run.request_id) : null;
            const s = r ? await settingsFor(r, s0) : s0;
            if (!s0.enabled && !s.__sandbox) return json(200, { skipped: true });
            if (run && r) await evaluate(run, r, s);
            return json(200, { ok: true });
        }
        const me = await staffFromRequest(req);
        if (!me) return json(403, { error: "Вас немає серед співробітників FURA" });
        let out: { status: number; data: Any };
        switch (body.action) {
            case "start": out = await actionStart(body, me); break;
            case "stop": out = await actionStop(body, me); break;
            case "target": out = await actionTarget(body, me); break;
            case "confirm": out = await actionConfirm(body, me); break;
            case "reserve": out = await actionReserve(body, me); break;
            case "preview": out = await actionPreview(body); break;
            case "settings": out = await actionSettings(body, me); break;
            case "carrier_flag": out = await actionCarrierFlag(body, me); break;
            case "status": {
                const { count } = await db.from("carriers").select("id", { count: "exact", head: true }).not("tg_chat_id", "is", null);
                out = ok({ telegram: !!BOT_TOKEN, boss: isBoss(me), tg_carriers: count || 0 });
                break;
            }
            default: out = fail(400, "unknown action");
        }
        return json(out.status, out.data);
    } catch (e) {
        console.error(e);
        return json(500, { error: "Помилка сервера. Спробуйте ще раз." });
    }
}

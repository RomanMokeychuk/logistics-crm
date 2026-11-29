// @ts-nocheck — файл розгортається вставкою в панелі Supabase, без перевірки типів
// FURA — сигнали для прогнозу ціни (Supabase Edge Function "fura-signals")
//
// action "fuel": завантажує історію цін на пальне з бюлетеня Єврокомісії
// (Weekly Oil Bulletin, «Prices history», безкоштовно, оновлюється щотижня),
// бере дизель з податками для наших країн і середнє по ЄС за останні ~12 тижнів
// і записує в таблицю fuel_prices (EUR за 1 л).
//
// Також бере середню ціну дизеля в Україні з index.minfin.com.ua (дані консалтингової групи А-95,
// щоденна таблиця за ~2 місяці) — середнє за кожен тиждень, країна UA, грн за 1 л.
//
// Хто може викликати: розклад (заголовок x-push-token = push_cron.token) або співробітник FURA.
// Розгортання: функція fura-signals, «Verify JWT» вимкнено (вхід перевіряється тут).
// Необов'язковий секрет FUEL_XLSX_URL — якщо Єврокомісія змінить адресу файлу.

import { createClient } from "npm:@supabase/supabase-js@2";
import * as XLSX from "npm:xlsx@0.18.5";

const env = (k, d = "") => Deno.env.get(k) ?? d;
const db = createClient(env("SUPABASE_URL"), env("SUPABASE_SERVICE_ROLE_KEY"));
const FUEL_URL = env(
    "FUEL_XLSX_URL",
    "https://energy.ec.europa.eu/document/download/906e60ca-8b6a-44e7-8589-652854d2fd3f_en?filename=Weekly_Oil_Bulletin_Prices_History_maticni_4web.xlsx",
);
const CORS = {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "content-type, authorization, apikey, x-client-info, x-push-token",
};
const json = (status, data) => new Response(JSON.stringify(data), { status, headers: { ...CORS, "content-type": "application/json" } });

// Наші країни (коди бюлетеня) + середнє по ЄС
const WANT = ["PL", "DE", "LT", "LV", "EE", "CZ", "SK", "HU", "RO", "BG", "AT", "NL", "BE", "FR", "IT", "ES", "PT", "DK", "SE", "FI", "SI", "HR", "GR", "EU"];
const NAMES = {
    POLAND: "PL", GERMANY: "DE", LITHUANIA: "LT", LATVIA: "LV", ESTONIA: "EE", CZECHIA: "CZ", "CZECH REPUBLIC": "CZ", SLOVAKIA: "SK",
    HUNGARY: "HU", ROMANIA: "RO", BULGARIA: "BG", AUSTRIA: "AT", NETHERLANDS: "NL", BELGIUM: "BE", FRANCE: "FR", ITALY: "IT", SPAIN: "ES",
    PORTUGAL: "PT", DENMARK: "DK", SWEDEN: "SE", FINLAND: "FI", SLOVENIA: "SI", CROATIA: "HR", GREECE: "GR",
    EU: "EU", EUR27: "EU", "EU27": "EU", "EU 27": "EU", "EU-27": "EU", "EUROPEAN UNION": "EU", "EU27_2020": "EU", "EUR 27": "EU",
};
const codeOf = (v) => {
    const s = String(v ?? "").trim().toUpperCase().replace(/\s+/g, " ");
    if (!s) return "";
    const pre = s.match(/^([A-Z]{2})(?:_|\b)/);
    if (pre && WANT.includes(pre[1])) return pre[1];
    if (/^EU(R)?\s?-?27|^EU_|^EU\b/.test(s)) return "EU";
    return NAMES[s] || "";
};
const isDiesel = (v) => /diesel|gas\s*oil\s*auto|automotive\s*gas\s*oil|gazole|gasoil/i.test(String(v ?? "")) && !/heating|chauffage/i.test(String(v ?? ""));
const withTax = (v) => !/without|wo_tax|w\/o|hors/i.test(String(v ?? ""));

function toDate(v) {
    if (v instanceof Date) return v;
    if (typeof v === "number" && v > 30000 && v < 80000) return new Date(Math.round((v - 25569) * 864e5)); // дата Excel
    const s = String(v ?? "").trim();
    let m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (m) return new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
    m = s.match(/^(\d{1,2})[./](\d{1,2})[./](\d{4})/);
    if (m) return new Date(Date.UTC(+m[3], +m[2] - 1, +m[1]));
    return null;
}
const monday = (d) => {
    const x = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
    const k = (x.getUTCDay() + 6) % 7;
    x.setUTCDate(x.getUTCDate() - k);
    return x.toISOString().slice(0, 10);
};
const num = (v) => {
    if (typeof v === "number") return v;
    const n = parseFloat(String(v ?? "").replace(/\s/g, "").replace(/,(\d{3})(?!\d)/g, "$1").replace(",", "."));
    return isFinite(n) ? n : NaN;
};

// Шукаємо колонки «дизель з податками» для кожної країни. Підтримуємо два види заголовків:
//  а) «PL_price_with_tax_diesel» в одній клітинці;  б) рядок з країнами + рядок з продуктами (злиті клітинки).
function findColumns(rows) {
    const cols = {};
    const H = Math.min(rows.length, 15);
    for (let r = 0; r < H; r++) {
        const row = rows[r] || [];
        for (let c = 0; c < row.length; c++) {
            const v = row[c];
            if (!isDiesel(v) || !withTax(v)) continue;
            let code = codeOf(v);
            if (!code) {
                // шукаємо країну вище (той самий стовпець або найближчий непорожній ліворуч — злиті клітинки)
                for (let up = r - 1; up >= 0 && !code; up--) {
                    const rr = rows[up] || [];
                    for (let cc = c; cc >= 0 && cc >= c - 8; cc--) {
                        if (rr[cc] != null && String(rr[cc]).trim() !== "") {
                            code = codeOf(rr[cc]);
                            break;
                        }
                    }
                }
            }
            if (code && !(code in cols)) cols[code] = { col: c, headerRow: r };
        }
    }
    return cols;
}

async function loadFuel() {
    const res = await fetch(FUEL_URL, { headers: { "user-agent": "FURA CRM (fuel prices for internal forecast)" } });
    if (!res.ok) throw new Error(`Бюлетень не завантажився (${res.status}). Можливо, змінилась адреса файлу — вкажіть секрет FUEL_XLSX_URL.`);
    const buf = new Uint8Array(await res.arrayBuffer());
    const wb = XLSX.read(buf, { type: "array", cellDates: true });
    const names = wb.SheetNames;
    const order = [...names.filter((n) => /with.*tax|taxes/i.test(n) && !/without|wo/i.test(n)), ...names];
    for (const sn of order) {
        const rows = XLSX.utils.sheet_to_json(wb.Sheets[sn], { header: 1, raw: true, defval: null });
        const cols = findColumns(rows);
        if (!Object.keys(cols).length) continue;
        const start = Math.max(...Object.values(cols).map((x) => x.headerRow)) + 1;
        // колонка з датою: перша, де у даних трапляються дати
        let dateCol = -1;
        for (let c = 0; c < 4 && dateCol < 0; c++) {
            for (let r = start; r < Math.min(rows.length, start + 30); r++) if (toDate(rows[r]?.[c])) { dateCol = c; break; }
        }
        if (dateCol < 0) continue;
        const data = [];
        for (let r = start; r < rows.length; r++) {
            const d = toDate(rows[r]?.[dateCol]);
            if (d && d.getUTCFullYear() > 2000) data.push({ d, row: rows[r] });
        }
        data.sort((a, b) => b.d - a.d); // найновіші спершу (у файлі буває і так, і так)
        const out = [];
        for (const { d, row } of data.slice(0, 16)) {
            for (const [code, { col }] of Object.entries(cols)) {
                let v = num(row[col]);
                if (!isFinite(v) || v <= 0) continue;
                if (v > 20) v = v / 1000; // бюлетень — EUR за 1000 л
                out.push({ week: monday(d), country: code, diesel: Math.round(v * 1000) / 1000, currency: "EUR", source: "EC Weekly Oil Bulletin", updated_at: new Date().toISOString() });
            }
        }
        if (out.length) return { sheet: sn, countries: Object.keys(cols), rows: out, latest: data[0]?.d?.toISOString().slice(0, 10) };
    }
    throw new Error("У файлі бюлетеня не знайшлося колонок з дизелем — формат змінився.");
}

// Дизель в Україні: сторінка Мінфіну з таблицею «Дата | Ціна (грн.)» за останні ~2 місяці
const UA_URL = env("UA_FUEL_URL", "https://index.minfin.com.ua/ua/markets/fuel/dt/");
async function loadUaFuel() {
    const res = await fetch(UA_URL, { headers: { "user-agent": "Mozilla/5.0 (FURA CRM; weekly diesel price for internal forecast)", "accept-language": "uk" } });
    if (!res.ok) throw new Error(`Мінфін не відповів (${res.status})`);
    const html = await res.text();
    const text = html.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, " ").replace(/<[^>]+>/g, " | ").replace(/&nbsp;/g, " ").replace(/\s+/g, " ");
    const byDay = new Map();
    const re = /(\d{2})\.(\d{2})\.(\d{4})[^|0-9]*(?:\|\s*)+(\d{2,3}[.,]\d{1,2})\s*(?:грн)?/g;
    let m;
    while ((m = re.exec(text))) {
        const price = parseFloat(m[4].replace(",", "."));
        if (!(price > 10 && price < 300)) continue;
        byDay.set(`${m[3]}-${m[2]}-${m[1]}`, price);
    }
    if (!byDay.size) throw new Error("На сторінці Мінфіну не знайшлося цін — змінився вигляд сторінки.");
    const weeks = {};
    for (const [day, price] of byDay) (weeks[monday(new Date(day + "T00:00:00Z"))] ||= []).push(price);
    const rows = Object.entries(weeks).map(([week, xs]) => ({
        week, country: "UA", diesel: Math.round((xs.reduce((a, b) => a + b, 0) / xs.length) * 100) / 100,
        currency: "UAH", source: "Мінфін / А-95", updated_at: new Date().toISOString(),
    }));
    const days = [...byDay.keys()].sort();
    return { rows, latest: days[days.length - 1], last: byDay.get(days[days.length - 1]) };
}

async function tokenOk(req) {
    const given = req.headers.get("x-push-token") || "";
    if (!given) return false;
    const { data } = await db.from("push_cron").select("token").eq("id", 1).maybeSingle();
    return !!data?.token && data.token === given;
}
async function staffOk(req) {
    const jwt = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
    if (!jwt) return false;
    const { data } = await db.auth.getUser(jwt);
    const email = data?.user?.email;
    if (!email) return false;
    const { data: me } = await db.from("staff").select("id").ilike("email", email.replace(/[\\%_]/g, (c) => "\\" + c)).eq("active", true).maybeSingle();
    return !!me;
}

Deno.serve(async (req) => {
    if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
    if (req.method !== "POST") return new Response("FURA signals is running");
    let body = {};
    try {
        body = await req.json();
    } catch (_) { /* */ }
    if (!(await tokenOk(req)) && !(await staffOk(req))) return json(403, { error: "forbidden" });
    try {
        if (body.action === "fuel" || body.action === "fuel_ua") {
            const out = { ok: true };
            const save = async (rows) => {
                for (let i = 0; i < rows.length; i += 500) {
                    const { error } = await db.from("fuel_prices").upsert(rows.slice(i, i + 500), { onConflict: "week,country" });
                    if (error) throw new Error(error.message);
                }
            };
            // Україна (Мінфін) і Європа (Єврокомісія) — незалежно: збій одного не зупиняє інше
            try {
                const u = await loadUaFuel();
                await save(u.rows);
                out.ua = { latest: u.latest, price: u.last, weeks: u.rows.length };
            } catch (e) {
                out.ua_error = String(e?.message || e);
            }
            if (body.action === "fuel") {
                try {
                    const f = await loadFuel();
                    await save(f.rows);
                    out.eu = { sheet: f.sheet, latest: f.latest, countries: f.countries, saved: f.rows.length };
                } catch (e) {
                    out.eu_error = String(e?.message || e);
                }
            }
            return json(200, out);
        }
        return json(400, { error: "unknown action" });
    } catch (e) {
        console.error(e);
        return json(500, { error: String(e?.message || e) });
    }
});

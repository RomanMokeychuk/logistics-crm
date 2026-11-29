// @ts-nocheck — файл розгортається вставкою в панелі Supabase, без перевірки типів
// FURA — сигнали для прогнозу ціни (Supabase Edge Function "fura-signals")
//
// action "fuel_eu": дизель з податками по країнах ЄС з тижневого файлу бюлетеня Єврокомісії
// (Weekly Oil Bulletin, безкоштовно) → fuel_prices (EUR за 1 л), рядок на тиждень.
// action "fuel_ua": дизель в Україні (Мінфін / А-95). action "fuel": обидва.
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
// Файл історії з 2005 року завеликий для функції (WORKER_RESOURCE_LIMIT), тому беремо
// маленький файл «ціни з податками за останній тиждень» — посилання на нього шукаємо на сторінці бюлетеня.
// Історію за тижні FURA збирає сама (по рядку на тиждень).
const EU_PAGE = env("FUEL_PAGE_URL", "https://energy.ec.europa.eu/data-and-analysis/weekly-oil-bulletin_en");
const FUEL_URL = env("FUEL_XLSX_URL", ""); // необов'язково: пряме посилання на тижневий файл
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

async function weeklyFileUrl() {
    if (FUEL_URL) return FUEL_URL;
    const res = await fetch(EU_PAGE, { headers: { "user-agent": "Mozilla/5.0 (FURA CRM; weekly diesel price for internal forecast)" } });
    if (!res.ok) throw new Error(`Сторінка бюлетеня не відповіла (${res.status})`);
    const html = await res.text();
    const links = [...html.matchAll(/href="([^"]+\.xlsx[^"]*)"/gi)].map((m) => m[1].replace(/&amp;/g, "&"));
    const pick = links.find((u) => /with(%20|\s|_)*taxes/i.test(decodeURIComponent(u)) && !/without/i.test(decodeURIComponent(u)) && !/history/i.test(u));
    if (!pick) throw new Error("На сторінці бюлетеня не знайшлося файлу «Weekly prices with taxes».");
    return pick.startsWith("http") ? pick : new URL(pick, EU_PAGE).toString();
}

// Тижневий файл: рядки — країни, стовпці — продукти; дизель «Gas oil automobile / Automotive gas oil / Diesel»
async function loadFuel() {
    const url = await weeklyFileUrl();
    const res = await fetch(url, { headers: { "user-agent": "Mozilla/5.0 (FURA CRM)" } });
    if (!res.ok) throw new Error(`Файл бюлетеня не завантажився (${res.status})`);
    const buf = new Uint8Array(await res.arrayBuffer());
    if (buf.length > 8 * 1048576) throw new Error("Файл бюлетеня завеликий — перевірте посилання (FUEL_XLSX_URL).");
    const wb = XLSX.read(buf, { type: "array", cellDates: true, sheetRows: 200 });
    // дата: з назви файлу «… - 2026-11-24.xlsx» або з тексту «Prices in force on …»
    let date = null;
    const fm = decodeURIComponent(url).match(/(\d{4}-\d{2}-\d{2})\.xlsx/i);
    if (fm) date = new Date(fm[1] + "T00:00:00Z");
    for (const sn of wb.SheetNames) {
        const rows = XLSX.utils.sheet_to_json(wb.Sheets[sn], { header: 1, raw: true, defval: null });
        if (!date) {
            for (const r of rows.slice(0, 12)) for (const v of r || []) {
                const d = toDate(v) || (String(v || "").match(/(\d{1,2}[./]\d{1,2}[./]\d{4}|\d{4}-\d{2}-\d{2})/) ? toDate(String(v).match(/(\d{1,2}[./]\d{1,2}[./]\d{4}|\d{4}-\d{2}-\d{2})/)[1]) : null);
                if (d && d.getUTCFullYear() > 2020) { date = d; break; }
            }
        }
        // заголовок з дизелем
        let hr = -1, dc = -1;
        for (let r = 0; r < Math.min(rows.length, 20) && hr < 0; r++) (rows[r] || []).forEach((v, c) => { if (hr < 0 && isDiesel(v)) { hr = r; dc = c; } });
        if (hr < 0) continue;
        const out = [];
        for (let r = hr + 1; r < rows.length; r++) {
            const row = rows[r] || [];
            const code = codeOf(row[0]) || codeOf(row[1]);
            if (!code || !WANT.includes(code)) continue;
            let v = num(row[dc]);
            if (!isFinite(v) || v <= 0) continue;
            if (v > 20) v = v / 1000; // EUR за 1000 л
            out.push({ country: code, diesel: Math.round(v * 1000) / 1000 });
        }
        if (out.length) {
            const week = monday(date || new Date());
            return { sheet: sn, latest: week, countries: out.map((x) => x.country), rows: out.map((x) => ({ week, ...x, currency: "EUR", source: "EC Weekly Oil Bulletin", updated_at: new Date().toISOString() })) };
        }
    }
    throw new Error("У тижневому файлі бюлетеня не знайшлося дизеля — змінився формат.");
}

// Дизель в Україні: сторінка Мінфіну з таблицею «Дата | Ціна (грн.)» за останні ~2 місяці
const UA_URL = env("UA_FUEL_URL", "https://index.minfin.com.ua/ua/markets/fuel/dt/");
async function loadUaFuel() {
    const res = await fetch(UA_URL, { headers: { "user-agent": "Mozilla/5.0 (FURA CRM; weekly diesel price for internal forecast)", "accept-language": "uk" } });
    if (!res.ok) throw new Error(`Мінфін не відповів (${res.status})`);
    const html = await res.text();
    const text = html.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, " ").replace(/<[^>]+>/g, " | ").replace(/&nbsp;/g, " ").replace(/\s+/g, " ");
    const byDay = new Map();
    // між датою і ціною можуть бути назва дня («Пт»), теги, пробіли — до 60 символів без цифр
    const re = /(\d{2})\.(\d{2})\.(\d{4})[^0-9]{0,60}?(\d{2,3}[.,]\d{1,2})(?!\d)/g;
    let m;
    while ((m = re.exec(text))) {
        const price = parseFloat(m[4].replace(",", "."));
        if (!(price > 10 && price < 300)) continue;
        byDay.set(`${m[3]}-${m[2]}-${m[1]}`, price);
    }
    if (!byDay.size) {
        const i = text.search(/дизельне|ДП/i);
        throw new Error(`На сторінці Мінфіну не знайшлося цін (отримано ${html.length} симв.). Фрагмент: ${text.slice(Math.max(0, i), Math.max(0, i) + 160)}`);
    }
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
        if (body.action === "fuel" || body.action === "fuel_ua" || body.action === "fuel_eu") {
            const out = { ok: true };
            const save = async (rows) => {
                for (let i = 0; i < rows.length; i += 500) {
                    const { error } = await db.from("fuel_prices").upsert(rows.slice(i, i + 500), { onConflict: "week,country" });
                    if (error) throw new Error(error.message);
                }
            };
            // Україна (Мінфін) і Європа (Єврокомісія) — незалежно: збій одного не зупиняє інше
            if (body.action !== "fuel_eu") try {
                const u = await loadUaFuel();
                await save(u.rows);
                out.ua = { latest: u.latest, price: u.last, weeks: u.rows.length };
            } catch (e) {
                out.ua_error = String(e?.message || e);
            }
            if (body.action !== "fuel_ua") {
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

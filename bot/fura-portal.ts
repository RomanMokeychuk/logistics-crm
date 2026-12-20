// FURA — кабінети клієнта і перевізника (Supabase Edge Function "fura-portal")
//
// Клієнти й перевізники не мають акаунтів Supabase і не читають таблиці напряму:
// кабінет (cabinet.html) звертається тільки сюди, а функція віддає лише дозволені поля.
//
//   Клієнт бачить:     свої запити й перевезення, статуси, ціну Грандар, номер авто й водія.
//                      Не бачить: перевізника, його ставку, маржу, чужі запити, нотатки логістів.
//   Перевізник бачить: запропоновані йому рейси (без клієнта й адрес), свої ставки, свої рейси з адресами.
//                      Не бачить: клієнта, ціну клієнта, ставки інших.
//
// Вхід:   Telegram (Mini App, перевізник, підключений до бота) · посилання-запрошення від менеджера ·
//         код на e-mail (коли налаштовано Resend).
// Секрети: TELEGRAM_BOT_TOKEN (вже є) · необов'язково APP_URL, RESEND_API_KEY + PORTAL_FROM (код на e-mail)
// Розгортання: Edge Functions → fura-portal → вставити код → Deploy; «Verify JWT» — ВИМКНУТИ.

import { createClient } from "npm:@supabase/supabase-js@2";

// deno-lint-ignore no-explicit-any
type Any = any;

const env = (k: string, d = "") => Deno.env.get(k) ?? d;
const db = createClient(env("SUPABASE_URL"), env("SUPABASE_SERVICE_ROLE_KEY"));
const BOT_TOKEN = env("TELEGRAM_BOT_TOKEN");
const APP_URL = env("APP_URL", "https://romanmokeychuk.github.io/logistics-crm").replace(/\/$/, "");
const RESEND_KEY = env("RESEND_API_KEY");
const MAIL_FROM = env("PORTAL_FROM") || env("SALES_FROM");
const COMPANY = env("COMPANY_NAME", "Грандар");

const SESSION_DAYS = 30;
const INVITE_DAYS = 7;
const DAY = 86400000;

const CORS = {
    "access-control-allow-origin": "*",
    "access-control-allow-headers": "authorization, x-client-info, apikey, content-type, x-portal-token",
    "access-control-allow-methods": "POST, OPTIONS",
};

class Fail extends Error {
    constructor(public status: number, message: string) {
        super(message);
    }
}
const fail = (status: number, message: string): never => {
    throw new Fail(status, message);
};

/* ------------------------------------------------------------------ */
/* Допоміжні                                                           */
/* ------------------------------------------------------------------ */

const enc = new TextEncoder();
const toHex = (b: Uint8Array) => Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
async function sha256(s: string) {
    return toHex(new Uint8Array(await crypto.subtle.digest("SHA-256", enc.encode(s))));
}
function randomToken(bytes = 32) {
    const b = crypto.getRandomValues(new Uint8Array(bytes));
    return btoa(String.fromCharCode(...b)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
const nowIso = () => new Date().toISOString();
const inDays = (d: number) => new Date(Date.now() + d * DAY).toISOString();
function str(v: unknown, max = 300): string | null {
    const s = String(v ?? "").trim().slice(0, max);
    return s || null;
}
function isoDate(v: unknown): string | null {
    const s = String(v ?? "").trim();
    return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : null;
}
function num(v: unknown): number | null {
    const n = Number(String(v ?? "").replace(",", ".").replace(/\s/g, ""));
    return Number.isFinite(n) && n > 0 ? n : null;
}
const plate = (v: unknown) =>
    String(v ?? "")
        .toUpperCase()
        .replace(/[\s-]/g, "")
        .replace(/[АВСЕНІКМОРТХ]/g, (c) => "ABCEHIKMOPTX"["АВСЕНІКМОРТХ".indexOf(c)]);
// Назви країн як у CRM («ПОЛЬША»), навіть якщо клієнт написав «Польща»
const COUNTRY_FIX: Record<string, string> = { "ПОЛЬЩА": "ПОЛЬША", "POLAND": "ПОЛЬША", "UKRAINE": "УКРАЇНА", "GERMANY": "НІМЕЧЧИНА" };
const normCountry = (v: unknown) => {
    const s = String(v ?? "").trim().toUpperCase();
    return s ? COUNTRY_FIX[s] || s : null;
};
const likeSafe = (s: string) => s.replace(/[%_\\]/g, "\\$&");
const esc = (v: unknown) => String(v ?? "").replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[c]!);
const CURRENCIES = ["EUR", "USD", "UAH"];

function ipOf(req: Request) {
    return (req.headers.get("x-forwarded-for") || "").split(",")[0].trim() || req.headers.get("cf-connecting-ip") || "";
}

async function log(accountId: string | null, action: string, details: Any, ip: string) {
    await db.from("portal_log").insert({ account_id: accountId, action, details: details ?? null, ip: ip || null });
}

// Захист від перебору й спаму: не більше max подій за хвилини з однієї адреси / акаунта
async function limit(field: "ip" | "account_id", value: string, action: string, max: number, minutes: number) {
    if (!value) return;
    const { count } = await db
        .from("portal_log")
        .select("id", { count: "exact", head: true })
        .eq(field, value)
        .eq("action", action)
        .gte("at", new Date(Date.now() - minutes * 60000).toISOString());
    if ((count ?? 0) >= max) fail(429, "Забагато спроб. Спробуйте трохи пізніше.");
}

async function tgSend(chatId: number | string | null | undefined, text: string, url?: string) {
    if (!BOT_TOKEN || !chatId) return;
    try {
        await fetch(`https://api.telegram.org/bot${BOT_TOKEN}/sendMessage`, {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({
                chat_id: Number(chatId),
                text,
                parse_mode: "HTML",
                disable_web_page_preview: true,
                ...(url ? { reply_markup: { inline_keyboard: [[{ text: "Відкрити в CRM", url }]] } } : {}),
            }),
        });
    } catch (e) {
        console.error("telegram:", e);
    }
}

async function notifyStaff(ids: unknown[], text: string, url?: string) {
    const list = [...new Set(ids.filter(Boolean).map(String))];
    if (!list.length) return;
    const { data } = await db.from("staff").select("telegram_chat_id, active").in("id", list);
    for (const s of data || []) if (s.active && s.telegram_chat_id) await tgSend(s.telegram_chat_id, text, url);
}
async function headIds(): Promise<string[]> {
    const { data } = await db.from("staff").select("id, role, roles, active").eq("active", true);
    return (data || [])
        .filter((s: Any) => (Array.isArray(s.roles) ? s.roles : [s.role]).includes("head"))
        .map((s: Any) => String(s.id));
}

let botUser = "";
async function botUsername() {
    if (botUser || !BOT_TOKEN) return botUser;
    try {
        const r = await (await fetch(`https://api.telegram.org/bot${BOT_TOKEN}/getMe`)).json();
        botUser = r?.result?.username || "";
    } catch {
        /* немає — кнопка «Увійти через Telegram» просто не з'явиться */
    }
    return botUser;
}

/* ------------------------------------------------------------------ */
/* Сесії                                                               */
/* ------------------------------------------------------------------ */

async function companyOf(a: Any) {
    if (a.kind === "client") {
        const { data } = await db.from("leads").select("id, name, sales, sales_id").eq("id", a.lead_id).maybeSingle();
        return data;
    }
    const { data } = await db.from("carriers").select("id, name, edrpou").eq("id", a.carrier_id).maybeSingle();
    return data;
}

async function publicAccount(a: Any) {
    const pending = a.status && a.status !== "active";
    const c = pending ? null : await companyOf(a);
    return {
        kind: a.kind,
        name: a.name || a.reg?.name || null,
        company: c?.name || a.reg?.company || "—",
        manager: a.kind === "client" ? c?.sales || null : null,
        status: a.status || "active",
        login: a.login || null,
        has_password: !!a.password_hash,
    };
}

async function newSession(a: Any, ip: string, via: string) {
    const token = randomToken();
    await db.from("portal_tokens").insert({ hash: await sha256(token), account_id: a.id, purpose: "session", expires_at: inDays(SESSION_DAYS) });
    await db.from("portal_accounts").update({ last_login_at: nowIso() }).eq("id", a.id);
    // Прибрати прострочене
    await db.from("portal_tokens").delete().eq("account_id", a.id).lt("expires_at", nowIso());
    await log(a.id, "login", { via }, ip);
    return { token, account: await publicAccount(a) };
}

async function sessionAccount(req: Request) {
    const token = req.headers.get("x-portal-token") || "";
    if (token.length < 20) fail(401, "Увійдіть ще раз.");
    const { data: t } = await db
        .from("portal_tokens")
        .select("account_id, expires_at")
        .eq("hash", await sha256(token))
        .eq("purpose", "session")
        .maybeSingle();
    if (!t || t.expires_at < nowIso()) fail(401, "Сесія завершилась — увійдіть ще раз.");
    const { data: a } = await db.from("portal_accounts").select("*").eq("id", t!.account_id).maybeSingle();
    if (!a || !a.active) fail(401, "Доступ вимкнено. Зверніться до вашого менеджера Грандар.");
    if (a.status === "rejected") fail(401, "Заявку на доступ відхилено. Зверніться до Грандар, якщо це помилка.");
    return a;
}

/* ------------------------------------------------------------------ */
/* Логін і пароль                                                      */
/* ------------------------------------------------------------------ */

const PBKDF2_ITER = 100000;
const fromHex = (h: string) => new Uint8Array((h.match(/../g) || []).map((x) => parseInt(x, 16)));
async function pbkdf2(password: string, salt: Uint8Array, iter: number) {
    const key = await crypto.subtle.importKey("raw", enc.encode(password), "PBKDF2", false, ["deriveBits"]);
    return new Uint8Array(await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt, iterations: iter }, key, 256));
}
async function hashPassword(password: string) {
    const salt = crypto.getRandomValues(new Uint8Array(16));
    return `pbkdf2$${PBKDF2_ITER}$${toHex(salt)}$${toHex(await pbkdf2(password, salt, PBKDF2_ITER))}`;
}
async function checkPassword(password: string, stored: string | null) {
    const [kind, iter, salt, hash] = String(stored || "").split("$");
    if (kind !== "pbkdf2" || !hash) return false;
    const got = toHex(await pbkdf2(password, fromHex(salt), Number(iter)));
    // порівняння без «підказок» за часом
    let diff = got.length ^ hash.length;
    for (let i = 0; i < Math.min(got.length, hash.length); i++) diff |= got.charCodeAt(i) ^ hash.charCodeAt(i);
    return diff === 0;
}
// Логін: e-mail, телефон (лише цифри) або слово латиницею
function normLogin(v: unknown): string | null {
    let s = String(v ?? "").trim().toLowerCase();
    if (!s) return null;
    if (/^[+\d][\d\s()-]{6,}$/.test(s)) s = s.replace(/\D/g, "");
    if (!/^[a-z0-9@._+-]{3,60}$/.test(s)) return null;
    return s;
}
function checkNewPassword(p: unknown) {
    const s = String(p ?? "");
    if (s.length < 8) fail(400, "Пароль — щонайменше 8 символів.");
    if (s.length > 100) fail(400, "Пароль задовгий.");
    if (!/\d/.test(s) || !/[a-zа-яіїєґ]/i.test(s)) fail(400, "У паролі мають бути літери і хоча б одна цифра.");
    return s;
}
async function loginTaken(login: string, exceptId?: string) {
    let q = db.from("portal_accounts").select("id").eq("login", login).limit(1);
    if (exceptId) q = q.neq("id", exceptId);
    const { data } = await q;
    return !!data?.length;
}

async function loginPassword(body: Any, ip: string) {
    await limit("ip", ip, "login_fail", 10, 15);
    const login = normLogin(body.login);
    const password = String(body.password || "");
    const { data: acc } = login ? await db.from("portal_accounts").select("*").eq("login", login).limit(1) : { data: null };
    const a = acc?.[0];
    if (!a || !(await checkPassword(password, a.password_hash))) {
        await log(a?.id || null, "login_fail", { via: "password", login }, ip);
        fail(403, "Неправильний логін або пароль.");
    }
    if (!a.active) fail(403, "Доступ вимкнено. Зверніться до вашого менеджера Грандар.");
    if (a.status === "rejected") fail(403, "Заявку на доступ відхилено. Зверніться до Грандар, якщо це помилка.");
    return newSession(a, ip, "password");
}

// Самореєстрація: заявка «на перевірці», доступу до рейсів немає, доки співробітник не підтвердить
async function register(body: Any, ip: string) {
    await limit("ip", ip, "register", 5, 60);
    const kind = body.kind === "carrier" ? "carrier" : "client";
    const company = str(body.company, 160);
    const edrpou = String(body.edrpou ?? "").replace(/\D/g, "");
    const name = str(body.name, 120);
    const phone = str(body.phone, 40);
    const email = str(body.email, 120)?.toLowerCase() || null;
    const login = normLogin(body.login);
    if (!company) fail(400, "Вкажіть назву компанії.");
    if (edrpou.length !== 8 && edrpou.length !== 10) fail(400, "ЄДРПОУ — 8 цифр (для ФОП — ІПН, 10 цифр).");
    if (!name) fail(400, "Вкажіть ваше ім'я.");
    if (!phone || phone.replace(/\D/g, "").length < 9) fail(400, "Вкажіть телефон.");
    if (email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) fail(400, "Перевірте e-mail.");
    if (!login) fail(400, "Логін: e-mail, телефон або слово латиницею (від 3 символів).");
    const password = checkNewPassword(body.password);
    if (await loginTaken(login)) fail(409, "Такий логін уже зайнятий. Оберіть інший або увійдіть.");
    await log(null, "register", { kind, edrpou }, ip);

    const reg = { company, edrpou, name, phone, email, note: str(body.note, 500), city: str(body.city, 80) };
    const { data: a, error } = await db
        .from("portal_accounts")
        .insert({ kind, status: "pending", login, password_hash: await hashPassword(password), name, email, phone, reg })
        .select("*")
        .single();
    if (error) fail(500, "Не вдалося зберегти заявку. Спробуйте ще раз.");

    const match = await findCompany(kind, edrpou);
    const who = kind === "client" ? "клієнт" : "перевізник";
    const page = kind === "client" ? "clients.html" : "index.html";
    await notifyStaff(
        [...(await headIds()), ...(await roleIds(kind === "client" ? "sales" : "logist"))],
        `🆕 <b>Новий ${who} зареєструвався в кабінеті</b>\n${esc(company)} · ЄДРПОУ ${esc(edrpou)}\n${esc(name)} · ${esc(phone)}${email ? ` · ${esc(email)}` : ""}\n` +
            (match ? `Уже є у FURA: <b>${esc(match.name)}</b>` : "У FURA такої компанії ще немає") +
            `\n\nПідтвердіть або відхиліть у CRM → «Нові реєстрації».`,
        `${APP_URL}/${page}`,
    );
    return newSession(a, ip, "register");
}

// Пісочниця (sandbox.sql): тестова компанія — сповіщення лише розробнику (роль dev), а не керівнику
async function isTestAccount(a: Any) {
    const t = a.kind === "client" ? ["leads", a.lead_id] : ["carriers", a.carrier_id];
    if (!t[1]) return false;
    const { data, error } = await db.from(t[0]).select("is_test").eq("id", t[1]).maybeSingle();
    return !error && !!data?.is_test;
}
async function fallbackIds(a: Any): Promise<string[]> {
    return (await isTestAccount(a)) ? roleIds("dev") : headIds();
}
async function roleIds(role: string): Promise<string[]> {
    const { data } = await db.from("staff").select("id, role, roles, active").eq("active", true);
    return (data || [])
        .filter((s: Any) => (Array.isArray(s.roles) ? s.roles : [s.role]).includes(role))
        .map((s: Any) => String(s.id));
}

async function findCompany(kind: string, edrpou: string) {
    if (!edrpou) return null;
    const codes = [...new Set([edrpou, edrpou.replace(/^0+/, "")])].filter(Boolean);
    const table = kind === "client" ? "leads" : "carriers";
    const { data } = await db.from(table).select("id, name, edrpou").in("edrpou", codes).limit(1);
    return data?.[0] || null;
}

// Встановити / змінити логін і пароль (з кабінету, після входу)
async function setPassword(a: Any, body: Any, ip: string) {
    await limit("account_id", a.id, "set_password", 10, 60);
    if (a.password_hash && !(await checkPassword(String(body.old_password || ""), a.password_hash))) {
        await log(a.id, "set_password_fail", null, ip);
        fail(403, "Поточний пароль неправильний.");
    }
    const login = normLogin(body.login ?? a.login);
    if (!login) fail(400, "Логін: e-mail, телефон або слово латиницею (від 3 символів).");
    if (await loginTaken(login, a.id)) fail(409, "Такий логін уже зайнятий. Оберіть інший.");
    const password = checkNewPassword(body.password);
    await db.from("portal_accounts").update({ login, password_hash: await hashPassword(password) }).eq("id", a.id);
    // Інші сесії (інші пристрої) завершуємо — поточна лишається
    const current = await sha256(body.__token || "");
    await db.from("portal_tokens").delete().eq("account_id", a.id).eq("purpose", "session").neq("hash", current);
    await log(a.id, "set_password", null, ip);
    return { ok: true, login };
}

/* ------------------------------------------------------------------ */
/* Вхід                                                                */
/* ------------------------------------------------------------------ */

async function hmac(key: Uint8Array, data: string) {
    const k = await crypto.subtle.importKey("raw", key, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
    return new Uint8Array(await crypto.subtle.sign("HMAC", k, enc.encode(data)));
}
async function verifyInitData(initData: string): Promise<number | null> {
    if (!initData || !BOT_TOKEN) return null;
    const params = new URLSearchParams(initData);
    const hash = params.get("hash");
    if (!hash) return null;
    const pairs: string[] = [];
    params.forEach((v, k) => k !== "hash" && pairs.push(`${k}=${v}`));
    pairs.sort();
    const secret = await hmac(enc.encode("WebAppData"), BOT_TOKEN);
    if (toHex(await hmac(secret, pairs.join("\n"))) !== hash) return null;
    const authDate = Number(params.get("auth_date") || 0);
    if (!authDate || Date.now() / 1000 - authDate > 24 * 3600) return null;
    try {
        const u = JSON.parse(params.get("user") || "{}");
        return u.id ? Number(u.id) : null;
    } catch {
        return null;
    }
}

async function loginTelegram(body: Any, ip: string) {
    await limit("ip", ip, "login_fail", 20, 15);
    const tgId = await verifyInitData(String(body.initData || ""));
    if (!tgId) {
        await log(null, "login_fail", { via: "telegram" }, ip);
        fail(403, "Не вдалося перевірити Telegram. Відкрийте кабінет кнопкою в боті ще раз.");
    }
    // Уже є доступ з цього Telegram
    const { data: acc } = await db.from("portal_accounts").select("*").eq("tg_chat_id", tgId).eq("active", true).limit(1);
    if (acc?.length) return newSession(acc[0], ip, "telegram");

    // Перевізник, підключений до бота (посилання-запрошення від логіста)
    const { data: c } = await db.from("carriers").select("id, name").eq("tg_chat_id", tgId).limit(1);
    if (c?.length) {
        const { data: old } = await db.from("portal_accounts").select("*").eq("kind", "carrier").eq("carrier_id", String(c[0].id)).is("tg_chat_id", null).eq("active", true).limit(1);
        if (old?.length) {
            await db.from("portal_accounts").update({ tg_chat_id: tgId }).eq("id", old[0].id);
            return newSession({ ...old[0], tg_chat_id: tgId }, ip, "telegram");
        }
        const { data: created, error } = await db
            .from("portal_accounts")
            .insert({ kind: "carrier", carrier_id: String(c[0].id), tg_chat_id: tgId, name: null })
            .select("*")
            .single();
        if (error) fail(500, "Не вдалося створити доступ. Спробуйте ще раз.");
        return newSession(created, ip, "telegram");
    }
    await log(null, "login_fail", { via: "telegram", tg: tgId }, ip);
    fail(403, `Цей Telegram ще не підключено до ${COMPANY}. Попросіть логіста надіслати вам посилання-запрошення в бот.`);
}

async function loginInvite(body: Any, ip: string) {
    await limit("ip", ip, "login_fail", 20, 15);
    const token = String(body.token || "");
    const { data: t } = token.length >= 20
        ? await db.from("portal_tokens").select("*").eq("hash", await sha256(token)).eq("purpose", "invite").maybeSingle()
        : { data: null };
    if (!t || t.expires_at < nowIso()) {
        await log(null, "login_fail", { via: "invite" }, ip);
        fail(403, "Посилання недійсне або прострочене. Попросіть у менеджера нове.");
    }
    const { data: a } = await db.from("portal_accounts").select("*").eq("id", t!.account_id).maybeSingle();
    if (!a?.active) fail(403, "Доступ вимкнено. Зверніться до вашого менеджера.");
    await db.from("portal_tokens").update({ used_count: (t!.used_count || 0) + 1 }).eq("hash", t!.hash);
    return newSession(a, ip, "invite");
}

async function emailCode(body: Any, ip: string) {
    if (!RESEND_KEY || !MAIL_FROM) fail(503, "Вхід за e-mail ще не налаштовано. Попросіть у менеджера посилання для входу.");
    await limit("ip", ip, "email_code", 5, 15);
    const email = String(body.email || "").trim().toLowerCase();
    await log(null, "email_code", { email }, ip);
    const generic = { ok: true, message: "Якщо ця адреса є в нас, код уже надіслано. Перевірте пошту (і «Спам»)." };
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return generic;
    const { data: acc } = await db.from("portal_accounts").select("*").eq("email", email).eq("active", true).limit(1);
    const a = acc?.[0];
    if (!a) return generic;
    const code = String(100000 + (crypto.getRandomValues(new Uint32Array(1))[0] % 900000));
    await db.from("portal_tokens").delete().eq("account_id", a.id).eq("purpose", "code");
    await db.from("portal_tokens").insert({ hash: await sha256(`${a.id}:${code}`), account_id: a.id, purpose: "code", expires_at: new Date(Date.now() + 10 * 60000).toISOString() });
    await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: { authorization: `Bearer ${RESEND_KEY}`, "content-type": "application/json" },
        body: JSON.stringify({
            from: MAIL_FROM,
            to: [email],
            subject: `Код для входу в кабінет ${COMPANY}: ${code}`,
            text: `Ваш код для входу в кабінет ${COMPANY}: ${code}\n\nКод дійсний 10 хвилин. Якщо ви не намагалися увійти — просто проігноруйте цей лист.`,
        }),
    });
    return generic;
}

async function emailVerify(body: Any, ip: string) {
    await limit("ip", ip, "login_fail", 10, 15);
    const email = String(body.email || "").trim().toLowerCase();
    const code = String(body.code || "").replace(/\D/g, "");
    const { data: acc } = await db.from("portal_accounts").select("*").eq("email", email).eq("active", true);
    for (const a of acc || []) {
        const { data: t } = await db.from("portal_tokens").select("*").eq("account_id", a.id).eq("purpose", "code").maybeSingle();
        if (!t || t.expires_at < nowIso() || t.attempts >= 5) continue;
        if (t.hash === (await sha256(`${a.id}:${code}`))) {
            await db.from("portal_tokens").delete().eq("hash", t.hash);
            return newSession(a, ip, "email");
        }
        await db.from("portal_tokens").update({ attempts: t.attempts + 1 }).eq("hash", t.hash);
    }
    await log(null, "login_fail", { via: "email", email }, ip);
    fail(403, "Код неправильний або прострочений. Запросіть новий.");
}

/* ------------------------------------------------------------------ */
/* Що показуємо: статуси, суми                                          */
/* ------------------------------------------------------------------ */

const TRIP_STAGE: Record<string, [string, number]> = {
    assigned: ["Машину призначено", 1],
    confirmed: ["Машину призначено", 1],
    to_loading: ["Їде на завантаження", 2],
    at_loading: ["На завантаженні", 2],
    loaded: ["В дорозі", 3],
    at_border: ["На кордоні", 4],
    crossed_border: ["Пройшов кордон", 4],
    at_unloading: ["На розвантаженні", 5],
    unloaded: ["Доставлено", 6],
};
const EVENT_LABELS: Record<string, string> = {
    assigned: "Машину призначено",
    confirmed: "Водій підтвердив рейс",
    arrived_loading: "Прибув на завантаження",
    loaded: "Завантажено, виїхав",
    arrived_border: "Прибув на кордон",
    crossed_border: "Пройшов кордон",
    arrived_unloading: "Прибув на розвантаження",
    unloaded: "Розвантажено",
    cancelled: "Рейс скасовано",
};

function dealStage(d: Any, trip: Any, queue: Any) {
    const today = new Date().toISOString().slice(0, 10);
    if (d.unload_date) return { key: "done", label: "Доставлено", step: 6 };
    if (trip && TRIP_STAGE[trip.status]) {
        const [label, step] = TRIP_STAGE[trip.status];
        return { key: step >= 6 ? "done" : step >= 2 ? "road" : "plan", label, step };
    }
    if (queue) return { key: "road", label: "На кордоні", step: 4 };
    if (d.load_date) return { key: "road", label: "В дорозі", step: 3 };
    if (d.load_date_plan && String(d.load_date_plan).slice(0, 10) < today) return { key: "road", label: "Очікує завантаження", step: 2 };
    return { key: "plan", label: d.truck_plate ? "Машину призначено" : "Заплановано", step: 1 };
}

// Відхилення від графіка: прогноз прибуття (трекінг) проти плану; без трекінгу — за датами угоди
const KYIV_DAY_END = (d: string) => new Date(`${String(d).slice(0, 10)}T23:59:00+02:00`).getTime();
function deviation(d: Any, trip: Any, stage: Any) {
    const fmt = (min: number) => (min >= 1440 ? `+${Math.round(min / 1440)} дн` : min >= 60 ? `+${Math.floor(min / 60)} год${min % 60 ? ` ${min % 60} хв` : ""}` : `+${min} хв`);
    if (stage.key === "done") {
        if (d.unload_date && d.unload_date_plan && String(d.unload_date).slice(0, 10) > String(d.unload_date_plan).slice(0, 10)) {
            const days = Math.round((KYIV_DAY_END(d.unload_date) - KYIV_DAY_END(d.unload_date_plan)) / 86400000);
            return { status: "late", minutes: days * 1440, text: `доставлено на ${days} дн пізніше` };
        }
        return d.unload_date_plan ? { status: "ok", minutes: 0, text: "доставлено вчасно" } : null;
    }
    const plan = trip?.unload_planned_at ? new Date(trip.unload_planned_at).getTime() : d.unload_date_plan ? KYIV_DAY_END(d.unload_date_plan) : null;
    if (trip?.eta_at && plan) {
        const min = Math.round((new Date(trip.eta_at).getTime() - plan) / 60000);
        return min > 15 ? { status: "late", minutes: min, text: fmt(min) } : { status: "ok", minutes: 0, text: "за графіком" };
    }
    const today = new Date().toISOString().slice(0, 10);
    if (!d.load_date && d.load_date_plan && String(d.load_date_plan).slice(0, 10) < today) {
        const days = Math.round((Date.now() - KYIV_DAY_END(d.load_date_plan)) / 86400000) || 1;
        return { status: "late", minutes: days * 1440, text: `завантаження +${days} дн` };
    }
    if (d.unload_date_plan && String(d.unload_date_plan).slice(0, 10) < today) return { status: "late", minutes: 1440, text: "прибуття затримується" };
    return plan ? { status: "ok", minutes: 0, text: "за графіком" } : null;
}

// Сума по стороні угоди: in — клієнт платить Грандар, out — Грандар платить перевізнику
function sideSum(d: Any, side: "in" | "out") {
    const by: Record<string, number> = {};
    for (const r of Array.isArray(d.services) ? d.services : []) {
        const v = (Number(r.qty) || 1) * (Number(String(r[`${side}_rate`] ?? "").replace(",", ".")) || 0);
        if (!v) continue;
        const cur = r[`${side}_cur`] || "EUR";
        by[cur] = (by[cur] || 0) + v;
    }
    return Object.entries(by).map(([currency, amount]) => ({ currency, amount: Math.round(amount * 100) / 100 }));
}

async function tripsFor(deals: Any[]) {
    const ids = deals.map((d) => d.id);
    const map = new Map<string, Any>();
    if (!ids.length) return map;
    const { data } = await db.from("trips").select("id, deal_id, status, trip_no, created_at, last_lat, last_lon, last_point_at, load_lat, load_lon, unload_lat, unload_lon, eta_at, load_planned_at, unload_planned_at").in("deal_id", ids).order("created_at", { ascending: true });
    for (const t of data || []) if (!["cancelled", "declined"].includes(t.status)) map.set(String(t.deal_id), t);
    return map;
}
async function queueFor(deals: Any[]) {
    const plates = [...new Set(deals.filter((d) => !d.unload_date && d.truck_plate).map((d) => plate(d.truck_plate)))];
    const map = new Map<string, Any>();
    if (!plates.length) return map;
    const { data } = await db.from("echerha_queue").select("tractor, checkpoint, queue_no, reg_at, entry_at").in("tractor", plates);
    for (const q of data || []) map.set(plate(q.tractor), { checkpoint: String(q.checkpoint || "").replace(/\s*\(.*\)\s*$/, ""), queue_no: q.queue_no, since: q.reg_at, entry: q.entry_at });
    return map;
}

function routeOf(x: Any, withAddress: boolean) {
    return {
        load_country: x.load_country || null,
        load_address: withAddress ? x.load_address || null : null,
        unload_country: x.unload_country || null,
        unload_address: withAddress ? x.unload_address || null : null,
        customs_export: x.customs_export || null,
        customs_export_country: x.customs_export_country || null,
        customs_import: x.customs_import || null,
        customs_import_country: x.customs_import_country || null,
        border_crossing: x.border_crossing || null,
    };
}

async function shapeDeals(deals: Any[], side: "in" | "out") {
    const [trips, queue] = await Promise.all([tripsFor(deals), queueFor(deals)]);
    return deals.map((d) => {
        const trip = trips.get(String(d.id));
        const q = d.truck_plate ? queue.get(plate(d.truck_plate)) : null;
        const stage = dealStage(d, trip, q);
        return {
            deviation: deviation(d, trip, stage),
            eta_at: trip?.eta_at || null,
            id: d.id,
            number: d.number,
            route: routeOf(d, true),
            cargo: d.cargo || null,
            trailer_type: d.trailer_type || null,
            load_date_plan: d.load_date_plan || null,
            load_date: d.load_date || null,
            unload_date_plan: d.unload_date_plan || null,
            unload_date: d.unload_date || null,
            stage,
            truck_plate: d.truck_plate || null,
            trailer_plate: d.trailer_plate || null,
            driver_name: d.driver_name || null,
            driver_phone: d.driver_phone || null,
            sum: sideSum(d, side),
            paid: side === "in" ? !!d.paid_by_client : !!d.paid_to_carrier,
            manager: { name: d.logist_name || null, phone: d.logist_phone || null },
            queue: q || null,
            has_trip: !!trip,
            // Для загальної карти: де машина зараз, точки A і B
            pos: trip
                ? {
                      last: trip.last_lat != null ? [trip.last_lat, trip.last_lon, trip.last_point_at] : null,
                      load: trip.load_lat != null ? [trip.load_lat, trip.load_lon] : null,
                      unload: trip.unload_lat != null ? [trip.unload_lat, trip.unload_lon] : null,
                      eta_at: trip.eta_at || null,
                  }
                : null,
        };
    });
}

// Статус запиту — так, як його бачить клієнт
function clientStatus(r: Any) {
    if (r.status === "Відмова") return { key: "cancelled", label: "Скасовано" };
    if (r.client_decision === "accepted") return { key: "accepted", label: "Ви погодили — оформлюємо перевезення" };
    if (r.client_price && r.client_decision === "discuss") return { key: "discuss", label: "Обговорюємо умови" };
    if (r.client_price) return { key: "offer", label: "Є пропозиція — погодьте" };
    if (r.status === "В роботі") return { key: "search", label: "Шукаємо машину" };
    if (r.status === "Відповідь") return { key: "quote", label: "Прораховуємо" };
    return { key: "new", label: "Прийнято" };
}

/* ------------------------------------------------------------------ */
/* Клієнт                                                              */
/* ------------------------------------------------------------------ */

const REQ_FIELDS =
    "id, created_at, status, client_price, client_currency, client_price_note, client_price_at, client_decision, client_decision_at, " +
    "load_country, load_address, unload_country, unload_address, customs_export, customs_export_country, customs_import, " +
    "customs_import_country, border_crossing, cargo, weight, transport_type, desired_date, desired_date_to, trucks_count, source";

function shapeRequest(r: Any) {
    return {
        id: r.id,
        created_at: r.created_at,
        status: clientStatus(r),
        route: routeOf(r, true),
        cargo: r.cargo || null,
        weight: r.weight || null,
        transport_type: r.transport_type || null,
        desired_date: r.desired_date || null,
        desired_date_to: r.desired_date_to || null,
        trucks_count: r.trucks_count || null,
        from_cabinet: r.source === "portal",
        offer: r.client_price ? { price: Number(r.client_price), currency: r.client_currency || "EUR", note: r.client_price_note || null, at: r.client_price_at } : null,
        decision: r.client_decision ? { value: r.client_decision, at: r.client_decision_at } : null,
    };
}

async function clientHome(a: Any) {
    const [reqs, deals] = await Promise.all([
        db.from("requests").select(REQ_FIELDS).eq("lead_id", a.lead_id).order("created_at", { ascending: false }).limit(100),
        db.from("deals").select("*").eq("lead_id", a.lead_id).order("number", { ascending: false }).limit(200),
    ]);
    const { data: unread } = await db.from("portal_messages").select("deal_id, request_id").eq("party", "client").eq("lead_id", String(a.lead_id)).eq("direction", "out").is("read_at", null);
    const count = (k: string, id: unknown) => (unread || []).filter((m: Any) => String(m[k]) === String(id)).length;
    return {
        account: await publicAccount(a),
        requests: (reqs.data || []).map((r: Any) => ({ ...shapeRequest(r), unread: count("request_id", r.id) })),
        deals: (await shapeDeals(deals.data || [], "in")).map((d: Any) => ({ ...d, unread: count("deal_id", d.id) })),
        unread: (unread || []).length,
        chat: true,
    };
}

async function dealEvents(dealId: Any) {
    const { data: t } = await db.from("trips").select("id, status").eq("deal_id", dealId).order("created_at", { ascending: false }).limit(1);
    if (!t?.length) return [];
    const { data: ev } = await db.from("trip_events").select("type, at").eq("trip_id", t[0].id).order("at", { ascending: true });
    return (ev || []).filter((e: Any) => EVENT_LABELS[e.type]).map((e: Any) => ({ label: EVENT_LABELS[e.type], at: e.at }));
}

async function clientDeal(a: Any, body: Any) {
    const { data: d } = await db.from("deals").select("id, lead_id").eq("id", body.id).maybeSingle();
    if (!d || String(d.lead_id) !== String(a.lead_id)) fail(404, "Перевезення не знайдено.");
    return { events: await dealEvents(d!.id) };
}

async function clientNewRequest(a: Any, body: Any, ip: string) {
    await limit("account_id", a.id, "request_new", 30, 24 * 60);
    const f = body.request || {};
    const load_country = normCountry(str(f.load_country, 60));
    const unload_country = normCountry(str(f.unload_country, 60));
    const cargo = str(f.cargo, 300);
    const desired_date = isoDate(f.desired_date);
    if (!load_country || !unload_country) fail(400, "Вкажіть країну завантаження і розвантаження.");
    if (!cargo) fail(400, "Вкажіть, який вантаж.");
    if (!desired_date) fail(400, "Вкажіть дату завантаження.");
    const lead = await companyOf(a);
    if (!lead) fail(400, "Компанію не знайдено. Зверніться до менеджера.");
    const who = a.name ? ` (${a.name})` : "";
    const row = {
        client: lead!.name,
        lead_id: lead!.id,
        request_type: "Прорахунок",
        status: "Запит",
        source: "portal",
        portal_account_id: a.id,
        sales: lead!.sales || null,
        sales_id: lead!.sales_id || null,
        load_country,
        load_address: str(f.load_address, 300),
        unload_country,
        unload_address: str(f.unload_address, 300),
        customs_export: str(f.customs_export, 200),
        customs_import: str(f.customs_import, 200),
        cargo,
        weight: str(f.weight, 40),
        transport_type: str(f.transport_type, 40),
        trucks_count: Math.min(Math.max(Number(f.trucks_count) || 1, 1), 50),
        desired_date,
        desired_date_to: isoDate(f.desired_date_to),
        notes: [`🌐 З кабінету клієнта${who}`, str(f.notes, 1500)].filter(Boolean).join("\n"),
    };
    const { data, error } = await db.from("requests").insert(row).select(REQ_FIELDS).single();
    if (error) {
        console.error(error);
        fail(500, "Не вдалося зберегти запит. Спробуйте ще раз або напишіть менеджеру.");
    }
    await log(a.id, "request_new", { request_id: data.id }, ip);
    // Миттєва ціна (поки — лише для тестових клієнтів, sandbox.sql): на частому напрямку рахуємо одразу з наших перевезень
    let auto = data;
    const { data: tl } = await db.from("leads").select("is_test").eq("id", lead!.id).maybeSingle().then((x: Any) => x, () => ({ data: null }));
    if (tl?.is_test) {
        const h = (await priceHint({ load_country, unload_country, transport_type: row.transport_type })).hint;
        if (h) {
            const price = Math.round((h.from + h.to) / 2 / 50) * 50;
            const { data: upd } = await db
                .from("requests")
                .update({ client_price: price, client_currency: h.currency, client_price_note: `Ціна розрахована автоматично за нашими перевезеннями цього напрямку (${h.n})`, client_price_at: nowIso(), status: "Відповідь" })
                .eq("id", data.id)
                .select(REQ_FIELDS)
                .single();
            if (upd) auto = upd;
        }
    }
    const to = lead!.sales_id ? [lead!.sales_id] : await fallbackIds(a);
    await notifyStaff(
        to,
        `🌐 <b>Новий запит з кабінету клієнта</b>\n<b>${esc(lead!.name)}</b>${esc(who)}\n` +
            `${esc(load_country)} → ${esc(unload_country)} · ${esc(cargo)}\nДата: ${esc(desired_date)}\n\nПризначте логіста в CRM.`,
        `${APP_URL}/requests.html?open=${data.id}`,
    );
    return { request: shapeRequest(auto) };
}

// Орієнтовна ціна: за угодами Грандар на цьому напрямку за пів року (лише діапазон, без імен і деталей)
async function priceHint(body: Any) {
    const from = normCountry(str(body.load_country, 60));
    const to = normCountry(str(body.unload_country, 60));
    if (!from || !to) return { hint: null };
    const since = new Date(Date.now() - 180 * DAY).toISOString().slice(0, 10);
    const { data } = await db.from("deals").select("services, trailer_type").eq("load_country", from).eq("unload_country", to).gte("created_at", since).limit(300);
    const kind = str(body.transport_type, 40);
    let rows = data || [];
    const same = kind ? rows.filter((d: Any) => String(d.trailer_type || "").toUpperCase().includes(kind.toUpperCase())) : rows;
    const byBody = !!kind && same.length >= 3;
    if (byBody) rows = same;
    const sums = rows
        .map((d: Any) => sideSum(d, "in"))
        .filter((x: Any[]) => x.length === 1 && x[0].currency === "EUR" && x[0].amount > 100)
        .map((x: Any[]) => x[0].amount)
        .sort((x: number, y: number) => x - y);
    if (sums.length < 3) return { hint: null, n: sums.length };
    const lo = sums[Math.floor(sums.length * 0.25)];
    const hi = sums[Math.min(sums.length - 1, Math.floor(sums.length * 0.75))];
    const r = (v: number) => Math.round(v / 50) * 50;
    return { hint: { from: r(lo), to: Math.max(r(hi), r(lo)), currency: "EUR", n: sums.length, by_body: byBody } };
}

async function clientDecide(a: Any, body: Any, ip: string) {
    const decision = body.decision === "accepted" ? "accepted" : body.decision === "discuss" ? "discuss" : null;
    if (!decision) fail(400, "Невідома дія.");
    const { data: r } = await db.from("requests").select("id, lead_id, client, status, client_price, client_currency, sales_id, logistician_ids").eq("id", body.id).maybeSingle();
    if (!r || String(r.lead_id) !== String(a.lead_id)) fail(404, "Запит не знайдено.");
    if (!r!.client_price) fail(400, "Пропозиції ще немає.");
    if (r!.status === "Відмова") fail(400, "Запит скасовано.");
    const note = str(body.note, 1000);
    const { data, error } = await db
        .from("requests")
        .update({ client_decision: decision, client_decision_at: nowIso(), client_decision_note: note })
        .eq("id", r!.id)
        .select(REQ_FIELDS)
        .single();
    if (error) fail(500, "Не вдалося зберегти. Спробуйте ще раз.");
    await log(a.id, "request_decide", { request_id: r!.id, decision }, ip);
    const ids = [r!.sales_id, ...(Array.isArray(r!.logistician_ids) ? r!.logistician_ids : [])];
    await notifyStaff(
        r!.sales_id ? ids : [...ids, ...(await fallbackIds(a))],
        `${decision === "accepted" ? "✅ <b>Клієнт погодив ціну</b>" : "💬 <b>Клієнт хоче обговорити ціну</b>"}\n` +
            `<b>${esc(r!.client)}</b> · ${esc(r!.client_price)} ${esc(r!.client_currency || "")}` +
            (note ? `\nКоментар: ${esc(note)}` : ""),
        `${APP_URL}/requests.html?open=${r!.id}`,
    );
    return { request: shapeRequest(data) };
}

async function clientCancel(a: Any, body: Any, ip: string) {
    const { data: r } = await db.from("requests").select("id, lead_id, client, status, sales_id, logistician_ids").eq("id", body.id).maybeSingle();
    if (!r || String(r.lead_id) !== String(a.lead_id)) fail(404, "Запит не знайдено.");
    if (r!.status !== "Запит" && r!.status !== "Відповідь") fail(400, "Запит уже в роботі — щоб скасувати, напишіть менеджеру.");
    const note = str(body.note, 500);
    const full = { status: "Відмова", refusal_reason: "Не актуально", refusal_comment: ["Скасовано клієнтом у кабінеті", note].filter(Boolean).join(": "), refused_at: nowIso() };
    let res = await db.from("requests").update(full).eq("id", r!.id).select(REQ_FIELDS).single();
    if (res.error) res = await db.from("requests").update({ status: "Відмова" }).eq("id", r!.id).select(REQ_FIELDS).single(); // немає колонок причини
    const data = res.data;
    await log(a.id, "request_cancel", { request_id: r!.id }, ip);
    await notifyStaff([r!.sales_id, ...(r!.logistician_ids || [])], `🚫 <b>Клієнт скасував запит</b>\n<b>${esc(r!.client)}</b>${note ? `\n${esc(note)}` : ""}`, `${APP_URL}/requests.html?open=${r!.id}`);
    return { request: data ? shapeRequest(data) : null };
}

/* ------------------------------------------------------------------ */
/* Перевізник                                                          */
/* ------------------------------------------------------------------ */

const OFFER_REQ_FIELDS =
    "id, status, created_at, load_country, unload_country, customs_export, customs_export_country, customs_import, customs_import_country, " +
    "border_crossing, cargo, weight, transport_type, temp_from, temp_to, desired_date, desired_date_to, trucks_count, loading_types";

// «Моя ефективність»: вчасність, відповіді на пропозиції, порівняння з усіма перевізниками Грандар
const onTime = (list: Any[], fact: string, plan: string) => {
    const xs = list.filter((d) => d[fact] && d[plan]);
    return xs.length ? { pct: Math.round((xs.filter((d) => String(d[fact]).slice(0, 10) <= String(d[plan]).slice(0, 10)).length / xs.length) * 1000) / 10, n: xs.length } : null;
};
let netCache: { at: number; v: Any } | null = null;
async function networkPerf() {
    if (netCache && Date.now() - netCache.at < 3600000) return netCache.v;
    const since = new Date(Date.now() - 180 * DAY).toISOString().slice(0, 10);
    const [{ data: ds }, { data: bs }] = await Promise.all([
        db.from("deals").select("carrier_id, load_date, load_date_plan, unload_date, unload_date_plan").gte("load_date_plan", since).limit(10000),
        db.from("carrier_bids").select("carrier_id, status, created_at, answered_at").gte("created_at", since).limit(20000),
    ]);
    const answered = (bs || []).filter((b: Any) => b.status !== "asked");
    const mins = answered.filter((b: Any) => b.answered_at).map((b: Any) => (new Date(b.answered_at).getTime() - new Date(b.created_at).getTime()) / 60000).sort((x: number, y: number) => x - y);
    const v = {
        on_time_delivery: onTime(ds || [], "unload_date", "unload_date_plan")?.pct ?? null,
        on_time_loading: onTime(ds || [], "load_date", "load_date_plan")?.pct ?? null,
        answer_rate: (bs || []).length ? Math.round((answered.length / (bs || []).length) * 1000) / 10 : null,
        response_min: mins.length ? Math.round(mins[Math.floor(mins.length / 2)]) : null,
        carriers: new Set((ds || []).map((d: Any) => d.carrier_id).filter(Boolean)).size,
    };
    netCache = { at: Date.now(), v };
    return v;
}
async function carrierPerf(a: Any, deals: Any[], bids: Any[]) {
    const { data: c } = await db.from("carriers").select("rating").eq("id", a.carrier_id).maybeSingle();
    const answered = bids.filter((b: Any) => b.status !== "asked");
    const mins = answered.filter((b: Any) => b.answered_at).map((b: Any) => (new Date(b.answered_at).getTime() - new Date(b.created_at).getTime()) / 60000).sort((x: number, y: number) => x - y);
    return {
        rating: c?.rating ?? null,
        on_time_delivery: onTime(deals, "unload_date", "unload_date_plan"),
        on_time_loading: onTime(deals, "load_date", "load_date_plan"),
        answer_rate: bids.length ? Math.round((answered.length / bids.length) * 1000) / 10 : null,
        response_min: mins.length ? Math.round(mins[Math.floor(mins.length / 2)]) : null,
        funnel: {
            offered: bids.length,
            answered: answered.length,
            bid: bids.filter((b: Any) => b.status === "bid").length,
            trips: deals.length,
            delivered_on_time: deals.filter((d: Any) => d.unload_date && d.unload_date_plan && String(d.unload_date).slice(0, 10) <= String(d.unload_date_plan).slice(0, 10)).length,
        },
        network: await networkPerf(),
    };
}

// «Мої машини»: номери з рейсів і ставок + де вони зараз у черзі на кордоні (Черга)
async function carrierTrucks(a: Any, deals: Any[], bids: Any[]) {
    const { data: c } = await db.from("carriers").select("edrpou").eq("id", a.carrier_id).maybeSingle();
    const byPlate = new Map<string, Any>();
    const add = (pl: unknown, x: Any) => {
        const k = plate(pl);
        if (!k || k.length < 5) return;
        const cur = byPlate.get(k) || { plate: k, trailer: null, trips: 0, last_trip: null, queue: null };
        byPlate.set(k, { ...cur, ...x, trips: cur.trips + (x.trip ? 1 : 0), last_trip: cur.last_trip || x.last_trip || null, trailer: cur.trailer || x.trailer || null });
    };
    for (const d of deals) add(d.truck_plate, { trip: true, trailer: d.trailer_plate ? plate(d.trailer_plate) : null, last_trip: d.number ? { number: d.number, id: d.id } : null });
    for (const b of bids) if (b.truck_plate) add(b.truck_plate, {});
    const code = String(c?.edrpou || "").replace(/\D/g, "");
    const plates = [...byPlate.keys()];
    const [byCode, byTractor] = await Promise.all([
        code ? db.from("echerha_queue").select("tractor, trailer, checkpoint, queue_no, reg_at, entry_at, trailer_body").in("edrpou", [code, code.replace(/^0+/, "")]).limit(200) : { data: [] },
        plates.length ? db.from("echerha_queue").select("tractor, trailer, checkpoint, queue_no, reg_at, entry_at, trailer_body").in("tractor", plates).limit(200) : { data: [] },
    ]);
    for (const q of [...(byCode.data || []), ...(byTractor.data || [])]) {
        const k = plate(q.tractor);
        if (!k) continue;
        const cur = byPlate.get(k) || { plate: k, trailer: null, trips: 0, last_trip: null, queue: null };
        cur.trailer = cur.trailer || (q.trailer ? plate(q.trailer) : null);
        cur.body = cur.body || q.trailer_body || null;
        cur.queue = { checkpoint: String(q.checkpoint || "").replace(/\s*\(.*\)\s*$/, ""), queue_no: q.queue_no, since: q.reg_at, entry: q.entry_at };
        byPlate.set(k, cur);
    }
    return [...byPlate.values()].sort((x, y) => (y.queue ? 1 : 0) - (x.queue ? 1 : 0) || y.trips - x.trips);
}

async function carrierHome(a: Any) {
    const cid = String(a.carrier_id);
    const [bidsRes, dealsRes] = await Promise.all([
        db.from("carrier_bids").select("*").eq("carrier_id", cid).order("created_at", { ascending: false }).limit(60),
        db.from("deals").select("*").eq("carrier_id", cid).order("number", { ascending: false }).limit(200),
    ]);
    const bids = bidsRes.data || [];
    const reqIds = [...new Set(bids.map((b: Any) => b.request_id))];
    const { data: reqs } = reqIds.length ? await db.from("requests").select(OFFER_REQ_FIELDS).in("id", reqIds) : { data: [] };
    const byId = new Map((reqs || []).map((r: Any) => [String(r.id), r]));
    const oldLimit = Date.now() - 21 * DAY;
    const offers = bids
        .map((b: Any) => {
            const r = byId.get(String(b.request_id));
            if (!r) return null;
            // Автопідбір: won_at — рейс підтверджено цьому перевізнику, lost_at — обрали іншого
            const closed = !!b.lost_at || r.status === "Відмова" || (r.status === "В роботі" && b.status !== "bid" && !b.won_at) || new Date(b.created_at).getTime() < oldLimit;
            if (closed && b.status === "asked") return null; // не встиг відповісти — рейс закрито, не показуємо
            return {
                id: b.id,
                status: b.status,
                closed,
                won: !!b.won_at,
                // резерв і «30 хв на авто й водія» (sandbox.sql)
                reserve: !!b.reserve && !b.won_at && !b.lost_at,
                details_due: b.won_at ? b.details_due || null : null,
                details_at: b.details_at || null,
                deal: b.won_at ? (() => {
                    const d = (dealsRes.data || []).find((x: Any) => String(x.request_id) === String(b.request_id));
                    return d ? { id: d.id, number: d.number, truck_plate: d.truck_plate || null, trailer_plate: d.trailer_plate || null, driver_name: d.driver_name || null, driver_phone: d.driver_phone || null } : null;
                })() : null,
                asked_at: b.created_at,
                my: { price: b.price, currency: b.currency, load_date: b.load_date, note: b.note, truck_plate: b.truck_plate, at: b.answered_at, accepted: !!b.accepted_offer, reason: b.refuse_reason || null },
                // наша ціна для кнопки «Беру за …» (offer_buttons.sql); немає — перевізник дає свою ставку
                offer: Number(b.offer_price) > 0 ? { price: Number(b.offer_price), currency: b.offer_currency || "EUR" } : null,
                request: {
                    route: routeOf(r, false),
                    cargo: r.cargo || null,
                    weight: r.weight || null,
                    transport_type: r.transport_type || null,
                    temp: r.temp_from != null || r.temp_to != null ? [r.temp_from, r.temp_to] : null,
                    desired_date: r.desired_date || null,
                    desired_date_to: r.desired_date_to || null,
                    trucks_count: r.trucks_count || null,
                    loading_types: r.loading_types || null,
                },
            };
        })
        .filter(Boolean);
    const deals = await shapeDeals(dealsRes.data || [], "out");
    const answered = bids.filter((b: Any) => b.status !== "asked").length;
    const { data: unread } = await db.from("portal_messages").select("deal_id, request_id").eq("party", "carrier").eq("carrier_id", cid).eq("direction", "out").is("read_at", null);
    const count = (k: string, id: unknown) => (unread || []).filter((m: Any) => String(m[k]) === String(id)).length;
    const bidReq = new Map(bids.map((b: Any) => [String(b.id), String(b.request_id)]));
    return {
        account: await publicAccount(a),
        offers: offers.map((o: Any) => ({ ...o, request_id: bidReq.get(String(o.id)), unread: count("request_id", bidReq.get(String(o.id))) })),
        deals: deals.map((d: Any) => ({ ...d, unread: count("deal_id", d.id) })),
        unread: (unread || []).length,
        trucks: await carrierTrucks(a, dealsRes.data || [], bids),
        perf: await carrierPerf(a, dealsRes.data || [], bids),
        free: await carrierFreeList(cid),
        stats: { trips: deals.length, active: deals.filter((d: Any) => d.stage.key !== "done").length, asked: bids.length, answered },
    };
}

/* «Буде вільна» (carrier_free.sql): де й коли звільниться машина — логіст бачить це під свої запити */
/* «За 30 хвилин дає номер авто й водія»: переможець заповнює тягач, причіп, водія — це йде в угоду */
async function carrierDetails(a: Any, body: Any, ip: string) {
    const cid = String(a.carrier_id);
    const { data: b } = await db.from("carrier_bids").select("*").eq("id", body.id).maybeSingle();
    if (!b || String(b.carrier_id) !== cid || !b.won_at) fail(404, "Рейс не знайдено.");
    const truck = plate(body.truck_plate || "");
    const driver = str(body.driver_name, 80);
    const phone = str(body.driver_phone, 30);
    if (!truck || truck.length < 4) fail(400, "Вкажіть номер тягача.");
    if (!driver) fail(400, "Вкажіть ім'я водія.");
    if (!phone || phone.replace(/\D/g, "").length < 9) fail(400, "Вкажіть телефон водія.");
    const patch = { truck_plate: truck.slice(0, 12), trailer_plate: body.trailer_plate ? plate(body.trailer_plate).slice(0, 12) : null, driver_name: driver, driver_phone: phone };
    await db.from("carrier_bids").update({ truck_plate: patch.truck_plate, details_at: nowIso(), updated_at: nowIso() }).eq("id", b!.id);
    const { data: deals } = await db.from("deals").select("id, number").eq("request_id", b!.request_id).eq("carrier_id", cid).limit(1);
    if (deals?.[0]) await db.from("deals").update(patch).eq("id", deals[0].id);
    await log(a.id, "details", { bid_id: b!.id, truck: patch.truck_plate }, ip);
    const { data: r } = await db.from("requests").select("id, sales_id, logistician_ids, load_country, unload_country").eq("id", b!.request_id).maybeSingle();
    if (r) {
        await notifyStaff(
            [r.sales_id, ...(Array.isArray(r.logistician_ids) ? r.logistician_ids : [])],
            `🚛 <b>${esc(b!.carrier_name || "Перевізник")}</b> дав авто й водія: <b>${esc(patch.truck_plate)}</b>${patch.trailer_plate ? ` / ${esc(patch.trailer_plate)}` : ""}, ${esc(driver)}, ${esc(phone)}` +
                `\n${esc(r.load_country || "")} → ${esc(r.unload_country || "")}${deals?.[0] ? ` · угода № ${deals[0].number}` : ""}`,
        );
    }
    return carrierHome(a);
}

async function carrierFreeList(cid: string) {
    const since = new Date(Date.now() - 2 * DAY).toISOString().slice(0, 10);
    const { data, error } = await db
        .from("carrier_free")
        .select("id, free_date, country, city, body, truck_plate, want_to, note")
        .eq("carrier_id", cid)
        .eq("active", true)
        .gte("free_date", since)
        .order("free_date", { ascending: true })
        .limit(30);
    return error ? null : data || []; // null — таблиці ще немає
}

async function carrierFreeSave(a: Any, body: Any, ip: string) {
    const cid = String(a.carrier_id);
    const free_date = isoDate(body.free_date);
    const country = normCountry(body.country);
    if (!free_date) fail(400, "Вкажіть дату, коли машина звільниться.");
    if (!country) fail(400, "Вкажіть країну.");
    if (/БІЛОРУС|РОСІЯ|РОССИЯ|BELARUS|RUSSIA/.test(country!)) fail(400, "Цей напрямок ми не возимо.");
    const today = new Date().toISOString().slice(0, 10);
    const max = new Date(Date.now() + 60 * DAY).toISOString().slice(0, 10);
    if (free_date! < today || free_date! > max) fail(400, "Дата — від сьогодні й не далі ніж на 60 днів.");
    const row = {
        free_date,
        country,
        city: str(body.city, 80),
        body: str(body.body, 40),
        truck_plate: body.truck_plate ? plate(body.truck_plate).slice(0, 12) : null,
        want_to: normCountry(body.want_to),
        note: str(body.note, 300),
        updated_at: nowIso(),
    };
    if (body.id) {
        const { data: old } = await db.from("carrier_free").select("id, carrier_id").eq("id", body.id).maybeSingle();
        if (!old || String(old.carrier_id) !== cid) fail(404, "Запис не знайдено.");
        const { error } = await db.from("carrier_free").update(row).eq("id", body.id);
        if (error) fail(500, "Не вдалося зберегти: " + error.message);
    } else {
        const { count } = await db.from("carrier_free").select("id", { count: "exact", head: true }).eq("carrier_id", cid).eq("active", true).gte("free_date", today);
        if ((count || 0) >= 20) fail(400, "Забагато відміток — приберіть старі.");
        const { error } = await db.from("carrier_free").insert({ ...row, carrier_id: cid, account_id: a.id });
        if (error) fail(500, "Не вдалося зберегти: " + error.message);
    }
    await log(a.id, "free_save", { free_date, country }, ip);
    return carrierHome(a);
}

async function carrierFreeRemove(a: Any, body: Any, ip: string) {
    const { data: old } = await db.from("carrier_free").select("id, carrier_id").eq("id", body.id).maybeSingle();
    if (!old || String(old.carrier_id) !== String(a.carrier_id)) fail(404, "Запис не знайдено.");
    await db.from("carrier_free").update({ active: false, updated_at: nowIso() }).eq("id", body.id);
    await log(a.id, "free_remove", { id: body.id }, ip);
    return carrierHome(a);
}

async function carrierDeal(a: Any, body: Any) {
    const { data: d } = await db.from("deals").select("id, carrier_id").eq("id", body.id).maybeSingle();
    if (!d || String(d.carrier_id) !== String(a.carrier_id)) fail(404, "Рейс не знайдено.");
    return { events: await dealEvents(d!.id) };
}

// «Не підходить» — причина в один клік (видно логісту в картці запиту)
const REFUSE_REASONS: Record<string, string> = { price: "ціна", date: "дата", busy: "машина зайнята", direction: "не той напрямок", other: "інше" };

async function carrierBid(a: Any, body: Any, ip: string) {
    await limit("account_id", a.id, "bid", 60, 60);
    const { data: b } = await db.from("carrier_bids").select("*").eq("id", body.id).maybeSingle();
    if (!b || String(b.carrier_id) !== String(a.carrier_id)) fail(404, "Пропозицію не знайдено.");
    const { data: r } = await db.from("requests").select("id, status, load_country, unload_country, desired_date, logistician_ids, sales_id").eq("id", b!.request_id).maybeSingle();
    if (!r || r.status === "Відмова") fail(400, "Цей рейс уже неактуальний.");
    if (b!.won_at) fail(400, "Ставку вже підтверджено — рейс ваш. Змінити її можна лише через логіста.");
    if (b!.lost_at) fail(400, "Рейс уже закрито — обрали іншу машину.");
    const refuse = !!body.refuse;
    const accept = !refuse && !!body.accept; // «Беру за …» — погоджується на нашу ціну
    const note = str(body.note, 500);
    const reason = REFUSE_REASONS[String(body.reason || "")] ? String(body.reason) : null;
    let patch: Any;
    if (refuse) {
        patch = { status: "refused", note, source: "portal", answered_at: nowIso(), updated_at: nowIso(), ...(reason ? { refuse_reason: reason } : {}) };
    } else if (accept) {
        if (!(Number(b!.offer_price) > 0)) fail(400, "Для цього рейсу немає запропонованої ціни — вкажіть свою ставку.");
        patch = {
            status: "bid",
            price: Number(b!.offer_price),
            currency: b!.offer_currency || "EUR",
            accepted_offer: true,
            load_date: isoDate(body.load_date),
            truck_plate: str(plate(body.truck_plate), 20),
            note,
            source: "portal",
            answered_at: nowIso(),
            updated_at: nowIso(),
        };
    } else {
        const price = num(body.price);
        const currency = CURRENCIES.includes(String(body.currency)) ? String(body.currency) : "EUR";
        if (!price) fail(400, "Вкажіть ставку.");
        patch = {
            status: "bid",
            price,
            currency,
            ...("accepted_offer" in b! ? { accepted_offer: false } : {}), // колонка з offer_buttons.sql (якщо SQL ще не запущено — без неї)
            load_date: isoDate(body.load_date),
            truck_plate: str(plate(body.truck_plate), 20),
            note,
            source: "portal",
            answered_at: nowIso(),
            updated_at: nowIso(),
        };
    }
    const { error } = await db.from("carrier_bids").update(patch).eq("id", b!.id);
    if (error) {
        console.error(error);
        fail(500, "Не вдалося зберегти. Спробуйте ще раз.");
    }
    await log(a.id, refuse ? "bid_refuse" : accept ? "bid_accept" : "bid", { bid_id: b!.id, request_id: r!.id, price: patch.price ?? null, reason }, ip);
    // Автопідбір: оцінити ставку одразу (ставка ≤ цільової — підтвердить за секунди, якщо це ввімкнено)
    if (!refuse) {
        try {
            const { data: pc } = await db.from("push_cron").select("token").eq("id", 1).maybeSingle();
            if (pc?.token) {
                await fetch(`${Deno.env.get("SUPABASE_URL")}/functions/v1/fura-dispatch`, {
                    method: "POST",
                    headers: { "content-type": "application/json", "x-push-token": pc.token },
                    body: JSON.stringify({ action: "evaluate", request_id: r!.id }),
                });
            }
        } catch (e) {
            console.error("fura-dispatch:", e);
        }
    }
    const route = `${esc(r!.load_country || "?")} → ${esc(r!.unload_country || "?")}`;
    await notifyStaff(
        [b!.created_by, ...(Array.isArray(r!.logistician_ids) ? r!.logistician_ids : [])],
        refuse
            ? `🚫 <b>${esc(b!.carrier_name)}</b> не може взяти рейс ${route}${reason ? ` — <b>${esc(REFUSE_REASONS[reason])}</b>` : ""}${note ? `\n${esc(note)}` : ""}`
            : accept
            ? `✅ <b>${esc(b!.carrier_name)}</b> бере рейс ${route} за вашою ціною <b>${esc(patch.price)} ${esc(patch.currency)}</b>` +
                  `${patch.load_date ? ` · подача ${esc(patch.load_date)}` : ""}${patch.truck_plate ? ` · ${esc(patch.truck_plate)}` : ""}${note ? `\n${esc(note)}` : ""}`
            : `💶 <b>Ставка з кабінету перевізника</b>\n<b>${esc(b!.carrier_name)}</b> · ${route}\n` +
                  `<b>${esc(patch.price)} ${esc(patch.currency)}</b>${patch.load_date ? ` · подача ${esc(patch.load_date)}` : ""}` +
                  `${patch.truck_plate ? ` · ${esc(patch.truck_plate)}` : ""}${note ? `\n${esc(note)}` : ""}`,
        `${APP_URL}/requests.html?open=${r!.id}`,
    );
    return carrierHome(a);
}

/* ------------------------------------------------------------------ */
/* Повна картка перевезення: карта, позиція, ETA, документи            */
/* ------------------------------------------------------------------ */

// Етапи рейсу з планом і фактом: «вчасно» / «+N хв»
function tripStages(d: Any, t: Any, ev: Any[]) {
    const first = (...types: string[]) => ev.find((e) => types.includes(e.type))?.at || null;
    const planLoad = t.load_planned_at || (d.load_date_plan ? `${String(d.load_date_plan).slice(0, 10)}T09:00:00+02:00` : null);
    const planUnload = t.unload_planned_at || (d.unload_date_plan ? `${String(d.unload_date_plan).slice(0, 10)}T18:00:00+02:00` : null);
    const list = [
        { key: "assigned", label: "Машину призначено", fact: first("assigned", "confirmed") || (d.truck_plate ? d.updated_at || d.created_at || null : null), plan: null, where: d.truck_plate || null },
        { key: "at_loading", label: "Подача авто на завантаження", fact: first("arrived_loading"), plan: planLoad, where: d.load_address || null },
        { key: "loaded", label: "Завантажено, виїхав", fact: first("loaded") || (d.load_date ? `${String(d.load_date).slice(0, 10)}T12:00:00+02:00` : null), plan: null, where: null },
        { key: "border", label: "Прибув на кордон", fact: first("arrived_border"), plan: null, where: d.border_crossing || null },
        { key: "crossed", label: "Пройшов кордон", fact: first("crossed_border"), plan: null, where: d.border_crossing || null },
        { key: "at_unloading", label: "Прибуття на розвантаження", fact: first("arrived_unloading"), plan: planUnload, eta: t.eta_at || null, where: d.unload_address || null },
        { key: "unloaded", label: "Розвантажено", fact: first("unloaded") || (d.unload_date ? `${String(d.unload_date).slice(0, 10)}T18:00:00+02:00` : null), plan: null, where: null },
    ];
    let current = list.findIndex((s) => !s.fact);
    if (current < 0) current = list.length;
    return list.map((s, i) => {
        let late: number | null = null;
        const ref = s.fact || (i === current ? s.eta : null);
        if (ref && s.plan) late = Math.round((new Date(ref).getTime() - new Date(s.plan).getTime()) / 60000);
        return { ...s, state: s.fact ? "done" : i === current ? "now" : "next", late: late != null && late > 30 ? late : late != null ? 0 : null };
    });
}

function thin<T>(list: T[], max: number): T[] {
    if (list.length <= max) return list;
    const step = list.length / max;
    const out: T[] = [];
    for (let i = 0; i < max; i++) out.push(list[Math.floor(i * step)]);
    out.push(list[list.length - 1]);
    return out;
}

async function dealFull(a: Any, body: Any) {
    const { data: d } = await db.from("deals").select("*").eq("id", body.id).maybeSingle();
    const mine = d && (a.kind === "client" ? String(d.lead_id) === String(a.lead_id) : String(d.carrier_id) === String(a.carrier_id));
    if (!mine) fail(404, "Перевезення не знайдено.");
    const [shaped] = await shapeDeals([d], a.kind === "client" ? "in" : "out");
    const { data: trips } = await db.from("trips").select("*").eq("deal_id", d.id).order("created_at", { ascending: false }).limit(3);
    const t = (trips || []).find((x: Any) => !["cancelled", "declined"].includes(x.status)) || null;
    let trip: Any = null;
    let events: Any[] = [];
    let docs: Any[] = [];
    if (t) {
        const [pos, ev, dc] = await Promise.all([
            db.from("trip_positions").select("recorded_at, lat, lon, speed_kmh").eq("trip_id", t.id).order("recorded_at", { ascending: true }).limit(5000),
            db.from("trip_events").select("type, at").eq("trip_id", t.id).order("at", { ascending: true }),
            db.from("trip_docs").select("path, kind, uploaded_at").eq("trip_id", t.id).order("uploaded_at", { ascending: true }),
        ]);
        const positions = (pos.data || []).filter((p: Any) => p.lat != null && p.lon != null);
        const last = positions[positions.length - 1];
        trip = {
            status: t.status,
            eta_at: t.eta_at || null,
            eta_remaining_km: t.eta_remaining_km ?? null,
            eta_delay_min: t.eta_traffic_delay_min ?? null,
            last: last
                ? { lat: last.lat, lon: last.lon, at: last.recorded_at, speed: last.speed_kmh }
                : t.last_lat != null
                  ? { lat: t.last_lat, lon: t.last_lon, at: t.last_point_at, speed: t.last_speed_kmh }
                  : null,
            track: thin(positions, 400).map((p: Any) => [p.lat, p.lon]),
            route: Array.isArray(t.route_line) ? thin(t.route_line, 400) : [],
            load: t.load_lat != null ? [t.load_lat, t.load_lon] : null,
            unload: t.unload_lat != null ? [t.unload_lat, t.unload_lon] : null,
            borders: Array.isArray(t.borders) ? t.borders.filter((b: Any) => b.lat != null).map((b: Any) => ({ name: b.name || "Кордон", lat: b.lat, lon: b.lon })) : [],
        };
        events = (ev.data || []).filter((e: Any) => EVENT_LABELS[e.type]).map((e: Any) => ({ label: EVENT_LABELS[e.type], at: e.at }));
        trip.stages = tripStages(d, t, ev.data || []);
        trip.unload_planned_at = t.unload_planned_at || null;
        for (const x of dc.data || []) {
            const { data: u } = await db.storage.from("trip-docs").createSignedUrl(x.path, 3600);
            if (u?.signedUrl) docs.push({ kind: String(x.kind || "doc").toUpperCase(), at: x.uploaded_at, url: u.signedUrl });
        }
    }
    const messages = await readMessages(a, { deal_id: String(d.id) });
    return { deal: shaped, trip, events, docs, messages };
}

/* ------------------------------------------------------------------ */
/* Переписка клієнта з Грандар (portal_messages)                       */
/* ------------------------------------------------------------------ */

// Чия переписка: клієнт — за lead_id, перевізник — за carrier_id
const partyOf = (a: Any) => (a.kind === "client" ? { party: "client", col: "lead_id", ref: String(a.lead_id) } : { party: "carrier", col: "carrier_id", ref: String(a.carrier_id) });

async function readMessages(a: Any, f: { deal_id?: string; request_id?: string }) {
    const p = partyOf(a);
    let q = db.from("portal_messages").select("id, request_id, deal_id, direction, author, text, created_at, read_at").eq("party", p.party).eq(p.col, p.ref);
    if (f.deal_id) q = q.eq("deal_id", f.deal_id);
    if (f.request_id) q = q.eq("request_id", f.request_id);
    const { data, error } = await q.order("created_at", { ascending: true }).limit(500);
    if (error) return []; // таблиці ще немає (portal_chat.sql не виконано)
    const unread = (data || []).filter((m: Any) => m.direction === "out" && !m.read_at).map((m: Any) => m.id);
    if (unread.length) await db.from("portal_messages").update({ read_at: nowIso() }).in("id", unread);
    // Підписи: № угоди / маршрут запиту
    const dealIds = [...new Set((data || []).map((m: Any) => m.deal_id).filter(Boolean))];
    const reqIds = [...new Set((data || []).map((m: Any) => m.request_id).filter(Boolean))];
    const [ds, rs] = await Promise.all([
        dealIds.length ? db.from("deals").select("id, number").in("id", dealIds) : { data: [] },
        reqIds.length ? db.from("requests").select("id, load_country, unload_country, created_at").in("id", reqIds) : { data: [] },
    ]);
    const dn = new Map((ds.data || []).map((x: Any) => [String(x.id), `Перевезення № ${x.number}`]));
    const rn = new Map((rs.data || []).map((x: Any) => [String(x.id), `Запит ${x.load_country || "?"} → ${x.unload_country || "?"}`]));
    return (data || []).map((m: Any) => ({
        id: m.id,
        mine: m.direction === "in",
        author: m.direction === "in" ? m.author || "Ви" : m.author || COMPANY,
        text: m.text,
        at: m.created_at,
        about: m.deal_id ? dn.get(String(m.deal_id)) || null : m.request_id ? rn.get(String(m.request_id)) || null : null,
        deal_id: m.deal_id,
        request_id: m.request_id,
    }));
}

async function clientMessages(a: Any, body: Any) {
    return { messages: await readMessages(a, { deal_id: str(body.deal_id, 60) || undefined, request_id: str(body.request_id, 60) || undefined }) };
}

async function clientSend(a: Any, body: Any, ip: string) {
    await limit("account_id", a.id, "message", 120, 60);
    const text = str(body.text, 4000);
    if (!text) fail(400, "Напишіть повідомлення.");
    const company = await companyOf(a);
    const isClient = a.kind === "client";
    const p = partyOf(a);
    let dealId: string | null = null;
    let requestId: string | null = null;
    let staffIds: unknown[] = isClient ? [company?.sales_id] : [];
    let about = "";
    if (body.deal_id) {
        const { data: d } = await db.from("deals").select("id, number, lead_id, carrier_id, sales_id, logist_id").eq("id", body.deal_id).maybeSingle();
        if (!d || String(isClient ? d.lead_id : d.carrier_id) !== p.ref) fail(404, "Перевезення не знайдено.");
        dealId = String(d!.id);
        staffIds = isClient ? [d!.logist_id, d!.sales_id] : [d!.logist_id];
        about = ` · ${isClient ? "перевезення" : "рейс"} № ${d!.number}`;
    } else if (body.request_id) {
        const { data: r } = await db.from("requests").select("id, lead_id, sales_id, logistician_ids, load_country, unload_country").eq("id", body.request_id).maybeSingle();
        if (!r) fail(404, "Запит не знайдено.");
        if (isClient && String(r!.lead_id) !== p.ref) fail(404, "Запит не знайдено.");
        if (!isClient) {
            // перевізник пише лише по рейсу, який йому запропонували
            const { data: b } = await db.from("carrier_bids").select("created_by").eq("request_id", r!.id).eq("carrier_id", p.ref).limit(1);
            if (!b?.length) fail(404, "Запит не знайдено.");
            staffIds = [b![0].created_by, ...(Array.isArray(r!.logistician_ids) ? r!.logistician_ids : [])];
        } else staffIds = [r!.sales_id, ...(Array.isArray(r!.logistician_ids) ? r!.logistician_ids : [])];
        requestId = r!.id;
        about = ` · ${isClient ? "запит" : "рейс"} ${r!.load_country || "?"} → ${r!.unload_country || "?"}`;
    } else if (!isClient) {
        // загальне питання перевізника — логісту його останнього рейсу або запиту
        const { data: d } = await db.from("deals").select("logist_id").eq("carrier_id", p.ref).order("number", { ascending: false }).limit(1);
        const { data: b } = await db.from("carrier_bids").select("created_by").eq("carrier_id", p.ref).order("created_at", { ascending: false }).limit(1);
        staffIds = [d?.[0]?.logist_id, b?.[0]?.created_by];
    }
    const author = a.name || company?.name || (isClient ? "Клієнт" : "Перевізник");
    const { error } = await db.from("portal_messages").insert({
        party: p.party, [p.col]: p.ref, deal_id: dealId, request_id: requestId,
        direction: "in", account_id: a.id, author, text,
    });
    if (error) {
        console.error(error);
        fail(500, "Чат ще не підключено. Напишіть менеджеру напряму.");
    }
    await log(a.id, "message", { deal_id: dealId, request_id: requestId }, ip);
    const ids = staffIds.filter(Boolean);
    await notifyStaff(
        ids.length ? ids : await fallbackIds(a),
        `💬 <b>${isClient ? "Клієнт" : "Перевізник"} пише в кабінеті</b>\n<b>${esc(company?.name || "")}</b> (${esc(author)})${esc(about)}\n\n${esc(text.slice(0, 1500))}`,
        dealId ? `${APP_URL}/deals.html?open=${dealId}` : requestId ? `${APP_URL}/requests.html?open=${requestId}` : isClient ? `${APP_URL}/clients.html?open=${a.lead_id}` : `${APP_URL}/index.html?open=${a.carrier_id}`,
    );
    return { messages: await readMessages(a, { deal_id: dealId || undefined, request_id: requestId || undefined }) };
}

/* ------------------------------------------------------------------ */
/* Співробітник: видати / вимкнути доступ                              */
/* ------------------------------------------------------------------ */

async function staffFrom(req: Request) {
    const jwt = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
    if (!jwt) fail(401, "Потрібен вхід у CRM.");
    const { data } = await db.auth.getUser(jwt);
    const email = data?.user?.email?.toLowerCase();
    if (!email) fail(401, "Потрібен вхід у CRM.");
    const { data: s } = await db.from("staff").select("id, full_name, active").ilike("email", likeSafe(email!)).maybeSingle();
    if (!s?.active) fail(403, "Тільки для співробітників.");
    return s;
}

async function adminAccounts(body: Any) {
    const kind = body.kind === "carrier" ? "carrier" : "client";
    const col = kind === "client" ? "lead_id" : "carrier_id";
    const { data } = await db.from("portal_accounts").select("id, name, email, phone, tg_chat_id, active, created_at, last_login_at, login, status").eq("kind", kind).eq(col, String(body.ref_id)).order("created_at");
    return { accounts: data || [], bot: await botUsername() };
}

async function adminInvite(me: Any, body: Any, ip: string) {
    const kind = body.kind === "carrier" ? "carrier" : "client";
    const ref = String(body.ref_id || "");
    if (!ref) fail(400, "Немає компанії.");
    const email = str(body.email, 120)?.toLowerCase() || null;
    if (email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) fail(400, "Перевірте e-mail.");
    let account: Any = null;
    if (body.account_id) {
        const { data } = await db.from("portal_accounts").select("*").eq("id", body.account_id).maybeSingle();
        account = data;
    } else {
        const { data, error } = await db
            .from("portal_accounts")
            .insert({
                kind,
                lead_id: kind === "client" ? ref : null,
                carrier_id: kind === "carrier" ? ref : null,
                name: str(body.name, 120),
                email,
                phone: str(body.phone, 40),
                created_by: me.id,
            })
            .select("*")
            .single();
        if (error) fail(500, "Не вдалося створити доступ: " + error.message);
        account = data;
    }
    if (!account) fail(404, "Доступ не знайдено.");
    const token = randomToken();
    await db.from("portal_tokens").delete().eq("account_id", account.id).eq("purpose", "invite");
    await db.from("portal_tokens").insert({ hash: await sha256(token), account_id: account.id, purpose: "invite", expires_at: inDays(INVITE_DAYS) });
    await db.from("portal_accounts").update({ active: true }).eq("id", account.id);
    await log(account.id, "invite", { by: me.id }, ip);
    return { link: `${APP_URL}/cabinet.html#invite=${token}`, days: INVITE_DAYS, account_id: account.id };
}

// Нові реєстрації: хто чекає підтвердження
async function adminPending(body: Any) {
    const kind = body.kind === "carrier" ? "carrier" : "client";
    const { data } = await db
        .from("portal_accounts")
        .select("id, kind, name, email, phone, login, reg, created_at")
        .eq("kind", kind)
        .eq("status", "pending")
        .order("created_at", { ascending: false })
        .limit(50);
    const list = [];
    for (const a of data || []) list.push({ ...a, match: await findCompany(kind, a.reg?.edrpou || "") });
    return { pending: list };
}

async function adminApprove(me: Any, body: Any, ip: string) {
    const { data: a } = await db.from("portal_accounts").select("*").eq("id", body.account_id).maybeSingle();
    if (!a || a.status !== "pending") fail(404, "Заявку не знайдено або її вже розглянули.");
    const r = a.reg || {};
    let ref = String(body.ref_id || "");
    if (!ref && body.create) {
        if (a.kind === "client") {
            const { data, error } = await db
                .from("leads")
                .insert({
                    name: r.company,
                    edrpou: r.edrpou,
                    contact_person: r.name,
                    phone: r.phone,
                    email: r.email,
                    city: r.city || null,
                    country: "УКРАЇНА",
                    status: "Новий",
                    source: "Кабінет (самореєстрація)",
                    notes: r.note || null,
                    created_by: me.full_name || null,
                    history: [{ at: nowIso(), author: me.full_name || "", text: "Зареєструвався сам у кабінеті клієнта", auto: true }],
                })
                .select("id")
                .single();
            if (error) fail(500, "Не вдалося створити клієнта: " + error.message);
            ref = String(data!.id);
        } else {
            const { data, error } = await db
                .from("carriers")
                .insert({ name: r.company, edrpou: r.edrpou, contact_person_1: r.name, phone_1: r.phone, city: r.city || null, notes: [r.email ? `e-mail: ${r.email}` : "", r.note || "", "Зареєструвався сам у кабінеті перевізника"].filter(Boolean).join("\n") })
                .select("id")
                .single();
            if (error) fail(500, "Не вдалося створити перевізника: " + error.message);
            ref = String(data!.id);
        }
    }
    if (!ref) fail(400, "Оберіть компанію або створіть нову.");
    const { data: c } = await db.from(a.kind === "client" ? "leads" : "carriers").select("id, name").eq("id", ref).maybeSingle();
    if (!c) fail(404, "Компанію не знайдено.");
    await db
        .from("portal_accounts")
        .update({
            status: "active",
            active: true,
            lead_id: a.kind === "client" ? ref : null,
            carrier_id: a.kind === "carrier" ? ref : null,
            approved_by: me.id,
            approved_at: nowIso(),
            created_by: a.created_by || me.id,
        })
        .eq("id", a.id);
    await log(a.id, "approve", { by: me.id, ref }, ip);
    return { ok: true, company: c!.name, ref_id: ref };
}

async function adminReject(me: Any, body: Any, ip: string) {
    const { data: a } = await db.from("portal_accounts").select("id, status").eq("id", body.account_id).maybeSingle();
    if (!a || a.status !== "pending") fail(404, "Заявку не знайдено або її вже розглянули.");
    await db.from("portal_accounts").update({ status: "rejected", approved_by: me.id, approved_at: nowIso() }).eq("id", a!.id);
    await db.from("portal_tokens").delete().eq("account_id", a!.id);
    await log(a!.id, "reject", { by: me.id, reason: str(body.reason, 300) }, ip);
    return { ok: true };
}

// Відповідь співробітника перевізнику — дублюємо в Telegram (якщо перевізник підключений до бота)
async function adminNotify(body: Any) {
    const { data: m } = await db.from("portal_messages").select("*").eq("id", body.message_id).maybeSingle();
    if (!m || m.direction !== "out" || m.party !== "carrier" || !m.carrier_id) return { sent: false };
    const { data: c } = await db.from("carriers").select("tg_chat_id").eq("id", m.carrier_id).maybeSingle();
    const { data: acc } = await db.from("portal_accounts").select("tg_chat_id").eq("carrier_id", m.carrier_id).eq("active", true).not("tg_chat_id", "is", null).limit(1);
    const chat = c?.tg_chat_id || acc?.[0]?.tg_chat_id;
    if (!chat || !BOT_TOKEN) return { sent: false };
    await fetch(`https://api.telegram.org/bot${BOT_TOKEN}/sendMessage`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
            chat_id: Number(chat),
            text: `💬 <b>${esc(m.author || COMPANY)}</b>\n\n${esc(String(m.text).slice(0, 3500))}`,
            parse_mode: "HTML",
            reply_markup: { inline_keyboard: [[{ text: "🌐 Відповісти в кабінеті", web_app: { url: `${APP_URL}/cabinet.html#/chat` } }]] },
        }),
    });
    return { sent: true };
}

async function adminToggle(me: Any, body: Any, ip: string) {
    const active = !!body.active;
    await db.from("portal_accounts").update({ active }).eq("id", body.account_id);
    if (!active) await db.from("portal_tokens").delete().eq("account_id", body.account_id);
    await log(String(body.account_id), active ? "enable" : "disable", { by: me.id }, ip);
    return { ok: true };
}

/* ------------------------------------------------------------------ */
/* Вхідна точка                                                        */
/* ------------------------------------------------------------------ */

function json(status: number, data: unknown) {
    return new Response(JSON.stringify(data), { status, headers: { ...CORS, "content-type": "application/json" } });
}

async function route(req: Request, body: Any) {
    const ip = ipOf(req);
    const action = String(body?.action || "");
    switch (action) {
        case "config":
            return { bot: await botUsername(), email_login: !!(RESEND_KEY && MAIL_FROM), company: COMPANY };
        case "login_tg":
            return loginTelegram(body, ip);
        case "login_invite":
            return loginInvite(body, ip);
        case "email_code":
            return emailCode(body, ip);
        case "email_verify":
            return emailVerify(body, ip);
        case "login_password":
            return loginPassword(body, ip);
        case "register":
            return register(body, ip);
    }
    if (action.startsWith("admin_")) {
        const me = await staffFrom(req);
        if (action === "admin_accounts") return adminAccounts(body);
        if (action === "admin_invite") return adminInvite(me, body, ip);
        if (action === "admin_toggle") return adminToggle(me, body, ip);
        if (action === "admin_notify") return adminNotify(body);
        if (action === "admin_pending") return adminPending(body);
        if (action === "admin_approve") return adminApprove(me, body, ip);
        if (action === "admin_reject") return adminReject(me, body, ip);
        fail(400, "Невідома дія.");
    }

    const a = await sessionAccount(req);
    if (action === "logout") {
        const token = req.headers.get("x-portal-token") || "";
        await db.from("portal_tokens").delete().eq("hash", await sha256(token));
        return { ok: true };
    }
    if (action === "set_password") return setPassword(a, { ...body, __token: req.headers.get("x-portal-token") || "" }, ip);
    if (action === "me") return { account: await publicAccount(a) };
    // Заявка ще на перевірці — жодних даних, лише статус
    if (a.status === "pending") {
        if (action === "home") return { account: await publicAccount(a), pending: true, reg: a.reg || {}, requests: [], deals: [], offers: [], trucks: [], unread: 0 };
        fail(403, "Заявка ще на перевірці. Щойно Грандар її підтвердить — відкриється весь кабінет.");
    }
    if (a.kind === "client") {
        if (action === "home") return clientHome(a);
        if (action === "deal") return clientDeal(a, body);
        if (action === "deal_full") return dealFull(a, body);
        if (action === "messages") return clientMessages(a, body);
        if (action === "message_send") return clientSend(a, body, ip);
        if (action === "request_new") return clientNewRequest(a, body, ip);
        if (action === "request_decide") return clientDecide(a, body, ip);
        if (action === "request_cancel") return clientCancel(a, body, ip);
        if (action === "price_hint") return priceHint(body);
    } else {
        if (action === "home") return carrierHome(a);
        if (action === "deal") return carrierDeal(a, body);
        if (action === "deal_full") return dealFull(a, body);
        if (action === "messages") return clientMessages(a, body);
        if (action === "message_send") return clientSend(a, body, ip);
        if (action === "bid") return carrierBid(a, body, ip);
        if (action === "free_save") return carrierFreeSave(a, body, ip);
        if (action === "details") return carrierDetails(a, body, ip);
        if (action === "free_remove") return carrierFreeRemove(a, body, ip);
    }
    fail(400, "Невідома дія.");
}

Deno.serve(async (req) => {
    if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
    if (req.method !== "POST") return json(405, { error: "POST only" });
    let body: Any;
    try {
        body = await req.json();
    } catch {
        return json(400, { error: "bad request" });
    }
    try {
        return json(200, await route(req, body));
    } catch (e) {
        if (e instanceof Fail) return json(e.status, { error: e.message });
        console.error(e);
        return json(500, { error: "Помилка сервера. Спробуйте ще раз." });
    }
});

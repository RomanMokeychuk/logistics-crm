// FURA ТЕСТ · Етап 8 · автоперевірка перед публікацією.
// Запуск: node test/_tools/check.mjs   (з кореня репозиторію). Код виходу 0 — усе гаразд.
// Нічого не змінює й не звертається до бази.
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const fails = [];
const ok = [];
const fail = (m) => fails.push(m);
const pass = (m) => ok.push(m);
const rd = (f) => fs.readFileSync(path.join(ROOT, f), "utf8");
const exists = (f) => fs.existsSync(path.join(ROOT, f));

/* 1. Синтаксис усіх скриптів (вихідні й зібрані m/) */
const jsFiles = [...fs.readdirSync(ROOT).filter((f) => f.endsWith(".js")), ...fs.readdirSync(path.join(ROOT, "m")).filter((f) => f.endsWith(".js")).map((f) => "m/" + f)];
let bad = 0;
for (const f of jsFiles) {
    try { new vm.Script(rd(f), { filename: f }); } catch (e) { bad++; fail(`Синтаксис: ${f}: ${e.message}`); }
}
if (!bad) pass(`Синтаксис: ${jsFiles.length} скриптів без помилок`);

/* 2. Усі файли, підключені в сторінках, існують; зібрані копії свіжі */
let refs = 0;
for (const h of fs.readdirSync(ROOT).filter((f) => f.endsWith(".html"))) {
    const s = rd(h);
    for (const m of s.matchAll(/(?:src|href)="([^"#:]+?\.(?:js|css))(?:\?[^"]*)?"/g)) {
        const f = m[1];
        refs++;
        if (!exists(f)) fail(`${h}: немає файлу ${f}`);
        if (f.startsWith("m/") && !f.startsWith("m/fura-core") && !exists(f.slice(2))) fail(`${h}: немає вихідного файлу для ${f}`);
    }
    if (/<link[^>]+href="(?!m\/|vendor\/|https?:|data:|#)[^"]+\.css/.test(s)) fail(`${h}: стилі підключені не з m/ (не запущено build-min.py?)`);
}
pass(`Підключення: ${refs} посилань у сторінках перевірено`);
// зібрані копії не старші за вихідні
let stale = 0;
for (const f of fs.readdirSync(ROOT).filter((f) => /\.(js|css)$/.test(f))) {
    const m = path.join(ROOT, "m", f);
    if (fs.existsSync(m) && fs.statSync(m).mtimeMs + 1000 < fs.statSync(path.join(ROOT, f)).mtimeMs) { stale++; fail(`Збірка застаріла: m/${f} (запустіть build-min.py)`); }
}
if (!stale) pass("Збірка m/ свіжа");

/* 3. Файли, які сторінки довантажують самі (shell.js, lazy.js тощо), існують */
let dyn = 0;
for (const f of jsFiles.filter((x) => !x.startsWith("m/"))) {
    for (const m of rd(f).matchAll(/["'`]((?:m\/)?[a-z0-9][a-z0-9-]*\.(?:js|css))(?:\?[^"'`]*)?["'`]/g)) {
        const name = m[1];
        if (/^(sw|config)\.js$/.test(name) && f === name) continue;
        if (name === "assistant.js") continue; // платний ШІ-помічник вимкнений (ASSISTANT_ENABLED = false), файлу навмисно немає
        if (!exists(name) && !exists("m/" + name.replace(/^m\//, "")) && !exists("vendor/" + name)) { fail(`${f}: посилається на ${name}, а файлу немає`); }
        dyn++;
    }
}
pass(`Довантаження: ${dyn} посилань у скриптах перевірено`);

/* 4. Секрети: у коді лише публічний ключ (роль anon) */
const jwtRe = /eyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/g;
let secrets = 0;
for (const f of fs.readdirSync(ROOT).filter((f) => /\.(js|html|css|json)$/.test(f))) {
    const s = rd(f);
    for (const m of s.matchAll(jwtRe)) {
        try {
            const p = JSON.parse(Buffer.from(m[0].split(".")[1], "base64url").toString());
            if (p.role !== "anon") { secrets++; fail(`Секрет: ${f} містить ключ з роллю «${p.role}»`); }
        } catch (e) { /* не JWT */ }
    }
    if (/service_role["']?\s*[:=]\s*["']ey|sk_live_|sk-ant-|re_[A-Za-z0-9]{20,}/.test(s)) { secrets++; fail(`Секрет: ${f} схожий на секретний ключ`); }
}
if (!secrets) pass("Секрети: у коді лише публічний ключ");

/* 5. ТЕСТ відокремлений від робочої CRM: свій вхід і свої налаштування */
const cfg = rd("config.js");
const auth = jsFiles.filter((f) => !f.startsWith("m/")).filter((f) => /storageKey:\s*"(?!fura-test-auth)/.test(rd(f)));
if (auth.length) fail(`Вхід: ${auth.join(", ")} використовують не «fura-test-auth» — сесія змішається з робочою CRM`);
else pass("Вхід: усі сторінки ТЕСТ мають окрему сесію (fura-test-auth)");
if (!/fura_test_/.test(cfg)) fail("config.js: налаштування не з префіксом fura_test_");

/* 6. Правила підрахунку (rules.js) — бізнес-логіка */
const win = { furaDept: (roles) => (roles.includes("cont") ? "cont" : "auto") };
const ctx = vm.createContext({ window: win, Date, Number, Math, Set, Array, String, Promise, JSON, console });
vm.runInContext(rd("rules.js"), ctx);
const R = win.FuraRules;
const H = 3600000, now = Date.parse("2026-12-22T12:00:00Z");
const at = (h) => new Date(now - h * H).toISOString();
const eq = (name, a, b) => (JSON.stringify(a) === JSON.stringify(b) ? pass(`Правила: ${name}`) : fail(`Правила: ${name}: очікувалось ${JSON.stringify(b)}, а є ${JSON.stringify(a)}`));
eq("новий запит (1 год) — «Новий»", R.requestState({ status: "Запит", created_at: at(1) }, now), "new");
eq("2 год без відповіді — «Затримка»", R.requestState({ status: "Запит", created_at: at(2) }, now), "late");
eq("5.9 год — ще «Затримка»", R.requestState({ status: "Запит", created_at: at(5.9) }, now), "late");
eq("6 год — «Прострочено»", R.requestState({ status: "Запит", created_at: at(6) }, now), "overdue");
eq("з відповіддю — не рахується простроченим", R.requestState({ status: "Відповідь", created_at: at(50) }, now), "answered");
eq("без дати — «Новий», без помилки", R.requestState({ status: "Запит" }, now), "new");
const list = [
    { status: "Запит", created_at: at(1), sales_id: 1 },
    { status: "Запит", created_at: at(3), logistician_ids: [1] },
    { status: "Запит", created_at: at(9), sales_ids: ["2"] },
    { status: "Відповідь", created_at: at(9), sales_id: 2 },
    { status: "В роботі", created_at: at(9), logistician_id: 1 },
    { status: "Виконано", created_at: at(9), sales_id: 3 },
];
eq("лічильники вкладок", R.counts(list, 1, now), { all: 6, mine: 3, waiting: 3, fresh: 1, late: 1, overdue: 1, quoted: 1, work: 1, done: 1 });
const staff = [{ id: 1, roles: ["sales"] }, { id: 2, roles: ["sales"] }, { id: 7, roles: ["cont"] }, { id: 8, roles: ["cont", "logist"] }];
const reqs = [{ id: "a", sales_id: 1 }, { id: "b", sales_id: 7 }, { id: "c", sales_id: 7, logistician_id: 1 }, { id: "d", sales_id: 2, logistician_ids: [8] }];
eq("авто-відділ не бачить чужих контейнерних", R.byDept(reqs, staff[0], staff).map((r) => r.id), ["a", "c", "d"]);
eq("контейнерний відділ бачить лише свої", R.byDept(reqs, staff[2], staff).map((r) => r.id), ["b", "c"]);
const n0 = { ...R.norms };
await R.loadNorms({ rpc: async () => ({ data: { logist_reply_hours: 4, warn_hours: 1 } }) });
eq("норми з бази застосовуються (4 год)", R.requestState({ status: "Запит", created_at: at(4) }, now), "overdue");
Object.assign(R.norms, n0);

/* 7. Захист від перезапису (guardEdit) */
const fakeDb = (upd) => ({ from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { updated_at: upd } }) }) }) }) });
let asked = 0;
ctx.confirm = () => { asked++; return false; };
const guard = async (loaded, upd) => { ctx.sbClient = fakeDb(upd); return vm.runInContext(`window.FuraRules.guardEdit("deals", 5, ${JSON.stringify(loaded)}, "угоду")`, ctx); };
vm.runInContext("var sbClient;", ctx);
eq("ніхто не змінював — зберігає без питань", [await guard("2026-12-22T10:00:00Z", "2026-12-22T10:00:00Z"), asked], [true, 0]);
eq("інший змінив пізніше — питає, «Скасувати» зупиняє", [await guard("2026-12-22T10:00:00Z", "2026-12-22T10:05:00Z"), asked], [false, 1]);

/* 8. Атомарне збереження (saveRow) і захист від подвійного натискання (busySubmit) */
{
    // фейкова база: рядок з updated_at; update з .eq("updated_at", x) змінює лише при збігу
    const mk = (row) => {
        const db = { row: { ...row }, writes: 0 };
        db.client = { from: () => {
            const st = { conds: {}, patch: null, sel: false };
            const api = {
                update(p) { st.patch = p; return api; },
                select() { st.sel = true; return api; },
                eq(k, v) { st.conds[k] = v; return api; },
                async maybeSingle() { return { data: db.row ? { id: db.row.id, updated_at: db.row.updated_at } : null }; },
                then(res, rej) {
                    const ok = db.row && Object.entries(st.conds).every(([k, v]) => String(db.row[k]) === String(v));
                    if (st.patch && ok) { Object.assign(db.row, st.patch, { updated_at: "T" + (++db.writes + 1) }); return Promise.resolve({ data: [db.row], error: null }).then(res, rej); }
                    return Promise.resolve({ data: [], error: null }).then(res, rej);
                },
            };
            return api;
        } };
        return db;
    };
    const run = async (db, loaded, answer) => { ctx.sbClient = db.client; ctx.confirm = () => answer; return vm.runInContext(`window.FuraRules.saveRow("deals", 5, {notes:"моє"}, ${JSON.stringify(loaded)}, "угоду")`, ctx); };
    let db = mk({ id: 5, updated_at: "T1", notes: "" });
    let r = await run(db, "T1", true);
    eq("збереження: ніхто не змінював — зберігає, база підтвердила", [!!r.data, db.row.notes], [true, "моє"]);
    db = mk({ id: 5, updated_at: "T9", notes: "чуже" });
    r = await run(db, "T1", false);
    eq("збереження: конфлікт + «Скасувати» — нічого не записано, форма лишається", [!!r.conflict, db.row.notes], [true, "чуже"]);
    db = mk({ id: 5, updated_at: "T9", notes: "чуже" });
    r = await run(db, "T1", true);
    eq("збереження: конфлікт + «ОК» — записано поверх свіжої версії", [!!r.data, db.row.notes], [true, "моє"]);
    db = mk(null); db.row = null;
    r = await run(db, "T1", true);
    eq("збереження: запис недоступний — помилка, а не «збережено»", [!!r.data, !!r.error], [false, true]);
    // подвійне натискання
    let calls = 0, release;
    const btn = { disabled: false, setAttribute() {}, removeAttribute() {} };
    const form = { dataset: {}, querySelectorAll: () => [btn] };
    const ev = { currentTarget: form, preventDefault() {} };
    const fn = () => { calls++; return new Promise((ok) => { release = ok; }); };
    const p1 = win.FuraRules.busySubmit(ev, fn);
    const p2 = win.FuraRules.busySubmit(ev, fn);
    const midDisabled = btn.disabled;
    release(); await p1; await p2;
    eq("подвійне натискання «Зберегти» — збереження одне, кнопка неактивна під час нього", [calls, midDisabled, btn.disabled], [1, true, false]);
}
// Запити: «змін немає» не запускає повне перезавантаження
{
    const src = rd("requests.js");
    const okDelta = /return changed \? "changed" : "same"/.test(src) && /if \(st !== "fail"\)/.test(src);
    okDelta ? pass("Запити: «змін немає» не перезавантажує весь список") : fail("Запити: дозавантаження не розрізняє «змін немає» і «помилка»");
    /if \(!ok\) \{/.test(src) ? pass("Запити: відповідь логіста не закривається як «збережено» без підтвердження бази") : fail("Запити: можливе хибне «збережено»");
}

/* Підсумок */
console.log(ok.map((m) => "✓ " + m).join("\n"));
if (fails.length) { console.log("\n" + fails.map((m) => "✗ " + m).join("\n")); console.log(`\nПОМИЛОК: ${fails.length}`); process.exit(1); }
console.log(`\nУСЕ ГАРАЗД: ${ok.length} перевірок`);

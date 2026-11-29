const SUPABASE_URL = "https://prbfscwmemshwigiftha.supabase.co";
const SUPABASE_KEY =
    "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InByYmZzY3dtZW1zaHdpZ2lmdGhhIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTA0MjA4MzEsImV4cCI6MjEwNTk5NjgzMX0.3o4STZHL9hpamTCNofPemPTDWyWfR3xOK6TZnUXlWyE";

const sbClient = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY);


/* ================================================================= *
 * FURA — сторінка «Автопідбір»: активні запити, результати,          *
 * налаштування (керівник), пул перевізників (Довірений / Не писати). *
 * Змінює дані лише функція fura-dispatch.                            *
 * ================================================================= */

const FIELDS = [
    ["enabled", "Автопідбір увімкнено (головний вимикач)", "bool"],
    ["auto_start", "Запускати для нових запитів самому", "bool"],
    ["start_delay_min", "Через скільки хвилин після створення запиту", "хв"],
    ["wave_sizes", "Перевізників у хвилях (через кому)", "list"],
    ["wave_wait_min", "Чекати після кожної хвилі, хв (через кому)", "list"],
    ["auto_confirm", "Підтверджувати ставку ≤ цільової самому", "bool"],
    ["max_auto_amount", "Ліміт автопідтвердження (більше — логіст)", "сума"],
    ["min_margin", "Мінімальна маржа до ціни клієнта", "сума"],
    ["bid_valid_hours", "Ставка дійсна для автопідтвердження", "год"],
    ["confirm_text_bids", "Підтверджувати й ставки з тексту Telegram", "bool"],
    ["create_deal", "Після підтвердження створювати угоду-чернетку", "bool"],
    ["quote_min_bids", "«Прорахунок»: зупинитися після N ставок", "шт"],
    ["min_deals", "Перевірений = угод з нами за рік не менше", "шт"],
    ["max_neg_feedback", "Допустимо негативних відгуків за 60 днів", "шт"],
    ["max_asks_per_day", "Автозапитів одному перевізнику на день", "шт"],
    ["work_from", "Надсилати перевізникам з (Київ)", "год"],
    ["work_to", "… до", "год"],
    ["work_sunday", "Надсилати й у неділю", "bool"],
];
const STATUS = { scheduled: "⏳ заплановано", running: "⚡ розсилає", waiting: "🕓 чекає рішення", booked: "✅ підтверджено", done: "✔️ завершено", stopped: "⏹ зупинено", failed: "⚠️ помилка" };

let me = null;
let boss = false;
let carriers = [];
let settings = {};

async function logout() {
    await sbClient.auth.signOut();
    window.location.href = "login.html";
}
function toggleSidebar() {
    document.body.classList.toggle("sidebar-collapsed");
}
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#039;" })[c]);
const rolesOf = (s) => (Array.isArray(s?.roles) && s.roles.length ? s.roles : s?.role ? [s.role] : []);
const time = (iso) => (iso ? new Date(iso).toLocaleString("uk-UA", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }) : "");
let toastT = null;
function toast(text, bad = false) {
    const el = $("agToast");
    el.textContent = text;
    el.classList.toggle("error", bad);
    el.classList.add("show");
    clearTimeout(toastT);
    toastT = setTimeout(() => el.classList.remove("show"), bad ? 7000 : 3000);
}
async function api(body) {
    const { data, error } = await sbClient.functions.invoke("fura-dispatch", { body });
    if (error) {
        let m = "Сервер не відповів. Перевірте, чи розгорнута функція fura-dispatch.";
        try {
            const j = await error.context?.json();
            if (j?.error) m = j.error;
        } catch (_) {}
        throw new Error(m);
    }
    return data;
}

/* ---------------- Запити й підсумки ---------------- */

async function loadRuns() {
    const since = new Date(Date.now() - 30 * 864e5).toISOString();
    const { data: runs, error } = await sbClient.from("dispatch_runs").select("*").gte("created_at", since).order("updated_at", { ascending: false }).limit(500);
    if (error) {
        $("dspRuns").innerHTML = `<p class="ag-empty">Не вдалося прочитати: ${esc(error.message)}. Чи виконано dispatch.sql?</p>`;
        return;
    }
    const list = runs || [];
    const ids = list.map((r) => r.request_id);
    const [{ data: reqs }, { data: won }] = await Promise.all([
        ids.length ? sbClient.from("requests").select("id, client, load_country, unload_country, request_type, desired_date").in("id", ids) : { data: [] },
        ids.length ? sbClient.from("carrier_bids").select("request_id, carrier_name, price, currency, won_at, won_by, created_at").in("request_id", ids).not("won_at", "is", null) : { data: [] },
    ]);
    const reqBy = new Map((reqs || []).map((r) => [r.id, r]));
    const wonBy = new Map((won || []).map((b) => [b.request_id, b]));

    // Підсумки за 30 днів
    const booked = list.filter((r) => r.status === "booked");
    const auto = booked.filter((r) => wonBy.get(r.request_id)?.won_by === "автопідбір");
    const mins = booked.map((r) => {
        const w = wonBy.get(r.request_id);
        return w ? (new Date(w.won_at) - new Date(r.created_at)) / 60000 : null;
    }).filter((x) => x !== null);
    const med = mins.length ? [...mins].sort((a, b) => a - b)[Math.floor(mins.length / 2)] : null;
    const save = booked.map((r) => {
        const w = wonBy.get(r.request_id);
        return w && r.target_price && w.currency === r.target_currency ? Number(r.target_price) - Number(w.price) : null;
    }).filter((x) => x !== null);
    const kpi = (l, v, x = "") => `<div class="rop-kpi"><div class="rop-kpi-l">${l}</div><div class="rop-kpi-v">${v}</div><div class="rop-kpi-x">${x}</div></div>`;
    $("dspKpis").innerHTML = [
        kpi("Запусків за 30 днів", list.length, `активних зараз: ${list.filter((r) => ["scheduled", "running", "waiting"].includes(r.status)).length}`),
        kpi("Перевізника підтверджено", booked.length, `з них автоматично: ${auto.length}`),
        kpi("Від запиту до машини", med === null ? "—" : med < 120 ? `${Math.round(med)} хв` : `${(med / 60).toFixed(1)} год`, "медіана"),
        kpi("Нижче цільової", save.length ? `${Math.round(save.reduce((a, b) => a + b, 0))}` : "—", "сума економії проти цільової"),
        kpi("Без машини після хвиль", list.filter((r) => r.status === "waiting").length, "потрібна рука логіста", list.some((r) => r.status === "waiting") ? "bad" : ""),
    ].join("");

    const f = $("dspFilter").value;
    const shown = list.filter((r) => (f === "active" ? ["scheduled", "running", "waiting"].includes(r.status) : f === "booked" ? r.status === "booked" : true));
    $("dspRuns").innerHTML = shown.length
        ? `<table class="dsp-table"><thead><tr><th>Запит</th><th>Режим</th><th>Стан</th><th>Цільова</th><th>Хвиля / запитано</th><th>Результат</th></tr></thead><tbody>${shown
              .map((r) => {
                  const q = reqBy.get(r.request_id) || {};
                  const w = wonBy.get(r.request_id);
                  return `<tr>
                    <td><a href="requests.html?open=${encodeURIComponent(r.request_id)}"><b>${esc(q.load_country || "?")} → ${esc(q.unload_country || "?")}</b></a><div class="ag-hint">${esc(q.client || "")} · ${esc(q.request_type || "")}</div></td>
                    <td>${r.mode === "book" ? "бронювання" : "ціна"}</td>
                    <td>${STATUS[r.status] || esc(r.status)}<div class="ag-hint">${time(r.updated_at)}</div></td>
                    <td>${r.target_price ? `${esc(r.target_price)} ${esc(r.target_currency)}` : "—"}</td>
                    <td>${r.wave} / ${r.asked_count}</td>
                    <td>${w ? `<b>${esc(w.carrier_name)}</b> — ${esc(w.price)} ${esc(w.currency)}<div class="ag-hint">${esc(w.won_by)}</div>` : `<span class="ag-hint">${esc(r.reason || "")}</span>`}</td>
                </tr>`;
              })
              .join("")}</tbody></table>`
        : `<p class="ag-empty">Порожньо.</p>`;
}
$("dspFilter").addEventListener("change", loadRuns);

/* ---------------- Налаштування ---------------- */

async function loadSettings() {
    const { data } = await sbClient.from("dispatch_settings").select("*").eq("id", 1).maybeSingle();
    settings = data?.settings || {};
    $("dspSetHint").textContent = data?.updated_by ? `змінив ${data.updated_by}, ${time(data.updated_at)}` : "";
    $("dspSettings").innerHTML = FIELDS.map(([k, label, unit]) => {
        const v = settings[k];
        if (unit === "bool") return `<label><span>${label}</span><input type="checkbox" name="${k}" ${v ? "checked" : ""} ${boss ? "" : "disabled"} /></label>`;
        const val = Array.isArray(v) ? v.join(", ") : v ?? "";
        return `<label><span>${label}</span><span class="rop-input"><input type="text" name="${k}" value="${esc(val)}" ${boss ? "" : "disabled"} /><em>${unit === "list" ? "" : unit}</em></span></label>`;
    }).join("");
    $("dspSave").hidden = !boss;
    $("dspSwitch").innerHTML = settings.enabled === false
        ? `<span class="dsp-off">⏸ Автопідбір вимкнено</span>`
        : `<span class="dsp-on">⚡ Автопідбір працює${settings.auto_confirm === false ? " (без автопідтвердження)" : ""}</span>`;
}
$("dspSave").addEventListener("click", async (e) => {
    const out = {};
    for (const [k, , unit] of FIELDS) {
        const el = $("dspSettings").querySelector(`[name="${k}"]`);
        if (!el) continue;
        if (unit === "bool") out[k] = el.checked;
        else if (unit === "list") out[k] = el.value.split(/[,;\s]+/).map(Number).filter((x) => x > 0);
        else if (el.value.trim() !== "") out[k] = Number(el.value);
    }
    e.currentTarget.disabled = true;
    try {
        await api({ action: "settings", settings: out });
        toast("Налаштування збережено");
        loadSettings();
    } catch (err) {
        toast(err.message, true);
    } finally {
        e.currentTarget.disabled = false;
    }
});

/* ---------------- Пул перевізників ---------------- */

// Показуємо перевізників з Telegram і позначених; пошук — по всій базі (назва / ЄДРПОУ)
const CCOLS = "id, name, edrpou, tg_chat_id, trailer_type, dispatch_trusted, dispatch_blocked";
async function withDeals(cs) {
    const since = new Date(Date.now() - 365 * 864e5).toISOString();
    const ids = cs.map((c) => String(c.id)).slice(0, 900);
    const { data: deals } = ids.length ? await sbClient.from("deals").select("carrier_id").in("carrier_id", ids).gte("created_at", since).limit(5000) : { data: [] };
    const cnt = {};
    for (const d of deals || []) if (d.carrier_id) cnt[d.carrier_id] = (cnt[d.carrier_id] || 0) + 1;
    return cs.map((c) => ({ ...c, deals: cnt[c.id] || 0 }));
}
async function loadCarriers() {
    const [{ data: tg }, { data: fl }] = await Promise.all([
        sbClient.from("carriers").select(CCOLS).not("tg_chat_id", "is", null).limit(1000),
        sbClient.from("carriers").select(CCOLS).or("dispatch_trusted.eq.true,dispatch_blocked.eq.true").limit(1000),
    ]);
    const m = new Map();
    for (const c of [...(tg || []), ...(fl || [])]) m.set(String(c.id), c);
    carriers = await withDeals([...m.values()]);
    $("dspTg").textContent = `Підключено до Telegram: ${(tg || []).length} перевізників`;
    $("dspTg").className = `dsp-tg ${(tg || []).length ? "ok" : "bad"}`;
    renderCarriers();
}
async function searchCarriers(q) {
    const safe = q.replace(/[%,()]/g, " ").trim();
    if (safe.length < 2) return renderCarriers();
    const { data } = await sbClient.from("carriers").select(CCOLS).or(`name.ilike.%${safe}%,edrpou.ilike.%${safe}%`).limit(60);
    const found = await withDeals(data || []);
    for (const c of found) if (!carriers.some((x) => String(x.id) === String(c.id))) carriers.push(c);
    renderCarriers();
}
function renderCarriers() {
    const q = $("dspSearch").value.trim().toLowerCase();
    const min = Number(settings.min_deals ?? 1);
    const list = carriers
        .filter((c) => (q ? `${c.name} ${c.edrpou || ""}`.toLowerCase().includes(q) : c.tg_chat_id || c.dispatch_trusted || c.dispatch_blocked))
        .sort((a, b) => b.deals - a.deals)
        .slice(0, 150);
    $("dspCarriers").innerHTML = list.length
        ? list
              .map((c) => {
                  const inPool = !c.dispatch_blocked && c.tg_chat_id && (c.dispatch_trusted || c.deals >= min);
                  return `<div class="dsp-c ${inPool ? "in" : ""}">
                    <div><b>${esc(c.name)}</b> <span class="ag-hint">${esc(c.edrpou || "")} · угод за рік: ${c.deals}${c.trailer_type ? " · " + esc(c.trailer_type) : ""}${c.tg_chat_id ? "" : " · ❗ немає Telegram"}</span></div>
                    <div class="dsp-c-act">
                        <label><input type="checkbox" data-flag="trusted" data-id="${esc(c.id)}" ${c.dispatch_trusted ? "checked" : ""} /> Довірений</label>
                        <label><input type="checkbox" data-flag="blocked" data-id="${esc(c.id)}" ${c.dispatch_blocked ? "checked" : ""} /> Не писати автоматично</label>
                    </div>
                </div>`;
              })
              .join("")
        : `<p class="ag-empty">${q ? "Нічого не знайдено." : "Поки жоден перевізник не підключився до Telegram-бота FURA. Знайдіть перевізника пошуком, щоб позначити «Довірений» або «Не писати автоматично»."}</p>`;
}
$("dspSearch").addEventListener("input", () => {
    clearTimeout(renderCarriers.t);
    renderCarriers.t = setTimeout(() => searchCarriers($("dspSearch").value.trim()), 350);
});
$("dspCarriers").addEventListener("change", async (e) => {
    const el = e.target.closest("[data-flag]");
    if (!el) return;
    el.disabled = true;
    try {
        await api({ action: "carrier_flag", carrier_id: el.dataset.id, [el.dataset.flag]: el.checked });
        const c = carriers.find((x) => String(x.id) === el.dataset.id);
        if (c) c[`dispatch_${el.dataset.flag}`] = el.checked;
        toast("Збережено");
        renderCarriers();
    } catch (err) {
        el.checked = !el.checked;
        toast(err.message, true);
    } finally {
        el.disabled = false;
    }
});

/* ---------------- Старт ---------------- */

document.addEventListener("DOMContentLoaded", async () => {
    const {
        data: { session },
    } = await sbClient.auth.getSession();
    if (!session) return (window.location.href = "login.html");
    const email = (session.user?.email || "").toLowerCase();
    const { data: staff } = await sbClient.from("staff").select("id, full_name, email, role, roles");
    me = (staff || []).find((s) => (s.email || "").toLowerCase() === email) || null;
    boss = rolesOf(me).some((r) => r === "head" || r === "admin");
    document.body.style.visibility = "visible";
    await loadSettings();
    await Promise.all([loadRuns(), loadCarriers()]);
    let t = null;
    sbClient
        .channel("dispatch-page")
        .on("postgres_changes", { event: "*", schema: "public", table: "dispatch_runs" }, () => {
            clearTimeout(t);
            t = setTimeout(loadRuns, 800);
        })
        .subscribe();
});

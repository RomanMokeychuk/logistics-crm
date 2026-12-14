/* ================================================================= *
 * FURA — ГОЛОВНА СТОРІНКА (швидкі команди)                           *
 * ================================================================= */

const SUPABASE_URL = window.FURA_CFG.url;
const SUPABASE_KEY = window.FURA_CFG.key;

const sbClient = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY);

async function logout() {
    await sbClient.auth.signOut();
    window.location.href = "login.html";
}

function escapeHtml(str) {
    if (str === null || str === undefined) return "";
    return String(str)
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#039;");
}

const todayIso = () => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

function rolesOf(s) {
    return Array.isArray(s?.roles) && s.roles.length ? s.roles : s?.role ? [s.role] : [];
}

/* ---------------- Швидкі команди ---------------- */

function quickCard({ href, onclick, icon, color, title, sub, count, countTone }) {
    const attrs = href ? `href="${href}"` : `href="#" data-action="${onclick}"`;
    return `
        <a class="quick-card" ${attrs} style="--qc:${color}">
            <span class="quick-icon"><i class='bx ${icon}'></i></span>
            <span class="quick-text">
                <span class="quick-title">${escapeHtml(title)}</span>
                <span class="quick-sub">${escapeHtml(sub || "")}</span>
            </span>
            ${count ? `<span class="quick-count ${countTone || ""}">${count}</span>` : ""}
        </a>`;
}

async function renderHome(session) {
    const email = (session.user?.email || "").toLowerCase();
    const { data: staff } = await sbClient.from("staff").select("*");
    const me = (staff || []).find((s) => (s.email || "").toLowerCase() === email) || null;
    const roles = rolesOf(me);
    const isBoss = roles.includes("admin") || roles.includes("head");

    // Привітання
    const h = new Date().getHours();
    const hello = h < 12 ? "Доброго ранку" : h < 18 ? "Добрий день" : "Добрий вечір";
    const firstName = (me?.full_name || "").split(" ").slice(-1)[0];
    document.getElementById("homeGreeting").textContent = `${hello}${firstName ? ", " + firstName : ""}!`;
    const dateText = new Date().toLocaleDateString("uk-UA", {
        weekday: "long",
        day: "numeric",
        month: "long",
        year: "numeric",
    });
    document.getElementById("homeDate").textContent = dateText.charAt(0).toUpperCase() + dateText.slice(1);

    // Лічильники (кожен бачить тільки те, що йому доступно)
    const [{ data: reqs }, { data: leads }] = await Promise.all([
        window.furaAll(() => sbClient.from("requests").select("id, req_no, client, load_country, unload_country, desired_date, status, created_at, sales_id, logistician_ids, logistician_id, answers, chosen_offer").order("id")),
        window.furaAll(() => sbClient.from("leads").select("id, name, status, sales_id, next_contact").order("id")),
    ]);
    const myId = String(me?.id || "");
    // Контейнерний відділ: лічильники лише по людях свого відділу
    const cont = window.furaDept?.(roles) === "cont";
    const team = new Set((staff || []).filter((s) => rolesOf(s).includes("cont")).map((s) => String(s.id)));
    const ofTeam = (id) => team.has(String(id ?? ""));
    const allReqs = cont
        ? (reqs || []).filter((r) => ofTeam(r.sales_id) || ofTeam(r.logistician_id) || (r.logistician_ids || []).some(ofTeam))
        : reqs || [];
    const allLeads = cont ? (leads || []).filter((l) => ofTeam(l.sales_id)) : leads || [];
    const newReqs = allReqs.filter((r) => r.status === "Запит");
    const overdue = newReqs.filter((r) => Date.now() - new Date(r.created_at).getTime() > 2 * 3600000);
    const forMe = newReqs.filter((r) => {
        const ids = (r.logistician_ids || []).map(String);
        const answered = (r.answers || []).some((a) => String(a.logist_id) === myId);
        return (ids.includes(myId) || String(r.logistician_id) === myId) && !answered;
    });
    const inWork = allReqs.filter((r) => r.status === "В роботі");
    const toCall = allLeads.filter(
        (l) =>
            (isBoss || String(l.sales_id) === myId) &&
            l.next_contact &&
            String(l.next_contact).slice(0, 10) <= todayIso() &&
            !["Працюємо", "Відмова"].includes(l.status),
    );

    const cards = [
        quickCard({ href: "requests.html?new=1", icon: "bx-plus-circle", color: "#2a78d6", title: "Новий запит", sub: "Створити запит для логіста" }),
        quickCard({ href: "leads.html?new=1", icon: "bx-user-plus", color: "#1baf7a", title: "Новий лід", sub: "Додати клієнта" }),
        ...(cont
            ? [quickCard({ href: "containers.html", icon: "bx-cube", color: "#0d9488", title: "Контейнери", sub: "Коносаменти і трекінг" })]
            : [
                  quickCard({ href: "deals.html?new=1", icon: "bx-file", color: "#0d9488", title: "Нова угода", sub: "Перевізник, авто, водій, дати" }),
                  quickCard({ href: "carriers.html?new=1", icon: "bx-car", color: "#6250d6", title: "Додати перевізника", sub: "У реєстр перевізників" }),
              ]),
        quickCard({
            href: "requests.html",
            icon: "bx-time-five",
            color: "#eda100",
            title: "Запити без відповіді",
            sub: overdue.length ? `з них понад 2 год: ${overdue.length}` : "нові запити",
            count: newReqs.length || "",
            countTone: overdue.length ? "tone-red" : "tone-amber",
        }),
    ];
    if (forMe.length) {
        cards.push(
            quickCard({ href: "requests.html", icon: "bx-bell", color: "#e34948", title: "Чекають моєї відповіді", sub: "запити, надіслані вам", count: forMe.length, countTone: "tone-red" }),
        );
    }
    cards.push(
        quickCard({
            href: "leads.html?today=1",
            icon: "bx-phone-call",
            color: "#e87ba4",
            title: "Кому подзвонити сьогодні",
            sub: isBoss ? (cont ? "контейнерний відділ" : "усі Sales") : "ваші клієнти",
            count: toCall.length || "",
            countTone: "tone-amber",
        }),
        quickCard({ href: "requests.html", icon: "bx-briefcase", color: "#008300", title: "В роботі", sub: "запити, де обрано логіста", count: inWork.length || "" }),
        quickCard({ href: "reports.html", icon: "bx-bar-chart-alt-2", color: "#2a78d6", title: "Підсумки місяця", sub: cont ? "контейнерний відділ" : "графіки і хто як працює" }),
    );

    document.getElementById("quickGrid").innerHTML = cards.join("");
    renderMyTasks({ me, roles, isBoss, myId, reqs: allReqs, leads: allLeads, toCall }).catch((e) => console.warn("Мої справи:", e));
}

/* ---------------- Мої справи (загальний план, 14.12) ----------------
 * Список наступних кроків — у кожного одна кнопка. Кожен бачить своє:
 *  Sales — «логіст відповів → Обрати», «обрано, угоди немає → Створити угоду», «пора подзвонити»;
 *  логіст — «запит чекає вашої відповіді → Відповісти», «перевізник дав ставку → Відкрити»;
 *  обидва — «завантаження сьогодні / прострочене → Угода». Керівник бачить усе по відділу. */
async function renderMyTasks({ me, roles, isBoss, myId, reqs, leads, toCall }) {
    const box = document.getElementById("myTasks");
    if (!box || !me) return;
    const isSales = isBoss || roles.includes("sales");
    const isLogist = isBoss || roles.includes("logist");
    const today = todayIso();
    const route = (r) => [r.load_country, r.unload_country].filter(Boolean).join(" → ");
    const no = (r) => (r.req_no ? `№ ${r.req_no}` : "запит");
    const mineSales = (r) => isBoss || String(r.sales_id) === myId;
    const mineLogist = (r) => isBoss || (r.logistician_ids || []).map(String).includes(myId) || String(r.logistician_id) === myId;
    const ago = (iso) => { const h = Math.floor((Date.now() - new Date(iso).getTime()) / 3600000); return h < 1 ? "щойно" : h < 24 ? `${h} год` : `${Math.floor(h / 24)} дн.`; };
    const T = []; // { tone, title, sub, href, btn, primary, sort }

    if (isLogist) {
        for (const r of reqs.filter((r) => r.status === "Запит" && mineLogist(r) && !(r.answers || []).some((a) => String(a.logist_id) === myId))) {
            const late = Date.now() - new Date(r.created_at).getTime() > 2 * 3600000;
            T.push({ tone: late ? "red" : "amber", sort: late ? 0 : 2, title: `${no(r)} чекає вашої відповіді — ${route(r) || r.client || ""}`,
                sub: [r.client, `надійшов ${ago(r.created_at)} тому`].filter(Boolean).join(" · "), href: `requests.html?open=${encodeURIComponent(r.id)}&answer=1`, btn: "Відповісти", primary: true });
        }
    }
    if (isSales) {
        for (const r of reqs.filter((r) => r.status === "Відповідь" && mineSales(r) && (r.answers || []).length)) {
            const offers = (r.answers || []).flatMap((a) => a.offers || []).filter((o) => !o.rejected && o.price);
            const best = offers.map((o) => Number(String(o.price).replace(/\s/g, "").replace(",", "."))).filter((n) => n > 0).sort((a, b) => a - b)[0];
            T.push({ tone: "green", sort: 1, title: `Логіст відповів по ${no(r)} — ${route(r) || ""}`,
                sub: [r.client, offers.length ? `варіантів: ${offers.length}${best ? `, найкращий ${best.toLocaleString("uk-UA")} ${offers[0]?.currency || ""}` : ""}` : ""].filter(Boolean).join(" · "),
                href: `requests.html?open=${encodeURIComponent(r.id)}`, btn: "Обрати", primary: true });
        }
        const chosen = reqs.filter((r) => r.status === "В роботі" && mineSales(r));
        if (chosen.length) {
            const ids = chosen.map((r) => r.id);
            const withDeal = new Set();
            for (let i = 0; i < ids.length; i += 200) {
                const { data } = await sbClient.from("deals").select("request_id").in("request_id", ids.slice(i, i + 200));
                (data || []).forEach((d) => withDeal.add(String(d.request_id)));
            }
            for (const r of chosen.filter((r) => !withDeal.has(String(r.id)))) {
                const o = r.chosen_offer || {};
                T.push({ tone: "gold", sort: 1, title: `Обрано варіант по ${no(r)} — угоди ще немає`,
                    sub: [route(r), o.price ? `${o.price} ${o.currency || ""}` : "", o.carrier ? `перевізник ${o.carrier}` : ""].filter(Boolean).join(" · "),
                    href: `deals.html?new=1&request=${encodeURIComponent(r.id)}`, btn: "Створити угоду", primary: true });
            }
        }
        for (const l of (toCall || []).slice(0, 10)) {
            const over = String(l.next_contact).slice(0, 10) < today;
            T.push({ tone: "blue", sort: 3, title: `${l.name || "Лід"} — пора подзвонити`, sub: over ? `домовлялись на ${String(l.next_contact).slice(0, 10).split("-").reverse().join(".")}` : "сьогодні",
                href: `leads.html?open=${encodeURIComponent(l.id)}`, btn: "Подзвонити" });
        }
    }
    if (isLogist) {
        const mine = reqs.filter((r) => ["Запит", "Відповідь"].includes(r.status) && mineLogist(r)).map((r) => r.id);
        if (mine.length) {
            const since = new Date(Date.now() - 24 * 3600000).toISOString();
            const { data: bids } = await sbClient.from("carrier_bids").select("request_id, carrier_name, price, currency, updated_at").eq("status", "bid").gte("updated_at", since).in("request_id", mine.slice(0, 200));
            const byReq = new Map();
            (bids || []).forEach((b) => byReq.set(b.request_id, [...(byReq.get(b.request_id) || []), b]));
            for (const [rid, list] of byReq) {
                const r = reqs.find((x) => String(x.id) === String(rid));
                const top = list.sort((a, b) => a.price - b.price)[0];
                T.push({ tone: "green", sort: 2, title: `Нові ставки по ${no(r || {})} — ${list.length}`, sub: [route(r || {}), top ? `найкраща ${top.price} ${top.currency} · ${top.carrier_name}` : ""].filter(Boolean).join(" · "),
                    href: `requests.html?open=${encodeURIComponent(rid)}`, btn: "Відкрити" });
            }
        }
    }
    // Завантаження сьогодні або прострочене (план є, факту немає)
    {
        let q = sbClient.from("deals").select("id, number, client, load_country, unload_country, load_date_plan, sales_id, logist_id").lte("load_date_plan", today).is("load_date", null).order("load_date_plan", { ascending: false }).limit(30);
        if (!isBoss) q = q.or(`sales_id.eq.${myId},logist_id.eq.${myId}`);
        const { data: deals } = await q;
        for (const d of (deals || []).filter((d) => String(d.load_date_plan).slice(0, 10) >= new Date(Date.now() - 14 * 86400000).toISOString().slice(0, 10))) {
            const isToday = String(d.load_date_plan).slice(0, 10) === today;
            T.push({ tone: isToday ? "orange" : "red", sort: isToday ? 1 : 0, title: `${isToday ? "Завантаження сьогодні" : "Завантаження прострочене"} — угода № ${d.number}`,
                sub: [d.client, [d.load_country, d.unload_country].filter(Boolean).join(" → "), isToday ? "" : `план ${String(d.load_date_plan).slice(0, 10).split("-").reverse().join(".")}, факту ще немає`].filter(Boolean).join(" · "),
                href: `deals.html?open=${encodeURIComponent(d.id)}`, btn: "Угода" });
        }
    }

    T.sort((a, b) => a.sort - b.sort);
    const MAX = 12;
    document.getElementById("myTasksCount").textContent = T.length ? String(T.length) : "";
    box.innerHTML = T.length
        ? T.slice(0, MAX).map((t) => `<a class="mt-row" href="${t.href}">
                <span class="mt-dot mt-${t.tone}"></span>
                <span class="mt-text"><span class="mt-title">${escapeHtml(t.title)}</span><span class="mt-sub">${escapeHtml(t.sub || "")}</span></span>
                <span class="mt-btn${t.primary ? " mt-primary" : ""}">${escapeHtml(t.btn)}</span></a>`).join("") +
          (T.length > MAX ? `<div class="mt-more">Ще ${T.length - MAX} — у «Запитах», «Угодах» і «Лідах».</div>` : "")
        : `<div class="mt-empty"><i class="bx bx-check-circle"></i> Усе зроблено — нових справ немає.</div>`;
}

// Клік по плитці "Шлях" (вішаємо один раз — плитки перемальовуються)
document.getElementById("quickGrid").addEventListener("click", (e) => {
    const a = e.target.closest("[data-action]");
    if (!a) return;
    e.preventDefault();
    if (a.dataset.action === "shlyah") openShlyahModal();
});

/* ---------------- Бічна панель і "Шлях" ---------------- */

function toggleSidebar() {
    document.body.classList.toggle("sidebar-collapsed");
    const icon = document.querySelector("#sidebarToggleBtn i");
    if (icon) {
        icon.classList.toggle("bx-chevron-left");
        icon.classList.toggle("bx-chevron-right");
    }
}

const SHLYAH_URL = "https://shlyah.dsbt.gov.ua/lc.html";
const shlyahModalOverlay = document.getElementById("shlyahModalOverlay");
const shlyahIframe = document.getElementById("shlyahIframe");
function openShlyahModal() {
    shlyahModalOverlay.classList.add("active");
    shlyahIframe.src = SHLYAH_URL;
}
function closeShlyahModal() {
    shlyahModalOverlay.classList.remove("active");
}
document.getElementById("shlyahBackBtn").addEventListener("click", () => (shlyahIframe.src = SHLYAH_URL));
document.getElementById("closeShlyahModalBtn").addEventListener("click", closeShlyahModal);
shlyahModalOverlay.addEventListener("click", (e) => {
    if (e.target === shlyahModalOverlay) closeShlyahModal();
});
document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") closeShlyahModal();
});

/* ---------------- Старт ---------------- */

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
    renderHome(session);
    // Новий запит / відповідь логіста — лічильники оновлюються самі (notify.js)
    window.furaOnRequestsChanged = () => renderHome(session);
});

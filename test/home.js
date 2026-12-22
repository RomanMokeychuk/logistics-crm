/* ================================================================= *
 * FURA — ГОЛОВНА СТОРІНКА (швидкі команди)                           *
 * ================================================================= */

const SUPABASE_URL = window.FURA_CFG.url;
const SUPABASE_KEY = window.FURA_CFG.key;

const sbClient = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY, { auth: { storageKey: "fura-test-auth" } });

async function logout() {
    await sbClient.auth.signOut({ scope: "local" });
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
    const [{ data: staff }, { data: reqs, error: reqError }, { data: leads, error: leadError }] = await Promise.all([
        sbClient.from("staff").select("id, full_name, email, role, roles"),
        // усі рядки порціями (без ліміту 1000) — загальний план
        // етап 3: лише змінене з минулого відкриття (у межах вкладки браузера)
        window.furaSync("home_requests", "requests", "id, req_no, client, status, created_at, answered_at, sales_id, sales_ids, logistician_ids, logistician_id, answers, updated_at"),
        window.furaSync("home_leads", "leads", "id, status, sales_id, next_contact, updated_at"),
        window.FuraRules?.loadNorms(sbClient),
    ]);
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

    const myId = String(me?.id || "");
    // Контейнерний відділ: лічильники лише по людях свого відділу
    const cont = window.furaDept?.(roles) === "cont";
    const team = new Set((staff || []).filter((s) => rolesOf(s).includes("cont")).map((s) => String(s.id)));
    const ofTeam = (id) => team.has(String(id ?? ""));
    // ті самі правила, що й у «Запитах» (rules.js): який відділ що бачить, коли «прострочено»
    const allReqs = window.FuraRules ? window.FuraRules.byDept(reqs || [], me, staff) : cont
        ? (reqs || []).filter((r) => ofTeam(r.sales_id) || ofTeam(r.logistician_id) || (r.logistician_ids || []).some(ofTeam))
        : reqs || [];
    const allLeads = cont ? (leads || []).filter((l) => ofTeam(l.sales_id)) : leads || [];
    const newReqs = allReqs.filter((r) => r.status === "Запит");
    const overdue = window.FuraRules
        ? newReqs.filter((r) => window.FuraRules.requestState(r) === "overdue")
        : newReqs.filter((r) => Date.now() - new Date(r.created_at).getTime() > 2 * 3600000);
    const lateReqs = window.FuraRules ? newReqs.filter((r) => window.FuraRules.requestState(r) === "late") : [];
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

    // V4: presentation only; use the same RLS-filtered records.
    const localDay = (v) => {
        if (!v) return "";
        const d = new Date(v);
        return Number.isFinite(d.getTime()) ? `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}-${String(d.getDate()).padStart(2,"0")}` : "";
    };
    const mine = (r) => myId && [r.sales_id, ...(r.sales_ids || []), r.logistician_id, ...(r.logistician_ids || [])].some(id => String(id) === myId);
    const awaitingChoice = allReqs.filter(r => r.status === "Відповідь" && (isBoss || [r.sales_id, ...(r.sales_ids || [])].some(id => String(id) === myId)));
    const tasks = [...forMe.map(r => ({r, action:"Відповісти на запит", urgent:overdue.includes(r)})),
        ...awaitingChoice.map(r => ({r,action:"Переглянути відповіді",urgent:false})),
        ...inWork.filter(r => mine(r)).map(r => ({r,action:"Переглянути запит в роботі",urgent:false}))];
    const metrics = [
        ["Нові запити", allReqs.filter(r=>localDay(r.created_at)===todayIso()).length],
        ["Отримали відповідь", allReqs.filter(r=>r.answered_at && localDay(r.answered_at)===todayIso()).length],
        ["Чекають рішення", awaitingChoice.length],
        ["Контакти на сьогодні", toCall.length]
    ];
    // V6: visual KPI tiles; the metric values and error checks are unchanged.
    const metricIcons = ["bx-list-plus","bx-message-check","bx-time-five","bx-phone"];
    document.getElementById("fwDaily").innerHTML = metrics.map(([label,n],i)=>`<div class="fw-metric"><span class="fw-kpi-label">${escapeHtml(label)}</span><span class="fw-kpi-icon" aria-hidden="true"><i class="bx ${metricIcons[i]}"></i></span><strong>${(i===3?leadError:reqError)?"—":n}</strong></div>`).join("");
    document.getElementById("fwTaskCount").textContent = reqError || leadError ? "—" : tasks.length + toCall.length;
    const agenda = tasks.slice(0,6).map(({r,action,urgent})=>`<a class="fw-task" href="requests.html?open=${encodeURIComponent(r.id)}"><span class="fw-task-meta">${escapeHtml(r.client || "Запит")}${r.req_no ? " · № "+escapeHtml(r.req_no):""}</span><strong>${action}</strong><span class="fw-task-bottom"><span class="${urgent?"fw-urgent":"fw-muted"}">${urgent?"Прострочено":window.FuraRules?.requestState(r)==="late"?"Затримка":"Відкрити запит"}</span><i class="bx bx-right-arrow-alt"></i></span></a>`);
    if (toCall.length) agenda.unshift(`<a class="fw-task" href="leads.html?today=1"><span class="fw-task-meta">Ліди · ${toCall.length}</span><strong>Зв'язатися з клієнтами</strong><span class="fw-task-bottom"><span>На сьогодні</span><i class="bx bx-right-arrow-alt"></i></span></a>`);
    document.getElementById("fwAgenda").innerHTML = agenda.slice(0,6).join("") || '<p class="fw-muted">'+(reqError||leadError?"Не вдалося завантажити всі дані":"Немає справ за поточними запитами")+'</p>';
    document.getElementById("fwWork").textContent = reqError ? "—" : inWork.length;
    document.getElementById("fwWorkNote").textContent = reqError ? "Дані недоступні" : `${newReqs.length} без відповіді · ${overdue.length} прострочено` + (lateReqs.length ? ` · ${lateReqs.length} затримка` : "");
    if (!cont) void loadWorkspaceWidgets(isBoss);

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
            sub: overdue.length ? `з них прострочено: ${overdue.length}` : lateReqs.length ? `із затримкою: ${lateReqs.length}` : "нові запити",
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
}

let fwWidgetsAt = 0;
async function loadWorkspaceWidgets(isBoss) {
    if (Date.now()-fwWidgetsAt < 60000) return;
    fwWidgetsAt = Date.now();
    const show = id => document.getElementById(id).hidden = false;
    const put = (id, html) => document.getElementById(id).innerHTML = html;
    show("fwLoadPanel"); show("fwQueuePanel");
    const today = todayIso();
    const load = sbClient.from("deals").select("id, number, load_country, unload_country, carrier_name, load_date_plan, load_date").is("load_date",null).not("load_date_plan","is",null).order("load_date_plan",{ascending:true}).limit(6);
    const queue = sbClient.from("echerha_checkpoints").select("name, in_queue, wait_min").order("in_queue",{ascending:false}).limit(3);
    const jobs = [Promise.resolve(load).then(({data,error})=>{
        if(error) return put("fwLoading",'<p class="fw-muted">Дані недоступні</p>');
        put("fwLoading", data?.length ? data.map(d=>{
            const day = String(d.load_date_plan||"").slice(0,10);
            const label = day<today?"Прострочено":day===today?"Сьогодні":day.split("-").reverse().slice(0,2).join(".");
            return `<a class="fw-load-row" href="deals.html?open=${encodeURIComponent(d.id)}"><b>№ ${escapeHtml(d.number)}</b><span>${escapeHtml(d.load_country||"—")} → ${escapeHtml(d.unload_country||"—")}</span><span>${escapeHtml(d.carrier_name||"—")}</span><span class="fw-tag ${day<today?"fw-tag-red":""}">${escapeHtml(label)}</span></a>`;
        }).join(""):'<p class="fw-muted">Немає запланованих завантажень</p>');
    }),Promise.resolve(queue).then(({data,error})=>{
        if(error) return put("fwQueue",'<p class="fw-muted">Дані недоступні</p>');
        // Compare waiting times with waiting times and truck counts with truck counts.
        const valid = v => v != null && v !== "" && Number.isFinite(Number(v)) && Number(v)>=0;
        const maxWait=Math.max(1,...(data||[]).filter(c=>valid(c.wait_min)).map(c=>Number(c.wait_min)));
        const maxCount=Math.max(1,...(data||[]).filter(c=>valid(c.in_queue)).map(c=>Number(c.in_queue)));
        put("fwQueue",data?.length?data.map(c=>{
            const hasWait=valid(c.wait_min);
            const hasCount=valid(c.in_queue);
            const label=hasWait?(Number(c.wait_min)/60).toLocaleString("uk-UA",{maximumFractionDigits:1})+" год":hasCount?escapeHtml(c.in_queue)+" авто":"Немає даних";
            const bar=hasWait||hasCount?`<progress max="${hasWait?maxWait:maxCount}" value="${Number(hasWait?c.wait_min:c.in_queue)}" aria-label="${hasWait?"Очікування (хв)":"Авто в черзі"}"></progress>`:"";
            return `<div class="fw-queue-row"><div><span>${escapeHtml(c.name)}</span><b>${label}</b></div>${bar}</div>`;
        }).join(""):'<p class="fw-muted">Немає даних</p>');
    })];
    if(isBoss){
        show("fwMarginPanel");
        const first=today.slice(0,7)+"-01";
        jobs.push(Promise.resolve(sbClient.from("deals").select("profit_fact_usd").gte("unload_date",first).lte("unload_date",today).not("profit_fact_usd","is",null).limit(1000)).then(({data,error})=>{
            const margin=document.getElementById("fwMargin");
            margin.dataset.state=error?"error":!data?.length?"empty":"ready";
            margin.textContent=error?"Дані недоступні":!data?.length?"Немає даних":data.reduce((sum,d)=>sum+(Number(d.profit_fact_usd)||0),0).toLocaleString("uk-UA",{maximumFractionDigits:0})+" $";
        }));
    }
    const results = await Promise.allSettled(jobs);
    ["fwLoading","fwQueue",...(isBoss?["fwMargin"]:[])].forEach((id,i)=>{
        if(results[i]?.status==="rejected") document.getElementById(id).textContent="Дані недоступні";
    });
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


// FURA TEST: deduplicate concurrent staff requests.
(() => {
    const pending = new Map();

    window.furaHomeStaff = function(client, session) {
        const email = (session?.user?.email || "").toLowerCase();
        const key = session?.user?.id;

        if (!key || !email) {
            return Promise.resolve({ data: [] });
        }

        if (pending.has(key)) return pending.get(key);

        const task = Promise.resolve(
            client.from("staff")
                .select("id, full_name, email, role, roles")
                .ilike("email", email)
                .limit(1)
        ).finally(() => pending.delete(key));

        pending.set(key, task);
        return task;
    };
})();

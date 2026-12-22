/* ================================================================= *
 * 1. ІНІЦІАЛІЗАЦІЯ SUPABASE                                          *
 * ================================================================= */

const SUPABASE_URL = window.FURA_CFG.url;
const SUPABASE_KEY = window.FURA_CFG.key;

const sbClient = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY, { auth: { storageKey: "fura-test-auth" } });

async function logout() {
    await sbClient.auth.signOut({ scope: "local" });
    window.location.href = "login.html";
}

/* ================================================================= *
 * 2. ДОВІДНИКИ                                                       *
 * ================================================================= */

// Порядок у списку = порядок сортування за статусом
const REQUEST_STATUSES = [
    { value: "Запит", cls: "status-request" }, // новий, чекає логіста
    { value: "Відповідь", cls: "status-offer" }, // логіст дав ціни
    { value: "В роботі", cls: "status-progress" }, // Sales обрав логіста
    { value: "Виконано", cls: "status-confirmed" },
    { value: "Відмова", cls: "status-rejected" },
];
const STATUS_NEW = "Запит";
const STATUS_QUOTE = "Відповідь";
const STATUS_CHOSEN = "В роботі";
const STATUS_REFUSED = "Відмова";

// Причини відмови (кнопка «❌ Відмова» в картці запиту, форма запиту, Telegram-бот)
const REFUSAL_REASONS = [
    { value: "Знайшов дешевше", icon: "💸" },
    { value: "Не підійшла ціна", icon: "🏷️" },
    { value: "Закрив клієнт", icon: "🤝" },
    { value: "Не актуально", icon: "🚫" },
];

// Тип запиту — обирає Sales
const REQUEST_TYPES = [
    { value: "Прорахунок", cls: "type-calc", icon: "bx-calculator" },
    { value: "Пошук авто", cls: "type-search", icon: "bx-search-alt" },
    { value: "Завантаження", cls: "type-load", icon: "bx-package", old: true }, // більше не обирається, лишається для старих запитів
];

function typeBadge(type) {
    if (!type) return "—";
    const t = REQUEST_TYPES.find((x) => x.value === type);
    return `<span class="type-badge ${t ? t.cls : ""}">${escapeHtml(type)}</span>`;
}

function typeOrder(type) {
    const i = REQUEST_TYPES.findIndex((x) => x.value === type);
    return i === -1 ? REQUEST_TYPES.length : i;
}

// Ті самі країни, що й у перевізниках, + Україна
const REQUEST_COUNTRIES = [
    "УКРАЇНА",
    "ПОЛЬША",
    "НІМЕЧЧИНА",
    "ЛИТВА",
    "ЛАТВІЯ",
    "ІСПАНІЯ",
    "ІТАЛІЯ",
    "РУМУНІЯ",
    "ЧЕХІЯ",
    "АВСТРІЯ",
    "АЗЕРБАЙДЖАН",
    "ВІРМЕНІЯ",
    "БЕЛЬГІЯ",
    "БОЛГАРІЯ",
    "ВЕЛИКОБРИТАНІЯ",
    "УГОРЩИНА",
    "ФРАНЦІЯ",
    "ДАНІЯ",
    "МОЛДОВА",
    "НІДЕРЛАНДИ",
    "СЛОВАЧЧИНА",
    "СЛОВЕНІЯ",
    "ХОРВАТІЯ", "БОСНІЯ І ГЕРЦЕГОВИНА",
    "ГРЕЦІЯ",
    "ПІВНІЧНА МАКЕДОНІЯ",
    "ТУРЕЧЧИНА",
    "ГРУЗІЯ",
    "ФІНЛЯНДІЯ",
    "ЕСТОНІЯ",
    "КАЗАХСТАН",
];

// Підказки для "Тип транспорту" (можна ввести і своє)
const TRANSPORT_TYPES = [
    "ТЕНТ",
    "РЕФ",
    "ІЗОТЕРМ",
    "ЦІЛЬНОМЕТ",
    "КОНТЕЙНЕРОВОЗ",
    "МЕГА",
    "СЦЕПКА",
    "БУС",
];

// Пакування — групи як на біржах вантажів
const PACKAGING_GROUPS = [
    { group: "Палети", items: ["EURO 1,2×0,8 м", "FIN 1,2×1 м", "1×1 м", "1,1×1,1 м", "1,2×1,2 м", "Нестандартна палета"] },
    { group: "Тверда", items: ["Блок", "Бочка", "Чушка", "Ящик", "Коробка", "Пачка", "Упаковка"] },
    { group: "Контейнери", items: ["Swap body", "Контейнер 45'", "Контейнер 40'", "Контейнер 20'"] },
    { group: "Гнучка", items: ["Біг-бег", "Мішок", "Зв'язка", "Сітка", "Тюк"] },
    { group: "Рідка", items: ["Барабан", "Балон", "Каністра", "Відро"] },
    { group: "Рулони або лист", items: ["Бухта", "Рулон"] },
    { group: "Сипуча форма", items: ["Навалом", "Насипом"] },
    { group: "Інше", items: ["Без упаковки"] },
];

// Як можуть вантажити
const LOADING_TYPES = ["Задня", "Бокова", "Верхня", "Повне розтентування", "Зняття поперечин", "Зняття стійок", "Гідроборт"];

const isRef = (t) => /РЕФ/i.test(String(t || ""));

// Підказки для "Погран перехід" (можна ввести і свій)
const BORDER_CROSSINGS = [
    "Ягодин – Дорогуськ (PL)",
    "Устилуг – Зосін (PL)",
    "Рава-Руська – Гребенне (PL)",
    "Краковець – Корчова (PL)",
    "Шегині – Медика (PL)",
    "Угринів – Долгобичув (PL)",
    "Ужгород – Вишнє Нємецьке (SK)",
    "Малий Березний – Убля (SK)",
    "Тиса – Захонь (HU)",
    "Лужанка – Берегшурань (HU)",
    "Дякове – Халмеу (RO)",
    "Порубне – Сірет (RO)",
    "Дяківці – Раковець (MD)",
    "Могилів-Подільський – Отач (MD)",
    "Паланка – Маяки-Удобне (MD)",
    "Рені – Джурджулешти (MD)",
];

/* ================================================================= *
 * 3. СТАН СТОРІНКИ ТА ЕЛЕМЕНТИ                                       *
 * ================================================================= */

let requestsCache = [];
let sortColumn = "created_at";
let sortAscending = false; // нові запити зверху

const tableBody = document.getElementById("requestsTableBody");
const searchInput = document.getElementById("requestsSearch");
const modalOverlay = document.getElementById("requestModalOverlay");
const requestForm = document.getElementById("requestForm");

const dateFromInput = document.getElementById("req_desired_date");
const dateToInput = document.getElementById("req_desired_date_to");
const dateRangeCheckbox = document.getElementById("req_date_range");
const dateRangeDash = document.getElementById("dateRangeDash");

/* ================================================================= *
 * 4. ДОПОМІЖНІ ФУНКЦІЇ                                               *
 * ================================================================= */

function escapeHtml(str) {
    if (str === null || str === undefined) return "";
    return String(str)
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#039;");
}

// "2026-10-12" → "12.10.2026" (без new Date, щоб не з'їжджав день через часовий пояс)
function formatDateOnly(value) {
    if (!value) return "";
    const [y, m, d] = String(value).slice(0, 10).split("-");
    if (!y || !m || !d) return "";
    return `${d}.${m}.${y}`;
}

// Одна дата або період:
// 14.10.2026 | 14–19.10.2026 | 28.10–02.11.2026 | 28.12.2026 – 03.01.2027
function formatDesiredDate(from, to) {
    const f = formatDateOnly(from);
    if (!f) return "";
    const t = formatDateOnly(to);
    if (!t || t === f) return f;

    const [fd, fm, fy] = f.split(".");
    const [td, tm, ty] = t.split(".");
    if (fy === ty && fm === tm) return `${fd}–${td}.${tm}.${ty}`;
    if (fy === ty) return `${fd}.${fm}–${td}.${tm}.${ty}`;
    return `${f} – ${t}`;
}

// ISO-дата створення → "09.10.2026"
function formatCreatedAt(iso) {
    if (!iso) return "";
    const d = new Date(iso);
    if (isNaN(d.getTime())) return "";
    return d.toLocaleDateString("uk-UA", {
        day: "2-digit",
        month: "2-digit",
        year: "numeric",
    });
}

// Тільки плашка країни — для таблиці
// У таблиці країна — коротким кодом (PL, UA, DE), повна назва — при наведенні
function countryBadge(country) {
    if (!country) return "—";
    const code = (window.furaCountryCode && window.furaCountryCode(country)) || "";
    return `<span class="badge-country" title="${escapeHtml(country)}">${escapeHtml(code ? code.toUpperCase() : country)}</span>`;
}

// Коротке місце з адреси: місто / село / область (без вулиці, індексу, будинку).
// «вул. Шевченка 5, м. Бровари, Київська обл., 07400» → «Бровари, Київська обл.»
function shortPlace(address) {
    const parts = String(address || "").split(/[,;\n]/).map((x) => x.trim()).filter(Boolean);
    if (!parts.length) return "";
    const STREET = /^(вул|вулиця|ул|улица|пр-т|просп|проспект|пров|провулок|бул|бульвар|шосе|пл\.|площа|ul\.|ulica|al\.|aleja|str\.|strada|straße|strasse|str\b|via|rue|calle|street|st\.|road|rd\.|буд|будинок|кв\.|оф\.|офіс|склад|термінал|terminal|warehouse|magazyn)/i;
    const ZIP = /^(\d[\d\s-]{2,8}\d|[a-z]{1,2}-?\d{2,5}(-\d{3})?|\d{2}-\d{3})$/i;
    const COUNTRY = /^(україна|ukraine|польща|poland|polska|німеччина|germany|deutschland|італія|italy|italia|нідерланди|netherlands|бельгія|belgium|туреччина|turkey|türkiye|вірменія|armenia|грузія|georgia|румунія|romania|молдова|moldova|литва|lithuania|франція|france|іспанія|spain|чехія|czechia|словаччина|slovakia|угорщина|hungary)$/i;
    const keep = parts.filter((x) => !STREET.test(x) && !ZIP.test(x) && !COUNTRY.test(x) && !/^\d+[a-zа-яіїє]?$/i.test(x));
    const PLACE = /^(м\.|місто|с\.|село|смт|сел\.|селище|г\.|город)\s*/i;
    const town = keep.find((x) => PLACE.test(x)) || keep.find((x) => !/обл|район|р-н|region|woj/i.test(x)) || "";
    const region = keep.find((x) => /обл|woj|region/i.test(x)) || "";
    const out = [town.replace(PLACE, "").replace(/\s+\d{4,6}$/, ""), region && region !== town ? region.replace(/область/i, "обл.") : ""].filter(Boolean).join(", ");
    return out.length > 34 ? out.slice(0, 33) + "…" : out;
}

// У таблиці/квадратиках: код країни + коротко місто/село/область; уся адреса — при наведенні
function placeCell(country, address, extra) {
    const place = shortPlace(address);
    const more = (Array.isArray(extra) ? extra : []).filter((p) => p && (p.country || p.address)).length;
    const tip = [country, address].filter(Boolean).join(" — ");
    return `${countryBadge(country)}${place ? `<div class="cell-place" title="${escapeHtml(tip)}">${escapeHtml(place)}</div>` : ""}${more ? `<div class="cell-place-more" title="Ще ${more} точк${more === 1 ? "а" : more < 5 ? "и" : "ок"}">+${more}</div>` : ""}`;
}

// Країна + під нею місто/адреса — для картки запиту
// Кілька логістів — кожен з нового рядка
function logistListHtml(r) {
    const names = String(r.logistician || "")
        .split(",")
        .map((x) => x.trim())
        .filter(Boolean);
    if (!names.length) return "—";
    return names.map((n) => `<div class="logist-line">${escapeHtml(n)}</div>`).join("");
}

function locationCell(country, address) {
    if (!country && !address) return "";
    const badge = country
        ? `<span class="badge-country">${escapeHtml(country)}</span>`
        : "";
    const addr = address
        ? `<div class="location-address">${escapeHtml(address)}</div>`
        : "";
    return badge + addr;
}

function statusBadge(status, state) {
    if (!status) return "—";
    const N = window.FuraRules?.norms || { warn_hours: 2, logist_reply_hours: 6 };
    if (status === STATUS_NEW && state === "overdue")
        return `<span class="status-badge status-overdue" title="Статус: Запит · понад ${N.logist_reply_hours} год без відповіді — порушено строк">Прострочено</span>`;
    if (status === STATUS_NEW && state === "late")
        return `<span class="status-badge status-late" title="Статус: Запит · понад ${N.warn_hours} год без відповіді — пора відповідати (строк ${N.logist_reply_hours} год)">Затримка</span>`;
    const found = REQUEST_STATUSES.find((s) => s.value === status);
    const cls = found ? found.cls : "status-request";
    return `<span class="status-badge ${cls}">${escapeHtml(status)}</span>`;
}

function statusOrder(status) {
    const idx = REQUEST_STATUSES.findIndex((s) => s.value === status);
    return idx === -1 ? REQUEST_STATUSES.length : idx;
}

/* ================================================================= *
 * 4.1 "СВІТЛОФОР": НОВИЙ / ВІДПОВІВ / ПРОСТРОЧЕНО                    *
 * ================================================================= */

// Скільки хвилин логіст має на відповідь, після цього рядок червоний
const RESPONSE_LIMIT_MIN = 120;

// ISO-дата → "09.10.2026, 17:15"
function formatDateTime(iso) {
    if (!iso) return "";
    const d = new Date(iso);
    if (isNaN(d.getTime())) return "";
    return d.toLocaleString("uk-UA", {
        day: "2-digit",
        month: "2-digit",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
    });
}

// Хвилини між двома датами (друга — за замовчуванням "зараз")
function minutesBetween(fromIso, toIso) {
    const from = new Date(fromIso).getTime();
    const to = toIso ? new Date(toIso).getTime() : Date.now();
    if (isNaN(from) || isNaN(to)) return 0;
    return Math.max(0, Math.floor((to - from) / 60000));
}

// 35 → "35 хв", 75 → "1 год 15 хв", 1600 → "1 дн 2 год"
function formatDuration(min) {
    if (min < 60) return `${min} хв`;
    const h = Math.floor(min / 60);
    const m = min % 60;
    if (h < 24) return m ? `${h} год ${m} хв` : `${h} год`;
    const d = Math.floor(h / 24);
    const hh = h % 24;
    return hh ? `${d} дн ${hh} год` : `${d} дн`;
}

// Логіст відповів = статус змінено з "Запит" на будь-який інший
// Єдине правило для всіх розділів — rules.js: Новий → Затримка (2 год) → Прострочено (норма РОП, 6 год)
function requestState(r) {
    if (window.FuraRules) return window.FuraRules.requestState(r);
    if (r.status && r.status !== REQUEST_STATUSES[0].value) return "answered";
    return minutesBetween(r.created_at) >= RESPONSE_LIMIT_MIN ? "overdue" : "new";
}

// V7: each operational status has its own presentation colour.
function requestColor(r) {
    if (r.status === STATUS_REFUSED) return "archive";
    if (r.status === "Виконано") return "done";
    if (r.status === STATUS_CHOSEN) return "gold";
    if (r.status === STATUS_QUOTE) return "green";
    if (r.status && r.status !== STATUS_NEW) return "other";
    return requestState(r) === "overdue" ? "red" : "fresh";
}
const isArchived = (r) => r.status === STATUS_REFUSED;
let showArchive = (() => { try { return sessionStorage.getItem("fura_req_archive") === "1"; } catch (e) { return false; } })();

// Рядок під датою: таймер очікування або за скільки відповіли
function timerHtml(r, state) {
    if (state === "answered") {
        const text = r.answered_at
            ? `відповідь за ${formatDuration(minutesBetween(r.created_at, r.answered_at))}`
            : "відповідь надана";
        return `<div class="req-timer req-timer-answered"><i class='bx bx-check-circle'></i> ${text}</div>`;
    }
    const waited = formatDuration(minutesBetween(r.created_at));
    if (state === "overdue") {
        return `<div class="req-timer req-timer-overdue"><i class='bx bx-error-circle'></i> ${waited} без відповіді</div>`;
    }
    if (state === "late") {
        return `<div class="req-timer req-timer-late"><i class='bx bx-time-five'></i> ${waited} без відповіді</div>`;
    }
    return `<div class="req-timer req-timer-new"><i class='bx bx-time-five'></i> чекає ${waited}</div>`;
}

/* ================================================================= *
 * 4.2 СПІВРОБІТНИКИ: вибір Sales / Logistician зі списку             *
 * ================================================================= */

let staffCache = [];
let currentStaff = null; // співробітник, який зараз увійшов (за поштою)
const LEGACY_OPTION = "__legacy__"; // старі запити, де ім'я вписане вручну

async function loadStaff(session) {
    const { data, error } = await window.furaStaff();

    if (error) {
        console.error("Помилка завантаження співробітників:", error);
        staffCache = [];
        return;
    }
    staffCache = data || [];

    const myEmail = (session?.user?.email || "").toLowerCase();
    currentStaff =
        staffCache.find((s) => (s.email || "").toLowerCase() === myEmail) ||
        null;
}

// Чи має людина хоча б одну з ролей (roles — кілька ролей, role — стара одна)
function hasRole(s, list) {
    const roles =
        Array.isArray(s?.roles) && s.roles.length ? s.roles : [s?.role];
    return roles.some((r) => list.includes(r));
}

function staffById(id) {
    return staffCache.find((s) => String(s.id) === String(id)) || null;
}

// Наповнює <select> людьми потрібних ролей. Неактивних показуємо тільки
// якщо вони вже вибрані в цьому запиті. Старе ім'я без id — окремим пунктом.
function fillStaffSelect(selectId, roles, selectedId, legacyName) {
    const select = document.getElementById(selectId);
    const list = staffCache.filter(
        (s) =>
            hasRole(s, roles) &&
            (s.active || String(s.id) === String(selectedId)),
    );

    let html = `<option value="">— не вибрано —</option>`;
    html += list
        .map(
            (s) =>
                `<option value="${s.id}" ${String(s.id) === String(selectedId) ? "selected" : ""}>${escapeHtml(s.full_name)}${s.active ? "" : " (неактивний)"}</option>`,
        )
        .join("");

    if (!selectedId && legacyName) {
        html += `<option value="${LEGACY_OPTION}" data-name="${escapeHtml(legacyName)}" selected>${escapeHtml(legacyName)}</option>`;
    }

    if (!list.length && !legacyName) {
        html += `<option value="" disabled>Додайте людей на сторінці «Співробітники»</option>`;
    }

    select.innerHTML = html;
}

// Повертає { id, name } вибраного співробітника для збереження
// Кілька Sales: головний — у списку, інші — галочками під ним (co-sales.js)
function coSalesFields(main, existing) {
    const co = window.furaCoSales?.read("req_sales");
    // один Sales — колонку sales_ids чіпаємо, лише якщо вона вже є (інакше запит збережеться і без co_sales.sql)
    if (!co || co.ids.length <= 1) return existing && "sales_ids" in existing ? { sales_ids: main?.id ? [String(main.id)] : null } : {};
    return { sales_ids: co.ids, sales: co.names.join(", ") };
}
const isMySales = (r) => !!currentStaff && (window.furaCoSales ? window.furaCoSales.has(r, currentStaff.id) : String(r?.sales_id || "") === String(currentStaff.id));

function readStaffSelect(selectId) {
    const select = document.getElementById(selectId);
    const value = select.value;
    if (!value) return { id: null, name: null };
    if (value === LEGACY_OPTION) {
        return {
            id: null,
            name: select.selectedOptions[0]?.dataset.name || null,
        };
    }
    return { id: value, name: staffById(value)?.full_name || null };
}

/* ================================================================= *
 * 4.2.1 ЛІДИ: клієнт запиту обирається зі списку лідів (з пошуком)   *
 * ================================================================= */

const LEAD_STATUS_CLS = {
    "Новий": "status-quote",
    "Контакт": "status-offer",
    "Переговори": "status-progress",
    "Працюємо": "status-confirmed",
    "Відмова": "status-rejected",
};

let leadsCache = [];
let selectedLeadId = null;

const normName = (s) => String(s || "").trim().toLowerCase();

async function loadLeadsListOld() {
    const { data } = await sbClient.from("leads").select("id, name, edrpou, contact_person, phone, email, city, country, status, sales, sales_id, next_contact, history").order("name");
    leadsCache = data || [];
}
async function loadLeadsList() {
    const { data, error } = await sbClient
        .from("leads")
        .select("id, name, edrpou, contact_person, phone, email, city, country, status, sales, sales_id, next_contact, history, is_test")
        .order("name");
    if (error && /is_test/.test(error.message || "")) return loadLeadsListOld(); // sandbox.sql ще не виконано
    if (error) {
        console.warn("Ліди не завантажились (виконано leads.sql?):", error.message);
        return;
    }
    leadsCache = data || [];
}

const leadById = (id) => leadsCache.find((l) => String(l.id) === String(id)) || null;
const findLeadByName = (name) =>
    normName(name) ? leadsCache.find((l) => normName(l.name) === normName(name)) || null : null;

function leadStatusBadge(status) {
    return status
        ? `<span class="status-badge ${LEAD_STATUS_CLS[status] || "status-request"}">${escapeHtml(status)}</span>`
        : "";
}

// Поле "Клієнт": підказки зі списку лідів
const clientInput = document.getElementById("req_client");
const clientField = clientInput.parentElement;
clientField.classList.add("client-field");
clientInput.setAttribute("autocomplete", "off");
clientInput.placeholder = "Почніть вводити назву клієнта або ЄДРПОУ...";

const clientBox = document.createElement("div");
clientBox.className = "client-suggest";
clientBox.hidden = true;
clientField.appendChild(clientBox);

const clientLeadInfo = document.createElement("div");
clientLeadInfo.className = "client-lead-info";
clientField.appendChild(clientLeadInfo);

let clientActiveIdx = -1;

function setSelectedLead(lead) {
    selectedLeadId = lead ? lead.id : null;
    const typed = clientInput.value.trim();
    if (lead) {
        clientLeadInfo.className = "client-lead-info ok";
        clientLeadInfo.innerHTML = `<i class='bx bx-check-circle'></i> Лід ${leadStatusBadge(lead.status)}
            ${lead.sales ? `· Sales: <b>${escapeHtml(lead.sales)}</b>` : ""}
            ${lead.contact_person || lead.phone ? `· ${escapeHtml([lead.contact_person, lead.phone].filter(Boolean).join(", "))}` : ""}`;
    } else if (typed) {
        clientLeadInfo.className = "client-lead-info warn";
        clientLeadInfo.innerHTML = `<i class='bx bx-info-circle'></i> Такого клієнта немає в Лідах — оберіть зі списку або створіть нового`;
    } else {
        clientLeadInfo.className = "client-lead-info";
        clientLeadInfo.innerHTML = "";
    }
}

function renderClientSuggest() {
    const q = normName(clientInput.value);
    clientActiveIdx = -1;
    if (!q) {
        clientBox.hidden = true;
        return;
    }
    const list = leadsCache
        .filter((l) => normName(l.name).includes(q) || normName(l.edrpou).includes(q))
        .sort((a, b) => (normName(a.name).startsWith(q) ? 0 : 1) - (normName(b.name).startsWith(q) ? 0 : 1))
        .slice(0, 8);
    const exact = leadsCache.some((l) => normName(l.name) === q);

    clientBox.innerHTML =
        list
            .map(
                (l) => `
            <div class="client-option" data-id="${l.id}">
                <div class="client-option-main"><b>${escapeHtml(l.name)}</b> ${leadStatusBadge(l.status)}</div>
                <div class="client-option-sub">${[l.edrpou, l.city, l.sales && `Sales: ${l.sales}`].filter(Boolean).map(escapeHtml).join(" · ")}</div>
            </div>`,
            )
            .join("") +
        (!exact
            ? `<div class="client-option client-create" data-create="1"><i class='bx bx-plus-circle'></i> Створити нового ліда «${escapeHtml(clientInput.value.trim())}»</div>`
            : "");
    clientBox.hidden = false;
}

function highlightClientOption(idx) {
    const opts = [...clientBox.querySelectorAll(".client-option")];
    if (!opts.length) return;
    clientActiveIdx = (idx + opts.length) % opts.length;
    opts.forEach((o, i) => o.classList.toggle("active", i === clientActiveIdx));
    opts[clientActiveIdx].scrollIntoView({ block: "nearest" });
}

async function chooseClientOption(opt) {
    if (!opt) return;
    if (opt.dataset.create) {
        const lead = await createLeadQuick(clientInput.value.trim());
        if (lead) pickLead(lead);
    } else {
        pickLead(leadById(opt.dataset.id));
    }
}

function pickLead(lead) {
    if (!lead) return;
    clientInput.value = lead.name;
    setSelectedLead(lead);
    clientBox.hidden = true;
    // Sales ліда підставляємо, якщо в запиті Sales ще не обраний
    const salesSel = document.getElementById("req_sales");
    if (lead.sales_id && !salesSel.value && [...salesSel.options].some((o) => o.value === String(lead.sales_id))) {
        salesSel.value = String(lead.sales_id);
    }
}

// Швидко створює ліда з назвою (решту можна дописати в «Лідах»)
async function createLeadQuick(name) {
    if (!name) return null;
    const me = currentStaff && hasRole(currentStaff, ["sales", "head"]) ? currentStaff : null;
    const { data, error } = await sbClient
        .from("leads")
        .insert([
            {
                name,
                status: "Новий",
                sales_id: me?.id || null,
                sales: me?.full_name || null,
                created_by: currentStaff?.full_name || null,
                history: [
                    {
                        at: new Date().toISOString(),
                        author: currentStaff?.full_name || "",
                        text: "Лід створено із запиту",
                        auto: true,
                    },
                ],
            },
        ])
        .select()
        .single();
    if (error) {
        alert("Не вдалося створити ліда: " + error.message);
        return null;
    }
    leadsCache.push(data);
    return data;
}

clientInput.addEventListener("input", () => {
    setSelectedLead(findLeadByName(clientInput.value));
    renderClientSuggest();
});
clientInput.addEventListener("focus", renderClientSuggest);
clientInput.addEventListener("blur", () => setTimeout(() => (clientBox.hidden = true), 150));
clientInput.addEventListener("keydown", (e) => {
    if (clientBox.hidden) return;
    if (e.key === "ArrowDown") {
        e.preventDefault();
        highlightClientOption(clientActiveIdx + 1);
    } else if (e.key === "ArrowUp") {
        e.preventDefault();
        highlightClientOption(clientActiveIdx - 1);
    } else if (e.key === "Enter") {
        e.preventDefault(); // Enter у полі клієнта не відправляє форму
        const opts = clientBox.querySelectorAll(".client-option");
        chooseClientOption(opts[Math.max(clientActiveIdx, 0)]);
    } else if (e.key === "Escape") {
        e.stopPropagation();
        clientBox.hidden = true;
    }
});
clientBox.addEventListener("mousedown", (e) => {
    e.preventDefault(); // щоб поле не втратило фокус до кліку
    chooseClientOption(e.target.closest(".client-option"));
});

// Назва клієнта в шапці картки запиту — клік відкриває картку ліда тут же, у вікні поверх
function clientLinkHtml(r) {
    const name = escapeHtml(r.client) || "—";
    const lead = leadById(r.lead_id) || findLeadByName(r.client);
    return lead ? `<a href="leads.html?open=${lead.id}" class="rq-client-link" data-lead-pop="${escapeHtml(String(lead.id))}" title="Відкрити картку клієнта">${name}</a>` : name;
}
(function leadPopup() {
    let wrap = null;
    const close = () => {
        if (!wrap) return;
        wrap.remove();
        wrap = null;
        document.documentElement.style.overflow = "";
    };
    window.addEventListener("message", (e) => {
        if (e.origin !== location.origin || !e.data || typeof e.data !== "object") return;
        if (e.data.type === "fura-lpop-ready" && wrap) wrap.querySelector(".fura-cpop-spin")?.remove();
        if (e.data.type === "fura-lpop-close") close();
    });
    document.addEventListener("keydown", (e) => { if (e.key === "Escape" && wrap) close(); });
    document.addEventListener("click", (e) => {
        const a = e.target.closest && e.target.closest("[data-lead-pop]");
        if (!a || e.metaKey || e.ctrlKey) return;
        e.preventDefault();
        close();
        wrap = document.createElement("div");
        wrap.className = "fura-cpop active";
        wrap.style.cssText = "position:fixed;inset:0;z-index:2147483000";
        wrap.innerHTML = `<div style="position:absolute;inset:0;background:rgba(15,23,42,.45)"></div>
            <div class="fura-cpop-spin" style="position:absolute;top:50%;left:50%;transform:translate(-50%,-50%);background:#fff;border-radius:12px;padding:14px 20px;font-weight:600">Відкриваю картку клієнта…</div>
            <iframe title="Картка клієнта" style="position:absolute;inset:0;width:100%;height:100%;border:0;background:transparent" src="leads.html?cpop=1&open=${encodeURIComponent(a.dataset.leadPop)}&t=${Date.now()}"></iframe>`;
        document.body.appendChild(wrap);
        document.documentElement.style.overflow = "hidden";
    });
})();

// Блок "Клієнт (лід)" у картці запиту
function leadSectionHtml(r) {
    const lead = leadById(r.lead_id) || findLeadByName(r.client);
    if (!lead) {
        return `
        <div class="card-section lead-in-request">
            <div class="card-section-title lead-in-request-title"><span><i class='bx bx-buildings'></i> Клієнт</span></div>
            <div class="card-block-text offer-muted">Клієнта немає в Лідах. Відкрийте «Редагувати» і оберіть клієнта зі списку.</div>
        </div>`;
    }
    const history = (Array.isArray(lead.history) ? lead.history : []).slice(-3).reverse();
    return `
        <div class="card-section lead-in-request">
            <div class="card-section-title lead-in-request-title">
                <span><i class='bx bx-buildings'></i> Клієнт: ${escapeHtml(lead.name)} ${leadStatusBadge(lead.status)}</span>
                <a class="btn-answer" href="leads.html?open=${lead.id}"><i class='bx bx-link-external'></i> Картка ліда</a>
            </div>
            <div class="lead-in-request-grid">
                ${cardRow("Контакт:", escapeHtml([lead.contact_person, lead.phone].filter(Boolean).join(", ")))}
                ${cardRow("Sales ліда:", escapeHtml(lead.sales))}
                ${cardRow("Місто:", escapeHtml([lead.city, lead.country].filter(Boolean).join(", ")))}
                ${cardRow("Наст. контакт:", formatDateOnly(lead.next_contact))}
            </div>
            ${
                history.length
                    ? `<div class="lead-in-request-history">${history
                          .map(
                              (h) => `<div><span>${formatDateTime(h.at)}</span> ${escapeHtml(h.text)}</div>`,
                          )
                          .join("")}</div>`
                    : ""
            }
        </div>`;
}

/* ================================================================= *
 * 4.3 КІЛЬКА ЛОГІСТІВ НА ЗАПИТ                                       *
 * ================================================================= */

// Усі логісти, кому надіслано запит
function logistIdsOf(r) {
    if (!r) return [];
    if (Array.isArray(r.logistician_ids) && r.logistician_ids.length) {
        return r.logistician_ids.map(String);
    }
    return r.logistician_id ? [String(r.logistician_id)] : [];
}

// Запит уже "обрано" — Sales підтвердив пропозицію конкретного логіста
function isChosen(r) {
    return (
        Boolean(r?.logistician_id) &&
        ![STATUS_NEW, STATUS_QUOTE].includes(r.status)
    );
}

function fillLogistPicker(selectedIds, legacyName) {
    const box = document.getElementById("req_logisticians");
    const selected = new Set((selectedIds || []).map(String));
    const list = staffCache.filter(
        (s) =>
            hasRole(s, ["logist", "head"]) &&
            (s.active || selected.has(String(s.id))),
    );

    let html = list
        .map(
            (s) => `
            <label class="logist-chip">
                <input type="checkbox" value="${s.id}" ${selected.has(String(s.id)) ? "checked" : ""} />
                <span>${escapeHtml(s.full_name)}${s.active ? "" : " (неактивний)"}</span>
            </label>`,
        )
        .join("");

    if (legacyName) {
        html += `
            <label class="logist-chip">
                <input type="checkbox" value="${LEGACY_OPTION}" data-name="${escapeHtml(legacyName)}" checked />
                <span>${escapeHtml(legacyName)}</span>
            </label>`;
    }
    if (!list.length && !legacyName) {
        html = `<div class="logist-empty">Додайте логістів на сторінці «Співробітники»</div>`;
    }

    box.innerHTML = html;
    syncLogistAll();
}

function syncLogistAll() {
    const boxes = document.querySelectorAll(
        "#req_logisticians input[type='checkbox']",
    );
    const all = document.getElementById("req_logist_all");
    all.checked = boxes.length > 0 && [...boxes].every((b) => b.checked);
}

document.getElementById("req_logist_all").addEventListener("change", (e) => {
    document
        .querySelectorAll("#req_logisticians input[type='checkbox']")
        .forEach((b) => (b.checked = e.target.checked));
});
document
    .getElementById("req_logisticians")
    .addEventListener("change", syncLogistAll);

// { ids: [...], names: [...] } відмічених логістів
function readLogistPicker() {
    const ids = [];
    const names = [];
    document
        .querySelectorAll("#req_logisticians input[type='checkbox']:checked")
        .forEach((b) => {
            if (b.value === LEGACY_OPTION) {
                names.push(b.dataset.name);
            } else {
                ids.push(b.value);
                names.push(staffById(b.value)?.full_name || "");
            }
        });
    return { ids, names: names.filter(Boolean) };
}

// Поля для збереження. Якщо Sales уже обрав логіста — він лишається головним
function logistFieldsFor(existing, pick) {
    if (
        existing &&
        isChosen(existing) &&
        pick.ids.includes(String(existing.logistician_id))
    ) {
        return {
            logistician_ids: pick.ids,
            logistician_id: existing.logistician_id,
            logistician: existing.logistician,
        };
    }
    return {
        logistician_ids: pick.ids,
        logistician_id: pick.ids[0] || null,
        logistician: pick.names.join(", ") || null,
    };
}

// Три кнопки "Тип запиту" у формі
function renderTypePicker(selected) {
    document.getElementById("req_type_picker").innerHTML = REQUEST_TYPES.filter((t) => !t.old || t.value === selected).map(
        (t) => `
        <label class="type-option ${t.cls}">
            <input type="radio" name="req_type" value="${escapeHtml(t.value)}" ${t.value === selected ? "checked" : ""} />
            <i class='bx ${t.icon}'></i> ${escapeHtml(t.value)}
        </label>`,
    ).join("");
}

/* ================================================================= *
 * 5. ЗАВАНТАЖЕННЯ ТА ВІДОБРАЖЕННЯ                                    *
 * ================================================================= */

/* Швидкість: перший раз — уся таблиця, далі — лише змінені рядки (колонка updated_at, req_speed.sql)
 * + легкий список id, щоб помітити видалені. Повністю — раз на 10 хв. Без updated_at — як раніше. */
let reqRaw = null, reqMaxUpd = "", reqFullAt = 0, reqTick = 0;
// Етап 13: три окремі результати — "changed" (є зміни), "same" (змін немає — нічого не вантажимо), "fail" (помилка → повне завантаження)
async function loadRequestsDelta() {
    const { data, error } = await sbClient.from("requests").select("*").gt("updated_at", reqMaxUpd).order("updated_at").limit(1000);
    if (error || !data || data.length >= 1000) return "fail";
    const { data: ids, error: e2 } = await window.furaAll(() => sbClient.from("requests").select("id").order("id"));
    if (e2 || !ids) return "fail";
    const alive = new Set(ids.map((x) => String(x.id)));
    let changed = data.length > 0;
    data.forEach((r) => { reqRaw.set(String(r.id), r); if (String(r.updated_at) > reqMaxUpd) reqMaxUpd = String(r.updated_at); });
    for (const id of [...reqRaw.keys()]) if (!alive.has(id)) { reqRaw.delete(id); changed = true; }
    if (alive.size !== reqRaw.size) return "fail"; // щось не зійшлося — повне завантаження
    return changed ? "changed" : "same";
}

async function loadRequests(opts = {}) {
    restoreReqView();
    const canDelta = reqRaw && reqMaxUpd && Date.now() - reqFullAt < 10 * 60 * 1000;
    // перше відкриття в цій вкладці браузера — одразу показуємо збережений список, потім свіжий
    if (!reqRaw && !requestsCache.length) {
        const cached = window.furaCache?.get("requests");
        if (cached?.length) { requestsCache = byDept(cached); renderRequests(); }
    }
    if (canDelta) {
        const st = await loadRequestsDelta().catch(() => "fail");
        const changed = st === "changed";
        if (st !== "fail") {
            if (changed || opts.render || ++reqTick % 5 === 0) {
                const list = [...reqRaw.values()].sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)) || (a.id > b.id ? 1 : -1));
                if (changed) window.furaCache?.set("requests", list);
                requestsCache = byDept(list);
                renderRequests();
            }
            return;
        }
    }
    const { data, error } = await window.furaAll(() => sbClient
        .from("requests")
        .select("*")
        .order("created_at", { ascending: false })
        .order("id"));

    if (error) {
        console.error("Помилка завантаження запитів:", error);
        tableBody.innerHTML = `<tr><td colspan="11" class="empty-row">Помилка завантаження: ${escapeHtml(error.message)}</td></tr>`;
        return;
    }

    const rows = data || [];
    if (rows.length && "updated_at" in rows[0]) {
        reqRaw = new Map(rows.map((r) => [String(r.id), r]));
        reqMaxUpd = rows.reduce((m, r) => (String(r.updated_at || "") > m ? String(r.updated_at) : m), "");
        reqFullAt = Date.now();
    }
    requestsCache = byDept(rows);
    window.furaCache?.set("requests", rows);
    renderRequests();
}

// Розділ на відділи: у контейнерному — лише запити контейнерного відділу, в авто — без них.
// Контейнерний запит, куди мене (з авто-відділу) додали як Sales або Логіста, видно в авто-режимі.
// Запит контейнерного відділу = його Sales має позначку «Контейнерний відділ».
function byDept(list) {
    if (window.FuraRules && currentStaff) return window.FuraRules.byDept(list, currentStaff, staffCache);
    if (!window.furaDept || !currentStaff) return list;
    const myRoles = Array.isArray(currentStaff.roles) && currentStaff.roles.length ? currentStaff.roles : [currentStaff.role];
    const cont = window.furaDept(myRoles) === "cont";
    const team = new Set(staffCache.filter((s) => hasRole(s, ["cont"])).map((s) => String(s.id)));
    const me = String(currentStaff.id);
    const ids = (v) => (Array.isArray(v) ? v : []).map(String);
    return list.filter((r) => {
        const sales = [r.sales_id, ...ids(r.sales_ids)].filter((x) => x != null).map(String);
        const mine = sales.includes(me) || String(r.logistician_id ?? "") === me || ids(r.logistician_ids).includes(me);
        const isCont = sales.some((id) => team.has(id));
        // у контейнерному режимі — лише запити контейнерного відділу
        // (свої «авто» запити бачить тут лише людина самого контейнерного відділу)
        if (cont) return isCont || (mine && team.has(me));
        // в авто-режимі — запити авто-відділу + контейнерні, куди мене додали
        // + контейнерні, де працює хтось з авто-відділу (Sales або Логіст) — це спільний запит обох відділів
        const people = [...sales, String(r.logistician_id ?? ""), ...ids(r.logistician_ids)].filter(Boolean);
        const withAuto = people.some((id) => !team.has(id));
        return !isCont || mine || withAuto;
    });
}

let fwReqFilter = "all";
function fwReqMine(r) {
    const me=String(currentStaff?.id||"");
    return !!me && [r.sales_id,...(r.sales_ids||[]),r.logistician_id,...(r.logistician_ids||[])].some(id=>String(id)===me);
}
function fwRequestMatch(r,key=fwReqFilter){
    if(key==="mine") return fwReqMine(r);
    if(key==="waiting") return r.status===STATUS_NEW;
    if(key==="fresh") return requestColor(r)==="fresh";
    if(key==="overdue") return requestColor(r)==="red";
    if(key==="quoted") return r.status===STATUS_QUOTE;
    if(key==="work") return r.status===STATUS_CHOSEN;
    if(key==="done") return r.status==="Виконано";
    return true;
}
function fwRenderRequestHeader(){
    const tab=document.getElementById("fwRequestTabs"), kpi=document.getElementById("fwRequestMetrics");
    if(!tab||!kpi)return;
    const list=requestsCache.filter(r=>isArchived(r)===showArchive);
    const count=k=>list.filter(r=>fwRequestMatch(r,k)).length;
    const times=list.filter(r=>r.answered_at&&r.created_at).map(r=>(Date.parse(r.answered_at)-Date.parse(r.created_at))/60000).filter(n=>Number.isFinite(n)&&n>=0);
    const avg=times.length?formatDuration(Math.round(times.reduce((a,b)=>a+b,0)/times.length)):"—";
    kpi.innerHTML = showArchive ? "" : [[count("waiting"),"Чекають відповіді","bx-time-five","waiting"],[count("quoted"),"Є відповідь","bx-message-check","quoted"],[count("work"),"В роботі","bx-briefcase","work"],[avg,"Середній час відповіді","bx-timer",""]].map(([n,t,icon,k])=>`<div class="fw-stat${k?" fw-stat-go":""}"${k?` data-kpi="${k}" role="button" tabindex="0" title="Показати ці запити"`:""}><span class="fw-kpi-label">${escapeHtml(t)}</span><span class="fw-kpi-icon" aria-hidden="true"><i class="bx ${icon}"></i></span><strong>${escapeHtml(n)}</strong></div>`).join("");
    tab.innerHTML = showArchive ? "" : [["all","Усі"],["mine","Мої"],["waiting","Чекають відповіді"],["fresh","Нові"],["overdue","Прострочені"],["quoted","Є відповідь"],["work","В роботі"],["done","Виконано"]].map(([k,t])=>`<button type="button" data-fw-filter="${k}" class="fw-tab ${fwReqFilter===k?"active":""}" aria-pressed="${fwReqFilter===k}">${t}<span>${count(k)}</span></button>`).join("");
    kpi.querySelectorAll("[data-kpi]").forEach(b=>{const go=()=>{fwReqFilter=b.dataset.kpi;renderRequests();};b.addEventListener("click",go);b.addEventListener("keydown",e=>{if(e.key==="Enter"||e.key===" "){e.preventDefault();go();}});});
    tab.querySelectorAll("[data-fw-filter]").forEach(b=>b.addEventListener("click",()=>{fwReqFilter=b.dataset.fwFilter;renderRequests();}));
}
// Перехід з показника на головній («Прострочені» тощо): показуємо саме ці записи, без інших фільтрів
window.furaSetReqFilter = (k) => {
    if (!["all", "mine", "waiting", "fresh", "overdue", "quoted", "work", "done"].includes(k)) return;
    try { sessionStorage.removeItem("fura_test_reqf"); } catch (e) { /* */ }
    restoreReqView();
    showArchive = false; fwReqFilter = k; activeFilters = {};
    if (searchInput) searchInput.value = "";
    try { updateFilterIcons(); } catch (e) { /* */ }
    renderRequests();
};
let reqfTaken = false;
function takeReqFilter() {
    if (reqfTaken) return;
    reqfTaken = true;
    let k = null;
    try { k = sessionStorage.getItem("fura_test_reqf") || new URLSearchParams(location.search).get("f"); } catch (e) { /* */ }
    if (k) window.furaSetReqFilter(k);
}
function renderRequests() {
    takeReqFilter();
    fwRenderRequestHeader();
    saveReqView();
    const query = (searchInput?.value || "").trim().toLowerCase();

    let rows = requestsCache.filter((r) => {
        if (isArchived(r) !== showArchive) return false;
        if (!showArchive && !fwRequestMatch(r)) return false;
        if (!query) return true;
        const haystack = [
            r.req_no ? `№${r.req_no} № ${r.req_no} #${r.req_no} ${r.req_no}` : "",
            r.client,
            r.request_type,
            r.cargo,
            r.transport_type,
            r.weight,
            r.load_country,
            r.load_address,
            r.unload_country,
            r.unload_address,
            r.customs_export,
            r.customs_export_country,
            r.customs_import_country,
            (r.packaging || []).map((p) => p.type).join(" "),
            r.border_crossing,
            r.customs_import,
            r.status,
            r.sales,
            r.logistician,
            r.notes,
            r.logist_notes,
            ...getOffers(r).map((o) => `${o.price} ${o.currency} ${o.comment}`),
            formatDesiredDate(r.desired_date, r.desired_date_to),
            formatCreatedAt(r.created_at),
        ]
            .join(" ")
            .toLowerCase();
        return haystack.includes(query);
    });

    // Фільтри по колонках
    rows = rows.filter((r) =>
        Object.entries(activeFilters).every(([col, selected]) =>
            rowMatches(r, col, selected),
        ),
    );

    rows.sort((a, b) => {
        let result;
        if (sortColumn === "status") {
            result = statusOrder(a.status) - statusOrder(b.status);
        } else if (sortColumn === "request_type") {
            result = typeOrder(a.request_type) - typeOrder(b.request_type);
        } else if (
            sortColumn === "created_at" ||
            sortColumn === "desired_date"
        ) {
            // Порожні дати завжди в кінці списку
            const va = a[sortColumn] || "";
            const vb = b[sortColumn] || "";
            if (!va && vb) return 1;
            if (va && !vb) return -1;
            result = va < vb ? -1 : va > vb ? 1 : 0;
        } else {
            result = String(a[sortColumn] || "").localeCompare(
                String(b[sortColumn] || ""),
                "uk",
                { numeric: true },
            );
        }
        return sortAscending ? result : -result;
    });

    updateSortIcons();
    updateCountBar(rows.length, requestsCache.filter((r) => isArchived(r) === showArchive).length);

    if (rows.length === 0) {
        tableBody.innerHTML = `<tr><td colspan="11" class="empty-row">${
            requestsCache.length
                ? "Записи не знайдені за заданими критеріями"
                : showArchive ? "В архіві поки порожньо — сюди потрапляють запити, які Sales скасував" : "Запитів ще немає"
        }</td></tr>`;
        return;
    }

    tableBody.innerHTML = "";
    rows.forEach((r, index) => {
        const state = requestState(r);
        const tr = document.createElement("tr");
        tr.className = `clickable-row req-${state} rq-c-${requestColor(r)}${lastOpenedRequestId && String(r.id) === lastOpenedRequestId ? " req-last" : ""}`;
        tr.dataset.reqId = r.id;
        tr.title = "Натисніть, щоб відкрити картку запиту";

        const newBadge =
            state === "new" ? `<span class="new-badge">Новий</span>` : "";

        tr.innerHTML = `
            <td class="cell-num">${r.req_no ? `<span class="req-no" title="Номер запиту — постійний">№ ${r.req_no}</span>` : index + 1}</td>
            <td class="cell-client">${newBadge}<strong>${escapeHtml(r.client) || "—"}</strong></td>
            <td>${typeBadge(r.request_type)}</td>
            <td class="cell-country">${placeCell(r.load_country, r.load_address, r.extra_loads)}</td>
            <td class="cell-country">${placeCell(r.unload_country, r.unload_address, r.extra_unloads)}</td>
            <td>${statusBadge(r.status, state)}${refusalLine(r, true)}</td>
            <td class="cell-date">${formatDesiredDate(r.desired_date, r.desired_date_to) || "—"}</td>
            <td class="cell-person">${escapeHtml(r.sales) || "—"}</td>
            <td class="cell-person cell-logists">${logistListHtml(r)}</td>
            <td class="cell-date">
                <div>${formatDateTime(r.created_at) || "—"}</div>
                ${timerHtml(r, state)}
            </td>
            <td class="cell-actions">
                ${isArchived(r) ? `<button class="btn-icon btn-icon-answer" data-action="restore" title="Повернути з архіву в роботу"><i class='bx bx-undo'></i></button>` : `<button class="btn-icon btn-icon-answer" data-action="answer" title="Відповідь логіста"><i class='bx bx-dollar-circle'></i></button>`}
                <button class="btn-icon btn-icon-edit" data-action="edit" title="Редагувати"><i class='bx bx-edit'></i></button>
                <button class="btn-icon text-danger" data-action="delete" title="Видалити"><i class='bx bx-trash'></i></button>
            </td>
        `;

        // Клік по рядку — картка запиту; кнопки — редагування / видалення
        tr.addEventListener("click", (e) => {
            const btn = e.target.closest("button[data-action]");
            if (btn && btn.dataset.action === "delete") {
                deleteRequest(r.id);
                return;
            }
            if (btn && btn.dataset.action === "edit") {
                openRequestModal(r);
                return;
            }
            if (btn && btn.dataset.action === "restore") {
                restoreRequest(r.id);
                return;
            }
            if (btn && btn.dataset.action === "answer") {
                openAnswerModal(r.id);
                return;
            }
            openRequestCard(r.id);
        });

        tableBody.appendChild(tr);
    });
}

function updateCountBar(shown, total) {
    const bar = document.getElementById("requestsCountBar");
    if (!bar) return;

    let text;
    if (total === 0) text = showArchive ? "Архів порожній" : "Запитів немає";
    else if (shown === total) text = `Запитів: ${total}`;
    else text = `Показано: ${shown} з ${total}`;

    const hasFilters = Object.keys(activeFilters).length > 0 || fwReqFilter !== "all";

    // Скільки зараз нових і прострочених — щоб логіст одразу бачив
    const counts = { fresh: 0, red: 0, green: 0, gold: 0, done: 0, other: 0, archive: 0 };
    requestsCache.forEach((r) => {
        if (isArchived(r)) return counts.archive++;
        counts[requestColor(r)]++;
    });
    paintArchiveBtn(counts.archive);

    bar.innerHTML =
        `<span>${escapeHtml(text)}</span>` +
        (hasFilters
            ? ` <a class="reset-filters-link" id="resetFiltersLink"><i class='bx bx-x'></i> Скинути фільтри</a>`
            : "") +
        `<span class="req-legend">
${showArchive ? `<span class="legend-item"><span class="legend-dot dot-archive"></span>Скасовані Sales (відмова): ${counts.archive}</span>` : `
            <span class="legend-item"><span class="legend-dot dot-fresh"></span>Нові: ${counts.fresh}</span>
            <span class="legend-item" title="Понад 2 год без відповіді"><span class="legend-dot dot-red"></span>Прострочені: ${counts.red}</span>
            <span class="legend-item" title="Логіст дав прорахунок — чекаємо Sales"><span class="legend-dot dot-green"></span>Є прорахунок: ${counts.green}</span>
            <span class="legend-item"><span class="legend-dot dot-gold"></span>В роботі: ${counts.gold}</span>
            <span class="legend-item"><span class="legend-dot dot-done"></span>Виконано: ${counts.done}</span>
            ${counts.other ? `<span class="legend-item"><span class="legend-dot dot-other"></span>Інші: ${counts.other}</span>` : ""}`}
        </span>`;

    const resetLink = document.getElementById("resetFiltersLink");
    if (resetLink) resetLink.addEventListener("click", resetAllFilters);
}

/* ================================================================= *
 * 6. СОРТУВАННЯ ЗА КЛІКОМ ПО ЗАГОЛОВКУ                               *
 * ================================================================= */

document.querySelectorAll(".requests-table .sortable").forEach((el) => {
    el.addEventListener("click", () => {
        const col = el.dataset.sort;
        if (sortColumn === col) {
            sortAscending = !sortAscending;
        } else {
            sortColumn = col;
            sortAscending = true;
        }
        renderRequests();
    });
});

function updateSortIcons() {
    document.querySelectorAll(".requests-table .sortable").forEach((el) => {
        const icon = el.querySelector(".sort-icon");
        if (!icon) return;
        icon.classList.remove("bx-chevron-up", "bx-chevron-down");
        el.classList.toggle("sorted", el.dataset.sort === sortColumn);
        if (el.dataset.sort === sortColumn) {
            icon.classList.add(
                sortAscending ? "bx-chevron-up" : "bx-chevron-down",
            );
        }
    });
}

/* ================================================================= *
 * 6.1 ФІЛЬТРИ ПО КОЛОНКАХ (як у перевізниках)                        *
 * ================================================================= */

const EMPTY_LABEL = "(порожньо)";
let activeFilters = {}; // { колонка: Set(обрані значення) }
let activeFilterColumn = null;

// Пам'ять фільтрів: після оновлення сторінки фільтри, пошук і сортування ті самі
const REQ_VIEW_KEY = "fura_requests_view";
let reqViewRestored = false;
function saveReqView() {
    if (!reqViewRestored) return;
    try {
        localStorage.setItem(REQ_VIEW_KEY, JSON.stringify({
            search: searchInput?.value || "",
            filters: Object.fromEntries(Object.entries(activeFilters).map(([k, v]) => [k, [...v]])),
            sortCol: sortColumn,
            sortAsc: sortAscending,
        }));
    } catch (e) { /* без пам'яті */ }
}
function restoreReqView() {
    if (reqViewRestored) return;
    reqViewRestored = true;
    let v = null;
    try { v = JSON.parse(localStorage.getItem(REQ_VIEW_KEY) || "null"); } catch (e) { /* немає */ }
    if (!v) return;
    if (searchInput && v.search) searchInput.value = v.search;
    if (v.filters && typeof v.filters === "object") {
        activeFilters = {};
        Object.entries(v.filters).forEach(([k, arr]) => { if (Array.isArray(arr)) activeFilters[k] = new Set(arr); });
    }
    if (v.sortCol) { sortColumn = v.sortCol; sortAscending = !!v.sortAsc; }
    try { updateFilterIcons(); } catch (e) { /* ще немає заголовків */ }
}

// Значення клітинки так, як його бачить користувач у таблиці
function filterValue(r, col) {
    let v;
    if (col === "desired_date") {
        v = formatDesiredDate(r.desired_date, r.desired_date_to);
    } else if (col === "created_at") {
        v = formatCreatedAt(r.created_at);
    } else {
        v = r[col] ? String(r[col]).trim() : "";
    }
    return v || EMPTY_LABEL;
}

// Колонки, де в одній клітинці кілька людей («Галач Наталя, Мокейчук Роман») —
// у фільтрі кожна людина окремо, рядок підходить, якщо там є хоч одна з обраних
const MULTI_NAME_COLS = new Set(["logistician", "sales"]);
function filterValues(r, col) {
    if (!MULTI_NAME_COLS.has(col)) return [filterValue(r, col)];
    const names = String(r[col] || "")
        .split(/[,;]/)
        .map((x) => x.trim())
        .filter(Boolean);
    return names.length ? [...new Set(names)] : [EMPTY_LABEL];
}
const rowMatches = (r, col, selected) => filterValues(r, col).some((v) => selected.has(v));

// Ключ для сортування варіантів у списку фільтра
function filterSortKey(r, col) {
    if (col === "desired_date" || col === "created_at") return r[col] || "";
    if (col === "status") return String(statusOrder(r.status)).padStart(3, "0");
    if (col === "request_type")
        return String(typeOrder(r.request_type)).padStart(3, "0");
    return filterValue(r, col);
}

// Додаємо зелену іконку фільтра біля кожного заголовка з сортуванням
function buildFilterIcons() {
    document
        .querySelectorAll(".requests-table th .sortable")
        .forEach((span) => {
            const th = span.parentElement;
            const wrapper = document.createElement("div");
            wrapper.className = "th-content";
            th.insertBefore(wrapper, span);
            wrapper.appendChild(span);

            const label = span.textContent.trim();
            span.setAttribute("role", "button");
            span.tabIndex = 0;
            span.title = "Сортувати: " + label;
            span.addEventListener("keydown", (e) => {
                if (e.key === "Enter" || e.key === " ") { e.preventDefault(); span.click(); }
            });
            const icon = document.createElement("button");
            icon.type = "button";
            icon.className = "filter-icon";
            icon.innerHTML = '<i class="bx bx-filter-alt" aria-hidden="true"></i>';
            icon.dataset.filter = span.dataset.sort;
            icon.dataset.label = label;
            icon.title = "Фільтр: " + label;
            icon.setAttribute("aria-label", icon.title);
            icon.setAttribute("aria-controls", "columnFilterDropdown");
            icon.setAttribute("aria-expanded", "false");
            icon.addEventListener("click", (e) =>
                openColumnFilter(e, span.dataset.sort),
            );
            wrapper.appendChild(icon);
        });
}

function updateFilterIcons() {
    setTimeout(() => window.furaReqFiltersPaint?.(), 0);
    document
        .querySelectorAll(".requests-table .filter-icon")
        .forEach((icon) => {
            const active = Boolean(activeFilters[icon.dataset.filter]);
            icon.classList.toggle("filter-active", active);
            icon.closest(".th-content")?.classList.toggle("has-filter", active);
        });
}

function openColumnFilter(event, col) {
    event.stopPropagation();
    activeFilterColumn = col;

    const dropdown = document.getElementById("columnFilterDropdown");
    const optionsBox = document.getElementById("columnFilterOptions");
    document.getElementById("columnFilterSearch").value = "";

    // Унікальні значення колонки
    const unique = new Map(); // label → sortKey
    requestsCache.forEach((r) => {
        filterValues(r, col).forEach((label) => {
            if (!unique.has(label)) unique.set(label, MULTI_NAME_COLS.has(col) ? label : filterSortKey(r, col));
        });
    });

    // Sales / логісти: показуємо ВСІХ працюючих співробітників з цією роллю — навіть тих, у кого зараз немає запитів
    if (MULTI_NAME_COLS.has(col)) {
        const roles = col === "sales" ? ["sales", "head"] : ["logist", "head"];
        staffCache
            .filter((s) => s.active !== false && hasRole(s, roles) && s.full_name)
            .forEach((s) => { if (!unique.has(s.full_name)) unique.set(s.full_name, s.full_name); });
    }
    // скільки запитів у кожного (з урахуванням інших фільтрів не рахуємо — просто всього в списку)
    const counts = new Map();
    if (MULTI_NAME_COLS.has(col)) requestsCache.forEach((r) => filterValues(r, col).forEach((v) => counts.set(v, (counts.get(v) || 0) + 1)));

    const options = Array.from(unique.entries()).sort((a, b) => {
        if (a[0] === EMPTY_LABEL) return 1;
        if (b[0] === EMPTY_LABEL) return -1;
        return String(a[1]).localeCompare(String(b[1]), "uk", {
            numeric: true,
        });
    });

    const current = activeFilters[col];
    optionsBox.innerHTML = options
        .map(([label]) => {
            const checked = !current || current.has(label) ? "checked" : "";
            return `
            <label class="filter-option-item">
                <input type="checkbox" value="${escapeHtml(label)}" ${checked}>
                <span>${escapeHtml(label)}${MULTI_NAME_COLS.has(col) ? ` <small style="color:#9ca3af">(${counts.get(label) || 0})</small>` : ""}</span>
            </label>`;
        })
        .join("");

    document.getElementById("selectAllLink").textContent =
        `Вибрати всі (${options.length})`;

    const trigger = event.currentTarget;
    document.querySelectorAll(".requests-table .filter-icon[aria-expanded='true']").forEach(b=>b.setAttribute("aria-expanded","false"));
    trigger.setAttribute("aria-expanded","true");
    document.getElementById("fwColumnFilterTitle").textContent = "Фільтр: " + (trigger.dataset.label || "");
    const width = Math.min(320, window.innerWidth - 16);
    dropdown.style.width = width + "px";
    dropdown.style.display = "block";
    const rect = trigger.getBoundingClientRect();
    const left = Math.max(8, Math.min(rect.left, window.innerWidth - width - 8));
    const height = dropdown.getBoundingClientRect().height;
    const top = Math.max(8, Math.min(rect.bottom + 6, window.innerHeight - height - 8));
    dropdown.style.top = top + "px";
    dropdown.style.left = left + "px";

    updateFilterCountText();
}

function getCheckedValues() {
    return Array.from(
        document.querySelectorAll(
            "#columnFilterOptions input[type='checkbox']",
        ),
    )
        .filter((cb) => cb.checked)
        .map((cb) => cb.value);
}

function updateFilterCountText() {
    const selected = new Set(getCheckedValues());
    const count = requestsCache.filter((r) =>
        rowMatches(r, activeFilterColumn, selected),
    ).length;
    document.getElementById("filterShownCount").textContent =
        `Показується рядків: ${count}`;
}

function setAllVisibleOptions(checked) {
    document
        .querySelectorAll("#columnFilterOptions .filter-option-item")
        .forEach((label) => {
            if (label.style.display !== "none") {
                label.querySelector("input").checked = checked;
            }
        });
    updateFilterCountText();
}

function closeColumnFilter() {
    document.getElementById("columnFilterDropdown").style.display = "none";
    document.querySelectorAll(".requests-table .filter-icon[aria-expanded='true']").forEach(b=>b.setAttribute("aria-expanded","false"));
    activeFilterColumn = null;
}
document.addEventListener("keydown", (e) => {
    if (e.key !== "Escape" || document.getElementById("columnFilterDropdown").style.display !== "block") return;
    const trigger = document.querySelector(".requests-table .filter-icon[aria-expanded='true']");
    closeColumnFilter();
    trigger?.focus();
    e.stopPropagation();
}, true);
window.addEventListener("resize", () => {
    if (document.getElementById("columnFilterDropdown").style.display === "block") closeColumnFilter();
});

function applyColumnFilter() {
    if (!activeFilterColumn) return;

    const all = document.querySelectorAll(
        "#columnFilterOptions input[type='checkbox']",
    ).length;
    const selected = getCheckedValues();

    // Обрано все — значить фільтра немає
    if (selected.length === all) {
        delete activeFilters[activeFilterColumn];
    } else {
        activeFilters[activeFilterColumn] = new Set(selected);
    }

    closeColumnFilter();
    updateFilterIcons();
    renderRequests();
}

function resetAllFilters() {
    fwReqFilter = "all";
    activeFilters = {};
    updateFilterIcons();
    renderRequests();
}

// Події випадаючого вікна фільтра
document
    .getElementById("selectAllLink")
    .addEventListener("click", () => setAllVisibleOptions(true));
document
    .getElementById("clearAllLink")
    .addEventListener("click", () => setAllVisibleOptions(false));
document
    .getElementById("cancelColumnFilterBtn")
    .addEventListener("click", closeColumnFilter);
document
    .getElementById("applyColumnFilterBtn")
    .addEventListener("click", applyColumnFilter);
document
    .getElementById("columnFilterOptions")
    .addEventListener("change", updateFilterCountText);
document.getElementById("columnFilterSearch").addEventListener("input", (e) => {
    const q = e.target.value.toLowerCase();
    document
        .querySelectorAll("#columnFilterOptions .filter-option-item")
        .forEach((label) => {
            label.style.display = label.textContent.toLowerCase().includes(q)
                ? "flex"
                : "none";
        });
});

// Клік будь-де поза вікном — закриваємо його
document.addEventListener("click", () => {
    if (
        document.getElementById("columnFilterDropdown").style.display ===
        "block"
    ) {
        closeColumnFilter();
    }
});

/* ================================================================= *
 * 7. БАЖАНА ДАТА: ОДНА ДАТА АБО ПЕРІОД                               *
 * ================================================================= */

function updateDateRangeUI() {
    const isRange = dateRangeCheckbox.checked;
    dateToInput.style.display = isRange ? "" : "none";
    dateRangeDash.style.display = isRange ? "" : "none";
    if (!isRange) dateToInput.value = "";
    // "До" не може бути раніше за "від"
    dateToInput.min = dateFromInput.value || "";
}

dateRangeCheckbox.addEventListener("change", updateDateRangeUI);
dateFromInput.addEventListener("change", () => {
    dateToInput.min = dateFromInput.value || "";
    if (dateToInput.value && dateToInput.value < dateFromInput.value) {
        dateToInput.value = dateFromInput.value;
    }
});

/* ================================================================= *
 * 8. МОДАЛКА: ДОДАТИ / РЕДАГУВАТИ                                    *
 * ================================================================= */

function fillSelects() {
    const countryOptions =
        `<option value="">Оберіть країну...</option>` +
        REQUEST_COUNTRIES.map(
            (c) => `<option value="${escapeHtml(c)}">${escapeHtml(c)}</option>`,
        ).join("");

    document.getElementById("req_load_country").innerHTML = countryOptions;
    document.getElementById("req_unload_country").innerHTML = countryOptions;
    document.getElementById("req_customs_export_country").innerHTML = countryOptions;
    document.getElementById("req_customs_import_country").innerHTML = countryOptions;

    document.getElementById("req_refusal_reason").innerHTML =
        `<option value="">— оберіть причину —</option>` +
        REFUSAL_REASONS.map((x) => `<option value="${escapeHtml(x.value)}">${x.icon} ${escapeHtml(x.value)}</option>`).join("");
    document.getElementById("req_status").addEventListener("change", toggleRefusalField);

    document.getElementById("req_status").innerHTML = REQUEST_STATUSES.map(
        (s) =>
            `<option value="${escapeHtml(s.value)}">${escapeHtml(s.value)}</option>`,
    ).join("");

    document.getElementById("transportTypesList").innerHTML =
        TRANSPORT_TYPES.map(
            (t) => `<option value="${escapeHtml(t)}"></option>`,
        ).join("");

    document.getElementById("borderCrossingsList").innerHTML =
        BORDER_CROSSINGS.map(
            (b) => `<option value="${escapeHtml(b)}"></option>`,
        ).join("");
}

function setVal(id, val) {
    const el = document.getElementById(id);
    if (el) el.value = val === 0 ? "0" : val || "";
}

/* ---------- Пакування (кілька рядків) ---------- */
const packRowsBox = document.getElementById("req_pack_rows");

function packSelectHtml(selected) {
    const known = PACKAGING_GROUPS.some((g) => g.items.includes(selected));
    return `<select class="pack-type">
        <option value="">Виберіть...</option>
        ${PACKAGING_GROUPS.map(
            (g) => `<optgroup label="${escapeHtml(g.group)}">${g.items
                .map((i) => `<option value="${escapeHtml(i)}"${i === selected ? " selected" : ""}>${escapeHtml(i)}</option>`)
                .join("")}</optgroup>`,
        ).join("")}
        ${selected && !known ? `<option value="${escapeHtml(selected)}" selected>${escapeHtml(selected)}</option>` : ""}
    </select>`;
}

function addPackRow(type = "", qty = "") {
    const row = document.createElement("div");
    row.className = "pack-row";
    row.innerHTML = `
        ${packSelectHtml(type)}
        <input type="number" class="pack-qty" min="1" step="1" placeholder="1" value="${escapeHtml(qty)}" />
        <span class="pack-unit">шт</span>
        <button type="button" class="pack-del" title="Прибрати"><i class='bx bx-x'></i></button>`;
    row.querySelector(".pack-del").addEventListener("click", () => {
        row.remove();
        if (!packRowsBox.children.length) addPackRow();
    });
    packRowsBox.appendChild(row);
}

function renderPackRows(list) {
    packRowsBox.innerHTML = "";
    (Array.isArray(list) && list.length ? list : [{}]).forEach((p) => addPackRow(p.type || "", p.qty ?? ""));
}

function readPackRows() {
    return [...packRowsBox.querySelectorAll(".pack-row")]
        .map((row) => ({
            type: row.querySelector(".pack-type").value,
            qty: Number(row.querySelector(".pack-qty").value) || null,
        }))
        .filter((p) => p.type);
}

document.getElementById("reqPackAddBtn").addEventListener("click", () => addPackRow());

/* ---------- Додаткові точки маршруту (кнопка «+») ---------- */
const EXTRA_KINDS = {
    loads: { col: "extra_loads", title: "Завантаження", ph: "Місто / адреса завантаження" },
    unloads: { col: "extra_unloads", title: "Розвантаження", ph: "Місто / адреса розвантаження" },
    customs_export: { col: "extra_customs_export", title: "Замитнення", ph: "Місто / село / індекс митниці" },
    customs_import: { col: "extra_customs_import", title: "Розмитнення", ph: "Місто / село / індекс митниці" },
};

function addExtraRow(kind, p = {}) {
    const box = document.getElementById(`req_extra_${kind}`);
    const cfg = EXTRA_KINDS[kind];
    const row = document.createElement("div");
    row.className = "extra-point";
    const countries =
        `<option value="">Оберіть країну...</option>` +
        REQUEST_COUNTRIES.map((c) => `<option value="${escapeHtml(c)}">${escapeHtml(c)}</option>`).join("");
    row.innerHTML = `
        <div class="extra-point-head"><span></span>
            <button type="button" class="pack-del" title="Прибрати">×</button></div>
        <div class="customs-inputs">
            <select class="xp-country">${countries}</select>
            <input type="text" class="xp-address" placeholder="${escapeHtml(cfg.ph)}" />
        </div>`;
    box.appendChild(row);
    row.querySelector(".xp-country").value = p.country || "";
    row.querySelector(".xp-address").value = p.address || "";
    row.querySelector(".pack-del").addEventListener("click", () => {
        row.remove();
        numberExtraRows(kind);
    });
    if (window.furaAddressSuggest) {
        window.furaAddressSuggest(row.querySelector(".xp-address"), {
            countrySelect: row.querySelector(".xp-country"),
            mode: "full",
        });
    }
    numberExtraRows(kind);
    return row;
}

function numberExtraRows(kind) {
    const cfg = EXTRA_KINDS[kind];
    document.querySelectorAll(`#req_extra_${kind} .extra-point`).forEach((row, i) => {
        row.querySelector(".extra-point-head span").textContent = `${cfg.title} ${i + 2}`;
    });
}

function renderExtraRows(request) {
    Object.keys(EXTRA_KINDS).forEach((kind) => {
        document.getElementById(`req_extra_${kind}`).innerHTML = "";
        const list = request?.[EXTRA_KINDS[kind].col];
        (Array.isArray(list) ? list : []).forEach((p) => addExtraRow(kind, p));
    });
}

function readExtraRows(kind) {
    return [...document.querySelectorAll(`#req_extra_${kind} .extra-point`)]
        .map((row) => ({
            country: row.querySelector(".xp-country").value || null,
            address: row.querySelector(".xp-address").value.trim() || null,
        }))
        .filter((p) => p.country || p.address);
}

// Додаємо колонки в запис лише коли є що зберегти (або було раніше),
// щоб форма працювала і до запуску requests_points.sql
function extraFieldsFor(existing) {
    const out = {};
    Object.keys(EXTRA_KINDS).forEach((kind) => {
        const col = EXTRA_KINDS[kind].col;
        const list = readExtraRows(kind);
        if (list.length || (Array.isArray(existing?.[col]) && existing[col].length)) out[col] = list;
    });
    return out;
}

function extraPointsHtml(list) {
    return (Array.isArray(list) ? list : [])
        .map((p) => `<div class="extra-point-card">${locationCell(p.country, p.address)}</div>`)
        .join("");
}

document.querySelectorAll("[data-xadd]").forEach((btn) =>
    btn.addEventListener("click", () => addExtraRow(btn.dataset.xadd).querySelector(".xp-country").focus()),
);

/* ---------- Як можуть вантажити ---------- */
function renderLoadingChips(selected) {
    const sel = new Set(selected || []);
    document.getElementById("req_loading_types").innerHTML = LOADING_TYPES.map(
        (t) => `<label class="loading-chip"><input type="checkbox" value="${escapeHtml(t)}"${sel.has(t) ? " checked" : ""} /> ${escapeHtml(t)}</label>`,
    ).join("");
}
const readLoadingChips = () =>
    [...document.querySelectorAll("#req_loading_types input:checked")].map((i) => i.value);

/* ---------- Температура для РЕФ ---------- */
function updateTempVisibility() {
    document.getElementById("reqTempGroup").hidden = !isRef(document.getElementById("req_transport_type").value);
}

/* ---------- Тип транспорту: кілька типів причепів ---------- */
// Основні типи — кнопками; решта типів з реєстру перевізників — у списку «+ інший тип»
let registryTrailerTypes = [];
async function loadRegistryTrailerTypes() {
    try {
        const cached = JSON.parse(sessionStorage.getItem("fura_trailer_types") || "null");
        if (Array.isArray(cached) && cached.length) return (registryTrailerTypes = cached);
    } catch {
        /* немає пам'яті браузера */
    }
    const set = new Set();
    for (let from = 0; from < 50000; from += 1000) {
        const { data, error } = await sbClient.from("carriers").select("trailer_type").not("trailer_type", "is", null).range(from, from + 999);
        if (error || !data?.length) break;
        data.forEach((r) =>
            String(r.trailer_type)
                .split(/[;,]/)
                .map((t) => t.replace(/\(.*?\)/g, "").trim().toUpperCase())
                .filter((t) => t && t.length < 40)
                .forEach((t) => set.add(t)),
        );
        if (data.length < 1000) break;
    }
    registryTrailerTypes = [...set].sort((a, b) => a.localeCompare(b, "uk"));
    try {
        sessionStorage.setItem("fura_trailer_types", JSON.stringify(registryTrailerTypes));
    } catch {
        /* не страшно */
    }
    return registryTrailerTypes;
}

const splitTypes = (v) =>
    String(v || "")
        .split(/[;,]/)
        .map((t) => t.trim().toUpperCase())
        .filter(Boolean);

function renderTransportPicker() {
    const box = document.getElementById("req_transport_picker");
    const chosen = splitTypes(document.getElementById("req_transport_type").value);
    const main = [...new Set([...TRANSPORT_TYPES, ...chosen])];
    const others = registryTrailerTypes.filter((t) => !main.includes(t));
    box.innerHTML =
        main
            .map(
                (t) =>
                    `<label class="loading-chip"><input type="checkbox" value="${escapeHtml(t)}"${chosen.includes(t) ? " checked" : ""} /> ${escapeHtml(t)}</label>`,
            )
            .join("") +
        `<select class="transport-more" title="Інші типи з реєстру перевізників">
            <option value="">+ інший тип…</option>
            ${others.map((t) => `<option value="${escapeHtml(t)}">${escapeHtml(t)}</option>`).join("")}
            <option value="__own">✎ ввести свій…</option>
        </select>`;
}

function syncTransportValue() {
    const vals = [...document.querySelectorAll("#req_transport_picker input:checked")].map((i) => i.value);
    document.getElementById("req_transport_type").value = vals.join("; ");
    updateTempVisibility();
}

document.getElementById("req_transport_picker").addEventListener("change", (e) => {
    if (e.target.matches("select.transport-more")) {
        let v = e.target.value;
        if (v === "__own") v = (prompt("Тип причепу:") || "").trim().toUpperCase();
        if (v) {
            const cur = splitTypes(document.getElementById("req_transport_type").value);
            if (!cur.includes(v)) cur.push(v);
            document.getElementById("req_transport_type").value = cur.join("; ");
            renderTransportPicker();
            updateTempVisibility();
        } else e.target.value = "";
        return;
    }
    syncTransportValue();
});

/* ---------- Замитнення / розмитнення "по місцю" ---------- */
function updateCustomsHere(kind) {
    const here = document.getElementById(`req_customs_${kind}_here`).checked;
    ["_country", ""].forEach((suf) => {
        const el = document.getElementById(`req_customs_${kind}${suf}`);
        el.disabled = here;
        if (here) el.value = "";
    });
}
["export", "import"].forEach((kind) =>
    document.getElementById(`req_customs_${kind}_here`).addEventListener("change", () => updateCustomsHere(kind)),
);

const CUSTOMS_HERE = "По місцю";

function setCustoms(kind, country, place) {
    const here = place === CUSTOMS_HERE;
    document.getElementById(`req_customs_${kind}_here`).checked = here;
    setVal(`req_customs_${kind}_country`, here ? "" : country);
    setVal(`req_customs_${kind}`, here ? "" : place);
    updateCustomsHere(kind);
}

function customsText(country, place, kind) {
    if (place === CUSTOMS_HERE) return kind === "export" ? "По місцю завантаження" : "По місцю розвантаження";
    if (!country && !place) return "";
    return locationCell(country, place);
}

function openRequestModal(request = null) {
    requestForm.reset();

    setVal("requestId", request ? request.id : "");
    setVal("req_client", request?.client);
    setSelectedLead(
        request ? leadById(request.lead_id) || findLeadByName(request.client) : null,
    );
    clientBox.hidden = true;
    loadLeadsList(); // свіжий список лідів (раптом хтось щойно додав)
    renderTypePicker(request?.request_type || "");
    setVal("req_cargo", request?.cargo);
    setVal("req_transport_type", splitTypes(request?.transport_type).join("; "));
    renderTransportPicker();
    setVal("req_weight", request?.weight);
    setVal("req_load_country", request?.load_country);
    setVal("req_load_address", request?.load_address);
    setVal("req_unload_country", request?.unload_country);
    setVal("req_unload_address", request?.unload_address);
    setCustoms("export", request?.customs_export_country, request?.customs_export);
    setVal("req_border_crossing", request?.border_crossing);
    setCustoms("import", request?.customs_import_country, request?.customs_import);
    setVal("req_status", request?.status || REQUEST_STATUSES[0].value);
    // Статус змінюється сам (запит → відповідь → в роботі). У формі — лише при редагуванні
    document.getElementById("reqStatusGroup").hidden = !request;
    setVal("req_refusal_reason", request?.refusal_reason || "");
    toggleRefusalField();
    renderPackRows(request?.packaging);
    renderExtraRows(request);
    renderLoadingChips(request?.loading_types);
    setVal("req_trucks_count", request?.trucks_count);
    setVal("req_trucks_period", request?.trucks_period);
    setVal("req_temp_from", request?.temp_from ?? "");
    setVal("req_temp_to", request?.temp_to ?? "");
    updateTempVisibility();
    // Sales: для нового запиту — той, хто зараз увійшов (якщо він Sales/Керівник)
    const defaultSalesId =
        !request && currentStaff && hasRole(currentStaff, ["sales", "head"])
            ? currentStaff.id
            : null;
    fillStaffSelect(
        "req_sales",
        ["sales", "head"],
        request ? request.sales_id : defaultSalesId,
        request && !request.sales_id ? request.sales : null,
    );
    window.furaCoSales?.mount("req_sales", staffCache, request?.sales_ids || []);
    fillLogistPicker(
        logistIdsOf(request),
        request && !logistIdsOf(request).length ? request.logistician : null,
    );
    setVal("req_notes", request?.notes);

    const from = request?.desired_date
        ? String(request.desired_date).slice(0, 10)
        : "";
    const to = request?.desired_date_to
        ? String(request.desired_date_to).slice(0, 10)
        : "";
    dateFromInput.value = from;
    dateRangeCheckbox.checked = Boolean(to && to !== from);
    dateToInput.value = dateRangeCheckbox.checked ? to : "";
    updateDateRangeUI();

    document.getElementById("requestModalTitle").textContent = request
        ? "Редагувати запит"
        : "Додати запит";

    modalOverlay.classList.add("active");
}

function closeRequestModal() {
    modalOverlay.classList.remove("active");
}

document
    .getElementById("openRequestModalBtn")
    .addEventListener("click", () => openRequestModal());
document
    .getElementById("closeRequestModalBtn")
    .addEventListener("click", closeRequestModal);
document
    .getElementById("cancelRequestBtn")
    .addEventListener("click", closeRequestModal);
modalOverlay.addEventListener("click", (e) => {
    if (e.target === modalOverlay) closeRequestModal();
});

requestForm.addEventListener("submit", (ev) => window.FuraRules.busySubmit(ev, async (e) => {
    e.preventDefault();

    const getValue = (id) => {
        const el = document.getElementById(id);
        return el && el.value.trim() !== "" ? el.value.trim() : null;
    };

    const dateFrom = getValue("req_desired_date");
    let dateTo = dateRangeCheckbox.checked
        ? getValue("req_desired_date_to")
        : null;

    if (dateTo && !dateFrom) {
        alert("Вкажіть початкову дату періоду.");
        return;
    }
    if (dateTo && dateTo < dateFrom) {
        alert("Кінцева дата не може бути раніше за початкову.");
        return;
    }
    if (dateTo === dateFrom) dateTo = null;

    const requestType =
        document.querySelector("input[name='req_type']:checked")?.value || null;
    if (!requestType) {
        alert("Оберіть тип запиту: Прорахунок чи Пошук авто.");
        return;
    }

    // Клієнт має бути в Лідах
    const clientName = getValue("req_client");
    let lead = leadById(selectedLeadId) || findLeadByName(clientName);
    // Клієнт колеги-Sales може бути не видно у списку — тоді беремо його з самого запиту або знаходимо в базі
    const editing = document.getElementById("requestId").value
        ? requestsCache.find((x) => String(x.id) === String(document.getElementById("requestId").value))
        : null;
    if (!lead && editing?.lead_id && normName(editing.client) === normName(clientName))
        lead = { id: editing.lead_id, name: editing.client };
    if (!lead && clientName) {
        const { data } = await sbClient.rpc("lead_find_duplicate", { p_edrpou: null, p_name: clientName, p_exclude: null });
        const d = Array.isArray(data) ? data[0] : null;
        if (d) lead = { id: d.id, name: d.name };
    }
    if (!lead) {
        if (
            !confirm(
                `Клієнта «${clientName}» немає в Лідах.\n\nСтворити нового ліда і зберегти запит?\n(Контакти клієнта можна буде дописати в розділі «Ліди».)`,
            )
        )
            return;
        lead = await createLeadQuick(clientName);
        if (!lead) return;
    }

    const salesPick = readStaffSelect("req_sales");
    const logistPick = readLogistPicker();
    const existing = document.getElementById("requestId").value
        ? requestsCache.find(
              (x) =>
                  String(x.id) ===
                  String(document.getElementById("requestId").value),
          )
        : null;
    const logistFields = logistFieldsFor(existing, logistPick);

    const payload = {
        client: lead.name,
        lead_id: lead.id,
        request_type: requestType,
        cargo: getValue("req_cargo"),
        transport_type: getValue("req_transport_type"),
        weight: getValue("req_weight"),
        load_country: getValue("req_load_country"),
        load_address: getValue("req_load_address"),
        unload_country: getValue("req_unload_country"),
        unload_address: getValue("req_unload_address"),
        customs_export: document.getElementById("req_customs_export_here").checked ? CUSTOMS_HERE : getValue("req_customs_export"),
        customs_export_country: getValue("req_customs_export_country"),
        border_crossing: getValue("req_border_crossing"),
        customs_import: document.getElementById("req_customs_import_here").checked ? CUSTOMS_HERE : getValue("req_customs_import"),
        customs_import_country: getValue("req_customs_import_country"),
        status: existing ? getValue("req_status") || existing.status : STATUS_NEW,
        packaging: readPackRows(),
        loading_types: readLoadingChips(),
        trucks_count: Number(getValue("req_trucks_count")) || null,
        trucks_period: getValue("req_trucks_period"),
        temp_from: isRef(getValue("req_transport_type")) && getValue("req_temp_from") !== null ? Number(getValue("req_temp_from")) : null,
        temp_to: isRef(getValue("req_transport_type")) && getValue("req_temp_to") !== null ? Number(getValue("req_temp_to")) : null,
        desired_date: dateFrom,
        desired_date_to: dateTo,
        sales: salesPick.name,
        sales_id: salesPick.id,
        ...coSalesFields(salesPick, existing),
        ...logistFields,
        notes: getValue("req_notes"),
        ...extraFieldsFor(existing),
    };

    const id = document.getElementById("requestId").value;

    // Відмова через форму — теж з причиною
    if (existing && payload.status === STATUS_REFUSED) {
        const reason = getValue("req_refusal_reason");
        if (!reason && existing.status !== STATUS_REFUSED) {
            alert("Оберіть причину відмови.");
            document.getElementById("req_refusal_reason").focus();
            return;
        }
        if (reason && reason !== existing.refusal_reason) {
            payload.refusal_reason = reason;
            payload.refused_at = new Date().toISOString();
            payload.refused_by = currentStaff?.full_name || null;
        }
    }

    // Етап 2: захист від випадкового дубля — той самий клієнт і маршрут уже створено за останні 15 хв
    if (!id && payload.client) {
        const since = new Date(Date.now() - 15 * 60000).toISOString();
        const twin = requestsCache.find((x) =>
            String(x.client || "").trim().toLowerCase() === String(payload.client).trim().toLowerCase() &&
            (x.load_country || "") === (payload.load_country || "") && (x.unload_country || "") === (payload.unload_country || "") &&
            String(x.created_at || "") >= since);
        if (twin && !confirm(`Запит № ${twin.req_no || "—"} для «${payload.client}» з тим самим маршрутом створено щойно (${formatDateTime(twin.created_at)}).\n\nСтворити ще один? (Наприклад, це друга машина або інша дата — тоді ОК.)`)) return;
    }

    // Етап 12: редагування — лише якщо запит ніхто не змінив після відкриття (перевіряє сама база)
    const wasReq = id ? requestsCache.find((x) => String(x.id) === String(id)) : null;
    const saveRes = id
        ? await window.FuraRules.saveRow("requests", id, payload, wasReq?.updated_at, "запит", "id")
        : await sbClient.from("requests").insert([payload]);
    if (saveRes.conflict) return; // форма лишається відкритою з введеним
    const { error } = saveRes;

    if (error) {
        alert("Помилка Supabase: " + error.message);
        console.error(error);
        return;
    }

    closeRequestModal();
    loadRequests();
}));

async function deleteRequest(id) {
    if (!confirm("Ви впевнені, що хочете видалити цей запит?")) return;

    const { error } = await sbClient.from("requests").delete().eq("id", id);
    if (error) {
        alert("Помилка при видаленні: " + error.message);
    } else {
        loadRequests();
    }
}

/* ================================================================= *
 * 8.1 КАРТКА ЗАПИТУ (повна інформація, відкривається кліком по рядку)*
 * ================================================================= */

const requestCardOverlay = document.getElementById("requestCardOverlay");
let currentCardRequestId = null;

function packagingText(list) {
    if (!Array.isArray(list) || !list.length) return "";
    return list.map((p) => escapeHtml(`${p.type}${p.qty ? " — " + p.qty + " шт" : ""}`)).join("<br>");
}

function tempText(r) {
    const f = (v) => (v === null || v === undefined || v === "" ? null : `${Number(v) > 0 ? "+" : ""}${v}`);
    const a = f(r.temp_from), b = f(r.temp_to);
    if (a === null && b === null) return "";
    if (a !== null && b !== null) return `від ${a} до ${b} °C`;
    return a !== null ? `від ${a} °C` : `до ${b} °C`;
}

// Один рядок "підпис — значення" (класи картки перевізника зі style.css)
// Те саме, але порожнє поле не показуємо (картка компактніша)
function cardRowOpt(label, valueHtml) {
    return String(valueHtml || "").trim() ? cardRow(label, valueHtml) : "";
}

function cardRow(label, valueHtml) {
    return `
        <div class="card-row">
            <div class="card-row-label">${label}</div>
            <div class="card-row-value">${valueHtml || "—"}</div>
        </div>`;
}

function fwMountCardTabs() {
    return; // ТЕСТ: кнопки-фільтри «Усе / Загальне / Відповіді / Перевізники / Переписка» прибрано
    const body=document.getElementById("requestCardBody");
    if(!body) return;
    const tabs=[["all","Усе"],["general","Загальне"],["answers","Відповіді"],["carriers","Перевізники"],["chat","Переписка"]];
    const bar=document.createElement("div");
    bar.className="fw-filter-tabs fw-card-tabs";
    bar.setAttribute("aria-label","Розділи запиту");
    bar.innerHTML=tabs.map(([k,t])=>`<button type="button" class="fw-tab" data-fw-card-tab="${k}">${t}</button>`).join("");
    const header=body.querySelector(".card-header-block");
    if(!header) return;
    header.after(bar);
    const select=(key)=>{
        [...body.children].forEach(el=>{
            if(el===header||el===bar)return;
            const group=el.matches(".answer-section,#furikHelp")?"answers":el.matches("#bidsBox,#targetRateBox,#dispatchBox")?"carriers":el.matches(".req-chat")?"chat":"general";
            el.classList.toggle("fw-card-hidden",key!=="all"&&key!==group);
        });
        bar.querySelectorAll("button").forEach(b=>{
            const active=b.dataset.fwCardTab===key;
            b.classList.toggle("active",active);
            b.setAttribute("aria-pressed",String(active));
        });
        setTimeout(()=>window.dispatchEvent(new Event("resize")),50);
    };
    bar.addEventListener("click",e=>{const b=e.target.closest("[data-fw-card-tab]");if(b)select(b.dataset.fwCardTab);});
    select("all");
}
function openRequestCard(id) {
    const r = requestsCache.find((x) => String(x.id) === String(id));
    if (!r) return;
    currentCardRequestId = r.id;
    // Картку видно в адресі — після оновлення сторінки вона відкриється знову
    setOpenParam(r.id);
    lastOpenedRequestId = String(r.id);
    tableBody.querySelectorAll("tr.req-last").forEach((x) => x.classList.remove("req-last"));
    tableBody.querySelector(`tr[data-req-id="${CSS.escape(String(r.id))}"]`)?.classList.add("req-last");
    try { sessionStorage.setItem("fura_req_last", lastOpenedRequestId); } catch (e) { /* без збереження */ }

    const notesHtml = r.notes
        ? `<div style="white-space:pre-wrap; word-break:break-word;">${escapeHtml(r.notes)}</div>`
        : "";

    const routeText = [r.load_country, r.unload_country]
        .filter(Boolean)
        .map(escapeHtml)
        .join(" → ");

    document.getElementById("requestCardBody").innerHTML = `
        <div class="card-header-block">
            ${"" /* ТЕСТ: іконку-коробку прибрано */}
            <div class="card-header-info">
                <div class="card-title">${r.req_no ? `<span class="req-no req-no-big" title="Номер запиту — постійний">№ ${r.req_no}</span> ` : ""}${clientLinkHtml(r)}</div>
                <div class="card-subtitle">${routeText || "Маршрут не вказано"}</div>
                <div class="card-type">${typeBadge(r.request_type)}</div>
                <div class="card-header-badges">
                    ${statusBadge(r.status, requestState(r))}
                    <span class="request-card-created">Запит від Sales: ${formatDateTime(r.created_at) || "—"}</span>
                    ${canRefuse(r) ? `<button type="button" class="btn-refuse" id="refuseFromCardBtn" title="Клієнт відмовився — вказати причину"><i class='bx bx-x-circle'></i> Відмова</button>` : ""}
                </div>
                ${refusalLine(r, false)}
            </div>
        </div>

        <div class="card-section rq-details">
            <div class="card-section-title"><span><i class='bx bx-package'></i> Деталі запиту</span>
                ${"" /* ТЕСТ: кнопки «Написати перевізникам» і «Текст перевізнику» прибрано */}
            </div>
            <div class="rq-grid">
                <div class="rq-group">
                    <div class="rq-sub">Вантаж і транспорт</div>
                    ${cardRowOpt("Вантаж:", escapeHtml(r.cargo))}
                    ${cardRowOpt("Тип транспорту:", splitTypes(r.transport_type).map((t) => `<span class="badge badge-warning" style="margin-right:4px">${escapeHtml(t)}</span>`).join(""))}
                    ${cardRowOpt("Вага:", escapeHtml(r.weight))}
                    ${cardRowOpt("Пакування:", packagingText(r.packaging))}
                    ${isRef(r.transport_type) || r.temp_from !== null || r.temp_to !== null ? cardRow("Температура:", tempText(r)) : ""}
                    ${cardRowOpt("Кількість авто:", r.trucks_count ? escapeHtml(`${r.trucks_count} авто${r.trucks_period ? " " + r.trucks_period : " (разово)"}`) : "")}
                    ${cardRowOpt("Як вантажити:", (r.loading_types || []).length ? escapeHtml(r.loading_types.join(", ")) : "")}
                    <div class="rq-sub">Маршрут</div>
                    ${cardRowOpt("Відвантаження:", locationCell(r.load_country, r.load_address) + extraPointsHtml(r.extra_loads))}
                    ${cardRowOpt("Розвантаження:", locationCell(r.unload_country, r.unload_address) + extraPointsHtml(r.extra_unloads))}
                </div>
                <div class="rq-group">
                    <div class="rq-sub">Митниця та кордон</div>
                    ${cardRowOpt("Замитнення:", customsText(r.customs_export_country, r.customs_export, "export") + extraPointsHtml(r.extra_customs_export))}
                    ${cardRowOpt("Погран перехід:", escapeHtml(r.border_crossing))}
                    ${cardRowOpt("Розмитнення:", customsText(r.customs_import_country, r.customs_import, "import") + extraPointsHtml(r.extra_customs_import))}
                    <div class="rq-sub">Дата</div>
                    ${cardRowOpt("Бажана дата:", formatDesiredDate(r.desired_date, r.desired_date_to))}
                    <div class="rq-sub">Відповідальні</div>
                    ${cardRow("Sales:", r.sales ? `<span class="request-card-person">${escapeHtml(r.sales)}</span>` : "")}
                    ${cardRow("Логіст:", r.logistician ? `<span class="request-card-person">${escapeHtml(r.logistician)}</span>` : "")}
                    ${cardRow("Запит від Sales:", formatDateTime(r.created_at))}
                    ${cardRow("Відповідь логіста:", r.answered_at ? formatDateTime(r.answered_at) : "")}
                    ${cardRow("Час реакції:", timerHtml(r, requestState(r)))}
                    <div class="rq-sub">Нотатки</div>
                    <div class="card-block-text">${notesHtml || "—"}</div>
                </div>
            </div>
        </div>

        ${answerSectionHtml(r)}

        ${window.furaDispatch ? window.furaDispatch.sectionHtml({ slim: true }) /* ТЕСТ: компактний блок «Перевізники» */ : ""}

        <div class="rq-duo">
            ${window.furaTargetRate ? window.furaTargetRate.sectionHtml(r) : ""}
            ${chatSectionHtml(r)}
        </div>

        <div id="routeMapBox" style="margin-top:16px"></div>


        ${window.furikReply ? window.furikReply.sectionHtml(r) : ""}

        ${window.furaBids ? window.furaBids.sectionHtml() : ""}

        ${"" /* ТЕСТ: блок «Клієнт» прибрано — назва клієнта в шапці відкриває картку ліда; повернути: leadSectionHtml(r) */}

    `;

    applyRoleLayout(document.getElementById("requestCardBody"));

    document
        .querySelectorAll("#requestCardBody [data-choose]")
        .forEach((btn) =>
            btn.addEventListener("click", () =>
                chooseAnswer(
                    r.id,
                    btn.dataset.choose,
                    btn.dataset.offer !== undefined ? Number(btn.dataset.offer) : null,
                ),
            ),
        );

    document.getElementById("carrierTextBtn")?.addEventListener("click", () => openCarrierText(r));
    document.getElementById("carrierBcBtn")?.addEventListener("click", () => window.furaBroadcast?.open({ kind: "carriers", request: r }));
    document.getElementById("refuseFromCardBtn")?.addEventListener("click", () => openRefusalModal(r.id));
    document.getElementById("cancelChoiceBtn")?.addEventListener("click", () => cancelChoice(r.id));
    document.querySelectorAll("#requestCardBody [data-offer-act]").forEach((b) =>
        b.addEventListener("click", () => offerAction(r.id, b.dataset.offerAct, b.dataset.lid, Number(b.dataset.offer))),
    );

    document
        .getElementById("openAnswerFromCardBtn")
        ?.addEventListener("click", () => {
            const id = currentCardRequestId;
            closeRequestCard();
            openAnswerModal(id);
        });

    fwMountCardTabs();
    requestCardOverlay.classList.add("active");
    initRequestChat(r.id);
    window.furaBids?.mount(r); // ставки перевізників (bids.js)
    window.furaTargetRate?.mount(r); // цільова ставка: логісти + Lardi (target-rate.js)
    window.furaDispatch?.mount(r); // автопідбір перевізника (dispatch.js)
    mountDealBar(r); // «Створити угоду» або посилання на вже створену
    window.furikReply?.mount(r); // Фурик підкаже: ціни логісту, відповідь клієнту Sales (furik-reply.js)

    // Карта маршруту (route-map.js)
    // ТЕСТ: карту маршруту тимчасово прибрано з картки (повернути — розкоментувати рядок нижче)
    // window.furaRouteMap?.render(document.getElementById("routeMapBox"), r);
}

/* ================================================================= *
 * 8.1 ПЕРЕПИСКА ПО ЗАПИТУ (Sales ↔ логіст, дублюється в Telegram)    *
 * ================================================================= */

// Хто в переписці: до вибору — Sales і всі логісти запиту,
// після вибору — тільки Sales і обраний логіст
function chatPeople(r) {
    const ids = isChosen(r) ? [String(r.logistician_id)] : logistIdsOf(r);
    return [...new Set([String(r.sales_id || ""), ...(Array.isArray(r.sales_ids) ? r.sales_ids.map(String) : []), ...ids].filter(Boolean))];
}

function canChat(r) {
    if (!currentStaff) return false;
    if (hasRole(currentStaff, ["head", "admin"])) return true;
    const me = String(currentStaff.id);
    if (chatPeople(r).includes(me)) return true;
    return !logistIdsOf(r).length && hasRole(currentStaff, ["logist"]);
}

function chatSectionHtml(r) {
    const chosen = isChosen(r);
    const title = chosen
        ? `Переписка: ${escapeHtml(r.sales || "Sales")} ↔ ${escapeHtml(r.logistician || "логіст")}`
        : logistIdsOf(r).length > 1
          ? "Переписка Sales ↔ логісти"
          : "Переписка Sales ↔ логіст";
    const hint = chosen
        ? `<div class="req-chat-hint"><i class='bx bx-lock-alt'></i> Обрано логіста — далі переписка тільки між Sales і ${escapeHtml(r.logistician || "обраним логістом")}.</div>`
        : "";
    const body = canChat(r)
        ? `<div class="req-chat-list" id="reqChatList"><div class="req-chat-empty">Завантаження…</div></div>
            <div class="req-chat-att" id="reqChatAtt" hidden></div>
            <form class="req-chat-form" id="reqChatForm">
                <label class="req-chat-clip" title="Прикріпити картинку або файл (або вставте скрін: Cmd+V / Ctrl+V)">
                    <i class='bx bx-paperclip'></i>
                    <input type="file" id="reqChatFile" accept="image/*,application/pdf,.doc,.docx,.xls,.xlsx" multiple hidden />
                </label>
                <textarea id="reqChatText" rows="1" maxlength="2000" placeholder="Питання або уточнення… (Enter — надіслати, Shift+Enter — новий рядок, Cmd+V — вставити скрін)"></textarea>
                <button type="submit" class="req-chat-send" title="Надіслати"><i class='bx bx-send'></i> Надіслати</button>
            </form>`
        : `<div class="req-chat-empty">Sales обрав іншого логіста — переписка по цьому запиту тепер тільки з ним.</div>`;
    return `<div class="card-section req-chat" style="margin-top:16px">
            <div class="card-section-title"><i class='bx bx-chat'></i> ${title} <span class="rq-sec-info" id="chatInfo"></span></div>
            ${hint}${body}
        </div>`;
}

let chatMessages = [];
let chatRequestId = null;

function chatTime(iso) {
    const d = new Date(iso);
    if (isNaN(d)) return "";
    const today = new Date().toDateString() === d.toDateString();
    const t = d.toLocaleTimeString("uk-UA", { hour: "2-digit", minute: "2-digit" });
    return today ? t : `${d.toLocaleDateString("uk-UA", { day: "2-digit", month: "2-digit" })} ${t}`;
}

// Непрочитані повідомлення: пам'ятаємо на цьому комп'ютері, що ви вже бачили (час останнього)
const CHAT_SEEN_KEY = "fura_chat_seen";
const chatSeenGet = () => { try { return JSON.parse(localStorage.getItem(CHAT_SEEN_KEY) || "{}") || {}; } catch (e) { return {}; } };
function paintChatInfo() {
    const el = document.getElementById("chatInfo");
    if (!el || !chatRequestId) return;
    const sec = el.closest(".card-section");
    const open = sec && !sec.classList.contains("rc-collapsed");
    const myId = String(currentStaff?.id || "");
    const seen = chatSeenGet();
    const last = chatMessages[chatMessages.length - 1];
    if (open && last) {
        // блок відкритий — усе, що в ньому, вважаємо прочитаним
        if (String(seen[chatRequestId] || "") < String(last.created_at)) {
            seen[chatRequestId] = last.created_at;
            const keys = Object.keys(seen);
            if (keys.length > 500) keys.slice(0, keys.length - 500).forEach((k) => delete seen[k]);
            try { localStorage.setItem(CHAT_SEEN_KEY, JSON.stringify(seen)); } catch (e) { /* */ }
        }
    }
    const since = String(seen[chatRequestId] || "");
    const unread = chatMessages.filter((m) => String(m.author_id) !== myId && String(m.created_at) > since);
    if (unread.length) {
        const u = unread[unread.length - 1];
        const prev = String(u.text || "").replace(/\s+/g, " ").slice(0, 60);
        el.className = "rq-sec-info rq-info-msg";
        el.innerHTML = `💬 ${unread.length} ${unread.length === 1 ? "нове повідомлення" : unread.length < 5 ? "нові повідомлення" : "нових повідомлень"} · <b>${escapeHtml(u.author_name || "")}</b>: ${escapeHtml(prev)}${String(u.text || "").length > 60 ? "…" : ""}`;
    } else if (chatMessages.length) {
        el.className = "rq-sec-info";
        el.innerHTML = `${chatMessages.length} повідомл. · останнє ${chatTime(last.created_at)} від ${escapeHtml(last.author_name || "—")}`;
    } else {
        el.className = "rq-sec-info";
        el.textContent = "повідомлень немає";
    }
}
// відкрили блок «Переписка» — позначаємо прочитаним
document.addEventListener("click", (e) => {
    if (e.target.closest("#requestCardBody .req-chat .rc-head")) setTimeout(paintChatInfo, 0);
});

function renderChat() {
    const list = document.getElementById("reqChatList");
    if (!list) return;
    if (!chatMessages.length) {
        list.innerHTML = `<div class="req-chat-empty">Повідомлень ще немає. Поставте питання — його побачать Sales і логісти запиту (і в Telegram).</div>`;
        paintChatInfo();
        return;
    }
    const myId = String(currentStaff?.id || "");
    list.innerHTML = chatMessages
        .map((m) => {
            const mine = myId && String(m.author_id) === myId;
            return `<div class="req-msg${mine ? " mine" : ""}">
                <div class="req-msg-head"><b>${escapeHtml(m.author_name || "—")}</b>
                    <span>${chatTime(m.created_at)}${m.via === "telegram" ? " · Telegram" : ""}</span></div>
                ${chatFilesHtml(m)}
                ${m.text && !(chatFiles(m).length && /^📎 (Фото|Файл|Файли|Фото й файли)$/.test(m.text)) ? `<div class="req-msg-text">${escapeHtml(m.text)}</div>` : ""}
            </div>`;
        })
        .join("");
    list.scrollTop = list.scrollHeight;
    loadChatThumbs(list);
    paintChatInfo();
}

/* ---- Вкладення в переписці: картинки й файли (сховище request-files) ---- */
const CHAT_BUCKET = "request-files";
const CHAT_MAX_MB = 15;
const chatFiles = (m) => (Array.isArray(m?.files) ? m.files : []);
const isImg = (f) => /^image\//.test(f?.type || "") || /\.(png|jpe?g|gif|webp|heic)$/i.test(f?.name || "");
const fmtSize = (b) => (b > 1048576 ? `${(b / 1048576).toFixed(1)} МБ` : `${Math.max(1, Math.round((b || 0) / 1024))} КБ`);
function chatFilesHtml(m) {
    const files = chatFiles(m);
    if (!files.length) return "";
    return `<div class="req-msg-files">${files
        .map((f) =>
            isImg(f)
                ? `<a class="req-msg-img" href="#" data-chat-file="${escapeHtml(f.path)}" title="${escapeHtml(f.name || "")} — відкрити"><img data-chat-thumb="${escapeHtml(f.path)}" alt="${escapeHtml(f.name || "фото")}" /></a>`
                : `<a class="req-msg-doc" href="#" data-chat-file="${escapeHtml(f.path)}"><i class='bx bx-file'></i> ${escapeHtml(f.name || "файл")} <span>${fmtSize(f.size)}</span></a>`,
        )
        .join("")}</div>`;
}
const chatUrlCache = new Map(); // path → { url, until }
async function chatSignedUrl(path) {
    const c = chatUrlCache.get(path);
    if (c && c.until > Date.now()) return c.url;
    const { data, error } = await sbClient.storage.from(CHAT_BUCKET).createSignedUrl(path, 3600);
    if (error) throw error;
    chatUrlCache.set(path, { url: data.signedUrl, until: Date.now() + 50 * 60000 });
    return data.signedUrl;
}
function loadChatThumbs(root) {
    root.querySelectorAll("img[data-chat-thumb]:not([src])").forEach(async (img) => {
        try {
            img.src = await chatSignedUrl(img.dataset.chatThumb);
            img.addEventListener("load", () => {
                const l = document.getElementById("reqChatList");
                if (l && l.scrollHeight - l.scrollTop - l.clientHeight < 260) l.scrollTop = l.scrollHeight;
            }, { once: true });
        } catch {
            img.replaceWith(Object.assign(document.createElement("span"), { className: "req-msg-noimg", textContent: "фото недоступне" }));
        }
    });
}
document.addEventListener("click", async (e) => {
    const a = e.target.closest("[data-chat-file]");
    if (!a) return;
    e.preventDefault();
    const w = window.open("", "_blank");
    try {
        const url = await chatSignedUrl(a.dataset.chatFile);
        if (w) w.location.href = url;
        else location.href = url;
    } catch (err) {
        if (w) w.close();
        alert("Не вдалося відкрити файл: " + (err.message || err));
    }
});

function addChatMessage(m) {
    if (!m || String(m.request_id) !== String(chatRequestId)) return false;
    if (chatMessages.some((x) => String(x.id) === String(m.id))) return true;
    chatMessages.push(m);
    chatMessages.sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)));
    renderChat();
    return true;
}
// notify.js викликає, коли приходить нове повідомлення
window.furaOnRequestMessage = (m) =>
    requestCardOverlay.classList.contains("active") && addChatMessage(m);

async function initRequestChat(requestId) {
    chatRequestId = requestId;
    chatMessages = [];
    const form = document.getElementById("reqChatForm");
    if (!form) return; // переписка не для цього користувача
    const ta = document.getElementById("reqChatText");
    // Вкладення, які ще не надіслані
    let pending = [];
    const attBox = document.getElementById("reqChatAtt");
    const paintPending = () => {
        attBox.hidden = !pending.length;
        attBox.innerHTML = pending
            .map((f, i) =>
                `<div class="req-att">${f.preview ? `<img src="${f.preview}" alt="" />` : `<i class='bx bx-file'></i>`}
                    <span>${escapeHtml(f.file.name)}</span>
                    <button type="button" data-att-del="${i}" title="Прибрати"><i class='bx bx-x'></i></button></div>`,
            )
            .join("");
    };
    const addFiles = (list) => {
        for (const file of list) {
            if (!file) continue;
            if (file.size > CHAT_MAX_MB * 1048576) {
                alert(`«${file.name}» більший за ${CHAT_MAX_MB} МБ — зменште або надішліть посиланням.`);
                continue;
            }
            if (pending.length >= 10) break;
            pending.push({ file, preview: /^image\//.test(file.type) ? URL.createObjectURL(file) : "" });
        }
        paintPending();
    };
    attBox.addEventListener("click", (e) => {
        const b = e.target.closest("[data-att-del]");
        if (!b) return;
        const [gone] = pending.splice(Number(b.dataset.attDel), 1);
        if (gone?.preview) URL.revokeObjectURL(gone.preview);
        paintPending();
    });
    document.getElementById("reqChatFile").addEventListener("change", (e) => {
        addFiles([...e.target.files]);
        e.target.value = "";
        ta.focus();
    });
    // Скрін з буфера: Cmd+V / Ctrl+V у полі повідомлення
    ta.addEventListener("paste", (e) => {
        const items = [...(e.clipboardData?.items || [])].filter((it) => it.kind === "file");
        if (!items.length) return;
        e.preventDefault();
        addFiles(
            items.map((it) => {
                const f = it.getAsFile();
                if (!f) return null;
                const ext = (f.type.split("/")[1] || "png").replace("jpeg", "jpg");
                return f.name && f.name !== "image.png" ? f : new File([f], `скрін-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-")}.${ext}`, { type: f.type });
            }),
        );
    });
    // Перетягнути файл на переписку
    const chatBox = form.closest(".req-chat");
    chatBox?.addEventListener("dragover", (e) => {
        if ([...(e.dataTransfer?.types || [])].includes("Files")) {
            e.preventDefault();
            chatBox.classList.add("req-chat-drop");
        }
    });
    chatBox?.addEventListener("dragleave", (e) => {
        if (!chatBox.contains(e.relatedTarget)) chatBox.classList.remove("req-chat-drop");
    });
    chatBox?.addEventListener("drop", (e) => {
        if (!e.dataTransfer?.files?.length) return;
        e.preventDefault();
        chatBox.classList.remove("req-chat-drop");
        addFiles([...e.dataTransfer.files]);
    });

    const grow = () => {
        ta.style.height = "auto";
        ta.style.height = Math.min(ta.scrollHeight, 140) + "px";
    };
    ta.addEventListener("input", grow);
    ta.addEventListener("keydown", (e) => {
        if (e.key === "Enter" && !e.shiftKey && !e.isComposing) {
            e.preventDefault();
            form.requestSubmit();
        }
    });
    form.addEventListener("submit", async (e) => {
        e.preventDefault();
        let text = ta.value.trim();
        if (!text && !pending.length) return;
        const btn = form.querySelector("button[type=submit]");
        btn.disabled = true;
        // Спершу завантажуємо файли у сховище
        const files = [];
        for (const p of pending) {
            // У сховищі — лише латинська технічна назва (кирилицю й пробіли Supabase не приймає); справжня назва — у files.name
            const ext = ((p.file.name.match(/\.([a-z0-9]{1,8})$/i) || [])[1] || (p.file.type.split("/")[1] || "bin")).toLowerCase().replace("jpeg", "jpg");
            const path = `${requestId}/${Date.now()}-${Math.random().toString(36).slice(2, 10)}.${ext}`;
            const { error: upErr } = await sbClient.storage.from(CHAT_BUCKET).upload(path, p.file, { contentType: p.file.type || undefined });
            if (upErr) {
                btn.disabled = false;
                return alert(
                    /bucket|not found/i.test(upErr.message || "")
                        ? "Вкладення ще не увімкнені: потрібно один раз запустити request_files.sql у Supabase."
                        : `Не вдалося завантажити «${p.file.name}»: ${upErr.message}`,
                );
            }
            files.push({ path, name: p.file.name, type: p.file.type || "", size: p.file.size });
        }
        // Текст обов'язковий у базі (і йде в Telegram) — для самих вкладень ставимо підпис
        if (!text) {
            const imgs = files.filter(isImg).length;
            text = imgs === files.length ? "📎 Фото" : imgs ? "📎 Фото й файли" : files.length > 1 ? "📎 Файли" : "📎 Файл";
        }
        const row = files.length ? { request_id: requestId, text, files } : { request_id: requestId, text };
        const { data, error } = await sbClient
            .from("request_messages")
            .insert([row])
            .select()
            .single();
        btn.disabled = false;
        if (error) {
            alert(
                /request_messages/.test(error.message || "")
                    ? "Переписка ще не увімкнена: потрібно один раз запустити request_messages.sql у Supabase."
                    : "Не вдалося надіслати: " + error.message,
            );
            return;
        }
        ta.value = "";
        pending.forEach((p) => p.preview && URL.revokeObjectURL(p.preview));
        pending = [];
        paintPending();
        grow();
        addChatMessage(data);
        ta.focus();
    });

    const { data, error } = await sbClient
        .from("request_messages")
        .select("*")
        .eq("request_id", requestId)
        .order("created_at", { ascending: true });
    if (chatRequestId !== requestId) return; // поки вантажили — відкрили інший запит
    if (error) {
        document.getElementById("reqChatList").innerHTML =
            `<div class="req-chat-empty">Переписка ще не увімкнена (потрібно запустити request_messages.sql у Supabase).</div>`;
        return;
    }
    chatMessages = data || [];
    renderChat();
}

function setOpenParam(id) {
    const u = new URL(location.href);
    if (id) u.searchParams.set("open", id);
    else u.searchParams.delete("open");
    history.replaceState(history.state, "", u.pathname + u.search + u.hash);
}
// Останній відкритий запит — підсвічуємо в списку
let lastOpenedRequestId = (() => { try { return sessionStorage.getItem("fura_req_last"); } catch (e) { return null; } })();
function showLastInList() {
    if (!lastOpenedRequestId) return;
    const tr = tableBody.querySelector(`tr[data-req-id="${CSS.escape(lastOpenedRequestId)}"]`);
    if (!tr) return;
    tr.scrollIntoView({ block: "center", behavior: "smooth" });
    tr.classList.remove("req-flash");
    void tr.offsetWidth;
    tr.classList.add("req-flash");
}

function closeRequestCard() {
    requestCardOverlay.classList.remove("active");
    currentCardRequestId = null;
    window.furaBids?.unmount();
    window.furaDispatch?.unmount();
    setOpenParam(null);
    showLastInList();
}

// Повторити запит: нова форма з тими самими даними (клієнт, маршрут, вантаж, авто, митниця).
// Дату, статус і відповіді логістів не копіюємо — це новий запит.
function repeatRequest(r) {
    const copy = { ...r, id: "", desired_date: null, desired_date_to: null, status: null };
    openRequestModal(copy);
    setVal("requestId", "");
    setVal("req_status", REQUEST_STATUSES[0].value);
    document.getElementById("reqStatusGroup").hidden = true;
    document.getElementById("requestModalTitle").textContent = "Повторити запит — вкажіть нову дату";
    dateFromInput.focus();
}

document
    .getElementById("repeatFromRequestCardBtn")
    .addEventListener("click", () => {
        const r = requestsCache.find((x) => String(x.id) === String(currentCardRequestId));
        closeRequestCard();
        if (r) repeatRequest(r);
    });

// Редагувати з картки: закриваємо картку і відкриваємо форму
document
    .getElementById("editFromRequestCardBtn")
    .addEventListener("click", () => {
        const r = requestsCache.find(
            (x) => String(x.id) === String(currentCardRequestId),
        );
        closeRequestCard();
        if (r) openRequestModal(r);
    });

document
    .getElementById("closeRequestCardBtn")
    .addEventListener("click", closeRequestCard);
requestCardOverlay.addEventListener("click", (e) => {
    if (e.target === requestCardOverlay) closeRequestCard();
});

/* ================================================================= *
 * 8.2 ВІДПОВІДЬ ЛОГІСТА: 3 ВАРІАНТИ ЦІНИ + НОТАТКИ                   *
 * ================================================================= */

const OFFERS_COUNT = 3;
const CURRENCIES = ["EUR", "USD", "UAH"];

const answerModalOverlay = document.getElementById("answerModalOverlay");
const answerForm = document.getElementById("answerForm");

// Варіанти з бази (jsonb) — завжди повертаємо масив
function getOffers(r) {
    return Array.isArray(r?.offers) ? r.offers : [];
}

// Відповіді по логістах: [{ logist_id, logist, offers, notes, at }]
// Для старих запитів — збираємо з offers / logist_notes
function getAnswers(r) {
    if (Array.isArray(r?.answers) && r.answers.length) return r.answers;
    const offers = getOffers(r);
    if (!offers.length && !r?.logist_notes) return [];
    return [
        {
            logist_id: r.logistician_id || null,
            logist: r.logistician || "",
            offers,
            notes: r.logist_notes || null,
            at: r.answered_at || null,
        },
    ];
}

// "1200" → "1 200", "1200.5" → "1 200,5"; інший текст лишаємо як є
function formatPrice(price) {
    const s = String(price || "").trim();
    if (/^\d+([.,]\d+)?$/.test(s)) {
        return Number(s.replace(",", ".")).toLocaleString("uk-UA");
    }
    return s;
}

// opts: { chooseFor: logist_id — кнопка "Обрати" біля кожного варіанту,
//         chosenIndex: номер обраного варіанту (решту приглушуємо) }
function offerRowsHtml(offers, opts = {}) {
    const hasChosen = Number.isInteger(opts.chosenIndex);
    const lid = escapeHtml(opts.logistId || "");
    return offers
        .map((o, i) => {
            const chosen = hasChosen && opts.chosenIndex === i;
            const rej = o.rejected;
            const cls = chosen ? " offer-chosen" : rej ? " offer-rejected" : hasChosen ? " offer-dim" : "";
            let btn = opts.chooseFor && !rej
                ? `<button type="button" class="btn-choose btn-choose-offer" data-choose="${escapeHtml(opts.chooseFor)}" data-offer="${i}"><i class='bx bx-check'></i> Обрати</button>`
                : chosen
                  ? `<span class="chosen-badge"><i class='bx bx-check-circle'></i> обрано</span>`
                  : "";
            if (rej) btn += `<span class="offer-rej-badge" title="${escapeHtml([rej.by, rej.at ? formatDateTime(rej.at) : ""].filter(Boolean).join(", "))}">✕ ціну відхилено</span>`;
            // Sales: відхилити ціну / повернути (поки нікого не обрано)
            if (opts.salesCtl && !chosen) {
                btn += rej
                    ? `<button type="button" class="offer-mini" data-offer-act="restore" data-lid="${lid}" data-offer="${i}" title="Повернути ціну">↩ Повернути</button>`
                    : `<button type="button" class="offer-mini offer-mini-bad" data-offer-act="reject" data-lid="${lid}" data-offer="${i}" title="Ціна не підходить — логіст побачить і зможе дати нову">✕ Відхилити ціну</button>`;
            }
            // Логіст: прибрати свій варіант
            if (opts.mineCtl && !chosen) {
                btn += `<button type="button" class="offer-mini" data-offer-act="delete" data-lid="${lid}" data-offer="${i}" title="Прибрати цей варіант (решта відповіді лишається)">🗑 Прибрати</button>`;
            }
            return `
            <div class="offer-row${cls}">
                <span class="offer-num">${i + 1}</span>
                <div class="offer-price">${o.price ? `${escapeHtml(formatPrice(o.price))} ${escapeHtml(o.currency || "")}<span class="fx-slot" data-v="${escapeHtml(o.price)}" data-c="${escapeHtml(o.currency || "")}"></span>` : "—"}</div>
                <div class="offer-date">${offerDateHtml(o)}</div>
                <div class="offer-comment">${escapeHtml(o.comment || "")}${o.carrier ? `<div class="offer-carrier"><i class='bx bxs-truck'></i> ${o.carrier_id ? `<a href="#" data-carrier-card="${escapeHtml(o.carrier_id)}" title="Відкрити картку перевізника">${escapeHtml(o.carrier)} <i class='bx bx-link-external'></i></a>` : escapeHtml(o.carrier)}</div>` : ""}</div>
                <div class="offer-action">${btn}</div>
            </div>`;
        })
        .join("");
}

// Який варіант обрав Sales (номер у списку логіста) — або null
function chosenOfferIndex(r, a) {
    const c = r?.chosen_offer;
    if (!c || !isChosen(r) || String(c.logist_id) !== String(a.logist_id)) return null;
    return Number.isInteger(c.index) ? c.index : null;
}

// Кнопка «Підібрати перевізників» — відкриває реєстр з підбором за митними даними
function matchLinkHtml(r) {
    const ua = (c) => String(c || "").toUpperCase() === "УКРАЇНА";
    let dir = "", country = "";
    if (ua(r.unload_country) && r.load_country && !ua(r.load_country)) [dir, country] = ["Імпорт", r.load_country];
    else if (ua(r.load_country) && r.unload_country && !ua(r.unload_country)) [dir, country] = ["Експорт", r.unload_country];
    if (!country) return "";
    const trailer = splitTypes(r.transport_type)[0] || "";
    const q = new URLSearchParams({ match: "1", dir, country, ...(trailer ? { trailer } : {}) });
    const back = window.furaReturnHints
        ? ` <button type="button" class="btn-match" data-rh-open="${escapeHtml(String(r.id))}" title="Хто зараз їде з вантажем у бік завантаження й шукатиме зворотний — саме під цей запит">↩ Зворотні</button>`
        : "";
    return `<a class="btn-match" href="carriers.html?${q.toString()}" title="Хто реально возить цим напрямком (митні дані)">🎯 Підібрати перевізників</a>${back}`;
}

// Блок "Відповіді логістів" в картці запиту
// Коротко в заголовку «Відповідь логіста» — видно, навіть коли блок згорнутий
function answerInfoHtml(r, answers) {
    const priceOf = (a, i) => {
        const offers = (a?.offers || []).filter((o) => o && o.price && !o.rejected);
        const o = i != null ? (a?.offers || [])[i] : offers[0];
        return o && o.price ? `${o.price} ${o.currency || ""}`.trim() : "";
    };
    const withContent = answers.filter((a) => (a.offers || []).length || a.notes);
    let cls = "wait", txt = "";
    if (r.status === "Відмова") {
        cls = "bad";
        txt = `❌ Клієнт відмовився${r.refusal_reason ? `: ${escapeHtml(r.refusal_reason)}` : ""}`;
    } else if (isChosen(r)) {
        const a = answers.find((x) => String(x.logist_id) === String(r.logistician_id));
        const p = a ? priceOf(a, chosenOfferIndex(r, a)) : "";
        cls = "ok";
        txt = `🤝 Sales обрав: ${escapeHtml(r.logistician || a?.logist || "логіста")}${p ? ` · <b>${escapeHtml(p)}</b>` : ""}`;
    } else if (withContent.length) {
        const prices = withContent.map((a) => priceOf(a)).filter(Boolean);
        cls = "new";
        txt = `✅ ${withContent.length === 1 ? `${escapeHtml(withContent[0].logist || "Логіст")} відповів` : `Відповіли ${withContent.length} логісти`}${prices.length ? ` · <b>${escapeHtml(prices.slice(0, 3).join(" / "))}</b>` : ""} — чекаємо рішення Sales`;
    } else {
        txt = "⏳ Чекає відповіді логіста";
    }
    return `<span class="rq-sec-info rq-info-${cls}">${txt}</span>`;
}

function answerSectionHtml(r) {
    const answers = getAnswers(r);
    const mine = currentStaff
        ? answers.find((a) => String(a.logist_id) === String(currentStaff.id))
        : null;
    const canChoose = !isChosen(r) && r.status !== "Відмова";

    const blocksHtml = answers.length
        ? answers
              .map((a) => {
                  const chosen =
                      isChosen(r) &&
                      String(r.logistician_id) === String(a.logist_id);
                  const offers = a.offers || [];
                  // Кілька варіантів — "Обрати" біля кожного; один або жодного — біля логіста
                  const perOffer = canChoose && a.logist_id && offers.length > 1;
                  const allRejected = offers.length > 0 && offers.every((o) => o.rejected);
                  const chooseBtn =
                      canChoose && a.logist_id && !perOffer && !allRejected
                          ? `<button type="button" class="btn-choose" data-choose="${escapeHtml(a.logist_id)}"${offers.length === 1 ? ' data-offer="0"' : ""}><i class='bx bx-check'></i> Обрати</button>`
                          : "";
                  return `
                <div class="answer-block ${chosen ? "answer-chosen" : ""}">
                    <div class="answer-block-head">
                        <span class="answer-logist"><i class='bx bx-user'></i> ${escapeHtml(a.logist || "Логіст")}</span>
                        ${a.at ? `<span class="answer-time">${formatDateTime(a.at)}</span>` : ""}
                        ${chosen ? `<span class="chosen-badge"><i class='bx bx-check-circle'></i> обрано</span>` : ""}
                        ${chosen && canSalesAct(r) && r.status === STATUS_CHOSEN ? `<button type="button" class="offer-mini" id="cancelChoiceBtn" title="Повернути запит у «Відповідь» — можна буде обрати іншу ціну">↩ Скасувати вибір</button>` : ""}
                        ${chooseBtn}
                    </div>
                    ${offers.length ? offerRowsHtml(offers, {
                        chooseFor: perOffer ? a.logist_id : null,
                        chosenIndex: chosen ? chosenOfferIndex(r, a) : null,
                        logistId: a.logist_id,
                        salesCtl: canChoose && a.logist_id && canSalesAct(r),
                        mineCtl: a.logist_id && currentStaff && String(a.logist_id) === String(currentStaff.id) && r.status !== STATUS_REFUSED,
                    }) : ""}
                    ${a.notes ? `<div class="answer-notes"><div class="answer-notes-label">Нотатки</div><div style="white-space:pre-wrap; word-break:break-word;">${escapeHtml(a.notes)}</div></div>` : ""}
                </div>`;
              })
              .join("")
        : `<div class="card-block-text offer-muted">Логісти ще не дали варіантів ціни</div>`;

    const title =
        answers.length > 1
            ? `Відповіді логістів (${answers.length})`
            : "Відповідь логіста";

    return `
        <div class="card-section answer-section">
            <div class="card-section-title answer-section-title">
                <span><i class='bx bx-dollar-circle'></i> ${title}</span>
                ${answerInfoHtml(r, answers)}
                ${/* Одна кнопка підбору замість «Машини з черги» / «Підібрати перевізників» / «Зворотні».
                     Запит не з/в Україну (напр. Польща → Німеччина) — «Підібрати» його не рахує, тоді лишається «Машини з черги». */
                  (window.furaPick && window.furaPick.buttonHtml(r)) || (window.furaQueueMatch ? window.furaQueueMatch.buttonHtml(r) : "")}
                <button type="button" class="btn-answer" id="openAnswerFromCardBtn">
                    <i class='bx ${mine ? "bx-edit" : "bx-plus"}'></i> ${mine ? "Змінити мою відповідь" : "Дати відповідь"}
                </button>
            </div>
            ${blocksHtml}
            ${dealBarHtml(r)}
        </div>`;
}

// Після вибору — одна кнопка «Створити угоду»: угода заповнюється із запиту (загальний план, 14.12).
// Якщо угода вже є — замість кнопки посилання на неї (перевіряємо в mountDealBar).
function dealBarHtml(r) {
    if (!isChosen(r) || r.status === STATUS_REFUSED) return "";
    const mineLogist = currentStaff && String(r.logistician_id || "") === String(currentStaff.id);
    if (!canSalesAct(r) && !mineLogist) return "";
    return `<div class="rq-deal-bar" id="rqDealBar">
        <span class="rq-deal-note">Варіант обрано. Угода заповниться сама: клієнт, маршрут, вантаж, перевізник, ціна, дата подачі.</span>
        <a class="btn btn-primary rq-deal-btn" href="deals.html?new=1&request=${encodeURIComponent(r.id)}"><i class='bx bx-file'></i> Створити угоду</a>
    </div>`;
}
async function mountDealBar(r) {
    const bar = document.getElementById("rqDealBar");
    if (!bar) return;
    const { data, error } = await sbClient.from("deals").select("id, number").eq("request_id", r.id).limit(1);
    if (error || !data?.length || String(currentCardRequestId) !== String(r.id)) return;
    bar.classList.add("has-deal");
    bar.innerHTML = `<span class="rq-deal-note"><i class='bx bx-check-circle'></i> Угоду створено</span>
        <a class="btn btn-secondary rq-deal-btn" href="deals.html?open=${encodeURIComponent(data[0].id)}">Угода № ${escapeHtml(data[0].number)} →</a>`;
}

// Sales обирає пропозицію логіста → статус "Пошук авто"
/* ================================================================= *
 * ВІДМОВА З ПРИЧИНОЮ                                                 *
 * Sales (свого запиту), керівник або адмін: «❌ Відмова» → причина.   *
 * Колонки — requests_refusal.sql                                     *
 * ================================================================= */

function toggleRefusalField() {
    const g = document.getElementById("reqRefusalGroup");
    if (g) g.hidden = document.getElementById("req_status").value !== STATUS_REFUSED || document.getElementById("reqStatusGroup").hidden;
}

function canRefuse(r) {
    if (!r || [STATUS_REFUSED, "Виконано"].includes(r.status) || !currentStaff) return false;
    return hasRole(currentStaff, ["head", "admin"]) || isMySales(r) || (!r.sales_id && hasRole(currentStaff, ["sales"]));
}

function refusalIcon(reason) {
    return (REFUSAL_REASONS.find((x) => x.value === reason) || {}).icon || "❌";
}

// Причина під статусом: коротко в таблиці, з коментарем і автором — у картці
function refusalLine(r, short) {
    if (r.status !== STATUS_REFUSED || !r.refusal_reason) return "";
    if (short) return `<div class="refusal-short" title="${escapeHtml(r.refusal_comment || "")}">${refusalIcon(r.refusal_reason)} ${escapeHtml(r.refusal_reason)}</div>`;
    const who = [r.refused_by, r.refused_at ? formatDateTime(r.refused_at) : ""].filter(Boolean).join(", ");
    return `<div class="refusal-note"><b>${refusalIcon(r.refusal_reason)} Відмова: ${escapeHtml(r.refusal_reason)}</b>${r.refusal_comment ? ` — ${escapeHtml(r.refusal_comment)}` : ""}${who ? `<span>${escapeHtml(who)}</span>` : ""}</div>`;
}

function ensureRefusalModal() {
    if (document.getElementById("refusalOverlay")) return;
    const el = document.createElement("div");
    el.className = "modal-overlay";
    el.id = "refusalOverlay";
    el.innerHTML = `
        <div class="modal refusal-modal" role="dialog" aria-modal="true" aria-labelledby="refusalTitle">
            <div class="modal-header">
                <h2 id="refusalTitle">Відмова від запиту</h2>
                <button type="button" class="close-btn" data-refusal-close>&times;</button>
            </div>
            <p class="refusal-sub" id="refusalSub"></p>
            <form id="refusalForm">
                <div class="refusal-reasons">
                    ${REFUSAL_REASONS.map((x, i) => `<label class="refusal-reason"><input type="radio" name="reason" value="${escapeHtml(x.value)}" ${i === 0 ? "required" : ""} /><span>${x.icon} ${escapeHtml(x.value)}</span></label>`).join("")}
                </div>
                <div class="form-group">
                    <label for="refusalComment">Коментар (необов'язково)</label>
                    <textarea id="refusalComment" rows="2" placeholder="Напр.: клієнт знайшов за 1 800 EUR"></textarea>
                </div>
                <div class="form-actions">
                    <button type="button" class="btn btn-secondary" data-refusal-close>Скасувати</button>
                    <button type="submit" class="btn btn-danger refusal-save"><i class='bx bx-x-circle'></i> Поставити відмову</button>
                </div>
            </form>
        </div>`;
    document.body.appendChild(el);
    el.addEventListener("click", (e) => {
        if (e.target === el || e.target.closest("[data-refusal-close]")) el.classList.remove("active");
    });
    el.querySelector("#refusalForm").addEventListener("submit", saveRefusal);
}

let refusalRequestId = null;
function openRefusalModal(id) {
    const r = requestsCache.find((x) => String(x.id) === String(id));
    if (!r || !canRefuse(r)) return;
    ensureRefusalModal();
    refusalRequestId = r.id;
    document.getElementById("refusalForm").reset();
    document.getElementById("refusalSub").textContent = `${r.client || "Запит"} · ${[r.load_country, r.unload_country].filter(Boolean).join(" → ")}. Оберіть причину:`;
    document.getElementById("refusalOverlay").classList.add("active");
}

async function saveRefusal(e) {
    e.preventDefault();
    const form = e.target;
    const reason = form.querySelector("input[name=reason]:checked")?.value;
    if (!reason || !refusalRequestId) return;
    const btn = form.querySelector(".refusal-save");
    btn.disabled = true;
    const update = {
        status: STATUS_REFUSED,
        refusal_reason: reason,
        refusal_comment: document.getElementById("refusalComment").value.trim() || null,
        refused_at: new Date().toISOString(),
        refused_by: currentStaff?.full_name || null,
    };
    const { error } = await sbClient.from("requests").update(update).eq("id", refusalRequestId);
    btn.disabled = false;
    if (error) {
        alert(/refus/.test(error.message || "")
            ? "Щоб зберігати причину відмови, спочатку виконайте requests_refusal.sql у Supabase."
            : "Помилка Supabase: " + error.message);
        return;
    }
    document.getElementById("refusalOverlay").classList.remove("active");
    const id = refusalRequestId;
    await loadRequests({ render: true });
    openRequestCard(id);
}

/* ================================================================= *
 * СКАСУВАТИ ЦІНУ, А НЕ ВЕСЬ ЗАПИТ                                    *
 * • Sales: «↩ Скасувати вибір» — запит знову «Відповідь»             *
 * • Sales: «✕ Відхилити ціну» біля варіанту — логіст дає нову        *
 * • Логіст: 🗑 біля свого варіанту — прибрати тільки його            *
 * Про кожну дію — повідомлення в переписці запиту (і в Telegram).     *
 * ================================================================= */

function canSalesAct(r) {
    if (!r || !currentStaff) return false;
    return hasRole(currentStaff, ["head", "admin"]) || isMySales(r) || (!r.sales_id && hasRole(currentStaff, ["sales"]));
}

const priceLabel = (o) => (o?.price ? `${formatPrice(o.price)} ${o.currency || ""}`.trim() : "без ціни");

async function chatNote(requestId, text) {
    try {
        await sbClient.from("request_messages").insert([{ request_id: requestId, text }]);
    } catch (e) { /* переписка не обов'язкова */ }
}

async function reopenCard(id) {
    await loadRequests({ render: true });
    openRequestCard(id);
}

async function offerAction(requestId, act, logistId, idx) {
    // Беремо свіжі відповіді з бази — логіст міг щойно щось змінити
    const { data: fresh, error: e1 } = await sbClient.from("requests").select("*").eq("id", requestId).maybeSingle();
    if (e1 || !fresh) return alert("Не вдалося прочитати запит: " + (e1?.message || "немає"));
    const answers = JSON.parse(JSON.stringify(getAnswers(fresh)));
    const a = answers.find((x) => String(x.logist_id) === String(logistId));
    const o = a?.offers?.[idx];
    if (!o) return alert("Цей варіант уже змінили — оновіть картку.");
    const n = idx + 1;
    const update = {};
    let note = "";

    if (act === "reject") {
        if (!confirm(`Відхилити ціну ${priceLabel(o)} (варіант ${n}, ${a.logist})?\nЗапит лишається відкритим — логіст зможе дати нову ціну.`)) return;
        o.rejected = { by: currentStaff?.full_name || "Sales", at: new Date().toISOString() };
        note = `✕ Sales відхилив ціну ${priceLabel(o)} (варіант ${n}, ${a.logist}). Потрібна інша ціна.`;
    } else if (act === "restore") {
        delete o.rejected;
        note = `↩ Ціну ${priceLabel(o)} (варіант ${n}, ${a.logist}) повернуто — її знову можна обрати.`;
    } else if (act === "delete") {
        const c = fresh.chosen_offer;
        if (isChosen(fresh) && c && String(c.logist_id) === String(logistId) && c.index === idx) {
            return alert("Sales уже обрав цей варіант. Спершу Sales має скасувати вибір.");
        }
        if (!confirm(`Прибрати ваш варіант ${n}: ${priceLabel(o)}?\nІнші варіанти й нотатки лишаться.`)) return;
        a.offers.splice(idx, 1);
        if (isChosen(fresh) && c && String(c.logist_id) === String(logistId) && Number.isInteger(c.index) && c.index > idx) {
            update.chosen_offer = { ...c, index: c.index - 1 };
        }
        note = `🗑 Логіст ${a.logist} прибрав варіант ${n}: ${priceLabel(o)} (машина вже неактуальна).`;
    } else return;

    update.answers = answers;
    const { error } = await sbClient.from("requests").update(update).eq("id", requestId);
    if (error) return alert("Помилка Supabase: " + error.message);
    await chatNote(requestId, note);
    reopenCard(requestId);
}

// Архів: запит, скасований Sales, повертаємо в роботу
async function restoreRequest(requestId) {
    const r = requestsCache.find((x) => String(x.id) === String(requestId));
    if (!r || !isArchived(r)) return;
    if (!confirm(`Повернути запит «${r.client || ""}» з архіву в роботу?`)) return;
    const update = { status: getAnswers(r).length ? STATUS_QUOTE : STATUS_NEW, refusal_reason: null };
    const { error } = await sbClient.from("requests").update(update).eq("id", r.id);
    if (error) return alert("Помилка Supabase: " + error.message);
    Object.assign(r, update);
    await chatNote(r.id, "↩ Запит повернуто з архіву в роботу.").catch(() => {});
    renderRequests();
}

// Кнопка «Архів» у шапці
function paintArchiveBtn(n) {
    let b = document.getElementById("reqArchiveBtn");
    if (!b) {
        const view = document.getElementById("reqView");
        if (!view) return;
        b = document.createElement("button");
        b.type = "button";
        b.id = "reqArchiveBtn";
        b.className = "rq-archive-btn";
        view.before(b);
        b.addEventListener("click", () => {
            showArchive = !showArchive;
            fwReqFilter = "all";
            try { sessionStorage.setItem("fura_req_archive", showArchive ? "1" : "0"); } catch (e) { /* без пам'яті */ }
            renderRequests();
        });
    }
    b.classList.toggle("on", showArchive);
    b.title = showArchive ? "Повернутись до активних запитів" : "Запити, які Sales скасував (відмова)";
    b.innerHTML = showArchive ? `<i class="bx bx-arrow-back"></i> Активні` : `<i class="bx bx-archive"></i> Архів${n ? ` <em>${n}</em>` : ""}`;
    const h1 = document.querySelector(".rq-topbar h1");
    if (h1) h1.textContent = showArchive ? "Архів запитів" : "Запити";
    document.body.classList.toggle("rq-archive-mode", showArchive);
}

async function cancelChoice(requestId) {
    const r = requestsCache.find((x) => String(x.id) === String(requestId));
    if (!r || !isChosen(r)) return;
    const co = r.chosen_offer;
    const chosenName = r.logistician || "логіст";
    if (!confirm(`Скасувати вибір${co ? ` ціни ${priceLabel(co)}` : ""} (логіст ${r.logistician || "—"})?\nЗапит повернеться у «${STATUS_QUOTE}» — можна буде обрати іншу ціну. Сам запит не скасовується.`)) return;
    const ids = logistIdsOf(r);
    const names = ids.map((id) => staffById(id)?.full_name).filter(Boolean);
    const update = {
        status: getAnswers(r).length ? STATUS_QUOTE : STATUS_NEW,
        chosen_offer: null,
        logistician_id: ids[0] || r.logistician_id,
        logistician: names.length ? names.join(", ") : r.logistician,
    };
    let { error } = await sbClient.from("requests").update(update).eq("id", r.id);
    if (error && /chosen_offer/.test(error.message || "")) {
        delete update.chosen_offer;
        ({ error } = await sbClient.from("requests").update(update).eq("id", r.id));
    }
    if (error) return alert("Помилка Supabase: " + error.message);
    await chatNote(r.id, `↩ Sales скасував вибір${co ? ` ціни ${priceLabel(co)}` : ""} (${chosenName}). Запит знову відкритий — ціну оберуть заново.`);
    reopenCard(r.id);
}

async function chooseAnswer(requestId, logistId, offerIndex = null) {
    const r = requestsCache.find((x) => String(x.id) === String(requestId));
    if (!r) return;
    const a = getAnswers(r).find(
        (x) => String(x.logist_id) === String(logistId),
    );
    if (!a) return;
    const o = Number.isInteger(offerIndex) ? (a.offers || [])[offerIndex] : null;
    const what = o
        ? `варіант ${offerIndex + 1} логіста «${a.logist}»: ${o.price ? `${formatPrice(o.price)} ${o.currency || ""}` : "без ціни"}${o.date ? `, авто ${formatDesiredDate(o.date, o.date_to)}` : o.date_flexible ? ", плаваюча дата" : ""}`
        : `пропозицію логіста «${a.logist}»`;
    if (!confirm(`Обрати ${what}?\nСтатус зміниться на «${STATUS_CHOSEN}».`)) return;

    const update = {
        status: STATUS_CHOSEN,
        logistician_id: a.logist_id,
        logistician: a.logist,
    };
    if (o) {
        update.chosen_offer = {
            logist_id: a.logist_id,
            logist: a.logist,
            index: offerIndex,
            price: o.price ?? null,
            currency: o.currency || null,
            date: o.date || null,
            date_to: o.date_to || null,
            date_flexible: !!o.date_flexible,
            comment: o.comment || null,
            carrier: o.carrier || null,
            carrier_id: o.carrier_id || null,
            at: new Date().toISOString(),
        };
    }
    let { error } = await sbClient.from("requests").update(update).eq("id", r.id);
    if (error && update.chosen_offer && /chosen_offer/.test(error.message || "")) {
        // Колонку ще не додали (requests_chosen_offer.sql) — обираємо хоча б логіста
        delete update.chosen_offer;
        ({ error } = await sbClient.from("requests").update(update).eq("id", r.id));
        if (!error) alert("Логіста обрано. Щоб запам'ятовувався саме варіант ціни, запустіть requests_chosen_offer.sql у Supabase.");
    }
    if (error) {
        alert("Помилка Supabase: " + error.message);
        return;
    }
    await loadRequests({ render: true });
    openRequestCard(r.id);
}

// Дата авто у картці: одна дата / період / не вказана
function offerDateHtml(o) {
    if (o.date_flexible) {
        return `<span class="flexible-badge"><i class='bx bx-transfer-alt'></i> плаваюча дата</span>`;
    }
    if (o.date) {
        return `<i class='bx bx-calendar'></i> авто ${formatDesiredDate(o.date, o.date_to)}`;
    }
    return `<span class="offer-muted">дата не вказана</span>`;
}

// Показує/ховає поля дати в одному варіанті залежно від галочок
function syncOfferDateUI(row) {
    const period = row.querySelector(".ans-period").checked;
    const from = row.querySelector(".ans-date");
    const to = row.querySelector(".ans-date-to");

    to.hidden = !period;
    row.querySelector(".ans-date-dash").hidden = !period;
    if (!period) to.value = "";
    to.min = from.value || "";
    if (to.value && from.value && to.value < from.value) to.value = from.value;
}

// Галочка "період" і зміна початкової дати
document.getElementById("answerOptions").addEventListener("change", (e) => {
    const row = e.target.closest(".answer-option");
    if (!row) return;
    if (
        e.target.classList.contains("ans-period") ||
        e.target.classList.contains("ans-date")
    ) {
        syncOfferDateUI(row);
    }
});

// Перевізник у варіанті: підказки з реєстру (можна вписати й того, кого там немає)
let carrierSuggestTimer = null;
document.getElementById("answerOptions").addEventListener("input", (e) => {
    const input = e.target.closest(".ans-carrier");
    if (!input) return;
    input.dataset.carrierId = ""; // змінили текст — зв'язок з реєстром скидаємо
    const list = input.parentElement.querySelector(".ans-carrier-list");
    const q = input.value.trim();
    clearTimeout(carrierSuggestTimer);
    if (q.length < 2) {
        list.hidden = true;
        return;
    }
    carrierSuggestTimer = setTimeout(async () => {
        const safe = q.replace(/[%,()]/g, " ").trim();
        const digits = safe.replace(/\D/g, "");
        const conds = [`name.ilike.%${safe}%`];
        if (digits.length >= 4) conds.push(`edrpou.ilike.%${digits}%`, `phone_1.ilike.%${digits}%`, `phone_2.ilike.%${digits}%`);
        const { data } = await sbClient
            .from("carriers")
            .select("id, name, edrpou, city, phone_1")
            .or(conds.join(","))
            .limit(8);
        if (input.value.trim() !== q) return; // поки шукали — ввели інше
        const rows = data || [];
        list.innerHTML = rows.length
            ? rows
                  .map(
                      (c) => `<button type="button" class="ans-carrier-item" data-id="${escapeHtml(c.id)}" data-name="${escapeHtml(c.name || "")}">
                        <b>${escapeHtml(c.name || "—")}</b>
                        <span>${escapeHtml([c.edrpou, c.city, c.phone_1].filter(Boolean).join(" · "))}</span>
                    </button>`,
                  )
                  .join("")
            : `<div class="ans-carrier-none">У реєстрі не знайдено</div>`;
        list.innerHTML += `<button type="button" class="ans-carrier-add"><i class='bx bx-plus'></i> Додати «${escapeHtml(q)}» у реєстр перевізників</button>`;
        list.hidden = false;
    }, 250);
});

document.getElementById("answerOptions").addEventListener("click", (e) => {
    const add = e.target.closest(".ans-carrier-add");
    if (add) {
        const input = add.closest(".ans-carrier-box").querySelector(".ans-carrier");
        add.closest(".ans-carrier-list").hidden = true;
        openCarrierQuickAdd(input);
        return;
    }
    const item = e.target.closest(".ans-carrier-item");
    if (!item) return;
    const box = item.closest(".ans-carrier-box");
    const input = box.querySelector(".ans-carrier");
    input.value = item.dataset.name;
    input.dataset.carrierId = item.dataset.id;
    box.querySelector(".ans-carrier-list").hidden = true;
});

document.addEventListener("click", (e) => {
    if (!e.target.closest(".ans-carrier-box")) {
        document.querySelectorAll(".ans-carrier-list").forEach((l) => (l.hidden = true));
    }
});

/* ---------- Картка перевізника поверх запиту (без переходу на іншу сторінку) ---------- */
function ensureCarrierModals() {
    if (document.getElementById("carrierQuickOverlay")) return;
    const wrap = document.createElement("div");
    wrap.innerHTML = `
        <div class="modal-overlay rq-carrier-overlay" id="carrierQuickOverlay">
            <div class="modal rq-carrier-modal">
                <div class="modal-header">
                    <h2>Картка перевізника</h2>
                    <button type="button" class="close-btn" data-close="carrierQuickOverlay">&times;</button>
                </div>
                <div id="carrierQuickBody" class="rq-carrier-body"></div>
            </div>
        </div>
        <div class="modal-overlay rq-carrier-overlay" id="carrierAddOverlay">
            <div class="modal rq-carrier-modal">
                <div class="modal-header">
                    <h2>Новий перевізник у реєстр</h2>
                    <button type="button" class="close-btn" data-close="carrierAddOverlay">&times;</button>
                </div>
                <form id="carrierAddForm" class="rq-carrier-body">
                    <div class="form-group"><label>Назва *</label><input type="text" id="qa_name" required /></div>
                    <div class="form-group"><label>ЄДРПОУ / ІПН</label><input type="text" id="qa_edrpou" inputmode="numeric" /></div>
                    <div class="form-group"><label>Контактна особа</label><input type="text" id="qa_person" /></div>
                    <div class="form-group"><label>Телефон</label><input type="tel" id="qa_phone" placeholder="380..." /></div>
                    <div class="form-group"><label>Тип причепу</label><input type="text" id="qa_trailer" placeholder="ТЕНТ" /></div>
                    <div class="form-group"><label>Місто</label><input type="text" id="qa_city" /></div>
                    <div class="form-actions">
                        <button type="button" class="btn btn-secondary" data-close="carrierAddOverlay">Відміна</button>
                        <button type="submit" class="btn btn-primary"><i class='bx bx-check'></i> Додати в реєстр</button>
                    </div>
                </form>
            </div>
        </div>`;
    document.body.append(...wrap.children);
    document.querySelectorAll("[data-close]").forEach((b) =>
        b.addEventListener("click", () => document.getElementById(b.dataset.close).classList.remove("active")),
    );
    document.querySelectorAll(".rq-carrier-overlay").forEach((o) =>
        o.addEventListener("click", (e) => {
            if (e.target === o) o.classList.remove("active");
        }),
    );
    document.getElementById("carrierAddForm").addEventListener("submit", saveCarrierQuickAdd);
}

function phoneLineHtml(person, phone) {
    if (!person && !phone) return "";
    const digits = String(phone || "").replace(/\D/g, "");
    const viber = digits
        ? ` <a href="viber://chat?number=%2B${digits}" class="viber-link" title="Viber"><i class='bx bxs-message-rounded-dots'></i></a>`
        : "";
    const tel = phone ? `<a href="tel:+${digits}">${escapeHtml(phone)}</a>` : "";
    return `<div>${person ? `<b>${escapeHtml(person)}:</b> ` : ""}${tel}${viber}</div>`;
}

async function openCarrierQuickCard(id) {
    ensureCarrierModals();
    const body = document.getElementById("carrierQuickBody");
    body.innerHTML = `<div class="offer-muted" style="padding:20px">Завантаження…</div>`;
    document.getElementById("carrierQuickOverlay").classList.add("active");
    const { data: c, error } = await sbClient.from("carriers").select("*").eq("id", id).maybeSingle();
    if (error || !c) {
        body.innerHTML = `<div class="offer-muted" style="padding:20px">Перевізника не знайдено в реєстрі (можливо, його видалили).</div>`;
        return;
    }
    const badges = (v, cls) =>
        String(v || "")
            .split(/[;,]/)
            .map((x) => x.trim())
            .filter(Boolean)
            .map((x) => `<span class="badge ${cls}" style="margin:0 4px 4px 0">${escapeHtml(x)}</span>`)
            .join("");
    const stars = c.rating ? "★".repeat(c.rating) + "☆".repeat(5 - c.rating) : "без оцінки";
    body.innerHTML = `
        <div class="rq-carrier-title">${escapeHtml(c.name || "—")}</div>
        <div class="rq-carrier-sub">${escapeHtml([c.edrpou && `ЄДРПОУ ${c.edrpou}`, c.city, c.region_ukr].filter(Boolean).join(" · ")) || "—"}</div>
        <div class="card-section">
            ${cardRow("Контакти:", phoneLineHtml(c.contact_person_1, c.phone_1) + phoneLineHtml(c.contact_person_2, c.phone_2) || "—")}
            ${cardRow("Тип причепу:", badges(c.trailer_type, "badge-warning") || "—")}
            ${cardRow("Напрямки:", badges(c.destinations, "badge-country") || "—")}
            ${cardRow("Оцінка:", `<span class="rq-stars">${stars}</span>`)}
            ${cardRow("Замітки:", c.notes ? `<div style="white-space:pre-wrap">${escapeHtml(c.notes)}</div>` : "—")}
        </div>
        <div class="form-actions">
            <a class="btn btn-secondary" href="carriers.html?open=${encodeURIComponent(c.id)}"><i class='bx bx-edit'></i> Редагувати в реєстрі</a>
            <button type="button" class="btn btn-primary" data-close-quick>Готово</button>
        </div>`;
    body.querySelector("[data-close-quick]").addEventListener("click", () =>
        document.getElementById("carrierQuickOverlay").classList.remove("active"),
    );
}

// Клік по перевізнику у варіанті ціни (картка запиту) — повна картка у вікні (carrier-popup.js);
// стара коротка картка лишається запасною, якщо carrier-popup.js не завантажився
document.addEventListener("click", (e) => {
    const link = e.target.closest("[data-carrier-card]");
    if (!link || window.furaCarrierPopup) return;
    e.preventDefault();
    openCarrierQuickCard(link.dataset.carrierCard);
});

let carrierAddTarget = null;
function openCarrierQuickAdd(input) {
    ensureCarrierModals();
    carrierAddTarget = input;
    const q = input.value.trim();
    const digits = q.replace(/\D/g, "");
    document.getElementById("carrierAddForm").reset();
    if (digits.length >= 8 && digits.length === q.replace(/\s/g, "").length) document.getElementById("qa_edrpou").value = digits;
    else document.getElementById("qa_name").value = q;
    document.getElementById("carrierAddOverlay").classList.add("active");
    setTimeout(() => document.getElementById("qa_name").focus(), 50);
}

async function saveCarrierQuickAdd(e) {
    e.preventDefault();
    const v = (id) => document.getElementById(id).value.trim();
    const name = v("qa_name");
    const edrpou = v("qa_edrpou").replace(/\D/g, "");
    if (!name) return;
    const btn = e.target.querySelector("button[type=submit]");
    btn.disabled = true;
    try {
        // Такий уже є? (за ЄДРПОУ або точною назвою) — не дублюємо
        let { data: found } = edrpou
            ? await sbClient.from("carriers").select("id, name").eq("edrpou", edrpou).limit(1)
            : await sbClient.from("carriers").select("id, name").ilike("name", name).limit(1);
        let carrier = found?.[0];
        if (carrier) {
            alert(`Перевізник уже є в реєстрі: «${carrier.name}». Його й підставлено.`);
        } else {
            let phone = v("qa_phone").replace(/\D/g, "");
            if (phone.length === 10 && phone.startsWith("0")) phone = "38" + phone;
            const { data, error } = await sbClient
                .from("carriers")
                .insert([{
                    name,
                    edrpou: edrpou || null,
                    contact_person_1: v("qa_person") || null,
                    phone_1: phone || null,
                    trailer_type: v("qa_trailer").toUpperCase() || null,
                    city: v("qa_city") || null,
                }])
                .select("id, name")
                .single();
            if (error) throw error;
            carrier = data;
        }
        if (carrierAddTarget) {
            carrierAddTarget.value = carrier.name;
            carrierAddTarget.dataset.carrierId = carrier.id;
        }
        document.getElementById("carrierAddOverlay").classList.remove("active");
    } catch (err) {
        alert("Не вдалося додати перевізника: " + (err.message || err));
    } finally {
        btn.disabled = false;
    }
}

// Один блок "Варіант N" у формі відповіді
function offerFormRowHtml(i, o = {}) {
    const currencyOptions = CURRENCIES.map(
        (c) =>
            `<option value="${c}" ${(o.currency || "EUR") === c ? "selected" : ""}>${c}</option>`,
    ).join("");

    const hasPeriod = Boolean(o.date_to && o.date_to !== o.date);

    return `
        <div class="answer-option">
            <div class="answer-option-title">Варіант ${i}</div>
            <div class="answer-option-grid">
                <div class="form-group">
                    <label>Ціна</label>
                    <div class="price-input">
                        <input type="text" inputmode="decimal" class="ans-price" value="${escapeHtml(o.price || "")}" placeholder="1200" />
                        <select class="ans-currency">${currencyOptions}</select>
                    </div>
                </div>

                <div class="form-group">
                    <div class="date-label-row">
                        <label>Коли буде авто</label>
                        <label class="date-range-toggle">
                            <input type="checkbox" class="ans-period" ${hasPeriod ? "checked" : ""} />
                            період
                        </label>
                    </div>
                    <div class="date-inputs ans-dates">
                        <input type="date" class="ans-date" value="${escapeHtml(o.date || "")}" />
                        <span class="date-dash ans-date-dash">—</span>
                        <input type="date" class="ans-date-to" value="${escapeHtml(hasPeriod ? o.date_to : "")}" />
                    </div>
                </div>

                <div class="form-group answer-comment">
                    <label>Коментар</label>
                    <input type="text" class="ans-comment" value="${escapeHtml(o.comment || "")}" placeholder="наприклад: ТЕНТ 92 м³, ЕКМТ" />
                </div>

                <div class="form-group answer-carrier">
                    <label>Перевізник <span class="label-hint">— хто дав ціну / дає машину</span></label>
                    <div class="ans-carrier-box">
                        <input type="text" class="ans-carrier" autocomplete="off" value="${escapeHtml(o.carrier || "")}" data-carrier-id="${escapeHtml(o.carrier_id || "")}" placeholder="Почніть вводити назву, ЄДРПОУ або телефон" />
                        <div class="ans-carrier-list" hidden></div>
                    </div>
                </div>
            </div>
        </div>`;
}

function openAnswerModal(id) {
    const r = requestsCache.find((x) => String(x.id) === String(id));
    if (!r) return;

    if (!currentStaff) {
        alert(
            "Додайте себе на сторінці «Співробітники» (з поштою, з якою входите), щоб давати відповіді.",
        );
        return;
    }

    document.getElementById("answerRequestId").value = r.id;

    const route = [r.load_country, r.unload_country]
        .filter(Boolean)
        .join(" → ");
    document.getElementById("answerModalSubtitle").textContent = [
        r.req_no ? `№ ${r.req_no}` : "",
        r.client,
        route,
    ]
        .filter(Boolean)
        .join(" · ");

    // Кожен логіст редагує тільки свою відповідь
    const mine =
        getAnswers(r).find(
            (a) => String(a.logist_id) === String(currentStaff.id),
        ) || {};
    let offers = [...(mine.offers || [])];
    // Перевізники, обрані в «Блокноті» кнопкою «＋ у відповідь» — підставляємо у варіанти
    let pre = null;
    try { pre = JSON.parse(localStorage.getItem("fura_answer_prefill") || "null"); } catch (_) { pre = null; }
    let preN = 0;
    if (pre && String(pre.request_id) === String(r.id) && Date.now() - (pre.at || 0) < 30 * 60 * 1000) {
        const has = (o) => offers.some((x) => (o.carrier_id && String(x.carrier_id) === String(o.carrier_id)) || (o.carrier && String(x.carrier || "").toLowerCase() === String(o.carrier).toLowerCase()));
        // порожні варіанти (без ціни й перевізника) не рахуємо
        offers = offers.filter((x) => x && (x.price || x.carrier || x.date || x.comment));
        for (const o of pre.offers || []) if (!has(o)) { offers.push({ price: o.price || "", currency: o.currency || "", comment: o.comment || "", carrier: o.carrier || "", carrier_id: o.carrier_id || "" }); preN++; }
        try { localStorage.removeItem("fura_answer_prefill"); } catch (_) { /* */ }
    }
    let rowsHtml = "";
    for (let i = 1; i <= Math.max(OFFERS_COUNT, offers.length); i++) {
        rowsHtml += offerFormRowHtml(i, offers[i - 1]);
    }
    document.getElementById("answerOptions").innerHTML = rowsHtml;
    document
        .querySelectorAll("#answerOptions .answer-option")
        .forEach(syncOfferDateUI);
    document.getElementById("ans_notes").value = mine.notes || "";

    // Підказка: що станеться зі статусом після збереження
    const hint = document.getElementById("answerStatusHint");
    hint.innerHTML =
        r.status === STATUS_NEW
            ? `<i class='bx bx-info-circle'></i> Після збереження статус зміниться на «${STATUS_QUOTE}», і запит матиме статус «Відповідь».`
            : "";

    window.furaTargetRate?.hintFor(r, document.getElementById("answerTargetHint"));
    paintBestBids(r); // «Найкращі ставки» зі «Ставок перевізників» і Блокнота — підставити одним кліком
    if (preN) hint.innerHTML = `<i class='bx bx-check-circle'></i> З Блокнота додано перевізників: ${preN}. Перевірте ціни й дати, далі — «Зберегти».` + (hint.innerHTML ? "<br>" + hint.innerHTML : "");
    answerModalOverlay.classList.add("active");
}

/* ================================================================= *
 * «ВІДПОВІСТИ SALES» ІЗ НАЙКРАЩИХ СТАВОК (загальний план, 14.12)     *
 * У вікні відповіді — до 3 найдешевших ставок по цьому запиту:      *
 * «Ставки перевізників» (carrier_bids) + ваш Блокнот (my_requests). *
 * Кнопка «Підставити» заповнює порожні варіанти — логіст лише       *
 * перевіряє й зберігає. Нічого не підставляється без кліку.         *
 * ================================================================= */
async function bestBidsFor(r) {
    const num = (v) => Number(String(v ?? "").replace(/\s/g, "").replace(",", "."));
    const [bids, nb] = await Promise.all([
        sbClient.from("carrier_bids").select("carrier_id, carrier_name, price, currency, load_date, note, status").eq("request_id", r.id).eq("status", "bid").then((x) => x.data || [], () => []),
        sbClient.from("my_requests").select("carriers").eq("request_id", r.id).then((x) => x.data || [], () => []),
    ]);
    const list = [];
    for (const b of bids) if (num(b.price) > 0) list.push({ price: num(b.price), currency: b.currency || "EUR", date: b.load_date || "", carrier: b.carrier_name || "", carrier_id: b.carrier_id || "", comment: b.note || "", src: "ставка" });
    // У Блокноті ціна — вільним текстом: «2200 €», «4200-4300€», «1900 usd»
    const nbPrice = (p) => {
        const t = String(p || "");
        const cur = /€|eur|євро/i.test(t) ? "EUR" : /\$|usd|дол/i.test(t) ? "USD" : /грн|uah|₴/i.test(t) ? "UAH" : /pln|zł|зл/i.test(t) ? "PLN" : "EUR";
        const m = t.replace(/\s+/g, "").match(/(\d+(?:[.,]\d+)?)(?:[-–](\d+(?:[.,]\d+)?))?/);
        return m ? { value: num(m[1]), text: m[2] ? `${m[1]}-${m[2]}` : m[1], currency: cur } : null;
    };
    for (const row of nb) for (const c of row.carriers || []) {
        const pp = nbPrice(c.price);
        if (!pp || !(pp.value > 0) || !CURRENCIES.includes(pp.currency)) continue;
        const ph = (c.contacts || [])[0];
        list.push({ price: pp.value, priceText: pp.text, currency: pp.currency, date: "", carrier: c.name || c.edrpou || "", carrier_id: c.id ? String(c.id) : "",
            comment: c.note || [ph?.name, ph?.phone].filter(Boolean).join(" ").slice(0, 80), src: "Блокнот" });
    }
    // один перевізник — одна (найнижча) ставка
    const best = new Map();
    for (const o of list) {
        const k = o.carrier_id ? "id:" + o.carrier_id : "n:" + o.carrier.toLowerCase().trim();
        if (!best.has(k) || o.price < best.get(k).price) best.set(k, o);
    }
    return [...best.values()].sort((a, b) => a.price - b.price).slice(0, 3);
}

async function paintBestBids(r) {
    let box = document.getElementById("answerBestBids");
    if (!box) {
        box = document.createElement("div");
        box.id = "answerBestBids";
        box.className = "ans-best";
        document.getElementById("answerOptions").before(box);
    }
    box.hidden = true;
    const top = await bestBidsFor(r).catch(() => []);
    if (!top.length || String(document.getElementById("answerRequestId").value) !== String(r.id)) return;
    box.hidden = false;
    box.innerHTML = `<div class="ans-best-head"><span><i class='bx bx-trending-down'></i> Найкращі ставки по запиту</span>
            <button type="button" class="btn btn-primary ans-best-fill">Підставити ${top.length === 1 ? "" : top.length + " "}у варіанти</button></div>
        <div class="ans-best-list">${top.map((o, i) => `<span class="ans-best-item"><b>${i + 1}) ${escapeHtml(o.priceText || formatPrice(o.price))} ${escapeHtml(o.currency)}</b> · ${escapeHtml(o.carrier || "—")}${o.date ? " · " + escapeHtml(formatDateOnly(o.date)) : ""} <small>${escapeHtml(o.src)}</small></span>`).join("")}</div>`;
    box.querySelector(".ans-best-fill").onclick = () => {
        const rows = [...document.querySelectorAll("#answerOptions .answer-option")];
        const has = (o) => rows.some((row) => {
            const c = row.querySelector(".ans-carrier");
            return (o.carrier_id && c?.dataset.carrierId === String(o.carrier_id)) || (o.carrier && c?.value.trim().toLowerCase() === o.carrier.trim().toLowerCase());
        });
        let added = 0;
        for (const o of top) {
            if (has(o)) continue;
            let row = rows.find((x) => !x.querySelector(".ans-price").value.trim() && !x.querySelector(".ans-carrier").value.trim());
            if (!row) {
                document.getElementById("answerOptions").insertAdjacentHTML("beforeend", offerFormRowHtml(rows.length + 1, {}));
                row = document.querySelector("#answerOptions .answer-option:last-child");
                rows.push(row);
                syncOfferDateUI(row);
            }
            row.querySelector(".ans-price").value = o.priceText || String(o.price);
            row.querySelector(".ans-currency").value = o.currency;
            if (o.date) row.querySelector(".ans-date").value = String(o.date).slice(0, 10);
            if (o.comment && !row.querySelector(".ans-comment").value) row.querySelector(".ans-comment").value = o.comment;
            const c = row.querySelector(".ans-carrier");
            c.value = o.carrier;
            c.dataset.carrierId = o.carrier_id || "";
            syncOfferDateUI(row);
            added++;
        }
        box.querySelector(".ans-best-fill").textContent = added ? `Підставлено: ${added} ✓` : "Уже у варіантах ✓";
    };
}

function closeAnswerModal() {
    answerModalOverlay.classList.remove("active");
}

answerForm.addEventListener("submit", (ev) => window.FuraRules.busySubmit(ev, async (e) => {
    e.preventDefault();

    const id = document.getElementById("answerRequestId").value;
    const r = requestsCache.find((x) => String(x.id) === String(id));
    if (!r) return;

    // Збираємо тільки заповнені варіанти
    const offers = [];
    let dateError = "";
    document
        .querySelectorAll("#answerOptions .answer-option")
        .forEach((row, idx) => {
            const price = row.querySelector(".ans-price").value.trim();
            const currency = row.querySelector(".ans-currency").value;
            const period = row.querySelector(".ans-period").checked;
            const date = row.querySelector(".ans-date").value;
            let dateTo = period ? row.querySelector(".ans-date-to").value : "";
            const comment = row.querySelector(".ans-comment").value.trim();
            const carrierInput = row.querySelector(".ans-carrier");
            const carrier = carrierInput.value.trim();
            const carrierId = carrier ? carrierInput.dataset.carrierId || "" : "";

            if (dateTo && !date) {
                dateError = `Варіант ${idx + 1}: вкажіть початкову дату періоду.`;
            } else if (dateTo && dateTo < date) {
                dateError = `Варіант ${idx + 1}: кінцева дата раніше за початкову.`;
            }
            if (dateTo === date) dateTo = "";

            if (price || date || comment || carrier) {
                offers.push({
                    price,
                    currency,
                    date: date || null,
                    date_to: dateTo || null,
                    comment,
                    carrier: carrier || null,
                    carrier_id: carrierId || null,
                });
            }
        });

    if (dateError) {
        alert(dateError);
        return;
    }

    // Перевізник має бути з реєстру — інакше пропонуємо додати
    const notInRegistry = [...document.querySelectorAll("#answerOptions .ans-carrier")].find(
        (i) => i.value.trim() && !i.dataset.carrierId,
    );
    if (notInRegistry) {
        if (confirm(`Перевізника «${notInRegistry.value.trim()}» немає в реєстрі.\nДодати його зараз? (без цього відповідь не збережеться)`)) {
            openCarrierQuickAdd(notInRegistry);
        } else {
            notInRegistry.focus();
        }
        return;
    }

    const logistNotes = document.getElementById("ans_notes").value.trim();

    // Етап 2: беремо СВІЖІ відповіді з бази (інший логіст міг щойно відповісти — не затираємо його відповідь).
    // Якщо в базі є updated_at — зберігаємо лише за умови, що з моменту читання ніхто нічого не змінив; інакше — ще раз.
    let error = null, ok = false;
    for (let attempt = 0; attempt < 3; attempt++) {
        const { data: fresh } = await sbClient.from("requests").select("*").eq("id", id).maybeSingle();
        if (fresh) Object.assign(r, fresh);
        // Моя відповідь замінює тільки мою, відповіді інших логістів лишаються
        const others = getAnswers(r).filter(
            (a) => String(a.logist_id) !== String(currentStaff.id),
        );
        const answers =
            offers.length || logistNotes
                ? [
                      ...others,
                      {
                          logist_id: currentStaff.id,
                          logist: currentStaff.full_name,
                          offers,
                          notes: logistNotes || null,
                          at: new Date().toISOString(),
                      },
                  ]
                : others;

        const payload = {
            answers,
            // Загальний список усіх варіантів — для пошуку і старих екранів
            offers: answers.flatMap((a) =>
                (a.offers || []).map((o) => ({ ...o, logist: a.logist })),
            ),
            logist_notes:
                answers
                    .filter((a) => a.notes)
                    .map((a) =>
                        answers.length > 1 ? `${a.logist}: ${a.notes}` : a.notes,
                    )
                    .join("\n") || null,
        };

        // Перша відповідь на новий запит — статус "Прорахунок"
        if (r.status === STATUS_NEW && answers.length) {
            payload.status = STATUS_QUOTE;
        }

        // Логіста ще не було в запиті — додаємо
        if (!logistIdsOf(r).includes(String(currentStaff.id))) {
            payload.logistician_ids = [...logistIdsOf(r), currentStaff.id];
            if (!r.logistician_id) {
                payload.logistician_id = currentStaff.id;
                payload.logistician = currentStaff.full_name;
            }
        }

        let q = sbClient.from("requests").update(payload).eq("id", id);
        if (fresh?.updated_at) q = q.eq("updated_at", fresh.updated_at);
        const { data: saved, error: err } = await q.select("id");
        error = err;
        if (!error && saved && saved.length) { ok = true; break; } // база підтвердила рядок
        if (error) break;
        // хтось змінив запит саме зараз — читаємо знову й повторюємо
    }

    if (error) {
        alert("Помилка Supabase: " + error.message);
        console.error(error);
        return;
    }
    // Етап 12: не закриваємо форму як «збережено», якщо база не підтвердила запис — текст лишається у формі
    if (!ok) {
        alert("Відповідь НЕ збережено: запит саме зараз змінюють інші співробітники (або він вам більше не доступний).\nВаш текст лишився у формі — натисніть «Зберегти» ще раз.");
        return;
    }

    closeAnswerModal();
    await loadRequests({ render: true });
    openRequestCard(id); // одразу показуємо картку з відповіддю
}));

document
    .getElementById("closeAnswerModalBtn")
    .addEventListener("click", closeAnswerModal);
document
    .getElementById("cancelAnswerBtn")
    .addEventListener("click", closeAnswerModal);
answerModalOverlay.addEventListener("click", (e) => {
    if (e.target === answerModalOverlay) closeAnswerModal();
});

/* ================================================================= *
 * 9. БІЧНА ПАНЕЛЬ, КНОПКА "НАВЕРХ", МОДАЛКА "ШЛЯХ"                   *
 * ================================================================= */

function toggleSidebar() {
    document.body.classList.toggle("sidebar-collapsed");
    const icon = document.querySelector("#sidebarToggleBtn i");
    if (icon) {
        icon.classList.toggle("bx-chevron-left");
        icon.classList.toggle("bx-chevron-right");
    }
}

function setupScrollTopButton() {
    const scrollArea = document.getElementById("tableScrollArea");
    const btn = document.getElementById("scrollTopBtn");
    if (!scrollArea || !btn) return;

    scrollArea.addEventListener("scroll", () => {
        btn.classList.toggle("visible", scrollArea.scrollTop > 200);
    });
    btn.addEventListener("click", () => {
        scrollArea.scrollTo({ top: 0, behavior: "smooth" });
    });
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

document
    .getElementById("shlyahBackBtn")
    .addEventListener("click", () => (shlyahIframe.src = SHLYAH_URL));
document
    .getElementById("closeShlyahModalBtn")
    .addEventListener("click", closeShlyahModal);
shlyahModalOverlay.addEventListener("click", (e) => {
    if (e.target === shlyahModalOverlay) closeShlyahModal();
});

document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
        closeColumnFilter();
        closeAnswerModal();
        closeRequestCard();
        closeRequestModal();
        closeShlyahModal();
    }
});

/* ================================================================= *
 * 10. СТАРТ СТОРІНКИ + ПЕРЕВІРКА АВТОРИЗАЦІЇ                         *
 * ================================================================= */

document.addEventListener("DOMContentLoaded", async () => {
    const {
        data: { session },
    } = await sbClient.auth.getSession();

    if (!session) {
        window.location.href = "login.html";
        return;
    }

    // Користувач залогінений — показуємо сторінку
    document.body.style.visibility = "visible";

    // Якщо сесія закінчилась або вийшли в іншій вкладці — на вхід
    sbClient.auth.onAuthStateChange((event) => {
        if (event === "SIGNED_OUT") window.location.href = "login.html";
    });

    await Promise.all([loadStaff(session), loadLeadsList()]);
    fillSelects();
    buildFilterIcons();
    updateDateRangeUI();
    setupScrollTopButton();
    searchInput?.addEventListener("input", renderRequests);
    // requests.html?open=<id> — одразу картка запиту (посилання з бота й AI-помічника)
    const openRequestId = new URLSearchParams(location.search).get("open");
    const openAnswer = new URLSearchParams(location.search).get("answer") === "1";
    loadRequests().then(() => {
        if (openRequestId) {
            openRequestCard(openRequestId);
            // з Блокнота: «✅ Дати відповідь» — одразу форма відповіді з обраними перевізниками
            if (openAnswer) {
                setTimeout(() => openAnswerModal(openRequestId), 150);
                const u = new URL(location.href); u.searchParams.delete("answer"); history.replaceState(history.state, "", u);
            }
        }
        else showLastInList();
    });
    renderTransportPicker();
    // Типи причепів з реєстру перевізників — для списку «+ інший тип»
    loadRegistryTrailerTypes().then(() => {
        if (document.getElementById("requestModalOverlay")?.classList.contains("active")) renderTransportPicker();
    });

    // Кожну хвилину підтягуємо нові запити від Sales і оновлюємо таймери
    // (лише коли вкладка на екрані — менше навантаження на базу; живий канал і так показує зміни)
    setInterval(() => { if (!document.hidden && window.furaWorkspaceActive?.() !== false) loadRequests(); }, 60 * 1000);
    document.addEventListener("visibilitychange", () => { if (!document.hidden && window.furaWorkspaceActive?.() !== false) loadRequests(); });

    // Перехід з картки ліда: requests.html?new_client=Назва — одразу форма нового запиту
    const params = new URLSearchParams(location.search);
    const newLead = leadById(params.get("new_lead"));
    const newClient = params.get("new_client");
    if (params.get("new") === "1" && !newLead && !newClient) {
        openRequestModal();
        history.replaceState(null, "", location.pathname);
    }
    if (newLead || newClient) {
        openRequestModal();
        if (newLead) pickLead(newLead);
        else {
            setVal("req_client", newClient);
            setSelectedLead(findLeadByName(newClient));
        }
        history.replaceState(null, "", location.pathname);
    }
});

/* ================================================================= *
 * КАРТКА ЗА РОЛЛЮ (загальний план, 14.12)                            *
 * Головне для ролі — одразу під деталями, решта нижче й згорнута     *
 * (поки людина сама не розгорне — далі пам'ятаємо її вибір).         *
 *  Sales:  відповіді логістів → повідомлення клієнту (Фурик) → чат;   *
 *  логіст: ставки перевізників → відповідь → цільова ставка → автопідбір. *
 * Керівник і адмін бачать картку як раніше.                          *
 * ================================================================= */
const ROLE_LAYOUT = {
    sales: { order: ["rq-details", "answer-section", "fr", "req-chat", "tr-section", "dp-section", "bd-section", "rq-people", "lead-in-request"], closed: ["tr-section", "dp-section", "bd-section", "rq-people"] },
    logist: { order: ["rq-details", "bd-section", "answer-section", "tr-section", "dp-section", "fr", "req-chat", "rq-people", "lead-in-request"], closed: ["rq-people", "lead-in-request"] },
};
function roleLayoutKey() {
    if (!currentStaff || hasRole(currentStaff, ["head", "admin"])) return null;
    const s = hasRole(currentStaff, ["sales"]), l = hasRole(currentStaff, ["logist"]);
    return s && !l ? "sales" : l && !s ? "logist" : null;
}
// ключі згортання — як у коді згортання нижче: id розділу, якщо є, інакше клас
const SEC_KEY = { "tr-section": "targetRateBox", "dp-section": "dispatchBox", "bd-section": "bidsBox", fr: "furikHelp" };
window.furaRoleClosed = () => (ROLE_LAYOUT[roleLayoutKey()]?.closed || []).map((c) => SEC_KEY[c] || c);
function applyRoleLayout(body) {
    const L = ROLE_LAYOUT[roleLayoutKey()];
    if (!body || !L) return;
    const secs = [...body.children];
    const find = (cls) => secs.find((el) => el.classList?.contains(cls));
    const map = document.getElementById("routeMapBox");
    let after = body.querySelector(".card-header-block");
    for (const cls of L.order) {
        const el = find(cls);
        if (!el) continue;
        after ? after.after(el) : body.prepend(el);
        after = el;
        if (cls === "req-chat" && map) { after.after(map); after = map; } // карта — одразу за чатом
    }
}

/* ================================================================= *
 * Розділи картки запиту згортаються кліком по заголовку              *
 * (що згорнули — пам'ятається для всіх запитів на цьому комп'ютері)  *
 * ================================================================= */
(function () {
    const KEY = "fura_req_coll";
    const BODY = "#requestCardBody";
    const TITLES = ".card-section-title";
    const load = () => { try { return JSON.parse(localStorage.getItem(KEY) || "{}") || {}; } catch (e) { return {}; } };
    const save = (st) => { try { localStorage.setItem(KEY, JSON.stringify(st)); } catch (e) { /* без пам'яті */ } };
    // розділи, які людина сама розгорнула, — більше не згортаємо за роллю
    const loadOpened = () => { try { return JSON.parse(localStorage.getItem(KEY + "_open") || "{}") || {}; } catch (e) { return {}; } };
    const saveOpened = (o) => { try { localStorage.setItem(KEY + "_open", JSON.stringify(o)); } catch (e) { /* без пам'яті */ } };
    const SKIP = new Set(["card-section", "rc-coll", "rc-collapsed"]);
    const secOf = (t) => t.closest(".card-section");
    const keyOf = (sec) => sec.id || [...sec.classList].find((c) => !SKIP.has(c)) || "";
    function prep(t) {
        const sec = secOf(t);
        if (!sec || !keyOf(sec)) return null;
        const head = [...sec.children].find((c) => c.contains(t));
        if (!head) return null;
        head.classList.add("rc-head");
        sec.classList.add("rc-coll");
        return sec;
    }
    function apply() {
        const body = document.querySelector(BODY);
        if (!body) return;
        const st = load();
        const opened = loadOpened();
        const roleClosed = new Set(window.furaRoleClosed?.() || []);
        body.querySelectorAll(TITLES).forEach((t) => {
            const sec = prep(t);
            if (!sec) return;
            const k = keyOf(sec);
            const want = k in st ? !!st[k] : !opened[k] && roleClosed.has(k);
            if (sec.classList.contains("rc-collapsed") !== want) sec.classList.toggle("rc-collapsed", want);
        });
        paintAll();
    }
    function setColl(sec, on) {
        sec.classList.toggle("rc-collapsed", on);
        const st = load();
        if (on) st[keyOf(sec)] = 1; else delete st[keyOf(sec)];
        save(st);
        const op = loadOpened();
        if (on) delete op[keyOf(sec)]; else op[keyOf(sec)] = 1;
        saveOpened(op);
        if (!on) setTimeout(() => window.dispatchEvent(new Event("resize")), 30); // карта перемальовується
    }
    document.addEventListener("click", (e) => {
        if (e.target.closest("a, button, select, input, textarea, label")) return;
        const head = e.target.closest(BODY + " .rc-head");
        if (!head) return;
        const sec = head.parentElement;
        setColl(sec, !sec.classList.contains("rc-collapsed"));
        paintAll();
    });
    // Кнопка «Згорнути все / Розгорнути все» у шапці картки
    function paintAll() {
        const btn = document.getElementById("rcCollAll");
        const body = document.querySelector(BODY);
        if (!btn || !body) return;
        const secs = [...body.querySelectorAll(".rc-coll")];
        const anyOpen = secs.some((x) => !x.classList.contains("rc-collapsed"));
        btn.innerHTML = anyOpen ? `<i class="bx bx-collapse-vertical"></i> Згорнути все` : `<i class="bx bx-expand-vertical"></i> Розгорнути все`;
        btn.dataset.mode = anyOpen ? "close" : "open";
        btn.hidden = !secs.length;
    }
    function init() {
        const body = document.querySelector(BODY);
        if (!body) return;
        const actions = document.querySelector("#requestCardOverlay .carrier-card-actions");
        if (actions && !document.getElementById("rcCollAll")) {
            const btn = document.createElement("button");
            btn.type = "button";
            btn.id = "rcCollAll";
            btn.className = "btn-card-edit rc-coll-all";
            actions.prepend(btn);
            btn.addEventListener("click", () => {
                const close = btn.dataset.mode === "close";
                body.querySelectorAll(".rc-coll").forEach((sec) => setColl(sec, close));
                paintAll();
            });
        }
        let t = 0;
        new MutationObserver(() => { clearTimeout(t); t = setTimeout(apply, 0); }).observe(body, { childList: true, subtree: true });
        apply();
    }
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init); else init();
})();

/* ================================================================= *
 * «Текст перевізнику» — короткий опис вантажу, щоб скопіювати        *
 * і надіслати в Viber/Telegram. Без клієнта, без цін.                *
 * ================================================================= */
function carrierTextOf(r) {
    const city = (country, address) => {
        const a = String(address || "").split(",")[0].trim();
        return a || String(country || "").trim();
    };
    const pts = (main, extra) => [main, ...(Array.isArray(extra) ? extra : [])].map((p) => city(p.country, p.address)).filter(Boolean);
    const loads = pts({ country: r.load_country, address: r.load_address }, r.extra_loads);
    const unloads = pts({ country: r.unload_country, address: r.unload_address }, r.extra_unloads);
    const lines = [];
    const route = [...loads, ...unloads].join(" - ");
    if (route) lines.push(route);

    const customs = (kind, country, place) => {
        const word = kind === "export" ? "Замитнення" : "Розмитнення";
        if (place === CUSTOMS_HERE) return `${word} по місцю ${kind === "export" ? "завантаження" : "розвантаження"}`;
        const c = city(country, place);
        return c ? `${word} ${c}` : "";
    };
    const ex = customs("export", r.customs_export_country, r.customs_export);
    const im = customs("import", r.customs_import_country, r.customs_import);
    if (ex) lines.push(ex);
    if (r.border_crossing) lines.push(`Перехід ${String(r.border_crossing).trim()}`);
    if (im) lines.push(im);

    const pack = (Array.isArray(r.packaging) ? r.packaging : [])
        .map((p) => `${String(p.type || "").toLowerCase()}${p.qty ? " " + p.qty + " шт" : ""}`.trim()).filter(Boolean).join(", ");
    const cargo = [String(r.cargo || "").trim(), pack].filter(Boolean).join(", ");
    if (cargo) lines.push(cargo.charAt(0).toUpperCase() + cargo.slice(1));
    const w = String(r.weight || "").trim();
    if (w) lines.push(/^до\b/i.test(w) ? w : `До ${w}`);

    const truck = [splitTypes(r.transport_type).join("/"), (r.loading_types || []).length ? "завантаження " + r.loading_types.join(", ").toLowerCase() : ""]
        .filter(Boolean).join(", ");
    if (truck) lines.push(truck.charAt(0).toUpperCase() + truck.slice(1).toLowerCase());
    const temp = tempText(r);
    if (temp && (isRef(r.transport_type) || r.temp_from !== null || r.temp_to !== null)) lines.push(`Температура ${temp}`);
    if (r.trucks_count) lines.push(`${r.trucks_count} авто${r.trucks_period ? " " + r.trucks_period : ""}`);
    const date = formatDesiredDate(r.desired_date, r.desired_date_to);
    if (date) lines.push(`Дата завантаження ${date}`);

    // з нотаток — лише умови (без клієнта, цін, ставок)
    const notes = String(r.notes || "").split(/\n/).map((l) => l.trim())
        .filter((l) => l && !/(клієнт|клиент|замовник|ставк|ціна|цена|маржа|бюджет|оплат|€|eur|usd|\$|грн|uah|zł|pln|руб)/i.test(l));
    if (notes.length) lines.push("", ...notes);
    return lines.join("\n").trim();
}

function openCarrierText(r) {
    let box = document.getElementById("carrierTextBox");
    if (!box) {
        box = document.createElement("div");
        box.id = "carrierTextBox";
        box.className = "ctx-ov";
        box.innerHTML = `<div class="ctx-card" role="dialog">
            <div class="ctx-head"><b>Текст перевізнику</b><button type="button" class="ctx-x" data-ctx="close" title="Закрити">&times;</button></div>
            <textarea class="ctx-text" rows="10"></textarea>
            <div class="ctx-note">Клієнта і ціни сюди не додаємо. Текст можна правити перед копіюванням.</div>
            <div class="ctx-acts">
                <button type="button" class="ctx-go" data-ctx="copy"><i class='bx bx-copy'></i> Скопіювати</button>
                <button type="button" class="ctx-link" data-ctx="reset">Скинути зміни</button>
            </div>
        </div>`;
        document.body.appendChild(box);
        box.addEventListener("click", async (e) => {
            const k = e.target.closest("[data-ctx]")?.dataset.ctx;
            if (e.target === box || k === "close") { box.hidden = true; return; }
            const ta = box.querySelector(".ctx-text");
            if (k === "reset") ta.value = carrierTextOf(box._r);
            if (k === "copy") {
                try { await navigator.clipboard.writeText(ta.value); } catch (_) { ta.select(); document.execCommand("copy"); }
                const b = e.target.closest(".ctx-go");
                b.innerHTML = "<i class='bx bx-check'></i> Скопійовано";
                setTimeout(() => { box.hidden = true; b.innerHTML = "<i class='bx bx-copy'></i> Скопіювати"; }, 700);
            }
        });
        document.addEventListener("keydown", (e) => { if (e.key === "Escape" && !box.hidden) { e.stopPropagation(); box.hidden = true; } }, true);
    }
    box._r = r;
    box.querySelector(".ctx-text").value = carrierTextOf(r);
    box.hidden = false;
    setTimeout(() => box.querySelector(".ctx-text").focus(), 30);
}

/* ================================================================= *
 * Вигляд списку запитів: рядками (таблиця) або квадратиками (картки) *
 * ================================================================= */
(function () {
    const KEY = "fura_test_req_view"; // типово — таблиця (окремо від робочої CRM)
    const area = document.getElementById("tableScrollArea");
    const sw = document.getElementById("reqView");
    if (!area || !sw) return;
    const get = () => { try { return localStorage.getItem(KEY) === "tiles" ? "tiles" : "rows"; } catch (e) { return "rows"; } };
    // Кнопка «Фільтри»: у квадратиках рядок фільтрів (Клієнт · Тип · Звідки…) ховається і показується за потреби
    const FKEY = "fura_req_filters_open";
    const fb = document.createElement("button");
    fb.type = "button";
    fb.className = "btn btn-secondary req-fbtn";
    fb.title = "Показати / сховати фільтри (Клієнт, Тип, Звідки, Куди, Статус, Sales…)";
    sw.before(fb);
    const fOpen = () => { try { return localStorage.getItem(FKEY) === "1"; } catch (e) { return false; } };
    const paintF = () => {
        const n = Object.keys(typeof activeFilters !== "undefined" ? activeFilters : {}).filter((k) => activeFilters[k]).length;
        const open = fOpen();
        area.classList.toggle("req-fhide", !open);
        fb.classList.toggle("on", open);
        fb.setAttribute("aria-expanded", String(open));
        fb.innerHTML = `<i class="bx bx-slider-alt"></i> Фільтри${n ? ` <b class="req-fn">${n}</b>` : ""} <i class="bx bx-chevron-${open ? "up" : "down"}"></i>`;
    };
    fb.addEventListener("click", () => { try { localStorage.setItem(FKEY, fOpen() ? "0" : "1"); } catch (e) { /* */ } paintF(); });
    window.furaReqFiltersPaint = paintF;
    const apply = (v) => {
        area.classList.toggle("fura-tiles", v === "tiles");
        sw.querySelectorAll("[data-view]").forEach((b) => b.classList.toggle("on", b.dataset.view === v));
        fb.hidden = v !== "tiles"; // у рядках це заголовки колонок — їх не ховаємо
        paintF();
    };
    sw.addEventListener("click", (e) => {
        const v = e.target.closest("[data-view]")?.dataset.view;
        if (!v) return;
        try { localStorage.setItem(KEY, v); } catch (err) { /* без пам'яті */ }
        apply(v);
        area.scrollTop = 0;
    });
    apply(get());
})();


/* Картка запиту — панеллю праворуч (комп'ютер): список лишається видимим і клікабельним. Кнопка ⤢ — на весь екран. */
(function () {
    const KEY = "fura_test_req_panel";
    const acts = document.querySelector("#requestCardOverlay .carrier-card-actions");
    if (!acts) return;
    const on = () => { try { return localStorage.getItem(KEY) !== "0"; } catch (e) { return true; } };
    const b = document.createElement("button");
    b.type = "button"; b.className = "btn-card-edit rc-panel-btn";
    const paint = () => {
        document.documentElement.classList.toggle("fura-rpanel", on());
        b.innerHTML = `<i class="bx ${on() ? "bx-expand" : "bx-sidebar"}"></i>`;
        b.title = on() ? "Відкривати картку вікном по центру" : "Відкривати картку панеллю праворуч";
        b.setAttribute("aria-label", b.title);
    };
    b.addEventListener("click", () => { try { localStorage.setItem(KEY, on() ? "0" : "1"); } catch (e) { /* */ } paint(); });
    acts.prepend(b);
    paint();
})();

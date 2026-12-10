/* ================================================================= *
 * 1. ІНІЦІАЛІЗАЦІЯ SUPABASE ТА ЕЛЕМЕНТІВ ІНТЕРФЕЙСА                 *
 * ================================================================= */

const SUPABASE_URL = "https://prbfscwmemshwigiftha.supabase.co";
const SUPABASE_KEY =
    "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InByYmZzY3dtZW1zaHdpZ2lmdGhhIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTA0MjA4MzEsImV4cCI6MjEwNTk5NjgzMX0.3o4STZHL9hpamTCNofPemPTDWyWfR3xOK6TZnUXlWyE";

var sbClient = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY);

// Функція для виходу з акаунта
async function logout() {
    await sbClient.auth.signOut();
    window.location.href = "login.html";
}

// Глобальні змінні для сортування та кешування
let currentSortColumn = null;
let currentSortAscending = true;
let allCarriersCache = []; // Кеш даних для фільтрів стовпців
let activeFilterColumn = null;
let activeFiltersState = {}; // Стан активних фільтрів по колонках

// Сторінки таблиці: показуємо по 100 перевізників, щоб сторінка не гальмувала
const PAGE_SIZE = 100;
let currentPage = 1;
let searchTimer = null;

// Список областей України — використовується для випадаючого меню
// "Напрямки в Україні" (і має ті самі назви, що й "Область України").
const UKRAINE_OBLASTS = [
    "ВІННИЦЬКА ОБЛ.",
    "ВОЛИНСЬКА ОБЛ.",
    "ДНІПРОПЕТРОВСЬКА ОБЛ.",
    "ДОНЕЦЬКА ОБЛ.",
    "ЖИТОМИРСЬКА ОБЛ.",
    "ЗАКАРПАТСЬКА ОБЛ.",
    "ЗАПОРІЗЬКА ОБЛ.",
    "ІВАНО-ФРАНКІВСЬКА ОБЛ.",
    "КИЇВСЬКА ОБЛ.",
    "КІРОВОГРАДСЬКА ОБЛ.",
    "ЛУГАНСЬКА ОБЛ.",
    "ЛЬВІВСЬКА ОБЛ.",
    "МИКОЛАЇВСЬКА ОБЛ.",
    "ОДЕСЬКА ОБЛ.",
    "ПОЛТАВСЬКА ОБЛ.",
    "РІВНЕНСЬКА ОБЛ.",
    "СУМСЬКА ОБЛ.",
    "ТЕРНОПІЛЬСЬКА ОБЛ.",
    "ХАРКІВСЬКА ОБЛ.",
    "ХЕРСОНСЬКА ОБЛ.",
    "ХМЕЛЬНИЦЬКА ОБЛ.",
    "ЧЕРКАСЬКА ОБЛ.",
    "ЧЕРНІВЕЦЬКА ОБЛ.",
    "ЧЕРНІГІВСЬКА ОБЛ.",
    "М. КИЇВ",
];

// Список країн (закордонні напрямки) — для випадаючого меню.
const COUNTRIES = [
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

const modalOverlay = document.getElementById("modalOverlay");
const openModalBtn = document.getElementById("openModalBtn");
const closeModalBtn = document.getElementById("closeModalBtn");
const cancelBtn = document.getElementById("cancelBtn");
const addCarrierForm = document.getElementById("addCarrierForm");
const carriersTableBody = document.getElementById("carriersTableBody");
const searchInput = document.getElementById("searchInput");
// Опціональні "швидкі" фільтри (можуть бути відсутні в розмітці — тоді просто ігноруються)
const filterTrailer = document.getElementById("filterTrailer");
const filterRegion = document.getElementById("filterRegion");

if (openModalBtn)
    openModalBtn.addEventListener("click", () => {
        resetForm();
        modalOverlay.classList.add("active");
    });

const closeModal = () => modalOverlay.classList.remove("active");
if (closeModalBtn) closeModalBtn.addEventListener("click", closeModal);
// «Відміна»: у картці — повертаємось до перегляду, у вікні — закриваємо вікно
if (cancelBtn) cancelBtn.addEventListener("click", () => {
    const id = typeof exitInlineEdit === "function" ? exitInlineEdit() : null;
    if (id) openCarrierCard(id);
    else closeModal();
});

// Закриття модалки по кліку на затемнений фон (за межами білого вікна)
if (modalOverlay) {
    modalOverlay.addEventListener("click", (e) => {
        if (e.target === modalOverlay) closeModal();
    });
}

// ПРИВ'ЯЗКА ФІЛЬТРІВ І ПОШУКУ
// Пошук фільтрує вже завантажений список (без нового запиту до бази)
// і чекає 250 мс після останньої літери, щоб не перемальовувати на кожну.
// Номер тягача → перевізник (з митних даних carrier_routes.plates)
let plateHits = { q: "", codes: new Set() };
const PLATE_CYR2LAT = { А: "A", В: "B", С: "C", Е: "E", Н: "H", І: "I", К: "K", М: "M", О: "O", Р: "P", Т: "T", Х: "X" };
async function lookupPlate(q) {
    const up = String(q || "").toUpperCase().replace(/[\s\-]/g, "");
    if (up.length < 4 || !/\d/.test(up) || !/[A-ZА-ЯІЇЄ]/.test(up) || !/^[A-ZА-ЯІЇЄ0-9]+$/.test(up)) {
        plateHits = { q: "", codes: new Set() };
        return;
    }
    const lat = up.replace(/[АВСЕНІКМОРТХ]/g, (ch) => PLATE_CYR2LAT[ch] || ch);
    try {
        const { data } = await sbClient.from("carrier_routes").select("edrpou").ilike("plates", `%${lat}%`).limit(300);
        plateHits = { q, codes: new Set((data || []).map((r) => String(r.edrpou || "").replace(/\D/g, "").replace(/^0+/, ""))) };
    } catch (e) {
        plateHits = { q: "", codes: new Set() };
    }
}
const plateMatch = (item, q) =>
    plateHits.q === q && plateHits.codes.size > 0 && plateHits.codes.has(String(item.edrpou || "").replace(/\D/g, "").replace(/^0+/, ""));

if (searchInput) {
    searchInput.addEventListener("input", () => {
        clearTimeout(searchTimer);
        searchTimer = setTimeout(async () => {
            await lookupPlate(searchInput.value.trim());
            currentPage = 1;
            renderCarriers();
        }, 250);
    });
}
// Верхній пошук FURA на цій сторінці ще й фільтрує таблицю (окреме поле пошуку прибрано)
(function linkTopSearch() {
    if (!searchInput || new URLSearchParams(location.search).get("cpop") === "1") return;
    const hook = () => {
        const top = document.getElementById("gsInput");
        if (!top) return false;
        if (searchInput.value && !top.value) top.value = searchInput.value; // збережений пошук
        const sync = () => {
            if (searchInput.value === top.value) return;
            searchInput.value = top.value;
            searchInput.dispatchEvent(new Event("input"));
        };
        ["input", "search", "keyup", "change"].forEach((ev) => top.addEventListener(ev, sync));
        return true;
    };
    if (!hook()) {
        let n = 0;
        const t = setInterval(() => (hook() || ++n > 40) && clearInterval(t), 150);
    }
})();

if (filterTrailer) {
    filterTrailer.addEventListener("change", () => {
        currentPage = 1;
        renderCarriers();
    });
}
if (filterRegion) {
    filterRegion.addEventListener("change", () => {
        currentPage = 1;
        renderCarriers();
    });
}

// Закриваємо випадаюче вікно фільтра по кліку будь-де поза ним
document.addEventListener("click", () => {
    const dropdown = document.getElementById("columnFilterDropdown");
    if (dropdown && dropdown.style.display === "block") {
        closeColumnFilter();
    }
});

// Esc закриває картку перевізника
document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") closeCarrierCard();
});

/*/ Завантажуємо дані при відкритті сторінки
document.addEventListener("DOMContentLoaded", () => {
    loadCarriers();
    setupScrollTopButton();
    renderDirectionSelects();
});*/

// Завантажуємо дані при відкритті сторінки + Перевірка авторизації
document.addEventListener("DOMContentLoaded", async () => {
    const {
        data: { session },
    } = await sbClient.auth.getSession();

    // Якщо користувач не залогінений — перенаправляємо на login.html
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

    restoreCarriersView();
    // carriers.html?open=<id> — одразу картка перевізника (посилання з AI-помічника)
    const openCarrierId = new URLSearchParams(location.search).get("open");
    loadCarriers().then(() => {
        if (openCarrierId) openCarrierCard(openCarrierId);
        if (CARRIER_POPUP) carrierPopupReady(openCarrierId);
    });
    setupScrollTopButton();
    renderDirectionSelects();

    // З головної сторінки: carriers.html?new=1 — одразу форма нового перевізника
    if (new URLSearchParams(location.search).get("new") === "1") {
        resetForm();
        modalOverlay.classList.add("active");
        history.replaceState(null, "", location.pathname);
    }
});

/* ================================================================= *
 * 1.1 ДОПОМІЖНІ ФУНКЦІЇ ВІДОБРАЖЕННЯ                                *
 * ================================================================= */

// Формує рядок "Ім'я: телефон [іконка Viber]".
// Іконка веде на viber://chat?number=... — це ВІДКРИВАЄ ЧАТ у Viber
// (можна побачити ім'я/фото профілю), а не одразу дзвонить.
function renderContactLine(person, phone, withCopy) {
    if (!person && !phone) return "";
    // У полі може бути кілька номерів через кому — кожен зі своєю іконкою Viber
    const phones = String(phone || "")
        .split(/[,;]/)
        .map((p) => p.trim())
        .filter(Boolean)
        .map((p) => {
            const digits = p.replace(/\D/g, "");
            const viber = digits.length >= 9
                ? ` <a href="viber://chat?number=%2B${digits}" target="_blank" class="viber-link" title="Відкрити чат у Viber"><i class='bx bxs-message-rounded-dots'></i></a>`
                : "";
            const copy = withCopy && digits.length >= 6
                ? ` <button type="button" class="qe-copy qe-copy-phone" data-copy="${escapeHtml(p)}" title="Копіювати номер"><i class='bx bx-copy'></i></button>`
                : "";
            return `<span class="phone-line">${escapeHtml(p)}${viber}${copy}</span>`;
        })
        .join("");
    return `${person ? `<strong>${escapeHtml(person)}:</strong> ` : ""}${phones}`;
}

// Формує HTML для круглого аватара перевізника. Якщо URL фото не вказаний
// або картинка не завантажилась (бите посилання) — показуємо заглушку-іконку.
function renderAvatar(logoUrl) {
    if (!logoUrl) {
        return `<div class="carrier-avatar-placeholder" title="Фото не додано"><i class='bx bx-car'></i></div>`;
    }
    const safeUrl = escapeHtml(logoUrl);
    return `<img src="${safeUrl}" class="carrier-avatar" alt="Фото перевізника"
                onerror="this.onerror=null; this.outerHTML='<div class=\\'carrier-avatar-placeholder\\' title=\\'Фото не завантажилось\\'><i class=\\'bx bx-image-alt\\'></i></div>';">`;
}

// Форматує ISO-дату у зручний вигляд "28.09.2026, 15:42" для відображення
// часу останньої зміни заміток.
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

// Формує іконку-посилання на зовнішній профіль перевізника (Lardi-Trans тощо).
function renderProfileLink(profileUrl) {
    if (!profileUrl) return "";
    const safeUrl = escapeHtml(profileUrl);
    return `<a href="${safeUrl}" target="_blank" rel="noopener" class="profile-link-icon" title="Відкрити профіль"><i class='bx bx-link-external'></i></a>`;
}

/* ================================================================= *
 * 1.2 КНОПКА "НАВЕРХ" ДЛЯ СПИСКУ ПЕРЕВІЗНИКІВ                       *
 * ================================================================= */

function setupScrollTopButton() {
    const scrollArea = document.getElementById("tableScrollArea");
    const btn = document.getElementById("scrollTopBtn");
    if (!scrollArea || !btn) return;

    scrollArea.addEventListener("scroll", () => {
        if (scrollArea.scrollTop > 200) {
            btn.classList.add("visible");
        } else {
            btn.classList.remove("visible");
        }
    });

    btn.addEventListener("click", () => {
        scrollArea.scrollTo({ top: 0, behavior: "smooth" });
    });
}

/* ================================================================= *
 * 1.3 ЗГОРТАННЯ/РОЗГОРТАННЯ ЛІВОЇ БІЧНОЇ ПАНЕЛІ                     *
 * ================================================================= */

function toggleSidebar() {
    document.body.classList.toggle("sidebar-collapsed");

    const icon = document.querySelector("#sidebarToggleBtn i");
    if (icon) {
        icon.classList.toggle("bx-chevron-left");
        icon.classList.toggle("bx-chevron-right");
    }
}

/* ================================================================= *
 * 1.4 МОДАЛЬНЕ ВІКНО "ШЛЯХ" — ПЕРЕВІРКА ТРАНСПОРТНИХ ЗАСОБІВ         *
 * ================================================================= */

const shlyahModalOverlay = document.getElementById("shlyahModalOverlay");
const closeShlyahModalBtn = document.getElementById("closeShlyahModalBtn");
const shlyahIframe = document.getElementById("shlyahIframe");
const shlyahBackBtn = document.getElementById("shlyahBackBtn");
const SHLYAH_URL = "https://shlyah.dsbt.gov.ua/lc.html";

function resetShlyahIframe() {
    if (shlyahIframe) shlyahIframe.src = SHLYAH_URL;
}

function openShlyahModal() {
    if (shlyahModalOverlay) shlyahModalOverlay.classList.add("active");
    resetShlyahIframe(); // щоразу відкриваємо чисту форму пошуку
}

function closeShlyahModal() {
    if (shlyahModalOverlay) shlyahModalOverlay.classList.remove("active");
}

if (shlyahBackBtn) shlyahBackBtn.addEventListener("click", resetShlyahIframe);

if (closeShlyahModalBtn)
    closeShlyahModalBtn.addEventListener("click", closeShlyahModal);

if (shlyahModalOverlay) {
    shlyahModalOverlay.addEventListener("click", (e) => {
        if (e.target === shlyahModalOverlay) closeShlyahModal();
    });
}

/* ================================================================= *
 * 1.5 КАРТКА ПЕРЕВІЗНИКА (відкривається кліком по рядку в таблиці)   *
 * ================================================================= */

const carrierCardOverlay = document.getElementById("carrierCardOverlay");
let currentCardCarrierId = null;

if (carrierCardOverlay) {
    carrierCardOverlay.addEventListener("click", (e) => {
        if (e.target === carrierCardOverlay) closeCarrierCard();
    });
}

function closeCarrierCard() {
    exitInlineEdit();
    const wasOpen = carrierCardOverlay?.classList.contains("active");
    if (carrierCardOverlay) carrierCardOverlay.classList.remove("active");
    const id = currentCardCarrierId;
    currentCardCarrierId = null;
    setCarrierUrlParam("open", null);
    if (wasOpen && id && typeof CARRIER_POPUP !== "undefined" && !CARRIER_POPUP) showCarrierInList(id);
}

// Закрили картку — показуємо, де цей перевізник у списку (переходимо на його сторінку, підсвічуємо)
let lastFilteredIds = [];
const lastCarrierId = () => new URLSearchParams(location.search).get("last") || "";
// Кого щойно змінювали (у цій вкладці) — у списку позначаємо ✏️
const editedCarrierId = () => { try { return sessionStorage.getItem("fura_carrier_edited") || ""; } catch (e) { return ""; } };
// «✓ Пробито»: запам'ятовуємо в базі, хто і коли перевіряв (Lardi) або редагував перевізника — видно в «Черзі»
let furaMyName = null;
async function furaWhoAmI() {
    if (furaMyName !== null) return furaMyName;
    try {
        const { data } = await sbClient.auth.getSession();
        const email = (data?.session?.user?.email || "").toLowerCase();
        const { data: st } = await sbClient.from("staff").select("full_name").ilike("email", email).limit(1);
        furaMyName = st?.[0]?.full_name || email.split("@")[0] || "";
    } catch (e) { furaMyName = ""; }
    return furaMyName;
}
window.furaMarkEdited = (id, how = "edit") => {
    try { sessionStorage.setItem("fura_carrier_edited", String(id)); } catch (e) { /* */ }
    if (!id) return;
    furaWhoAmI().then((who) => sbClient.from("carriers").update({ checked_at: new Date().toISOString(), checked_by: who || null, checked_how: how }).eq("id", id))
        .then((r) => { if (r?.error && !/checked_/.test(r.error.message || "")) console.warn("checked:", r.error.message); }) // ще не запущено carriers_checked.sql — мовчки
        .catch(() => {});
};
function showCarrierInList(id) {
    id = String(id);
    let tr = carriersTableBody?.querySelector(`tr[data-carrier-id="${CSS.escape(id)}"]`);
    if (!tr) {
        const idx = lastFilteredIds.indexOf(id);
        if (idx < 0) return;
        currentPage = Math.floor(idx / PAGE_SIZE) + 1;
        renderCarriers();
        tr = carriersTableBody?.querySelector(`tr[data-carrier-id="${CSS.escape(id)}"]`);
    }
    if (!tr) return;
    carriersTableBody.querySelectorAll("tr.carrier-last").forEach((r) => r.classList.remove("carrier-last"));
    tr.classList.add("carrier-last");
    if (String(id) === editedCarrierId()) tr.classList.add("carrier-edited");
    tr.scrollIntoView({ block: "center", behavior: "smooth" });
    tr.classList.remove("row-flash");
    void tr.offsetWidth;
    tr.classList.add("row-flash");
}

// ?open=<id> — відкрита картка, ?last=<id> — з ким працювали останнім:
// після оновлення сторінки (напр. після збереження) повертаємось до того ж перевізника
function setCarrierUrlParam(key, val) {
    const p = new URLSearchParams(location.search);
    if (val) p.set(key, val);
    else p.delete(key);
    const qs = p.toString();
    history.replaceState(history.state, "", location.pathname + (qs ? "?" + qs : "") + location.hash);
}

// Редагувати з картки: форма відкривається прямо в картці (без другого вікна)
let inlineEditId = null;
const carrierFormHome = addCarrierForm ? addCarrierForm.parentElement : null;
async function editFromCard() {
    const id = currentCardCarrierId;
    if (!id || !addCarrierForm) return;
    await editCarrier(id, true);
    const body = document.getElementById("carrierCardBody");
    if (!body) return;
    inlineEditId = id;
    body.innerHTML = `<div class="cc-edit-head"><div class="cc-edit-ava" id="ccEditAva"></div><div><b>Редагування перевізника</b><span>Зміни з'являться в картці одразу після «Зберегти»</span></div></div>`;
    body.appendChild(addCarrierForm);
    const logo = document.getElementById("logo_url");
    const ava = document.getElementById("ccEditAva");
    const paint = () => (ava.innerHTML = renderAvatar(logo?.value.trim()));
    paint();
    logo?.addEventListener("input", paint);
    body.classList.add("cc-editing");
    const eb = document.querySelector("#carrierCardOverlay .btn-card-edit");
    if (eb) eb.style.display = "none";
    document.querySelector("#carrierCardOverlay .carrier-card-modal")?.scrollTo(0, 0);
    addCarrierForm.querySelector("input:not([type=hidden])")?.focus();
}
function exitInlineEdit() {
    if (!inlineEditId) return null;
    const id = inlineEditId;
    inlineEditId = null;
    if (carrierFormHome && addCarrierForm) carrierFormHome.appendChild(addCarrierForm);
    document.getElementById("carrierCardBody")?.classList.remove("cc-editing");
    const eb = document.querySelector("#carrierCardOverlay .btn-card-edit");
    if (eb) eb.style.display = "";
    resetForm();
    return id;
}

// Коротке посилання для показу: lardi-trans.com/log/user/123…
function shortUrl(u) {
    const t = String(u || "").replace(/^https?:\/\/(www\.)?/i, "").replace(/\/$/, "");
    return t.length > 38 ? t.slice(0, 36) + "…" : t;
}

// Додаткові контакти (3-й, 4-й…) — поле extra_contacts: [{name, phone}]
function extraContactsOf(item) {
    const v = item?.extra_contacts;
    if (Array.isArray(v)) return v.filter((c) => c && (c.name || c.phone));
    if (typeof v === "string") { try { return JSON.parse(v) || []; } catch (e) { return []; } }
    return [];
}

// Список контактів у картці: кожен клікається для редагування + «Додати контакт»
// Позначка в списку: чи перевірив перевізника бот Lardi
function lardiCheckBadge(item) {
    if (!item.lardi_checked_at) return "";
    const when = formatDateTime(item.lardi_checked_at);
    if (item.lardi_found) {
        const r = item.lardi_rating != null && item.lardi_rating !== "" ? ` ★${escapeHtml(item.lardi_rating)}` : "";
        return `<span class="lardi-chk lardi-chk-ok" title="Бот перевірив у Lardi ${escapeHtml(when)} — знайдено">L ✓${r}</span>`;
    }
    return `<span class="lardi-chk lardi-chk-no" title="Бот перевірив у Lardi ${escapeHtml(when)} — не знайдено">L ✗</span>`;
}

function contactsListHtml(item) {
    const rows = [];
    if (item.contact_person_1 || item.phone_1) rows.push(["c1", item.contact_person_1, item.phone_1]);
    if (item.contact_person_2 || item.phone_2) rows.push(["c2", item.contact_person_2, item.phone_2]);
    extraContactsOf(item).forEach((c, i) => rows.push(["x" + i, c.name, c.phone]));
    // Той самий номер двічі (напр. «380…» і «+380…») — показуємо один раз; різні імена — через « / »
    const key = (p) => String(p || "").split(/[,;]/).map((x) => x.replace(/\D/g, "").slice(-9)).filter((x) => x.length === 9).sort().join("|");
    const seen = new Map();
    for (let i = 0; i < rows.length; i++) {
        const k = key(rows[i][2]);
        if (!k) continue;
        if (seen.has(k)) {
            const first = rows[seen.get(k)];
            const n = String(rows[i][1] || "").trim();
            if (n && !String(first[1] || "").toLowerCase().split(" / ").includes(n.toLowerCase())) first[1] = first[1] ? `${first[1]} / ${n}` : n;
            rows.splice(i--, 1);
        } else seen.set(k, i);
    }
    return rows
        .map(([k, n, p]) => `<div class="qe qe-block qe-contact" data-qe="${k}" title="Двічі натисніть або ✎, щоб змінити">${renderContactLine(n, p, true)}<span class="qe-tools"><button type="button" class="qe-pen" title="Змінити ім'я / номер">✎</button><button type="button" class="qe-x" title="Видалити контакт">✕</button></span></div>`)
        .join("") + `<button type="button" class="qe-add-btn" data-qe-add="contact"><i class='bx bx-plus'></i> Додати контакт</button>`;
}

// Один рядок "підпис — значення" в картці
// ⚖ Орієнтовна вантажопідйомність / об'єм за типом причепа (коли поля порожні).
// Точні цифри з'являються самі, коли машина перевізника потрапляє в Чергу (вага причепа з техпаспорту).
const CAP_TYPICAL = [
    [/мега|mega|jumbo/i, "мега-тент", [22, 24], [96, 100]],
    [/реф|рефриж|холод|ref/i, "реф", [20, 22], [80, 88]],
    [/ізотерм|изотерм/i, "ізотерм", [21, 23], [82, 90]],
    [/зерно|самоскид|самосвал/i, "зерновоз / самоскид", [22, 25], [45, 60]],
    [/цистерн/i, "цистерна", [22, 25], null],
    [/контейнер/i, "контейнеровоз", [22, 26], [33, 76]],
    [/автовоз|платформ|трал|бортов/i, "платформа / борт", [22, 25], null],
    [/фургон/i, "фургон", [21, 23], [80, 90]],
    [/тент|штора/i, "тент", [22, 24], [82, 92]],
];
function capEstimate(item) {
    const kinds = String(item.trailer_type || "").split(/[;,/]/).map((t) => t.trim()).filter(Boolean)
        .map((t) => CAP_TYPICAL.find(([re]) => re.test(t))).filter(Boolean);
    if (!kinds.length) return null;
    const uniq = [...new Set(kinds)];
    const rng = (k) => {
        const xs = uniq.map((u) => u[k]).filter(Boolean);
        return xs.length ? [Math.min(...xs.map((x) => x[0])), Math.max(...xs.map((x) => x[1]))] : null;
    };
    return { names: uniq.map((u) => u[1]).join(", "), t: rng(2), v: rng(3) };
}
// значення поля або сіра оцінка «≈ 22–24»
function capCell(item, field, unit) {
    if (item[field]) return `${escapeHtml(item[field])} ${unit}`;
    const e = capEstimate(item);
    const r = e && (field === "tonnage" ? e.t : e.v);
    if (!r) return `— ${unit}`;
    return `<span class="cap-est" title="Орієнтовно — типово для: ${escapeHtml(e.names)}. Точні цифри з'являться, коли машина цього перевізника буде в Черзі (за вагою причепа).">≈ ${r[0]}–${r[1]} ${unit}</span>`;
}
(() => {
    const st = document.createElement("style");
    st.textContent = ".grp-prof{margin-top:4px;font-size:13px}.grp-prof small{color:#94a3b8;margin-left:4px}.cap-est{color:#94a3b8;font-style:italic;white-space:nowrap;cursor:help}";
    document.head.appendChild(st);
})();

// Профілі Lardi пов'язаних компаній (той самий власник) — під власним профілем у картці
function groupProfilesHtml(item) {
    if (!item?.group_id || typeof allCarriersCache === "undefined") return "";
    const own = String(item.profile_url || "").replace(/\/+$/, "");
    const seen = new Set([own]);
    return allCarriersCache.filter((c) => c.group_id === item.group_id && String(c.id) !== String(item.id) && c.profile_url)
        .filter((c) => { const u = String(c.profile_url).replace(/\/+$/, ""); if (seen.has(u)) return false; seen.add(u); return true; })
        .map((c) => `<div class="grp-prof">🔗 <a href="${escapeHtml(c.profile_url)}" target="_blank" rel="noopener" class="qe-link">${escapeHtml(shortUrl(c.profile_url))} <i class='bx bx-link-external'></i></a> <small>${escapeHtml(c.name || "")}</small></div>`).join("");
}

// ── Заготовки в картці: клік — є / немає (Тип причепу, Додатково) ──
const PRESET_TRAILERS = ["ТЕНТ", "РЕФ", "ІЗОТЕРМ", "ЦІЛЬНОМЕТ", "КОНТЕЙНЕРОВОЗ", "МЕГА", "СЦЕПКА", "БУС", "ЦИСТЕРНА", "ЗЕРНОВОЗ", "САМОСКИД", "ПЛАТФОРМА", "ТРАЛ", "АВТОВОЗ"];
const PRESET_EXTRA = [
    ["ADR", /^(adr|адр)$/i], ["ЕКМТ", /^(екмт|єкмт|ekmt|cemt)$/i], ["1-24", /^1\s*[-–]\s*24$/],
    ["CMR-страхування", /^(cmr|смр)([\s-]*(страх\S*|insurance))?$/i], ["T1", /^(t1|т1)$/i], ["TIR", /^(tir|тір|тир)$/i],
    ["Догруз / LTL", /^(догруз\S*|ltl|догруз\s*\/\s*ltl)$/i], ["Гідроборт", /^гідроборт$/i], ["Коники", /^коники$/i],
    ["Термописець", /^термописець$/i], ["GPS", /^(gps|джипіес)$/i],
];
const splitTrailers = (v) => String(v || "").split(/[;,]/).map((t) => t.trim()).filter(Boolean);
const splitExtra = (v) => String(v || "").split(/\s*[,;]\s*/).map((t) => t.trim()).filter(Boolean);
// Типові класи машин (групи — щоб швидко знайти потрібне)
const PRESET_NUM = {
    tonnage: { unit: "т", groups: [
        ["Бус", ["1", "1.5", "2", "3", "3.5"]],
        ["Середні", ["5", "6", "7", "8", "10", "12", "15", "16.5"]],
        ["Фури", ["18", "18.5", "19", "19.5", "20", "20.5", "21", "21.5", "22", "22.5", "23", "23.5", "24", "24.5", "25"]],
        ["Спец", ["26", "30", "40"]],
    ] },
    volume: { unit: "м³", groups: [
        ["Бус", ["10", "14", "18", "20", "22"]],
        ["Середні", ["30", "33", "36", "40", "45", "50", "55"]],
        ["Фури", ["60", "67", "76", "82", "86", "90", "92"]],
        ["Великі", ["96", "100", "105", "110", "120"]],
    ] },
};
const PRESET_HINT = {
    tonnage: { "1": "бус до 1 т", "1.5": "бус", "3.5": "Sprinter / Crafter", "5": "«п'ятитонник»", "10": "одиночка 12–15 т", "15": "одиночка 18 т / мала зчіпка", "20": "реф / зчіпка", "22": "тент 13,6 м", "24": "легкий тягач + причіп", "25": "самоскид / зерновоз", "26": "самоскид / цистерна", "40": "трал (негабарит)" },
    volume: { "14": "бус 3,5 т", "20": "бус 4–5 т", "33": "контейнер 20'", "36": "5-тонник", "45": "10-тонник / зерновоз", "55": "одиночка 12–15 т", "67": "контейнер 40'", "76": "контейнер 40' HC", "82": "тент / реф 13,6 м", "86": "тент 13,6 м", "92": "тент 13,6 м (2,7 висота)", "100": "мега (3 м висота)", "110": "зчіпка", "120": "зчіпка / автопоїзд" },
};
const numNorm = (v) => String(v ?? "").replace(",", ".").replace(/\s*(т|м³|м3)\s*$/i, "").replace(/\s*-\s*/g, "–").trim();
const splitNums = (v) => String(v ?? "").split(/\s*;\s*|\s*\/\s*|,\s+/).map(numNorm).filter(Boolean);
const PC_OPEN = new Set(); // які рядки розгорнуті (показати всі варіанти)
function presetChipsHtml(item, kind) {
    const open = PC_OPEN.has(kind);
    return `<div class="pc-wrap${open ? " open" : ""}" data-pck="${kind}">${presetChipsInner(item, kind)}<button type="button" class="pc-more">${open ? "▴ згорнути" : "＋ додати / змінити"}</button></div>`;
}
function presetChipsInner(item, kind) {
    if (PRESET_NUM[kind]) {
        // одне значення: клік — вибрати, клік по вибраному — очистити
        const { unit, groups } = PRESET_NUM[kind];
        const curList = splitNums(item[kind]);
        const cur = curList.join(", ");
        const est = !cur && capEstimate(item);
        const r = est && (kind === "tonnage" ? est.t : est.v);
        const typical = r ? `${r[0]}–${r[1]}` : "";
        const all = groups.flatMap(([, l]) => l);
        const chip = (v, extra = "") => {
            const on = curList.includes(v);
            const isTyp = v === typical && !on;
            const hint = isTyp ? `Типово для: ${est.names} — клік, щоб записати` : PRESET_HINT[kind][v] || "";
            return `<button type="button" class="pc-chip${on ? " on" : ""}${isTyp ? " typ" : ""}${extra}" data-pc-v="${escapeHtml(v)}"${hint ? ` title="${escapeHtml(hint)}"` : ""}>${on ? "✓ " : isTyp ? "≈ " : ""}${escapeHtml(v)} ${unit}</button>`;
        };
        const top = [...new Set([typical, ...curList.filter((v) => !all.includes(v))])].filter(Boolean);
        return `<div class="pc-num" data-pc="${kind}">${top.length ? `<div class="pc-chips">${top.map((v) => chip(v)).join("")}</div>` : ""}${groups.map(([lab, l]) => `<div class="pc-grp"><span class="pc-gl">${lab}</span><div class="pc-chips">${l.map((v) => chip(v)).join("")}</div></div>`).join("")}</div>`;
    }
    if (kind === "trailer_type") {
        const have = splitTrailers(item.trailer_type);
        const up = have.map((t) => t.toUpperCase());
        const own = have.filter((t) => !PRESET_TRAILERS.includes(t.toUpperCase()));
        return `<div class="pc-chips" data-pc="trailer_type">${PRESET_TRAILERS.map((t) => `<button type="button" class="pc-chip${up.includes(t) ? " on" : ""}" data-pc-v="${t}">${up.includes(t) ? "✓ " : "+ "}${t}</button>`).join("")}${own.map((t) => `<button type="button" class="pc-chip on" data-pc-v="${escapeHtml(t)}">✓ ${escapeHtml(t)}</button>`).join("")}</div>`;
    }
    const toks = splitExtra(item.additional);
    const on = (re) => toks.some((t) => re.test(t));
    const rest = toks.filter((t) => !PRESET_EXTRA.some(([, re]) => re.test(t)));
    return `<div class="pc-chips" data-pc="additional">${PRESET_EXTRA.map(([lab, re]) => `<button type="button" class="pc-chip${on(re) ? " on" : ""}" data-pc-v="${escapeHtml(lab)}">${on(re) ? "✓ " : "+ "}${escapeHtml(lab)}</button>`).join("")}</div>${rest.length ? `<div class="pc-rest" title="Двічі натисніть, щоб змінити">${escapeHtml(rest.join(", "))}</div>` : ""}`;
}
// новий текст поля після кліку на заготовку
function togglePreset(item, kind, val) {
    if (PRESET_NUM[kind]) {
        // кілька машин — кілька значень: «10, 22»
        const list = splitNums(item[kind]);
        const next = list.includes(val) ? list.filter((v) => v !== val) : [...list, val];
        const num = (v) => parseFloat(String(v).split("–")[0]) || 0;
        return next.sort((a, b) => num(a) - num(b)).join(", ") || null;
    }
    if (kind === "trailer_type") {
        const have = splitTrailers(item.trailer_type);
        const has = have.some((t) => t.toUpperCase() === val.toUpperCase());
        const next = has ? have.filter((t) => t.toUpperCase() !== val.toUpperCase()) : [...have, val];
        return next.join(";") || null;
    }
    const toks = splitExtra(item.additional);
    const re = (PRESET_EXTRA.find(([lab]) => lab === val) || [])[1] || new RegExp(`^${val.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`, "i");
    const has = toks.some((t) => re.test(t));
    const next = has ? toks.filter((t) => !re.test(t)) : [...toks, val];
    return next.join(", ") || null;
}
(() => {
    const st = document.createElement("style");
    st.textContent = `.pc-chips{display:flex;flex-wrap:wrap;gap:5px}
.pc-chips{gap:3px!important}
.pc-chip{border:1px dashed #cbd5e1;background:#f8fafc;color:#94a3b8;border-radius:6px;padding:1px 7px;font-size:11.5px;font-weight:600;cursor:pointer;line-height:1.5;transition:.15s}
.pc-wrap{display:flex;flex-wrap:wrap;align-items:center;gap:3px 6px}
.pc-wrap>.pc-chips,.pc-wrap>.pc-num{display:contents}
.pc-wrap.open>.pc-chips,.pc-wrap.open>.pc-num{display:flex;flex-basis:100%}
.pc-wrap.open>.pc-num{flex-direction:column;gap:3px}
.pc-wrap:not(.open) .pc-chip:not(.on):not(.typ){display:none}
.pc-wrap:not(.open) .pc-gl{display:none}
.pc-wrap:not(.open) .pc-grp,.pc-wrap:not(.open) .pc-num>.pc-chips{display:contents}
.pc-wrap:not(.open) .pc-grp>.pc-chips{display:contents}
.pc-wrap>.pc-est,.pc-wrap>.pc-rest{flex-basis:100%;order:-1}
.pc-wrap>.pc-rest{order:5;margin-top:2px}
.pc-more{border:0;background:none;color:#2563eb;font-size:11.5px;font-weight:600;cursor:pointer;padding:1px 2px;order:4}
.pc-more:hover{text-decoration:underline}
.pc-wrap.open .pc-more{flex-basis:100%;text-align:left}
.pc-chip:hover{border-color:#d4a72c;color:#92650c;background:#fffbeb}
.pc-chip.on{border:1px solid #f0c674;background:#fdf0d5;color:#92650c}
.pc-chip.on:hover{background:#fee2e2;border-color:#fca5a5;color:#b91c1c}
.pc-chip:disabled{opacity:.5;cursor:wait}
.pc-rest{margin-top:6px;color:#0284c7;font-size:13px}
.pc-est{margin-bottom:5px;font-size:13px}
.pc-num{display:flex;flex-direction:column;gap:5px}
.pc-grp{display:flex;gap:6px;align-items:flex-start}
.pc-gl{flex:0 0 52px;font-size:10.5px;color:#94a3b8;padding-top:3px}
.pc-chip.typ{border-style:solid;border-color:#bfdbfe;background:#eff6ff;color:#2563eb}`;
    document.head.appendChild(st);
})();

// «Автопарк» у картці — завжди згорнутий: короткий підсумок, клік — увесь список
function fleetHtml(v) {
    const lines = String(v || "").replace(/([а-яіїєґa-z])([A-ZА-ЯІЇЄ]{2}\d{4}[A-ZА-ЯІЇЄ]{2})/g, "$1 · $2").split("\n").map((l) => l.trim()).filter(Boolean);
    if (!lines.length) return "";
    const head = lines.filter((l) => /^(Тягачів:|Автопарк Lardi)/i.test(l));
    const sum = (head.length ? head : [lines[0]]).join(" · ");
    const more = lines.length - head.length;
    return `<details class="fleet-dt"><summary>${escapeHtml(sum)}${more > 0 ? ` <span class="fleet-more">▾ показати (${more})</span>` : ""}</summary><div class="fleet-body">${escapeHtml(lines.filter((l) => !head.includes(l)).join("\n"))}</div></details>`;
}
(() => {
    const st = document.createElement("style");
    st.textContent = `.fleet-dt summary{list-style:none;cursor:pointer;font-size:13px;line-height:1.45}
.fleet-dt summary::-webkit-details-marker{display:none}
.fleet-more{color:#2563eb;font-weight:600;font-size:12px;white-space:nowrap}
.fleet-dt[open] .fleet-more{display:none}
.fleet-dt[open] summary::after{content:" ▴ згорнути";color:#2563eb;font-weight:600;font-size:12px}
.fleet-body{white-space:pre-line;font-size:12.5px;color:#475569;margin-top:4px;max-height:320px;overflow:auto}`;
    document.head.appendChild(st);
})();

// «▾ Більше» внизу картки: видно лише основне + «Зараз у черзі»; решта — по кліку
function ccMoreSetup(body) {
    if (body._ccMore) return;
    body._ccMore = true;
    const ensure = () => {
        let b = body.querySelector(":scope > .cc-more-btn");
        if (!b) {
            b = document.createElement("button");
            b.type = "button";
            b.className = "cc-more-btn";
            b.addEventListener("click", () => { body.classList.toggle("cc-more"); paint(); if (body.classList.contains("cc-more")) setTimeout(() => b.previousElementSibling?.scrollIntoView?.({ block: "nearest", behavior: "smooth" }), 50); });
        }
        if (body.lastElementChild !== b) body.appendChild(b); // завжди в самому низу
        paint();
    };
    const paint = () => {
        const b = body.querySelector(":scope > .cc-more-btn");
        if (!b) return;
        const open = body.classList.contains("cc-more");
        b.innerHTML = open ? "▴ Згорнути" : "▾ Більше: нотатки, реєстр, відгуки, тягачі, напрямки за митними даними, історія, кабінет";
    };
    new MutationObserver(() => { if (!body.classList.contains("cc-editing")) ensure(); }).observe(body, { childList: true });
    const st = document.createElement("style");
    st.textContent = `#carrierCardBody:not(.cc-more):not(.cc-editing) .card-grid > .card-section-wide,
#carrierCardBody:not(.cc-more):not(.cc-editing) > .card-grid ~ *:not(#eqCardBox):not(.cc-more-btn) { display: none !important; }
#carrierCardBody.cc-editing > .cc-more-btn { display: none; }
.cc-more-btn { display: block; width: 100%; margin: 10px 0 2px; padding: 9px 12px; border: 1px dashed #d6c7a1; border-radius: 12px; background: #fffdf7; color: #92650c; font-weight: 700; font-size: 13px; cursor: pointer; text-align: center; }
.cc-more-btn:hover { background: #fdf6e3; border-style: solid; }`;
    document.head.appendChild(st);
}

function cardRow(label, valueHtml, editKey, copyText) {
    const copy = copyText
        ? `<button type="button" class="qe-copy" data-copy="${escapeHtml(copyText)}" title="Копіювати"><i class='bx bx-copy'></i></button>`
        : "";
    return `
        <div class="card-row${editKey ? " qe" : ""}${copy ? " has-copy" : ""}"${editKey ? ` data-qe="${editKey}" title="Двічі натисніть або ✎, щоб змінити"` : ""}>
            <div class="card-row-label">${label}</div>
            <div class="card-row-value">${valueHtml || "—"}${copy}${editKey ? `<button type="button" class="qe-pen" title="Змінити">✎</button>` : ""}</div>
        </div>`;
}

// Формує відображення країн та їхніх квадратиків/воєводств у картці перевізника
// Однакові країни (напр. дві «ПОЛЬЩА») зливаємо в одну — регіони без повторів
function mergeDestinations(str) {
    const map = new Map();
    String(str || "").split(";").map((x) => x.trim()).filter(Boolean).forEach((pair) => {
        const i = pair.indexOf("-");
        const country = normCountryName(i !== -1 ? pair.substring(0, i) : pair); // «ПОЛЬЩА» і «ПОЛЬША» — одна країна
        const regs = i !== -1 ? pair.substring(i + 1).split(",").map((x) => x.trim()).filter(Boolean) : [];
        const cur = map.get(country) || [];
        regs.forEach((r) => { if (!cur.some((x) => x.toLowerCase() === r.toLowerCase())) cur.push(r); });
        map.set(country, cur);
    });
    return [...map].map(([c, r]) => (r.length ? `${c} - ${r.join(", ")}` : c)).join(";");
}

function renderDestinationsHtml(str) {
    if (!str) return "—";
    return mergeDestinations(str)
        .split(";")
        .map((pair) => {
            const dashIndex = pair.indexOf("-");
            const country = escapeHtml(
                dashIndex !== -1
                    ? pair.substring(0, dashIndex).trim()
                    : pair.trim(),
            );
            const rawRegion = dashIndex !== -1 ? pair.substring(dashIndex + 1).trim() : "";
            // прибираємо сміття, яке колись потрапило з заявок Lardi («бічне, верхнє», розміри, ПІБ…)
            const places = window.furaCleanPlaces ? window.furaCleanPlaces(rawRegion) : rawRegion.split(",").map((x) => x.trim()).filter(Boolean);
            // кожне місто — окремо, щоб дописати воєводство / квадрат (geo-places.js)
            const region = places.map((pl) => `<span class="dest-place" data-country="${country}" data-city="${escapeHtml(pl)}">${escapeHtml(pl)}</span>`).join(", ");

            if (country && region) {
                return `
                <div class="dest-blk" style="margin-bottom: 8px;">
                    <div><span class="badge-country">${country}</span></div>
                    <div style="font-size: 13px; color: #475569; margin-top: 2px; padding-left: 2px;">
                        <strong>Квадрат / Воєводство:</strong> ${region}
                    </div>
                </div>`;
            } else if (country) {
                return `
                <div class="dest-blk dest-blk-short" style="margin-bottom: 8px;">
                    <span class="badge-country">${country}</span>
                </div>`;
            }
            return "";
        })
        .join("");
}

function renderListBadges(str, badgeClass) {
    if (!str) return "";
    return str
        .split(";")
        .map((s) => s.trim())
        .filter(Boolean)
        .map(
            (s) =>
                `<div class="card-badge-line"><span class="${badgeClass}">${escapeHtml(s)}</span></div>`,
        )
        .join("");
}

function openCarrierCard(id) {
    const item = allCarriersCache.find((c) => String(c.id) === String(id));
    if (!item || !carrierCardOverlay) return;

    // Нове відкриття картки — усі блоки згорнуті (carrier-match.js)
    if (!carrierCardOverlay.classList.contains("active")) {
        try { sessionStorage.removeItem("furaCardOpenSecs"); } catch (e) { /* немає */ }
    }
    currentCardCarrierId = item.id;
    setCarrierUrlParam("open", item.id);
    setCarrierUrlParam("last", item.id);

    const name = escapeHtml(item.name || item.company || "—");
    const locationText = [item.city, item.region_ukr]
        .filter(Boolean)
        .map(escapeHtml)
        .join(", ");

    // Зірочки рейтингу (тільки для перегляду)
    const rating = item.rating || 0;
    let starsHtml = `<div class="card-stars">`;
    for (let i = 1; i <= 5; i++) {
        starsHtml += `<i class='bx bxs-star qe-star ${i <= rating ? "active" : ""}' data-star="${i}" title="Оцінка ${i} — двічі натисніть"></i>`;
    }
    starsHtml += `</div>`;

    // Контакти
    let contactsHtml = "";
    if (item.contact_person_1 || item.phone_1) {
        contactsHtml += `<div style="margin-bottom:6px;">${renderContactLine(item.contact_person_1, item.phone_1)}</div>`;
    }
    if (item.contact_person_2 || item.phone_2) {
        contactsHtml += `<div>${renderContactLine(item.contact_person_2, item.phone_2)}</div>`;
    }

    // Нотатки
    const notesHtml = item.notes
        ? `<div style="white-space:pre-wrap; word-break:break-word;">${escapeHtml(item.notes)}</div>` +
          (item.notes_updated_at
              ? `<small style="color:#94a3b8; font-size:11px;">Востаннє змінено: ${formatDateTime(item.notes_updated_at)}</small>`
              : "")
        : "";

    const trailersHtml = item.trailer_type
        ? item.trailer_type
              .split(";")
              .map((t) => t.trim())
              .filter(Boolean)
              .map(
                  (t) =>
                      `<span class="badge badge-warning" style="margin-right:4px;">${escapeHtml(t)}</span>`,
              )
              .join("")
        : "";

    const body = document.getElementById("carrierCardBody");
    if (!body) return;
    // нижні блоки (нотатки, реєстр, відгуки, митні дані…) — сховані; новий перевізник — знову згорнуто
    if (body.dataset.ccMoreFor !== String(item.id)) { body.classList.remove("cc-more"); body.dataset.ccMoreFor = String(item.id); }
    ccMoreSetup(body);

    body.innerHTML = `
        <div class="card-header-block">
            <div class="card-avatar-wrap qe-ava" title="Двічі натисніть, щоб змінити фото">${renderAvatar(item.logo_url)}</div>
            <div class="card-header-info">
                <div class="card-title">
                    ${name}
                    ${renderProfileLink(item.profile_url)}
                </div>
                <div class="card-subtitle">${locationText || "Місцезнаходження не вказано"}</div>
                <div class="card-header-badges">
                    <span class="card-rating-badge"><i class='bx bxs-star'></i> ${rating ? rating : "—"}</span>
                    ${starsHtml}
                    ${item.lardi_rating != null && item.lardi_rating !== "" ? `<a class="card-lardi-badge" href="${escapeHtml(item.profile_url || "#")}" target="_blank" rel="noopener" title="Рейтинг і відгуки в Lardi">Lardi ★ ${escapeHtml(item.lardi_rating)} · 👍 ${Number(item.lardi_reviews_pos) || 0} · 👎 ${Number(item.lardi_reviews_neg) || 0}</a>` : ""}
                </div>
            </div>
        </div>

        <div class="card-grid">
            <div class="card-section" data-def-open="1">
                <div class="card-section-title">🏢 Основне</div>
                ${cardRow("Найменування:", name, "name", item.name || item.company)}
                ${cardRow("ЄДРПОУ / ІПН:", item.edrpou ? `<code>${escapeHtml(item.edrpou)}</code>` : "", "edrpou", item.edrpou)}
                ${cardRow("Директор:", escapeHtml(item.director || ""), "director", item.director)}
                ${cardRow("Область:", escapeHtml(item.region_ukr || ""), "region_ukr")}
                ${cardRow("Місто / Адреса:", escapeHtml(item.city || ""), "city")}
                ${cardRow("Lardi / профіль:", (item.profile_url ? `<a href="${escapeHtml(item.profile_url)}" target="_blank" rel="noopener" class="qe-link">${escapeHtml(shortUrl(item.profile_url))} <i class='bx bx-link-external'></i></a>` : "") + groupProfilesHtml(item), "profile_url")}
                ${cardRow("Фото (посилання):", item.logo_url ? `<span class="qe-link-muted">${escapeHtml(shortUrl(item.logo_url))}</span>` : "", "logo_url")}
            </div>

            <div class="card-section" data-def-open="1">
                <div class="card-section-title">📞 Контакти</div>
                <div class="card-block-text">
                    ${contactsListHtml(item)}
                </div>
            </div>

            <div class="card-section" data-def-open="1">
                <div class="card-section-title">🚛 Техніка</div>
                ${cardRow("Тип причепу:", presetChipsHtml(item, "trailer_type"), "trailer_type")}
                ${cardRow("Об'єм:", presetChipsHtml(item, "volume"), "volume")}
                ${cardRow("Тоннаж:", presetChipsHtml(item, "tonnage"), "tonnage")}
                ${item.fleet_params ? cardRow("Автопарк:", fleetHtml(item.fleet_params)) : ""}
                ${cardRow("Додатково:", presetChipsHtml(item, "additional"), "additional")}
            </div>

            <div class="card-section cc-dirs" data-def-open="1">
                <div class="card-section-title">🧭 Напрямки</div>
                ${cardRow("Закордон:", renderDestinationsHtml(item.destinations), "dirs")}
                ${cardRow("В Україні:", renderListBadges(item.ukraine_directions, "badge-country"), "dirs")}
            </div>

            <div class="card-section card-section-wide">
                <div class="card-section-title">📝 Нотатки</div>
                <div class="card-block-text qe qe-block" data-qe="notes" title="Двічі натисніть або ✎, щоб змінити">${notesHtml || '<span class="qe-add">+ Додати замітку</span>'}<button type="button" class="qe-pen" title="Змінити замітку">✎</button></div>
            </div>
        </div>
    `;

    carrierCardOverlay.classList.add("active");
    window.furaCarrierHistory?.render(item); // історія рейсів і ставок (carrier-history.js)
    window.furaCarrierGroup?.renderCard(item); // пов'язані компанії (carrier-group.js)
    window.furaCarrierRoutes?.renderCard(item); // напрямки з митних даних (carrier-match.js)
    window.furaEcherha?.renderCard(item); // зараз у черзі на кордоні (echerha-card.js)
    window.furaNbCard?.render(item); // вже в Блокноті (nb-card.js)
    window.furaCarrierRegistry?.renderCard(item); // телефони й область з реєстру КВЕД 49.41 (carrier-registry.js)
    window.furaPortalAdmin?.carrierCard(item); // доступ до кабінету перевізника (portal-admin.js)
}

/* ================================================================= *
 * 2. ЗАВАНТАЖЕННЯ ТА ВІДОБРАЖЕННЯ ПЕРЕВІЗНИКІВ У ТАБЛИЦІ              *
 * ================================================================= */

// Завантажує ВСІХ перевізників з бази (частинами по 1000, паралельно)
// і кладе в кеш. Викликається тільки при відкритті сторінки та після
// додавання / зміни / видалення. Пошук, фільтри, сортування і сторінки
// працюють з кешем — миттєво, без звернень до бази.
// Картка відкрита у вікні поверх іншої сторінки (carrier-popup.js): carriers.html?cpop=1&open=<id>
const CARRIER_POPUP = new URLSearchParams(location.search).get("cpop") === "1";

async function loadCarriers() {
    if (CARRIER_POPUP) {
        const id = new URLSearchParams(location.search).get("open");
        const { data, error } = await sbClient.from("carriers").select("*").eq("id", id).limit(1);
        if (error) console.error("Помилка завантаження:", error);
        allCarriersCache = data || [];
        return;
    }
    // 1) Миттєво: показуємо перевізників із пам'яті браузера, 2) тихо довантажуємо з бази лише зміни
    const cached = window.furaCache ? await window.furaCache.get("carriers") : null;
    if (cached && Array.isArray(cached.rows) && cached.rows.length) {
        cached.rows.forEach(prepCarrierSearch);
        allCarriersCache = cached.rows;
        renderCarriers();
        const tooOld = !cached.fullAt || Date.now() - cached.fullAt > 3 * 24 * 3600 * 1000;
        if (!tooOld && (await syncCarriersDelta(cached))) return;
    }
    await loadCarriersFull();
}

function prepCarrierSearch(item) {
    // Один раз готуємо текст для пошуку, щоб не збирати його на кожну літеру
    item._search = [
        item.name, item.company, item.edrpou, item.destinations, item.city, item.fleet_params,
        item.trailer_type, item.quadrant, item.notes, item.ukraine_directions, item.region_ukr,
        item.phone_1, item.phone_2, item.contact_person_1, item.contact_person_2, item.director,
        ...(Array.isArray(item.extra_contacts) ? item.extra_contacts.map((c) => `${c?.name || ""} ${c?.phone || ""}`) : []),
    ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
    // телефони лише цифрами (останні 9): знайдеться і «0503225360», і «+38 050 322-53-60»
    item._phones = [item.phone_1, item.phone_2, ...(Array.isArray(item.extra_contacts) ? item.extra_contacts.map((c) => c?.phone) : [])]
        .flatMap((p) => String(p || "").split(/[,;]/)).map((p) => p.replace(/\D/g, "")).filter((d) => d.length >= 9).map((d) => d.slice(-9)).join(" ");
    return item;
}
// пошук за телефоном у будь-якому форматі: від 6 цифр
function phoneMatch(item, q) {
    const d = String(q || "").replace(/\D/g, "");
    if (d.length < 6 || /[a-zа-яіїєґ]/i.test(q)) return false;
    if (item._phones === undefined) prepCarrierSearch(item);
    return (item._phones || "").includes(d.length > 9 ? d.slice(-9) : d.replace(/^0/, ""));
}

const maxStamp = (rows, f, start) => rows.reduce((m, r) => (r[f] && String(r[f]) > m ? String(r[f]) : m), start || "");

function saveCarriersCache(rows, since, delSince, fullAt) {
    if (!window.furaCache || !rows.length || !rows[0] || !("updated_at" in rows[0])) return; // без carriers_sync.sql не кешуємо
    const clean = rows.map(({ _search, ...r }) => r);
    window.furaCache.set("carriers", { rows: clean, since, delSince, fullAt });
}

// Лише зміни з бази з моменту останнього завантаження (нові/змінені + видалені)
async function syncCarriersDelta(cached) {
    try {
        const since = cached.since;
        if (!since) return false;
        const [chg, del] = await Promise.all([
            sbClient.from("carriers").select("*").gte("updated_at", since).order("updated_at").limit(3000),
            sbClient.from("carriers_deleted").select("id, deleted_at").gte("deleted_at", cached.delSince || since).limit(3000),
        ]);
        if (chg.error || del.error) return false;
        if ((chg.data || []).length >= 3000 || (del.data || []).length >= 3000) return false; // забагато змін — повне завантаження
        const changed = chg.data || [];
        const gone = new Set((del.data || []).map((d) => String(d.id)));
        if (!changed.length && !gone.size) return true;
        const map = new Map(allCarriersCache.map((r) => [String(r.id), r]));
        gone.forEach((id) => map.delete(id));
        changed.forEach((r) => map.set(String(r.id), prepCarrierSearch(r)));
        const rows = [...map.values()].sort((a, b) =>
            String(b.created_at || "").localeCompare(String(a.created_at || "")) || (Number(a.id) - Number(b.id)));
        allCarriersCache = rows;
        renderCarriers();
        saveCarriersCache(rows, maxStamp(changed, "updated_at", since), maxStamp(del.data || [], "deleted_at", cached.delSince || since), cached.fullAt);
        return true;
    } catch (e) {
        console.warn("FURA: зміни перевізників не довантажились", e);
        return false;
    }
}

async function loadCarriersFull() {
    const CHUNK = 1000;
    const base = () =>
        sbClient
            .from("carriers")
            .select("*")
            .order("created_at", { ascending: false })
            .order("id", { ascending: true });

    const first = await sbClient
        .from("carriers")
        .select("*", { count: "exact" })
        .order("created_at", { ascending: false })
        .order("id", { ascending: true })
        .range(0, CHUNK - 1);

    if (first.error) {
        console.error("Помилка завантаження:", first.error);
        return;
    }

    let data = first.data || [];
    const total = first.count || data.length;
    if (total > CHUNK) {
        const rest = [];
        for (let from = CHUNK; from < total; from += CHUNK) {
            rest.push(base().range(from, from + CHUNK - 1));
        }
        const results = await Promise.all(rest);
        for (const res of results) {
            if (res.error) {
                console.error("Помилка завантаження:", res.error);
                continue;
            }
            data = data.concat(res.data || []);
        }
    }

    data.forEach(prepCarrierSearch);
    allCarriersCache = data;
    renderCarriers();
    const stamp = maxStamp(data, "updated_at");
    saveCarriersCache(data, stamp, stamp, Date.now());
}


/* ---------- Пам'ять фільтрів: повертаєшся на сторінку — фільтри ті самі ---------- */
const VIEW_KEY = "fura_carriers_view";

function saveCarriersView() {
    try {
        localStorage.setItem(VIEW_KEY, JSON.stringify({
            search: searchInput?.value || "",
            trailer: filterTrailer?.value || "",
            region: filterRegion?.value || "",
            filters: activeFiltersState,
            sortCol: currentSortColumn,
            sortAsc: currentSortAscending,
            page: currentPage,
        }));
    } catch (e) {}
}

function restoreCarriersView() {
    let v = null;
    try { v = JSON.parse(localStorage.getItem(VIEW_KEY) || "null"); } catch (e) {}
    if (!v) return;
    if (searchInput && v.search) searchInput.value = v.search;
    if (filterTrailer && v.trailer) filterTrailer.value = v.trailer;
    if (filterRegion && v.region) filterRegion.value = v.region;
    if (v.filters && typeof v.filters === "object") activeFiltersState = v.filters;
    if (v.sortCol) { currentSortColumn = v.sortCol; currentSortAscending = v.sortAsc !== false; }
    if (v.page) currentPage = v.page;
}

// Фільтр «Lardi» (перевірено ботом) — випадний список у шапці «Перевізники»
const lardiFilter = () => document.getElementById("lardiChkFilter")?.value || "";
function hasCarriersFilters() {
    return !!(lardiFilter() || searchInput?.value.trim() || filterTrailer?.value || filterRegion?.value || Object.keys(activeFiltersState).length);
}

function resetCarriersFilters() {
    if (searchInput) searchInput.value = "";
    if (filterTrailer) filterTrailer.value = "";
    if (filterRegion) filterRegion.value = "";
    const lf = document.getElementById("lardiChkFilter");
    if (lf) { lf.value = ""; lf.classList.remove("on"); try { sessionStorage.removeItem("fura_lardi_chk"); } catch (e) { /* */ } }
    activeFiltersState = {};
    window.furaGeoReset?.();
    const gs = document.getElementById("gsInput");
    if (gs) gs.value = "";
    currentPage = 1;
    renderCarriers();
}

// Фільтрує, сортує і малює ОДНУ сторінку таблиці з кешу
/* =====================================================================
 * Фільтри колонок: кожне значення клітинки розбивається на «токени»
 * (країна, область, тип причепа…) і порівнюється ТОЧНО, без «входить у текст».
 * Токени рахуються один раз і кешуються — фільтри працюють миттєво.
 * ===================================================================== */
const EMPTY_TOKEN = "(порожньо)";
const COUNTRY_CODES = {
    "УКРАЇНА": "UA", "ПОЛЬША": "PL", "НІМЕЧЧИНА": "DE", "ЛИТВА": "LT", "ЛАТВІЯ": "LV", "ЕСТОНІЯ": "EE",
    "ІСПАНІЯ": "ES", "ІТАЛІЯ": "IT", "РУМУНІЯ": "RO", "ЧЕХІЯ": "CZ", "АВСТРІЯ": "AT", "АЗЕРБАЙДЖАН": "AZ",
    "ВІРМЕНІЯ": "AM", "БЕЛЬГІЯ": "BE", "БОЛГАРІЯ": "BG", "ВЕЛИКОБРИТАНІЯ": "GB", "УГОРЩИНА": "HU",
    "ФРАНЦІЯ": "FR", "ДАНІЯ": "DK", "МОЛДОВА": "MD", "НІДЕРЛАНДИ": "NL", "СЛОВАЧЧИНА": "SK", "СЛОВЕНІЯ": "SI",
    "ТУРЕЧЧИНА": "TR", "ГРУЗІЯ": "GE", "ФІНЛЯНДІЯ": "FI", "КАЗАХСТАН": "KZ", "КИРГИЗСТАН": "KG",
    "УЗБЕКИСТАН": "UZ", "ТАДЖИКИСТАН": "TJ", "ТУРКМЕНИСТАН": "TM", "ГРЕЦІЯ": "GR", "ШВЕЦІЯ": "SE",
    "НОРВЕГІЯ": "NO", "ШВЕЙЦАРІЯ": "CH", "ПОРТУГАЛІЯ": "PT", "СЕРБІЯ": "RS", "ХОРВАТІЯ": "HR",
    "БОСНІЯ": "BA", "БОСНІЯ І ГЕРЦЕГОВИНА": "BA", "ЛЮКСЕМБУРГ": "LU", "ІРЛАНДІЯ": "IE", "БІЛОРУСЬ": "BY", "МОНГОЛІЯ": "MN",
    "КИТАЙ": "CN", "ІРАН": "IR", "ІРАК": "IQ", "ОАЕ": "AE", "АЛБАНІЯ": "AL", "ЧОРНОГОРІЯ": "ME",
    "МАКЕДОНІЯ": "MK", "ПІВНІЧНА МАКЕДОНІЯ": "MK", "КОСОВО": "XK", "СИРІЯ": "SY", "ЙОРДАНІЯ": "JO",
};
const OBLAST_CODES = {
    "ВІННИЦЬКА": "ВІН", "ВОЛИНСЬКА": "ВОЛ", "ДНІПРОПЕТРОВСЬКА": "ДНП", "ДОНЕЦЬКА": "ДОН", "ЖИТОМИРСЬКА": "ЖИТ",
    "ЗАКАРПАТСЬКА": "ЗАК", "ЗАПОРІЗЬКА": "ЗАП", "ІВАНО-ФРАНКІВСЬКА": "ІФР", "КИЇВСЬКА": "КИЇВ", "КІРОВОГРАДСЬКА": "КІР",
    "ЛУГАНСЬКА": "ЛУГ", "ЛЬВІВСЬКА": "ЛЬВ", "МИКОЛАЇВСЬКА": "МИК", "ОДЕСЬКА": "ОДЕ", "ПОЛТАВСЬКА": "ПОЛ",
    "РІВНЕНСЬКА": "РІВ", "СУМСЬКА": "СУМ", "ТЕРНОПІЛЬСЬКА": "ТЕР", "ХАРКІВСЬКА": "ХАР", "ХЕРСОНСЬКА": "ХЕР",
    "ХМЕЛЬНИЦЬКА": "ХМЕ", "ЧЕРКАСЬКА": "ЧКС", "ЧЕРНІВЕЦЬКА": "ЧРВ", "ЧЕРНІГІВСЬКА": "ЧРГ", "КРИМ": "КРМ",
};
function normCountryName(v) {
    const c = String(v || "").trim().toUpperCase().replace(/\s+/g, " ");
    return { "ПОЛЬЩА": "ПОЛЬША", "ВЕЛИКА БРИТАНІЯ": "ВЕЛИКОБРИТАНІЯ", "БОСНІЯ І ГЕРЦЕГОВИНА": "БОСНІЯ", "ПІВНІЧНА МАКЕДОНІЯ": "МАКЕДОНІЯ" }[c] || c;
}
function normOblast(v) {
    let o = String(v || "").trim().toUpperCase().replace(/\s+/g, " ").replace(/^\uFFFD/, "Х");
    if (/^(М\.?\s*)?КИЇВ$/.test(o)) return "М. КИЇВ";
    o = o.replace(/\s*(ОБЛАСТЬ|ОБЛ\.?)$/, "");
    return o ? o + " ОБЛ." : "";
}
function oblastCode(o) {
    const n = normOblast(o);
    if (n === "М. КИЇВ") return "м.Київ";
    const base = n.replace(/ ОБЛ\.$/, "");
    return OBLAST_CODES[base] || base.slice(0, 3);
}
const countryCode = (c) => COUNTRY_CODES[normCountryName(c)] || normCountryName(c).slice(0, 3);
const splitList = (v) => String(v || "").split(";").map((x) => x.trim()).filter(Boolean);

// Токени (видимі назви) значення колонки для перевізника
function columnTokens(item, col) {
    let out;
    switch (col) {
        case "destinations":
            out = splitList(item.destinations).map((p) => normCountryName(p.split(/\s+-\s+|-(?=\s)/)[0]));
            break;
        case "ukraine_directions":
            out = splitList(item.ukraine_directions).map(normOblast);
            break;
        case "region_ukr":
            out = [normOblast(item.region_ukr)];
            break;
        case "trailer_type":
            out = String(item.trailer_type || "").split(/[;,]/).map((x) => x.trim().toUpperCase());
            break;
        case "city":
            out = [String(item.city || "").trim()];
            break;
        case "carrier_col":
            out = [String(item.name || item.company || "").trim()];
            break;
        case "contacts_col":
            out = [item.contact_person_1, item.contact_person_2].map((x) => String(x || "").replace(/:\s*$/, "").trim());
            break;
        case "rating":
            out = [item.rating ? `${item.rating} ★` : "Без оцінки"];
            break;
        default:
            out = splitList(item[col] ?? (col === "company" ? item.name : ""));
    }
    out = out.filter(Boolean);
    return out.length ? [...new Set(out)] : [EMPTY_TOKEN];
}
const tokKey = (t) => String(t).toLowerCase();
// Кеш: item → { col: {src, keys:Set} }
const tokenCache = new WeakMap();
function columnKeys(item, col) {
    let byCol = tokenCache.get(item);
    if (!byCol) tokenCache.set(item, (byCol = {}));
    const src = col === "carrier_col" ? `${item.name}|${item.company}` : col === "contacts_col" ? `${item.contact_person_1}|${item.contact_person_2}` : String(item[col] ?? "");
    const hit = byCol[col];
    if (hit && hit.src === src) return hit.keys;
    const keys = new Set(columnTokens(item, col).map(tokKey));
    byCol[col] = { src, keys };
    return keys;
}
// Збережений фільтр → ключі (старі збереження «ПОЛЬЩА - Wojnicz» теж розуміємо)
function selectedKeys(col, vals) {
    return new Set(
        (vals || []).map((v) => {
            if (v === EMPTY_TOKEN) return tokKey(v);
            if (col === "destinations") return tokKey(normCountryName(String(v).split(/\s+-\s+/)[0]));
            if (col === "ukraine_directions" || col === "region_ukr") return tokKey(normOblast(v));
            if (col === "trailer_type") return tokKey(String(v).trim().toUpperCase());
            return tokKey(String(v).trim());
        }),
    );
}
function itemPassesColumn(item, col, keys) {
    for (const k of columnKeys(item, col)) if (keys.has(k)) return true;
    return false;
}

function renderCarriers() {
    saveCarriersView();
    markFilteredHeaders();
    const searchQuery = searchInput?.value.trim() || "";
    const trailerFilterVal = filterTrailer?.value || "";
    const regionFilterVal = filterRegion?.value || "";
    const lardiFilterVal = lardiFilter();
    const data = allCarriersCache;

    if (!carriersTableBody) return;
    carriersTableBody.innerHTML = "";

    if (!data || data.length === 0) {
        carriersTableBody.innerHTML = `<tr><td colspan="13" style="text-align: center; color: #94a3b8; padding: 20px;">Записи не знайдені</td></tr>`;
        updateCarriersCountBar(0, 0);
        return;
    }

    // JS-фільтрація
    const colFilterKeys = Object.entries(activeFiltersState).map(([c, v]) => [c, selectedKeys(c, v)]);
    const preGeo = []; // пройшли всі інші фільтри — для лічильників у «📍 Регіон / квадрат»
    let filteredData = data.filter((item) => {
        const name = (item.name || item.company || "").toLowerCase();
        const edrpou = (item.edrpou || "").toLowerCase();
        const destinations = (item.destinations || "").toLowerCase();
        const city = (item.city || "").toLowerCase();
        const fleet = (item.fleet_params || "").toLowerCase();
        const trailerType = (item.trailer_type || "").toLowerCase();
        const regionUkr = (item.region_ukr || "").toLowerCase();
        const quadrant = (item.quadrant || "").toLowerCase();
        const notes = (item.notes || "").toLowerCase();
        const ukraineDirections = (item.ukraine_directions || "").toLowerCase();

        // Фільтр «Lardi»: знайдено / не знайдено / ще не перевірено
        if (lardiFilterVal) {
            const st = !item.lardi_checked_at ? "none" : item.lardi_found ? "found" : "notfound";
            if (lardiFilterVal === "checked" ? st === "none" : st !== lardiFilterVal) return false;
        }

        // Пошук за загальним рядком
        if (searchQuery) {
            if (!(item._search || "").includes(searchQuery.toLowerCase()) && !plateMatch(item, searchQuery) && !phoneMatch(item, searchQuery))
                return false;
        }

        // Фільтр за типом причепа з загального селекта
        if (trailerFilterVal) {
            if (!trailerType.includes(trailerFilterVal.toLowerCase())) {
                return false;
            }
        }

        // Фільтр за областю з загального селекта
        if (regionFilterVal) {
            if (!regionUkr.includes(regionFilterVal.toLowerCase())) {
                return false;
            }
        }

        // Фільтри колонок (іконка у заголовку) — точне порівняння токенів
        for (const [colKey, keys] of colFilterKeys) {
            if (!itemPassesColumn(item, colKey, keys)) return false;
        }

        // Фільтр «📍 Регіон / квадрат» (geo-places.js) — останнім
        preGeo.push(item);
        if (window.furaGeoPass && !window.furaGeoPass(item)) return false;
        return true;
    });
    window.furaCarriersPreGeo = preGeo;

    // Локальне сортування
    if (currentSortColumn) {
        filteredData.sort((a, b) => {
            let valA = "";
            let valB = "";

            // Визначаємо, як формувати текст для сортування залежно від колонки
            if (currentSortColumn === "carrier_col") {
                valA = (a.edrpou ? a.edrpou : a.name || a.company || "")
                    .toString()
                    .trim()
                    .toLowerCase();
                valB = (b.edrpou ? b.edrpou : b.name || b.company || "")
                    .toString()
                    .trim()
                    .toLowerCase();
            } else if (currentSortColumn === "location_col") {
                valA = `${a.city || ""} ${a.region_ukr || ""}`
                    .trim()
                    .toLowerCase();
                valB = `${b.city || ""} ${b.region_ukr || ""}`
                    .trim()
                    .toLowerCase();
            } else if (currentSortColumn === "contacts_col") {
                valA = `${a.contact_person_1 || ""} ${a.phone_1 || ""}`
                    .trim()
                    .toLowerCase();
                valB = `${b.contact_person_1 || ""} ${b.phone_1 || ""}`
                    .trim()
                    .toLowerCase();
            } else if (currentSortColumn === "rating") {
                // Рейтинг сортуємо як число, а не як текст
                return currentSortAscending
                    ? (a.rating || 0) - (b.rating || 0)
                    : (b.rating || 0) - (a.rating || 0);
            } else {
                valA = (a[currentSortColumn] || "").toString().toLowerCase();
                valB = (b[currentSortColumn] || "").toString().toLowerCase();
            }

            return currentSortAscending
                ? valA.localeCompare(valB, "uk", { numeric: true })
                : valB.localeCompare(valA, "uk", { numeric: true });
        });
    }

    // Сторінка, яку показуємо
    const pageCount = Math.max(1, Math.ceil(filteredData.length / PAGE_SIZE));
    if (currentPage > pageCount) currentPage = pageCount;
    if (currentPage < 1) currentPage = 1;
    const pageStart = (currentPage - 1) * PAGE_SIZE;
    const pageData = filteredData.slice(pageStart, pageStart + PAGE_SIZE);
    lastFilteredIds = filteredData.map((c) => String(c.id));

    updateCarriersCountBar(
        filteredData.length,
        allCarriersCache.length,
        pageStart,
        pageData.length,
        pageCount,
    );

    if (filteredData.length === 0) {
        carriersTableBody.innerHTML = `<tr><td colspan="13" style="text-align: center; color: #94a3b8; padding: 20px;">Записи не знайдені за заданими критеріями</td></tr>`;
        return;
    }

    const fragment = document.createDocumentFragment();
    pageData.forEach((item, index) => {
        const row = document.createElement("tr");
        row.classList.add("clickable-row");
        row.dataset.carrierId = item.id;
        if (String(item.id) === lastCarrierId()) row.classList.add("carrier-last");
        if (String(item.id) === editedCarrierId()) row.classList.add("carrier-edited");
        row.title = "Натисніть, щоб відкрити картку перевізника";
        const rowNumber = pageStart + index + 1; // наскрізний номер з урахуванням сторінки

        // Клік по рядку відкриває картку (крім кліків по кнопках, посиланнях, зірочках)
        row.addEventListener("click", (e) => {
            if (
                e.target.closest(
                    "a, button, .star-rating, input, select, textarea",
                )
            )
                return;
            openCarrierCard(item.id);
        });

        // 1. Напрямки (закордон) і 1.1 по Україні — короткі коди (TR, GE… / ЛЬВ, ОДЕ…), повна назва — при наведенні
        const codeChips = (list, code, full, cls) => {
            if (!list.length) return "—";
            const MAX = 8;
            const chips = list.slice(0, MAX).map((x) => `<span class="cc-chip ${cls}" title="${escapeHtml(full(x))}">${escapeHtml(code(x))}</span>`);
            if (list.length > MAX) chips.push(`<span class="cc-chip cc-more" title="${escapeHtml(list.slice(MAX).map(full).join(", "))}">+${list.length - MAX}</span>`);
            return `<div class="cc-chips">${chips.join("")}</div>`;
        };
        const destMap = new Map(); // одна країна — один код, регіони разом у підказці
        splitList(item.destinations).forEach((p) => {
            const i = p.indexOf("-");
            const c = normCountryName(i >= 0 ? p.slice(0, i) : p), r = i >= 0 ? p.slice(i + 1).trim() : "";
            const d = destMap.get(c) || { c, r: "" };
            if (r) d.r = d.r ? d.r + ", " + r : r;
            destMap.set(c, d);
        });
        const destList = [...destMap.values()];
        const destBadges = codeChips(destList, (d) => countryCode(d.c), (d) => d.c + (d.r ? " — " + d.r : ""), "cc-country");
        const ukrList = [...new Set(splitList(item.ukraine_directions).map(normOblast))];
        const ukraineBadges = codeChips(ukrList, oblastCode, (o) => o, "cc-oblast");

        // 2. Оцінка (зірочки)
        let starsHtml = `<div class="star-rating">`;
        const currentRating = item.rating || 0;
        for (let i = 1; i <= 5; i++) {
            const activeClass = i <= currentRating ? "active" : "";
            starsHtml += `<i class='bx bxs-star ${activeClass}' onclick="updateCarrierRating('${item.id}', ${i})" title="Оцінка ${i} — двічі натисніть"></i>`;
        }
        starsHtml += `</div>`;

        // 3. Заметки — показуємо повний текст одразу, з переносом рядків у межах стовпця,
        // а під ним, якщо є, — дату/час останньої зміни цієї заміти.
        const notesFull = item.notes || "";
        const notesTimestampHtml =
            notesFull && item.notes_updated_at
                ? `<br><small style="color:#94a3b8; font-size:11px;">${formatDateTime(item.notes_updated_at)}</small>`
                : "";

        // 4. Аватар та посилання на профіль
        const avatarHtml = renderAvatar(item.logo_url);
        const profileLinkHtml = renderProfileLink(item.profile_url);

        row.innerHTML = `
        <td style="text-align: center; color: #94a3b8; font-size: 13px; white-space: nowrap;">${rowNumber}</td>
        <td>${avatarHtml}</td>
        <td>${destBadges}</td>
        <td>
          <div class="carrier-name-line"><strong>${escapeHtml(item.name || item.company || "—")}</strong>${profileLinkHtml}</div>
          <div class="carrier-edrpou-line"><code>${escapeHtml(item.edrpou || "—")}</code>${lardiCheckBadge(item)}</div>
        </td>
        <td>${item.region_ukr || "—"}</td>
        <td>${item.city || "—"}</td>
        <td>
          ${renderContactLine(item.contact_person_1, item.phone_1)}
          ${(item.contact_person_1 || item.phone_1) && (item.contact_person_2 || item.phone_2) ? "<br>" : ""}
          ${renderContactLine(item.contact_person_2, item.phone_2)}
          ${!item.contact_person_1 && !item.phone_1 && !item.contact_person_2 && !item.phone_2 ? "—" : ""}
        </td>
        <td class="cc-trailers">
          ${
              item.trailer_type
                  ? item.trailer_type
                        .split(";")
                        .map((itemStr) => {
                            const trimmed = itemStr.trim();
                            return trimmed ? `<span class="badge badge-warning">${escapeHtml(trimmed)}</span>` : "";
                        })
                        .join("")
                  : "—"
          }
        </td>
        <td>
          <small><strong>Об'єм:</strong> ${capCell(item, "volume", "м³")}</small><br>
          <small><strong>Тоннаж:</strong> ${capCell(item, "tonnage", "т")}</small><br>
          <span style="color: #0284c7;">${item.additional || ""}</span>
        </td>
        <td>${ukraineBadges}</td>
        <td>${starsHtml}</td>
        <td class="notes-cell" title="${escapeHtml(notesFull)}">${notesShortHtml(notesFull)}</td>
        <td>
          <button class="btn-icon" onclick="editCarrier('${item.id}')" title="Редактировать"><i class='bx bx-edit'></i></button>
          <button class="btn-icon text-danger" onclick="deleteCarrier('${item.id}')" title="Удалить"><i class='bx bx-trash'></i></button>
        </td>
    `;

        fragment.appendChild(row);
    });
    carriersTableBody.appendChild(fragment);
}

// Оновлює текст лічильника внизу зліва під таблицею. Якщо застосовані
// фільтри/пошук і показано менше записів, ніж всього в базі — показуємо
// обидва числа ("Показано: X з Y"), інакше просто загальну кількість.
function updateCarriersCountBar(
    shownCount,
    totalCount,
    pageStart = 0,
    pageLen = 0,
    pageCount = 1,
) {
    const bar = document.getElementById("carriersCountBar");
    if (!bar) return;

    let text;
    if (totalCount === 0) {
        text = "Перевізників немає";
    } else if (shownCount === totalCount) {
        text = `Перевізників: ${totalCount.toLocaleString("uk-UA")}`;
    } else {
        text = `Знайдено: ${shownCount.toLocaleString("uk-UA")} з ${totalCount.toLocaleString("uk-UA")}`;
    }

    if (hasCarriersFilters()) {
        text = `${text} <button type="button" class="filters-reset" onclick="resetCarriersFilters()">✕ Скинути фільтри</button>`;
    }

    if (pageCount <= 1) {
        bar.innerHTML = text;
        return;
    }

    bar.innerHTML = `
        <span>${text}</span>
        <span class="pager">
            <button type="button" class="pager-btn" onclick="goToPage(1)" ${currentPage === 1 ? "disabled" : ""} title="Перша сторінка"><i class='bx bx-chevrons-left'></i></button>
            <button type="button" class="pager-btn" onclick="goToPage(currentPage - 1)" ${currentPage === 1 ? "disabled" : ""} title="Назад"><i class='bx bx-chevron-left'></i></button>
            <span class="pager-info">${pageStart + 1}–${pageStart + pageLen} · стор. ${currentPage} з ${pageCount}</span>
            <button type="button" class="pager-btn" onclick="goToPage(currentPage + 1)" ${currentPage === pageCount ? "disabled" : ""} title="Далі"><i class='bx bx-chevron-right'></i></button>
            <button type="button" class="pager-btn" onclick="goToPage(${pageCount})" ${currentPage === pageCount ? "disabled" : ""} title="Остання сторінка"><i class='bx bx-chevrons-right'></i></button>
        </span>`;
}

function goToPage(page) {
    currentPage = page;
    renderCarriers();
    const scrollArea = document.getElementById("tableScrollArea");
    if (scrollArea) scrollArea.scrollTop = 0;
}

/* ================================================================= *
 * 2.1 ЗГОРНУТИЙ/РОЗГОРНУТИЙ ВИГЛЯД КОЛОНКИ "ПЕРЕВІЗНИК / ЕДРПОУ"     *
 * ================================================================= */

function toggleCarrierColumn() {
    const table = document.querySelector("#tableScrollArea table");
    if (!table) return;
    table.classList.toggle("carrier-collapsed");

    const icon = document.getElementById("carrierToggleIcon");
    if (icon) icon.classList.toggle("active");
}

/* ================================================================= *
 * 3. ДИНАМІЧНІ ПРИЧЕПИ                                              *
 * ================================================================= */

function addTrailerRow(type = "") {
    const container = document.getElementById("trailersContainer");
    if (!container) return;

    const rowDiv = document.createElement("div");
    rowDiv.className = "trailer-row";
    rowDiv.style.cssText =
        "display: inline-flex; align-items: center; gap: 4px; background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; padding: 3px 4px 3px 10px;";

    rowDiv.innerHTML = `
    <input type="text" class="input-trailer-type" value="${escapeHtml(type)}" placeholder="Тип причепа" style="width: 100px; border: none; background: transparent; outline: none; font-size: 13px; font-weight: 600; padding: 4px 2px;" />
    <button type="button" class="btn-icon text-danger" onclick="this.parentElement.remove()" style="border: none; background: transparent; cursor: pointer; padding: 4px;">
      <i class='bx bx-trash' style="font-size: 15px;"></i>
    </button>
  `;
    container.appendChild(rowDiv);
}

function serializeTrailers() {
    const container = document.getElementById("trailersContainer");
    if (!container) return "";

    const rows = container.querySelectorAll(".trailer-row");
    const result = [];

    rows.forEach((row) => {
        const type = row.querySelector(".input-trailer-type").value.trim();
        if (type) result.push(type);
    });

    return result.join("; ");
}

function parseAndFillTrailers(trailersStr) {
    const container = document.getElementById("trailersContainer");
    if (!container) return;
    container.innerHTML = "";

    if (!trailersStr) return;

    const items = trailersStr.split(";");
    items.forEach((item) => {
        // Підтримка старих записів виду "ТЕНТ (92 м³ / 22 т)" — беремо тільки тип
        const typeMatch = item.match(/^([^(]+)/);
        const type = typeMatch ? typeMatch[1].trim() : item.trim();
        if (type) addTrailerRow(type);
    });
}

/* ================================================================= *
 * 4. КРАЇНИ ТА НАПРЯМКИ (закордон) — випадаюче меню                  *
 * ================================================================= */

// Наповнює обидва випадаючі меню (країни і області) варіантами
function renderDirectionSelects() {
    const countrySelect = document.getElementById("countrySelect");
    if (countrySelect) {
        const sorted = [...COUNTRIES].sort((a, b) => a.localeCompare(b, "uk"));
        countrySelect.innerHTML =
            `<option value="">Оберіть країну...</option>` +
            sorted
                .map(
                    (c) =>
                        `<option value="${escapeHtml(c)}">${escapeHtml(c)}</option>`,
                )
                .join("");
    }

    const oblastSelect = document.getElementById("ukraineOblastSelect");
    if (oblastSelect) {
        oblastSelect.innerHTML =
            `<option value="">Оберіть область...</option>` +
            UKRAINE_OBLASTS.map(
                (o) =>
                    `<option value="${escapeHtml(o)}">${escapeHtml(o)}</option>`,
            ).join("");
    }
}

// Обробник вибору країни у випадаючому меню
function onCountrySelectChange(selectEl) {
    if (selectEl.value) addCountryRow(selectEl.value);
    selectEl.value = ""; // повертаємо меню в початковий стан
}

// Обробник вибору області у випадаючому меню
function onUkraineOblastSelectChange(selectEl) {
    if (selectEl.value) addUkraineDirectionRow(selectEl.value);
    selectEl.value = "";
}

// Додає плашку країни та поле для Квадрата / Воєводства
function addCountryRow(countryName = "", regionName = "") {
    const container = document.getElementById("destinationsContainer");
    if (!container) return;

    // Не додаємо дублікати країни
    if (countryName) {
        const alreadyAdded = Array.from(
            container.querySelectorAll(".input-country"),
        ).some((input) => input.value.trim() === countryName);
        if (alreadyAdded) return;
    }

    const rowDiv = document.createElement("div");
    rowDiv.className = "country-row";
    rowDiv.style.cssText =
        "display: flex; align-items: center; gap: 8px; background: #f8fafc; border: 1px solid #cbd5e1; border-radius: 8px; padding: 6px 10px; width: 100%; margin-top: 4px;";

    rowDiv.innerHTML = `
        <span class="badge-country" style="margin: 0; font-size: 13px; white-space: nowrap;">${escapeHtml(countryName)}</span>
        <input type="hidden" class="input-country" value="${escapeHtml(countryName)}" />
        <input type="text" class="input-country-region" value="${escapeHtml(regionName)}" placeholder="Почніть вводити місто або воєводство — підкажу регіон" style="flex: 1; border: 1px solid #cbd5e1; border-radius: 6px; padding: 5px 8px; font-size: 13px; background: #ffffff; outline: none;" />
        <button type="button" class="btn-icon text-danger" onclick="this.parentElement.remove()" style="border: none; background: transparent; cursor: pointer; padding: 4px;">
          <i class='bx bx-trash' style="font-size: 18px;"></i>
        </button>
    `;
    container.appendChild(rowDiv);
    // Підказки: вводите місто або регіон — підставляється воєводство / регіон
    if (window.furaRegionSuggest) window.furaRegionSuggest(rowDiv.querySelector(".input-country-region"), countryName);
}

// Серіалізація даних у формат: "ПОЛЬША - Поморське воєв., Мазовецьке воєв.; БЕЛЬГІЯ - Фландрія"
function serializeDestinations() {
    const container = document.getElementById("destinationsContainer");
    if (!container) return "";

    const rows = container.querySelectorAll(".country-row");
    const result = [];

    rows.forEach((row) => {
        const country = row.querySelector(".input-country")?.value.trim();
        const region = (row.querySelector(".input-country-region")?.value || "").replace(/[\s,]+$/, "").trim();
        if (country) {
            result.push(region ? `${country} - ${region}` : country);
        }
    });

    return result.join("; ");
}

// Розпаршує рядок та заповнює форму при редагуванні
function parseAndFillDestinations(destinationsStr) {
    const container = document.getElementById("destinationsContainer");
    if (!container) return;
    container.innerHTML = "";

    if (!destinationsStr) return;

    const items = destinationsStr.split(";");
    items.forEach((item) => {
        const dashIndex = item.indexOf("-");
        const country =
            dashIndex !== -1
                ? item.substring(0, dashIndex).trim()
                : item.trim();
        const region =
            dashIndex !== -1 ? item.substring(dashIndex + 1).trim() : "";
        if (country) addCountryRow(country, region);
    });
}
/* ================================================================= *
 * 4.1 НАПРЯМКИ В УКРАЇНІ (мультивибір областей через випадаюче меню) *
 * ================================================================= */

// Додає область до списку обраних напрямків у формі. Якщо ця область вже
// додана раніше — повторно не додає.
function addUkraineDirectionRow(oblastName = "") {
    const container = document.getElementById("ukraineDirectionsContainer");
    if (!container || !oblastName) return;

    const alreadyAdded = Array.from(
        container.querySelectorAll(".input-ukraine-oblast"),
    ).some((input) => input.value.trim() === oblastName);
    if (alreadyAdded) return;

    const rowDiv = document.createElement("div");
    rowDiv.className = "ukraine-direction-row";
    rowDiv.style.cssText =
        "display: inline-flex; align-items: center; gap: 4px; background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; padding: 3px 4px 3px 10px;";

    rowDiv.innerHTML = `
    <input type="text" class="input-ukraine-oblast" value="${escapeHtml(oblastName)}" readonly style="width: 150px; border: none; background: transparent; outline: none; font-size: 13px; font-weight: 600; padding: 4px 2px; cursor: default;" />
    <button type="button" class="btn-icon text-danger" onclick="this.parentElement.remove()" style="border: none; background: transparent; cursor: pointer; padding: 4px;">
      <i class='bx bx-trash' style="font-size: 15px;"></i>
    </button>
  `;
    container.appendChild(rowDiv);
}

function serializeUkraineDirections() {
    const container = document.getElementById("ukraineDirectionsContainer");
    if (!container) return "";

    const inputs = container.querySelectorAll(".input-ukraine-oblast");
    const result = [];
    inputs.forEach((input) => {
        const val = input.value.trim();
        if (val) result.push(val);
    });

    return result.join("; ");
}

function parseAndFillUkraineDirections(str) {
    const container = document.getElementById("ukraineDirectionsContainer");
    if (!container) return;
    container.innerHTML = "";

    if (!str) return;

    str.split(";").forEach((oblast) => {
        const trimmed = oblast.trim();
        if (trimmed) addUkraineDirectionRow(trimmed);
    });
}

/* ================================================================= *
 * 5. CRUD ОПЕРАЦІЇ                                                  *
 * ================================================================= */

// Шукає в уже завантажених перевізниках (allCarriersCache) запис, який
// співпадає з поточною формою за ЄДРПОУ або за назвою компанії.
// excludeId — id перевізника, якого редагують зараз (щоб не порівнювати сам із собою).
function findDuplicateCarrier(payload, excludeId) {
    const normalizedName = (payload.name || "").trim().toLowerCase();
    const normalizedEdrpou = (payload.edrpou || "").trim().toLowerCase();

    return allCarriersCache.find((item) => {
        if (excludeId && String(item.id) === String(excludeId)) return false;

        const itemName = (item.name || item.company || "").trim().toLowerCase();
        const itemEdrpou = (item.edrpou || "").trim().toLowerCase();

        // Співпадіння по ЄДРПОУ — найнадійніша ознака дубля, якщо код вказаний в обох записах
        if (normalizedEdrpou && itemEdrpou && normalizedEdrpou === itemEdrpou) {
            return true;
        }

        // Або співпадіння по назві компанії (якщо ЄДРПОУ не вказаний)
        if (normalizedName && itemName && normalizedName === itemName) {
            return true;
        }

        return false;
    });
}

if (addCarrierForm) {
    addCarrierForm.addEventListener("submit", async (e) => {
        e.preventDefault();

        const destInput = document.getElementById("destinations");
        if (destInput) destInput.value = serializeDestinations();

        const trailerInput = document.getElementById("trailer_type");
        if (trailerInput) trailerInput.value = serializeTrailers();

        const ukraineDirInput = document.getElementById("ukraine_directions");
        if (ukraineDirInput)
            ukraineDirInput.value = serializeUkraineDirections();

        // Безопасное получение значения без ошибок для отсутствующих элементов
        const getValue = (id) => {
            const el = document.getElementById(id);
            return el && el.value && el.value.trim() !== ""
                ? el.value.trim()
                : null;
        };

        const payload = {
            name: getValue("company_name") || getValue("name"),
            ...(allCarriersCache.some((c) => "director" in c) ? { director: getValue("director") } : {}),
            edrpou: getValue("edrpou"),
            region_ukr: getValue("region_ukr"),
            destinations: mergeDestinations(getValue("destinations")),
            ukraine_directions: getValue("ukraine_directions"),
            quadrant: getValue("quadrant"), // Вернет null, если поля нет на странице
            city: getValue("city"),
            contact_person_1: getValue("contact_person_1"),
            phone_1: getValue("phone_1"),
            contact_person_2: getValue("contact_person_2"),
            phone_2: getValue("phone_2"),
            trailer_type: getValue("trailer_type"),
            volume: getValue("volume"),
            tonnage: getValue("tonnage"),
            additional: getValue("additional"),
            notes: getValue("notes"),
            logo_url: getValue("logo_url"),
            profile_url: getValue("profile_url"),
            rating: parseInt(
                document.getElementById("carrierRating")?.value || "0",
            ),
        };

        const carrierId = document.getElementById("carrierId")?.value;

        // Дата/время заметки обновляется ТОЛЬКО если текст заметки действительно изменился
        const existingCarrier = carrierId
            ? allCarriersCache.find((c) => String(c.id) === String(carrierId))
            : null;
        const previousNotes = existingCarrier
            ? existingCarrier.notes || null
            : null;
        if (payload.notes !== previousNotes) {
            payload.notes_updated_at = new Date().toISOString();
        }

        // Проверка на дубликат
        const duplicate = findDuplicateCarrier(payload, carrierId);
        if (duplicate) {
            const proceed = confirm(
                `Перевізник "${duplicate.name || duplicate.company}" (ЄДРПОУ: ${duplicate.edrpou || "—"}) вже є в базі.\n\nВсе одно зберегти цей запис?`,
            );
            if (!proceed) return;
        }

        let error;
        if (carrierId) {
            const res = await sbClient
                .from("carriers")
                .update(payload)
                .eq("id", carrierId)
                .select("*");
            error = res.error;
            window.__lastCarrierSave = res.data;
            if (!res.error) window.furaMarkEdited(carrierId);
            // База може «мовчки» не зберегти (немає прав) — тоді рядків 0
            if (!error && Array.isArray(res.data) && res.data.length === 0) {
                error = { message: "зміни не збереглися — у вас немає прав змінювати цього перевізника або його вже видалили. Оновіть сторінку (Cmd+Shift+R) і спробуйте ще раз." };
            }
        } else {
            const res = await sbClient.from("carriers").insert([payload]);
            error = res.error;
        }

        if (error) {
            alert("Помилка Supabase: " + error.message);
            console.error(error);
        } else if (carrierId) {
            // Редагування: оновлюємо цей рядок на місці — та сама сторінка, те саме місце в списку
            const saved = (window.__lastCarrierSave || [])[0] || { ...existingCarrier, ...payload };
            const idx = allCarriersCache.findIndex((c) => String(c.id) === String(carrierId));
            if (idx >= 0) {
                const merged = { ...allCarriersCache[idx], ...saved };
                merged._search = [merged.name, merged.company, merged.edrpou, merged.destinations, merged.city,
                    merged.fleet_params, merged.trailer_type, merged.quadrant, merged.notes, merged.ukraine_directions,
                    merged.region_ukr, merged.phone_1, merged.phone_2, merged.contact_person_1, merged.contact_person_2]
                    .filter(Boolean).join(" ").toLowerCase();
                allCarriersCache[idx] = merged;
            }
            // пов'язані компанії отримали ту саму інформацію (тригер у базі) — оновлюємо їх у списку
            if (saved.group_id) {
                sbClient.from("carriers").select("*").eq("group_id", saved.group_id).neq("id", saved.id).then(({ data }) => {
                    (data || []).forEach((d) => {
                        const i = allCarriersCache.findIndex((c) => String(c.id) === String(d.id));
                        if (i >= 0) { allCarriersCache[i] = { ...allCarriersCache[i], ...d }; if (typeof prepCarrierSearch === "function") prepCarrierSearch(allCarriersCache[i]); }
                    });
                }).catch(() => {});
            }
            const box = document.querySelector(".table-card");
            const keepTop = box ? box.scrollTop : 0;
            const keepWin = window.scrollY;
            const inlineId = exitInlineEdit();
            resetForm();
            closeModal();
            if (!CARRIER_POPUP) renderCarriers();
            if (inlineId) {
                openCarrierCard(inlineId); // одразу показуємо збережене (фото, контакти…)
                document.querySelector("#carrierCardOverlay .carrier-card-modal")?.scrollTo({ top: 0, behavior: "smooth" });
            }
            if (box) box.scrollTop = keepTop;
            window.scrollTo(0, keepWin);
        } else {
            resetForm();
            closeModal();
            loadCarriers();
        }
    });
}

function resetForm() {
    if (addCarrierForm) addCarrierForm.reset();
    const carrierIdEl = document.getElementById("carrierId");
    if (carrierIdEl) carrierIdEl.value = "";
    const modalTitle = document.getElementById("modalTitle");
    if (modalTitle) modalTitle.textContent = "Додати перевізника";

    const trailersContainer = document.getElementById("trailersContainer");
    if (trailersContainer) trailersContainer.innerHTML = "";

    const destinationsContainer = document.getElementById(
        "destinationsContainer",
    );
    if (destinationsContainer) destinationsContainer.innerHTML = "";

    const ukraineDirContainer = document.getElementById(
        "ukraineDirectionsContainer",
    );
    if (ukraineDirContainer) ukraineDirContainer.innerHTML = "";

    const ratingEl = document.getElementById("carrierRating");
    if (ratingEl) ratingEl.value = "0";

    const notesUpdatedEl = document.getElementById("notesUpdatedAtDisplay");
    if (notesUpdatedEl) notesUpdatedEl.textContent = "";
}

async function editCarrier(id, inline = false) {
    setCarrierUrlParam("last", id);
    const { data, error } = await sbClient
        .from("carriers")
        .select("*")
        .eq("id", id)
        .single();

    if (error) {
        console.error("Помилка завантаження для редагування:", error);
        return;
    }
    if (!data) return;

    // Основные обязательные поля
    const setVal = (id, val) => {
        const el = document.getElementById(id);
        if (el) el.value = val || "";
    };

    setVal("carrierId", data.id);
    setVal("company_name", data.name || data.company || "");
    setVal("edrpou", data.edrpou || "");
    setVal("director", data.director || "");
    setVal("region_ukr", data.region_ukr || "");

    // Безопасная установка значения для quadrant (не вызывает ошибку, если инпута нет в HTML)
    setVal("quadrant", data.quadrant || "");

    setVal("city", data.city || "");
    setVal("contact_person_1", data.contact_person_1 || "");
    setVal("phone_1", data.phone_1 || "");
    setVal("contact_person_2", data.contact_person_2 || "");
    setVal("phone_2", data.phone_2 || "");
    setVal("volume", data.volume || "");
    setVal("tonnage", data.tonnage || "");
    setVal("additional", data.additional || "");
    setVal("logo_url", data.logo_url || "");
    setVal("profile_url", data.profile_url || "");
    setVal("notes", data.notes || "");

    // Отображение даты редактирования заметок
    const notesUpdatedEl = document.getElementById("notesUpdatedAtDisplay");
    if (notesUpdatedEl) {
        notesUpdatedEl.textContent = data.notes_updated_at
            ? `Востаннє змінено: ${formatDateTime(data.notes_updated_at)}`
            : "";
    }

    // Рейтинг
    const ratingEl = document.getElementById("carrierRating");
    if (ratingEl) ratingEl.value = String(data.rating || 0);

    // Заполнение динамических блоков (прицепы, страны с воеводствами, направления по Украине)
    parseAndFillTrailers(data.trailer_type);
    parseAndFillDestinations(mergeDestinations(data.destinations));
    parseAndFillUkraineDirections(data.ukraine_directions);

    // Изменение заголовка и открытие модального окна
    const modalTitle = document.getElementById("modalTitle");
    if (modalTitle) modalTitle.textContent = "Редагувати перевізника";

    if (modalOverlay && !inline) modalOverlay.classList.add("active");
}

async function deleteCarrier(id) {
    if (!confirm("Ви впевнені, що хочете видалити цього перевізника?")) return;

    const { error } = await sbClient.from("carriers").delete().eq("id", id);
    if (error) {
        alert("Помилка при видаленні: " + error.message);
    } else {
        loadCarriers();
    }
}

function sortTable(column, ascending = true) {
    currentSortColumn = column;
    currentSortAscending = ascending;
    currentPage = 1;
    renderCarriers();
    closeColumnFilter();
}

// Клік по назві стовпця в шапці таблиці: перший клік — сортування за
// зростанням, повторний клік по тій самій колонці — перемикає напрямок.
function toggleSort(column) {
    if (currentSortColumn === column) {
        currentSortAscending = !currentSortAscending;
    } else {
        currentSortColumn = column;
        currentSortAscending = true;
    }
    currentPage = 1;
    renderCarriers();
}

/* ================================================================= *
 * 6. ФІЛЬТРИ СТОВПЦІВ (ДЛЯ ВСІХ ПОЛІВ)                              *
 * ================================================================= */

function escapeHtml(str) {
    if (!str) return "";
    return String(str)
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#039;");
}

function renderTableWithColumnFilters() {
    currentPage = 1;
    renderCarriers();
}

function openColumnFilter(event, columnKey) {
    event.stopPropagation();
    activeFilterColumn = columnKey;

    const dropdown = document.getElementById("columnFilterDropdown");
    const optionsContainer = document.getElementById("columnFilterOptions");
    const searchInputEl = document.getElementById("columnFilterSearch");

    if (!dropdown || !optionsContainer) return;

    if (searchInputEl) searchInputEl.value = "";
    optionsContainer.innerHTML = "";

    // Варіанти: кожна країна / область / тип окремо, з кількістю перевізників
    const counts = new Map(); // key → {label, n}
    allCarriersCache.forEach((item) => {
        for (const t of columnTokens(item, columnKey)) {
            const k = tokKey(t);
            const c = counts.get(k);
            if (c) c.n++;
            else counts.set(k, { label: t, n: 1 });
        }
    });
    const currentSelected = activeFiltersState[columnKey];
    const curKeys = currentSelected ? selectedKeys(columnKey, currentSelected) : null;
    const sortedValues = [...counts.values()].sort((a, b) =>
        a.label === EMPTY_TOKEN ? 1 : b.label === EMPTY_TOKEN ? -1 : columnKey === "rating" ? b.label.localeCompare(a.label) : a.label.localeCompare(b.label, "uk"),
    );

    const selectAllLink = document.getElementById("selectAllLink");
    if (selectAllLink) {
        selectAllLink.textContent = `Вибрати всі (${sortedValues.length})`;
    }

    const short = (lbl) =>
        columnKey === "destinations" && lbl !== EMPTY_TOKEN ? `<b class="cf-code">${escapeHtml(countryCode(lbl))}</b> ` :
        (columnKey === "ukraine_directions" || columnKey === "region_ukr") && lbl !== EMPTY_TOKEN ? `<b class="cf-code">${escapeHtml(oblastCode(lbl))}</b> ` : "";
    optionsContainer.innerHTML = sortedValues
        .map(({ label, n }) => {
            const checked = !curKeys || curKeys.has(tokKey(label)) ? "checked" : "";
            return `<label class="filter-option-item"><input type="checkbox" value="${escapeHtml(label)}" ${checked} onchange="updateFilterCountText()"><span>${short(label)}${escapeHtml(label)}</span><small class="cf-n">${n}</small></label>`;
        })
        .join("");

    dropdown.style.display = "block";

    // Позиціонуємо ПІСЛЯ display:block, щоб коректно порахувати розміри вікна
    const rect = event.currentTarget.getBoundingClientRect();
    const dropdownWidth = 280;
    let left = window.scrollX + rect.left - 120;
    // Не даємо вікну вилізти за правий край екрана
    if (left + dropdownWidth > window.scrollX + window.innerWidth) {
        left = window.scrollX + window.innerWidth - dropdownWidth - 16;
    }
    if (left < window.scrollX + 8) left = window.scrollX + 8;

    dropdown.style.top = `${window.scrollY + rect.bottom + 6}px`;
    dropdown.style.left = `${left}px`;

    updateFilterCountText();
}

function selectAllFilterOptions(select) {
    const checkboxes = document.querySelectorAll(
        "#columnFilterOptions input[type='checkbox']",
    );
    checkboxes.forEach((cb) => {
        if (cb.closest("label").style.display !== "none") {
            cb.checked = select;
        }
    });
    updateFilterCountText();
}

function updateFilterCountText() {
    const checkboxes = document.querySelectorAll(
        "#columnFilterOptions input[type='checkbox']",
    );
    let tempSelected = [];
    checkboxes.forEach((cb) => {
        if (cb.checked) tempSelected.push(cb.value);
    });

    const keys = selectedKeys(activeFilterColumn, tempSelected);
    const col = activeFilterColumn;
    const count = allCarriersCache.reduce((n, item) => n + (itemPassesColumn(item, col, keys) ? 1 : 0), 0);

    const filterShownCount = document.getElementById("filterShownCount");
    if (filterShownCount) {
        filterShownCount.textContent = `Показується рядків: ${count}`;
    }
}

function filterDropdownList() {
    const searchEl = document.getElementById("columnFilterSearch");
    if (!searchEl) return;

    const query = searchEl.value.toLowerCase();
    const labels = document.querySelectorAll(
        "#columnFilterOptions .filter-option-item",
    );
    labels.forEach((label) => {
        const text = label.textContent.toLowerCase();
        label.style.display = text.includes(query) ? "flex" : "none";
    });
}

function closeColumnFilter() {
    const dropdown = document.getElementById("columnFilterDropdown");
    if (dropdown) dropdown.style.display = "none";
    activeFilterColumn = null;
}

function applyColumnFilter() {
    if (!activeFilterColumn) return;

    const checkboxes = document.querySelectorAll(
        "#columnFilterOptions input[type='checkbox']",
    );
    const selected = [];
    const allCheckboxesCount = checkboxes.length;

    checkboxes.forEach((cb) => {
        if (cb.checked) {
            selected.push(cb.value);
        }
    });

    // Якщо вибрані АБСОЛЮТНО ВСІ варіанти — це рівнозначно "без фільтра".
    if (selected.length === allCheckboxesCount) {
        delete activeFiltersState[activeFilterColumn];
    } else {
        activeFiltersState[activeFilterColumn] = selected;
    }

    closeColumnFilter();
    renderTableWithColumnFilters();
}

async function updateCarrierRating(id, newRating) {
    const { error } = await sbClient
        .from("carriers")
        .update({ rating: newRating })
        .eq("id", id);

    if (error) {
        alert("Помилка оновлення рейтингу: " + error.message);
    } else {
        const carrier = allCarriersCache.find(
            (c) => String(c.id) === String(id),
        );
        if (carrier) carrier.rating = newRating;
        renderCarriers(); // залишаємось на тій самій сторінці
    }
}

// Підсвічуємо іконку фільтра в шапці колонки, де фільтр увімкнений
function markFilteredHeaders() {
    document.querySelectorAll("th [onclick*='openColumnFilter']").forEach((el) => {
        const m = (el.getAttribute("onclick") || "").match(/openColumnFilter\(\s*event,\s*'([^']+)'/);
        el.classList.toggle("filter-on", !!(m && activeFiltersState[m[1]]));
    });
}

// У таблиці з замітки показуємо тільки «Що возять: …» (повний текст — у картці і при наведенні)
function notesShortHtml(notes) {
    const text = String(notes || "").trim();
    if (!text) return "—";
    const m = text.match(/Що\s+возять\s*:\s*([\s\S]*?)(?=\s*(?:Напрям(?:ок|ки)\s*:|Перевезен\S*|$))/i);
    if (m) {
        const what = m[1].replace(/\s+/g, " ").trim();
        return `<span class="notes-label">Що возять:</span> ${escapeHtml(what || "—")}`;
    }
    const short = text.replace(/\s+/g, " ");
    return escapeHtml(short.length > 80 ? short.slice(0, 80) + "…" : short);
}


/* ================================================================= *
 * Картка у вікні поверх іншої сторінки (carrier-popup.js)            *
 * Коли не лишилось жодного відкритого вікна (картку закрили, форму    *
 * зберегли чи скасували) — просимо сторінку-батька закрити вікно.     *
 * ================================================================= */
function carrierPopupReady(id) {
    const post = (type) => window.parent.postMessage({ type, id }, location.origin);
    if (!allCarriersCache.some((c) => String(c.id) === String(id))) return post("fura-cpop-missing");
    post("fura-cpop-ready");
    let t = null;
    const check = () => {
        clearTimeout(t);
        t = setTimeout(() => {
            if (!document.querySelector(".modal-overlay.active")) post("fura-cpop-close");
        }, 250);
    };
    new MutationObserver(check).observe(document.body, { subtree: true, attributes: true, attributeFilter: ["class"] });
}

// ── Форма перевізника: блоки, які можна згортати/розгортати ──
(function setupCarrierFormSections() {
    const form = document.getElementById("addCarrierForm");
    if (!form) return;
    const KEY = "fura_carrier_form_closed";
    const load = () => { try { return JSON.parse(localStorage.getItem(KEY) || "[]"); } catch (e) { return []; } };
    const save = (arr) => { try { localStorage.setItem(KEY, JSON.stringify(arr)); } catch (e) {} };
    const secs = () => [...form.querySelectorAll(".cf-sec")];
    const itemsOf = (sec) => {
        const out = [];
        let n = sec.nextElementSibling;
        while (n && !n.classList.contains("cf-sec")) { out.push(n); n = n.nextElementSibling; }
        return out;
    };
    const filled = (sec) => {
        let all = 0, ok = 0;
        itemsOf(sec).forEach((g) => {
            if (!g.classList.contains("form-group")) return;
            const el = g.querySelector("input:not([type=hidden]):not([type=button]), select, textarea");
            const hid = g.querySelector("input[type=hidden]");
            if (!el && !hid) return;
            all++;
            const v = (hid && hid.value) || (el && el.value) || "";
            if (String(v).trim() && v !== "0") ok++;
        });
        return all ? `${ok}/${all}` : "";
    };
    const apply = (sec, closed) => {
        sec.classList.toggle("closed", closed);
        itemsOf(sec).forEach((n) => n.classList.toggle("cf-hidden", closed));
        const n = sec.querySelector(".cf-sec-n");
        if (n) n.textContent = closed ? filled(sec) : "";
    };
    const syncAllBtn = () => {
        const b = document.getElementById("cfCollAll");
        if (b) b.textContent = secs().every((s) => s.classList.contains("closed")) ? "Розгорнути все" : "Згорнути все";
    };
    const persist = () => save(secs().filter((s) => s.classList.contains("closed")).map((s) => s.dataset.sec));
    const restore = () => {
        const closed = load();
        secs().forEach((s) => apply(s, closed.includes(s.dataset.sec)));
        syncAllBtn();
    };
    form.addEventListener("click", (e) => {
        const sec = e.target.closest(".cf-sec");
        if (sec) {
            apply(sec, !sec.classList.contains("closed"));
            persist(); syncAllBtn();
            return;
        }
        if (e.target.closest("#cfCollAll")) {
            const close = !secs().every((s) => s.classList.contains("closed"));
            secs().forEach((s) => apply(s, close));
            persist(); syncAllBtn();
        }
    });
    // Якщо поле не заповнене і браузер хоче показати помилку — розгорнути його блок
    form.addEventListener("invalid", (e) => {
        const g = e.target.closest(".cf-hidden");
        if (!g) return;
        let p = g.previousElementSibling;
        while (p && !p.classList.contains("cf-sec")) p = p.previousElementSibling;
        if (p) { apply(p, false); persist(); syncAllBtn(); }
    }, true);
    restore();
    // Після відкриття форми (заповнення полів) — оновити лічильники в згорнутих блоках
    window.refreshCarrierFormSections = () => setTimeout(restore, 0);
    if (typeof editCarrier === "function") {
        const orig = editCarrier;
        editCarrier = async function () { const r = await orig.apply(this, arguments); restore(); return r; };
    }
})();

// ── Картка перевізника: швидке редагування прямо в картці (клік по значенню) ──
(function setupCarrierQuickEdit() {
    const body = document.getElementById("carrierCardBody");
    if (!body) return;
    const TRAILERS = ["ТЕНТ", "РЕФ", "ЦІЛЬНОМЕТ", "КОНТЕЙНЕРОВОЗ", "ІЗОТЕРМ"];
    const regionOptions = () =>
        [...(document.getElementById("region_ukr")?.options || [])]
            .map((o) => `<option value="${escapeHtml(o.value)}">${escapeHtml(o.textContent.trim())}</option>`)
            .join("");
    // Що редагуємо: поля бази + вигляд редактора
    const SPEC = {
        name: { fields: [["name", "Назва компанії"]] },
        edrpou: { fields: [["edrpou", "Код ЄДРПОУ / ІПН"]] },
        director: { fields: [["director", "ПІБ директора"]] },
        region_ukr: { fields: [["region_ukr", "Область"]], select: true },
        city: { fields: [["city", "Місто, село або індекс"]] },
        volume: { fields: [["volume", "Об'єм, м³"]] },
        tonnage: { fields: [["tonnage", "Тоннаж, т"]] },
        additional: { fields: [["additional", "ЕКМТ, ADR, LTL…"]] },
        trailer_type: { fields: [["trailer_type", "Типи через ;"]], trailers: true },
        c1: { fields: [["contact_person_1", "ПІБ"], ["phone_1", "Телефон"]], del: true },
        c2: { fields: [["contact_person_2", "ПІБ"], ["phone_2", "Телефон"]], del: true },
        notes: { fields: [["notes", "Замітка"]], textarea: true },
        profile_url: { fields: [["profile_url", "https://lardi-trans.com/…"]] },
        logo_url: { fields: [["logo_url", "Посилання на фото https://…"]] },
    };
    // Додаткові контакти: x0, x1… (новий — "xnew")
    const specFor = (key) => {
        if (SPEC[key]) return SPEC[key];
        if (/^x(\d+|new)$/.test(key)) return { fields: [["_x_name", "ПІБ"], ["_x_phone", "Телефон"]], extra: true, del: true };
        return null;
    };
    const valueOf = (item, key, f) => {
        if (f === "_x_name" || f === "_x_phone") {
            const c = extraContactsOf(item)[Number(key.slice(1))] || {};
            return f === "_x_name" ? c.name : c.phone;
        }
        return item[f];
    };
    let open = null; // { el, key, html }

    const itemNow = () => allCarriersCache.find((c) => String(c.id) === String(currentCardCarrierId));

    function cancel() {
        if (!open) return;
        if (open.temp) { open.temp.remove(); open = null; return; }
        open.el.innerHTML = open.html;
        open.el.classList.remove("qe-on");
        open = null;
    }

    function start(el) {
        const key = el.dataset.qe;
        const item = itemNow();
        if (!item) return;
        if (key === "dirs") {
            // Напрямки — складний вибір країн/областей: відкриваємо повну форму на цьому блоці
            editFromCard().then(() => {
                const sec = document.querySelector('#addCarrierForm .cf-sec[data-sec="dirs"]');
                if (sec?.classList.contains("closed")) sec.click();
                sec?.scrollIntoView({ block: "start", behavior: "smooth" });
            });
            return;
        }
        const spec = specFor(key);
        if (!spec || open?.el === el) return;
        cancel();
        // Для рядка "підпис — значення" редагуємо лише значення
        const target = el.classList.contains("card-row") ? el.querySelector(".card-row-value") : el;
        open = { el: target, key, html: target.innerHTML };
        target.classList.add("qe-on");
        const inputs = spec.fields
            .map(([f, ph]) => {
                const v = escapeHtml(valueOf(item, key, f) ?? "");
                if (spec.textarea) return `<textarea data-f="${f}" rows="5" placeholder="${ph}">${v}</textarea>`;
                if (spec.select) return `<select data-f="${f}">${regionOptions()}</select>`;
                return `<input type="text" data-f="${f}" value="${v}" placeholder="${ph}" autocomplete="off" />`;
            })
            .join("");
        const chips = spec.trailers
            ? `<div class="qe-chips">${TRAILERS.map((t) => `<button type="button" class="qe-chip" data-chip="${t}">${t}</button>`).join("")}</div>`
            : "";
        target.innerHTML = `<div class="qe-editor">${chips}<div class="qe-inputs${spec.fields.length > 1 ? " two" : ""}">${inputs}</div>
            ${spec.del ? `<div class="qe-actions"><button type="button" class="qe-del" title="Видалити контакт"><i class='bx bx-trash'></i> Видалити</button></div>` : ""}</div>`;
        if (spec.select) target.querySelector("select").value = item.region_ukr || "";
        if (spec.trailers) paintChips(target);
        if (key === "city" && window.furaAddressSuggest) {
            const inp = target.querySelector("input");
            window.furaAddressSuggest(inp, {
                fixedCountry: "ua",
                mode: "city",
                apply: (r, x) => (inp.value = [x.town, r.postcode, x.county].filter(Boolean).join(", ")),
                onPick: (r) => {
                    const s = String(r.state || "").trim().toUpperCase();
                    const v = s === "КИЇВ" ? "М. КИЇВ" : s ? s.replace(/\s*ОБЛАСТЬ$/, "") + " ОБЛ." : "";
                    if (v) inp.dataset.region = v;
                },
            });
        }
        const first = target.querySelector("input, textarea, select");
        first?.focus();
        if (first?.setSelectionRange && first.value) first.setSelectionRange(first.value.length, first.value.length);
    }

    function paintChips(target) {
        const v = (target.querySelector('[data-f="trailer_type"]')?.value || "").toUpperCase();
        const have = v.split(/[;,]/).map((t) => t.trim());
        target.querySelectorAll(".qe-chip").forEach((c) => c.classList.toggle("on", have.includes(c.dataset.chip)));
    }

    async function save() {
        if (!open) return;
        const item = itemNow();
        if (!item) return cancel();
        const payload = {};
        open.el.querySelectorAll("[data-f]").forEach((el) => {
            const v = el.value.trim();
            payload[el.dataset.f] = v === "" ? null : v;
        });
        if ("_x_name" in payload) {
            const list = extraContactsOf(item).map((c) => ({ name: c.name || "", phone: c.phone || "" }));
            const entry = { name: payload._x_name || "", phone: payload._x_phone || "" };
            const i = open.key === "xnew" ? list.length : Number(open.key.slice(1));
            if (entry.name || entry.phone) list[i] = entry;
            else list.splice(i, 1);
            delete payload._x_name;
            delete payload._x_phone;
            payload.extra_contacts = list;
        }
        const cityInp = open.el.querySelector('[data-f="city"]');
        if (cityInp?.dataset.region && !item.region_ukr) payload.region_ukr = cityInp.dataset.region;
        if ("name" in payload && !payload.name) {
            alert("Назва компанії не може бути порожньою");
            return;
        }
        const changed = Object.keys(payload).some((k) =>
            k === "extra_contacts" ? JSON.stringify(extraContactsOf(item)) !== JSON.stringify(payload[k]) : (item[k] ?? null) !== payload[k]);
        if (!changed) return cancel();
        if ("notes" in payload) payload.notes_updated_at = new Date().toISOString();
        const btn = open.el.querySelector(".qe-save");
        if (btn) { btn.disabled = true; btn.textContent = "…"; }
        const res = await sbClient.from("carriers").update(payload).eq("id", item.id).select("*");
        let error = res.error;
        if (!error && Array.isArray(res.data) && res.data.length === 0)
            error = { message: "зміни не збереглися — немає прав або перевізника вже видалили. Оновіть сторінку." };
        if (error) {
            alert(/extra_contacts|director/.test(error.message || "")
                ? "Щоб це поле запрацювало, один раз виконайте файл carriers_contacts.sql у Supabase → SQL Editor (Run)."
                : "Не вдалося зберегти: " + error.message);
            if (btn) { btn.disabled = false; btn.textContent = "✓"; }
            return;
        }
        const ret = (res.data || []).find((r) => String(r.id) === String(item.id)) || {};
        const merged = { ...item, ...ret, ...payload };
        merged._search = [merged.name, merged.company, merged.edrpou, merged.destinations, merged.city,
            merged.fleet_params, merged.trailer_type, merged.quadrant, merged.notes, merged.ukraine_directions,
            merged.region_ukr, merged.phone_1, merged.phone_2, merged.contact_person_1, merged.contact_person_2, merged.director,
            ...extraContactsOf(merged).map((c) => `${c.name || ""} ${c.phone || ""}`)]
            .filter(Boolean).join(" ").toLowerCase();
        const idx = allCarriersCache.findIndex((c) => String(c.id) === String(item.id));
        if (idx >= 0) allCarriersCache[idx] = merged;
        open = null;
        rerender(item.id);
    }

    function rerender(id) {
        window.furaMarkEdited(id);
        const modal = document.querySelector("#carrierCardOverlay .carrier-card-modal");
        const top = modal ? modal.scrollTop : 0;
        openCarrierCard(id);
        if (modal) modal.scrollTop = top;
        if (typeof CARRIER_POPUP === "undefined" || !CARRIER_POPUP) {
            const box = document.querySelector(".table-card");
            const keep = box ? box.scrollTop : 0;
            renderCarriers();
            if (box) box.scrollTop = keep;
        }
        window.showToast?.("Збережено");
    }

    // Редагування — ПОДВІЙНИМ кліком (щоб випадково нічого не змінити)
    body.addEventListener("dblclick", async (e) => {
        if (body.classList.contains("cc-editing")) return;
        if (open && open.el.contains(e.target)) return;
        if (e.target.closest("a, button")) return;
        window.getSelection?.()?.removeAllRanges();
        // Зірочки: подвійний клік — нова оцінка
        const star = e.target.closest(".qe-star");
        if (star) {
            const item = itemNow();
            if (!item) return;
            const n = Number(star.dataset.star);
            const val = item.rating === n ? 0 : n;
            const { error } = await sbClient.from("carriers").update({ rating: val }).eq("id", item.id);
            if (error) return alert("Помилка оцінки: " + error.message);
            item.rating = val;
            rerender(item.id);
            return;
        }
        if (e.target.closest(".qe-ava")) {
            if (open) await save();
            if (open) return;
            const row = body.querySelector('[data-qe="logo_url"]');
            row?.closest(".card-section")?.classList.remove("cm-collapsed");
            if (row) start(row);
            return;
        }
        const el = e.target.closest("[data-qe]");
        if (!el) return;
        if (open) await save();
        if (open) return;
        const again = body.querySelector(`[data-qe="${el.dataset.qe}"]`) || el;
        start(again.isConnected ? again : el);
    });

    body.addEventListener("click", async (e) => {
        const cp = e.target.closest(".qe-copy");
        if (cp) {
            e.stopPropagation();
            const txt = cp.dataset.copy || "";
            try { await navigator.clipboard.writeText(txt); } catch (err) {
                const t = document.createElement("textarea"); t.value = txt; document.body.appendChild(t); t.select();
                try { document.execCommand("copy"); } catch (x) { /* ні */ } t.remove();
            }
            cp.classList.add("done");
            cp.innerHTML = "<i class='bx bx-check'></i>";
            setTimeout(() => { cp.classList.remove("done"); cp.innerHTML = "<i class='bx bx-copy'></i>"; }, 1200);
            return;
        }
        if (body.classList.contains("cc-editing")) return; // повна форма відкрита
        // ✎ — змінити одним кліком; ✕ — видалити контакт
        const tool = e.target.closest(".qe-pen, .qe-x");
        if (tool && !(open && open.el.contains(tool))) {
            e.stopPropagation();
            const el = tool.closest("[data-qe]");
            if (!el) return;
            const del = tool.classList.contains("qe-x");
            if (open) await save();
            if (open) return;
            const again = body.querySelector(`[data-qe="${el.dataset.qe}"]`) || el;
            start(again.isConnected ? again : el);
            if (del && open) await deleteOpenContact();
            return;
        }
        // «＋ додати / змінити» — показати всі варіанти (або згорнути до вибраних)
        const more = e.target.closest(".pc-more");
        if (more) {
            const w = more.closest(".pc-wrap");
            const k = w.dataset.pck;
            const on = !w.classList.contains("open");
            w.classList.toggle("open", on);
            on ? PC_OPEN.add(k) : PC_OPEN.delete(k);
            more.textContent = on ? "▴ згорнути" : "＋ додати / змінити";
            return;
        }
        // Заготовки «Тип причепу» / «Додатково»: один клік — є / немає, зберігається одразу
        const pc = e.target.closest(".pc-chip");
        if (pc && !(open && open.el.contains(pc))) {
            if (open) await save();
            if (open) return;
            const item = itemNow();
            const kind = pc.closest("[data-pc]")?.dataset.pc;
            if (!item || !kind) return;
            const val = togglePreset(item, kind, pc.dataset.pcV);
            pc.closest("[data-pc]").querySelectorAll(".pc-chip").forEach((b) => (b.disabled = true));
            const res = await sbClient.from("carriers").update({ [kind]: val }).eq("id", item.id).select("*");
            if (res.error || !res.data?.length) {
                alert("Не вдалося зберегти: " + (res.error?.message || "немає прав або перевізника видалили. Оновіть сторінку."));
                pc.closest("[data-pc]")?.querySelectorAll(".pc-chip").forEach((b) => (b.disabled = false));
                return;
            }
            const idx = allCarriersCache.findIndex((c) => String(c.id) === String(item.id));
            const merged = { ...item, ...res.data[0], [kind]: val };
            if (idx >= 0) { allCarriersCache[idx] = merged; if (typeof prepCarrierSearch === "function") prepCarrierSearch(merged); }
            rerender(item.id);
            return;
        }
        if (open && open.el.contains(e.target)) {
            if (e.target.closest(".qe-save")) save();
            else if (e.target.closest(".qe-cancel")) cancel();
            else if (e.target.closest(".qe-del")) deleteOpenContact();
            else if (e.target.closest(".qe-chip")) {
                const chip = e.target.closest(".qe-chip").dataset.chip;
                const inp = open.el.querySelector('[data-f="trailer_type"]');
                let list = inp.value.split(/[;,]/).map((t) => t.trim()).filter(Boolean);
                list = list.some((t) => t.toUpperCase() === chip) ? list.filter((t) => t.toUpperCase() !== chip) : [...list, chip];
                inp.value = list.join("; ");
                paintChips(open.el);
            }
            return;
        }
        // «Додати контакт»: спочатку заповнюємо порожні 1-й/2-й, далі — додаткові
        if (e.target.closest("[data-qe-add]")) {
            if (open) await save();
            if (open) return;
            const item = itemNow();
            const btn = body.querySelector("[data-qe-add]");
            if (!item || !btn) return;
            const key = !(item.contact_person_1 || item.phone_1) ? "c1" : !(item.contact_person_2 || item.phone_2) ? "c2" : "xnew";
            const slot = document.createElement("div");
            slot.className = "qe qe-block";
            slot.dataset.qe = key;
            btn.before(slot);
            start(slot);
            open && (open.html = "", open.temp = slot);
            return;
        }
        // Клік повз поле, яке редагуєте, — зміни зберігаються (як у Google Таблицях).
        // Але якщо мишку натиснули В полі (виділяли текст) і відпустили поза ним — це не клік повз, нічого не закриваємо.
        if (open && !downInEditor) await save();
    });
    // Видалення контакту — без питання «Ви впевнені?», натомість кілька секунд можна «↩ Повернути»
    const CONTACT_F = ["contact_person_1", "phone_1", "contact_person_2", "phone_2", "extra_contacts"];
    async function deleteOpenContact() {
        const item = itemNow();
        if (!open || !item) return;
        const before = Object.fromEntries(CONTACT_F.map((k) => [k, k === "extra_contacts" ? extraContactsOf(item) : item[k] ?? null]));
        const id = item.id;
        open.el.querySelectorAll("[data-f]").forEach((i) => (i.value = ""));
        await save();
        if (open) return; // не збереглося
        undoToast("Контакт видалено", async () => {
            const res = await sbClient.from("carriers").update(before).eq("id", id).select("*");
            if (res.error || !res.data?.length) return alert("Не вдалося повернути: " + (res.error?.message || "немає прав"));
            const idx = allCarriersCache.findIndex((c) => String(c.id) === String(id));
            if (idx >= 0) { allCarriersCache[idx] = { ...allCarriersCache[idx], ...(res.data.find((r) => String(r.id) === String(id)) || {}), ...before }; if (typeof prepCarrierSearch === "function") prepCarrierSearch(allCarriersCache[idx]); }
            if (String(currentCardCarrierId) === String(id)) rerender(id);
        });
    }
    function undoToast(text, onUndo) {
        document.getElementById("qeUndo")?.remove();
        const t = document.createElement("div");
        t.id = "qeUndo";
        t.className = "qe-undo";
        t.innerHTML = `<span>${escapeHtml(text)}</span><button type="button">↩ Повернути</button>`;
        document.body.appendChild(t);
        const timer = setTimeout(() => t.remove(), 7000);
        t.querySelector("button").addEventListener("click", () => { clearTimeout(timer); t.remove(); onUndo(); });
    }
    let downInEditor = false;
    body.addEventListener("mousedown", (e) => { downInEditor = !!(open && open.el.contains(e.target)); }, true);
    body.addEventListener("input", (e) => {
        if (open && e.target.dataset.f === "trailer_type") paintChips(open.el);
    });
    body.addEventListener("keydown", (e) => {
        if (!open || !open.el.contains(e.target)) return;
        if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); cancel(); }
        else if (e.key === "Enter" && (e.target.tagName !== "TEXTAREA" || e.metaKey || e.ctrlKey)) {
            if (document.querySelector(".addr-suggest.open .addr-item.active")) return; // вибір з підказки
            e.preventDefault();
            save();
        }
    }, true);
})();

/* Картка перевізника: блоки щільно один під одним (без порожніх проміжків) —
   кожен блок займає в сітці стільки рядків, скільки його висота. */
(function () {
    const UNIT = 4;
    let t = 0;
    function pack() {
        const grid = document.querySelector("#carrierCardBody .card-grid");
        if (!grid) return;
        const two = getComputedStyle(grid).gridTemplateColumns.split(" ").length > 1;
        grid.classList.toggle("cc-masonry", two);
        if (!two) { [...grid.children].forEach((el) => (el.style.gridRowEnd = "")); return; }
        const gap = 8;
        // Довгі «Напрямки» при 3 колонках — на всю ширину картки, країни в 3 стовпчики
        const cols = getComputedStyle(grid).gridTemplateColumns.split(" ").length;
        const dirs = grid.querySelector(".cc-dirs");
        if (dirs) {
            dirs.classList.remove("cc-wide");
            if (cols >= 3) {
                const others = [...grid.children].filter((el) => el !== dirs && !el.classList.contains("card-section-wide"));
                const maxOther = Math.max(0, ...others.map((el) => el.getBoundingClientRect().height));
                if (dirs.getBoundingClientRect().height > Math.max(420, maxOther * 1.4)) dirs.classList.add("cc-wide");
            }
        }
        [...grid.children].forEach((el) => {
            el.style.gridRowEnd = "";
            const h = el.getBoundingClientRect().height;
            el.style.gridRowEnd = `span ${Math.max(1, Math.ceil((h + gap) / UNIT))}`;
        });
    }
    const later = () => { clearTimeout(t); t = setTimeout(pack, 40); };
    const ro = new ResizeObserver(later);
    const watch = () => {
        const grid = document.querySelector("#carrierCardBody .card-grid");
        if (!grid) return;
        [...grid.children].forEach((el) => { if (!el.dataset.ccRo) { el.dataset.ccRo = "1"; ro.observe(el); } });
        later();
    };
    const body = document.getElementById("carrierCardBody");
    if (body) new MutationObserver(watch).observe(body, { childList: true, subtree: true });
    addEventListener("resize", later);
})();

(function lardiChkFilterInit() {
    const host = document.querySelector(".carriers-tools");
    if (!host || document.getElementById("lardiChkFilter")) return;
    const sel = document.createElement("select");
    sel.id = "lardiChkFilter";
    sel.className = "lardi-chk-filter";
    sel.title = "Чи перевірив перевізника бот у Lardi";
    sel.innerHTML = `<option value="">Lardi: усі</option><option value="found">L ✓ знайдено в Lardi</option><option value="notfound">L ✗ не знайдено</option><option value="checked">перевірені (✓ і ✗)</option><option value="none">ще не перевірені</option>`;
    try { sel.value = sessionStorage.getItem("fura_lardi_chk") || ""; } catch (e) { /* */ }
    sel.addEventListener("change", () => {
        try { sessionStorage.setItem("fura_lardi_chk", sel.value); } catch (e) { /* */ }
        sel.classList.toggle("on", !!sel.value);
        currentPage = 1;
        renderCarriers();
    });
    sel.classList.toggle("on", !!sel.value);
    host.prepend(sel);
})();

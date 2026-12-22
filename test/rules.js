/* FURA · Єдині правила підрахунку (Етап 2)
 * Один файл для всіх розділів — «Мої справи», «Запити», нагадування — щоб цифри збігались.
 *
 *  • Статуси запиту: Запит → Відповідь → В роботі → Виконано / Відмова.
 *  • Скільки чекає запит без відповіді логіста:
 *      менше «попередження»          — Новий
 *      від «попередження» (2 год)    — Затримка   (жовтий: пора відповідати)
 *      від «норми» (6 год)           — Прострочено (червоний: порушено строк; РОП ставить задачу)
 *    Норму керівник змінює в «РОП → Пороги» (поле «відповідь логіста»), CRM бере її звідти.
 *  • Хто які запити бачить у лічильниках: авто-відділ / контейнерний відділ — одне правило для всіх сторінок.
 */
(function () {
    const STATUS = { NEW: "Запит", QUOTE: "Відповідь", WORK: "В роботі", DONE: "Виконано", REFUSED: "Відмова" };
    const DEFAULTS = { warn_hours: 2, logist_reply_hours: 6 };
    const norms = { ...DEFAULTS };
    const HOUR = 3600000;

    // Норми з бази (rop_settings) — через загальнодоступну функцію fura_norms(); якщо її ще немає — стандартні
    let loading = null;
    function loadNorms(client) {
        if (loading) return loading;
        const c = client || (typeof sbClient !== "undefined" ? sbClient : null);
        if (!c) return Promise.resolve(norms);
        loading = c.rpc("fura_norms").then(({ data }) => {
            if (data && typeof data === "object") {
                const n = Number(data.logist_reply_hours);
                if (n >= 1 && n <= 72) norms.logist_reply_hours = n;
                const w = Number(data.warn_hours);
                if (w > 0 && w < norms.logist_reply_hours) norms.warn_hours = w;
            }
            return norms;
        }, () => norms);
        return loading;
    }

    const rolesOf = (s) => (Array.isArray(s?.roles) && s.roles.length ? s.roles : s?.role ? [s.role] : []);
    const ids = (v) => (Array.isArray(v) ? v : []).map(String);

    // Скільки годин запит чекає (з моменту створення)
    function waitHours(r, now = Date.now()) {
        const t = Date.parse(r?.created_at);
        return Number.isFinite(t) ? Math.max(0, (now - t) / HOUR) : 0;
    }

    // "answered" | "overdue" | "late" | "new"
    function requestState(r, now = Date.now()) {
        if (r?.status && r.status !== STATUS.NEW) return "answered";
        const h = waitHours(r, now);
        if (h >= norms.logist_reply_hours) return "overdue";
        if (h >= norms.warn_hours) return "late";
        return "new";
    }

    // Які запити рахуються/видні людині в її відділі (так само, як у списку «Запити»)
    function byDept(list, me, staff) {
        if (!me || !window.furaDept) return list || [];
        const cont = window.furaDept(rolesOf(me)) === "cont";
        const team = new Set((staff || []).filter((s) => rolesOf(s).includes("cont")).map((s) => String(s.id)));
        const myId = String(me.id);
        return (list || []).filter((r) => {
            const sales = [r.sales_id, ...ids(r.sales_ids)].filter((x) => x != null).map(String);
            const mine = sales.includes(myId) || String(r.logistician_id ?? "") === myId || ids(r.logistician_ids).includes(myId);
            const isCont = sales.some((id) => team.has(id));
            if (cont) return isCont || (mine && team.has(myId));
            const people = [...sales, String(r.logistician_id ?? ""), ...ids(r.logistician_ids)].filter(Boolean);
            return !isCont || mine || people.some((id) => !team.has(id));
        });
    }

    const isMine = (r, myId) => !!myId && [r.sales_id, ...ids(r.sales_ids), r.logistician_id, ...ids(r.logistician_ids)].some((id) => String(id) === String(myId));

    // Лічильники для вкладок і плиток — однакові всюди
    function counts(list, myId, now = Date.now()) {
        const c = { all: 0, mine: 0, waiting: 0, fresh: 0, late: 0, overdue: 0, quoted: 0, work: 0, done: 0 };
        for (const r of list || []) {
            c.all++;
            if (isMine(r, myId)) c.mine++;
            if (r.status === STATUS.NEW) {
                c.waiting++;
                const st = requestState(r, now);
                if (st === "overdue") c.overdue++;
                else if (st === "late") c.late++;
                else c.fresh++;
            } else if (r.status === STATUS.QUOTE) c.quoted++;
            else if (r.status === STATUS.WORK) c.work++;
            else if (r.status === STATUS.DONE) c.done++;
        }
        return c;
    }

    // Захист від перезапису: перед збереженням перевіряємо, чи не змінив запис хтось інший після того,
    // як ви його відкрили. Якщо змінив — питаємо. Повертає true, якщо можна зберігати.
    async function guardEdit(table, id, loadedAt, label = "запис") {
        try {
            if (!id || !loadedAt) return true;
            const c = typeof sbClient !== "undefined" ? sbClient : null;
            if (!c) return true;
            const { data } = await c.from(table).select("updated_at").eq("id", id).maybeSingle();
            if (!data?.updated_at || Date.parse(data.updated_at) <= Date.parse(loadedAt) + 1000) return true;
            const when = new Date(data.updated_at).toLocaleTimeString("uk-UA", { hour: "2-digit", minute: "2-digit" });
            return confirm(`Цей ${label} щойно (о ${when}) змінив інший співробітник.\n\nЯкщо зберегти — його зміни в цих полях буде замінено вашими.\nОК — зберегти мої зміни · Скасувати — закрити й подивитися свіжу версію`);
        } catch (e) { return true; }
    }

    window.FuraRules = { guardEdit, STATUS, norms, loadNorms, waitHours, requestState, byDept, isMine, counts, rolesOf };
})();

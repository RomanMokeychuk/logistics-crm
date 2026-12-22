/* ================================================================= *
 * FURA — АВТОПІДБІР у картці запиту (над «Ставками перевізників»)    *
 * Видно: режим, цільову ставку (і з чого порахована), хвилі, хто     *
 * отримав запит, журнал рішень. Кнопки: Запустити / Зупинити /       *
 * Змінити цільову / «Хто отримає запит» / Підтвердити ставку вручну. *
 * Усе робить функція fura-dispatch. Таблиці — dispatch.sql.          *
 * ================================================================= */

(function () {
    const client = typeof sbClient !== "undefined" ? sbClient : null;
    if (!client) return;

    const STATUS = {
        scheduled: ["⏳ Запланований", "warn"],
        running: ["⚡ Розсилає ставки", "info"],
        waiting: ["🕓 Хвилі закінчились — чекаємо / рішення логіста", "warn"],
        booked: ["✅ Перевізника підтверджено", "ok"],
        done: ["✔️ Завершено", "ok"],
        stopped: ["⏹ Зупинено", "muted"],
        failed: ["⚠️ Помилка", "bad"],
    };
    const SOURCE = { manual: "своя цільова з картки", fura: "логісти + Lardi, як у блоці «Цільова ставка»", history: "медіана наших угод", lardi: "медіана Lardi", client_price: "ціна клієнта − мін. маржа" };
    const EV_ICON = { start: "▶️", wave: "🌊", ask: "📨", bid: "💶", confirm: "✅", skip: "⏭", stop: "⏹", notify: "🔔", error: "⚠️" };

    let request = null;
    let run = null;
    let channel = null;

    const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#039;" })[c]);
    const box = () => document.getElementById("dispatchBox");
    const time = (iso) => (iso ? new Date(iso).toLocaleString("uk-UA", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }) : "");

    async function api(body) {
        const { data, error } = await client.functions.invoke("fura-dispatch", { body });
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
    function flash(text, bad) {
        const el = box()?.querySelector(".dp-msg");
        if (!el) return;
        el.textContent = text;
        el.className = `dp-msg${bad ? " bad" : ""}`;
        clearTimeout(flash.t);
        flash.t = setTimeout(() => (el.textContent = ""), bad ? 7000 : 3000);
    }
    async function busy(btn, fn) {
        if (btn) btn.disabled = true;
        try {
            await fn();
        } catch (e) {
            flash(e.message, true);
        } finally {
            if (btn) btn.disabled = false;
        }
    }

    // Етап 1: хто що відповів — «Беру» / своя ціна / «Не підходить» з причиною; більшість «ціна» → підказка підняти ставку
    const REASONS = { price: "ціна", date: "дата", busy: "машина зайнята", direction: "не той напрямок", other: "інше" };
    const RAISE_MIN = 3, RAISE_SHARE = 0.5; // як у налаштуваннях автопідбору (raise_hint_min / raise_hint_share)
    function answersHtml(bids) {
        if (!bids.length) return "";
        const take = bids.filter((b) => b.status === "bid" && b.accepted_offer).length;
        const own = bids.filter((b) => b.status === "bid" && !b.accepted_offer).length;
        const no = bids.filter((b) => b.status === "refused");
        const wait = bids.filter((b) => b.status === "asked").length;
        const why = {};
        no.forEach((b) => { if (b.refuse_reason) why[b.refuse_reason] = (why[b.refuse_reason] || 0) + 1; });
        const whyTxt = Object.entries(why).sort((a, b) => b[1] - a[1]).map(([k, n]) => `${REASONS[k] || k} — ${n}`).join(", ");
        const raise = no.length >= RAISE_MIN && (why.price || 0) / no.length >= RAISE_SHARE;
        return `<div class="dp-row dp-answers">
                <span title="Натиснули «Беру» за вашою ціною">✅ беруть: <b>${take}</b></span>
                <span title="Дали свою ціну">💬 своя ціна: <b>${own}</b></span>
                <span title="«Не підходить»">✖ не підходить: <b>${no.length}</b>${whyTxt ? ` <span class="dp-hint">(${esc(whyTxt)})</span>` : ""}</span>
                <span>⏳ без відповіді: <b>${wait}</b></span>
            </div>
            <div class="dp-who">${bids
                .slice()
                .sort((x, y) => String(y.answered_at || y.updated_at || y.created_at || "").localeCompare(String(x.answered_at || x.updated_at || x.created_at || "")))
                .slice(0, 30)
                .map((b) => {
                    const what =
                        b.status === "refused"
                            ? `<span class="dp-st no">✖ не підходить${b.refuse_reason ? ": " + esc(REASONS[b.refuse_reason] || b.refuse_reason) : ""}</span>`
                            : b.status === "bid"
                              ? `<span class="dp-st ok">${b.accepted_offer ? "✅ бере" : "💬 своя ціна"} — <b>${esc(b.price)} ${esc(b.currency || "")}</b></span>`
                              : `<span class="dp-st">⏳ ще не відповів</span>`;
                    return `<div class="dp-who-row"><b>${esc(b.carrier_name || "—")}</b>${what}${b.note ? `<span class="dp-hint">«${esc(b.note)}»</span>` : ""}</div>`;
                })
                .join("")}</div>
            ${raise ? `<div class="dp-row dp-raise">💡 Більшість відмовляється <b>через ціну</b> — краще підняти цільову ставку, ніж кликати нових перевізників.</div>` : ""}`;
    }

    // Етап 2: «Буде вільна» — перевізники, у яких машина звільниться в країні завантаження біля бажаної дати
    async function freeNear(req) {
        if (!req?.load_country) return [];
        const day = 864e5;
        const base = req.desired_date ? new Date(req.desired_date).getTime() : Date.now();
        const from = new Date(Math.max(Date.now() - day, base - 4 * day)).toISOString().slice(0, 10);
        const to = new Date(base + 3 * day).toISOString().slice(0, 10);
        const { data, error } = await client
            .from("carrier_free")
            .select("id, carrier_id, free_date, country, city, body, truck_plate, want_to, note")
            .eq("active", true)
            .eq("country", req.load_country)
            .gte("free_date", from)
            .lte("free_date", to)
            .order("free_date")
            .limit(30);
        if (error || !data?.length) return [];
        const ids = [...new Set(data.map((f) => f.carrier_id))];
        const { data: cs } = await client.from("carriers").select("id, name, phone_1").in("id", ids);
        const byId = new Map((cs || []).map((c) => [String(c.id), c]));
        const body = String(req.transport_type || "").toUpperCase();
        return data
            .map((f) => ({ ...f, carrier: byId.get(String(f.carrier_id)), bodyOk: !body || !f.body || body.includes(f.body) || f.body.includes(body) }))
            .sort((a, b) => Number(b.bodyOk) - Number(a.bodyOk));
    }
    function freeHtml(list) {
        if (!list.length) return "";
        const d = (v) => String(v).slice(0, 10).split("-").reverse().slice(0, 2).join(".");
        return `<div class="dp-free"><div class="dp-sub">🚚 Скоро вільні тут (відмітили самі перевізники):</div>${list
            .map(
                (f) => `<div class="dp-who-row${f.bodyOk ? "" : " dp-off"}"><b>${esc(f.carrier?.name || "Перевізник")}</b>
                    <span>звільниться <b>${d(f.free_date)}</b> — ${esc(f.city || f.country)}</span>
                    ${f.body ? `<span class="dp-tag">${esc(f.body)}</span>` : ""}${f.bodyOk ? "" : `<span class="dp-hint">інший кузов</span>`}
                    ${f.want_to ? `<span class="dp-hint">хоче далі: ${esc(f.want_to)}</span>` : ""}
                    ${f.truck_plate ? `<span class="dp-hint">${esc(f.truck_plate)}</span>` : ""}
                    ${f.carrier?.phone_1 ? `<span class="dp-hint">${esc(f.carrier.phone_1)}</span>` : ""}
                    ${f.note ? `<span class="dp-hint">«${esc(f.note)}»</span>` : ""}</div>`,
            )
            .join("")}</div>`;
    }

    function targetHtml(r) {
        if (!r.target_price) return `<b>не визначено</b> <span class="dp-hint">— машину не бронюємо автоматично, лише збираємо ставки. Вкажіть цільову, щоб увімкнути автопідтвердження.</span>`;
        const d = r.target_details || {};
        const bits = [];
        if (d.history?.median) bits.push(`угоди: ${d.history.deals} шт., ${d.history.min}–${d.history.max} ${d.history.currency}`);
        if (d.lardi?.median) bits.push(`Lardi: ${d.lardi.offers} заявок, медіана ${d.lardi.median} ${d.lardi.currency}`);
        if (d.client_cap) bits.push(`стеля: ${d.client_cap.client_price} − ${d.client_cap.min_margin} маржа`);
        if (d.lo && d.hi) bits.push(`ринок ${d.lo}–${d.hi}`);
        return `<b>${esc(r.target_price)} ${esc(r.target_currency)}</b> <span class="dp-hint">(${esc(SOURCE[r.target_source] || r.target_source || "")}${bits.length ? ": " + esc(bits.join("; ")) : ""})</span>`;
    }

    async function load() {
        if (!request) return;
        const el = box();
        if (!el) return;
        const [{ data: r, error }, { data: ev }, { data: bids }] = await Promise.all([
            client.from("dispatch_runs").select("*").eq("request_id", request.id).maybeSingle(),
            client.from("dispatch_events").select("*").eq("request_id", request.id).order("at", { ascending: false }).limit(60),
            client.from("carrier_bids").select("*").eq("request_id", request.id), // * — разом із accepted_offer / refuse_reason (offer_buttons.sql), якщо вони вже є
        ]);
        if (error) {
            el.querySelector(".dp-body").innerHTML = `<div class="dp-hint">Автопідбір ще не встановлено (виконайте dispatch.sql).</div>`;
            return;
        }
        run = r;
        const free = await freeNear(request);
        const priced = (bids || []).filter((b) => b.status === "bid" && Number(b.price) > 0 && !b.won_at).sort((a, b) => a.price - b.price);
        const won = (bids || []).find((b) => b.won_at);
        const active = r && ["scheduled", "running", "waiting"].includes(r.status);
        const [label, cls] = r ? STATUS[r.status] || [r.status, ""] : ["Не запущено", "muted"];

        if (slim) {
            let deal = null;
            if (r?.deal_id) deal = (await client.from("deals").select("id, number, truck_plate, trailer_plate, driver_name, driver_phone").eq("id", r.deal_id).maybeSingle()).data;
            const fr = (await client.from("requests").select("client_price, client_currency, client_price_note, client_price_at, client_decision, client_decision_at").eq("id", request.id).maybeSingle()).data;
            if (fr) Object.assign(request, fr);
            return renderSlim(el, r, ev || [], bids || [], free, priced, won, active, label, cls, deal);
        }
        el.querySelector(".dp-body").innerHTML = `
            <div class="dp-row">
                <span class="dp-status dp-${cls}">${label}</span>
                ${r ? `<span class="dp-hint">${r.mode === "book" ? "режим: пошук і бронювання машини" : "режим: збір ставок для ціни"} · хвиля ${r.wave || 0} · запитано ${r.asked_count || 0}${r.next_at && active ? ` · наступний крок о ${time(r.next_at).slice(-5)}` : ""}</span>` : `<span class="dp-hint">Система сама розішле запит перевіреним перевізникам хвилями й підтвердить ставку ≤ цільової («Пошук авто»).</span>`}
            </div>
            ${r ? `<div class="dp-row">Цільова ставка: ${targetHtml(r)}</div>` : ""}
            ${r?.reason ? `<div class="dp-row dp-hint">${esc(r.reason)}</div>` : ""}
            ${freeHtml(free)}
            ${answersHtml(bids || [])}
            ${won ? `<div class="dp-won">✅ <b>${esc(won.carrier_name)}</b> — ${esc(won.price)} ${esc(won.currency)}${won.load_date ? `, подача ${esc(String(won.load_date).slice(0, 10).split("-").reverse().join("."))}` : ""}${r?.deal_id ? ` · <a href="deals.html?open=${encodeURIComponent(r.deal_id)}">угода →</a>` : ""}</div>` : ""}
            ${!won && priced.length ? `<div class="dp-bids"><div class="dp-sub">Ставки — підтвердити вручну:</div>${priced
                .slice(0, 6)
                .map((b) => `<div class="dp-bid"><span>${esc(b.carrier_name)} — <b>${esc(b.price)} ${esc(b.currency)}</b>${b.accepted_offer ? ` <span class="dp-tag dp-tag-ok" title="Натиснув «Беру» за вашою ціною">✅ бере</span>` : ""}${b.source === "telegram" ? ` <span class="dp-tag" title="Агент вичитав з повідомлення — перевірте">з тексту</span>` : ""}</span>
                    <button type="button" class="btn-answer" data-confirm="${b.id}"><i class='bx bx-check'></i> Підтвердити</button></div>`)
                .join("")}</div>` : ""}
            <div class="dp-actions">
                ${!r || ["stopped", "done", "failed", "waiting"].includes(r.status) ? `<button type="button" class="btn-answer" data-act="start"><i class='bx bx-play'></i> ${r ? "Запустити знову" : "Запустити зараз"}</button>` : ""}
                ${active ? `<button type="button" class="btn-answer" data-act="stop"><i class='bx bx-stop'></i> Зупинити</button>` : ""}
                ${r && r.status !== "booked" ? `<button type="button" class="btn-answer" data-act="target"><i class='bx bx-target-lock'></i> Цільова ставка</button>` : ""}
                <button type="button" class="btn-answer" data-act="preview"><i class='bx bx-list-ol'></i> Хто отримає запит</button>
            </div>
            <div class="dp-preview"></div>
            ${(ev || []).length ? `<details class="dp-log"><summary>Журнал (${ev.length})</summary>${ev
                .map((e) => `<div class="dp-ev"><span>${EV_ICON[e.type] || "•"}</span><span class="dp-ev-t">${time(e.at)}</span><span>${esc(e.text)}${e.data?.reasons?.length ? `<span class="dp-hint"> — ${esc(e.data.reasons.join(", "))}</span>` : ""}</span></div>`)
                .join("")}</details>` : ""}`;
    }

    async function preview(btn) {
        const p = box().querySelector(".dp-preview");
        p.innerHTML = `<div class="dp-hint">Рахую…</div>`;
        const d = await api({ action: "preview", request_id: request.id });
        p.innerHTML = `
            <div class="dp-sub">Цільова: ${d.target?.price ? `<b>${esc(d.target.price)} ${esc(d.target.currency)}</b> (${esc(SOURCE[d.target.source] || "")})` : "не визначено"} · перевірених перевізників: <b>${d.qualified}</b></div>
            <table class="dp-table"><tbody>${d.pool
                .slice(0, 25)
                .map((c, i) => `<tr class="${c.qualified ? "" : "off"}"><td>${c.qualified ? i + 1 : "—"}</td><td><b>${esc(c.name)}</b><div class="dp-hint">${esc(c.qualified ? c.reasons.join(", ") || "—" : c.why_not)}</div></td><td>${c.qualified ? c.score : ""}</td></tr>`)
                .join("")}</tbody></table>
            <div class="dp-hint">Позначити «Довірений» / «Не писати автоматично» — на сторінці «Автопідбір».</div>`;
    }

    /* Компактний блок (ТЕСТ): лише те, що треба логісту — хто що відповів, «Підтвердити», резерв, авто й водій.
       Для тестових клієнтів (пісочниця) — кнопка «Запустити пошук»: отримають лише тестові перевізники. */
    let slim = false;
    const isTest = () => typeof leadById === "function" && !!leadById(request?.lead_id)?.is_test;
    // Кроки від запиту до машини — зрозуміло, по порядку, з часом
    function stepsHtml(r, ev, bids, won, deal) {
        const q = request || {};
        const hm = (v) => (v ? new Date(v).toLocaleString("uk-UA", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }) : "");
        const first = (type) => [...ev].reverse().find((e) => e.type === type);
        const asked = bids.length;
        const answers = bids.filter((b) => b.status !== "asked");
        const firstAnswer = [...answers].sort((a, b) => String(a.answered_at || a.updated_at).localeCompare(String(b.answered_at || b.updated_at)))[0];
        const late = won?.details_due && !won.details_at && Date.parse(won.details_due) < Date.now();
        const steps = [
            {
                t: "Ціна для клієнта",
                done: !!q.client_price,
                at: q.client_price_at,
                d: q.client_price ? `${q.client_price} ${q.client_currency || "EUR"}${q.client_price_note ? ` — ${q.client_price_note}` : ""}` : "Менеджер ще не дав ціну (блок «Кабінет клієнта» вгорі)",
            },
            {
                t: "Клієнт погодив",
                done: q.client_decision === "accepted",
                at: q.client_decision_at,
                d: q.client_decision === "accepted" ? "Після цього система сама почала шукати машину" : q.client_decision === "discuss" ? "Клієнт хоче обговорити — див. переписку з клієнтом" : "Чекаємо рішення клієнта в його кабінеті",
            },
            {
                t: "Пошук машини",
                done: asked > 0,
                at: first("wave")?.at || first("start")?.at,
                d: asked ? `Рейс запропоновано ${asked} перевізник${asked === 1 ? "у" : "ам"} за ${r?.target_price || "—"} ${r?.target_currency || ""} (їх кабінет${isTest() ? "" : " і Telegram"})` : r ? "Готуємо розсилку…" : "Ще не запущено",
            },
            {
                t: "Відповіді перевізників",
                done: !!answers.length,
                at: firstAnswer?.answered_at || firstAnswer?.updated_at,
                d: answers.length ? answers.map((b) => `${b.carrier_name}: ${b.status === "refused" ? "не підходить" : b.accepted_offer ? "бере" : `своя ціна ${b.price} ${b.currency}`}`).join(" · ") : "Чекаємо: «Беру», «Своя ціна» або «Не підходить»",
            },
            {
                t: "Перевізника підтверджено",
                done: !!won,
                at: won?.won_at,
                d: won ? `${won.carrier_name} — ${won.price} ${won.currency}${won.won_by ? ` (${won.won_by})` : ""}${deal?.number ? ` · угода № ${deal.number}` : ""}` : "Підтвердить система (якщо «Беру» за нашою ціною) або логіст кнопкою нижче",
                link: deal ? `deals.html?open=${encodeURIComponent(deal.id)}` : "",
            },
            {
                t: "Авто й водій",
                done: !!won?.details_at,
                bad: late,
                at: won?.details_at,
                d: won?.details_at
                    ? [[deal?.truck_plate || won.truck_plate, deal?.trailer_plate].filter(Boolean).join(" / "), [deal?.driver_name, deal?.driver_phone].filter(Boolean).join(", ")].filter(Boolean).join(" · ")
                    : won?.details_due
                      ? `${late ? "Час минув" : "Перевізник має дати"} до ${new Date(won.details_due).toLocaleTimeString("uk-UA", { hour: "2-digit", minute: "2-digit" })}`
                      : "Після підтвердження перевізник дає номер авто й водія",
            },
            { t: "Клієнт бачить машину", done: !!won?.details_at, d: won?.details_at ? "У кабінеті клієнта → «Перевезення»: авто, водій, статус" : "З'явиться, коли перевізник дасть авто й водія" },
        ];
        const cur = steps.findIndex((x) => !x.done);
        return `<ol class="dp-steps">${steps
            .map((x, i) => `<li class="${x.done ? "done" : x.bad ? "bad" : i === cur ? "now" : ""}"><span class="dp-dot">${x.done ? "✓" : x.bad ? "!" : i + 1}</span>
                <div><b>${esc(x.t)}</b>${x.at && x.done ? ` <span class="dp-hint">${hm(x.at)}</span>` : ""}${x.link ? ` <a href="${x.link}">відкрити →</a>` : ""}<div class="dp-hint">${esc(x.d)}</div></div></li>`)
            .join("")}</ol>`;
    }

    function renderSlim(el, r, ev, bids, free, priced, won, active, label, cls, deal) {
        const test = isTest();
        const box = el.closest(".dp-section");
        if (!bids.length && !r && !test && !free.length) {
            box.hidden = true;
            return;
        }
        box.hidden = false;
        const reserve = bids.find((b) => b.reserve && !b.won_at && !b.lost_at);
        const esc3 = won ? ev.filter((e) => e.type === "esc_details").slice(0, 1) : ev.filter((e) => /^esc_/.test(e.type)).slice(0, 4); // після підтвердження старі підказки вже не потрібні
        const late = won && won.details_due && !won.details_at && Date.parse(won.details_due) < Date.now();
        const hm = (v) => new Date(v).toLocaleTimeString("uk-UA", { hour: "2-digit", minute: "2-digit" });
        el.querySelector(".dp-body").innerHTML = `
            ${test ? `<div class="dp-row dp-sandbox">🧪 <b>Пісочниця</b> — тестовий клієнт: запит отримують лише тестові перевізники, усе в 5 разів швидше.</div>` : ""}
            ${stepsHtml(r, ev, bids, won, deal)}
            ${request?.client_price && won ? `<div class="dp-row dp-hint">Клієнту ${esc(request.client_price)} ${esc(request.client_currency || "EUR")} · перевізнику ${esc(won.price)} ${esc(won.currency)}${(request.client_currency || "EUR") === won.currency ? ` · <b>маржа ${Math.round(request.client_price - won.price)} ${esc(won.currency)}</b>` : ""}</div>` : ""}
            ${esc3.map((e) => `<div class="dp-raise" style="margin:4px 0">${{ esc_raise: "📈", esc_next: "⏩", esc_call: "☎️", esc_details: "⏰" }[e.type] || "•"} ${esc(e.text)}${e.type === "esc_call" && e.data?.call?.length ? `<br>${e.data.call.map((c) => `${esc(c.name)}${c.phone ? ` — <a href="tel:${esc(c.phone)}">${esc(c.phone)}</a>` : ""}`).join("<br>")}` : ""}</div>`).join("")}
            ${free.length && !won ? freeHtml(free) : ""}
            ${bids.length > 1 ? `<details class="dp-log"><summary>Усі відповіді (${bids.length})</summary>${answersHtml(bids)}</details>` : ""}
            ${false ? `<div class="dp-won">✅ <b>${esc(won.carrier_name)}</b> — ${esc(won.price)} ${esc(won.currency)}${r?.deal_id ? ` · <a href="deals.html?open=${encodeURIComponent(r.deal_id)}">угода →</a>` : ""}
                <div class="dp-hint">${won.details_at ? `🚛 авто й водія дано ${hm(won.details_at)}${won.truck_plate ? ` — ${esc(won.truck_plate)}` : ""}` : won.details_due ? `⏳ авто й водій — до ${hm(won.details_due)}${late ? " · <b style='color:#b91c1c'>час минув</b>" : ""}` : ""}</div></div>` : ""}
            ${reserve ? `<div class="dp-row">⏳ Резерв: <b>${esc(reserve.carrier_name)}</b> — ${esc(reserve.price)} ${esc(reserve.currency)} ${won ? `<button type="button" class="btn-answer" data-act="reserve"><i class='bx bx-transfer'></i> Передати резерву</button>` : ""}</div>` : ""}
            ${!won && priced.length ? `<div class="dp-bids"><div class="dp-sub">Підтвердити перевізника:</div>${priced
                .slice(0, 6)
                .map((b) => `<div class="dp-bid"><span>${esc(b.carrier_name)} — <b>${esc(b.price)} ${esc(b.currency)}</b>${b.accepted_offer ? ` <span class="dp-tag dp-tag-ok">✅ бере за нашою ціною</span>` : ` <span class="dp-tag">своя ціна</span>`}</span>
                    <button type="button" class="btn-answer" data-confirm="${b.id}"><i class='bx bx-check'></i> Підтвердити</button></div>`)
                .join("")}</div>` : ""}
            ${test && !won && !active ? `<div class="dp-actions"><button type="button" class="btn-answer" data-act="start"><i class='bx bx-play'></i> Запустити пошук (тест)</button></div>` : ""}
            ${test && active ? `<div class="dp-actions"><button type="button" class="btn-answer" data-act="stop"><i class='bx bx-stop'></i> Зупинити</button></div>` : ""}
            ${ev.length ? `<details class="dp-log"><summary>Технічний журнал (${ev.length})</summary>${ev.map((e) => `<div class="dp-ev"><span>${EV_ICON[e.type] || "•"}</span><span class="dp-ev-t">${time(e.at)}</span><span>${esc(test ? String(e.text).replace(/^Не доставлено: /, "У кабінет (без Telegram): ").replace(/надіслано 0 з (\d+)/, "у кабінет — $1") : e.text)}</span></div>`).join("")}</details>` : ""}`;
    }

    function sectionHtml(opts = {}) {
        slim = !!opts.slim;
        return `
        <div class="card-section dp-section" id="dispatchBox">
            <div class="card-section-title"><span><i class='bx ${slim ? "bx-group" : "bx-bolt-circle"}'></i> ${slim ? "Перевізники" : "Автопідбір перевізника"}</span></div>
            <div class="dp-body"><div class="dp-hint">Завантаження…</div></div>
            <div class="dp-msg" role="status" aria-live="polite"></div>
        </div>`;
    }

    function mount(r) {
        request = r;
        const el = box();
        if (!el) return;
        el.addEventListener("click", (e) => {
            const b = e.target.closest("[data-act],[data-confirm]");
            if (!b) return;
            if (b.dataset.confirm) {
                if (!confirm("Підтвердити цю ставку? Перевізнику прийде «Рейс ваш», іншим — «рейс закрито», створиться угода.")) return;
                return busy(b, async () => {
                    await api({ action: "confirm", bid_id: b.dataset.confirm });
                    flash("Перевізника підтверджено");
                    load();
                });
            }
            const act = b.dataset.act;
            if (act === "preview") return busy(b, () => preview(b));
            if (act === "start")
                return busy(b, async () => {
                    await api({ action: "start", request_id: request.id });
                    flash("Автопідбір запущено");
                    load();
                });
            if (act === "reserve") {
                if (!confirm("Передати рейс резервному перевізнику? Угода перепишеться на нього, йому прийде «Рейс ваш».")) return;
                return busy(b, async () => {
                    await api({ action: "reserve", request_id: request.id });
                    flash("Рейс передано резерву");
                    load();
                });
            }
            if (act === "stop")
                return busy(b, async () => {
                    await api({ action: "stop", request_id: request.id });
                    flash("Зупинено");
                    load();
                });
            if (act === "target") {
                const v = prompt(`Цільова ставка перевізнику (${run?.target_currency || "EUR"}). Порожньо — прибрати (тоді без автопідтвердження):`, run?.target_price || "");
                if (v === null) return;
                return busy(b, async () => {
                    await api({ action: "target", request_id: request.id, target_price: v, target_currency: run?.target_currency || "EUR" });
                    flash("Цільову ставку збережено");
                    load();
                });
            }
        });
        load();
        channel = client
            .channel(`dispatch-${r.id}`)
            .on("postgres_changes", { event: "*", schema: "public", table: "dispatch_runs", filter: `request_id=eq.${r.id}` }, () => load())
            .on("postgres_changes", { event: "INSERT", schema: "public", table: "dispatch_events", filter: `request_id=eq.${r.id}` }, () => load())
            .on("postgres_changes", { event: "UPDATE", schema: "public", table: "carrier_bids", filter: `request_id=eq.${r.id}` }, () => load())
            .subscribe();
    }

    function unmount() {
        request = null;
        run = null;
        if (channel) client.removeChannel(channel);
        channel = null;
    }

    // Стилі — тут же
    if (!document.getElementById("dp-style")) {
        const st = document.createElement("style");
        st.id = "dp-style";
        st.textContent = `
            .dp-section .card-section-title i{color:#c8a14a}
            .dp-answers{display:flex;flex-wrap:wrap;gap:6px 16px;font-size:13px}
            .dp-who{display:grid;gap:4px;margin:6px 0 4px;font-size:13px}
            .dp-steps{list-style:none;margin:8px 0 10px;padding:0;display:grid;gap:0}
            .dp-steps li{display:grid;grid-template-columns:28px 1fr;gap:10px;padding:6px 0;position:relative;font-size:14px}
            .dp-steps li:not(:last-child)::before{content:"";position:absolute;left:13px;top:30px;bottom:-6px;width:2px;background:#e2e8f0}
            .dp-steps li.done:not(:last-child)::before{background:#86efac}
            .dp-dot{width:28px;height:28px;border-radius:50%;display:grid;place-items:center;font-size:13px;font-weight:800;background:#f1f5f9;color:#64748b;position:relative;z-index:1}
            .dp-steps li.done .dp-dot{background:#16a34a;color:#fff}
            .dp-steps li.now .dp-dot{background:#c8a14a;color:#fff;box-shadow:0 0 0 4px rgba(200,161,74,.2)}
            .dp-steps li.bad .dp-dot{background:#dc2626;color:#fff}
            .dp-steps li:not(.done):not(.now):not(.bad) b{color:#94a3b8}
            html[data-theme="dark"] .dp-dot{background:#243142;color:#94a3b8}
            html[data-theme="dark"] .dp-steps li:not(:last-child)::before{background:#334155}
            .dp-sandbox{padding:6px 10px;border-radius:10px;background:#eef2ff;color:#3730a3;font-size:13px}
            html[data-theme="dark"] .dp-sandbox{background:#1e2447;color:#c7d2fe}
            .dp-free{display:grid;gap:4px;margin:8px 0;padding:8px 10px;border-radius:12px;background:rgba(16,185,129,.07);border:1px solid rgba(16,185,129,.25);font-size:13px}
            .dp-off{opacity:.6}
            .dp-who-row{display:flex;flex-wrap:wrap;align-items:center;gap:6px 12px;padding:6px 10px;border:1px solid rgba(148,163,184,.3);border-radius:10px}
            .dp-st{color:#64748b}.dp-st.ok{color:#146c43}.dp-st.no{color:#a12828}
            html[data-theme="dark"] .dp-st.ok{color:#7fd8a8} html[data-theme="dark"] .dp-st.no{color:#f3a1a1}
            .dp-raise{padding:8px 12px;border-radius:10px;background:#fff7e6;color:#8a5a00;border:1px solid #f3d9a4;font-size:13px}
            html[data-theme="dark"] .dp-raise{background:#33270f;color:#f0cd78;border-color:#5b4417}
            .dp-tag-ok{background:#e7f7ee!important;color:#146c43!important}
            html[data-theme="dark"] .dp-tag-ok{background:#143326!important;color:#7fd8a8!important}
            .dp-row{margin:4px 0;font-size:14px;display:flex;gap:8px;align-items:baseline;flex-wrap:wrap}
            .dp-hint{font-size:12px;color:#6b7280}
            .dp-status{font-weight:700;font-size:13px;padding:2px 9px;border-radius:9px;background:#f1f5f9}
            .dp-info{background:#e0ecff;color:#0b4fb3}.dp-ok{background:#dcfce7;color:#166534}.dp-warn{background:#fef3c7;color:#92400e}
            .dp-bad{background:#fee2e2;color:#b91c1c}.dp-muted{background:#f1f5f9;color:#475569}
            .dp-won{margin:8px 0;padding:8px 10px;border-radius:10px;background:#f0fdf4;border:1px solid #bbf7d0;font-size:14px}
            .dp-bids{margin:8px 0;display:grid;gap:4px}.dp-sub{font-size:12px;font-weight:700;color:#475569;margin:6px 0 2px}
            .dp-bid{display:flex;justify-content:space-between;align-items:center;gap:8px;font-size:14px}
            .dp-tag{font-size:11px;background:#fef3c7;color:#92400e;border-radius:6px;padding:0 6px}
            .dp-actions{display:flex;gap:6px;flex-wrap:wrap;margin-top:8px}
            .dp-table{width:100%;border-collapse:collapse;font-size:13px;margin-top:4px}.dp-table td{padding:4px 6px;border-bottom:1px solid #eef1f5;vertical-align:top}
            .dp-table tr.off{opacity:.55}
            .dp-log{margin-top:8px;font-size:13px}.dp-log summary{cursor:pointer;color:#1d5bd8;font-weight:600}
            .dp-ev{display:grid;grid-template-columns:20px 92px 1fr;gap:6px;padding:3px 0;border-bottom:1px dashed #eef1f5}.dp-ev-t{color:#6b7280;font-size:12px}
            .dp-msg{font-size:13px;color:#166534;min-height:16px}.dp-msg.bad{color:#b91c1c}`;
        document.head.appendChild(st);
    }

    window.furaDispatch = { sectionHtml, mount, unmount };
})();

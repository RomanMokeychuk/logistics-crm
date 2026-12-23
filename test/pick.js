/* ================================================================= *
 * FURA — «⚡ Підібрати» в картці запиту (ТЕСТ)                           *
 *                                                                    *
 * Один список перевізників під запит:                                *
 *   1. Радар: яка машина, де й коли буде вільна (той самий прогноз,   *
 *      що на сторінці «Радар»: ~500 км/добу, 2 робочі дні на          *
 *      розвантаження, вихідні, кордони поза ЄС, кілька варіантів      *
 *      «куди їде» з імовірністю).                                    *
 *   2. Оцінка перевізника: досвід на напрямку (митні дані), угоди з   *
 *      нами, відповіді на запити, ціна, відгуки. Приховані з підбору  *
 *      й «не працює / шахрай» — не показуємо.                          *
 *   Показуємо всіх, хто підходить (без обмеження в 10), найкращі зверху.
 *   3. Нижче — ті, хто возить цей напрямок за митною історією, але    *
 *      зараз не в «Черзі» (може стояти вдома без вантажу).            *
 * «Запросити ставку» — перевізник іде в мій Блокнот під цей запит    *
 * (my_requests: туди логіст і пише ставку під час обдзвону — одна     *
 * база ставок) + чат у Viber з готовим текстом без клієнта й ціни.    *
 * Ліміт особистого Viber (20 за 15 хв, 100 на добу) — той самий.       *
 * Ядро прогнозу — request-match.js (window.furaQueueMatch.lib).       *
 * ================================================================= */
(function () {
    const client = typeof sbClient !== "undefined" ? sbClient : null;
    if (!client) return;
    const DAY = 86400000;
    const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#039;" })[c]);
    const L = () => window.furaQueueMatch?.lib;

    /* ---------- Напрямок запиту ---------- */
    function laneOf(r) {
        const lib = L();
        const load = lib.canon(r.load_country), unload = lib.canon(r.unload_country);
        if (load && unload && !lib.isUA(load) && lib.isUA(unload)) return { dir: "Імпорт", country: load, load, unload };
        if (load && unload && lib.isUA(load) && !lib.isUA(unload)) return { dir: "Експорт", country: unload, load, unload };
        return null;
    }
    function buttonHtml(r) {
        if (!window.furaQueueMatch || !laneOf(r)) return "";
        return `<button type="button" class="btn-match btn-pick" data-pick-open="${esc(r.id)}" title="Один список: машини, які будуть вільні під цей запит (Радар), з оцінкою перевізника, і ті, хто возить цей напрямок">⚡ Підібрати</button>`;
    }

    /* ---------- Дані ---------- */
    async function pageAll(build, max = 24000, par = 4) {
        const out = [];
        for (let from = 0; from < max; from += 1000 * par) {
            const parts = await Promise.all(Array.from({ length: par }, (_, i) => from + i * 1000).filter((f) => f < max)
                .map((f) => build().range(f, f + 999).then(({ data, error }) => { if (error) throw error; return data || []; })));
            parts.forEach((d) => out.push(...d));
            if (parts.some((d) => d.length < 1000)) return { rows: out, cut: false };
        }
        return { rows: out, cut: true };
    }
    async function inChunks(list, size, fn) {
        const parts = [];
        for (let i = 0; i < list.length; i += size) parts.push(list.slice(i, i + size));
        const out = [];
        for (let i = 0; i < parts.length; i += 4) (await Promise.all(parts.slice(i, i + 4).map(fn))).forEach((x) => out.push(...(x || [])));
        return out;
    }
    const forms = (codes) => [...new Set(codes.flatMap((c) => [c, c.padStart(8, "0")]))];
    const COLS = "tractor, trailer, checkpoint, country, qtype, carrier, edrpou, trailer_body, trailer_model, ua, entry_at";

    async function loadAll(r, lane, status) {
        const lib = L();
        const exits = lib.EXITS[lane.country] || [];
        const { data: sync } = await client.from("echerha_sync").select("sync_id, synced_at").eq("id", 1).maybeSingle();
        // імпорт: машина ще «там» (до 2 тижнів після виїзду); експорт: встигла повернутись (до 5 тижнів)
        const since = new Date(Date.now() - (lane.dir === "Імпорт" ? 14 : 35) * DAY).toISOString();
        const ex = (q) => (exits.length ? q.or(exits.map((x) => `country.ilike.*${x}*`).join(",")) : q).not("edrpou", "is", null);
        status("Читаю «Чергу» і машини, що проїхали кордон…");
        const [queue, passed, laneRoutes] = await Promise.all([
            pageAll(() => { const q = ex(client.from("echerha_queue").select(COLS)); return (sync?.sync_id ? q.eq("sync_id", sync.sync_id) : q).order("id"); }),
            pageAll(() => ex(client.from("echerha_passed").select(COLS + ", passed_at")).gte("passed_at", since).order("passed_at", { ascending: false }).order("id")).catch(() => ({ rows: [], cut: false })),
            pageAll(() => client.from("carrier_routes").select("edrpou, records, trucks").eq("direction", lane.dir).eq("country", lane.country).order("records", { ascending: false }).order("id"), 6000),
        ]);
        // один тягач — один запис (черга, потім найсвіжіший виїзд)
        const seen = new Set();
        const trucks = [...queue.rows, ...passed.rows].filter((t) => { const k = lib.normPlate(t.tractor); if (!k || seen.has(k)) return false; seen.add(k); return true; });
        const laneMap = new Map();
        laneRoutes.rows.forEach((x) => { const k = lib.keyCode(x.edrpou); laneMap.set(k, (laneMap.get(k) || 0) + (x.records || 0)); });
        const codes = [...new Set([...trucks.map((t) => lib.keyCode(t.edrpou)), ...laneMap.keys()].filter(Boolean))];
        status(`Машин: ${trucks.length}. Читаю митні дані й картки ${codes.length} перевізників…`);
        const F = forms(codes);
        const [routes, carriers] = await Promise.all([
            inChunks(F, 300, async (part) => (await pageAll(() => client.from("carrier_routes").select("edrpou, country, records, border, borders, cities, plates").eq("direction", "Експорт").in("edrpou", part).order("id"), 30000, 1)).rows),
            inChunks(F, 300, async (part) => (await pageAll(() => client.from("carriers")
                .select("id, name, edrpou, phone_1, phone_2, contact_person_1, contact_person_2, destinations, trailer_type, tg_chat_id, rating, match_hidden_reason, match_hidden_until").in("edrpou", part).order("id"), 6000, 1)).rows),
        ]);
        const ids = carriers.map((c) => String(c.id));
        const half = new Date(Date.now() - 180 * DAY).toISOString(), d60 = new Date(Date.now() - 60 * DAY).toISOString();
        status("Читаю угоди, відгуки й ставки перевізників…");
        const [deals, feedback, bids, mine] = await Promise.all([
            pageAll(() => client.from("deals").select("carrier_id, carrier_edrpou").order("id"), 20000, 2).then((x) => x.rows, () => []),
            inChunks(ids, 150, async (part) => (await client.from("carrier_feedback").select("carrier_id, outcome, created_at").in("carrier_id", part).gte("created_at", d60)).data || []),
            inChunks(ids, 150, async (part) => (await client.from("carrier_bids").select("carrier_id, request_id, status, price, currency, created_at").in("carrier_id", part).gte("created_at", half)).data || []),
            client.from("my_requests").select("id, carriers").eq("request_id", r.id).then((x) => x.data || [], () => []),
        ]);
        // ціни: ставки на тому ж напрямку (країна завантаження + розвантаження)
        const reqIds = [...new Set(bids.filter((b) => Number(b.price) > 0).map((b) => String(b.request_id)))];
        const reqs = await inChunks(reqIds, 150, async (part) => (await client.from("requests").select("id, load_country, unload_country").in("id", part)).data || []);
        const sameLane = new Set(reqs.filter((q) => lib.canon(q.load_country) === lane.load && lib.canon(q.unload_country) === lane.unload).map((q) => String(q.id)));
        return { trucks, laneMap, routes, carriers, deals, feedback, bids, sameLane, mine, sync, cut: queue.cut || passed.cut };
    }

    /* ---------- Радар: чи зможе ця машина взяти наш вантаж (0…1) ----------
     * Ті самі правила, що в автопідборі (bot/fura-dispatch.ts → radarTruck). */
    function radarTruck(t, routes, destinations, r, lane, planCache, trial = false) {
        const lib = L();
        const want = [...new Set(String(r.transport_type || "").split(/[;,]/).map((x) => x.trim().toUpperCase()).flatMap((x) => lib.BODY[x] || []))];
        const body = String(t.trailer_body || "").trim().toLowerCase();
        const unknownBody = /^(|інше|невідомо|—|-)$/.test(body);
        if (want.length && !unknownBody && !want.some((w) => body.includes(w))) return null;
        let f = null;
        try { f = lib.tripForecast(t, routes, destinations); } catch (_) { f = null; }
        if (!f) return null;
        const add = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
        const today = lib.dayStart(new Date());
        const at = (v) => new Date(`${String(v).slice(0, 10)}T00:00:00`);
        let from = r.desired_date ? at(r.desired_date) : today;
        let to = r.desired_date_to ? at(r.desired_date_to) : r.desired_date ? from : add(from, 3);
        if (from < today) from = today;
        if (to < from) to = from;
        const diff = (a, b) => Math.round((a - b) / DAY);
        const loadCity = lib.simple(String(r.load_address || "").split(/[,(]/)[0]);
        let fit = 0, best = null;
        for (const o of f.probs || []) {
            const pk = `${t.checkpoint}|${t.country}|${String(t.passed_at || t.entry_at).slice(0, 10)}|${o.country}`;
            if (!planCache.has(pk)) planCache.set(pk, lib.tripPlan(t, o.country));
            const plan = planCache.get(pk);
            if (!plan) continue;
            // У пробному режимі запізнення знижує пріоритет, але не обнуляє прогноз.
            const delayWeight = days => trial ? 0.4 / (1 + 0.25 * (days - 1)) : (days === 1 ? 0.4 : 0);
            let x = 0, ready, km = 0, city = null;
            if (lane.dir === "Експорт") {
                // повертається й розвантажується в Україні; давно вільна — мабуть, уже взяла вантаж
                ready = plan.free;
                const late = diff(ready, to), idle = diff(from, ready);
                x = late > 0 ? delayWeight(late) : idle <= 3 ? 1 : idle <= 10 ? 1 - (idle - 3) * 0.1 : 0;
            } else {
                const dist = o.country === lane.load ? 0 : lib.distKm(lib.COORD[o.country], lib.COORD[lane.load]);
                if (dist === null || dist > 900) continue;
                km = dist;
                const extra = Math.ceil(km / 500);
                ready = add(plan.freeThere, extra);
                const left = add(plan.depart, extra); // далі, мабуть, уже їде додому
                const late = diff(ready, to), gone = diff(from, left);
                x = late > 0 ? delayWeight(late) : gone <= 0 ? 1 : gone === 1 ? 0.5 : 0;
                x *= km === 0 ? 1 : km < 450 ? 0.7 : 0.4;
                if (f.empty) x *= 0.5; // порожня зазвичай уже їде під домовлений вантаж
                if (km === 0 && loadCity.length >= 4) city = (o.cities || []).find((c) => { const sc = lib.simple(c); return sc.length >= 4 && (sc.includes(loadCity) || loadCity.includes(sc)); }) || null;
                if (city) x = Math.min(1, x * 1.15);
            }
            const v = x * o.p;
            fit += v;
            if (v > 0 && (!best || v > best.v)) best = { v, o, ready, km, city };
        }
        if (!best) return null;
        if (unknownBody && want.length) fit *= 0.8;
        fit = Math.min(1, fit);
        const where = lane.dir === "Експорт"
            ? `повертається з країни «${lib.nice(best.o.country)}», вільна в Україні ~${lib.fmtDay(best.ready)}`
            : `розвантаження: ${lib.nice(best.o.country)}${best.city ? `, ${best.city}` : ""}${best.km ? ` (~${Math.round(best.km / 50) * 50} км до завантаження)` : ""}, вільна ~${lib.fmtDay(best.ready)}`;
        return { fit, t, f, where, ready: best.ready, unknownBody, country: lib.nice(best.o.country), city: best.city };
    }

    /* ---------- Оцінка перевізника ---------- */
    function score(D, r, lane, trial = false) {
        const lib = L(), K = lib.keyCode;
        const byCode = new Map(D.carriers.map((c) => [K(c.edrpou), c]));
        const routesBy = new Map();
        D.routes.forEach((x) => { const k = K(x.edrpou); (routesBy.get(k) || routesBy.set(k, []).get(k)).push(x); });
        const dealsBy = new Map();
        D.deals.forEach((d) => { const k = d.carrier_id ? "id:" + d.carrier_id : d.carrier_edrpou ? "code:" + K(d.carrier_edrpou) : ""; if (k) dealsBy.set(k, (dealsBy.get(k) || 0) + 1); });
        const fbBy = new Map();
        D.feedback.forEach((x) => { const k = String(x.carrier_id); (fbBy.get(k) || fbBy.set(k, []).get(k)).push(x); });
        const bidsBy = new Map();
        D.bids.forEach((x) => { const k = String(x.carrier_id); (bidsBy.get(k) || bidsBy.set(k, []).get(k)).push(x); });
        const eur = (b) => (b.currency === "EUR" ? Number(b.price) : null);
        const lanePrices = D.bids.filter((b) => D.sameLane.has(String(b.request_id)) && eur(b) > 0).map(eur).sort((a, b) => a - b);
        const median = lanePrices.length >= 4 ? lanePrices[Math.floor(lanePrices.length / 2)] : null;
        const mineBy = new Map();
        D.mine.forEach((row) => (row.carriers || []).forEach((c) => { if (c.id) mineBy.set(String(c.id), c); if (c.edrpou) mineBy.set("code:" + K(c.edrpou), c); }));
        const now = Date.now();

        // Радар: найкраща машина кожного перевізника
        const plan = new Map();
        const hits = new Map(), variants = new Map();
        for (const t of D.trucks) {
            const k = K(t.edrpou);
            if (!k) continue;
            const h = radarTruck(t, routesBy.get(k) || [], byCode.get(k)?.destinations || "", r, lane, plan, trial);
            if (!h || (!trial && h.fit < 0.1)) continue;
            if (trial) {
                if (!variants.has(k)) variants.set(k, []);
                variants.get(k).push(h);
            }
            const prev = hits.get(k);
            if (!prev) hits.set(k, { ...h, trucks: 1 });
            else hits.set(k, h.fit > prev.fit ? { ...h, trucks: prev.trucks + 1 } : { ...prev, trucks: prev.trucks + 1 });
        }

        const hidden = [];
        const list = [];
        const codes = new Set([...hits.keys(), ...D.laneMap.keys()]);
        for (const k of codes) {
            const c = byCode.get(k) || null;
            const h = hits.get(k) || null;
            const name = c?.name || h?.t.carrier || "";
            const why = [], minus = [];
            let s = 0;
            if (h) { s += h.fit * 45 + Math.min(6, (h.trucks - 1) * 2); }
            // досвід на напрямку (митні дані)
            const recs = D.laneMap.get(k) || 0;
            if (recs) { s += recs >= 20 ? 15 : recs >= 5 ? 10 : 5; why.push(`возить ${lane.dir === "Імпорт" ? "з країни" : "в країну"} «${lib.nice(lane.country)}»: ${recs} ${recs === 1 ? "рейс" : recs < 5 ? "рейси" : "рейсів"} за митними даними`); }
            if (c) {
                if (c.match_hidden_until && new Date(c.match_hidden_until) > now) { hidden.push({ name, why: c.match_hidden_reason || "прихований з підбору" }); continue; }
                const fb = fbBy.get(String(c.id)) || [];
                const has = (re, days) => fb.filter((x) => re.test(String(x.outcome)) && now - new Date(x.created_at) < days * DAY).length;
                if (has(/шахра/i, 60) || has(/не працює/i, 30) || fb.filter((x) => lib.BAD_OUTCOMES.test(x.outcome || "")).length >= 2) {
                    hidden.push({ name, why: has(/шахра/i, 60) ? "відгук «шахрай»" : has(/не працює/i, 30) ? "відгук «Зараз не працює»" : "кілька негативних відгуків за 60 днів" });
                    continue;
                }
                if (has(/немає вільних/i, 2)) { s -= 10; minus.push("днями не мав вільних машин"); }
                if (has(/дорого/i, 30)) { s -= 4; minus.push("нещодавно був дорогий"); }
                const dn = (dealsBy.get("id:" + c.id) || 0) + (dealsBy.get("code:" + k) || 0);
                if (dn) { s += dn >= 3 ? 12 : 8; why.push(`угод з нами: ${dn}`); }
                const bb = bidsBy.get(String(c.id)) || [];
                const answered = bb.filter((b) => b.status !== "asked").length;
                if (bb.length >= 2 && answered / bb.length >= 0.5) { s += 6; why.push(`відповідає на запити: ${answered} з ${bb.length}`); }
                else if (bb.length >= 3 && !answered) { s -= 8; minus.push(`не відповів на ${bb.length} запити`); }
                if (median) {
                    const own = bb.filter((b) => D.sameLane.has(String(b.request_id)) && eur(b) > 0).map(eur);
                    if (own.length) {
                        const avg = own.reduce((a, b) => a + b, 0) / own.length, d = (avg - median) / median;
                        if (d <= -0.05) { s += 5; why.push(`ставки на напрямку нижчі за середні (~${Math.round(avg)} € проти ${Math.round(median)} €)`); }
                        else if (d >= 0.1) { s -= 4; minus.push(`ставки вищі за середні (~${Math.round(avg)} € проти ${Math.round(median)} €)`); }
                    }
                }
                if (c.tg_chat_id) s += 3;
                if (Number(c.rating) > 0) s += Math.min(4, Number(c.rating));
            }
            const phones = c ? [[c.contact_person_1, c.phone_1], [c.contact_person_2, c.phone_2]]
                .flatMap(([who, ph]) => String(ph || "").split(/[,;]/).map((one) => [who || "", lib.phoneD(one)])).filter(([, d]) => d) : [];
            const asked = (c && mineBy.get(String(c.id))) || mineBy.get("code:" + k) || null;
            list.push({ k, c, h, variants: variants.get(k), name, why, minus, score: Math.round(s), phones, asked });
        }
        const radar = list.filter((x) => x.h).sort((a, b) => b.score - a.score);
        const history = list.filter((x) => !x.h && D.laneMap.get(x.k)).sort((a, b) => b.score - a.score);
        return { radar, history, hidden };
    }

    /* ---------- Вікно ---------- */
    let overlay = null, cur = null;
    function ensure() {
        if (overlay) return overlay;
        overlay = document.createElement("div");
        overlay.className = "modal-overlay pk-overlay";
        overlay.innerHTML = `<div class="modal pk-modal" role="dialog" aria-modal="true" aria-labelledby="pkTitle">
            <div class="pk-head"><div><h2 id="pkTitle">⚡ Підібрати перевізника</h2><div class="pk-sub" id="pkSub"></div></div>
                <button type="button" class="pk-close" data-pk="close" title="Закрити"><i class="bx bx-x"></i></button></div>
            <div id="pkModes" hidden></div>
            <div class="pk-body" id="pkBody"></div>
            <div class="pk-foot"><span id="pkLimit"></span><span class="pk-hint">Текст перевізнику — без клієнта й ціни. Перевізник іде у ваш 📒 Блокнот під цей запит — туди й впишіть ставку.</span></div>
        </div>`;
        document.body.appendChild(overlay);
        overlay.addEventListener("click", onClick);
        document.addEventListener("keydown", (e) => { if (e.key === "Escape" && overlay.classList.contains("active")) close(); });
        return overlay;
    }
    function close() { overlay?.classList.remove("active"); }
    const limitText = () => { const s = window.furaViberLimit?.state(); return s ? (s.ok ? "Viber: " + s.text : s.text) : ""; };

    async function open(id) {
        const r = (typeof requestsCache !== "undefined" ? requestsCache : []).find((x) => String(x.id) === String(id));
        if (saving || !r || !L()) return;
        const lane = laneOf(r);
        if (!lane) return;
        ensure();
        const lib = L();
        const dates = r.desired_date ? lib.fmtDay(new Date(r.desired_date + "T00:00:00")) + (r.desired_date_to && r.desired_date_to !== r.desired_date ? "–" + lib.fmtDay(new Date(r.desired_date_to + "T00:00:00")) : "") : "дата не вказана — беру 3 дні від сьогодні";
        overlay.querySelector("#pkSub").textContent = `${lane.dir} · ${lib.nice(lane.load)}${r.load_address ? " (" + r.load_address + ")" : ""} → ${lib.nice(lane.unload)}${r.unload_address ? " (" + r.unload_address + ")" : ""} · завантаження ${dates}${r.transport_type ? " · " + r.transport_type : ""}`;
        overlay.querySelector("#pkLimit").textContent = limitText();
        const body = overlay.querySelector("#pkBody");
        const state = cur = { r, lane, open: new Set(), trial: false, filter: "all", limit: 20 };
        overlay.querySelector("#pkModes").hidden = true;
        body.scrollTop = 0;
        const status = (t) => { if (state !== cur) return; body.innerHTML = `<div class="pk-wait"><i class="bx bx-loader-alt bx-spin"></i> ${esc(t)}</div>`; };
        overlay.classList.add("active");

        const t0 = Date.now();
        try {
            const D = await loadAll(r, lane, status);
            status("Рахую прогноз Радара…");
            await new Promise((ok) => setTimeout(ok, 30));
            if (state !== cur) return;
            cur.res = cur.classic = score(D, r, lane);
            cur.D = D;
            cur.ms = Date.now() - t0;
            render();
        } catch (err) {
            if (state !== cur) return;
            body.innerHTML = `<div class="pk-err">Не вдалося підібрати: ${esc(err.message || err)}</div>`;
        }
    }

    function contactView(x) {
        const c = x.c;
        const name = window.furaCarrierPopup?.link && (c?.id || x.k)
            ? window.furaCarrierPopup.link(x.name || x.k, { id: c?.id, code: x.k, name: x.name })
            : esc(x.name || x.k);
        let act;
        if (x.asked) act = `<span class="pk-done">${x.asked.price ? `📒 Ставка ${esc(x.asked.price)}` : "📒 У Блокноті"}</span>`;
        else if (!c) act = `<span class="pk-muted">додайте в «Перевізники»</span>`;
        else if (!x.phones.length) act = `<span class="pk-muted">немає телефону</span>`;
        else act = x.phones.slice(0, 2).map(([who, d], j) => `<button type="button" class="btn btn-primary pk-ask" data-pk-ask="${esc(x.k)}" data-pk-ph="${esc(d)}" data-pk-who="${esc(who)}" title="${esc((who ? who + " " : "") + "+" + d)}">${j ? "Інший номер" : "Запросити ставку"}</button>`).join("");
        return { name, act };
    }

    function row(x, i, kind) {
        const lib = L();
        const c = x.c, h = x.h;
        const { name, act } = contactView(x);
        const truck = h ? `${esc(h.t.tractor)}${h.t.trailer ? " / " + esc(h.t.trailer) : ""} · ${esc(h.t.trailer_body || "кузов невідомий")} · ${h.t.passed_at ? "проїхав " + esc(lib.cpShort(h.t.checkpoint)) + " " + lib.fmtDT(new Date(h.t.passed_at)) : "у черзі: " + esc(lib.cpShort(h.t.checkpoint))}${/порожн/i.test(h.t.qtype || "") ? " · порожня" : ""}` : "";
        const chips = [
            h ? `<span class="pk-chip ${h.fit >= 0.6 ? "good" : h.fit >= 0.3 ? "mid" : ""}">збіг ${Math.round(h.fit * 100)}%</span>` : "",
            h && h.trucks > 1 ? `<span class="pk-chip">ще машин: ${h.trucks - 1}</span>` : "",
            c?.tg_chat_id ? `<span class="pk-chip">Telegram</span>` : "",
            !c ? `<span class="pk-chip bad">немає в базі FURA</span>` : "",
        ].join("");
        const more = cur.open.has(x.k);
        const lines = [h ? `🛰 ${esc(h.where)}` : "", ...x.why.map((w) => "✓ " + esc(w)), ...x.minus.map((w) => "− " + esc(w))].filter(Boolean);
        return `<div class="pk-row${x.asked ? " pk-asked" : ""}">
            <div class="pk-n">${i + 1}</div>
            <div class="pk-main">
                <div class="pk-name">${name} ${chips}</div>
                ${truck ? `<div class="pk-truck">${truck}</div>` : ""}
                <div class="pk-why">${lines.slice(0, more ? 99 : 2).join("<br>")}${lines.length > 2 ? ` <button type="button" class="pk-more" data-pk-more="${esc(x.k)}">${more ? "менше" : "чому ще"}</button>` : ""}</div>
            </div>
            <div class="pk-side"><div class="pk-score" title="Бали: Радар до 51, досвід на напрямку до 15, угоди до 12, відповіді й ціна ±, відгуки −">${x.score}</div>${act}</div>
        </div>`;
    }

    let saving = false;
    function renderTrial() {
        const { res, r, lane, D, filter, limit } = cur;
        const lib = L(), today = lib.dayStart(new Date());
        const end = new Date(String(r.desired_date_to || r.desired_date || "").slice(0,10) + "T00:00:00");
        const expired = end < today;
        const start = new Date(String(r.desired_date || "").slice(0,10) + "T00:00:00");
        const needsCheck = h => expired || !Number.isFinite(+end) || h.ready > end ||
            h.ready < today || h.unknownBody || h.fit < 0.1;
        const priority = x => !x.h ? 2 : needsCheck(x.h) ? 1 : 0;
        const groups = [[],[],[]];
        for (const x of res.radar) groups[priority(x)].push(x);
        groups[2] = res.history;
        const all = groups.flat();
        const tabs = [
            ["all","Усі",all], ["date","За датою",groups[0]], ["check","Уточнити",groups[1]],
            ["history","За історією",groups[2]], ["phone","Є номер",all.filter(x=>x.phones.length && !x.asked)],
            ["book","У Блокноті",all.filter(x=>x.asked)]
        ];
        const shown = tabs.find(t=>t[0]===filter)[2];
        const sync = new Date(D.sync?.synced_at || NaN);
        const warn = [
            expired ? "Вікно завантаження минуло. Пошук від сьогодні, уточніть нову дату." : "",
            !Number.isFinite(+sync) ? "Час оновлення черги невідомий." :
                Date.now()-sync > 21600000 ? "Застарілі дані черги від " + lib.fmtDT(sync) : "",
            D.cut ? "Завантажено лише частину даних." : ""
        ].filter(Boolean);
        function estimate(h) {
            const hint = h.ready > end ? " · пізніше вікна" : h.ready < today ? " · дата минула" :
                h.ready < start ? " · до завантаження" : "";
            const place = lane.dir === "Імпорт" ? h.country : "Україна";
            return esc(place + " · ≈ " + lib.fmtDay(h.ready) + hint + (h.unknownBody ? " · уточнити кузов" : ""));
        }
        function vehicle(h) {
            const t = h.t;
            return esc([t.tractor,t.trailer,t.trailer_body].filter(Boolean).join(" / "));
        }
        function card(x) {
            const h = x.h, group = priority(x);
            const badge = ["За датою","Уточнити","Історія"][group];
            const details = h ? x.variants.slice().sort((a,b)=>b.fit-a.fit).map(v=>
                `<div class="pv-truck"><b>${vehicle(v)}</b> · ${estimate(v)}<br>${esc(lib.cpShort(v.t.checkpoint))}
                ${v.t.passed_at ? " · проїхав " + esc(lib.fmtDT(new Date(v.t.passed_at))) : " · у черзі"}</div>`).join("") : "";
            const {name,act} = contactView(x);
            return `<article class="pk-row pv-card">
                <div class="pk-main">
                  <div class="pk-name">${name} <span class="pk-chip ${group===0?"good":group===1?"mid":""}">${badge}</span></div>
                  <div class="pk-truck">${h ? estimate(h) + " · " + vehicle(h) : "Є рейси на напрямку · без прогнозу машини"}</div>
                  <details><summary>${h ? "Авто ("+x.variants.length+") · " : ""}Чому ${x.score} балів?</summary>
                  <div class="pk-why">Бали для сортування, не ймовірність. Радар враховує напрямок, строк і кузов. Додатково враховано історію, відгуки, рейтинг і контакти.
                  ${h ? "<br>Радар і додаткові авто: " + Math.round(h.fit*45+Math.min(6,(h.trucks-1)*2)) + " з 51" : ""}
                  ${[...x.why,...x.minus].map(w=>"<br>"+esc(w)).join("")}${details}</div></details>
                </div>
                <div class="pk-side"><b>${x.score} б.</b>${act}</div>
            </article>`;
        }
        overlay.querySelector("#pkBody").innerHTML = `
          ${warn.length ? '<div class="pk-warn">'+esc(warn.join(" "))+'</div>' : ""}
          <div class="pk-why">Орієнтовне звільнення за даними Радара. Місце, час подачі й наявність авто уточніть у перевізника.</div>
          <div class="pv-tabs">${tabs.map(([id,s,items])=>`<button type="button" data-pk-filter="${id}" aria-pressed="${filter===id}">${s} · ${items.length}</button>`).join("")}</div>
          ${shown.slice(0,limit).map(card).join("") || '<div class="pk-empty">За цим фільтром немає перевізників. Перегляньте «Усі».</div>'}
          ${shown.length>limit ? `<button type="button" data-pk-next>Показати ще · ${limit} з ${shown.length}</button>` : ""}
          <div class="pk-note">Переглянуто авто: ${D.trucks.length} · Приховано за правилами FURA: ${res.hidden.length}</div>`;
    }

    function render() {
        const modes = overlay.querySelector("#pkModes");
        modes.hidden = false;
        modes.innerHTML = [ "Класичний", "Підбір 2.0" ].map((s,i) =>
            `<button type="button" data-mode="${i}" aria-pressed="${Boolean(i) === cur.trial}">${s}</button>`).join("");
        if (cur.trial) return renderTrial();
        const { res, D, lane } = cur;
        const lib = L();
        const top = res.radar, hist = res.history; // усі, без обмеження — найкращі зверху
        const stale = D.sync?.synced_at && Date.now() - new Date(D.sync.synced_at) > 6 * 3600000;
        overlay.querySelector("#pkBody").innerHTML = `
            ${stale ? `<div class="pk-warn">⚠ «Черга» не оновлювалась з ${lib.fmtDT(new Date(D.sync.synced_at))} — дати можуть бути неточні.</div>` : ""}
            <div class="pk-sec"><b>Будуть вільні під цей запит</b> <small>прогноз Радара · ${res.radar.length} перевізників, найкращі зверху</small></div>
            ${top.length ? top.map((x, i) => row(x, i)).join("") : `<div class="pk-empty">Радар не бачить машин, які встигнуть до дати завантаження. ${lane.dir === "Імпорт" ? "Спробуйте ширші дати або перевізників з історії нижче." : "Перевізники з історії — нижче."}</div>`}
            <div class="pk-sec"><b>Возять цей напрямок</b> <small>митна історія, зараз не в «Черзі» — може стояти вдома без вантажу · ${res.history.length}</small></div>
            ${hist.length ? hist.map((x, i) => row(x, i)).join("") : `<div class="pk-empty">Немає перевізників з митною історією на цьому напрямку.</div>`}
            ${res.hidden.length ? `<details class="pk-hidden"><summary>Не показано: ${res.hidden.length}</summary>${res.hidden.map((h) => `<div>${esc(h.name)} — ${esc(h.why)}</div>`).join("")}</details>` : ""}
            <div class="pk-note">Машин переглянуто: ${D.trucks.length}${D.cut ? " (не всі — дуже багато, обрізано)" : ""} · ${Math.round(cur.ms / 100) / 10} с. Прогноз — як на «Радарі»: ~500 км на добу, 2 робочі дні на розвантаження, вихідні, кордони поза ЄС.</div>`;
    }

    // Мій запис Блокнота під цей запит (створюємо, якщо ще немає — як робить сам Блокнот)
    async function notebookRow(q, uid) {
        const { data: got } = await client.from("my_requests").select("id, carriers").eq("request_id", q.id).eq("user_id", uid).limit(1);
        if (got && got[0]) return got[0];
        const lib = L();
        const d = (v) => (v ? String(v).slice(0, 10).split("-").reverse().join(".") : "");
        const when = q.desired_date ? `${d(q.desired_date)}${q.desired_date_to ? " – " + d(q.desired_date_to) : ""}` : "";
        const { data, error } = await client.from("my_requests").insert({
            request_id: q.id,
            direction: [lib.nice(q.load_country), lib.nice(q.unload_country)].filter(Boolean).join(" - ") || null,
            addresses: [q.load_address || lib.nice(q.load_country), q.unload_address || lib.nice(q.unload_country)].filter(Boolean).join(" - ") || null,
            cargo: [q.cargo, q.weight ? `${q.weight}${/т|t|кг/i.test(q.weight) ? "" : " т"}` : ""].filter(Boolean).join(", ") || null,
            truck: q.transport_type || null,
            comment: [when, q.request_type].filter(Boolean).join(" · ") || null,
            status: "Актуальне",
            carriers: [],
        }).select("id, carriers").single();
        if (error) throw error;
        return data;
    }

    async function ask(btn) {
        const x = [...cur.res.radar, ...cur.res.history].find((y) => y.k === btn.dataset.pkAsk);
        if (saving || !x || !x.c || x.asked) return;
        const lim = window.furaViberLimit?.state();
        if (lim && !lim.ok) { overlay.querySelector("#pkLimit").textContent = lim.text; return; }
        const lib = L();
        saving = true;
        btn.disabled = true;
        try {
            const { data: auth } = await client.auth.getUser();
            const uid = auth?.user?.id;
            if (!uid) throw new Error("не вдалося визначити користувача");
            const row = await notebookRow(cur.r, uid);
            const now = new Date().toISOString();
            const note = ("⚡ " + (x.h ? `Радар: ${x.h.where}` : "возить цей напрямок (митна історія)")).slice(0, 300);
            const contacts = [[x.c.contact_person_1, x.c.phone_1], [x.c.contact_person_2, x.c.phone_2]].filter(([n, p]) => n || p).map(([n, p]) => ({ name: n || "", phone: p || "" }));
            const entry = { id: x.c.id, name: x.c.name || x.name || x.k, edrpou: String(x.c.edrpou || x.k), price: "", note, contacts, added: now, at: now };
            const list = [...(row.carriers || []).filter((c) => String(c.id) !== String(x.c.id)), entry];
            const { error } = await client.from("my_requests").update({ carriers: list }).eq("id", row.id);
            if (error) throw error;
            for (const results of [cur.classic, cur.modern]) {
                if (!results) continue;
                const match = [...results.radar, ...results.history].find(y => y.k === x.k);
                if (match) match.asked = entry;
            }
        } catch (err) {
            saving = false;
            btn.disabled = false;
            alert("Не вдалося додати в Блокнот: " + (err.message || err) + (/request_id/.test(err.message || "") ? "\nСпершу виконайте notebook_requests.sql у Supabase." : ""));
            return;
        }
        saving = false;
        const text = lib.personalize(lib.offerText(cur.r), btn.dataset.pkWho);
        window.furaViber ? window.furaViber(btn.dataset.pkPh, text) : (location.href = `viber://chat?number=%2B${btn.dataset.pkPh}`);
        window.furaViberLimit?.hit();
        overlay.querySelector("#pkLimit").textContent = limitText();
        render();
    }

    function onClick(e) {
        if (e.target === overlay || e.target.closest("[data-pk=close]")) return close();
        if (saving) return;
        const control = e.target.closest("#pkModes [data-mode], [data-pk-filter], [data-pk-next]");
        if (control) {
            const d = control.dataset;
            if (d.mode !== undefined) {
                cur.trial = d.mode === "1";
                if (cur.trial && !cur.modern) {
                    cur.modern = score(cur.D, cur.r, cur.lane, true);
                    const saved = new Map([...cur.classic.radar, ...cur.classic.history].filter(x => x.asked).map(x => [x.k,x.asked]));
                    for (const x of [...cur.modern.radar, ...cur.modern.history]) if (saved.has(x.k)) x.asked = saved.get(x.k);
                }
                cur.res = cur.trial ? cur.modern : cur.classic;
            }
            if (d.pkFilter) cur.filter = d.pkFilter;
            const next = d.pkNext !== undefined;
            cur.limit = next ? cur.limit + 20 : 20;
            if (!next) overlay.querySelector("#pkBody").scrollTop = 0;
            return render();
        }
        const m = e.target.closest("[data-pk-more]");
        if (m) { const k = m.dataset.pkMore; cur.open.has(k) ? cur.open.delete(k) : cur.open.add(k); return render(); }
        const a = e.target.closest("[data-pk-ask]");
        if (a) return ask(a);
    }
    document.addEventListener("click", (e) => {
        const b = e.target.closest("[data-pick-open]");
        if (!b) return;
        e.preventDefault();
        open(b.dataset.pickOpen);
    });

    window.furaPick = { buttonHtml, open, _test: { laneOf, radarTruck, score } };
})();

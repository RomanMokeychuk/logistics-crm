/* ================================================================= *
 * FURA — «📒 У Блокнот» у картці перевізника                         *
 * Додає цього перевізника в обраний запис мого Блокнота (my_requests) *
 * ================================================================= */
(() => {
    const curId = () => { try { return currentCardCarrierId; } catch (e) { return null; } }; // eslint-disable-line no-undef
    const sb = () => { try { return sbClient; } catch (e) { return null; } }; // eslint-disable-line no-undef
    const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#039;" })[c]);
    const norm = (s) => String(s || "").toLowerCase().replace(/\s+/g, " ").trim();
    const digits = (v) => String(v || "").replace(/\D/g, "").replace(/^0+/, "");
    const CLOSED = ["Закрито", "Відмова"];
    let rows = [], car = null, SEL = new Set();
    // на чому зосереджено в Блокноті (зберігає notebook.js)
    const focusId = () => { try { return String(JSON.parse(localStorage.getItem("fura_nb_state") || "null")?.focus || ""); } catch (e) { return ""; } };

    async function carrierRow(id) {
        try { const c = (allCarriersCache || []).find((x) => String(x.id) === String(id)); if (c) return c; } catch (e) { /* без кешу */ } // eslint-disable-line no-undef
        const { data } = await sb().from("carriers").select("*").eq("id", id).maybeSingle();
        return data;
    }
    const contactsOf = (c) => [
        [c.contact_person_1, c.phone_1], [c.contact_person_2, c.phone_2],
        ...(Array.isArray(c.extra_contacts) ? c.extra_contacts.map((k) => [k?.name, k?.phone]) : []),
    ].filter(([n, p]) => n || p).slice(0, 4).map(([n, p]) => ({ name: n || "", phone: p || "" }));

    function css() {
        if (document.getElementById("nbaCss")) return;
        const st = document.createElement("style");
        st.id = "nbaCss";
        st.textContent = `
        .nba-ov{position:fixed;inset:0;background:rgba(15,23,42,.45);z-index:10050;display:flex;align-items:flex-start;justify-content:center;padding:60px 12px;overflow:auto}
        .nba{width:min(640px,100%);background:#fff;border-radius:16px;box-shadow:0 20px 60px rgba(0,0,0,.25);padding:18px;display:flex;flex-direction:column;gap:12px;color:#0f172a}
        .nba-h{display:flex;align-items:center;justify-content:space-between;gap:10px}.nba-h h3{margin:0;font-size:17px}
        .nba-x{border:0;background:transparent;font-size:22px;cursor:pointer;width:36px;height:36px;border-radius:8px}.nba-x:hover{background:#f1f5f9}
        .nba input{font:inherit;padding:10px 12px;border:1px solid #d6dbe3;border-radius:10px}
        .nba-list{display:flex;flex-direction:column;gap:6px;max-height:55vh;overflow:auto}
        .nba-item{display:flex;flex-direction:column;gap:2px;text-align:left;border:1px solid #e5e7eb;background:#fff;border-radius:10px;padding:10px 12px;cursor:pointer;font:inherit}
        .nba-item:hover{border-color:#c9a23a;background:#fffaf0}.nba-item[disabled]{opacity:.55;cursor:default}
        .nba-item.has{background:#f8fafc;border-style:dashed}
        .nba-note{display:grid;grid-template-columns:1fr 150px;gap:8px}.nba-note textarea{font:inherit;padding:10px 12px;border:1px solid #d6dbe3;border-radius:10px;resize:vertical;min-height:58px}
        .nba-note label{display:flex;flex-direction:column;gap:4px;font-size:12px;font-weight:600;color:#475569}
        @media(max-width:560px){.nba-note{grid-template-columns:1fr}}
        .nba-item b{font-size:14px}.nba-sub{font-size:12.5px;color:#64748b}
        .nba-item.focus{border:2px solid #c9a23a;background:#fffaf0}.nba-tag{font-size:11px;font-weight:700;color:#8f6a1f;background:#fdecc0;border-radius:999px;padding:1px 7px;margin-left:4px}
        .nba-ck{display:inline-flex;align-items:center;justify-content:center;width:18px;height:18px;border:2px solid #cbd5e1;border-radius:5px;margin-right:8px;font-size:12px;color:#fff;vertical-align:-3px}
        .nba-item.on{border-color:#15803d;background:#f0fdf4}.nba-item.on .nba-ck{background:#15803d;border-color:#15803d}
        .nba-foot{display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap}
        .nba-go{border:0;border-radius:10px;padding:10px 16px;font:inherit;font-weight:700;background:linear-gradient(180deg,#f0cd78,#c9973a);color:#2b2105;cursor:pointer}.nba-go[disabled]{opacity:.5;cursor:default}
        .nba-msg{font-size:13px;color:#64748b}.nba-ok{color:#15803d;font-weight:600}`;
        document.head.appendChild(st);
    }

    function paint(q) {
        const list = document.getElementById("nbaList");
        if (!list) return;
        const nq = norm(q);
        const code = digits(car?.edrpou);
        const shown = rows.filter((r) => !nq || norm([r.addresses, r.direction, r.cargo, r.comment, r.truck].join(" ")).includes(nq));
        // запис, на якому зосереджено в Блокноті, — першим
        const fx = focusId();
        if (fx) shown.sort((a, b) => (String(b.id) === fx) - (String(a.id) === fx));
        list.innerHTML = shown.length ? shown.map((r) => {
            const has = (r.carriers || []).some((c) => (car && String(c.id) === String(car.id)) || (code && digits(c.edrpou) === code));
            const isF = String(r.id) === fx;
            const on = SEL.has(String(r.id));
            return `<button type="button" class="nba-item${has ? " has" : ""}${isF ? " focus" : ""}${on ? " on" : ""}" data-id="${esc(r.id)}" aria-pressed="${on}"${has ? " title=\"Перевізник уже тут — натисніть, щоб дописати коментар / ціну\"" : ""}>
                <b><span class="nba-ck">${on ? "✓" : ""}</span>${isF ? "🎯 " : ""}${esc(r.addresses || r.direction || "Запис")}${isF ? ` <span class="nba-tag">зараз у роботі</span>` : ""}</b>
                <span class="nba-sub">${[r.status, r.direction, r.cargo, r.truck, r.comment].filter(Boolean).map(esc).join(" · ")} · перевізників: ${(r.carriers || []).length}${has ? " · уже тут — допишемо коментар / ціну" : ""}</span>
            </button>`;
        }).join("") : `<div class="nba-msg">Нічого не знайдено</div>`;
    }

    async function open() {
        const id = curId();
        if (!id || !sb()) return;
        css();
        car = await carrierRow(id);
        if (!car) return;
        const ov = document.createElement("div");
        ov.className = "nba-ov";
        ov.innerHTML = `<div class="nba" role="dialog" aria-modal="true" aria-labelledby="nbaT">
            <div class="nba-h"><h3 id="nbaT">📒 Додати «${esc(car.name || "перевізника")}» у Блокнот</h3><button type="button" class="nba-x" aria-label="Закрити">✕</button></div>
            <div class="nba-note">
                <label>Коментар — про що говорили<textarea id="nbaNote" rows="2" placeholder="напр.: є машина з 08.12, 3200 €, передзвонити завтра о 10"></textarea></label>
                <label>Ціна перевізника<input id="nbaPrice" placeholder="напр. 3200 €" autocomplete="off"></label>
            </div>
            <input id="nbaQ" type="search" placeholder="Пошук запису: місто, країна, вантаж…" autocomplete="off">
            <div class="nba-list" id="nbaList"><div class="nba-msg">Завантаження…</div></div>
            <div class="nba-foot"><div class="nba-msg" id="nbaMsg">Позначте один або кілька записів — перевізник з контактами з'явиться в кожному.</div>
                <button type="button" class="nba-go" id="nbaGo" disabled>Додати</button></div>
        </div>`;
        document.body.appendChild(ov);
        const close = () => ov.remove();
        ov.addEventListener("click", (e) => { if (e.target === ov || e.target.closest(".nba-x")) close(); });
        ov.addEventListener("keydown", (e) => { if (e.key === "Escape") close(); });
        ov.querySelector("#nbaQ").addEventListener("input", (e) => paint(e.target.value));
        ov.querySelector("#nbaNote").focus();

        const { data: s } = await sb().auth.getSession();
        const uid = s?.session?.user?.id;
        const { data, error } = await sb().from("my_requests").select("*").eq("user_id", uid).order("updated_at", { ascending: false }).limit(300);
        if (error) { ov.querySelector("#nbaList").innerHTML = `<div class="nba-msg">Помилка: ${esc(error.message)}</div>`; return; }
        rows = (data || []).filter((r) => !r.deleted_at && !r._deleted_at && !CLOSED.includes(r.status));

        SEL = new Set();
        const fx = focusId();
        if (fx && rows.some((r) => String(r.id) === fx)) SEL.add(fx); // запит у роботі — позначений одразу
        const go = ov.querySelector("#nbaGo"), msg = ov.querySelector("#nbaMsg");
        const syncGo = () => { go.disabled = !SEL.size; go.textContent = SEL.size > 1 ? `Додати в ${SEL.size} записи` : "Додати"; };
        paint(ov.querySelector("#nbaQ").value); syncGo();

        ov.querySelector("#nbaList").addEventListener("click", (e) => {
            const b = e.target.closest(".nba-item");
            if (!b) return;
            const id = b.dataset.id;
            if (SEL.has(id)) SEL.delete(id); else SEL.add(id);
            paint(ov.querySelector("#nbaQ").value); syncGo();
        });
        go.addEventListener("click", async () => {
            const note = ov.querySelector("#nbaNote").value.trim();
            const price = ov.querySelector("#nbaPrice").value.trim();
            const now = new Date().toISOString();
            const day = new Date().toLocaleDateString("uk-UA", { day: "2-digit", month: "2-digit" });
            const code = digits(car.edrpou);
            go.disabled = true; go.textContent = "Додаю…";
            let added = 0, appended = 0, skipped = 0; const errs = [];
            for (const id of [...SEL]) {
                const r = rows.find((x) => String(x.id) === id);
                if (!r) continue;
                const idx = (r.carriers || []).findIndex((c) => String(c.id) === String(car.id) || (code && digits(c.edrpou) === code));
                let list;
                if (idx >= 0) {
                    // вже є — дописуємо коментар / ціну до наявного
                    if (!note && !price) { skipped++; continue; }
                    list = [...r.carriers];
                    const old = list[idx];
                    list[idx] = { ...old, note: [old.note, note && `${day}: ${note}`].filter(Boolean).join(" · "), price: price || old.price || "", at: now };
                } else {
                    list = [...(r.carriers || []), { id: car.id, name: car.name || car.edrpou || "", edrpou: car.edrpou ? String(car.edrpou) : "", price, note: note ? `${day}: ${note}` : "з реєстру перевізників", contacts: contactsOf(car), added: now, at: now }];
                }
                const { error: e2 } = await sb().from("my_requests").update({ carriers: list }).eq("id", r.id);
                if (e2) { errs.push(e2.message); continue; }
                r.carriers = list;
                if (idx >= 0) appended++; else added++;
            }
            try { window.parent?.furaNbReload?.(); window.furaNbReload?.(); } catch (e3) { /* інша сторінка */ }
            try { window.furaNbCard?.refresh?.(); window.parent?.furaNbCard?.refresh?.(); } catch (e4) { /* інша сторінка */ } // панель «Вже в Блокноті» біля картки
            SEL = new Set();
            ov.querySelector("#nbaNote").value = "";
            ov.querySelector("#nbaPrice").value = "";
            const parts = [added && `додано в ${added}`, appended && `дописано в ${appended}`].filter(Boolean).join(", ");
            msg.innerHTML = (parts ? `<span class="nba-ok">✓ ${parts}.</span> ` : "") +
                (skipped ? `${skipped} — уже там, а коментаря / ціни немає, тож нічого не змінено. ` : "") +
                (errs.length ? `Помилка: ${esc(errs[0])}. ` : "") + `<a href="notebook.html" target="_top">Відкрити Блокнот →</a>`;
            paint(ov.querySelector("#nbaQ").value); syncGo();
        });
    }

    function mount() {
        const acts = document.querySelector("#carrierCardOverlay .carrier-card-actions");
        if (!acts || document.getElementById("nbAddBtn")) return;
        const b = document.createElement("button");
        b.type = "button";
        b.id = "nbAddBtn";
        b.className = "btn-card-edit le-btn";
        b.title = "Додати цього перевізника в запис мого Блокнота";
        b.innerHTML = "📒 У Блокнот";
        b.addEventListener("click", open);
        acts.prepend(b);
    }
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", mount); else mount();
})();

/* ================================================================= *
 * FURA — «ВЖЕ В БЛОКНОТІ» біля картки перевізника                      *
 * Якщо цього перевізника вже додавали в Блокнот (my_requests.carriers),  *
 * праворуч від картки з'являється панель: які запити, ставка, нотатка.  *
 * Підключається на carriers.html після script.js.                       *
 * ================================================================= */
(function () {
    const client = typeof sbClient !== "undefined" ? sbClient : null;
    if (!client) return;
    const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#039;" })[c]);
    const dmy = (v) => { const d = v ? new Date(v) : null; return d && !isNaN(d) ? d.toLocaleDateString("uk-UA", { day: "2-digit", month: "2-digit", year: "2-digit" }) : ""; };
    const ST = { "Актуальне": "ok", "Прорахунок": "calc", "Чекаю відповідь": "wait", "Закрито": "closed", "Відмова": "no" };
    let seq = 0, me = null, LAST = null;

    const css = document.createElement("style");
    css.textContent = `
    .nbc { position: fixed; z-index: 1001; width: 320px; max-height: calc(100vh - 40px); overflow: auto; background: #fffaf0; border: 1px solid #ecd9a8; border-radius: 16px; box-shadow: 0 18px 50px rgba(15,23,42,.22); font-size: 13px; color: #1f2937; }
    .nbc-h { position: sticky; top: 0; background: linear-gradient(180deg,#fbe7b5,#f7dc9a); padding: 12px 14px; font-weight: 700; display: flex; gap: 8px; align-items: center; border-bottom: 1px solid #ecd9a8; }
    .nbc-h small { font-weight: 500; color: #7a5b17; margin-left: auto; }
    .nbc-it { display: block; cursor: pointer; padding: 10px 14px; border-bottom: 1px dashed #ecd9a8; color: inherit; text-decoration: none; }
    .nbc-it:hover { background: #fff3d6; }
    .nbc-top { display: flex; gap: 6px; align-items: center; flex-wrap: wrap; margin-bottom: 3px; }
    .nbc-st { font-size: 11px; font-weight: 700; padding: 1px 7px; border-radius: 999px; background: #eef2f7; color: #475569; }
    .nbc-st.ok { background: #dcfce7; color: #166534; } .nbc-st.calc { background: #fef3c7; color: #92400e; } .nbc-st.wait { background: #e0f2fe; color: #075985; }
    .nbc-st.closed { background: #e5e7eb; color: #374151; } .nbc-st.no { background: #fee2e2; color: #991b1b; }
    .nbc-d { color: #94a3b8; font-size: 11.5px; margin-left: auto; }
    .nbc-addr { font-weight: 600; line-height: 1.3; }
    .nbc-cargo { color: #64748b; font-size: 12px; }
    .nbc-price { color: #b7791f; font-weight: 800; margin-top: 3px; }
    .nbc-note { color: #475569; font-size: 12px; margin-top: 2px; white-space: pre-wrap; display: -webkit-box; -webkit-line-clamp: 3; -webkit-box-orient: vertical; overflow: hidden; }
    .nbc-who { font-size: 11px; color: #94a3b8; margin-top: 3px; }
    .nbc-pop { position: fixed; inset: 0; z-index: 3000; background: rgba(15,23,42,.45); display: flex; align-items: center; justify-content: center; padding: 24px; }
    .nbc-pop-box { width: min(1400px, 100%); height: 100%; background: #faf7f0; border-radius: 16px; overflow: hidden; display: flex; flex-direction: column; box-shadow: 0 24px 70px rgba(0,0,0,.35); }
    .nbc-pop-h { display: flex; align-items: center; gap: 12px; padding: 10px 14px; background: linear-gradient(180deg,#fbe7b5,#f7dc9a); border-bottom: 1px solid #ecd9a8; }
    .nbc-pop-new { margin-left: auto; font-size: 13px; color: #7a5b17; }
    .nbc-pop-x { border: 0; background: #fff; border-radius: 8px; width: 32px; height: 32px; cursor: pointer; font-size: 16px; }
    .nbc-pop iframe { flex: 1; width: 100%; border: 0; background: #faf7f0; }
    @media (max-width: 760px) { .nbc-pop { padding: 0; } .nbc-pop-box { border-radius: 0; } }
    .nbc-in { margin: 0 0 12px; position: static; width: auto; max-height: none; box-shadow: none; }
    /* FURA TEST: місце праворуч резервується, а не залежить від ширини картки. */
    #carrierCardOverlay.active.nbc-side-layout {
        display: grid !important;
        grid-template-columns: minmax(0, 1340px) clamp(260px, 20vw, 320px);
        justify-content: center;
        align-content: center;
        align-items: start;
        gap: 12px;
        padding: 20px !important;
        box-sizing: border-box;
    }
    #carrierCardOverlay.active.nbc-side-layout > .carrier-card-modal {
        width: 100% !important;
        min-width: 0 !important;
        max-width: 100% !important;
        max-height: 90vh !important;
        margin: 0 !important;
        box-sizing: border-box;
        overflow-y: auto;
        overscroll-behavior: contain;
    }
    #carrierCardOverlay.active.nbc-side-layout > #nbCardBox {
        position: relative;
        width: 100%;
        min-width: 0;
        max-height: 90vh;
        box-sizing: border-box;
        margin: 0;
        overflow: auto;
        overscroll-behavior: contain;
        overflow-wrap: anywhere;
        align-self: start;
        z-index: 1;
    }
    #carrierCardOverlay.nbc-side-layout .carrier-card-topbar {
        flex-wrap: wrap;
        gap: 8px;
    }
    #carrierCardOverlay.nbc-side-layout .carrier-card-actions {
        flex: 1 1 640px;
        flex-wrap: wrap;
        row-gap: 6px;
    }
    @media (max-width: 1549px) {
        #carrierCardOverlay.nbc-side-layout #carrierCardBody .card-grid {
            grid-template-columns: repeat(2, minmax(0, 1fr)) !important;
        }
        #carrierCardOverlay.nbc-side-layout #carrierCardBody .cc-dirs.cc-wide > .card-row:nth-child(2) .card-row-value {
            column-count: 2;
        }
    }
    `;
    document.head.appendChild(css);

    function remove() {
        document.getElementById("nbCardBox")?.remove();
        // лише якщо клас є: інакше зміна атрибута знову будить спостерігача нижче — нескінченний цикл, сторінка зависала
        const ov = document.getElementById("carrierCardOverlay");
        if (ov?.classList.contains("nbc-side-layout")) ov.classList.remove("nbc-side-layout");
    }
    function place() {
        const box = document.getElementById("nbCardBox");
        const overlay = document.getElementById("carrierCardOverlay");
        const m = overlay?.querySelector(".carrier-card-modal");
        if (!box || !m || !overlay.classList.contains("active")) return remove();

        // Скидаємо координати старої плаваючої панелі.
        box.style.left = box.style.top = box.style.width = "";
        if (innerWidth >= 1120) {
            box.classList.remove("nbc-in");
            if (box.parentElement !== overlay) overlay.appendChild(box);
            if (!overlay.classList.contains("nbc-side-layout")) overlay.classList.add("nbc-side-layout");
        } else {
            // На вузьких екранах зберігаємо доступний варіант під шапкою.
            if (overlay.classList.contains("nbc-side-layout")) overlay.classList.remove("nbc-side-layout");
            box.classList.add("nbc-in");
            const body = m.querySelector("#carrierCardBody");
            if (body && box.parentElement !== body) body.prepend(box);
        }
    }
    addEventListener("resize", place);
    // картка закрилась — ховаємо панель
    new MutationObserver(() => { if (!document.querySelector("#carrierCardOverlay.active")) remove(); })
        .observe(document.getElementById("carrierCardOverlay") || document.body, { attributes: true, attributeFilter: ["class"] });

    // Відкрити запис Блокнота тут же — вікном поверх картки (без переходу зі сторінки й без питання «Закрити?»)
    function openInNotebook(id) {
        try {
            const o = JSON.parse(localStorage.getItem("fura_nb_state") || "{}") || {};
            Object.assign(o, { focus: id, q: "", period: "", scroll: 0, status: [], dir: [], truck: [], has: [], region: [], city: [], side: "any", fav: false });
            localStorage.setItem("fura_nb_state", JSON.stringify(o));
        } catch (_) { /* без пам'яті */ }
        document.getElementById("nbPop")?.remove();
        const pop = document.createElement("div");
        pop.id = "nbPop";
        pop.className = "nbc-pop";
        pop.innerHTML = `<div class="nbc-pop-box"><div class="nbc-pop-h"><b>📒 Блокнот</b><a href="notebook.html" target="_blank" rel="noopener" class="nbc-pop-new">відкрити окремо ↗</a><button type="button" class="nbc-pop-x" title="Закрити (Esc)">✕</button></div><iframe src="notebook.html?embed=1&hlid=${encodeURIComponent(LAST?.id ?? "")}&hlcode=${encodeURIComponent(String(LAST?.edrpou || ""))}&t=${Date.now()}"></iframe></div>`;
        const close = () => { pop.remove(); removeEventListener("keydown", onKey, true); if (LAST) render(LAST); };
        const onKey = (e) => { if (e.key === "Escape") { e.stopPropagation(); close(); } };
        pop.querySelector(".nbc-pop-x").addEventListener("click", close);
        addEventListener("keydown", onKey, true);
        document.body.appendChild(pop);
        // прокрутити до підсвіченого перевізника, щойно Блокнот намалюється
        const fr = pop.querySelector("iframe");
        fr.addEventListener("load", () => {
            let n = 0;
            const t = setInterval(() => {
                const el = fr.contentDocument?.querySelector(".nb-hl");
                if (el || ++n > 40) { clearInterval(t); el?.scrollIntoView({ block: "center", behavior: "smooth" }); }
            }, 150);
        });
    }

    async function render(item) {
        const my = ++seq;
        LAST = item;
        remove();
        const code = String(item?.edrpou || "").replace(/\D/g, "");
        if (!item?.id && !code) return;
        try {
            if (!me) me = (await client.auth.getUser())?.data?.user?.id || null;
            const sel = "id, user_id, direction, addresses, cargo, truck, status, carriers, updated_at, created_at";
            const qs = [];
            if (item.id) [...new Set([item.id, String(item.id), Number(item.id)])].filter((v) => v === v && v !== "").forEach((v) => qs.push(client.from("my_requests").select(sel).contains("carriers", JSON.stringify([{ id: v }])).limit(50)));
            if (code) {
                const bare = code.replace(/^0+/, "");
                [...new Set([code, bare, bare.padStart(8, "0")])].forEach((v) => qs.push(client.from("my_requests").select(sel).contains("carriers", JSON.stringify([{ edrpou: v }])).limit(50)));
            }
            const res = await Promise.all(qs);
            if (my !== seq) return;
            const map = new Map();
            res.forEach((r) => { if (r.error) console.warn("nb-card:", r.error.message); (r.data || []).forEach((x) => map.set(x.id, x)); });
            const rows = [...map.values()].sort((a, b) => new Date(b.updated_at) - new Date(a.updated_at));
            if (!rows.length) return;
            const norm = (v) => String(v || "").replace(/\D/g, "").replace(/^0+/, "");
            const box = document.createElement("div");
            box.id = "nbCardBox";
            box.className = "nbc";
            box.innerHTML = `<div class="nbc-h">📒 Вже в Блокноті <small>${rows.length} ${rows.length === 1 ? "запит" : rows.length < 5 ? "запити" : "запитів"}</small></div>` +
                rows.map((r) => {
                    const c = (r.carriers || []).find((k) => (item.id && k.id === item.id) || (code && norm(k.edrpou) === norm(code))) || {};
                    const mine = r.user_id === me;
                    return `<div class="nbc-it" role="button" tabindex="0" data-nb="${esc(r.id)}" data-mine="${mine ? 1 : ""}" title="${mine ? "Відкрити цей запит у Блокноті" : "Запис колеги"}">
                        <div class="nbc-top"><span class="nbc-st ${ST[r.status] || ""}">${esc(r.status || "без статусу")}</span>${r.truck ? `<span class="nbc-st">${esc(r.truck)}</span>` : ""}<span class="nbc-d">${dmy(c.at || c.added || r.updated_at)}</span></div>
                        <div class="nbc-addr">${esc(r.addresses || r.direction || "запит")}</div>
                        ${r.cargo ? `<div class="nbc-cargo">📦 ${esc(r.cargo)}</div>` : ""}
                        ${c.price ? `<div class="nbc-price">${esc(c.price)}</div>` : ""}
                        ${c.note ? `<div class="nbc-note">${esc(c.note)}</div>` : ""}
                        ${mine ? "" : `<div class="nbc-who">👤 запис колеги</div>`}
                    </div>`;
                }).join("");
            box.addEventListener("click", (e) => {
                const a = e.target.closest("[data-nb]");
                if (!a) return;
                e.preventDefault();
                if (a.dataset.mine) openInNotebook(a.dataset.nb);
            });
            document.body.appendChild(box);
            place();
            requestAnimationFrame(place);
        } catch (e) { console.warn("nb-card:", e); }
    }
    // додали перевізника в Блокнот кнопкою «У Блокнот» — оновити панель, не перевідкриваючи картку
    function refresh() { if (LAST && document.querySelector("#carrierCardOverlay.active")) render(LAST); }
    window.furaNbCard = { render, refresh };
})();

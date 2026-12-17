/* ================================================================= *
 * FURA — кілька Sales на запит / ліда / клієнта                        *
 * Під списком «Sales» з'являються галочки «+ ще Sales»: можна додати   *
 * колег (напр. контейнерний відділ), з якими ведете клієнта/вантаж.   *
 * Головний Sales — той, що в списку (sales_id); усі разом — sales_ids. *
 *   furaCoSales.mount(selectOrId, staff, ids, { onChange })            *
 *   furaCoSales.read(selectOrId) → { ids, names }                      *
 *   furaCoSales.has(row, staffId) → чи цей співробітник серед Sales     *
 * ================================================================= */
(function () {
    if (window.furaCoSales) return;
    const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#039;" })[c]);
    const rolesOf = (s) => (Array.isArray(s?.roles) && s.roles.length ? s.roles : s?.role ? [s.role] : []).map(String);
    const isSales = (s) => rolesOf(s).some((r) => ["sales", "head"].includes(r));
    const el = (x) => (typeof x === "string" ? document.getElementById(x) : x);
    const state = new WeakMap(); // select → { staff, wrap, picked:Set, onChange }

    if (!document.getElementById("furaCoSalesCss")) {
        const css = document.createElement("style");
        css.id = "furaCoSalesCss";
        css.textContent = `
        .cosales { margin-top: 6px; }
        .cosales-toggle { border: 0; background: none; color: #1d5bd8; cursor: pointer; font: inherit; font-size: 12.5px; padding: 2px 0; }
        .cosales-list { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 6px; }
        .cosales-list[hidden] { display: none; }
        .cosales-chip { display: inline-flex; align-items: center; gap: 5px; padding: 4px 10px; border: 1px solid #e5e7eb; border-radius: 999px; font-size: 12.5px; cursor: pointer; background: #fff; user-select: none; }
        .cosales-chip:has(input:checked) { background: #eff6ff; border-color: #93c5fd; color: #1e40af; font-weight: 600; }
        .cosales-chip input { margin: 0; }
        .cosales-note { font-size: 12px; color: #6b7280; margin-top: 4px; }`;
        document.head.appendChild(css);
    }

    function paint(sel) {
        const st = state.get(sel);
        if (!st) return;
        const main = String(sel.value || "");
        const list = st.staff.filter((s) => String(s.id) !== main && (st.picked.has(String(s.id)) || (s.active !== false && isSales(s))));
        const n = [...st.picked].filter((id) => id !== main).length;
        st.wrap.innerHTML = list.length ? `
            <button type="button" class="cosales-toggle">${n ? `👥 Також Sales: ${n} — змінити` : "+ ще Sales (спільний клієнт / вантаж)"}</button>
            <div class="cosales-list" ${n || st.open ? "" : "hidden"}>${list.map((s) => `<label class="cosales-chip"><input type="checkbox" value="${esc(s.id)}" ${st.picked.has(String(s.id)) ? "checked" : ""}>${esc(s.full_name || s.email || "—")}</label>`).join("")}</div>
            ${n ? '<div class="cosales-note">Усі позначені Sales бачать і можуть вести цього клієнта / запит.</div>' : ""}` : "";
    }

    function mount(selX, staff, ids, opts = {}) {
        const sel = el(selX);
        if (!sel) return;
        let st = state.get(sel);
        if (!st) {
            const wrap = document.createElement("div");
            wrap.className = "cosales";
            (opts.after || sel).insertAdjacentElement("afterend", wrap);
            st = { wrap, staff: [], picked: new Set(), open: false, onChange: null };
            state.set(sel, st);
            sel.addEventListener("change", () => { st.picked.delete(String(sel.value)); paint(sel); });
            wrap.addEventListener("click", (e) => {
                if (!e.target.closest(".cosales-toggle")) return;
                st.open = true;
                wrap.querySelector(".cosales-list")?.toggleAttribute("hidden");
            });
            wrap.addEventListener("change", (e) => {
                const v = e.target.value;
                if (!v) return;
                if (e.target.checked) st.picked.add(v); else st.picked.delete(v);
                st.open = true;
                paint(sel);
                st.onChange?.(read(sel));
            });
        }
        st.staff = staff || [];
        st.picked = new Set((ids || []).map(String).filter((id) => id && id !== String(sel.value || "")));
        st.onChange = opts.onChange || null;
        st.open = false;
        paint(sel);
    }

    // { ids: [головний, ...інші], names: [...] } — головний (зі списку) завжди перший
    function read(selX) {
        const sel = el(selX);
        const st = sel && state.get(sel);
        const main = sel && sel.value && !String(sel.value).startsWith("__") ? String(sel.value) : "";
        const ids = [...new Set([main, ...(st ? [...st.picked] : [])].filter(Boolean))];
        const byId = new Map((st?.staff || []).map((s) => [String(s.id), s]));
        return { ids, names: ids.map((id) => byId.get(id)?.full_name || "").filter(Boolean) };
    }

    const has = (row, staffId) => {
        if (!row || staffId == null) return false;
        const id = String(staffId);
        return String(row.sales_id || "") === id || (Array.isArray(row.sales_ids) && row.sales_ids.map(String).includes(id));
    };

    window.furaCoSales = { mount, read, has };
})();

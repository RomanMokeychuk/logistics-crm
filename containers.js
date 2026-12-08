/* ================================================================= *
 * FURA — «КОНТЕЙНЕРИ» (контейнерний відділ) — ЧЕРНЕТКА               *
 * Коносамент (B/L) → кілька контейнерів. Таблиці cont_bls,            *
 * cont_units (containers.sql). Поки бачить лише роль «Розробник».    *
 * ================================================================= */

const SUPABASE_URL = "https://prbfscwmemshwigiftha.supabase.co";
const SUPABASE_KEY =
    "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InByYmZzY3dtZW1zaHdpZ2lmdGhhIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTA0MjA4MzEsImV4cCI6MjEwNTk5NjgzMX0.3o4STZHL9hpamTCNofPemPTDWyWfR3xOK6TZnUXlWyE";
const sbClient = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY);

async function logout() { await sbClient.auth.signOut(); window.location.href = "login.html"; }
function toggleSidebar() {
    document.body.classList.toggle("sidebar-collapsed");
    const icon = document.querySelector("#sidebarToggleBtn i");
    if (icon) { icon.classList.toggle("bx-chevron-left"); icon.classList.toggle("bx-chevron-right"); }
}

const CT = (() => {
    const $ = (s) => document.querySelector(s);
    const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#039;" })[c]);
    const TYPES = ["20DV", "40DV", "40HC", "45HC", "20RF", "40RF", "20OT", "40OT", "20FR", "40FR", "20TK"];
    const STATUS = { sea: "У морі", rail: "На ЖД", port: "У порту / терміналі", warehouse: "На складі", delivered: "Доставлено", returned: "Порожній повернуто" };
    const DONE = new Set(["delivered", "returned"]);
    let BLS = [], filter = "all", editing = null, units = [];

    const normNo = (s) => String(s || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
    const fmtNo = (s) => { const n = normNo(s); return /^[A-Z]{4}\d{7}$/.test(n) ? `${n.slice(0, 4)} ${n.slice(4, 10)}-${n.slice(10)}` : (s || ""); };
    // Контрольна цифра ISO 6346 — щоб помітити помилку в номері
    function isoOk(s) {
        const n = normNo(s);
        if (!/^[A-Z]{4}\d{7}$/.test(n)) return false;
        const val = (ch) => { if (/\d/.test(ch)) return +ch; let v = ch.charCodeAt(0) - 55; return v + Math.floor((v - 1) / 10); };
        let sum = 0;
        for (let i = 0; i < 10; i++) sum += val(n[i]) * 2 ** i;
        return (sum % 11) % 10 === +n[10];
    }
    function daysLeft(d) {
        if (!d) return null;
        const t = new Date(); t.setHours(0, 0, 0, 0);
        return Math.round((new Date(d + "T00:00:00") - t) / 86400000);
    }
    function fdBadge(u) {
        if (DONE.has(u.status)) return `<span class="ct-fd ct-fd-ok">—</span>`;
        const n = daysLeft(u.free_until);
        if (n === null) return `<span class="ct-fd">не вказано</span>`;
        const word = n < 0 ? `прострочено ${-n} дн.` : n === 0 ? "сьогодні останній" : n === 1 ? "1 день" : `${n} дн.`;
        const cls = n <= 1 ? "ct-fd-red" : n <= 2 ? "ct-fd-amb" : "ct-fd-ok";
        return `<span class="ct-fd ${cls}">${word}</span>`;
    }
    const fmtDate = (d) => (d ? d.split("-").reverse().slice(0, 2).join(".") : "—");

    /* ---------- Лінії: впізнаємо за префіксом номера, відкриваємо їхній трекінг ---------- *
     * Без платних сервісів: кнопка відкриває офіційну сторінку відстеження лінії
     * (і копіює номер — якщо сайт не підставив його сам, просто вставте Cmd+V). */
    const enc = encodeURIComponent;
    const LINES = {
        maersk:  { name: "Maersk", box: ["MSKU", "MRKU", "MAEU", "MRSU", "SUDU", "MSAU"], bl: ["MAEU", "SUDU"], url: (n) => `https://www.maersk.com/tracking/${enc(n)}` },
        msc:     { name: "MSC", box: ["MSCU", "MEDU", "MSDU", "MSMU", "MSBU", "MSNU"], bl: ["MEDU", "MSCU"], url: (n) => `https://www.msc.com/en/track-a-shipment?trackingNumber=${enc(n)}` },
        cma:     { name: "CMA CGM", box: ["CMAU", "CGMU", "ECMU", "APZU", "APHU"], bl: ["CMDU", "CMAU", "APLU"], url: (n) => `https://www.cma-cgm.com/ebusiness/tracking/search?SearchBy=Container&Reference=${enc(n)}` },
        hapag:   { name: "Hapag-Lloyd", box: ["HLXU", "HLBU", "HAMU", "UACU", "HLCU"], bl: ["HLCU"], url: (n) => `https://www.hapag-lloyd.com/en/online-business/track/track-by-container-solution.html?container=${enc(n)}` },
        cosco:   { name: "COSCO", box: ["CSNU", "CCLU", "CBHU", "CSLU", "FCIU"], bl: ["COSU"], url: (n) => `https://elines.coscoshipping.com/ebusiness/cargoTracking?trackingType=CONTAINER&number=${enc(n)}` },
        oocl:    { name: "OOCL", box: ["OOLU", "OOCU"], bl: ["OOLU"], url: () => "https://www.oocl.com/eng/ourservices/eservices/cargotracking/Pages/cargotracking.aspx" },
        zim:     { name: "ZIM", box: ["ZIMU", "ZCSU"], bl: ["ZIMU"], url: (n) => `https://www.zim.com/tools/track-a-shipment?consnumber=${enc(n)}` },
        one:     { name: "ONE", box: ["ONEU", "NYKU", "MOLU", "KKFU"], bl: ["ONEY"], url: (n) => `https://ecomm.one-line.com/one-ecom/manage-shipment/cargo-tracking?trakNoParam=${enc(n)}` },
        evergreen: { name: "Evergreen", box: ["EGHU", "EMCU", "EISU", "EGSU", "EITU"], bl: ["EGLV"], url: () => "https://ct.shipmentlink.com/servlet/TDB1_CargoTracking.do" },
        yangming: { name: "Yang Ming", box: ["YMLU", "YMMU"], bl: ["YMLU"], url: () => "https://www.yangming.com/e-service/track_trace/track_trace_cargo_tracking.aspx" },
        hmm:     { name: "HMM", box: ["HMMU", "HDMU"], bl: ["HDMU"], url: () => "https://www.hmm21.com/e-service/general/trackNTrace/TrackNTrace.do" },
    };
    const ANY_TRACK = "https://www.track-trace.com/container";
    function lineByName(t) {
        const s = String(t || "").toLowerCase().replace(/[^a-z]/g, "");
        if (s.length < 2) return "";
        return Object.keys(LINES).find((k) => { const nm = LINES[k].name.toLowerCase().replace(/[^a-z]/g, ""); return s.includes(nm) || nm.includes(s); }) || "";
    }
    const lineByBox = (no) => { const p = normNo(no).slice(0, 4); return Object.keys(LINES).find((k) => LINES[k].box.includes(p)) || ""; };
    const lineByBl = (no) => { const p = normNo(no).slice(0, 4); return Object.keys(LINES).find((k) => LINES[k].bl.includes(p)) || ""; };
    // Лінія коносамента: що вписали в «Лінія», інакше — за номером B/L
    const blLine = (b) => lineByName(b.line) || lineByBl(b.bl_no);
    function trackLink(no, key, label) {
        const L = LINES[key];
        const href = L ? L.url(normNo(no)) : ANY_TRACK;
        const tip = L ? `Відкрити трекінг ${L.name} (номер скопійовано)` : "Лінію не впізнано — відкрити загальний трекінг (номер скопійовано)";
        return `<a class="ct-track" href="${esc(href)}" target="fura_track" rel="noopener" data-copy="${esc(normNo(no))}" title="${esc(tip)}">${esc(label || (L ? L.name : "Трекінг"))} ↗</a>`;
    }

    function matches(b) {
        const q = $("#ctQ").value.trim().toLowerCase();
        const us = b.cont_units || [];
        if (q) {
            const qn = normNo(q);
            const hay = [b.bl_no, b.line, b.client_name, b.pol, b.pod, b.vessel, b.note].join(" ").toLowerCase();
            if (!hay.includes(q) && !(qn.length >= 3 && us.some((u) => normNo(u.container_no).includes(qn)))) return false;
        }
        const active = us.filter((u) => !DONE.has(u.status));
        if (filter === "all") return true;
        if (filter === "done") return us.length > 0 && !active.length;
        if (filter === "hot") return active.some((u) => { const n = daysLeft(u.free_until); return n !== null && n <= 2; });
        if (filter === "port") return active.some((u) => u.status === "port" || u.status === "warehouse");
        return active.some((u) => u.status === filter);
    }

    function render() {
        const list = BLS.filter(matches);
        if (!BLS.length) { $("#ctList").innerHTML = `<div class="ct-empty">Ще немає жодного коносамента. Натисніть «+ Коносамент».</div>`; return; }
        if (!list.length) { $("#ctList").innerHTML = `<div class="ct-empty">Нічого не знайдено.</div>`; return; }
        $("#ctList").innerHTML = list.map((b) => {
            const us = (b.cont_units || []).slice().sort((a, c) => (a.pos || 0) - (c.pos || 0));
            const n = us.length;
            const bk = blLine(b);
            const rows = us.map((u) => `<tr>
                <td class="ct-no">${esc(fmtNo(u.container_no))}${isoOk(u.container_no) ? "" : ` <i class="bx bx-error ct-warn" title="Номер не схожий на правильний (ISO 6346) — перевірте"></i>`}</td>
                <td>${esc(u.ctype || "")}</td>
                <td>${esc(u.cargo || "")}</td>
                <td>${esc(STATUS[u.status] || u.status || "")}${u.location ? `<div class="ct-sub">${esc(u.location)}</div>` : ""}</td>
                <td>${fdBadge(u)}${u.free_until ? `<div class="ct-sub">до ${fmtDate(u.free_until)}</div>` : ""}</td>
                <td>${esc(u.return_depot || "")}</td>
                <td>${b.kind === "rail" ? "" : trackLink(u.container_no, bk || lineByBox(u.container_no))}</td></tr>`).join("");
            return `<section class="ct-bl" data-id="${b.id}">
                <div class="ct-blbar">
                <button type="button" class="ct-blhead" data-edit="${b.id}" title="Відкрити / змінити">
                    <span class="ct-blno">${b.kind === "rail" ? "Накладна" : "B/L"} ${esc(b.bl_no)}</span>
                    ${b.line ? `<span>${esc(b.line)}</span>` : ""}
                    ${b.pol || b.pod ? `<span>${esc(b.pol || "?")} → ${esc(b.pod || "?")}</span>` : ""}
                    ${b.client_name ? `<span>клієнт ${esc(b.client_name)}</span>` : ""}
                    <span>ETA ${fmtDate(b.eta)}</span>
                    <span class="ct-count">${n} ${n === 1 ? "контейнер" : n >= 2 && n <= 4 ? "контейнери" : "контейнерів"}</span>
                </button>
                ${b.kind === "rail" ? "" : `<span class="ct-bltrack">${trackLink(b.bl_no, bk, bk ? "B/L · " + LINES[bk].name : "B/L трекінг")}</span>`}
                </div>
                ${n ? `<div class="ct-tblwrap"><table class="ct-tbl"><thead><tr><th>Контейнер</th><th>Тип</th><th>Вантаж</th><th>Де зараз</th><th>Free days</th><th>Повернення порожнього</th><th>Трекінг</th></tr></thead><tbody>${rows}</tbody></table></div>` : `<div class="ct-sub ct-pad">Контейнерів ще не додано</div>`}
                ${b.note ? `<div class="ct-note">${esc(b.note)}</div>` : ""}
            </section>`;
        }).join("");
    }

    async function load() {
        const { data, error } = await sbClient.from("cont_bls").select("*, cont_units(*)").order("created_at", { ascending: false });
        if (error) {
            $("#ctList").innerHTML = `<div class="ct-empty ct-bad">Немає таблиць контейнерів: ${esc(error.message)}.<br>Виконайте <b>containers.sql</b> у Supabase → SQL Editor.</div>`;
            return;
        }
        BLS = data || [];
        render();
    }

    /* ---------- Форма ---------- */
    function unitRow(u, i) {
        const st = Object.entries(STATUS).map(([k, v]) => `<option value="${k}"${u.status === k ? " selected" : ""}>${v}</option>`).join("");
        const ty = TYPES.map((t) => `<option${u.ctype === t ? " selected" : ""}>${t}</option>`).join("");
        return `<div class="ct-urow" data-i="${i}">
            <label>Номер<input data-k="container_no" value="${esc(u.container_no || "")}" placeholder="MSKU1234565" /></label>
            <label>Тип<select data-k="ctype"><option value=""></option>${ty}</select></label>
            <label>Вантаж<input data-k="cargo" value="${esc(u.cargo || "")}" /></label>
            <label>Де зараз<select data-k="status">${st}</select></label>
            <label>Місце<input data-k="location" value="${esc(u.location || "")}" placeholder="термінал / склад" /></label>
            <label>Free days до<input type="date" data-k="free_until" value="${esc(u.free_until || "")}" /></label>
            <label>Повернення порожнього<input data-k="return_depot" value="${esc(u.return_depot || "")}" /></label>
            <button type="button" class="ct-x" data-rm="${i}" aria-label="Прибрати контейнер"><i class="bx bx-x"></i></button>
        </div>`;
    }
    function paintUnits() {
        $("#ctUnits").innerHTML = units.length ? units.map(unitRow).join("") : `<div class="ct-sub">Немає контейнерів — додайте кнопкою або списком.</div>`;
    }
    function readUnits() {
        document.querySelectorAll("#ctUnits .ct-urow").forEach((row) => {
            const u = units[+row.dataset.i];
            row.querySelectorAll("[data-k]").forEach((el) => { u[el.dataset.k] = el.value.trim(); });
        });
    }
    const F = ["bl", "kind", "line", "client", "pol", "pod", "vessel", "eta", "note"];
    const COL = { bl: "bl_no", client: "client_name" };
    function open(b) {
        editing = b || null;
        F.forEach((k) => { $("#f_" + k).value = b ? b[COL[k] || k] || "" : k === "kind" ? "sea" : ""; });
        units = b ? (b.cont_units || []).slice().sort((a, c) => (a.pos || 0) - (c.pos || 0)).map((u) => ({ ...u })) : [{ status: "sea" }];
        $("#ctMTitle").textContent = b ? `${b.kind === "rail" ? "Накладна" : "B/L"} ${b.bl_no}` : "Новий коносамент";
        $("#ctDel").classList.toggle("hidden", !b);
        $("#ctMsg").textContent = "";
        $("#ctPaste").value = "";
        paintUnits();
        $("#ctModal").classList.remove("hidden");
        $("#f_bl").focus();
    }
    const close = () => { $("#ctModal").classList.add("hidden"); editing = null; };

    async function save() {
        readUnits();
        const msg = $("#ctMsg");
        const row = {};
        F.forEach((k) => { row[COL[k] || k] = $("#f_" + k).value.trim() || null; });
        if (!row.bl_no) { msg.textContent = "Вкажіть номер B/L"; $("#f_bl").focus(); return; }
        row.kind = row.kind || "sea";
        row.updated_at = new Date().toISOString();
        const keep = units.filter((u) => normNo(u.container_no));
        const nos = keep.map((u) => normNo(u.container_no));
        if (new Set(nos).size !== nos.length) { msg.textContent = "Один номер контейнера двічі"; return; }
        msg.textContent = "Зберігаю…";
        $("#ctSave").disabled = true;
        try {
            let id = editing?.id;
            if (id) {
                const { error } = await sbClient.from("cont_bls").update(row).eq("id", id);
                if (error) throw error;
            } else {
                const { data, error } = await sbClient.from("cont_bls").insert(row).select("id").single();
                if (error) throw error;
                id = data.id;
            }
            const keptIds = keep.filter((u) => u.id).map((u) => u.id);
            const gone = (editing?.cont_units || []).filter((u) => !keptIds.includes(u.id)).map((u) => u.id);
            if (gone.length) { const { error } = await sbClient.from("cont_units").delete().in("id", gone); if (error) throw error; }
            for (const [pos, u] of keep.entries()) {
                const r = { bl_id: id, pos, container_no: normNo(u.container_no), ctype: u.ctype || null, cargo: u.cargo || null, status: u.status || "sea", location: u.location || null, free_until: u.free_until || null, return_depot: u.return_depot || null };
                const { error } = u.id ? await sbClient.from("cont_units").update(r).eq("id", u.id) : await sbClient.from("cont_units").insert(r);
                if (error) throw error;
            }
            close();
            await load();
        } catch (e) {
            msg.textContent = "Помилка: " + (e.message || e);
        } finally {
            $("#ctSave").disabled = false;
        }
    }
    async function del() {
        if (!editing || !confirm(`Видалити ${editing.bl_no} разом з усіма контейнерами?`)) return;
        const { error } = await sbClient.from("cont_bls").delete().eq("id", editing.id);
        if (error) { $("#ctMsg").textContent = "Помилка: " + error.message; return; }
        close();
        load();
    }

    async function init() {
        const { data: s } = await sbClient.auth.getSession();
        const user = s?.session?.user;
        if (!user) { location.href = "login.html"; return; }
        // Сторінка контейнерного відділу: роль «Контейнерний відділ» або «Розробник»
        const { data: st } = await sbClient.from("staff").select("roles, active").ilike("email", user.email || "").limit(1);
        const roles = Array.isArray(st?.[0]?.roles) ? st[0].roles : [];
        if (!st?.[0]?.active || !roles.some((r) => r === "dev" || r === "cont")) { location.replace("home.html"); return; }
        document.body.style.visibility = "visible";

        $("#ctAdd").addEventListener("click", () => open(null));
        $("#ctClose").addEventListener("click", close);
        $("#ctCancel").addEventListener("click", close);
        $("#ctSave").addEventListener("click", save);
        $("#ctDel").addEventListener("click", del);
        $("#ctQ").addEventListener("input", render);
        $("#ctChips").addEventListener("click", (e) => {
            const b = e.target.closest("button[data-f]");
            if (!b) return;
            filter = b.dataset.f;
            document.querySelectorAll("#ctChips button").forEach((x) => x.classList.toggle("on", x === b));
            render();
        });
        $("#ctList").addEventListener("click", (e) => {
            const h = e.target.closest("[data-edit]");
            if (h) open(BLS.find((b) => b.id === h.dataset.edit));
        });
        // Трекінг: копіюємо номер (сайт лінії інколи не підставляє його сам)
        document.addEventListener("click", (e) => {
            const a = e.target.closest("a.ct-track[data-copy]");
            if (a) try { navigator.clipboard?.writeText(a.dataset.copy); } catch (_) { /* без копіювання */ }
        });
        // Лінія порожня — підставляємо за номером B/L або першого контейнера
        const autoLine = () => {
            if ($("#f_line").value.trim()) return;
            readUnits();
            const k = lineByBl($("#f_bl").value) || units.map((u) => lineByBox(u.container_no)).find(Boolean);
            if (k) $("#f_line").value = LINES[k].name;
        };
        $("#f_bl").addEventListener("change", autoLine);
        $("#ctUnits").addEventListener("change", (e) => { if (e.target.dataset.k === "container_no") autoLine(); });
        $("#ctAddUnit").addEventListener("click", () => {
            readUnits();
            const last = units[units.length - 1] || {};
            units.push({ status: last.status || "sea", ctype: last.ctype || "", free_until: last.free_until || "", location: last.location || "", return_depot: last.return_depot || "" });
            paintUnits();
            document.querySelector("#ctUnits .ct-urow:last-child input")?.focus();
        });
        $("#ctPasteBtn").addEventListener("click", () => {
            readUnits();
            const have = new Set(units.map((u) => normNo(u.container_no)).filter(Boolean));
            const found = ($("#ctPaste").value.toUpperCase().match(/[A-Z]{4}[\s-]?\d{6}[\s-]?\d/g) || []).map(normNo).filter((n) => !have.has(n) && have.add(n));
            units = units.filter((u) => normNo(u.container_no) || u.id);
            const base = units[units.length - 1] || { status: "sea" };
            found.forEach((n) => units.push({ container_no: n, status: base.status || "sea", ctype: base.ctype || "" }));
            $("#ctPaste").value = "";
            setTimeout(autoLine);
            $("#ctMsg").textContent = found.length ? `Додано ${found.length}` : "Номерів не знайдено (формат ABCU1234567)";
            paintUnits();
        });
        $("#ctUnits").addEventListener("click", (e) => {
            const b = e.target.closest("[data-rm]");
            if (!b) return;
            readUnits();
            units.splice(+b.dataset.rm, 1);
            paintUnits();
        });
        document.addEventListener("keydown", (e) => { if (e.key === "Escape" && !$("#ctModal").classList.contains("hidden")) close(); });
        load();
    }
    return { init, isoOk, lineByBox, lineByBl };
})();

document.addEventListener("DOMContentLoaded", CT.init);

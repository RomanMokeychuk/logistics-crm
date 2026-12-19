/* FURA — читання документів в угоді (кнопка «Зчитати» біля файлу, вкладка «Файли і договори»).
 * Скан читає функція fura-docs; тут — порівняння з угодою і внесення того, що людина відмітила.
 * Результат зберігається разом із файлом (deals.files[].ocr), тому окрема таблиця не потрібна. */
(function () {
    const TYPE = { order: "Договір-заявка", cmr: "CMR", invoice: "Рахунок", act: "Акт", customs: "Митний документ", contract: "Договір", vehicle: "Техпаспорт", other: "Інший документ" };
    const KIND = { order: "Договір-заявка", cmr: "CMR", invoice: "Рахунок / акт", act: "Рахунок / акт", customs: "Митні документи" };
    // [поле документа, поле угоди, підпис]; які рядки показуємо — залежить від типу документа
    const R = {
        truck: ["truck_plate", "truck_plate", "Номер тягача"], trailer: ["trailer_plate", "trailer_plate", "Номер причепа"],
        driver: ["driver_name", "driver_name", "Водій"], phone: ["driver_phone", "driver_phone", "Телефон водія"],
        cargo: ["cargo", "cargo", "Вантаж"], code: ["cargo_code", "cargo_code", "Код УКТЗЕД"],
        shipper: ["shipper", "shipper", "Відправник"], consignee: ["consignee", "consignee", "Одержувач"],
        lc: ["load_country", "load_country", "Країна завантаження"], la: ["load_address", "load_address", "Адреса завантаження"],
        uc: ["unload_country", "unload_country", "Країна розвантаження"], ua: ["unload_address", "unload_address", "Адреса розвантаження"],
        border: ["border_crossing", "border_crossing", "Кордон"],
        planL: ["load_date", "load_date_plan", "Завантаження (план)"], planU: ["unload_date", "unload_date_plan", "Розвантаження (план)"],
        factL: ["load_date", "load_date", "Завантажено (факт)"], factU: ["unload_date", "unload_date", "Розвантажено (факт)"],
        customs: ["doc_date", "customs_date", "Дата митного оформлення"],
    };
    const ROWS = {
        order: ["truck", "trailer", "driver", "phone", "planL", "planU", "lc", "la", "uc", "ua", "border", "cargo", "code", "shipper", "consignee"],
        cmr: ["truck", "trailer", "driver", "factL", "factU", "lc", "la", "uc", "ua", "cargo", "code", "shipper", "consignee"],
        customs: ["truck", "trailer", "customs", "lc", "uc", "border", "cargo", "code", "shipper", "consignee"],
        invoice: ["truck", "trailer"], act: ["truck", "trailer"], vehicle: ["truck", "trailer"],
        contract: [], other: ["truck", "trailer", "driver", "phone", "cargo"],
    };
    const CONTRACT_ROWS = [["contract_no", "contract_no", "№ договору"], ["contract_date", "contract_date", "Дата договору"]];
    const DATE = /date/, OURS = /грандар|grandar/i;
    const LAT = { А: "A", В: "B", С: "C", Е: "E", Н: "H", І: "I", К: "K", М: "M", О: "O", Р: "P", Т: "T", Х: "X", У: "Y" };

    const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
    const day = (v) => String(v || "").slice(0, 10).split("-").reverse().join(".");
    const money = (v, c) => `${Number(v).toLocaleString("uk-UA", { maximumFractionDigits: 2 })} ${c || ""}`.trim();
    const n = (v) => parseFloat(String(v ?? "").replace(/\s/g, "").replace(",", ".")) || 0;
    const flat = (v) => String(v ?? "").toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
    const plate = (v) => String(v ?? "").toUpperCase().replace(/[АВСЕНІКМОРТХУ]/g, (c) => LAT[c]).replace(/[^\p{L}\p{N}]/gu, "");

    const readable = (name) => /\.(pdf|jpe?g|png|webp|heic|heif)$/i.test(name || "");

    function same(field, a, b) {
        if (/plate/.test(field)) return plate(a) === plate(b);
        if (/phone/.test(field)) return String(a).replace(/\D/g, "").slice(-9) === String(b).replace(/\D/g, "").slice(-9);
        if (DATE.test(field)) return String(a).slice(0, 10) === String(b).slice(0, 10);
        if (/address/.test(field)) return flat(a) === flat(b) || flat(String(a).split(",")[0]) === flat(String(b).split(",")[0]);
        return flat(a) === flat(b);
    }

    /* Рядки порівняння: state = new (в угоді порожньо) / same / diff */
    function compare(doc, target, scope, countries) {
        const defs = scope === "deal" ? (ROWS[doc.type] || ROWS.other).map((k) => R[k]) : CONTRACT_ROWS;
        return defs.map(([from, to, label]) => {
            let v = doc[from];
            if (scope !== "deal" && from === "contract_no") v = doc.contract_no || doc.doc_number;
            if (scope !== "deal" && from === "contract_date") v = doc.contract_date || doc.doc_date;
            if (/country/.test(from) && v) v = countries.find((c) => (window.furaCountryCode?.(c) || "").toUpperCase() === v);
            if (!v) return null;
            if (from === "driver_phone") v = String(v).replace(/\D/g, "").replace(/^0(\d{9})$/, "380$1");
            const now = target[to] || "";
            const state = !now ? "new" : same(to, v, now) ? "same" : "diff";
            const unsure = (doc.unsure || []).includes(from);
            return { to, label, value: v, now, state, unsure, on: state === "new" && !unsure, warn: state === "diff" && /plate/.test(to) };
        }).filter(Boolean);
    }

    /* Сума з рахунку / акта / заявки проти калькуляції угоди */
    function moneyCheck(doc, deal) {
        if (!doc.amount || !doc.currency) return null;
        const income = doc.type === "order" ? OURS.test(doc.carrier || "") : OURS.test(doc.issuer || "");
        const [rate, cur, side] = income ? ["in_rate", "in_cur", "доходи"] : ["out_rate", "out_cur", "витрати"];
        const sums = (Array.isArray(deal.services) ? deal.services : [])
            .filter((r) => n(r[rate]) && String(r[cur] || "").toUpperCase() === doc.currency).map((r) => (n(r.qty) || 1) * n(r[rate]));
        if (!sums.length) return { ok: null, text: `у калькуляції (${side}) немає суми в ${doc.currency}` };
        const total = sums.reduce((a, b) => a + b, 0);
        const ok = [total, ...sums].some((s) => Math.abs(s - doc.amount) < 0.02);
        return { ok, text: ok ? `збігається з калькуляцією (${side})` : `у калькуляції (${side}): ${money(total, doc.currency)}` };
    }

    function panelHtml(f, target, scope, countries) {
        const doc = f.ocr.doc, rows = compare(doc, target, scope, countries);
        const show = (to, v) => esc(DATE.test(to) ? day(v) : v);
        const badge = (r) => r.state === "same" ? `<span class="dr-b ok">збігається</span>`
            : r.state === "new" ? `<span class="dr-b new">в угоді порожньо</span>`
            : `<span class="dr-b ${r.warn ? "bad" : "diff"}">${r.warn ? "не збігається!" : "відрізняється"}</span>`;
        const m = scope === "deal" ? moneyCheck(doc, target) : null;
        const facts = [
            doc.doc_number && `№ ${esc(doc.doc_number)}`, doc.doc_date && `від ${day(doc.doc_date)}`,
            doc.issuer && `Виставив: ${esc(doc.issuer)}${doc.issuer_edrpou ? ` (${esc(doc.issuer_edrpou)})` : ""}`, doc.payer && `Платник: ${esc(doc.payer)}`,
            doc.type !== "invoice" && doc.type !== "act" && doc.carrier && `Перевізник: ${esc(doc.carrier)}`,
            doc.weight && `Вага: ${esc(doc.weight)}`, doc.packages && `Місць: ${esc(doc.packages)}`,
            scope === "deal" && doc.contract_no && `Договір № ${esc(doc.contract_no)}${doc.contract_date ? ` від ${day(doc.contract_date)}` : ""}`,
        ].filter(Boolean);
        const kind = scope === "deal" && KIND[doc.type] && KIND[doc.type] !== f.kind ? KIND[doc.type] : "";
        const active = rows.some((r) => r.state !== "same") || kind;
        return `<div class="dr-panel" data-drpanel="${esc(f.path)}">
            <div class="dr-head"><b>${TYPE[doc.type] || TYPE.other}</b>${facts.length ? `<span>${facts.join(" · ")}</span>` : ""}</div>
            ${m ? `<div class="dr-note ${m.ok === false ? "bad" : m.ok ? "ok" : ""}"><i class="bx bx-money"></i> <span>Сума в документі <b>${money(doc.amount, doc.currency)}</b>${doc.vat ? ` (${esc(doc.vat)})` : ""} — ${esc(m.text)}</span></div>` : ""}
            ${doc.remarks ? `<div class="dr-note bad"><i class="bx bx-error"></i> <span>Застереження в документі: ${esc(doc.remarks)}</span></div>` : ""}
            ${f.ocr.pages_total > f.ocr.pages ? `<div class="dr-note">Прочитано перші ${esc(f.ocr.pages)} із ${esc(f.ocr.pages_total)} сторінок</div>` : ""}
            ${rows.length ? `<div class="dr-scroll"><table class="dr-table"><thead><tr><th></th><th>Поле</th><th>У документі</th><th>${scope === "deal" ? "В угоді" : "У картці"}</th></tr></thead><tbody>
            ${rows.map((r) => `<tr class="${r.state}"><td>${r.state === "same" ? "" : `<input type="checkbox" data-drf="${r.to}" aria-label="Внести: ${r.label}" ${r.on ? "checked" : ""}/>`}</td>
                <td>${r.label}<br>${badge(r)}</td><td><b>${show(r.to, r.value)}</b>${r.unsure ? ` <span class="dr-b diff" title="Нечітко в документі — звірте зі сканом">перевірте</span>` : ""}</td>
                <td>${r.now ? show(r.to, r.now) : "—"}</td></tr>`).join("")}</tbody></table></div>`
                : `<div class="dv-sub">Полів, які можна внести, у документі не знайдено.</div>`}
            <div class="dr-bar">
                ${kind ? `<label class="dv-check"><input type="checkbox" data-drkind="${esc(kind)}" checked/> Змінити тип файлу на «${esc(kind)}»</label>` : ""}
                ${active ? `<button type="button" class="btn btn-primary" data-drapply>Внести відмічене</button>` : rows.length && m?.ok !== false ? `<span class="dv-sub">Усе збігається ✓</span>` : ""}
                <button type="button" class="btn btn-secondary" data-dragain title="Прочитати документ ще раз">Зчитати знову</button>
            </div></div>`;
    }

    /* Фото зменшуємо до 2000 px: дешевше й швидше, а текст лишається читабельним */
    async function shrink(blob) {
        let bmp;
        try { bmp = await createImageBitmap(blob, { imageOrientation: "from-image" }); }
        catch { throw new Error("Браузер не відкриває це фото (HEIC?). Збережіть його як JPG."); }
        const k = Math.min(1, 2000 / Math.max(bmp.width, bmp.height));
        const c = document.createElement("canvas");
        c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
        const g = c.getContext("2d");
        g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height);
        g.drawImage(bmp, 0, 0, c.width, c.height);
        return { media_type: "image/jpeg", data: c.toDataURL("image/jpeg", 0.88).split(",")[1] };
    }

    async function read(sb, f, fallbackBucket, by) {
        const bucket = f.bucket || fallbackBucket;
        let body = { bucket, path: f.path };
        if (!/\.pdf$/i.test(f.name)) {
            const { data, error } = await sb.storage.from(bucket).download(f.path);
            if (error) throw new Error("Не вдалося відкрити файл: " + error.message);
            body = { images: [await shrink(data)] };
        }
        const { data, error } = await sb.functions.invoke("fura-docs", { body });
        if (error) {
            const res = error.context;
            const msg = await res?.json?.().then((j) => j.error, () => "");
            if (msg) throw new Error(msg);
            throw new Error(!res?.status || res.status === 404 ? "Читання документів ще не ввімкнене: у Supabase треба додати функцію fura-docs." : `Помилка сервера (${res.status})`);
        }
        return { at: new Date().toISOString(), by: by || null, pages: data.pages, pages_total: data.pages_total, doc: data.doc };
    }

    /* Що відмітила людина → { patch, kind } */
    function picked(panel, f, target, scope, countries) {
        const rows = compare(f.ocr.doc, target, scope, countries), patch = {};
        panel.querySelectorAll("[data-drf]:checked").forEach((cb) => {
            const r = rows.find((x) => x.to === cb.dataset.drf);
            if (r) patch[r.to] = r.value;
        });
        return { patch, kind: panel.querySelector("[data-drkind]:checked")?.dataset.drkind || "" };
    }

    window.furaDocs = { readable, read, panelHtml, picked, compare, moneyCheck };
})();

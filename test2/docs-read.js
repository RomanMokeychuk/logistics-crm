/* FURA — читання документів в угоді (кнопка «Зчитати» біля файлу, вкладка «Файли і договори»).
 * Типово — БЕЗКОШТОВНО, прямо в браузері: PDF з текстом читаємо як є (pdf.js), скан і фото —
 * розпізнаванням Tesseract (як у «Перекладачі»), далі поля шукаємо за правилами (parse).
 * Платно й точніше — функція fura-docs (Claude), лише за окремою кнопкою.
 * Тут же — порівняння з угодою і внесення того, що людина відмітила.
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
            return { to, label, value: v, now, state, unsure, on: state === "new" && !unsure && !doc.local, warn: state === "diff" && /plate/.test(to) };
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
            ${doc.local ? `<div class="dr-note"><i class="bx bx-info-circle"></i> <span>Безкоштовне розпізнавання${f.ocr.source === "text" ? " (текст із PDF)" : ""}: звірте значення з документом і відмітьте, що внести.</span></div>` : ""}
            ${rows.length ? `<div class="dr-scroll"><table class="dr-table"><thead><tr><th></th><th>Поле</th><th>У документі</th><th>${scope === "deal" ? "В угоді" : "У картці"}</th></tr></thead><tbody>
            ${rows.map((r) => `<tr class="${r.state}"><td>${r.state === "same" ? "" : `<input type="checkbox" data-drf="${r.to}" aria-label="Внести: ${r.label}" ${r.on ? "checked" : ""}/>`}</td>
                <td>${r.label}<br>${badge(r)}</td><td><b>${show(r.to, r.value)}</b>${r.unsure ? ` <span class="dr-b diff" title="Нечітко в документі — звірте зі сканом">перевірте</span>` : ""}</td>
                <td>${r.now ? show(r.to, r.now) : "—"}</td></tr>`).join("")}</tbody></table></div>`
                : `<div class="dv-sub">Полів, які можна внести, у документі не знайдено.</div>`}
            <div class="dr-bar">
                ${kind ? `<label class="dv-check"><input type="checkbox" data-drkind="${esc(kind)}" checked/> Змінити тип файлу на «${esc(kind)}»</label>` : ""}
                ${active ? `<button type="button" class="btn btn-primary" data-drapply>Внести відмічене</button>` : rows.length && m?.ok !== false ? `<span class="dv-sub">Усе збігається ✓</span>` : ""}
                <button type="button" class="btn btn-secondary" data-dragain title="Прочитати документ ще раз">Зчитати знову</button>
                ${doc.local ? `<button type="button" class="btn btn-secondary" data-drpaid title="Claude читає рукопис, печатки й таблиці краще — витрачає Claude API">Точніше через Claude (платно)</button>` : ""}
            </div>
            ${f.ocr.text ? `<details class="dr-text"><summary>Розпізнаний текст</summary><pre>${esc(f.ocr.text)}</pre></details>` : ""}</div>`;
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

    async function read(sb, f, fallbackBucket, by, { paid = false, say = () => {} } = {}) {
        const bucket = f.bucket || fallbackBucket;
        if (!paid) return readLocal(sb, f, bucket, by, say);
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

    /* ================= Безкоштовне читання ================= */
    const TESS_URL = "https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js";
    const PDFJS_URL = "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js";
    const PDFJS_WORKER = "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js";
    const LANGS = ["ukr", "rus", "eng", "pol"];
    const LOCAL_PAGES = 3; // реквізити — на перших сторінках; кожна сторінка скану — кілька секунд
    const loadJs = (src) => new Promise((res, rej) => {
        if (document.querySelector(`script[src="${src}"]`)?.dataset.ok) return res();
        const sc = document.createElement("script");
        sc.src = src;
        sc.onload = () => { sc.dataset.ok = 1; res(); };
        sc.onerror = () => { sc.remove(); rej(new Error("Не вдалося завантажити модуль розпізнавання. Перевірте інтернет.")); };
        document.head.appendChild(sc);
    });
    let worker = null, onLog = null;
    async function getWorker(say) {
        if (worker) return worker;
        await loadJs(TESS_URL);
        say("Готую розпізнавання (перший раз — до хвилини)…");
        worker = window.Tesseract.createWorker(LANGS, 1, { logger: (m) => onLog?.(m) }).catch((e) => { worker = null; throw e; });
        return worker;
    }

    async function readLocal(sb, f, bucket, by, say) {
        const { data: blob, error } = await sb.storage.from(bucket).download(f.path);
        if (error) throw new Error("Не вдалося відкрити файл: " + error.message);
        let text = "", source = "ocr", pages = 1, total = 1, canvases = [];
        if (/\.pdf$/i.test(f.name) || blob.type === "application/pdf") {
            await loadJs(PDFJS_URL);
            window.pdfjsLib.GlobalWorkerOptions.workerSrc = PDFJS_WORKER;
            let pdf;
            try { pdf = await window.pdfjsLib.getDocument({ data: await blob.arrayBuffer() }).promise; }
            catch (e) { throw new Error(/password/i.test(e?.name + e?.message) ? "PDF захищений паролем — збережіть його без захисту" : "PDF пошкоджений — не вдалося відкрити"); }
            total = pdf.numPages; pages = Math.min(total, LOCAL_PAGES);
            // 1) PDF, створений на комп'ютері, вже містить текст — беремо його: швидко й без помилок
            const parts = [];
            for (let i = 1; i <= pages; i++) parts.push(pdfLines(await (await pdf.getPage(i)).getTextContent()));
            text = parts.join("\n");
            if (text.replace(/\s/g, "").length > 80) source = "text";
            else {
                // 2) скан у PDF — малюємо сторінки й розпізнаємо
                for (let i = 1; i <= pages; i++) {
                    say(`Відкриваю сторінку ${i} з ${pages}…`);
                    const page = await pdf.getPage(i), v0 = page.getViewport({ scale: 1 });
                    const vp = page.getViewport({ scale: Math.min(4, 2400 / v0.width) });
                    const c = document.createElement("canvas");
                    c.width = Math.round(vp.width); c.height = Math.round(vp.height);
                    const g = c.getContext("2d"); g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height);
                    await page.render({ canvasContext: g, viewport: vp }).promise;
                    canvases.push(c);
                }
            }
        } else {
            let bmp;
            try { bmp = await createImageBitmap(blob, { imageOrientation: "from-image" }); }
            catch { throw new Error("Браузер не відкриває це фото (HEIC?). Збережіть його як JPG."); }
            const k = Math.min(3, Math.max(1, 2400 / Math.max(bmp.width, bmp.height)), 3200 / Math.max(bmp.width, bmp.height));
            const c = document.createElement("canvas");
            c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
            canvases.push(Object.assign(c, { _bmp: bmp }));
        }
        if (canvases.length) {
            const w = await getWorker(say);
            const out = [];
            for (let i = 0; i < canvases.length; i++) {
                const c = canvases[i], g = c.getContext("2d");
                if (c._bmp) { g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height); g.drawImage(c._bmp, 0, 0, c.width, c.height); }
                // сірий і контрастніший — Tesseract читає краще
                const t = document.createElement("canvas"); t.width = c.width; t.height = c.height;
                const tg = t.getContext("2d"); tg.filter = "grayscale(1) contrast(1.3)"; tg.drawImage(c, 0, 0);
                onLog = (m) => m.status === "recognizing text" && say(`Розпізнаю${canvases.length > 1 ? ` ${i + 1}/${canvases.length}` : ""}… ${Math.round((m.progress || 0) * 100)}%`);
                try {
                    await w.setParameters({ tessedit_pageseg_mode: "3", preserve_interword_spaces: "1" });
                    out.push((await w.recognize(t)).data.text || "");
                } finally { onLog = null; }
            }
            text = out.join("\n");
        }
        if (text.replace(/\s/g, "").length < 15) throw new Error("Тексту в документі не знайдено. Спробуйте чіткіше фото (рівно, без тіні) або «Точніше через Claude».");
        return { at: new Date().toISOString(), by: by || null, mode: "free", source, pages, pages_total: total, doc: parse(text), text: text.slice(0, 6000) };
    }

    // текст PDF → рядки за висотою на сторінці
    function pdfLines(tc) {
        const rows = [];
        tc.items.forEach((it) => {
            if (!it.str?.trim()) return;
            const y = Math.round(it.transform[5]), x = it.transform[4];
            let row = rows.find((r) => Math.abs(r.y - y) <= 3);
            if (!row) rows.push((row = { y, items: [] }));
            row.items.push({ x, s: it.str });
        });
        return rows.sort((a, b) => b.y - a.y).map((r) => r.items.sort((a, b) => a.x - b.x).map((i) => i.s).join(" ").replace(/\s+/g, " ").trim()).join("\n");
    }

    /* ---------- Пошук полів у тексті за правилами (без ШІ) ---------- */
    const CUR = [[/€|\bEUR\b|(?<!\p{L})ЄВРО(?!\p{L})|\bEURO\b/iu, "EUR"], [/₴|\bUAH\b|(?<!\p{L})грн\.?(?=\s|$|[,;)])/iu, "UAH"], [/\$|\bUSD\b|(?<!\p{L})дол/iu, "USD"], [/\bPLN\b|\bzł/i, "PLN"]];
    const NUM = "(\\d{1,3}(?:[ \\u00a0.]\\d{3})+(?:[.,]\\d{1,2})?|\\d+(?:[.,]\\d{1,2})?)";
    const PL = "[ABCEHIKMOPTXАВСЕНІКМОРТХ]";
    const UA_PLATE = new RegExp(`(?<![\\p{L}\\d])${PL}{2}[ -]?\\d{4}[ -]?${PL}{2}(?![\\p{L}\\d])`, "gu");
    const LABEL_PLATE = /(тягач|авто(?:мобіль)?|вантажівк|причіп|причеп|прицеп|напівпричіп|полуприцеп|naczep|przyczep|ciągnik|truck|trailer|kennzeichen|nr\.?\s*rej|д\/?н|держ\.?\s*номер|номер\s+(?:тз|авто))[^\n]{0,25}?[:\s]\s*([A-ZА-ЯІ]{1,3}[ -]?\d{2,5}[ -]?[A-ZА-ЯІ0-9]{0,3})(?:\s*[\/,]\s*([A-ZА-ЯІ]{1,3}[ -]?\d{2,5}[ -]?[A-ZА-ЯІ0-9]{0,3}))?/gi;

    function isoOf(dd, mm, yy) {
        let y = +yy; if (y < 100) y += 2000;
        const iso = `${y}-${String(mm).padStart(2, "0")}-${String(dd).padStart(2, "0")}`;
        const d = new Date(iso + "T00:00:00Z");
        return y >= 2020 && y <= 2035 && !isNaN(+d) && d.toISOString().slice(0, 10) === iso ? iso : null;
    }
    const DATE_RE = /(?<!\d)(\d{1,2})[.\/-](\d{1,2})[.\/-](\d{4}|\d{2})(?!\d)/g;
    const datesIn = (s) => [...String(s).matchAll(DATE_RE)].map((m) => isoOf(m[1], m[2], m[3])).filter(Boolean);
    const curOf = (s) => CUR.find(([re]) => re.test(s))?.[1] || null;
    const amt = (v) => {
        let s = String(v).replace(/[\s\u00a0]/g, "");
        const m = s.match(/^(.*)[.,](\d{1,2})$/);
        s = m ? `${m[1].replace(/[.,]/g, "")}.${m[2]}` : s.replace(/[.,]/g, "");
        return Number(s) || null;
    };
    const after = (text, re, max = 90) => {
        const m = text.match(re);
        return m ? m[m.length - 1].replace(/[|_]+/g, " ").replace(/\s+/g, " ").trim().slice(0, max).replace(/[,;:.\s]+$/, "") || null : null;
    };

    function parse(raw) {
        const text = String(raw || "").replace(/\r/g, "").replace(/[ \t\u00a0]+/g, " ");
        const lines = text.split("\n").map((l) => l.trim()).filter(Boolean);
        const doc = { local: true, unsure: [] };
        const head = lines.slice(0, 15).join("\n");
        doc.type =
            /\bCMR\b|міжнародна товарно-транспортна|международная товарно-транспортная|list przewozowy|frachtbrief/i.test(text) ? "cmr"
            : /договір[- ]заявк|договор[- ]заявк|заявк[аи] на (?:перевезення|перевозку|транспорт)|zlecenie (?:transportowe|przewozu)|transport order|transportauftrag/i.test(text) ? "order"
            : /(?<!\p{L})акт(?!\p{L})[^\n]{0,40}(?:наданих|надання|виконаних|виконання|оказанных|оказания|выполненных|приймання|приема)/iu.test(head) ? "act"
            : /рахун(?:ок|ку)|сч[её]т(?:-фактура| на оплату)|\binvoice\b|faktura|rechnung/i.test(head) ? "invoice"
            : /митна декларац|таможенная декларац|\bMRN\b|\bT1\b|\bEX-?1\b|\bSAD\b/i.test(text) ? "customs"
            : /свідоцтво про реєстрацію (?:транспортного|ТЗ)|техпаспорт|dowód rejestracyjny|zulassungsbescheinigung/i.test(text) ? "vehicle"
            : /^\s*(?:договір|договор|umowa|contract)(?!\p{L})/imu.test(head) ? "contract" : "other";

        // «№» Tesseract часто читає як «Ме», «Мо», «N2», «Ne»
        const NO = /(?:№|N[°ºo2e]\.?|(?<!\p{L})[МM][еeоo](?!\p{L})|\bNr\.?|\bNo\.?)\s*([A-ZА-ЯІ0-9][\w\/.\-]{0,24})/iu;
        const TITLE = /рахун|сч[её]т|invoice|faktura|rechnung|(?<!\p{L})акт(?!\p{L})|\bCMR\b|заявк|zlecen|order|auftrag|декларац|договір|договор|umowa|contract/iu;
        const numLine = lines.slice(0, 15).find((l) => TITLE.test(l) && NO.test(l) && !/^\s*(?:до\s+)?(?:договор|договір|umow)\S*\s*:/i.test(l))
            || lines.slice(0, 15).find((l) => NO.test(l) && !/договор|договір|umow|contract/i.test(l)) || "";
        doc.doc_number = after(numLine, NO, 30);
        doc.doc_date = datesIn(numLine)[0] || datesIn(head)[0] || datesIn(text)[0] || null;

        // номери авто: спершу з підписом (тягач / причіп), потім усі українські номери в тексті
        const plates = [];
        const add = (v, role) => {
            const p = String(v || "").toUpperCase().replace(/[АВСЕНІКМОРТХ]/g, (c) => LAT[c]).replace(/[^A-Z0-9]/g, "");
            if (p.length < 5 || p.length > 10 || !/\d/.test(p) || !/[A-Z]/.test(p) || plates.some((x) => x.p === p)) return;
            plates.push({ p, role });
        };
        for (const m of text.matchAll(LABEL_PLATE)) {
            const trailer = /прич|прицеп|naczep|przyczep|trailer/i.test(m[1]);
            add(m[2], m[3] ? "truck" : trailer ? "trailer" : "truck");
            if (m[3]) add(m[3], "trailer");
        }
        for (const m of text.matchAll(UA_PLATE)) add(m[0], "");
        const truck = plates.find((x) => x.role === "truck") || plates.find((x) => !x.role);
        const trailer = plates.find((x) => x.role === "trailer") || plates.find((x) => !x.role && x !== truck);
        if (truck) doc.truck_plate = truck.p;
        if (trailer) doc.trailer_plate = trailer.p;

        doc.driver_name = after(text, /(?:[Вв]одій|[Вв]одитель|[Kk]ierowca|[Dd]river|[Ff]ahrer|ВОДІЙ|ВОДИТЕЛЬ)[^\n:]{0,20}?[:\s]\s*([А-ЯІЇЄҐA-ZŁŚŻŹĆ][\p{L}'’-]+(?:\s+[А-ЯІЇЄҐA-ZŁŚŻŹĆ][\p{L}'’.-]+){1,2})/u, 80);
        const phone = (text.match(/(?:\+?\s?3\s?8)?\s?\(?0\d{2}\)?[\s-]?\d{3}[\s-]?\d{2}[\s-]?\d{2}/) || [])[0];
        if (phone) { const d = phone.replace(/\D/g, ""); doc.driver_phone = d.length === 10 ? "38" + d : d; }
        doc.issuer_edrpou = (text.match(/(?:ЄДРПОУ|ЕДРПОУ|ЄДРПОУ|код\s+(?:за\s+)?ЄДРПОУ)\D{0,12}(\d{8,10})\b/i) || [])[1] || null;
        doc.cargo_code = (text.match(/(?:УКТ\s?ЗЕД|УКТЗЕД|\bHS\b|код товар[уа])\D{0,12}(\d{4,10})/i) || [])[1] || null;
        const w = text.match(new RegExp(`${NUM}\\s?(кг|kg)(?!\\p{L})`, "iu"));
        if (w) doc.weight = `${w[1]} кг`;
        doc.packages = after(text, /(?:кількість місць|к-?ть місць|кол-?во мест|ilość sztuk|packages)[^\d\n]{0,10}(\d{1,5})/i, 10);

        const con = text.match(/(?:договор[уа]?|договір|umow[ya])[\s:]*(?:№|N[°ºo]?\.?|nr\.?)\s*([\w\/.\-]{1,25})(?:[^\n\d]{0,12}(\d{1,2}[.\/]\d{1,2}[.\/]\d{2,4}))?/i);
        if (con) { doc.contract_no = con[1].replace(/[.,]$/, ""); doc.contract_date = con[2] ? datesIn(con[2])[0] || null : null; }
        if (doc.type === "contract") { doc.contract_no = doc.contract_no || doc.doc_number; doc.contract_date = doc.contract_date || doc.doc_date; }

        const firm = (v) => v && v.split(/,?\s*(?:код|ЄДРПОУ|ЕДРПОУ|ИНН|NIP|VAT|IBAN|р\/р|п\/р|тел)/i)[0].trim() || null;
        doc.issuer = firm(after(text, /(?:постачальник|виконавець|продавець|поставщик|исполнитель|seller|sprzedawca|wystawca)\s*[:\-]?\s*([^\n]{3,90})/i, 120));
        doc.payer = firm(after(text, /(?:покупець|платник|замовник|покупатель|плательщик|заказчик|buyer|nabywca|płatnik)\s*[:\-]?\s*([^\n]{3,90})/i, 120));
        if (doc.type === "cmr" || doc.type === "order") {
            doc.shipper = after(text, /(?:відправник|отправитель|nadawca|absender|sender)[^\n:]{0,25}[:\n]\s*([^\n]{3,90})/i, 120);
            doc.consignee = after(text, /(?:одержувач|получатель|odbiorca|empfänger|consignee)[^\n:]{0,25}[:\n]\s*([^\n]{3,90})/i, 120);
            doc.carrier = after(text, /(?:перевізник|перевозчик|przewoźnik|frachtführer|carrier)[^\n:]{0,25}[:\n]\s*([^\n]{3,90})/i, 120);
        }

        // сума: рядок «Всього / Разом / До сплати / Фрахт», інакше — найбільша сума з валютою
        const money = [];
        lines.forEach((l, i) => {
            const cur = curOf(l) || curOf(lines[i + 1] || "");
            if (!cur) return;
            for (const m of l.matchAll(new RegExp(NUM, "g"))) {
                const v = amt(m[1]);
                if (v && v >= 10 && !/^(19|20)\d\d$/.test(m[1]) && !DATE_RE.test(l.slice(Math.max(0, m.index - 6), m.index + m[1].length + 6))) money.push({ v, cur, key: /всього|разом|до сплати|итого|всего|к оплате|сума|сумма|total|razem|do zapłaty|фрахт|ставка|вартість|стоимость|frachtu/i.test(l) });
                DATE_RE.lastIndex = 0;
            }
        });
        const best = money.filter((x) => x.key).sort((a, b) => b.v - a.v)[0] || money.sort((a, b) => b.v - a.v)[0];
        if (best) { doc.amount = best.v; doc.currency = best.cur; }
        doc.vat = /без\s+ПДВ|без\s+НДС|не\s+(?:є\s+)?платник(?:ом)?\s+ПДВ/i.test(text) ? "Без ПДВ" : /ПДВ\s*0\s*%|НДС\s*0\s*%/i.test(text) ? "ПДВ 0%" : /ПДВ|НДС|VAT|(?<!\p{L})нетто(?!\p{L})/iu.test(text) && /20\s*%/.test(text) ? "З ПДВ 20%" : null;
        doc.remarks = doc.type === "cmr" ? after(text, /(?:застереження|оговорки|zastrzeżenia|vorbehalte|reservations)[^\n:]{0,40}[:\n]\s*([^\n]{4,200})/i, 300) : null;
        Object.keys(doc).forEach((k) => doc[k] == null && delete doc[k]);
        return doc;
    }

    window.furaDocs = { readable, read, panelHtml, picked, compare, moneyCheck, parse };
})();

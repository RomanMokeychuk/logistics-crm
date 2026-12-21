/* ================================================================= *
 * FURA — «ЗАРАЗ У ЧЕРЗІ НА КОРДОНІ» в картці перевізника              *
 * Показується, лише якщо машини цього ЄДРПОУ є в «Черзі» (echerha_*). *
 * Підключається на carriers.html після script.js.                       *
 * ================================================================= */
(function () {
    const client = typeof sbClient !== "undefined" ? sbClient : null;
    if (!client) return;
    if (!document.querySelector('link[href^="echerha.css"]')) {
        const l = document.createElement("link");
        l.rel = "stylesheet";
        l.href = "echerha.css?v=202612091525-p20261221";
        document.head.appendChild(l);
    }
    const esc = (s) =>
        String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#039;" })[c]);
    const dShort = (v) => {
        const m = String(v || "").match(/^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}:\d{2}))?/);
        return m ? `${m[3]}.${m[2]}${m[4] ? " " + m[4] : ""}` : "—";
    };
    let seq = 0;

    // Прогноз рейсу бере ядро підбору з request-match.js (та сама логіка, що й «Зворотні»)
    let libP = null;
    function lib() {
        if (window.furaQueueMatch?.lib) return Promise.resolve(window.furaQueueMatch.lib);
        if (!libP) libP = new Promise((res) => {
            const sc = document.createElement("script");
            sc.src = "request-match.js?v=12091721-p20261221";
            sc.onload = () => res(window.furaQueueMatch?.lib || null);
            sc.onerror = () => res(null);
            document.head.appendChild(sc);
        });
        return libP;
    }
    async function exportRoutes(variants) {
        let r = await client.from("carrier_routes").select("edrpou, country, records, border, borders, cities, plates").eq("direction", "Експорт").in("edrpou", variants);
        if (r.error) r = await client.from("carrier_routes").select("edrpou, country, records, border, plates").eq("direction", "Експорт").in("edrpou", variants);
        return r.data || [];
    }
    const nice = (c) => { const x = String(c || "").toLowerCase(); return x.charAt(0).toUpperCase() + x.slice(1); };
    const fmt = (d) => d.toLocaleDateString("uk-UA", { day: "2-digit", month: "2-digit" });
    function forecastHtml(f) {
        if (!f) return `<div class="eqc-fc muted">Куди їде — невідомо: немає митних даних і напрямків у картці.</div>`;
        const where = `${esc(nice(f.country))}${f.cities.length ? ` (${esc(f.cities.join(", "))})` : ""}`;
        const sure = f.src === "card" ? "за напрямками в картці" : f.own ? "ця машина вже так їздила" : f.conf >= 0.6 ? "часто туди возить" : "найімовірніше";
        return `<div class="eqc-fc">
            <span>→ <b>${where}</b> <i>${esc(sure)}</i>${f.alt?.length ? ` · або ${esc(f.alt.map(nice).join(", "))}` : ""}</span>
            <span class="eqc-chip">${f.empty ? "порожній, під завантаження" : "там"} ~${fmt(f.arrive)}</span>
            <span class="eqc-chip">в Україні ~${fmt(f.back)}</span>
            <span class="eqc-chip good">вільний в Україні ~${fmt(f.free || f.back)}</span>
        </div>`;
    }

    async function renderCard(item) {
        const body = document.getElementById("carrierCardBody");
        const my = ++seq;
        body?.querySelector("#eqCardBox")?.remove();
        const digits = String(item?.edrpou || "").replace(/\D/g, "");
        if (!body || !digits) return;
        const bare = digits.replace(/^0+/, "");
        const variants = [...new Set([digits, bare, bare.padStart(8, "0")])];
        try {
            const { data: sync } = await client.from("echerha_sync").select("sync_id, synced_at").eq("id", 1).maybeSingle();
            if (!sync?.sync_id) return;
            const { data } = await client
                .from("echerha_queue")
                .select("checkpoint, country, qtype, edrpou, entry_at, tractor, trailer, trailer_body, note")
                .eq("sync_id", sync.sync_id)
                .in("edrpou", variants)
                .order("entry_at", { ascending: true })
                .limit(50);
            if (my !== seq || !data?.length) return;
            const [L, routes] = await Promise.all([lib(), exportRoutes(variants)]);
            if (my !== seq) return;
            const fc = (r) => { try { return L ? L.tripForecast(r, routes, item.destinations) : null; } catch (e) { return null; } };
            const box = document.createElement("div");
            box.id = "eqCardBox";
            box.className = "eqc";
            box.innerHTML =
                `<div class="eqc-title"><i class="bx bxs-truck"></i> Зараз у черзі на кордоні: ${data.length} маш.` +
                `<a href="echerha.html?q=${encodeURIComponent(bare || digits)}" target="_top" title="Відкрити «Чергу» з машинами цього перевізника">Відкрити «Чергу» →</a></div>` +
                data.map((r) => `<div class="eqc-row">
                    <b>${esc(String(r.checkpoint).replace(/\s*\(для[^)]*\)\s*$/, ""))}</b>
                    <span>в'їзд ${dShort(r.entry_at)}</span>
                    <span class="eq-mono">${esc(r.tractor)}${r.trailer ? " / " + esc(r.trailer) : ""}</span>
                    ${r.trailer_body ? `<span class="eq-body">${esc(r.trailer_body)}</span>` : ""}
                    ${r.note ? `<span class="eq-muted">${esc(r.note)}</span>` : ""}
                    ${L ? forecastHtml(fc(r)) : ""}
                </div>`).join("") +
                (L ? `<div class="eq-muted eq-sm" style="margin-top:6px">Прогноз орієнтовний: куди — за митними даними перевізника (або напрямками в картці) і пунктом виїзду; дати — днями з запасом: ~500 км на добу, +1 день на кожен кордон поза ЄС, +2 дні відпочинку водія після 6 діб, розвантаження й завантаження — по 2 робочі дні (вихідні митниця не працює), назад — дорога, 1 день кордон, 3 дні до розвантаження в Україні.</div>` : "") +
                `<div class="eq-muted eq-sm" style="margin-top:6px">Дані «Черги» на ${new Date(sync.synced_at).toLocaleString("uk-UA", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })}</div>`;
            // під основною інформацією (Основне / Контакти / Техніка / Напрямки)
            const grid = body.querySelector(".card-grid");
            const head = body.querySelector(".card-header-block");
            grid ? grid.after(box) : head ? head.after(box) : body.prepend(box);
        } catch (e) {
            console.warn("FURA Черга в картці:", e);
        }
    }

    window.furaEcherha = { renderCard };
})();

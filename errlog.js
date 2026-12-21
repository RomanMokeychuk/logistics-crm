/* FURA · «Помилки»: журнал збоїв у браузерах співробітників (client_errors). Бачать розробник і адмін. */
(function () {
    const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
    const btn = document.getElementById("errLogBtn");
    if (!btn) return;
    const client = () => (typeof sbClient !== "undefined" ? sbClient : null);
    // кнопка лише тим, кому база віддає журнал (розробник / адмін)
    setTimeout(async () => {
        const c = client(); if (!c) return;
        const email = (await c.auth.getUser())?.data?.user?.email || "";
        const { data: me } = await c.from("staff").select("roles, role").ilike("email", email).maybeSingle();
        const roles = [...(Array.isArray(me?.roles) ? me.roles : []), me?.role || ""].join(",");
        if (/(^|,)(dev|admin)(,|$)/.test(roles)) btn.hidden = false;
    }, 1200);
    btn.addEventListener("click", async () => {
        const c = client(); if (!c) return;
        const since = new Date(Date.now() - 7 * 864e5).toISOString();
        const [{ data, error }, { data: staff }] = await Promise.all([
            c.from("client_errors").select("at, email, page, message, source").gte("at", since).order("at", { ascending: false }).limit(1000),
            c.from("staff").select("email, full_name"),
        ]);
        const names = new Map((staff || []).map((s) => [String(s.email || "").toLowerCase(), s.full_name]));
        // групуємо однакові: сторінка + повідомлення
        const g = new Map();
        for (const r of data || []) {
            const k = r.page.split("?")[0] + "|" + r.message;
            const x = g.get(k) || g.set(k, { ...r, n: 0, who: new Set() }).get(k);
            x.n++; x.who.add(names.get(r.email) || r.email || "—");
        }
        const rows = [...g.values()].sort((a, b) => b.n - a.n);
        const fmt = (d) => new Date(d).toLocaleString("uk-UA", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
        const ov = document.createElement("div");
        ov.style.cssText = "position:fixed;inset:0;background:rgba(15,23,42,.45);z-index:3000;display:flex;align-items:center;justify-content:center;padding:20px";
        ov.innerHTML = `<div style="background:#fff;border-radius:16px;max-width:1100px;width:100%;max-height:90vh;overflow:auto;box-shadow:0 20px 60px rgba(0,0,0,.3)">
            <div style="display:flex;align-items:center;gap:10px;padding:14px 18px;border-bottom:1px solid #eee;position:sticky;top:0;background:#fff">
                <b style="font-size:17px">⚠️ Помилки на сторінках — останні 7 днів</b><span style="color:#64748b">${rows.length ? rows.length + " різних" : ""}</span>
                <button type="button" data-x style="margin-left:auto;border:0;background:#f1f5f9;border-radius:8px;width:34px;height:34px;cursor:pointer">✕</button></div>
            ${error ? `<p style="padding:18px;color:#b91c1c">Не вдалося прочитати журнал: ${esc(error.message)}. Можливо, ще не виконано client_errors.sql.</p>`
            : !rows.length ? `<p style="padding:18px">Помилок за тиждень немає 🎉</p>`
            : `<table style="width:100%;border-collapse:collapse;font-size:14px"><thead><tr style="text-align:left;color:#64748b"><th style="padding:8px 14px">Остання</th><th>Хто</th><th>Сторінка</th><th>Помилка</th><th style="padding-right:14px">Разів</th></tr></thead><tbody>
              ${rows.map((r) => `<tr style="border-top:1px solid #f1f5f9"><td style="padding:8px 14px;white-space:nowrap">${fmt(r.at)}</td><td>${esc([...r.who].slice(0, 3).join(", "))}</td><td>${esc(r.page.split("?")[0])}</td><td><code style="font-size:12.5px">${esc(r.message)}</code>${r.source ? `<br><small style="color:#94a3b8">${esc(r.source)}</small>` : ""}</td><td style="padding-right:14px;text-align:center"><b>${r.n}</b></td></tr>`).join("")}
              </tbody></table>`}
        </div>`;
        ov.addEventListener("click", (e) => { if (e.target === ov || e.target.closest("[data-x]")) ov.remove(); });
        document.body.appendChild(ov);
    });
})();

// Generate fura-dark.css: dark-theme overrides derived from every light-theme color in FURA TEST.
const fs = require("fs"), path = require("path"), postcss = require("postcss");
const SRC = process.argv[2], OUT = process.argv[3];
const P = 'html[data-theme="dark"]';
const PX = P + ':not(#fura-x)'; // ручні правки — сильніші за згенеровані

// ---------- colors ----------
const NAMED = { white: [255, 255, 255, 1], black: [0, 0, 0, 1], red: [255, 0, 0, 1], gray: [128, 128, 128, 1], grey: [128, 128, 128, 1], silver: [192, 192, 192, 1], whitesmoke: [245, 245, 245, 1], gainsboro: [220, 220, 220, 1], lightgray: [211, 211, 211, 1], lightgrey: [211, 211, 211, 1], ivory: [255, 255, 240, 1], snow: [255, 250, 250, 1], aliceblue: [240, 248, 255, 1], ghostwhite: [248, 248, 255, 1] };
const COLOR_RX = /#[0-9a-fA-F]{3,8}\b|rgba?\([^)]*\)|hsla?\([^)]*\)|\b(?:white|black|whitesmoke|gainsboro|lightgr[ae]y|silver|ivory|snow|aliceblue|ghostwhite)\b/g;
function parse(s) {
    s = s.trim().toLowerCase();
    if (NAMED[s]) return NAMED[s].slice();
    if (s[0] === "#") {
        let h = s.slice(1);
        if (h.length === 3 || h.length === 4) h = h.split("").map((c) => c + c).join("");
        if (h.length !== 6 && h.length !== 8) return null;
        const n = (i) => parseInt(h.slice(i, i + 2), 16);
        return [n(0), n(2), n(4), h.length === 8 ? n(6) / 255 : 1];
    }
    let m = s.match(/^rgba?\(([^)]*)\)$/);
    if (m) {
        const p = m[1].replace(/\//g, " ").split(/[\s,]+/).filter(Boolean);
        if (p.length < 3) return null;
        const v = (x) => (x.endsWith("%") ? parseFloat(x) * 2.55 : parseFloat(x));
        const a = p[3] === undefined ? 1 : p[3].endsWith("%") ? parseFloat(p[3]) / 100 : parseFloat(p[3]);
        if ([v(p[0]), v(p[1]), v(p[2]), a].some(isNaN)) return null;
        return [v(p[0]), v(p[1]), v(p[2]), a];
    }
    m = s.match(/^hsla?\(([^)]*)\)$/);
    if (m) {
        const p = m[1].replace(/\//g, " ").split(/[\s,]+/).filter(Boolean);
        const [r, g, b] = hsl2rgb(parseFloat(p[0]) / 360, parseFloat(p[1]) / 100, parseFloat(p[2]) / 100);
        return [r, g, b, p[3] === undefined ? 1 : parseFloat(p[3])];
    }
    return null;
}
function rgb2hsl(r, g, b) {
    r /= 255; g /= 255; b /= 255;
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2;
    if (mx === mn) return [0, 0, l];
    const d = mx - mn, s = l > 0.5 ? d / (2 - mx - mn) : d / (mx + mn);
    let h = mx === r ? (g - b) / d + (g < b ? 6 : 0) : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
    return [h / 6, s, l];
}
function hsl2rgb(h, s, l) {
    if (!s) return [l * 255, l * 255, l * 255];
    const q = l < 0.5 ? l * (1 + s) : l + s - l * s, p = 2 * l - q;
    const f = (t) => { t = (t + 1) % 1; return 255 * (t < 1 / 6 ? p + (q - p) * 6 * t : t < 0.5 ? q : t < 2 / 3 ? p + (q - p) * (2 / 3 - t) * 6 : p); };
    return [f(h + 1 / 3), f(h), f(h - 1 / 3)];
}
function fmt([r, g, b, a]) {
    const R = Math.round, h = (x) => R(Math.max(0, Math.min(255, x))).toString(16).padStart(2, "0");
    return a >= 1 ? `#${h(r)}${h(g)}${h(b)}` : `rgba(${R(r)}, ${R(g)}, ${R(b)}, ${+a.toFixed(3)})`;
}
function remap(c, role) {
    const [r, g, b, a] = c;
    const [h, s, l] = rgb2hsl(r, g, b);
    const out = (L, S = s) => fmt([...hsl2rgb(h, Math.min(1, S), Math.max(0, Math.min(1, L))), a]);
    if (role === "bg") {
        if (a < 1) {
            if (l < 0.35 && s < 0.4) return fmt([255, 255, 255, Math.min(0.14, a * 1.25)]); // dark veil on light → light veil on dark
            return null; // light/coloured veils were made for dark surfaces or are tints — keep
        }
        if (l < 0.35) return null;                      // already dark
        if (s >= 0.35 && l <= 0.8) return null;          // solid brand / status colour — keep
        if (s < 0.18 || l > 0.94) return out(0.105 + (1 - l) * 0.55, Math.min(s, 0.18)); // white / near-white surface → neutral dark
        return out(0.15 + (1 - l) * 0.45, s * 0.5);     // pale tint → dark tint of the same hue
    }
    if (role === "text") {
        if (l >= 0.6) return null;                       // light text was for dark backgrounds — keep
        if (s < 0.18) return out(0.93 - l * 0.75, s);
        return out(Math.min(0.8, 0.52 + (0.6 - l) * 0.6), Math.min(s, 0.8));
    }
    if (role === "border") {
        if (a < 1) {
            if (l < 0.35) return fmt([255, 255, 255, Math.min(0.16, a * 1.3)]);
            return null;
        }
        if (l < 0.35) return null;
        if (s >= 0.35 && l <= 0.8) return null;
        if (s < 0.18 || l > 0.94) return out(0.17 + (1 - l) * 0.45, Math.min(s, 0.18));
        return out(0.26, s * 0.55);
    }
    return null;
}
function roleOf(prop) {
    if (/^(background|background-color|background-image)$/.test(prop)) return "bg";
    if (/^(color|-webkit-text-fill-color|caret-color)$/.test(prop)) return "text";
    if (/^(border(-(top|right|bottom|left|block|inline)(-(start|end))?)?(-color)?|outline(-color)?|column-rule(-color)?|text-decoration-color)$/.test(prop)) return "border";
    return null;
}

// ---------- collect css in cascade order ----------
const order = [];
const html = fs.readdirSync(SRC).filter((f) => f.endsWith(".html"));
for (const f of html) { const s = fs.readFileSync(path.join(SRC, f), "utf8"); for (const m of s.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)) order.push([f + "#style", m[1]]); }
const css = fs.readdirSync(SRC).filter((f) => f.endsWith(".css") && f !== "fura-dark.css");
const FIRST = ["style.css"], LAST = ["theme.css", "design.css", "fura-theme.css", "fura-components.css", "fura-workspace.css", "mobile.css"];
for (const f of [...FIRST, ...css.filter((f) => !FIRST.includes(f) && !LAST.includes(f)).sort(), ...LAST]) if (css.includes(f)) order.push([f, fs.readFileSync(path.join(SRC, f), "utf8")]);
for (const f of fs.readdirSync(SRC).filter((f) => f.endsWith(".js")).sort()) {
    const s = fs.readFileSync(path.join(SRC, f), "utf8");
    for (const m of s.matchAll(/`([^`]*\{[^`]*:[^`]*\}[^`]*)`/g)) {
        const t = m[1];
        if (/\$\{/.test(t.replace(/\$\{[^}]*\}/g, (x) => (/^\$\{[a-zA-Z0-9_.]+\}$/.test(x) ? "X" : x)))) continue;
        if (!/[.#a-z][^{<>]*\{[^}<>]*:[^}<>]*;?[^}<>]*\}/i.test(t) || /<\w/.test(t)) continue;
        order.push([f + "#js", t.replace(/\$\{[^}]*\}/g, "x")]);
    }
}
// ---------- vars ----------
const varDefs = new Map(); // name -> Set(values) (only :root/html definitions)
const varRoles = new Map(); // name -> Set(roles)
const roots = [];
for (const [src, text] of order) {
    let root; try { root = postcss.parse(text); } catch (e) { continue; }
    roots.push([src, root]);
    root.walkDecls((d) => {
        if (d.prop.startsWith("--")) {
            const sel = d.parent.selector || "";
            if (/^(:root|html|body)\b/.test(sel.trim())) { if (!varDefs.has(d.prop)) varDefs.set(d.prop, new Set()); varDefs.get(d.prop).add(d.value.trim()); }
            return;
        }
        const role = roleOf(d.prop.toLowerCase());
        for (const m of d.value.matchAll(/var\(\s*(--[\w-]+)/g)) { if (!varRoles.has(m[1])) varRoles.set(m[1], new Set()); varRoles.get(m[1]).add(role || "other"); }
    });
}
const resolveVar = (name, depth = 0) => {
    const vals = varDefs.get(name); if (!vals || vals.size !== 1 || depth > 4) return null;
    let v = [...vals][0];
    return v.replace(/var\(\s*(--[\w-]+)\s*(?:,\s*([^()]*))?\)/g, (all, n, fb) => resolveVar(n, depth + 1) || fb || all);
};
function mapValue(value, role) {
    let changed = false;
    // substitute vars that resolve to plain colours
    let v = value.replace(/var\(\s*(--[\w-]+)\s*(?:,\s*([^()]*))?\)/g, (all, n, fb) => {
        const r = resolveVar(n) || (fb && fb.trim());
        return r && new RegExp(COLOR_RX.source).test(r) ? r : all;
    });
    if (/url\(/.test(v)) return null;
    v = v.replace(COLOR_RX, (m) => { const c = parse(m); if (!c) return m; const n = remap(c, role); if (n && n !== m) { changed = true; return n; } return m; });
    return changed && !/var\(/.test(v) ? v : null;
}
function darkSel(sel) {
    return sel.split(/,(?![^()]*\))/).map((s) => {
        s = s.trim();
        if (/^:root\b/.test(s)) return s.replace(/^:root/, P);
        if (/^html(?=$|[\s.:#\[>~+])/.test(s)) return s.replace(/^html/, P);
        if (/^body(?=$|[\s.:#\[>~+])/.test(s)) return P + " " + s;
        return P + " " + s;
    }).join(",\n");
}
// ---------- emit ----------
const outRoot = postcss.root();
let rules = 0, decls = 0;
for (const [src, root] of roots) {
    root.walkRules((r) => {
        if (r.parent.type === "atrule" && /keyframes$/.test(r.parent.name)) return;
        if (/^\s*(from|to|\d+%)/.test(r.selector)) return;
        const nd = [];
        // a rule painting a solid brand/status background keeps its dark text (gold button → dark label)
        let solidBg = false;
        r.walkDecls((d) => {
            if (roleOf(d.prop.toLowerCase()) !== "bg") return;
            const v = d.value.replace(/var\(\s*(--[\w-]+)\s*(?:,\s*([^()]*))?\)/g, (all, n, fb) => resolveVar(n) || fb || all);
            for (const m of v.match(COLOR_RX) || []) { const c = parse(m); if (!c || c[3] < 0.9) continue; const [, sat, l] = rgb2hsl(c[0], c[1], c[2]); if (sat >= 0.35 && l >= 0.35 && l <= 0.8) solidBg = true; }
        });
        r.walkDecls((d) => {
            const prop = d.prop.toLowerCase();
            if (prop.startsWith("--")) {
                const roles = varRoles.get(d.prop);
                if (!roles || roles.size !== 1) return;
                const role = [...roles][0]; if (role === "other") return;
                const nv = mapValue(d.value, role);
                if (nv) nd.push(postcss.decl({ prop: d.prop, value: nv }));
                return;
            }
            const role = roleOf(prop); if (!role) return;
            if (role === "text" && solidBg) return;
            const nv = mapValue(d.value, role);
            if (nv) nd.push(postcss.decl({ prop: d.prop, value: nv, important: true }));
        });
        if (!nd.length) return;
        const rule = postcss.rule({ selector: darkSel(r.selector) });
        nd.forEach((d) => rule.append(d));
        // keep @media/@supports wrappers
        let node = rule, p = r.parent;
        while (p && p.type === "atrule") { const a = postcss.atRule({ name: p.name, params: p.params }); a.append(node); node = a; p = p.parent; }
        outRoot.append(node); rules++; decls += nd.length;
    });
}
const head = `/* FURA TEST — ТЕМНА ТЕМА. Згенеровано автоматично з кольорів світлої теми (vt/dark.js).
 * Діє лише коли <html data-theme="dark"> (перемикач — меню профілю). Ручні правки — у кінці файлу. */
${P} { color-scheme: dark; background: #0d141c; }
${P} body { background-color: #0f1720 !important; color: #dbe3ee; }
${P} input, ${P} select, ${P} textarea { background-color: #16202b; color: #e2e8f0; border-color: #2b3846; }
${P} ::placeholder { color: #7c8a9c !important; }
${P} img, ${P} video, ${P} canvas { color-scheme: light; }
`;
const tail = `
/* ===== Ручні правки ===== */
/* бокове меню лишається темно-синім, як у світлій темі */
${P} body aside.sidebar.fura-sidebar, ${P} body .fura-sidebar { background: #111a24 !important; background-image: none !important; border-color: rgba(255,255,255,.06) !important; }
${P} body .fura-topbar { background: #111a24 !important; }
${P} body.fw-workspace-host, ${P} body .main-content { background-color: #0f1720 !important; }
/* активні (золоті) пункти — темний текст, як у світлій темі */
${PX} body .fura-sidebar .fura-nav-item.active, ${PX} body .fura-sidebar .fura-nav-item.active span:not(.fura-nav-badge), ${PX} body .fura-sidebar .fura-nav-item.active i,
${PX} body .fura-market-sw .fura-market-item.active, ${PX} body .fura-market-sw .fura-market-item.active i,
${PX} body #furaUserMenu .fura-um-item.active, ${PX} body #furaUserMenu .fura-um-item.active i, ${PX} body #furaUserMenu .fura-um-theme button.on, ${PX} body .fura-topbar .fura-theme-sw button.on { color: #17212b !important; }
${PX} body .fura-topbar .fura-theme-sw button.on { background: #d6b46a !important; }
`;
fs.writeFileSync(OUT, head + outRoot.toString() + tail);
console.log({ sources: roots.length, rules, decls, bytes: fs.statSync(OUT).size });

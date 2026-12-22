#!/usr/bin/env python3
"""FURA ТЕСТ — стиснення файлів для швидкості (пункти 5 і 6 звіту).

Що робить:
  * кожен test/*.js і test/*.css → стиснена копія в test/m/ (вихідні файли лишаються читабельними, правимо ЇХ);
  * п'ять спільних шарів оформлення (design, fura-theme, fura-components, fura-workspace, fura-v12)
    → один файл m/fura-core.css (одне завантаження і один розбір замість п'яти);
  * у всіх test/*.html посилання ведуть на m/… з номером версії = відбиток вмісту,
    тож браузер бере новий файл рівно тоді, коли він змінився (вручну ?v= міняти не треба).

Запуск після БУДЬ-ЯКОЇ зміни в test/*.js, test/*.css чи test/*.html:
    python3 test/_tools/build-min.py
Потрібні terser і lightningcss-cli (npm i -g terser lightningcss-cli) — або шлях у FURA_NODE_BIN.
"""
import hashlib, os, re, subprocess, sys, glob

T = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
M = os.path.join(T, "m")
BIN = os.environ.get("FURA_NODE_BIN", "")
TERSER = os.path.join(BIN, "terser") if BIN else "terser"
LCSS = os.path.join(BIN, "lightningcss") if BIN else "lightningcss"
CORE = ["design.css", "fura-theme.css", "fura-components.css", "fura-workspace.css", "fura-v12.css"]
SKIP = {"sw.js"}  # фоновий помічник має лежати поруч зі сторінками — не чіпаємо

os.makedirs(M, exist_ok=True)
os.chdir(T)


def rebase_urls(css):
    # файл переїжджає в m/ — відносні url(...) мають дивитися на рівень вище
    def fix(m):
        u = m.group(2)
        if re.match(r"^(data:|https?:|/|#|\.\./)", u):
            return m.group(0)
        return "url(%s../%s%s)" % (m.group(1), u, m.group(1))
    return re.sub(r"url\((['\"]?)([^'\")]+)\1\)", fix, css)


def min_css(src_text):
    tmp = os.path.join(M, ".tmp.css")
    open(tmp, "w").write(rebase_urls(src_text))
    out = subprocess.run([LCSS, "--minify", "--error-recovery", tmp], capture_output=True, text=True)
    os.remove(tmp)
    if out.returncode:
        sys.exit("lightningcss: " + out.stderr)
    return out.stdout


def min_js(path):
    out = subprocess.run([TERSER, path, "-c", "-m", "--ecma", "2020"], capture_output=True, text=True)
    if out.returncode:
        sys.exit("terser %s: %s" % (path, out.stderr))
    return out.stdout


sources = [f for f in glob.glob("*.js") + glob.glob("*.css") if f not in SKIP]
built = {}  # ім'я → (вміст, версія)
for f in sources:
    txt = min_js(f) if f.endswith(".js") else min_css(open(f).read())
    built[f] = txt
built["fura-core.css"] = min_css("\n".join(open(f).read() for f in CORE))

names = sorted(built, key=len, reverse=True)
ref_re = re.compile(r'(?<![\w./-])(?:m/)?(%s)\?v=[\w.-]+' % "|".join(map(re.escape, names)))

# 1-й прохід — відбитки без внутрішніх посилань; 2-й — JS, що підвантажують інші файли, отримують остаточні номери
ver = {k: hashlib.sha1(v.encode()).hexdigest()[:10] for k, v in built.items()}
for k in list(built):
    if k.endswith(".js"):
        built[k] = ref_re.sub(lambda m: "m/%s?v=%s" % (m.group(1), ver[m.group(1)]), built[k])
        ver[k] = hashlib.sha1(built[k].encode()).hexdigest()[:10]

keep = set()
for k, v in built.items():
    p = os.path.join(M, k)
    keep.add(k)
    if not os.path.exists(p) or open(p).read() != v:
        open(p, "w").write(v)
    else:
        os.utime(p)  # вміст той самий — лише позначаємо, що збірка свіжа (див. check.mjs)
for old in os.listdir(M):
    if old not in keep:
        os.remove(os.path.join(M, old))

# HTML: п'ять шарів → m/fura-core.css (де вони йдуть підряд), решта — на m/…
core_re = re.compile(
    r'([ \t]*)<link rel="stylesheet" href="(?:m/)?design\.css\?v=[\w.-]+" />\s*'
    + r"\s*".join(r'<link rel="stylesheet" href="(?:m/)?%s\?v=[\w.-]+" />' % re.escape(c) for c in CORE[1:]))
for h in glob.glob("*.html"):
    s = open(h).read()
    t = core_re.sub(lambda m: '%s<link rel="stylesheet" href="m/fura-core.css?v=x" />' % m.group(1), s)
    t = ref_re.sub(lambda m: "m/%s?v=%s" % (m.group(1), ver[m.group(1)]), t)
    if t != s:
        open(h, "w").write(t)

# Номер збірки для workspace.html: змінюється, коли змінилась будь-яка сторінка чи файл —
# робочий простір додає його до адрес вкладок, щоб браузер не брав застарілу копію сторінки.
allh = hashlib.sha1()
for h in sorted(glob.glob("*.html")):
    if h != "workspace.html": allh.update(open(h, "rb").read())
for k in sorted(built): allh.update(built[k].encode())
build_id = allh.hexdigest()[:10]
w = open("workspace.html").read()
meta = '<meta name="fura-build" content="%s" />' % build_id
w2 = re.sub(r'<meta name="fura-build" content="[^"]*" />', meta, w) if 'name="fura-build"' in w else w.replace("<head>", "<head>\n        " + meta, 1)
if w2 != w: open("workspace.html", "w").write(w2)

raw = sum(os.path.getsize(f) for f in sources)
small = sum(len(v.encode()) for k, v in built.items() if k != "fura-core.css")
print("FURA build: %d файлів, %d КБ → %d КБ" % (len(sources), raw // 1024, small // 1024))

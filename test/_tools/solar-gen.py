#!/usr/bin/env python3
"""Генерує test/solar-icons.css з пакета @iconify-json/solar (npm pack @iconify-json/solar).
Запуск: python3 test/_tools/solar-gen.py шлях/до/icons.json"""
import json, sys, os, urllib.parse
d = json.load(open(sys.argv[1])); I = d["icons"]; AL = d.get("aliases", {})
WANT = {"bx-home-alt": "home-smile", "bx-bar-chart-alt-2": "chart-2", "bx-crown": "crown-minimalistic", "bx-bolt-circle": "bolt-circle",
        "bx-list-ul": "checklist-minimalistic", "bx-notepad": "notebook-minimalistic", "bx-file": "document-text", "bx-line-chart": "graph-up",
        "bx-mail-send": "letter", "bx-buildings": "buildings-2", "bx-briefcase-alt-2": "case-round", "bx-search-alt": "magnifer",
        "bx-group": "users-group-rounded", "bx-id-card": "user-id", "bx-help-circle": "question-circle", "bx-time-five": "clock-circle",
        "bx-radar": "radar-2", "bx-package": "box", "bxs-truck": "delivery", "bx-cube": "box-minimalistic", "bx-chat": "chat-round-dots",
        "bx-globe": "global", "bx-calendar": "calendar", "bx-grid-alt": "widget", "bx-menu": "hamburger-menu"}
SC = [".fura-sidebar", ".fura-market-sw", ".fw-worktab", ".fura-topbar"]

def body(n):
    while n not in I: n = AL[n]["parent"]
    return I[n]["body"]

def uri(n):
    svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24">%s</svg>' % body(n).replace("currentColor", "#000")
    return 'url("data:image/svg+xml,%s")' % urllib.parse.quote(svg, safe=" =:/'-.,")

CL = ":is(" + ",".join("." + c for c in WANT) + ")"
SCOPE = ":is(" + ",".join(SC) + ")"
I_ = f"{SCOPE} i.bx{CL}"
HOV = f"{SCOPE} :is(a,button,label):is(:hover,:focus-visible) i.bx{CL}"
ACT = f":is(.fura-sidebar a.active,.fura-market-sw a.active,.fw-worktab.is-current) i.bx{CL}"
out = ["""/* FURA ТЕСТ — іконки Solar (solar-icons.dev · 480 Design · CC BY 4.0) замість boxicons у меню, вкладках і верхній смузі.
 * Звичайно — «Linear» (тонкі лінії); при наведенні й на активному пункті — «Bold Duotone» (заливка у два тони)
 * з пружинним збільшенням і нахилом; натискання — коротке «вдавлення»; новий активний пункт — «стрибок».
 * Файл згенеровано: test/_tools/solar-gen.py — правити там. */""",
       I_ + "{display:inline-block;width:1.25em;height:1.25em;flex:0 0 auto;vertical-align:-.25em;"
       "background-color:currentColor;-webkit-mask:var(--si) center/contain no-repeat;mask:var(--si) center/contain no-repeat;"
       "transition:transform .35s cubic-bezier(.34,1.56,.64,1),background-color .2s ease;transform-origin:50% 60%}",
       I_ + "::before{content:none!important}",
       f"{HOV},{ACT}" + "{-webkit-mask-image:var(--sib);mask-image:var(--sib);background-color:#c99a3e}",
       HOV + "{transform:scale(1.16) rotate(-7deg)}",
       f"{SCOPE} :is(a,button,label):active i.bx{CL}" + "{transform:scale(.82);transition-duration:.08s}",
       "@keyframes furaSiPop{0%{transform:scale(.8)}55%{transform:scale(1.22) rotate(-6deg)}100%{transform:scale(1)}}",
       ACT + "{animation:furaSiPop .45s cubic-bezier(.34,1.56,.64,1)}",
       "@media (prefers-reduced-motion:reduce){" + I_ + "{transition:none!important;animation:none!important}}"]
for c, v in WANT.items():
    out.append(f"i.bx.{c}{{--si:{uri(v + '-linear')};--sib:{uri(v + '-bold-duotone')}}}")
open(os.path.join(os.path.dirname(__file__), "..", "solar-icons.css"), "w").write("\n".join(out) + "\n")
print("solar-icons.css:", len(WANT), "іконок")

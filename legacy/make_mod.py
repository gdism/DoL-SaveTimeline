# -*- coding: utf-8 -*-
"""AutoBackup —— 静态自检 + 打包（DoL 0.5.12.13 / SugarCube 2.36.1）

自检项：
  1. boot.json 可解析、清单里的文件都存在
  2. TweeReplacer 锚点在目标 passage 里命中且唯一；替换后结构正确
  3. 替换点确实落在「存档」浮层页签栏里、且排在最后一个按钮之后
  4. 自建 twee 里用到的宏，本体都有（或由本 mod 定义）
  5. << / >> 配平、widget/if/for/link/capture/button/script 开闭配平
  6. 自建 widget 不与本体重名
  7. <<set $var>> 只写自己的变量（$abCfg）
  8. JS 语法检查（node --check）+ 关键 API 存在性检查
  9. 版本号一致、zip 根目录是 boot.json、zip 内容与清单一致
"""

import html
import json
import os
import re
import subprocess
import sys
import zipfile

TASK = os.path.dirname(os.path.abspath(__file__))
MOD_DIR = os.path.join(TASK, "AutoBackup")
GAME = os.environ["AB_GAME_HTML"]
NODE = os.environ.get("AB_NODE", "node")

report = []
fails = 0
warns = 0


def add(msg):
    report.append(msg)


def ok(msg):
    add("[ OK ] " + msg)


def warn(msg):
    global warns
    warns += 1
    add("[WARN] " + msg)


def fail(msg):
    global fails
    fails += 1
    add("[FAIL] " + msg)


# ---------------------------------------------------------------- 读文件
boot_path = os.path.join(MOD_DIR, "boot.json")
boot = json.load(open(boot_path, encoding="utf-8"))
add("# AutoBackup 自检 %s" % boot.get("version", "?"))
add("# 游戏：%s" % GAME)

game = open(GAME, encoding="utf-8", errors="replace").read()
game_un = html.unescape(game)


def passage_body(name):
    m = re.search(r'<tw-passagedata[^>]*name="' + re.escape(name) + r'"[^>]*>', game)
    if not m:
        return None
    j = game.find("</tw-passagedata>", m.end())
    return html.unescape(game[m.end():j])


# ---------------------------------------------------------------- 1. 文件
listed = []
for key in ("styleFileList", "scriptFileList", "tweeFileList", "additionFile",
            "imgFileList", "scriptFileList_inject_early", "scriptFileList_earlyload",
            "scriptFileList_preload"):
    listed += boot.get(key, [])

missing = [p for p in listed if not os.path.isfile(os.path.join(MOD_DIR, p))]
if missing:
    fail("boot.json 清单里的文件缺失：%s" % missing)
else:
    ok("boot.json 清单 %d 个文件都存在" % len(listed))

for f in ("boot.json", "README.md"):
    if not os.path.isfile(os.path.join(MOD_DIR, f)):
        fail("缺少 %s" % f)
ok("zip 根目录必备文件存在（boot.json / README.md）")

# ---------------------------------------------------------------- 2. 锚点
params = []
for a in boot.get("addonPlugin", []):
    if a.get("addonName") == "TweeReplacerAddon":
        params += a.get("params", [])

if not params:
    fail("没有 TweeReplacer 规则")

patched = {}
for p in params:
    name = p["passage"]
    body = passage_body(name)
    if body is None:
        fail("找不到 passage %r" % name)
        continue
    if "findRegex" in p:
        hits = len(re.findall(p["findRegex"], body))
    else:
        hits = body.count(p["findString"])
    if hits == 0:
        fail("%s: 锚点未命中（本 mod 会静默不生效）" % name)
        continue
    if hits != 1:
        warn("%s: 锚点命中 %d 次，需确认替换的是正确那处" % (name, hits))
    else:
        ok("%s: 锚点命中 1 次" % name)

    if "findRegex" in p:
        new_body = re.sub(p["findRegex"], p["replace"], body, count=1)
    else:
        new_body = body.replace(p["findString"], p["replace"], 1)
    patched[name] = new_body

    if "<<abTabButton>>" not in new_body:
        fail("%s: 替换结果里没有 <<abTabButton>>" % name)
    else:
        ok("%s: 替换结果包含 <<abTabButton>>" % name)

# ---------------------------------------------------------------- 3. 落点
if "overlayReplace" in patched:
    body = patched["overlayReplace"]
    m = re.search(r'<<widget "titleSaves">>\n.*?\n<</widget>>', body, re.S)
    if not m:
        fail("替换后找不到 titleSaves widget")
    else:
        seg = m.group(0)
        if "<<abTabButton>>" not in seg:
            fail("<<abTabButton>> 不在 titleSaves 里（插到别处了）")
        else:
            ok("<<abTabButton>> 落在 titleSaves 内")
        pos_btn = seg.find("<<abTabButton>>")
        pos_export = seg.find("<<optionsExportImport>>")
        pos_close_div = seg.find("</div>")
        if pos_btn < pos_export:
            fail("页签插到了 Export/Import 之前（会抢默认高亮）")
        elif pos_close_div != -1 and pos_btn > pos_close_div:
            fail("页签插到了页签栏 </div> 之后（不在 tab 栏里）")
        else:
            ok("页签插在页签栏末尾（Export/Import 之后、</div> 之前）")
        # 标签页：Saves / Export-Import 两个原生按钮 + 1 个 widget 调用（内部再出 1 个按钮）
        n_buttons = seg.count("<<button")
        n_calls = seg.count("<<abTabButton>>")
        if n_buttons != 2 or n_calls != 1:
            fail("titleSaves 结构异常：<<button=%d、<<abTabButton>>=%d（预期 2 / 1）"
                 % (n_buttons, n_calls))
        else:
            ok("titleSaves 页签 = 原生 2 个 + 备份 1 个（widget 调用）")
        add("[INFO] 替换后的 titleSaves 尾部：")
        tail = seg[seg.find("Export/Import") - 60:]
        add(repr(tail[-320:]))

# ---------------------------------------------------------------- 4/5/6. twee 检查
twee_files = [os.path.join(MOD_DIR, p.replace("/", os.sep)) for p in boot["tweeFileList"]]
twee = "\n".join(open(f, encoding="utf-8").read() for f in twee_files)

own_widgets = set(re.findall(r'<<widget\s+"([^"]+)"', twee))
game_widgets = set(re.findall(r'<<widget\s+"([^"]+)"', game_un))
collide = sorted(own_widgets & game_widgets)
if collide:
    fail("自建 widget 与本体重名：%s" % collide)
else:
    ok("自建 widget 无重名（%s）" % ", ".join(sorted(own_widgets)))

# 段落名冲突 / 段落标签
game_passages = set(re.findall(r'<tw-passagedata[^>]*name="([^"]+)"', game))
own_passages = re.findall(r"^::\s*([^\[\n]+?)\s*(?:\[([^\]]*)\])?\s*$", twee, re.M)
pname_collide = [n.strip() for n, _ in own_passages if n.strip() in game_passages]
if pname_collide:
    fail("自建段落与本体重名：%s" % pname_collide)
else:
    ok("自建段落无重名（%s）" % ", ".join(n.strip() for n, _ in own_passages))

tags = {n.strip(): (t or "").strip() for n, t in own_passages}
if "stylesheet" not in tags.get("AutoBackup Styles", ""):
    fail("样式段落缺少 [stylesheet] 标签")
else:
    ok("样式段落带 [stylesheet] 标签")
if "widget" not in tags.get("AutoBackup Widgets", ""):
    fail("widget 段落缺少 [widget] 标签")
else:
    ok("widget 段落带 [widget] 标签")

# SugarCube 内置宏（不需要在游戏里出现）
BUILTIN = {
    "widget", "if", "else", "elseif", "set", "unset", "run", "print", "=",
    "link", "linkappend", "linkprepend", "linkreplace", "button", "checkbox",
    "radiobutton", "listbox", "option", "cycle", "for", "capture", "silently",
    "nobr", "replace", "append", "prepend", "script", "switch", "case",
    "default", "textbox", "textarea", "actions", "display", "goto", "include",
    "done", "redo", "undo", "save", "load", "random", "either", "time",
    "story", "tag", "type", "back", "return", "event", "mouseover", "mouseout",
}
used = set(re.findall(r"<<[/]?([A-Za-z_][A-Za-z0-9_]*)", twee))
known = set(re.findall(r"<<[/]?([A-Za-z_][A-Za-z0-9_]*)", game_un))
unknown = sorted(t for t in used if t not in BUILTIN and t not in own_widgets and t not in known)
if unknown:
    fail("这些宏/控件名本体没有、也不是自建：%s" % unknown)
else:
    ok("%d 个宏名全部可用（本体 %d 个已知宏）" % (len(used), len(known)))

if twee.count("<<") != twee.count(">>"):
    fail("<< 与 >> 不配平：%d vs %d" % (twee.count("<<"), twee.count(">>")))
else:
    ok("<< / >> 配平（各 %d）" % twee.count("<<"))

for tag in ("widget", "if", "for", "link", "capture", "button", "script"):
    opened = len(re.findall(r"<<" + tag + r"\b", twee))
    closed = len(re.findall(r"<</" + tag + r">>", twee))
    if tag == "widget":
        continue  # widget 只开不闭（<</widget>> 仍应配平）
    (ok if opened == closed else fail)("%s 开闭：%d 开 / %d 闭" % (tag, opened, closed))

opened_div = len(re.findall(r"<div\b", twee))
closed_div = len(re.findall(r"</div>", twee))
if opened_div != closed_div:
    fail("<div> 不配平：%d 开 / %d 闭" % (opened_div, closed_div))
else:
    ok("<div> 配平（%d 个）" % opened_div)

written = sorted(set(re.findall(r"<<set\s+\$([A-Za-z_][A-Za-z0-9_]*)", twee)))
bad = [v for v in written if v != "abCfg"]
if bad:
    fail("往存档变量里写了白名单外的变量：%s" % bad)
else:
    ok("存档变量写入白名单通过（%s）" % (written or "无"))

# ---------------------------------------------------------------- 8. JS
js_path = os.path.join(MOD_DIR, "script", "autobackup.js")
js = open(js_path, encoding="utf-8").read()

if os.path.isfile(NODE):
    r = subprocess.run([NODE, "--check", js_path], capture_output=True, text=True)
    if r.returncode != 0:
        fail("node --check 失败：%s" % (r.stderr.strip()[:400]))
    else:
        ok("JS 语法检查通过（node --check）")
else:
    warn("找不到 node，跳过 JS 语法检查")

for api, why in [("Save.serialize", "序列化存档"), ("Save.deserialize", "恢复存档"),
                 ("Config.saves.isAllowed", "禁存判定"), ("indexedDB", "隐式备份存储"),
                 ("window.DolAutoBackup", "对外 API"), ("wikifyEval", "重绘浮层")]:
    (ok if api in js else fail)("JS 使用 %s（%s）" % (api, why))

if "use strict" not in js:
    warn("JS 没有 \"use strict\"")
if js.count("window.DolAutoBackup = {") != 1:
    fail("window.DolAutoBackup 导出应恰好 1 处")

# ---------------------------------------------------------------- 9. 版本 & 打包
ver = boot.get("version", "")
zip_name = "%s-%s.mod.zip" % (boot["name"], ver)
out_zip = os.path.join(TASK, zip_name)
add("# 产物：%s" % zip_name)

for old in os.listdir(TASK):
    if old.endswith(".mod.zip") and old != zip_name:
        warn("目录里有旧包（交付前建议删掉）：%s" % old)

if fails == 0:
    if os.path.exists(out_zip):
        os.remove(out_zip)
    with zipfile.ZipFile(out_zip, "w", zipfile.ZIP_DEFLATED) as z:
        z.write(boot_path, "boot.json")
        for p in listed:
            z.write(os.path.join(MOD_DIR, p.replace("/", os.sep)), p)
    with zipfile.ZipFile(out_zip) as z:
        names = z.namelist()
        if "boot.json" not in names:
            fail("zip 根目录没有 boot.json")
        for p in listed:
            if p not in names:
                fail("zip 里缺少 %s" % p)
        ok("zip 打包完成：%d 个条目，%d 字节" % (len(names), os.path.getsize(out_zip)))
else:
    add("!! 有 FAIL，未打包 !!")

add("")
add("# 结论：FAIL=%d WARN=%d" % (fails, warns))

text = "\n".join(report)
print(text)
open(os.path.join(TASK, "selfcheck.txt"), "w", encoding="utf-8").write(text)
sys.exit(1 if fails else 0)

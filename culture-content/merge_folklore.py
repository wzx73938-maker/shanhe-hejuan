# -*- coding: utf-8 -*-
"""合并 5 路民间故事素材 → data/culture/folklore.json，并把已核史实锚点复制到运行数据目录。
可重复运行（幂等）。空条目（text: null）如实保留，前端会显示「暂无可确信的民间叙事」。
"""
import json
import shutil
import sys
from pathlib import Path

sys.stdout.reconfigure(encoding="utf-8")
ROOT = Path(__file__).resolve().parent
DATA = ROOT.parent / "data" / "culture"

routes = json.loads((DATA / "routes.json").read_text(encoding="utf-8"))
idx = json.loads((ROOT / "景点索引.json").read_text(encoding="utf-8"))
route_by_id = {r["id"]: r for r in routes}
spot_names = {a["name"] for a in idx}

# 少数批次留白条只写了通用理由，这里补齐具体判断（不改原始 batch 文件）
BLANK_REASON_OVERRIDES = {
    "当代返乡与乡建": "该主题属当代乡村建设与人口回流的现实议题，缺少跨地域、可确信且流传较广的民间叙事；为避免把当代政策与真人真事编成传说，本条留白待考。",
}

items = {}
problems = []
for i in range(1, 6):
    p = ROOT / ("folklore-batch%d.json" % i)
    if not p.exists():
        problems.append("batch%d 未落盘" % i)
        continue
    for x in json.loads(p.read_text(encoding="utf-8")):
        rid = x.get("routeId")
        if rid not in route_by_id:
            problems.append("batch%d 出现未知 routeId: %s" % (i, rid))
            continue
        if rid in items and items[rid].get("text") and x.get("text"):
            problems.append("routeId 重复且都有正文: %s" % rid)
        if rid not in items or (not items[rid].get("text") and x.get("text")):
            items[rid] = x

out = []
for r in routes:
    x = items.get(r["id"])
    if not x:
        out.append({
            "routeId": r["id"], "routeName": r["name"], "category": r["category"],
            "status": "missing", "text": None,
            "note": "该路线尚无故事素材（生成器未产出或批次未落盘）",
        })
        continue
    text = x.get("text")
    related = x.get("relatedSpot") or None
    if related and related not in spot_names:
        problems.append("%s 的 relatedSpot 不在景点索引: %s" % (r["id"], related))
        related = None
    if text:
        missing = [k for k in ("title", "region", "nature", "caveat") if not x.get(k)]
        if missing:
            problems.append("%s 正文存在但缺字段: %s" % (r["id"], ",".join(missing)))
        out.append({
            "routeId": r["id"], "routeName": r["name"], "category": r["category"],
            "status": "written",
            "title": x.get("title") or "民间传说",
            "text": text,
            "region": x.get("region") or "",
            "relatedSpot": related,
            "nature": x.get("nature") or "民间传说",
            "caveat": x.get("caveat") or "此则为民间叙事，非史实记载。",
            "needsVerification": True,
        })
    else:
        out.append({
            "routeId": r["id"], "routeName": r["name"], "category": r["category"],
            "status": "pending", "text": None,
            # batch4 用 note、batch5 写在 caveat，合并层统一兜底，避免留空原因丢失
            "title": x.get("title"),
            "note": BLANK_REASON_OVERRIDES.get(r["name"])
                or x.get("note")
                or x.get("caveat")
                or "未采用：缺少可确信的民间叙事，避免编造",
        })

(DATA / "folklore.json").write_text(json.dumps(out, ensure_ascii=False, indent=1), encoding="utf-8")

anchors_src = ROOT / "verified-anchors.json"
if anchors_src.exists():
    shutil.copy2(str(anchors_src), str(DATA / "verified-anchors.json"))
    a = json.loads(anchors_src.read_text(encoding="utf-8"))
    print("已核史实锚点: %d 条 → data/culture/verified-anchors.json" % len(a.get("anchors", [])))

from collections import Counter
c = Counter(x["status"] for x in out)
print("故事素材: 共 %d 条 / 实写 %d / 明确留空 %d / 未覆盖 %d" % (
    len(out), c["written"], c["pending"], c["missing"]))
by_cat = Counter(x["category"] for x in out if x["status"] == "written")
print("实写按大类:", dict(by_cat))
if problems:
    print("\n需要处理的问题 %d 项:" % len(problems))
    for p in problems[:30]:
        print("  -", p)
print("输出: %s  %.1f KB" % (DATA / "folklore.json", (DATA / "folklore.json").stat().st_size / 1024))

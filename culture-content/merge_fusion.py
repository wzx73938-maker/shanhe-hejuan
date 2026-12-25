"""把 5 个 fusion-batchN.json 合并成运行时的 data/culture/fusion.json。

幂等：可反复执行。严格校验，任何一条不合格就整体中止，不写出半吊子数据。
用法：python culture-content/merge_fusion.py
"""
from __future__ import annotations

import json
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SRC = Path(__file__).resolve().parent
ROUTES = ROOT / "data" / "culture" / "routes.json"
OUT = ROOT / "data" / "culture" / "fusion.json"
BATCHES = [SRC / f"fusion-batch{i}.json" for i in range(1, 6)]

routes = json.loads(ROUTES.read_text(encoding="utf-8"))
by_id = {r["id"]: r for r in routes}
nodes_by_id = {r["id"]: {n["spotName"] for n in r["nodes"]} for r in routes}

items: dict[str, dict] = {}
for path in BATCHES:
    if not path.exists():
        raise SystemExit(f"缺少 {path.name}，请等 5 个批次全部写完再合并")
    batch = json.loads(path.read_text(encoding="utf-8"))
    if not isinstance(batch, list):
        raise SystemExit(f"{path.name} 不是数组")
    for x in batch:
        rid = x.get("routeId", "")
        if rid not in by_id:
            raise SystemExit(f"{path.name}: 未知 routeId {rid!r}")
        if rid in items:
            raise SystemExit(f"{path.name}: routeId 重复 {rid!r}")
        items[rid] = x

missing = [r["id"] for r in routes if r["id"] not in items]
if missing:
    raise SystemExit(f"还缺 {len(missing)} 条：{', '.join(missing[:8])} …")

errors: list[str] = []
for rid, x in items.items():
    r = by_id[rid]
    bridge = str(x.get("fusionBridge") or "").strip()
    text = str(x.get("fusionNarrative") or "").strip()
    spots = x.get("fusionAtSpots") or []
    if not (10 <= len(bridge) <= 90):
        errors.append(f"{rid}: fusionBridge 长度 {len(bridge)}（应 10–90）")
    if not (120 <= len(text) <= 420):
        errors.append(f"{rid}: fusionNarrative 长度 {len(text)}（应 120–420）")
    if not isinstance(spots, list) or not (1 <= len(spots) <= 4):
        errors.append(f"{rid}: fusionAtSpots 应为 1–4 条")
        continue
    valid = nodes_by_id[rid]
    for s in spots:
        name = str(s.get("spotName") or "")
        line = str(s.get("text") or "").strip()
        if name not in valid:
            errors.append(f"{rid}: 景点 {name!r} 不在该路线 nodes 里（疑似编造）")
        if not (15 <= len(line) <= 140):
            errors.append(f"{rid}: 景点 {name!r} 文案长度 {len(line)} 异常")

if errors:
    print(f"校验失败 {len(errors)} 条：")
    for e in errors[:30]:
        print("  -", e)
    raise SystemExit(1)

# 史实引用一致性（警告级）：叙事里出现的四位年份，应能在该路线原有资料里找到，
# 避免写手凭空补一个具体年代。概括性的「唐宋以后」不含数字，不受影响。
YEAR = re.compile(r"(?<!\d)(\d{4})(?!\d)")
warnings: list[str] = []
for rid, x in items.items():
    r = by_id[rid]
    source = json.dumps(
        {
            "summary": r.get("summary", ""),
            "logic": r.get("logic", ""),
            "timeline": r.get("timeline", []),
            "nodes": r.get("nodes", []),
            "hmtLink": r.get("hmtLink", ""),
        },
        ensure_ascii=False,
    )
    for text in (x["fusionNarrative"], x["fusionBridge"]):
        for year in YEAR.findall(text):
            if year not in source:
                warnings.append(f"{rid}: 叙事出现原资料没有的年份 {year}")
if warnings:
    print(f"史实引用提醒 {len(warnings)} 条（请人工确认，未阻断合并）：")
    for w in warnings[:20]:
        print("  !", w)

# 以 routes.json 为准覆盖名称与分类，输出按路线原始顺序排列，便于前端与人工核对。
result = []
for r in routes:
    x = items[r["id"]]
    result.append({
        "routeId": r["id"],
        "routeName": r["name"],
        "category": r["category"],
        "fusionBridge": x["fusionBridge"].strip(),
        "fusionNarrative": x["fusionNarrative"].strip(),
        "fusionAtSpots": [
            {"spotName": s["spotName"], "text": s["text"].strip()}
            for s in x["fusionAtSpots"]
        ],
    })

OUT.write_text(json.dumps(result, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
total_chars = sum(len(x["fusionNarrative"]) + len(x["fusionBridge"]) for x in result)
spot_lines = sum(len(x["fusionAtSpots"]) for x in result)
print(f"合并完成：{len(result)} 条路线 → {OUT.relative_to(ROOT)}")
print(f"新增正文 {total_chars} 字；景点级融合说明 {spot_lines} 条")
print(f"文件大小 {OUT.stat().st_size / 1024:.1f} KB")

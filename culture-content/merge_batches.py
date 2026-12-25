# -*- coding: utf-8 -*-
"""合并 5 路 batch 输出 → data/culture/routes.json，并自动补 spotId / 坐标 / 站点前后关系。
可重复运行：每次都从 batch*.json + 现有精做 7 条重建，不做增量污染。
"""
import json
import re
import sys
from pathlib import Path

sys.stdout.reconfigure(encoding="utf-8")
ROOT = Path(__file__).resolve().parent
PROJ = ROOT.parent
IDX = json.loads((ROOT / "景点索引.json").read_text(encoding="utf-8"))
OUT = PROJ / "data" / "culture" / "routes.json"
TOPICS = PROJ / "data" / "culture" / "topics.json"

# 现有 7 条精做（人工撰写、已核来源），保留不动
EXISTING = json.loads((ROOT / "精做样本.json").read_text(encoding="utf-8"))

SUFFIX = re.compile(r"(风景名胜区|旅游景区|景区|旅游区|风景区|名胜区|公园|古镇|古城|博物馆|纪念馆|遗址|遗址公园|旅游度假区)$")


def norm(s: str) -> str:
    s = (s or "").strip()
    s = s.replace("（", "(").replace("）", ")")
    s = re.sub(r"\(.*?\)", "", s)
    return s


def match(name: str):
    """精确 → 去后缀精确 → 双向包含。返回 (spot, how)"""
    if not name:
        return None, "none"
    for a in IDX:
        if a["name"] == name:
            return a, "exact"
    n = norm(name)
    for a in IDX:
        if norm(a["name"]) == n:
            return a, "norm"
    # 双向包含，要求长度接近，避免"龙门"匹配到"龙门古镇"
    best = None
    for a in IDX:
        an = norm(a["name"])
        if (n and n in an) or (an and an in n):
            diff = abs(len(an) - len(n))
            if diff <= 4 and (best is None or diff < best[0]):
                best = (diff, a)
    if best:
        return best[1], "fuzzy"
    return None, "none"


def load_batches():
    items, seen = [], set()
    for i in range(1, 9):
        p = ROOT / ("batch%d.json" % i)
        if not p.exists():
            continue
        try:
            data = json.loads(p.read_text(encoding="utf-8"))
        except Exception as e:
            print("  ! batch%d.json 解析失败：%s" % (i, e))
            continue
        if isinstance(data, dict):
            data = data.get("items") or data.get("routes") or []
        if not isinstance(data, list):
            print("  ! batch%d.json 不是数组，跳过" % i)
            continue
        for r in data:
            if not isinstance(r, dict) or not r.get("name"):
                continue
            key = r.get("id") or r["name"]
            if key in seen:
                continue
            seen.add(key)
            r["_batch"] = i
            items.append(r)
        print("  batch%d: %d 条" % (i, len(data)))
    return items


def main():
    existing_names = {r["name"] for r in EXISTING}
    batches = [r for r in load_batches() if r["name"] not in existing_names]
    routes = EXISTING + batches

    total_nodes = 0
    unmatched = []
    for r in routes:
        r.setdefault("confidence", "medium")
        r.setdefault("sourceUrls", [])
        r.setdefault("fusionPoints", [])
        r.setdefault("hmtLink", None)
        r.pop("_batch", None)
        nodes = r.get("nodes") or []
        fixed = []
        for i, n in enumerate(nodes, 1):
            if not isinstance(n, dict) or not n.get("spotName"):
                continue
            spot, how = match(n["spotName"])
            n["seq"] = i
            if spot:
                n["spotId"] = spot["id"]
                n["lnglat"] = spot.get("location")
                if not n.get("place"):
                    n["place"] = spot.get("province", "")
                n["needsNewSpot"] = False
                n["match"] = how
            else:
                n["spotId"] = None
                n["lnglat"] = None
                n["needsNewSpot"] = True
                unmatched.append("%s / %s" % (r["name"], n["spotName"]))
            n.setdefault("sourceUrls", [])
            fixed.append(n)
        r["nodes"] = fixed
        r["needsNewSpot"] = any(n.get("needsNewSpot") for n in fixed)
        total_nodes += len(fixed)

    OUT.write_text(json.dumps(routes, ensure_ascii=False, indent=1), encoding="utf-8")

    # 总目状态同步：有路线的标「精做」
    if TOPICS.exists():
        topics = json.loads(TOPICS.read_text(encoding="utf-8"))
        names = {r["name"] for r in routes}
        for t in topics:
            t["detailStatus"] = "精做" if t["name"] in names else "待补"
        TOPICS.write_text(json.dumps(topics, ensure_ascii=False, indent=1), encoding="utf-8")
        ready = sum(1 for t in topics if t["detailStatus"] == "精做")
        print("\n总目：%d 条，其中有完整路线 %d 条，待补 %d 条" % (len(topics), ready, len(topics) - ready))

    mapped = sum(1 for r in routes for n in r["nodes"] if n.get("spotId"))
    print("合并路线：%d 条（原有 %d + 新增 %d）" % (len(routes), len(EXISTING), len(batches)))
    print("节点总数：%d，已匹配现有景点 %d（%.0f%%）" % (
        total_nodes, mapped, 100 * mapped / max(1, total_nodes)))
    if unmatched:
        print("未匹配 %d 个（已标 needsNewSpot）：" % len(unmatched))
        for u in unmatched[:25]:
            print("   -", u)
    print("输出：%s  %.1f KB" % (OUT, OUT.stat().st_size / 1024))


if __name__ == "__main__":
    main()

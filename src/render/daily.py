"""成刊：Markdown 日报 + 结构化 JSON 产物（供后续 REST API / MCP / RSS 使用）。"""
from __future__ import annotations

import datetime as dt
import json
from pathlib import Path

from ..heat.engine import build_leaderboards, cumulative_ranking
from ..models import Item
from ..util import UTC
from .briefs import build_briefs, render_briefs_md
from .periodical import build_periodicals

SECTIONS = [
    ("论文与预印本", lambda i: i.category in ("paper", "preprint")),
    ("政策与指标", lambda i: i.category == "policy"),
    ("产业与行情", lambda i: i.category == "industry"),
    ("科研与社区", lambda i: i.category in ("news", "social", "conference")),
]


def _fmt_item(item: Item, idx: int) -> str:
    tags = []
    if item.entities.get("elements"):
        tags.append("元素:" + "/".join(item.entities["elements"][:6]))
    if item.entities.get("materials"):
        tags.append("材料:" + "/".join(item.entities["materials"][:3]))
    if item.entities.get("policies"):
        tags.append("政策:" + "/".join(item.entities["policies"][:3]))
    meta = " · ".join([item.source, item.category, f"评分 {item.score:g}"] + tags)
    flag = " · 待核查" if item.needs_verification else ""
    lines = [f"### {idx:02d}. {item.title}", "", f"{meta}{flag}", "",
             item.summary[:420], ""]
    if item.recommendation_reason:
        lines += [f"**推荐理由**：{item.recommendation_reason}", ""]
    lines += [f"原文：{item.link}", ""]
    return "\n".join(lines)


def render_daily(items: list[Item], out_dir: str | Path, date: dt.date | None = None) -> dict:
    out = Path(out_dir)
    out.mkdir(parents=True, exist_ok=True)
    date = date or dt.datetime.now(UTC).date()
    selected = sorted([i for i in items if i.selected], key=lambda i: -i.score)
    boards = build_leaderboards(items)
    cumulative = cumulative_ranking(items)

    lines = [
        f"# 化学·材料·稀土前沿日报 · {date.isoformat()}",
        "",
        f"> 收录 {len(items)} 条 · 精选 {len(selected)} 条 · 热点事件 {len(boards['realtime'])} 个",
        "",
    ]
    if selected:
        lead = selected[0]
        lines += ["## 今日头条", "", f"**{lead.title}**", "", lead.summary[:500], "",
                  f"推荐理由：{lead.recommendation_reason}", f"原文：{lead.link}", ""]
    for label, pred in SECTIONS:
        group = [i for i in selected if pred(i)]
        if not group:
            continue
        lines += [f"## {label}", ""]
        for idx, it in enumerate(group, 1):
            lines.append(_fmt_item(it, idx))
    briefs = build_briefs(items, date.isoformat())
    lines += [render_briefs_md(briefs), ""]

    lines += ["## 实时热点榜", ""]
    for idx, ev in enumerate(boards["realtime"], 1):
        lines.append(f"{idx:02d}. {ev['title']} — 热度 {ev['heat']} · {ev['source_count']} 个来源 · {'/'.join(ev['languages'])}")

    text = "\n".join(lines).rstrip() + "\n"
    (out / f"daily-{date.isoformat()}.md").write_text(text, encoding="utf-8")
    (out / "daily-latest.md").write_text(text, encoding="utf-8")
    (out / "items.json").write_text(json.dumps([i.to_dict() for i in items], ensure_ascii=False, indent=2), encoding="utf-8")
    (out / "hot.json").write_text(json.dumps(boards, ensure_ascii=False, indent=2), encoding="utf-8")
    (out / "cumulative.json").write_text(json.dumps(cumulative, ensure_ascii=False, indent=2), encoding="utf-8")
    # 供零依赖静态前端直接加载（file:// 与 GitHub Pages 均可）
    # 信源注册表不进入公开 bundle，单独写入 registry.js，仅持口令解锁后按需加载
    sources = _source_summary()
    reports = {
        p.stem.replace("daily-", ""): p.read_text(encoding="utf-8")
        for p in sorted(out.glob("daily-20??-??-??.md"))
    }
    reports[date.isoformat()] = text
    briefs_by_date = {}
    today_s = date.isoformat()
    rest_days = sorted({str(i.published_at or "")[:10] for i in items
                        if not i.selected and i.relevance >= 40
                        and len(str(i.published_at or "")[:10]) == 10
                        and str(i.published_at or "")[:10] <= today_s})
    def _payload(p: dict) -> dict:
        return {"date": p["date"], "briefs": p["briefs"],
                "groups": [{"name": g["name"], "count": g["count"],
                            "entries": g["entries"][:20]} for g in p["groups"]],
                "total": p["total"]}

    for d in rest_days[-14:]:
        briefs_by_date[d] = _payload(build_briefs(items, d))
    briefs_recent = {f"{n}d": _payload(build_briefs(items, today_s, backfill_days=n))
                     for n in (3, 7)}
    bundle = {
        "generatedAt": dt.datetime.now(UTC).isoformat(),
        "date": date.isoformat(),
        "counts": {"items": len(items), "selected": len(selected),
                   "hot": len(boards["realtime"]),
                   "channels": sum(1 for s in sources if s["enabled"])},
        "items": [i.to_dict() for i in items],
        "hot": boards,
        "cumulative": cumulative,
        "daily": text,
        "reports": reports,
        "periodicals": build_periodicals(items, out, date, boards),
        "edition": {"timezone": "Asia/Shanghai", "final_hour": 20,
                    "label": f"{date.isoformat()} 20:00 北京时间定版"},
        "briefs": briefs_by_date,
        "briefs_recent": briefs_recent,
        "scoring": scoring_status(items),
        "conferences": _conference_summary(),
    }
    js = "window.CMR_DATA = " + json.dumps(bundle, ensure_ascii=False, separators=(",", ":")) + ";\n"
    registry_js = ("window.CMR_REGISTRY = "
                   + json.dumps(sources, ensure_ascii=False, separators=(",", ":")) + ";\n")
    (out / "bundle.js").write_text(js, encoding="utf-8")
    (out / "registry.js").write_text(registry_js, encoding="utf-8")
    root = Path(__file__).resolve().parents[2]
    web_data = root / "web" / "data"
    # 仅正式数据目录同步到前端，避免测试/临时目录覆盖线上数据包
    if web_data.parent.exists() and out.resolve() == (root / "data").resolve() and out.resolve() != web_data.resolve():
        web_data.mkdir(parents=True, exist_ok=True)
        (web_data / "bundle.js").write_text(js, encoding="utf-8")
        (web_data / "registry.js").write_text(registry_js, encoding="utf-8")
    return {"items": len(items), "selected": len(selected), "hot": len(boards["realtime"]),
            "scoring": scoring_status(items),
            "report": str(out / f"daily-{date.isoformat()}.md")}


def scoring_status(items: list[Item]) -> dict:
    """评分引擎状态：LLM 是否生效、各评分方法分布、降级/待升级数量。"""
    import os
    from collections import Counter
    from ..score.selector import LLM_METHODS, llm_enabled

    methods = Counter(str((i.score_details or {}).get("method") or "unknown") for i in items)
    llm_scored = sum(methods.get(m, 0) for m in LLM_METHODS)
    return {
        "llm_enabled": llm_enabled(),
        "llm_scored": llm_scored,
        "heuristic": methods.get("heuristic", 0),
        "llm_fallback": methods.get("llm_fallback_heuristic", 0),
        "prefilter_rejected": methods.get("prefilter_rejected", 0),
        "methods": dict(methods),
        "models": [os.getenv("CMR_LLM_MODEL") or "gpt-4o-mini",
                   os.getenv("CMR_LLM_SECOND_MODEL") or os.getenv("CMR_LLM_MODEL") or "gpt-4o-mini"],
    }


def _conference_summary() -> list[dict]:
    from ..util import load_yaml
    cfg = load_yaml(Path(__file__).resolve().parents[2] / "config" / "conferences.yaml")
    return cfg.get("conferences", [])


def _source_summary() -> list[dict]:
    from ..util import load_yaml
    cfg = load_yaml(Path(__file__).resolve().parents[2] / "config" / "sources.yaml")
    return [{"id": c["id"], "name": c["name"], "kind": c["kind"],
             "region": c.get("region", ""), "enabled": bool(c.get("enabled", False)),
             "weight": c.get("weight", 1.0), "compliance": c.get("compliance", "")}
            for c in cfg["channels"]]

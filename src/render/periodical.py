"""周报与月报成刊：按自然周 / 自然月独立汇总，口径与日报明确区分。"""
from __future__ import annotations

import datetime as dt
from collections import Counter, defaultdict
from pathlib import Path

from ..heat.engine import build_leaderboards, cumulative_ranking, item_heat
from ..models import Item
from ..render.briefs import build_briefs, render_briefs_md
from ..util import UTC, load_yaml

ROOT = Path(__file__).resolve().parents[2]


def _fmt_brief(item: Item, idx: int) -> str:
    tags = []
    if item.entities.get("elements"):
        tags.append("元素:" + "/".join(item.entities["elements"][:5]))
    if item.entities.get("materials"):
        tags.append("材料:" + "/".join(item.entities["materials"][:3]))
    meta = " · ".join([item.source, item.category, f"评分 {item.score:g}"] + tags)
    return "\n".join([
        f"### {idx:02d}. {item.title}", "", f"{meta}", "",
        item.summary[:320], "",
        f"原文：{item.link}", "",
    ])


def _in_window(item: Item, start: dt.date, end: dt.date) -> bool:
    d = item.published_at.astimezone(UTC).date()
    return start <= d <= end


def _window_stats(items: list[Item], start: dt.date, end: dt.date) -> dict:
    pool = [i for i in items if _in_window(i, start, end)]
    sel = sorted([i for i in pool if i.selected], key=lambda i: -i.score)
    return {
        "pool": pool,
        "selected": sel,
        "count": len(pool),
        "selected_count": len(sel),
        "sources": len({i.source_id for i in pool}),
        "categories": Counter(i.category for i in pool),
    }


def _cumulative_lines(items: list[Item], start: dt.date, end: dt.date) -> list[str]:
    pool = [i for i in items if _in_window(i, start, end)]
    mapping = {"元素": "elements", "材料": "materials", "机构": "institutions"}
    lines = ["| 维度 | Top 5 | 热度合计 |", "| --- | --- | --- |"]
    for label, field in mapping.items():
        scores: dict[str, float] = defaultdict(float)
        for it in pool:
            h = item_heat(it)
            for name in it.entities.get(field, []):
                scores[name] += h
        top = sorted(scores.items(), key=lambda kv: -kv[1])[:5]
        names = " / ".join(k for k, _ in top) or "—"
        heat = round(sum(v for _, v in top), 1)
        lines.append(f"| {label} | {names} | {heat} |")
    return lines


def _conference_lines() -> list[str]:
    cfg = load_yaml(ROOT / "config" / "conferences.yaml")
    confs = cfg.get("conferences", [])
    lines = ["| 会议 | 时间 | 地区 | 官网 |", "| --- | --- | --- | --- |"]
    for c in confs[:10]:
        lines.append(f"| {c.get('zh') or c.get('name', '')} | {c.get('when', '')} | "
                     f"{c.get('region', '')} | {c.get('url', '')} |")
    return lines


def _boards_md(boards: dict, key: str, limit: int = 12) -> list[str]:
    lines = []
    for idx, ev in enumerate((boards.get(key) or [])[:limit], 1):
        lead = (ev.get("items") or [{}])[0].get("link", "")
        link = f" · [原文]({lead})" if lead else ""
        lines.append(f"{idx:02d}. {ev['title']} — 热度 {ev['heat']} · "
                     f"{ev['source_count']} 个来源{link}")
    return lines or ["_本窗口暂无多源热点事件_"]


def render_weekly(items: list[Item], date: dt.date, boards: dict | None = None,
                  period_end: dt.date | None = None) -> str:
    """自然周周报：周榜口径 + 本周精选 + 累积维度 + 7 日快讯 + 顶会关注。"""
    monday = date - dt.timedelta(days=date.weekday())
    week_end = monday + dt.timedelta(days=6)
    end = period_end or date
    st = _window_stats(items, monday, end)
    boards = boards or build_leaderboards(items)
    iso = date.isocalendar()
    label = f"{iso.year}-W{iso.week:02d}"
    lines = [
        f"# 化学·材料·稀土前沿周报 · {label}（{monday.strftime('%m-%d')} ~ {week_end.strftime('%m-%d')}）",
        "",
        f"> 统计窗口：{monday.isoformat()} ~ {end.isoformat()}"
        + ("（本周至今）" if end < week_end else "")
        + f" · 收录 {st['count']} 条 · "
        f"精选 {st['selected_count']} 条 · 周榜热点 {len(boards.get('weekly', []))} 个 · "
        f"独立信源 {st['sources']} 个",
        "",
        "## 一、本周关键判断",
        "",
    ]
    for idx, it in enumerate(st["selected"][:3], 1):
        lines.append(f"{idx}. **{it.title}**（{it.source} · 评分 {it.score:g}）— {it.recommendation_reason or it.summary[:140]}")
        lines.append(f"   原文：{it.link}")
    lines += ["", "## 二、本周热度榜（近 7 天独立窗口 · 半衰期 96h）", ""]
    lines += _boards_md(boards, "weekly")
    lines += ["", "## 三、本周精选（按评分排序）", ""]
    for idx, it in enumerate(st["selected"][:15], 1):
        lines.append(_fmt_brief(it, idx))
    lines += ["", "## 四、本周累积热度维度", ""]
    lines += _cumulative_lines(items, monday, end)
    lines += ["", "## 五、本周快讯汇总（近 7 日）", ""]
    briefs = build_briefs(items, end.isoformat(), backfill_days=6)
    lines += [render_briefs_md(briefs), ""]
    lines += ["## 六、近期顶会关注", ""]
    lines += _conference_lines()
    return "\n".join(lines).rstrip() + "\n"


def render_monthly(items: list[Item], date: dt.date, boards: dict | None = None) -> str:
    """自然月月报：按周脉络 + 月榜口径 + 本月十大进展 + 分类分布 + 顶会日历。"""
    first = date.replace(day=1)
    next_month = (first + dt.timedelta(days=32)).replace(day=1)
    last = next_month - dt.timedelta(days=1)
    st = _window_stats(items, first, min(date, last))
    boards = boards or build_leaderboards(items)
    label = first.strftime("%Y-%m")
    lines = [
        f"# 化学·材料·稀土前沿月报 · {label}",
        "",
        f"> 统计窗口：{first.isoformat()} ~ {date.isoformat()} · 收录 {st['count']} 条 · "
        f"精选 {st['selected_count']} 条 · 月榜热点 {len(boards.get('monthly', []))} 个 · "
        f"独立信源 {st['sources']} 个",
        "",
        "## 一、本月脉络（按自然周）",
        "",
        "| 周次 | 收录 | 精选 | 当周头条 |",
        "| --- | --- | --- | --- |",
    ]
    cur = first
    while cur <= date:
        wk_end = min(cur + dt.timedelta(days=6 - cur.weekday()), date)
        ws = _window_stats(items, cur, wk_end)
        lead = ws["selected"][0].title[:60] if ws["selected"] else "—"
        lines.append(f"| {cur.strftime('%m-%d')} ~ {wk_end.strftime('%m-%d')} | "
                     f"{ws['count']} | {ws['selected_count']} | {lead} |")
        cur = wk_end + dt.timedelta(days=1)
    lines += ["", "## 二、本月热度榜（近 30 天独立窗口 · 半衰期 288h）", ""]
    lines += _boards_md(boards, "monthly", limit=15)
    lines += ["", "## 三、本月十大进展", ""]
    for idx, it in enumerate(st["selected"][:10], 1):
        lines.append(_fmt_brief(it, idx))
    lines += ["", "## 四、本月分类分布", "", "| 类别 | 收录 | 精选 |", "| --- | --- | --- |"]
    cat_label = {"paper": "论文", "preprint": "预印本", "policy": "政策与标准",
                 "industry": "产业与行情", "news": "科研与社区", "social": "社媒", "conference": "会议"}
    sel_c = Counter(i.category for i in st["selected"])
    for cat, n in st["categories"].most_common():
        lines.append(f"| {cat_label.get(cat, cat)} | {n} | {sel_c.get(cat, 0)} |")
    lines += ["", "## 五、本月累积热度维度", ""]
    lines += _cumulative_lines(items, first, date)
    lines += ["", "## 六、下阶段顶会日历", ""]
    lines += _conference_lines()
    return "\n".join(lines).rstrip() + "\n"


def build_periodicals(items: list[Item], out_dir: str | Path,
                      date: dt.date | None = None,
                      boards: dict | None = None) -> dict[str, dict[str, str]]:
    """生成当期周报与月报，返回前端回顾所需的映射。"""
    out = Path(out_dir)
    out.mkdir(parents=True, exist_ok=True)
    date = date or dt.datetime.now(UTC).date()
    boards = boards or build_leaderboards(items)
    weekly = render_weekly(items, date, boards)
    monthly = render_monthly(items, date, boards)
    iso = date.isocalendar()
    wkey = f"{iso.year}-W{iso.week:02d}"
    mkey = date.strftime("%Y-%m")
    (out / f"weekly-{wkey}.md").write_text(weekly, encoding="utf-8")
    (out / f"monthly-{mkey}.md").write_text(monthly, encoding="utf-8")
    return {"weekly": {wkey: weekly}, "monthly": {mkey: monthly}}

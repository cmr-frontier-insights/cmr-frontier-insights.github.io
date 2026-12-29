"""快讯与其余动态一览：未入选今日精选、但有具体事件的条目按类别结构化成表。"""
from __future__ import annotations

import datetime as dt
import re

from ..models import Item
from ..normalize.text import clean_text

# 动作词典：按优先级扫描标题，给出「动作/状态」短标签
ACTIONS = [
    ("出口管制", r"出口管制|两用物项|entity list|export control"),
    ("获批", r"获批|批准|核准|授权|通过审评|approved|authoriz|granted"),
    ("受理", r"受理|申报|申请|filed|submitted|application"),
    ("征求意见", r"征求意见|公示|公开征询|draft|consultation"),
    ("印发", r"印发|发布|出台|颁布|issued|released|published|announced"),
    ("公布", r"公布|披露|发布数据|统计|报告显示|reported|data on"),
    ("实施", r"实施|生效|施行|启用|上线|effective|implemented|launched"),
    ("备案", r"备案|登记|列入|纳入|入选|listed|included|added to"),
    ("融资", r"融资|获投|募资|估值|IPO|上市|raises|funding|series [a-e]|valuation"),
    ("收购", r"收购|并购|控股|acquires|acquisition|merger"),
    ("合作", r"合作|签约|协议|授权引进|联手|partners|collaborat|licens|deal"),
    ("投产", r"投产|扩产|开工|建成|产线|量产|production|plant|capacity"),
    ("价格", r"涨价|提价|下跌|上涨|报价|价格|price|surge|slump|rally"),
    ("突破", r"突破|刷新|首次|首创|创纪录|first|record|breakthrough"),
    ("实现", r"实现|开发|研制|合成|制备|构建|achiev|demonstrat|synthesiz|develop|fabricat"),
    ("揭示", r"揭示|发现|证实|阐明|研究|reveal|discover|show|identif|elucidat|study"),
    ("召开", r"召开|举行|主办|参会|大会|年会|论坛|conference|symposium|meeting|congress"),
    ("开源", r"开源|开放数据|代码发布|open[- ]source|dataset|benchmark"),
]

CATEGORY_RULES = [
    ("监管与标准",
     lambda t, s, c: bool(re.search(
         r"标准|规范|合规|监管|审批|审评|许可|认证|备案|检验|检测方法|GB/T|XB/T|YS/T|SN/T|HG/T|ISO|ASTM|REACH|RoHS|FDA|NMPA|EMA|出口管制|两用物项|standard|compliance|regulat|approval|certif", t, re.I))
     and (c == "policy" or bool(re.search(r"标准|规范|监管|审批|许可|认证|备案|GB/T|XB/T|YS/T|FDA|NMPA|standard|approval|regulat", t, re.I)))),
    ("产业与交易",
     lambda t, s, c: c == "industry" or bool(re.search(
         r"融资|投资|并购|收购|合作|签约|协议|投产|扩产|产能|量产|订单|出货|价格|涨价|提价|下跌|上涨|报价|上市|招标|中标|供需|进出口|供应链|市值|营收|财报|funding|raises|acquir|partner|licens|production|capacity|price|supply chain|earnings", t, re.I))),
    ("政策与指南",
     lambda t, s, c: c == "policy" or bool(re.search(
         r"政策|指南|规划|方案|意见|通知|目录|指标|总量调控|行动计划|白皮书|指导意见|部委|商务部|工信部|发改委|自然资源部|市场监管|policy|guideline|roadmap|quota|ministry", t, re.I))),
    ("会议与社区",
     lambda t, s, c: c in ("conference", "social") or bool(re.search(
         r"大会|年会|论坛|峰会|研讨会|学术会议|征集|conference|symposium|congress|workshop|call for papers", t, re.I))),
]
DEFAULT_CATEGORY = "科研进展"

SUBJECT_STOP = re.compile(
    r"^(?:[-—·•\s]+|我国|中国|全球|全球首|国内|近日|最新|重磅|独家|研究|报道|专家|科学家|团队|"
    r"new|novel|first|study|research|report|toward|towards|understanding|from)\s*", re.I)


def category_of(item: Item) -> str:
    text = clean_text(item.title or "")
    summary = clean_text(item.summary or "")
    for name, pred in CATEGORY_RULES:
        if pred(text, summary, item.category):
            return name
    return DEFAULT_CATEGORY


def extract_action(title: str, category: str) -> str:
    t = clean_text(title or "")
    for label, pat in ACTIONS:
        if re.search(pat, t, re.I):
            return label
    return {
        "监管与标准": "监管动态",
        "产业与交易": "产业动态",
        "政策与指南": "政策动态",
        "会议与社区": "会议动态",
        DEFAULT_CATEGORY: "发布研究",
    }.get(category, "动态更新")


def extract_subject(item: Item) -> str:
    ents = item.entities or {}
    # 优先取具体机构 / 元素 / 材料 / 政策号，让主体列像截图中的具体对象
    for key in ("institutions", "policies", "elements", "materials"):
        vals = ents.get(key) or []
        if vals:
            return " / ".join(vals[:2])[:26]
    t = clean_text(item.title or "")
    t = SUBJECT_STOP.sub("", t).strip()
    # 中文：截到首个语义分隔或动词前；英文：截到首个介词/冒号前
    m = re.search(r"[：:，,。；;（(—\-]|的[^\s]{0,6}(?:研究|进展|机制|应用|调控)|"
                  r"\b(?:via|for|with|under|using|by|in|of|to|from|toward|towards)\b", t, re.I)
    head = t[:m.start()] if m and m.start() >= 3 else t
    head = re.sub(r"[ \t]+", " ", head).strip(" ·-—：:,，")
    if not head:
        return "—"
    # 英文标题保留至多 4 个词，避免主体列过宽
    if re.match(r"^[A-Za-z0-9]", head):
        words = head.split()
        head = " ".join(words[:5]) if len(words) > 5 else head
    return head[:30] + ("…" if len(head) > 30 else "")


def short_source(source: str) -> str:
    s = clean_text(source or "")
    s = re.sub(r"\s*\([^)]*\)\s*", "", s)
    s = re.sub(r"（(?:官媒|South China Morning Post|OA)[^）]*）", "", s)
    s = s.replace("（官媒）", "").replace("（", "(").replace("）", ")")
    s = re.sub(r"\(JACS/Angew/Nature/Science/Chem/Joule/AdvMater\)", "顶刊 ISSN 流", s)
    return s.strip()[:34] or "—"


def brief_entry(item: Item) -> dict:
    cat = category_of(item)
    return {
        "id": item.id,
        "subject": extract_subject(item),
        "action": extract_action(item.title, cat),
        "event": clean_text(item.title or "")[:140],
        "summary": clean_text(item.summary or "")[:220],
        "source": short_source(item.source),
        "region": item.region or "",
        "date": str(item.published_at or "")[:10],
        "link": item.link,
        "category": cat,
        "relevance": item.relevance,
        "score": item.score,
        "event_key": item.event_key or "",
    }


def _dedup(entries: list[dict]) -> list[dict]:
    """同题多源保留首条，避免日报表格被同一事件的重复报道刷屏。"""
    out: list[dict] = []
    seen: set[str] = set()
    for e in entries:
        key = re.sub(r"[\s\W_]+", "", e["event"].lower())[:42]
        if not key or key in seen:
            continue
        seen.add(key)
        out.append(e)
    return out


def build_briefs(items: list[Item], date: str | None = None, backfill_days: int = 0) -> dict:
    """构建某日的快讯 + 分类其余动态一览；backfill_days 可向前补齐指定天数。"""
    pool = [i for i in items if not i.selected and i.relevance >= 40]
    if date:
        day = [i for i in pool if str(i.published_at or "")[:10] == date]
        if backfill_days > 0 and len(day) < 8:
            cutoff = (dt.date.fromisoformat(date) - dt.timedelta(days=backfill_days)).isoformat()
            extra = [i for i in pool if cutoff <= str(i.published_at or "")[:10] < date]
            pool = day + sorted(extra, key=lambda x: str(x.published_at or ""), reverse=True)
        else:
            pool = day
    pool = sorted(pool, key=lambda x: (str(x.published_at or ""), x.relevance or 0), reverse=True)
    entries = _dedup([brief_entry(i) for i in pool])

    # 快讯：短句动态优先（新闻 / 政策 / 产业 / 会议），最多 8 条
    quick = [e for e in entries if e["category"] != DEFAULT_CATEGORY and len(e["event"]) <= 110]
    if len(quick) < 4:
        quick += [e for e in entries if e not in quick]
    briefs = quick[:8]

    groups = []
    for name, _ in CATEGORY_RULES + [(DEFAULT_CATEGORY, None)]:
        rows = [e for e in entries if e["category"] == name][:20]
        if rows:
            groups.append({"name": name, "count": sum(1 for e in entries if e["category"] == name),
                           "entries": rows})
    return {"date": date or "", "briefs": briefs, "groups": groups,
            "total": len(entries)}


def render_briefs_md(payload: dict) -> str:
    """生成与截图同口径的 Markdown：快讯 + 其余动态一览（一类一表、一行一件事）。"""
    lines = ["## 07 快讯", ""]
    if payload["briefs"]:
        for idx, e in enumerate(payload["briefs"], 1):
            lines.append(f"- {idx:02d}. {e['event']}（{e['source']}）[原文]({e['link']})")
    else:
        lines.append("- 暂无快讯")
    lines += ["", "## 08 其余动态一览", "",
              f"没有入选今日日报、但有具体事件的 {payload['total']} 条动态，按类别成一表，一行一件事，一类一表。", ""]
    for g in payload["groups"]:
        lines += [f"### {g['name']} · {g['count']} 件", "",
                  "| 主体 | 动作/状态 | 事件 | 来源 |",
                  "| --- | --- | --- | --- |"]
        for e in g["entries"]:
            cells = [e["subject"], e["action"], e["event"], e["source"] + (" · " + e["date"][5:] if e["date"] else "")]
            cells = [c.replace("|", "｜").replace("\n", " ") for c in cells]
            lines.append("| " + " | ".join(cells) + " |")
        lines.append("")
    return "\n".join(lines).rstrip()

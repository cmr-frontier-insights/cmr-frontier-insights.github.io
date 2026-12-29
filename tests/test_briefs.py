"""快讯与其余动态一览栏目回归测试。"""
import unittest

from pathlib import Path

from src.models import Item
from src.render.briefs import build_briefs, category_of, extract_action, extract_subject, render_briefs_md

ROOT = Path(__file__).resolve().parents[1]


def make_item(title, **kw):
    return Item(id=kw.pop("id", "t1"), discovered_at=kw.pop("discovered_at", "2026-12-28T09:00:00Z"),
                title=title, summary=kw.pop("summary", ""), link=kw.pop("link", "https://example.org/a"),
                source=kw.pop("source", "科技日报"), source_id=kw.pop("source_id", "stdaily"),
                region=kw.pop("region", "domestic"), lang=kw.pop("lang", "zh"),
                category=kw.pop("category", "paper"), published_at=kw.pop("published_at", "2026-12-28T08:00:00Z"),
                **kw)


class BriefsTest(unittest.TestCase):
    def test_classification(self):
        self.assertEqual(category_of(make_item("XB/T 001 稀土标准发布", category="policy")), "监管与标准")
        self.assertEqual(category_of(make_item("北方稀土与某企业签署合作协议", category="industry")), "产业与交易")
        self.assertEqual(category_of(make_item("工信部发布稀土总量调控指标", category="policy")), "政策与指南")
        self.assertEqual(category_of(make_item("2026 中国材料大会召开", category="conference")), "会议与社区")
        self.assertEqual(category_of(make_item("NdFeB magnet with enhanced coercivity", category="paper")), "科研进展")

    def test_action_and_subject(self):
        self.assertEqual(extract_action("某公司获 NMPA 批准上市", "监管与标准"), "获批")
        self.assertEqual(extract_action("A rare-earth catalyst reveals novel mechanism", "科研进展"), "揭示")
        self.assertEqual(extract_action("Elsevier chemistry paper", "科研进展"), "发布研究")
        it = make_item("超高硅多级孔ZSM-5分子筛助力废塑料催化转化",
                       entities={"materials": ["分子筛"]})
        self.assertEqual(extract_subject(it), "分子筛")

    def test_build_and_render(self):
        items = [
            make_item("商务部回应美拟签署2026年出口管制现代化法案", category="news", relevance=55, selected=False),
            make_item("锂电池储能柜铁路试运在渝开启", category="news", relevance=48, selected=False, source="人民网（官媒）"),
            make_item("超高硅多级孔ZSM-5分子筛助力废塑料催化转化", category="paper", relevance=42, selected=False,
                      entities={"materials": ["分子筛"]}),
            make_item("精选头条应排除", category="paper", relevance=90, selected=True),
            make_item("低相关噪声应排除", category="paper", relevance=20, selected=False),
        ]
        p = build_briefs(items, "2026-12-28")
        self.assertEqual(p["total"], 3)
        self.assertTrue(any("出口管制" in b["event"] for b in p["briefs"]))
        self.assertFalse(any("精选头条" in e["event"] for g in p["groups"] for e in g["entries"]))
        md = render_briefs_md(p)
        self.assertIn("## 07 快讯", md)
        self.assertIn("## 08 其余动态一览", md)
        self.assertIn("| 主体 | 动作/状态 | 事件 | 来源 |", md)
        self.assertIn("一行一件事", md)

    def test_backfill_window_always_includes_prior_days(self):
        items = [make_item(f"动态 {n}", relevance=50, published_at="2026-12-28T08:00:00Z") for n in range(10)]
        items += [make_item(f"前日动态 {n}", relevance=50, published_at="2026-12-27T08:00:00Z") for n in range(8)]
        self.assertEqual(build_briefs(items, "2026-12-28")["total"], 10)
        self.assertEqual(build_briefs(items, "2026-12-28", backfill_days=1)["total"], 18)

    def test_frontend_briefs_view(self):
        html = (ROOT / "web" / "index.html").read_text(encoding="utf-8")
        js = (ROOT / "web" / "app.js").read_text(encoding="utf-8")
        self.assertIn('data-view="briefs"', html)
        self.assertIn('id="view-briefs"', html)
        self.assertIn("function renderBriefs()", js)
        self.assertIn("briefs: \"快讯与其余动态\"", js)
        self.assertIn("cellsOf", js)  # Markdown 表格渲染
        self.assertIn('class="brief-table"', js)


if __name__ == "__main__":
    unittest.main()

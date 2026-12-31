"""时间戳规范化、周/月榜独立窗口与周报/月报差异化回归测试。"""
from __future__ import annotations

import datetime as dt
import json
import tempfile
import unittest
from pathlib import Path

from src.heat.engine import build_leaderboards
from src.models import Item
from src.normalize.dates import clamp_published_at
from src.render.periodical import build_periodicals, render_monthly, render_weekly
from src.util import UTC


def _item(title: str, source_id: str, age_hours: float, event_key: str, now: dt.datetime) -> Item:
    pub = now - dt.timedelta(hours=age_hours)
    return Item(
        id=f"{event_key}-{source_id}", title=title, summary="镧 铈 钕 催化 材料",
        link=f"https://example.org/{event_key}/{source_id}", source=source_id,
        source_id=source_id, region="overseas", lang="en", category="paper",
        published_at=pub, discovered_at=pub, weight=1.0,
        entities={"elements": ["Nd"], "materials": ["永磁"]},
        relevance=70, score=70, selected=True, event_key=event_key,
    )


class PeriodicalsAndDatesTest(unittest.TestCase):
    def setUp(self):
        self.now = dt.datetime(2026, 12, 31, 12, tzinfo=UTC)
        self.items = [
            _item("Recent A", "s1", 3, "evt-recent", self.now),
            _item("Recent B", "s2", 2, "evt-recent", self.now),
            _item("Week A", "s1", 120, "evt-week", self.now),
            _item("Week B", "s2", 118, "evt-week", self.now),
            _item("Month A", "s1", 480, "evt-month", self.now),
            _item("Month B", "s2", 478, "evt-month", self.now),
        ]

    def test_future_published_at_clamped(self):
        it = _item("Future", "s1", 1, "evt-f", self.now)
        it.published_at = self.now + dt.timedelta(days=365)
        self.assertTrue(clamp_published_at(it, self.now))
        self.assertEqual(it.published_at, it.discovered_at)
        self.assertTrue(it.score_details["date_corrected"])
        self.assertIn("original_published_at", it.score_details)
        self.assertFalse(clamp_published_at(it, self.now))

    def test_weekly_and_monthly_boards_use_independent_windows(self):
        boards = build_leaderboards(self.items, now=self.now)
        rt = {e["event_key"] for e in boards["realtime"]}
        wk = {e["event_key"] for e in boards["weekly"]}
        mo = {e["event_key"] for e in boards["monthly"]}
        self.assertEqual(rt, {"evt-recent"})
        self.assertEqual(wk, {"evt-recent", "evt-week"})
        self.assertEqual(mo, {"evt-recent", "evt-week", "evt-month"})
        self.assertNotEqual(boards["weekly"], boards["monthly"])

    def test_weekly_and_monthly_reports_differ(self):
        date = self.now.date()
        boards = build_leaderboards(self.items, now=self.now)
        weekly = render_weekly(self.items, date, boards)
        monthly = render_monthly(self.items, date, boards)
        self.assertIn("前沿周报", weekly)
        self.assertIn("本周热度榜", weekly)
        self.assertIn("本周快讯汇总", weekly)
        self.assertIn("前沿月报", monthly)
        self.assertIn("本月脉络", monthly)
        self.assertIn("本月分类分布", monthly)
        self.assertNotEqual(weekly, monthly)

    def test_build_periodicals_writes_archives(self):
        with tempfile.TemporaryDirectory() as tmp:
            out = Path(tmp)
            res = build_periodicals(self.items, out, self.now.date())
            self.assertEqual(list(res["weekly"].keys()), ["2026-W53"])
            self.assertEqual(list(res["monthly"].keys()), ["2026-12"])
            self.assertTrue((out / "weekly-2026-W53.md").exists())
            self.assertTrue((out / "monthly-2026-12.md").exists())


if __name__ == "__main__":
    unittest.main()

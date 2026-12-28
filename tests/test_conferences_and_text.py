"""会议专栏、上下标清洗与展示口径回归测试。"""
import datetime as dt
import unittest
from pathlib import Path

from src.heat.engine import cumulative_ranking
from src.models import Item
from src.normalize.entities import extract_entities
from src.normalize.text import clean_text
from src.util import UTC

ROOT = Path(__file__).resolve().parents[1]


class TestTextNormalization(unittest.TestCase):
    def test_html_sub_sup_and_newlines(self):
        raw = ("Ligand Engineering of Pd\n   <sub>5</sub>\n   L\n   <sub>8</sub>\n"
               "Cage with Fe<sup>3+</sup> centers")
        out = clean_text(raw)
        self.assertNotIn("<sub>", out)
        self.assertNotIn("\n", out)
        self.assertIn("Pd₅ L₈", out)
        self.assertIn("Fe³⁺", out)

    def test_latex_sub_sup(self):
        self.assertEqual(
            clean_text("Lattice rotation in $β''$-In$_2$Se$_3$ and K$_{2}$Cr$_{3}$As$_{3}$"),
            "Lattice rotation in β''-In₂Se₃ and K₂Cr₃As₃",
        )


class TestConferenceDimension(unittest.TestCase):
    def test_extract_conference_entities(self):
        en = extract_entities("Highlights from the MRS Spring Meeting on perovskite solar cells")
        self.assertIn("美国材料研究学会春/秋季年会", en["conferences"])
        zh = extract_entities("中国稀土学会学术年会发布稀土绿色提取新技术")
        self.assertIn("中国稀土学会年会", zh["conferences"])

    def test_cumulative_conference_ranking(self):
        now = dt.datetime.now(UTC)
        item = Item(id="t1", title="MRS Spring Meeting perovskite session", summary="rare earth doped perovskite",
                    link="https://example.org/a", source="MRS", source_id="mrs_meeting",
                    region="overseas", lang="en", category="conference",
                    published_at=now, discovered_at=now)
        item.entities = extract_entities(item.title + " " + item.summary)
        rows = cumulative_ranking([item])
        self.assertIn("conference", rows)
        self.assertTrue(any(r["name"] == "美国材料研究学会春/秋季年会" for r in rows["conference"]))


class TestFrontendContracts(unittest.TestCase):
    def test_review_newest_first_scoring_guide_and_conference_view(self):
        js = (ROOT / "web" / "app.js").read_text(encoding="utf-8")
        html = (ROOT / "web" / "index.html").read_text(encoding="utf-8")
        css = (ROOT / "web" / "style.css").read_text(encoding="utf-8")
        self.assertIn('data-view="conference"', html)
        self.assertIn('id="view-conference"', html)
        self.assertIn('class="tab active" data-review-order="desc"', html)
        self.assertIn('reviewOrder: "desc"', js)
        self.assertIn("function showScoringGuide", js)
        self.assertIn("data-scoring-guide", js)
        self.assertIn("function renderConference", js)
        self.assertIn("data-hot-share", js)
        self.assertIn("conference: \"顶会专栏\"", js)
        self.assertIn("const cleanText =", js)
        self.assertIn("overflow-wrap: anywhere", css)
        self.assertIn(".conf-grid", css)


if __name__ == "__main__":
    unittest.main()

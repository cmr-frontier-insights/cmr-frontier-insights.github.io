"""模型评分容错测试：已有模型评分不被降级覆盖、故障熔断、预算限制与诊断命令。"""
from __future__ import annotations

import json
import os
import tempfile
import threading
import unittest
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]

from src.fixture import sample_items
from src.normalize.entities import annotate
from src.render.daily import render_daily
from src.score.selector import llm_diagnose, reset_llm_state, score_item

DIMS = {"substance": 80, "novelty": 78, "evidence": 82, "mechanism": 75, "transferability": 70}


class _Handler(BaseHTTPRequestHandler):
    calls: list[dict] = []
    fail_mode: bool = False
    vary: bool = False

    def do_POST(self):
        n = int(self.headers.get("Content-Length", "0"))
        req = json.loads(self.rfile.read(n).decode("utf-8"))
        _Handler.calls.append(req)
        if _Handler.fail_mode:
            self.send_response(500)
            self.end_headers()
            self.wfile.write(b"error")
            return
        dims = dict(DIMS)
        if _Handler.vary and "产业分析员" in req["messages"][-1]["content"]:
            dims = {k: max(0, v - 40) for k, v in dims.items()}
        content = json.dumps({
            "dimensions": dims, "weighted_score": 0,
            "evidence_level": "peer_reviewed_experiment",
            "needs_verification": False,
            "recommendation_reason": "核验实验数据",
        }, ensure_ascii=False)
        body = json.dumps({"choices": [{"message": {"content": content}}]}, ensure_ascii=False).encode("utf-8")
        self.send_response(200)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, *args):
        pass


class TestLLMResilience(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.server = HTTPServer(("127.0.0.1", 0), _Handler)
        cls.port = cls.server.server_address[1]
        threading.Thread(target=cls.server.serve_forever, daemon=True).start()

    @classmethod
    def tearDownClass(cls):
        cls.server.shutdown()
        cls.server.server_close()

    def setUp(self):
        _Handler.calls.clear()
        _Handler.fail_mode = False
        _Handler.vary = False
        reset_llm_state()
        os.environ["CMR_LLM_URL"] = f"http://127.0.0.1:{self.port}/v1/chat/completions"
        os.environ["CMR_LLM_KEY"] = "test-key"
        os.environ["CMR_LLM_MODEL"] = "model-a"
        os.environ["CMR_LLM_SECOND_MODEL"] = "model-a"
        os.environ.pop("CMR_LLM_FAIL_THRESHOLD", None)

    def tearDown(self):
        reset_llm_state()
        for k in ("CMR_LLM_URL", "CMR_LLM_KEY", "CMR_LLM_MODEL", "CMR_LLM_SECOND_MODEL", "CMR_LLM_FAIL_THRESHOLD"):
            os.environ.pop(k, None)

    def _item(self, idx=0):
        return annotate(sample_items()[idx])

    def test_keeps_existing_llm_score_when_llm_disabled(self):
        item = self._item()
        item.score = 77.5
        item.selected = True
        item.score_details = {"method": "llm_dual", "dimensions": {k: 77 for k in DIMS}}
        os.environ.pop("CMR_LLM_URL")
        os.environ.pop("CMR_LLM_KEY")
        out = score_item(item)
        self.assertEqual(out.score, 77.5)
        self.assertTrue(out.selected)
        self.assertEqual(out.score_details["method"], "llm_dual")
        self.assertEqual(len(_Handler.calls), 0)

    def test_force_rescore_can_downgrade_when_user_asks(self):
        item = self._item()
        item.score_details = {"method": "llm_dual"}
        os.environ.pop("CMR_LLM_URL")
        os.environ.pop("CMR_LLM_KEY")
        out = score_item(item, force=True)
        self.assertEqual(out.score_details["method"], "heuristic")

    def test_heuristic_is_upgraded_when_llm_available(self):
        item = self._item()
        item.score_details = {"method": "heuristic"}
        out = score_item(item)
        self.assertIn(out.score_details["method"], ("llm_dual", "llm_dual_arbitrated"))
        self.assertEqual(len(_Handler.calls), 2)

    def test_circuit_breaker_stops_after_repeated_failures(self):
        os.environ["CMR_LLM_FAIL_THRESHOLD"] = "3"
        _Handler.fail_mode = True
        reset_llm_state()
        a = score_item(self._item(0))
        b = score_item(self._item(1))
        calls_after_b = len(_Handler.calls)
        c = score_item(self._item(2))
        self.assertEqual(a.score_details["method"], "llm_fallback_heuristic")
        self.assertEqual(b.score_details["method"], "llm_fallback_heuristic")
        # 熔断后不再发请求，直接启发式
        self.assertEqual(len(_Handler.calls), calls_after_b)
        self.assertEqual(c.score_details["method"], "heuristic")

    def test_budget_caps_llm_calls_per_run(self):
        _Handler.vary = False  # 双评分数一致，不触发仲裁
        reset_llm_state(2)
        a = score_item(self._item(0))
        b = score_item(self._item(1))
        self.assertEqual(a.score_details["method"], "llm_dual")
        self.assertEqual(b.score_details["method"], "llm_fallback_heuristic")
        self.assertEqual(len(_Handler.calls), 2)

    def test_empty_model_env_falls_back_to_default(self):
        os.environ["CMR_LLM_MODEL"] = ""
        os.environ["CMR_LLM_SECOND_MODEL"] = ""
        out = score_item(self._item(0))
        self.assertIn(out.score_details["method"], ("llm_dual", "llm_dual_arbitrated"))
        self.assertEqual({c["model"] for c in _Handler.calls}, {"gpt-4o-mini"})
        diag = llm_diagnose()
        self.assertTrue(diag["ok"])
        self.assertEqual(diag["model"], "gpt-4o-mini")

    def test_llm_diagnose(self):
        res = llm_diagnose()
        self.assertTrue(res["ok"])
        self.assertTrue(res["enabled"])
        self.assertNotIn("test-key", json.dumps(res, ensure_ascii=False))
        os.environ.pop("CMR_LLM_URL")
        res2 = llm_diagnose()
        self.assertFalse(res2["ok"])

    def test_scoring_status_in_bundle(self):
        with tempfile.TemporaryDirectory() as tmp:
            items = [self._item(0)]
            score_item(items[0])
            summary = render_daily(items, tmp)
            self.assertIn("scoring", summary)
            self.assertGreaterEqual(summary["scoring"]["llm_scored"], 1)
            text = (Path(tmp) / "bundle.js").read_text(encoding="utf-8")
            self.assertIn('"scoring":', text)

    def test_workflows_inject_llm_and_diagnose(self):
        pages = (ROOT / ".github" / "workflows" / "pages.yml").read_text(encoding="utf-8")
        daily = (ROOT / ".github" / "workflows" / "daily.yml").read_text(encoding="utf-8")
        for wf in (pages, daily):
            self.assertIn("CMR_LLM_URL: ${{ secrets.CMR_LLM_URL }}", wf)
            self.assertIn("CMR_LLM_KEY: ${{ secrets.CMR_LLM_KEY }}", wf)
            self.assertIn("python -m src llm-check || true", wf)
        js = (ROOT / "web" / "app.js").read_text(encoding="utf-8")
        self.assertIn("engine-line", js)
        self.assertIn("D.scoring", js)


if __name__ == "__main__":
    unittest.main()

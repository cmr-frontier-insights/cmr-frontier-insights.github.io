"""命令行入口：ingest / annotate / score / daily / pipeline / status / serve。"""
from __future__ import annotations

import argparse
import datetime as dt
import json
import logging
import os
import sys
from pathlib import Path

from .collectors.base import collect_channel
from .fixture import sample_items
from .heat.engine import build_leaderboards, cumulative_ranking
from .models import Item
from .normalize.entities import annotate, cluster_events
from .render.daily import render_daily
from .score.selector import score_item
from .store import Store
from .util import UTC, load_dotenv, load_yaml

ROOT = Path(__file__).resolve().parents[1]
load_dotenv()
logging.basicConfig(level=logging.INFO, format="%(levelname)s %(name)s: %(message)s")
log = logging.getLogger("cmr")


def load_config() -> dict:
    return load_yaml(ROOT / "config" / "sources.yaml")


def ingest(store: Store, hours: int = 72, offline: bool = False) -> list[Item]:
    if offline:
        items = sample_items()
        log.info("离线模式：载入 %d 条样例", len(items))
    else:
        cfg = load_config()
        since = dt.datetime.now(UTC) - dt.timedelta(hours=hours)
        items = []
        for ch in cfg["channels"]:
            items.extend(collect_channel(ch, since, cfg.get("user_agent", "CMR-Frontier-Insights/0.1")))
    items = cluster_events([annotate(it) for it in items])
    inserted = store.upsert_many(items)
    store.log_run(len(items), inserted)
    log.info("采集 %d 条，新增入库 %d 条，库内总计 %d 条", len(items), inserted, store.count())
    return store.get_items(hours=max(hours, 720))


def process_store(store: Store, hours: int = 720, rescore: bool = False) -> list[Item]:
    from .score.selector import (llm_enabled, llm_known_method, reset_llm_state)

    from .normalize.dates import clamp_published_at
    items = cluster_events([annotate(it) for it in store.get_items(hours=hours)])
    for it in items:
        if clamp_published_at(it):
            store.update_item(it)
    force = bool(rescore or os.getenv("CMR_FORCE_RESCORE") == "1")
    try:
        max_items = max(0, int(os.getenv("CMR_LLM_MAX_ITEMS", "150")))
    except ValueError:
        max_items = 150
    # 每条双评最多 2 次请求，再预留仲裁余量；预算只限制本次批量，不影响已有模型评分
    reset_llm_state(max_items * 2 if max_items else 0)
    upgraded = kept = 0
    for it in items:
        prev = str((it.score_details or {}).get("method", ""))
        if not force and llm_known_method(prev):
            kept += 1
            store.update_item(it)
            continue
        score_item(it, force=force)
        if llm_known_method(str((it.score_details or {}).get("method", ""))):
            upgraded += 1
        store.update_item(it)
    if llm_enabled():
        log.info("LLM 评分已启用：本次新增/重评 %d 条模型评分，保留 %d 条已有模型评分（预算 %d 条）",
                 upgraded, kept, max_items)
    return items


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser("cmr", description="化学·材料·稀土前沿动态系统")
    parser.add_argument("command", choices=["ingest", "score", "daily", "pipeline", "status", "serve", "bridge", "mcp", "import-xmol", "llm-check"])
    parser.add_argument("--offline", action="store_true", help="使用内置样例数据，不联网")
    parser.add_argument("--hours", type=int, default=72, help="采集回溯窗口（小时）")
    parser.add_argument("--data-dir", default=str(ROOT / "data"))
    parser.add_argument("--port", type=int, default=8765)
    parser.add_argument("--check", action="store_true", help="仅自检 RSS 桥配置与连通性")
    parser.add_argument("--rescore", action="store_true", help="忽略已有模型评分，强制重评（受 CMR_LLM_MAX_ITEMS 预算限制）")
    parser.add_argument("--file", default="", help="import-xmol 的题录文件路径（DOI 列表 / BibTeX / CSV）")
    args = parser.parse_args(argv)

    if args.command == "mcp":
        from .mcp_server import serve_stdio
        serve_stdio(Path(args.data_dir))
        return 0

    if args.command == "bridge":
        from .collectors.bridge import check_bridge
        cfg = load_config()
        ua = cfg.get("user_agent", "CMR-Frontier-Insights/0.1")
        bridges = [c for c in cfg["channels"] if c.get("kind") == "rss_bridge"]
        results = [check_bridge(c, ua) for c in bridges] if args.check else [
            {"id": c["id"], "enabled": c.get("enabled", False),
             "urls": c.get("urls_env", "") or c.get("url", ""), "compliance": c.get("compliance", "")}
            for c in bridges
        ]
        print(json.dumps(results, ensure_ascii=False, indent=2))
        return 0

    if args.command == "llm-check":
        from .score.selector import llm_diagnose
        res = llm_diagnose()
        print(json.dumps(res, ensure_ascii=False, indent=2))
        return 0 if res.get("ok") else 1

    store = Store(Path(args.data_dir) / "cmr.sqlite3")
    try:
        if args.command == "status":
            print(json.dumps({"total_items": store.count(), "config": str(ROOT / "config")},
                             ensure_ascii=False, indent=2))
            return 0
        if args.command == "import-xmol":
            if not args.file:
                parser.error("import-xmol 需要 --file <题录文件>")
            from .collectors.xmol_import import import_xmol
            cfg = load_config()
            result = import_xmol(args.file, store, cfg.get("user_agent", "CMR-Frontier-Insights/0.1"))
            items = process_store(store, rescore=args.rescore)
            result.update(render_daily(items, Path(args.data_dir)))
            print(json.dumps(result, ensure_ascii=False, indent=2))
            return 0
        if args.command == "serve":
            from .server import serve
            serve(Path(args.data_dir), args.port)
            return 0
        if args.command in ("ingest", "pipeline"):
            ingest(store, args.hours, args.offline)
        if args.command in ("score", "pipeline", "daily"):
            items = process_store(store, rescore=args.rescore)
            if args.command in ("daily", "pipeline"):
                summary = render_daily(items, Path(args.data_dir))
                print(json.dumps(summary, ensure_ascii=False, indent=2))
            else:
                from .render.daily import scoring_status
                print(json.dumps({"scored": len(items), "selected": sum(1 for i in items if i.selected),
                                  "scoring": scoring_status(items)},
                                 ensure_ascii=False, indent=2))
        return 0
    finally:
        store.close()


if __name__ == "__main__":
    sys.exit(main())

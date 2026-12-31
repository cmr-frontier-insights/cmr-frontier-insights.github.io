"""发布日期规范化：拦截期刊卷期预印的未来 publication_date，避免页面出现 2027 年时间戳。"""
from __future__ import annotations

import datetime as dt

from ..models import Item
from ..util import now_utc


def clamp_published_at(item: Item, now: dt.datetime | None = None,
                       grace_days: int = 2) -> bool:
    """若 published_at 超出当前时间 + 容忍窗口，回退到 discovered_at（或当前时间）。"""
    now = now or now_utc()
    horizon = now + dt.timedelta(days=grace_days)
    if item.published_at <= horizon:
        return False
    fallback = item.discovered_at if item.discovered_at <= horizon else now
    details = dict(item.score_details or {})
    details["original_published_at"] = item.published_at.isoformat()
    details["date_corrected"] = True
    item.score_details = details
    item.published_at = fallback
    return True

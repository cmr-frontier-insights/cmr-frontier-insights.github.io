"""标题与摘要文本清洗：把上下标标记转为 Unicode 上下标并压缩异常换行。

Crossref / 期刊 RSS 的题录常把分子式写成 `<sub>3</sub>`、`$_{2}$`、`^{3+}`，
并在标签两侧插入大量空白与换行；直接展示会导致标题被拆成多行且出现裸标签。
"""
from __future__ import annotations

import re

SUB_MAP = str.maketrans("0123456789+-()", "₀₁₂₃₄₅₆₇₈₉₊₋₍₎")
SUP_MAP = str.maketrans("0123456789+-()", "⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻⁽⁾")
SUB_CHARS = "₀₁₂₃₄₅₆₇₈₉₊₋₍₎⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻⁽⁾"

_SUB_TAG = re.compile(r"<\s*sub\s*>(.*?)<\s*/\s*sub\s*>", re.I | re.S)
_SUP_TAG = re.compile(r"<\s*sup\s*>(.*?)<\s*/\s*sup\s*>", re.I | re.S)
_LATEX_SUB = re.compile(r"_\{([^{}]+)\}|_([A-Za-z0-9])")
_LATEX_SUP = re.compile(r"\^\{([^{}]+)\}|\^([A-Za-z0-9+-])")
_HTML_TAG = re.compile(r"</?\s*(?:sub|sup|i|b|em|strong|span|small)\s*[^>]*>", re.I)
_ADJACENT_SUB = re.compile(r"(?<=[A-Za-z0-9\)])\s+(?=[" + SUB_CHARS + r"])")


def _sub(value: str) -> str:
    return re.sub(r"\s+", "", value).translate(SUB_MAP)


def _sup(value: str) -> str:
    return re.sub(r"\s+", "", value).translate(SUP_MAP)


def clean_text(value: str) -> str:
    """归一化上下标、去除残留内联标签、折叠空白与换行。"""
    if not value:
        return ""
    text = str(value)
    text = _SUB_TAG.sub(lambda m: _sub(m.group(1)), text)
    text = _SUP_TAG.sub(lambda m: _sup(m.group(1)), text)
    text = _LATEX_SUB.sub(lambda m: _sub(m.group(1) if m.group(1) is not None else m.group(2)), text)
    text = _LATEX_SUP.sub(lambda m: _sup(m.group(1) if m.group(1) is not None else m.group(2)), text)
    text = text.replace("$", "")
    text = _HTML_TAG.sub("", text)
    text = re.sub(r"\s+", " ", text).strip()
    text = _ADJACENT_SUB.sub("", text)
    return text

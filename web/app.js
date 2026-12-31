/* CMR Frontier Insights 静态前端：零依赖，直接读取 data/bundle.js */
(function () {
  "use strict";
  const D = window.CMR_DATA || { generatedAt: "", date: "", counts: {}, items: [], hot: {}, cumulative: {}, daily: "", sources: [] };
  const ITEMS = D.items || [];
  const SELECTED = ITEMS.filter(i => i.selected).sort((a, b) => b.score - a.score);
  const HOT = D.hot || { realtime: [], weekly: [], monthly: [] };
  const CUM = D.cumulative || {};
  const CONFS = D.conferences || [];
  const CUM_LABELS = {
    element: "元素", material: "材料体系", mechanism: "机理", institution: "机构",
    policy: "政策", company: "企业", price_target: "价格标的", conference: "顶会"
  };
  const ELEMENT_NAMES = {
    La: "镧", Ce: "铈", Pr: "镨", Nd: "钕", Pm: "钷", Sm: "钐", Eu: "铕", Gd: "钆",
    Tb: "铽", Dy: "镝", Ho: "钬", Er: "铒", Tm: "铥", Yb: "镱", Lu: "镥", Sc: "钪", Y: "钇"
  };
  const GROUPS = [
    ["论文与预印本", i => ["paper", "preprint"].includes(i.category)],
    ["政策与指标", i => i.category === "policy"],
    ["产业与行情", i => i.category === "industry"],
    ["科研 · 社区 · 会议", i => ["news", "social", "conference"].includes(i.category)]
  ];
  const CATEGORY_ZH = {
    paper: "论文", preprint: "预印本", policy: "政策", industry: "产业行情",
    news: "科研资讯", social: "社区社媒", conference: "会议"
  };
  const METHOD_ZH = {
    heuristic: "规则启发式", llm_dual: "LLM 双次独立打分", llm_dual_arbitrated: "LLM 双评 + 分歧仲裁",
    llm_single: "LLM 单次（已标待核查）", llm_fallback_heuristic: "LLM 不可用 · 降级"
  };
  const state = { view: "daily", category: "all", hotBoard: "realtime", cumCategory: "element",
                  element: "", q: "", storyKey: "", storyTitle: "", prevView: "daily",
                  reviewOrder: "desc", reviewType: "daily", reviewDate: "", briefDate: "",
                  confGroup: "all", confFocus: "" };

  const $ = s => document.querySelector(s);
  const esc = v => String(v == null ? "" : v).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  // 与 src/normalize/text.py 同口径：把题录的 <sub>/<sup>/LaTeX 上下标转为 Unicode 并折叠异常换行
  const SUB_MAP = { "0": "₀", "1": "₁", "2": "₂", "3": "₃", "4": "₄", "5": "₅", "6": "₆", "7": "₇", "8": "₈", "9": "₉", "+": "₊", "-": "₋", "(": "₍", ")": "₎" };
  const SUP_MAP = { "0": "⁰", "1": "¹", "2": "²", "3": "³", "4": "⁴", "5": "⁵", "6": "⁶", "7": "⁷", "8": "⁸", "9": "⁹", "+": "⁺", "-": "⁻", "(": "⁽", ")": "⁾" };
  const mapChars = (s, map) => String(s).replace(/\s+/g, "").split("").map(c => map[c] || c).join("");
  const cleanText = v => String(v == null ? "" : v)
    .replace(/<\s*sub\s*>([\s\S]*?)<\s*\/\s*sub\s*>/gi, (_m, s) => mapChars(s, SUB_MAP))
    .replace(/<\s*sup\s*>([\s\S]*?)<\s*\/\s*sup\s*>/gi, (_m, s) => mapChars(s, SUP_MAP))
    .replace(/_\{([^{}]+)\}|_([A-Za-z0-9])/g, (_m, a, b) => mapChars(a || b, SUB_MAP))
    .replace(/\^\{([^{}]+)\}|\^([A-Za-z0-9+-])/g, (_m, a, b) => mapChars(a || b, SUP_MAP))
    .replace(/\$/g, "")
    .replace(/<\/?\s*(?:sub|sup|i|b|em|strong|span|small)\s*[^>]*>/gi, "")
    .replace(/\s+/g, " ").trim()
    .replace(/([A-Za-z0-9\)])\s+([₀₁₂₃₄₅₆₇₈₉₊₋₍₎⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻⁽⁾])/g, "$1$2");
  const txt = v => esc(cleanText(v));
  const fmtDate = s => { try { return new Date(s).toLocaleString("zh-CN", { timeZone: "Asia/Shanghai", hour12: false, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" }); } catch (_) { return s || ""; } };
  const fmtDay = s => { try { const d = /^\d{4}-\d{2}-\d{2}$/.test(s) ? s + "T00:00:00+08:00" : s; return new Date(d).toLocaleDateString("zh-CN", { timeZone: "Asia/Shanghai", year: "numeric", month: "long", day: "numeric" }); } catch (_) { return s || ""; } };

  function chips(i) {
    const c = [`<span class="chip blue">${esc(CATEGORY_ZH[i.category] || i.category)}</span>`,
               `<span class="chip">${esc(i.source)}</span>`,
               `<span class="chip">评分 ${Number(i.score || 0).toFixed(0)}</span>`];
    if (i.needs_verification) c.push('<span class="chip amber">待核查</span>');
    (i.entities && i.entities.elements || []).slice(0, 5).forEach(e => c.push(`<span class="chip teal">${esc(e)}</span>`));
    (i.entities && i.entities.materials || []).slice(0, 2).forEach(m => c.push(`<span class="chip">${esc(m)}</span>`));
    return c.join("");
  }

  function card(i, lead) {
    return `<article class="card ${lead ? "lead" : ""}">
      ${lead ? '<div class="lead-label">今日头条 · TOP STORY</div>' : ""}
      <h3><a href="${esc(i.link)}" target="_blank" rel="noopener" data-story="${esc(i.event_key || i.id)}" title="查看同事件多来源整合">${txt(i.title)}</a></h3>
      <div class="meta">${chips(i)}<span>${esc(fmtDate(i.published_at))}</span></div>
      <p class="summary">${txt((i.summary || "").slice(0, 420))}</p>
      ${i.recommendation_reason ? `<p class="reason">推荐理由：${esc(i.recommendation_reason)}</p>` : ""}
      <div class="card-foot">
        <span class="muted">${esc(i.evidence_level || "未分级")} · ${esc(i.lang || "")}</span>
        <span><button class="link-btn" data-detail="${esc(i.id)}">评分与证据详情</button> · <a href="${esc(i.link)}" target="_blank" rel="noopener">打开原文 ↗</a></span>
      </div>
    </article>`;
  }

  function renderHero() {
    const dayText = fmtDay(D.date || D.generatedAt);
    const el = $("#hero-date-main"); if (el) el.textContent = dayText;
    const ed = $("#hero-edition");
    if (ed) ed.textContent = (D.edition && D.edition.label) || (D.date ? D.date + " 20:00 北京时间定版" : "");
    const c = D.counts || { items: ITEMS.length, selected: SELECTED.length, hot: (HOT.realtime || []).length };
    const channels = c.channels != null ? c.channels : (D.sources || []).filter(s => s.enabled).length;
    $("#topbar-stats").textContent = `收录 ${c.items} · 精选 ${c.selected} · 热点 ${c.hot} · 通道 ${channels}`;
    $("#cat-tabs").innerHTML = ['<button class="tab active" data-cat="all">全部</button>'].concat(
      ["论文", "政策", "产业", "社区"].map((label, idx) =>
        `<button class="tab" data-cat="${idx}">${esc(label)}</button>`)).join("");
  }

  function feedCard(i) {
    const els = (i.entities && i.entities.elements || []).slice(0, 4);
    return `<article class="feed-card" id="item-${esc(i.id)}">
      <div class="feed-score"><b>${Number(i.score || 0).toFixed(1)}</b>
        <span class="chip">${esc(CATEGORY_ZH[i.category] || i.category)}</span></div>
      <div class="feed-main">
        <h3><a href="${esc(i.link)}" target="_blank" rel="noopener" data-story="${esc(i.event_key || i.id)}" title="查看同事件多来源整合">${txt(i.title)}</a></h3>
        <p class="summary">${txt((i.summary || "").slice(0, 360))}</p>
        ${i.recommendation_reason ? `<p class="reason">推荐理由：${esc(i.recommendation_reason)}</p>` : ""}
      </div>
      <div class="feed-side">
        <div class="chips"><span class="chip">${esc(i.source)}</span>${els.map(e => `<span class="chip teal">${esc(e)}</span>`).join("")}
          ${i.needs_verification ? '<span class="chip amber">待核查</span>' : ""}</div>
        <div class="meta">${esc(fmtDate(i.published_at))} · ${esc(i.evidence_level || "未分级")}</div>
        <div class="actions"><button class="link-btn" data-detail="${esc(i.id)}">评分详情</button>
          <a href="${esc(i.link)}" target="_blank" rel="noopener">打开 ↗</a></div>
      </div>
    </article>`;
  }

  function renderDaily() {
    const box = $("#daily-content");
    let html = "";
    if (state.q || state.element) {
      let res = ITEMS;
      if (state.q) {
        const q = state.q.toLowerCase();
        res = res.filter(i => (i.title + " " + i.summary + " " + i.source + " " + JSON.stringify(i.entities || {})).toLowerCase().includes(q));
      }
      if (state.element) res = res.filter(i => (i.entities && i.entities.elements || []).includes(state.element));
      res = res.sort((a, b) => (b.score || 0) - (a.score || 0));
      html += `<div class="section-head"><div><h2>检索结果 · ${res.length} 条</h2>
        <p class="muted">${state.q ? "关键词：" + esc(state.q) : ""} ${state.element ? "元素：" + esc(state.element) : ""}
        <button class="link-btn" id="clear-filter">清除筛选</button></p></div></div>`;
      html += res.slice(0, 40).map(feedCard).join("") || '<div class="card muted">没有匹配条目</div>';
      box.innerHTML = html;
      const clr = $("#clear-filter");
      if (clr) clr.onclick = () => { state.q = ""; state.element = ""; $("#search").value = ""; renderDaily(); };
      return;
    }
    // 精选速览 Top5
    if (SELECTED.length) {
      html += `<div class="digest-card"><div class="digest-head"><h2>精选</h2><span class="muted">TOP 5 · 点击定位原文卡片</span></div>
        <div class="digest-list">${SELECTED.slice(0, 5).map((i, idx) => `
          <div class="digest-row" data-goto="${esc(i.id)}">
            <span class="digest-num">${String(idx + 1).padStart(2, "0")}</span>
            <span class="digest-title">${txt(i.title)}</span>
            <span class="digest-score">${Number(i.score || 0).toFixed(1)}</span>
            <span class="digest-arrow">›</span>
          </div>`).join("")}</div></div>`;
    }
    // 今日头条横幅
    if (SELECTED.length) {
      const lead = SELECTED[0];
      const glyph = (lead.entities && lead.entities.elements || [])[0] || "CMR";
      html += `<div class="lead-banner">
        <div class="lead-visual"><span class="vis-tag">TOP STORY · 今日头条</span>
          <span class="vis-glyph">${esc(glyph)}</span>
          <span class="vis-foot">${esc(CATEGORY_ZH[lead.category] || lead.category)} · ${esc(lead.source)}</span></div>
        <div class="lead-body"><div class="lead-label">头条精选</div>
          <h3><a href="${esc(lead.link)}" target="_blank" rel="noopener" data-story="${esc(lead.event_key || lead.id)}" title="查看同事件多来源整合">${txt(lead.title)}</a></h3>
          <p class="summary">${txt((lead.summary || "").slice(0, 240))}</p>
          <div class="meta"><span class="chip blue">评分 ${Number(lead.score || 0).toFixed(1)}</span>
            <span class="chip">${esc(lead.source)}</span><span>${esc(fmtDate(lead.published_at))}</span>
            <button class="link-btn" data-detail="${esc(lead.id)}">评分详情</button>
            <a href="${esc(lead.link)}" target="_blank" rel="noopener">打开原文 ↗</a></div>
        </div></div>`;
    }
    // 按日期分组的信息流
    let list = SELECTED;
    if (state.category !== "all" && GROUPS[Number(state.category)]) {
      const pred = GROUPS[Number(state.category)][1];
      list = list.filter(pred);
    }
    const byDay = new Map();
    for (const i of list) {
      const d = (i.published_at || "").slice(0, 10) || "未标日期";
      if (!byDay.has(d)) byDay.set(d, []);
      byDay.get(d).push(i);
    }
    const days = [...byDay.keys()].sort().reverse();
    html += days.map(d => `<div class="feed-day">${esc(fmtDay(d))}<small>精选 ${byDay.get(d).length} 条 · 五维评分排序</small></div>`
      + byDay.get(d).sort((a, b) => (b.score || 0) - (a.score || 0)).map(feedCard).join("")).join("")
      || '<div class="card muted">当前暂无精选条目</div>';
    const restAll = ITEMS.filter(i => !i.selected && i.relevance >= 40);
    const perSource = {}, rest = [];
    for (const i of restAll) {
      const sid = i.source_id || i.source;
      if ((perSource[sid] || 0) >= 8) continue;
      perSource[sid] = (perSource[sid] || 0) + 1;
      rest.push(i);
      if (rest.length >= 40) break;
    }
    if (rest.length) {
      html += `<div class="group-title">其余动态一览 · ${restAll.length}</div><div class="card"><ul class="rest-list">` +
        rest.map(i => `<li><a href="${esc(i.link)}" target="_blank" rel="noopener">${txt(i.title)}</a> · <span class="muted">${esc(i.source)}</span></li>`).join("") + "</ul></div>";
    }
    const reports = D.reports || (D.date ? { [D.date]: D.daily || "" } : {});
    const repDates = Object.keys(reports).sort().reverse();
    const initialRep = repDates.includes(D.date) ? D.date : (repDates[0] || "");
    html += `<details class="report-box"><summary>日报归档 · 共 ${repDates.length} 期（点击展开并切换日期）
      <button class="link-btn" data-review-open style="margin-left:10px">打开完整日报回顾 →</button></summary>
      <div class="report-switch">${repDates.map(d => `<button class="link-btn${d === initialRep ? " active" : ""}" data-report-date="${esc(d)}">${esc(d)}</button>`).join("")}</div>
      <div class="markdown" id="report-md">${txt(reports[initialRep] || "")}</div></details>`;
    box.innerHTML = html;
    box.onclick = e => {
      if (e.target.closest("[data-review-open]")) { e.preventDefault(); switchView("review"); return; }
      const pick = e.target.closest("[data-report-date]");
      if (pick) {
        const d = pick.dataset.reportDate;
        const md = $("#report-md");
        if (md) md.textContent = cleanText(reports[d] || "");
        box.querySelectorAll("[data-report-date]").forEach(b => b.classList.toggle("active", b === pick));
        return;
      }
      const row = e.target.closest("[data-goto]");
      if (!row) return;
      const target = document.getElementById("item-" + row.dataset.goto);
      if (!target) return;
      target.scrollIntoView({ behavior: "smooth", block: "center" });
      target.classList.add("flash");
      setTimeout(() => target.classList.remove("flash"), 1600);
    };
  }

  const langChip = l => l ? `<span class="chip teal">${l === "zh" ? "中文" : "English"}</span>` : "";

  function showSourceModal(label, title, sub, list) {
    const itemsHtml = (list || []).map((it, idx) => `
      <li class="source-item">
        <div class="source-item-top">
          <span class="src-idx">${String(idx + 1).padStart(2, "0")}</span>
          <a href="${esc(it.link)}" target="_blank" rel="noopener">${txt(it.title)}</a>
        </div>
        <div class="meta">
          <span class="chip">${esc(it.source)}</span>
          <span class="chip blue">评分 ${Number(it.score || 0).toFixed(0)}</span>
          ${langChip(it.lang)}
          <span>${esc(fmtDate(it.published_at))}</span>
          <a class="link-btn" href="${esc(it.link)}" target="_blank" rel="noopener" style="margin-left:auto">打开原文 ↗</a>
        </div>
      </li>`).join("") || '<li class="muted">暂无来源明细</li>';
    $("#modal-body").innerHTML = `
      <div class="lead-label">来源合集 · ${esc(label)}</div>
      <h2 style="margin:6px 0 4px;font-size:21px">${txt(title)}
        <span class="muted" style="font-size:13px;font-weight:400">${(list || []).length} 条</span></h2>
      <p class="muted">${esc(sub)}</p>
      <ol class="source-collection">${itemsHtml}</ol>`;
    $("#modal").hidden = false;
  }
  function showEventCollection(board, idx) {
    const e = (HOT[board] || [])[idx];
    if (!e) return;
    const boardLabel = { realtime: "实时 48h 榜", weekly: "周榜（近 7 天）", monthly: "月榜（近 30 天）" }[board] || board;
    showSourceModal(boardLabel, e.title,
      `${e.source_count || (e.items || []).length} 个独立信源 · 热度 ${Number(e.heat).toFixed(1)} · 点击标题直达原文`,
      e.items);
  }

  /* ---- 同事件多来源整合详情页（对标 CBA 详情模板：左窄栏 / 中正文 / 右相关链接与标签） ---- */
  const STORY_ENTITY_LABEL = {
    elements: "元素", groups: "稀土分组", materials: "材料体系",
    mechanisms: "机理", policies: "政策与标准", institutions: "机构", cas: "CAS"
  };

  function storyItems(eventKey) {
    const byKey = ITEMS.filter(i => i.event_key === eventKey);
    if (byKey.length) return byKey.sort((a, b) => (b.score || 0) - (a.score || 0));
    for (const board of Object.values(HOT)) {
      for (const e of board) {
        if (e.event_key === eventKey && e.items && e.items.length) return e.items.slice();
      }
    }
    return [];
  }

  function showStoryByKey(eventKey, fallbackTitle) {
    state.storyKey = eventKey;
    state.storyTitle = fallbackTitle || "";
    state.prevView = ["story", "sources"].includes(state.view) ? "daily" : state.view;
    switchView("story");
  }

  function showStory(itemId) {
    const i = ITEMS.find(x => x.id === itemId);
    if (i) showStoryByKey(i.event_key || i.id, i.title);
  }

  function showStoryEvent(board, idx) {
    const e = (HOT[board] || [])[idx];
    if (e) showStoryByKey(e.event_key, e.title);
  }

  function renderStory() {
    const key = state.storyKey;
    const list = storyItems(key);
    const lead = list.find(i => i.id === key) || list[0] || {};
    const title = state.storyTitle || lead.title || "未找到事件";
    const sources = [...new Set(list.map(i => i.source).filter(Boolean))];
    const times = list.map(i => i.published_at).filter(Boolean).sort();
    const languages = [...new Set(list.map(i => i.lang).filter(Boolean))];
    const hotEvent = Object.values(HOT).flat().find(e => e.event_key === key);
    const heat = hotEvent ? hotEvent.heat : null;

    $("#story-rail-meta").innerHTML = `
      <div class="rail-meta"><span>来源</span><b>${esc(sources.slice(0, 3).join(" / ") || "—")}${sources.length > 3 ? ` 等 ${sources.length} 家` : ""}</b></div>
      <div class="rail-meta"><span>发布时间</span><b>${esc(fmtDate(times[0]))}</b></div>
      <div class="rail-meta"><span>更新时间</span><b>${esc(fmtDate(times[times.length - 1]))}</b></div>
      <div class="rail-meta"><span>来源数</span><b>${list.length} 条 · ${sources.length} 家</b></div>`;
    $("#story-rail-actions").innerHTML = lead.id
      ? `<button class="link-btn" data-detail="${esc(lead.id)}">评分详情</button>
         <a class="link-btn" href="${esc(lead.link)}" target="_blank" rel="noopener">打开首条原文 ↗</a>`
      : "";

    const paras = list.map((i, idx) => `<section class="story-para">
        <div class="story-para-head"><span class="src-idx">[${idx + 1}]</span>
          <b>${esc(i.source)}</b><span class="muted">${esc(fmtDate(i.published_at))}</span>
          <a href="${esc(i.link)}" target="_blank" rel="noopener">${txt(i.title)} ↗</a></div>
        <p>${txt((i.summary || "").trim() || i.title)}</p>
      </section>`).join("");
    const leadChips = lead.id ? chips(lead).replace(/<span class="chip">[^<]*<\/span>/, "") : "";
    $("#story-main").innerHTML = `
      <div class="lead-label">多来源整合 · ${sources.length} 家信源 · ${list.length} 条报道</div>
      <h2 class="story-title">${txt(title)}</h2>
      <div class="meta">${leadChips}${heat != null ? `<span class="chip blue">热度 ${Number(heat).toFixed(1)}</span>` : ""}</div>
      <div class="story-abstract"><h3>摘要</h3><p>${txt((lead.summary || title).slice(0, 900))}</p></div>
      ${lead.recommendation_reason ? `<div class="story-reason"><h3>推荐理由</h3><p>${esc(lead.recommendation_reason)}</p></div>` : ""}
      <h3 class="story-sec-title">来源整合</h3>
      <div class="story-paras">${paras || '<p class="muted">暂无来源明细</p>'}</div>`;

    const links = list.map((i, idx) => `<li class="story-link">
        <div class="story-link-top"><span class="src-idx">${String(idx + 1).padStart(2, "0")}</span>
          <a href="${esc(i.link)}" target="_blank" rel="noopener">${txt(i.title)}</a></div>
        <div class="meta"><span class="chip">${esc(i.source)}</span>
          <span>${esc(fmtDate(i.published_at))}</span>${langChip(i.lang)}</div>
      </li>`).join("") || '<li class="muted">暂无链接</li>';
    const tags = [];
    [lead].concat(list.slice(1)).forEach(i => {
      Object.entries((i && i.entities) || {}).forEach(([k, v]) => {
        if (Array.isArray(v)) v.forEach(x => tags.push([STORY_ENTITY_LABEL[k] || k, x]));
      });
    });
    const uniqTags = [];
    const seenTag = new Set();
    for (const [k, v] of tags) {
      const tk = k + "|" + v;
      if (!seenTag.has(tk)) { seenTag.add(tk); uniqTags.push([k, v]); }
    }
    const tagHtml = uniqTags.slice(0, 24).map(([k, v]) =>
      `<span class="chip ${k === "元素" ? "teal" : ""}" title="${esc(k)}">${esc(v)}</span>`).join("") || '<span class="muted">暂无标签</span>';
    $("#story-side").innerHTML = `
      <div class="story-side-card"><div class="mini-title">相关链接 · ${list.length}</div>
        <ul class="story-links">${links}</ul></div>
      <div class="story-side-card"><div class="mini-title">标签</div>
        <div class="kw-list">${tagHtml}</div></div>
      <div class="story-side-card"><div class="mini-title">语言与证据</div>
        <div class="meta">${languages.map(langChip).join("")}
          <span class="chip">${esc(lead.evidence_level || "未分级")}</span></div></div>`;
  }

  function fallbackCopy(text, done) {
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.style.position = "fixed";
    ta.style.opacity = "0";
    document.body.appendChild(ta);
    ta.select();
    try { document.execCommand("copy"); done(); } catch (_) {}
    ta.remove();
  }

  function copyShare(text, btn) {
    const done = () => {
      if (!btn) return;
      const old = btn.dataset.label || btn.textContent;
      btn.dataset.label = old;
      btn.textContent = "已复制 ✓";
      setTimeout(() => { btn.textContent = old; }, 1600);
    };
    if (navigator.clipboard && navigator.clipboard.writeText)
      navigator.clipboard.writeText(text).then(done).catch(() => fallbackCopy(text, done));
    else fallbackCopy(text, done);
  }

  function hotShareText(ev) {
    const url = location.origin + location.pathname + "#story=" + encodeURIComponent(ev.event_key);
    const links = (ev.items || []).slice(0, 6).map(x => x.link).join("\n");
    return `【CMR 前沿动态 · 热点分享】${cleanText(ev.title)}\n热度 ${Number(ev.heat || 0).toFixed(1)} · ${ev.source_count || 0} 个独立来源 · ${(ev.languages || []).join("/")}\n整合详情：${url}\n原文链接：\n${links}`;
  }

  function renderHot() {
    const rows = HOT[state.hotBoard] || [];
    const max = Math.max(1, ...rows.map(r => r.heat));
    const box = $("#hot-list");
    box.innerHTML = rows.map((e, idx) => `
      <div class="bar-row hot-bar" data-hot-idx="${idx}" role="button" tabindex="0"
           title="点击查看该热点事件的全部来源链接">
        <div class="bar-name"><span class="bar-rank">${String(idx + 1).padStart(2, "0")}</span>${txt(e.title)}</div>
        <div class="bar-track"><div class="bar-fill" style="width:${(e.heat / max * 100).toFixed(1)}%"></div></div>
        <div class="bar-val">${Number(e.heat).toFixed(1)} · ${e.source_count} 源 <span class="bar-more">查看 ↗</span>
          <button class="link-btn hot-share" data-hot-share="${esc(e.event_key)}" title="复制热点分享文案">分享</button></div>
      </div>`).join("") || '<div class="card muted">暂无热点事件（需 ≥2 个独立信源）</div>';
    box.onclick = e => {
      const sh = e.target.closest("[data-hot-share]");
      if (sh) {
        e.stopPropagation();
        const ev = (HOT[state.hotBoard] || []).find(x => x.event_key === sh.dataset.hotShare);
        if (ev) copyShare(hotShareText(ev), sh);
        return;
      }
      const row = e.target.closest("[data-hot-idx]");
      if (row) showStoryEvent(state.hotBoard, Number(row.dataset.hotIdx));
    };
    box.onkeydown = e => {
      if (e.key !== "Enter" && e.key !== " ") return;
      const row = e.target.closest("[data-hot-idx]");
      if (row) { e.preventDefault(); showStoryEvent(state.hotBoard, Number(row.dataset.hotIdx)); }
    };
  }

  function showCollection(cat, name) {
    const row = (CUM[cat] || []).find(r => r.name === name);
    if (!row) return;
    showSourceModal(CUM_LABELS[cat] || cat, name,
      `近 7 天与「${name}」相关的全部收录条目，点击标题直达原文 · 热度 ${Number(row.heat).toFixed(1)}`,
      row.items);
  }

  function renderConference() {
    const box = $("#conference-body");
    if (!box) return;
    const confNames = CONFS.map(c => c.zh || c.name);
    const confEntities = i => (i.entities && i.entities.conferences) || [];
    const confItems = ITEMS.filter(i => i.category === "conference" || confEntities(i).length)
      .sort((a, b) => (b.published_at || "").localeCompare(a.published_at || ""));
    const uniqHot = [];
    const seen = new Set();
    for (const ev of (HOT.realtime || []).concat(HOT.weekly || [], HOT.monthly || [])) {
      if (seen.has(ev.event_key)) continue;
      seen.add(ev.event_key);
      uniqHot.push(ev);
    }
    const confHot = uniqHot.filter(ev => (ev.entities && ev.entities.conferences || []).length
      || confNames.some(n => cleanText(ev.title).includes(n)));
    const hotShow = (confHot.length ? confHot : (HOT.realtime || []).slice(0, 3)).slice(0, 6);
    const cumConf = Object.fromEntries((CUM.conference || []).map(r => [r.name, r]));
    const groups = state.confGroup === "all" ? CONFS : CONFS.filter(c => c.group === state.confGroup);
    const hotHtml = hotShow.map(ev => `<div class="conf-hot-card">
        <div class="conf-hot-main">
          <a href="#story" data-story="${esc(ev.event_key)}">${txt(ev.title)}</a>
          <div class="meta"><span class="chip blue">热度 ${Number(ev.heat).toFixed(1)}</span>
            <span class="chip">${ev.source_count} 源</span><span class="chip">${(ev.languages || []).join(" / ")}</span>
            ${confHot.includes(ev) ? '<span class="chip teal">会议相关</span>' : ""}</div>
        </div>
        <button class="link-btn" data-hot-share="${esc(ev.event_key)}">复制分享 ↗</button>
      </div>`).join("") || '<div class="card muted">暂无热点事件</div>';
    const cards = groups.map(c => {
      const stat = cumConf[c.zh] || { heat: 0, reports: 0 };
      const n = confItems.filter(i => confEntities(i).includes(c.zh)).length;
      return `<article class="conf-card ${state.confFocus === c.zh ? "active" : ""}" data-conf-focus="${esc(c.zh)}" role="button" tabindex="0">
        <div class="conf-card-top"><span class="chip ${c.group === "domestic" ? "teal" : "blue"}">${c.group === "domestic" ? "国内" : "国际"}</span>
          <span class="muted">${esc(c.region || "")}</span></div>
        <h3>${esc(c.zh)}</h3><p class="conf-en">${esc(c.name)}</p>
        <div class="meta"><span>会期：${esc(c.when || "以官网为准")}</span></div>
        <div class="conf-card-foot"><span class="muted">近 7 天热度 ${Number(stat.heat).toFixed(1)} · 关联 ${n} 条</span>
          <a href="${esc(c.url)}" target="_blank" rel="noopener" data-conf-link>官网 ↗</a></div>
      </article>`;
    }).join("");
    const list = state.confFocus ? confItems.filter(i => confEntities(i).includes(state.confFocus)) : confItems;
    box.innerHTML = `
      <div class="conf-section"><div class="conf-head"><h3>会议热点分享</h3>
        <span class="muted">${confHot.length ? "与国内外顶会相关的多源热点，可一键复制分享文案与原文链接" : "暂无命中顶会别名的热点，先展示最新学术热点；会议报道入库后自动关联"}</span></div>
        <div class="conf-hot-list">${hotHtml}</div></div>
      <div class="conf-section"><div class="conf-head"><h3>国内外顶会日历</h3>
        <span class="muted">${CONFS.length} 个重点会议 · 点击卡片筛选下方条目${state.confFocus ? ' · 当前筛选：' + esc(state.confFocus) + ' <button class="link-btn" data-conf-clear>清除</button>' : ""}</span></div>
        <div class="conf-grid">${cards || '<div class="card muted">暂无会议配置</div>'}</div></div>
      <div class="conf-section"><div class="conf-head"><h3>会议相关收录条目 · ${list.length}</h3>
        <span class="muted">命中顶会别名或会议通道的条目，已参与热度与热点分析</span></div>
        ${list.length ? list.slice(0, 60).map(feedCard).join("") : '<div class="card muted">当前暂无会议条目。可在 GitHub Secrets 配置 <code>CMR_CONFERENCE_FEED_URLS</code> / <code>CMR_CN_CONFERENCE_FEED_URLS</code> 接入会议官方公告授权桥，或用 <code>python -m src import-xmol --file &lt;题录文件&gt;</code> 导入会议论文题录。</div>'}
      </div>`;
    box.onclick = e => {
      const sh = e.target.closest("[data-hot-share]");
      if (sh) {
        e.stopPropagation();
        const ev = uniqHot.find(x => x.event_key === sh.dataset.hotShare)
          || (HOT.realtime || []).find(x => x.event_key === sh.dataset.hotShare);
        if (ev) copyShare(hotShareText(ev), sh);
        return;
      }
      if (e.target.closest("[data-conf-clear]")) { state.confFocus = ""; renderConference(); return; }
      if (e.target.closest("[data-conf-link]")) return;
      const card = e.target.closest("[data-conf-focus]");
      if (card) {
        state.confFocus = state.confFocus === card.dataset.confFocus ? "" : card.dataset.confFocus;
        renderConference();
      }
    };
    box.onkeydown = e => {
      if (e.key !== "Enter" && e.key !== " ") return;
      const card = e.target.closest("[data-conf-focus]");
      if (card) { e.preventDefault(); card.click(); }
    };
  }

  function renderCum() {
    const rows = CUM[state.cumCategory] || [];
    const max = Math.max(1, ...rows.map(r => r.heat));
    const box = $("#cum-list");
    box.innerHTML = rows.map((r, idx) => `
      <div class="bar-row" data-cum-name="${esc(r.name)}" role="button" tabindex="0"
           title="点击查看 ${esc(r.name)} 的来源链接合集">
        <div class="bar-name">${String(idx + 1).padStart(2, "0")} · ${esc(r.name)}</div>
        <div class="bar-track"><div class="bar-fill" style="width:${(r.heat / max * 100).toFixed(1)}%"></div></div>
        <div class="bar-val">${Number(r.heat).toFixed(1)} · ${r.reports} 条 <span class="bar-more">查看 ↗</span></div>
      </div>`).join("") || '<div class="card muted">暂无累积数据</div>';
    box.onclick = e => {
      const row = e.target.closest("[data-cum-name]");
      if (row) showCollection(state.cumCategory, row.dataset.cumName);
    };
    box.onkeydown = e => {
      if (e.key !== "Enter" && e.key !== " ") return;
      const row = e.target.closest("[data-cum-name]");
      if (row) { e.preventDefault(); showCollection(state.cumCategory, row.dataset.cumName); }
    };
  }

  function renderElements() {
    const ranks = CUM.element || [];
    const byName = Object.fromEntries(ranks.map(r => [r.name, r]));
    const max = Math.max(1, ...ranks.map(r => r.heat));
    $("#element-grid").innerHTML = Object.keys(ELEMENT_NAMES).map(sym => {
      const r = byName[sym] || { heat: 0, reports: 0 };
      return `<div class="el-card ${state.element === sym ? "active" : ""}" data-el="${sym}" title="点击查看 ${sym} 相关条目">
        <div class="el-sym">${sym}</div><div class="el-name">${ELEMENT_NAMES[sym]}</div>
        <div class="el-bar"><i style="width:${(r.heat / max * 100).toFixed(1)}%"></i></div>
        <div class="el-stat">热度 ${Number(r.heat).toFixed(1)} · ${r.reports} 条</div>
      </div>`;
    }).join("");
    $("#element-items").innerHTML = state.element
      ? `<div class="group-title">${esc(state.element)} · ${ELEMENT_NAMES[state.element]} 相关条目</div>` +
        ITEMS.filter(i => (i.entities && i.entities.elements || []).includes(state.element)).slice(0, 20).map(i => card(i, false)).join("")
      : "";
  }

  /* ---- 多维数据分析 ---- */
  const STOPWORDS = new Set("the and for with from that this into via using based study studies novel high new recent research results paper article data analysis method methods properties performance effect effects towards through remarkable efficient enhanced improved synthesis design strategy approach materials material chemistry chemical science journal nature communications applied advanced international edition American chemical society rare earth".split(" "));
  const FEED_SOURCES = [
    { label: "微信公众号推送", match: i => ["wechat_whitelist", "wechat_rsshub"].includes(i.source_id) || /公众号/i.test(i.source || "") },
    { label: "行业标准", match: i => ["standards_xbt", "standards_bridge"].includes(i.source_id) || /标准|Standard/i.test(i.source || "") },
    { label: "官媒新闻", match: i => ["xinhua", "people_daily", "stdaily", "chinanews", "cctv_news"].includes(i.source_id) },
    { label: "南华早报", match: i => i.source_id === "scmp" || /South China Morning Post/i.test(i.source || "") },
    { label: "X-MOL", match: i => String(i.source_id || "").startsWith("xmol") || /X-MOL/i.test(i.source || "") }
  ];

  function dayKey(s) {
    try {
      const d = new Date(s);
      return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
    } catch (_) { return ""; }
  }
  function lastDays(n) {
    const out = [];
    const base = new Date();
    for (let k = n - 1; k >= 0; k--) {
      const d = new Date(base.getFullYear(), base.getMonth(), base.getDate() - k);
      out.push(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`);
    }
    return out;
  }
  function dailyCounts(list, days) {
    const tot = Object.fromEntries(days.map(d => [d, 0]));
    const sel = Object.fromEntries(days.map(d => [d, 0]));
    list.forEach(i => {
      const k = dayKey(i.published_at);
      if (k in tot) { tot[k]++; if (i.selected) sel[k]++; }
    });
    return { tot: days.map(d => tot[d]), sel: days.map(d => sel[d]) };
  }
  function trendSvg(tot, sel, days) {
    const max = Math.max(1, ...tot);
    const W = 700, H = 148, pad = 14, step = (W - pad * 2) / tot.length;
    const barW = Math.max(4, step * 0.56);
    const bars = tot.map((v, i) => {
      const x = pad + i * step + (step - barW) / 2;
      const h1 = (v / max) * (H - 40), h2 = (sel[i] / max) * (H - 40);
      return `<rect x="${x.toFixed(1)}" y="${(H - 24 - h1).toFixed(1)}" width="${barW.toFixed(1)}" height="${h1.toFixed(1)}" rx="2" fill="var(--accent-soft, #dbeafe)">
        <title>${days[i]} · 收录 ${v} · 精选 ${sel[i]}</title></rect>
        ${sel[i] ? `<rect x="${x.toFixed(1)}" y="${(H - 24 - h2).toFixed(1)}" width="${barW.toFixed(1)}" height="${h2.toFixed(1)}" rx="2" fill="var(--accent)"></rect>` : ""}
        <text x="${(x + barW / 2).toFixed(1)}" y="${H - 7}" text-anchor="middle" font-size="9" fill="var(--muted)">${days[i].slice(5)}</text>`;
    }).join("");
    return `<svg class="trend-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="近 14 天收录与精选趋势">${bars}</svg>`;
  }
  function hBars(rows, max, attrName) {
    const m = Math.max(1, max || 0, ...rows.map(r => r.n));
    return rows.map(r => `<div class="dist-row ${attrName ? "clickable" : ""}" ${attrName ? `${attrName}="${esc(r.key)}" role="button" tabindex="0"` : ""}>
      <span class="dist-name" title="${esc(r.key)}">${esc(r.key)}</span>
      <span class="dist-track"><i style="width:${(r.n / m * 100).toFixed(1)}%"></i></span>
      <span class="dist-val">${r.n}</span></div>`).join("");
  }
  function countBy(list, fn) {
    const m = new Map();
    list.forEach(i => fn(i).forEach(k => { if (k) m.set(k, (m.get(k) || 0) + 1); }));
    return [...m.entries()].sort((a, b) => b[1] - a[1]);
  }
  function ratioBar(parts) {
    const total = Math.max(1, parts.reduce((s, p) => s + p.n, 0));
    return `<div class="ratio-track">${parts.map(p =>
      `<i style="width:${(p.n / total * 100).toFixed(1)}%;background:${p.color}" title="${esc(p.label)} ${p.n}"></i>`).join("")}</div>
      <div class="ratio-legend">${parts.map(p => `<span><b style="background:${p.color}"></b>${esc(p.label)} ${p.n}</span>`).join("")}</div>`;
  }
  function kwFreq(list) {
    const m = new Map();
    list.forEach(i => {
      const txt = `${i.title || ""} ${i.summary || ""}`;
      const words = new Set((txt.toLowerCase().match(/[a-z][a-z0-9\-]{4,}/g) || []).filter(w => !STOPWORDS.has(w) && !/^\d+$/.test(w)));
      words.forEach(w => m.set(w, (m.get(w) || 0) + 1));
    });
    return [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, 18);
  }

  function renderAnalysis() {
    const days = lastDays(14);
    const dc = dailyCounts(ITEMS, days);
    const c = D.counts || {};
    const doiCount = ITEMS.filter(i => i.doi).length;
    const recent7 = ITEMS.filter(i => (Date.now() - new Date(i.published_at).getTime()) <= 7 * 86400000).length;
    const kpis = [
      [ITEMS.length, "收录条目"], [SELECTED.length, "精选"],
      [ITEMS.length ? (SELECTED.length / ITEMS.length * 100).toFixed(1) + "%" : "0%", "精选率"],
      [recent7, "近 7 天新增"], [doiCount, "带 DOI"], [c.channels || 17, "启用通道"]
    ];
    const srcTop = countBy(ITEMS, i => [i.source]).slice(0, 10).map(([k, n]) => ({ key: k, n }));
    const srcRows = ITEMS.filter(i => srcTop.some(r => r.key === i.source));
    const catCounts = countBy(ITEMS, i => [CATEGORY_ZH[i.category] || i.category]);
    const regionCounts = countBy(ITEMS, i => [i.region === "domestic" ? "国内" : "海外"]);
    const langCounts = countBy(ITEMS, i => [i.lang === "zh" ? "中文" : "English"]);
    const scoreBuckets = [[0, 50, "<50"], [50, 60, "50–59"], [60, 70, "60–69"], [70, 80, "70–79"], [80, 999, "≥80"]]
      .map(([lo, hi, label]) => ({ key: label, n: ITEMS.filter(i => (i.score || 0) >= lo && (i.score || 0) < hi).length }));
    const kws = kwFreq(ITEMS);
    const S = D.scoring || {};
    const engineLine = S.llm_scored > 0
      ? `<span class="chip teal">LLM 双评已生效</span> 模型 ${esc((S.models || []).join(" / "))} · 模型评分 ${S.llm_scored} 条${S.heuristic ? ` · 启发式待升级 ${S.heuristic} 条` : ""}${S.llm_fallback ? ` · 调用失败降级 ${S.llm_fallback} 条` : ""}`
      : S.llm_enabled
        ? `<span class="chip amber">已配置 LLM，但暂无模型评分</span> 当前 ${Number(S.heuristic || 0)} 条为启发式评分（可能调用失败或超出单次预算，可在运行日志执行 llm-check 诊断）`
        : `<span class="chip amber">未配置 LLM · 当前全部为启发式降级评分</span> 在仓库 Secrets 配置 CMR_LLM_URL / CMR_LLM_KEY 后，下次出刊自动升级为模型评分（已有模型评分不会被降级覆盖）`;
    const entityCols = ["element", "material", "mechanism"].map(cat =>
      `<div class="ana-col"><div class="mini-title">${esc(CUM_LABELS[cat] || cat)} TOP 8</div>` +
      (hBars((CUM[cat] || []).slice(0, 8).map(r => ({ key: r.name, n: r.reports })), 0, "data-ana-cum") ||
        (hBars(countBy(ITEMS, i => (i.entities && i.entities[cat]) || []).slice(0, 8).map(([k, n]) => ({ key: k, n })), 0, "data-ana-cum"))) +
      `</div>`).join("");
    const hotEvents = Object.values(HOT).flat();
    const contribCols = FEED_SOURCES.map(fs => {
      const list = ITEMS.filter(fs.match);
      const sel = list.filter(i => i.selected);
      const pct = ITEMS.length ? (list.length / ITEMS.length * 100).toFixed(1) : "0.0";
      const evSet = new Set(hotEvents.filter(e => (e.items || []).some(r => fs.match({ source_id: r.source_id || "", source: r.source })))
        .map(e => e.event_key || e.title));
      const dc2 = dailyCounts(list, days);
      const recent = list.slice().sort((a, b) => new Date(b.published_at) - new Date(a.published_at)).slice(0, 6);
      return `<div class="contrib-col"><div class="contrib-head"><b>${esc(fs.label)}</b>
          <span class="muted">收录 ${list.length} 条 · 占比 ${pct}% · 精选 ${sel.length} 条 · 热点事件 ${evSet.size} 个</span></div>
        ${trendSvg(dc2.tot, dc2.sel, days)}
        <div class="mini-title">近期原文链接</div>
        <ul class="topic-hits">${recent.map(i =>
          `<li><a href="${esc(i.link)}" target="_blank" rel="noopener">${txt(i.title)}</a>
            <span class="muted">${esc(fmtDate(i.published_at))} · ${Number(i.score || 0).toFixed(0)} 分</span></li>`).join("") || '<li class="muted">暂无收录条目</li>'}</ul></div>`;
    }).join("");

    $("#analysis-body").innerHTML = `
      <div class="ana-card"><div class="ana-head"><h3>评分口径 · 分数是怎么来的</h3>
        <button class="link-btn" data-scoring-guide>查看五维评分与热度公式说明 →</button></div>
        <p class="muted">精选分 = 实质份量 25% + 信息增量 20% + 证据强度 25% + 机制信息量 15% + 可迁移性 15%（≥58 且相关性 ≥45 入选）；热度榜另按多源扩散与时间衰减计算。</p>
        <div class="engine-line">${engineLine}</div></div>
      <div class="kpi-row">${kpis.map(([n, l]) => `<div class="stat-card"><b>${esc(n)}</b><span>${esc(l)}</span></div>`).join("")}</div>
      <div class="ana-card"><div class="ana-head"><h3>近 14 天收录与精选趋势</h3><span class="muted">浅色=收录 · 深色=精选 · 悬停查看当日</span></div>
        ${trendSvg(dc.tot, dc.sel, days)}</div>
      <div class="ana-two">
        <div class="ana-card"><div class="ana-head"><h3>信源分布 TOP 10</h3><span class="muted">点击查看来源合集</span></div>
          ${hBars(srcTop, 0, "data-ana-src")}</div>
        <div class="ana-card"><div class="ana-head"><h3>类别 / 区域 / 语种 / 评分</h3></div>
          <div class="mini-title">类别</div>${ratioBar(catCounts.map(([k, n], idx) => ({ label: k, n, color: ["var(--accent)", "var(--teal)", "#d97706", "#7c3aed", "#0891b2", "#64748b", "#db2777"][idx % 7] })))}
          <div class="mini-title">区域与语种</div>${ratioBar(regionCounts.map(([k, n], idx) => ({ label: k, n, color: idx ? "var(--accent)" : "var(--teal)" })))}
          ${ratioBar(langCounts.map(([k, n], idx) => ({ label: k, n, color: idx ? "#7c3aed" : "var(--teal)" })))}
          <div class="mini-title">评分分布</div>${hBars(scoreBuckets, 0)}</div>
      </div>
      <div class="ana-card"><div class="ana-head"><h3>元素 / 材料 / 机理热度分布</h3><span class="muted">点击任一行查看原文链接合集</span></div>
        <div class="ana-three">${entityCols}</div></div>
      <div class="ana-card"><div class="ana-head"><h3>重点信源贡献（微信公众号 / 行业标准 / 官媒 / 南华早报 / X-MOL）</h3><span class="muted">已纳入热度计算、热点榜与累积榜 · 链接直达原文</span></div>
        <div class="contrib-grid">${contribCols}</div></div>
      <div class="ana-card"><div class="ana-head"><h3>高频主题词</h3><span class="muted">点击即在本站检索该主题</span></div>
        <div class="kw-list">${kws.map(([w, n]) => `<button class="kw-chip" data-example="${esc(w)}">${esc(w)} <small>${n}</small></button>`).join("") || '<span class="muted">暂无</span>'}</div></div>`;

    const body = $("#analysis-body");
    body.onclick = e => {
      const el = e.target.closest("[data-example]");
      if (el) { state.q = el.dataset.example; $("#search").value = state.q; switchView("daily"); renderDaily(); return; }
      const cum = e.target.closest("[data-ana-cum]");
      if (cum) {
        const name = cum.dataset.anaCum;
        for (const cat of ["element", "material", "mechanism"]) {
          if ((CUM[cat] || []).some(r => r.name === name)) { showCollection(cat, name); return; }
        }
        return;
      }
      const sr = e.target.closest("[data-ana-src]");
      if (sr) {
        const src = sr.dataset.anaSrc;
        showSourceModal("信源", src, `${src} 的全部收录条目，点击标题直达原文`, srcRows.filter(i => i.source === src));
      }
    };
    body.onkeydown = e => {
      if (e.key !== "Enter" && e.key !== " ") return;
      const el = e.target.closest("[data-ana-cum],[data-ana-src]");
      if (el) { e.preventDefault(); el.click(); }
    };
  }

  function renderSources() {
    const rows = window.CMR_REGISTRY || [];
    const table = $("#source-table");
    if (!table) return;
    table.innerHTML = `<thead><tr><th>ID</th><th>名称</th><th>区域</th><th>类型</th><th>权重</th><th>状态</th><th>合规口径</th></tr></thead><tbody>` +
      rows.map(s => `<tr><td><code>${esc(s.id)}</code></td><td>${esc(s.name)}</td>
        <td>${s.region === "domestic" ? "国内" : "海外"}</td><td>${esc(s.kind)}</td>
        <td>${Number(s.weight || 1).toFixed(1)}</td>
        <td>${s.enabled ? '<span class="chip teal">启用</span>' : '<span class="chip">待授权/停用</span>'}</td>
        <td>${esc(s.compliance || "公开来源")}</td></tr>`).join("") + "</tbody>";
  }

  /* ---- 仅站主可见：信源注册表（默认隐藏入口与 DOM，口令解锁后按需加载） ---- */
  const OWNER_HASH = "e0ae4eda";
  function ownerHash(s) {
    let h = 0x811c9dc5;
    const t = "cmr-owner::" + s;
    for (let i = 0; i < t.length; i++) {
      h ^= t.charCodeAt(i);
      h = Math.imul(h, 0x01000193) >>> 0;
    }
    return h.toString(16).padStart(8, "0");
  }
  let ownerUnlocked = false;
  let registryLoading = false;

  function injectOwnerUI() {
    if ($("#view-sources")) { renderSources(); return; }
    const nav = $("#nav");
    const apiBtn = nav.querySelector('[data-view="api"]');
    const btn = document.createElement("button");
    btn.className = "nav-btn";
    btn.dataset.view = "sources";
    btn.title = "信源注册表（仅本人）";
    btn.innerHTML = '<span class="nav-ico">☷</span><span class="nav-txt">信源</span><span class="owner-tag">仅本人</span>';
    if (apiBtn && apiBtn.parentNode) apiBtn.parentNode.insertBefore(btn, apiBtn);
    else nav.appendChild(btn);

    const sec = document.createElement("section");
    sec.id = "view-sources";
    sec.className = "view";
    sec.innerHTML = `<div class="section-head"><div>
        <h2>信源注册表</h2>
        <p class="muted">来自 <code>config/sources.yaml</code> · 授权桥凭据不入库 ·
        <button class="link-btn" id="owner-lock">隐藏并锁定</button></p>
      </div></div><div class="table-wrap"><table id="source-table"></table></div>`;
    const apiView = $("#view-api");
    if (apiView && apiView.parentNode) apiView.parentNode.insertBefore(sec, apiView);
    else $(".container").appendChild(sec);

    $("#owner-lock").onclick = lockOwner;
    if (!registryLoading && !window.CMR_REGISTRY) {
      registryLoading = true;
      const s = document.createElement("script");
      s.src = "data/registry.js";
      s.onload = () => { registryLoading = false; renderSources(); };
      s.onerror = () => { registryLoading = false; };
      document.head.appendChild(s);
    } else {
      renderSources();
    }
  }

  function unlockOwner() {
    ownerUnlocked = true;
    try { sessionStorage.setItem("cmr-owner", "1"); } catch (_) {}
    $("#owner-modal").hidden = true;
    $("#owner-pass").value = "";
    $("#owner-error").textContent = "";
    injectOwnerUI();
    switchView("sources");
  }

  function lockOwner() {
    ownerUnlocked = false;
    try { sessionStorage.removeItem("cmr-owner"); } catch (_) {}
    const btn = $('#nav [data-view="sources"]');
    if (btn) btn.remove();
    const sec = $("#view-sources");
    if (sec) sec.remove();
    switchView("daily");
  }

  function openOwnerModal() {
    $("#owner-modal").hidden = false;
    $("#owner-error").textContent = "";
    setTimeout(() => $("#owner-pass").focus(), 30);
  }

  function renderApi() {
    $("#api-grid").innerHTML = [
      ["REST API v1", "同一份数据通过只读 JSON 接口开放，可直接接入 BI 或脚本。",
       "python -m src serve --port 8765\nGET /api/v1/items?mode=selected&window=7d\nGET /api/v1/hot-topics\nGET /api/v1/dailies/latest\nGET /llms.txt"],
      ["MCP Server", "stdio JSON-RPC，暴露 6 个工具与 5 个资源，供 Claude / Cursor / WorkBuddy 直接调用。",
       '{"mcpServers":{"cmr-frontier-insights":{\n  "command":"python","args":["-m","src","mcp"]\n}}}'],
      ["定时成刊", "GitHub Actions 每 2 小时采集，每日北京时间 20:00 定版日报并同步更新站点；周报按自然周、月报按自然月独立成刊。",
       ".github/workflows/ingest.yml\n.github/workflows/daily.yml\npython -m src pipeline --hours 72"],
      ["授权 RSS 桥", "微信公众号（含 X-MOL资讯）、X 白名单 List 通过自有/授权桥接入，令牌只存 .env。",
       "python -m src bridge --check\n详见 docs/rss-bridges.md"],
      ["X-MOL 题录导入", "从 X-MOL 登录态导出 DOI / BibTeX / CSV，导入后参与评分、热度与数据分析。",
       "python -m src import-xmol --file my-dois.txt\n详见 docs/xmol-integration.md"]
    ].map(([t, d, code]) => `<div class="api-card"><h3>${esc(t)}</h3><p class="muted">${esc(d)}</p><pre>${esc(code)}</pre></div>`).join("");
  }

  function showDetail(id) {
    const i = ITEMS.find(x => x.id === id);
    if (!i) return;
    const dims = (i.score_details && i.score_details.dimensions) || {};
    const DIM = { substance: "实质份量", novelty: "信息增量", evidence: "证据强度", mechanism: "机制信息量", transferability: "可迁移性" };
    const dimHtml = Object.keys(DIM).map(k => `<div class="dim-row"><span>${DIM[k]}</span>
      <div class="bar-track"><div class="bar-fill" style="width:${Number(dims[k] || 0)}%"></div></div><b>${Number(dims[k] || 0).toFixed(0)}</b></div>`).join("");
    const ents = Object.entries(i.entities || {}).filter(([, v]) => v && v.length)
      .map(([k, v]) => `<div class="meta"><b>${esc(k)}</b> ${v.map(esc).join(" · ")}</div>`).join("");
    $("#modal-body").innerHTML = `
      <div class="lead-label">条目详情 · ${esc(i.id.slice(0, 10))}</div>
      <h2 style="margin:6px 0 10px;font-size:20px">${txt(i.title)}</h2>
      <div class="meta">${chips(i)}<span>${esc(fmtDate(i.published_at))}</span></div>
      <p class="summary">${txt(i.summary)}</p>
      ${i.recommendation_reason ? `<p class="reason">推荐理由：${esc(i.recommendation_reason)}</p>` : ""}
      <div class="group-title">五维评分 · 总分 ${Number(i.score || 0).toFixed(1)}</div>${dimHtml}
      <p class="muted">评分方法：${esc(METHOD_ZH[(i.score_details || {}).method] || (i.score_details || {}).method || "—")}
      ${(i.score_details || {}).delta != null ? " · 双评分歧 " + Number(i.score_details.delta).toFixed(1) : ""}</p>
      <div class="group-title">命中实体</div>${ents || '<p class="muted">无</p>'}
      <div class="card-foot" style="margin-top:16px">
        <span class="muted">DOI：${esc(i.doi || "—")} · 事件键：${esc((i.event_key || "").slice(0, 20))}</span>
        <span><button class="link-btn" data-scoring-guide>评分方法说明</button> · <a href="${esc(i.link)}" target="_blank" rel="noopener">打开原文 ↗</a></span>
      </div>`;
    $("#modal").hidden = false;
  }

  function showScoringGuide() {
    $("#modal-body").innerHTML = `
      <div class="lead-label">评分与热度口径 · 一页看懂</div>
      <h2 style="margin:6px 0 8px;font-size:20px">分数是怎么来的</h2>
      <p class="muted">先做相关性预筛，再按五维 0–100 打分加权合成；热度榜另按多源扩散与时间衰减计算，两者口径不同。</p>
      <div class="group-title">一、精选评分（总分 0–100，≥58 且相关性 ≥45 才进精选）</div>
      <table class="guide-table"><thead><tr><th>维度</th><th>权重</th><th>看什么</th></tr></thead><tbody>
        <tr><td>实质份量</td><td>25%</td><td>性能提升幅度、是否有对照与误差棒、可否重复与放大</td></tr>
        <tr><td>信息增量</td><td>20%</td><td>相对已有文献与材料数据库是否为新体系、新机制或新数据</td></tr>
        <tr><td>证据强度</td><td>25%</td><td>同行评审实验 10 分加成；预印本 0；会议摘要 −5；企业宣称 −10；开源数据/代码 +5；独立验证 +8</td></tr>
        <tr><td>机制信息量</td><td>15%</td><td>构效关系、4f 电子与晶场、缺陷/界面与反应路径</td></tr>
        <tr><td>可迁移性与影响面</td><td>15%</td><td>元素替代、工艺兼容、供应链可行性与下游撬动；含 Dy/Tb/Nd +5</td></tr>
      </tbody></table>
      <p class="muted">双评机制：配置 LLM 后由「严谨审稿人」与「产业分析员」独立打分取较高者；总分差 &gt;15 触发仲裁，仅复核分歧最大的两个维度并标「待核查」；未配置 LLM 时自动降级为启发式评分（基于数字密度、实体数、证据等级）。总分始终按配置权重重算，防止算术偏差。</p>
      <div class="group-title">二、相关性硬门槛与预筛</div>
      <p class="muted">相关性 = 22 + 6×领域词命中 + 7×实体命中，叠加元素/材料/政策共现与关键元素加权；低于 34 直接淘汰，精选需 ≥45。标题黑名单过滤招聘、广告、勘误、卷首、目录与无数据签约公告；社媒类不进入精选。</p>
      <div class="group-title">三、热度分（用于热点榜与累积榜，与精选分不同）</div>
      <p class="muted">Heat = Σ(来源权重 × 类别权重 × 区域权重 × e^(−ln2·Δt/半衰期) × (1+政策/价格冲击)) × (1+跨语种扩散) × (1+0.15×(独立信源数−1))。默认半衰期 24h，政策 96h、产业 48h；实时榜要求 ≥2 个独立信源。累积榜按元素/材料/机理/机构/政策/企业/价格标的与会议维度汇总近 7 天热度。</p>
      <div class="card-foot" style="margin-top:14px"><span class="muted">配置见 config/scoring.yaml、config/heat.yaml；完整方法见 docs/methodology.md</span></div>`;
    $("#modal").hidden = false;
  }

  /* ---------- 日报回顾：按时间顺序翻阅历史成刊与当日条目 ---------- */
  function renderMd(md) {
    const pre = String(md || "").replace(/\r\n/g, "\n")
      .replace(/<\s*sub\s*>([\s\S]*?)<\s*\/\s*sub\s*>/gi, (_m, s) => mapChars(s, SUB_MAP))
      .replace(/<\s*sup\s*>([\s\S]*?)<\s*\/\s*sup\s*>/gi, (_m, s) => mapChars(s, SUP_MAP));
    const lines = pre.split("\n").map(cleanText);
    const inline = s => esc(s).replace(
      /\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)|\*\*(.+?)\*\*|(https?:\/\/[^\s<]+)/g,
      (_m, t, u, b, raw) => t ? `<a href="${u}" target="_blank" rel="noopener">${t}</a>`
        : b ? `<strong>${b}</strong>`
        : `<a href="${raw}" target="_blank" rel="noopener">${raw}</a>`);
    const out = [];
    let listTag = "";
    const closeList = () => { if (listTag) { out.push(`</${listTag}>`); listTag = ""; } };
    const cellsOf = line => line.replace(/^\|/, "").replace(/\|$/, "").split("|").map(c => c.trim());
    for (let li = 0; li < lines.length; li++) {
      const line = lines[li].trim();
      // Markdown 表格：表头 + 分隔行 + 数据行
      if (line.startsWith("|") && /^\|[\s:|-]+\|$/.test((lines[li + 1] || "").trim())) {
        closeList();
        const head = cellsOf(line);
        const rows = [];
        li += 2;
        while (li < lines.length && lines[li].trim().startsWith("|")) {
          rows.push(cellsOf(lines[li].trim()));
          li++;
        }
        li--;
        out.push(`<table class="guide-table"><thead><tr>${head.map(c => `<th>${inline(c)}</th>`).join("")}</tr></thead><tbody>`
          + rows.map(r => `<tr>${r.map(c => `<td>${inline(c)}</td>`).join("")}</tr>`).join("") + "</tbody></table>");
        continue;
      }
      const h = line.match(/^(#{1,4})\s+(.+)$/);
      const bq = line.match(/^>\s?(.*)$/);
      const ul = line.match(/^[-*]\s+(.+)$/);
      const ol = line.match(/^\d+[.)]\s+(.+)$/);
      if (!line) { closeList(); continue; }
      if (h) {
        closeList();
        const lv = Math.min(h[1].length + 1, 5);
        out.push(`<h${lv}>${inline(h[2])}</h${lv}>`);
        continue;
      }
      if (bq) { closeList(); out.push(`<blockquote>${inline(bq[1])}</blockquote>`); continue; }
      if (ul || ol) {
        const tag = ul ? "ul" : "ol";
        if (listTag !== tag) { closeList(); out.push(`<${tag}>`); listTag = tag; }
        out.push(`<li>${inline((ul || ol)[1])}</li>`);
        continue;
      }
      closeList();
      out.push(line.startsWith("原文：") ? `<p class="md-origin">${inline(line)}</p>` : `<p>${inline(line)}</p>`);
    }
    closeList();
    return out.join("");
  }

  function reviewDates() {
    const maxDate = D.date || "";
    const set = new Set(Object.keys(D.reports || {}).filter(d => !maxDate || d <= maxDate));
    if (maxDate) set.add(maxDate);
    for (const i of ITEMS) {
      const d = (i.published_at || "").slice(0, 10);
      if (/^20\d\d-\d\d-\d\d$/.test(d) && (!maxDate || d <= maxDate)) set.add(d);
    }
    return [...set].sort();
  }

  function renderReview() {
    const box = $("#review-body");
    if (!box) return;
    const type = state.reviewType || "daily";
    const dailyReports = D.reports || (D.date ? { [D.date]: D.daily || "" } : {});
    const mdMap = type === "daily" ? dailyReports : ((D.periodicals || {})[type] || {});
    const all = type === "daily" ? reviewDates() : Object.keys(mdMap).sort();
    const ordered = state.reviewOrder === "desc" ? [...all].reverse() : all;
    if (!state.reviewDate || !all.includes(state.reviewDate))
      state.reviewDate = all.includes(D.date) ? D.date : (ordered[0] || "");
    const key = state.reviewDate;
    const idx = ordered.indexOf(key);
    const prev = idx > 0 ? ordered[idx - 1] : "";
    const next = idx >= 0 && idx < ordered.length - 1 ? ordered[idx + 1] : "";
    const md = mdMap[key] || "";
    const typeLabel = { daily: "日成刊日报", weekly: "自然周周报", monthly: "自然月月报" }[type] || "成刊";
    const wd = d => "日一二三四五六"[new Date(d + "T00:00:00+08:00").getDay()];
    const dayItems = type === "daily"
      ? ITEMS.filter(i => (i.published_at || "").slice(0, 10) === key)
          .sort((a, b) => (b.selected ? 1 : 0) - (a.selected ? 1 : 0) || (b.score || 0) - (a.score || 0))
      : [];
    const daySel = dayItems.filter(i => i.selected);
    const dayCount = d => ITEMS.filter(i => (i.published_at || "").slice(0, 10) === d).length;
    const railTitle = type === "daily"
      ? `时间轴 · ${all.length} 天 · ${Object.keys(dailyReports).length} 期日报`
      : `时间轴 · ${all.length} 期${typeLabel}`;
    const rail = `<aside class="review-rail">
      <div class="review-rail-head">${railTitle}</div>
      ${ordered.map(k => `<button class="review-day ${k === key ? "active" : ""}" data-review-date="${esc(k)}">
        <span class="review-day-main">${type === "daily" ? `${esc(k)} <small>周${wd(k)}</small>` : esc(k)}</span>
        <span class="review-day-meta">${type === "daily"
          ? (dailyReports[k] ? '<i class="rdot"></i>已出刊' : "仅收录") + ` · ${dayCount(k)} 条`
          : "已定版"}</span>
      </button>`).join("")}
    </aside>`;
    const navTitle = type === "daily"
      ? `${esc(fmtDay(key))} <small>周${wd(key)} · 精选 ${daySel.length} / 收录 ${dayItems.length}</small>`
      : `${esc(key)} <small>${typeLabel} · 独立统计口径</small>`;
    const main = `<article class="review-main">
      <div class="review-nav">
        <button class="link-btn" data-review-step="${esc(prev)}" ${prev ? "" : "disabled"}>← 上一期${prev ? " " + esc(prev) : ""}</button>
        <div class="review-nav-title">${navTitle}</div>
        <div class="review-nav-right">
          <button class="link-btn" data-review-latest>回到最新</button>
          <button class="link-btn" data-review-step="${esc(next)}" ${next ? "" : "disabled"}>下一期${next ? " " + esc(next) : ""} →</button>
        </div>
      </div>
      ${md ? `<div class="review-paper">
        <div class="review-paper-head">${typeLabel} <span class="muted">${esc(key)} · 完整回顾 · 原文链接可直接打开</span></div>
        <div class="markdown md-rich">${renderMd(md)}</div>
      </div>` : '<div class="card muted">该期尚无成刊内容。</div>'}
      ${type === "daily" && dayItems.length ? `<div class="review-items">
        <div class="review-paper-head">当日收录条目 <span class="muted">${dayItems.length} 条 · 点击标题查看同事件多来源整合</span></div>
        <ol class="review-item-list">${dayItems.map(i => `<li>
          <a href="${esc(i.link)}" target="_blank" rel="noopener" data-story="${esc(i.event_key || i.id)}">${txt(i.title)}</a>
          <span class="meta"><span class="chip ${i.selected ? "blue" : ""}">${esc(i.source)}</span>
          <span class="chip">评分 ${Number(i.score || 0).toFixed(1)}</span>${i.selected ? '<span class="chip teal">精选</span>' : ""}
          <span>${esc(fmtDate(i.published_at))}</span></span>
        </li>`).join("")}</ol>
      </div>` : ""}
    </article>`;
    box.innerHTML = rail + main;
    box.onclick = e => {
      const pick = e.target.closest("[data-review-date]");
      if (pick) { state.reviewDate = pick.dataset.reviewDate; renderReview(); return; }
      const step = e.target.closest("[data-review-step]");
      if (step && step.dataset.reviewStep) { state.reviewDate = step.dataset.reviewStep; renderReview(); return; }
      if (e.target.closest("[data-review-latest]")) {
        state.reviewDate = all[all.length - 1] || "";
        renderReview();
      }
    };
  }

  /* ---------- 快讯与其余动态一览：参照日报分类速览模板 ---------- */
  function renderBriefs() {
    const box = $("#briefs-body"), tabs = $("#briefs-tabs");
    if (!box) return;
    const index = D.briefs || {}, recent = D.briefs_recent || {};
    const dates = Object.keys(index).sort().reverse();
    const rkeys = Object.keys(recent).sort((a, b) => parseInt(a) - parseInt(b));
    const keys = [...rkeys, ...dates];
    if (!keys.length) { box.innerHTML = '<div class="card muted">暂无可展示的动态条目</div>'; if (tabs) tabs.innerHTML = ""; return; }
    if (!state.briefDate || !(recent[state.briefDate] || index[state.briefDate]))
      state.briefDate = recent["3d"] ? "3d" : (dates.includes(D.date) ? D.date : dates[0]);
    const p = recent[state.briefDate] || index[state.briefDate];
    const scope = recent[state.briefDate]
      ? `近 ${state.briefDate.slice(0, -1)} 日 · 截至 ${p.date || ""}`
      : state.briefDate;
    if (tabs) {
      tabs.innerHTML = keys.map(k => `<button class="tab${k === state.briefDate ? " active" : ""}" data-brief-date="${esc(k)}" title="${k.endsWith("d") ? "近 " + k.slice(0, -1) + " 日" : esc(k)}">${k.endsWith("d") ? "近" + k.slice(0, -1) + "日" : esc(k.slice(5))}</button>`).join("");
      tabs.onclick = e => {
        const b = e.target.closest("[data-brief-date]");
        if (b) { state.briefDate = b.dataset.briefDate; renderBriefs(); }
      };
    }
    let html = `<div class="briefs-paper">
      <div class="review-paper-head">${esc(scope)} <span class="muted">快讯 ${p.briefs.length} 条 · 其余动态 ${p.total} 条 · 按类别成一表、一行一件事</span></div>
      <section class="briefs-sec">
        <h3 class="briefs-num">07 <span>快讯</span></h3>
        <ul class="briefs-quick">${p.briefs.map((e, idx) => `<li>
          <span class="briefs-idx">${String(idx + 1).padStart(2, "0")}</span>
          <a href="${esc(e.link)}" target="_blank" rel="noopener" data-brief-story="${esc(e.event_key)}" data-brief-link="${esc(e.link)}">${txt(e.event)}</a>
          <span class="briefs-tag">${esc(e.source)}</span>
        </li>`).join("") || '<li class="muted">暂无快讯</li>'}</ul>
      </section>
      <section class="briefs-sec">
        <h3 class="briefs-num">08 <span>其余动态一览</span></h3>
        <p class="muted">没有入选今日日报、但有具体事件的 ${p.total} 条动态，按类别成一表，一行一件事，一类一表。</p>
        ${p.groups.map(g => `<div class="briefs-group">
          <div class="briefs-group-head">${esc(g.name)} <small>${g.count} 件</small></div>
          <div class="table-wrap"><table class="brief-table"><thead><tr><th>主体</th><th>动作/状态</th><th>事件</th><th>来源</th></tr></thead><tbody>
          ${g.entries.map(e => `<tr data-brief-link="${esc(e.link)}" data-brief-story="${esc(e.event_key)}" data-brief-event="${esc(e.event)}">
            <td class="bt-subject">${txt(e.subject)}</td>
            <td class="bt-action">${esc(e.action)}</td>
            <td class="bt-event"><a href="${esc(e.link)}" target="_blank" rel="noopener" data-brief-story="${esc(e.event_key)}" data-brief-event="${esc(e.event)}">${txt(e.event)}</a></td>
            <td class="bt-source">${esc(e.source)}${e.date ? '<small>' + esc(e.date.slice(5)) + '</small>' : ""}</td>
          </tr>`).join("")}
          </tbody></table></div>
        </div>`).join("")}
      </section>
    </div>`;
    box.innerHTML = html;
    box.onclick = e => {
      const story = e.target.closest("[data-brief-story]");
      if (story && (e.ctrlKey || e.metaKey || e.shiftKey || e.altKey)) {
        e.preventDefault();
        showStoryByKey(story.dataset.briefStory, story.dataset.briefEvent || story.textContent.trim());
        return;
      }
      const row = e.target.closest("tr[data-brief-link]");
      if (row && !e.target.closest("a")) {
        if (e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) {
          if (row.dataset.briefStory) showStoryByKey(row.dataset.briefStory, row.dataset.briefEvent || "");
        } else window.open(row.dataset.briefLink, "_blank", "noopener");
      }
    };
  }

  const VIEW_TITLES = {
    daily: "精选", review: "日报回顾", briefs: "快讯与其余动态", hot: "热点榜", conference: "顶会专栏", cumulative: "累积热度", elements: "元素追踪",
    analysis: "数据分析", api: "开放接口", sources: "信源注册表", story: "多来源整合"
  };

  function switchView(view) {
    state.view = view;
    document.querySelectorAll(".view").forEach(s => s.classList.toggle("active", s.id === "view-" + view));
    document.querySelectorAll(".nav-btn").forEach(b => b.classList.toggle("active", b.dataset.view === view));
    $("#page-title").textContent = VIEW_TITLES[view] || "精选";
    const catTabs = $("#cat-tabs");
    if (catTabs) catTabs.style.display = view === "daily" ? "" : "none";
    if (view === "review") renderReview();
    if (view === "briefs") renderBriefs();
    if (view === "hot") renderHot();
    if (view === "conference") renderConference();
    if (view === "cumulative") renderCum();
    if (view === "elements") renderElements();
    if (view === "analysis") renderAnalysis();
    if (view === "story") renderStory();
    if (view === "daily") renderDaily();
    try { history.replaceState(null, "", "#" + view); } catch (_) {}
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function init() {
    const saved = localStorage.getItem("cmr-theme");
    if (saved) document.documentElement.setAttribute("data-theme", saved);
    $("#theme").onclick = () => {
      const next = document.documentElement.getAttribute("data-theme") === "dark" ? "light" : "dark";
      document.documentElement.setAttribute("data-theme", next);
      localStorage.setItem("cmr-theme", next);
    };
    $("#nav").addEventListener("click", e => {
      const b = e.target.closest("[data-view]"); if (b) switchView(b.dataset.view);
    });
    document.querySelector(".brand").addEventListener("click", e => { e.preventDefault(); switchView("daily"); });
    $("#cat-tabs").addEventListener("click", e => {
      const b = e.target.closest("[data-cat]"); if (!b) return;
      state.category = b.dataset.cat;
      $("#cat-tabs").querySelectorAll(".tab").forEach(t => t.classList.toggle("active", t === b));
      renderDaily();
    });
    $("#review-controls").addEventListener("click", e => {
      const t = e.target.closest("[data-review-type]");
      if (t) {
        state.reviewType = t.dataset.reviewType;
        state.reviewDate = "";
        $("#review-controls").querySelectorAll("[data-review-type]").forEach(x => x.classList.toggle("active", x === t));
        renderReview();
        return;
      }
      const b = e.target.closest("[data-review-order]"); if (!b) return;
      state.reviewOrder = b.dataset.reviewOrder;
      $("#review-controls").querySelectorAll("[data-review-order]").forEach(x => x.classList.toggle("active", x === b));
      renderReview();
    });
    $("#hot-tabs").addEventListener("click", e => {
      const b = e.target.closest("[data-board]"); if (!b) return;
      state.hotBoard = b.dataset.board;
      $("#hot-tabs").querySelectorAll(".tab").forEach(t => t.classList.toggle("active", t === b));
      renderHot();
    });
    $("#conference-tabs").addEventListener("click", e => {
      const b = e.target.closest("[data-conf-group]"); if (!b) return;
      state.confGroup = b.dataset.confGroup;
      $("#conference-tabs").querySelectorAll(".tab").forEach(t => t.classList.toggle("active", t === b));
      renderConference();
    });
    $("#cum-tabs").innerHTML = Object.keys(CUM_LABELS).map(k =>
      `<button class="tab ${k === state.cumCategory ? "active" : ""}" data-cum="${k}">${CUM_LABELS[k]}</button>`).join("");
    $("#cum-tabs").addEventListener("click", e => {
      const b = e.target.closest("[data-cum]"); if (!b) return;
      state.cumCategory = b.dataset.cum;
      $("#cum-tabs").querySelectorAll(".tab").forEach(t => t.classList.toggle("active", t === b));
      renderCum();
    });
    $("#element-grid").addEventListener("click", e => {
      const c = e.target.closest("[data-el]"); if (!c) return;
      state.element = state.element === c.dataset.el ? "" : c.dataset.el;
      renderElements();
      if (state.element) { switchView("elements"); }
    });
    let timer = null;
    $("#search").addEventListener("input", e => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        state.q = e.target.value.trim();
        switchView("daily");
        renderDaily();
      }, 180);
    });
    $("#story-back").onclick = () => switchView(state.prevView || "daily");
    document.addEventListener("click", e => {
      const g = e.target.closest("[data-scoring-guide]"); if (g) { showScoringGuide(); return; }
      const d = e.target.closest("[data-detail]"); if (d) showDetail(d.dataset.detail);
      const s = e.target.closest("[data-story]");
      if (s && !e.ctrlKey && !e.metaKey && !e.shiftKey && !e.altKey) {
        e.preventDefault();
        showStoryByKey(s.dataset.story, s.textContent.trim());
      }
    });
    $("#modal-close").onclick = () => { $("#modal").hidden = true; };
    $("#modal").addEventListener("click", e => { if (e.target === $("#modal")) $("#modal").hidden = true; });
    document.addEventListener("keydown", e => {
      if (e.key === "Escape") { $("#modal").hidden = true; $("#owner-modal").hidden = true; }
      if (e.key === "/" && !/^(INPUT|TEXTAREA)$/.test(document.activeElement.tagName)) {
        e.preventDefault(); $("#search").focus();
      }
      if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === "o") {
        e.preventDefault();
        ownerUnlocked ? switchView("sources") : openOwnerModal();
      }
    });

    $("#owner-close").onclick = () => { $("#owner-modal").hidden = true; };
    $("#owner-modal").addEventListener("click", e => { if (e.target === $("#owner-modal")) $("#owner-modal").hidden = true; });
    $("#owner-form").addEventListener("submit", e => {
      e.preventDefault();
      if (ownerHash($("#owner-pass").value.trim()) === OWNER_HASH) unlockOwner();
      else { $("#owner-error").textContent = "口令不正确"; $("#owner-pass").select(); }
    });
    try { ownerUnlocked = sessionStorage.getItem("cmr-owner") === "1"; } catch (_) {}
    const ownerParam = new URLSearchParams(location.search).get("owner");
    if (ownerUnlocked || (ownerParam && ownerHash(ownerParam) === OWNER_HASH)) unlockOwner();
    else if (ownerParam === "1") openOwnerModal();

    renderHero(); renderDaily(); renderReview(); renderBriefs(); renderHot(); renderConference(); renderCum(); renderElements(); renderAnalysis(); renderApi();
    const startHash = (location.hash || "").replace(/^#/, "");
    if (startHash.startsWith("story=")) {
      state.storyKey = decodeURIComponent(startHash.slice(6));
      state.prevView = "conference";
      switchView("story");
    } else if (startHash && $("#view-" + startHash)) switchView(startHash);
  }
  init();
})();

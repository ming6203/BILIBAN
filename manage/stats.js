/**
 * BILIBAN 数据面板 (stats.js)
 * 黑名单使用情况统计：概览卡 + Canvas 频率折线图（纯原生，无外部依赖）
 * 数据只包含屏蔽时间与类型（video / comment 两个时间戳数组）。
 * 由 manage.js 在切换到「数据面板」「高级设置」tab 时调用对应方法。
 */

(function() {
  'use strict';

  const DEFAULTS = {
    recordComment: true,
    recordVideo: true,
    revealBlockedComments: false,
    confirmSync: true
  };

  // DOM
  const el = {
    total: document.getElementById('stat-total'),
    video: document.getElementById('stat-video'),
    comment: document.getElementById('stat-comment'),
    d7: document.getElementById('stat-7d'),
    storage: document.getElementById('stat-storage'),
    storageLabel: document.getElementById('stat-storage-label'),
    granularity: document.getElementById('stats-granularity'),
    range: document.getElementById('stats-range'),
    chart: document.getElementById('stats-chart'),
    tooltip: document.getElementById('stats-chart-tooltip'),
    hiddenHint: document.getElementById('stats-chart-hidden-hint'),
    empty: document.getElementById('stats-chart-empty'),
    refresh: document.getElementById('stats-refresh'),
    clear: document.getElementById('stats-clear'),
    cleanupTime: document.getElementById('stats-cleanup-time'),
    hint: document.getElementById('stats-hint')
  };

  let currentStats = null;   // 最近一次 getBlockStats 结果

  function setHint(text, color) {
    if (!el.hint) return;
    el.hint.textContent = text || '';
    el.hint.style.color = color || '';
  }

  function fmtBytes(bytes) {
    if (bytes < 1024) return bytes + ' B';
    if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB';
    return (bytes / (1024 * 1024)).toFixed(2) + ' MB';
  }

  function fmtDateTime(ts) {
    if (!ts) return '';
    const d = new Date(ts);
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' +
      String(d.getDate()).padStart(2, '0') + ' ' +
      String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
  }

  // datetime-local 需要 YYYY-MM-DDTHH:mm（本地时间，分钟精度）
  function toInputValue(ts) {
    if (!ts) return '';
    const d = new Date(ts);
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' +
      String(d.getDate()).padStart(2, '0') + 'T' +
      String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
  }

  function parseCleanupTime() {
    if (!el.cleanupTime || !el.cleanupTime.value) return null;
    const t = new Date(el.cleanupTime.value).getTime();
    return Number.isFinite(t) ? t : null;
  }

  // ---------- 概览卡 ----------
  function renderOverview(stats) {
    el.total.textContent = stats.total;
    el.video.textContent = stats.videoCount;
    el.comment.textContent = stats.commentCount;

    // 近 7 天：从按天 buckets 计算
    let d7 = 0;
    const now = new Date();
    for (let i = 0; i < 7; i++) {
      const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - i);
      const key = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' +
        String(d.getDate()).padStart(2, '0');
      d7 += (stats.buckets[key] || 0);
    }
    el.d7.textContent = d7;
  }

  // ---------- 存储占用 / 清理时间 ----------
  function renderStorage(info) {
    if (!el.storage) return;
    el.storage.textContent = fmtBytes(info.bytes || 0);
    if (el.storageLabel) {
      el.storageLabel.textContent = '存储占用 · ' + info.total + ' 条';
    }

    const hasData = info.total > 0;
    if (el.cleanupTime) {
      el.cleanupTime.disabled = !hasData;
      if (hasData) {
        // 默认显示已有数据的最早时间；点击「清理数据」时清理该时间之前（不含该时间）
        el.cleanupTime.value = toInputValue(info.firstTimestamp);
        el.cleanupTime.title = '最早数据：' + fmtDateTime(info.firstTimestamp) +
          '；将清理该时间之前的数据（不含该时间点）';
      } else {
        el.cleanupTime.value = '';
        el.cleanupTime.title = '暂无数据';
      }
    }
    if (el.clear) el.clear.disabled = !hasData;
  }

  // ---------- 数据聚合 ----------
  // buckets: { 'YYYY-MM-DD': count }，聚合到 day/week/month 序列
  function aggregateSeries(buckets, granularity, rangeDays) {
    const now = new Date();
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const start = new Date(today);
    start.setDate(start.getDate() - (rangeDays - 1));

    const pointKey = (d, g) => {
      if (g === 'month') return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0');
      if (g === 'week') {
        const day = (d.getDay() + 6) % 7;  // 周一为一周起点
        const monday = new Date(d.getFullYear(), d.getMonth(), d.getDate() - day);
        return monday.getFullYear() + '-' + String(monday.getMonth() + 1).padStart(2, '0') + '-' + String(monday.getDate()).padStart(2, '0');
      }
      return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
    };
    const label = (d, g) => {
      if (g === 'month') return d.getFullYear() + '/' + (d.getMonth() + 1);
      if (g === 'week') {
        const day = (d.getDay() + 6) % 7;
        const monday = new Date(d.getFullYear(), d.getMonth(), d.getDate() - day);
        return (monday.getMonth() + 1) + '/' + monday.getDate() + '周';
      }
      return (d.getMonth() + 1) + '/' + d.getDate();
    };

    // 生成从 start 到 today 的所有时间点（含空值，保证曲线连续）
    const series = [];
    const index = new Map();
    for (let d = new Date(start); d <= today; d.setDate(d.getDate() + 1)) {
      const k = pointKey(d, granularity);
      if (!index.has(k)) {
        const item = { key: k, label: label(d, granularity), value: 0 };
        index.set(k, series.length);
        series.push(item);
      }
    }
    // 填入 bucket 数据：bucket 是日粒度 key(YYYY-MM-DD)，需按目标粒度换算后累加
    for (const key of Object.keys(buckets || {})) {
      const dm = key.match(/^(\d{4})-(\d{2})-(\d{2})$/);
      if (!dm) continue;
      const d = new Date(Number(dm[1]), Number(dm[2]) - 1, Number(dm[3]));
      if (isNaN(d.getTime()) || d < start || d > today) continue;
      const k = pointKey(d, granularity);
      if (index.has(k)) series[index.get(k)].value += buckets[key] || 0;
    }
    return series;
  }

  // ---------- 交互式 SVG 折线图 ----------
  const SVG_NS = 'http://www.w3.org/2000/svg';
  const SERIES_META = {
    total: { label: '总触发', color: '#fb7299' },
    video: { label: '视频', color: '#00a1d6' },
    comment: { label: '评论', color: '#ffd700' }
  };
  const SERIES_KEYS = ['total', 'video', 'comment'];
  const visibleSeries = { total: true, video: true, comment: true };
  let chartGeom = null;

  function svgNode(tag, attrs) {
    const node = document.createElementNS(SVG_NS, tag);
    if (attrs) {
      for (const k in attrs) {
        if (Object.prototype.hasOwnProperty.call(attrs, k)) node.setAttribute(k, attrs[k]);
      }
    }
    return node;
  }

  // 分别聚合总数/视频/评论三组桶，保证周、月粒度下也能对应上
  function buildChartData(stats) {
    const granularity = el.granularity.value;
    const rangeDays = Number(el.range.value);
    const totalSeries = aggregateSeries(stats.buckets || {}, granularity, rangeDays);
    const videoSeries = aggregateSeries(stats.videoBuckets || {}, granularity, rangeDays);
    const commentSeries = aggregateSeries(stats.commentBuckets || {}, granularity, rangeDays);
    const videoMap = new Map(videoSeries.map(s => [s.key, s.value]));
    const commentMap = new Map(commentSeries.map(s => [s.key, s.value]));
    return totalSeries.map(s => ({
      key: s.key,
      label: s.label,
      total: s.value,
      video: videoMap.get(s.key) || 0,
      comment: commentMap.get(s.key) || 0
    }));
  }

  function formatPointTitle(item, granularity) {
    if (!item) return '';
    if (granularity === 'week') return item.key + ' 所在周';
    if (granularity === 'month') {
      const parts = String(item.key).split('-');
      return parts.length >= 2 ? parts[0] + '年' + parts[1] + '月' : item.label;
    }
    const d = new Date(item.key + 'T00:00:00');
    if (!isNaN(d.getTime())) {
      const wd = ['日', '一', '二', '三', '四', '五', '六'][d.getDay()];
      return item.key + ' 周' + wd;
    }
    return item.label;
  }

  function hideChartTooltip() {
    if (el.tooltip) el.tooltip.style.display = 'none';
    if (chartGeom && chartGeom.hoverLayer) chartGeom.hoverLayer.style.display = 'none';
  }

  function drawChart(stats) {
    const svg = el.chart;
    if (!svg) return;
    hideChartTooltip();

    const svgRect = svg.getBoundingClientRect();
    const W = Math.max(320, Math.round(svgRect.width || 900));
    const H = Math.max(180, Math.round(svgRect.height || 300));
    const granularity = el.granularity.value;
    const data = buildChartData(stats);

    const padL = 42, padR = 16, padT = 18, padB = 30;
    const plotW = Math.max(10, W - padL - padR);
    const plotH = Math.max(10, H - padT - padB);
    const visibleKeys = SERIES_KEYS.filter(k => visibleSeries[k] !== false);

    svg.setAttribute('viewBox', '0 0 ' + W + ' ' + H);
    while (svg.firstChild) svg.removeChild(svg.firstChild);

    // Y 轴范围：按当前可见折线的最大值自适应，保证刻度为整数
    let maxVal = 0;
    for (const item of data) {
      for (const key of visibleKeys) {
        if (item[key] > maxVal) maxVal = item[key];
      }
    }
    const tickStep = Math.max(1, Math.ceil(maxVal / 4));
    const yMax = tickStep * 4;
    const yTicks = 4;

    const xFor = (i) => data.length <= 1 ? padL + plotW / 2 : padL + (i / (data.length - 1)) * plotW;
    const yFor = (v) => padT + plotH - (v / yMax) * plotH;

    // 网格 + Y 轴刻度
    for (let i = 0; i <= yTicks; i++) {
      const y = padT + plotH - (i / yTicks) * plotH;
      svg.appendChild(svgNode('line', {
        x1: padL, y1: y, x2: W - padR, y2: y,
        stroke: i === 0 ? '#4a4a4a' : '#333', 'stroke-width': 1
      }));
      const label = svgNode('text', {
        x: padL - 8, y: y + 3.5, 'text-anchor': 'end',
        fill: '#888', 'font-size': '11'
      });
      label.textContent = String(tickStep * i);
      svg.appendChild(label);
    }

    // X 轴标签（按宽度自适应密度）
    const maxLabels = Math.max(2, Math.floor(plotW / 72));
    const step = Math.max(1, Math.ceil(data.length / maxLabels));
    data.forEach((item, i) => {
      if (i % step !== 0) return;
      const label = svgNode('text', {
        x: xFor(i), y: H - 9, 'text-anchor': 'middle',
        fill: '#888', 'font-size': '11'
      });
      label.textContent = item.label;
      svg.appendChild(label);
    });

    // 折线 + 数据点
    const pointsBySeries = {};
    for (const key of visibleKeys) {
      const meta = SERIES_META[key];
      const pts = data.map((item, i) => ({ x: xFor(i), y: yFor(item[key]), v: item[key] }));
      pointsBySeries[key] = pts;
      const d = pts.map((p, i) => (i === 0 ? 'M' : 'L') + p.x.toFixed(1) + ' ' + p.y.toFixed(1)).join(' ');
      svg.appendChild(svgNode('path', {
        d: d, fill: 'none', stroke: meta.color, 'stroke-width': 2,
        'stroke-linejoin': 'round', 'stroke-linecap': 'round'
      }));
      // 数据点：点多时缩小半径，避免过于密集
      const r = data.length > 45 ? 1.5 : 2.3;
      for (const p of pts) {
        if (p.v <= 0) continue;
        svg.appendChild(svgNode('circle', {
          cx: p.x.toFixed(1), cy: p.y.toFixed(1), r: r,
          fill: meta.color, opacity: '0.9'
        }));
      }
    }

    // 悬停高亮层：竖向参考线 + 各可见折线的圆点
    const hoverLayer = svgNode('g', { style: 'display:none; pointer-events:none;' });
    const vline = svgNode('line', {
      y1: padT, y2: padT + plotH, stroke: '#bbb',
      'stroke-width': 1, 'stroke-dasharray': '4 4', opacity: '0.7'
    });
    hoverLayer.appendChild(vline);
    const hoverDots = {};
    for (const key of visibleKeys) {
      const meta = SERIES_META[key];
      const dot = svgNode('circle', {
        r: 5, fill: meta.color, stroke: '#1f1f1f', 'stroke-width': 2
      });
      hoverDots[key] = dot;
      hoverLayer.appendChild(dot);
    }
    svg.appendChild(hoverLayer);

    // 透明命中区域，覆盖绘图区方便触发悬停
    svg.appendChild(svgNode('rect', {
      x: padL, y: padT, width: plotW, height: plotH,
      fill: 'transparent', 'pointer-events': 'all'
    }));

    if (el.hiddenHint) {
      el.hiddenHint.style.display = (visibleKeys.length === 0 && data.length > 0) ? 'block' : 'none';
    }

    chartGeom = {
      W, H, padL, padR, padT, padB, plotW, plotH,
      data, visibleKeys, pointsBySeries, xFor, yFor,
      hoverLayer, vline, hoverDots, granularity, svg
    };
  }

  function showChartHover(index, clientX, clientY) {
    if (!chartGeom || !chartGeom.data[index]) return;
    const g = chartGeom;
    const item = g.data[index];
    const x = g.xFor(index);
    g.hoverLayer.style.display = '';
    g.vline.setAttribute('x1', x);
    g.vline.setAttribute('x2', x);
    for (const key of g.visibleKeys) {
      const dot = g.hoverDots[key];
      if (!dot) continue;
      dot.setAttribute('cx', x);
      dot.setAttribute('cy', g.yFor(item[key]));
    }
    if (g.visibleKeys.length === 0) {
      hideChartTooltip();
      return;
    }

    const tip = el.tooltip;
    if (!tip) return;
    tip.innerHTML = '<div class="chart-tip-title">' + escapeHtml(formatPointTitle(item, g.granularity)) + '</div>' +
      g.visibleKeys.map(key => {
        const meta = SERIES_META[key];
        return '<div class="chart-tip-row">' +
          '<span class="legend-dot ' + key + '"></span>' +
          '<span class="chart-tip-name">' + meta.label + '</span>' +
          '<span class="chart-tip-val">' + Number(item[key] || 0).toLocaleString('zh-CN') + '</span>' +
          '</div>';
      }).join('');
    tip.style.display = 'block';

    const wrap = el.chart.parentElement; // .stats-chart-wrap
    const wrapRect = wrap.getBoundingClientRect();
    const svgRect = el.chart.getBoundingClientRect();
    const xPx = (svgRect.left - wrapRect.left) + x * (svgRect.width / g.W);
    const yPx = clientY - wrapRect.top;
    const tipW = tip.offsetWidth;
    const tipH = tip.offsetHeight;
    let left = xPx + 14;
    if (left + tipW > wrapRect.width - 6) left = xPx - tipW - 14;
    left = Math.max(6, Math.min(left, wrapRect.width - tipW - 6));
    let top = yPx - tipH / 2;
    top = Math.max(6, Math.min(top, wrapRect.height - tipH - 6));
    tip.style.left = Math.round(left) + 'px';
    tip.style.top = Math.round(top) + 'px';
  }

  function onChartPointerMove(ev) {
    if (!chartGeom || !el.chart) return;
    const rect = el.chart.getBoundingClientRect();
    if (!rect.width) return;
    const x = (ev.clientX - rect.left) * (chartGeom.W / rect.width);
    const y = (ev.clientY - rect.top) * (chartGeom.H / rect.height);
    if (x < chartGeom.padL - 6 || x > chartGeom.padL + chartGeom.plotW + 6 ||
        y < chartGeom.padT - 6 || y > chartGeom.padT + chartGeom.plotH + 8) {
      hideChartTooltip();
      return;
    }
    const n = chartGeom.data.length;
    if (n === 0) return;
    let idx = n === 1 ? 0 : Math.round(((x - chartGeom.padL) / chartGeom.plotW) * (n - 1));
    idx = Math.max(0, Math.min(n - 1, idx));
    showChartHover(idx, ev.clientX, ev.clientY);
  }

  function syncLegendState() {
    document.querySelectorAll('.stats-chart-legend .legend-item').forEach(btn => {
      const on = visibleSeries[btn.dataset.series] !== false;
      btn.classList.toggle('active', on);
      btn.classList.toggle('inactive', !on);
      btn.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
  }

  function bindChartEvents() {
    if (el.chart) {
      el.chart.addEventListener('pointermove', onChartPointerMove);
      el.chart.addEventListener('pointerleave', hideChartTooltip);
    }
    document.querySelectorAll('.stats-chart-legend .legend-item').forEach(btn => {
      btn.addEventListener('click', () => {
        const key = btn.dataset.series;
        if (!key || !(key in visibleSeries)) return;
        visibleSeries[key] = visibleSeries[key] === false;
        syncLegendState();
        hideChartTooltip();
        if (currentStats) drawChart(currentStats);
      });
    });
    syncLegendState();

    if (window.ResizeObserver && el.chart) {
      let raf = null;
      const ro = new ResizeObserver(() => {
        if (!currentStats || currentStats.total <= 0 || !el.chart || el.chart.style.display === 'none') return;
        if (raf) cancelAnimationFrame(raf);
        raf = requestAnimationFrame(() => {
          raf = null;
          if (currentStats && currentStats.total > 0) drawChart(currentStats);
        });
      });
      ro.observe(el.chart.parentElement || el.chart);
    }
  }
  bindChartEvents();

  // ---------- 主渲染 ----------
  async function render() {
    setHint('');
    try {
      const stats = await BilibanStorage.getBlockStats();
      currentStats = stats;
      renderOverview(stats);

      const info = await BilibanStorage.getBlockStorageInfo();
      renderStorage(info);

      const hasData = stats.total > 0;
      if (!hasData) {
        hideChartTooltip();
        if (el.chart) el.chart.style.display = 'none';
        if (el.hiddenHint) el.hiddenHint.style.display = 'none';
        el.empty.style.display = 'block';
      } else {
        if (el.chart) el.chart.style.display = 'block';
        el.empty.style.display = 'none';
        drawChart(stats);
      }

      const writeError = await BilibanStorage.getBlockWriteError();
      if (writeError) {
        setHint('⚠️ 数据写入失败：' + (writeError.message || '存储空间不足') + '。可清理旧数据后重试', '#ffd700');
      }
    } catch (e) {
      setHint('数据面板渲染失败：' + (e.message || e), '#ff4d4f');
    }
  }

  // ---------- 事件 ----------
  if (el.refresh) el.refresh.addEventListener('click', render);
  if (el.granularity) el.granularity.addEventListener('change', () => { if (currentStats) drawChart(currentStats); });
  if (el.range) el.range.addEventListener('change', () => { if (currentStats) drawChart(currentStats); });

  if (el.clear) {
    el.clear.addEventListener('click', async () => {
      const cutoff = parseCleanupTime();
      if (!cutoff) {
        setHint('请先选择清理时间', '#ffd700');
        return;
      }

      try {
        const counts = await BilibanStorage.countBlockEventsBefore(cutoff);
        if (counts.total === 0) {
          setHint('所选时间之前没有数据（不会删除任何记录）', '#ffd700');
          return;
        }

        const ok = confirm(
          '确定清理 ' + fmtDateTime(cutoff) + ' 之前的 ' + counts.total + ' 条记录吗？\n' +
          '其中视频 ' + counts.video + ' 条、评论 ' + counts.comment + ' 条。\n' +
          '该时间点及之后的记录会保留，操作不可恢复。'
        );
        if (!ok) return;

        el.clear.disabled = true;
        const result = await BilibanStorage.clearBlockEventsBefore(cutoff);
        await render();
        setHint('✅ 已清理 ' + result.removed + ' 条记录，剩余 ' + result.remaining + ' 条', '#7ecb20');
      } catch (e) {
        setHint('清理失败：' + (e.message || e), '#ff4d4f');
      } finally {
        if (currentStats && currentStats.total > 0) el.clear.disabled = false;
      }
    });
  }

  // ---------- 高级设置：记录开关 ----------
  const advEl = {
    recordComment: document.getElementById('adv-record-comment'),
    recordVideo: document.getElementById('adv-record-video'),
    revealBlockedComments: document.getElementById('adv-reveal-blocked-comments'),
    confirmSync: document.getElementById('adv-confirm-sync'),
    save: document.getElementById('adv-save'),
    reset: document.getElementById('adv-reset'),
    hint: document.getElementById('adv-hint')
  };

  function fillAdvForm(cfg) {
    if (advEl.recordComment) advEl.recordComment.checked = cfg.recordComment !== false;
    if (advEl.recordVideo) advEl.recordVideo.checked = cfg.recordVideo !== false;
    if (advEl.revealBlockedComments) advEl.revealBlockedComments.checked = cfg.revealBlockedComments === true;
    if (advEl.confirmSync) advEl.confirmSync.checked = cfg.confirmSync !== false;
  }

  function readAdvForm() {
    return {
      recordComment: advEl.recordComment ? advEl.recordComment.checked : true,
      recordVideo: advEl.recordVideo ? advEl.recordVideo.checked : true,
      revealBlockedComments: advEl.revealBlockedComments ? advEl.revealBlockedComments.checked : false,
      confirmSync: advEl.confirmSync ? advEl.confirmSync.checked : true
    };
  }

  async function loadAdvSettings() {
    try {
      if (typeof BilibanStorage.getAdvancedSettings === 'function') {
        const saved = await BilibanStorage.getAdvancedSettings();
        fillAdvForm(Object.assign({}, DEFAULTS, saved || {}));
      } else {
        fillAdvForm(DEFAULTS);
      }
    } catch (e) {
      fillAdvForm(DEFAULTS);
    }
  }

  async function saveAdvSettings() {
    const cfg = readAdvForm();
    try {
      if (typeof BilibanStorage.setAdvancedSettings === 'function') {
        await BilibanStorage.setAdvancedSettings(cfg);
      }
      if (advEl.hint) {
        advEl.hint.textContent = '✅ 已保存，即时生效';
        advEl.hint.style.color = '#7ecb20';
      }
    } catch (e) {
      if (advEl.hint) {
        advEl.hint.textContent = '保存失败：' + (e.message || e);
        advEl.hint.style.color = '#ff4d4f';
      }
    }
  }

  if (advEl.save) advEl.save.addEventListener('click', saveAdvSettings);
  if (advEl.reset) {
    advEl.reset.addEventListener('click', () => {
      fillAdvForm(DEFAULTS);
      saveAdvSettings();
    });
  }

  // ---------- GitHub 仓库设置 ----------
  const ghRepoEl = {
    name: document.getElementById('gh-repo-name'),
    save: document.getElementById('gh-repo-save'),
    hint: document.getElementById('gh-repo-hint')
  };

  async function saveGithubRepo() {
    if (typeof BilibanGithubSync === 'undefined') {
      ghRepoEl.hint.textContent = 'GitHub 模块未加载';
      ghRepoEl.hint.style.color = '#ff4d4f';
      return;
    }
    const name = (ghRepoEl.name.value || '').trim();
    if (name && !/^[A-Za-z0-9._-]{1,100}$/.test(name)) {
      ghRepoEl.hint.textContent = '仓库名只能包含字母、数字、点、下划线、连字符（1-100 字符）';
      ghRepoEl.hint.style.color = '#ff4d4f';
      return;
    }
    try {
      const saved = await BilibanGithubSync.setRepoName(name);
      ghRepoEl.name.value = saved;
      ghRepoEl.hint.textContent = '✅ 已保存，推送时使用该仓库';
      ghRepoEl.hint.style.color = '#7ecb20';
    } catch (e) {
      ghRepoEl.hint.textContent = '保存失败：' + (e.message || e);
      ghRepoEl.hint.style.color = '#ff4d4f';
    }
  }

  if (ghRepoEl.save) ghRepoEl.save.addEventListener('click', saveGithubRepo);

  // ---------- GitHub 账户设置 ----------
  const ghEl = {
    tokenInput: document.getElementById('gh-token-input'),
    visibility: document.getElementById('gh-visibility'),
    save: document.getElementById('gh-token-save'),
    status: document.getElementById('gh-account-status')
  };

  async function loadGithubAccount() {
    try {
      if (typeof BilibanGithubSync === 'undefined') return;
      if (typeof BilibanGithubSync.getRepoName === 'function') {
        ghRepoEl.name.value = await BilibanGithubSync.getRepoName();
      }
      const token = await BilibanGithubSync.getToken();
      if (token) ghEl.tokenInput.value = token;
      const isPrivate = await BilibanGithubSync.getRepoVisibilityPref();
      ghEl.visibility.value = isPrivate ? 'private' : 'public';
    } catch (e) { /* 忽略 */ }
  }

  async function saveGithubAccount() {
    if (typeof BilibanGithubSync === 'undefined') {
      ghEl.status.textContent = 'GitHub 模块未加载';
      ghEl.status.style.color = '#ff4d4f';
      return;
    }
    const token = ghEl.tokenInput.value.trim();
    if (!token) { ghEl.status.textContent = '请输入 Token'; ghEl.status.style.color = '#ff4d4f'; return; }
    ghEl.status.textContent = '验证中...';
    ghEl.status.style.color = '';
    try {
      await BilibanGithubSync.setToken(token);
      const result = await BilibanGithubSync.validateToken();
      if (result && result.valid) {
        // 保存可见性偏好
        await BilibanGithubSync.setRepoVisibilityPref(ghEl.visibility.value === 'private');
        ghEl.status.textContent = '✅ 已保存设置并连接: ' + result.username + '（可见性已保存）';
        ghEl.status.style.color = '#7ecb20';
      } else {
        ghEl.status.textContent = '✗ ' + (result && result.error ? result.error : 'Token 无效');
        ghEl.status.style.color = '#ff4d4f';
      }
    } catch (e) {
      ghEl.status.textContent = '✗ 验证失败: ' + (e.message || e);
      ghEl.status.style.color = '#ff4d4f';
    }
  }

  if (ghEl.save) ghEl.save.addEventListener('click', saveGithubAccount);
  if (ghEl.visibility) {
    ghEl.visibility.addEventListener('change', async () => {
      try {
        if (typeof BilibanGithubSync !== 'undefined') await BilibanGithubSync.setRepoVisibilityPref(ghEl.visibility.value === 'private');
      } catch (e) { /* 忽略 */ }
    });
  }

  // ---------- 对外接口 ----------
  window.__BILIBAN_STATS_UI__ = {
    render: render,
    loadAdvSettings: loadAdvSettings,
    loadGithubAccount: loadGithubAccount
  };
})();

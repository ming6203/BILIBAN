/**
 * BILIBAN Popup（轻量版）
 * 仅保留：云同步（GitHub 备份/恢复、分块推送拉取）、社区订阅（拉取合并）、
 * 本地导入导出，以及完整管理面板入口。
 * 分组/分块管理、评论扫描等重逻辑功能已迁移至管理页（options page）。
 */

// ==================== DOM 元素 ====================
const btnImport = document.getElementById('btn-import');
const btnExport = document.getElementById('btn-export');
const fileImport = document.getElementById('file-import');
const modalOverlay = document.getElementById('modal-overlay');
const modalTitle = document.getElementById('modal-title');
const modalBody = document.getElementById('modal-body');
const modalCancel = document.getElementById('modal-cancel');
const modalConfirm = document.getElementById('modal-confirm');

// GitHub 相关
const githubTabs = document.querySelectorAll('.github-tab');
const githubSyncSection = document.getElementById('github-sync-section');
const githubUserInfo = document.getElementById('github-user-info');
const githubSyncStatus = document.getElementById('github-sync-status');
const githubLink = document.getElementById('github-link');
const githubLinkUrl = document.getElementById('github-link-url');


// 分块相关
const chunkList = document.getElementById('chunk-list');
const chunkSelectAll = document.getElementById('chunk-select-all');
const btnPushSelected = document.getElementById('btn-push-selected');
const btnPullSelected = document.getElementById('btn-pull-selected');
const chunkSyncStatus = document.getElementById('chunk-sync-status');

// 订阅相关
const sourceInput = document.getElementById('source-input');
const sourceAdd = document.getElementById('source-add');
const sourceAddStatus = document.getElementById('source-add-status');
const sourcePullAll = document.getElementById('source-pull-all');
const sourcePullStatus = document.getElementById('source-pull-status');
const sourceCount = document.getElementById('source-count');
const sourceList = document.getElementById('source-list');

// 完整管理面板入口
const btnManage = document.getElementById('btn-manage');

// ==================== 分块选择状态 ====================
let selectedChunkIds = new Set();

// ==================== 工具函数 ====================

function showModal(title, bodyHTML, onConfirm, opts) {
  opts = opts || {};
  modalTitle.textContent = title;
  modalBody.innerHTML = bodyHTML;
  modalConfirm.textContent = opts.confirmText || '确认';
  modalCancel.textContent = opts.cancelText || '取消';
  const modal = modalOverlay.querySelector('.modal');
  if (modal) modal.classList.toggle('sync-preview', !!opts.wide);
  modalOverlay.classList.toggle('sync-preview', !!opts.wide);
  modalOverlay.style.display = 'flex';
  return new Promise((resolve) => {
    modalConfirm.onclick = () => { modalOverlay.style.display = 'none'; resolve(onConfirm()); };
    modalCancel.onclick = () => { modalOverlay.style.display = 'none'; resolve(null); };
  });
}

function escapeHtml(str) {
  return String(str == null ? '' : str).replace(/[&<>"']/g, (c) => (
    { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
  ));
}

// 读取「云端推送/拉取二次确认」开关（默认开启）
async function getConfirmSyncPref() {
  try {
    if (typeof BilibanStorage.getAdvancedSettings === 'function') {
      const s = await BilibanStorage.getAdvancedSettings();
      return !s || s.confirmSync !== false;
    }
  } catch (e) { /* 读取失败时按默认开启处理 */ }
  return true;
}

function showToast(msg) {
  let t = document.getElementById('biliban-toast');
  if (!t) {
    t = document.createElement('div');
    t.id = 'biliban-toast';
    t.style.cssText = 'position:absolute;top:0;left:0;right:0;text-align:center;background:#333;color:#fff;padding:8px 0;font-size:13px;z-index:99999;transition:opacity 0.3s;pointer-events:none;border-radius:0 0 8px 8px;';
    const app = document.querySelector('.app') || document.body;
    app.style.position = 'relative';
    app.appendChild(t);
  }
  t.textContent = msg;
  t.style.opacity = '1';
  clearTimeout(t._timer);
  t._timer = setTimeout(function() { t.style.opacity = '0'; }, 1500);
}

// ==================== 完整管理面板入口 ====================

btnManage.addEventListener('click', () => {
  chrome.runtime.openOptionsPage().catch(() => {
    // 兜底：直接打开管理页标签
    chrome.tabs.create({ url: chrome.runtime.getURL('manage/manage.html') });
  });
});

// ==================== 本地导入导出 ====================

btnExport.addEventListener('click', async () => {
  const json = await BilibanStorage.exportData();
  const blob = new Blob([json], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `biliban_blacklist_${new Date().toISOString().slice(0,10)}.json`;
  a.click();
  URL.revokeObjectURL(url);
});

btnImport.addEventListener('click', () => { fileImport.click(); });

fileImport.addEventListener('change', async (e) => {
  const file = e.target.files[0];
  if (!file) return;
  const text = await file.text();
  let importedData;
  try {
    importedData = JSON.parse(text);
    if (!importedData.groups || !Array.isArray(importedData.groups)) throw new Error();
  } catch { showModal('导入失败', '<p>文件格式无效，请选择 BILIBAN 导出的 JSON 备份</p>', () => {}); fileImport.value = ''; return; }

  const totalImported = importedData.groups.reduce((sum, g) => sum + (g.uids || []).length, 0);
  const result = await showModal('导入黑名单',
    `<p>文件包含 <strong>${importedData.groups.length}</strong> 个分组，共 <strong>${totalImported}</strong> 个用户</p>
     <p style="margin-top:12px">选择导入模式：</p>
     <div style="margin-top:8px">
       <label style="display:flex;align-items:center;gap:6px;margin:6px 0;cursor:pointer">
         <input type="radio" name="import-mode" value="merge" checked> 合并 — 添加到同名分组
       </label>
       <label style="display:flex;align-items:center;gap:6px;margin:6px 0;cursor:pointer">
         <input type="radio" name="import-mode" value="replace"> 覆盖 — 清空并替换
       </label>
     </div>`,
    async () => {
      const mode = document.querySelector('input[name="import-mode"]:checked')?.value || 'merge';
      await BilibanStorage.importData(text, mode);
    });
  fileImport.value = '';
  if (result !== null) { showToast('✅ 导入完成'); }
});

// ==================== GitHub 面板 ====================

// 弹窗即云同步界面：打开时静默验证 Token 与加载订阅源
async function initGithubPanel() {
  const token = await BilibanGithubSync.getToken();
  if (token) {
    try {
      const result = await BilibanGithubSync.validateToken();
      if (result && result.valid) {
        githubSyncSection.style.display = 'block';
        githubUserInfo.textContent = '👤 ' + result.username;
        await renderChunks();
        const status = await BilibanGithubSync.getSyncStatus();
        if (status.synced) {
          githubSyncStatus.textContent = status.message || '上次同步: ' + new Date(status.updatedAt).toLocaleString();
          githubSyncStatus.className = 'github-hint github-status-ok';
          githubLink.style.display = 'block';
          if (status.chunks && status.chunks.length > 0) {
            githubLinkUrl.href = status.chunks[0].url;
          }
        } else {
          githubSyncStatus.textContent = status.reason || '未同步'; githubSyncStatus.className = 'github-hint';
          githubLink.style.display = 'none';
        }
      } else {
        githubSyncSection.style.display = 'none';
      }
    } catch (e) {
      githubSyncSection.style.display = 'none';
    }
  } else {
    githubSyncSection.style.display = 'none';
  }
  await renderSources();
}

// Tab 切换
githubTabs.forEach(tab => {
  tab.addEventListener('click', () => {
    githubTabs.forEach(t => t.classList.remove('active'));
    tab.classList.add('active');
    const tabName = tab.dataset.tab;
    document.getElementById('tab-sync').style.display = tabName === 'sync' ? 'block' : 'none';
    document.getElementById('tab-subscribe').style.display = tabName === 'subscribe' ? 'block' : 'none';
  });
});



// ==================== 分块同步（只读列表 + 推送/拉取） ====================

async function renderChunks() {
  const chunks = await BilibanStorage.getChunks();
  const groups = await BilibanStorage.getGroups();

  // 清理已被删除的分块选择，避免全选框状态与实际列表不一致
  const chunkIds = new Set(chunks.map(c => c.id));
  for (const id of selectedChunkIds) {
    if (!chunkIds.has(id)) selectedChunkIds.delete(id);
  }

  if (chunks.length === 0) {
    chunkList.innerHTML = '<div class="chunk-empty">暂无分块，可在完整管理面板创建</div>';
    updateChunkButtons();
    return;
  }

  chunkList.innerHTML = chunks.map(chunk => {
    const chunkGroups = groups.filter(g => g.chunkId === chunk.id);
    const totalUids = chunkGroups.reduce((sum, g) => sum + g.uids.length, 0);
    const isSelected = selectedChunkIds.has(chunk.id);

    return `
      <div class="chunk-item" data-chunk-id="${chunk.id}">
        <input type="checkbox" class="chunk-checkbox" data-chunk-id="${chunk.id}" ${isSelected ? 'checked' : ''}>
        <div class="chunk-info">
          <div class="chunk-name">${chunk.name}</div>
          <div class="chunk-meta">${chunkGroups.length} 个分组 · ${totalUids} 个用户</div>
        </div>
      </div>`;
  }).join('');

  chunkList.querySelectorAll('.chunk-checkbox').forEach(cb => {
    cb.addEventListener('change', () => {
      if (cb.checked) {
        selectedChunkIds.add(cb.dataset.chunkId);
      } else {
        selectedChunkIds.delete(cb.dataset.chunkId);
      }
      updateChunkButtons();
    });
  });

  updateChunkButtons();
}

function updateChunkButtons() {
  const hasSelection = selectedChunkIds.size > 0;
  btnPushSelected.disabled = !hasSelection;
  btnPullSelected.disabled = !hasSelection;
  updateChunkSelectAll();
}

// 全选框：全部选中时勾选，部分选中时显示半选状态
function updateChunkSelectAll() {
  const boxes = chunkList.querySelectorAll('.chunk-checkbox');
  const total = boxes.length;
  let checked = 0;
  boxes.forEach(cb => { if (cb.checked) checked++; });

  chunkSelectAll.disabled = total === 0;
  chunkSelectAll.checked = total > 0 && checked === total;
  chunkSelectAll.indeterminate = checked > 0 && checked < total;
}

chunkSelectAll.addEventListener('change', () => {
  const checked = chunkSelectAll.checked;
  chunkList.querySelectorAll('.chunk-checkbox').forEach(cb => {
    cb.checked = checked;
    if (checked) {
      selectedChunkIds.add(cb.dataset.chunkId);
    } else {
      selectedChunkIds.delete(cb.dataset.chunkId);
    }
  });
  updateChunkButtons();
});

// ==================== 同步差异预览 ====================

function sumDiffs(diffs) {
  let added = 0, removed = 0;
  for (const d of (diffs || [])) {
    if (!d) continue;
    added += d.added || 0;
    removed += d.removed || 0;
  }
  return { added: added, removed: removed };
}

function groupDeltaHtml(diff) {
  if (!diff.groupsAdded && !diff.groupsRemoved) return '';
  return '<span class="sync-diff-muted">分组 +' + diff.groupsAdded + ' / -' + diff.groupsRemoved + '</span>';
}

// 推送预览：diff 以云端旧数据为基准，显示推送后云端将新增/减少的用户
function buildPushPreviewHtml(previews, totals) {
  const items = previews.map(p => {
    const tags = [];
    if (!p.exists) tags.push('<span class="sync-diff-tag new">新建</span>');
    if (p.renamedFrom) tags.push('<span class="sync-diff-tag rename">重命名</span>');
    return `<div class="sync-diff-item">
      <div class="sync-diff-head"><span class="sync-diff-name">${escapeHtml(p.chunkName)}</span>${tags.join('')}</div>
      <div class="sync-diff-stats">
        <span class="sync-diff-added">云端新增 +${p.diff.added} 用户</span>
        <span class="sync-diff-removed">云端减少 -${p.diff.removed} 用户</span>
        <span class="sync-diff-muted">云端 ${p.diff.baseUsers} → ${p.diff.targetUsers} 用户</span>
        ${groupDeltaHtml(p.diff)}
      </div>
    </div>`;
  }).join('');

  return `<p>将推送选中的块到云端，对比云端现有数据：</p>
    <div class="sync-diff-list">${items}</div>
    <div class="sync-diff-total">
      <span>合计：</span>
      <span class="sync-diff-added">云端新增 +${totals.added} 用户</span>
      <span class="sync-diff-removed">云端减少 -${totals.removed} 用户</span>
    </div>
    <p class="sync-warn">⚠️ 推送会用本地数据覆盖云端对应块的备份，并可能删除云端旧数据，请确认变更无误</p>`;
}

// 拉取预览：diff 以本地数据为基准，显示拉取后相对本地的新增/减少
function buildPullPreviewHtml(previews, totals) {
  const items = previews.map(p => {
    if (!p.ok) {
      return `<div class="sync-diff-item sync-diff-error">${escapeHtml(p.chunkName)}：${escapeHtml(p.error)}</div>`;
    }
    const tags = [];
    if (p.cloudName && p.cloudName !== p.chunkName) {
      tags.push('<span class="sync-diff-tag rename">云端名：' + escapeHtml(p.cloudName) + '</span>');
    }
    return `<div class="sync-diff-item">
      <div class="sync-diff-head"><span class="sync-diff-name">${escapeHtml(p.chunkName)}</span>${tags.join('')}</div>
      <div class="sync-diff-stats">
        <span class="sync-diff-added">云端新增 +${p.diff.added} 用户</span>
        <span class="sync-diff-removed">本地独有 -${p.diff.removed} 用户</span>
        <span class="sync-diff-muted">本地 ${p.diff.baseUsers} → 云端 ${p.diff.targetUsers} 用户</span>
        ${groupDeltaHtml(p.diff)}
      </div>
    </div>`;
  }).join('');

  return `<p>将从云端拉取选中的块，对比本地现有数据：</p>
    <div class="sync-diff-list">${items}</div>
    <div class="sync-diff-total">
      <span>合计：</span>
      <span class="sync-diff-added">云端新增 +${totals.added} 用户</span>
      <span class="sync-diff-removed">本地独有 -${totals.removed} 用户</span>
    </div>
    <div class="sync-mode-box">
      <div class="sync-mode-title">更新方式</div>
      <label><input type="radio" name="sync-pull-mode" value="replace" checked> <span><strong>覆盖更新</strong>（默认）— 用云端数据替换本地该块的全部分组</span></label>
      <label><input type="radio" name="sync-pull-mode" value="merge"> <span><strong>增量更新</strong> — 仅补充云端新增的分组与用户，保留本地独有数据</span></label>
      <div class="sync-mode-hint" id="sync-pull-mode-hint"></div>
    </div>
    <p class="sync-warn">⚠️ 块身份与名称以云端备份为准对齐；覆盖更新会删除本地多出的分组与用户</p>`;
}

// 拉取弹窗内切换更新方式时更新说明
function bindPullModeHint(totals) {
  const box = modalBody.querySelector('.sync-mode-box');
  if (!box) return;
  const hint = box.querySelector('#sync-pull-mode-hint');
  const update = () => {
    if (!hint) return;
    const checked = box.querySelector('input[name="sync-pull-mode"]:checked');
    const mode = checked ? checked.value : 'replace';
    if (mode === 'merge') {
      hint.style.color = '#73d13d';
      hint.innerHTML = '增量更新：新增 <strong>' + totals.added + '</strong> 个用户，<strong>不删除</strong>本地数据（本地独有的 ' + totals.removed + ' 个用户保留），分组只补充不删除。';
    } else {
      hint.style.color = '#ffb36b';
      hint.innerHTML = '覆盖更新：新增 <strong>' + totals.added + '</strong> 个用户，减少 <strong>' + totals.removed + '</strong> 个用户（本地独有的分组与用户会被云端数据替换）。';
    }
  };
  box.querySelectorAll('input[name="sync-pull-mode"]').forEach(r => r.addEventListener('change', update));
  update();
}

// 按拉取预览结果执行导入（覆盖 / 增量），返回成功块与失败块
async function executePullFromPreviews(previews, mode) {
  const results = [];
  const failures = [];

  for (const p of previews) {
    if (!p.ok) { failures.push(p.chunkName); continue; }
    try {
      const chunk = { id: p.chunkId, name: p.chunkName };

      if (p.cloudChunkId && p.cloudChunkId !== chunk.id) {
        const oldId = chunk.id;
        const adopted = await BilibanStorage.adoptChunkId(oldId, p.cloudChunkId);
        if (adopted) {
          chunk.id = p.cloudChunkId;
          // 块 ID 对齐云端后，同步更新选中集合，避免刷新列表后选择丢失
          if (selectedChunkIds.delete(oldId)) selectedChunkIds.add(chunk.id);
        }
      }

      if (p.cloudName && p.cloudName !== chunk.name) {
        await BilibanStorage.renameChunk(chunk.id, p.cloudName);
        chunk.name = p.cloudName;
      }

      await BilibanStorage.importChunkData({ groups: p.remoteGroups }, chunk.id, mode);
      results.push({
        chunkName: chunk.name,
        diff: {
          added: p.diff.added,
          removed: mode === 'merge' ? 0 : p.diff.removed
        }
      });
    } catch (e) {
      console.error(`拉取块 ${p.chunkName} 失败:`, e);
      failures.push(p.chunkName);
    }
  }
  return { results, failures };
}

// 推送选中的块
btnPushSelected.addEventListener('click', async () => {
  if (selectedChunkIds.size === 0) return;

  btnPushSelected.disabled = true;
  chunkSyncStatus.textContent = '对比云端数据中...';
  chunkSyncStatus.className = 'github-hint github-status-loading';

  try {
    const chunks = await BilibanStorage.getChunks();
    const items = [];
    for (const chunkId of selectedChunkIds) {
      const chunk = chunks.find(c => c.id === chunkId);
      if (!chunk) continue;
      const data = await BilibanStorage.getChunkData(chunk.id);
      items.push({ chunk, data });
    }
    if (items.length === 0) {
      chunkSyncStatus.textContent = '未找到可推送的块';
      chunkSyncStatus.className = 'github-hint github-status-err';
      btnPushSelected.disabled = false;
      return;
    }

    const needConfirm = await getConfirmSyncPref();

    if (needConfirm) {
      const previews = await BilibanGithubSync.previewPushChunks(items);
      const totals = sumDiffs(previews.map(p => p.diff));
      const confirmed = await showModal('确认推送到云端', buildPushPreviewHtml(previews, totals), () => true, {
        confirmText: '确认推送',
        wide: true
      });
      if (!confirmed) {
        chunkSyncStatus.textContent = '已取消推送';
        chunkSyncStatus.className = 'github-hint';
        btnPushSelected.disabled = false;
        return;
      }
    }

    chunkSyncStatus.textContent = '推送中...';
    chunkSyncStatus.className = 'github-hint github-status-loading';

    const results = [];
    const failures = [];
    for (const { chunk, data } of items) {
      try {
        const result = await BilibanGithubSync.pushChunk(chunk, data);
        results.push(result);
      } catch (e) {
        console.error(`推送块 ${chunk.name} 失败:`, e);
        failures.push(chunk.name);
      }
    }

    const totals = sumDiffs(results.map(r => r.diff));
    let msg = `✓ 已推送 ${results.length} 个块：新增 ${totals.added} 个用户，减少 ${totals.removed} 个用户`;
    if (failures.length > 0) msg += `，${failures.length} 个失败`;
    chunkSyncStatus.textContent = msg;
    chunkSyncStatus.className = failures.length > 0 ? 'github-hint github-status-err' : 'github-hint github-status-ok';
    if (results.length > 0) {
      showToast(`✅ 已推送 ${results.length} 个块（新增 ${totals.added} / 减少 ${totals.removed} 用户）`);
    } else {
      chunkSyncStatus.textContent = '✗ 推送失败：' + (failures.length > 0 ? '云端写入失败' : '没有可推送的块');
    }
  } catch (e) {
    chunkSyncStatus.textContent = '✗ ' + e.message;
    chunkSyncStatus.className = 'github-hint github-status-err';
  }

  btnPushSelected.disabled = false;
});

// 拉取选中的块
btnPullSelected.addEventListener('click', async () => {
  if (selectedChunkIds.size === 0) return;

  btnPullSelected.disabled = true;
  chunkSyncStatus.textContent = '对比云端数据中...';
  chunkSyncStatus.className = 'github-hint github-status-loading';

  try {
    const chunks = await BilibanStorage.getChunks();
    const items = [];
    for (const chunk of chunks) {
      if (!selectedChunkIds.has(chunk.id)) continue;
      const data = await BilibanStorage.getChunkData(chunk.id);
      items.push({ chunk, data });
    }
    if (items.length === 0) {
      chunkSyncStatus.textContent = '未找到可拉取的块';
      chunkSyncStatus.className = 'github-hint github-status-err';
      btnPullSelected.disabled = false;
      return;
    }

    const previews = await BilibanGithubSync.previewPullChunks(items);
    const totals = sumDiffs(previews.filter(p => p.ok).map(p => p.diff));
    const needConfirm = await getConfirmSyncPref();

    // 默认覆盖更新；开启二次确认时可选择增量更新
    let mode = 'replace';
    if (needConfirm) {
      const modalPromise = showModal('确认从云端拉取', buildPullPreviewHtml(previews, totals), () => {
        const checked = modalBody.querySelector('input[name="sync-pull-mode"]:checked');
        return checked && checked.value === 'merge' ? 'merge' : 'replace';
      }, { confirmText: '确认拉取', wide: true });
      bindPullModeHint(totals);
      const result = await modalPromise;
      if (!result) {
        chunkSyncStatus.textContent = '已取消拉取';
        chunkSyncStatus.className = 'github-hint';
        btnPullSelected.disabled = false;
        return;
      }
      mode = result;
    }

    chunkSyncStatus.textContent = '拉取中...';
    chunkSyncStatus.className = 'github-hint github-status-loading';

    const { results, failures } = await executePullFromPreviews(previews, mode);
    const modeText = mode === 'merge' ? '增量更新' : '覆盖更新';
    const effTotals = sumDiffs(results.map(r => r.diff));

    if (results.length > 0) {
      let msg = `✓ 已拉取 ${results.length} 个块（${modeText}）：新增 ${effTotals.added} 个用户，减少 ${effTotals.removed} 个用户`;
      if (failures.length > 0) msg += `，${failures.length} 个失败`;
      chunkSyncStatus.textContent = msg;
      chunkSyncStatus.className = failures.length > 0 ? 'github-hint github-status-err' : 'github-hint github-status-ok';
      showToast(`✅ 已拉取 ${results.length} 个块（新增 ${effTotals.added} / 减少 ${effTotals.removed} 用户）`);
    } else {
      const firstErr = previews.find(p => !p.ok);
      chunkSyncStatus.textContent = '✗ 拉取失败：' + ((firstErr && firstErr.error) || '云端未找到所选块');
      chunkSyncStatus.className = 'github-hint github-status-err';
    }
    await renderChunks();
  } catch (e) {
    chunkSyncStatus.textContent = '✗ ' + e.message;
    chunkSyncStatus.className = 'github-hint github-status-err';
  }

  btnPullSelected.disabled = false;
});

// ==================== 订阅源管理 ====================

function parseSourceInput(input) {
  input = input.trim();
  let m = input.match(/github\.com\/([^/]+)\/([^/]+)\/blob\/([^/]+)\/(.+)/);
  if (m) return { owner: m[1], repo: m[2], branch: m[3], path: m[4] };

  m = input.match(/github\.com\/([^/]+)\/([^/]+)\/?$/);
  if (m) return { owner: m[1], repo: m[2], branch: 'main', path: 'blacklist.json' };

  m = input.match(/^([^/]+)\/([^/]+)\/(.+\\.json)$/);
  if (m) return { owner: m[1], repo: m[2], branch: 'main', path: m[3] };

  m = input.match(/^([^/]+)\/([^/]+)$/);
  if (m) return { owner: m[1], repo: m[2], branch: 'main', path: 'blacklist.json' };

  return null;
}

sourceAdd.addEventListener('click', async () => {
  const parsed = parseSourceInput(sourceInput.value);
  if (!parsed) {
    sourceAddStatus.textContent = '格式无效，请输入 owner/repo 或 GitHub URL';
    sourceAddStatus.className = 'github-hint github-status-err';
    return;
  }

  sourceAddStatus.textContent = '添加中...';
  sourceAddStatus.className = 'github-hint github-status-loading';

  try {
    const url = `https://raw.githubusercontent.com/${parsed.owner}/${parsed.repo}/${parsed.branch}/${parsed.path}`;
    const resp = await fetch(url);
    if (!resp.ok) throw new Error('文件不存在或仓库不可访问 (' + resp.status + ')');

    const chunks = await BilibanStorage.fetchSourceChunks(parsed);
    parsed.chunks = chunks;

    await BilibanStorage.addSource(parsed);
    sourceInput.value = '';
    sourceAddStatus.textContent = '✓ 添加成功';
    sourceAddStatus.className = 'github-hint github-status-ok';
    await renderSources();
  } catch (e) {
    sourceAddStatus.textContent = '✗ ' + e.message;
    sourceAddStatus.className = 'github-hint github-status-err';
  }
});

sourceInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') sourceAdd.click(); });

// 从全部源拉取
sourcePullAll.addEventListener('click', async () => {
  const sources = await BilibanStorage.getSources();
  if (sources.length === 0) {
    sourcePullStatus.textContent = '请先添加订阅源';
    sourcePullStatus.className = 'github-hint github-status-err';
    return;
  }

  sourcePullAll.disabled = true;
  sourcePullStatus.textContent = '拉取中...';
  sourcePullStatus.className = 'github-hint github-status-loading';

  try {
    const result = await BilibanStorage.mergeSourcesIntoLocal();
    let msg = `✓ 从 ${result.results} 个源拉取，合并 ${result.merged} 个新 UID`;
    if (result.errors.length > 0) {
      msg += `，${result.errors.length} 个源失败`;
    }
    sourcePullStatus.textContent = msg;
    sourcePullStatus.className = result.errors.length > 0 ? 'github-hint github-status-err' : 'github-hint github-status-ok';
  } catch (e) {
    sourcePullStatus.textContent = '✗ ' + e.message;
    sourcePullStatus.className = 'github-hint github-status-err';
  }

  sourcePullAll.disabled = false;
});

// 渲染订阅源列表
async function renderSources() {
  const sources = await BilibanStorage.getSources();
  sourceCount.textContent = sources.length;

  if (sources.length === 0) {
    sourceList.innerHTML = '<div class="source-empty">暂无订阅源</div>';
    return;
  }

  sourceList.innerHTML = sources.map(s => `
    <div class="source-item" data-source-id="${s.id}">
      <div class="source-info">
        <div class="source-name">${s.owner}/${s.repo}</div>
        <div class="source-path">${s.path} @ ${s.branch}</div>
      </div>
      ${s.chunks && s.chunks.length > 0 ? `
        <button class="source-chunks-toggle" data-source-id="${s.id}" title="查看块">▼</button>
      ` : ''}
      <button class="source-remove" data-source-id="${s.id}" title="移除">✕</button>
    </div>
    ${s.chunks && s.chunks.length > 0 ? `
      <div class="source-chunks" id="source-chunks-${s.id}">
        ${s.chunks.map(c => `
          <div class="source-chunk-item">
            <span class="source-chunk-name">${c.name}</span>
            <button class="source-chunk-pull" data-source-id="${s.id}" data-chunk-path="${c.path}">拉取</button>
          </div>
        `).join('')}
      </div>
    ` : ''}
  `).join('');

  sourceList.querySelectorAll('.source-remove').forEach(btn => {
    btn.addEventListener('click', async () => {
      await BilibanStorage.removeSource(btn.dataset.sourceId);
      await renderSources();
    });
  });

  sourceList.querySelectorAll('.source-chunks-toggle').forEach(btn => {
    btn.addEventListener('click', () => {
      const chunksEl = document.getElementById('source-chunks-' + btn.dataset.sourceId);
      if (chunksEl) {
        chunksEl.classList.toggle('expanded');
        btn.classList.toggle('expanded');
      }
    });
  });

  sourceList.querySelectorAll('.source-chunk-pull').forEach(btn => {
    btn.addEventListener('click', async () => {
      const sourceId = btn.dataset.sourceId;
      const chunkPath = btn.dataset.chunkPath;
      const source = sources.find(s => s.id === sourceId);
      if (!source) return;

      btn.disabled = true;
      btn.textContent = '拉取中...';

      try {
        const data = await BilibanStorage.pullChunkFromSource(source, chunkPath);

        const chunkName = chunkPath.replace('.json', '').split('/').pop();
        const chunks = await BilibanStorage.getChunks();
        let targetChunk = chunks.find(c => c.name === chunkName);

        if (!targetChunk) {
          targetChunk = await BilibanStorage.addChunk(chunkName, `来自 ${source.owner}/${source.repo}`);
        }

        await BilibanStorage.importChunkData(data, targetChunk.id, 'merge');

        showToast(`✅ 已从块「${chunkName}」拉取数据`);
        if (githubSyncSection.style.display !== 'none') await renderChunks();
      } catch (e) {
        showToast('❌ 拉取失败: ' + e.message);
      }

      btn.disabled = false;
      btn.textContent = '拉取';
    });
  });
}


// ==================== 初始化 ====================

// 清理已移除的数据备份/归档遗留键
if (typeof BilibanStorage.cleanupLegacyKeys === 'function') {
  BilibanStorage.cleanupLegacyKeys();
}

initGithubPanel();
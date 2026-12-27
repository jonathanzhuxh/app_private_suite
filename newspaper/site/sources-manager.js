import { byId, esc, readStore, removeStore, writeStore } from '/shared/dom.js?v=35';
import { downloadJson, putRepoFile, readRepoFile } from '/shared/private-repo.js?v=35';

const SOURCES_CACHE_KEY = 'jz:private:newspaper-sources-v1';
const SOURCES_STORAGE_KEY = 'newspaper_sources_draft_v1';

const KIND_LABELS = {
  rss: 'RSS / Atom',
  api: 'JSON API',
  web: '官方网页',
  x: 'X',
  ig: 'Instagram',
  fb: 'Facebook',
};

let sourcesState = null;
let sourcesDirty = false;
let filterSection = 'all';
let filterKind = 'all';
let filterQuery = '';
let modalController = null;
let saveInFlight = false;
let queuedSave = null;
let statusText = '';
let statusIsError = false;
let toastTimer = null;

export function hideToast() {
  clearTimeout(toastTimer);
  toastTimer = null;
  const toastEl = byId('np-toast');
  if (toastEl) {
    toastEl.hidden = true;
    toastEl.textContent = '';
    delete toastEl.dataset.tone;
  }
}

function showToast(msg, tone = 'success') {
  const toastEl = byId('np-toast');
  if (!toastEl) return;
  clearTimeout(toastTimer);
  toastEl.textContent = msg;
  if (tone) toastEl.dataset.tone = tone;
  else delete toastEl.dataset.tone;
  toastEl.hidden = false;
  toastTimer = setTimeout(() => {
    toastEl.hidden = true;
    toastTimer = null;
  }, tone === 'error' ? 4000 : 2400);
}

function syncStatusEl(root = document) {
  const el = root.querySelector('#sm-status');
  if (!el) return;
  el.textContent = statusText;
  el.className = statusIsError ? 'sm-status err' : 'sm-status';
}

function setStatus(text = '', isError = false) {
  statusText = text;
  statusIsError = isError;
  syncStatusEl();
}

export function closeSourceModal() {
  modalController?.abort();
  modalController = null;
  byId('sm-modal-backdrop')?.remove();
}

export function resetSourcesState() {
  closeSourceModal();
  hideToast();
  sourcesState = null;
  sourcesDirty = false;
  saveInFlight = false;
  queuedSave = null;
  statusText = '';
  statusIsError = false;
}

export function isSourcesDirty() {
  return sourcesDirty;
}

function safeHttpUrl(rawHref) {
  try {
    const url = new URL(String(rawHref ?? '').trim());
    if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password) return '';
    return url.toString();
  } catch {
    return '';
  }
}

function normalizeSourcesState(raw) {
  const data = raw && typeof raw === 'object' ? raw : {};
  return {
    ...data,
    version: Number(data.version || 1),
    sections: Array.isArray(data.sections) ? data.sections : [],
    sources: Array.isArray(data.sources) ? data.sources : [],
  };
}

async function loadRemoteSources(accessToken, signal) {
  if (!accessToken) return { version: 1, sections: [], sources: [] };
  const res = await readRepoFile('newspaper/sources.json', accessToken, {
    signal,
    cacheKey: SOURCES_CACHE_KEY,
    force: true,
  });
  return res.status === 'ready'
    ? normalizeSourcesState(JSON.parse(res.text))
    : { version: 1, sections: [], sources: [] };
}

export async function ensureSourcesLoaded(accessToken, forceRemote = false, signal) {
  if (!forceRemote && sourcesState) return sourcesState;
  if (!forceRemote) {
    try {
      const saved = readStore(SOURCES_STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed && Array.isArray(parsed.sources)) {
          sourcesState = normalizeSourcesState(parsed);
          sourcesDirty = true;
          if (!statusText) setStatus('存在未同步到仓库的本地草稿，修改后将自动写回。', false);
          return sourcesState;
        }
      }
    } catch { /* ignore broken localStorage */ }
  }
  sourcesState = await loadRemoteSources(accessToken, signal);
  sourcesDirty = false;
  if (!saveInFlight) setStatus('', false);
  return sourcesState;
}

function persistLocalSources() {
  sourcesDirty = true;
  writeStore(SOURCES_STORAGE_KEY, JSON.stringify(sourcesState));
}

function scheduleRemoteSave(ctx, commitMessage) {
  persistLocalSources();
  if (!ctx.accessToken) {
    const msg = '尚未配置统一回写令牌，更改已保留在本地草稿。';
    setStatus(msg, true);
    showToast(msg, 'error');
    return;
  }
  if (saveInFlight) {
    queuedSave = { ctx, commitMessage };
    setStatus('正在保存到 meta_private/newspaper/sources.json…', false);
    return;
  }
  void runSaveLoop(ctx, commitMessage);
}

async function runSaveLoop(initialCtx, initialMessage) {
  saveInFlight = true;
  let nextTask = { ctx: initialCtx, commitMessage: initialMessage };
  try {
    while (nextTask) {
      const { ctx, commitMessage } = nextTask;
      queuedSave = null;
      if (ctx.isConcealed?.()) break;

      setStatus('正在保存到 meta_private/newspaper/sources.json…', false);
      const payloadText = JSON.stringify(sourcesState, null, 2) + '\n';
      const signal = ctx.getPersistSignal?.() ?? ctx.getSignal?.();

      await putRepoFile(
        'newspaper/sources.json',
        payloadText,
        commitMessage,
        ctx.accessToken,
        { signal },
      );

      if (ctx.isConcealed?.()) break;

      if (queuedSave) {
        nextTask = queuedSave;
        continue;
      }

      removeStore(SOURCES_STORAGE_KEY);
      removeStore(SOURCES_CACHE_KEY);
      sourcesDirty = false;
      setStatus('', false);
      showToast('✓ 已保存到 meta_private/newspaper/sources.json', 'success');
      nextTask = null;
    }
  } catch (err) {
    queuedSave = null;
    if (err?.name === 'AbortError' || initialCtx.isConcealed?.()) return;
    const errMsg = (err?.httpStatus === 401 || err?.httpStatus === 403)
      ? '保存失败：GitHub 令牌无效、已过期或缺少 meta_private 写权限，更改已保留在本地。'
      : `保存失败：${err?.message || '请检查网络或令牌权限，更改已保留在本地。'}`;
    setStatus(errMsg, true);
    showToast(errMsg, 'error');
  } finally {
    saveInFlight = false;
  }
}

function generateSectionId(title, part, existingIds) {
  const ascii = String(title || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
  const base = ascii || `sec_${part}_${Date.now().toString(36)}`;
  if (!existingIds.has(base)) return base;
  let idx = 2;
  while (existingIds.has(`${base}_${idx}`)) idx += 1;
  return `${base}_${idx}`;
}

function openSourceModal(ctx, existing = null, defaultSection = '') {
  closeSourceModal();
  modalController = new AbortController();
  const sections = sourcesState?.sections || [];
  const isEdit = Boolean(existing);
  const secOptions = sections.map((s) => {
    const partLabel = s.part === 'general' ? '常规' : '专题';
    const selected = (existing?.section || defaultSection || sections[0]?.id) === s.id ? 'selected' : '';
    return `<option value="${esc(s.id)}" ${selected}>[${partLabel}] ${esc(s.title)}</option>`;
  }).join('');

  const kindOptions = Object.entries(KIND_LABELS).map(([k, label]) => {
    const selected = (existing?.kind || 'rss') === k ? 'selected' : '';
    return `<option value="${esc(k)}" ${selected}>${esc(label)}</option>`;
  }).join('');

  const backdrop = document.createElement('div');
  backdrop.id = 'sm-modal-backdrop';
  backdrop.className = 'sm-modal-backdrop';
  backdrop.innerHTML = `
    <div class="sm-modal" role="dialog" aria-modal="true" aria-labelledby="sm-modal-title">
      <div class="sm-modal-head">
        <h3 id="sm-modal-title">${isEdit ? '编辑消息源' : '新增消息源'}</h3>
        <button type="button" class="sm-icon-btn" data-close aria-label="关闭">✕</button>
      </div>
      <div class="sm-form">
        <label>所属板块<select id="sm-f-section">${secOptions}</select></label>
        <div class="sm-form-row">
          <label>名称<input id="sm-f-name" type="text" placeholder="如：CNA 新加坡 RSS" value="${esc(existing?.name || '')}" required></label>
          <label>类型<select id="sm-f-kind">${kindOptions}</select></label>
        </div>
        <label>链接 URL<input id="sm-f-url" type="url" placeholder="https://..." value="${esc(existing?.url || '')}" required></label>
        <div class="sm-form-row">
          <label>备用链接（可选）<input id="sm-f-fallback" type="url" placeholder="RSS 失败回退地址或跨平台链接" value="${esc(existing?.fallback_url || '')}"></label>
          <label>抓取条数上限（RSS/API）<input id="sm-f-limit" type="number" min="0" max="30" value="${esc(existing?.limit ?? 5)}"></label>
        </div>
        <div class="sm-form-row">
          <label>包含关键词（可选，逗号分隔，命中其一即保留）<input id="sm-f-include" type="text" placeholder="如：google, gemini, apple" value="${esc((existing?.filter_keywords || []).join(', '))}"></label>
          <label>排除关键词（可选，逗号分隔，命中其一即丢弃）<input id="sm-f-exclude" type="text" placeholder="如：israel, gaza, まとめ" value="${esc((existing?.exclude_keywords || []).join(', '))}"></label>
        </div>
        <label>备注说明（可选）<input id="sm-f-note" type="text" placeholder="用途或筛选规则" value="${esc(existing?.note || '')}"></label>
        <label class="sm-check-row">
          <input id="sm-f-enabled" type="checkbox" ${existing?.enabled !== false ? 'checked' : ''}>
          <span>启用该消息源</span>
        </label>
        <p id="sm-f-err" class="sm-status err" hidden></p>
      </div>
      <div class="sm-modal-foot">
        <button type="button" class="priv-btn" data-close>取消</button>
        <button type="button" class="priv-btn priv-btn-primary" id="sm-f-save">保存</button>
      </div>
    </div>
  `;

  let pressedOnBackdrop = false;
  backdrop.addEventListener('pointerdown', (e) => { pressedOnBackdrop = e.target === backdrop; });
  backdrop.addEventListener('click', (e) => {
    const shouldClose = (pressedOnBackdrop && e.target === backdrop) || Boolean(e.target.closest('[data-close]'));
    pressedOnBackdrop = false;
    if (shouldClose) closeSourceModal();
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') closeSourceModal();
  }, { signal: modalController.signal });

  backdrop.querySelector('#sm-f-save').addEventListener('click', async () => {
    const section = backdrop.querySelector('#sm-f-section').value;
    const name = backdrop.querySelector('#sm-f-name').value.trim();
    const kind = backdrop.querySelector('#sm-f-kind').value;
    const url = backdrop.querySelector('#sm-f-url').value.trim();
    const fallback_url = backdrop.querySelector('#sm-f-fallback').value.trim();
    const limit = Math.max(0, parseInt(backdrop.querySelector('#sm-f-limit').value || '0', 10) || 0);
    const parseKw = (sel) => backdrop.querySelector(sel).value.split(/[,，]+/).map((x) => x.trim()).filter(Boolean);
    const filter_keywords = parseKw('#sm-f-include');
    const exclude_keywords = parseKw('#sm-f-exclude');
    const note = backdrop.querySelector('#sm-f-note').value.trim();
    const enabled = backdrop.querySelector('#sm-f-enabled').checked;
    const errEl = backdrop.querySelector('#sm-f-err');

    if (!section) {
      errEl.textContent = '请先在「设置」中新增至少一个板块。';
      errEl.hidden = false;
      return;
    }
    if (!name || !url) {
      errEl.textContent = '请填写名称和链接 URL。';
      errEl.hidden = false;
      return;
    }
    if (!safeHttpUrl(url)) {
      errEl.textContent = '请输入有效的 http/https 链接。';
      errEl.hidden = false;
      return;
    }

    const patch = { section, name, kind, url, fallback_url, limit, note, enabled };
    let targetId = '';
    if (isEdit) {
      Object.assign(existing, patch);
      if (filter_keywords.length) existing.filter_keywords = filter_keywords;
      else delete existing.filter_keywords;
      if (exclude_keywords.length) existing.exclude_keywords = exclude_keywords;
      else delete existing.exclude_keywords;
      targetId = existing.id;
    } else {
      const slug = `${kind}_${section}_${Date.now().toString(36)}`;
      if (filter_keywords.length) patch.filter_keywords = filter_keywords;
      if (exclude_keywords.length) patch.exclude_keywords = exclude_keywords;
      sourcesState.sources.push({ id: slug, ...patch });
      targetId = slug;
    }

    closeSourceModal();
    scheduleRemoteSave(
      ctx,
      isEdit
        ? `chore(newspaper): update source ${targetId}`
        : `chore(newspaper): add source ${targetId}`,
    );
    await renderSourcesManager(ctx);
  });

  document.body.appendChild(backdrop);
  backdrop.querySelector('#sm-f-name').focus();
}

export async function renderSourcesManager(ctx) {
  const { accessToken, signal, loading, bar, shell, feedback, view, isConcealed } = ctx;
  await ensureSourcesLoaded(accessToken, false, signal);
  if (signal?.aborted || isConcealed()) return;

  loading.hidden = true;
  bar.hidden = false;
  if (shell) shell.hidden = false;
  feedback.textContent = '';

  const sections = sourcesState.sections || [];
  const allSources = sourcesState.sources || [];
  const enabledCount = allSources.filter((s) => s.enabled !== false).length;

  if (filterSection !== 'all' && !filterSection.startsWith('part:') && !sections.some((s) => s.id === filterSection)) {
    filterSection = 'all';
  }

  const wrapper = document.createElement('div');
  wrapper.className = 'sm-wrap';

  const secOptions = [
    `<option value="all" ${filterSection === 'all' ? 'selected' : ''}>全部板块（${sections.length}）</option>`,
    `<option value="part:general" ${filterSection === 'part:general' ? 'selected' : ''}>第一部分：常规新闻</option>`,
    `<option value="part:special" ${filterSection === 'part:special' ? 'selected' : ''}>第二部分：专题新闻</option>`,
    ...sections.map((s) => `<option value="${esc(s.id)}" ${filterSection === s.id ? 'selected' : ''}>${esc(s.title)}</option>`),
  ].join('');

  const kindOptions = [
    `<option value="all" ${filterKind === 'all' ? 'selected' : ''}>全部类型</option>`,
    ...Object.entries(KIND_LABELS).map(([k, label]) => `<option value="${esc(k)}" ${filterKind === k ? 'selected' : ''}>${esc(label)}</option>`),
  ].join('');

  wrapper.innerHTML = `
    <div class="sm-sheet">
      <div class="sm-toolbar">
        <span class="sm-count">共 ${allSources.length} 个（已启用 ${enabledCount} 个）</span>
      </div>
      <p id="sm-status" class="sm-status" role="status"></p>
      <div class="sm-search-row">
        <label class="priv-search-box" for="sm-filter-q">
          <svg class="search-icon" viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <circle cx="11" cy="11" r="7"/>
            <path d="m20 20-3.5-3.5"/>
          </svg>
          <input id="sm-filter-q" type="search" placeholder="搜索名称、URL 或备注…" aria-label="搜索消息源" value="${esc(filterQuery)}">
        </label>
      </div>
      <div class="priv-filter-bar">
        <div class="priv-filter-group">
          <select id="sm-filter-sec" class="priv-select" aria-label="按板块筛选">${secOptions}</select>
          <select id="sm-filter-kind" class="priv-select" aria-label="按类型筛选">${kindOptions}</select>
        </div>
      </div>
      <div id="sm-groups" class="sm-groups"></div>
    </div>
    <button type="button" class="sm-fab" id="sm-add-btn" aria-label="新增消息源">+ 新增消息源</button>
  `;

  syncStatusEl(wrapper);
  const groupsEl = wrapper.querySelector('#sm-groups');

  function renderSourceGroups() {
    const q = filterQuery.trim().toLowerCase();
    const fragment = document.createDocumentFragment();
    for (const sec of sections) {
      if (filterSection === 'part:general' && sec.part !== 'general') continue;
      if (filterSection === 'part:special' && sec.part !== 'special') continue;
      if (filterSection !== 'all' && !filterSection.startsWith('part:') && filterSection !== sec.id) continue;

      const items = allSources.filter((src) => {
        if (src.section !== sec.id) return false;
        if (filterKind !== 'all' && src.kind !== filterKind) return false;
        if (q && !`${src.name} ${src.url} ${src.note || ''} ${src.id}`.toLowerCase().includes(q)) return false;
        return true;
      });
      if (q && items.length === 0) continue;

      const card = document.createElement('section');
      card.className = 'sm-group';
      const partBadge = sec.part === 'general' ? '<span class="sm-part general">常规</span>' : '<span class="sm-part special">专题</span>';
      const secExBadge = Array.isArray(sec.exclude_keywords) && sec.exclude_keywords.length
        ? `<span class="sm-badge mute" title="${esc(sec.exclude_keywords.join(', '))}">板块黑名单 ${sec.exclude_keywords.length}</span>`
        : '';
      card.innerHTML = `
        <div class="sm-group-head">
          <div class="sm-group-title-wrap">
            ${partBadge}
            <h3>${esc(sec.title)}</h3>
            ${secExBadge}
          </div>
          <button type="button" class="sm-mini-btn" data-add-sec="${esc(sec.id)}">+ 添加到本栏</button>
        </div>
        <div class="sm-list"></div>
      `;
      const listEl = card.querySelector('.sm-list');
      if (items.length === 0) {
        listEl.innerHTML = '<div class="sm-empty">当前筛选条件下无消息源。</div>';
      } else {
        for (const src of items) {
          const row = document.createElement('div');
          row.className = `sm-row ${src.enabled === false ? 'disabled' : ''}`;
          const kindLabel = KIND_LABELS[src.kind] || src.kind;
          const limitTag = (src.kind === 'rss' || src.kind === 'api') && src.limit ? `<span class="sm-badge mute">Top ${Number(src.limit) || 0}</span>` : '';
          const incTag = Array.isArray(src.filter_keywords) && src.filter_keywords.length
            ? `<span class="sm-badge mute" title="${esc(src.filter_keywords.join(', '))}">白名单 ${src.filter_keywords.length}</span>` : '';
          const excTag = Array.isArray(src.exclude_keywords) && src.exclude_keywords.length
            ? `<span class="sm-badge mute" title="${esc(src.exclude_keywords.join(', '))}">黑名单 ${src.exclude_keywords.length}</span>` : '';
          const safeUrl = safeHttpUrl(src.url);
          const titleHtml = safeUrl
            ? `<a href="${esc(safeUrl)}" target="_blank" rel="noopener noreferrer" class="sm-name">${esc(src.name)}</a>`
            : `<span class="sm-name">${esc(src.name)}</span>`;
          row.innerHTML = `
            <label class="sm-toggle" title="启用/停用">
              <input type="checkbox" data-toggle="${esc(src.id)}" ${src.enabled !== false ? 'checked' : ''}>
            </label>
            <div class="sm-row-main">
              <div class="sm-row-top">${titleHtml}<span class="sm-badge kind-${esc(src.kind)}">${esc(kindLabel)}</span>${limitTag}${incTag}${excTag}</div>
              <div class="sm-row-meta"><span class="sm-url">${esc(src.url)}</span>${src.note ? `<span class="sm-note">· ${esc(src.note)}</span>` : ''}</div>
            </div>
            <div class="sm-row-ops">
              <button type="button" class="sm-mini-btn" data-edit="${esc(src.id)}">编辑</button>
              <button type="button" class="sm-mini-btn danger" data-del="${esc(src.id)}">删除</button>
            </div>
          `;
          listEl.appendChild(row);
        }
      }
      fragment.appendChild(card);
    }
    groupsEl.replaceChildren(fragment);
  }

  renderSourceGroups();

  wrapper.querySelector('#sm-add-btn').addEventListener('click', () => {
    openSourceModal(ctx, null, filterSection.startsWith('part:') || filterSection === 'all' ? '' : filterSection);
  });

  wrapper.querySelector('#sm-filter-sec').addEventListener('change', (e) => { filterSection = e.target.value; renderSourceGroups(); });
  wrapper.querySelector('#sm-filter-kind').addEventListener('change', (e) => { filterKind = e.target.value; renderSourceGroups(); });
  wrapper.querySelector('#sm-filter-q').addEventListener('input', (e) => { filterQuery = e.target.value; renderSourceGroups(); });

  groupsEl.addEventListener('click', async (e) => {
    const addSec = e.target.closest('[data-add-sec]')?.dataset.addSec;
    if (addSec) { openSourceModal(ctx, null, addSec); return; }
    const editId = e.target.closest('[data-edit]')?.dataset.edit;
    if (editId) {
      const target = sourcesState.sources.find((s) => s.id === editId);
      if (target) openSourceModal(ctx, target);
      return;
    }
    const delId = e.target.closest('[data-del]')?.dataset.del;
    if (delId) {
      const target = sourcesState.sources.find((s) => s.id === delId);
      if (target && confirm(`确定删除消息源「${target.name}」？`)) {
        sourcesState.sources = sourcesState.sources.filter((s) => s.id !== delId);
        scheduleRemoteSave(ctx, `chore(newspaper): remove source ${delId}`);
        await renderSourcesManager(ctx);
      }
    }
  });

  groupsEl.addEventListener('change', async (e) => {
    const toggleId = e.target.dataset?.toggle;
    if (!toggleId) return;
    const target = sourcesState.sources.find((s) => s.id === toggleId);
    if (target) {
      target.enabled = e.target.checked;
      scheduleRemoteSave(ctx, `chore(newspaper): ${target.enabled ? 'enable' : 'disable'} source ${toggleId}`);
      await renderSourcesManager(ctx);
    }
  });

  view.replaceChildren(wrapper);
}

export async function renderSettingsView(ctx) {
  const { accessToken, signal, loading, bar, shell, feedback, view, isConcealed } = ctx;
  await ensureSourcesLoaded(accessToken, false, signal);
  if (signal?.aborted || isConcealed()) return;

  loading.hidden = true;
  bar.hidden = false;
  if (shell) shell.hidden = false;
  feedback.textContent = '';

  const wrapper = document.createElement('div');
  wrapper.className = 'sm-settings';
  wrapper.innerHTML = `
    <p id="sm-status" class="sm-status" role="status"></p>
    <section class="sm-panel" aria-label="大板块管理">
      <form id="sm-add-sec-form" class="sm-sec-add-row">
        <input type="text" id="sm-new-sec-title" class="priv-input" placeholder="输入新板块名称，例如：财经新闻" maxlength="30" aria-label="新板块名称" required>
        <select id="sm-new-sec-part" class="priv-select" aria-label="所属部分">
          <option value="general">常规新闻</option>
          <option value="special">专题新闻</option>
        </select>
        <button type="submit" class="priv-btn priv-btn-primary">新增</button>
      </form>
      <ul id="sm-sec-list" class="sm-sec-list" aria-label="大板块列表"></ul>
    </section>
    <section class="sm-panel sm-export-panel" aria-label="导出配置">
      <button type="button" class="priv-btn" id="sm-export-btn">导出 sources.json</button>
    </section>
  `;

  syncStatusEl(wrapper);
  const listEl = wrapper.querySelector('#sm-sec-list');

  function countSourcesInSection(secId) {
    return (sourcesState?.sources || []).filter((s) => s.section === secId).length;
  }

  function renderSectionList() {
    const sections = sourcesState?.sections || [];
    if (!sections.length) {
      listEl.innerHTML = '<li class="sm-empty">暂无板块，请在上方输入名称新增。</li>';
      return;
    }
    const total = sections.length;
    listEl.innerHTML = sections.map((sec, idx) => {
      const count = countSourcesInSection(sec.id);
      const partBadge = sec.part === 'general'
        ? '<span class="sm-part general">常规</span>'
        : '<span class="sm-part special">专题</span>';
      const eId = esc(sec.id);
      const eTitle = esc(sec.title);
      return `
        <li class="sm-sec-row">
          <div class="sm-sec-meta">
            ${partBadge}
            <span class="sm-sec-title">${eTitle}</span>
            <span class="sm-badge mute">${count} 个源</span>
          </div>
          <div class="sm-sec-ops">
            <button type="button" class="priv-btn priv-btn-sm sm-move-btn" data-sec-move="${eId}" data-delta="-1" aria-label="上移板块 ${eTitle}"${idx === 0 ? ' disabled' : ''}>↑</button>
            <button type="button" class="priv-btn priv-btn-sm sm-move-btn" data-sec-move="${eId}" data-delta="1" aria-label="下移板块 ${eTitle}"${idx === total - 1 ? ' disabled' : ''}>↓</button>
            <button type="button" class="priv-btn priv-btn-sm" data-sec-rename="${eId}" aria-label="重命名板块 ${eTitle}">改名</button>
            <button type="button" class="priv-btn priv-btn-danger priv-btn-sm${count > 0 ? ' is-blocked' : ''}" data-sec-del="${eId}" aria-label="删除板块 ${eTitle}">删除</button>
          </div>
        </li>
      `;
    }).join('');
  }

  renderSectionList();

  wrapper.querySelector('#sm-add-sec-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const titleInput = wrapper.querySelector('#sm-new-sec-title');
    const partSelect = wrapper.querySelector('#sm-new-sec-part');
    const title = titleInput.value.trim().slice(0, 30);
    const part = partSelect.value === 'special' ? 'special' : 'general';
    if (!title) {
      showToast('请输入板块名称', 'error');
      return;
    }
    if (sourcesState.sections.some((s) => s.title === title)) {
      showToast(`板块「${title}」已存在`, 'error');
      return;
    }
    const existingIds = new Set(sourcesState.sections.map((s) => s.id));
    const id = generateSectionId(title, part, existingIds);
    sourcesState.sections.push({ id, part, title });
    titleInput.value = '';
    renderSectionList();
    scheduleRemoteSave(ctx, `chore(newspaper): add section ${id}`);
  });

  listEl.addEventListener('click', (e) => {
    const moveBtn = e.target.closest('[data-sec-move]');
    if (moveBtn) {
      const secId = moveBtn.dataset.secMove;
      const delta = Number(moveBtn.dataset.delta);
      const sections = sourcesState.sections;
      const idx = sections.findIndex((s) => s.id === secId);
      const nextIdx = idx + delta;
      if (idx < 0 || nextIdx < 0 || nextIdx >= sections.length) return;
      [sections[idx], sections[nextIdx]] = [sections[nextIdx], sections[idx]];
      renderSectionList();
      scheduleRemoteSave(ctx, 'chore(newspaper): reorder sections in sources.json');
      return;
    }

    const renameBtn = e.target.closest('[data-sec-rename]');
    if (renameBtn) {
      const secId = renameBtn.dataset.secRename;
      const sec = sourcesState.sections.find((s) => s.id === secId);
      if (!sec) return;
      const raw = prompt(`重命名板块「${sec.title}」：`, sec.title);
      if (raw === null) return;
      const nextTitle = raw.trim().slice(0, 30);
      if (!nextTitle) {
        showToast('板块名称不能为空', 'error');
        return;
      }
      if (nextTitle === sec.title) return;
      if (sourcesState.sections.some((s) => s.id !== secId && s.title === nextTitle)) {
        showToast(`板块「${nextTitle}」已存在`, 'error');
        return;
      }
      sec.title = nextTitle;
      renderSectionList();
      scheduleRemoteSave(ctx, `chore(newspaper): rename section ${secId}`);
      return;
    }

    const delBtn = e.target.closest('[data-sec-del]');
    if (delBtn) {
      const secId = delBtn.dataset.secDel;
      const sec = sourcesState.sections.find((s) => s.id === secId);
      if (!sec) return;
      const count = countSourcesInSection(secId);
      if (count > 0) {
        showToast(`板块「${sec.title}」下仍有 ${count} 个消息源，请先移走或删除消息源后再删除该板块`, 'error');
        return;
      }
      if (!confirm(`确认删除板块「${sec.title}」？`)) return;
      sourcesState.sections = sourcesState.sections.filter((s) => s.id !== secId);
      if (filterSection === secId) filterSection = 'all';
      renderSectionList();
      scheduleRemoteSave(ctx, `chore(newspaper): remove section ${secId}`);
    }
  });

  wrapper.querySelector('#sm-export-btn').addEventListener('click', () => {
    downloadJson('sources.json', sourcesState);
    showToast('✓ 已导出 sources.json', 'success');
  });

  view.replaceChildren(wrapper);
}

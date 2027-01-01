import { byId, esc, readStore, removeStore, writeStore } from '/frame/dom.js?v=39';
import { putRepoFile, readRepoFile } from '/frame/private-repo.js?v=39';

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
let fabController = null;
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
  fabController?.abort();
  fabController = null;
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
  const res = await readRepoFile('modules/newspaper/sources.json', accessToken, {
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
    setStatus('正在保存到 meta_private/modules/newspaper/sources.json…', false);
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

      setStatus('正在保存到 meta_private/modules/newspaper/sources.json…', false);
      const payloadText = JSON.stringify(sourcesState, null, 2) + '\n';
      const signal = ctx.getPersistSignal?.() ?? ctx.getSignal?.();

      await putRepoFile(
        'modules/newspaper/sources.json',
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
      showToast('✓ 已保存到 meta_private/modules/newspaper/sources.json', 'success');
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
      errEl.textContent = '请先通过右下角「+ 新增」创建至少一个板块。';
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

function openSectionModal(ctx, existing = null) {
  closeSourceModal();
  modalController = new AbortController();
  const isEdit = Boolean(existing);
  const currentPart = existing?.part === 'special' ? 'special' : 'general';

  const backdrop = document.createElement('div');
  backdrop.id = 'sm-modal-backdrop';
  backdrop.className = 'sm-modal-backdrop';
  backdrop.innerHTML = `
    <div class="sm-modal" role="dialog" aria-modal="true" aria-labelledby="sm-modal-title">
      <div class="sm-modal-head">
        <h3 id="sm-modal-title">${isEdit ? '编辑板块' : '新增板块'}</h3>
        <button type="button" class="sm-icon-btn" data-close aria-label="关闭">✕</button>
      </div>
      <div class="sm-form">
        <label>板块名称<input id="sm-sec-title" type="text" maxlength="30" placeholder="例如：财经新闻" value="${esc(existing?.title || '')}" required></label>
        <label>所属部分<select id="sm-sec-part">
          <option value="general" ${currentPart === 'general' ? 'selected' : ''}>常规新闻</option>
          <option value="special" ${currentPart === 'special' ? 'selected' : ''}>专题新闻</option>
        </select></label>
        <p id="sm-sec-err" class="sm-status err" hidden></p>
      </div>
      <div class="sm-modal-foot">
        <button type="button" class="priv-btn" data-close>取消</button>
        <button type="button" class="priv-btn priv-btn-primary" id="sm-sec-save">保存</button>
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

  const titleInput = backdrop.querySelector('#sm-sec-title');
  const partSelect = backdrop.querySelector('#sm-sec-part');
  const errEl = backdrop.querySelector('#sm-sec-err');
  const saveBtn = backdrop.querySelector('#sm-sec-save');

  titleInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      saveBtn.click();
    }
  });

  saveBtn.addEventListener('click', async () => {
    const title = titleInput.value.trim().slice(0, 30);
    const part = partSelect.value === 'special' ? 'special' : 'general';
    if (!title) {
      errEl.textContent = '请输入板块名称。';
      errEl.hidden = false;
      return;
    }
    if (sourcesState.sections.some((s) => s.title === title && (!isEdit || s.id !== existing.id))) {
      errEl.textContent = `板块「${title}」已存在。`;
      errEl.hidden = false;
      return;
    }

    let commitMessage = '';
    if (isEdit) {
      if (existing.title === title && existing.part === part) {
        closeSourceModal();
        return;
      }
      existing.title = title;
      existing.part = part;
      commitMessage = `chore(newspaper): update section ${existing.id}`;
    } else {
      const existingIds = new Set(sourcesState.sections.map((s) => s.id));
      const id = generateSectionId(title, part, existingIds);
      sourcesState.sections.push({ id, part, title });
      commitMessage = `chore(newspaper): add section ${id}`;
    }

    closeSourceModal();
    scheduleRemoteSave(ctx, commitMessage);
    await renderSourcesManager(ctx);
  });

  document.body.appendChild(backdrop);
  titleInput.focus();
}

export async function renderSourcesManager(ctx) {
  const { accessToken, signal, loading, bar, shell, feedback, view, isConcealed } = ctx;
  await ensureSourcesLoaded(accessToken, false, signal);
  if (signal?.aborted || isConcealed()) return;

  fabController?.abort();
  fabController = new AbortController();
  if (signal) {
    signal.addEventListener('abort', () => fabController?.abort(), { once: true, signal: fabController.signal });
  }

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
        <span class="sm-count">共 ${sections.length} 个板块 · ${allSources.length} 个消息源（已启用 ${enabledCount} 个）</span>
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
    <div class="sm-fab-wrap">
      <div id="sm-fab-menu" class="sm-fab-menu" role="menu" hidden>
        <button type="button" class="sm-fab-item" role="menuitem" data-fab-action="source">新增消息源</button>
        <button type="button" class="sm-fab-item" role="menuitem" data-fab-action="section">新增板块</button>
      </div>
      <button type="button" class="sm-fab" id="sm-add-btn" aria-label="新增" aria-expanded="false" aria-haspopup="menu" aria-controls="sm-fab-menu">+ 新增</button>
    </div>
  `;

  syncStatusEl(wrapper);
  const groupsEl = wrapper.querySelector('#sm-groups');

  function renderSourceGroups() {
    if (sections.length === 0) {
      groupsEl.innerHTML = '<div class="sm-group"><div class="sm-empty">暂无板块，请点击右下角「+ 新增」创建板块。</div></div>';
      return;
    }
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

      const realIdx = sections.indexOf(sec);
      const totalInSec = allSources.filter((s) => s.section === sec.id).length;
      const eId = esc(sec.id);
      const eTitle = esc(sec.title);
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
            <h3>${eTitle}</h3>
            ${secExBadge}
            <span class="sm-badge mute">${totalInSec} 个源</span>
          </div>
          <div class="sm-sec-ops">
            <button type="button" class="sm-mini-btn sm-move-btn" data-sec-move="${eId}" data-delta="-1" aria-label="上移板块 ${eTitle}" title="上移"${realIdx === 0 ? ' disabled' : ''}>↑</button>
            <button type="button" class="sm-mini-btn sm-move-btn" data-sec-move="${eId}" data-delta="1" aria-label="下移板块 ${eTitle}" title="下移"${realIdx === sections.length - 1 ? ' disabled' : ''}>↓</button>
            <button type="button" class="sm-mini-btn" data-sec-edit="${eId}" aria-label="编辑板块 ${eTitle}">编辑</button>
            <button type="button" class="sm-mini-btn danger${totalInSec > 0 ? ' is-blocked' : ''}" data-sec-del="${eId}" aria-label="删除板块 ${eTitle}">删除</button>
            <button type="button" class="sm-mini-btn" data-add-sec="${eId}">+ 消息源</button>
          </div>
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

  const fabWrap = wrapper.querySelector('.sm-fab-wrap');
  const fabBtn = wrapper.querySelector('#sm-add-btn');
  const fabMenu = wrapper.querySelector('#sm-fab-menu');

  function setFabOpen(open) {
    fabMenu.hidden = !open;
    fabBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
  }

  fabBtn.addEventListener('click', () => {
    setFabOpen(fabMenu.hidden);
  });

  fabMenu.addEventListener('click', (e) => {
    const item = e.target.closest('[data-fab-action]');
    if (!item) return;
    const action = item.dataset.fabAction;
    setFabOpen(false);
    if (action === 'source') {
      const defaultSec = filterSection.startsWith('part:') || filterSection === 'all' ? '' : filterSection;
      openSourceModal(ctx, null, defaultSec);
    } else if (action === 'section') {
      openSectionModal(ctx);
    }
  });

  document.addEventListener('click', (e) => {
    if (!fabMenu.hidden && !fabWrap.contains(e.target)) {
      setFabOpen(false);
    }
  }, { signal: fabController.signal });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !fabMenu.hidden) {
      setFabOpen(false);
      fabBtn.focus();
    }
  }, { signal: fabController.signal });

  wrapper.querySelector('#sm-filter-sec').addEventListener('change', (e) => { filterSection = e.target.value; renderSourceGroups(); });
  wrapper.querySelector('#sm-filter-kind').addEventListener('change', (e) => { filterKind = e.target.value; renderSourceGroups(); });
  wrapper.querySelector('#sm-filter-q').addEventListener('input', (e) => { filterQuery = e.target.value; renderSourceGroups(); });

  groupsEl.addEventListener('click', async (e) => {
    const moveBtn = e.target.closest('[data-sec-move]');
    if (moveBtn) {
      const secId = moveBtn.dataset.secMove;
      const delta = Number(moveBtn.dataset.delta);
      const secs = sourcesState.sections;
      const idx = secs.findIndex((s) => s.id === secId);
      const nextIdx = idx + delta;
      if (idx < 0 || nextIdx < 0 || nextIdx >= secs.length) return;
      [secs[idx], secs[nextIdx]] = [secs[nextIdx], secs[idx]];
      scheduleRemoteSave(ctx, 'chore(newspaper): reorder sections in sources.json');
      await renderSourcesManager(ctx);
      return;
    }

    const secEditId = e.target.closest('[data-sec-edit]')?.dataset.secEdit;
    if (secEditId) {
      const sec = sourcesState.sections.find((s) => s.id === secEditId);
      if (sec) openSectionModal(ctx, sec);
      return;
    }

    const secDelId = e.target.closest('[data-sec-del]')?.dataset.secDel;
    if (secDelId) {
      const sec = sourcesState.sections.find((s) => s.id === secDelId);
      if (!sec) return;
      const totalInSec = (sourcesState.sources || []).filter((s) => s.section === secDelId).length;
      if (totalInSec > 0) {
        showToast(`板块「${sec.title}」下仍有 ${totalInSec} 个消息源，请先移走或删除消息源后再删除该板块`, 'error');
        return;
      }
      if (!confirm(`确认删除板块「${sec.title}」？`)) return;
      sourcesState.sections = sourcesState.sections.filter((s) => s.id !== secDelId);
      if (filterSection === secDelId) filterSection = 'all';
      scheduleRemoteSave(ctx, `chore(newspaper): remove section ${secDelId}`);
      await renderSourcesManager(ctx);
      return;
    }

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

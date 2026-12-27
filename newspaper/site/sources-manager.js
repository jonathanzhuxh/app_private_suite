import { byId, esc, readStore, removeStore, writeStore } from '/shared/dom.js?v=32';
import { downloadJson, putRepoFile, readRepoFile } from '/shared/private-repo.js?v=32';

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

export function closeSourceModal() {
  modalController?.abort();
  modalController = null;
  byId('sm-modal-backdrop')?.remove();
}

export function resetSourcesState() {
  closeSourceModal();
  sourcesState = null;
  sourcesDirty = false;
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

async function loadRemoteSources(accessToken, signal) {
  if (!accessToken) return { version: 1, sections: [], sources: [] };
  const res = await readRepoFile('newspaper/sources.json', accessToken, {
    signal,
    cacheKey: SOURCES_CACHE_KEY,
    force: true,
  });
  return res.status === 'ready' ? JSON.parse(res.text) : { version: 1, sections: [], sources: [] };
}

export async function ensureSourcesLoaded(accessToken, forceRemote = false, signal) {
  if (!forceRemote && sourcesState) return sourcesState;
  if (!forceRemote) {
    try {
      const saved = readStore(SOURCES_STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed && Array.isArray(parsed.sources)) {
          sourcesState = parsed;
          sourcesDirty = true;
          return sourcesState;
        }
      }
    } catch { /* ignore broken localStorage */ }
  }
  sourcesState = await loadRemoteSources(accessToken, signal);
  sourcesDirty = false;
  return sourcesState;
}

function persistLocalSources() {
  sourcesDirty = true;
  writeStore(SOURCES_STORAGE_KEY, JSON.stringify(sourcesState));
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

  backdrop.querySelector('#sm-f-save').addEventListener('click', () => {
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
    if (isEdit) {
      Object.assign(existing, patch);
      if (filter_keywords.length) existing.filter_keywords = filter_keywords;
      else delete existing.filter_keywords;
      if (exclude_keywords.length) existing.exclude_keywords = exclude_keywords;
      else delete existing.exclude_keywords;
    } else {
      const slug = `${kind}_${section}_${Date.now().toString(36)}`;
      if (filter_keywords.length) patch.filter_keywords = filter_keywords;
      if (exclude_keywords.length) patch.exclude_keywords = exclude_keywords;
      sourcesState.sources.push({ id: slug, ...patch });
    }
    persistLocalSources();
    closeSourceModal();
    renderSourcesManager(ctx);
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
  const hasPendingSave = Boolean(sourcesDirty && accessToken);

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
        <div class="sm-actions">
          <button type="button" class="priv-btn${hasPendingSave ? '' : ' priv-btn-primary'}" id="sm-add-btn">+ 新增消息源</button>
          ${hasPendingSave ? '<button type="button" class="priv-btn priv-btn-primary" id="sm-save-remote-btn">保存到 meta_private</button>' : ''}
          <button type="button" class="priv-btn" id="sm-export-btn">导出 sources.json</button>
          ${sourcesDirty ? '<button type="button" class="priv-btn priv-btn-danger" id="sm-reset-btn">放弃本地修改</button>' : ''}
        </div>
      </div>
      <p id="sm-status" class="sm-status">${sourcesDirty ? '检测到未保存的本地修改：可点击「保存到 meta_private」直接写回仓库，或导出 JSON。' : ''}</p>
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
  `;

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
            <span class="sm-group-sub">${esc(sec.subtitle || '')}</span>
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

  wrapper.querySelector('#sm-add-btn').addEventListener('click', () => openSourceModal(ctx, null, filterSection.startsWith('part:') || filterSection === 'all' ? '' : filterSection));
  wrapper.querySelector('#sm-export-btn').addEventListener('click', () => downloadJson('sources.json', sourcesState));

  wrapper.querySelector('#sm-save-remote-btn')?.addEventListener('click', async () => {
    const saveBtn = wrapper.querySelector('#sm-save-remote-btn');
    const statusEl = wrapper.querySelector('#sm-status');
    if (!saveBtn || !accessToken) return;
    saveBtn.disabled = true;
    if (statusEl) {
      statusEl.textContent = '正在写回 meta_private/newspaper/sources.json…';
      statusEl.className = 'sm-status';
    }
    try {
      await putRepoFile(
        'newspaper/sources.json',
        JSON.stringify(sourcesState, null, 2) + '\n',
        'chore(newspaper): update sources.json from Private Suite',
        accessToken,
        { signal: ctx.getSignal?.() },
      );
      removeStore(SOURCES_STORAGE_KEY);
      removeStore(SOURCES_CACHE_KEY);
      sourcesDirty = false;
      if (isConcealed()) return;
      await renderSourcesManager(ctx);
      const nextStatus = view.querySelector('#sm-status');
      if (nextStatus) {
        nextStatus.textContent = '✓ 已保存到 meta_private/newspaper/sources.json。';
        nextStatus.className = 'sm-status';
      }
    } catch (err) {
      if (isConcealed()) return;
      saveBtn.disabled = false;
      if (statusEl) {
        statusEl.textContent = `保存失败：${err?.message || '请检查令牌写权限或网络后重试。'}`;
        statusEl.className = 'sm-status err';
      }
    }
  });

  wrapper.querySelector('#sm-reset-btn')?.addEventListener('click', async () => {
    if (!confirm('确定放弃所有未同步的本地修改，重新载入仓库中的 sources.json？')) return;
    removeStore(SOURCES_STORAGE_KEY);
    try {
      await ensureSourcesLoaded(accessToken, true, ctx.getSignal?.());
      if (!isConcealed()) renderSourcesManager(ctx);
    } catch {
      if (isConcealed()) return;
      const statusEl = wrapper.querySelector('#sm-status');
      if (statusEl) {
        statusEl.textContent = '无法重新载入仓库中的 sources.json，请稍后重试。';
        statusEl.className = 'sm-status err';
      }
    }
  });

  wrapper.querySelector('#sm-filter-sec').addEventListener('change', (e) => { filterSection = e.target.value; renderSourceGroups(); });
  wrapper.querySelector('#sm-filter-kind').addEventListener('change', (e) => { filterKind = e.target.value; renderSourceGroups(); });
  wrapper.querySelector('#sm-filter-q').addEventListener('input', (e) => { filterQuery = e.target.value; renderSourceGroups(); });

  groupsEl.addEventListener('click', (e) => {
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
        persistLocalSources();
        renderSourcesManager(ctx);
      }
    }
  });

  groupsEl.addEventListener('change', (e) => {
    const toggleId = e.target.dataset?.toggle;
    if (!toggleId) return;
    const target = sourcesState.sources.find((s) => s.id === toggleId);
    if (target) {
      target.enabled = e.target.checked;
      persistLocalSources();
      renderSourcesManager(ctx);
    }
  });

  view.replaceChildren(wrapper);
}

import { byId, el, svgEl, writeJsonStore } from '/frame/dom.js?v=39';
import { bootModule } from '/frame/module-boot.js?v=39';
import { downloadJson, putRepoFile, readRepoFile } from '/frame/private-repo.js?v=39';
import {
  SORT_OPTIONS, UNGROUPED_VALUE, UPDATE_FILTER_OPTIONS,
  computeStats, createEmptyRegistry, filterItems, getGroupNames, normalizeRegistry,
  serializeRegistry, sortItems,
} from './model.js?v=39';
import { buildSelectOptions, closeModal, openDomainModal, openItemModal } from './modals.js?v=39';

const REGISTRY_PATH = 'modules/accounts/registry.json';
const CACHE_KEY = 'jz:private:accounts-registry-v1';

const bar = byId('project-bar');
const subnav = byId('accounts-subnav');
const view = byId('project-view');
const loading = byId('project-loading');
const feedback = byId('project-state');
const refreshBtn = byId('refresh-btn');

let authorized = false;
let concealed = false;
let accessToken = '';
let bootCtx = null;

let registry = createEmptyRegistry();
let registrySha = '';
let registryExists = false;
let statusMessage = '';
let statusTone = '';
let statusAction = null;

let activeTab = 'ledger';
let filterQuery = '';
let updatedFilter = 'all';
let groupFilter = 'all';
let sortBy = 'updated-asc';

function conceal() {
  closeModal();
  authorized = false;
  concealed = true;
  accessToken = '';
  activeTab = 'ledger';
  registry = createEmptyRegistry();
  registrySha = '';
  registryExists = false;
  statusMessage = '';
  statusTone = '';
  statusAction = null;
  bar.hidden = true;
  if (subnav) subnav.hidden = true;
  view.hidden = true;
  loading.hidden = false;
  feedback.replaceChildren();
  view.replaceChildren();
}

function setStatus(message = '', tone = '', action = null) {
  statusMessage = message;
  statusTone = tone;
  statusAction = action;
  const statusEl = view.querySelector('#acc-status');
  if (!statusEl) return;
  statusEl.replaceChildren();
  if (tone) statusEl.dataset.tone = tone;
  else delete statusEl.dataset.tone;
  if (!message) return;
  statusEl.append(document.createTextNode(message));
  if (action?.label) {
    if (action.href) {
      const link = document.createElement('a');
      link.href = action.href;
      link.textContent = action.label;
      statusEl.append(link);
    } else if (typeof action.onClick === 'function') {
      const btn = el('button', 'priv-btn priv-btn-sm', action.label);
      btn.type = 'button';
      btn.addEventListener('click', action.onClick);
      statusEl.append(btn);
    }
  }
}

async function fetchRegistryFromRemote(force = false, signal) {
  if (!accessToken) return { status: 'missing-token' };
  const res = await readRepoFile(REGISTRY_PATH, accessToken, {
    signal,
    cacheKey: CACHE_KEY,
    force,
  });
  if (res.status === 'ready') {
    registry = normalizeRegistry(JSON.parse(res.text));
    registrySha = res.sha || '';
    registryExists = true;
    return { status: 'ready' };
  }
  if (res.status === 'not-found') {
    registry = createEmptyRegistry();
    registrySha = '';
    registryExists = false;
    return { status: 'not-found' };
  }
  return res;
}

async function saveRegistryToRemote(nextData, commitMessage, signal) {
  if (!accessToken) {
    const err = new Error('尚未配置统一回写令牌。');
    err.code = 'missing-token';
    throw err;
  }
  const payloadObj = serializeRegistry({
    ...nextData,
    updatedAt: new Date().toISOString(),
  });
  const payloadText = JSON.stringify(payloadObj, null, 2) + '\n';

  let putRes;
  try {
    putRes = await putRepoFile(
      REGISTRY_PATH,
      payloadText,
      commitMessage,
      accessToken,
      {
        signal,
        sha: registryExists && registrySha ? registrySha : undefined,
      },
    );
  } catch (err) {
    if (err?.name === 'AbortError') throw err;
    if (err?.httpStatus === 409 || err?.httpStatus === 422 || /conflict|does not match|sha/i.test(err?.message || '')) {
      const conflictErr = new Error('云端台账已被其他设备修改（SHA 冲突），请先同步云端最新数据后再试。');
      conflictErr.code = 'conflict';
      throw conflictErr;
    }
    if (err?.httpStatus === 401 || err?.httpStatus === 403) {
      const authErr = new Error('GitHub 令牌无效、已过期或缺少 meta_private 写权限。');
      authErr.code = 'auth-error';
      throw authErr;
    }
    throw err;
  }

  const nextSha = putRes?.content?.sha || putRes?.sha || registrySha;
  registry = payloadObj;
  registrySha = nextSha;
  registryExists = true;
  writeJsonStore(CACHE_KEY, { sha: nextSha || '', etag: '', text: payloadText, updatedAt: Date.now() });
}

function makeEditIcon() {
  const svg = svgEl('svg', {
    viewBox: '0 0 24 24',
    width: '16',
    height: '16',
    fill: 'none',
    stroke: 'currentColor',
    'stroke-width': '1.8',
    'stroke-linecap': 'round',
    'stroke-linejoin': 'round',
    'aria-hidden': 'true',
  });
  svg.append(
    svgEl('path', { d: 'M12 20h9' }),
    svgEl('path', { d: 'M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z' }),
  );
  return svg;
}

function makeSearchIcon() {
  const svg = svgEl('svg', {
    class: 'search-icon',
    viewBox: '0 0 24 24',
    width: '15',
    height: '15',
    fill: 'none',
    stroke: 'currentColor',
    'stroke-width': '2',
    'stroke-linecap': 'round',
    'stroke-linejoin': 'round',
    'aria-hidden': 'true',
  });
  svg.append(
    svgEl('circle', { cx: '11', cy: '11', r: '7' }),
    svgEl('path', { d: 'm20 20-3.5-3.5' }),
  );
  return svg;
}

function renderItemRow(item, { showGroup = true } = {}) {
  const row = el('article', 'acc-row');

  const serviceCell = el('div', 'acc-cell-service');
  const serviceTop = el('div', 'acc-service-top');
  serviceTop.append(el('span', 'acc-service-name', item.service));
  if (showGroup && item.group) {
    serviceTop.append(el('span', 'acc-group-tag', item.group));
  }
  serviceCell.append(serviceTop);

  const usernameCell = el('div', 'acc-cell-username');
  if (item.username) {
    usernameCell.append(el('span', 'acc-username-text', item.username));
  } else {
    usernameCell.append(el('span', 'acc-placeholder', '—'));
  }

  const emailCell = el('div', 'acc-cell-email');
  if (item.email) {
    emailCell.append(el('div', 'acc-email-text', item.email));
  } else {
    emailCell.append(el('div', 'acc-email-empty', '未填写邮箱'));
  }
  if (item.nativeEmail) {
    emailCell.append(el('div', 'acc-native-line', `原生：${item.nativeEmail}`));
  }

  const statusCell = el('div', 'acc-cell-status');
  if (item.passwordUpdatedAt) {
    statusCell.append(el('span', 'acc-badge status-done acc-date-badge', item.passwordUpdatedAt));
  } else {
    statusCell.append(el('span', 'acc-badge status-todo', '未更新'));
  }

  const opsCell = el('div', 'acc-cell-ops');
  const editBtn = el('button', 'acc-row-icon');
  editBtn.type = 'button';
  editBtn.title = `编辑 ${item.service}`;
  editBtn.setAttribute('aria-label', `编辑 ${item.service}`);
  editBtn.append(makeEditIcon());
  editBtn.addEventListener('click', () => launchItemModal(item));
  opsCell.append(editBtn);

  row.append(serviceCell, usernameCell, emailCell, statusCell, opsCell);
  return row;
}

function renderListContent(listHost, countEl) {
  const filtered = sortItems(
    filterItems(registry.items, {
      query: filterQuery,
      updatedFilter,
      groupFilter,
    }),
    sortBy,
  );
  if (countEl) {
    countEl.textContent = filtered.length === registry.items.length
      ? `共 ${registry.items.length} 条`
      : `显示 ${filtered.length} / ${registry.items.length} 条`;
  }
  listHost.replaceChildren();

  if (filtered.length === 0) {
    const empty = el('div', 'acc-empty');
    if (registry.items.length === 0) {
      empty.append(el('p', '', '台账中暂无账号记录。点击上方「+ 新增」开始梳理。'));
      const addBtn = el('button', 'priv-btn', '+ 新增首个账号');
      addBtn.type = 'button';
      addBtn.addEventListener('click', () => launchItemModal(null));
      empty.append(addBtn);
    } else {
      empty.append(el('p', '', '当前筛选条件下没有匹配的账号记录。'));
      const resetBtn = el('button', 'priv-btn', '清空筛选条件');
      resetBtn.type = 'button';
      resetBtn.addEventListener('click', () => {
        filterQuery = '';
        updatedFilter = 'all';
        groupFilter = 'all';
        renderApp();
      });
      empty.append(resetBtn);
    }
    listHost.append(empty);
    return;
  }

  const frag = document.createDocumentFragment();
  if (sortBy === 'group' && groupFilter === 'all') {
    let lastGroup = null;
    const counts = new Map();
    for (const item of filtered) {
      const label = item.group || '未分组';
      counts.set(label, (counts.get(label) || 0) + 1);
    }
    for (const item of filtered) {
      const label = item.group || '未分组';
      if (label !== lastGroup) {
        const heading = el('div', 'acc-group-head');
        heading.append(el('span', 'acc-group-title', label), el('span', 'acc-group-count', String(counts.get(label) || 0)));
        frag.append(heading);
        lastGroup = label;
      }
      frag.append(renderItemRow(item, { showGroup: false }));
    }
  } else {
    for (const item of filtered) frag.append(renderItemRow(item, { showGroup: groupFilter === 'all' }));
  }
  listHost.append(frag);
}

function syncSubnav() {
  if (!subnav) return;
  subnav.hidden = false;
  let activeBtn = null;
  for (const btn of subnav.querySelectorAll('button[data-tab]')) {
    const active = btn.dataset.tab === activeTab;
    btn.classList.toggle('active', active);
    btn.setAttribute('aria-pressed', active ? 'true' : 'false');
    if (active) activeBtn = btn;
  }
  if (activeBtn && window.innerWidth <= 820) {
    activeBtn.scrollIntoView({ inline: 'center', block: 'nearest', behavior: 'smooth' });
  }
}

function makeKpiCard(label, value, valueClass = '') {
  const card = el('article', 'priv-kpi-card');
  card.append(
    el('span', 'priv-kpi-label', label),
    el('strong', `priv-kpi-value${valueClass ? ` ${valueClass}` : ''}`, String(value)),
  );
  return card;
}

function renderSettingsTab(frag, stats) {
  const grid = el('section', 'acc-settings-grid');
  grid.setAttribute('aria-label', '域名与备份');

  const domainCard = el('article', 'acc-settings-card');
  const domainPreview = el('span', 'acc-domain-preview', `*@${registry.defaultDomain}`);
  const domainBtn = el('button', 'priv-btn priv-btn-primary', '修改默认域名');
  domainBtn.type = 'button';
  domainBtn.addEventListener('click', launchDomainModal);
  domainCard.append(
    el('h2', '', '默认私有域名'),
    domainPreview,
    el('p', 'acc-settings-desc', '用于一键生成 *@域名 邮箱；修改仅更新默认模板域名，不会自动改写已有账号记录。'),
    domainBtn,
  );

  const exportCard = el('article', 'acc-settings-card');
  const exportBtn = el('button', 'priv-btn', '导出 JSON 备份');
  exportBtn.type = 'button';
  exportBtn.addEventListener('click', () => {
    const stamp = new Date().toISOString().slice(0, 10);
    downloadJson(`accounts-registry-${stamp}.json`, serializeRegistry(registry));
    setStatus('✓ 已导出 JSON 备份文件。', 'ok');
  });
  exportCard.append(
    el('h2', '', '台账备份导出'),
    el('p', 'acc-settings-desc', `当前共 ${stats.total} 条账号记录（已更新 ${stats.updated} 条，未标记 ${stats.pending} 条）。可随时导出完整 JSON 备份到本地。`),
    exportBtn,
  );

  grid.append(domainCard, exportCard);
  frag.append(grid);
}

function renderApp() {
  if (concealed || !authorized) return;
  loading.hidden = true;
  bar.hidden = false;
  syncSubnav();
  view.hidden = false;
  feedback.replaceChildren();

  const stats = computeStats(registry.items);
  const groupNames = getGroupNames(registry.items);
  if (groupFilter !== 'all' && groupFilter !== UNGROUPED_VALUE && !groupNames.includes(groupFilter)) {
    groupFilter = 'all';
  }
  const frag = document.createDocumentFragment();

  const statusEl = el('p', 'acc-status');
  statusEl.id = 'acc-status';
  statusEl.setAttribute('role', 'status');
  frag.append(statusEl);

  if (activeTab === 'settings') {
    renderSettingsTab(frag, stats);
    view.replaceChildren(frag);
    setStatus(statusMessage, statusTone, statusAction);
    return;
  }

  /* Bar 3: Search */
  const searchBar = el('section', 'priv-filter-bar');
  searchBar.setAttribute('aria-label', '搜索台账');
  const searchBox = el('label', 'priv-search-box');
  const searchInput = document.createElement('input');
  searchInput.type = 'search';
  searchInput.placeholder = '搜索服务、用户名、邮箱或分组…';
  searchInput.setAttribute('aria-label', '搜索账号台账');
  searchInput.value = filterQuery;
  searchBox.append(makeSearchIcon(), searchInput);
  searchBar.append(searchBox);
  frag.append(searchBar);

  /* Bar 4: 3 Compact KPI Cards */
  const kpiGrid = el('section', 'priv-kpi-grid priv-kpi-grid-compact');
  kpiGrid.setAttribute('aria-label', '台账统计');
  kpiGrid.append(
    makeKpiCard('账号总数', stats.total),
    makeKpiCard('已更新', stats.updated, stats.updated > 0 ? 'is-success' : ''),
    makeKpiCard('未标记', stats.pending, stats.pending > 0 ? 'is-warning' : ''),
  );
  frag.append(kpiGrid);

  /* Filters below KPI Cards */
  const filters = el('section', 'priv-filter-bar');
  filters.setAttribute('aria-label', '筛选台账');
  const filterGroup = el('div', 'priv-filter-group');

  const groupSelect = document.createElement('select');
  groupSelect.className = 'priv-select';
  groupSelect.setAttribute('aria-label', '按分组筛选');
  const groupOpts = [
    ...groupNames.map((name) => ({ value: name, label: name })),
    { value: UNGROUPED_VALUE, label: '未分组' },
  ];
  groupSelect.append(buildSelectOptions(groupOpts, groupFilter, '全部分组'));

  const updateFilterSelect = document.createElement('select');
  updateFilterSelect.className = 'priv-select';
  updateFilterSelect.setAttribute('aria-label', '按更新状态筛选');
  updateFilterSelect.append(buildSelectOptions(UPDATE_FILTER_OPTIONS, updatedFilter));

  const sortSelect = document.createElement('select');
  sortSelect.className = 'priv-select';
  sortSelect.setAttribute('aria-label', '排序方式');
  sortSelect.append(buildSelectOptions(SORT_OPTIONS, sortBy));

  filterGroup.append(groupSelect, updateFilterSelect, sortSelect);
  filters.append(filterGroup);
  frag.append(filters);

  /* List Section Toolbar (+ 新增) & List Card */
  const listHead = el('div', 'acc-list-head');
  const countEl = el('span', 'acc-list-count');

  const addBtn = el('button', 'priv-btn priv-btn-primary', '+ 新增');
  addBtn.type = 'button';
  addBtn.addEventListener('click', () => launchItemModal(null));
  listHead.append(countEl, addBtn);
  frag.append(listHead);

  const listCard = el('section', 'acc-list-card');
  const tableHead = el('div', 'acc-table-head');
  tableHead.setAttribute('aria-hidden', 'true');
  tableHead.append(
    el('span', '', '服务'),
    el('span', '', '用户名'),
    el('span', '', '登录邮箱'),
    el('span', 'acc-col-right', '更新日期'),
    el('span', '', ''),
  );
  const listHost = el('div', 'acc-list');
  listCard.append(tableHead, listHost);
  frag.append(listCard);

  view.replaceChildren(frag);
  setStatus(statusMessage, statusTone, statusAction);
  renderListContent(listHost, countEl);

  searchInput.addEventListener('input', (e) => {
    filterQuery = e.target.value;
    renderListContent(listHost, countEl);
  });
  groupSelect.addEventListener('change', (e) => {
    groupFilter = e.target.value;
    renderListContent(listHost, countEl);
  });
  updateFilterSelect.addEventListener('change', (e) => {
    updatedFilter = e.target.value;
    renderListContent(listHost, countEl);
  });
  sortSelect.addEventListener('change', (e) => {
    sortBy = e.target.value;
    renderListContent(listHost, countEl);
  });
}

function launchDomainModal() {
  openDomainModal({
    defaultDomain: registry.defaultDomain,
    onSyncBaseline: () => refreshFromRemote(false),
    onSave: async (normalized, signal) => {
      await saveRegistryToRemote(
        { ...registry, defaultDomain: normalized },
        `chore(accounts): set defaultDomain to ${normalized}`,
        signal,
      );
      if (concealed || !authorized) return;
      closeModal();
      setStatus(`✓ 默认域名已更新为 *@${normalized}。`, 'ok');
      renderApp();
    },
  });
}

function launchItemModal(existing = null) {
  openItemModal({
    existing,
    defaultDomain: registry.defaultDomain,
    existingGroups: getGroupNames(registry.items),
    getRegistryCount: () => registry.items.length,
    onSyncBaseline: () => refreshFromRemote(false),
    onSave: async (nextItem, isEdit, signal) => {
      const nextItems = isEdit
        ? registry.items.map((item) => (item.id === existing.id ? nextItem : item))
        : [...registry.items, nextItem];
      await saveRegistryToRemote(
        { ...registry, items: nextItems },
        isEdit
          ? `chore(accounts): update ${nextItem.id} in registry.json`
          : `chore(accounts): add ${nextItem.id} to registry.json`,
        signal,
      );
      if (concealed || !authorized) return;
      closeModal();
      setStatus(`✓ 已保存「${nextItem.service}」。`, 'ok');
      renderApp();
    },
    onDelete: async (item, signal) => {
      if (!confirm(`确定删除「${item.service}」？`)) {
        throw new Error('');
      }
      const nextData = {
        ...registry,
        items: registry.items.filter((entry) => entry.id !== item.id),
      };
      await saveRegistryToRemote(
        nextData,
        `chore(accounts): remove ${item.id} from registry.json`,
        signal,
      );
      if (concealed || !authorized) return;
      closeModal();
      setStatus(`✓ 已删除「${item.service}」。`, 'ok');
      renderApp();
    },
  });
}

async function refreshFromRemote(rerender = true) {
  if (!accessToken) {
    location.reload();
    return;
  }
  const setRefreshState = bootCtx?.setRefreshState;
  setRefreshState?.('syncing', '正在同步 meta_private/modules/accounts/registry.json…');
  try {
    const res = await fetchRegistryFromRemote(true, bootCtx?.getSignal());
    if (concealed || !authorized) return;
    if (res.status === 'ready') {
      setRefreshState?.('ok', 'Accounts 已同步 · 点击刷新');
      if (rerender) {
        setStatus('✓ 已同步云端最新台账数据。', 'ok');
        renderApp();
      }
      return;
    }
    if (res.status === 'not-found') {
      setRefreshState?.('idle', 'meta_private/modules/accounts/registry.json 尚未创建');
      if (rerender) {
        setStatus('meta_private 中尚未创建 modules/accounts/registry.json，新增账号并保存后将自动创建。', '');
        renderApp();
      }
      return;
    }
    setRefreshState?.('error', '同步失败（点击重试）');
    if (rerender) {
      if (res.status === 'auth-error') {
        setStatus('GitHub 令牌无效、已过期或缺少 meta_private 权限。', 'error', {
          label: '前往系统设置更新令牌',
          href: '/modules/settings/?tab=sync',
        });
      } else {
        setStatus('暂时无法同步云端台账，请检查网络后重试。', 'error');
      }
    }
  } catch (err) {
    if (concealed || err?.name === 'AbortError') return;
    setRefreshState?.('error', '同步失败（点击重试）');
    if (rerender) setStatus('同步失败，请稍后重试。', 'error');
  }
}

subnav?.addEventListener('click', (event) => {
  const btn = event.target.closest('button[data-tab]');
  if (!btn || !authorized || concealed) return;
  const nextTab = btn.dataset.tab;
  if (!['ledger', 'settings'].includes(nextTab) || nextTab === activeTab) return;
  activeTab = nextTab;
  renderApp();
  window.scrollTo(0, 0);
});

refreshBtn?.addEventListener('click', () => refreshFromRemote(true));

bootModule({
  route: 'accounts',
  els: { bar, view, loading, feedback, refreshBtn, extraHide: subnav },
  onConceal: conceal,
  async onReady(ctx) {
    bootCtx = ctx;
    accessToken = ctx.accessToken;
    try {
      const res = await fetchRegistryFromRemote(false, ctx.signal);
      if (ctx.isConcealed()) return;
      if (res.status === 'auth-error') {
        ctx.fail('GitHub 令牌无效、已过期或缺少 meta_private 读取权限。请前往系统设置更新令牌。', {
          linkHref: '/modules/settings/?tab=sync',
          linkText: '前往系统设置更新令牌',
        });
        return;
      }
      if (res.status === 'network-error') {
        ctx.fail('暂时无法读取 Accounts 台账数据，请检查网络后刷新重试。');
        return;
      }
      if (res.status === 'not-found') {
        statusMessage = 'meta_private 中尚未创建 modules/accounts/registry.json，新增记录并保存后将自动生成。';
        statusTone = '';
      }
    } catch (err) {
      if (!ctx.isConcealed() && err?.name !== 'AbortError') {
        ctx.fail('暂时无法读取 Accounts 台账数据，请刷新后重试。');
      }
      return;
    }
    authorized = true;
    ctx.setRefreshState('ok', registryExists ? 'Accounts 已同步 · 点击刷新' : '尚未初始化 · 点击检查');
    renderApp();
  },
});

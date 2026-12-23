import { accessPath } from '/shared/routes.js?v=3';
import {
  clearPrivateRepoCaches, downloadJson, loadPrivateAccess, putRepoFile, readRepoFile,
} from '/shared/private-repo.js?v=2';
import { clearSession, readSession } from '/shared/session.js?v=1';
import { verifyContentKey } from '/shared/vault.js?v=1';
import { readLocalVault, readPublishedVault } from '/shared/vault-store.js?v=1';
import {
  SORT_OPTIONS, TWO_FACTOR_MAP, UNGROUPED_VALUE, UPDATE_FILTER_OPTIONS,
  computeStats, createEmptyRegistry, filterItems, getGroupNames, normalizeRegistry,
  serializeRegistry, sortItems,
} from './model.js?v=5';
import { buildSelectOptions, closeModal, openDomainModal, openItemModal } from './modals.js?v=5';

const ROUTE_SLUG = 'accounts';
const REGISTRY_PATH = 'accounts/registry.json';
const CACHE_KEY = 'jz:private:accounts-registry-v1';

const bar = document.getElementById('project-bar');
const view = document.getElementById('project-view');
const loading = document.getElementById('project-loading');
const feedback = document.getElementById('project-state');
const refreshBtn = document.getElementById('refresh-btn');
const lockBtn = document.getElementById('lock-btn');

let authorized = false;
let concealed = false;
let accessToken = '';
let controller = null;
let expiryTimer = null;
let sessionExpiry = 0;

let registry = createEmptyRegistry();
let registrySha = '';
let registryExists = false;
let statusMessage = '';
let statusTone = '';
let statusAction = null;

let filterQuery = '';
let updatedFilter = 'all';
let groupFilter = 'all';
let sortBy = 'updated-asc';

if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
  navigator.serviceWorker.register('/sw.js', { scope: '/' }).catch(() => {});
}

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

async function verify(key) {
  const local = readLocalVault();
  if (local && await verifyContentKey(local.vault, key)) return true;
  const published = await readPublishedVault();
  return Boolean(published && await verifyContentKey(published, key));
}

function setRefreshState(state, title) {
  if (!refreshBtn) return;
  refreshBtn.dataset.state = state;
  if (state === 'syncing') refreshBtn.setAttribute('aria-busy', 'true');
  else refreshBtn.removeAttribute('aria-busy');
  refreshBtn.title = title;
  refreshBtn.setAttribute('aria-label', title);
}

function fail(message, { linkHref = '', linkText = '' } = {}) {
  loading.hidden = true;
  bar.hidden = true;
  view.hidden = true;
  feedback.replaceChildren(document.createTextNode(message));
  if (linkHref && linkText) {
    const link = document.createElement('a');
    link.href = linkHref;
    link.textContent = linkText;
    feedback.append(document.createTextNode(' '), link);
  }
}

function conceal() {
  clearTimeout(expiryTimer);
  controller?.abort();
  closeModal();
  authorized = false;
  concealed = true;
  accessToken = '';
  registry = createEmptyRegistry();
  registrySha = '';
  registryExists = false;
  statusMessage = '';
  statusTone = '';
  statusAction = null;
  bar.hidden = true;
  view.hidden = true;
  loading.hidden = false;
  feedback.replaceChildren();
  view.replaceChildren();
}

function lock() {
  clearSession();
  clearPrivateRepoCaches();
  conceal();
  location.replace(accessPath(ROUTE_SLUG));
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
      const btn = el('button', 'acc-btn small', action.label);
      btn.type = 'button';
      btn.addEventListener('click', action.onClick);
      statusEl.append(btn);
    }
  }
}

function updateCacheStore(sha, text) {
  try {
    localStorage.setItem(CACHE_KEY, JSON.stringify({
      sha: sha || '',
      etag: '',
      text,
      updatedAt: Date.now(),
    }));
  } catch {
    // Ignore storage quota errors.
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
  updateCacheStore(nextSha, payloadText);
}

const SVG_NS = 'http://www.w3.org/2000/svg';

function makeSvgIcon(type) {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', '16');
  svg.setAttribute('height', '16');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '1.8');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');

  if (type === 'copy') {
    const rect = document.createElementNS(SVG_NS, 'rect');
    rect.setAttribute('x', '9');
    rect.setAttribute('y', '9');
    rect.setAttribute('width', '13');
    rect.setAttribute('height', '13');
    rect.setAttribute('rx', '2');
    const path = document.createElementNS(SVG_NS, 'path');
    path.setAttribute('d', 'M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1');
    svg.append(rect, path);
  } else if (type === 'check') {
    const path = document.createElementNS(SVG_NS, 'path');
    path.setAttribute('d', 'm5 12 5 5L20 7');
    svg.append(path);
  } else if (type === 'edit') {
    const path1 = document.createElementNS(SVG_NS, 'path');
    path1.setAttribute('d', 'M12 20h9');
    const path2 = document.createElementNS(SVG_NS, 'path');
    path2.setAttribute('d', 'M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z');
    svg.append(path1, path2);
  }
  return svg;
}

async function copyEmail(email, button) {
  if (!email) return;
  let copied = false;
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(email);
      copied = true;
    }
  } catch {
    copied = false;
  }
  if (!copied) {
    const ta = document.createElement('textarea');
    ta.value = email;
    ta.setAttribute('readonly', '');
    ta.className = 'acc-sr-copy';
    document.body.append(ta);
    ta.select();
    try {
      copied = document.execCommand('copy');
    } catch {
      copied = false;
    }
    ta.remove();
  }
  if (copied && button) {
    button.dataset.copied = 'true';
    button.setAttribute('aria-label', '已复制邮箱');
    button.title = '已复制';
    button.replaceChildren(makeSvgIcon('check'));
    setTimeout(() => {
      if (button.isConnected) {
        delete button.dataset.copied;
        button.setAttribute('aria-label', `复制邮箱 ${email}`);
        button.title = '复制邮箱';
        button.replaceChildren(makeSvgIcon('copy'));
      }
    }, 1500);
  }
}

function formatTwoFactorShort(value) {
  if (!value || value === 'none') return '未开';
  if (value === 'totp') return 'TOTP';
  return TWO_FACTOR_MAP.get(value) || value;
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
  const emailLine = el('div', 'acc-email-line');
  if (item.email) {
    emailLine.append(el('span', 'acc-email-text', item.email));
    const copyBtn = el('button', 'acc-row-icon');
    copyBtn.type = 'button';
    copyBtn.title = '复制邮箱';
    copyBtn.setAttribute('aria-label', `复制邮箱 ${item.email}`);
    copyBtn.append(makeSvgIcon('copy'));
    copyBtn.addEventListener('click', () => copyEmail(item.email, copyBtn));
    emailLine.append(copyBtn);
  } else {
    emailLine.append(el('span', 'acc-email-empty', '未填写邮箱'));
  }
  emailCell.append(emailLine);
  if (item.nativeEmail) {
    emailCell.append(el('div', 'acc-native-line', `原生：${item.nativeEmail}`));
  }

  const twoFaCell = el('div', 'acc-cell-2fa');
  const twoFaText = formatTwoFactorShort(item.twoFactor);
  twoFaCell.append(el('span', item.twoFactor && item.twoFactor !== 'none' ? 'acc-2fa-text' : 'acc-placeholder', twoFaText));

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
  editBtn.append(makeSvgIcon('edit'));
  editBtn.addEventListener('click', () => launchItemModal(item));
  opsCell.append(editBtn);

  row.append(serviceCell, usernameCell, emailCell, twoFaCell, statusCell, opsCell);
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
      const addBtn = el('button', 'acc-btn primary', '+ 新增首个账号');
      addBtn.type = 'button';
      addBtn.addEventListener('click', () => launchItemModal(null));
      empty.append(addBtn);
    } else {
      empty.append(el('p', '', '当前筛选条件下没有匹配的账号记录。'));
      const resetBtn = el('button', 'acc-btn', '清空筛选条件');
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

function renderApp() {
  if (concealed || !authorized) return;
  loading.hidden = true;
  bar.hidden = false;
  view.hidden = false;
  feedback.replaceChildren();

  const stats = computeStats(registry.items);
  const groupNames = getGroupNames(registry.items);
  if (groupFilter !== 'all' && groupFilter !== UNGROUPED_VALUE && !groupNames.includes(groupFilter)) {
    groupFilter = 'all';
  }
  const frag = document.createDocumentFragment();

  const topbar = el('section', 'acc-topbar');
  topbar.setAttribute('aria-label', '概览与操作');

  const summary = el('div', 'acc-summary');
  const statsLine = el('div', 'acc-stats-line');
  const addStat = (num, label) => {
    const item = el('span', 'acc-stat-item');
    item.append(el('strong', '', String(num)), document.createTextNode(` ${label}`));
    return item;
  };
  statsLine.append(
    addStat(stats.total, '账号'),
    el('span', 'acc-dot', '·'),
    addStat(stats.updated, '已更新'),
    el('span', 'acc-dot', '·'),
    addStat(stats.pending, '未标记'),
  );

  const domainBtn = el('button', 'acc-domain-btn', `*@${registry.defaultDomain}`);
  domainBtn.type = 'button';
  domainBtn.title = '点击修改默认私有域名';
  domainBtn.addEventListener('click', launchDomainModal);

  summary.append(statsLine, domainBtn);

  const addBtn = el('button', 'acc-btn primary', '+ 新增');
  addBtn.type = 'button';
  addBtn.addEventListener('click', () => launchItemModal(null));

  topbar.append(summary, addBtn);
  frag.append(topbar);

  const statusEl = el('p', 'acc-status');
  statusEl.id = 'acc-status';
  statusEl.setAttribute('role', 'status');
  frag.append(statusEl);

  const filters = el('section', 'acc-filters');
  filters.setAttribute('aria-label', '筛选台账');

  const searchInput = document.createElement('input');
  searchInput.type = 'search';
  searchInput.placeholder = '搜索服务、用户名、邮箱或分组…';
  searchInput.setAttribute('aria-label', '搜索账号台账');
  searchInput.value = filterQuery;

  const groupSelect = document.createElement('select');
  groupSelect.setAttribute('aria-label', '按分组筛选');
  const groupOpts = [
    ...groupNames.map((name) => ({ value: name, label: name })),
    { value: UNGROUPED_VALUE, label: '未分组' },
  ];
  groupSelect.append(buildSelectOptions(groupOpts, groupFilter, '全部分组'));

  const updateFilterSelect = document.createElement('select');
  updateFilterSelect.setAttribute('aria-label', '按更新状态筛选');
  updateFilterSelect.append(buildSelectOptions(UPDATE_FILTER_OPTIONS, updatedFilter));

  const sortSelect = document.createElement('select');
  sortSelect.setAttribute('aria-label', '排序方式');
  sortSelect.append(buildSelectOptions(SORT_OPTIONS, sortBy));

  filters.append(searchInput, groupSelect, updateFilterSelect, sortSelect);
  frag.append(filters);

  const listCard = el('section', 'acc-list-card');
  const tableHead = el('div', 'acc-table-head');
  tableHead.setAttribute('aria-hidden', 'true');
  tableHead.append(
    el('span', '', '服务'),
    el('span', '', '用户名'),
    el('span', '', '登录邮箱'),
    el('span', '', '2FA'),
    el('span', 'acc-col-right', '更新日期'),
    el('span', '', ''),
  );
  const listHost = el('div', 'acc-list');
  listCard.append(tableHead, listHost);
  frag.append(listCard);

  const footer = el('footer', 'acc-footer');
  const countEl = el('span', 'acc-list-count');
  const exportBtn = el('button', 'acc-link-btn', '导出备份');
  exportBtn.type = 'button';
  exportBtn.addEventListener('click', () => {
    const stamp = new Date().toISOString().slice(0, 10);
    downloadJson(`accounts-registry-${stamp}.json`, serializeRegistry(registry));
    setStatus('✓ 已导出 JSON 备份文件。', 'ok');
  });
  footer.append(countEl, exportBtn);
  frag.append(footer);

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
  setRefreshState('syncing', '正在同步 meta_private/accounts/registry.json…');
  try {
    const res = await fetchRegistryFromRemote(true, controller?.signal);
    if (concealed || !authorized) return;
    if (res.status === 'ready') {
      setRefreshState('ok', 'Accounts 已同步 · 点击刷新');
      if (rerender) {
        setStatus('✓ 已同步云端最新台账数据。', 'ok');
        renderApp();
      }
      return;
    }
    if (res.status === 'not-found') {
      setRefreshState('idle', 'meta_private/accounts/registry.json 尚未创建');
      if (rerender) {
        setStatus('meta_private 中尚未创建 accounts/registry.json，新增账号并保存后将自动创建。', '');
        renderApp();
      }
      return;
    }
    setRefreshState('error', '同步失败（点击重试）');
    if (rerender) {
      if (res.status === 'auth-error') {
        setStatus('GitHub 令牌无效、已过期或缺少 meta_private 权限。', 'error', {
          label: '前往系统设置更新令牌',
          href: '/settings/?tab=sync',
        });
      } else {
        setStatus('暂时无法同步云端台账，请检查网络后重试。', 'error');
      }
    }
  } catch (err) {
    if (concealed || err?.name === 'AbortError') return;
    setRefreshState('error', '同步失败（点击重试）');
    if (rerender) setStatus('同步失败，请稍后重试。', 'error');
  }
}

refreshBtn?.addEventListener('click', () => refreshFromRemote(true));
lockBtn?.addEventListener('click', lock);

window.addEventListener('pagehide', conceal);
window.addEventListener('pageshow', (event) => {
  if (event.persisted) location.reload();
});

async function start() {
  let session = null;
  try {
    session = await readSession();
    if (concealed) return;
    if (!session || !await verify(session.rawKey) || session.expires <= Date.now()) {
      if (!concealed) lock();
      return;
    }
    if (concealed) return;

    controller?.abort();
    controller = new AbortController();

    const access = await loadPrivateAccess(session.rawKey, { signal: controller.signal });
    session.rawKey.fill(0);
    if (concealed) return;

    accessToken = access.token || '';
    if (!accessToken) {
      fail('尚未配置数据访问令牌。请前往「系统设置 → 数据同步」保存具备 meta_private 读写权限的 GitHub PAT。', {
        linkHref: '/settings/?tab=sync',
        linkText: '前往系统设置配置令牌',
      });
      return;
    }

    const res = await fetchRegistryFromRemote(false, controller.signal);
    if (concealed) return;
    if (res.status === 'auth-error') {
      fail('GitHub 令牌无效、已过期或缺少 meta_private 读取权限。请前往系统设置更新令牌。', {
        linkHref: '/settings/?tab=sync',
        linkText: '前往系统设置更新令牌',
      });
      return;
    }
    if (res.status === 'network-error') {
      fail('暂时无法读取 Accounts 台账数据，请检查网络后刷新重试。');
      return;
    }
    if (res.status === 'not-found') {
      statusMessage = 'meta_private 中尚未创建 accounts/registry.json，新增记录并保存后将自动生成。';
      statusTone = '';
    }
  } catch (err) {
    if (!concealed && err?.name !== 'AbortError') {
      fail('暂时无法验证私人档案，请刷新后重试。');
    }
    return;
  } finally {
    session?.rawKey.fill(0);
  }

  if (concealed) return;
  if (session.expires <= Date.now()) {
    lock();
    return;
  }

  authorized = true;
  sessionExpiry = session.expires;
  expiryTimer = setTimeout(lock, Math.max(0, sessionExpiry - Date.now()));
  setRefreshState('ok', registryExists ? 'Accounts 已同步 · 点击刷新' : '尚未初始化 · 点击检查');
  renderApp();
}

start();

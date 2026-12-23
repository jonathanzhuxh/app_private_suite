import { accessPath } from '/shared/routes.js?v=3';
import {
  clearPrivateRepoCaches, downloadJson, loadPrivateAccess, putRepoFile, readRepoFile,
} from '/shared/private-repo.js?v=2';
import { clearSession, readSession } from '/shared/session.js?v=1';
import { verifyContentKey } from '/shared/vault.js?v=1';
import { readLocalVault, readPublishedVault } from '/shared/vault-store.js?v=1';
import {
  AUTH_MAP, EMAIL_TYPE_MAP, STATUS_MAP, STATUS_OPTIONS, TIER_MAP, TIER_OPTIONS, TWO_FACTOR_MAP,
  computeStats, createEmptyRegistry, filterItems, formatSiteLabel, normalizeRegistry,
  safeSiteHref, serializeRegistry,
} from './model.js?v=1';
import { buildSelectOptions, closeModal, openDomainModal, openItemModal } from './modals.js?v=1';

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
let filterTier = 'all';
let filterStatus = 'all';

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
    button.textContent = '已复制';
    setTimeout(() => {
      if (button.isConnected) {
        delete button.dataset.copied;
        button.textContent = '复制';
      }
    }, 1500);
  }
}

function renderItemRow(item) {
  const row = el('article', `acc-row${item.status === 'closed' ? ' is-closed' : ''}`);

  const serviceCell = el('div', 'acc-cell-service');
  const serviceTop = el('div', 'acc-service-top');
  serviceTop.append(
    el('span', 'acc-service-name', item.service),
    el('span', `acc-badge tier-${item.tier}`, TIER_MAP.get(item.tier) || item.tier),
  );
  serviceCell.append(serviceTop);

  const href = safeSiteHref(item.site);
  if (href) {
    const siteLink = el('a', 'acc-site-link', `${formatSiteLabel(item.site)} ↗`);
    siteLink.href = href;
    siteLink.target = '_blank';
    siteLink.rel = 'noopener noreferrer';
    serviceCell.append(siteLink);
  } else if (item.site) {
    serviceCell.append(el('span', 'acc-site-link', formatSiteLabel(item.site)));
  }

  const emailCell = el('div', 'acc-cell-email');
  if (item.email) {
    emailCell.append(el('span', 'acc-email-text', item.email));
    const copyBtn = el('button', 'acc-copy-btn', '复制');
    copyBtn.type = 'button';
    copyBtn.setAttribute('aria-label', `复制 ${item.service} 邮箱`);
    copyBtn.addEventListener('click', () => copyEmail(item.email, copyBtn));
    emailCell.append(copyBtn);
  } else {
    emailCell.append(el('span', 'acc-email-empty', '未填写邮箱'));
  }
  emailCell.append(
    el('span', `acc-badge email-${item.emailType}`, EMAIL_TYPE_MAP.get(item.emailType) || item.emailType),
  );

  const authCell = el('div', 'acc-cell-auth');
  authCell.append(el('span', 'acc-meta-pill', AUTH_MAP.get(item.auth) || item.auth));
  const twoFaText = item.twoFactor === 'none'
    ? '2FA: 未开启'
    : `2FA: ${TWO_FACTOR_MAP.get(item.twoFactor) || item.twoFactor}`;
  authCell.append(el('span', 'acc-meta-pill', twoFaText));

  const statusCell = el('div', 'acc-cell-status');
  statusCell.append(el('span', `acc-badge status-${item.status}`, STATUS_MAP.get(item.status) || item.status));

  const opsCell = el('div', 'acc-cell-ops');
  const editBtn = el('button', 'acc-btn small', '编辑');
  editBtn.type = 'button';
  editBtn.addEventListener('click', () => launchItemModal(item));

  const delBtn = el('button', 'acc-btn small danger', '删除');
  delBtn.type = 'button';
  delBtn.addEventListener('click', () => handleDeleteItem(item));
  opsCell.append(editBtn, delBtn);

  row.append(serviceCell, emailCell, authCell, statusCell, opsCell);
  if (item.note) row.append(el('div', 'acc-cell-note', item.note));
  return row;
}

function renderListContent(listHost, countEl) {
  const filtered = filterItems(registry.items, {
    query: filterQuery,
    tier: filterTier,
    status: filterStatus,
  });
  if (countEl) {
    countEl.textContent = filtered.length === registry.items.length
      ? `共 ${registry.items.length} 条`
      : `显示 ${filtered.length} / ${registry.items.length} 条`;
  }
  listHost.replaceChildren();

  if (filtered.length === 0) {
    const empty = el('div', 'acc-empty');
    if (registry.items.length === 0) {
      empty.append(el('p', '', '台账中暂无账号记录。点击上方「+ 新增账号」开始梳理。'));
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
        filterTier = 'all';
        filterStatus = 'all';
        renderApp();
      });
      empty.append(resetBtn);
    }
    listHost.append(empty);
    return;
  }

  const frag = document.createDocumentFragment();
  for (const item of filtered) frag.append(renderItemRow(item));
  listHost.append(frag);
}

function renderApp() {
  if (concealed || !authorized) return;
  loading.hidden = true;
  bar.hidden = false;
  view.hidden = false;
  feedback.replaceChildren();

  const stats = computeStats(registry.items);
  const frag = document.createDocumentFragment();

  const header = el('section', 'acc-header');
  const titleWrap = el('div');
  titleWrap.append(el('h2', 'acc-title', '账号与域名邮箱台账'));

  const sub = el('div', 'acc-sub');
  sub.append(el('span', '', '默认私有域名：'), el('span', 'acc-domain-chip', `*@${registry.defaultDomain}`));
  const editDomainBtn = el('button', 'acc-link-btn', '修改默认域名');
  editDomainBtn.type = 'button';
  editDomainBtn.addEventListener('click', launchDomainModal);
  sub.append(editDomainBtn);
  titleWrap.append(sub);

  const actions = el('div', 'acc-actions');
  const addBtn = el('button', 'acc-btn primary', '+ 新增账号');
  addBtn.type = 'button';
  addBtn.addEventListener('click', () => launchItemModal(null));

  const exportBtn = el('button', 'acc-btn', '导出备份');
  exportBtn.type = 'button';
  exportBtn.addEventListener('click', () => {
    const stamp = new Date().toISOString().slice(0, 10);
    downloadJson(`accounts-registry-${stamp}.json`, serializeRegistry(registry));
    setStatus('✓ 已导出 JSON 备份文件到本地下载目录。', 'ok');
  });

  actions.append(addBtn, exportBtn);
  header.append(titleWrap, actions);
  frag.append(header);

  const statusEl = el('p', 'acc-status');
  statusEl.id = 'acc-status';
  statusEl.setAttribute('role', 'status');
  frag.append(statusEl);

  const kpis = el('section', 'acc-kpis');
  kpis.setAttribute('aria-label', '迁移进度概览');
  const kpiItems = [
    {
      label: '账号总数',
      value: String(stats.total),
      sub: stats.closed > 0 ? `含已注销 ${stats.closed}` : `活跃 ${stats.activeCount}`,
    },
    {
      label: '已完成迁移',
      value: String(stats.done),
      sub: stats.total > 0 ? `完成率 ${Math.round((stats.done / stats.total) * 100)}%` : '暂无记录',
    },
    {
      label: '待迁移',
      value: String(stats.todo),
      sub: stats.emailDone > 0 ? `另有 ${stats.emailDone} 项邮箱已迁` : '待处理队列',
    },
    {
      label: '私有域名覆盖',
      value: String(stats.domainCount),
      sub: `占比 ${stats.domainRate}%（*@${registry.defaultDomain}）`,
    },
  ];
  for (const kpi of kpiItems) {
    const card = el('div', 'acc-kpi');
    card.append(
      el('div', 'acc-kpi-label', kpi.label),
      el('div', 'acc-kpi-value', kpi.value),
      el('div', 'acc-kpi-sub', kpi.sub),
    );
    kpis.append(card);
  }
  frag.append(kpis);

  const filters = el('section', 'acc-filters');
  filters.setAttribute('aria-label', '筛选台账');

  const searchInput = document.createElement('input');
  searchInput.type = 'search';
  searchInput.placeholder = '搜索服务名、站点域名、邮箱或备注…';
  searchInput.setAttribute('aria-label', '搜索账号台账');
  searchInput.value = filterQuery;

  const tierSelect = document.createElement('select');
  tierSelect.setAttribute('aria-label', '按账号分级筛选');
  tierSelect.append(buildSelectOptions(TIER_OPTIONS, filterTier, '全部分级'));

  const statusSelect = document.createElement('select');
  statusSelect.setAttribute('aria-label', '按迁移状态筛选');
  statusSelect.append(buildSelectOptions(STATUS_OPTIONS, filterStatus, '全部状态'));

  filters.append(searchInput, tierSelect, statusSelect);
  frag.append(filters);

  const listCard = el('section', 'acc-list-card');
  const listHead = el('div', 'acc-list-head');
  listHead.append(el('h3', 'acc-list-title', '账号台账列表'));
  const countEl = el('span', 'acc-list-count');
  listHead.append(countEl);
  const listHost = el('div', 'acc-list');
  listCard.append(listHead, listHost);
  frag.append(listCard);

  view.replaceChildren(frag);
  setStatus(statusMessage, statusTone, statusAction);
  renderListContent(listHost, countEl);

  searchInput.addEventListener('input', (e) => {
    filterQuery = e.target.value;
    renderListContent(listHost, countEl);
  });
  tierSelect.addEventListener('change', (e) => {
    filterTier = e.target.value;
    renderListContent(listHost, countEl);
  });
  statusSelect.addEventListener('change', (e) => {
    filterStatus = e.target.value;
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
      setStatus(`✓ 默认域名已更新为 *@${normalized} 并写回 meta_private。`, 'ok');
      renderApp();
    },
  });
}

function launchItemModal(existing = null) {
  openItemModal({
    existing,
    defaultDomain: registry.defaultDomain,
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
      setStatus(`✓ 已保存「${nextItem.service}」并写回 meta_private/accounts/registry.json。`, 'ok');
      renderApp();
    },
  });
}

async function handleDeleteItem(item) {
  if (!confirm(`确定删除台账记录「${item.service}」？\n（删除后将直接写回 meta_private/accounts/registry.json）`)) {
    return;
  }
  const nextData = {
    ...registry,
    items: registry.items.filter((entry) => entry.id !== item.id),
  };
  setStatus('正在保存删除结果到 meta_private…', '');
  try {
    await saveRegistryToRemote(
      nextData,
      `chore(accounts): remove ${item.id} from registry.json`,
      controller?.signal,
    );
    if (concealed || !authorized) return;
    setStatus(`✓ 已删除「${item.service}」并同步至 meta_private。`, 'ok');
    renderApp();
  } catch (err) {
    if (concealed || err?.name === 'AbortError') return;
    if (err?.code === 'missing-token' || err?.code === 'auth-error') {
      setStatus(`${err.message} `, 'error', { label: '前往设置回写令牌', href: '/settings/?tab=sync' });
    } else if (err?.code === 'conflict') {
      setStatus(err.message, 'error', {
        label: '刷新云端最新数据',
        onClick: () => refreshFromRemote(true),
      });
    } else {
      setStatus(`删除失败：${err?.message || '请稍后重试。'}`, 'error');
    }
  }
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

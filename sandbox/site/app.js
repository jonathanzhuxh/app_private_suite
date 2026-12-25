import { accessPath } from '/shared/routes.js?v=5';
import {
  clearPrivateRepoCaches, loadPrivateAccess, readRepoFile,
} from '/shared/private-repo.js?v=3';
import { clearSession, readSession } from '/shared/session.js?v=1';
import { verifyContentKey } from '/shared/vault.js?v=1';
import { readLocalVault, readPublishedVault } from '/shared/vault-store.js?v=1';
import { renderCompareView, renderWorldView } from './render.js?v=1';
import { closeDocModal, openDocModal } from './markdown.js?v=1';

const ROUTE_SLUG = 'sandbox';
const DATA_PATH = 'sandbox/data.json';
const CACHE_KEY = 'jz:private:sandbox-data-v1';

const TABS = [
  { id: '1644', label: '1644 北风南渡' },
  { id: '1945', label: '1945 东亚风云' },
  { id: '2025', label: '2025 重建华夏' },
  { id: 'compare', label: '制度对照' },
];
const VALID_TABS = new Set(TABS.map((t) => t.id));

const bar = document.getElementById('project-bar');
const subnav = document.getElementById('sandbox-subnav');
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
let sandboxData = null;
let activeTab = '1644';
let docTitleIndex = new Map();

if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
  navigator.serviceWorker.register('/sw.js', { scope: '/' }).catch(() => {});
}

async function verify(rawKey) {
  const local = readLocalVault();
  if (local && await verifyContentKey(local.vault, rawKey)) return true;
  const published = await readPublishedVault();
  return Boolean(published && await verifyContentKey(published, rawKey));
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
  subnav.hidden = true;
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
  closeDocModal();
  authorized = false;
  concealed = true;
  accessToken = '';
  sandboxData = null;
  docTitleIndex = new Map();
  bar.hidden = true;
  subnav.hidden = true;
  view.hidden = true;
  loading.hidden = false;
  feedback.replaceChildren();
  subnav.replaceChildren();
  view.replaceChildren();
}

function lock() {
  clearSession();
  clearPrivateRepoCaches();
  conceal();
  location.replace(accessPath(ROUTE_SLUG));
}

function normalizeSandboxData(raw) {
  if (!raw || raw.schemaVersion !== 1 || !Array.isArray(raw.worlds) || !Array.isArray(raw.dimensions)) {
    throw new Error('Sandbox 数据格式无效');
  }
  return raw;
}

function buildDocIndex(data) {
  const map = new Map();
  for (const world of data.worlds || []) {
    for (const doc of world.docs || []) {
      map.set(doc.title, { world, doc });
      map.set(doc.id, { world, doc });
    }
  }
  docTitleIndex = map;
}

function resolveDocByTarget(target) {
  const key = String(target || '').trim();
  return docTitleIndex.get(key) || null;
}

function readInitialTab() {
  const hash = location.hash.replace(/^#/, '').trim();
  return VALID_TABS.has(hash) ? hash : '1644';
}

function renderSubnav() {
  const inner = document.createElement('div');
  inner.className = 'sandbox-subnav-inner';

  for (const tab of TABS) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = tab.id === activeTab ? 'sbx-tab active' : 'sbx-tab';
    btn.dataset.tab = tab.id;
    btn.textContent = tab.label;
    btn.setAttribute('aria-current', tab.id === activeTab ? 'page' : 'false');
    btn.addEventListener('click', () => selectTab(tab.id));
    inner.append(btn);
  }

  subnav.replaceChildren(inner);
}

function syncSubnavActiveState() {
  const buttons = subnav.querySelectorAll('.sbx-tab');
  for (const btn of buttons) {
    const isActive = btn.dataset.tab === activeTab;
    btn.classList.toggle('active', isActive);
    btn.setAttribute('aria-current', isActive ? 'page' : 'false');
    if (isActive && window.innerWidth <= 820) {
      btn.scrollIntoView({ inline: 'center', block: 'nearest', behavior: 'smooth' });
    }
  }
}

function handleOpenDoc(world, doc) {
  openDocModal(world, doc, {
    resolveDoc: resolveDocByTarget,
    onNavigateDoc: (targetWorld) => {
      if (targetWorld?.id && VALID_TABS.has(targetWorld.id) && targetWorld.id !== activeTab) {
        selectTab(targetWorld.id, { scroll: false });
      }
    },
  });
}

function renderActiveView({ scroll = false } = {}) {
  if (concealed || !authorized || !sandboxData) return;

  loading.hidden = true;
  bar.hidden = false;
  subnav.hidden = false;
  view.hidden = false;
  feedback.replaceChildren();

  syncSubnavActiveState();

  if (activeTab === 'compare') {
    renderCompareView(view, {
      worlds: sandboxData.worlds,
      dimensions: sandboxData.dimensions,
      onSelectWorld: (worldId) => selectTab(worldId, { scroll: true }),
    });
  } else {
    const world = sandboxData.worlds.find((w) => w.id === activeTab) || sandboxData.worlds[0];
    if (world) {
      renderWorldView(view, {
        world,
        dimensions: sandboxData.dimensions,
        onOpenDoc: handleOpenDoc,
      });
    }
  }

  if (scroll) {
    window.scrollTo({ top: 0, behavior: 'instant' });
  }
}

function selectTab(tabId, { scroll = true, updateHash = true } = {}) {
  if (!VALID_TABS.has(tabId)) return;
  activeTab = tabId;
  if (updateHash && location.hash !== `#${tabId}`) {
    history.replaceState(null, '', `#${tabId}`);
  }
  renderActiveView({ scroll });
}

async function fetchSandboxFromRemote(force = false, signal) {
  if (!accessToken) return { status: 'missing-token' };
  const res = await readRepoFile(DATA_PATH, accessToken, {
    signal,
    cacheKey: CACHE_KEY,
    force,
  });
  if (res.status === 'ready') {
    const parsed = normalizeSandboxData(JSON.parse(res.text));
    sandboxData = parsed;
    buildDocIndex(parsed);
    return { status: 'ready' };
  }
  return res;
}

async function refreshFromRemote() {
  if (!accessToken) {
    location.reload();
    return;
  }
  setRefreshState('syncing', '正在同步 sandbox/data.json…');
  try {
    const res = await fetchSandboxFromRemote(true, controller?.signal);
    if (concealed || !authorized) return;
    if (res.status === 'ready') {
      setRefreshState('ok', 'Sandbox 已同步 · 点击刷新');
      renderActiveView({ scroll: false });
      return;
    }
    setRefreshState('error', '同步失败（点击重试）');
    if (res.status === 'auth-error') {
      fail('GitHub 令牌无效、已过期或缺少私有仓读取权限。请前往系统设置更新令牌。', {
        linkHref: '/settings/?tab=sync',
        linkText: '前往系统设置更新令牌',
      });
    }
  } catch (err) {
    if (concealed || err?.name === 'AbortError') return;
    setRefreshState('error', '同步失败（点击重试）');
  }
}

refreshBtn?.addEventListener('click', refreshFromRemote);
lockBtn?.addEventListener('click', lock);

window.addEventListener('hashchange', () => {
  const nextTab = readInitialTab();
  if (nextTab !== activeTab && authorized && sandboxData) {
    selectTab(nextTab, { scroll: true, updateHash: false });
  }
});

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
      fail('尚未配置数据访问令牌。请前往「系统设置 → 数据同步」保存具备私有数据仓读写权限的 GitHub PAT。', {
        linkHref: '/settings/?tab=sync',
        linkText: '前往系统设置配置令牌',
      });
      return;
    }

    const res = await fetchSandboxFromRemote(false, controller.signal);
    if (concealed) return;

    if (res.status === 'auth-error') {
      fail('GitHub 令牌无效、已过期或缺少私有数据仓读取权限。请前往系统设置更新令牌。', {
        linkHref: '/settings/?tab=sync',
        linkText: '前往系统设置更新令牌',
      });
      return;
    }
    if (res.status === 'not-found') {
      fail('私有数据仓中尚未生成 sandbox/data.json，请先构建并提交数据文件后刷新重试。');
      return;
    }
    if (res.status !== 'ready') {
      fail('暂时无法读取 Sandbox 数据，请检查网络后刷新重试。');
      return;
    }
  } catch (err) {
    if (!concealed && err?.name !== 'AbortError') {
      fail('暂时无法验证私人档案或解析 Sandbox 数据，请刷新后重试。');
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
  activeTab = readInitialTab();
  expiryTimer = setTimeout(lock, Math.max(0, session.expires - Date.now()));
  setRefreshState('ok', 'Sandbox 已同步 · 点击刷新');
  renderSubnav();
  renderActiveView({ scroll: false });
}

start();

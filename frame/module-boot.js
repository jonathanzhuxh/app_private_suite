import { clearAllPrivateCaches, loadPrivateAccess } from './private-repo.js?v=45';
import { accessPath } from './routes.js?v=45';
import { clearSession, readSession } from './session.js?v=45';
import { verifySessionKey } from './vault.js?v=45';

const ERROR_TOAST_COOLDOWN_MS = 8000;
let swUpdateBound = false;
let errorBoundaryBound = false;
let storagePersistRequested = false;
let pendingSwWorker = null;
let lastErrorToastAt = 0;
let errorToastTimer = null;
const syncButtonSnapshots = new WeakMap();

function showGlobalNotice(message, tone = 'warn') {
  if (!document.body || !message) return;
  let toast = document.getElementById('priv-global-toast');
  if (!toast) {
    toast = document.createElement('div');
    toast.id = 'priv-global-toast';
    toast.className = 'priv-toast';
    toast.setAttribute('role', 'status');
    toast.setAttribute('aria-live', 'polite');
    document.body.appendChild(toast);
  }
  toast.dataset.tone = tone;
  toast.textContent = message;
  toast.hidden = false;
  clearTimeout(errorToastTimer);
  errorToastTimer = setTimeout(() => {
    toast.hidden = true;
  }, 4500);
}

function handleGlobalFailure(err, fallbackMsg = '') {
  const name = String(err?.name || '');
  const msg = String(err?.message || fallbackMsg || '');
  if (!name && !msg) return;
  if (name === 'AbortError' || /\bAbortError\b/i.test(msg)) return;
  if (/ResizeObserver loop/i.test(msg)) return;
  const now = Date.now();
  if (now - lastErrorToastAt < ERROR_TOAST_COOLDOWN_MS) return;
  lastErrorToastAt = now;

  if (name === 'QuotaExceededError' || /QuotaExceededError|exceeded the quota|storage quota/i.test(msg)) {
    showGlobalNotice('本地存储空间不足，部分缓存未能保存，请清理空间后重试。', 'warn');
    return;
  }
  if (/Failed to fetch dynamically imported module|Importing a module script failed|error loading dynamically imported module|ChunkLoadError/i.test(msg)) {
    showGlobalNotice('部分模块资源加载失败，请刷新页面重试。', 'warn');
    return;
  }
  showGlobalNotice('页面发生意外异常，请刷新后重试。', 'error');
}

function installGlobalErrorBoundary() {
  if (errorBoundaryBound) return;
  errorBoundaryBound = true;
  window.addEventListener('error', (event) => {
    if (event.message === 'Script error.' && !event.error) return;
    handleGlobalFailure(event.error, event.message);
  });
  window.addEventListener('unhandledrejection', (event) => {
    const reason = event.reason;
    handleGlobalFailure(reason, typeof reason === 'string' ? reason : '');
  });
}

async function requestPersistentStorageOnce() {
  if (storagePersistRequested) return;
  storagePersistRequested = true;
  try {
    if (sessionStorage.getItem('priv-storage-persist-checked')) return;
    sessionStorage.setItem('priv-storage-persist-checked', '1');
  } catch {
    // Ignore restricted sessionStorage.
  }
  try {
    if (!navigator.storage?.persisted) return;
    const persisted = await navigator.storage.persisted();
    if (!persisted) {
      await navigator.storage.persist?.();
    }
  } catch {
    // Ignore unsupported or denied storage persistence requests.
  }
}

function showSwUpdateToast(worker) {
  if (worker) pendingSwWorker = worker;
  if (!document.body) {
    window.addEventListener('DOMContentLoaded', () => showSwUpdateToast(pendingSwWorker), { once: true });
    return;
  }
  if (document.getElementById('sw-update-toast')) return;
  const bar = document.createElement('div');
  bar.id = 'sw-update-toast';
  bar.className = 'sw-update-toast';
  bar.setAttribute('role', 'status');
  bar.setAttribute('aria-live', 'polite');
  const label = document.createElement('span');
  label.textContent = '发现新版本';
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'sw-update-btn';
  btn.textContent = '立即刷新';
  btn.addEventListener('click', () => {
    btn.disabled = true;
    const target = pendingSwWorker;
    if (target && target.state !== 'redundant') {
      target.postMessage({ type: 'SKIP_WAITING' });
    } else {
      location.reload();
    }
  });
  bar.append(label, btn);
  document.body.appendChild(bar);
}

export function registerServiceWorker() {
  installGlobalErrorBoundary();
  if (!('serviceWorker' in navigator)) return;
  if (location.protocol !== 'https:' && location.hostname !== 'localhost') return;
  requestPersistentStorageOnce();

  let hasController = Boolean(navigator.serviceWorker.controller);
  if (!swUpdateBound) {
    swUpdateBound = true;
    let reloading = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (!hasController) {
        hasController = true;
        return;
      }
      if (reloading) return;
      reloading = true;
      location.reload();
    });
  }

  navigator.serviceWorker.register('/sw.js', { scope: '/', updateViaCache: 'none' })
    .then((reg) => {
      const trackInstalling = (worker) => {
        if (!worker) return;
        worker.addEventListener('statechange', () => {
          if (worker.state === 'installed' && navigator.serviceWorker.controller) {
            showSwUpdateToast(reg.waiting || worker);
          }
        });
      };

      if (reg.waiting && navigator.serviceWorker.controller) {
        showSwUpdateToast(reg.waiting);
      }
      if (reg.installing) {
        trackInstalling(reg.installing);
      }
      reg.addEventListener('updatefound', () => {
        trackInstalling(reg.installing);
      });

      document.addEventListener('visibilitychange', () => {
        if (!document.hidden) reg.update().catch(() => {});
      });
    })
    .catch(() => {});
}

export function bindBFCacheGuard(onConceal, shouldReload = () => true) {
  window.addEventListener('pagehide', () => onConceal?.());
  window.addEventListener('pageshow', (event) => {
    if (event.persisted && shouldReload()) location.reload();
  });
}

function applySyncButtonState(btn, state, title) {
  if (!btn) return;
  btn.dataset.state = state;
  if (state === 'syncing') btn.setAttribute('aria-busy', 'true');
  else btn.removeAttribute('aria-busy');
  if (title) {
    btn.title = title;
    btn.setAttribute('aria-label', title);
  }
}

export function createRefreshControl(refreshBtn) {
  if (refreshBtn && !syncButtonSnapshots.has(refreshBtn)) {
    syncButtonSnapshots.set(refreshBtn, {
      state: refreshBtn.dataset.state || 'idle',
      title: refreshBtn.title || refreshBtn.getAttribute('aria-label') || '同步状态：就绪',
    });
  }
  return function setRefreshState(state, title) {
    if (!refreshBtn) return;
    syncButtonSnapshots.set(refreshBtn, {
      state: state === 'offline' ? 'idle' : state,
      title,
    });
    if (!navigator.onLine) {
      applySyncButtonState(refreshBtn, 'offline', '离线中');
      return;
    }
    applySyncButtonState(refreshBtn, state, title);
  };
}

export function renderFailure(els, message, { linkHref = '', linkText = '' } = {}) {
  if (els.loading) els.loading.hidden = true;
  if (els.bar) els.bar.hidden = true;
  if (els.extraHide) els.extraHide.hidden = true;
  if (els.view) els.view.hidden = true;
  if (!els.feedback) return;
  els.feedback.replaceChildren(document.createTextNode(message));
  if (linkHref && linkText) {
    const link = document.createElement('a');
    link.href = linkHref;
    link.textContent = linkText;
    els.feedback.append(document.createTextNode(' '), link);
  }
}

export async function lockModule(route, { conceal, beforeRedirect } = {}) {
  clearSession();
  beforeRedirect?.();
  conceal?.();
  await clearAllPrivateCaches();
  location.replace(accessPath(route));
}

export async function bootModule({
  route,
  els = {},
  loadToken = true,
  requireToken = true,
  onConceal,
  onBeforeLock,
  onFail,
  onSession,
  onReady,
}) {
  registerServiceWorker();

  const IDLE_TIMEOUT_MS = 15 * 60 * 1000;
  const IDLE_EVENTS = ['pointerdown', 'keydown', 'touchstart', 'scroll'];
  let concealed = false;
  let expiryTimer = null;
  let idleTimer = null;
  let lastActivityAt = Date.now();
  let controller = null;

  const syncTarget = els.refreshBtn || document.querySelector('.project-shell-sync');
  const setRefreshState = createRefreshControl(els.refreshBtn);
  if (syncTarget && !syncButtonSnapshots.has(syncTarget)) {
    syncButtonSnapshots.set(syncTarget, {
      state: syncTarget.dataset.state || 'idle',
      title: syncTarget.title || syncTarget.getAttribute('aria-label') || '同步状态：就绪',
    });
  }

  const syncNetworkIndicator = () => {
    if (concealed || !syncTarget) return;
    if (!navigator.onLine) {
      if (syncTarget.dataset.state !== 'offline') {
        const currentState = syncTarget.dataset.state || 'idle';
        syncButtonSnapshots.set(syncTarget, {
          state: currentState === 'syncing' ? 'idle' : currentState,
          title: syncTarget.title || syncTarget.getAttribute('aria-label') || '同步状态：就绪',
        });
      }
      applySyncButtonState(syncTarget, 'offline', '离线中');
    } else {
      const prev = syncButtonSnapshots.get(syncTarget);
      const restoreState = prev?.state && prev.state !== 'offline' ? prev.state : 'idle';
      const restoreTitle = prev?.title || '同步状态：就绪';
      applySyncButtonState(syncTarget, restoreState, restoreTitle);
    }
  };

  window.addEventListener('online', syncNetworkIndicator);
  window.addEventListener('offline', syncNetworkIndicator);
  if (!navigator.onLine) syncNetworkIndicator();

  const fail = (message, linkOpts) => {
    if (onFail) onFail(message, linkOpts);
    else renderFailure(els, message, linkOpts);
  };

  let lock = null;

  const scheduleIdleLock = () => {
    if (concealed) return;
    if (idleTimer) clearTimeout(idleTimer);
    idleTimer = setTimeout(() => {
      if (concealed) return;
      if (Date.now() - lastActivityAt >= IDLE_TIMEOUT_MS) lock?.();
      else scheduleIdleLock();
    }, IDLE_TIMEOUT_MS);
  };

  const onUserActivity = () => {
    if (concealed) return;
    lastActivityAt = Date.now();
    scheduleIdleLock();
  };

  const onVisibilityCheck = () => {
    if (concealed || document.hidden) return;
    if (Date.now() - lastActivityAt >= IDLE_TIMEOUT_MS) lock?.();
  };

  const conceal = () => {
    if (concealed) return;
    concealed = true;
    clearTimeout(expiryTimer);
    if (idleTimer) { clearTimeout(idleTimer); idleTimer = null; }
    for (const evt of IDLE_EVENTS) window.removeEventListener(evt, onUserActivity);
    document.removeEventListener('visibilitychange', onVisibilityCheck);
    window.removeEventListener('online', syncNetworkIndicator);
    window.removeEventListener('offline', syncNetworkIndicator);
    const globalToast = document.getElementById('priv-global-toast');
    if (globalToast) globalToast.hidden = true;
    controller?.abort();
    onConceal?.();
  };

  lock = () => lockModule(route, {
    conceal,
    beforeRedirect: onBeforeLock,
  });

  els.lockBtn?.addEventListener('click', lock);
  bindBFCacheGuard(conceal);

  let session = null;
  let accessToken = '';
  let extra = null;

  try {
    session = await readSession();
    if (concealed) return;
    if (!session || !await verifySessionKey(session.rawKey, { onInvalid: () => (!concealed ? lock() : undefined) }) || session.expires <= Date.now()) {
      if (!concealed) await lock();
      return;
    }
    if (concealed) return;

    controller = new AbortController();
    if (onSession) {
      extra = await onSession(session, { signal: controller.signal, lock });
      if (concealed) return;
    }

    if (loadToken) {
      const access = await loadPrivateAccess(session.rawKey, { signal: controller.signal });
      if (concealed) return;
      accessToken = access.token || '';
      if (requireToken && !accessToken) {
        fail('尚未配置数据访问令牌。请前往「系统设置 → 数据同步」保存具备 meta_private 读写权限的 GitHub PAT。', {
          linkHref: '/modules/settings/?tab=sync',
          linkText: '前往系统设置配置令牌',
        });
        return;
      }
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
    await lock();
    return;
  }

  const remaining = Math.max(0, session.expires - Date.now());
  if (remaining < 2147483647) {
    expiryTimer = setTimeout(lock, remaining);
  }
  for (const evt of IDLE_EVENTS) {
    window.addEventListener(evt, onUserActivity, { passive: true });
  }
  document.addEventListener('visibilitychange', onVisibilityCheck);
  scheduleIdleLock();

  const resetController = () => {
    controller?.abort();
    controller = new AbortController();
    return controller.signal;
  };

  await onReady({
    expires: session.expires,
    accessToken,
    extra,
    signal: controller.signal,
    getSignal: () => controller?.signal,
    resetController,
    isConcealed: () => concealed,
    lock,
    conceal,
    setRefreshState,
    fail,
  });
}

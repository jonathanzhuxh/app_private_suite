import { clearAllPrivateCaches, loadPrivateAccess } from './private-repo.js?v=44';
import { accessPath } from './routes.js?v=44';
import { clearSession, readSession } from './session.js?v=44';
import { verifySessionKey } from './vault.js?v=44';

let swUpdateBound = false;

function showSwUpdateToast() {
  if (document.getElementById('sw-update-toast') || !document.body) return;
  const bar = document.createElement('div');
  bar.id = 'sw-update-toast';
  bar.className = 'sw-update-toast';
  bar.setAttribute('role', 'status');
  bar.setAttribute('aria-live', 'polite');
  const label = document.createElement('span');
  label.textContent = '已更新到新版';
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'sw-update-btn';
  btn.textContent = '立即刷新';
  btn.addEventListener('click', () => location.reload());
  bar.append(label, btn);
  document.body.appendChild(bar);
}

export function registerServiceWorker() {
  if (!('serviceWorker' in navigator)) return;
  if (location.protocol !== 'https:' && location.hostname !== 'localhost') return;
  const hadController = Boolean(navigator.serviceWorker.controller);
  if (!swUpdateBound) {
    swUpdateBound = true;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (hadController) showSwUpdateToast();
    });
  }
  navigator.serviceWorker.register('/sw.js', { scope: '/', updateViaCache: 'none' })
    .then((reg) => {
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

export function createRefreshControl(refreshBtn) {
  return function setRefreshState(state, title) {
    if (!refreshBtn) return;
    refreshBtn.dataset.state = state;
    if (state === 'syncing') refreshBtn.setAttribute('aria-busy', 'true');
    else refreshBtn.removeAttribute('aria-busy');
    refreshBtn.title = title;
    refreshBtn.setAttribute('aria-label', title);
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

  const setRefreshState = createRefreshControl(els.refreshBtn);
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

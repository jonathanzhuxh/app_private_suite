import { byId } from '/shared/dom.js?v=35';
import { bootModule } from '/shared/module-boot.js?v=35';
import { readRepoFile } from '/shared/private-repo.js?v=35';

const EDITION_CACHE_KEY = 'jz:private:newspaper-edition-v1';
const editions = new Map([['newspaper', 'index']]);

const ALLOWED_ARTICLE_TAGS = new Set([
  'article', 'header', 'footer', 'section', 'div', 'h1', 'h2', 'h3',
  'p', 'span', 'ul', 'ol', 'li', 'strong', 'em', 'br', 'a',
  'table', 'thead', 'tbody', 'tr', 'th', 'td',
]);
const SAFE_CLASS_RE = /^[a-z0-9_-]+$/i;
const SAFE_ID_RE = /^[a-z][a-z0-9_-]*$/i;

const first = document.documentElement.dataset.project;
const shell = byId('newspaper-shell');
const view = byId('project-view');
const feedback = byId('project-state');
const viewMenu = byId('project-views');
const bar = byId('project-bar');
const loading = byId('project-loading');
const refreshBtn = byId('refresh-btn');

let bootCtx = null;
let active = first;
let activeView = 'general';
let sessionExpiry = 0;
let viewController = null;
let authorized = false;
let accessToken = '';
let bundle = null;
let sourcesMod = null;

function conceal() {
  viewController?.abort();
  sourcesMod?.resetSourcesState();
  byId('sm-modal-backdrop')?.remove();
  authorized = false;
  accessToken = '';
  bar.hidden = true;
  if (shell) shell.hidden = true;
  loading.hidden = false;
  feedback.textContent = '';
  view.replaceChildren();
  bundle = null;
}

function markView(v) {
  if (!viewMenu) return;
  for (const btn of viewMenu.querySelectorAll('[data-view]')) {
    if (btn.dataset.view === v) btn.setAttribute('aria-current', 'page');
    else btn.removeAttribute('aria-current');
  }
}

function safeHref(rawHref) {
  const href = String(rawHref ?? '').trim();
  if (!href) return '';
  if (href.startsWith('#')) {
    const slug = href.slice(1);
    return SAFE_ID_RE.test(slug) ? `#np-${slug}` : '';
  }
  try {
    const url = new URL(href);
    if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password) return '';
    return url.toString();
  } catch {
    return '';
  }
}

function sanitizeNode(srcNode) {
  if (srcNode.nodeType === Node.TEXT_NODE) return document.createTextNode(srcNode.nodeValue ?? '');
  if (srcNode.nodeType !== Node.ELEMENT_NODE) return null;

  const rawTag = srcNode.tagName.toLowerCase();
  if (!ALLOWED_ARTICLE_TAGS.has(rawTag)) return null;

  const outTag = rawTag === 'h1' ? 'h2' : rawTag;
  const node = document.createElement(outTag);

  if (srcNode.hasAttribute('class')) {
    const classes = String(srcNode.getAttribute('class') || '').split(/\s+/).filter((tok) => SAFE_CLASS_RE.test(tok));
    if (classes.length) node.className = classes.join(' ');
  }

  const rawId = srcNode.getAttribute('id');
  if (rawId && SAFE_ID_RE.test(rawId)) node.id = `np-${rawId}`;

  const partAttr = srcNode.getAttribute('data-part');
  if (partAttr === 'general' || partAttr === 'special') node.setAttribute('data-part', partAttr);

  const ariaLabel = srcNode.getAttribute('aria-label');
  if (ariaLabel && ariaLabel.trim()) node.setAttribute('aria-label', ariaLabel.trim().slice(0, 120));

  if (outTag === 'a') {
    const cleanUrl = safeHref(srcNode.getAttribute('href'));
    if (cleanUrl) {
      node.setAttribute('href', cleanUrl);
      if (!cleanUrl.startsWith('#')) {
        node.target = '_blank';
        node.rel = 'noopener noreferrer';
      }
    }
  }

  for (const child of srcNode.childNodes) {
    const cloned = sanitizeNode(child);
    if (cloned) node.appendChild(cloned);
  }
  return node;
}

function renderEdition(route, partView) {
  const key = editions.get(route) || 'index';
  const html = bundle?.[key] ?? bundle?.index;
  if (typeof html !== 'string') throw new Error('Private Newspaper source unavailable');
  const doc = new DOMParser().parseFromString(html, 'text/html');

  if (doc.querySelector('[data-part="general"]') && doc.querySelector('[data-part="special"]')) {
    if (partView === 'general') doc.querySelector('[data-part="special"]')?.remove();
    else if (partView === 'special') doc.querySelector('[data-part="general"]')?.remove();
  }

  const articleSrc = doc.querySelector('article.sheet') || doc.body;
  const sanitized = articleSrc ? sanitizeNode(articleSrc) : null;
  if (!sanitized) throw new Error('Private Newspaper content empty');
  if (!sanitized.classList.contains('sheet')) {
    const wrapper = document.createElement('article');
    wrapper.className = 'sheet';
    wrapper.appendChild(sanitized);
    return { node: wrapper };
  }
  return { node: sanitized };
}

async function getSourcesMod() {
  if (!sourcesMod) sourcesMod = await import('./sources-manager.js?v=35');
  return sourcesMod;
}

function sourcesCtx(signal) {
  return {
    accessToken,
    signal,
    getSignal: () => viewController?.signal,
    getPersistSignal: () => bootCtx?.getSignal?.(),
    loading,
    bar,
    shell,
    feedback,
    view,
    isConcealed: () => Boolean(bootCtx?.isConcealed() || !authorized),
  };
}

async function show(route) {
  viewController?.abort();
  const { signal } = viewController = new AbortController();
  active = route;
  markView(activeView);
  feedback.textContent = '';
  window.scrollTo(0, 0);

  if (window.innerWidth <= 820) {
    viewMenu?.querySelector('[aria-current="page"]')?.scrollIntoView({
      inline: 'center', block: 'nearest', behavior: 'smooth',
    });
  }

  if (activeView === 'sources' || activeView === 'settings') {
    try {
      const mod = await getSourcesMod();
      if (signal.aborted || bootCtx?.isConcealed()) return;
      if (activeView === 'sources') await mod.renderSourcesManager(sourcesCtx(signal));
      else await mod.renderSettingsView(sourcesCtx(signal));
    } catch {
      if (!signal.aborted && !bootCtx?.isConcealed()) {
        bootCtx?.fail(activeView === 'settings' ? '暂时无法读取设置配置，请稍后刷新。' : '暂时无法读取消息源配置，请稍后刷新。');
      }
    }
    return;
  }

  try {
    const { node } = renderEdition(route, activeView);
    if (signal.aborted || !authorized) return;
    if (sessionExpiry <= Date.now()) { await bootCtx?.lock(); return; }
    view.replaceChildren(node);
    loading.hidden = true;
    bar.hidden = false;
    if (shell) shell.hidden = false;
  } catch {
    if (!signal.aborted) bootCtx?.fail('暂时无法读取报纸，请稍后刷新。');
  }
}

refreshBtn?.addEventListener('click', async () => {
  if (!accessToken) {
    location.reload();
    return;
  }
  const setRefreshState = bootCtx?.setRefreshState;
  setRefreshState?.('syncing', '正在检查最新一期报纸…');
  try {
    if (activeView === 'sources' || activeView === 'settings') {
      const mod = await getSourcesMod();
      if (!mod.isSourcesDirty()) {
        await mod.ensureSourcesLoaded(accessToken, true, viewController?.signal);
        if (!bootCtx?.isConcealed() && authorized) {
          if (activeView === 'sources') await mod.renderSourcesManager(sourcesCtx(viewController?.signal));
          else await mod.renderSettingsView(sourcesCtx(viewController?.signal));
        }
        setRefreshState?.('ok', 'Newspaper 已同步 · 点击检查更新');
        return;
      }
    }
    const res = await readRepoFile('newspaper/editions.json', accessToken, {
      signal: viewController?.signal,
      cacheKey: EDITION_CACHE_KEY,
      force: true,
    });
    if (bootCtx?.isConcealed() || !authorized) return;
    if (res.status !== 'ready') {
      setRefreshState?.('error', '无法检查更新（点击重试）');
      return;
    }
    bundle = JSON.parse(res.text);
    if (activeView !== 'sources' && activeView !== 'settings') await show(active);
    setRefreshState?.('ok', 'Newspaper 已同步 · 点击检查更新');
  } catch {
    setRefreshState?.('error', '无法检查更新（点击重试）');
  }
});

viewMenu?.addEventListener('click', (event) => {
  const btn = event.target.closest('button[data-view]');
  if (!btn || !authorized) return;
  const nextView = btn.dataset.view;
  if (!['general', 'special', 'sources', 'settings'].includes(nextView) || nextView === activeView) return;
  activeView = nextView;
  show(active);
});

bootModule({
  route: first || 'newspaper',
  els: { bar, view, loading, feedback, refreshBtn, extraHide: shell },
  onConceal: conceal,
  async onReady(ctx) {
    bootCtx = ctx;
    if (!editions.has(first)) {
      ctx.fail('无法识别页面路由，请从私人领域重新打开。');
      return;
    }
    accessToken = ctx.accessToken;
    sessionExpiry = ctx.expires;
    try {
      const res = await readRepoFile('newspaper/editions.json', accessToken, {
        signal: ctx.signal,
        cacheKey: EDITION_CACHE_KEY,
      });
      if (ctx.isConcealed()) return;
      if (res.status !== 'ready') {
        if (res.status === 'auth-error') {
          ctx.fail('GitHub 令牌无效、已过期或缺少 meta_private 读取权限。请前往系统设置更新令牌。', {
            linkHref: '/settings/?tab=sync',
            linkText: '前往系统设置更新令牌',
          });
        } else if (res.status === 'not-found') {
          ctx.fail('尚未生成首期报纸（请先通过 Newspaper 出报脚本生成并推送 meta_private/newspaper/editions.json）。');
        } else {
          ctx.fail('暂时无法读取 Newspaper 数据，请检查网络后刷新重试。');
        }
        return;
      }
      bundle = JSON.parse(res.text);
    } catch {
      if (!ctx.isConcealed()) ctx.fail('暂时无法读取 Newspaper 数据，请刷新后重试。');
      return;
    }

    authorized = true;
    const url = new URL(location.href);
    url.searchParams.delete('entry');
    history.replaceState({ route: first }, '', url);
    ctx.setRefreshState('ok', 'Newspaper 已同步 · 点击检查更新');
    show(first);
  },
});

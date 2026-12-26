import { clearPrivateRepoCaches, loadPrivateAccess, readRepoFile } from '/shared/private-repo.js?v=4';
import { clearSession, readSession } from '/shared/session.js?v=1';
import { accessPath } from '/shared/routes.js?v=7';
import { verifyContentKey } from '/shared/vault.js?v=1';
import { readLocalVault, readPublishedVault } from '/shared/vault-store.js?v=1';

const MEMORY_CACHE_KEY = 'jz:private:memory-archive-v1';
const returnKey = 'private-memory:return';
const LIST_VIEWS = new Set(['chronicle', 'topics']);

let standaloneLock = null;
let DATA = null;
let accessToken = '';
let syncBusy = false;
let appInitialized = false;
let activeView = 'chronicle';
let lastListView = 'chronicle';
let currentEntryList = [];
let currentEntryIndex = -1;
let entryById = new Map();
let targetByTitle = new Map();

function safeGet(store, key) {
  try { return store.getItem(key); } catch { return null; }
}
function safeSet(store, key, value) {
  try { store.setItem(key, value); } catch {}
}
function safeRemove(store, key) {
  try { store.removeItem(key); } catch {}
}

const authGate = document.getElementById('authGate');
const archiveApp = document.getElementById('archiveApp');
const refreshBtn = document.getElementById('refreshBtn');
const lockBtn = document.getElementById('lockBtn');
const wikiSubnav = document.getElementById('wikiSubnav');
const searchInput = document.getElementById('searchInput');
const clearSearchBtn = document.getElementById('clearSearchBtn');
const entryBackBtn = document.getElementById('entryBackBtn');
const prevEntryBtn = document.getElementById('prevEntryBtn');
const nextEntryBtn = document.getElementById('nextEntryBtn');

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function escapeRegex(str) {
  return String(str).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function stripWikilinks(str) {
  return String(str ?? '').replace(/\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/g, (_, t, l) => (l || t).trim());
}

function formatChars(n) {
  if (!n) return '0 字';
  return n >= 10000 ? `${(n / 10000).toFixed(2)} 万字` : `${n.toLocaleString()} 字`;
}

function sectionLabel(section) {
  return section === 'chronicle' ? '个人编年' : '专题日志';
}

// 规范化归档数据（支持 Schema v4，同时平滑兜底旧版 v3 加密文件）
function normalizeArchiveData(raw) {
  if (!raw || raw._normalized) return raw;

  if (raw.schemaVersion === 4 && Array.isArray(raw.entries)) {
    const entries = raw.entries.map((e, i) => ({
      ...e,
      id: e.id || `${e.section || 'topics'}-${String(i + 1).padStart(2, '0')}`,
      section: e.section === 'chronicle' ? 'chronicle' : 'topics',
      order: Number(e.order) || i + 1,
      years: e.years || e.year || '',
      paragraphs: Array.isArray(e.paragraphs) ? e.paragraphs : [],
      blocks: Array.isArray(e.blocks) ? e.blocks : [],
      charCount: Number(e.charCount) || 0,
    }));
    const chronicleCount = entries.filter((e) => e.section === 'chronicle').length;
    const topicsCount = entries.filter((e) => e.section === 'topics').length;
    const totalChars = entries.reduce((s, e) => s + e.charCount, 0);
    return {
      schemaVersion: 4,
      meta: { ...(raw.meta || {}), chronicleCount, topicsCount, entryCount: entries.length, totalChars },
      entries,
      _normalized: true,
    };
  }

  // 兼容过渡：在重新运行 Sync LifeWiki 前若仍读取到旧版 v3 数据
  const legacyEntries = (Array.isArray(raw.entries) ? raw.entries : []).filter((e) => !e.isDraft && e.charCount > 0);
  const mapped = legacyEntries.map((e, i) => ({
    id: e.id || `entry-${i + 1}`,
    section: e.category === 'events' ? 'chronicle' : 'topics',
    order: i + 1,
    title: e.title,
    years: e.year || '',
    summary: e.summary || '',
    charCount: Number(e.charCount) || 0,
    paragraphs: Array.isArray(e.paragraphs) ? e.paragraphs : [],
    blocks: Array.isArray(e.blocks) ? e.blocks : [],
    toc: e.toc,
  }));
  const chronicleCount = mapped.filter((e) => e.section === 'chronicle').length;
  const topicsCount = mapped.filter((e) => e.section === 'topics').length;
  const totalChars = mapped.reduce((s, e) => s + e.charCount, 0);
  return {
    schemaVersion: 4,
    meta: { title: 'LifeWiki · Jonathan ZHU', chronicleCount, topicsCount, entryCount: mapped.length, totalChars },
    entries: mapped,
    _normalized: true,
  };
}

function extractPlainParagraphs(entry) {
  if (Array.isArray(entry.paragraphs) && entry.paragraphs.length) {
    return entry.paragraphs.map(stripWikilinks);
  }
  const out = [];
  for (const b of entry.blocks || []) {
    if (b.type === 'p' || b.type === 'quote') {
      if (b.text) out.push(stripWikilinks(b.text));
    } else if (b.type === 'ul' && Array.isArray(b.items)) {
      for (const it of b.items) {
        if (it) out.push(stripWikilinks(it));
      }
    }
  }
  return out;
}

function buildIndex() {
  entryById = new Map();
  targetByTitle = new Map();
  for (const e of DATA.entries) {
    entryById.set(e.id, e);
    targetByTitle.set(e.title, e.id);
    if (e.stem) targetByTitle.set(e.stem, e.id);
    if (e.years) {
      targetByTitle.set(`${e.order} ${e.title} ${e.years}`, e.id);
    }
    const plainParas = extractPlainParagraphs(e);
    e._plainParas = plainParas;
    e._lowerParas = plainParas.map((p) => p.toLowerCase());
    e._metaHay = `${e.title} ${e.years || ''} ${e.summary || ''}`.toLowerCase();
  }
}

function renderInlineTokens(chunk, selfId) {
  if (!chunk) return '';
  const tokens = chunk.split(/(\[\[[^\]|]+(?:\|[^\]]+)?\]\])/g);
  return tokens
    .map((tok) => {
      const m = tok.match(/^\[\[([^\]|]+)(?:\|([^\]]+))?\]\]$/);
      if (m) {
        const target = m[1].trim();
        const label = escapeHtml((m[2] || target).trim());
        const targetId = targetByTitle.get(target);
        if (targetId && targetId !== selfId) {
          return `<button type="button" class="inline-link" data-open-id="${escapeHtml(targetId)}">${label}</button>`;
        }
        return label;
      }
      const escaped = escapeHtml(tok);
      return escaped
        .split(/(`[^`\n]+?`|\*[^*\n]+?\*)/g)
        .map((part) => {
          if (part.startsWith('`') && part.endsWith('`') && part.length > 2) {
            return `<code>${part.slice(1, -1)}</code>`;
          }
          if (part.startsWith('*') && part.endsWith('*') && part.length > 2) {
            return `<em>${part.slice(1, -1)}</em>`;
          }
          return part;
        })
        .join('');
    })
    .join('');
}

function renderRichParagraph(text, selfId) {
  const str = String(text ?? '');
  return str
    .split(/(\*\*[^*\n]+?\*\*)/g)
    .map((part) => {
      if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
        return `<strong>${renderInlineTokens(part.slice(2, -2), selfId)}</strong>`;
      }
      return renderInlineTokens(part, selfId);
    })
    .join('');
}

function switchView(viewName, { scroll = true } = {}) {
  activeView = viewName;
  document.querySelectorAll('.view-section').forEach((el) => el.classList.add('hidden'));
  document.getElementById(`view-${viewName}`)?.classList.remove('hidden');

  if (LIST_VIEWS.has(viewName)) {
    lastListView = viewName;
  }

  const introEl = document.getElementById('memoryIntro');
  if (introEl && DATA?.meta?.intro) {
    introEl.classList.toggle('hidden', !LIST_VIEWS.has(viewName));
  }

  const navTarget = viewName === 'entry' || viewName === 'search' ? lastListView : viewName;
  wikiSubnav?.querySelectorAll('.wiki-tab').forEach((tab) => {
    const isActive = tab.dataset.nav === navTarget;
    tab.classList.toggle('active', isActive);
    if (isActive && window.innerWidth <= 820) {
      tab.scrollIntoView({ inline: 'center', block: 'nearest', behavior: 'smooth' });
    }
  });

  if (scroll) window.scrollTo(0, 0);
}

function renderChronicle() {
  const listEl = document.getElementById('chronicleList');
  const statsEl = document.getElementById('chronicleStats');
  const items = DATA.entries.filter((e) => e.section === 'chronicle');
  const totalChars = items.reduce((s, e) => s + e.charCount, 0);

  if (statsEl) statsEl.textContent = `${items.length} 篇 · ${formatChars(totalChars)}`;
  if (!listEl) return;

  const contextIds = items.map((e) => e.id);
  listEl.innerHTML = items
    .map(
      (e, idx) => `
      <article class="chronicle-item" data-open-id="${escapeHtml(e.id)}" role="button" tabindex="0">
        <div class="chronicle-index">${String(idx + 1).padStart(2, '0')}</div>
        <div class="chronicle-body">
          <div class="chronicle-meta">
            ${e.years ? `<span class="year-badge">${escapeHtml(e.years)}</span>` : ''}
            <span class="char-meta">${formatChars(e.charCount)}</span>
          </div>
          <h2>${escapeHtml(e.title)}</h2>
          <p>${escapeHtml(e.summary || '')}</p>
        </div>
      </article>
    `
    )
    .join('');

  bindOpenHandlers(listEl, contextIds);
}

function renderTopics() {
  const gridEl = document.getElementById('topicsGrid');
  const statsEl = document.getElementById('topicsStats');
  const items = DATA.entries.filter((e) => e.section === 'topics');
  const totalChars = items.reduce((s, e) => s + e.charCount, 0);

  if (statsEl) statsEl.textContent = `${items.length} 篇 · ${formatChars(totalChars)}`;
  if (!gridEl) return;

  const contextIds = items.map((e) => e.id);
  gridEl.innerHTML = items
    .map(
      (e) => `
      <article class="topic-card" data-open-id="${escapeHtml(e.id)}" role="button" tabindex="0">
        <div class="card-body">
          <div class="card-meta">
            <span>${formatChars(e.charCount)}</span>
            ${e.toc?.length > 1 ? `<span class="chapter-badge">${e.toc.length} 章</span>` : ''}
          </div>
          <h2>${escapeHtml(e.title)}</h2>
          <p>${escapeHtml(e.summary || '')}</p>
        </div>
        <div class="card-footer">
          <span>阅读全文 →</span>
        </div>
      </article>
    `
    )
    .join('');

  bindOpenHandlers(gridEl, contextIds);
}

function bindOpenHandlers(root, contextIds) {
  root.querySelectorAll('[data-open-id]').forEach((el) => {
    const open = () => navigateToEntry(el.dataset.openId, contextIds);
    el.addEventListener('click', (e) => {
      if (e.target.closest('a, button')) return;
      open();
    });
    el.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        open();
      }
    });
  });
}

function navigateToEntry(id, contextIds = null) {
  const entry = entryById.get(id);
  if (!entry) return;

  if (Array.isArray(contextIds) && contextIds.includes(id)) {
    currentEntryList = contextIds.slice();
  } else {
    currentEntryList = DATA.entries.filter((e) => e.section === entry.section).map((e) => e.id);
  }

  const targetHash = `#entry/${encodeURIComponent(id)}`;
  if (location.hash === targetHash) {
    renderEntryPage(id);
    switchView('entry', { scroll: true });
  } else {
    location.hash = targetHash;
  }
}

function renderEntryBlocks(blocks, selfId) {
  const html = [];
  let listOpen = false;
  const closeList = () => {
    if (listOpen) {
      html.push('</ul>');
      listOpen = false;
    }
  };

  for (const b of blocks) {
    if (b.type === 'li') {
      if (!listOpen) {
        html.push('<ul class="reader-list">');
        listOpen = true;
      }
      html.push(`<li>${renderRichParagraph(b.text, selfId)}</li>`);
      continue;
    }
    closeList();
    if (b.type === 'h2') {
      html.push(`<h2 id="${escapeHtml(b.id || '')}">${escapeHtml(b.text)}</h2>`);
    } else if (b.type === 'h3') {
      html.push(`<h3>${escapeHtml(b.text)}</h3>`);
    } else if (b.type === 'quote') {
      html.push(`<blockquote class="reader-quote">${renderRichParagraph(b.text, selfId)}</blockquote>`);
    } else if (b.type === 'hr') {
      html.push('<hr class="reader-hr">');
    } else {
      html.push(`<p>${renderRichParagraph(b.text, selfId)}</p>`);
    }
  }
  closeList();
  return html.join('');
}

function renderEntryPage(id) {
  const entry = entryById.get(id);
  if (!entry) return false;

  lastListView = entry.section;
  if (!currentEntryList.includes(id)) {
    currentEntryList = DATA.entries.filter((e) => e.section === entry.section).map((e) => e.id);
  }
  currentEntryIndex = currentEntryList.indexOf(id);

  entryBackBtn.textContent = `← 返回${sectionLabel(entry.section)}`;
  document.getElementById('entryChars').textContent = formatChars(entry.charCount);

  const kickerParts = [`<span class="section-badge">${sectionLabel(entry.section)}</span>`];
  if (entry.years) kickerParts.push(`<span class="year-badge">${escapeHtml(entry.years)}</span>`);
  document.getElementById('entryKicker').innerHTML = kickerParts.join('');
  document.getElementById('entryTitle').textContent = entry.title;

  const tocBox = document.getElementById('entryToc');
  const tocList = document.getElementById('entryTocList');
  if (entry.toc && entry.toc.length > 1) {
    tocBox.classList.remove('hidden');
    tocList.innerHTML = entry.toc
      .map((t) => `<button type="button" class="toc-chip" data-sub="${escapeHtml(t.id)}">${escapeHtml(t.title)}</button>`)
      .join('');
    tocList.querySelectorAll('.toc-chip').forEach((btn) => {
      btn.addEventListener('click', () => {
        document.getElementById(btn.dataset.sub)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      });
    });
  } else {
    tocBox.classList.add('hidden');
    tocList.innerHTML = '';
  }

  const contentEl = document.getElementById('entryContent');
  if (entry.blocks && entry.blocks.length > 0) {
    contentEl.innerHTML = renderEntryBlocks(entry.blocks, entry.id);
  } else {
    contentEl.innerHTML = (entry.paragraphs || []).map((p) => `<p>${renderRichParagraph(p, entry.id)}</p>`).join('');
  }

  contentEl.querySelectorAll('[data-open-id]').forEach((btn) => {
    btn.addEventListener('click', () => navigateToEntry(btn.dataset.openId));
  });

  prevEntryBtn.disabled = currentEntryIndex <= 0;
  nextEntryBtn.disabled = currentEntryIndex < 0 || currentEntryIndex >= currentEntryList.length - 1;
  return true;
}

function runSearch(query) {
  const q = query.trim();
  if (!q) {
    if (activeView === 'search') applyRouteFromHash({ scroll: false });
    return;
  }

  const lowerQ = q.toLowerCase();
  const matches = [];

  for (const item of DATA.entries) {
    const plainParas = item._plainParas || [];
    const lowerParas = item._lowerParas || [];
    const hitParas = [];
    for (let i = 0; i < lowerParas.length; i += 1) {
      if (lowerParas[i].includes(lowerQ)) hitParas.push(plainParas[i]);
    }
    const metaHay = item._metaHay || '';

    if (metaHay.includes(lowerQ) || hitParas.length > 0) {
      const src = hitParas[0] || item.summary || plainParas[0] || '';
      const pos = src.toLowerCase().indexOf(lowerQ);
      let snippet = pos > 40 ? '…' + src.slice(pos - 35) : src;
      if (snippet.length > 150) snippet = snippet.slice(0, 150) + '…';
      matches.push({
        id: item.id,
        label: `${sectionLabel(item.section)}${item.years ? ` · ${item.years}` : ''}`,
        title: item.title,
        snippet,
        count: hitParas.length || 1,
      });
    }
  }

  switchView('search');
  document.getElementById('searchSummary').textContent = `关键词 “${q}” 共命中 ${matches.length} 篇`;

  const resultsEl = document.getElementById('searchResults');
  if (!matches.length) {
    resultsEl.innerHTML = `<div class="search-empty">未找到包含 “${escapeHtml(q)}” 的内容。</div>`;
    return;
  }

  const regex = new RegExp(`(${escapeRegex(q)})`, 'gi');
  const highlight = (text) =>
    text
      .split(regex)
      .map((part, i) => (i % 2 === 0 ? escapeHtml(part) : `<mark>${escapeHtml(part)}</mark>`))
      .join('');

  const matchIds = matches.map((m) => m.id);
  resultsEl.innerHTML = matches
    .map(
      (m) => `
      <button type="button" class="search-item" data-id="${escapeHtml(m.id)}">
        <span class="search-item-meta">${escapeHtml(m.label)} · 命中 ${m.count} 处</span>
        <span class="search-item-title">${highlight(m.title)}</span>
        <span class="search-item-snippet">${highlight(m.snippet)}</span>
      </button>
    `
    )
    .join('');

  resultsEl.querySelectorAll('.search-item').forEach((el) => {
    el.addEventListener('click', () => navigateToEntry(el.dataset.id, matchIds));
  });
}

function applyRouteFromHash({ scroll = true } = {}) {
  const hash = location.hash;
  const entryMatch = hash.match(/^#entry\/(.+)$/);
  if (entryMatch) {
    const id = decodeURIComponent(entryMatch[1]);
    if (renderEntryPage(id)) {
      switchView('entry', { scroll });
      return;
    }
  }

  const raw = hash.slice(1).toLowerCase();
  if (LIST_VIEWS.has(raw)) {
    if (searchInput) searchInput.value = '';
    switchView(raw, { scroll });
  } else {
    switchView('chronicle', { scroll });
  }
}

function mountArchive(archiveData) {
  DATA = normalizeArchiveData(archiveData);
  buildIndex();

  authGate.classList.add('hidden');
  archiveApp.classList.remove('hidden');
  lockBtn.classList.remove('hidden');

  const introTextEl = document.getElementById('memoryIntroText');
  const introEl = document.getElementById('memoryIntro');
  if (introTextEl && introEl) {
    const intro = (DATA.meta?.intro || '').trim();
    introTextEl.textContent = intro;
    introEl.classList.toggle('hidden', !intro);
  }

  renderChronicle();
  renderTopics();

  if (!appInitialized) {
    bindAppEvents();
    appInitialized = true;
  }

  applyRouteFromHash({ scroll: false });
}

function setRefreshState(state, title) {
  if (!refreshBtn) return;
  refreshBtn.dataset.state = state;
  if (state === 'syncing') refreshBtn.setAttribute('aria-busy', 'true');
  else refreshBtn.removeAttribute('aria-busy');
  refreshBtn.title = title;
  refreshBtn.setAttribute('aria-label', title);
}

async function refreshFromRemote() {
  if (syncBusy || !accessToken) return;
  syncBusy = true;
  setRefreshState('syncing', '正在检查 Memory 更新…');
  try {
    const res = await readRepoFile('memory/archive.json', accessToken, {
      cacheKey: MEMORY_CACHE_KEY,
      force: true,
    });
    if (res.status !== 'ready') {
      setRefreshState('error', '无法更新 Memory（点击重试）');
      return;
    }
    mountArchive(JSON.parse(res.text));
    setRefreshState('ok', 'Memory 已同步 · 点击检查更新');
  } catch {
    setRefreshState('error', '无法更新 Memory（点击重试）');
  } finally {
    syncBusy = false;
  }
}

function bindAppEvents() {
  let searchTimer = null;
  searchInput?.addEventListener('input', (e) => {
    if (e.isComposing) return;
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => runSearch(e.target.value), 150);
  });
  searchInput?.addEventListener('compositionend', (e) => {
    clearTimeout(searchTimer);
    runSearch(e.target.value);
  });
  clearSearchBtn?.addEventListener('click', () => {
    searchInput.value = '';
    switchView(lastListView);
    searchInput.focus();
  });

  entryBackBtn?.addEventListener('click', () => {
    location.hash = `#${lastListView || 'chronicle'}`;
  });

  prevEntryBtn?.addEventListener('click', () => {
    if (currentEntryIndex > 0) navigateToEntry(currentEntryList[currentEntryIndex - 1], currentEntryList);
  });
  nextEntryBtn?.addEventListener('click', () => {
    if (currentEntryIndex >= 0 && currentEntryIndex < currentEntryList.length - 1) {
      navigateToEntry(currentEntryList[currentEntryIndex + 1], currentEntryList);
    }
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === '/' && document.activeElement?.tagName !== 'INPUT' && document.activeElement?.tagName !== 'TEXTAREA') {
      e.preventDefault();
      searchInput?.focus();
    }
  });

  window.addEventListener('hashchange', () => {
    if (DATA) applyRouteFromHash({ scroll: true });
  });

  refreshBtn?.addEventListener('click', refreshFromRemote);
  lockBtn?.addEventListener('click', () => standaloneLock?.());
}

async function startStandalone() {
  authGate.classList.remove('hidden');
  const loading = document.getElementById('wikiLoading');
  const errorPanel = document.getElementById('wikiError');
  const description = errorPanel.querySelector('.auth-desc');
  const actionLink = document.getElementById('wikiErrorLink');
  const showError = (message, { linkHref = '/login/?next=memory', linkText = '前往登录' } = {}) => {
    loading.classList.add('hidden');
    description.textContent = message;
    if (actionLink) {
      actionLink.href = linkHref;
      actionLink.textContent = linkText;
    }
    errorPanel.classList.remove('hidden');
  };

  let concealed = false;
  let session;
  let timer;
  const conceal = () => {
    clearTimeout(timer);
    concealed = true;
    DATA = null;
    accessToken = '';
    if (searchInput) searchInput.value = '';
    archiveApp.classList.add('hidden');
    archiveApp.replaceChildren();
    authGate.classList.remove('hidden');
    loading.classList.remove('hidden');
    errorPanel.classList.add('hidden');
    entryById.clear();
    targetByTitle.clear();
    currentEntryList = [];
  };

  window.addEventListener('pagehide', conceal);
  window.addEventListener('pageshow', (event) => {
    if (event.persisted) location.reload();
  });

  try {
    const verify = async (key) => {
      const local = readLocalVault();
      if (local && await verifyContentKey(local.vault, key)) return true;
      const published = await readPublishedVault();
      return Boolean(published && await verifyContentKey(published, key));
    };

    standaloneLock = () => {
      clearSession();
      clearPrivateRepoCaches();
      if (location.hash && location.hash !== '#chronicle') {
        safeSet(sessionStorage, returnKey, location.hash);
      }
      conceal();
      location.replace(accessPath('memory'));
    };

    session = await readSession();
    if (concealed) return;
    if (!session || !await verify(session.rawKey) || session.expires <= Date.now()) {
      if (!concealed) standaloneLock();
      return;
    }
    if (concealed) return;

    const pending = safeGet(sessionStorage, returnKey);
    safeRemove(sessionStorage, returnKey);
    if (!location.hash && pending && /^#(?:chronicle|topics|entry\/[A-Za-z0-9_%-]+)$/.test(pending)) {
      history.replaceState(history.state, '', pending);
    }

    const access = await loadPrivateAccess(session.rawKey);
    session.rawKey.fill(0);
    if (concealed) return;
    accessToken = access.token || '';
    if (!accessToken) {
      showError('尚未配置数据访问令牌。请前往「系统设置 → 数据同步」保存具备 meta_private 权限的 GitHub PAT。', {
        linkHref: '/settings/?tab=sync',
        linkText: '前往系统设置配置令牌',
      });
      return;
    }

    const res = await readRepoFile('memory/archive.json', accessToken, { cacheKey: MEMORY_CACHE_KEY });
    if (concealed) return;
    if (res.status !== 'ready') {
      if (res.status === 'auth-error') {
        showError('GitHub 令牌无效、已过期或缺少 meta_private 读取权限。请前往系统设置更新令牌。', {
          linkHref: '/settings/?tab=sync',
          linkText: '前往系统设置更新令牌',
        });
      } else if (res.status === 'not-found') {
        showError('尚未在 meta_private 中生成 memory/archive.json。请在 meta_private 的 Actions 运行一次 Sync Memory。', {
          linkHref: '/',
          linkText: '返回 Private Suite',
        });
      } else {
        showError('暂时无法读取 Memory 归档，请检查网络后刷新重试。', {
          linkHref: '/memory/',
          linkText: '刷新重试',
        });
      }
      return;
    }

    const archive = JSON.parse(res.text);
    if (session.expires <= Date.now()) {
      standaloneLock();
      return;
    }
    mountArchive(archive);
    setRefreshState('ok', 'Memory 已同步 · 点击检查更新');
    timer = setTimeout(standaloneLock, Math.max(0, session.expires - Date.now()));
  } catch {
    if (!concealed) {
      showError('无法载入 Memory 归档，请刷新后重试。', {
        linkHref: '/memory/',
        linkText: '刷新重试',
      });
    }
  } finally {
    session?.rawKey.fill(0);
  }
}

if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('/sw.js', { scope: '/' }).catch(() => {});
}

startStandalone();

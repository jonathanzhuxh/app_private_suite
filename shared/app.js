import { encode, unlockWithContentKey } from './vault.js?v=1';
import { accessPath, PRIVATE_MODULES, PRIVATE_SYSTEM_CARDS, PROJECTS, safeRoute } from './routes.js?v=6';
import { clearSession, readSession } from './session.js?v=1';
import { fingerprint as archiveFingerprint, readLocalVault, readPublishedVault, saveLocalVault } from './vault-store.js?v=1';

const el = (id) => document.getElementById(id);
let vault = null;
let publishedVault = null;
let vaultBase = null;
let checkingPublication = false;
let session = null;
let sessionExpires = 0;
let expiryTimer = null;
let ready = false;
let generation = 0;

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

const CARD_ICONS = Object.freeze({
  memory: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 19.5v-15A2.5 2.5 0 0 1 6.5 2H20v20H6.5a2.5 2.5 0 0 1 0-5H20"/><path d="M8 7h8"/><path d="M8 11h6"/></svg>',
  resume: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8Z"/><path d="M14 2v6h6"/><circle cx="10" cy="13" r="2"/><path d="M7 18a3 3 0 0 1 6 0"/><path d="M15 13h2"/><path d="M15 17h2"/></svg>',
  career: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="7" width="18" height="13" rx="2"/><path d="M8 7V5a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/><path d="M3 13h18"/></svg>',
  newspaper: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 22h16a2 2 0 0 0 2-2V4a2 2 0 0 0-2-2H8a2 2 0 0 0-2 2v16a2 2 0 0 1-2 2Zm0 0a2 2 0 0 1-2-2v-9c0-1.1.9-2 2-2h2"/><path d="M18 14h-8"/><path d="M15 18h-5"/><path d="M10 6h8v4h-8V6Z"/></svg>',
  accounts: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="4"/><path d="M16 8v5a3 3 0 0 0 6 0v-1a10 10 0 1 0-4 8"/></svg>',
  sandbox: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><polygon points="3 6 9 3 15 6 21 3 21 18 15 21 9 18 3 21"/><line x1="9" y1="3" x2="9" y2="18"/><line x1="15" y1="6" x2="15" y2="21"/></svg>',
  security: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10Z"/><path d="m9.5 12 1.8 1.8 3.7-3.8"/></svg>',
  sync: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12a9 9 0 0 0-9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/><path d="M3 12a9 9 0 0 0 9 9 9.75 9.75 0 0 0 6.74-2.74L21 16"/><path d="M16 16h5v5"/></svg>',
});

function legacyRoute() {
  return safeRoute(location.hash.slice(1));
}

function hasLocalChanges() {
  return Boolean(vault && archiveFingerprint(vault) !== vaultBase);
}

function buildSandboxHandoffUrl(rawKey, expires) {
  const base = PROJECTS.get('sandbox') || 'https://sandbox.jonathanzhuxh.com/';
  if (!rawKey || rawKey.length !== 32 || !Number.isFinite(expires) || expires <= Date.now()) {
    return base;
  }
  return `${base}#k=${encode(rawKey)}&exp=${expires}`;
}

function renderCard(item) {
  const iconSvg = CARD_ICONS[item.slug] || '';
  const relAttr = item.external ? ' rel="noopener noreferrer"' : '';
  const handoffAttr = item.slug === 'sandbox' ? ' data-handoff="sandbox"' : '';
  return `
    <a class="proj-card priv-compact-card" href="${escapeHtml(item.path)}"${relAttr}${handoffAttr}>
      <div class="priv-card-head">
        <span class="priv-card-icon priv-icon-${escapeHtml(item.slug)}" aria-hidden="true">${iconSvg}</span>
        <h3 class="proj-title">${escapeHtml(item.title)}</h3>
      </div>
      <p class="proj-desc">${escapeHtml(item.subtitle)}</p>
    </a>`;
}

function renderModules() {
  const grid = el('module-grid');
  if (!grid || !session) return;
  grid.innerHTML = PRIVATE_MODULES.map((m) => renderCard(m)).join('');
}

function renderSystemCards() {
  const grid = el('system-grid');
  if (!grid || !session) return;
  grid.innerHTML = PRIVATE_SYSTEM_CARDS.map((c) => renderCard(c)).join('');
}

function render() {
  const unlocked = Boolean(session);
  el('space-loading').hidden = unlocked;
  el('space-header').hidden = !unlocked;
  el('private-nav').hidden = !unlocked;
  el('dashboard').hidden = !unlocked;
  el('pending-changes').hidden = !unlocked || !hasLocalChanges();
  if (unlocked) {
    const badge = el('member-badge');
    if (badge) {
      const owner = String(session.contents?.name || '').trim();
      badge.textContent = owner ? `${owner} · 个人专属空间` : '个人专属空间';
    }
    renderModules();
    renderSystemCards();
  }
}

function conceal() {
  clearTimeout(expiryTimer);
  generation += 1;
  session?.rawKey.fill(0);
  session = null;
  sessionExpires = 0;
  render();
}

function lock() {
  clearSession();
  conceal();
  location.replace(accessPath(''));
}

async function checkPublication() {
  if (!ready || checkingPublication || document.hidden) return;
  checkingPublication = true;
  try {
    const latest = await readPublishedVault();
    if (!latest) return;
    const fp = archiveFingerprint(latest);
    if (fp === archiveFingerprint(publishedVault)) return;
    publishedVault = latest;
    if (fp === archiveFingerprint(vault)) {
      vaultBase = fp;
      saveLocalVault(vault, vaultBase);
      render();
    }
  } catch {
    // Keep current state until next check succeeds.
  } finally {
    checkingPublication = false;
  }
}

async function init() {
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('/sw.js', { scope: '/' }).catch(() => {});
  }
  const route = legacyRoute();
  if (route === 'settings') {
    location.replace('/settings/');
    return;
  }
  const saved = await readSession();
  if (!saved) {
    location.replace(accessPath(route));
    return;
  }
  if (PROJECTS.has(route)) {
    const dest = route === 'sandbox'
      ? buildSandboxHandoffUrl(saved.rawKey, saved.expires)
      : PROJECTS.get(route);
    saved.rawKey.fill(0);
    location.replace(dest);
    return;
  }
  const local = readLocalVault();
  try {
    publishedVault = await readPublishedVault();
    ready = true;
    vaultBase = archiveFingerprint(publishedVault);
    vault = local && local.base === vaultBase ? local.vault : publishedVault;
  } catch {
    vault = local?.vault ?? null;
    vaultBase = local?.base ?? null;
  }
  const started = generation;
  try {
    if (!vault) throw new Error('Missing vault');
    const opened = await unlockWithContentKey(vault, saved.rawKey);
    if (started !== generation) {
      opened.rawKey.fill(0);
      return;
    }
    session = opened;
    sessionExpires = saved.expires;
    const remaining = Math.max(0, saved.expires - Date.now());
    if (remaining < 2147483647) {
      expiryTimer = setTimeout(lock, remaining);
    }
    render();
  } catch {
    saved.rawKey.fill(0);
    clearSession();
    location.replace(accessPath(''));
  }
}

el('module-grid')?.addEventListener('click', (event) => {
  const link = event.target.closest?.('a[data-handoff="sandbox"]');
  if (!link) return;
  if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;
  if (!session?.rawKey || session.rawKey.length !== 32 || !Number.isFinite(sessionExpires) || sessionExpires <= Date.now()) {
    return;
  }
  event.preventDefault();
  location.assign(buildSandboxHandoffUrl(session.rawKey, sessionExpires));
});

el('lock')?.addEventListener('click', lock);
window.addEventListener('hashchange', () => {
  const route = legacyRoute();
  if (route === 'settings') location.replace('/settings/');
  else if (route === 'sandbox') location.replace(buildSandboxHandoffUrl(session?.rawKey, sessionExpires));
  else if (PROJECTS.has(route)) location.replace(PROJECTS.get(route));
});
window.addEventListener('pagehide', conceal);
window.addEventListener('pageshow', (event) => {
  if (event.persisted && !session) location.reload();
});
window.addEventListener('focus', checkPublication);
document.addEventListener('visibilitychange', checkPublication);

init();

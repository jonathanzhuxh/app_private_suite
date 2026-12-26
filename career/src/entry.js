import { accessPath } from '/shared/routes.js?v=7';
import { clearPrivateRepoCaches } from '/shared/private-repo.js?v=4';
import { clearSession, readSession } from '/shared/session.js?v=1';
import { verifyContentKey } from '/shared/vault.js?v=1';
import { deriveWriteTokenKey } from '/shared/write-token.js?v=1';
import { createObsidianConnection } from './obsidian.js?v=7';
import { readLocalVault, readPublishedVault } from '/shared/vault-store.js?v=1';

const MODULE_KEY = document.documentElement.dataset.module === 'resume' ? 'resume' : 'career';
const IS_RESUME = MODULE_KEY === 'resume';

const app = document.getElementById('career-app');
const status = document.getElementById('entry-status');
const error = document.getElementById('entry-error');
const lockButton = document.getElementById('career-lock');

const scripts = IS_RESUME
  ? [
      '/career/src/markdown.js?v=8',
      '/career/src/compatibility.js?v=6',
      '/career/src/i18n.js?v=7',
      '/career/src/ui-shared.js?v=1',
      '/resume/src/app.js?v=2',
    ]
  : [
      '/career/src/markdown.js?v=8',
      '/career/templates/cv.js?v=3',
      '/career/src/compatibility.js?v=6',
      '/career/src/i18n.js?v=7',
      '/career/src/docx.js?v=4',
      '/career/src/ui-shared.js?v=1',
      '/career/src/app.js?v=22',
    ];

let expiryTimer;
const lifecycle = new AbortController();

async function verify(rawKey) {
  const local = readLocalVault();
  if (local && await verifyContentKey(local.vault, rawKey)) return true;
  const published = await readPublishedVault();
  return Boolean(published && await verifyContentKey(published, rawKey));
}

function loadScript(path) {
  return new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = path;
    script.onload = resolve;
    script.onerror = reject;
    document.head.append(script);
  });
}

function conceal() {
  clearTimeout(expiryTimer);
  lifecycle.abort();
  app.hidden = true;
  const toast = document.getElementById('save-toast');
  if (toast) toast.hidden = true;
}

function lock() {
  clearSession();
  clearPrivateRepoCaches();
  try { localStorage.removeItem('career-studio-v02'); } catch {}
  conceal();
  location.replace(accessPath(MODULE_KEY));
}

function showError(message) {
  status.hidden = true;
  error.textContent = message;
  error.hidden = false;
}

async function start() {
  let session;
  let geminiKey;
  let sharedWriteTokenKey;
  try {
    session = await readSession();
    if (lifecycle.signal.aborted) return;
    if (!session || !await verify(session.rawKey) || session.expires <= Date.now()) {
      if (!lifecycle.signal.aborted) lock();
      return;
    }
    if (lifecycle.signal.aborted) return;
    if (!IS_RESUME) {
      const { deriveGeminiKey } = await import('/shared/gemini-config.js?v=2');
      geminiKey = await deriveGeminiKey(session.rawKey);
    }
    sharedWriteTokenKey = await deriveWriteTokenKey(session.rawKey);
    if (lifecycle.signal.aborted) return;
  } catch {
    if (!lifecycle.signal.aborted) showError('暂时无法验证私人档案，请刷新后重试。');
    return;
  } finally {
    session?.rawKey.fill(0);
  }
  if (lifecycle.signal.aborted) return;

  expiryTimer = setTimeout(lock, Math.max(0, session.expires - Date.now()));
  try {
    for (const script of scripts) await loadScript(script);
    if (lifecycle.signal.aborted) return;
    await createObsidianConnection(lifecycle.signal, sharedWriteTokenKey).restore();
    if (lifecycle.signal.aborted) return;
    if (!IS_RESUME) {
      const { createGeminiClient } = await import('./gemini.js?v=5');
      await createGeminiClient(geminiKey, lifecycle.signal).restore();
      if (lifecycle.signal.aborted) return;
    }
    if (session.expires <= Date.now()) {
      lock();
      return;
    }
    const url = new URL(location.href);
    if (url.searchParams.has('entry')) {
      url.searchParams.delete('entry');
      history.replaceState(history.state, '', url);
    }
    lockButton.addEventListener('click', lock);
    status.hidden = true;
    app.hidden = false;
  } catch {
    if (!lifecycle.signal.aborted) {
      showError(IS_RESUME ? '暂时无法加载职业档案，请刷新后重试。' : '暂时无法加载 Career，请刷新后重试。');
    }
  }
}

window.addEventListener('pagehide', conceal);
window.addEventListener('pageshow', event => {
  if (event.persisted) location.reload();
});
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('/sw.js', { scope: '/' }).catch(() => {});
}
start();

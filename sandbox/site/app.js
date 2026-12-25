import { accessPath } from '/shared/routes.js?v=5';
import { clearPrivateRepoCaches } from '/shared/private-repo.js?v=3';
import { clearSession, readSession } from '/shared/session.js?v=1';
import { verifyContentKey } from '/shared/vault.js?v=1';
import { readLocalVault, readPublishedVault } from '/shared/vault-store.js?v=1';

const app = document.getElementById('sandbox-app');
const status = document.getElementById('entry-status');
const error = document.getElementById('entry-error');
const lockButton = document.getElementById('sandbox-lock');
let expiryTimer;

async function verify(rawKey) {
  const local = readLocalVault();
  if (local && await verifyContentKey(local.vault, rawKey)) return true;
  const published = await readPublishedVault();
  return Boolean(published && await verifyContentKey(published, rawKey));
}

function lock() {
  clearTimeout(expiryTimer);
  clearSession();
  clearPrivateRepoCaches();
  app.hidden = true;
  location.replace(accessPath('sandbox'));
}

async function start() {
  let session;
  try {
    session = await readSession();
    if (!session || !await verify(session.rawKey) || session.expires <= Date.now()) {
      lock();
      return;
    }
  } catch {
    status.hidden = true;
    error.textContent = '暂时无法验证私人档案，请刷新后重试。';
    error.hidden = false;
    return;
  } finally {
    session?.rawKey.fill(0);
  }

  expiryTimer = setTimeout(lock, Math.max(0, session.expires - Date.now()));
  lockButton.addEventListener('click', lock);
  status.hidden = true;
  app.hidden = false;
}

window.addEventListener('pagehide', () => {
  clearTimeout(expiryTimer);
  app.hidden = true;
});
window.addEventListener('pageshow', (event) => {
  if (event.persisted) location.reload();
});
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('/sw.js', { scope: '/' }).catch(() => {});
}
start();

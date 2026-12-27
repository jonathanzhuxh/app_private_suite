import { byId as el } from './dom.js?v=33';
import { bindBFCacheGuard, lockModule, registerServiceWorker } from './module-boot.js?v=33';
import { downloadJson } from './private-repo.js?v=33';
import { accessPath } from './routes.js?v=33';
import { clearSession, readSession } from './session.js?v=33';
import {
  addPasskey, changePassword, decode, fingerprint as archiveFingerprint, random,
  readLocalVault, readPublishedVault, removePasskey, saveLocalVault, unlockWithContentKey,
} from './vault.js?v=33';
import {
  clearSharedWriteToken, deriveWriteTokenKey, loadSharedWriteToken,
  maskWriteToken, saveSharedWriteToken,
} from './write-token.js?v=33';
import {
  clearSharedGeminiKey, deriveGeminiKey, loadSharedGeminiKey, maskGeminiKey,
  readGeminiModel, saveGeminiModel, saveSharedGeminiKey,
} from './gemini-config.js?v=33';

const passwordForm = el('change-password');
const writeTokenForm = el('write-token-form');
const geminiForm = el('gemini-form');
const canUsePasskey = Boolean(window.PublicKeyCredential && navigator.credentials);

const TAB_LABELS = Object.freeze({
  security: '安全设置',
  sync: '数据同步',
});

let vault = null;
let publishedVault = null;
let vaultBase = null;
let checkingPublication = false;
let session = null;
let sessionExpires = 0;
let activeTab = 'security';
let writeTokenKey = null;
let activeWriteToken = '';
let writeTokenSource = '';
let pendingWriteTokenBox = null;
let geminiKey = null;
let activeGeminiKey = '';
let geminiKeySource = '';
let pendingGeminiKeyBox = null;
let expiryTimer = null;
let pendingPasskey = null;
let ready = false;
let busy = false;
let generation = 0;

function normalizeTab(rawTab) {
  return ['security', 'sync'].includes(rawTab) ? rawTab : 'security';
}

function readTabFromUrl() {
  try {
    const params = new URLSearchParams(location.search);
    return params.get('tab') || 'security';
  } catch {
    return 'security';
  }
}

function setActiveTab(tab, { updateUrl = true } = {}) {
  activeTab = normalizeTab(tab);

  for (const key of ['security', 'sync']) {
    const panel = el(`panel-${key}`);
    if (panel) panel.hidden = key !== activeTab;
  }

  const subnav = el('settings-subnav');
  if (subnav) {
    let activeBtn = null;
    for (const btn of subnav.querySelectorAll('button[data-tab]')) {
      const active = btn.dataset.tab === activeTab;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-pressed', active ? 'true' : 'false');
      if (active) activeBtn = btn;
    }
    if (activeBtn && window.innerWidth <= 820) {
      activeBtn.scrollIntoView({ inline: 'center', block: 'nearest', behavior: 'smooth' });
    }
  }

  const label = TAB_LABELS[activeTab] || '系统管理';
  document.title = `${label} · Private Suite`;

  if (updateUrl) {
    try {
      const url = new URL(location.href);
      url.searchParams.set('tab', activeTab);
      history.replaceState(null, '', url.pathname + url.search + url.hash);
    } catch {
      // Ignore history API errors in restricted contexts.
    }
  }
}

function status(message = '', error = false) {
  const feedback = el('status');
  feedback.textContent = message;
  feedback.hidden = !message;
  feedback.toggleAttribute('data-error', error);
}

function saveLocal() {
  return saveLocalVault(vault, vaultBase);
}

function hasLocalChanges() {
  return Boolean(vault && archiveFingerprint(vault) !== vaultBase);
}

function renderWriteToken() {
  const stateEl = el('write-token-state');
  const clearBtn = el('clear-write-token');
  const dlBtn = el('download-write-token');
  const noteEl = el('write-token-upload-note');
  if (!stateEl) return;
  const connected = Boolean(activeWriteToken);
  stateEl.toggleAttribute('data-connected', connected);
  if (connected) {
    const scopeText = writeTokenSource === 'remote' ? '全设备已共享' : '仅本设备生效';
    stateEl.textContent = `✓ 已启用统一回写（${maskWriteToken(activeWriteToken)} · ${scopeText}）`;
  } else {
    stateEl.textContent = '未配置统一回写令牌（保存后 Private Suite 各应用自动共享）';
  }
  if (clearBtn) clearBtn.hidden = !connected;
  if (dlBtn) dlBtn.hidden = !pendingWriteTokenBox;
  if (noteEl) noteEl.hidden = !pendingWriteTokenBox;
}

function renderGemini() {
  const modelEl = el('gemini-model');
  const stateEl = el('gemini-key-state');
  const clearBtn = el('gemini-key-clear');
  const dlBtn = el('gemini-key-download');
  const noteEl = el('gemini-key-upload-note');
  if (modelEl) modelEl.value = readGeminiModel();
  if (!stateEl) return;
  const connected = Boolean(activeGeminiKey);
  stateEl.toggleAttribute('data-connected', connected);
  if (connected) {
    const scopeText = geminiKeySource === 'remote' ? '全设备已共享' : '仅本设备生效';
    stateEl.textContent = `✓ 已配置 Gemini API Key（${maskGeminiKey(activeGeminiKey)} · ${scopeText}）`;
  } else {
    stateEl.textContent = '未配置 Gemini API Key（保存后 Career 等浏览器端 AI 功能即可使用）';
  }
  if (clearBtn) clearBtn.hidden = !connected;
  if (dlBtn) dlBtn.hidden = !pendingGeminiKeyBox;
  if (noteEl) noteEl.hidden = !pendingGeminiKeyBox;
}

function renderSessionSecurity(ownerName) {
  if (el('session-member')) el('session-member').textContent = ownerName || '—';
  if (el('session-mode')) el('session-mode').textContent = '标准会话（8 小时）';
  if (el('session-expires')) {
    el('session-expires').textContent = sessionExpires > 0
      ? new Date(sessionExpires).toLocaleString('zh-CN', { hour12: false })
      : '—';
  }
}

function render() {
  const unlocked = Boolean(session);
  el('settings-loading').hidden = unlocked;
  el('settings-header').hidden = !unlocked;
  if (el('settings-subnav')) el('settings-subnav').hidden = !unlocked;
  el('settings').hidden = !unlocked;
  if (!unlocked) return;

  const ownerName = String(session.contents?.name || '').trim();
  const pendingVault = hasLocalChanges();

  if (el('account-name')) el('account-name').value = ownerName;
  if (el('enroll')) el('enroll').hidden = !canUsePasskey || Boolean(vault?.passkey);
  if (el('remove-passkey')) el('remove-passkey').hidden = !vault?.passkey;
  if (el('passkey-state')) {
    el('passkey-state').textContent = vault?.passkey
      ? '当前加密档案已设置通行密钥（FaceID / 指纹）。'
      : '当前加密档案尚未设置通行密钥。';
  }
  if (el('enroll')) el('enroll').textContent = pendingPasskey ? '完成通行密钥绑定' : '设置本机通行密钥';
  if (el('security-vault-notice')) el('security-vault-notice').hidden = !pendingVault;
  if (el('publish-note')) el('publish-note').hidden = !pendingVault;

  setActiveTab(activeTab, { updateUrl: false });
  renderSessionSecurity(ownerName);
  renderWriteToken();
  renderGemini();
}

function conceal() {
  clearTimeout(expiryTimer);
  generation += 1;
  session?.rawKey.fill(0);
  session = null;
  sessionExpires = 0;
  writeTokenKey = null;
  activeWriteToken = '';
  writeTokenSource = '';
  pendingWriteTokenBox = null;
  geminiKey = null;
  activeGeminiKey = '';
  geminiKeySource = '';
  pendingGeminiKeyBox = null;
  pendingPasskey = null;
  passwordForm?.reset();
  writeTokenForm?.reset();
  geminiForm?.reset();
  status();
  render();
}

async function showUnlocked(opened, started, expires) {
  if (started !== generation) {
    opened.rawKey.fill(0);
    return;
  }
  session = opened;
  sessionExpires = Number(expires || 0);
  activeTab = normalizeTab(readTabFromUrl());
  const remaining = Math.max(0, expires - Date.now());
  if (remaining < 2147483647) {
    expiryTimer = setTimeout(lock, remaining);
  }
  status();
  setActiveTab(activeTab, { updateUrl: true });
  render();
  try {
    const [tokenKey, gemKey] = await Promise.all([
      deriveWriteTokenKey(opened.rawKey),
      deriveGeminiKey(opened.rawKey),
    ]);
    if (started !== generation) return;
    writeTokenKey = tokenKey;
    geminiKey = gemKey;
    const [tokenRes, geminiRes] = await Promise.allSettled([
      loadSharedWriteToken(tokenKey),
      loadSharedGeminiKey(gemKey),
    ]);
    if (started !== generation) return;
    if (tokenRes.status === 'fulfilled') {
      activeWriteToken = tokenRes.value.token;
      writeTokenSource = tokenRes.value.source;
      renderWriteToken();
    }
    if (geminiRes.status === 'fulfilled') {
      activeGeminiKey = geminiRes.value.apiKey;
      geminiKeySource = geminiRes.value.source;
      renderGemini();
    }
  } catch {
    // Keep settings usable even if shared credential load fails.
  }
}

async function run(callback, fallback) {
  if (busy) return;
  busy = true;
  const controls = [...document.querySelectorAll('button, input, select')];
  for (const node of controls) node.disabled = true;
  status();
  const started = generation;
  try {
    await callback(started);
  } catch (err) {
    if (started === generation) status(err?.userMessage || fallback, true);
  } finally {
    busy = false;
    for (const node of controls) node.disabled = false;
  }
}

function extensionOutput(credential) {
  const first = credential?.getClientExtensionResults().prf?.results?.first;
  return first ? new Uint8Array(first) : null;
}

function evaluatePasskey(id, salt) {
  return navigator.credentials.get({
    publicKey: {
      challenge: random(32),
      allowCredentials: [{ type: 'public-key', id: decode(id) }],
      userVerification: 'required',
      extensions: { prf: { eval: { first: salt } } },
    },
  });
}

el('enroll')?.addEventListener('click', () => {
  run(async (started) => {
    if (!session || vault.passkey) return;
    let output;
    if (!pendingPasskey) {
      const salt = random(32);
      const credential = await navigator.credentials.create({
        publicKey: {
          challenge: random(32),
          rp: { name: 'Private Suite' },
          user: { id: random(32), name: session.contents.name, displayName: session.contents.name },
          pubKeyCredParams: [{ type: 'public-key', alg: -7 }, { type: 'public-key', alg: -257 }],
          authenticatorSelection: { residentKey: 'preferred', userVerification: 'required' },
          attestation: 'none',
          extensions: { prf: { eval: { first: salt } } },
        },
      });
      if (started !== generation) return;
      const prf = credential?.getClientExtensionResults().prf;
      if (!prf?.enabled && !prf?.results?.first) throw new Error('PRF unsupported');
      pendingPasskey = { id: credential.id, salt };
      output = extensionOutput(credential);
      if (!output) {
        render();
        status('请再点一次「完成通行密钥绑定」完成验证。');
        return;
      }
    } else {
      output = extensionOutput(await evaluatePasskey(pendingPasskey.id, pendingPasskey.salt));
    }
    if (started !== generation) {
      output?.fill(0);
      return;
    }
    if (!output) throw new Error('No PRF output');
    try {
      const updated = await addPasskey(vault, session.rawKey, pendingPasskey.id, pendingPasskey.salt, output);
      if (started !== generation) return;
      vault = updated;
      pendingPasskey = null;
      const saved = saveLocal();
      render();
      status(saved ? '通行密钥已添加！请下载新版 vault.json 并上传至 app_private_suite 仓库根目录以同步所有设备。' : '通行密钥已添加，请下载新版 vault.json。');
    } finally {
      output.fill(0);
    }
  }, '此设备或浏览器未完成通行密钥设置。你仍可使用密码解锁。');
});

el('remove-passkey')?.addEventListener('click', () => {
  if (!session || busy || !vault?.passkey) return;
  if (!window.confirm('移除这份档案的通行密钥？你仍可使用现有的用户名和密码。')) return;
  vault = removePasskey(vault);
  pendingPasskey = null;
  const saved = saveLocal();
  render();
  status(saved ? '已移除通行密钥。请下载新版 vault.json 并上传至 app_private_suite 仓库根目录同步。' : '已移除通行密钥，请下载新版 vault.json 以保存。');
});

function handleDownloadVault() {
  if (!session || !vault) return;
  downloadJson('vault.json', vault);
}

el('download')?.addEventListener('click', handleDownloadVault);
el('security-download-vault')?.addEventListener('click', handleDownloadVault);

writeTokenForm?.addEventListener('submit', (event) => {
  event.preventDefault();
  if (!session) return;
  const input = el('write-token-input');
  const pat = input.value.trim();
  if (!pat) return;
  run(async (started) => {
    const key = writeTokenKey || await deriveWriteTokenKey(session.rawKey);
    if (started !== generation) return;
    writeTokenKey = key;
    try {
      const result = await saveSharedWriteToken(key, pat);
      if (started !== generation) return;
      activeWriteToken = pat;
      writeTokenSource = result.shared ? 'remote' : 'local';
      pendingWriteTokenBox = result.shared ? null : result.box;
      input.value = '';
      renderWriteToken();
      status(
        result.shared
          ? `统一回写令牌已保存（${result.masked}），并已同步至全站所有设备与应用。`
          : `统一回写令牌已保存至本设备（${result.masked}）。如需跨设备共享，请给 PAT 勾选 app_private_suite 写权限后重存，或下载上传 write-token.enc.json。`,
      );
    } catch (err) {
      const wrapped = new Error(err?.message || '保存统一回写令牌失败');
      wrapped.userMessage = err?.message || '保存统一回写令牌失败，请检查令牌权限或网络。';
      throw wrapped;
    }
  }, '保存统一回写令牌失败，请检查令牌权限或网络。');
});

el('clear-write-token')?.addEventListener('click', () => {
  if (!session || busy) return;
  if (!window.confirm('清除统一回写令牌？清除后各私人应用将暂停自动写回 meta_private，直到重新配置。')) return;
  run(async (started) => {
    const prev = activeWriteToken;
    const { removedRemote } = await clearSharedWriteToken(prev);
    if (started !== generation) return;
    activeWriteToken = '';
    writeTokenSource = '';
    pendingWriteTokenBox = null;
    writeTokenForm?.reset();
    renderWriteToken();
    status(removedRemote ? '已清除本设备与远端共享的统一回写令牌。' : '已清除本设备的统一回写令牌。');
  }, '清除统一回写令牌失败。');
});

el('download-write-token')?.addEventListener('click', () => {
  if (!pendingWriteTokenBox) return;
  downloadJson('write-token.enc.json', pendingWriteTokenBox);
});

el('gemini-model')?.addEventListener('change', (event) => {
  if (!session) return;
  const chosen = saveGeminiModel(event.target.value);
  event.target.value = chosen;
  status(`已切换 Gemini 默认模型为 ${chosen}。`);
});

geminiForm?.addEventListener('submit', (event) => {
  event.preventDefault();
  if (!session) return;
  const input = el('gemini-api-key');
  const apiKey = input.value.trim();
  if (!apiKey) {
    status('请先输入 Gemini API Key。', true);
    return;
  }
  run(async (started) => {
    const key = geminiKey || await deriveGeminiKey(session.rawKey);
    if (started !== generation) return;
    geminiKey = key;
    let pat = activeWriteToken;
    if (!pat) {
      const tokenKey = writeTokenKey || await deriveWriteTokenKey(session.rawKey);
      if (started !== generation) return;
      writeTokenKey = tokenKey;
      const loaded = await loadSharedWriteToken(tokenKey).catch(() => ({ token: '', source: '' }));
      if (started !== generation) return;
      pat = loaded.token || '';
    }
    const result = await saveSharedGeminiKey(key, apiKey, pat);
    if (started !== generation) return;
    activeGeminiKey = apiKey;
    geminiKeySource = result.savedRemote ? 'remote' : 'local';
    pendingGeminiKeyBox = result.savedRemote ? null : result.box;
    input.value = '';
    renderGemini();
    status(
      result.savedRemote
        ? `Gemini API Key 已加密保存（${maskGeminiKey(apiKey)}），并已同步至全站所有设备。`
        : `Gemini API Key 已加密保存至本设备（${maskGeminiKey(apiKey)}）。如需跨设备共享，请先配置带 app_private_suite 写权限的统一令牌后重存，或下载上传 gemini-key.enc.json。`,
    );
  }, '加密保存 Gemini API Key 失败。');
});

el('gemini-key-clear')?.addEventListener('click', () => {
  if (!session || busy) return;
  if (!window.confirm('清除 Gemini API Key？清除后 Career 等浏览器端 AI 功能将暂停，直到重新配置。')) return;
  run(async (started) => {
    let pat = activeWriteToken;
    if (!pat) {
      const tokenKey = writeTokenKey || await deriveWriteTokenKey(session.rawKey);
      if (started !== generation) return;
      writeTokenKey = tokenKey;
      const loaded = await loadSharedWriteToken(tokenKey).catch(() => ({ token: '', source: '' }));
      if (started !== generation) return;
      pat = loaded.token || '';
    }
    const { removedRemote } = await clearSharedGeminiKey(pat);
    if (started !== generation) return;
    activeGeminiKey = '';
    geminiKeySource = '';
    pendingGeminiKeyBox = null;
    if (el('gemini-api-key')) el('gemini-api-key').value = '';
    renderGemini();
    status(removedRemote ? '已清除本设备与远端共享的 Gemini API Key。' : '已清除本设备的 Gemini API Key。');
  }, '清除 Gemini API Key 失败。');
});

el('gemini-key-download')?.addEventListener('click', () => {
  if (!pendingGeminiKeyBox) return;
  downloadJson('gemini-key.enc.json', pendingGeminiKeyBox);
});

passwordForm?.addEventListener('submit', (event) => {
  event.preventDefault();
  if (!session) return;
  const current = el('current-password').value;
  const replacement = el('new-password').value;
  if (replacement !== el('confirm-password').value) {
    status('两次输入的新密码不一致。', true);
    return;
  }
  run(async (started) => {
    try {
      const updated = await changePassword(vault, session.contents.name, current, replacement);
      if (started !== generation) return;
      vault = updated;
      const saved = saveLocal();
      render();
      status(saved ? '密码已更改。请下载新版 vault.json 并上传至 app_private_suite 仓库根目录同步到其他设备。' : '密码已更改，请下载新版 vault.json 以保存。');
    } finally {
      el('current-password').value = '';
      el('new-password').value = '';
      el('confirm-password').value = '';
    }
  }, '无法更改密码。请确认当前密码正确，并使用至少 12 个字符的新密码。');
});

function lock() {
  return lockModule('settings', { conceal });
}

el('settings-subnav')?.addEventListener('click', (event) => {
  const btn = event.target.closest('button[data-tab]');
  if (!btn || !session) return;
  setActiveTab(btn.dataset.tab, { updateUrl: true });
  window.scrollTo(0, 0);
});
el('security-lock-btn')?.addEventListener('click', lock);
bindBFCacheGuard(conceal, () => !session);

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
      saveLocal();
      render();
    }
  } catch {
    // Keep current state until next check.
  } finally {
    checkingPublication = false;
  }
}

async function init() {
  registerServiceWorker();
  const saved = await readSession();
  if (!saved) {
    location.replace(accessPath('settings'));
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
    showUnlocked(opened, started, saved.expires);
  } catch {
    saved.rawKey.fill(0);
    clearSession();
    location.replace(accessPath('settings'));
  }
}

window.addEventListener('focus', checkPublication);
document.addEventListener('visibilitychange', checkPublication);
setInterval(() => {
  if (hasLocalChanges()) checkPublication();
}, 15000);

init();

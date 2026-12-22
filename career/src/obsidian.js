import { decode, encode } from '/shared/vault.js?v=1';
import { deriveAppKey } from '/shared/envelope.js?v=1';
import { loadSharedWriteToken, maskWriteToken } from '/shared/write-token.js?v=1';

const encoder = new TextEncoder();
const decoder = new TextDecoder();
const keyFile = new URL('../obsidian-key.json', import.meta.url);
const archiveFile = new URL('../obsidian-data.enc.json', import.meta.url);
const purpose = 'career-studio/obsidian/key-v1';
const CAREER_REPO = 'app_private_suite';
const REPO_OWNER = 'jonathanzhuxh';
const REPO_NAME = 'meta_obsidian';
const REPO_BRANCH = 'main';
const CAREER_DIR = 'app/career_studio';

export const deriveObsidianKey = rawKey => deriveAppKey(rawKey, 'career-studio');

function removeStore(key) { try { localStorage.removeItem(key); } catch {} }

function keyBox(iv, aad = purpose) {
  return { name: 'AES-GCM', iv, additionalData: encoder.encode(aad) };
}

function utf8ToBase64(text) {
  const bytes = encoder.encode(text);
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

function encodeRepoPath(relPath) {
  return relPath.split('/').map(encodeURIComponent).join('/');
}

function escapeRegExp(str) {
  return String(str).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export async function encryptVaultBox(vaultKey, aad, plaintext) {
  const raw = encoder.encode(plaintext);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  try {
    const encrypted = await crypto.subtle.encrypt(keyBox(iv, aad), vaultKey, raw);
    return { version: 1, iv: encode(iv), ciphertext: encode(new Uint8Array(encrypted)) };
  } finally {
    raw.fill(0);
  }
}

export async function decryptVaultBox(vaultKey, aad, box) {
  if (!box || box.version !== 1 || typeof box.iv !== 'string' || typeof box.ciphertext !== 'string') return '';
  const plaintext = new Uint8Array(await crypto.subtle.decrypt(
    keyBox(decode(box.iv), aad), vaultKey, decode(box.ciphertext)
  ));
  try {
    return decoder.decode(plaintext);
  } finally {
    plaintext.fill(0);
  }
}

async function githubRequest(method, apiPath, body, token, requestSignal) {
  const headers = {
    Accept: 'application/vnd.github+json',
    Authorization: `Bearer ${token}`,
    'X-GitHub-Api-Version': '2022-11-28',
  };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const response = await fetch(`https://api.github.com${apiPath}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
    cache: 'no-store',
    credentials: 'omit',
    signal: requestSignal,
  });
  let data = null;
  const text = await response.text();
  if (text) {
    try { data = JSON.parse(text); } catch { data = { message: text }; }
  }
  return { ok: response.ok, status: response.status, data };
}

async function makeConfig(vaultKey) {
  const pair = await crypto.subtle.generateKey({
    name: 'RSA-OAEP', hash: 'SHA-256', modulusLength: 3072,
    publicExponent: new Uint8Array([1, 0, 1]),
  }, true, ['encrypt', 'decrypt']);
  const { kty, n, e } = await crypto.subtle.exportKey('jwk', pair.publicKey);
  const rawPrivateKey = new Uint8Array(await crypto.subtle.exportKey('pkcs8', pair.privateKey));
  try {
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const encrypted = await crypto.subtle.encrypt(keyBox(iv), vaultKey, rawPrivateKey);
    return { version: 1, publicKey: { kty, n, e },
      privateKeyBox: { iv: encode(iv), ciphertext: encode(new Uint8Array(encrypted)) } };
  } finally {
    rawPrivateKey.fill(0);
  }
}

async function gunzipBytes(bytes) {
  const ds = new DecompressionStream('gzip');
  const stream = new Blob([bytes]).stream().pipeThrough(ds);
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

async function openArchive(vaultKey, config, archive) {
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', encoder.encode(config.publicKey.n)));
  const keyId = encode(hash);
  if (config.version !== 1 || archive.version !== 1 || archive.keyId !== keyId ||
      !/^[a-f0-9]{40}$/.test(archive.revision)) throw new Error('Invalid archive or key');
  const { iv, ciphertext } = config.privateKeyBox;
  const rawPrivateKey = new Uint8Array(await crypto.subtle.decrypt(keyBox(decode(iv)), vaultKey, decode(ciphertext)));
  let rawArchiveKey, plaintext, expanded;
  try {
    const privateKey = await crypto.subtle.importKey('pkcs8', rawPrivateKey, { name: 'RSA-OAEP', hash: 'SHA-256' }, false, ['decrypt']);
    rawArchiveKey = new Uint8Array(await crypto.subtle.decrypt('RSA-OAEP', privateKey, decode(archive.wrappedKey)));
    const archiveKey = await crypto.subtle.importKey('raw', rawArchiveKey, 'AES-GCM', false, ['decrypt']);
    plaintext = new Uint8Array(await crypto.subtle.decrypt({
      name: 'AES-GCM', iv: decode(archive.iv),
      additionalData: encoder.encode(`career-studio/obsidian/v1/${keyId}/${archive.revision}`),
    }, archiveKey, decode(archive.ciphertext)));
    const rawText = archive.encoding === 'gzip'
      ? decoder.decode(expanded = await gunzipBytes(plaintext))
      : decoder.decode(plaintext);
    const files = JSON.parse(rawText).map(([name, content]) => ({
      name, size: new Blob([content]).size, text: async () => content,
    }));
    const bundle = await CareerMarkdown.importFolder(files);
    return { ...bundle, obsidianRevision: keyId + ':' + archive.revision };
  } finally {
    rawPrivateKey.fill(0);
    rawArchiveKey?.fill(0);
    plaintext?.fill(0);
    expanded?.fill(0);
  }
}

const zh = {
  title: 'Obsidian 同步',
  setup: '下载加密配置，将它上传到 app_private_suite 的 career/ 目录，然后到 meta_obsidian 运行同步工作流。',
  key: '下载加密配置',
  upload: '上传到 app_private_suite',
  workflow: '打开同步工作流',
  sync: '检查更新',
  missing: '请完成 Obsidian 加密同步的初始化。',
  pending: '加密已配置，正在等待第一份加密档案。',
  syncing: '正在检查 Obsidian 更新…',
  ready: 'Obsidian 已同步。',
  failed: '无法载入加密档案。已载入的本地资料仍可使用。',
  writeTitle: '反向写回 Obsidian',
  importTitle: '导入 Markdown',
  importDesc: '用本地 Obsidian 文件夹（profile.md，及可选的 experience/、projects/、philosophy/）替换职业资料；求职记录与草稿保留。',
  writeDesc: 'Private Suite 的 Obsidian 回写令牌已统一收口到系统设置管理（在维护区保存时自动提交至 jonathanzhuxh/meta_obsidian）。',
  writeConnected: '✓ 已启用反向写回（meta_obsidian）',
};

export function createObsidianConnection(vaultKey, signal, sharedWriteTokenKey = null) {
  const dialog = document.getElementById('obsidian-dialog');
  const notice = document.getElementById('obsidian-notice');
  const feedback = document.getElementById('obsidian-feedback');
  const setup = document.getElementById('obsidian-setup');
  const download = document.getElementById('obsidian-key');
  const sync = document.getElementById('obsidian-sync');
  const writeForm = document.getElementById('obsidian-write-form');
  const writeConnected = document.getElementById('obsidian-write-connected');
  const writeBadge = document.getElementById('obsidian-write-badge');
  let message = 'syncing';
  let busy = false;
  let writeToken = '';
  let generated;
  let writeQueue = Promise.resolve();

  function refresh() {
    dialog.querySelectorAll('[data-label]').forEach(node => { node.textContent = zh[node.dataset.label]; });
    feedback.textContent = zh[message];
    notice.textContent = zh[message];
    notice.hidden = message === 'ready';
    setup.hidden = message !== 'missing';
    download.disabled = sync.disabled = busy;
    if (writeForm && writeConnected) {
      writeForm.hidden = Boolean(writeToken);
      writeConnected.hidden = !writeToken;
    }
    if (writeBadge && writeToken) {
      writeBadge.textContent = `✓ 已启用反向写回（${maskWriteToken(writeToken)}）`;
    }
  }

  async function loadStoredWriteToken(requestSignal) {
    removeStore('career-studio-obsidian-write-v1');
    if (!sharedWriteTokenKey) return;
    try {
      const unified = await loadSharedWriteToken(sharedWriteTokenKey, { signal: requestSignal });
      if (!signal.aborted && unified.token) {
        writeToken = unified.token;
      }
    } catch {
      // Unified write token unavailable; stay read-only until configured in Profile.
    }
  }

  async function putOrDeleteAppFile(relPath, box, commitMessage, token, requestSignal, pretty = false) {
    if (!token || signal.aborted) return false;
    const apiPath = `/repos/${REPO_OWNER}/${CAREER_REPO}/contents/${encodeRepoPath(relPath)}`;
    const existing = await githubRequest('GET', `${apiPath}?ref=${encodeURIComponent(REPO_BRANCH)}`, undefined, token, requestSignal);
    const sha = existing.ok ? existing.data?.sha : undefined;
    if (!box) {
      if (!sha) return true;
      const del = await githubRequest('DELETE', apiPath, {
        message: commitMessage || `chore(career-studio): remove ${relPath}`,
        sha,
        branch: REPO_BRANCH,
      }, token, requestSignal);
      return del.ok;
    }
    const json = pretty ? `${JSON.stringify(box, null, 2)}\n` : JSON.stringify(box);
    const put = await githubRequest('PUT', apiPath, {
      message: commitMessage || `chore(career-studio): sync ${relPath}`,
      content: utf8ToBase64(json),
      branch: REPO_BRANCH,
      ...(sha ? { sha } : {}),
    }, token, requestSignal);
    return put.ok;
  }

  async function get(url, requestSignal) {
    const response = await fetch(url, { cache: 'no-cache', credentials: 'omit', signal: requestSignal });
    if (response.status === 404) return null;
    if (!response.ok) throw new Error('Unable to fetch archive');
    return response.json();
  }

  async function synchronize() {
    if (busy || signal.aborted) return;
    busy = true;
    message = 'syncing';
    refresh();
    const request = new AbortController();
    const abort = () => request.abort();
    signal.addEventListener('abort', abort, { once: true });
    const timer = setTimeout(abort, 12000);
    try {
      const [, config, archive] = await Promise.all([
        loadStoredWriteToken(request.signal),
        get(keyFile, request.signal),
        get(archiveFile, request.signal),
      ]);
      if (signal.aborted) return;
      if (!config) {
        message = 'missing';
        return;
      }
      if (!archive) {
        message = 'pending';
        return;
      }
      if (!hasCareerSource(archive.keyId + ':' + archive.revision)) {
        const bundle = await openArchive(vaultKey, config, archive);
        if (signal.aborted) return;
        if (!applyCareerSource(bundle)) throw new Error('Unable to save archive');
      }
      message = 'ready';
    } catch {
      message = 'failed';
    } finally {
      clearTimeout(timer);
      signal.removeEventListener('abort', abort);
      busy = false;
      if (!signal.aborted) refresh();
    }
  }

  async function resolveRecordFile(section, record, createIfMissing, requestSignal) {
    const validSource = Boolean(record.sourceFile && /^[^/_][^/]*\.md$/i.test(record.sourceFile));
    if (validSource) return record.sourceFile;
    const dirPath = encodeRepoPath(`${CAREER_DIR}/${section}`);
    const listRes = await githubRequest(
      'GET',
      `/repos/${REPO_OWNER}/${REPO_NAME}/contents/${dirPath}?ref=${encodeURIComponent(REPO_BRANCH)}`,
      undefined,
      writeToken,
      requestSignal
    );
    if (!listRes.ok && listRes.status !== 404) {
      throw new Error(listRes.data?.message || `HTTP ${listRes.status}`);
    }
    const entries = (listRes.ok && Array.isArray(listRes.data))
      ? listRes.data.filter(item => item.type === 'file' && /\.md$/i.test(item.name))
      : [];
    if (record.id) {
      const idRe = new RegExp(`^(?:\\d+-)?${escapeRegExp(record.id)}\\.md$`, 'i');
      const matched = entries.find(item => idRe.test(item.name));
      if (matched) return matched.name;
    }
    if (!createIfMissing) return '';
    if (validSource) return record.sourceFile;
    let maxNum = 0;
    for (const item of entries) {
      const m = item.name.match(/^(\d+)-/);
      if (m) maxNum = Math.max(maxNum, Number(m[1]));
    }
    const prefix = String(maxNum + 1).padStart(2, '0');
    const slug = CareerMarkdown.slugifyFileName(record.title || record.name || record.company || record.id, record.id);
    return `${prefix}-${slug}.md`;
  }

  async function putRepoFile(relPath, content, commitMessage, requestSignal) {
    const apiPath = `/repos/${REPO_OWNER}/${REPO_NAME}/contents/${encodeRepoPath(`${CAREER_DIR}/${relPath}`)}`;
    const existing = await githubRequest('GET', `${apiPath}?ref=${encodeURIComponent(REPO_BRANCH)}`, undefined, writeToken, requestSignal);
    const encodedContent = utf8ToBase64(content);
    let sha;
    if (existing.ok && existing.data?.sha) {
      sha = existing.data.sha;
      if (existing.data.encoding === 'base64' && typeof existing.data.content === 'string') {
        const remoteBase64 = existing.data.content.replace(/\s+/g, '');
        if (remoteBase64 === encodedContent) {
          return { skipped: true, content: existing.data };
        }
      }
    } else if (existing.status !== 404) {
      throw new Error(existing.data?.message || `HTTP ${existing.status}`);
    }
    const putRes = await githubRequest('PUT', apiPath, {
      message: commitMessage,
      content: encodedContent,
      branch: REPO_BRANCH,
      ...(sha ? { sha } : {}),
    }, writeToken, requestSignal);
    if (!putRes.ok) {
      throw new Error(putRes.data?.message || `HTTP ${putRes.status}`);
    }
    return putRes.data;
  }

  async function deleteRepoFile(relPath, commitMessage, requestSignal) {
    const apiPath = `/repos/${REPO_OWNER}/${REPO_NAME}/contents/${encodeRepoPath(`${CAREER_DIR}/${relPath}`)}`;
    const existing = await githubRequest('GET', `${apiPath}?ref=${encodeURIComponent(REPO_BRANCH)}`, undefined, writeToken, requestSignal);
    if (existing.status === 404) return { skipped: true };
    if (!existing.ok || !existing.data?.sha) {
      throw new Error(existing.data?.message || `HTTP ${existing.status}`);
    }
    const delRes = await githubRequest('DELETE', apiPath, {
      message: commitMessage,
      sha: existing.data.sha,
      branch: REPO_BRANCH,
    }, writeToken, requestSignal);
    if (!delRes.ok) {
      throw new Error(delRes.data?.message || `HTTP ${delRes.status}`);
    }
    return delRes.data;
  }

  async function runSyncOps(ops) {
    if (!writeToken) throw new Error('Write-back token is not configured.');
    const request = new AbortController();
    const abort = () => request.abort();
    signal.addEventListener('abort', abort, { once: true });
    const timer = setTimeout(abort, 30000);
    const assigned = [];
    try {
      for (const op of ops) {
        if (signal.aborted) throw new Error('Session closed');
        if (op.section === 'profile') {
          const md = CareerMarkdown.serializeProfile(op.record);
          await putRepoFile('profile.md', md, 'chore(career-studio): update profile.md', request.signal);
          continue;
        }
        const fileName = await resolveRecordFile(op.section, op.record, op.op === 'put', request.signal);
        if (!fileName) continue;
        const relPath = `${op.section}/${fileName}`;
        if (op.op === 'delete') {
          await deleteRepoFile(relPath, `chore(career-studio): remove ${relPath}`, request.signal);
        } else {
          const serializer = op.section === 'experience'
            ? CareerMarkdown.serializeExperience
            : op.section === 'projects'
              ? CareerMarkdown.serializeProject
              : op.section === 'applications'
                ? CareerMarkdown.serializeApplication
                : CareerMarkdown.serializePhilosophy;
          const md = serializer(op.record);
          await putRepoFile(relPath, md, `chore(career-studio): update ${relPath}`, request.signal);
          if (op.record.sourceFile !== fileName) {
            assigned.push({ section: op.section, id: op.record.id, sourceFile: fileName });
          }
        }
      }
      return { assigned };
    } finally {
      clearTimeout(timer);
      signal.removeEventListener('abort', abort);
    }
  }

  function syncRecords(ops) {
    const task = writeQueue.then(() => runSyncOps(ops));
    writeQueue = task.catch(() => {});
    return task;
  }

  function syncAppFile(relPath, box, commitMessage, requestSignal) {
    const cleanRel = String(relPath || '').replace(/^\/+/, '');
    const targetPath = cleanRel.startsWith('career/') ? cleanRel : `career/${cleanRel}`;
    return putOrDeleteAppFile(targetPath, box, commitMessage, writeToken, requestSignal, true);
  }

  window.careerObsidian = {
    canWrite: () => Boolean(writeToken && !signal.aborted),
    syncRecords,
    syncAppFile,
  };

  download.addEventListener('click', async () => {
    if (busy || message !== 'missing') return;
    busy = true;
    refresh();
    try {
      generated ??= await makeConfig(vaultKey);
      if (signal.aborted) return;
      const file = new Blob([JSON.stringify(generated) + '\n'], { type: 'application/json' });
      const url = URL.createObjectURL(file);
      const link = document.createElement('a');
      link.href = url;
      link.download = 'obsidian-key.json';
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch {
      message = 'failed';
    } finally {
      busy = false;
      if (!signal.aborted) refresh();
    }
  });

  sync.addEventListener('click', synchronize);
  signal.addEventListener('abort', () => {
    generated = undefined;
    writeToken = '';
    delete window.careerObsidian;
  }, { once: true });
  removeStore('career-studio-obsidian-v1');
  refresh();
  return { restore: synchronize };
}

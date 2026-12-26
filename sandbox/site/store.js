import {
  META_BRANCH,
  META_OWNER,
  META_REPO,
  clearPrivateRepoCaches,
  encodeRepoPath,
  fromBase64Utf8,
  githubRequest,
  putRepoFile,
  readRepoFile,
} from '/shared/private-repo.js?v=4';
import { readSession } from '/shared/session.js?v=1';
import { verifyContentKey } from '/shared/vault.js?v=1';
import { readLocalVault, readPublishedVault } from '/shared/vault-store.js?v=1';
import { deriveWriteTokenKey, loadSharedWriteToken } from '/shared/write-token.js?v=1';

export const BASEMAP_PATH = 'sandbox/basemap.json';
export const STATE_PATH = 'sandbox/state.json';
export const DATA_PATH = 'sandbox/data.json';

export const STATE_CACHE_KEY = 'jz:sandbox:state-v3';
export const DATA_CACHE_KEY = 'jz:sandbox:data-v3';

const IDB_NAME = 'jz-sandbox-idb';
const IDB_STORE = 'kv';
const IDB_BASEMAP_KEY = 'basemap-v1';

function readJsonStore(key) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function openIdb() {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(IDB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(IDB_STORE)) {
        db.createObjectStore(IDB_STORE);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('IndexedDB open failed'));
  });
}

async function readIdbRecord(key) {
  let db;
  try {
    db = await openIdb();
    return await new Promise((resolve) => {
      const tx = db.transaction(IDB_STORE, 'readonly');
      const req = tx.objectStore(IDB_STORE).get(key);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => resolve(null);
    });
  } catch {
    return null;
  } finally {
    db?.close();
  }
}

async function writeIdbRecord(key, value) {
  let db;
  try {
    db = await openIdb();
    await new Promise((resolve) => {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      tx.objectStore(IDB_STORE).put(value, key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } catch {
    // Ignore IDB quota/privacy mode failures.
  } finally {
    db?.close();
  }
}

export async function clearSandboxCaches() {
  clearPrivateRepoCaches();
  if (typeof indexedDB !== 'undefined') {
    await new Promise((resolve) => {
      try {
        const req = indexedDB.deleteDatabase(IDB_NAME);
        req.onsuccess = () => resolve();
        req.onerror = () => resolve();
        req.onblocked = () => resolve();
      } catch {
        resolve();
      }
    });
  }
}

export async function readCachedAll() {
  const [bmRec, stRec, docRec] = await Promise.all([
    readIdbRecord(IDB_BASEMAP_KEY),
    Promise.resolve(readJsonStore(STATE_CACHE_KEY)),
    Promise.resolve(readJsonStore(DATA_CACHE_KEY)),
  ]);

  let basemap = null;
  let basemapSha = '';
  if (bmRec?.data && bmRec.data.schemaVersion === 1 && Array.isArray(bmRec.data.units) && bmRec.data.projection) {
    basemap = bmRec.data;
    basemapSha = bmRec.sha || '';
  }

  let state = null;
  let stateSha = '';
  if (typeof stRec?.text === 'string') {
    try {
      const parsed = JSON.parse(stRec.text);
      if (parsed && parsed.schemaVersion === 3 && parsed.world) {
        state = parsed;
        stateSha = stRec.sha || '';
      }
    } catch {}
  }

  let docs = null;
  let docsSha = '';
  if (typeof docRec?.text === 'string') {
    try {
      const parsed = JSON.parse(docRec.text);
      if (parsed && (parsed.schemaVersion === 3 || parsed.schemaVersion === 2) && Array.isArray(parsed.coreDocs)) {
        docs = parsed;
        docsSha = docRec.sha || '';
      }
    } catch {}
  }

  return { basemap, basemapSha, state, stateSha, docs, docsSha };
}

async function readGitBlob(sha, token, signal) {
  const res = await githubRequest(
    'GET',
    `/repos/${META_OWNER}/${META_REPO}/git/blobs/${encodeURIComponent(sha)}`,
    undefined,
    token,
    signal,
  );
  if (!res.ok) {
    const err = new Error(res.data?.message || `HTTP ${res.status}`);
    err.httpStatus = res.status;
    throw err;
  }
  if (res.data?.encoding === 'base64' && typeof res.data.content === 'string') {
    return fromBase64Utf8(res.data.content);
  }
  return typeof res.data?.content === 'string' ? res.data.content : '';
}

export async function loadBasemap(token, { signal, force = false } = {}) {
  if (!token) return { status: 'missing-token' };
  const cached = await readIdbRecord(IDB_BASEMAP_KEY);
  const apiPath = `/repos/${META_OWNER}/${META_REPO}/contents/${encodeRepoPath(BASEMAP_PATH)}?ref=${encodeURIComponent(META_BRANCH)}`;
  const extraHeaders = !force && cached?.etag ? { 'If-None-Match': cached.etag } : {};

  let res;
  try {
    res = await githubRequest('GET', apiPath, undefined, token, signal, extraHeaders);
  } catch (err) {
    if (err?.name === 'AbortError') throw err;
    if (cached?.data) {
      return { status: 'ready', data: cached.data, sha: cached.sha || '', fromCache: true, stale: true };
    }
    return { status: 'network-error', message: err?.message || 'Network error' };
  }

  if (res.status === 304 && cached?.data) {
    return { status: 'ready', data: cached.data, sha: cached.sha || '', fromCache: true };
  }
  if (res.status === 401 || res.status === 403) {
    return { status: 'auth-error', httpStatus: res.status, message: res.data?.message || '' };
  }
  if (res.status === 404) {
    return { status: 'not-found' };
  }
  if (!res.ok) {
    if (cached?.data) {
      return { status: 'ready', data: cached.data, sha: cached.sha || '', fromCache: true, stale: true };
    }
    return { status: 'network-error', httpStatus: res.status, message: res.data?.message || '' };
  }

  const sha = res.data?.sha || '';
  if (cached?.data && sha && cached.sha === sha) {
    if (res.etag && res.etag !== cached.etag) {
      await writeIdbRecord(IDB_BASEMAP_KEY, { ...cached, etag: res.etag, updatedAt: Date.now() });
    }
    return { status: 'ready', data: cached.data, sha, fromCache: true };
  }

  let text = '';
  if (res.data?.encoding === 'base64' && typeof res.data.content === 'string') {
    text = fromBase64Utf8(res.data.content);
  } else if (sha) {
    text = await readGitBlob(sha, token, signal);
  }

  const parsed = JSON.parse(text);
  if (!parsed || parsed.schemaVersion !== 1 || !Array.isArray(parsed.units) || !parsed.projection) {
    throw new Error('basemap.json 格式无效');
  }

  await writeIdbRecord(IDB_BASEMAP_KEY, {
    sha,
    etag: res.etag || '',
    data: parsed,
    updatedAt: Date.now(),
  });
  return { status: 'ready', data: parsed, sha, fromCache: false };
}

export async function loadEditableState(token, { signal, force = false } = {}) {
  const res = await readRepoFile(STATE_PATH, token, {
    signal,
    cacheKey: STATE_CACHE_KEY,
    force,
  });
  if (res.status !== 'ready') return res;
  const parsed = JSON.parse(res.text);
  if (!parsed || parsed.schemaVersion !== 3 || !parsed.world) {
    throw new Error('state.json 格式无效');
  }
  return {
    status: 'ready',
    data: parsed,
    sha: res.sha || '',
    fromCache: Boolean(res.fromCache),
    stale: Boolean(res.stale),
  };
}

export async function loadDocsData(token, { signal, force = false } = {}) {
  const res = await readRepoFile(DATA_PATH, token, {
    signal,
    cacheKey: DATA_CACHE_KEY,
    force,
  });
  if (res.status !== 'ready') return res;
  const parsed = JSON.parse(res.text);
  if (!parsed || (parsed.schemaVersion !== 3 && parsed.schemaVersion !== 2) || !Array.isArray(parsed.coreDocs)) {
    throw new Error('data.json 格式无效');
  }
  return {
    status: 'ready',
    data: parsed,
    sha: res.sha || '',
    fromCache: Boolean(res.fromCache),
    stale: Boolean(res.stale),
  };
}

export async function saveEditableState(stateObj, sha, token, { signal } = {}) {
  const today = new Date().toISOString().slice(0, 10);
  const nextState = { ...stateObj, updatedAt: today };
  const text = `${JSON.stringify(nextState, null, 2)}\n`;
  const msg = 'sandbox: update alt2000 map state';
  try {
    const res = await putRepoFile(STATE_PATH, text, msg, token, { signal, sha: sha || undefined });
    const nextSha = res?.content?.sha || res?.sha || sha || '';
    try {
      localStorage.setItem(STATE_CACHE_KEY, JSON.stringify({
        sha: nextSha,
        etag: '',
        text,
        updatedAt: Date.now(),
      }));
    } catch {}
    return { ok: true, sha: nextSha, state: nextState, skipped: Boolean(res?.skipped) };
  } catch (err) {
    if (err?.httpStatus === 409) {
      const conflictErr = new Error('远端地图状态已被更新（SHA 冲突），请点击顶部刷新按钮拉取最新版本后再保存。');
      conflictErr.isConflict = true;
      throw conflictErr;
    }
    throw err;
  }
}

export async function verifySessionKey(key) {
  const local = readLocalVault();
  if (local && await verifyContentKey(local.vault, key)) return true;
  const published = await readPublishedVault();
  return Boolean(published && await verifyContentKey(published, key));
}

export async function fetchAllData(accessToken, { signal, force = false } = {}) {
  const [bmRes, stRes, docRes] = await Promise.all([
    loadBasemap(accessToken, { signal, force }),
    loadEditableState(accessToken, { signal, force }),
    loadDocsData(accessToken, { signal, force }),
  ]);
  return { bmRes, stRes, docRes };
}

export async function reloadTokenFromSession(signal) {
  const saved = await readSession();
  if (!saved) return '';
  let tokenKey = null;
  try {
    tokenKey = await deriveWriteTokenKey(saved.rawKey);
  } finally {
    saved.rawKey.fill(0);
  }
  const access = await loadSharedWriteToken(tokenKey, { signal });
  return access.token || '';
}

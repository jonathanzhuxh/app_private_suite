import {
  readIdbRecord, readJsonStore, writeIdbRecord, writeJsonStore,
} from '/frame/dom.js?v=41';
import { putRepoFile, readRepoFile } from '/frame/private-repo.js?v=41';
import { readSession } from '/frame/session.js?v=41';
import { deriveWriteTokenKey, loadSharedWriteToken } from '/frame/write-token.js?v=41';

export const BASEMAP_PATH = 'modules/sandbox/basemap.json';
export const STATE_PATH = 'modules/sandbox/state.json';
export const DATA_PATH = 'modules/sandbox/data.json';

export const STATE_CACHE_KEY = 'jz:sandbox:state-v3';
export const DATA_CACHE_KEY = 'jz:sandbox:data-v3';

const IDB_NAME = 'jz-sandbox-idb';
const IDB_STORE = 'kv';
const IDB_BASEMAP_KEY = 'basemap-v1';

const isValidBasemap = (p) => Boolean(p && p.schemaVersion === 1 && Array.isArray(p.units) && p.projection);
const isValidState = (p) => Boolean(p && p.schemaVersion === 3 && p.world);
const isValidDocs = (p) => Boolean(p && (p.schemaVersion === 3 || p.schemaVersion === 2) && Array.isArray(p.coreDocs));

const basemapIdbCache = {
  async get() {
    const rec = await readIdbRecord(IDB_NAME, IDB_STORE, IDB_BASEMAP_KEY);
    if (!rec) return null;
    if (typeof rec.text === 'string') return rec;
    if (isValidBasemap(rec.data)) return { ...rec, text: JSON.stringify(rec.data) };
    return null;
  },
  async set(rec) {
    const parsed = JSON.parse(rec.text);
    if (!isValidBasemap(parsed)) throw new Error('basemap.json 格式无效');
    await writeIdbRecord(IDB_NAME, IDB_STORE, IDB_BASEMAP_KEY, {
      sha: rec.sha,
      etag: rec.etag || '',
      data: parsed,
      updatedAt: rec.updatedAt || Date.now(),
    });
  },
};

export async function readCachedAll() {
  const [bmRec, stRec, docRec] = await Promise.all([
    readIdbRecord(IDB_NAME, IDB_STORE, IDB_BASEMAP_KEY),
    Promise.resolve(readJsonStore(STATE_CACHE_KEY)),
    Promise.resolve(readJsonStore(DATA_CACHE_KEY)),
  ]);

  let basemap = null;
  let basemapSha = '';
  if (isValidBasemap(bmRec?.data)) {
    basemap = bmRec.data;
    basemapSha = bmRec.sha || '';
  }

  let state = null;
  let stateSha = '';
  if (typeof stRec?.text === 'string') {
    try {
      const parsed = JSON.parse(stRec.text);
      if (isValidState(parsed)) {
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
      if (isValidDocs(parsed)) {
        docs = parsed;
        docsSha = docRec.sha || '';
      }
    } catch {}
  }

  return { basemap, basemapSha, state, stateSha, docs, docsSha };
}

async function loadJsonRepoFile(path, token, { signal, force = false, cacheKey = '', cache = null, validate, invalidMsg }) {
  const res = await readRepoFile(path, token, { signal, cacheKey, force, cache });
  if (res.status !== 'ready') return res;
  const parsed = JSON.parse(res.text);
  if (!validate(parsed)) throw new Error(invalidMsg);
  return {
    status: 'ready',
    data: parsed,
    sha: res.sha || '',
    fromCache: Boolean(res.fromCache),
    stale: Boolean(res.stale),
  };
}

export const loadBasemap = (token, opts = {}) => loadJsonRepoFile(BASEMAP_PATH, token, {
  ...opts,
  cache: basemapIdbCache,
  validate: isValidBasemap,
  invalidMsg: 'basemap.json 格式无效',
});

export const loadEditableState = (token, opts = {}) => loadJsonRepoFile(STATE_PATH, token, {
  ...opts,
  cacheKey: STATE_CACHE_KEY,
  validate: isValidState,
  invalidMsg: 'state.json 格式无效',
});

export const loadDocsData = (token, opts = {}) => loadJsonRepoFile(DATA_PATH, token, {
  ...opts,
  cacheKey: DATA_CACHE_KEY,
  validate: isValidDocs,
  invalidMsg: 'data.json 格式无效',
});

export async function saveEditableState(stateObj, sha, token, { signal } = {}) {
  const today = new Date().toISOString().slice(0, 10);
  const nextState = { ...stateObj, updatedAt: today };
  const text = `${JSON.stringify(nextState, null, 2)}\n`;
  try {
    const res = await putRepoFile(STATE_PATH, text, 'sandbox: update alt2000 map state', token, {
      signal,
      sha: sha || undefined,
    });
    const nextSha = res?.content?.sha || res?.sha || sha || '';
    writeJsonStore(STATE_CACHE_KEY, { sha: nextSha, etag: '', text, updatedAt: Date.now() });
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

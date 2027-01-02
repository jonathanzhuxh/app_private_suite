// Shared GitHub private-repo (`meta_private`) client for Private Suite apps.
//
// Mirrors app_family_suite/frame/family-db.js: Private Suite stores no business
// ciphertext in the public app_private_suite repo; instead, authenticated browser
// sessions read & write plaintext files directly in jonathanzhuxh/meta_private
// using the single unified Fine-Grained PAT from /auth/write-token.enc.json.
import { deleteIdb, readJsonStore, removeStore, writeJsonStore } from './dom.js?v=44';
import { deriveWriteTokenKey, loadSharedWriteToken } from './write-token.js?v=44';

export const META_OWNER = 'jonathanzhuxh';
export const META_REPO = 'meta_private';
export const META_BRANCH = 'main';

export const CACHE_KEYS = Object.freeze([
  'jz:private:memory-archive-v1',
  'jz:private:career-tree-v1',
  'jz:private:newspaper-edition-v1',
  'jz:private:newspaper-sources-v1',
  'jz:private:accounts-registry-v1',
  'jz:sandbox:state-v3',
  'jz:sandbox:data-v3',
]);

const EXTRA_LOCK_CLEAR_KEYS = Object.freeze([
  'newspaper_sources_draft_v1',
  'career-studio-v02',
  'career-studio-master-docx',
  'career-studio-obsidian-write-v1',
  'career-studio-obsidian-v1',
]);

const encoder = new TextEncoder();
const decoder = new TextDecoder('utf-8');

export function encodeRepoPath(relPath) {
  return String(relPath || '')
    .replace(/^\/+/, '')
    .split('/')
    .map(encodeURIComponent)
    .join('/');
}

export function toBase64Utf8(str) {
  const bytes = encoder.encode(str);
  let bin = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    bin += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(bin);
}

export function fromBase64Utf8(b64) {
  const clean = String(b64 || '').replace(/\s+/g, '');
  const bin = atob(clean);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) bytes[i] = bin.charCodeAt(i);
  return decoder.decode(bytes);
}

export function clearPrivateRepoCaches() {
  for (const key of CACHE_KEYS) removeStore(key);
  for (const key of EXTRA_LOCK_CLEAR_KEYS) removeStore(key);
}

export async function clearAllPrivateCaches() {
  clearPrivateRepoCaches();
  await deleteIdb('jz-sandbox-idb');
}

export async function loadPrivateAccess(rawKey, { signal } = {}) {
  const tokenKey = await deriveWriteTokenKey(rawKey);
  return loadSharedWriteToken(tokenKey, { signal });
}

export async function githubRequest(method, apiPath, body, token, signal, extraHeaders = {}) {
  const headers = {
    Accept: 'application/vnd.github+json',
    Authorization: `Bearer ${token}`,
    'X-GitHub-Api-Version': '2022-11-28',
    ...extraHeaders,
  };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const response = await fetch(`https://api.github.com${apiPath}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
    cache: 'no-store',
    credentials: 'omit',
    signal,
  });
  let data = null;
  if (response.status !== 304) {
    const text = await response.text();
    if (text) {
      try {
        data = JSON.parse(text);
      } catch {
        data = { message: text };
      }
    }
  }
  return {
    ok: response.ok,
    status: response.status,
    etag: response.headers.get('etag') || '',
    data,
  };
}

async function readBlobText(sha, token, signal) {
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

export async function readRepoFile(path, token, { signal, cacheKey = '', force = false, cache = null } = {}) {
  if (!token) return { status: 'missing-token' };
  const store = cache || (cacheKey ? {
    get: () => readJsonStore(cacheKey),
    set: (val) => writeJsonStore(cacheKey, val),
  } : null);
  const cached = store ? await store.get() : null;
  const apiPath = `/repos/${META_OWNER}/${META_REPO}/contents/${encodeRepoPath(path)}?ref=${encodeURIComponent(META_BRANCH)}`;
  const extraHeaders = !force && cached?.etag ? { 'If-None-Match': cached.etag } : {};

  let res;
  try {
    res = await githubRequest('GET', apiPath, undefined, token, signal, extraHeaders);
  } catch (err) {
    if (err?.name === 'AbortError') throw err;
    if (cached && typeof cached.text === 'string') {
      return { status: 'ready', text: cached.text, sha: cached.sha || '', fromCache: true, stale: true };
    }
    return { status: 'network-error', message: err?.message || 'Network error' };
  }

  if (res.status === 304 && cached && typeof cached.text === 'string') {
    return { status: 'ready', text: cached.text, sha: cached.sha || '', fromCache: true };
  }
  if (res.status === 401 || res.status === 403) {
    return { status: 'auth-error', httpStatus: res.status, message: res.data?.message || '' };
  }
  if (res.status === 404) {
    return { status: 'not-found' };
  }
  if (!res.ok) {
    if (cached && typeof cached.text === 'string') {
      return { status: 'ready', text: cached.text, sha: cached.sha || '', fromCache: true, stale: true };
    }
    return { status: 'network-error', httpStatus: res.status, message: res.data?.message || '' };
  }

  const sha = res.data?.sha || '';
  if (cached && sha && cached.sha === sha && typeof cached.text === 'string') {
    if (res.etag && res.etag !== cached.etag && store) {
      await store.set({ ...cached, etag: res.etag, updatedAt: Date.now() });
    }
    return { status: 'ready', text: cached.text, sha, fromCache: true };
  }

  let text;
  if (res.data?.encoding === 'base64' && typeof res.data.content === 'string') {
    text = fromBase64Utf8(res.data.content);
  } else if (sha) {
    text = await readBlobText(sha, token, signal);
  } else {
    text = '';
  }

  if (store) {
    await store.set({ sha, etag: res.etag || '', text, updatedAt: Date.now() });
  }
  return { status: 'ready', text, sha, fromCache: false };
}

const CAREER_FILE_RE = /^(?:profile\.md|(?:experience|projects|philosophy|applications|snippets)\/[^/_][^/]*\.md)$/i;

export async function listAndReadMarkdownDir(dirPath, token, { signal, cacheKey = '', force = false } = {}) {
  if (!token) return { status: 'missing-token' };
  const cached = cacheKey ? readJsonStore(cacheKey) : null;
  const apiPath = `/repos/${META_OWNER}/${META_REPO}/git/trees/${encodeURIComponent(META_BRANCH)}?recursive=1`;
  const extraHeaders = !force && cached?.etag ? { 'If-None-Match': cached.etag } : {};

  let res;
  try {
    res = await githubRequest('GET', apiPath, undefined, token, signal, extraHeaders);
  } catch (err) {
    if (err?.name === 'AbortError') throw err;
    if (cached?.files) {
      return { status: 'ready', treeSha: cached.treeSha || '', files: cached.files, fromCache: true, stale: true };
    }
    return { status: 'network-error', message: err?.message || 'Network error' };
  }

  if (res.status === 304 && cached?.files) {
    return { status: 'ready', treeSha: cached.treeSha || '', files: cached.files, fromCache: true };
  }
  if (res.status === 401 || res.status === 403) {
    return { status: 'auth-error', httpStatus: res.status, message: res.data?.message || '' };
  }
  if (res.status === 404) {
    return { status: 'not-found' };
  }
  if (!res.ok) {
    if (cached?.files) {
      return { status: 'ready', treeSha: cached.treeSha || '', files: cached.files, fromCache: true, stale: true };
    }
    return { status: 'network-error', httpStatus: res.status, message: res.data?.message || '' };
  }

  const prefix = `${String(dirPath || '').replace(/^\/+|\/+$/g, '')}/`;
  const entries = (res.data?.tree || []).filter((item) => {
    if (item?.type !== 'blob' || !item.path?.startsWith(prefix)) return false;
    const rel = item.path.slice(prefix.length);
    return CAREER_FILE_RE.test(rel);
  });

  if (!entries.length) {
    return { status: 'not-found' };
  }

  const cachedFiles = cached?.files || {};
  const nextFiles = {};
  const toFetch = [];

  for (const item of entries) {
    const rel = item.path.slice(prefix.length);
    const prev = cachedFiles[rel];
    if (prev && prev.sha === item.sha && typeof prev.content === 'string') {
      nextFiles[rel] = prev;
    } else {
      toFetch.push({ rel, sha: item.sha });
    }
  }

  if (toFetch.length) {
    const fetched = await Promise.all(
      toFetch.map(async ({ rel, sha }) => ({
        rel,
        sha,
        content: (await readBlobText(sha, token, signal)).replace(/^\uFEFF/, ''),
      })),
    );
    for (const item of fetched) {
      nextFiles[item.rel] = { sha: item.sha, content: item.content };
    }
  }

  const treeSha = res.data?.sha || '';
  if (cacheKey) {
    writeJsonStore(cacheKey, {
      treeSha,
      etag: res.etag || '',
      files: nextFiles,
      updatedAt: Date.now(),
    });
  }
  return { status: 'ready', treeSha, files: nextFiles, fromCache: toFetch.length === 0 };
}

export async function putRepoFile(path, content, message, token, { signal, sha } = {}) {
  if (!token) throw new Error('未配置统一回写令牌。');
  const apiPath = `/repos/${META_OWNER}/${META_REPO}/contents/${encodeRepoPath(path)}`;
  const encodedContent = toBase64Utf8(content);
  let targetSha = sha;

  if (targetSha === undefined) {
    const existing = await githubRequest(
      'GET',
      `${apiPath}?ref=${encodeURIComponent(META_BRANCH)}`,
      undefined,
      token,
      signal,
    );
    if (existing.ok && existing.data?.sha) {
      targetSha = existing.data.sha;
      if (existing.data.encoding === 'base64' && typeof existing.data.content === 'string') {
        if (existing.data.content.replace(/\s+/g, '') === encodedContent) {
          return { skipped: true, sha: targetSha, content: existing.data };
        }
      }
    } else if (existing.status !== 404) {
      throw new Error(existing.data?.message || `HTTP ${existing.status}`);
    }
  }

  const putRes = await githubRequest(
    'PUT',
    apiPath,
    {
      message,
      content: encodedContent,
      branch: META_BRANCH,
      ...(targetSha ? { sha: targetSha } : {}),
    },
    token,
    signal,
  );
  if (!putRes.ok) {
    const err = new Error(putRes.data?.message || `HTTP ${putRes.status}`);
    err.httpStatus = putRes.status;
    throw err;
  }
  return putRes.data;
}

export async function deleteRepoFile(path, message, token, { signal, sha } = {}) {
  if (!token) throw new Error('未配置统一回写令牌。');
  const apiPath = `/repos/${META_OWNER}/${META_REPO}/contents/${encodeRepoPath(path)}`;
  let targetSha = sha;

  if (targetSha === undefined) {
    const existing = await githubRequest(
      'GET',
      `${apiPath}?ref=${encodeURIComponent(META_BRANCH)}`,
      undefined,
      token,
      signal,
    );
    if (existing.status === 404) return { skipped: true };
    if (!existing.ok || !existing.data?.sha) {
      throw new Error(existing.data?.message || `HTTP ${existing.status}`);
    }
    targetSha = existing.data.sha;
  }

  const delRes = await githubRequest(
    'DELETE',
    apiPath,
    {
      message,
      sha: targetSha,
      branch: META_BRANCH,
    },
    token,
    signal,
  );
  if (!delRes.ok) {
    const err = new Error(delRes.data?.message || `HTTP ${delRes.status}`);
    err.httpStatus = delRes.status;
    throw err;
  }
  return delRes.data;
}

export function downloadJson(name, value) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(value) + '\n'], { type: 'application/json' }));
  const link = Object.assign(document.createElement('a'), { href: url, download: name });
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

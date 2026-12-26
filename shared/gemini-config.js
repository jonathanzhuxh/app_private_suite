// Shared Gemini API Key & default model configuration for Private Suite apps.
//
// The API key is encrypted under an AES-256-GCM key derived (HKDF) from the vault content key
// using the exact legacy career-studio derivation so existing /gemini-key.enc.json decrypts
// identically without re-entry.
import { githubRequest, toBase64Utf8 } from './private-repo.js?v=4';
import { decode, encode } from './vault.js?v=1';

const encoder = new TextEncoder();
const decoder = new TextDecoder('utf-8', { fatal: true });

export const GEMINI_MODELS = Object.freeze([
  Object.freeze({ id: 'gemini-4-hydrogen', label: 'gemini-4-hydrogen（推荐）' }),
  Object.freeze({ id: 'gemini-3.8-flash', label: 'gemini-3.8-flash' }),
  Object.freeze({ id: 'gemini-3.5-flash-lite', label: 'gemini-3.5-flash-lite' }),
]);

export const DEFAULT_GEMINI_MODEL = 'gemini-4-hydrogen';
export const GEMINI_STORAGE_KEY = 'career-studio-gemini-key-v1';
export const GEMINI_MODEL_STORAGE_KEY = 'career-studio-gemini-model-v1';
export const SHARED_GEMINI_KEY_URL = '/gemini-key.enc.json';
export const SHARED_GEMINI_KEY_REPO_PATH = 'gemini-key.enc.json';

const SITE_OWNER = 'jonathanzhuxh';
const SITE_REPO = 'app_private_suite';
const KEY_SALT = encoder.encode('career-studio');
const KEY_INFO = encoder.encode('career-studio/obsidian/key-v1');
const GEMINI_PURPOSE = encoder.encode('career-studio/gemini/api-key-v1');

function readStore(key) {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeStore(key, value) {
  try {
    localStorage.setItem(key, value);
  } catch {}
}

function removeStore(key) {
  try {
    localStorage.removeItem(key);
  } catch {}
}

export function maskGeminiKey(apiKey) {
  if (!apiKey) return '';
  if (apiKey.length < 10) return '已配置';
  return `${apiKey.slice(0, 6)}••••${apiKey.slice(-4)}`;
}

export function readGeminiModel() {
  const stored = readStore(GEMINI_MODEL_STORAGE_KEY);
  return GEMINI_MODELS.some((m) => m.id === stored) ? stored : DEFAULT_GEMINI_MODEL;
}

export function saveGeminiModel(model) {
  const next = GEMINI_MODELS.some((m) => m.id === model) ? model : DEFAULT_GEMINI_MODEL;
  writeStore(GEMINI_MODEL_STORAGE_KEY, next);
  return next;
}

export async function deriveGeminiKey(rawKey) {
  const source = await crypto.subtle.importKey('raw', rawKey, 'HKDF', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    { name: 'HKDF', hash: 'SHA-256', salt: KEY_SALT, info: KEY_INFO },
    source,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

export async function encryptGeminiKeyBox(key, apiKey) {
  const raw = encoder.encode(apiKey);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  try {
    const encrypted = await crypto.subtle.encrypt(
      { name: 'AES-GCM', iv, additionalData: GEMINI_PURPOSE },
      key,
      raw,
    );
    return {
      version: 1,
      iv: encode(iv),
      ciphertext: encode(new Uint8Array(encrypted)),
    };
  } finally {
    raw.fill(0);
  }
}

export async function decryptGeminiKeyBox(key, box) {
  if (!key || !box || box.version !== 1 || typeof box.iv !== 'string' || typeof box.ciphertext !== 'string') {
    return '';
  }
  const plaintext = new Uint8Array(
    await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: decode(box.iv), additionalData: GEMINI_PURPOSE },
      key,
      decode(box.ciphertext),
    ),
  );
  try {
    return decoder.decode(plaintext);
  } finally {
    plaintext.fill(0);
  }
}

export async function loadSharedGeminiKey(key, { signal } = {}) {
  if (!key) return { apiKey: '', source: '' };

  const localRaw = readStore(GEMINI_STORAGE_KEY);
  if (localRaw) {
    try {
      const apiKey = await decryptGeminiKeyBox(key, JSON.parse(localRaw));
      if (apiKey) return { apiKey, source: 'local' };
    } catch {
      removeStore(GEMINI_STORAGE_KEY);
    }
  }

  try {
    const res = await fetch(SHARED_GEMINI_KEY_URL, { cache: 'no-cache', credentials: 'omit', signal });
    if (res.ok) {
      const box = await res.json();
      const apiKey = await decryptGeminiKeyBox(key, box);
      if (apiKey) {
        writeStore(GEMINI_STORAGE_KEY, JSON.stringify(box));
        return { apiKey, source: 'remote' };
      }
    }
  } catch {
    // Offline or not yet published.
  }

  return { apiKey: '', source: '' };
}

export async function saveSharedGeminiKey(key, apiKey, writeToken = '', { signal } = {}) {
  const trimmed = String(apiKey || '').trim();
  if (!trimmed) throw new Error('请先输入 Gemini API Key。');

  const box = await encryptGeminiKeyBox(key, trimmed);
  writeStore(GEMINI_STORAGE_KEY, JSON.stringify(box));

  let savedRemote = false;
  if (writeToken) {
    try {
      const apiPath = `/repos/${SITE_OWNER}/${SITE_REPO}/contents/${SHARED_GEMINI_KEY_REPO_PATH}`;
      let sha;
      const existing = await githubRequest('GET', `${apiPath}?ref=main`, undefined, writeToken, signal);
      if (existing.ok && existing.data?.sha) sha = existing.data.sha;
      const put = await githubRequest('PUT', apiPath, {
        message: 'chore(private): update shared Gemini API key',
        content: toBase64Utf8(`${JSON.stringify(box, null, 2)}\n`),
        branch: 'main',
        ...(sha ? { sha } : {}),
      }, writeToken, signal);
      savedRemote = put.ok;
    } catch {
      savedRemote = false;
    }
  }

  return { savedRemote, box };
}

export async function clearSharedGeminiKey(writeToken = '', { signal } = {}) {
  removeStore(GEMINI_STORAGE_KEY);
  let removedRemote = false;
  if (writeToken) {
    try {
      const apiPath = `/repos/${SITE_OWNER}/${SITE_REPO}/contents/${SHARED_GEMINI_KEY_REPO_PATH}`;
      const existing = await githubRequest('GET', `${apiPath}?ref=main`, undefined, writeToken, signal);
      if (existing.ok && existing.data?.sha) {
        const del = await githubRequest('DELETE', apiPath, {
          message: 'chore(private): remove shared Gemini API key',
          sha: existing.data.sha,
          branch: 'main',
        }, writeToken, signal);
        removedRemote = del.ok;
      }
    } catch {
      removedRemote = false;
    }
  }
  return { removedRemote };
}

export const SVG_NS = 'http://www.w3.org/2000/svg';

export const byId = (id) => document.getElementById(id);

export function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

export function svgEl(tag, attrs = {}, text) {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v !== undefined && v !== null) node.setAttribute(k, String(v));
  }
  if (text !== undefined) node.textContent = text;
  return node;
}

const ESC_MAP = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export function esc(value) {
  return String(value ?? '').replace(/[&<>"']/g, (ch) => ESC_MAP[ch]);
}

export function readStore(key, store = localStorage) {
  try { return store.getItem(key); } catch { return null; }
}

export function writeStore(key, value, store = localStorage) {
  try { store.setItem(key, value); return true; } catch { return false; }
}

export function removeStore(key, store = localStorage) {
  try { store.removeItem(key); } catch {}
}

export function readJsonStore(key, store = localStorage) {
  if (!key) return null;
  try {
    const raw = store.getItem(key);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export function writeJsonStore(key, value, store = localStorage) {
  if (!key) return false;
  try {
    store.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

export function openIdb(name, storeName) {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(name, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(storeName)) db.createObjectStore(storeName);
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('IndexedDB open failed'));
  });
}

export async function readIdbRecord(name, storeName, key) {
  let db;
  try {
    db = await openIdb(name, storeName);
    return await new Promise((resolve) => {
      const req = db.transaction(storeName, 'readonly').objectStore(storeName).get(key);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => resolve(null);
    });
  } catch {
    return null;
  } finally {
    db?.close();
  }
}

export async function writeIdbRecord(name, storeName, key, value) {
  let db;
  try {
    db = await openIdb(name, storeName);
    await new Promise((resolve) => {
      const tx = db.transaction(storeName, 'readwrite');
      tx.objectStore(storeName).put(value, key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } catch {
    // Ignore IDB quota/privacy mode failures.
  } finally {
    db?.close();
  }
}

export function deleteIdb(name, timeoutMs = 400) {
  if (typeof indexedDB === 'undefined') return Promise.resolve();
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, timeoutMs);
    const done = () => { clearTimeout(timer); resolve(); };
    try {
      const req = indexedDB.deleteDatabase(name);
      req.onsuccess = done;
      req.onerror = done;
      req.onblocked = done;
    } catch {
      done();
    }
  });
}

export function matchesSearch(fields, query) {
  const q = String(query ?? '').trim().toLowerCase();
  if (!q) return true;
  const list = Array.isArray(fields) ? fields : [fields];
  const hay = list.filter((v) => v !== null && v !== undefined).join(' ').toLowerCase();
  return hay.includes(q);
}

export function emptyStateHtml(query, fallbackText = '暂无记录') {
  const q = String(query ?? '').trim();
  return q ? `未找到与「${esc(q)}」匹配的记录` : esc(fallbackText);
}

const dialogStack = [];
let dialogAutoSeq = 0;
let popstateBound = false;
let ignoreBackPopstate = false;
let ignoreBackTimer = null;

function getDialogToken(dialog) {
  if (dialog.id) return dialog.id;
  if (!dialog.dataset.privDialogToken) {
    dialogAutoSeq += 1;
    dialog.dataset.privDialogToken = `priv-dialog-${dialogAutoSeq}`;
  }
  return dialog.dataset.privDialogToken;
}

function isDialogOpen(dialog) {
  return Boolean(dialog?.open || dialog?.hasAttribute?.('open'));
}

function handleDialogClosed(dialog) {
  if (!dialog || isDialogOpen(dialog)) return;
  const idx = dialogStack.findIndex((entry) => entry.dialog === dialog);
  if (idx < 0) return;
  const [entry] = dialogStack.splice(idx, 1);
  if (entry.closedByPopstate) return;
  if (
    typeof history !== 'undefined'
    && history.state?.__privDialog === entry.token
    && typeof history.back === 'function'
  ) {
    ignoreBackPopstate = true;
    clearTimeout(ignoreBackTimer);
    ignoreBackTimer = setTimeout(() => { ignoreBackPopstate = false; }, 250);
    history.back();
  }
}

function ensurePopstateListener() {
  if (popstateBound || typeof window === 'undefined' || typeof window.addEventListener !== 'function') return;
  popstateBound = true;
  window.addEventListener('popstate', () => {
    if (ignoreBackPopstate) {
      ignoreBackPopstate = false;
      clearTimeout(ignoreBackTimer);
      return;
    }
    while (dialogStack.length) {
      const top = dialogStack[dialogStack.length - 1];
      if (!isDialogOpen(top.dialog)) {
        dialogStack.pop();
        continue;
      }
      top.closedByPopstate = true;
      closeDialog(top.dialog);
      break;
    }
  });
}

export function openDialog(dialog) {
  if (!dialog) return;
  if (!dialog.dataset.backdropBound) {
    let downOnBackdrop = false;
    dialog.addEventListener('pointerdown', (e) => {
      downOnBackdrop = e.target === dialog;
    });
    dialog.addEventListener('click', (e) => {
      if (downOnBackdrop && e.target === dialog) closeDialog(dialog);
      downOnBackdrop = false;
    });
    dialog.dataset.backdropBound = '1';
  }
  if (!dialog.dataset.closeBound) {
    dialog.addEventListener('close', () => handleDialogClosed(dialog));
    dialog.dataset.closeBound = '1';
  }
  const alreadyTracked = isDialogOpen(dialog) || dialogStack.some((entry) => entry.dialog === dialog);
  if (typeof dialog.showModal === 'function') {
    if (!dialog.open) dialog.showModal();
  } else {
    dialog.setAttribute('open', '');
  }
  if (!alreadyTracked) {
    ensurePopstateListener();
    const token = getDialogToken(dialog);
    dialogStack.push({ dialog, token, closedByPopstate: false });
    if (typeof history !== 'undefined' && typeof history.pushState === 'function') {
      const baseState = history.state && typeof history.state === 'object' ? history.state : {};
      history.pushState({ ...baseState, __privDialog: token }, '');
    }
  }
}

export function closeDialog(dialog) {
  if (!dialog) return;
  if (typeof dialog.close === 'function' && dialog.open) {
    dialog.close();
  } else {
    dialog.removeAttribute?.('open');
  }
  handleDialogClosed(dialog);
}


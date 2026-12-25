'use strict';

const KEY = 'career-studio-v02';
const getStore = k => { try { return localStorage.getItem(k); } catch { return null; } };
const delStore = k => { try { localStorage.removeItem(k); } catch {} };

let db;
try { db = JSON.parse(getStore(KEY)) || seed(); } catch { db = seed(); }
db = links(migrate(db));

const $ = id => document.getElementById(id);
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const id = () => crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36);
const save = () => {
  try {
    localStorage.setItem(KEY, JSON.stringify(db));
    return true;
  } catch (e) {
    alert('本地保存失败：' + e.message);
    return false;
  }
};

const field = (label, key, value, area = false) => {
  const ek = esc(key);
  return '<label for="' + ek + '">' + label + '</label>' +
    (area ? '<textarea id="' + ek + '">' + esc(value) + '</textarea>' : '<input id="' + ek + '" value="' + esc(value) + '">');
};
const button = (label, action, primary = false) => '<button type="button" ' + (primary ? 'class="primary" ' : '') + 'data-action="' + esc(action) + '">' + label + '</button>';
function title(tag, t, desc) { return '<div class="eyebrow">' + tag + '</div><h1>' + t + '</h1><p class="muted">' + desc + '</p>'; }
function facts() {
  return [
    ...db.experience.flatMap(e => e.facts.split('\n').filter(Boolean).map((f, i) => ({
      id: e.id + ':' + i,
      text: f,
      group: [e.company, e.location, e.department, e.role].filter(Boolean).join(' | '),
      source: e.source || '',
      tags: e.tags || '',
      kind: 'experience',
      record: e.id
    }))),
    ...db.projects.flatMap(p => p.facts.split('\n').filter(Boolean).map((f, i) => ({
      id: p.id + ':' + i,
      text: f,
      group: p.name,
      source: p.source || '',
      tags: p.tags || '',
      kind: 'project',
      record: p.id
    })))
  ];
}

let savedToastTimer;
function showSavedToast(state = 'local', detail = '') {
  let el = document.getElementById('save-toast');
  if (!el) {
    el = document.createElement('div');
    el.id = 'save-toast';
    el.className = 'save-toast';
    el.setAttribute('role', 'status');
    el.setAttribute('aria-live', 'polite');
    document.body.append(el);
  }
  el.className = 'save-toast' + (state === 'syncing' ? ' is-syncing' : state === 'error' ? ' is-error' : state === 'local-unconfigured' ? ' is-warn' : '');
  const icon = state === 'syncing' ? '↻' : state === 'error' ? '!' : state === 'local-unconfigured' ? 'i' : '✓';
  const copy = state === 'syncing'
    ? ['正在写回 Obsidian…', '已保存到本地，正在提交到 meta_private…']
    : state === 'synced'
      ? ['已写回 Obsidian', '已保存并同步写回 meta_private。']
      : state === 'error'
        ? ['Obsidian 写回失败', '本地已保存，但写回失败：' + esc(detail)]
        : state === 'local-unconfigured'
          ? ['已保存至浏览器', '如需反向写回，请前往「系统设置 → 数据同步」配置令牌。']
          : ['保存成功', '修改已保存至当前浏览器。'];
  el.innerHTML = '<span class="save-toast-icon" aria-hidden="true">' + icon + '</span><div><strong>' + copy[0] + '</strong><small>' + copy[1] + '</small></div>';
  el.hidden = false;
  clearTimeout(savedToastTimer);
  if (state !== 'syncing') {
    savedToastTimer = setTimeout(() => { el.hidden = true; }, state === 'error' ? 6500 : state === 'local-unconfigured' ? 4500 : 3200);
  }
}

function syncMaintainToObsidian(ops) {
  if (!ops.length) return;
  if (!window.careerObsidian) { showSavedToast('local'); return; }
  if (!window.careerObsidian.canWrite()) { showSavedToast('local-unconfigured'); return; }
  showSavedToast('syncing');
  window.careerObsidian.syncRecords(ops).then(res => {
    if (res?.assigned?.length) {
      let updated = false;
      for (const item of res.assigned) {
        const listKey = item.section === 'applications' ? 'jobs' : item.section;
        const target = db[listKey]?.find(x => x.id === item.id);
        if (target && target.sourceFile !== item.sourceFile) {
          target.sourceFile = item.sourceFile;
          updated = true;
        }
      }
      if (updated) save();
    }
    showSavedToast('synced');
  }).catch(err => {
    showSavedToast('error', err?.message || 'Network error');
  });
}

function hasCareerSource(revision) {
  return db.obsidianRevision === revision;
}

function applyCareerSource(bundle, force = false) {
  if (typeof persistActiveView === 'function') persistActiveView();
  const previous = db;
  const changed = force || db.bundleVersion !== bundle.version;
  db = changed ? applyCareerBundle(cloneData(db), bundle) : links({ ...db });
  db.obsidianRevision = bundle.obsidianRevision || '';
  if (!save()) {
    db = previous;
    return false;
  }
  if (changed && typeof render === 'function') {
    render();
  }
  return true;
}

const copyFeedbackTimers = new WeakMap();
let lastCopyAnnouncement = '';

function legacyCopyText(text) {
  const previousFocus = document.activeElement;
  const temp = Object.assign(document.createElement('textarea'), { value: text });
  temp.setAttribute('readonly', '');
  temp.style.cssText = 'position:fixed;inset-block-start:0;opacity:0';
  document.body.append(temp);
  temp.select();
  try {
    return document.execCommand('copy');
  } finally {
    temp.remove();
    previousFocus?.focus({ preventScroll: true });
  }
}

function reportCopyStatus(btn, ok) {
  const tip = btn?.nextElementSibling;
  clearTimeout(copyFeedbackTimers.get(btn));
  btn.removeAttribute('data-copied');
  btn.removeAttribute('data-failed');
  let msg = ok ? '已复制' : '复制失败';
  if (msg === lastCopyAnnouncement) msg += '\u00A0';
  lastCopyAnnouncement = msg;
  if (tip) tip.textContent = '';
  void btn.offsetWidth;
  btn.setAttribute(ok ? 'data-copied' : 'data-failed', '');
  if (tip) requestAnimationFrame(() => { tip.textContent = msg; });
  copyFeedbackTimers.set(btn, setTimeout(() => {
    btn.removeAttribute('data-copied');
    btn.removeAttribute('data-failed');
    if (tip) tip.textContent = '';
  }, 2000));
}

async function copyWithFeedback(btn, text) {
  const value = String(text ?? '');
  if (!value.trim()) {
    reportCopyStatus(btn, false);
    return;
  }
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(value);
    } else if (!legacyCopyText(value)) {
      throw new Error('Copy failed');
    }
    reportCopyStatus(btn, true);
  } catch {
    const ok = legacyCopyText(value);
    reportCopyStatus(btn, ok);
  }
}

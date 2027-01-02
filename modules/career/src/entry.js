import { byId, removeStore } from '/frame/dom.js?v=44';
import { bootModule } from '/frame/module-boot.js?v=44';
import { deriveWriteTokenKey } from '/frame/write-token.js?v=44';
import { createObsidianConnection } from './obsidian.js?v=44';

const MODULE_KEY = document.documentElement.dataset.module === 'resume' ? 'resume' : 'career';
const IS_RESUME = MODULE_KEY === 'resume';

const app = byId('career-app');
const status = byId('entry-status');
const error = byId('entry-error');

const scripts = IS_RESUME
  ? [
      '/modules/career/src/markdown.js?v=44',
      '/modules/career/src/compatibility.js?v=44',
      '/modules/career/src/ui-shared.js?v=44',
      '/modules/resume/src/app.js?v=44',
    ]
  : [
      '/modules/career/src/markdown.js?v=44',
      '/modules/career/templates/cv.js?v=44',
      '/modules/career/src/compatibility.js?v=44',
      '/modules/career/src/docx.js?v=44',
      '/modules/career/src/ui-shared.js?v=44',
      '/modules/career/src/app.js?v=44',
    ];

const lifecycle = new AbortController();

function loadScript(path) {
  return new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = path;
    script.async = false;
    script.onload = resolve;
    script.onerror = reject;
    document.head.append(script);
  });
}

function conceal() {
  lifecycle.abort();
  app.hidden = true;
  const toast = byId('save-toast');
  if (toast) toast.hidden = true;
}

function showError(message) {
  status.hidden = true;
  error.textContent = message;
  error.hidden = false;
}

bootModule({
  route: MODULE_KEY,
  els: {},
  loadToken: false,
  onConceal: conceal,
  onFail: showError,
  async onSession(session) {
    removeStore('career-studio-gemini-key-v1');
    removeStore('career-studio-gemini-model-v1');
    const sharedWriteTokenKey = await deriveWriteTokenKey(session.rawKey);
    return { sharedWriteTokenKey };
  },
  async onReady(ctx) {
    const { sharedWriteTokenKey } = ctx.extra || {};
    try {
      await Promise.all(scripts.map(loadScript));
      if (ctx.isConcealed() || lifecycle.signal.aborted) return;

      await createObsidianConnection(lifecycle.signal, sharedWriteTokenKey).restore();
      if (ctx.isConcealed() || lifecycle.signal.aborted) return;

      const url = new URL(location.href);
      if (url.searchParams.has('entry')) {
        url.searchParams.delete('entry');
        history.replaceState(history.state, '', url);
      }
      status.hidden = true;
      app.hidden = false;
    } catch {
      if (!ctx.isConcealed() && !lifecycle.signal.aborted) {
        showError(IS_RESUME ? '暂时无法加载职业档案，请刷新后重试。' : '暂时无法加载 Career，请刷新后重试。');
      }
    }
  },
});

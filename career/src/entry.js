import { byId } from '/shared/dom.js?v=28';
import { bootModule } from '/shared/module-boot.js?v=28';
import { deriveWriteTokenKey } from '/shared/write-token.js?v=28';
import { createObsidianConnection } from './obsidian.js?v=28';

const MODULE_KEY = document.documentElement.dataset.module === 'resume' ? 'resume' : 'career';
const IS_RESUME = MODULE_KEY === 'resume';

const app = byId('career-app');
const status = byId('entry-status');
const error = byId('entry-error');
const lockBtn = byId('career-lock');

const scripts = IS_RESUME
  ? [
      '/career/src/markdown.js?v=28',
      '/career/src/compatibility.js?v=28',
      '/career/src/ui-shared.js?v=28',
      '/resume/src/app.js?v=28',
    ]
  : [
      '/career/src/markdown.js?v=28',
      '/career/templates/cv.js?v=28',
      '/career/src/compatibility.js?v=28',
      '/career/src/docx.js?v=28',
      '/career/src/ui-shared.js?v=28',
      '/career/src/app.js?v=28',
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
  els: { lockBtn },
  loadToken: false,
  onConceal: conceal,
  onFail: showError,
  async onSession(session) {
    const [sharedWriteTokenKey, geminiKey] = await Promise.all([
      deriveWriteTokenKey(session.rawKey),
      IS_RESUME
        ? Promise.resolve(null)
        : import('/shared/gemini-config.js?v=28').then((m) => m.deriveGeminiKey(session.rawKey)),
    ]);
    return { sharedWriteTokenKey, geminiKey };
  },
  async onReady(ctx) {
    const { sharedWriteTokenKey, geminiKey } = ctx.extra || {};
    try {
      await Promise.all(scripts.map(loadScript));
      if (ctx.isConcealed() || lifecycle.signal.aborted) return;

      const tasks = [createObsidianConnection(lifecycle.signal, sharedWriteTokenKey).restore()];
      if (!IS_RESUME) {
        tasks.push(
          import('./gemini.js?v=28').then(({ createGeminiClient }) =>
            createGeminiClient(geminiKey, lifecycle.signal).restore()),
        );
      }
      await Promise.all(tasks);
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

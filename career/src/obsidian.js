import { githubRequest, listAndReadMarkdownDir, toBase64Utf8 } from '/shared/private-repo.js?v=4';
import { loadSharedWriteToken } from '/shared/write-token.js?v=1';

const REPO_OWNER = 'jonathanzhuxh';
const REPO_NAME = 'meta_private';
const REPO_BRANCH = 'main';
const CAREER_DIR = 'career';
const CAREER_CACHE_KEY = 'jz:private:career-tree-v1';

function removeStore(key) { try { localStorage.removeItem(key); } catch {} }

function encodeRepoPath(relPath) {
  return relPath.split('/').map(encodeURIComponent).join('/');
}

function escapeRegExp(str) {
  return String(str).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

const zh = {
  missingToken: '尚未配置统一令牌（请前往系统设置 → 数据同步） · 点击重试',
  authError: 'GitHub 令牌无效或缺少 meta_private 权限 · 点击重试',
  pending: 'meta_private/career/ 尚未初始化 · 点击检查更新',
  syncing: '正在检查 meta_private 更新…',
  ready: 'meta_private 已同步 · 点击检查更新',
  failed: '无法读取 meta_private（已载入本地资料仍可用） · 点击重试',
  importTitle: '导入 Markdown',
  importDesc: '用本地 Obsidian 文件夹（profile.md，及可选的 experience/、projects/、philosophy/）替换职业资料；求职记录与草稿保留。',
};

const SYNC_STATES = {
  syncing: 'syncing',
  ready: 'ok',
  pending: 'idle',
  missingToken: 'error',
  authError: 'error',
  failed: 'error',
};

export function createObsidianConnection(signal, sharedWriteTokenKey = null) {
  const dialog = document.getElementById('obsidian-dialog');
  const syncBtn = document.getElementById('career-sync-btn');
  let message = 'syncing';
  let busy = false;
  let writeToken = '';
  let writeQueue = Promise.resolve();

  function refresh() {
    dialog?.querySelectorAll('[data-label]').forEach(node => {
      if (zh[node.dataset.label]) node.textContent = zh[node.dataset.label];
    });
    if (!syncBtn) return;
    const state = SYNC_STATES[message] || 'idle';
    const title = zh[message] || '同步状态：就绪 · 点击检查更新';
    syncBtn.dataset.state = state;
    if (state === 'syncing') {
      syncBtn.setAttribute('aria-busy', 'true');
    } else {
      syncBtn.removeAttribute('aria-busy');
    }
    syncBtn.title = title;
    syncBtn.setAttribute('aria-label', title);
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
      // Unified write token unavailable; stay read-only until configured in Settings.
    }
  }

  async function synchronize(force = false) {
    if (busy || signal.aborted) return;
    busy = true;
    message = 'syncing';
    refresh();
    const request = new AbortController();
    const abort = () => request.abort();
    signal.addEventListener('abort', abort, { once: true });
    const timer = setTimeout(abort, 15000);
    try {
      await loadStoredWriteToken(request.signal);
      if (signal.aborted) return;
      if (!writeToken) {
        message = 'missingToken';
        return;
      }
      const res = await listAndReadMarkdownDir(CAREER_DIR, writeToken, {
        signal: request.signal,
        cacheKey: CAREER_CACHE_KEY,
        force,
      });
      if (signal.aborted) return;
      if (res.status === 'missing-token') {
        message = 'missingToken';
        return;
      }
      if (res.status === 'auth-error') {
        message = 'authError';
        return;
      }
      if (res.status === 'not-found') {
        message = 'pending';
        return;
      }
      if (res.status !== 'ready') {
        message = 'failed';
        return;
      }

      const revision = `tree:${res.treeSha}`;
      if (!hasCareerSource(revision)) {
        const files = Object.entries(res.files).map(([name, entry]) => ({
          name,
          size: new Blob([entry.content]).size,
          text: async () => entry.content,
        }));
        const bundle = await CareerMarkdown.importFolder(files);
        if (signal.aborted) return;
        bundle.obsidianRevision = revision;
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
    const encodedContent = toBase64Utf8(content);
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
    removeStore(CAREER_CACHE_KEY);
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
    removeStore(CAREER_CACHE_KEY);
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
                : op.section === 'snippets'
                  ? CareerMarkdown.serializeSnippet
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

  window.careerObsidian = {
    canWrite: () => Boolean(writeToken && !signal.aborted),
    syncRecords,
  };

  syncBtn?.addEventListener('click', () => synchronize(true));
  signal.addEventListener('abort', () => {
    writeToken = '';
    delete window.careerObsidian;
  }, { once: true });
  removeStore('career-studio-obsidian-v1');
  refresh();
  return { restore: () => synchronize(false) };
}

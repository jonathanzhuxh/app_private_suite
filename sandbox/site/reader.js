import { renderMarkdownToFragment } from './markdown.js?v=2';

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function formatCharCount(text) {
  const len = String(text || '').replace(/\s+/g, '').length;
  if (len >= 10000) return `${(len / 10000).toFixed(2)} 万字`;
  return `${len.toLocaleString('zh-CN')} 字`;
}

export function renderReaderView(container, {
  docsData,
  docId,
  resolveDoc,
  onSelectDoc,
  onNavigateDoc,
}) {
  container.replaceChildren();
  const coreDocs = Array.isArray(docsData?.coreDocs) ? docsData.coreDocs : [];
  const archiveDocs = Array.isArray(docsData?.archiveDocs) ? docsData.archiveDocs : [];
  const allDocs = [...coreDocs, ...archiveDocs];

  if (allDocs.length === 0) {
    container.append(el('p', 'sbx-caption', '暂无设定文库资料，请点击顶部刷新重试。'));
    return;
  }

  const activeDoc = allDocs.find((d) => d.id === docId) || coreDocs[0] || allDocs[0];
  const isArchiveActive = archiveDocs.some((d) => d.id === activeDoc.id);

  const shell = el('div', 'sbx-reader-shell');

  const sidebar = el('aside', 'sbx-reader-sidebar');
  sidebar.setAttribute('aria-label', '文库章节目录');

  const coreGroupTitle = el('p', 'sbx-reader-group-title', '核心设定文库');
  const coreNav = el('nav', 'sbx-reader-nav');

  let activeMobileBtn = null;
  function makeDocBtn(doc, badgeText, { isMobile = false } = {}) {
    const isActive = doc.id === activeDoc.id;
    const btn = el('button', `sbx-reader-item${isActive ? ' active' : ''}`);
    btn.type = 'button';
    btn.setAttribute('aria-current', isActive ? 'page' : 'false');
    btn.append(
      el('span', 'sbx-reader-item-badge', badgeText),
      el('span', 'sbx-reader-item-title', doc.title),
    );
    btn.addEventListener('click', () => onSelectDoc?.(doc.id));
    if (isMobile && isActive) activeMobileBtn = btn;
    return btn;
  }

  for (const doc of coreDocs) {
    coreNav.append(makeDocBtn(doc, doc.category || '设定'));
  }
  sidebar.append(coreGroupTitle, coreNav);

  if (archiveDocs.length > 0) {
    const archiveBox = el('details', 'sbx-archive-group');
    archiveBox.open = isArchiveActive;
    const summary = el('summary', 'sbx-archive-summary', `历史原型参考稿 (${archiveDocs.length})`);
    const archiveNav = el('nav', 'sbx-reader-nav sbx-archive-nav');
    for (const doc of archiveDocs) {
      const shortSeries = (doc.series || '').split(' ')[0] || '原型';
      archiveNav.append(makeDocBtn(doc, shortSeries));
    }
    archiveBox.append(summary, archiveNav);
    sidebar.append(archiveBox);
  }

  const sideFoot = el('div', 'sbx-reader-sidebar-foot');
  const settingsLink = el('a', 'sbx-subtle-link', 'Private Suite 设置 →');
  settingsLink.href = '/settings/?tab=security';
  sideFoot.append(settingsLink);
  sidebar.append(sideFoot);

  // Mobile <= 820px: single-line horizontal scrollable pills (no <details> dropdown)
  const mobileNav = el('nav', 'sbx-reader-mobile-nav');
  mobileNav.setAttribute('aria-label', '文库章节快速切换');
  const mobileTrack = el('div', 'sbx-reader-mobile-track');
  for (const doc of coreDocs) {
    mobileTrack.append(makeDocBtn(doc, doc.category || '设定', { isMobile: true }));
  }
  if (archiveDocs.length > 0) {
    const sep = el('span', 'sbx-topic-sep');
    sep.setAttribute('aria-hidden', 'true');
    mobileTrack.append(sep);
    for (const doc of archiveDocs) {
      const shortSeries = (doc.series || '').split(' ')[0] || '原型';
      mobileTrack.append(makeDocBtn(doc, shortSeries, { isMobile: true }));
    }
  }
  mobileNav.append(mobileTrack);

  const articleCol = el('div', 'sbx-reader-main');
  const articleWrap = el('div', 'sbx-reader-article');

  const docCard = el('section', 'sbx-card');
  const docHead = el('div', 'sbx-doc-reader-head');
  if (activeDoc.series) {
    docHead.append(el('span', 'sbx-tag', `历史原型 · ${activeDoc.series}`));
  }
  docHead.append(
    el('span', 'sbx-doc-cat', activeDoc.category || '原文'),
    el('span', 'sbx-doc-chars', formatCharCount(activeDoc.content)),
  );
  docCard.append(
    docHead,
    el('h2', 'sbx-hero-title', activeDoc.title),
    renderMarkdownToFragment(activeDoc.content || '', {
      resolveDoc,
      onNavigateDoc,
    }),
  );
  articleWrap.append(docCard);

  articleCol.append(articleWrap);
  shell.append(sidebar, mobileNav, articleCol);
  container.append(shell);
  articleCol.scrollTop = 0;

  if (activeMobileBtn && window.innerWidth <= 820) {
    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    activeMobileBtn.scrollIntoView({
      inline: 'center',
      block: 'nearest',
      behavior: reduced ? 'auto' : 'smooth',
    });
  }
}

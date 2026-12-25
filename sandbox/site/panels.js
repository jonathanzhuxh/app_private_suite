import { createDiagramWidget } from './diagram.js?v=1';
import { closeDocModal, openDocModal } from './markdown.js?v=1';
import { renderCompareView } from './render.js?v=1';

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

let instBound = false;

function ensureInstDialogBindings(dialog, closeBtn) {
  if (instBound) return;
  instBound = true;
  closeBtn?.addEventListener('click', () => {
    if (dialog.open) dialog.close();
  });
  if (!('closedBy' in HTMLDialogElement.prototype)) {
    let pressedOutside = false;
    const isOutside = (e) => {
      const r = dialog.getBoundingClientRect();
      return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
    };
    dialog.addEventListener('pointerdown', (e) => { pressedOutside = isOutside(e); });
    dialog.addEventListener('pointerup', (e) => {
      if (pressedOutside && isOutside(e) && dialog.open) dialog.close();
      pressedOutside = false;
    });
  }
}

export function openInstitutionDialog(docsData, activeWorldId, { onSelectWorld } = {}) {
  const dialog = document.getElementById('inst-dialog');
  const titleEl = document.getElementById('inst-dialog-title');
  const badgeEl = document.getElementById('inst-dialog-badge');
  const bodyEl = document.getElementById('inst-dialog-body');
  const closeBtn = document.getElementById('inst-dialog-close');
  if (!dialog || !titleEl || !badgeEl || !bodyEl) return;

  ensureInstDialogBindings(dialog, closeBtn);

  if (!docsData) {
    badgeEl.textContent = '制度';
    titleEl.textContent = '制度架构与对照';
    bodyEl.replaceChildren(el('p', 'sbx-caption', '尚未加载到 sandbox/data.json 制度数据，请点击顶部刷新重试。'));
    if (!dialog.open) dialog.showModal();
    return;
  }

  const world = docsData.worlds.find((w) => w.id === activeWorldId) || docsData.worlds[0];
  let subTab = 'dimensions';

  badgeEl.textContent = world ? `${world.id} · ${world.era}` : '制度';
  titleEl.textContent = `${world?.title || ''} · 制度设计`;

  const tabBar = el('div', 'sbx-modal-tabs');
  const stage = el('div', 'sbx-modal-stage');

  const tabs = [
    { id: 'dimensions', label: '五大制度维度' },
    { id: 'diagram', label: '交互架构图解' },
    { id: 'compare', label: '跨世界制度对照' },
  ];

  function renderSubTab() {
    for (const btn of tabBar.children) {
      const active = btn.dataset.sub === subTab;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-pressed', active ? 'true' : 'false');
    }

    stage.replaceChildren();
    if (subTab === 'dimensions' && world) {
      const hero = el('div', 'sbx-inst-hero');
      hero.append(
        el('p', 'sbx-summary', world.summary || ''),
      );
      if (world.divergence) {
        const div = el('div', 'sbx-divergence');
        div.append(el('span', 'sbx-divergence-label', '历史分叉点'), el('p', '', world.divergence));
        hero.append(div);
      }
      const grid = el('div', 'sbx-inst-grid');
      for (const dim of docsData.dimensions || []) {
        const entry = world.institutions?.[dim.id];
        if (!entry) continue;
        const card = el('article', 'sbx-inst-card');
        card.append(
          el('span', 'sbx-inst-dim', dim.label),
          el('h3', 'sbx-inst-title', entry.title),
          el('p', 'sbx-inst-summary', entry.summary),
        );
        if (Array.isArray(entry.highlights) && entry.highlights.length > 0) {
          const ul = el('ul', 'sbx-bullets');
          for (const h of entry.highlights) ul.append(el('li', '', h));
          card.append(ul);
        }
        grid.append(card);
      }
      stage.append(hero, grid);
    } else if (subTab === 'diagram' && world?.diagram) {
      if (world.diagram.caption) {
        stage.append(el('p', 'sbx-caption', world.diagram.caption));
      }
      stage.append(createDiagramWidget(world.diagram));
    } else {
      renderCompareView(stage, {
        worlds: docsData.worlds,
        dimensions: docsData.dimensions,
        onSelectWorld: (wid) => {
          if (dialog.open) dialog.close();
          onSelectWorld?.(wid);
        },
      });
    }
    bodyEl.scrollTop = 0;
  }

  for (const t of tabs) {
    const btn = el('button', 'sbx-modal-tab', t.label);
    btn.type = 'button';
    btn.dataset.sub = t.id;
    btn.addEventListener('click', () => {
      subTab = t.id;
      renderSubTab();
    });
    tabBar.append(btn);
  }

  bodyEl.replaceChildren(tabBar, stage);
  renderSubTab();
  if (!dialog.open) dialog.showModal();
}

export function openDocsPickerDialog(docsData, activeWorldId, { resolveDoc, onNavigateWorld } = {}) {
  const dialog = document.getElementById('inst-dialog');
  const titleEl = document.getElementById('inst-dialog-title');
  const badgeEl = document.getElementById('inst-dialog-badge');
  const bodyEl = document.getElementById('inst-dialog-body');
  const closeBtn = document.getElementById('inst-dialog-close');
  if (!dialog || !titleEl || !badgeEl || !bodyEl) return;

  ensureInstDialogBindings(dialog, closeBtn);

  if (!docsData) {
    badgeEl.textContent = '原文';
    titleEl.textContent = '原始设定文库';
    bodyEl.replaceChildren(el('p', 'sbx-caption', '尚未加载到 sandbox/data.json 原文数据，请点击顶部刷新重试。'));
    if (!dialog.open) dialog.showModal();
    return;
  }

  badgeEl.textContent = '11 篇设定原文';
  titleEl.textContent = '原始设定 Markdown 文库';

  const frag = document.createDocumentFragment();
  const sortedWorlds = [
    ...docsData.worlds.filter((w) => w.id === activeWorldId),
    ...docsData.worlds.filter((w) => w.id !== activeWorldId),
  ];

  for (const w of sortedWorlds) {
    const sec = el('section', 'sbx-doc-group');
    sec.append(el('h3', 'sbx-doc-group-title', `${w.id} · ${w.title}（${(w.docs || []).length} 篇）`));
    const list = el('div', 'sbx-doc-list');
    for (const doc of w.docs || []) {
      const row = el('div', 'sbx-doc-row');
      const info = el('div', 'sbx-doc-info');
      info.append(
        el('span', 'sbx-doc-cat', doc.category || '设定'),
        el('span', 'sbx-doc-title', doc.title),
        el('span', 'sbx-doc-chars', formatCharCount(doc.content)),
      );
      const openBtn = el('button', 'sbx-btn sbx-btn-inline', '阅读原文');
      openBtn.type = 'button';
      openBtn.addEventListener('click', () => {
        if (dialog.open) dialog.close();
        openDocModal(w, doc, {
          resolveDoc,
          onNavigateDoc: (targetWorld) => {
            if (targetWorld?.id) onNavigateWorld?.(targetWorld.id);
          },
        });
      });
      row.append(info, openBtn);
      list.append(row);
    }
    sec.append(list);
    frag.append(sec);
  }

  bodyEl.replaceChildren(frag);
  bodyEl.scrollTop = 0;
  if (!dialog.open) dialog.showModal();
}

export function closeSecondaryDialogs() {
  closeDocModal();
  const instDialog = document.getElementById('inst-dialog');
  if (instDialog?.open) instDialog.close();
}

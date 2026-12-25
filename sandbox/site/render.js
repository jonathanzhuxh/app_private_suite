import { createDiagramWidget } from './diagram.js?v=1';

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

function makeSectionHead(titleText, noteText) {
  const head = el('div', 'sbx-section-head');
  head.append(el('h2', 'sbx-section-title', titleText));
  if (noteText) {
    head.append(el('span', 'sbx-section-note', noteText));
  }
  return head;
}

function buildHighlightsList(highlights) {
  const list = el('ul', 'sbx-bullets');
  for (const item of highlights || []) {
    list.append(el('li', '', item));
  }
  return list;
}

export function renderWorldView(container, { world, dimensions, onOpenDoc }) {
  const frag = document.createDocumentFragment();

  // 1. Overview & Divergence Card
  const hero = el('section', 'sbx-card');
  hero.setAttribute('aria-label', `${world.title} 概览`);

  const topRow = el('div', 'sbx-hero-top');
  topRow.append(
    el('span', 'sbx-era-badge', world.era),
    el('span', 'sbx-meta-chip', `${(world.docs || []).length} 篇原文`),
    el('span', 'sbx-meta-chip', `${(world.timeline || []).length} 个阶段`),
  );

  const title = el('h2', 'sbx-hero-title', world.title);
  const subtitle = el('p', 'sbx-hero-subtitle', world.subtitle);

  const divBox = el('div', 'sbx-divergence');
  divBox.append(
    el('span', 'sbx-divergence-label', '历史分叉点'),
    el('p', '', world.divergence),
  );

  const summary = el('p', 'sbx-summary', world.summary);

  const tagRow = el('div', 'sbx-tag-row');
  for (const p of world.principles || []) {
    tagRow.append(el('span', 'sbx-tag', p));
  }

  hero.append(topRow, title, subtitle, divBox, summary, tagRow);
  frag.append(hero);

  // 2. Interactive Static SVG Diagram Card
  if (world.diagram) {
    const diagramCard = el('section', 'sbx-card');
    diagramCard.setAttribute('aria-label', world.diagram.title || '制度与格局图解');
    diagramCard.append(makeSectionHead(world.diagram.title || '制度与格局图解', '交互矢量简图'));
    if (world.diagram.caption) {
      diagramCard.append(el('p', 'sbx-caption', world.diagram.caption));
    }
    diagramCard.append(createDiagramWidget(world.diagram));
    frag.append(diagramCard);
  }

  // 3. Timeline / Roadmap Card
  const timelineCard = el('section', 'sbx-card');
  timelineCard.setAttribute('aria-label', '演化脉络');
  timelineCard.append(makeSectionHead('演化脉络', `共 ${(world.timeline || []).length} 个阶段`));

  const timelineList = el('ol', 'sbx-timeline');
  for (const step of world.timeline || []) {
    const li = el('li', 'sbx-timeline-item');
    const stepHead = el('div', 'sbx-timeline-head');
    stepHead.append(
      el('span', 'sbx-timeline-period', step.period),
      el('h3', 'sbx-timeline-title', step.title),
    );
    li.append(stepHead, el('p', 'sbx-timeline-summary', step.summary));
    if (Array.isArray(step.tags) && step.tags.length > 0) {
      const tags = el('div', 'sbx-tag-row');
      for (const t of step.tags) tags.append(el('span', 'sbx-tag', t));
      li.append(tags);
    }
    timelineList.append(li);
  }
  timelineCard.append(timelineList);
  frag.append(timelineCard);

  // 4. Institutional Dimensions Grid
  const instCard = el('section', 'sbx-card');
  instCard.setAttribute('aria-label', '五大制度维度');
  instCard.append(makeSectionHead('五大制度维度', '结构化拆解'));

  const instGrid = el('div', 'sbx-inst-grid');
  for (const dim of dimensions || []) {
    const entry = world.institutions?.[dim.id];
    if (!entry) continue;
    const cell = el('article', 'sbx-inst-card');
    cell.append(
      el('span', 'sbx-inst-dim', dim.label),
      el('h3', 'sbx-inst-title', entry.title),
      el('p', 'sbx-inst-summary', entry.summary),
    );
    if (Array.isArray(entry.highlights) && entry.highlights.length > 0) {
      cell.append(buildHighlightsList(entry.highlights));
    }
    instGrid.append(cell);
  }
  instCard.append(instGrid);
  frag.append(instCard);

  // 5. Source Documents List
  const docsCard = el('section', 'sbx-card');
  docsCard.setAttribute('aria-label', '原始设定文本');
  docsCard.append(makeSectionHead('原始设定文本', `${(world.docs || []).length} 篇`));

  const docList = el('div', 'sbx-doc-list');
  for (const doc of world.docs || []) {
    const row = el('div', 'sbx-doc-row');
    const info = el('div', 'sbx-doc-info');
    info.append(
      el('span', 'sbx-doc-cat', doc.category || '设定'),
      el('span', 'sbx-doc-title', doc.title),
      el('span', 'sbx-doc-chars', formatCharCount(doc.content)),
    );

    const openBtn = el('button', 'sbx-btn sbx-btn-inline', '阅读原文');
    openBtn.type = 'button';
    openBtn.addEventListener('click', () => onOpenDoc?.(world, doc));

    row.append(info, openBtn);
    docList.append(row);
  }
  docsCard.append(docList);
  frag.append(docsCard);

  container.replaceChildren(frag);
}

export function renderCompareView(container, { worlds, dimensions, onSelectWorld }) {
  const frag = document.createDocumentFragment();

  const card = el('section', 'sbx-card');
  card.setAttribute('aria-label', '跨世界制度对照');
  card.append(
    makeSectionHead('跨世界制度对照', `${worlds.length} 个世界 × ${dimensions.length} 个维度`),
    el('p', 'sbx-caption', '横向比较「1644 北风南渡」「1945 东亚风云」「2025 重建华夏」在权力结构、合法性来源、央地关系、军政关系与地缘格局上的设计差异。'),
  );

  // Desktop Table
  const tableWrap = el('div', 'sbx-compare-table-wrap');
  const table = el('table', 'sbx-compare-table');
  const thead = document.createElement('thead');
  const headRow = document.createElement('tr');

  const dimTh = el('th', 'sbx-compare-dim-col', '制度维度');
  dimTh.scope = 'col';
  headRow.append(dimTh);

  for (const w of worlds) {
    const th = document.createElement('th');
    th.scope = 'col';
    const worldBtn = el('button', 'sbx-compare-world-btn', `${w.id} · ${w.title}`);
    worldBtn.type = 'button';
    worldBtn.title = `切换至 ${w.id} ${w.title}`;
    worldBtn.addEventListener('click', () => onSelectWorld?.(w.id));
    th.append(worldBtn);
    headRow.append(th);
  }
  thead.append(headRow);

  const tbody = document.createElement('tbody');
  for (const dim of dimensions) {
    const tr = document.createElement('tr');
    const rowTh = el('th', 'sbx-compare-dim-col', dim.label);
    rowTh.scope = 'row';
    tr.append(rowTh);

    for (const w of worlds) {
      const td = document.createElement('td');
      const inst = w.institutions?.[dim.id];
      if (inst) {
        td.append(
          el('h3', 'sbx-compare-cell-title', inst.title),
          el('p', 'sbx-compare-cell-summary', inst.summary),
        );
        if (Array.isArray(inst.highlights) && inst.highlights.length > 0) {
          td.append(buildHighlightsList(inst.highlights));
        }
      }
      tr.append(td);
    }
    tbody.append(tr);
  }
  table.append(thead, tbody);
  tableWrap.append(table);

  // Mobile Stacked Dimension Cards (<= 820px)
  const mobileWrap = el('div', 'sbx-compare-mobile');
  for (const dim of dimensions) {
    const dimCard = el('article', 'sbx-compare-dim-card');
    dimCard.append(el('h3', 'sbx-compare-dim-heading', dim.label));

    for (const w of worlds) {
      const inst = w.institutions?.[dim.id];
      if (!inst) continue;
      const block = el('div', 'sbx-compare-world-block');
      const blockHead = el('div', 'sbx-compare-world-head');
      const worldBtn = el('button', 'sbx-compare-world-btn', `${w.id} · ${w.title}`);
      worldBtn.type = 'button';
      worldBtn.addEventListener('click', () => onSelectWorld?.(w.id));
      blockHead.append(worldBtn, el('span', 'sbx-era-badge', w.era));

      block.append(
        blockHead,
        el('h4', 'sbx-compare-cell-title', inst.title),
        el('p', 'sbx-compare-cell-summary', inst.summary),
      );
      if (Array.isArray(inst.highlights) && inst.highlights.length > 0) {
        block.append(buildHighlightsList(inst.highlights));
      }
      dimCard.append(block);
    }

    mobileWrap.append(dimCard);
  }

  card.append(tableWrap, mobileWrap);
  frag.append(card);
  container.replaceChildren(frag);
}

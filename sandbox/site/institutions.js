import { createDiagramWidget } from './diagram.js?v=2';

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function makeDocButton(label, docId, onOpenDoc, primary = false) {
  const btn = el('button', `sbx-btn${primary ? ' sbx-btn-primary' : ''}`, label);
  btn.type = 'button';
  btn.addEventListener('click', () => onOpenDoc?.(docId));
  return btn;
}

function buildSettingsFooter() {
  const footer = el('footer', 'sbx-subtle-footer');
  const settingsLink = el('a', 'sbx-subtle-link', '账号、密码与回写令牌在 Private Suite 设置中统一维护 →');
  settingsLink.href = '/settings/?tab=security';
  footer.append(settingsLink);
  return footer;
}

function renderCentralView(page, docsData, onOpenDoc) {
  const cs = docsData.centralSystem || {};

  // 1. Hero + Quick Jumps
  const hero = el('section', 'sbx-card');
  const heroTop = el('div', 'sbx-hero-top');
  heroTop.append(
    el('span', 'sbx-era-badge', '中央制度 · 2025 进化型政治制度'),
    el('span', 'sbx-meta-chip', `${(docsData.axioms || []).length} 条基本公理`),
    el('span', 'sbx-meta-chip', '两重维度四权分立'),
  );
  hero.append(
    heroTop,
    el('h2', 'sbx-hero-title', '中央制度与两重四权架构'),
    el('p', 'sbx-hero-subtitle', docsData.subtitle || '1945 终局版图 · 2025 进化型制度设计'),
  );
  if (cs.overview || docsData.summary) {
    hero.append(el('p', 'sbx-summary', cs.overview || docsData.summary));
  }
  if (Array.isArray(docsData.principles) && docsData.principles.length > 0) {
    const tagRow = el('div', 'sbx-tag-row');
    for (const p of docsData.principles) tagRow.append(el('span', 'sbx-tag', p));
    hero.append(tagRow);
  }
  const quickActions = el('div', 'sbx-inst-actions');
  quickActions.append(
    makeDocButton('阅读白皮书全文', '2025-whitepaper', onOpenDoc, true),
    makeDocButton('阅读思想起源', '2025-origins', onOpenDoc, false),
  );
  hero.append(quickActions);
  page.append(hero);

  // 2. Three Axioms
  if (Array.isArray(docsData.axioms) && docsData.axioms.length > 0) {
    const axiomsSec = el('section', 'sbx-card');
    axiomsSec.append(el('h3', 'sbx-section-title', '三条基本公理'));
    const axGrid = el('div', 'sbx-axioms-grid');
    docsData.axioms.forEach((ax, idx) => {
      const card = el('article', 'sbx-axiom-card');
      card.append(
        el('span', 'sbx-inst-dim', `AXIOM 0${idx + 1}`),
        el('h4', 'sbx-inst-title', ax.title),
        el('p', 'sbx-inst-summary', ax.summary),
      );
      axGrid.append(card);
    });
    axiomsSec.append(axGrid);
    page.append(axiomsSec);
  }

  // 3. Interactive SVG Diagram
  if (docsData.diagram) {
    const diagCard = el('section', 'sbx-card');
    diagCard.append(el('h3', 'sbx-section-title', docsData.diagram.title || '两重维度四权分立与跨极制衡'));
    if (docsData.diagram.caption) diagCard.append(el('p', 'sbx-caption', docsData.diagram.caption));
    diagCard.append(createDiagramWidget(docsData.diagram));
    page.append(diagCard);
  }

  // 4. Four Roles Matrix
  if (Array.isArray(cs.roles) && cs.roles.length > 0) {
    const roleSec = el('section', 'sbx-card');
    roleSec.append(el('h3', 'sbx-section-title', '四重角色与双轨合法性矩阵'));
    const roleGrid = el('div', 'sbx-inst-grid');
    for (const r of cs.roles) {
      const cell = el('article', 'sbx-inst-card');
      const head = el('div', 'sbx-info-head');
      head.append(el('span', 'sbx-inst-dim', r.name), el('span', 'sbx-chip', r.category));
      cell.append(
        head,
        el('h4', 'sbx-inst-title', r.organs),
        el('p', 'sbx-info-sub', `合法性来源：${r.legitimacy}`),
        el('p', 'sbx-inst-summary', r.role),
      );
      roleGrid.append(cell);
    }
    roleSec.append(roleGrid);
    page.append(roleSec);
  }

  // 5. Four Official Classes
  if (Array.isArray(cs.officials) && cs.officials.length > 0) {
    const offSec = el('section', 'sbx-card');
    offSec.append(el('h3', 'sbx-section-title', '公职人员四类递进门槛'));
    const offGrid = el('div', 'sbx-inst-grid');
    for (const cls of cs.officials) {
      const cell = el('article', 'sbx-inst-card');
      cell.append(
        el('span', 'sbx-inst-dim', cls.neutrality || '公职门槛'),
        el('h4', 'sbx-inst-title', cls.name),
        el('p', 'sbx-info-sub', `准入：${cls.threshold}`),
        el('p', 'sbx-info-sub', `任期：${cls.term}`),
      );
      if (Array.isArray(cls.points) && cls.points.length > 0) {
        const ul = el('ul', 'sbx-bullets');
        for (const pt of cls.points) ul.append(el('li', '', pt));
        cell.append(ul);
      }
      offGrid.append(cell);
    }
    offSec.append(offGrid);
    page.append(offSec);
  }

  // 6. Key Constitutional Procedures
  if (Array.isArray(cs.procedures) && cs.procedures.length > 0) {
    const procSec = el('section', 'sbx-card');
    procSec.append(el('h3', 'sbx-section-title', '核心宪政程序与制衡机制'));
    const procGrid = el('div', 'sbx-inst-grid');
    for (const proc of cs.procedures) {
      const cell = el('article', 'sbx-inst-card');
      cell.append(
        el('h4', 'sbx-inst-title', proc.title),
        el('p', 'sbx-inst-summary', proc.summary),
      );
      if (Array.isArray(proc.points) && proc.points.length > 0) {
        const ul = el('ul', 'sbx-bullets');
        for (const pt of proc.points) ul.append(el('li', '', pt));
        cell.append(ul);
      }
      procGrid.append(cell);
    }
    procSec.append(procGrid);
    page.append(procSec);
  }
}

function renderLocalView(page, docsData, onOpenDoc) {
  const ls = docsData.localSystem || {};

  // 1. Hero
  const hero = el('section', 'sbx-card');
  const heroTop = el('div', 'sbx-hero-top');
  heroTop.append(
    el('span', 'sbx-era-badge', '地方制度 · 联邦均权体制'),
    el('span', 'sbx-meta-chip', '县/区 — 郡 — 道/市三级制'),
  );
  hero.append(
    heroTop,
    el('h2', 'sbx-hero-title', '地方行政体制与央地均权'),
    el('p', 'sbx-summary', ls.overview || ''),
  );
  const quickActions = el('div', 'sbx-inst-actions');
  quickActions.append(
    makeDocButton('阅读重建华夏总纲', '2025-charter', onOpenDoc, true),
    makeDocButton('阅读满洲行政区划', '2025-manchuria', onOpenDoc, false),
  );
  hero.append(quickActions);
  page.append(hero);

  // 2. Three-Tier Hierarchy Diagram
  if (Array.isArray(ls.tiers) && ls.tiers.length > 0) {
    const tierSec = el('section', 'sbx-card');
    tierSec.append(el('h3', 'sbx-section-title', '三级地方治理层级（县/区 → 郡 → 道/市）'));
    const flow = el('div', 'sbx-tier-flow');
    ls.tiers.forEach((t, idx) => {
      const card = el('article', 'sbx-tier-card');
      card.append(
        el('span', 'sbx-inst-dim', t.level),
        el('h4', 'sbx-tier-name', t.name),
        el('p', 'sbx-inst-summary', t.desc),
      );
      flow.append(card);
      if (idx < ls.tiers.length - 1) {
        flow.append(el('span', 'sbx-tier-arrow', '→'));
      }
    });
    tierSec.append(flow);
    page.append(tierSec);
  }

  // 3. Special Tiers & Entities
  if (Array.isArray(ls.specialTiers) && ls.specialTiers.length > 0) {
    const spSec = el('section', 'sbx-card');
    spSec.append(el('h3', 'sbx-section-title', '首都特区、直辖市与自治地方区分'));
    const spGrid = el('div', 'sbx-inst-grid');
    for (const sp of ls.specialTiers) {
      const cell = el('article', 'sbx-inst-card');
      cell.append(
        el('span', 'sbx-inst-dim', sp.badge),
        el('h4', 'sbx-inst-title', sp.name),
        el('p', 'sbx-inst-summary', sp.scope),
      );
      spGrid.append(cell);
    }
    spSec.append(spGrid);
    page.append(spSec);
  }

  // 4. Central-Local Constitutional Principles
  if (Array.isArray(ls.principles) && ls.principles.length > 0) {
    const prinSec = el('section', 'sbx-card');
    prinSec.append(el('h3', 'sbx-section-title', '央地关系与总统联席选举原则'));
    const axGrid = el('div', 'sbx-axioms-grid');
    ls.principles.forEach((pr, idx) => {
      const card = el('article', 'sbx-axiom-card');
      card.append(
        el('span', 'sbx-inst-dim', `PRINCIPLE 0${idx + 1}`),
        el('h4', 'sbx-inst-title', pr.title),
        el('p', 'sbx-inst-summary', pr.summary),
      );
      axGrid.append(card);
    });
    prinSec.append(axGrid);
    page.append(prinSec);
  }

  // 5. Collapsed Historical Reference (1644 北风南渡·地方四司)
  if (ls.historicalRef) {
    const refSec = el('section', 'sbx-card');
    const details = el('details', 'sbx-hist-details');
    details.append(el('summary', 'sbx-hist-summary', ls.historicalRef.title || '1644《北风南渡》地方四司参考'));
    const inner = el('div', 'sbx-hist-body');
    if (ls.historicalRef.note) {
      inner.append(el('p', 'sbx-inst-summary', ls.historicalRef.note));
    }
    if (Array.isArray(ls.historicalRef.branches) && ls.historicalRef.branches.length > 0) {
      const bGrid = el('div', 'sbx-inst-grid');
      for (const br of ls.historicalRef.branches) {
        const card = el('article', 'sbx-inst-card');
        card.append(el('h4', 'sbx-inst-title', br.name), el('p', 'sbx-inst-summary', br.desc));
        bGrid.append(card);
      }
      inner.append(bGrid);
    }
    const refActions = el('div', 'sbx-inst-actions');
    refActions.append(makeDocButton('查阅《北风南渡 制度设计》原文', '1644-institutions', onOpenDoc, false));
    inner.append(refActions);
    details.append(inner);
    refSec.append(details);
    page.append(refSec);
  }
}

function renderPolicyView(page, docsData, onOpenDoc) {
  const pol = docsData.policies || {};

  // 1. Hero
  const hero = el('section', 'sbx-card');
  const heroTop = el('div', 'sbx-hero-top');
  heroTop.append(
    el('span', 'sbx-era-badge', '基本国策 · 有限公营与市场开放'),
    el('span', 'sbx-meta-chip', '经济制度 + 国家公共服务系统'),
  );
  hero.append(
    heroTop,
    el('h2', 'sbx-hero-title', '重建华夏 · 基本国策'),
    el('p', 'sbx-summary', pol.overview || ''),
  );
  const quickActions = el('div', 'sbx-inst-actions');
  quickActions.append(
    makeDocButton('阅读《重建华夏 基本国策》全文', '2025-policy', onOpenDoc, true),
  );
  hero.append(quickActions);
  page.append(hero);

  // 2. Policy Groups
  for (const grp of pol.groups || []) {
    const sec = el('section', 'sbx-card');
    sec.append(el('h3', 'sbx-section-title', grp.category));
    const grid = el('div', 'sbx-inst-grid');
    for (const item of grp.items || []) {
      const cell = el('article', 'sbx-inst-card');
      cell.append(
        el('span', 'sbx-inst-dim', grp.category),
        el('h4', 'sbx-inst-title', item.title),
        el('p', 'sbx-inst-summary', item.summary),
      );
      if (Array.isArray(item.points) && item.points.length > 0) {
        const ul = el('ul', 'sbx-bullets');
        for (const pt of item.points) ul.append(el('li', '', pt));
        cell.append(ul);
      }
      grid.append(cell);
    }
    sec.append(grid);
    page.append(sec);
  }
}

export function renderInstitutionsView(container, { topic = 'central', docsData, onOpenDoc }) {
  container.replaceChildren();
  const page = el('div', 'sbx-inst-page');

  if (!docsData) {
    page.append(el('p', 'sbx-caption', '暂无制度设定数据，请点击顶部刷新重试。'));
    container.append(page);
    return;
  }

  if (topic === 'local') {
    renderLocalView(page, docsData, onOpenDoc);
  } else if (topic === 'policy') {
    renderPolicyView(page, docsData, onOpenDoc);
  } else {
    renderCentralView(page, docsData, onOpenDoc);
  }

  page.append(buildSettingsFooter());
  container.append(page);
  container.scrollTop = 0;
}

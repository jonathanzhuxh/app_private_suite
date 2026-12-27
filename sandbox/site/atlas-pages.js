import { el } from '/shared/dom.js?v=31';
import { lineKindLabel, markerKindLabel } from './narrative.js?v=31';

const MANCHURIA_MARKER_IDS = new Set([
  'm25-sanjiang', 'm25-dalian', 'm25-vladivostok', 'm25-shenyang',
  'm25-boli', 'm25-harbin', 'm25-tongliao', 'm25-qiqihar',
  'm25-heihe', 'm25-tengda', 'm25-toyohara', 'm25-sovgavan',
]);

const POLITY_MARKER_RULES = [
  { polity: 'manchuria', ids: MANCHURIA_MARKER_IDS, keywords: ['满洲', '库页', '海参崴', '苏维埃港'] },
  { polity: 'turkestan', ids: new Set(['m25-urumqi']), keywords: ['突厥斯坦', '乌鲁木齐'] },
  { polity: 'tubo', ids: new Set(['m25-lhasa', 'm25-shigatse', 'm25-golmud', 'm25-kangding']), keywords: ['吐蕃', '拉萨', '日喀则', '格尔木', '康定'] },
  { polity: 'korea', ids: new Set(['m25-seoul', 'm25-jeju']), keywords: ['大韩民国', '共同体', '首尔', '济州'] },
  { polity: 'mongolia', ids: new Set(), keywords: ['蒙古', '乌兰巴托'] },
  { polity: 'japan', ids: new Set(), keywords: ['日本', '东京'] },
];

const HUAXIA_MILITARY_KINDS = new Set(['joint', 'army', 'navy', 'fortress', 'strategic']);

function makeActionButton(label, onClick, className = 'sbx-btn sbx-btn-inline') {
  const btn = el('button', className, label);
  btn.type = 'button';
  btn.addEventListener('click', onClick);
  return btn;
}

function buildSettingsFooter() {
  const footer = el('footer', 'sbx-subtle-footer');
  const link = el('a', 'sbx-subtle-link', '账号、密码与回写令牌在 Private Suite 设置中统一维护 →');
  link.href = '/settings/?tab=security';
  footer.append(link);
  return footer;
}

function classifyMarkerPolity(mk) {
  if (!mk) return 'huaxia';
  const text = `${mk.name || ''} ${mk.unit || ''} ${mk.detail || ''}`;
  for (const rule of POLITY_MARKER_RULES) {
    if (rule.ids.has(mk.id)) return rule.polity;
    if (rule.keywords.some((kw) => text.includes(kw))) return rule.polity;
  }
  return 'huaxia';
}

function isHuaxiaCapitalOrMuni(reg) {
  return reg.id === 'hx-nanjing' || (reg.name || '').includes('首都') || (reg.name || '').includes('直辖市');
}

function buildRegionCard(reg, badgeLabel, swatchColor, onLocateRegion) {
  const card = el('article', 'sbx-atlas-card');
  const top = el('div', 'sbx-atlas-card-body');

  const head = el('div', 'sbx-info-head');
  const sw = el('span', 'sbx-swatch');
  sw.style.backgroundColor = swatchColor;
  head.append(sw, el('h4', 'sbx-inst-title', reg.name), el('span', 'sbx-chip', badgeLabel));
  top.append(head);

  const metaParts = [];
  if (reg.capital) metaParts.push(`治所 ${reg.capital}`);
  metaParts.push(`${(reg.unitIds || []).length} 地理单元`);
  top.append(el('p', 'sbx-info-sub', metaParts.join(' · ')));

  if (reg.notes) {
    top.append(el('p', 'sbx-inst-summary', reg.notes));
  }

  const foot = el('div', 'sbx-atlas-card-foot');
  foot.append(makeActionButton('在地图上定位 →', () => onLocateRegion?.(reg.id)));
  card.append(top, foot);
  return card;
}

function buildMarkerCard(mk, onLocateMarker) {
  const card = el('article', 'sbx-atlas-card');
  const top = el('div', 'sbx-atlas-card-body');

  const head = el('div', 'sbx-info-head');
  head.append(
    el('h4', 'sbx-inst-title', mk.name),
    el('span', 'sbx-badge', markerKindLabel(mk.kind)),
  );
  top.append(head);

  top.append(el('span', 'sbx-coord-chip', `${mk.lng.toFixed(2)}°E, ${mk.lat.toFixed(2)}°N`));
  if (mk.unit) top.append(el('p', 'sbx-info-sub', `编制：${mk.unit}`));
  if (mk.detail) top.append(el('p', 'sbx-inst-summary', mk.detail));

  const foot = el('div', 'sbx-atlas-card-foot');
  foot.append(makeActionButton('在地图上定位 →', () => onLocateMarker?.(mk.id)));
  card.append(top, foot);
  return card;
}

function renderRegionsPage(page, { basemap, world, onLocateRegion, onSwitchTopic, onOpenDoc }) {
  const huaxiaPol = (world.polities || []).find((p) => p.id === 'huaxia');
  const huaxiaRegions = (world.regions || []).filter((r) => r.polity === 'huaxia');
  const huaxiaUnits = huaxiaRegions.reduce((sum, r) => sum + (r.unitIds || []).length, 0);
  const capitalMunis = huaxiaRegions.filter(isHuaxiaCapitalOrMuni);
  const daos = huaxiaRegions.filter((r) => !isHuaxiaCapitalOrMuni(r));

  const hero = el('section', 'sbx-card');
  const heroTop = el('div', 'sbx-hero-top');
  heroTop.append(
    el('span', 'sbx-era-badge', `架空 ${world.year || '2000'} 年 · 华夏联邦共和国`),
    el('span', 'sbx-meta-chip', `${huaxiaRegions.length} 个一级政区`),
    el('span', 'sbx-meta-chip', `${huaxiaUnits} / ${(basemap.units || []).length} 地理单元`),
  );
  hero.append(
    heroTop,
    el('h2', 'sbx-hero-title', '华夏联邦行政区划'),
    el('p', 'sbx-summary', huaxiaPol?.desc || ''),
    el('p', 'sbx-guide-notes', '疆域边界：华夏联邦核心依山海关—燕山—阴山—贺兰—祁连—横断山划界；台湾经全民公决和平加入成为第 20 个联邦道级主体，共辖南京首都特区、5 大直辖市与 20 个联邦道。'),
  );
  const heroActions = el('div', 'sbx-inst-actions');
  heroActions.append(
    makeActionButton('地方制度：三级均权', () => onSwitchTopic?.('local')),
    makeActionButton('中央制度：两重四权', () => onSwitchTopic?.('central')),
    makeActionButton('阅读《重建华夏 总纲篇》', () => onOpenDoc?.('2025-charter')),
  );
  hero.append(heroActions);
  page.append(hero);

  // Filter & Search Card (Huaxia ONLY)
  const filterCard = el('section', 'sbx-card');
  const filterHead = el('div', 'sbx-atlas-toolbar');
  filterHead.append(el('h3', 'sbx-section-title sbx-no-mb', '联邦政区筛选'));

  const searchIn = document.createElement('input');
  searchIn.type = 'search';
  searchIn.className = 'sbx-input sbx-atlas-search';
  searchIn.placeholder = '筛选直辖市、道名或治所…';
  searchIn.setAttribute('aria-label', '筛选华夏行政区划');
  filterHead.append(searchIn);
  filterCard.append(filterHead);

  let activeCat = 'all';
  const catDefs = [
    { id: 'all', label: '全部', count: huaxiaRegions.length },
    { id: 'core', label: '首都与直辖市', count: capitalMunis.length },
    { id: 'dao', label: '联邦各道', count: daos.length },
  ];
  const pillRow = el('div', 'sbx-polity-pills sbx-mt-12');
  const catBtns = new Map();

  const contentHolder = el('div', 'sbx-atlas-stack');

  function renderFilteredRegions() {
    const term = searchIn.value.trim().toLowerCase();
    for (const [id, btn] of catBtns) {
      const active = id === activeCat;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-pressed', active ? 'true' : 'false');
    }

    const matchSearch = (r) => {
      if (!term) return true;
      return (r.name || '').toLowerCase().includes(term)
        || (r.capital || '').toLowerCase().includes(term)
        || (r.notes || '').toLowerCase().includes(term);
    };

    contentHolder.replaceChildren();
    const groups = [];
    if (activeCat === 'all' || activeCat === 'core') {
      const items = capitalMunis.filter(matchSearch);
      if (items.length > 0) groups.push({ title: '南京首都特区与五大直辖市', badge: '直辖中枢', items });
    }
    if (activeCat === 'all' || activeCat === 'dao') {
      const items = daos.filter(matchSearch);
      if (items.length > 0) groups.push({ title: '联邦各道（含台湾道）', badge: '联邦道', items });
    }

    if (groups.length === 0) {
      const empty = el('section', 'sbx-card');
      empty.append(el('p', 'sbx-drawer-hint', '未找到匹配的华夏政区。'));
      contentHolder.append(empty);
      return;
    }

    for (const grp of groups) {
      const sec = el('section', 'sbx-card');
      const head = el('div', 'sbx-legend-head-row sbx-mb-12');
      head.append(
        el('h3', 'sbx-section-title sbx-no-mb', grp.title),
        el('span', 'sbx-meta-chip', `${grp.items.length} 政区`),
      );
      const grid = el('div', 'sbx-atlas-grid');
      for (const reg of grp.items) {
        const tag = reg.id === 'hx-nanjing' ? '首都特区' : (reg.name || '').includes('直辖市') ? '直辖市' : grp.badge;
        grid.append(buildRegionCard(reg, tag, reg.color || huaxiaPol?.color || '#0f766e', onLocateRegion));
      }
      sec.append(head, grid);
      contentHolder.append(sec);
    }
  }

  for (const cat of catDefs) {
    const btn = el('button', 'sbx-polity-pill');
    btn.type = 'button';
    btn.append(el('span', 'sbx-polity-name', cat.label), el('span', 'sbx-polity-cnt', `${cat.count}`));
    btn.addEventListener('click', () => {
      activeCat = cat.id;
      renderFilteredRegions();
    });
    catBtns.set(cat.id, btn);
    pillRow.append(btn);
  }
  filterCard.append(pillRow);
  searchIn.addEventListener('input', renderFilteredRegions);

  page.append(filterCard, contentHolder);
  renderFilteredRegions();
}

function renderMilitaryPage(page, { world, docsData, onLocateMarker, onOpenDoc }) {
  const mil = docsData?.militaryOverview;

  const hero = el('section', 'sbx-card');
  const heroTop = el('div', 'sbx-hero-top');
  heroTop.append(
    el('span', 'sbx-era-badge', '华夏联邦国防军'),
    el('span', 'sbx-meta-chip', '募兵制 · 平时 100 万'),
    el('span', 'sbx-meta-chip', '政治中立'),
  );
  hero.append(
    heroTop,
    el('h2', 'sbx-hero-title', '华夏军事部署与联合指挥'),
    el('p', 'sbx-summary', mil?.summary || ''),
  );
  const heroActions = el('div', 'sbx-inst-actions');
  heroActions.append(
    makeActionButton('阅读《重建华夏 军事制度》', () => onOpenDoc?.('2025-military')),
    makeActionButton('阅读《重建华夏 总纲篇》', () => onOpenDoc?.('2025-charter')),
  );
  hero.append(heroActions);
  page.append(hero);

  // Huaxia ONLY markers
  const huaxiaMarkers = (world.markers || []).filter((mk) => classifyMarkerPolity(mk) === 'huaxia');
  const huaxiaBases = huaxiaMarkers.filter((mk) => mk.id === 'm25-nanjing' || HUAXIA_MILITARY_KINDS.has(mk.kind));
  const huaxiaHubs = huaxiaMarkers.filter((mk) => mk.id !== 'm25-nanjing' && !HUAXIA_MILITARY_KINDS.has(mk.kind));

  // Bar 3: Search / Filter Toolbar placed ABOVE Bar 4 (.sbx-mil-stats)
  const filterCard = el('section', 'sbx-card');
  const baseHead = el('div', 'sbx-atlas-toolbar');
  baseHead.append(el('h3', 'sbx-section-title sbx-no-mb', `华夏基地与枢纽部署（${huaxiaMarkers.length}）`));
  const searchIn = document.createElement('input');
  searchIn.type = 'search';
  searchIn.className = 'sbx-input sbx-atlas-search';
  searchIn.placeholder = '筛选联合基地、舰队或直辖市…';
  searchIn.setAttribute('aria-label', '筛选华夏军事基地');
  baseHead.append(searchIn);
  filterCard.append(baseHead);
  page.append(filterCard);

  // Bar 4: 4 KPI Cards (.sbx-mil-stats)
  if (Array.isArray(mil?.personnel) && mil.personnel.length > 0) {
    const kpiSec = el('section', 'sbx-card');
    kpiSec.append(el('h3', 'sbx-section-title', '平时兵力员额编制'));
    const statGrid = el('div', 'sbx-mil-stats');
    for (const item of mil.personnel) {
      const card = el('div', 'sbx-mil-stat');
      card.append(el('span', 'sbx-mil-branch', item.branch), el('strong', 'sbx-mil-count', item.count));
      statGrid.append(card);
    }
    kpiSec.append(statGrid);
    page.append(kpiSec);
  }

  const baseWrap = el('section', 'sbx-card');
  const listHost = el('div', 'sbx-atlas-stack');
  baseWrap.append(listHost);
  page.append(baseWrap);

  if ((Array.isArray(mil?.committee) && mil.committee.length > 0) || (Array.isArray(mil?.commands) && mil.commands.length > 0)) {
    const cmdSec = el('section', 'sbx-card');
    if (Array.isArray(mil?.committee) && mil.committee.length > 0) {
      cmdSec.append(el('h3', 'sbx-section-title', '军事指挥委员会（最高参谋机构）'));
      const chips = el('div', 'sbx-meta-grid sbx-mb-16');
      for (const m of mil.committee) chips.append(el('span', 'sbx-chip', m));
      cmdSec.append(chips);
    }
    if (Array.isArray(mil?.commands) && mil.commands.length > 0) {
      cmdSec.append(el('h3', 'sbx-section-title', '六大联合司令部'));
      const cmdGrid = el('div', 'sbx-inst-grid');
      for (const cmd of mil.commands) {
        const card = el('article', 'sbx-inst-card');
        const head = el('div', 'sbx-info-head');
        head.append(el('h4', 'sbx-inst-title', cmd.name), el('span', 'sbx-badge', `驻 ${cmd.hq}`));
        card.append(head, el('p', 'sbx-inst-summary', cmd.scope));
        cmdGrid.append(card);
      }
      cmdSec.append(cmdGrid);
    }
    page.append(cmdSec);
  }

  function renderBases() {
    const term = searchIn.value.trim().toLowerCase();
    const match = (mk) => {
      if (!term) return true;
      return (mk.name || '').toLowerCase().includes(term)
        || (mk.unit || '').toLowerCase().includes(term)
        || (mk.detail || '').toLowerCase().includes(term);
    };

    listHost.replaceChildren();
    const subGroups = [
      { title: '国防军联合基地与三大舰队驻地', items: huaxiaBases.filter(match) },
      { title: '直辖市与战略重镇', items: huaxiaHubs.filter(match) },
    ].filter((g) => g.items.length > 0);

    if (subGroups.length === 0) {
      listHost.append(el('p', 'sbx-drawer-hint', '未找到匹配的华夏军事节点。'));
      return;
    }

    for (const grp of subGroups) {
      const subHead = el('div', 'sbx-legend-head-row');
      subHead.append(el('h4', 'sbx-drawer-subhead', grp.title), el('span', 'sbx-meta-chip', `${grp.items.length}`));
      const grid = el('div', 'sbx-inst-grid');
      for (const mk of grp.items) grid.append(buildMarkerCard(mk, onLocateMarker));
      listHost.append(subHead, grid);
    }
  }

  searchIn.addEventListener('input', renderBases);
  renderBases();
}

function renderCorridorsPage(page, { world, docsData, onLocateLine, onOpenMapCorridors, onOpenDoc }) {
  const cor = docsData?.corridorOverview;

  const hero = el('section', 'sbx-card');
  const heroTop = el('div', 'sbx-hero-top');
  heroTop.append(
    el('span', 'sbx-era-badge', '干线与战略走廊'),
    el('span', 'sbx-meta-chip', `${(world.lines || []).length} 条已绘线路`),
    el('span', 'sbx-meta-chip', '1–14 号干线 / D1–D4 国防干线'),
  );
  hero.append(
    heroTop,
    el('h2', 'sbx-hero-title', '交通走廊与国防干线网络'),
    el('p', 'sbx-summary', cor?.summary || ''),
  );
  const heroActions = el('div', 'sbx-inst-actions');
  heroActions.append(
    makeActionButton('阅读《重建华夏 地缘政治》', () => onOpenDoc?.('2025-geopolitics')),
    makeActionButton('阅读《重建华夏 基本国策》', () => onOpenDoc?.('2025-policy')),
  );
  hero.append(heroActions);
  page.append(hero);

  const linesSec = el('section', 'sbx-card');
  const linesHead = el('div', 'sbx-legend-head-row sbx-mb-12');
  linesHead.append(
    el('h3', 'sbx-section-title sbx-no-mb', '已绘战略干线、走廊与协防弧线'),
    el('span', 'sbx-meta-chip', `${(world.lines || []).length} 条`),
  );
  linesSec.append(linesHead);

  const linesGrid = el('div', 'sbx-inst-grid');
  for (const ln of world.lines || []) {
    const card = el('article', 'sbx-atlas-card');
    const top = el('div', 'sbx-atlas-card-body');
    const head = el('div', 'sbx-info-head');
    const sw = el('span', 'sbx-swatch');
    sw.style.backgroundColor = ln.color || '#0f766e';
    head.append(
      sw,
      el('h4', 'sbx-inst-title', ln.name),
      el('span', 'sbx-badge', lineKindLabel(ln.kind)),
      el('span', 'sbx-chip', `${(ln.pts || []).length} 个节点`),
    );
    top.append(head);
    if (ln.detail) top.append(el('p', 'sbx-inst-summary', ln.detail));

    const foot = el('div', 'sbx-atlas-card-foot');
    foot.append(makeActionButton('在地图上定位 →', () => onLocateLine?.(ln.id)));
    card.append(top, foot);
    linesGrid.append(card);
  }
  linesSec.append(linesGrid);
  page.append(linesSec);

  if (Array.isArray(cor?.standards) && cor.standards.length > 0) {
    const stdSec = el('section', 'sbx-card');
    stdSec.append(el('h3', 'sbx-section-title', '干线建设与运营标准'));
    const ul = el('ul', 'sbx-bullets');
    for (const s of cor.standards) ul.append(el('li', '', s));
    stdSec.append(ul);
    page.append(stdSec);
  }

  const hintSec = el('section', 'sbx-card');
  const noteBox = el('div', 'sbx-info-box sbx-info-accent');
  noteBox.append(
    el('strong', '', '继续扩建地图干线网络'),
    el('p', 'sbx-info-notes', '在「地图」页开启编辑 → 绘线，即可继续补充铁路干线与海空走廊。'),
  );
  if (cor?.note) noteBox.append(el('p', 'sbx-drawer-hint', cor.note));
  const foot = el('div', 'sbx-atlas-card-foot');
  foot.append(makeActionButton('前往「地图」页 →', () => onOpenMapCorridors?.()));
  noteBox.append(foot);
  hintSec.append(noteBox);
  page.append(hintSec);
}

function renderForeignPage(page, { world, docsData, onLocateRegion, onLocateMarker, onLocatePolity, onOpenDoc }) {
  const cor = docsData?.corridorOverview;
  const mil = docsData?.militaryOverview;
  const foreignPolities = (world.polities || []).filter((p) => p.id !== 'huaxia');
  const memberByName = new Map((cor?.members || []).map((m) => [m.name, m]));

  const hero = el('section', 'sbx-card');
  const heroTop = el('div', 'sbx-hero-top');
  heroTop.append(
    el('span', 'sbx-era-badge', '东亚共同体 · 国际关系'),
    el('span', 'sbx-meta-chip', `${foreignPolities.length} 个东亚邻邦`),
    el('span', 'sbx-meta-chip', '济州岛条约 · 首尔总部'),
  );
  hero.append(
    heroTop,
    el('h2', 'sbx-hero-title', '东亚周边各国与共同体格局'),
    el('p', 'sbx-summary', cor?.summary || world.summary || ''),
  );
  if (world.notes) {
    hero.append(el('p', 'sbx-guide-notes', world.notes));
  }
  const heroActions = el('div', 'sbx-inst-actions');
  heroActions.append(
    makeActionButton('阅读《重建华夏 满洲》', () => onOpenDoc?.('2025-manchuria')),
    makeActionButton('阅读《重建华夏 地缘政治》', () => onOpenDoc?.('2025-geopolitics')),
  );
  hero.append(heroActions);
  page.append(hero);

  // Country filter pills (strictly non-Huaxia countries)
  let activePolity = 'all';
  const filterCard = el('section', 'sbx-card');
  filterCard.append(el('h3', 'sbx-section-title', '按国家浏览政区与军事部署'));
  const pillRow = el('div', 'sbx-polity-pills');
  const pillBtns = new Map();
  const countriesHost = el('div', 'sbx-atlas-stack');

  function renderCountries() {
    for (const [id, btn] of pillBtns) {
      const active = id === activePolity;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-pressed', active ? 'true' : 'false');
    }

    countriesHost.replaceChildren();
    const visible = foreignPolities.filter((p) => activePolity === 'all' || p.id === activePolity);

    for (const pol of visible) {
      const member = memberByName.get(pol.name);
      const polRegions = (world.regions || []).filter((r) => r.polity === pol.id);
      const polUnits = polRegions.reduce((sum, r) => sum + (r.unitIds || []).length, 0);
      const polMarkers = (world.markers || []).filter((mk) => classifyMarkerPolity(mk) === pol.id);

      const card = el('section', 'sbx-card');
      const head = el('div', 'sbx-atlas-toolbar sbx-mb-12');
      const titleGroup = el('div', 'sbx-info-head');
      const sw = el('span', 'sbx-swatch');
      sw.style.backgroundColor = pol.color || '#cbd5e1';
      titleGroup.append(sw, el('h3', 'sbx-section-title sbx-no-mb', pol.name));
      if (member?.capital) titleGroup.append(el('span', 'sbx-badge', `首都 ${member.capital}`));
      titleGroup.append(el('span', 'sbx-meta-chip', `${polRegions.length} 政区 · ${polUnits} 单元`));
      head.append(titleGroup, makeActionButton('在地图上定位 →', () => onLocatePolity?.(pol.id)));
      card.append(head);

      if (pol.desc) card.append(el('p', 'sbx-inst-summary sbx-mb-8', pol.desc));
      if (member?.status) card.append(el('p', 'sbx-guide-notes sbx-mb-12', member.status));

      if (polRegions.length > 0) {
        const regHead = el('div', 'sbx-legend-head-row sbx-mb-8');
        regHead.append(el('h4', 'sbx-drawer-subhead', '行政区划'), el('span', 'sbx-meta-chip', `${polRegions.length} 政区`));
        card.append(regHead);

        const regGrid = el('div', 'sbx-atlas-grid sbx-mb-16');
        for (const reg of polRegions) {
          regGrid.append(buildRegionCard(reg, pol.name, reg.color || pol.color || '#cbd5e1', onLocateRegion));
        }
        card.append(regGrid);
      }

      if (polMarkers.length > 0) {
        const mkTitle = pol.id === 'manchuria' ? '满洲共和国军事基地与重要节点' : `${pol.name}重要节点`;
        const mkHead = el('div', 'sbx-legend-head-row sbx-mb-8');
        mkHead.append(el('h4', 'sbx-drawer-subhead', mkTitle), el('span', 'sbx-meta-chip', `${polMarkers.length} 节点`));
        card.append(mkHead);

        if (pol.id === 'manchuria' && mil?.manchuriaSummary) {
          card.append(el('p', 'sbx-guide-notes sbx-mb-12', mil.manchuriaSummary));
        }

        const mkGrid = el('div', 'sbx-inst-grid');
        for (const mk of polMarkers) {
          mkGrid.append(buildMarkerCard(mk, onLocateMarker));
        }
        card.append(mkGrid);
      }

      countriesHost.append(card);
    }
  }

  const allBtn = el('button', 'sbx-polity-pill');
  allBtn.type = 'button';
  allBtn.append(el('span', 'sbx-polity-name', '全部邻国'), el('span', 'sbx-polity-cnt', `${foreignPolities.length}`));
  allBtn.addEventListener('click', () => {
    activePolity = 'all';
    renderCountries();
  });
  pillBtns.set('all', allBtn);
  pillRow.append(allBtn);

  for (const pol of foreignPolities) {
    const regCnt = (world.regions || []).filter((r) => r.polity === pol.id).length;
    const btn = el('button', 'sbx-polity-pill');
    btn.type = 'button';
    const sw = el('span', 'sbx-swatch');
    sw.style.backgroundColor = pol.color || '#cbd5e1';
    btn.append(sw, el('span', 'sbx-polity-name', pol.name), el('span', 'sbx-polity-cnt', `${regCnt}`));
    btn.addEventListener('click', () => {
      activePolity = activePolity === pol.id ? 'all' : pol.id;
      renderCountries();
    });
    pillBtns.set(pol.id, btn);
    pillRow.append(btn);
  }

  filterCard.append(pillRow);
  page.append(filterCard, countriesHost);
  renderCountries();
}

export function renderAtlasPageView(container, {
  topic,
  basemap,
  world,
  docsData,
  onLocateRegion,
  onLocateMarker,
  onLocateLine,
  onLocatePolity,
  onOpenMapCorridors,
  onSwitchTopic,
  onOpenDoc,
}) {
  container.replaceChildren();
  const page = el('div', 'sbx-inst-page');

  if (!world || !basemap) {
    page.append(el('p', 'sbx-caption', '暂无地图设定数据，请点击顶部刷新重试。'));
    container.append(page);
    return;
  }

  if (topic === 'military') {
    renderMilitaryPage(page, { world, docsData, onLocateMarker, onOpenDoc });
  } else if (topic === 'corridors') {
    renderCorridorsPage(page, { world, docsData, onLocateLine, onOpenMapCorridors, onOpenDoc });
  } else if (topic === 'foreign') {
    renderForeignPage(page, { world, docsData, onLocateRegion, onLocateMarker, onLocatePolity, onOpenDoc });
  } else {
    renderRegionsPage(page, { basemap, world, onLocateRegion, onSwitchTopic, onOpenDoc });
  }

  page.append(buildSettingsFooter());
  container.append(page);
  container.scrollTop = 0;
}

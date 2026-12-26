const MARKER_KINDS = [
  { id: 'capital', label: '首都 / 中枢' },
  { id: 'municipality', label: '直辖市 / 特别市' },
  { id: 'joint', label: '联合基地' },
  { id: 'army', label: '陆军大营 / 基地' },
  { id: 'navy', label: '海军基地 / 舰队' },
  { id: 'fortress', label: '要塞 / 都督府' },
  { id: 'strategic', label: '补给港 / 战略点' },
  { id: 'city', label: '治所 / 重镇' },
  { id: 'event', label: '历史节点' },
];

const LINE_KINDS = [
  { id: 'defense', label: '国防干线 / 防线' },
  { id: 'corridor', label: '战略走廊 / 河道' },
  { id: 'alliance', label: '同盟协作弧线' },
];

const SWATCH_COLORS = [
  '#0f766e', '#14b8a6', '#99f6e4', '#a7f3d0', '#bbf7d0',
  '#b45309', '#f59e0b', '#fde68a', '#fed7aa',
  '#2563eb', '#bfdbfe', '#6d28d9', '#ddd6fe',
  '#ca8a04', '#65a30d', '#e11d48', '#fecdd3', '#cbd5e1',
];

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function makeField(labelText, control) {
  const wrap = el('label', 'sbx-field');
  wrap.append(el('span', 'sbx-field-label', labelText), control);
  return wrap;
}

function makeInput(type, value, step) {
  const input = document.createElement('input');
  input.type = type;
  input.className = 'sbx-input';
  input.value = value ?? '';
  if (step) input.step = step;
  return input;
}

function makeTextarea(value, rows = 3) {
  const ta = document.createElement('textarea');
  ta.className = 'sbx-textarea';
  ta.rows = rows;
  ta.value = value ?? '';
  return ta;
}

function makeSelect(options, selectedVal) {
  const sel = document.createElement('select');
  sel.className = 'sbx-select';
  for (const opt of options) {
    const o = document.createElement('option');
    o.value = opt.value;
    o.textContent = opt.label;
    if (opt.value === selectedVal) o.selected = true;
    sel.append(o);
  }
  return sel;
}

function markerKindLabel(kind) {
  return MARKER_KINDS.find((k) => k.id === kind)?.label || '节点';
}

function lineKindLabel(kind) {
  return LINE_KINDS.find((k) => k.id === kind)?.label || '战略线路';
}

function isMilitaryMarker(mk) {
  if (!mk) return false;
  if (mk.kind === 'joint' || mk.kind === 'army' || mk.kind === 'navy' || mk.kind === 'fortress') return true;
  const u = mk.unit || '';
  return u.includes('司令部') || u.includes('舰队') || u.includes('师') || u.includes('旅');
}

function buildNewRegionCard(world, onCreateRegion, { primary = true } = {}) {
  const box = el('details', 'sbx-subcard');
  box.append(el('summary', 'sbx-subcard-summary', '＋ 新建政区 / 道'));
  const form = el('form', 'sbx-form');

  const nameIn = makeInput('text', '');
  nameIn.placeholder = '例如：河西道 / 台湾道';
  nameIn.required = true;

  const polOptions = (world.polities || []).map((p) => ({ value: p.id, label: p.name }));
  const polSel = makeSelect(polOptions, polOptions[0]?.value || '');

  const capIn = makeInput('text', '');
  capIn.placeholder = '治所城市名';

  const colorSel = makeSelect(
    SWATCH_COLORS.map((c) => ({ value: c, label: c })),
    SWATCH_COLORS[2],
  );

  const notesIn = makeTextarea('', 2);
  notesIn.placeholder = '政区辖境与备注';

  const submitBtn = el('button', `sbx-btn${primary ? ' sbx-btn-primary' : ''}`, '创建政区');
  submitBtn.type = 'submit';

  form.append(
    makeField('政区名称', nameIn),
    makeField('所属政权', polSel),
    makeField('治所', capIn),
    makeField('地图填充色', colorSel),
    makeField('备注说明', notesIn),
    submitBtn,
  );
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    const name = nameIn.value.trim();
    if (!name) return;
    onCreateRegion?.({
      name,
      polity: polSel.value,
      capital: capIn.value.trim(),
      color: colorSel.value,
      notes: notesIn.value.trim(),
    });
  });

  box.append(form);
  return box;
}

function renderPaintPanel(body, { world, paintRegionId, actions }) {
  body.append(el('p', 'sbx-drawer-hint', '先选择目标政区（或新建政区），再点击地图任意地理单元即可实时划归边界。'));

  const palette = el('div', 'sbx-paint-list');
  const polMap = new Map((world.polities || []).map((p) => [p.id, p]));
  for (const reg of world.regions || []) {
    const activePol = polMap.get(reg.polity);
    const item = el('button', `sbx-paint-item${reg.id === paintRegionId ? ' active' : ''}`);
    item.type = 'button';
    const sw = el('span', 'sbx-swatch');
    sw.style.backgroundColor = reg.color || activePol?.color || '#cbd5e1';
    const info = el('span', 'sbx-paint-info');
    info.append(
      el('strong', '', reg.name),
      el('small', '', `${activePol?.name || reg.polity} · ${(reg.unitIds || []).length} 单元`),
    );
    item.append(sw, info);
    item.addEventListener('click', () => actions.onSelectPaintRegion?.(reg.id));
    palette.append(item);
  }
  body.append(palette, buildNewRegionCard(world, actions.onCreateRegion));
}

function renderUnitDetail(body, { basemap, world, unitId, editEnabled, actions }) {
  const unit = basemap.units.find((u) => u.id === unitId);
  if (!unit) return;
  const reg = (world.regions || []).find((r) => (r.unitIds || []).includes(unit.id));
  const polMap = new Map((world.polities || []).map((p) => [p.id, p]));
  const activePol = reg ? polMap.get(reg.polity) : null;

  const meta = el('div', 'sbx-meta-grid');
  meta.append(
    el('span', 'sbx-chip', `经纬度 ${unit.lng.toFixed(2)}°E, ${unit.lat.toFixed(2)}°N`),
    el('span', 'sbx-chip', `代码 ${unit.id}`),
  );
  body.append(meta);

  const regCard = el('div', 'sbx-info-box');
  if (reg) {
    const regHead = el('div', 'sbx-info-head');
    const sw = el('span', 'sbx-swatch');
    sw.style.backgroundColor = reg.color || activePol?.color || '#cbd5e1';
    regHead.append(sw, el('strong', '', reg.name), el('span', 'sbx-badge', activePol?.name || reg.polity));
    regCard.append(regHead);
    if (reg.capital) {
      regCard.append(el('p', 'sbx-info-sub', `治所：${reg.capital} · 共 ${(reg.unitIds || []).length} 个地理单元`));
    }
    if (reg.notes) regCard.append(el('p', 'sbx-info-notes', reg.notes));
    const focusRegBtn = el('button', 'sbx-btn sbx-btn-inline', '聚焦所在政区范围');
    focusRegBtn.type = 'button';
    focusRegBtn.addEventListener('click', () => actions.onFocusRegion?.(reg.id));
    regCard.append(focusRegBtn);
  } else {
    regCard.append(el('p', 'sbx-info-notes', '该地理单元当前尚未划入任何政区。'));
  }
  body.append(regCard);

  if (editEnabled) {
    const reassignForm = el('form', 'sbx-form');
    const regOptions = (world.regions || []).map((r) => ({ value: r.id, label: `${r.name}（${r.capital || r.polity}）` }));
    const targetSel = makeSelect(regOptions, reg?.id || regOptions[0]?.value || '');
    const applyBtn = el('button', 'sbx-btn sbx-btn-primary', '划归至所选政区');
    applyBtn.type = 'submit';
    reassignForm.append(makeField('调整归属政区', targetSel), applyBtn);
    reassignForm.addEventListener('submit', (event) => {
      event.preventDefault();
      if (targetSel.value) actions.onAssignUnit?.(unit.id, targetSel.value);
    });
    body.append(reassignForm, buildNewRegionCard(world, (payload) => actions.onCreateRegion?.(payload, unit.id), { primary: false }));
  }
}

function renderRegionDetail(body, { world, regionId }) {
  const reg = (world.regions || []).find((r) => r.id === regionId);
  if (!reg) return;
  const polMap = new Map((world.polities || []).map((p) => [p.id, p]));
  const activePol = polMap.get(reg.polity);

  const card = el('div', 'sbx-info-box sbx-info-accent');
  const head = el('div', 'sbx-info-head');
  const sw = el('span', 'sbx-swatch');
  sw.style.backgroundColor = reg.color || activePol?.color || '#cbd5e1';
  head.append(sw, el('strong', '', reg.name), el('span', 'sbx-badge', activePol?.name || reg.polity));
  card.append(head);

  const meta = el('div', 'sbx-meta-grid');
  if (reg.capital) meta.append(el('span', 'sbx-chip', `治所 ${reg.capital}`));
  meta.append(el('span', 'sbx-chip', `下辖 ${(reg.unitIds || []).length} 个单元`));
  card.append(meta);

  if (reg.notes) card.append(el('p', 'sbx-info-notes', reg.notes));
  body.append(card);
}

function renderMarkerDetail(body, { world, markerId, editEnabled, actions }) {
  const mk = (world.markers || []).find((m) => m.id === markerId);
  if (!mk) return;

  if (!editEnabled) {
    const meta = el('div', 'sbx-meta-grid');
    meta.append(
      el('span', 'sbx-badge', markerKindLabel(mk.kind)),
      el('span', 'sbx-chip', `${mk.lng.toFixed(2)}°E, ${mk.lat.toFixed(2)}°N`),
    );
    body.append(meta);

    const card = el('div', 'sbx-info-box sbx-info-accent');
    if (mk.unit) card.append(el('p', 'sbx-info-sub', `编制 / 驻防：${mk.unit}`));
    if (mk.detail) card.append(el('p', 'sbx-info-notes', mk.detail));
    if (!mk.unit && !mk.detail) card.append(el('p', 'sbx-info-notes', '暂无更多补充说明。'));
    body.append(card);
    return;
  }

  body.append(el('p', 'sbx-drawer-hint', '可在地图上直接拖拽此节点调整位置，或在下方修改属性。'));
  const form = el('form', 'sbx-form');
  const nameIn = makeInput('text', mk.name);
  nameIn.required = true;
  const kindSel = makeSelect(MARKER_KINDS.map((k) => ({ value: k.id, label: k.label })), mk.kind || 'city');

  const coordRow = el('div', 'sbx-form-row-2');
  const lngIn = makeInput('number', mk.lng, '0.001');
  const latIn = makeInput('number', mk.lat, '0.001');
  coordRow.append(makeField('经度 (°E)', lngIn), makeField('纬度 (°N)', latIn));

  const unitIn = makeInput('text', mk.unit || '');
  unitIn.placeholder = '例如：陆第1师·空第1师';

  const detailIn = makeTextarea(mk.detail || '', 4);

  const actionsRow = el('div', 'sbx-form-actions');
  const saveBtn = el('button', 'sbx-btn sbx-btn-primary', '应用修改');
  saveBtn.type = 'submit';
  const delBtn = el('button', 'sbx-btn sbx-btn-danger', '删除节点');
  delBtn.type = 'button';
  delBtn.addEventListener('click', () => actions.onDeleteMarker?.(mk.id));
  actionsRow.append(saveBtn, delBtn);

  form.append(
    makeField('节点名称', nameIn),
    makeField('节点类型', kindSel),
    coordRow,
    makeField('驻军 / 编制说明', unitIn),
    makeField('背景与职能', detailIn),
    actionsRow,
  );
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    actions.onUpdateMarker?.(mk.id, {
      name: nameIn.value.trim() || mk.name,
      kind: kindSel.value,
      lng: Number(lngIn.value) || mk.lng,
      lat: Number(latIn.value) || mk.lat,
      unit: unitIn.value.trim(),
      detail: detailIn.value.trim(),
    });
  });

  body.append(form);
}

function renderLineDetail(body, { world, lineId, editEnabled, actions }) {
  const ln = (world.lines || []).find((l) => l.id === lineId);
  if (!ln) return;

  if (!editEnabled) {
    const meta = el('div', 'sbx-meta-grid');
    meta.append(
      el('span', 'sbx-badge', lineKindLabel(ln.kind)),
      el('span', 'sbx-chip', `${(ln.pts || []).length} 个节点`),
    );
    body.append(meta);
    const card = el('div', 'sbx-info-box sbx-info-accent');
    card.append(el('p', 'sbx-info-notes', ln.detail || '战略防线与交通走廊。'));
    body.append(card);
    return;
  }

  const form = el('form', 'sbx-form');
  const nameIn = makeInput('text', ln.name);
  nameIn.required = true;
  const kindSel = makeSelect(LINE_KINDS.map((k) => ({ value: k.id, label: k.label })), ln.kind || 'defense');
  const styleRow = el('div', 'sbx-form-row-2');
  const styleSel = makeSelect(
    [
      { value: 'solid', label: '实线' },
      { value: 'dashed', label: '虚线' },
      { value: 'arc', label: '同盟弧线' },
    ],
    ln.style || 'solid',
  );
  const colorSel = makeSelect(
    ['#0f766e', '#b45309', '#2563eb', '#dc2626', '#ca8a04', '#0284c7', '#475569'].map((c) => ({ value: c, label: c })),
    ln.color || '#0f766e',
  );
  styleRow.append(makeField('线型', styleSel), makeField('颜色', colorSel));

  const smoothWrap = el('label', 'sbx-check-row');
  const smoothCb = document.createElement('input');
  smoothCb.type = 'checkbox';
  smoothCb.checked = Boolean(ln.smooth);
  smoothWrap.append(smoothCb, el('span', '', '启用平滑样条曲线'));

  const detailIn = makeTextarea(ln.detail || '', 4);

  const actionsRow = el('div', 'sbx-form-actions');
  const saveBtn = el('button', 'sbx-btn sbx-btn-primary', '应用修改');
  saveBtn.type = 'submit';
  const delBtn = el('button', 'sbx-btn sbx-btn-danger', '删除线路');
  delBtn.type = 'button';
  delBtn.addEventListener('click', () => actions.onDeleteLine?.(ln.id));
  actionsRow.append(saveBtn, delBtn);

  form.append(
    makeField('线路名称', nameIn),
    makeField('线路类型', kindSel),
    styleRow,
    smoothWrap,
    makeField('战略说明', detailIn),
    actionsRow,
  );
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    actions.onUpdateLine?.(ln.id, {
      name: nameIn.value.trim() || ln.name,
      kind: kindSel.value,
      style: styleSel.value,
      smooth: smoothCb.checked,
      color: colorSel.value,
      detail: detailIn.value.trim(),
    });
  });

  body.append(form);
}

function buildQuickLinkBtn(badgeText, labelText, onClick) {
  const btn = el('button', 'sbx-guide-link-btn');
  btn.type = 'button';
  btn.append(el('span', 'sbx-doc-cat', badgeText), el('span', 'sbx-guide-link-label', labelText));
  btn.addEventListener('click', onClick);
  return btn;
}

function renderRegionsGuide(body, { world, filterPolityId, actions }) {
  const introCard = el('section', 'sbx-guide-section');
  const introTitleRow = el('div', 'sbx-guide-title-row');
  introTitleRow.append(
    el('span', 'sbx-era-badge', world.year || '2000'),
    el('h2', 'sbx-guide-h2', world.title || '架空 2000 年'),
  );
  introCard.append(introTitleRow);
  if (world.subtitle) introCard.append(el('p', 'sbx-guide-subtitle', world.subtitle));
  if (world.summary) introCard.append(el('p', 'sbx-guide-summary', world.summary));
  if (world.notes) introCard.append(el('p', 'sbx-guide-notes', world.notes));
  body.append(introCard);

  const legendSection = el('section', 'sbx-guide-section');
  const legendHead = el('div', 'sbx-legend-head-row');
  legendHead.append(el('h3', 'sbx-drawer-subhead', '七国均衡格局（点击筛选并聚焦）'));
  if (filterPolityId) {
    const resetBtn = el('button', 'sbx-text-reset', '显示全部');
    resetBtn.type = 'button';
    resetBtn.addEventListener('click', () => actions.onTogglePolity?.(''));
    legendHead.append(resetBtn);
  }
  legendSection.append(legendHead);

  const polityCounts = new Map();
  for (const r of world.regions || []) {
    polityCounts.set(r.polity, (polityCounts.get(r.polity) || 0) + 1);
  }

  const polityGrid = el('div', 'sbx-polity-pills');
  for (const pol of world.polities || []) {
    const isActive = filterPolityId === pol.id;
    const pill = el('button', `sbx-polity-pill${isActive ? ' active' : ''}`);
    pill.type = 'button';
    pill.setAttribute('aria-pressed', isActive ? 'true' : 'false');
    pill.title = pol.desc || pol.name;

    const sw = el('span', 'sbx-swatch');
    sw.style.backgroundColor = pol.color;
    const cnt = polityCounts.get(pol.id) || 0;
    pill.append(sw, el('span', 'sbx-polity-name', pol.name), el('span', 'sbx-polity-cnt', `${cnt}`));
    pill.addEventListener('click', () => actions.onTogglePolity?.(pol.id));
    polityGrid.append(pill);
  }
  legendSection.append(polityGrid);

  if (filterPolityId) {
    const activePol = (world.polities || []).find((p) => p.id === filterPolityId);
    if (activePol?.desc) {
      const polNote = el('div', 'sbx-info-box sbx-info-accent');
      polNote.append(el('strong', '', activePol.name), el('p', 'sbx-info-notes', activePol.desc));
      legendSection.append(polNote);
    }
  }
  body.append(legendSection);

  const filteredRegions = (world.regions || []).filter((r) => !filterPolityId || r.polity === filterPolityId);
  const indexSection = el('section', 'sbx-guide-section');
  indexSection.append(el('h3', 'sbx-drawer-subhead', `政区名录（${filteredRegions.length}）`));

  const filterIn = makeInput('search', '');
  filterIn.placeholder = '筛选政区、直辖市或治所…';
  filterIn.setAttribute('aria-label', '筛选政区名录');

  const listWrap = el('div', 'sbx-quick-list');
  const polMap = new Map((world.polities || []).map((p) => [p.id, p]));

  function renderRegionRows(query) {
    listWrap.replaceChildren();
    const term = query.trim().toLowerCase();
    const items = filteredRegions.filter((r) => {
      if (!term) return true;
      return (r.name || '').toLowerCase().includes(term)
        || (r.capital || '').toLowerCase().includes(term)
        || (r.notes || '').toLowerCase().includes(term);
    });
    for (const reg of items) {
      const pol = polMap.get(reg.polity);
      const btn = el('button', 'sbx-quick-item sbx-quick-row');
      btn.type = 'button';
      const sw = el('span', 'sbx-swatch');
      sw.style.backgroundColor = reg.color || pol?.color || '#cbd5e1';
      const textWrap = el('span', 'sbx-quick-text');
      textWrap.append(
        el('span', 'sbx-quick-name', reg.name),
        el('span', 'sbx-quick-sub', `${pol?.name || reg.polity}${reg.capital ? ` · 治所 ${reg.capital}` : ''}`),
      );
      btn.append(sw, textWrap);
      btn.addEventListener('click', () => actions.onFocusRegion?.(reg.id));
      listWrap.append(btn);
    }
    if (items.length === 0) listWrap.append(el('p', 'sbx-drawer-hint', '未找到匹配政区'));
  }

  filterIn.addEventListener('input', () => renderRegionRows(filterIn.value));
  renderRegionRows('');
  indexSection.append(filterIn, listWrap);
  body.append(indexSection);

  const linksCard = el('section', 'sbx-guide-section sbx-guide-links');
  linksCard.append(el('h3', 'sbx-drawer-subhead', '延伸阅读与制度专页'));
  const linkList = el('div', 'sbx-guide-link-list');
  linkList.append(
    buildQuickLinkBtn('地方制度', '三级制、首都特区与央地均权', () => actions.onSwitchTopic?.('local')),
    buildQuickLinkBtn('中央制度', '两重四权架构与公职四类门槛', () => actions.onSwitchTopic?.('central')),
    buildQuickLinkBtn('原文', '重建华夏 总纲篇', () => actions.onOpenDoc?.('2025-charter')),
  );
  linksCard.append(linkList);
  body.append(linksCard);
}

function renderMilitaryGuide(body, { world, docsData, actions }) {
  const mil = docsData?.militaryOverview;

  const hero = el('section', 'sbx-guide-section');
  const titleRow = el('div', 'sbx-guide-title-row');
  titleRow.append(el('span', 'sbx-era-badge', '国防体制'), el('h2', 'sbx-guide-h2', '军事部署与联合指挥'));
  hero.append(titleRow);
  if (mil?.summary) hero.append(el('p', 'sbx-guide-summary', mil.summary));

  if (Array.isArray(mil?.personnel) && mil.personnel.length > 0) {
    const statGrid = el('div', 'sbx-mil-stats');
    for (const item of mil.personnel) {
      const card = el('div', 'sbx-mil-stat');
      card.append(el('span', 'sbx-mil-branch', item.branch), el('strong', 'sbx-mil-count', item.count));
      statGrid.append(card);
    }
    hero.append(statGrid);
  }
  body.append(hero);

  if (Array.isArray(mil?.committee) && mil.committee.length > 0) {
    const commSec = el('section', 'sbx-guide-section');
    commSec.append(el('h3', 'sbx-drawer-subhead', '军事指挥委员会（最高参谋机构）'));
    const chips = el('div', 'sbx-meta-grid');
    for (const m of mil.committee) {
      chips.append(el('span', 'sbx-chip', m));
    }
    commSec.append(chips);
    body.append(commSec);
  }

  if (Array.isArray(mil?.commands) && mil.commands.length > 0) {
    const cmdSec = el('section', 'sbx-guide-section');
    cmdSec.append(el('h3', 'sbx-drawer-subhead', '六大联合司令部'));
    const cmdList = el('div', 'sbx-cmd-list');
    for (const cmd of mil.commands) {
      const card = el('div', 'sbx-info-box');
      const head = el('div', 'sbx-info-head');
      head.append(el('strong', '', cmd.name), el('span', 'sbx-badge', `驻 ${cmd.hq}`));
      card.append(head, el('p', 'sbx-info-notes', cmd.scope));
      cmdList.append(card);
    }
    cmdSec.append(cmdList);
    body.append(cmdSec);
  }

  const milMarkers = (world.markers || []).filter(isMilitaryMarker);
  const baseSec = el('section', 'sbx-guide-section');
  baseSec.append(el('h3', 'sbx-drawer-subhead', `华夏 / 满洲军事基地清单（${milMarkers.length}）`));
  if (mil?.manchuriaSummary) {
    baseSec.append(el('p', 'sbx-guide-notes', mil.manchuriaSummary));
  }

  const filterIn = makeInput('search', '');
  filterIn.placeholder = '筛选联合基地、陆军师或海军舰队…';
  filterIn.setAttribute('aria-label', '筛选军事基地');

  const listWrap = el('div', 'sbx-quick-list');
  function renderBases(query) {
    listWrap.replaceChildren();
    const term = query.trim().toLowerCase();
    const items = milMarkers.filter((m) => {
      if (!term) return true;
      return (m.name || '').toLowerCase().includes(term)
        || (m.unit || '').toLowerCase().includes(term)
        || (m.detail || '').toLowerCase().includes(term);
    });
    for (const mk of items) {
      const btn = el('button', 'sbx-quick-item');
      btn.type = 'button';
      btn.append(
        el('span', 'sbx-quick-name', mk.name),
        el('span', 'sbx-quick-sub', mk.unit || markerKindLabel(mk.kind)),
      );
      btn.addEventListener('click', () => actions.onFocusMarker?.(mk.id));
      listWrap.append(btn);
    }
    if (items.length === 0) listWrap.append(el('p', 'sbx-drawer-hint', '未找到匹配军事基地'));
  }

  filterIn.addEventListener('input', () => renderBases(filterIn.value));
  renderBases('');
  baseSec.append(filterIn, listWrap);
  body.append(baseSec);

  const linksCard = el('section', 'sbx-guide-section sbx-guide-links');
  linksCard.append(el('h3', 'sbx-drawer-subhead', '军事制度原文'));
  const linkList = el('div', 'sbx-guide-link-list');
  linkList.append(
    buildQuickLinkBtn('军事', '重建华夏 军事制度', () => actions.onOpenDoc?.('2025-military')),
    buildQuickLinkBtn('满洲', '重建华夏 满洲', () => actions.onOpenDoc?.('2025-manchuria')),
  );
  linksCard.append(linkList);
  body.append(linksCard);
}

function renderCorridorsGuide(body, { world, docsData, editEnabled, actions }) {
  const cor = docsData?.corridorOverview;

  const lineSec = el('section', 'sbx-guide-section');
  const titleRow = el('div', 'sbx-guide-title-row');
  titleRow.append(el('span', 'sbx-era-badge', '干线与地缘'), el('h2', 'sbx-guide-h2', '交通走廊与东亚共同体'));
  lineSec.append(titleRow);

  const lines = world.lines || [];
  lineSec.append(el('h3', 'sbx-drawer-subhead', `干线与走廊清单（${lines.length}）`));
  const filterIn = makeInput('search', '');
  filterIn.placeholder = '筛选国防干线、走廊或协防网…';
  filterIn.setAttribute('aria-label', '筛选交通走廊与干线');

  const listWrap = el('div', 'sbx-quick-list');
  function renderLinesList(query) {
    listWrap.replaceChildren();
    const term = query.trim().toLowerCase();
    const items = lines.filter((l) => {
      if (!term) return true;
      return (l.name || '').toLowerCase().includes(term) || (l.detail || '').toLowerCase().includes(term);
    });
    for (const ln of items) {
      const btn = el('button', 'sbx-quick-item sbx-quick-row');
      btn.type = 'button';
      const sw = el('span', 'sbx-swatch');
      sw.style.backgroundColor = ln.color || '#0f766e';
      const textWrap = el('span', 'sbx-quick-text');
      textWrap.append(
        el('span', 'sbx-quick-name', ln.name),
        el('span', 'sbx-quick-sub', ln.detail || lineKindLabel(ln.kind)),
      );
      btn.append(sw, textWrap);
      btn.addEventListener('click', () => actions.onFocusLine?.(ln.id));
      listWrap.append(btn);
    }
    if (items.length === 0) listWrap.append(el('p', 'sbx-drawer-hint', '未找到匹配线路'));
  }

  filterIn.addEventListener('input', () => renderLinesList(filterIn.value));
  renderLinesList('');
  lineSec.append(filterIn, listWrap);
  body.append(lineSec);

  const eacSec = el('section', 'sbx-guide-section');
  eacSec.append(el('h3', 'sbx-drawer-subhead', '东亚共同体 7 国格局'));
  if (cor?.summary) eacSec.append(el('p', 'sbx-guide-summary', cor.summary));

  if (Array.isArray(cor?.members) && cor.members.length > 0) {
    const memberList = el('div', 'sbx-cmd-list');
    for (const m of cor.members) {
      const card = el('div', 'sbx-info-box');
      const head = el('div', 'sbx-info-head');
      head.append(el('strong', '', m.name), el('span', 'sbx-chip', `首都 ${m.capital}`));
      card.append(head, el('p', 'sbx-info-notes', m.status));
      memberList.append(card);
    }
    eacSec.append(memberList);
  }
  if (Array.isArray(cor?.standards) && cor.standards.length > 0) {
    const stdBox = el('div', 'sbx-info-box');
    stdBox.append(el('strong', '', '干线建设与运营标准'));
    const ul = el('ul', 'sbx-bullets');
    for (const s of cor.standards) ul.append(el('li', '', s));
    stdBox.append(ul);
    eacSec.append(stdBox);
  }
  body.append(eacSec);

  const noteSec = el('section', 'sbx-guide-section');
  const noteBox = el('div', 'sbx-info-box sbx-info-accent');
  noteBox.append(
    el('strong', '', '待扩建交通网提示'),
    el('p', 'sbx-info-notes', cor?.note || '满洲/华夏详细铁路与航线网络尚待后续继续在地图上扩建。'),
  );
  if (!editEnabled) {
    const drawStartBtn = el('button', 'sbx-btn sbx-btn-inline', '开启「编辑 → 绘线」补绘干线');
    drawStartBtn.type = 'button';
    drawStartBtn.addEventListener('click', () => actions.onStartDrawMode?.());
    noteBox.append(drawStartBtn);
  }
  noteSec.append(noteBox);
  body.append(noteSec);

  const linksCard = el('section', 'sbx-guide-section sbx-guide-links');
  linksCard.append(el('h3', 'sbx-drawer-subhead', '地缘与交通原文'));
  const linkList = el('div', 'sbx-guide-link-list');
  linkList.append(
    buildQuickLinkBtn('地缘', '重建华夏 地缘政治', () => actions.onOpenDoc?.('2025-geopolitics')),
    buildQuickLinkBtn('国策', '重建华夏 基本国策（含 1–14 号线原文）', () => actions.onOpenDoc?.('2025-policy')),
  );
  linksCard.append(linkList);
  body.append(linksCard);
}

export function renderNarrativePanel(container, state) {
  const {
    basemap,
    world,
    docsData,
    activeTab,
    mode,
    editEnabled,
    selected,
    paintRegionId,
    filterPolityId,
    actions,
  } = state;

  container.replaceChildren();
  if (!world || !basemap) return;

  if (editEnabled && mode === 'paint' && !selected) {
    const head = el('div', 'sbx-panel-head');
    head.append(
      el('span', 'sbx-panel-eyebrow', '划界编辑'),
      el('h2', 'sbx-panel-title', '点击地图单元划归政区'),
    );
    const body = el('div', 'sbx-panel-body');
    renderPaintPanel(body, { world, paintRegionId, actions });
    container.append(head, body);
    return;
  }

  if (selected) {
    const head = el('div', 'sbx-panel-head sbx-panel-head-detail');
    const backBtn = el('button', 'sbx-back-link', '← 返回专题导览');
    backBtn.type = 'button';
    backBtn.addEventListener('click', () => actions.onClearSelection?.());

    const eyebrow = el('span', 'sbx-panel-eyebrow');
    const title = el('h2', 'sbx-panel-title');
    if (selected.type === 'unit') {
      const unit = basemap.units.find((u) => u.id === selected.id);
      const levelLabel = unit?.level === 3 ? '三级区县/旗' : unit?.level === 2 ? '二级地市' : '远东/邻国单元';
      eyebrow.textContent = `${unit?.parent || '东亚'} · ${levelLabel}`;
      title.textContent = unit?.name || '地理单元';
    } else if (selected.type === 'region') {
      const reg = (world.regions || []).find((r) => r.id === selected.id);
      eyebrow.textContent = '政区概览';
      title.textContent = reg?.name || '政区';
    } else if (selected.type === 'marker') {
      const mk = (world.markers || []).find((m) => m.id === selected.id);
      eyebrow.textContent = editEnabled ? '节点编辑' : markerKindLabel(mk?.kind);
      title.textContent = mk?.name || '节点';
    } else if (selected.type === 'line') {
      const ln = (world.lines || []).find((l) => l.id === selected.id);
      eyebrow.textContent = editEnabled ? '战略线编辑' : lineKindLabel(ln?.kind);
      title.textContent = ln?.name || '战略线';
    }

    head.append(backBtn, eyebrow, title);
    const body = el('div', 'sbx-panel-body');

    if (selected.type === 'unit') {
      renderUnitDetail(body, { basemap, world, unitId: selected.id, editEnabled, actions });
    } else if (selected.type === 'region') {
      renderRegionDetail(body, { world, regionId: selected.id });
    } else if (selected.type === 'marker') {
      renderMarkerDetail(body, { world, markerId: selected.id, editEnabled, actions });
    } else if (selected.type === 'line') {
      renderLineDetail(body, { world, lineId: selected.id, editEnabled, actions });
    }

    container.append(head, body);
    return;
  }

  const body = el('div', 'sbx-panel-body sbx-atlas-guide');

  if (editEnabled) {
    body.append(el('p', 'sbx-edit-banner', '编辑模式已开启：可点击地图单元/节点/线路进行修改，或使用画布顶部工具「划界 / 落子 / 绘线」。'));
  }

  if (activeTab === 'military') {
    renderMilitaryGuide(body, { world, docsData, actions });
  } else if (activeTab === 'corridors') {
    renderCorridorsGuide(body, { world, docsData, editEnabled, actions });
  } else {
    renderRegionsGuide(body, { world, filterPolityId, actions });
  }

  container.append(body);
}

export function renderMapFloatingSheet(container, state) {
  const { basemap, world, mode, editEnabled, selected, paintRegionId, actions } = state;
  container.replaceChildren();

  const shouldShow = Boolean(selected) || (editEnabled && mode === 'paint');
  container.hidden = !shouldShow;
  if (!shouldShow || !world || !basemap) return;

  const head = el('div', 'sbx-sheet-head');
  const titleWrap = el('div', 'sbx-sheet-titles');
  const eyebrow = el('span', 'sbx-panel-eyebrow');
  const title = el('h2', 'sbx-panel-title');

  if (editEnabled && mode === 'paint' && !selected) {
    eyebrow.textContent = '划界模式';
    title.textContent = '选择目标政区';
  } else if (selected?.type === 'unit') {
    const unit = basemap.units.find((u) => u.id === selected.id);
    eyebrow.textContent = unit?.parent || '东亚单元';
    title.textContent = unit?.name || '';
  } else if (selected?.type === 'region') {
    const reg = (world.regions || []).find((r) => r.id === selected.id);
    eyebrow.textContent = '政区';
    title.textContent = reg?.name || '';
  } else if (selected?.type === 'marker') {
    const mk = (world.markers || []).find((m) => m.id === selected.id);
    eyebrow.textContent = markerKindLabel(mk?.kind);
    title.textContent = mk?.name || '';
  } else if (selected?.type === 'line') {
    const ln = (world.lines || []).find((l) => l.id === selected.id);
    eyebrow.textContent = lineKindLabel(ln?.kind);
    title.textContent = ln?.name || '';
  }

  const closeBtn = el('button', 'sbx-icon-btn', '×');
  closeBtn.type = 'button';
  closeBtn.setAttribute('aria-label', '关闭详情浮层');
  closeBtn.addEventListener('click', () => actions.onClearSelection?.());

  titleWrap.append(eyebrow, title);
  head.append(titleWrap, closeBtn);

  const body = el('div', 'sbx-sheet-body');
  if (editEnabled && mode === 'paint' && !selected) {
    renderPaintPanel(body, { world, paintRegionId, actions });
  } else if (selected?.type === 'unit') {
    renderUnitDetail(body, { basemap, world, unitId: selected.id, editEnabled, actions });
  } else if (selected?.type === 'region') {
    renderRegionDetail(body, { world, regionId: selected.id });
  } else if (selected?.type === 'marker') {
    renderMarkerDetail(body, { world, markerId: selected.id, editEnabled, actions });
  } else if (selected?.type === 'line') {
    renderLineDetail(body, { world, lineId: selected.id, editEnabled, actions });
  }

  container.append(head, body);
}

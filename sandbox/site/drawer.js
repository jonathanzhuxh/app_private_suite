import { resolvePhasePolity } from './map.js?v=1';

const MARKER_KINDS = [
  { id: 'capital', label: '首都 / 中枢' },
  { id: 'municipality', label: '直辖市 / 特别市' },
  { id: 'joint', label: '联合基地' },
  { id: 'army', label: '陆军大营 / 基地' },
  { id: 'navy', label: '海军基地 / 舰队' },
  { id: 'fortress', label: '要塞 / 都督府' },
  { id: 'strategic', label: '补给港 / 战略点' },
  { id: 'city', label: '治所 / 重镇' },
  { id: 'event', label: '历史事件 / 危机节点' },
];

const LINE_KINDS = [
  { id: 'border', label: '国界 / 疆界' },
  { id: 'defense', label: '国防干线 / 防线' },
  { id: 'corridor', label: '战略走廊 / 河道' },
  { id: 'alliance', label: '同盟协作弧线' },
];

const LAYER_DEFS = [
  { key: 'territory', label: '疆域与政区上色' },
  { key: 'labels', label: '道名与治所标注' },
  { key: 'rivers', label: '东亚主要江河' },
  { key: 'mountains', label: '关键山脉走势' },
  { key: 'lines', label: '边界、防线与走廊' },
  { key: 'military', label: '大营与海空基地' },
  { key: 'nodes', label: '首都、城市与事件点' },
  { key: 'provinces', label: '现代省界参照线' },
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

function buildNewRegionCard(world, onCreateRegion) {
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

  const submitBtn = el('button', 'sbx-btn sbx-btn-primary', '创建政区');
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

export function renderDrawer(container, state) {
  const {
    basemap,
    world,
    phaseId,
    mode,
    selected,
    showLayers,
    paintRegionId,
    layers,
    collapsed,
    actions,
  } = state;

  container.classList.toggle('is-collapsed', Boolean(collapsed));
  container.replaceChildren();

  if (!world || !basemap) return;

  const header = el('div', 'sbx-drawer-head');
  const titleWrap = el('div', 'sbx-drawer-head-text');
  const eyebrow = el('span', 'sbx-drawer-eyebrow');
  const title = el('h2', 'sbx-drawer-title');

  const btnGroup = el('div', 'sbx-drawer-head-actions');
  const collapseBtn = el('button', 'sbx-icon-btn sbx-drawer-collapse', collapsed ? '展开' : '收起');
  collapseBtn.type = 'button';
  collapseBtn.setAttribute('aria-label', collapsed ? '展开侧栏' : '收起侧栏');
  collapseBtn.addEventListener('click', () => actions.onToggleCollapse?.());

  const closeBtn = el('button', 'sbx-icon-btn', '×');
  closeBtn.type = 'button';
  closeBtn.setAttribute('aria-label', '关闭当前编辑面板');
  closeBtn.addEventListener('click', () => actions.onCloseDrawer?.());

  titleWrap.append(eyebrow, title);
  btnGroup.append(collapseBtn);
  if (selected || showLayers) btnGroup.append(closeBtn);
  header.append(titleWrap, btnGroup);

  const body = el('div', 'sbx-drawer-body');
  container.append(header, body);

  if (showLayers) {
    eyebrow.textContent = '地图显示';
    title.textContent = '图层开关';

    const list = el('div', 'sbx-layer-list');
    for (const def of LAYER_DEFS) {
      const row = el('label', 'sbx-layer-row');
      const cb = document.createElement('input');
      cb.type = 'checkbox';
      cb.checked = Boolean(layers[def.key]);
      cb.addEventListener('change', () => actions.onToggleLayer?.(def.key, cb.checked));
      row.append(cb, el('span', '', def.label));
      list.append(row);
    }
    body.append(list);
    return;
  }

  if (mode === 'paint' && !selected) {
    eyebrow.textContent = '划界模式';
    title.textContent = '点击地图单元快速划归政区';
    body.append(el('p', 'sbx-drawer-hint', '先在下方选择目标政区（或新建政区），再直接点击地图任意省/郡/县单元即可实时重划边界。'));

    const palette = el('div', 'sbx-paint-list');
    const polMap = new Map((world.polities || []).map((p) => [p.id, p]));
    for (const reg of world.regions || []) {
      const activePol = polMap.get(resolvePhasePolity(world, reg, phaseId));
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
    return;
  }

  if (selected?.type === 'unit') {
    const unit = basemap.units.find((u) => u.id === selected.id);
    if (!unit) return;
    const reg = (world.regions || []).find((r) => (r.unitIds || []).includes(unit.id));
    const polMap = new Map((world.polities || []).map((p) => [p.id, p]));
    const activePolId = reg ? resolvePhasePolity(world, reg, phaseId) : '';
    const activePol = polMap.get(activePolId);

    const levelLabel = unit.level === 3 ? '三级区县/旗' : unit.level === 2 ? '二级地市' : '远东/邻国单元';
    eyebrow.textContent = `${unit.parent || '东亚'} · ${levelLabel}`;
    title.textContent = unit.name;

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
      if (reg.capital) regCard.append(el('p', 'sbx-info-sub', `治所：${reg.capital} · 共 ${(reg.unitIds || []).length} 个地理单元`));
      if (reg.notes) regCard.append(el('p', 'sbx-info-notes', reg.notes));
    } else {
      regCard.append(el('p', 'sbx-info-notes', '该地理单元当前尚未划入任何政区。'));
    }
    body.append(regCard);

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
    body.append(reassignForm, buildNewRegionCard(world, (payload) => actions.onCreateRegion?.(payload, unit.id)));
    return;
  }

  if (selected?.type === 'marker') {
    const mk = (world.markers || []).find((m) => m.id === selected.id);
    if (!mk) return;
    eyebrow.textContent = '节点与驻军编辑（可在地图直接拖拽移动）';
    title.textContent = mk.name;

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

    const phaseOpts = [{ value: '', label: '全部阶段' }, ...(world.phases || []).map((p) => ({ value: p.id, label: p.label }))];
    const phaseRow = el('div', 'sbx-form-row-2');
    const pMinSel = makeSelect(phaseOpts, mk.phaseMin || '');
    const pMaxSel = makeSelect(phaseOpts, mk.phaseMax || '');
    phaseRow.append(makeField('起始阶段', pMinSel), makeField('结束阶段', pMaxSel));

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
      phaseRow,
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
        phaseMin: pMinSel.value || undefined,
        phaseMax: pMaxSel.value || undefined,
        detail: detailIn.value.trim(),
      });
    });

    body.append(form);
    return;
  }

  if (selected?.type === 'line') {
    const ln = (world.lines || []).find((l) => l.id === selected.id);
    if (!ln) return;
    eyebrow.textContent = `战略线编辑 · ${(ln.pts || []).length} 个顶点`;
    title.textContent = ln.name;

    const form = el('form', 'sbx-form');
    const nameIn = makeInput('text', ln.name);
    nameIn.required = true;
    const kindSel = makeSelect(LINE_KINDS.map((k) => ({ value: k.id, label: k.label })), ln.kind || 'defense');
    const styleRow = el('div', 'sbx-form-row-2');
    const dashSel = makeSelect([{ value: 'solid', label: '实线' }, { value: 'dashed', label: '虚线' }], ln.style === 'dashed' ? 'dashed' : 'solid');
    const colorSel = makeSelect(
      ['#0f766e', '#b45309', '#2563eb', '#dc2626', '#ca8a04', '#0284c7', '#475569'].map((c) => ({ value: c, label: c })),
      ln.color || '#0f766e',
    );
    styleRow.append(makeField('线型', dashSel), makeField('颜色', colorSel));

    const phaseOpts = [{ value: '', label: '全部阶段' }, ...(world.phases || []).map((p) => ({ value: p.id, label: p.label }))];
    const phaseRow = el('div', 'sbx-form-row-2');
    const pMinSel = makeSelect(phaseOpts, ln.phaseMin || '');
    const pMaxSel = makeSelect(phaseOpts, ln.phaseMax || '');
    phaseRow.append(makeField('起始阶段', pMinSel), makeField('结束阶段', pMaxSel));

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
      phaseRow,
      makeField('战略说明', detailIn),
      actionsRow,
    );
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      actions.onUpdateLine?.(ln.id, {
        name: nameIn.value.trim() || ln.name,
        kind: kindSel.value,
        style: dashSel.value,
        color: colorSel.value,
        phaseMin: pMinSel.value || undefined,
        phaseMax: pMaxSel.value || undefined,
        detail: detailIn.value.trim(),
      });
    });

    body.append(form);
    return;
  }

  // Default Overview Panel
  const activePhase = (world.phases || []).find((p) => p.id === phaseId) || world.phases?.[0];
  eyebrow.textContent = world.subtitle || '推演态势';
  title.textContent = world.title;

  if (activePhase) {
    const phaseCard = el('div', 'sbx-info-box sbx-info-accent');
    phaseCard.append(
      el('span', 'sbx-badge', activePhase.period || activePhase.label),
      el('h3', 'sbx-info-h3', activePhase.label),
      el('p', 'sbx-info-notes', activePhase.summary),
    );
    body.append(phaseCard);
  }

  const statGrid = el('div', 'sbx-stat-grid');
  const stats = [
    { label: '政区 / 道', val: (world.regions || []).length },
    { label: '节点 / 基地', val: (world.markers || []).length },
    { label: '防线 / 边界', val: (world.lines || []).length },
    { label: '演化阶段', val: (world.phases || []).length },
  ];
  for (const s of stats) {
    const cell = el('div', 'sbx-stat-cell');
    cell.append(el('span', 'sbx-stat-val', String(s.val)), el('span', 'sbx-stat-lbl', s.label));
    statGrid.append(cell);
  }
  body.append(statGrid);

  body.append(el('h3', 'sbx-drawer-subhead', '快速定位节点（点击聚焦）'));
  const filterIn = makeInput('search', '');
  filterIn.placeholder = '搜索城市、基地或节点…';
  filterIn.setAttribute('aria-label', '筛选地图节点');
  const listWrap = el('div', 'sbx-quick-list');

  function renderQuickList(q) {
    listWrap.replaceChildren();
    const term = q.trim().toLowerCase();
    const items = (world.markers || []).filter((m) => {
      if (!term) return true;
      return (m.name || '').toLowerCase().includes(term) || (m.unit || '').toLowerCase().includes(term);
    });
    for (const mk of items.slice(0, 40)) {
      const btn = el('button', 'sbx-quick-item');
      btn.type = 'button';
      btn.append(
        el('span', 'sbx-quick-name', mk.name),
        el('span', 'sbx-quick-sub', mk.unit || mk.kind),
      );
      btn.addEventListener('click', () => actions.onFocusMarker?.(mk.id));
      listWrap.append(btn);
    }
    if (items.length === 0) {
      listWrap.append(el('p', 'sbx-drawer-hint', '未找到匹配节点'));
    }
  }

  filterIn.addEventListener('input', () => renderQuickList(filterIn.value));
  renderQuickList('');
  body.append(filterIn, listWrap);
}

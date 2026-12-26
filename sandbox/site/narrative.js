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

export function markerKindLabel(kind) {
  return MARKER_KINDS.find((k) => k.id === kind)?.label || '节点';
}

export function lineKindLabel(kind) {
  return LINE_KINDS.find((k) => k.id === kind)?.label || '战略线路';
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
  closeBtn.addEventListener('click', () => {
    if (selected) {
      actions.onClearSelection?.();
    } else if (editEnabled && mode === 'paint') {
      actions.onExitPaintMode?.();
    }
  });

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

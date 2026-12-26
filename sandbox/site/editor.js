const MODES = [
  { id: 'browse', label: '浏览' },
  { id: 'paint', label: '划界' },
  { id: 'place', label: '落子' },
  { id: 'draw', label: '绘线' },
];

export function renderEditToolbarEl(el, {
  visible,
  activeMode,
  undoCount,
  dirtyCount,
  isSaving,
  onSelectMode,
  onUndo,
  onSave,
}) {
  if (!el) return;
  el.hidden = !visible;
  if (!visible) return;

  el.replaceChildren();
  for (const m of MODES) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `sbx-ed-btn${m.id === activeMode ? ' active' : ''}`;
    btn.textContent = m.label;
    btn.setAttribute('aria-pressed', m.id === activeMode ? 'true' : 'false');
    btn.addEventListener('click', () => onSelectMode?.(m.id));
    el.append(btn);
  }

  const sep = document.createElement('span');
  sep.className = 'sbx-ed-sep';
  el.append(sep);

  const undoBtn = document.createElement('button');
  undoBtn.type = 'button';
  undoBtn.className = 'sbx-ed-btn';
  undoBtn.textContent = '撤销';
  undoBtn.title = '撤销 (Ctrl/Cmd+Z)';
  undoBtn.disabled = undoCount === 0 || isSaving;
  undoBtn.addEventListener('click', () => onUndo?.());

  const saveBtn = document.createElement('button');
  saveBtn.type = 'button';
  saveBtn.className = `sbx-ed-btn sbx-ed-save${dirtyCount > 0 ? ' is-dirty' : ''}`;
  saveBtn.disabled = isSaving || dirtyCount === 0;
  saveBtn.textContent = isSaving ? '保存中…' : dirtyCount > 0 ? `保存 (${dirtyCount})` : '已同步';
  saveBtn.addEventListener('click', () => onSave?.());

  el.append(undoBtn, saveBtn);
}

export function applyAssignUnit(world, unitId, targetRegionId) {
  if (!world) return false;
  const target = (world.regions || []).find((r) => r.id === targetRegionId);
  if (!target || (target.unitIds || []).includes(unitId)) return false;
  for (const reg of world.regions || []) {
    if (Array.isArray(reg.unitIds)) {
      reg.unitIds = reg.unitIds.filter((id) => id !== unitId);
    }
  }
  if (!Array.isArray(target.unitIds)) target.unitIds = [];
  target.unitIds.push(unitId);
  return true;
}

export function applyCreateRegion(world, basemap, payload, attachUnitId = '') {
  if (!world) return null;
  const id = `custom-${Date.now().toString(36)}`;
  const unit = attachUnitId ? basemap.units.find((u) => u.id === attachUnitId) : null;
  const newReg = {
    id,
    name: payload.name,
    polity: payload.polity,
    capital: payload.capital || unit?.name || '',
    lng: unit ? unit.lng : 114.0,
    lat: unit ? unit.lat : 32.0,
    color: payload.color || '#99f6e4',
    unitIds: [],
    notes: payload.notes || '',
  };
  if (attachUnitId) {
    for (const reg of world.regions || []) {
      if (Array.isArray(reg.unitIds)) {
        reg.unitIds = reg.unitIds.filter((uid) => uid !== attachUnitId);
      }
    }
    newReg.unitIds.push(attachUnitId);
  }
  world.regions.push(newReg);
  return newReg;
}

export function applyCreateMarker(world, lng, lat) {
  if (!world) return null;
  const mk = {
    id: `mk-${Date.now().toString(36)}`,
    name: '新标注节点',
    kind: 'strategic',
    lng,
    lat,
    unit: '',
    detail: '',
  };
  world.markers.push(mk);
  return mk;
}

export function applyMoveMarker(world, markerId, lng, lat) {
  const mk = world?.markers?.find((m) => m.id === markerId);
  if (!mk) return false;
  mk.lng = lng;
  mk.lat = lat;
  return true;
}

export function applyUpdateMarker(world, markerId, patch) {
  const mk = world?.markers?.find((m) => m.id === markerId);
  if (!mk) return false;
  const { phaseMin: _p1, phaseMax: _p2, ...cleanPatch } = patch || {};
  Object.assign(mk, cleanPatch);
  delete mk.phaseMin;
  delete mk.phaseMax;
  return true;
}

export function applyDeleteMarker(world, markerId) {
  if (!world) return false;
  world.markers = (world.markers || []).filter((m) => m.id !== markerId);
  return true;
}

export function applyCreateLine(world, pts) {
  if (!world) return null;
  const ln = {
    id: `ln-${Date.now().toString(36)}`,
    name: '新战略线',
    kind: 'defense',
    style: 'dashed',
    smooth: true,
    color: '#0f766e',
    pts,
    detail: '',
  };
  world.lines.push(ln);
  return ln;
}

export function applyUpdateLine(world, lineId, patch) {
  const ln = world?.lines?.find((l) => l.id === lineId);
  if (!ln) return false;
  const { phaseMin: _p1, phaseMax: _p2, ...cleanPatch } = patch || {};
  Object.assign(ln, cleanPatch);
  delete ln.phaseMin;
  delete ln.phaseMax;
  return true;
}

export function applyDeleteLine(world, lineId) {
  if (!world) return false;
  world.lines = (world.lines || []).filter((l) => l.id !== lineId);
  return true;
}

export function createWorldMutations(ctx) {
  function assignUnitToRegion(unitId, targetRegionId, { selectUnit = true } = {}) {
    const w = ctx.getWorld();
    if (!w) return;
    const target = (w.regions || []).find((r) => r.id === targetRegionId);
    if (!target || (target.unitIds || []).includes(unitId)) return;
    ctx.pushUndo();
    applyAssignUnit(w, unitId, targetRegionId);
    if (selectUnit) ctx.setSelected({ type: 'unit', id: unitId });
    ctx.syncMapPanels();
  }

  function createRegion(payload, attachUnitId = '') {
    const w = ctx.getWorld();
    if (!w) return;
    ctx.pushUndo();
    const newReg = applyCreateRegion(w, ctx.getBasemap(), payload, attachUnitId);
    if (!newReg) return;
    ctx.setPaintRegionId(newReg.id);
    if (attachUnitId) ctx.setSelected({ type: 'unit', id: attachUnitId });
    ctx.syncMapPanels();
    ctx.showToast(`已创建政区「${newReg.name}」`);
  }

  function createMarkerAt(lng, lat) {
    const w = ctx.getWorld();
    if (!w) return;
    ctx.pushUndo();
    const mk = applyCreateMarker(w, lng, lat);
    if (!mk) return;
    ctx.setSelected({ type: 'marker', id: mk.id });
    ctx.setBrowseMode();
    ctx.syncUI();
    ctx.showToast(`已在 (${lng.toFixed(2)}°E, ${lat.toFixed(2)}°N) 添加节点`);
  }

  function moveMarkerTo(markerId, lng, lat) {
    const w = ctx.getWorld();
    if (!w) return;
    ctx.pushUndo();
    if (!applyMoveMarker(w, markerId, lng, lat)) return;
    ctx.setSelected({ type: 'marker', id: markerId });
    ctx.syncMapPanels();
  }

  function updateMarker(markerId, patch) {
    const w = ctx.getWorld();
    if (!w) return;
    ctx.pushUndo();
    if (!applyUpdateMarker(w, markerId, patch)) return;
    ctx.syncMapPanels();
    ctx.showToast('节点已更新');
  }

  function deleteMarker(markerId) {
    const w = ctx.getWorld();
    if (!w) return;
    ctx.pushUndo();
    applyDeleteMarker(w, markerId);
    ctx.clearSelectedIf('marker', markerId);
    ctx.syncMapPanels();
    ctx.showToast('已删除节点');
  }

  function createLineFromPts(pts) {
    const w = ctx.getWorld();
    if (!w) return;
    ctx.pushUndo();
    const ln = applyCreateLine(w, pts);
    if (!ln) return;
    ctx.setSelected({ type: 'line', id: ln.id });
    ctx.setBrowseMode();
    ctx.syncUI();
    ctx.showToast('已创建新线路');
  }

  function updateLine(lineId, patch) {
    const w = ctx.getWorld();
    if (!w) return;
    ctx.pushUndo();
    if (!applyUpdateLine(w, lineId, patch)) return;
    ctx.syncMapPanels();
    ctx.showToast('线路已更新');
  }

  function deleteLine(lineId) {
    const w = ctx.getWorld();
    if (!w) return;
    ctx.pushUndo();
    applyDeleteLine(w, lineId);
    ctx.clearSelectedIf('line', lineId);
    ctx.syncMapPanels();
    ctx.showToast('已删除线路');
  }

  return {
    assignUnitToRegion,
    createRegion,
    createMarkerAt,
    moveMarkerTo,
    updateMarker,
    deleteMarker,
    createLineFromPts,
    updateLine,
    deleteLine,
  };
}


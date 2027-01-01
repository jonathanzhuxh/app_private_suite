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

  el.append(sep, undoBtn, saveBtn);
}

function detachUnit(world, unitId) {
  for (const reg of world.regions || []) {
    if (Array.isArray(reg.unitIds)) reg.unitIds = reg.unitIds.filter((id) => id !== unitId);
  }
}

export function createWorldMutations(ctx) {
  function assignUnitToRegion(unitId, targetRegionId, { selectUnit = true } = {}) {
    const w = ctx.getWorld();
    const target = w?.regions?.find((r) => r.id === targetRegionId);
    if (!target || (target.unitIds || []).includes(unitId)) return;
    ctx.pushUndo();
    detachUnit(w, unitId);
    if (!Array.isArray(target.unitIds)) target.unitIds = [];
    target.unitIds.push(unitId);
    if (selectUnit) ctx.setSelected({ type: 'unit', id: unitId });
    ctx.syncMapPanels();
  }

  function createRegion(payload, attachUnitId = '') {
    const w = ctx.getWorld();
    if (!w) return;
    ctx.pushUndo();
    const unit = attachUnitId ? ctx.getBasemap().units.find((u) => u.id === attachUnitId) : null;
    const newReg = {
      id: `custom-${Date.now().toString(36)}`,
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
      detachUnit(w, attachUnitId);
      newReg.unitIds.push(attachUnitId);
      ctx.setSelected({ type: 'unit', id: attachUnitId });
    }
    w.regions.push(newReg);
    ctx.setPaintRegionId(newReg.id);
    ctx.syncMapPanels();
    ctx.showToast(`已创建政区「${newReg.name}」`);
  }

  function createMarkerAt(lng, lat) {
    const w = ctx.getWorld();
    if (!w) return;
    ctx.pushUndo();
    const mk = { id: `mk-${Date.now().toString(36)}`, name: '新标注节点', kind: 'strategic', lng, lat, unit: '', detail: '' };
    w.markers.push(mk);
    ctx.setSelected({ type: 'marker', id: mk.id });
    ctx.setBrowseMode();
    ctx.syncUI();
    ctx.showToast(`已在 (${lng.toFixed(2)}°E, ${lat.toFixed(2)}°N) 添加节点`);
  }

  function moveMarkerTo(markerId, lng, lat) {
    const mk = ctx.getWorld()?.markers?.find((m) => m.id === markerId);
    if (!mk) return;
    ctx.pushUndo();
    mk.lng = lng;
    mk.lat = lat;
    ctx.setSelected({ type: 'marker', id: markerId });
    ctx.syncMapPanels();
  }

  function updateMarker(markerId, patch) {
    const mk = ctx.getWorld()?.markers?.find((m) => m.id === markerId);
    if (!mk) return;
    ctx.pushUndo();
    Object.assign(mk, patch);
    ctx.syncMapPanels();
    ctx.showToast('节点已更新');
  }

  function deleteMarker(markerId) {
    const w = ctx.getWorld();
    if (!w) return;
    ctx.pushUndo();
    w.markers = (w.markers || []).filter((m) => m.id !== markerId);
    ctx.clearSelectedIf('marker', markerId);
    ctx.syncMapPanels();
    ctx.showToast('已删除节点');
  }

  function createLineFromPts(pts) {
    const w = ctx.getWorld();
    if (!w) return;
    ctx.pushUndo();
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
    w.lines.push(ln);
    ctx.setSelected({ type: 'line', id: ln.id });
    ctx.setBrowseMode();
    ctx.syncUI();
    ctx.showToast('已创建新线路');
  }

  function updateLine(lineId, patch) {
    const ln = ctx.getWorld()?.lines?.find((l) => l.id === lineId);
    if (!ln) return;
    ctx.pushUndo();
    Object.assign(ln, patch);
    ctx.syncMapPanels();
    ctx.showToast('线路已更新');
  }

  function deleteLine(lineId) {
    const w = ctx.getWorld();
    if (!w) return;
    ctx.pushUndo();
    w.lines = (w.lines || []).filter((l) => l.id !== lineId);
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

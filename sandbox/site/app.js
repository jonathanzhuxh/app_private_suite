import { accessPath } from '/shared/routes.js?v=5';
import { loadPrivateAccess } from '/shared/private-repo.js?v=3';
import { clearSession, readSession } from '/shared/session.js?v=1';
import { verifyContentKey } from '/shared/vault.js?v=1';
import { readLocalVault, readPublishedVault } from '/shared/vault-store.js?v=1';
import {
  clearSandboxCaches,
  loadBasemap,
  loadDocsData,
  loadEditableState,
  saveEditableState,
} from './store.js?v=1';
import { createMapEngine } from './map.js?v=1';
import { renderDrawer } from './drawer.js?v=1';
import {
  closeSecondaryDialogs,
  openDocsPickerDialog,
  openInstitutionDialog,
} from './panels.js?v=1';

const ROUTE_SLUG = 'sandbox';
const WORLD_IDS = ['1644', '1945', '2025'];
const MODES = [
  { id: 'browse', label: '浏览' },
  { id: 'paint', label: '划界' },
  { id: 'place', label: '落子' },
  { id: 'draw', label: '绘线' },
];
const MAX_UNDO = 30;

const bar = document.getElementById('project-bar');
const subnav = document.getElementById('sandbox-subnav');
const view = document.getElementById('project-view');
const loading = document.getElementById('project-loading');
const feedback = document.getElementById('project-state');
const saveBtn = document.getElementById('save-btn');
const undoBtn = document.getElementById('undo-btn');
const instBtn = document.getElementById('inst-btn');
const docsBtn = document.getElementById('docs-btn');
const refreshBtn = document.getElementById('refresh-btn');
const lockBtn = document.getElementById('lock-btn');
const toastEl = document.getElementById('sandbox-toast');

let authorized = false;
let concealed = false;
let accessToken = '';
let controller = null;
let expiryTimer = null;
let toastTimer = null;

let basemap = null;
let editableState = null;
let stateSha = '';
let docsData = null;
let docTitleIndex = new Map();

let activeWorldId = '2025';
let activePhaseByWorld = {};
let activeMode = 'browse';
let selected = null;
let showLayers = false;
let drawerCollapsed = false;
let paintRegionId = '';
let undoStack = [];
let dirtyCount = 0;
let isSaving = false;

let mapStageEl = null;
let drawerEl = null;
let timelineEl = null;
let mapEngine = null;

if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
  navigator.serviceWorker.register('/sw.js', { scope: '/' }).catch(() => {});
}

async function verify(rawKey) {
  const local = readLocalVault();
  if (local && await verifyContentKey(local.vault, rawKey)) return true;
  const published = await readPublishedVault();
  return Boolean(published && await verifyContentKey(published, rawKey));
}

function showToast(msg, tone = 'info') {
  if (!toastEl) return;
  clearTimeout(toastTimer);
  toastEl.textContent = msg;
  toastEl.dataset.tone = tone;
  toastEl.hidden = false;
  toastTimer = setTimeout(() => {
    toastEl.hidden = true;
  }, 3200);
}

function setRefreshState(state, title) {
  if (!refreshBtn) return;
  refreshBtn.dataset.state = state;
  if (state === 'syncing') refreshBtn.setAttribute('aria-busy', 'true');
  else refreshBtn.removeAttribute('aria-busy');
  refreshBtn.title = title;
  refreshBtn.setAttribute('aria-label', title);
}

function updateToolbarState() {
  if (saveBtn) {
    saveBtn.disabled = isSaving || dirtyCount === 0;
    saveBtn.classList.toggle('is-dirty', dirtyCount > 0);
    saveBtn.textContent = isSaving
      ? '保存中…'
      : dirtyCount > 0
        ? `保存 (${dirtyCount})`
        : '已同步';
  }
  if (undoBtn) {
    undoBtn.disabled = undoStack.length === 0 || isSaving;
  }
}

function fail(message, { linkHref = '', linkText = '' } = {}) {
  loading.hidden = true;
  bar.hidden = true;
  subnav.hidden = true;
  view.hidden = true;
  feedback.replaceChildren(document.createTextNode(message));
  if (linkHref && linkText) {
    const link = document.createElement('a');
    link.href = linkHref;
    link.textContent = linkText;
    feedback.append(document.createTextNode(' '), link);
  }
}

function conceal() {
  clearTimeout(expiryTimer);
  clearTimeout(toastTimer);
  controller?.abort();
  closeSecondaryDialogs();
  authorized = false;
  concealed = true;
  accessToken = '';
  basemap = null;
  editableState = null;
  docsData = null;
  stateSha = '';
  undoStack = [];
  dirtyCount = 0;
  docTitleIndex = new Map();
  bar.hidden = true;
  subnav.hidden = true;
  view.hidden = true;
  loading.hidden = false;
  feedback.replaceChildren();
  subnav.replaceChildren();
  view.replaceChildren();
}

async function lock() {
  clearSession();
  await clearSandboxCaches();
  conceal();
  location.replace(accessPath(ROUTE_SLUG));
}

function buildDocIndex(data) {
  const map = new Map();
  for (const world of data?.worlds || []) {
    for (const doc of world.docs || []) {
      map.set(doc.title, { world, doc });
      map.set(doc.id, { world, doc });
    }
  }
  docTitleIndex = map;
}

function readInitialWorld() {
  const hash = location.hash.replace(/^#/, '').trim();
  return WORLD_IDS.includes(hash) ? hash : '2025';
}

function currentWorld() {
  return editableState?.worlds?.[activeWorldId] || null;
}

function currentPhaseId() {
  const w = currentWorld();
  if (!w) return '';
  const stored = activePhaseByWorld[w.id];
  if (stored && (w.phases || []).some((p) => p.id === stored)) return stored;
  return w.defaultPhase || w.phases?.[0]?.id || '';
}

function ensurePaintRegionValid() {
  const w = currentWorld();
  if (!w?.regions?.length) {
    paintRegionId = '';
    return;
  }
  if (!w.regions.some((r) => r.id === paintRegionId)) {
    paintRegionId = w.regions[0].id;
  }
}

function pushUndoSnapshot() {
  if (!editableState) return;
  undoStack.push({
    state: structuredClone(editableState),
    selected: selected ? { ...selected } : null,
    activeWorldId,
  });
  if (undoStack.length > MAX_UNDO) undoStack.shift();
  dirtyCount += 1;
  updateToolbarState();
}

function performUndo() {
  if (undoStack.length === 0 || isSaving) return;
  const snap = undoStack.pop();
  editableState = snap.state;
  activeWorldId = snap.activeWorldId || activeWorldId;
  selected = snap.selected;
  dirtyCount = Math.max(0, dirtyCount - 1);
  ensurePaintRegionValid();
  syncAllUI();
  showToast('已撤销上一步修改');
}

function renderSubnav() {
  const inner = document.createElement('div');
  inner.className = 'sandbox-subnav-inner';

  // World tabs
  const worldGroup = document.createElement('div');
  worldGroup.className = 'sbx-nav-group';
  for (const wid of WORLD_IDS) {
    const w = editableState?.worlds?.[wid];
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `sbx-tab${wid === activeWorldId ? ' active' : ''}`;
    btn.dataset.world = wid;
    btn.textContent = w ? `${wid} ${w.title}` : wid;
    btn.setAttribute('aria-current', wid === activeWorldId ? 'page' : 'false');
    btn.addEventListener('click', () => selectWorld(wid));
    worldGroup.append(btn);
  }

  // Tool modes
  const modeGroup = document.createElement('div');
  modeGroup.className = 'sbx-nav-group sbx-mode-group';
  for (const m of MODES) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `sbx-mode-btn${m.id === activeMode ? ' active' : ''}`;
    btn.dataset.mode = m.id;
    btn.textContent = m.label;
    btn.setAttribute('aria-pressed', m.id === activeMode ? 'true' : 'false');
    btn.addEventListener('click', () => selectMode(m.id));
    modeGroup.append(btn);
  }

  const layerBtn = document.createElement('button');
  layerBtn.type = 'button';
  layerBtn.className = `sbx-mode-btn${showLayers ? ' active' : ''}`;
  layerBtn.dataset.role = 'layers';
  layerBtn.textContent = '图层';
  layerBtn.setAttribute('aria-pressed', showLayers ? 'true' : 'false');
  layerBtn.addEventListener('click', () => {
    showLayers = !showLayers;
    if (showLayers) drawerCollapsed = false;
    syncSubnavStates();
    refreshDrawer();
  });
  modeGroup.append(layerBtn);

  // Preset zoom pills
  const presetGroup = document.createElement('div');
  presetGroup.className = 'sbx-nav-group sbx-preset-group';
  if (mapEngine) {
    for (const [key, spec] of Object.entries(mapEngine.presets)) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'sbx-preset-btn';
      btn.textContent = spec.label;
      btn.addEventListener('click', () => mapEngine.setPreset(key));
      presetGroup.append(btn);
    }
  }

  inner.append(worldGroup, modeGroup, presetGroup);
  subnav.replaceChildren(inner);
}

function syncSubnavStates() {
  for (const btn of subnav.querySelectorAll('[data-world]')) {
    const active = btn.dataset.world === activeWorldId;
    btn.classList.toggle('active', active);
    btn.setAttribute('aria-current', active ? 'page' : 'false');
  }
  for (const btn of subnav.querySelectorAll('[data-mode]')) {
    const active = btn.dataset.mode === activeMode;
    btn.classList.toggle('active', active);
    btn.setAttribute('aria-pressed', active ? 'true' : 'false');
  }
  const layerBtn = subnav.querySelector('[data-role="layers"]');
  if (layerBtn) {
    layerBtn.classList.toggle('active', showLayers);
    layerBtn.setAttribute('aria-pressed', showLayers ? 'true' : 'false');
  }
}

function renderTimeline() {
  if (!timelineEl) return;
  const w = currentWorld();
  const phases = w?.phases || [];
  const pid = currentPhaseId();
  timelineEl.replaceChildren();
  if (phases.length === 0) {
    timelineEl.hidden = true;
    return;
  }
  timelineEl.hidden = false;

  const idx = Math.max(0, phases.findIndex((p) => p.id === pid));

  const prevBtn = document.createElement('button');
  prevBtn.type = 'button';
  prevBtn.className = 'sbx-tl-step';
  prevBtn.textContent = '‹';
  prevBtn.disabled = idx <= 0;
  prevBtn.setAttribute('aria-label', '上一演化阶段');
  prevBtn.addEventListener('click', () => {
    if (idx > 0) selectPhase(phases[idx - 1].id);
  });

  const track = document.createElement('div');
  track.className = 'sbx-tl-track';
  for (const ph of phases) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `sbx-tl-pill${ph.id === pid ? ' active' : ''}`;
    btn.textContent = ph.period || ph.label;
    btn.title = ph.label;
    btn.setAttribute('aria-pressed', ph.id === pid ? 'true' : 'false');
    btn.addEventListener('click', () => selectPhase(ph.id));
    track.append(btn);
  }

  const nextBtn = document.createElement('button');
  nextBtn.type = 'button';
  nextBtn.className = 'sbx-tl-step';
  nextBtn.textContent = '›';
  nextBtn.disabled = idx >= phases.length - 1;
  nextBtn.setAttribute('aria-label', '下一演化阶段');
  nextBtn.addEventListener('click', () => {
    if (idx < phases.length - 1) selectPhase(phases[idx + 1].id);
  });

  timelineEl.append(prevBtn, track, nextBtn);
}

function buildWorkbenchShell() {
  view.replaceChildren();
  const workbench = document.createElement('div');
  workbench.className = 'sbx-workbench';

  const mapCol = document.createElement('div');
  mapCol.className = 'sbx-map-col';

  mapStageEl = document.createElement('div');
  mapStageEl.className = 'sbx-map-stage';

  timelineEl = document.createElement('nav');
  timelineEl.className = 'sbx-timeline-dock';
  timelineEl.setAttribute('aria-label', '历史演化时间轴');

  mapCol.append(mapStageEl, timelineEl);

  drawerEl = document.createElement('aside');
  drawerEl.className = 'sbx-drawer';
  drawerEl.setAttribute('aria-label', '地图详情与编辑栏');

  workbench.append(mapCol, drawerEl);
  view.append(workbench);

  mapEngine = createMapEngine(mapStageEl, {
    onSelectUnit: (unitId) => {
      showLayers = false;
      drawerCollapsed = false;
      selected = { type: 'unit', id: unitId };
      syncMapAndDrawer();
    },
    onSelectMarker: (markerId) => {
      showLayers = false;
      drawerCollapsed = false;
      selected = { type: 'marker', id: markerId };
      syncMapAndDrawer();
    },
    onSelectLine: (lineId) => {
      showLayers = false;
      drawerCollapsed = false;
      selected = { type: 'line', id: lineId };
      syncMapAndDrawer();
    },
    onClearSelection: () => {
      if (selected) {
        selected = null;
        syncMapAndDrawer();
      }
    },
    onPaintUnit: (unitId, targetRegionId) => {
      assignUnitToRegion(unitId, targetRegionId, { selectUnit: false });
    },
    onPlaceMarker: (lng, lat) => {
      createMarkerAt(lng, lat);
    },
    onMoveMarker: (markerId, lng, lat) => {
      moveMarkerTo(markerId, lng, lat);
    },
    onFinishDraw: (pts) => {
      createLineFromPts(pts);
    },
    onCancelDraw: () => {
      selectMode('browse');
    },
  });
}

function assignUnitToRegion(unitId, targetRegionId, { selectUnit = true } = {}) {
  const w = currentWorld();
  if (!w) return;
  const target = (w.regions || []).find((r) => r.id === targetRegionId);
  if (!target) return;
  if ((target.unitIds || []).includes(unitId)) return;

  pushUndoSnapshot();
  for (const reg of w.regions || []) {
    if (Array.isArray(reg.unitIds)) {
      reg.unitIds = reg.unitIds.filter((id) => id !== unitId);
    }
  }
  if (!Array.isArray(target.unitIds)) target.unitIds = [];
  target.unitIds.push(unitId);
  if (selectUnit) selected = { type: 'unit', id: unitId };
  syncMapAndDrawer();
}

function createRegion(payload, attachUnitId = '') {
  const w = currentWorld();
  if (!w) return;
  pushUndoSnapshot();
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
    for (const reg of w.regions || []) {
      if (Array.isArray(reg.unitIds)) {
        reg.unitIds = reg.unitIds.filter((uid) => uid !== attachUnitId);
      }
    }
    newReg.unitIds.push(attachUnitId);
  }
  w.regions.push(newReg);
  paintRegionId = id;
  if (attachUnitId) selected = { type: 'unit', id: attachUnitId };
  syncMapAndDrawer();
  showToast(`已创建政区「${newReg.name}」`);
}

function createMarkerAt(lng, lat) {
  const w = currentWorld();
  if (!w) return;
  pushUndoSnapshot();
  const id = `mk-${Date.now().toString(36)}`;
  const mk = {
    id,
    name: '新标注节点',
    kind: 'strategic',
    lng,
    lat,
    unit: '',
    detail: '',
  };
  w.markers.push(mk);
  selected = { type: 'marker', id };
  showLayers = false;
  drawerCollapsed = false;
  activeMode = 'browse';
  mapEngine.setMode('browse');
  syncSubnavStates();
  syncMapAndDrawer();
  showToast(`已在 (${lng.toFixed(2)}°E, ${lat.toFixed(2)}°N) 添加节点`);
}

function moveMarkerTo(markerId, lng, lat) {
  const w = currentWorld();
  const mk = w?.markers?.find((m) => m.id === markerId);
  if (!mk) return;
  pushUndoSnapshot();
  mk.lng = lng;
  mk.lat = lat;
  selected = { type: 'marker', id: markerId };
  syncMapAndDrawer();
}

function updateMarker(markerId, patch) {
  const w = currentWorld();
  const mk = w?.markers?.find((m) => m.id === markerId);
  if (!mk) return;
  pushUndoSnapshot();
  Object.assign(mk, patch);
  if (!patch.phaseMin) delete mk.phaseMin;
  if (!patch.phaseMax) delete mk.phaseMax;
  syncMapAndDrawer();
  showToast('节点已更新');
}

function deleteMarker(markerId) {
  const w = currentWorld();
  if (!w) return;
  pushUndoSnapshot();
  w.markers = (w.markers || []).filter((m) => m.id !== markerId);
  if (selected?.type === 'marker' && selected.id === markerId) selected = null;
  syncMapAndDrawer();
  showToast('已删除节点');
}

function createLineFromPts(pts) {
  const w = currentWorld();
  if (!w) return;
  pushUndoSnapshot();
  const id = `ln-${Date.now().toString(36)}`;
  const ln = {
    id,
    name: '新战略线',
    kind: 'defense',
    style: 'dashed',
    color: '#0f766e',
    pts,
    detail: '',
  };
  w.lines.push(ln);
  selected = { type: 'line', id };
  showLayers = false;
  drawerCollapsed = false;
  activeMode = 'browse';
  mapEngine.setMode('browse');
  syncSubnavStates();
  syncMapAndDrawer();
  showToast('已创建新线路');
}

function updateLine(lineId, patch) {
  const w = currentWorld();
  const ln = w?.lines?.find((l) => l.id === lineId);
  if (!ln) return;
  pushUndoSnapshot();
  Object.assign(ln, patch);
  if (!patch.phaseMin) delete ln.phaseMin;
  if (!patch.phaseMax) delete ln.phaseMax;
  syncMapAndDrawer();
  showToast('线路已更新');
}

function deleteLine(lineId) {
  const w = currentWorld();
  if (!w) return;
  pushUndoSnapshot();
  w.lines = (w.lines || []).filter((l) => l.id !== lineId);
  if (selected?.type === 'line' && selected.id === lineId) selected = null;
  syncMapAndDrawer();
  showToast('已删除线路');
}

function refreshDrawer() {
  if (!drawerEl || !mapEngine) return;
  renderDrawer(drawerEl, {
    basemap,
    world: currentWorld(),
    phaseId: currentPhaseId(),
    mode: activeMode,
    selected,
    showLayers,
    paintRegionId,
    layers: mapEngine.getLayers(),
    collapsed: drawerCollapsed,
    actions: {
      onToggleCollapse: () => {
        drawerCollapsed = !drawerCollapsed;
        refreshDrawer();
      },
      onCloseDrawer: () => {
        showLayers = false;
        selected = null;
        if (window.innerWidth <= 820) drawerCollapsed = true;
        syncSubnavStates();
        syncMapAndDrawer();
      },
      onToggleLayer: (key, checked) => {
        mapEngine.setLayers({ [key]: checked });
      },
      onSelectPaintRegion: (rid) => {
        paintRegionId = rid;
        mapEngine.setPaintRegion(rid);
        refreshDrawer();
      },
      onCreateRegion: createRegion,
      onAssignUnit: (uid, rid) => assignUnitToRegion(uid, rid, { selectUnit: true }),
      onUpdateMarker: updateMarker,
      onDeleteMarker: deleteMarker,
      onUpdateLine: updateLine,
      onDeleteLine: deleteLine,
      onFocusMarker: (mkId) => {
        const mk = currentWorld()?.markers?.find((m) => m.id === mkId);
        if (!mk) return;
        selected = { type: 'marker', id: mkId };
        mapEngine.focusLngLat(mk.lng, mk.lat, 360);
        syncMapAndDrawer();
      },
    },
  });
}

function syncMapAndDrawer() {
  if (!mapEngine) return;
  mapEngine.setWorldState(currentWorld(), currentPhaseId());
  mapEngine.setSelection(selected);
  mapEngine.setPaintRegion(paintRegionId);
  refreshDrawer();
}

function syncAllUI() {
  if (concealed || !authorized || !basemap || !editableState) return;
  loading.hidden = true;
  bar.hidden = false;
  subnav.hidden = false;
  view.hidden = false;
  feedback.replaceChildren();

  updateToolbarState();
  syncSubnavStates();
  renderTimeline();
  syncMapAndDrawer();
}

function selectWorld(worldId) {
  if (!WORLD_IDS.includes(worldId) || worldId === activeWorldId) return;
  activeWorldId = worldId;
  selected = null;
  showLayers = false;
  ensurePaintRegionValid();
  if (location.hash !== `#${worldId}`) {
    history.replaceState(null, '', `#${worldId}`);
  }
  syncAllUI();
}

function selectPhase(pid) {
  const w = currentWorld();
  if (!w) return;
  activePhaseByWorld[w.id] = pid;
  renderTimeline();
  syncMapAndDrawer();
}

function selectMode(nextMode) {
  activeMode = nextMode;
  showLayers = false;
  if (nextMode !== 'browse') {
    selected = null;
  }
  if (nextMode === 'paint') {
    ensurePaintRegionValid();
    drawerCollapsed = false;
  }
  mapEngine?.setMode(nextMode);
  mapEngine?.setPaintRegion(paintRegionId);
  syncSubnavStates();
  syncMapAndDrawer();
}

async function handleSave() {
  if (!accessToken || isSaving || dirtyCount === 0 || !editableState) return;
  isSaving = true;
  updateToolbarState();
  setRefreshState('syncing', '正在保存 sandbox/state.json 至 meta_private…');
  try {
    const res = await saveEditableState(editableState, stateSha, accessToken, {
      signal: controller?.signal,
      worldId: activeWorldId,
    });
    if (concealed) return;
    stateSha = res.sha || stateSha;
    editableState = res.state;
    dirtyCount = 0;
    undoStack = [];
    setRefreshState('ok', 'Sandbox 已同步 · 点击刷新');
    showToast(res.skipped ? '内容无变化，无需提交' : '已保存并提交至 meta_private', 'success');
  } catch (err) {
    if (concealed || err?.name === 'AbortError') return;
    setRefreshState('error', '保存失败');
    showToast(err?.message || '保存失败，请检查网络或令牌权限', 'error');
  } finally {
    isSaving = false;
    updateToolbarState();
  }
}

async function fetchAllData(force = false) {
  const sig = controller?.signal;
  const [bmRes, stRes, docRes] = await Promise.all([
    loadBasemap(accessToken, { signal: sig, force }),
    loadEditableState(accessToken, { signal: sig, force }),
    loadDocsData(accessToken, { signal: sig, force }),
  ]);
  return { bmRes, stRes, docRes };
}

async function refreshFromRemote() {
  if (!accessToken) {
    location.reload();
    return;
  }
  if (dirtyCount > 0 && !confirm(`当前有 ${dirtyCount} 项未保存的地图修改，强制刷新将丢失本地未保存改动。确定刷新吗？`)) {
    return;
  }
  setRefreshState('syncing', '正在从 meta_private 同步…');
  try {
    const { bmRes, stRes, docRes } = await fetchAllData(true);
    if (concealed || !authorized) return;
    if (bmRes.status === 'ready' && stRes.status === 'ready') {
      basemap = bmRes.data;
      editableState = stRes.data;
      stateSha = stRes.sha || '';
      if (docRes.status === 'ready') {
        docsData = docRes.data;
        buildDocIndex(docsData);
      }
      undoStack = [];
      dirtyCount = 0;
      selected = null;
      ensurePaintRegionValid();
      mapEngine.setBasemap(basemap);
      setRefreshState('ok', 'Sandbox 已同步 · 点击刷新');
      syncAllUI();
      showToast('已同步最新沙盒数据', 'success');
      return;
    }
    setRefreshState('error', '同步失败（点击重试）');
    if (bmRes.status === 'auth-error' || stRes.status === 'auth-error') {
      fail('GitHub 令牌无效或已过期。请前往系统设置更新令牌。', {
        linkHref: '/settings/?tab=sync',
        linkText: '前往系统设置更新令牌',
      });
    } else {
      showToast('刷新失败，请检查网络后重试', 'error');
    }
  } catch (err) {
    if (concealed || err?.name === 'AbortError') return;
    setRefreshState('error', '同步失败（点击重试）');
    showToast(err?.message || '同步失败', 'error');
  }
}

saveBtn?.addEventListener('click', handleSave);
undoBtn?.addEventListener('click', performUndo);
instBtn?.addEventListener('click', () => {
  openInstitutionDialog(docsData, activeWorldId, {
    onSelectWorld: (wid) => selectWorld(wid),
  });
});
docsBtn?.addEventListener('click', () => {
  openDocsPickerDialog(docsData, activeWorldId, {
    resolveDoc: (target) => docTitleIndex.get(String(target || '').trim()) || null,
    onNavigateWorld: (wid) => selectWorld(wid),
  });
});
refreshBtn?.addEventListener('click', refreshFromRemote);
lockBtn?.addEventListener('click', lock);

window.addEventListener('keydown', (event) => {
  if (!authorized || concealed) return;
  const tag = event.target?.tagName;
  const isEditingInput = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'z' && !event.shiftKey && !isEditingInput) {
    event.preventDefault();
    performUndo();
  } else if (event.key === 'Escape' && !document.querySelector('dialog[open]')) {
    if (activeMode === 'draw') {
      mapEngine?.cancelDraw();
      selectMode('browse');
    } else if (selected || showLayers) {
      selected = null;
      showLayers = false;
      syncSubnavStates();
      syncMapAndDrawer();
    }
  }
});

window.addEventListener('beforeunload', (event) => {
  if (dirtyCount > 0 && authorized && !concealed) {
    event.preventDefault();
    event.returnValue = '';
  }
});

window.addEventListener('hashchange', () => {
  const nextWorld = readInitialWorld();
  if (nextWorld !== activeWorldId && authorized && editableState) {
    selectWorld(nextWorld);
  }
});

window.addEventListener('pagehide', conceal);
window.addEventListener('pageshow', (event) => {
  if (event.persisted) location.reload();
});

async function start() {
  let session = null;
  try {
    session = await readSession();
    if (concealed) return;
    if (!session || !await verify(session.rawKey) || session.expires <= Date.now()) {
      if (!concealed) await lock();
      return;
    }
    if (concealed) return;

    controller?.abort();
    controller = new AbortController();

    const access = await loadPrivateAccess(session.rawKey, { signal: controller.signal });
    session.rawKey.fill(0);
    if (concealed) return;

    accessToken = access.token || '';
    if (!accessToken) {
      fail('尚未配置数据访问令牌。请前往「系统设置 → 数据同步」保存具备私有数据仓读写权限的 GitHub PAT。', {
        linkHref: '/settings/?tab=sync',
        linkText: '前往系统设置配置令牌',
      });
      return;
    }

    const { bmRes, stRes, docRes } = await fetchAllData(false);
    if (concealed) return;

    if (bmRes.status === 'auth-error' || stRes.status === 'auth-error') {
      fail('GitHub 令牌无效、已过期或缺少私有数据仓读写权限。请前往系统设置更新令牌。', {
        linkHref: '/settings/?tab=sync',
        linkText: '前往系统设置更新令牌',
      });
      return;
    }
    if (bmRes.status === 'not-found' || stRes.status === 'not-found') {
      fail('私有数据仓中缺少 sandbox/basemap.json 或 sandbox/state.json，请先生成并推送至 meta_private。');
      return;
    }
    if (bmRes.status !== 'ready' || stRes.status !== 'ready') {
      fail('暂时无法读取 Sandbox 地图与状态数据，请检查网络后刷新重试。');
      return;
    }

    basemap = bmRes.data;
    editableState = stRes.data;
    stateSha = stRes.sha || '';
    if (docRes.status === 'ready') {
      docsData = docRes.data;
      buildDocIndex(docsData);
    }
  } catch (err) {
    if (!concealed && err?.name !== 'AbortError') {
      fail('暂时无法验证私人档案或解析 Sandbox 数据，请刷新后重试。');
    }
    return;
  } finally {
    session?.rawKey.fill(0);
  }

  if (concealed) return;
  if (session.expires <= Date.now()) {
    await lock();
    return;
  }

  authorized = true;
  activeWorldId = readInitialWorld();
  if (window.innerWidth <= 820) drawerCollapsed = true;
  ensurePaintRegionValid();
  expiryTimer = setTimeout(lock, Math.max(0, session.expires - Date.now()));
  setRefreshState('ok', 'Sandbox 已同步 · 点击刷新');

  buildWorkbenchShell();
  mapEngine.setBasemap(basemap);
  renderSubnav();
  syncAllUI();
}

start();

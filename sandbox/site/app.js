import { byId, el } from '/shared/dom.js?v=28';
import { bootModule } from '/shared/module-boot.js?v=28';
import { deriveWriteTokenKey, loadSharedWriteToken } from '/shared/write-token.js?v=28';
import {
  ATLAS_TABS,
  INST_TABS,
  TAB_TITLES,
  buildDocIndex,
  normalizeTab,
  parseRouteFromLocation,
  tabUrl,
} from './routes.js?v=28';
import {
  fetchAllData,
  loadBasemap,
  loadDocsData,
  loadEditableState,
  readCachedAll,
  reloadTokenFromSession,
  saveEditableState,
} from './store.js?v=28';
import { createMapEngine } from './map.js?v=28';
import { createWorldMutations, renderEditToolbarEl } from './editor.js?v=28';
import { renderMapFloatingSheet } from './narrative.js?v=28';
import { renderAtlasPageView } from './atlas-pages.js?v=28';
import { renderInstitutionsView } from './institutions.js?v=28';
import { renderReaderView } from './reader.js?v=28';

const MAX_UNDO = 30;

const bar = byId('project-bar');
const barBrand = byId('bar-brand');
const topicNav = byId('topic-nav');
const editToggleBtn = byId('edit-toggle-btn');
const refreshBtn = byId('refresh-btn');
const lockBtn = byId('lock-btn');
const view = byId('project-view');
const loading = byId('project-loading');
const feedback = byId('project-state');
const toastEl = byId('sandbox-toast');

let authorized = false;
let concealed = false;
let accessToken = '';
let bootCtx = null;
let toastTimer = null;

let basemap = null;
let basemapSha = '';
let editableState = null;
let stateSha = '';
let docsData = null;
let docsSha = '';
let docTitleIndex = new Map();

// Route & UI state
let activeTab = 'map';
let activeDocId = '2025-whitepaper';
let filterPolityId = '';

// Edit state
let editEnabled = false;
let activeMode = 'browse';
let selected = null;
let paintRegionId = '';
let undoStack = [];
let dirtyCount = 0;
let isSaving = false;

// Persistent workspace DOM nodes
let workbenchEl = null;
let mapColEl = null;
let mapStageEl = null;
let editToolbarEl = null;
let floatingSheetEl = null;
let editorialWrapEl = null;
let readerWrapEl = null;
let mapEngine = null;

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

function resetSandboxState() {
  clearTimeout(toastTimer);
  authorized = false;
  concealed = true;
  accessToken = '';
  basemap = null;
  basemapSha = '';
  editableState = null;
  stateSha = '';
  docsData = null;
  docsSha = '';
  undoStack = [];
  dirtyCount = 0;
  docTitleIndex = new Map();
  mapEngine = null;
  workbenchEl = null;
  bar.hidden = true;
  if (topicNav) topicNav.hidden = true;
  view.hidden = true;
  loading.textContent = '加载中';
  loading.hidden = false;
  feedback.replaceChildren();
  view.replaceChildren();
}

function currentWorld() {
  return editableState?.world || null;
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
  });
  if (undoStack.length > MAX_UNDO) undoStack.shift();
  dirtyCount += 1;
  renderEditToolbar();
}

function performUndo() {
  if (undoStack.length === 0 || isSaving) return;
  const snap = undoStack.pop();
  editableState = snap.state;
  selected = snap.selected;
  dirtyCount = Math.max(0, dirtyCount - 1);
  ensurePaintRegionValid();
  syncUI();
  showToast('已撤销上一步修改');
}

function updateTopBar({ instantScroll = false } = {}) {
  const isMap = activeTab === 'map';
  editToggleBtn.hidden = !isMap;
  editToggleBtn.classList.toggle('active', editEnabled && isMap);
  editToggleBtn.setAttribute('aria-pressed', editEnabled && isMap ? 'true' : 'false');
  editToggleBtn.textContent = editEnabled ? '完成' : '编辑';

  document.title = TAB_TITLES[activeTab] || '架空东亚 · Sandbox';

  if (topicNav) {
    let activeBtn = null;
    for (const btn of topicNav.querySelectorAll('[data-view]')) {
      const active = btn.dataset.view === activeTab;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-pressed', active ? 'true' : 'false');
      if (active) activeBtn = btn;
    }
    if (activeBtn) {
      const reduced = instantScroll || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
      activeBtn.scrollIntoView({
        behavior: reduced ? 'auto' : 'smooth',
        inline: 'center',
        block: 'nearest',
      });
    }
  }
}

function renderEditToolbar() {
  renderEditToolbarEl(editToolbarEl, {
    visible: editEnabled && activeTab === 'map',
    activeMode,
    undoCount: undoStack.length,
    dirtyCount,
    isSaving,
    onSelectMode: selectMode,
    onUndo: performUndo,
    onSave: handleSave,
  });
}

function ensureWorkbenchMounted() {
  if (workbenchEl && mapEngine) {
    if (!view.contains(workbenchEl)) {
      view.replaceChildren(workbenchEl);
    }
    return;
  }

  workbenchEl = el('div', 'sbx-workbench');
  mapColEl = el('div', 'sbx-map-col');
  mapStageEl = el('div', 'sbx-map-stage');
  editToolbarEl = el('div', 'sbx-edit-toolbar');
  editToolbarEl.hidden = true;
  floatingSheetEl = el('aside', 'sbx-floating-sheet');
  floatingSheetEl.hidden = true;

  mapColEl.append(mapStageEl);
  mapStageEl.append(editToolbarEl, floatingSheetEl);

  editorialWrapEl = el('section', 'sbx-inst-wrap');
  editorialWrapEl.hidden = true;
  readerWrapEl = el('section', 'sbx-reader-wrap');
  readerWrapEl.hidden = true;

  workbenchEl.append(mapColEl, editorialWrapEl, readerWrapEl);
  view.replaceChildren(workbenchEl);

  const canvasHost = el('div', 'sbx-map-canvas-host');
  mapStageEl.prepend(canvasHost);

  mapEngine = createMapEngine(canvasHost, {
    onSelectUnit: (unitId) => {
      selected = { type: 'unit', id: unitId };
      syncMapPanels();
    },
    onSelectMarker: (markerId) => {
      selected = { type: 'marker', id: markerId };
      syncMapPanels();
    },
    onSelectLine: (lineId) => {
      selected = { type: 'line', id: lineId };
      syncMapPanels();
    },
    onClearSelection: () => {
      if (selected) {
        selected = null;
        syncMapPanels();
      }
    },
    onTogglePolity: togglePolityFilter,
    onPaintUnit: (unitId, targetRegionId) => {
      worldOps.assignUnitToRegion(unitId, targetRegionId, { selectUnit: false });
    },
    onPlaceMarker: (lng, lat) => {
      worldOps.createMarkerAt(lng, lat);
    },
    onMoveMarker: (markerId, lng, lat) => {
      worldOps.moveMarkerTo(markerId, lng, lat);
    },
    onFinishDraw: (pts) => {
      worldOps.createLineFromPts(pts);
    },
    onCancelDraw: () => {
      selectMode('browse');
    },
  });
  mapEngine.setBasemap(basemap, { render: false });
}

function togglePolityFilter(polId) {
  if (!polId || filterPolityId === polId) {
    filterPolityId = '';
    mapEngine?.setPolityFilter('');
    mapEngine?.setPreset('global');
  } else {
    filterPolityId = polId;
    selected = null;
    mapEngine?.setPolityFilter(polId);
    mapEngine?.focusPolity(polId);
  }
  syncMapPanels();
}

const worldOps = createWorldMutations({
  getWorld: currentWorld,
  getBasemap: () => basemap,
  pushUndo: pushUndoSnapshot,
  setSelected: (next) => { selected = next; },
  clearSelectedIf: (type, id) => {
    if (selected?.type === type && selected.id === id) selected = null;
  },
  setPaintRegionId: (id) => { paintRegionId = id; },
  setBrowseMode: () => {
    activeMode = 'browse';
    mapEngine?.setMode('browse');
  },
  showToast,
  syncUI: () => syncUI(),
  syncMapPanels: () => syncMapPanels(),
});

function getPanelActions() {
  return {
    onClearSelection: () => {
      selected = null;
      syncMapPanels();
    },
    onExitPaintMode: () => {
      selectMode('browse');
    },
    onSelectPaintRegion: (rid) => {
      paintRegionId = rid;
      mapEngine?.setPaintRegion(rid);
      syncMapPanels();
    },
    onCreateRegion: worldOps.createRegion,
    onAssignUnit: (uid, rid) => worldOps.assignUnitToRegion(uid, rid, { selectUnit: true }),
    onUpdateMarker: worldOps.updateMarker,
    onDeleteMarker: worldOps.deleteMarker,
    onUpdateLine: worldOps.updateLine,
    onDeleteLine: worldOps.deleteLine,
    onFocusRegion: (regId) => {
      const reg = (currentWorld()?.regions || []).find((r) => r.id === regId);
      if (!reg) return;
      selected = { type: 'region', id: regId };
      mapEngine?.focusRegion(reg);
      syncMapPanels();
    },
  };
}

function locateOnMap({ preset, polityFilter = '', selection = null, focusFn = null }) {
  activeTab = 'map';
  filterPolityId = polityFilter;
  selected = selection;
  if (editEnabled) {
    editEnabled = false;
    activeMode = 'browse';
    mapEngine?.cancelDraw();
  }
  if (preset) mapEngine?.applyLayerPreset(preset, { silent: true });
  history.pushState(null, '', tabUrl('map'));
  syncUI({ onMapReady: () => focusFn?.(mapEngine) });
}

function syncMapPanels() {
  if (!mapEngine || activeTab !== 'map') return;
  const w = currentWorld();
  mapEngine.batchUpdate({
    world: w,
    polityFilter: filterPolityId,
    editEnabled,
    mode: activeMode,
    paintRegionId,
    selected,
  });

  renderMapFloatingSheet(floatingSheetEl, {
    basemap,
    world: w,
    mode: activeMode,
    editEnabled,
    selected,
    paintRegionId,
    actions: getPanelActions(),
  });
}

function openDocTab(docId) {
  activeDocId = docId || '2025-whitepaper';
  setTab('docs', { docId: activeDocId });
}

function locateEntity(list, id, preset, type, focusFn) {
  const item = (list || []).find((x) => x.id === id);
  if (item) locateOnMap({ preset, selection: { type, id }, focusFn: (eng) => focusFn(eng, item) });
}

function syncEditorial() {
  if (!editorialWrapEl) return;
  const world = currentWorld();
  if (ATLAS_TABS.has(activeTab)) {
    renderAtlasPageView(editorialWrapEl, {
      topic: activeTab,
      basemap,
      world,
      docsData,
      onLocateRegion: (id) => locateEntity(world?.regions, id, 'regions', 'region', (eng, r) => eng.focusRegion(r)),
      onLocateMarker: (id) => locateEntity(world?.markers, id, 'military', 'marker', (eng, m) => eng.focusLngLat(m.lng, m.lat, 320)),
      onLocateLine: (id) => locateEntity(world?.lines, id, 'corridors', 'line', (eng, l) => eng.focusLine(l)),
      onLocatePolity: (polId) => locateOnMap({ preset: 'regions', polityFilter: polId, focusFn: (eng) => eng.focusPolity(polId) }),
      onOpenMapCorridors: () => locateOnMap({ preset: 'corridors', focusFn: (eng) => eng.setPreset('global') }),
      onSwitchTopic: (topicId) => setTab(topicId),
      onOpenDoc: openDocTab,
    });
    return;
  }
  if (INST_TABS.has(activeTab)) {
    renderInstitutionsView(editorialWrapEl, { topic: activeTab, docsData, onOpenDoc: openDocTab });
  }
}

function selectDocInline(docId) {
  activeDocId = docId;
  history.replaceState(null, '', tabUrl('docs', docId));
  syncReader();
}

function syncReader() {
  if (!readerWrapEl || activeTab !== 'docs') return;
  renderReaderView(readerWrapEl, {
    docsData,
    docId: activeDocId,
    resolveDoc: (target) => docTitleIndex.get(String(target || '').trim()) || null,
    onSelectDoc: selectDocInline,
    onNavigateDoc: (_worldUnused, targetDoc) => {
      const doc = targetDoc || _worldUnused?.doc;
      if (doc) selectDocInline(doc.id);
    },
  });
}

function syncUI({ instantScroll = false, onMapReady = null } = {}) {
  if (concealed || !authorized || !basemap || !editableState) return;
  loading.hidden = true;
  bar.hidden = false;
  if (topicNav) topicNav.hidden = false;
  view.hidden = false;
  feedback.replaceChildren();
  updateTopBar({ instantScroll });

  view.className = 'sandbox-main is-workbench';
  ensureWorkbenchMounted();

  const isMap = activeTab === 'map';
  const isEditorial = ATLAS_TABS.has(activeTab) || INST_TABS.has(activeTab);
  workbenchEl.dataset.worldTab = activeTab;

  mapColEl.hidden = !isMap;
  editorialWrapEl.hidden = !isEditorial;
  readerWrapEl.hidden = activeTab !== 'docs';

  renderEditToolbar();
  syncMapPanels();
  syncEditorial();
  syncReader();
  if (isMap) {
    requestAnimationFrame(() => {
      if (!concealed && mapEngine && activeTab === 'map') {
        mapEngine.refreshLayout({ immediate: true });
        onMapReady?.();
      }
    });
  }
}

function setTab(nextTab, { docId = '', push = true } = {}) {
  const cleanTab = normalizeTab(nextTab);
  const changed = cleanTab !== activeTab;
  activeTab = cleanTab;
  if (docId) activeDocId = docId;

  if (cleanTab !== 'map' && editEnabled) {
    editEnabled = false;
    activeMode = 'browse';
    mapEngine?.cancelDraw();
  }

  if (changed && cleanTab === 'map') {
    selected = null;
    filterPolityId = '';
    mapEngine?.setPolityFilter('');
  }

  if (push) {
    history.pushState(null, '', tabUrl(cleanTab, cleanTab === 'docs' ? activeDocId : ''));
  }
  syncUI();
}

function selectMode(nextMode) {
  activeMode = nextMode;
  if (nextMode !== 'browse') {
    selected = null;
  }
  if (nextMode === 'paint') {
    ensurePaintRegionValid();
  }
  renderEditToolbar();
  syncMapPanels();
}

async function handleSave() {
  if (!accessToken || isSaving || dirtyCount === 0 || !editableState) return;
  isSaving = true;
  renderEditToolbar();
  bootCtx?.setRefreshState('syncing', '正在保存地图状态至私有数据仓…');
  try {
    const res = await saveEditableState(editableState, stateSha, accessToken, {
      signal: bootCtx?.getSignal(),
    });
    if (concealed) return;
    stateSha = res.sha || stateSha;
    editableState = res.state;
    dirtyCount = 0;
    undoStack = [];
    bootCtx?.setRefreshState('ok', 'Sandbox 已同步 · 点击刷新');
    showToast(res.skipped ? '内容无变化，无需提交' : '已保存并提交至私有数据仓', 'success');
  } catch (err) {
    if (concealed || err?.name === 'AbortError') return;
    bootCtx?.setRefreshState('error', '保存失败');
    showToast(err?.message || '保存失败，请检查网络或令牌权限', 'error');
  } finally {
    isSaving = false;
    renderEditToolbar();
  }
}

async function fetchAllWithTokenRetry(signal, force) {
  let res = await fetchAllData(accessToken, { signal, force });
  if (concealed || !authorized) return null;
  if (res.bmRes.status === 'auth-error' || res.stRes.status === 'auth-error') {
    const freshToken = await reloadTokenFromSession(signal);
    if (freshToken && freshToken !== accessToken) {
      accessToken = freshToken;
      res = await fetchAllData(accessToken, { signal, force });
      if (concealed || !authorized) return null;
    }
  }
  return res;
}

async function refreshFromRemoteQuietly() {
  try {
    const res = await fetchAllWithTokenRetry(bootCtx?.getSignal(), false);
    if (!res) return;
    const { bmRes, stRes, docRes } = res;
    if (bmRes.status === 'auth-error' || stRes.status === 'auth-error') {
      bootCtx?.setRefreshState('error', '令牌无效或已过期，点击重试');
      return;
    }

    let needsMapRefresh = false;
    let needsPanelsRefresh = false;
    if (bmRes.status === 'ready' && bmRes.data && (bmRes.sha !== basemapSha || !bmRes.fromCache)) {
      basemap = bmRes.data;
      basemapSha = bmRes.sha || basemapSha;
      mapEngine?.setBasemap(basemap, { render: false });
      needsMapRefresh = true;
    }
    if (stRes.status === 'ready' && stRes.data && (stRes.sha !== stateSha || !stRes.fromCache)) {
      if (dirtyCount === 0) {
        editableState = stRes.data;
        stateSha = stRes.sha || stateSha;
        ensurePaintRegionValid();
        needsMapRefresh = true;
      } else if (stRes.sha && stRes.sha !== stateSha) {
        showToast('远端地图状态有更新，保存前请注意版本冲突');
      }
    }
    if (docRes.status === 'ready' && docRes.data && (!docsData || docRes.sha !== docsSha || !docRes.fromCache)) {
      docsData = docRes.data;
      docsSha = docRes.sha || docsSha;
      docTitleIndex = buildDocIndex(docsData);
      needsPanelsRefresh = true;
    }

    if (needsMapRefresh) syncUI();
    else if (needsPanelsRefresh) { syncMapPanels(); syncEditorial(); syncReader(); }

    if (bmRes.stale || stRes.stale) bootCtx?.setRefreshState('idle', '离线缓存 · 点击检查更新');
    else if (bmRes.status === 'ready' && stRes.status === 'ready') bootCtx?.setRefreshState('ok', 'Sandbox 已同步 · 点击刷新');
    else bootCtx?.setRefreshState('idle', '部分缓存 · 点击重试同步');
  } catch (err) {
    if (!concealed && err?.name !== 'AbortError') bootCtx?.setRefreshState('idle', '离线缓存 · 点击检查更新');
  }
}

async function refreshFromRemote() {
  if (!accessToken) { location.reload(); return; }
  if (dirtyCount > 0 && !confirm(`当前有 ${dirtyCount} 项未保存的地图修改，强制刷新将丢失本地未保存改动。确定刷新吗？`)) return;
  bootCtx?.setRefreshState('syncing', '正在同步最新沙盒数据…');
  try {
    const res = await fetchAllWithTokenRetry(bootCtx?.getSignal(), true);
    if (!res) return;
    const { bmRes, stRes, docRes } = res;
    if (bmRes.status === 'ready' && stRes.status === 'ready') {
      basemap = bmRes.data;
      basemapSha = bmRes.sha || '';
      editableState = stRes.data;
      stateSha = stRes.sha || '';
      if (docRes.status === 'ready') {
        docsData = docRes.data;
        docsSha = docRes.sha || '';
        docTitleIndex = buildDocIndex(docsData);
      }
      undoStack = [];
      dirtyCount = 0;
      selected = null;
      ensurePaintRegionValid();
      mapEngine?.setBasemap(basemap, { render: false });
      bootCtx?.setRefreshState('ok', 'Sandbox 已同步 · 点击刷新');
      syncUI();
      showToast('已同步最新沙盒数据', 'success');
      return;
    }
    bootCtx?.setRefreshState('error', '同步失败（点击重试）');
    if (bmRes.status === 'auth-error' || stRes.status === 'auth-error') {
      bootCtx?.fail('GitHub 令牌无效或已过期。请前往「系统设置 → 数据同步」更新令牌。', {
        linkHref: '/settings/?tab=sync',
        linkText: '前往系统设置更新令牌',
      });
    } else {
      showToast('刷新失败，请检查网络后重试', 'error');
    }
  } catch (err) {
    if (concealed || err?.name === 'AbortError') return;
    bootCtx?.setRefreshState('error', '同步失败（点击重试）');
    showToast(err?.message || '同步失败', 'error');
  }
}

barBrand?.addEventListener('click', (event) => {
  event.preventDefault();
  selected = null;
  filterPolityId = '';
  mapEngine?.applyLayerPreset('regions', { silent: true });
  mapEngine?.setPreset('global');
  setTab('map');
});
refreshBtn?.addEventListener('click', refreshFromRemote);

topicNav?.addEventListener('click', (event) => {
  const btn = event.target.closest?.('[data-view]');
  if (btn) setTab(btn.dataset.view);
});

editToggleBtn?.addEventListener('click', () => {
  if (activeTab !== 'map') return;
  editEnabled = !editEnabled;
  if (!editEnabled) {
    activeMode = 'browse';
    mapEngine?.cancelDraw();
  }
  syncUI();
});

window.addEventListener('popstate', () => {
  if (!authorized || concealed) return;
  const route = parseRouteFromLocation();
  const changed = route.tab !== activeTab;
  activeTab = route.tab;
  if (route.doc) activeDocId = route.doc;
  if (activeTab !== 'map') {
    editEnabled = false;
    activeMode = 'browse';
  } else if (changed) {
    filterPolityId = '';
    mapEngine?.setPolityFilter('');
  }
  selected = null;
  syncUI();
});

window.addEventListener('keydown', (event) => {
  if (!authorized || concealed) return;
  const tag = event.target?.tagName;
  const isEditingInput = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'z' && !event.shiftKey && !isEditingInput) {
    if (editEnabled && activeTab === 'map') {
      event.preventDefault();
      performUndo();
    }
  } else if (event.key === 'Escape') {
    mapEngine?.closePopovers();
    if (activeMode === 'draw') {
      mapEngine?.cancelDraw();
      selectMode('browse');
    } else if (selected) {
      selected = null;
      syncMapPanels();
    }
  }
});

window.addEventListener('beforeunload', (event) => {
  if (dirtyCount > 0 && authorized && !concealed) {
    event.preventDefault();
    event.returnValue = '';
  }
});

function applyLoadedBundle({ bm, bmSha = '', st, stSha = '', docs = null, dSha = '' }) {
  basemap = bm;
  basemapSha = bmSha;
  editableState = st;
  stateSha = stSha;
  if (docs) {
    docsData = docs;
    docsSha = dSha;
    docTitleIndex = buildDocIndex(docs);
  }
}

function mountAndReveal() {
  authorized = true;
  const route = parseRouteFromLocation();
  activeTab = route.tab;
  if (route.doc) activeDocId = route.doc;
  ensurePaintRegionValid();
  ensureWorkbenchMounted();
  mapEngine.applyLayerPreset('regions', { silent: true });
  syncUI({ instantScroll: true });
}

bootModule({
  route: 'sandbox',
  els: { bar, view, loading, feedback, refreshBtn, lockBtn, extraHide: topicNav },
  loadToken: false,
  onConceal: resetSandboxState,
  onSession: (session) => deriveWriteTokenKey(session.rawKey),
  onReady: async (ctx) => {
    bootCtx = ctx;
    concealed = false;
    const { extra: tokenKey, signal, setRefreshState, fail, isConcealed } = ctx;
    const syncLink = { linkHref: '/settings/?tab=sync', linkText: '前往系统设置更新令牌' };
    try {
      const cached = await readCachedAll();
      if (isConcealed()) return;
      if (cached.basemap && cached.state) {
        applyLoadedBundle({ bm: cached.basemap, bmSha: cached.basemapSha, st: cached.state, stSha: cached.stateSha, docs: cached.docs, dSha: cached.docsSha });
        mountAndReveal();
        setRefreshState('syncing', '正在后台检查更新…');
        loadSharedWriteToken(tokenKey, { signal }).then((access) => {
          if (isConcealed() || !authorized) return;
          accessToken = access?.token || '';
          if (!accessToken) { setRefreshState('idle', '未配置回写令牌 · 仅离线缓存'); return; }
          refreshFromRemoteQuietly();
        }).catch(() => {
          if (!isConcealed() && authorized) setRefreshState('idle', '离线缓存 · 点击检查更新');
        });
        return;
      }

      const access = await loadSharedWriteToken(tokenKey, { signal });
      if (isConcealed()) return;
      accessToken = access.token || '';
      if (!accessToken) {
        fail('尚未配置数据访问令牌。请前往「系统设置 → 数据同步」保存具备 meta_private 读写权限的 GitHub PAT。', { linkHref: '/settings/?tab=sync', linkText: '前往系统设置配置令牌' });
        return;
      }

      loading.textContent = '正在加载东亚地图与世界数据…';
      const docPromise = loadDocsData(accessToken, { signal }).catch(() => ({ status: 'network-error' }));
      const [bmRes, stRes] = await Promise.all([loadBasemap(accessToken, { signal }), loadEditableState(accessToken, { signal })]);
      if (isConcealed()) return;
      if (bmRes.status === 'auth-error' || stRes.status === 'auth-error') { fail('GitHub 令牌无效、已过期或缺少私有数据仓读写权限。请前往「系统设置 → 数据同步」更新令牌。', syncLink); return; }
      if (bmRes.status === 'not-found' || stRes.status === 'not-found') { fail('私有数据仓中缺少 Sandbox 底图或状态文件，请先生成并推送数据。'); return; }
      if (bmRes.status !== 'ready' || stRes.status !== 'ready') { fail('暂时无法读取 Sandbox 地图与状态数据，请检查网络后刷新重试。'); return; }

      applyLoadedBundle({ bm: bmRes.data, bmSha: bmRes.sha || '', st: stRes.data, stSha: stRes.sha || '' });
      mountAndReveal();
      setRefreshState('ok', 'Sandbox 已同步 · 点击刷新');
      docPromise.then((docRes) => {
        if (isConcealed() || !authorized || docRes?.status !== 'ready' || !docRes.data) return;
        docsData = docRes.data;
        docsSha = docRes.sha || '';
        docTitleIndex = buildDocIndex(docsData);
        syncMapPanels();
        syncEditorial();
        syncReader();
      });
    } catch (err) {
      if (!isConcealed() && err?.name !== 'AbortError') fail('暂时无法验证私人档案或解析 Sandbox 数据，请刷新后重试。');
    }
  },
});

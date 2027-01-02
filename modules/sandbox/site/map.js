import { el as htmlEl, svgEl } from '/frame/dom.js?v=45';
import { buildLinePath, markerShape, projectLngLat, unprojectXY } from './map-geo.js?v=45';
import { createMapHud, VIEW_PRESETS } from './map-hud.js?v=45';
import { attachMapInteractions } from './map-interact.js?v=45';
import { MAP_LAYER_PRESETS } from './routes.js?v=45';

const CORE_MARKER_KINDS = new Set(['capital', 'municipality', 'joint', 'fortress', 'city', 'event']);

export function createMapEngine(stageEl, callbacks) {
  let basemap = null;
  let world = null;
  let filterPolityId = '';
  let mode = 'browse';
  let editEnabled = false;
  let softFill = false;
  let activePresetKey = 'regions';
  let selected = null;
  let paintRegionId = '';

  const layers = {
    fill: MAP_LAYER_PRESETS.regions.fill,
    daoBorders: MAP_LAYER_PRESETS.regions.daoBorders,
    rivers: MAP_LAYER_PRESETS.regions.rivers,
    capitals: MAP_LAYER_PRESETS.regions.capitals,
    lines: MAP_LAYER_PRESETS.regions.lines,
    alliances: MAP_LAYER_PRESETS.regions.alliances,
    allBases: MAP_LAYER_PRESETS.regions.allBases,
    mountains: MAP_LAYER_PRESETS.regions.mountains,
    modernProvinces: MAP_LAYER_PRESETS.regions.modernProvinces,
  };

  let vb = { x: 0, y: 0, w: 1400, h: 920 };
  let animRaf = 0;
  let drawPts = [];

  stageEl.replaceChildren();
  const svg = svgEl('svg', {
    class: 'sbx-map-svg',
    viewBox: '0 0 1400 920',
    preserveAspectRatio: 'xMidYMid meet',
    role: 'application',
    'aria-label': '东亚历史与制度推演交互地图',
  });

  const bgRect = svgEl('rect', { class: 'sbx-map-sea', x: -600, y: -600, width: 2600, height: 2120 });
  const graticuleLayer = svgEl('g', { class: 'sbx-layer-graticule' });
  const countryLayer = svgEl('g', { class: 'sbx-layer-countries' });
  const unitLayer = svgEl('g', { class: 'sbx-layer-units' });
  const provLayer = svgEl('g', { class: 'sbx-layer-provinces' });
  const riverLayer = svgEl('g', { class: 'sbx-layer-rivers' });
  const mountainLayer = svgEl('g', { class: 'sbx-layer-mountains' });
  const lineLayer = svgEl('g', { class: 'sbx-layer-lines' });
  const drawLayer = svgEl('g', { class: 'sbx-layer-draw' });
  const labelLayer = svgEl('g', { class: 'sbx-layer-labels' });
  const markerLayer = svgEl('g', { class: 'sbx-layer-markers' });

  svg.append(
    bgRect, graticuleLayer, countryLayer, unitLayer, provLayer,
    riverLayer, mountainLayer, lineLayer, drawLayer, labelLayer, markerLayer,
  );

  function detectMatchingPreset() {
    for (const [key, spec] of Object.entries(MAP_LAYER_PRESETS)) {
      if (Boolean(spec.softFill) !== softFill) continue;
      if (Object.keys(layers).every((k) => Boolean(spec[k]) === Boolean(layers[k]))) return key;
    }
    return '';
  }

  function applyLayerPreset(presetOrKey, { silent = false } = {}) {
    const key = typeof presetOrKey === 'string' ? presetOrKey : '';
    const preset = key ? MAP_LAYER_PRESETS[key] : presetOrKey;
    if (!preset) return;
    for (const k of Object.keys(layers)) {
      if (Object.hasOwn(preset, k)) layers[k] = Boolean(preset[k]);
    }
    if (Object.hasOwn(preset, 'softFill')) softFill = Boolean(preset.softFill);
    activePresetKey = key || detectMatchingPreset();
    syncPresetState(activePresetKey);
    if (!silent) renderAll();
  }

  const {
    zoomDock, zoomInBtn, zoomOutBtn, zoomResetBtn, hudTl, coordBadge,
    layerWrap, layerInputs, closeLayerPopover, syncPresetState, setEditMode,
    legendBox, legendList, drawHud, drawUndoBtn, drawFinishBtn, drawCancelBtn,
  } = createMapHud(layers, {
    onToggleLayer: (key, checked) => {
      layers[key] = checked;
      activePresetKey = detectMatchingPreset();
      syncPresetState(activePresetKey);
      renderAll();
    },
    onSelectViewPreset: (key) => setPreset(key),
    onSelectLayerPreset: (key) => applyLayerPreset(key),
    onToggleEdit: () => callbacks.onToggleEdit?.(),
  });

  stageEl.append(svg, zoomDock, hudTl, layerWrap, legendBox, drawHud);

  const unitPathMap = new Map();
  let unitRegionIndex = new Map();

  const project = (lng, lat) => projectLngLat(basemap.projection, lng, lat);
  const unproject = (x, y) => unprojectXY(basemap.projection, x, y);

  function clientToSvg(clientX, clientY) {
    const rect = svg.getBoundingClientRect();
    if (!rect.width || !rect.height) return [vb.x + vb.w / 2, vb.y + vb.h / 2];
    const scale = Math.min(rect.width / vb.w, rect.height / vb.h);
    const offsetX = rect.left + (rect.width - vb.w * scale) / 2;
    const offsetY = rect.top + (rect.height - vb.h * scale) / 2;
    return [vb.x + (clientX - offsetX) / scale, vb.y + (clientY - offsetY) / scale];
  }

  function clampViewBox(next) {
    const maxW = basemap ? basemap.projection.width : 1400;
    const maxH = basemap ? basemap.projection.height : 920;
    const w = Math.max(80, Math.min(maxW * 1.15, next.w));
    const h = (w * maxH) / maxW;
    return {
      x: Math.max(-maxW * 0.2, Math.min(maxW * 1.2 - w, next.x)),
      y: Math.max(-maxH * 0.2, Math.min(maxH * 1.2 - h, next.y)),
      w,
      h,
    };
  }

  function cancelAnim() {
    if (animRaf) { cancelAnimationFrame(animRaf); animRaf = 0; }
  }

  function applyViewBox() {
    svg.setAttribute('viewBox', `${vb.x.toFixed(2)} ${vb.y.toFixed(2)} ${vb.w.toFixed(2)} ${vb.h.toFixed(2)}`);
    const baseW = basemap ? basemap.projection.width : 1400;
    const zoomFactor = baseW / vb.w;

    const markerScale = Math.max(0.28, Math.min(1.0, 1 / Math.pow(zoomFactor, 0.65)));
    for (const m of markerLayer.children) {
      if (m.dataset.x && m.dataset.y) {
        m.setAttribute('transform', `translate(${m.dataset.x}, ${m.dataset.y}) scale(${markerScale.toFixed(3)})`);
      }
    }

    const labelScale = Math.max(0.32, Math.min(1.0, 1 / Math.pow(zoomFactor, 0.62)));
    for (const lb of labelLayer.children) {
      if (lb.dataset.x && lb.dataset.y) {
        lb.setAttribute('transform', `translate(${lb.dataset.x}, ${lb.dataset.y}) scale(${labelScale.toFixed(3)})`);
      }
    }

    unitLayer.style.strokeWidth = `${Math.max(0.18, 0.55 / Math.pow(zoomFactor, 0.55)).toFixed(2)}px`;
    lineLayer.style.setProperty('--sbx-line-scale', Math.max(0.55, Math.min(1.05, 1 / Math.pow(zoomFactor, 0.45))).toFixed(2));
  }

  function animateToViewBox(targetVb, duration = 320) {
    cancelAnim();
    const clamped = clampViewBox(targetVb);
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches || duration <= 0) {
      vb = clamped;
      applyViewBox();
      return;
    }
    const start = { ...vb };
    const t0 = performance.now();
    const step = (now) => {
      const p = Math.min(1, (now - t0) / duration);
      const ease = 1 - Math.pow(1 - p, 3);
      vb = {
        x: start.x + (clamped.x - start.x) * ease,
        y: start.y + (clamped.y - start.y) * ease,
        w: start.w + (clamped.w - start.w) * ease,
        h: start.h + (clamped.h - start.h) * ease,
      };
      applyViewBox();
      animRaf = p < 1 ? requestAnimationFrame(step) : 0;
    };
    animRaf = requestAnimationFrame(step);
  }

  function zoomAt(factor, centerX, centerY) {
    cancelAnim();
    const nextW = vb.w * factor;
    const nextH = vb.h * factor;
    const rx = (centerX - vb.x) / vb.w;
    const ry = (centerY - vb.y) / vb.h;
    vb = clampViewBox({ x: centerX - rx * nextW, y: centerY - ry * nextH, w: nextW, h: nextH });
    applyViewBox();
  }

  function fitSvgRect(x0, y0, x1, y1, minSpan = 240, pad = 1.35) {
    if (!basemap) return;
    const p = basemap.projection;
    const aspect = p.width / p.height;
    let w = Math.max(minSpan, (x1 - x0) * pad);
    let h = w / aspect;
    const rh = Math.max(minSpan / aspect, (y1 - y0) * pad);
    if (h < rh) { h = rh; w = h * aspect; }
    animateToViewBox({ x: (x0 + x1) / 2 - w / 2, y: (y0 + y1) / 2 - h / 2, w, h });
  }

  function setPreset(presetKey) {
    if (!basemap) return;
    const p = basemap.projection;
    const spec = VIEW_PRESETS[presetKey];
    if (!spec || !spec.rect) {
      animateToViewBox({ x: 0, y: 0, w: p.width, h: p.height });
      return;
    }
    const [minLng, minLat, maxLng, maxLat] = spec.rect;
    const [x0, y1] = project(minLng, minLat);
    const [x1, y0] = project(maxLng, maxLat);
    fitSvgRect(x0, y0, x1, y1, 180, 1.04);
  }

  function focusLngLat(lng, lat, targetSpan = 340) {
    if (!basemap) return;
    const [px, py] = project(lng, lat);
    const p = basemap.projection;
    const w = Math.min(vb.w, targetSpan);
    const h = (w * p.height) / p.width;
    animateToViewBox({ x: px - w / 2, y: py - h / 2, w, h });
  }

  function focusRegion(region) {
    if (!basemap || !region) return;
    const unitMap = new Map((basemap.units || []).map((u) => [u.id, u]));
    const pts = (region.unitIds || []).map((uid) => unitMap.get(uid)).filter((u) => u && typeof u.cx === 'number' && typeof u.cy === 'number').map((u) => [u.cx, u.cy]);
    if (pts.length > 0) {
      const xs = pts.map((p) => p[0]);
      const ys = pts.map((p) => p[1]);
      fitSvgRect(Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys), 260, 1.55);
      return;
    }
    if (typeof region.lng === 'number' && typeof region.lat === 'number') focusLngLat(region.lng, region.lat, 380);
  }

  function focusLine(line) {
    if (!basemap || !line?.pts?.length) return;
    const pts = line.pts.map(([lng, lat]) => project(lng, lat));
    const xs = pts.map((p) => p[0]);
    const ys = pts.map((p) => p[1]);
    fitSvgRect(Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys), 260, 1.45);
  }

  function focusPolity(polityId) {
    if (!basemap || !world) return;
    if (!polityId) { setPreset('global'); return; }
    const unitMap = new Map((basemap.units || []).map((u) => [u.id, u]));
    const pts = [];
    for (const reg of world.regions || []) {
      if (reg.polity !== polityId) continue;
      for (const uid of reg.unitIds || []) {
        const u = unitMap.get(uid);
        if (u && typeof u.cx === 'number' && typeof u.cy === 'number') pts.push([u.cx, u.cy]);
      }
    }
    if (pts.length > 0) {
      const xs = pts.map((p) => p[0]);
      const ys = pts.map((p) => p[1]);
      fitSvgRect(Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys), 280, 1.32);
    }
  }

  function buildStaticBasemap() {
    if (!basemap) return;
    const [minLng, minLat, maxLng, maxLat] = basemap.projection.bbox;

    graticuleLayer.replaceChildren();
    for (let lng = Math.ceil(minLng / 10) * 10; lng <= maxLng; lng += 10) {
      const [x1, y1] = project(lng, minLat);
      const [x2, y2] = project(lng, maxLat);
      graticuleLayer.append(svgEl('line', { class: 'sbx-grat', x1: x1.toFixed(1), y1: y1.toFixed(1), x2: x2.toFixed(1), y2: y2.toFixed(1) }));
    }
    for (let lat = Math.ceil(minLat / 10) * 10; lat <= maxLat; lat += 10) {
      const [x1, y1] = project(minLng, lat);
      const [x2, y2] = project(maxLng, lat);
      graticuleLayer.append(svgEl('line', { class: 'sbx-grat', x1: x1.toFixed(1), y1: y1.toFixed(1), x2: x2.toFixed(1), y2: y2.toFixed(1) }));
    }

    countryLayer.replaceChildren();
    for (const c of basemap.countries || []) {
      countryLayer.append(svgEl('path', { class: 'sbx-country', d: c.d, 'data-country': c.id }));
    }

    unitLayer.replaceChildren();
    unitPathMap.clear();
    for (const u of basemap.units || []) {
      const path = svgEl('path', { class: 'sbx-unit', d: u.d, 'data-unit-id': u.id });
      path.append(svgEl('title', {}, `${u.name}${u.parent && u.parent !== u.name ? ` · ${u.parent}` : ''}`));
      unitLayer.append(path);
      unitPathMap.set(u.id, path);
    }

    provLayer.replaceChildren();
    for (const pv of basemap.provinceOutlines || []) provLayer.append(svgEl('path', { class: 'sbx-prov-outline', d: pv.d }));

    riverLayer.replaceChildren();
    for (const rv of basemap.rivers || []) {
      const path = svgEl('path', { class: 'sbx-river', d: rv.d });
      path.append(svgEl('title', {}, rv.name));
      riverLayer.append(path);
    }

    mountainLayer.replaceChildren();
    for (const mt of basemap.mountains || []) {
      const pts = (mt.pts || []).map(([lng, lat]) => project(lng, lat));
      if (pts.length === 0) continue;
      const mid = pts[Math.floor(pts.length / 2)];
      let angle = 0;
      if (pts.length >= 2) {
        angle = Math.atan2(pts.at(-1)[1] - pts[0][1], pts.at(-1)[0] - pts[0][0]) * (180 / Math.PI);
        if (angle > 90) angle -= 180;
        if (angle < -90) angle += 180;
        angle = Math.max(-38, Math.min(38, angle));
      }
      const labelText = mt.name.length <= 4 ? mt.name.split('').join(' ') : mt.name;
      mountainLayer.append(svgEl('text', {
        class: 'sbx-mountain-label',
        x: mid[0].toFixed(1),
        y: mid[1].toFixed(1),
        transform: `rotate(${angle.toFixed(1)} ${mid[0].toFixed(1)} ${mid[1].toFixed(1)})`,
      }, labelText));
    }
  }

  function renderTerritoryColors() {
    if (!basemap || !world) return;
    unitRegionIndex = new Map();
    for (const reg of world.regions || []) {
      for (const uid of reg.unitIds || []) unitRegionIndex.set(uid, reg);
    }
    const polMap = new Map((world.polities || []).map((p) => [p.id, p]));
    const selectedRegionId = selected?.type === 'region' ? selected.id : '';

    for (const u of basemap.units || []) {
      const path = unitPathMap.get(u.id);
      if (!path) continue;
      const reg = unitRegionIndex.get(u.id);
      const isSelected = (selected?.type === 'unit' && selected.id === u.id) || (selectedRegionId && reg?.id === selectedRegionId);
      path.classList.toggle('is-selected', Boolean(isSelected));

      if (!layers.fill) {
        path.setAttribute('fill', 'var(--surface)');
        path.setAttribute('fill-opacity', '1');
        path.setAttribute('stroke', isSelected ? 'var(--heading)' : (layers.daoBorders ? 'var(--border-strong)' : 'var(--border)'));
        path.setAttribute('stroke-opacity', isSelected ? '1' : '0.6');
        continue;
      }
      if (!reg) {
        path.setAttribute('fill', 'var(--surface-muted)');
        path.setAttribute('fill-opacity', filterPolityId ? '0.35' : '1');
        path.setAttribute('stroke', isSelected ? 'var(--heading)' : 'var(--border-strong)');
        path.setAttribute('stroke-opacity', isSelected ? '1' : '0.45');
        continue;
      }
      const pol = polMap.get(reg.polity);
      const fill = reg.color || pol?.color || '#cbd5e1';
      const isDimmed = Boolean(filterPolityId && reg.polity !== filterPolityId && !isSelected);
      path.setAttribute('fill', fill);
      path.setAttribute('fill-opacity', isDimmed ? (softFill ? '0.14' : '0.22') : (softFill ? '0.42' : '0.84'));
      if (isSelected) {
        path.setAttribute('stroke', 'var(--heading)');
        path.setAttribute('stroke-opacity', '1');
      } else if (layers.daoBorders) {
        path.setAttribute('stroke', pol?.color || '#475569');
        path.setAttribute('stroke-opacity', isDimmed ? '0.16' : '0.34');
      } else {
        path.setAttribute('stroke', fill);
        path.setAttribute('stroke-opacity', isDimmed ? '0.22' : '0.7');
      }
    }

    const activePolities = new Set((world.regions || []).map((r) => r.polity));
    legendList.replaceChildren();
    for (const pol of world.polities || []) {
      if (!activePolities.has(pol.id)) continue;
      const isActive = filterPolityId === pol.id;
      const row = htmlEl('button', `sbx-legend-item${isActive ? ' active' : ''}`);
      row.type = 'button';
      row.setAttribute('aria-pressed', isActive ? 'true' : 'false');
      const dot = htmlEl('span', 'sbx-legend-swatch');
      dot.style.backgroundColor = pol.color;
      row.append(dot, htmlEl('span', 'sbx-legend-name', pol.name));
      row.addEventListener('click', () => callbacks.onTogglePolity?.(pol.id));
      legendList.append(row);
    }
  }

  function renderLabels() {
    labelLayer.replaceChildren();
    if (!basemap || !world || !layers.daoBorders) return;
    const polMap = new Map((world.polities || []).map((p) => [p.id, p]));
    for (const reg of world.regions || []) {
      if (typeof reg.lng !== 'number' || typeof reg.lat !== 'number') continue;
      const [px, py] = project(reg.lng, reg.lat);
      const isDimmed = Boolean(filterPolityId && reg.polity !== filterPolityId);
      const g = svgEl('g', {
        class: `sbx-region-label${isDimmed ? ' is-dimmed' : ''}`,
        'data-x': px.toFixed(1),
        'data-y': py.toFixed(1),
        'data-region-id': reg.id,
      });
      g.append(svgEl('circle', { r: 2, cx: 0, cy: 0, fill: polMap.get(reg.polity)?.color || 'var(--heading)', stroke: 'var(--surface)', 'stroke-width': 0.8 }));
      g.append(svgEl('text', { x: 0, y: -5, class: 'sbx-region-label-text' }, reg.name));
      labelLayer.append(g);
    }
  }

  function renderLines() {
    lineLayer.replaceChildren();
    if (!basemap || !world) return;
    for (const ln of world.lines || []) {
      const isArc = ln.style === 'arc' || ln.kind === 'alliance';
      if ((isArc && !layers.alliances) || (!isArc && !layers.lines)) continue;
      const d = buildLinePath(ln, basemap.projection);
      if (!d) continue;
      const isSelected = selected?.type === 'line' && selected.id === ln.id;
      const color = ln.color || (ln.kind === 'defense' ? '#b45309' : isArc ? '#2563eb' : '#0f766e');
      const g = svgEl('g', { class: `sbx-line-group${isSelected ? ' is-selected' : ''}`, 'data-line-id': ln.id });
      g.append(
        svgEl('path', { class: 'sbx-line-hit', d }),
        svgEl('path', { class: `sbx-line-stroke${isArc ? ' is-arc' : ''}`, d, stroke: color, 'stroke-dasharray': isArc || ln.style === 'dashed' ? '6 4' : 'none' }),
        svgEl('title', {}, ln.name),
      );
      lineLayer.append(g);
    }
  }

  function renderMarkers() {
    markerLayer.replaceChildren();
    if (!basemap || !world) return;
    for (const mk of world.markers || []) {
      const isSelected = selected?.type === 'marker' && selected.id === mk.id;
      const isCore = CORE_MARKER_KINDS.has(mk.kind);
      if ((isCore && !layers.capitals && !isSelected) || (!isCore && !layers.allBases && !isSelected)) continue;
      const [px, py] = project(mk.lng, mk.lat);
      const g = svgEl('g', {
        class: `sbx-marker${isSelected ? ' is-selected' : ''}`,
        'data-marker-id': mk.id,
        'data-kind': mk.kind || 'city',
        'data-x': px.toFixed(1),
        'data-y': py.toFixed(1),
        tabindex: '0',
        role: 'button',
        'aria-label': mk.name,
      });
      g.append(svgEl('circle', { r: 12, fill: 'transparent', class: 'sbx-mk-hit' }));
      for (const shape of markerShape(mk.kind)) g.append(shape);
      if (mk.kind === 'capital' || mk.kind === 'municipality' || isSelected) {
        g.append(svgEl('text', { class: 'sbx-mk-label', x: 9, y: 3.5 }, String(mk.name || '').split('（')[0]));
      }
      g.append(svgEl('title', {}, `${mk.name}${mk.unit ? ` · ${mk.unit}` : ''}`));
      markerLayer.append(g);
    }
  }

  function renderDrawPreview() {
    drawLayer.replaceChildren();
    drawHud.hidden = mode !== 'draw';
    if (mode !== 'draw' || drawPts.length === 0) return;
    const projPts = drawPts.map(([lng, lat]) => project(lng, lat));
    if (projPts.length >= 2) {
      const d = `M${projPts[0][0].toFixed(1)},${projPts[0][1].toFixed(1)}` + projPts.slice(1).map(([x, y]) => `L${x.toFixed(1)},${y.toFixed(1)}`).join('');
      drawLayer.append(svgEl('path', { class: 'sbx-draw-preview', d }));
    }
    for (const [px, py] of projPts) {
      drawLayer.append(svgEl('circle', { cx: px.toFixed(1), cy: py.toFixed(1), r: 4, fill: 'var(--accent)', stroke: 'var(--surface)', 'stroke-width': 1.5 }));
    }
  }

  function applyLayerVisibility() {
    provLayer.style.display = layers.modernProvinces ? '' : 'none';
    riverLayer.style.display = layers.rivers ? '' : 'none';
    mountainLayer.style.display = layers.mountains ? '' : 'none';
    labelLayer.style.display = layers.daoBorders ? '' : 'none';
    for (const [key, cb] of layerInputs) cb.checked = Boolean(layers[key]);
  }

  function renderAll() {
    renderTerritoryColors();
    renderLabels();
    renderLines();
    renderMarkers();
    renderDrawPreview();
    applyLayerVisibility();
    applyViewBox();
  }

  function applyEditState(nextEditEnabled, nextMode, { render = true } = {}) {
    editEnabled = Boolean(nextEditEnabled);
    stageEl.dataset.edit = editEnabled ? 'on' : 'off';
    setEditMode(editEnabled);
    mode = editEnabled ? nextMode : 'browse';
    stageEl.dataset.mode = mode;
    if (!editEnabled || mode !== 'draw') drawPts = [];
    if (render) renderDrawPreview();
  }

  const { refreshLayout } = attachMapInteractions({
    svg, stageEl, coordBadge, zoomInBtn, zoomOutBtn, zoomResetBtn,
    drawUndoBtn, drawFinishBtn, drawCancelBtn, callbacks,
    getBasemap: () => basemap,
    getWorld: () => world,
    getEditEnabled: () => editEnabled,
    getMode: () => mode,
    getPaintRegionId: () => paintRegionId,
    getVb: () => vb,
    setVb: (next) => { vb = next; },
    getDrawPts: () => drawPts,
    setDrawPts: (next) => { drawPts = next; },
    clientToSvg, unproject, clampViewBox, cancelAnim, applyViewBox,
    zoomAt, setPreset, closeLayerPopover, renderMarkers, renderDrawPreview,
  });

  return {
    presets: VIEW_PRESETS,
    setBasemap(nextBasemap, { render = true } = {}) {
      basemap = nextBasemap;
      vb = { x: 0, y: 0, w: basemap.projection.width, h: basemap.projection.height };
      buildStaticBasemap();
      if (render) {
        renderAll();
        refreshLayout();
      }
    },
    batchUpdate({ world: nextWorld, polityFilter, editEnabled: nextEdit, mode: nextMode, paintRegionId: nextPaint, selected: nextSel }) {
      if (nextWorld !== undefined) world = nextWorld;
      if (polityFilter !== undefined) filterPolityId = polityFilter || '';
      if (nextPaint !== undefined) paintRegionId = nextPaint;
      if (nextSel !== undefined) selected = nextSel;
      if (nextEdit !== undefined || nextMode !== undefined) {
        applyEditState(nextEdit ?? editEnabled, nextMode ?? mode, { render: false });
      }
      renderAll();
    },
    applyLayerPreset,
    refreshLayout,
    setPolityFilter(nextPolityId) {
      filterPolityId = nextPolityId || '';
      renderTerritoryColors();
      renderLabels();
      applyViewBox();
    },
    setMode(nextMode) { applyEditState(editEnabled, nextMode); },
    setPaintRegion(regionId) { paintRegionId = regionId; },
    setPreset,
    focusLngLat,
    focusRegion,
    focusLine,
    focusPolity,
    cancelDraw() { drawPts = []; renderDrawPreview(); },
    closePopovers: closeLayerPopover,
  };
}

const SVG_NS = 'http://www.w3.org/2000/svg';
const RAD = Math.PI / 180;

const VIEW_PRESETS = {
  global: { label: '东亚全局', rect: null },
  huaxia: { label: '华夏核心', rect: [96.5, 19.0, 125.0, 42.5] },
  manchuria: { label: '满洲远东', rect: [115.0, 37.5, 146.5, 56.0] },
  west: { label: '西部青藏', rect: [73.0, 25.5, 107.5, 48.0] },
  southeast: { label: '东南台海', rect: [109.5, 18.0, 126.5, 34.0] },
};

function svgEl(tag, attrs = {}, text) {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v !== undefined && v !== null) node.setAttribute(k, String(v));
  }
  if (text !== undefined) node.textContent = text;
  return node;
}

function htmlEl(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function isVisibleInPhase(item, phases, activePhaseId) {
  if (!item.phaseMin && !item.phaseMax) return true;
  const idx = phases.findIndex((p) => p.id === activePhaseId);
  if (idx < 0) return true;
  const minIdx = item.phaseMin ? phases.findIndex((p) => p.id === item.phaseMin) : 0;
  const maxIdx = item.phaseMax ? phases.findIndex((p) => p.id === item.phaseMax) : phases.length - 1;
  return idx >= (minIdx < 0 ? 0 : minIdx) && idx <= (maxIdx < 0 ? phases.length - 1 : maxIdx);
}

export function resolvePhasePolity(world, region, phaseId) {
  const ov = world?.phaseOverrides?.[phaseId]?.regionPolity;
  if (ov && ov[region.id]) return ov[region.id];
  return region.polity;
}

export function createMapEngine(stageEl, callbacks) {
  let basemap = null;
  let world = null;
  let phaseId = '';
  let mode = 'browse'; // 'browse' | 'paint' | 'place' | 'draw'
  let selected = null; // { type: 'unit'|'marker'|'line', id }
  let paintRegionId = '';
  let layers = {
    territory: true,
    labels: true,
    rivers: true,
    mountains: true,
    lines: true,
    military: true,
    nodes: true,
    provinces: false,
  };

  let vb = { x: 0, y: 0, w: 1400, h: 920 };
  let drawPts = [];

  // DOM structure inside stageEl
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
    bgRect,
    graticuleLayer,
    countryLayer,
    unitLayer,
    provLayer,
    riverLayer,
    mountainLayer,
    lineLayer,
    drawLayer,
    labelLayer,
    markerLayer,
  );

  // Floating HUD controls
  const zoomDock = htmlEl('div', 'sbx-map-zoom-dock');
  const zoomInBtn = htmlEl('button', 'sbx-map-ctrl-btn', '+');
  zoomInBtn.type = 'button';
  zoomInBtn.title = '放大';
  zoomInBtn.setAttribute('aria-label', '放大地图');
  const zoomOutBtn = htmlEl('button', 'sbx-map-ctrl-btn', '−');
  zoomOutBtn.type = 'button';
  zoomOutBtn.title = '缩小';
  zoomOutBtn.setAttribute('aria-label', '缩小地图');
  const zoomResetBtn = htmlEl('button', 'sbx-map-ctrl-btn sbx-map-ctrl-reset', '全局');
  zoomResetBtn.type = 'button';
  zoomResetBtn.title = '重置为东亚全局视野';
  zoomResetBtn.setAttribute('aria-label', '重置为东亚全局视野');
  zoomDock.append(zoomInBtn, zoomOutBtn, zoomResetBtn);

  const coordBadge = htmlEl('div', 'sbx-map-coord', '111.00°E, 35.00°N');

  const legendBox = htmlEl('aside', 'sbx-map-legend');
  legendBox.setAttribute('aria-label', '政权图例');
  const legendHead = htmlEl('div', 'sbx-map-legend-head');
  const legendTitle = htmlEl('span', 'sbx-map-legend-title', '政权图例');
  const legendToggle = htmlEl('button', 'sbx-map-legend-toggle', '收起');
  legendToggle.type = 'button';
  legendToggle.setAttribute('aria-expanded', 'true');
  legendHead.append(legendTitle, legendToggle);
  const legendList = htmlEl('div', 'sbx-map-legend-list');
  legendBox.append(legendHead, legendList);

  legendToggle.addEventListener('click', () => {
    const collapsed = legendBox.classList.toggle('collapsed');
    legendToggle.textContent = collapsed ? '图例' : '收起';
    legendToggle.setAttribute('aria-expanded', collapsed ? 'false' : 'true');
  });

  // Draw mode floating action bar
  const drawHud = htmlEl('div', 'sbx-draw-hud');
  drawHud.hidden = true;
  const drawHint = htmlEl('span', 'sbx-draw-hint', '点击地图添加折线顶点（至少 2 点）');
  const drawUndoBtn = htmlEl('button', 'sbx-hud-btn', '退一点');
  drawUndoBtn.type = 'button';
  const drawFinishBtn = htmlEl('button', 'sbx-hud-btn sbx-hud-btn-primary', '完成线路');
  drawFinishBtn.type = 'button';
  const drawCancelBtn = htmlEl('button', 'sbx-hud-btn', '取消');
  drawCancelBtn.type = 'button';
  drawHud.append(drawHint, drawUndoBtn, drawFinishBtn, drawCancelBtn);

  stageEl.append(svg, zoomDock, coordBadge, legendBox, drawHud);

  // Cached SVG elements for fast incremental updates
  const unitPathMap = new Map();
  let unitRegionIndex = new Map();

  function project(lng, lat) {
    const p = basemap.projection;
    const clampedLat = Math.max(-85, Math.min(85, lat));
    const x = lng * RAD * p.scale + p.tx;
    const y = p.ty - Math.log(Math.tan(Math.PI / 4 + (clampedLat * RAD) / 2)) * p.scale;
    return [x, y];
  }

  function unproject(x, y) {
    const p = basemap.projection;
    const lng = (x - p.tx) / (RAD * p.scale);
    const my = (p.ty - y) / p.scale;
    const lat = (2 * Math.atan(Math.exp(my)) - Math.PI / 2) / RAD;
    return [lng, lat];
  }

  function clientToSvg(clientX, clientY) {
    const rect = svg.getBoundingClientRect();
    if (!rect.width || !rect.height) return [vb.x + vb.w / 2, vb.y + vb.h / 2];
    const scale = Math.min(rect.width / vb.w, rect.height / vb.h);
    const renderedW = vb.w * scale;
    const renderedH = vb.h * scale;
    const offsetX = rect.left + (rect.width - renderedW) / 2;
    const offsetY = rect.top + (rect.height - renderedH) / 2;
    return [
      vb.x + (clientX - offsetX) / scale,
      vb.y + (clientY - offsetY) / scale,
    ];
  }

  function clampViewBox(next) {
    const maxW = basemap ? basemap.projection.width : 1400;
    const maxH = basemap ? basemap.projection.height : 920;
    const minW = 80;
    const w = Math.max(minW, Math.min(maxW * 1.15, next.w));
    const h = (w * maxH) / maxW;
    const x = Math.max(-maxW * 0.2, Math.min(maxW * 1.2 - w, next.x));
    const y = Math.max(-maxH * 0.2, Math.min(maxH * 1.2 - h, next.y));
    return { x, y, w, h };
  }

  function applyViewBox() {
    svg.setAttribute('viewBox', `${vb.x.toFixed(2)} ${vb.y.toFixed(2)} ${vb.w.toFixed(2)} ${vb.h.toFixed(2)}`);
    const baseW = basemap ? basemap.projection.width : 1400;
    const zoomFactor = baseW / vb.w;
    const markerScale = Math.max(0.28, Math.min(1.0, 1 / Math.pow(zoomFactor, 0.65)));
    for (const m of markerLayer.children) {
      const mx = m.dataset.x;
      const my = m.dataset.y;
      if (mx && my) {
        m.setAttribute('transform', `translate(${mx}, ${my}) scale(${markerScale.toFixed(3)})`);
      }
    }
    const labelScale = Math.max(0.32, Math.min(1.0, 1 / Math.pow(zoomFactor, 0.6)));
    for (const lb of labelLayer.children) {
      const lx = lb.dataset.x;
      const ly = lb.dataset.y;
      if (lx && ly) {
        lb.setAttribute('transform', `translate(${lx}, ${ly}) scale(${labelScale.toFixed(3)})`);
      }
    }
    const unitStroke = Math.max(0.22, 0.65 / Math.pow(zoomFactor, 0.55));
    unitLayer.style.strokeWidth = `${unitStroke.toFixed(2)}px`;
  }

  function zoomAt(factor, centerX, centerY) {
    const nextW = vb.w * factor;
    const nextH = vb.h * factor;
    const rx = (centerX - vb.x) / vb.w;
    const ry = (centerY - vb.y) / vb.h;
    vb = clampViewBox({
      x: centerX - rx * nextW,
      y: centerY - ry * nextH,
      w: nextW,
      h: nextH,
    });
    applyViewBox();
  }

  function setPreset(presetKey) {
    if (!basemap) return;
    const p = basemap.projection;
    const spec = VIEW_PRESETS[presetKey];
    if (!spec || !spec.rect) {
      vb = { x: 0, y: 0, w: p.width, h: p.height };
      applyViewBox();
      return;
    }
    const [minLng, minLat, maxLng, maxLat] = spec.rect;
    const [x0, y1] = project(minLng, minLat);
    const [x1, y0] = project(maxLng, maxLat);
    const rw = Math.max(120, x1 - x0);
    const rh = Math.max(80, y1 - y0);
    const aspect = p.width / p.height;
    let w = rw;
    let h = w / aspect;
    if (h < rh) {
      h = rh;
      w = h * aspect;
    }
    const cx = (x0 + x1) / 2;
    const cy = (y0 + y1) / 2;
    vb = clampViewBox({ x: cx - w / 2, y: cy - h / 2, w, h });
    applyViewBox();
  }

  function focusLngLat(lng, lat, targetSpan = 380) {
    if (!basemap) return;
    const [px, py] = project(lng, lat);
    const p = basemap.projection;
    const w = Math.min(vb.w, targetSpan);
    const h = (w * p.height) / p.width;
    vb = clampViewBox({ x: px - w / 2, y: py - h / 2, w, h });
    applyViewBox();
  }

  function buildStaticBasemap() {
    if (!basemap) return;
    const [minLng, minLat, maxLng, maxLat] = basemap.projection.bbox;

    // Graticule every 10 deg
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
      const path = svgEl('path', {
        class: 'sbx-unit',
        d: u.d,
        'data-unit-id': u.id,
      });
      const title = svgEl('title', {}, `${u.name}${u.parent && u.parent !== u.name ? ` · ${u.parent}` : ''}`);
      path.append(title);
      unitLayer.append(path);
      unitPathMap.set(u.id, path);
    }

    provLayer.replaceChildren();
    for (const pv of basemap.provinceOutlines || []) {
      provLayer.append(svgEl('path', { class: 'sbx-prov-outline', d: pv.d }));
    }

    riverLayer.replaceChildren();
    for (const rv of basemap.rivers || []) {
      const path = svgEl('path', { class: 'sbx-river', d: rv.d });
      path.append(svgEl('title', {}, rv.name));
      riverLayer.append(path);
    }

    mountainLayer.replaceChildren();
    for (const mt of basemap.mountains || []) {
      const pts = (mt.pts || []).map(([lng, lat]) => project(lng, lat));
      if (pts.length < 2) continue;
      const d = `M${pts[0][0].toFixed(1)},${pts[0][1].toFixed(1)}` + pts.slice(1).map(([x, y]) => `L${x.toFixed(1)},${y.toFixed(1)}`).join('');
      mountainLayer.append(svgEl('path', { class: 'sbx-mountain-line', d }));
      const mid = pts[Math.floor(pts.length / 2)];
      mountainLayer.append(svgEl('text', { class: 'sbx-mountain-label', x: mid[0].toFixed(1), y: (mid[1] - 4).toFixed(1) }, mt.name));
    }
  }

  function buildUnitRegionIndex() {
    unitRegionIndex = new Map();
    if (!world) return;
    for (const reg of world.regions || []) {
      for (const uid of reg.unitIds || []) {
        unitRegionIndex.set(uid, reg);
      }
    }
  }

  function renderTerritoryColors() {
    if (!basemap || !world) return;
    buildUnitRegionIndex();
    const polMap = new Map((world.polities || []).map((p) => [p.id, p]));

    for (const u of basemap.units || []) {
      const path = unitPathMap.get(u.id);
      if (!path) continue;
      const isSelected = selected?.type === 'unit' && selected.id === u.id;
      path.classList.toggle('is-selected', isSelected);

      if (!layers.territory) {
        path.setAttribute('fill', '#ffffff');
        path.setAttribute('stroke', '#cbd5e1');
        continue;
      }
      const reg = unitRegionIndex.get(u.id);
      if (!reg) {
        path.setAttribute('fill', '#f1f5f9');
        path.setAttribute('stroke', '#cbd5e1');
        continue;
      }
      const activePolId = resolvePhasePolity(world, reg, phaseId);
      const pol = polMap.get(activePolId);
      // If phase override changes polity away from region's default polity, tint by active polity color
      const fill = activePolId !== reg.polity
        ? (pol?.color || '#cbd5e1')
        : (reg.color || pol?.color || '#cbd5e1');
      path.setAttribute('fill', fill);
      path.setAttribute('fill-opacity', activePolId !== reg.polity ? '0.45' : '0.82');
      path.setAttribute('stroke', isSelected ? '#0f172a' : (pol?.color || '#64748b'));
      path.setAttribute('stroke-opacity', isSelected ? '1' : '0.35');
    }

    // Update Legend for active polities
    const activePolities = new Set();
    for (const reg of world.regions || []) {
      activePolities.add(resolvePhasePolity(world, reg, phaseId));
    }
    legendList.replaceChildren();
    for (const pol of world.polities || []) {
      if (!activePolities.has(pol.id)) continue;
      const row = htmlEl('div', 'sbx-legend-item');
      const dot = htmlEl('span', 'sbx-legend-swatch');
      dot.style.backgroundColor = pol.color;
      row.append(dot, htmlEl('span', 'sbx-legend-name', pol.name));
      legendList.append(row);
    }
  }

  function renderLabels() {
    labelLayer.replaceChildren();
    if (!basemap || !world || !layers.labels) return;
    const polMap = new Map((world.polities || []).map((p) => [p.id, p]));
    for (const reg of world.regions || []) {
      if (typeof reg.lng !== 'number' || typeof reg.lat !== 'number') continue;
      const [px, py] = project(reg.lng, reg.lat);
      const activePol = polMap.get(resolvePhasePolity(world, reg, phaseId));
      const g = svgEl('g', {
        class: 'sbx-region-label',
        'data-x': px.toFixed(1),
        'data-y': py.toFixed(1),
        'data-region-id': reg.id,
      });
      g.append(svgEl('circle', { r: 2.2, cx: 0, cy: 0, fill: activePol?.color || '#0f172a', stroke: '#ffffff', 'stroke-width': 0.9 }));
      g.append(svgEl('text', { x: 0, y: -5.5, class: 'sbx-region-label-text' }, reg.name));
      labelLayer.append(g);
    }
  }

  function renderLines() {
    lineLayer.replaceChildren();
    if (!basemap || !world || !layers.lines) return;
    const phases = world.phases || [];
    for (const ln of world.lines || []) {
      if (!isVisibleInPhase(ln, phases, phaseId)) continue;
      const pts = (ln.pts || []).map(([lng, lat]) => project(lng, lat));
      if (pts.length < 2) continue;
      const d = `M${pts[0][0].toFixed(1)},${pts[0][1].toFixed(1)}` + pts.slice(1).map(([x, y]) => `L${x.toFixed(1)},${y.toFixed(1)}`).join('');
      const isSelected = selected?.type === 'line' && selected.id === ln.id;
      const color = ln.color || (ln.kind === 'defense' ? '#b45309' : ln.kind === 'alliance' ? '#2563eb' : '#0f766e');
      const g = svgEl('g', { class: `sbx-line-group${isSelected ? ' is-selected' : ''}`, 'data-line-id': ln.id });
      // Invisible wide hit target
      g.append(svgEl('path', { class: 'sbx-line-hit', d }));
      const stroke = svgEl('path', {
        class: 'sbx-line-stroke',
        d,
        stroke: color,
        'stroke-dasharray': ln.style === 'dashed' ? '6 4' : 'none',
      });
      g.append(stroke);
      g.append(svgEl('title', {}, ln.name));
      lineLayer.append(g);
    }
  }

  function markerShape(kind) {
    switch (kind) {
      case 'capital':
        return [
          svgEl('circle', { r: 7.5, class: 'sbx-mk-ring', fill: '#ffffff', stroke: '#0f766e', 'stroke-width': 2 }),
          svgEl('circle', { r: 3.6, fill: '#0f766e' }),
        ];
      case 'municipality':
        return [
          svgEl('rect', { x: -5.2, y: -5.2, width: 10.4, height: 10.4, rx: 2, fill: '#0f766e', stroke: '#ffffff', 'stroke-width': 1.5 }),
        ];
      case 'joint':
        return [
          svgEl('polygon', { points: '0,-7.5 6.8,0 0,7.5 -6.8,0', fill: '#0f766e', stroke: '#ffffff', 'stroke-width': 1.5 }),
          svgEl('circle', { r: 2, fill: '#ffffff' }),
        ];
      case 'army':
        return [
          svgEl('polygon', { points: '0,-6.5 6,4.8 -6,4.8', fill: '#b45309', stroke: '#ffffff', 'stroke-width': 1.5 }),
        ];
      case 'navy':
        return [
          svgEl('polygon', { points: '-6,-4.8 6,-4.8 0,6.8', fill: '#1d4ed8', stroke: '#ffffff', 'stroke-width': 1.5 }),
        ];
      case 'fortress':
        return [
          svgEl('polygon', { points: '-5.5,-5.5 5.5,-5.5 5.5,2 0,6.5 -5.5,2', fill: '#475569', stroke: '#ffffff', 'stroke-width': 1.5 }),
        ];
      case 'event':
        return [
          svgEl('polygon', { points: '0,-6.5 6.5,0 0,6.5 -6.5,0', fill: '#b91c1c', stroke: '#ffffff', 'stroke-width': 1.5 }),
        ];
      default:
        return [
          svgEl('circle', { r: 4.8, fill: '#334155', stroke: '#ffffff', 'stroke-width': 1.5 }),
        ];
    }
  }

  function renderMarkers() {
    markerLayer.replaceChildren();
    if (!basemap || !world) return;
    const phases = world.phases || [];
    const militaryKinds = new Set(['army', 'navy', 'joint', 'fortress']);

    for (const mk of world.markers || []) {
      if (!isVisibleInPhase(mk, phases, phaseId)) continue;
      const isMil = militaryKinds.has(mk.kind);
      if (isMil && !layers.military) continue;
      if (!isMil && !layers.nodes) continue;

      const [px, py] = project(mk.lng, mk.lat);
      const isSelected = selected?.type === 'marker' && selected.id === mk.id;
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
      // Expanded transparent hit area for touch
      g.append(svgEl('circle', { r: 13, fill: 'transparent', class: 'sbx-mk-hit' }));
      for (const shape of markerShape(mk.kind)) g.append(shape);
      if (mk.kind === 'capital' || mk.kind === 'municipality' || isSelected) {
        const shortName = String(mk.name || '').split('（')[0];
        g.append(svgEl('text', { class: 'sbx-mk-label', x: 9, y: 3.5 }, shortName));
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
      drawLayer.append(svgEl('circle', { cx: px.toFixed(1), cy: py.toFixed(1), r: 4, fill: '#0f766e', stroke: '#ffffff', 'stroke-width': 1.5 }));
    }
  }

  function applyLayerVisibility() {
    provLayer.style.display = layers.provinces ? '' : 'none';
    riverLayer.style.display = layers.rivers ? '' : 'none';
    mountainLayer.style.display = layers.mountains ? '' : 'none';
    lineLayer.style.display = layers.lines ? '' : 'none';
    labelLayer.style.display = layers.labels ? '' : 'none';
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

  // ---- Pointer Interaction (Pan, Pinch-Zoom, Marker Drag, Click) ----
  const activePointers = new Map();
  let panOrigin = null; // { startX, startY, vbStart, moved }
  let pinchStart = null; // { dist, midSvg, vbStart }
  let markerDrag = null; // { id, startX, startY, moved, origLng, origLat, el }

  function pointerDist(a, b) {
    return Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
  }

  svg.addEventListener('pointerdown', (event) => {
    if (!basemap) return;
    if (event.pointerType === 'mouse' && event.button !== 0) return;

    activePointers.set(event.pointerId, { clientX: event.clientX, clientY: event.clientY });

    if (activePointers.size === 2) {
      panOrigin = null;
      markerDrag = null;
      const [p1, p2] = Array.from(activePointers.values());
      const [mx, my] = clientToSvg((p1.clientX + p2.clientX) / 2, (p1.clientY + p2.clientY) / 2);
      pinchStart = { dist: Math.max(1, pointerDist(p1, p2)), midSvg: [mx, my], vbStart: { ...vb } };
      return;
    }

    const mkGroup = event.target.closest?.('.sbx-marker');
    if (mkGroup && (mode === 'browse' || mode === 'place')) {
      const mkId = mkGroup.dataset.markerId;
      const mk = world?.markers?.find((m) => m.id === mkId);
      if (mk) {
        svg.setPointerCapture(event.pointerId);
        markerDrag = {
          id: mkId,
          startX: event.clientX,
          startY: event.clientY,
          moved: false,
          origLng: mk.lng,
          origLat: mk.lat,
          el: mkGroup,
        };
        return;
      }
    }

    svg.setPointerCapture(event.pointerId);
    panOrigin = {
      startX: event.clientX,
      startY: event.clientY,
      vbStart: { ...vb },
      moved: false,
    };
  });

  svg.addEventListener('pointermove', (event) => {
    if (!basemap) return;
    if (activePointers.has(event.pointerId)) {
      activePointers.set(event.pointerId, { clientX: event.clientX, clientY: event.clientY });
    }

    // Live coordinate readout
    const [sx, sy] = clientToSvg(event.clientX, event.clientY);
    const [lng, lat] = unproject(sx, sy);
    coordBadge.textContent = `${lng.toFixed(2)}°E, ${lat.toFixed(2)}°N`;

    if (activePointers.size === 2 && pinchStart) {
      const [p1, p2] = Array.from(activePointers.values());
      const ratio = pinchStart.dist / Math.max(1, pointerDist(p1, p2));
      const newW = pinchStart.vbStart.w * ratio;
      const newH = pinchStart.vbStart.h * ratio;
      const rx = (pinchStart.midSvg[0] - pinchStart.vbStart.x) / pinchStart.vbStart.w;
      const ry = (pinchStart.midSvg[1] - pinchStart.vbStart.y) / pinchStart.vbStart.h;
      vb = clampViewBox({
        x: pinchStart.midSvg[0] - rx * newW,
        y: pinchStart.midSvg[1] - ry * newH,
        w: newW,
        h: newH,
      });
      applyViewBox();
      return;
    }

    if (markerDrag) {
      const dist = Math.hypot(event.clientX - markerDrag.startX, event.clientY - markerDrag.startY);
      if (dist > 5) markerDrag.moved = true;
      if (markerDrag.moved) {
        markerDrag.el.dataset.x = sx.toFixed(1);
        markerDrag.el.dataset.y = sy.toFixed(1);
        applyViewBox();
      }
      return;
    }

    if (panOrigin) {
      const dxPx = event.clientX - panOrigin.startX;
      const dyPx = event.clientY - panOrigin.startY;
      if (Math.hypot(dxPx, dyPx) > 4) panOrigin.moved = true;
      if (panOrigin.moved) {
        const rect = svg.getBoundingClientRect();
        const scale = Math.min(rect.width / panOrigin.vbStart.w, rect.height / panOrigin.vbStart.h) || 1;
        vb = clampViewBox({
          x: panOrigin.vbStart.x - dxPx / scale,
          y: panOrigin.vbStart.y - dyPx / scale,
          w: panOrigin.vbStart.w,
          h: panOrigin.vbStart.h,
        });
        applyViewBox();
      }
    }
  });

  function handlePointerRelease(event) {
    activePointers.delete(event.pointerId);
    if (activePointers.size < 2) pinchStart = null;

    if (markerDrag) {
      const drag = markerDrag;
      markerDrag = null;
      if (drag.moved) {
        const [sx, sy] = clientToSvg(event.clientX, event.clientY);
        const [nlng, nlat] = unproject(sx, sy);
        callbacks.onMoveMarker?.(drag.id, Number(nlng.toFixed(3)), Number(nlat.toFixed(3)));
      } else {
        callbacks.onSelectMarker?.(drag.id);
      }
      return;
    }

    if (panOrigin) {
      const pan = panOrigin;
      panOrigin = null;
      if (!pan.moved) {
        handleMapClick(event);
      }
    }
  }

  svg.addEventListener('pointerup', handlePointerRelease);
  svg.addEventListener('pointercancel', (event) => {
    activePointers.delete(event.pointerId);
    pinchStart = null;
    panOrigin = null;
    if (markerDrag) {
      markerDrag = null;
      renderMarkers();
      applyViewBox();
    }
  });

  svg.addEventListener('wheel', (event) => {
    if (!basemap) return;
    event.preventDefault();
    const [cx, cy] = clientToSvg(event.clientX, event.clientY);
    const factor = event.deltaY < 0 ? 0.84 : 1.19;
    zoomAt(factor, cx, cy);
  }, { passive: false });

  function handleMapClick(event) {
    if (!basemap || !world) return;
    const [sx, sy] = clientToSvg(event.clientX, event.clientY);
    const [lng, lat] = unproject(sx, sy);

    if (mode === 'place') {
      callbacks.onPlaceMarker?.(Number(lng.toFixed(3)), Number(lat.toFixed(3)));
      return;
    }

    if (mode === 'draw') {
      drawPts.push([Number(lng.toFixed(3)), Number(lat.toFixed(3))]);
      renderDrawPreview();
      return;
    }

    const unitPath = event.target.closest?.('.sbx-unit');
    if (mode === 'paint') {
      if (unitPath && paintRegionId) {
        callbacks.onPaintUnit?.(unitPath.dataset.unitId, paintRegionId);
      }
      return;
    }

    // Browse mode
    const mkGroup = event.target.closest?.('.sbx-marker');
    if (mkGroup) {
      callbacks.onSelectMarker?.(mkGroup.dataset.markerId);
      return;
    }
    const lnGroup = event.target.closest?.('.sbx-line-group');
    if (lnGroup) {
      callbacks.onSelectLine?.(lnGroup.dataset.lineId);
      return;
    }
    if (unitPath) {
      callbacks.onSelectUnit?.(unitPath.dataset.unitId);
      return;
    }
    callbacks.onClearSelection?.();
  }

  // Keyboard activation for focused markers
  svg.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter' && event.key !== ' ') return;
    const mkGroup = event.target.closest?.('.sbx-marker');
    if (mkGroup) {
      event.preventDefault();
      callbacks.onSelectMarker?.(mkGroup.dataset.markerId);
    }
  });

  // Zoom Dock buttons
  zoomInBtn.addEventListener('click', () => zoomAt(0.75, vb.x + vb.w / 2, vb.y + vb.h / 2));
  zoomOutBtn.addEventListener('click', () => zoomAt(1.33, vb.x + vb.w / 2, vb.y + vb.h / 2));
  zoomResetBtn.addEventListener('click', () => setPreset('global'));

  // Draw HUD buttons
  drawUndoBtn.addEventListener('click', () => {
    drawPts.pop();
    renderDrawPreview();
  });
  drawFinishBtn.addEventListener('click', () => {
    if (drawPts.length < 2) return;
    const pts = drawPts.slice();
    drawPts = [];
    renderDrawPreview();
    callbacks.onFinishDraw?.(pts);
  });
  drawCancelBtn.addEventListener('click', () => {
    drawPts = [];
    renderDrawPreview();
    callbacks.onCancelDraw?.();
  });

  return {
    presets: VIEW_PRESETS,
    setBasemap(nextBasemap) {
      basemap = nextBasemap;
      vb = { x: 0, y: 0, w: basemap.projection.width, h: basemap.projection.height };
      buildStaticBasemap();
      renderAll();
    },
    setWorldState(nextWorld, nextPhaseId) {
      world = nextWorld;
      phaseId = nextPhaseId;
      renderAll();
    },
    setMode(nextMode) {
      mode = nextMode;
      stageEl.dataset.mode = nextMode;
      if (nextMode !== 'draw') {
        drawPts = [];
      }
      renderDrawPreview();
    },
    setPaintRegion(regionId) {
      paintRegionId = regionId;
    },
    setSelection(nextSelected) {
      selected = nextSelected;
      renderTerritoryColors();
      renderLines();
      renderMarkers();
      applyViewBox();
    },
    setLayers(nextLayers) {
      layers = { ...layers, ...nextLayers };
      renderAll();
    },
    getLayers() {
      return { ...layers };
    },
    setPreset,
    focusLngLat,
    cancelDraw() {
      drawPts = [];
      renderDrawPreview();
    },
  };
}

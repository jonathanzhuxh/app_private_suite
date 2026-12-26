import {
  buildLinePath,
  htmlEl,
  projectLngLat,
  svgEl,
  unprojectXY,
} from './map-geo.js?v=1';
import { createMapHud, VIEW_PRESETS } from './map-hud.js?v=1';

const CORE_MARKER_KINDS = new Set(['capital', 'municipality', 'joint', 'fortress', 'city', 'event']);

export function createMapEngine(stageEl, callbacks) {
  let basemap = null;
  let world = null;
  let filterPolityId = '';
  let mode = 'browse'; // 'browse' | 'paint' | 'place' | 'draw'
  let editEnabled = false;
  let softFill = false;
  let selected = null; // { type: 'unit'|'marker'|'line'|'region', id }
  let paintRegionId = '';

  let layers = {
    fill: true,
    daoBorders: true,
    rivers: true,
    capitals: true,
    lines: true,
    alliances: true,
    allBases: false,
    mountains: false,
    modernProvinces: false,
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

  const {
    zoomDock,
    zoomInBtn,
    zoomOutBtn,
    zoomResetBtn,
    coordBadge,
    layerWrap,
    fullscreenBtn,
    layerInputs,
    closeLayerPopover,
    legendBox,
    legendList,
    drawHud,
    drawUndoBtn,
    drawFinishBtn,
    drawCancelBtn,
  } = createMapHud(layers, {
    onToggleLayer: (key, checked) => {
      layers[key] = checked;
      renderAll();
    },
    onSelectPreset: (key) => setPreset(key),
    onToggleFullscreen: () => callbacks.onToggleFullscreen?.(),
  });

  stageEl.append(svg, zoomDock, coordBadge, layerWrap, legendBox, drawHud);

  const unitPathMap = new Map();
  let unitRegionIndex = new Map();

  function project(lng, lat) {
    return projectLngLat(basemap.projection, lng, lat);
  }

  function unproject(x, y) {
    return unprojectXY(basemap.projection, x, y);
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

  function cancelAnim() {
    if (animRaf) {
      cancelAnimationFrame(animRaf);
      animRaf = 0;
    }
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

    const labelScale = Math.max(0.32, Math.min(1.0, 1 / Math.pow(zoomFactor, 0.62)));
    for (const lb of labelLayer.children) {
      const lx = lb.dataset.x;
      const ly = lb.dataset.y;
      if (lx && ly) {
        lb.setAttribute('transform', `translate(${lx}, ${ly}) scale(${labelScale.toFixed(3)})`);
      }
    }

    const unitStroke = Math.max(0.18, 0.55 / Math.pow(zoomFactor, 0.55));
    unitLayer.style.strokeWidth = `${unitStroke.toFixed(2)}px`;

    const lineScale = Math.max(0.55, Math.min(1.05, 1 / Math.pow(zoomFactor, 0.45)));
    lineLayer.style.setProperty('--sbx-line-scale', lineScale.toFixed(2));
  }

  function animateToViewBox(targetVb, duration = 320) {
    cancelAnim();
    const clamped = clampViewBox(targetVb);
    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (reduced || duration <= 0) {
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
      if (p < 1) {
        animRaf = requestAnimationFrame(step);
      } else {
        animRaf = 0;
      }
    };
    animRaf = requestAnimationFrame(step);
  }

  function zoomAt(factor, centerX, centerY) {
    cancelAnim();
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

  function fitSvgRect(x0, y0, x1, y1, minSpan = 240, pad = 1.35) {
    if (!basemap) return;
    const p = basemap.projection;
    const aspect = p.width / p.height;
    const rw = Math.max(minSpan, (x1 - x0) * pad);
    const rh = Math.max(minSpan / aspect, (y1 - y0) * pad);
    let w = rw;
    let h = w / aspect;
    if (h < rh) {
      h = rh;
      w = h * aspect;
    }
    const cx = (x0 + x1) / 2;
    const cy = (y0 + y1) / 2;
    animateToViewBox({ x: cx - w / 2, y: cy - h / 2, w, h });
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
    const pts = [];
    for (const uid of region.unitIds || []) {
      const u = unitMap.get(uid);
      if (u && typeof u.cx === 'number' && typeof u.cy === 'number') {
        pts.push([u.cx, u.cy]);
      }
    }
    if (pts.length > 0) {
      const xs = pts.map((p) => p[0]);
      const ys = pts.map((p) => p[1]);
      fitSvgRect(Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys), 260, 1.55);
      return;
    }
    if (typeof region.lng === 'number' && typeof region.lat === 'number') {
      focusLngLat(region.lng, region.lat, 380);
    }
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
    if (!polityId) {
      setPreset('global');
      return;
    }
    const unitMap = new Map((basemap.units || []).map((u) => [u.id, u]));
    const pts = [];
    for (const reg of world.regions || []) {
      if (reg.polity !== polityId) continue;
      for (const uid of reg.unitIds || []) {
        const u = unitMap.get(uid);
        if (u && typeof u.cx === 'number' && typeof u.cy === 'number') {
          pts.push([u.cx, u.cy]);
        }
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
      const path = svgEl('path', {
        class: 'sbx-unit',
        d: u.d,
        'data-unit-id': u.id,
      });
      path.append(svgEl('title', {}, `${u.name}${u.parent && u.parent !== u.name ? ` · ${u.parent}` : ''}`));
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

    // Subtle, translucent, slightly angled italic topographic labels ONLY (no stick polylines)
    mountainLayer.replaceChildren();
    for (const mt of basemap.mountains || []) {
      const pts = (mt.pts || []).map(([lng, lat]) => project(lng, lat));
      if (pts.length === 0) continue;
      const mid = pts[Math.floor(pts.length / 2)];
      let angle = 0;
      if (pts.length >= 2) {
        const first = pts[0];
        const last = pts[pts.length - 1];
        angle = Math.atan2(last[1] - first[1], last[0] - first[0]) * (180 / Math.PI);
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
    const selectedRegionId = selected?.type === 'region' ? selected.id : '';

    for (const u of basemap.units || []) {
      const path = unitPathMap.get(u.id);
      if (!path) continue;
      const reg = unitRegionIndex.get(u.id);
      const isSelected = (selected?.type === 'unit' && selected.id === u.id)
        || (selectedRegionId && reg?.id === selectedRegionId);
      path.classList.toggle('is-selected', Boolean(isSelected));

      if (!layers.fill) {
        path.setAttribute('fill', '#ffffff');
        path.setAttribute('fill-opacity', '1');
        path.setAttribute('stroke', isSelected ? '#0f172a' : (layers.daoBorders ? '#cbd5e1' : '#e2e8f0'));
        path.setAttribute('stroke-opacity', isSelected ? '1' : '0.6');
        continue;
      }

      if (!reg) {
        path.setAttribute('fill', '#f1f5f9');
        path.setAttribute('fill-opacity', filterPolityId ? '0.35' : '1');
        path.setAttribute('stroke', isSelected ? '#0f172a' : '#cbd5e1');
        path.setAttribute('stroke-opacity', isSelected ? '1' : '0.45');
        continue;
      }

      const pol = polMap.get(reg.polity);
      const fill = reg.color || pol?.color || '#cbd5e1';
      const isDimmed = Boolean(filterPolityId && reg.polity !== filterPolityId && !isSelected);
      const activeOpacity = softFill ? '0.42' : '0.84';
      const dimmedOpacity = softFill ? '0.14' : '0.22';
      path.setAttribute('fill', fill);
      path.setAttribute('fill-opacity', isDimmed ? dimmedOpacity : activeOpacity);

      if (isSelected) {
        path.setAttribute('stroke', '#0f172a');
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
      const activePol = polMap.get(reg.polity);
      const isDimmed = Boolean(filterPolityId && reg.polity !== filterPolityId);
      const g = svgEl('g', {
        class: `sbx-region-label${isDimmed ? ' is-dimmed' : ''}`,
        'data-x': px.toFixed(1),
        'data-y': py.toFixed(1),
        'data-region-id': reg.id,
      });
      g.append(svgEl('circle', { r: 2, cx: 0, cy: 0, fill: activePol?.color || '#0f172a', stroke: '#ffffff', 'stroke-width': 0.8 }));
      g.append(svgEl('text', { x: 0, y: -5, class: 'sbx-region-label-text' }, reg.name));
      labelLayer.append(g);
    }
  }

  function renderLines() {
    lineLayer.replaceChildren();
    if (!basemap || !world) return;
    for (const ln of world.lines || []) {
      const isArc = ln.style === 'arc' || ln.kind === 'alliance';
      if (isArc && !layers.alliances) continue;
      if (!isArc && !layers.lines) continue;

      const d = buildLinePath(ln, basemap.projection);
      if (!d) continue;
      const isSelected = selected?.type === 'line' && selected.id === ln.id;
      const color = ln.color || (ln.kind === 'defense' ? '#b45309' : isArc ? '#2563eb' : '#0f766e');
      const g = svgEl('g', { class: `sbx-line-group${isSelected ? ' is-selected' : ''}`, 'data-line-id': ln.id });
      g.append(svgEl('path', { class: 'sbx-line-hit', d }));
      const stroke = svgEl('path', {
        class: `sbx-line-stroke${isArc ? ' is-arc' : ''}`,
        d,
        stroke: color,
        'stroke-dasharray': isArc || ln.style === 'dashed' ? '6 4' : 'none',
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
          svgEl('circle', { r: 7, class: 'sbx-mk-ring', fill: '#ffffff', stroke: '#0f766e', 'stroke-width': 2 }),
          svgEl('circle', { r: 3.3, fill: '#0f766e' }),
        ];
      case 'municipality':
        return [
          svgEl('rect', { x: -4.8, y: -4.8, width: 9.6, height: 9.6, rx: 2, fill: '#0f766e', stroke: '#ffffff', 'stroke-width': 1.5 }),
        ];
      case 'joint':
        return [
          svgEl('polygon', { points: '0,-7 6.4,0 0,7 -6.4,0', fill: '#0f766e', stroke: '#ffffff', 'stroke-width': 1.5 }),
          svgEl('circle', { r: 1.8, fill: '#ffffff' }),
        ];
      case 'army':
        return [
          svgEl('polygon', { points: '0,-5.8 5.4,4.4 -5.4,4.4', fill: '#b45309', stroke: '#ffffff', 'stroke-width': 1.4 }),
        ];
      case 'navy':
        return [
          svgEl('polygon', { points: '-5.4,-4.4 5.4,-4.4 0,6', fill: '#1d4ed8', stroke: '#ffffff', 'stroke-width': 1.4 }),
        ];
      case 'fortress':
        return [
          svgEl('polygon', { points: '-5,-5 5,-5 5,1.8 0,6 -5,1.8', fill: '#475569', stroke: '#ffffff', 'stroke-width': 1.4 }),
        ];
      case 'event':
        return [
          svgEl('polygon', { points: '0,-6 6,0 0,6 -6,0', fill: '#b91c1c', stroke: '#ffffff', 'stroke-width': 1.4 }),
        ];
      default:
        return [
          svgEl('circle', { r: 4.4, fill: '#334155', stroke: '#ffffff', 'stroke-width': 1.4 }),
        ];
    }
  }

  function renderMarkers() {
    markerLayer.replaceChildren();
    if (!basemap || !world) return;

    for (const mk of world.markers || []) {
      const isSelected = selected?.type === 'marker' && selected.id === mk.id;
      const isCore = CORE_MARKER_KINDS.has(mk.kind);
      if (isCore && !layers.capitals && !isSelected) continue;
      if (!isCore && !layers.allBases && !isSelected) continue;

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
    provLayer.style.display = layers.modernProvinces ? '' : 'none';
    riverLayer.style.display = layers.rivers ? '' : 'none';
    mountainLayer.style.display = layers.mountains ? '' : 'none';
    labelLayer.style.display = layers.daoBorders ? '' : 'none';
    for (const [key, cb] of layerInputs) {
      cb.checked = Boolean(layers[key]);
    }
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

  // ---- Pointer Interaction ----
  const activePointers = new Map();
  let panOrigin = null;
  let pinchStart = null;
  let markerDrag = null;

  function pointerDist(a, b) {
    return Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
  }

  svg.addEventListener('pointerdown', (event) => {
    if (!basemap) return;
    closeLayerPopover();
    cancelAnim();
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
    if (mkGroup && editEnabled && (mode === 'browse' || mode === 'place')) {
      const mkId = mkGroup.dataset.markerId;
      const mk = world?.markers?.find((m) => m.id === mkId);
      if (mk) {
        svg.setPointerCapture(event.pointerId);
        markerDrag = {
          id: mkId,
          startX: event.clientX,
          startY: event.clientY,
          moved: false,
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

    if (editEnabled && mode === 'place') {
      callbacks.onPlaceMarker?.(Number(lng.toFixed(3)), Number(lat.toFixed(3)));
      return;
    }

    if (editEnabled && mode === 'draw') {
      drawPts.push([Number(lng.toFixed(3)), Number(lat.toFixed(3))]);
      renderDrawPreview();
      return;
    }

    const unitPath = event.target.closest?.('.sbx-unit');
    if (editEnabled && mode === 'paint') {
      if (unitPath && paintRegionId) {
        callbacks.onPaintUnit?.(unitPath.dataset.unitId, paintRegionId);
      }
      return;
    }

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

  svg.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter' && event.key !== ' ') return;
    const mkGroup = event.target.closest?.('.sbx-marker');
    if (mkGroup) {
      event.preventDefault();
      callbacks.onSelectMarker?.(mkGroup.dataset.markerId);
    }
  });

  zoomInBtn.addEventListener('click', () => zoomAt(0.75, vb.x + vb.w / 2, vb.y + vb.h / 2));
  zoomOutBtn.addEventListener('click', () => zoomAt(1.33, vb.x + vb.w / 2, vb.y + vb.h / 2));
  zoomResetBtn.addEventListener('click', () => setPreset('global'));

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

  let resizeRaf = 0;
  function refreshLayout({ immediate = false } = {}) {
    const run = () => {
      const rect = stageEl.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      applyViewBox();
    };
    if (immediate) {
      if (resizeRaf) {
        cancelAnimationFrame(resizeRaf);
        resizeRaf = 0;
      }
      run();
      return;
    }
    if (resizeRaf) cancelAnimationFrame(resizeRaf);
    resizeRaf = requestAnimationFrame(() => {
      resizeRaf = 0;
      run();
    });
  }

  if (typeof ResizeObserver !== 'undefined') {
    const ro = new ResizeObserver(() => refreshLayout());
    ro.observe(stageEl);
  }

  return {
    presets: VIEW_PRESETS,
    setBasemap(nextBasemap) {
      basemap = nextBasemap;
      vb = { x: 0, y: 0, w: basemap.projection.width, h: basemap.projection.height };
      buildStaticBasemap();
      renderAll();
      refreshLayout();
    },
    setWorldState(nextWorld) {
      world = nextWorld;
      renderAll();
    },
    applyLayerPreset(preset) {
      if (!preset) return;
      for (const key of Object.keys(layers)) {
        if (Object.hasOwn(preset, key)) {
          layers[key] = Boolean(preset[key]);
        }
      }
      if (Object.hasOwn(preset, 'softFill')) {
        softFill = Boolean(preset.softFill);
      }
      renderAll();
    },
    setFullscreen(isFull) {
      const active = Boolean(isFull);
      fullscreenBtn.textContent = active ? '显示侧栏' : '全屏地图';
      fullscreenBtn.classList.toggle('active', active);
      fullscreenBtn.setAttribute('aria-pressed', active ? 'true' : 'false');
    },
    refreshLayout,
    setPolityFilter(nextPolityId) {
      filterPolityId = nextPolityId || '';
      renderTerritoryColors();
      renderLabels();
      applyViewBox();
    },
    setEditEnabled(enabled) {
      editEnabled = Boolean(enabled);
      stageEl.dataset.edit = editEnabled ? 'on' : 'off';
      if (!editEnabled) {
        mode = 'browse';
        drawPts = [];
        stageEl.dataset.mode = 'browse';
        renderDrawPreview();
      }
    },
    setMode(nextMode) {
      mode = editEnabled ? nextMode : 'browse';
      stageEl.dataset.mode = mode;
      if (mode !== 'draw') {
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
    setPreset,
    focusLngLat,
    focusRegion,
    focusLine,
    focusPolity,
    cancelDraw() {
      drawPts = [];
      renderDrawPreview();
    },
    closePopovers: closeLayerPopover,
  };
}

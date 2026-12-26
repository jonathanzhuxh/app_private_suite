export const SVG_NS = 'http://www.w3.org/2000/svg';
const RAD = Math.PI / 180;

export function svgEl(tag, attrs = {}, text) {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v !== undefined && v !== null) node.setAttribute(k, String(v));
  }
  if (text !== undefined) node.textContent = text;
  return node;
}

export function htmlEl(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

export function projectLngLat(projection, lng, lat) {
  const clampedLat = Math.max(-85, Math.min(85, lat));
  const x = lng * RAD * projection.scale + projection.tx;
  const y = projection.ty - Math.log(Math.tan(Math.PI / 4 + (clampedLat * RAD) / 2)) * projection.scale;
  return [x, y];
}

export function unprojectXY(projection, x, y) {
  const lng = (x - projection.tx) / (RAD * projection.scale);
  const my = (projection.ty - y) / projection.scale;
  const lat = (2 * Math.atan(Math.exp(my)) - Math.PI / 2) / RAD;
  return [lng, lat];
}

/**
 * Catmull-Rom spline converted to smooth SVG Cubic Bézier curves.
 */
export function buildSmoothPath(pts) {
  if (!pts || pts.length === 0) return '';
  if (pts.length === 1) return `M${pts[0][0].toFixed(1)},${pts[0][1].toFixed(1)}`;
  if (pts.length === 2) {
    return `M${pts[0][0].toFixed(1)},${pts[0][1].toFixed(1)}L${pts[1][0].toFixed(1)},${pts[1][1].toFixed(1)}`;
  }

  let d = `M${pts[0][0].toFixed(1)},${pts[0][1].toFixed(1)}`;
  for (let i = 0; i < pts.length - 1; i += 1) {
    const p0 = pts[i === 0 ? 0 : i - 1];
    const p1 = pts[i];
    const p2 = pts[i + 1];
    const p3 = pts[i + 2 < pts.length ? i + 2 : pts.length - 1];

    const c1x = p1[0] + (p2[0] - p0[0]) / 6;
    const c1y = p1[1] + (p2[1] - p0[1]) / 6;
    const c2x = p2[0] - (p3[0] - p1[0]) / 6;
    const c2y = p2[1] - (p3[1] - p1[1]) / 6;

    d += `C${c1x.toFixed(1)},${c1y.toFixed(1)},${c2x.toFixed(1)},${c2y.toFixed(1)},${p2[0].toFixed(1)},${p2[1].toFixed(1)}`;
  }
  return d;
}

/**
 * Graceful Quadratic Bézier great-circle-like arcs for alliance/maritime routes.
 */
export function buildArcPath(pts) {
  if (!pts || pts.length < 2) return buildSmoothPath(pts);
  let d = `M${pts[0][0].toFixed(1)},${pts[0][1].toFixed(1)}`;
  for (let i = 0; i < pts.length - 1; i += 1) {
    const [x1, y1] = pts[i];
    const [x2, y2] = pts[i + 1];
    const dx = x2 - x1;
    const dy = y2 - y1;
    const dist = Math.hypot(dx, dy);
    if (dist < 1) continue;
    const mx = (x1 + x2) / 2;
    const my = (y1 + y2) / 2;
    let nx = -dy / dist;
    let ny = dx / dist;
    if (ny > 0.15 || (Math.abs(ny) <= 0.15 && nx < 0)) {
      nx = -nx;
      ny = -ny;
    }
    const bow = Math.min(46, Math.max(10, dist * 0.2));
    const cx = mx + nx * bow;
    const cy = my + ny * bow;
    d += `Q${cx.toFixed(1)},${cy.toFixed(1)},${x2.toFixed(1)},${y2.toFixed(1)}`;
  }
  return d;
}

export function buildLinePath(ln, projection) {
  const pts = (ln.pts || []).map(([lng, lat]) => projectLngLat(projection, lng, lat));
  if (pts.length < 2) return '';
  if (ln.style === 'arc' || ln.kind === 'alliance') return buildArcPath(pts);
  if (ln.smooth) return buildSmoothPath(pts);
  return `M${pts[0][0].toFixed(1)},${pts[0][1].toFixed(1)}` + pts.slice(1).map(([x, y]) => `L${x.toFixed(1)},${y.toFixed(1)}`).join('');
}

export function markerShape(kind) {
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

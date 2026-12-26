import { htmlEl } from './map-geo.js?v=1';

export const VIEW_PRESETS = {
  global: { label: '东亚全局', rect: null },
  huaxia: { label: '华夏核心', rect: [96.5, 19.0, 125.0, 42.5] },
  manchuria: { label: '满洲远东', rect: [115.0, 37.5, 146.5, 56.0] },
  west: { label: '西部青藏', rect: [73.0, 25.5, 107.5, 48.0] },
  southeast: { label: '东南台海', rect: [109.5, 18.0, 126.5, 34.0] },
};

export const LAYER_DEFS = [
  { key: 'fill', label: '政区疆域上色' },
  { key: 'daoBorders', label: '政区界线与道名' },
  { key: 'rivers', label: '东亚主要江河' },
  { key: 'capitals', label: '都城与核心节点' },
  { key: 'lines', label: '防线与战略走廊' },
  { key: 'alliances', label: '同盟协作弧线' },
  { key: 'allBases', label: '全部驻军与补给点' },
  { key: 'mountains', label: '山脉地形标注' },
  { key: 'modernProvinces', label: '现代省界参照' },
];

export function createMapHud(layers, { onToggleLayer, onSelectPreset, onToggleFullscreen }) {
  const zoomDock = htmlEl('div', 'sbx-map-zoom-dock');
  const zoomInBtn = htmlEl('button', 'sbx-map-ctrl-btn', '+');
  zoomInBtn.type = 'button';
  zoomInBtn.title = '放大';
  zoomInBtn.setAttribute('aria-label', '放大地图');
  const zoomOutBtn = htmlEl('button', 'sbx-map-ctrl-btn', '−');
  zoomOutBtn.type = 'button';
  zoomOutBtn.title = '缩小';
  zoomOutBtn.setAttribute('aria-label', '缩小地图');
  const zoomResetBtn = htmlEl('button', 'sbx-map-ctrl-btn sbx-map-ctrl-reset', '重置');
  zoomResetBtn.type = 'button';
  zoomResetBtn.title = '重置为东亚全局视野';
  zoomResetBtn.setAttribute('aria-label', '重置为东亚全局视野');
  zoomDock.append(zoomInBtn, zoomOutBtn, zoomResetBtn);

  const coordBadge = htmlEl('div', 'sbx-map-coord', '111.00°E, 35.00°N');

  const layerWrap = htmlEl('div', 'sbx-layer-wrap');
  const trRow = htmlEl('div', 'sbx-hud-tr-row');

  const fullscreenBtn = htmlEl('button', 'sbx-layer-trigger sbx-fullscreen-btn', '全屏地图');
  fullscreenBtn.type = 'button';
  fullscreenBtn.setAttribute('aria-pressed', 'false');
  fullscreenBtn.setAttribute('aria-label', '切换全屏地图与侧栏');
  fullscreenBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    closeLayerPopover();
    onToggleFullscreen?.();
  });

  const layerTrigger = htmlEl('button', 'sbx-layer-trigger', '图层');
  layerTrigger.type = 'button';
  layerTrigger.setAttribute('aria-expanded', 'false');
  layerTrigger.setAttribute('aria-label', '切换地图图层与区域视野');

  trRow.append(fullscreenBtn, layerTrigger);

  const layerPopover = htmlEl('div', 'sbx-layer-popover');
  layerPopover.hidden = true;

  const popoverHead = htmlEl('div', 'sbx-popover-head');
  popoverHead.append(htmlEl('span', 'sbx-popover-title', '图层与视野'));
  const layerClose = htmlEl('button', 'sbx-popover-close', '×');
  layerClose.type = 'button';
  layerClose.setAttribute('aria-label', '关闭图层面板');
  popoverHead.append(layerClose);

  const presetRow = htmlEl('div', 'sbx-popover-presets');
  for (const [key, spec] of Object.entries(VIEW_PRESETS)) {
    const pBtn = htmlEl('button', 'sbx-preset-pill', spec.label);
    pBtn.type = 'button';
    pBtn.addEventListener('click', () => {
      onSelectPreset?.(key);
      closeLayerPopover();
    });
    presetRow.append(pBtn);
  }

  const layerList = htmlEl('div', 'sbx-popover-layers');
  const layerInputs = new Map();
  for (const def of LAYER_DEFS) {
    const row = htmlEl('label', 'sbx-popover-row');
    const cb = document.createElement('input');
    cb.type = 'checkbox';
    cb.checked = Boolean(layers[def.key]);
    cb.addEventListener('change', () => onToggleLayer?.(def.key, cb.checked));
    layerInputs.set(def.key, cb);
    row.append(cb, htmlEl('span', '', def.label));
    layerList.append(row);
  }

  layerPopover.append(popoverHead, presetRow, layerList);
  layerWrap.append(trRow, layerPopover);

  function closeLayerPopover() {
    layerPopover.hidden = true;
    layerTrigger.setAttribute('aria-expanded', 'false');
    layerTrigger.classList.remove('active');
  }

  layerTrigger.addEventListener('click', (e) => {
    e.stopPropagation();
    const opening = layerPopover.hidden;
    layerPopover.hidden = !opening;
    layerTrigger.setAttribute('aria-expanded', opening ? 'true' : 'false');
    layerTrigger.classList.toggle('active', opening);
  });
  layerClose.addEventListener('click', closeLayerPopover);

  const legendBox = htmlEl('aside', 'sbx-map-legend collapsed');
  legendBox.setAttribute('aria-label', '政权图例');
  const legendHead = htmlEl('div', 'sbx-map-legend-head');
  const legendTitle = htmlEl('span', 'sbx-map-legend-title', '政权图例');
  const legendToggle = htmlEl('button', 'sbx-map-legend-toggle', '图例');
  legendToggle.type = 'button';
  legendToggle.setAttribute('aria-expanded', 'false');
  legendHead.append(legendTitle, legendToggle);
  const legendList = htmlEl('div', 'sbx-map-legend-list');
  legendBox.append(legendHead, legendList);

  legendToggle.addEventListener('click', () => {
    const collapsed = legendBox.classList.toggle('collapsed');
    legendToggle.textContent = collapsed ? '图例' : '收起';
    legendToggle.setAttribute('aria-expanded', collapsed ? 'false' : 'true');
  });

  const drawHud = htmlEl('div', 'sbx-draw-hud');
  drawHud.hidden = true;
  const drawHint = htmlEl('span', 'sbx-draw-hint', '点击地图添加线路顶点（至少 2 点）');
  const drawUndoBtn = htmlEl('button', 'sbx-hud-btn', '退一点');
  drawUndoBtn.type = 'button';
  const drawFinishBtn = htmlEl('button', 'sbx-hud-btn sbx-hud-btn-primary', '完成线路');
  drawFinishBtn.type = 'button';
  const drawCancelBtn = htmlEl('button', 'sbx-hud-btn', '取消');
  drawCancelBtn.type = 'button';
  drawHud.append(drawHint, drawUndoBtn, drawFinishBtn, drawCancelBtn);

  return {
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
  };
}

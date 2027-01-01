export function attachMapInteractions({
  svg,
  stageEl,
  coordBadge,
  zoomInBtn,
  zoomOutBtn,
  zoomResetBtn,
  drawUndoBtn,
  drawFinishBtn,
  drawCancelBtn,
  callbacks,
  getBasemap,
  getWorld,
  getEditEnabled,
  getMode,
  getPaintRegionId,
  getVb,
  setVb,
  getDrawPts,
  setDrawPts,
  clientToSvg,
  unproject,
  clampViewBox,
  cancelAnim,
  applyViewBox,
  zoomAt,
  setPreset,
  closeLayerPopover,
  renderMarkers,
  renderDrawPreview,
}) {
  const activePointers = new Map();
  let panOrigin = null;
  let pinchStart = null;
  let markerDrag = null;

  const pointerDist = (a, b) => Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);

  function handleMapClick(event) {
    const basemap = getBasemap();
    const world = getWorld();
    if (!basemap || !world) return;
    const [sx, sy] = clientToSvg(event.clientX, event.clientY);
    const [lng, lat] = unproject(sx, sy);
    const editEnabled = getEditEnabled();
    const mode = getMode();

    if (editEnabled && mode === 'place') {
      callbacks.onPlaceMarker?.(Number(lng.toFixed(3)), Number(lat.toFixed(3)));
      return;
    }
    if (editEnabled && mode === 'draw') {
      const pts = getDrawPts();
      pts.push([Number(lng.toFixed(3)), Number(lat.toFixed(3))]);
      renderDrawPreview();
      return;
    }
    const unitPath = event.target.closest?.('.sbx-unit');
    if (editEnabled && mode === 'paint') {
      const paintRegionId = getPaintRegionId();
      if (unitPath && paintRegionId) callbacks.onPaintUnit?.(unitPath.dataset.unitId, paintRegionId);
      return;
    }
    const mkGroup = event.target.closest?.('.sbx-marker');
    if (mkGroup) { callbacks.onSelectMarker?.(mkGroup.dataset.markerId); return; }
    const lnGroup = event.target.closest?.('.sbx-line-group');
    if (lnGroup) { callbacks.onSelectLine?.(lnGroup.dataset.lineId); return; }
    if (unitPath) { callbacks.onSelectUnit?.(unitPath.dataset.unitId); return; }
    callbacks.onClearSelection?.();
  }

  svg.addEventListener('pointerdown', (event) => {
    if (!getBasemap()) return;
    closeLayerPopover();
    cancelAnim();
    if (event.pointerType === 'mouse' && event.button !== 0) return;

    activePointers.set(event.pointerId, { clientX: event.clientX, clientY: event.clientY });

    if (activePointers.size === 2) {
      panOrigin = null;
      markerDrag = null;
      const [p1, p2] = Array.from(activePointers.values());
      const [mx, my] = clientToSvg((p1.clientX + p2.clientX) / 2, (p1.clientY + p2.clientY) / 2);
      pinchStart = { dist: Math.max(1, pointerDist(p1, p2)), midSvg: [mx, my], vbStart: { ...getVb() } };
      return;
    }

    const mkGroup = event.target.closest?.('.sbx-marker');
    const mode = getMode();
    if (mkGroup && getEditEnabled() && (mode === 'browse' || mode === 'place')) {
      const mkId = mkGroup.dataset.markerId;
      if (getWorld()?.markers?.find((m) => m.id === mkId)) {
        svg.setPointerCapture(event.pointerId);
        markerDrag = { id: mkId, startX: event.clientX, startY: event.clientY, moved: false, el: mkGroup };
        return;
      }
    }

    svg.setPointerCapture(event.pointerId);
    panOrigin = { startX: event.clientX, startY: event.clientY, vbStart: { ...getVb() }, moved: false };
  });

  svg.addEventListener('pointermove', (event) => {
    if (!getBasemap()) return;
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
      setVb(clampViewBox({
        x: pinchStart.midSvg[0] - rx * newW,
        y: pinchStart.midSvg[1] - ry * newH,
        w: newW,
        h: newH,
      }));
      applyViewBox();
      return;
    }

    if (markerDrag) {
      if (Math.hypot(event.clientX - markerDrag.startX, event.clientY - markerDrag.startY) > 5) markerDrag.moved = true;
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
        setVb(clampViewBox({
          x: panOrigin.vbStart.x - dxPx / scale,
          y: panOrigin.vbStart.y - dyPx / scale,
          w: panOrigin.vbStart.w,
          h: panOrigin.vbStart.h,
        }));
        applyViewBox();
      }
    }
  });

  svg.addEventListener('pointerup', (event) => {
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
      if (!pan.moved) handleMapClick(event);
    }
  });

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
    if (!getBasemap()) return;
    event.preventDefault();
    const [cx, cy] = clientToSvg(event.clientX, event.clientY);
    zoomAt(event.deltaY < 0 ? 0.84 : 1.19, cx, cy);
  }, { passive: false });

  svg.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter' && event.key !== ' ') return;
    const mkGroup = event.target.closest?.('.sbx-marker');
    if (mkGroup) {
      event.preventDefault();
      callbacks.onSelectMarker?.(mkGroup.dataset.markerId);
    }
  });

  zoomInBtn.addEventListener('click', () => {
    const vb = getVb();
    zoomAt(0.75, vb.x + vb.w / 2, vb.y + vb.h / 2);
  });
  zoomOutBtn.addEventListener('click', () => {
    const vb = getVb();
    zoomAt(1.33, vb.x + vb.w / 2, vb.y + vb.h / 2);
  });
  zoomResetBtn.addEventListener('click', () => setPreset('global'));

  drawUndoBtn.addEventListener('click', () => {
    getDrawPts().pop();
    renderDrawPreview();
  });
  drawFinishBtn.addEventListener('click', () => {
    const pts = getDrawPts();
    if (pts.length < 2) return;
    const copy = pts.slice();
    setDrawPts([]);
    renderDrawPreview();
    callbacks.onFinishDraw?.(copy);
  });
  drawCancelBtn.addEventListener('click', () => {
    setDrawPts([]);
    renderDrawPreview();
    callbacks.onCancelDraw?.();
  });

  let resizeRaf = 0;
  function refreshLayout({ immediate = false } = {}) {
    const run = () => {
      const rect = stageEl.getBoundingClientRect();
      if (rect.width && rect.height) applyViewBox();
    };
    if (immediate) {
      if (resizeRaf) { cancelAnimationFrame(resizeRaf); resizeRaf = 0; }
      run();
      return;
    }
    if (resizeRaf) cancelAnimationFrame(resizeRaf);
    resizeRaf = requestAnimationFrame(() => { resizeRaf = 0; run(); });
  }

  if (typeof ResizeObserver !== 'undefined') {
    new ResizeObserver(() => refreshLayout()).observe(stageEl);
  }

  return { refreshLayout };
}

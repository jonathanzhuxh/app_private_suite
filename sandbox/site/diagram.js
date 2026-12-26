const SVG_NS = 'http://www.w3.org/2000/svg';

function svgEl(tag, attrs = {}, text) {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [key, val] of Object.entries(attrs)) {
    if (val !== undefined && val !== null) node.setAttribute(key, String(val));
  }
  if (text !== undefined) node.textContent = text;
  return node;
}

function createEl(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function computeAnchorPair(a, b) {
  const ax = a.x + a.w / 2;
  const ay = a.y + a.h / 2;
  const bx = b.x + b.w / 2;
  const by = b.y + b.h / 2;
  const dx = bx - ax;
  const dy = by - ay;

  if (Math.abs(dy) >= Math.abs(dx) * 0.55) {
    const startY = dy >= 0 ? a.y + a.h : a.y;
    const endY = dy >= 0 ? b.y : b.y + b.h;
    const midY = (startY + endY) / 2;
    return {
      d: `M ${ax} ${startY} C ${ax} ${midY}, ${bx} ${midY}, ${bx} ${endY}`,
      lx: (ax + bx) / 2,
      ly: midY,
    };
  }

  const startX = dx >= 0 ? a.x + a.w : a.x;
  const endX = dx >= 0 ? b.x : b.x + b.w;
  const midX = (startX + endX) / 2;
  return {
    d: `M ${startX} ${ay} C ${midX} ${ay}, ${midX} ${by}, ${endX} ${by}`,
    lx: midX,
    ly: (ay + by) / 2,
  };
}

function splitSublabel(text, boxWidth) {
  const raw = String(text || '').trim();
  if (!raw) return [];
  const maxChars = Math.max(8, Math.floor((boxWidth - 20) / 11.5));
  if (raw.length <= maxChars) return [raw];
  const sep = raw.indexOf('·');
  if (sep > 0 && sep < raw.length - 1) {
    const first = raw.slice(0, sep).trim();
    const second = raw.slice(sep + 1).trim();
    if (first.length <= maxChars + 2 && second.length <= maxChars + 4) {
      return [first, second];
    }
  }
  return [raw.slice(0, maxChars), raw.slice(maxChars, maxChars * 2)];
}

export function createDiagramWidget(diagram) {
  const wrapper = createEl('div', 'sbx-diagram-wrap');
  const stage = createEl('div', 'sbx-svg-stage');

  const width = Number(diagram?.width) || 920;
  const height = Number(diagram?.height) || 560;
  const groups = Array.isArray(diagram?.groups) ? diagram.groups : [];
  const nodes = Array.isArray(diagram?.nodes) ? diagram.nodes : [];
  const edges = Array.isArray(diagram?.edges) ? diagram.edges : [];

  const svg = svgEl('svg', {
    class: 'sbx-svg',
    viewBox: `0 0 ${width} ${height}`,
    role: 'img',
    'aria-label': diagram?.title || '制度架构图',
  });

  const defs = svgEl('defs');
  const addMarker = (id, color) => {
    const marker = svgEl('marker', {
      id,
      viewBox: '0 0 10 10',
      refX: '8.5',
      refY: '5',
      markerWidth: '6',
      markerHeight: '6',
      orient: 'auto-start-reverse',
    });
    marker.append(svgEl('path', { d: 'M 0 1.5 L 8.5 5 L 0 8.5 z', fill: color }));
    defs.append(marker);
  };
  addMarker('sbx-arrow-muted', '#cbd5e1');
  addMarker('sbx-arrow-active', '#0f766e');
  svg.append(defs);

  const groupLayer = svgEl('g');
  for (const g of groups) {
    groupLayer.append(
      svgEl('rect', {
        class: 'sbx-svg-group',
        x: g.x,
        y: g.y,
        width: g.w,
        height: g.h,
        rx: 8,
      }),
      svgEl(
        'text',
        {
          class: 'sbx-svg-group-label',
          x: g.x + 14,
          y: g.y + 20,
        },
        g.label,
      ),
    );
  }
  svg.append(groupLayer);

  const nodeMap = new Map(nodes.map((n) => [n.id, n]));
  const edgeEls = [];
  const edgeLayer = svgEl('g');

  for (const edge of edges) {
    const fromNode = nodeMap.get(edge.from);
    const toNode = nodeMap.get(edge.to);
    if (!fromNode || !toNode) continue;
    const geom = computeAnchorPair(fromNode, toNode);
    const path = svgEl('path', {
      class: 'sbx-svg-edge',
      d: geom.d,
      'data-style': edge.style === 'dashed' ? 'dashed' : 'solid',
      'marker-end': 'url(#sbx-arrow-muted)',
    });
    edgeLayer.append(path);

    let labelText = null;
    if (edge.label) {
      const approxW = Math.max(36, edge.label.length * 12 + 12);
      const labelBg = svgEl('rect', {
        class: 'sbx-svg-edge-bg',
        x: geom.lx - approxW / 2,
        y: geom.ly - 9,
        width: approxW,
        height: 18,
        rx: 4,
      });
      labelText = svgEl(
        'text',
        {
          class: 'sbx-svg-edge-label',
          x: geom.lx,
          y: geom.ly,
        },
        edge.label,
      );
      edgeLayer.append(labelBg, labelText);
    }
    edgeEls.push({ edge, path, labelText });
  }
  svg.append(edgeLayer);

  const detailPanel = createEl('div', 'sbx-diagram-detail');
  detailPanel.setAttribute('role', 'region');
  detailPanel.setAttribute('aria-live', 'polite');

  const detailHead = createEl('div', 'sbx-diagram-detail-head');
  const detailTitle = createEl('h3', 'sbx-diagram-detail-title');
  const detailRole = createEl('span', 'sbx-diagram-detail-role');
  detailHead.append(detailTitle, detailRole);
  const detailText = createEl('p', 'sbx-diagram-detail-text');
  detailPanel.append(detailHead, detailText);

  const nodeLayer = svgEl('g');
  const nodeEls = [];

  function selectNode(nodeId) {
    const target = nodeMap.get(nodeId) || nodes[0];
    if (!target) return;

    for (const item of nodeEls) {
      const isSelected = item.node.id === target.id;
      item.group.dataset.selected = isSelected ? 'true' : 'false';
      item.group.setAttribute('aria-pressed', isSelected ? 'true' : 'false');
    }

    for (const item of edgeEls) {
      const connected = item.edge.from === target.id || item.edge.to === target.id;
      item.path.dataset.connected = connected ? 'true' : 'false';
      item.path.dataset.dimmed = connected ? 'false' : 'true';
      item.path.setAttribute('marker-end', connected ? 'url(#sbx-arrow-active)' : 'url(#sbx-arrow-muted)');
      if (item.labelText) {
        item.labelText.dataset.connected = connected ? 'true' : 'false';
      }
    }

    detailTitle.textContent = target.label;
    detailRole.textContent = target.role || '制度节点';
    detailText.textContent = target.detail || target.sublabel || '';
  }

  for (const node of nodes) {
    const group = svgEl('g', {
      class: 'sbx-svg-node',
      'data-node-id': node.id,
      'data-tone': node.tone || 'slate',
      tabindex: '0',
      role: 'button',
      'aria-pressed': 'false',
      'aria-label': `${node.label}：${node.role || node.sublabel || ''}`,
    });

    const hitH = Math.max(50, Number(node.h) || 50);
    const hitY = node.y - Math.max(0, (hitH - node.h) / 2);
    if (hitH > node.h) {
      group.append(
        svgEl('rect', {
          x: node.x,
          y: hitY,
          width: node.w,
          height: hitH,
          rx: 6,
          fill: 'transparent',
        }),
      );
    }

    group.append(
      svgEl('rect', {
        class: 'sbx-svg-node-box',
        x: node.x,
        y: node.y,
        width: node.w,
        height: node.h,
        rx: 6,
      }),
    );

    const subLines = splitSublabel(node.sublabel, node.w);
    const titleY = subLines.length > 1 ? node.y + 21 : node.y + 25;
    group.append(
      svgEl(
        'text',
        {
          class: 'sbx-svg-node-title',
          x: node.x + node.w / 2,
          y: titleY,
        },
        node.label,
      ),
    );

    subLines.forEach((line, idx) => {
      group.append(
        svgEl(
          'text',
          {
            class: 'sbx-svg-node-sub',
            x: node.x + node.w / 2,
            y: titleY + 17 + idx * 14,
          },
          line,
        ),
      );
    });

    group.addEventListener('click', () => selectNode(node.id));
    group.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        selectNode(node.id);
      }
    });

    nodeLayer.append(group);
    nodeEls.push({ node, group });
  }
  svg.append(nodeLayer);

  stage.append(svg);
  wrapper.append(stage, detailPanel);

  if (nodes.length > 0) {
    selectNode(nodes[0].id);
  }

  return wrapper;
}

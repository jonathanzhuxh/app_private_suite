export const VALID_TABS = Object.freeze([
  'regions',
  'military',
  'corridors',
  'central',
  'local',
  'policy',
  'docs',
]);

export const SPATIAL_TABS = new Set(['regions', 'military', 'corridors']);
export const INST_TABS = new Set(['central', 'local', 'policy']);

export const TOPIC_LAYER_PRESETS = Object.freeze({
  regions: {
    fill: true,
    daoBorders: true,
    rivers: true,
    capitals: true,
    lines: false,
    alliances: false,
    allBases: false,
    softFill: false,
  },
  military: {
    fill: true,
    daoBorders: false,
    rivers: true,
    capitals: true,
    allBases: true,
    lines: true,
    alliances: false,
    softFill: true,
  },
  corridors: {
    fill: true,
    daoBorders: false,
    rivers: true,
    capitals: true,
    lines: true,
    alliances: true,
    allBases: false,
    softFill: true,
  },
});

export const TAB_TITLES = Object.freeze({
  regions: '行政区划 · 架空 2000 · Sandbox',
  military: '军事部署 · 架空 2000 · Sandbox',
  corridors: '交通走廊 · 架空 2000 · Sandbox',
  central: '中央制度 · 架空 2000 · Sandbox',
  local: '地方制度 · 架空 2000 · Sandbox',
  policy: '基本国策 · 架空 2000 · Sandbox',
  docs: '文库 · 架空 2000 · Sandbox',
});

export function normalizeTab(raw) {
  if (raw === 'split' || raw === 'map') return 'regions';
  if (raw === 'inst') return 'central';
  if (raw === 'reader') return 'docs';
  return VALID_TABS.includes(raw) ? raw : 'regions';
}

export function tabUrl(tab, docId = '') {
  const cleanTab = normalizeTab(tab);
  const params = new URLSearchParams();
  if (cleanTab !== 'regions') params.set('tab', cleanTab);
  if (cleanTab === 'docs' && docId) params.set('doc', docId);
  const qs = params.toString();
  return qs ? `/sandbox/?${qs}` : '/sandbox/';
}

export function parseRouteFromLocation() {
  const params = new URLSearchParams(location.search);
  const tab = normalizeTab(params.get('tab'));
  const doc = params.get('doc') || '';
  return { tab, doc };
}

export function buildDocIndex(data) {
  const map = new Map();
  const all = [...(data?.coreDocs || []), ...(data?.archiveDocs || [])];
  for (const doc of all) {
    map.set(doc.title, { doc });
    map.set(doc.id, { doc });
  }
  const wp = all.find((d) => d.id === '2025-whitepaper');
  if (wp) map.set('3-政治制度', { doc: wp });
  return map;
}

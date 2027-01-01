export const VALID_TABS = Object.freeze([
  'map',
  'regions',
  'military',
  'corridors',
  'foreign',
  'central',
  'local',
  'policy',
  'docs',
]);

export const ATLAS_TABS = new Set(['regions', 'military', 'corridors', 'foreign']);
export const INST_TABS = new Set(['central', 'local', 'policy']);

export const MAP_LAYER_PRESETS = Object.freeze({
  regions: {
    label: '区划',
    fill: true,
    daoBorders: true,
    rivers: true,
    capitals: true,
    lines: false,
    alliances: false,
    allBases: false,
    mountains: false,
    modernProvinces: false,
    softFill: false,
  },
  military: {
    label: '军事',
    fill: true,
    daoBorders: false,
    rivers: true,
    capitals: true,
    lines: true,
    alliances: false,
    allBases: true,
    mountains: false,
    modernProvinces: false,
    softFill: true,
  },
  corridors: {
    label: '交通',
    fill: true,
    daoBorders: false,
    rivers: true,
    capitals: true,
    lines: true,
    alliances: true,
    allBases: false,
    mountains: false,
    modernProvinces: false,
    softFill: true,
  },
  overview: {
    label: '全览',
    fill: true,
    daoBorders: true,
    rivers: true,
    capitals: true,
    lines: true,
    alliances: true,
    allBases: true,
    mountains: true,
    modernProvinces: false,
    softFill: false,
  },
});

export const TAB_TITLES = Object.freeze({
  map: '地图 · 架空东亚 · Sandbox',
  regions: '行政区划 · 架空东亚 · Sandbox',
  military: '军事部署 · 架空东亚 · Sandbox',
  corridors: '交通走廊 · 架空东亚 · Sandbox',
  foreign: '国际关系 · 架空东亚 · Sandbox',
  central: '中央制度 · 架空东亚 · Sandbox',
  local: '地方制度 · 架空东亚 · Sandbox',
  policy: '基本国策 · 架空东亚 · Sandbox',
  docs: '文库 · 架空东亚 · Sandbox',
});

export function normalizeTab(raw) {
  if (raw === 'split' || raw === 'map') return 'map';
  if (raw === 'inst') return 'central';
  if (raw === 'reader') return 'docs';
  return VALID_TABS.includes(raw) ? raw : 'map';
}

export function tabUrl(tab, docId = '') {
  const cleanTab = normalizeTab(tab);
  const params = new URLSearchParams();
  if (cleanTab !== 'map') params.set('tab', cleanTab);
  if (cleanTab === 'docs' && docId) params.set('doc', docId);
  const qs = params.toString();
  return qs ? `/modules/sandbox/?${qs}` : '/modules/sandbox/';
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

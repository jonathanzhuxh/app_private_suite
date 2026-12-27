export const DEFAULT_DOMAIN = 'jonathanzhuxh.com';

const TIER_VALUES = new Set(['tier0', 'core', 'general', 'disposable']);
const EMAIL_TYPE_VALUES = new Set(['domain', 'native', 'relay']);
const AUTH_VALUES = new Set(['password', 'passkey', 'sso-apple', 'sso-google', 'sso-github', 'other']);
const STATUS_VALUES = new Set(['todo', 'email-done', 'done', 'closed']);

export const SORT_OPTIONS = Object.freeze([
  { value: 'updated-asc', label: '待更新优先' },
  { value: 'updated-desc', label: '最近更新' },
  { value: 'group', label: '按分组' },
  { value: 'name-asc', label: '名称 A–Z' },
  { value: 'name-desc', label: '名称 Z–A' },
]);

export const UPDATE_FILTER_OPTIONS = Object.freeze([
  { value: 'all', label: '全部' },
  { value: 'pending', label: '未标记' },
  { value: 'updated', label: '已更新' },
]);

export const SUGGESTED_GROUPS = Object.freeze(['A', 'B', 'C', 'D', 'E']);
export const UNGROUPED_VALUE = '__ungrouped__';

export function createEmptyRegistry() {
  return {
    version: 1,
    defaultDomain: DEFAULT_DOMAIN,
    updatedAt: new Date().toISOString(),
    items: [],
  };
}

export function normalizeDomain(raw) {
  let value = String(raw || '').trim().toLowerCase()
    .replace(/^mailto:/, '').replace(/^.*@/, '').replace(/^https?:\/\//, '');
  value = value.split('/')[0].split(':')[0].replace(/^\.+|\.+$/g, '');
  return /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/.test(value)
    ? value
    : DEFAULT_DOMAIN;
}

export function isValidDomainInput(raw) {
  const cleaned = String(raw || '').trim().toLowerCase()
    .replace(/^https?:\/\//, '').split('/')[0].replace(/^\.+|\.+$/g, '');
  return Boolean(cleaned) && normalizeDomain(cleaned) === cleaned;
}

const pickEnum = (set, value, fallback) => (set.has(value) ? value : fallback);
const normalizeDate = (raw) => (/^\d{4}-\d{2}-\d{2}$/.test(String(raw ?? '').trim()) ? String(raw).trim() : '');

export function createItemId(service) {
  const slug = String(service || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 24) || 'item';
  return `acc-${slug}-${Math.random().toString(36).slice(2, 6)}`;
}

export function todayIsoDate() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function normalizeItem(raw, index = 0) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const service = String(src.service ?? '').trim();
  return {
    id: String(src.id ?? '').trim() || `acc-item-${index + 1}`,
    service: service || '未命名服务',
    site: String(src.site ?? '').trim(),
    tier: pickEnum(TIER_VALUES, src.tier, 'general'),
    group: String(src.group ?? '').trim(),
    username: String(src.username ?? '').trim(),
    email: String(src.email ?? '').trim(),
    nativeEmail: String(src.nativeEmail ?? '').trim(),
    emailType: pickEnum(EMAIL_TYPE_VALUES, src.emailType, 'native'),
    auth: pickEnum(AUTH_VALUES, src.auth, 'password'),
    status: pickEnum(STATUS_VALUES, src.status, 'todo'),
    passwordUpdatedAt: normalizeDate(src.passwordUpdatedAt),
    note: String(src.note ?? '').trim(),
  };
}

export function normalizeRegistry(raw) {
  const src = raw && typeof raw === 'object' ? raw : {};
  return {
    version: 1,
    defaultDomain: normalizeDomain(src.defaultDomain),
    updatedAt: typeof src.updatedAt === 'string' && src.updatedAt ? src.updatedAt : new Date().toISOString(),
    items: Array.isArray(src.items) ? src.items.map((item, idx) => normalizeItem(item, idx)) : [],
  };
}

export function serializeRegistry(data) {
  return {
    version: 1,
    defaultDomain: normalizeDomain(data.defaultDomain),
    updatedAt: data.updatedAt,
    items: data.items.map((item) => ({
      id: item.id,
      service: item.service,
      site: item.site || '',
      tier: item.tier || 'general',
      group: String(item.group ?? '').trim(),
      username: String(item.username ?? '').trim(),
      email: item.email,
      nativeEmail: String(item.nativeEmail ?? '').trim(),
      emailType: item.emailType || 'native',
      auth: item.auth || 'password',
      status: item.status || (item.passwordUpdatedAt ? 'done' : 'todo'),
      passwordUpdatedAt: normalizeDate(item.passwordUpdatedAt),
      note: item.note || '',
    })),
  };
}

export function computeStats(items) {
  let updated = 0;
  for (const item of items) if (item.passwordUpdatedAt) updated += 1;
  return { total: items.length, updated, pending: items.length - updated };
}

export function getGroupNames(items) {
  const set = new Set();
  for (const item of items) {
    const g = String(item.group ?? '').trim();
    if (g) set.add(g);
  }
  return [...set].sort((a, b) => a.localeCompare(b, 'zh-Hans-CN', { sensitivity: 'base' }));
}

export function filterItems(items, { query = '', updatedFilter = 'all', groupFilter = 'all' } = {}) {
  const q = query.trim().toLowerCase();
  return items.filter((item) => {
    if (updatedFilter === 'pending' && item.passwordUpdatedAt) return false;
    if (updatedFilter === 'updated' && !item.passwordUpdatedAt) return false;
    if (groupFilter === UNGROUPED_VALUE && item.group) return false;
    if (groupFilter !== 'all' && groupFilter !== UNGROUPED_VALUE && item.group !== groupFilter) return false;
    if (q) {
      const hay = `${item.service} ${item.username} ${item.email} ${item.nativeEmail} ${item.group}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
}

export function sortItems(items, sortBy = 'updated-asc') {
  const copy = [...items];
  const compareName = (a, b) => a.service.localeCompare(b.service, 'zh-Hans-CN', { sensitivity: 'base' });
  copy.sort((a, b) => {
    if (sortBy === 'name-asc') return compareName(a, b);
    if (sortBy === 'name-desc') return compareName(b, a);
    if (sortBy === 'group') {
      const ga = a.group || '';
      const gb = b.group || '';
      if (ga && !gb) return -1;
      if (!ga && gb) return 1;
      const gDiff = ga.localeCompare(gb, 'zh-Hans-CN', { sensitivity: 'base' });
      return gDiff !== 0 ? gDiff : compareName(a, b);
    }
    const da = a.passwordUpdatedAt || '';
    const db = b.passwordUpdatedAt || '';
    if (sortBy === 'updated-desc') {
      if (da && !db) return -1;
      if (!da && db) return 1;
      return da !== db ? db.localeCompare(da) : compareName(a, b);
    }
    if (!da && db) return -1;
    if (da && !db) return 1;
    return da !== db ? da.localeCompare(db) : compareName(a, b);
  });
  return copy;
}

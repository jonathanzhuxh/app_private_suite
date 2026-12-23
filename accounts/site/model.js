export const DEFAULT_DOMAIN = 'jonathanzhuxh.com';

export const TIER_OPTIONS = Object.freeze([
  { value: 'tier0', label: '根账号' },
  { value: 'core', label: '核心' },
  { value: 'general', label: '普通' },
  { value: 'disposable', label: '临时' },
]);

export const EMAIL_TYPE_OPTIONS = Object.freeze([
  { value: 'domain', label: '私有域名' },
  { value: 'native', label: '原生邮箱' },
  { value: 'relay', label: '转发/隐藏' },
]);

export const AUTH_OPTIONS = Object.freeze([
  { value: 'password', label: '密码' },
  { value: 'passkey', label: '通行密钥' },
  { value: 'sso-apple', label: 'Apple 登录' },
  { value: 'sso-google', label: 'Google 登录' },
  { value: 'sso-github', label: 'GitHub 登录' },
  { value: 'other', label: '其他' },
]);

export const TWO_FACTOR_OPTIONS = Object.freeze([
  { value: 'none', label: '未开启' },
  { value: 'totp', label: 'TOTP 验证器' },
  { value: 'passkey', label: '通行密钥' },
  { value: 'sms', label: '短信验证码' },
  { value: 'hardware', label: '硬件密钥' },
]);

export const STATUS_OPTIONS = Object.freeze([
  { value: 'todo', label: '待迁移' },
  { value: 'email-done', label: '邮箱已迁' },
  { value: 'done', label: '已完成' },
  { value: 'closed', label: '已注销' },
]);

export const TIER_MAP = new Map(TIER_OPTIONS.map((o) => [o.value, o.label]));
export const EMAIL_TYPE_MAP = new Map(EMAIL_TYPE_OPTIONS.map((o) => [o.value, o.label]));
export const AUTH_MAP = new Map(AUTH_OPTIONS.map((o) => [o.value, o.label]));
export const TWO_FACTOR_MAP = new Map(TWO_FACTOR_OPTIONS.map((o) => [o.value, o.label]));
export const STATUS_MAP = new Map(STATUS_OPTIONS.map((o) => [o.value, o.label]));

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

const COMMON_SUBDOMAINS = new Set([
  'www', 'dash', 'account', 'accounts', 'app', 'login', 'auth', 'my',
  'console', 'portal', 'id', 'cloud', 'mail', 'store', 'support', 'signin', 'sso',
]);

const MULTI_PART_TLDS = new Set([
  'co.uk', 'org.uk', 'gov.uk', 'ac.uk', 'com.cn', 'net.cn', 'org.cn',
  'com.sg', 'com.hk', 'com.tw', 'com.au', 'co.jp', 'ne.jp', 'or.jp',
]);

export function createEmptyRegistry() {
  return {
    version: 1,
    defaultDomain: DEFAULT_DOMAIN,
    updatedAt: new Date().toISOString(),
    items: [],
  };
}

export function normalizeDomain(raw) {
  let value = String(raw || '').trim().toLowerCase();
  value = value.replace(/^mailto:/, '').replace(/^.*@/, '').replace(/^https?:\/\//, '');
  value = value.split('/')[0].split(':')[0].replace(/^\.+|\.+$/g, '');
  if (!/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/.test(value)) {
    return DEFAULT_DOMAIN;
  }
  return value;
}

export function isValidDomainInput(raw) {
  const cleaned = String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, '')
    .split('/')[0]
    .replace(/^\.+|\.+$/g, '');
  return Boolean(cleaned) && normalizeDomain(cleaned) === cleaned;
}

function pickEnum(map, value, fallback) {
  return map.has(value) ? value : fallback;
}

export function slugifyCandidate(site, service) {
  const rawSite = String(site || '').trim();
  if (rawSite) {
    try {
      const url = new URL(/^https?:\/\//i.test(rawSite) ? rawSite : `https://${rawSite}`);
      let parts = url.hostname.toLowerCase().split('.').filter(Boolean);
      while (parts.length > 2 && COMMON_SUBDOMAINS.has(parts[0])) {
        parts = parts.slice(1);
      }
      if (parts.length >= 3 && MULTI_PART_TLDS.has(`${parts[parts.length - 2]}.${parts[parts.length - 1]}`)) {
        parts = parts.slice(0, -2);
      } else if (parts.length >= 2) {
        parts = parts.slice(0, -1);
      }
      const siteSlug = parts.join('-').replace(/[^a-z0-9-]+/g, '-').replace(/^-+|-+$/g, '');
      if (siteSlug) return siteSlug;
    } catch {
      // Fall back to service name.
    }
  }
  const serviceSlug = String(service || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return serviceSlug || 'account';
}

export function createItemId(service, site) {
  const base = slugifyCandidate(site, service).slice(0, 24) || 'item';
  const rand = Math.random().toString(36).slice(2, 6);
  return `acc-${base}-${rand}`;
}

export function generateDomainEmail(service, site, defaultDomain) {
  const slug = slugifyCandidate(site, service);
  return `${slug}@${normalizeDomain(defaultDomain)}`;
}

function normalizeDate(raw) {
  const value = String(raw ?? '').trim();
  return /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : '';
}

export function todayIsoDate() {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export const SUGGESTED_GROUPS = Object.freeze(['A', 'B', 'C', 'D', 'E']);

export function normalizeItem(raw, index = 0) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const service = String(src.service ?? '').trim();
  const site = String(src.site ?? '').trim();
  const id = String(src.id ?? '').trim() || `acc-item-${index + 1}`;
  return {
    id,
    service: service || '未命名服务',
    site,
    tier: pickEnum(TIER_MAP, src.tier, 'general'),
    group: String(src.group ?? '').trim(),
    username: String(src.username ?? '').trim(),
    email: String(src.email ?? '').trim(),
    nativeEmail: String(src.nativeEmail ?? '').trim(),
    emailType: pickEnum(EMAIL_TYPE_MAP, src.emailType, 'native'),
    auth: pickEnum(AUTH_MAP, src.auth, 'password'),
    twoFactor: pickEnum(TWO_FACTOR_MAP, src.twoFactor, 'none'),
    status: pickEnum(STATUS_MAP, src.status, 'todo'),
    passwordUpdatedAt: normalizeDate(src.passwordUpdatedAt),
    note: String(src.note ?? '').trim(),
  };
}

export function normalizeRegistry(raw) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const items = Array.isArray(src.items) ? src.items.map((item, idx) => normalizeItem(item, idx)) : [];
  return {
    version: 1,
    defaultDomain: normalizeDomain(src.defaultDomain),
    updatedAt: typeof src.updatedAt === 'string' && src.updatedAt ? src.updatedAt : new Date().toISOString(),
    items,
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
      twoFactor: item.twoFactor,
      status: item.status || (item.passwordUpdatedAt ? 'done' : 'todo'),
      passwordUpdatedAt: normalizeDate(item.passwordUpdatedAt),
      note: item.note || '',
    })),
  };
}

export function safeSiteHref(rawSite) {
  const value = String(rawSite ?? '').trim();
  if (!value) return '';
  const candidate = /^https?:\/\//i.test(value) ? value : `https://${value}`;
  try {
    const url = new URL(candidate);
    if (!['https:', 'http:'].includes(url.protocol)) return '';
    if (url.username || url.password) return '';
    return url.toString();
  } catch {
    return '';
  }
}

export function formatSiteLabel(rawSite) {
  return String(rawSite ?? '')
    .trim()
    .replace(/^https?:\/\//i, '')
    .replace(/\/+$/, '');
}

export function computeStats(items) {
  const total = items.length;
  let updated = 0;
  for (const item of items) {
    if (item.passwordUpdatedAt) updated += 1;
  }
  const pending = total - updated;
  return { total, updated, pending };
}

export const UNGROUPED_VALUE = '__ungrouped__';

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
  const compareGroup = (a, b) => {
    const ga = a.group || '';
    const gb = b.group || '';
    if (ga && !gb) return -1;
    if (!ga && gb) return 1;
    return ga.localeCompare(gb, 'zh-Hans-CN', { sensitivity: 'base' });
  };
  copy.sort((a, b) => {
    if (sortBy === 'name-asc') return compareName(a, b);
    if (sortBy === 'name-desc') return compareName(b, a);
    if (sortBy === 'group') {
      const gDiff = compareGroup(a, b);
      if (gDiff !== 0) return gDiff;
      return compareName(a, b);
    }
    const da = a.passwordUpdatedAt || '';
    const db = b.passwordUpdatedAt || '';
    if (sortBy === 'updated-desc') {
      if (da && !db) return -1;
      if (!da && db) return 1;
      if (da !== db) return db.localeCompare(da);
      return compareName(a, b);
    }
    // updated-asc: unmarked first, then oldest updated date first
    if (!da && db) return -1;
    if (da && !db) return 1;
    if (da !== db) return da.localeCompare(db);
    return compareName(a, b);
  });
  return copy;
}


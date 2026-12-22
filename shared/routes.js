import { createRouter } from '/shared/routes-core.js?v=1';

export const PRIVATE_MODULES = Object.freeze([
  { slug: 'memory', title: 'Memory', subtitle: '把走过的路好好记下', path: '/memory/' },
  { slug: 'career', title: 'Career', subtitle: '履历与作品集统一维护', path: '/career/' },
  { slug: 'newspaper', title: 'Newspaper', subtitle: '每日加密简报与专题', path: '/newspaper/' },
]);

export const PRIVATE_SYSTEM_CARDS = Object.freeze([
  { slug: 'security', title: '安全设置', subtitle: '改密码、通行密钥与存档', path: '/settings/?tab=security' },
  { slug: 'sync', title: '数据同步', subtitle: '回写令牌统一配置管理', path: '/settings/?tab=sync' },
  { slug: 'keys', title: '应用密钥', subtitle: '管理各应用加密公钥', path: '/settings/?tab=keys' },
]);

export const PROJECTS = new Map(PRIVATE_MODULES.map((m) => [m.slug, m.path]));
PROJECTS.set('private-memory', '/memory/');

export const { safeRoute, accessPath, continueTo } = createRouter({
  apps: PROJECTS,
  basePath: '/',
  loginPath: '/login/',
  recoveryPath: '/recovery/',
  settingsPath: '/settings/',
});

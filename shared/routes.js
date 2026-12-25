import { createRouter } from '/shared/routes-core.js?v=1';

export const PRIVATE_MODULES = Object.freeze([
  { slug: 'accounts', title: 'Accounts', subtitle: '账号与域名邮箱台账', path: '/accounts/' },
  { slug: 'memory', title: 'Memory', subtitle: '把走过的路好好记下', path: '/memory/' },
  { slug: 'resume', title: 'Resume', subtitle: '职业档案与事实源沉淀', path: '/resume/' },
  { slug: 'career', title: 'Career', subtitle: '求职工作台、简历与文本库', path: '/career/' },
  { slug: 'newspaper', title: 'Newspaper', subtitle: '每日精选简报与专题', path: '/newspaper/' },
  {
    slug: 'sandbox',
    title: 'Sandbox',
    subtitle: '独立站点 · 架空历史与制度推演工作台',
    path: 'https://sandbox.jonathanzhuxh.com/',
    external: true,
  },
]);

export const PRIVATE_SYSTEM_CARDS = Object.freeze([
  { slug: 'security', title: '安全设置', subtitle: '改密码、通行密钥与存档', path: '/settings/?tab=security' },
  { slug: 'sync', title: '数据同步', subtitle: '回写令牌统一配置管理', path: '/settings/?tab=sync' },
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

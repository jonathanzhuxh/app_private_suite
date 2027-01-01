import { createRouter } from '/frame/routes-core.js?v=42';

export const PRIVATE_MODULES = Object.freeze([
  { slug: 'accounts', title: 'Accounts', subtitle: '账号与域名邮箱台账', path: '/modules/accounts/' },
  { slug: 'memory', title: 'Memory', subtitle: '把走过的路好好记下', path: '/modules/memory/' },
  { slug: 'resume', title: 'Resume', subtitle: '职业档案与事实源沉淀', path: '/modules/resume/' },
  { slug: 'career', title: 'Career', subtitle: '求职工作台、简历与文本库', path: '/modules/career/' },
  { slug: 'newspaper', title: 'Newspaper', subtitle: '每日精选简报与专题', path: '/modules/newspaper/' },
  { slug: 'sandbox', title: 'Sandbox', subtitle: '架空东亚版图与制度推演', path: '/modules/sandbox/' },
]);

export const PROJECTS = new Map(PRIVATE_MODULES.map((m) => [m.slug, m.path]));
PROJECTS.set('private-memory', '/modules/memory/');

export const { safeRoute, accessPath, continueTo } = createRouter({
  apps: PROJECTS,
  basePath: '/',
  loginPath: '/auth/login/',
  recoveryPath: '/auth/recovery/',
  settingsPath: '/modules/settings/',
});

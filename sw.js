'use strict';

importScripts('/shared/sw-core.js?v=1');

self.initShellServiceWorker({
  cacheName: 'private-suite-shell-v6',
  cachePrefix: 'private-suite-shell-',
  allowPrefixes: ['/'],
  denyFamilyPrefix: false,
  fallbackToRoot: false,
  shellUrls: [
    './',
    './index.html',
    './manifest.webmanifest',
    './assets/private-icon.svg',
    './assets/apple-touch-icon.png',
    './assets/icon-192.png',
    './assets/icon-512.png',
    './assets/home.css?v=1',
    './shared/style.css?v=3',
    './shared/private-shell.css?v=2',
    './shared/shell-base.css?v=1',
    './shared/app.js?v=2',
    './shared/access.js?v=2',
    './shared/settings.js?v=4',
    './shared/routes.js?v=2',
    './shared/routes-core.js?v=1',
    './shared/vault.js?v=1',
    './shared/session.js?v=1',
    './shared/vault-store.js?v=1',
    './shared/vault-store-core.js?v=1',
    './shared/private-repo.js?v=1',
    './shared/write-token.js?v=1',
    './shared/gemini-config.js?v=1',
  ],
});

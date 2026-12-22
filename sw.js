'use strict';

importScripts('/shared/sw-core.js?v=1');

self.initShellServiceWorker({
  cacheName: 'private-suite-shell-v1',
  cachePrefix: 'private-suite-shell-',
  allowPrefixes: ['/'],
  denyFamilyPrefix: false,
  fallbackToRoot: false,
  shellUrls: [
    './',
    './index.html',
    './manifest.webmanifest',
    './assets/private-icon.svg',
    './assets/home.css?v=1',
    './shared/style.css?v=1',
    './shared/private-shell.css?v=1',
    './shared/shell-base.css?v=1',
    './shared/access.css?v=1',
    './shared/app.js?v=1',
    './shared/access.js?v=1',
    './shared/settings.js?v=1',
    './shared/routes.js?v=1',
    './shared/routes-core.js?v=1',
    './shared/vault.js?v=1',
    './shared/session.js?v=1',
    './shared/vault-store.js?v=1',
    './shared/vault-store-core.js?v=1',
    './shared/envelope.js?v=1',
    './shared/write-token.js?v=1',
  ],
});

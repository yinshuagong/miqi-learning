// Service Worker - 米奇学习大闯关
// 缓存静态资源，HTTPS 下自动生效（当前 HTTP 访问不注册，不影响使用）
const CACHE = 'miqi-v20';
const CORE = [
  '/',
  '/index.html',
  '/css/base.css',
  '/css/components.css',
  '/css/reminders.css',
  '/pages/reminders.html',
  '/js/utils/helpers.js',
  '/js/utils/api.js',
  '/js/utils/auth.js',
  '/js/utils/ui.js',
  '/js/components/nav.js',
  '/js/pages/reminders.js',
  '/manifest.webmanifest',
  '/icons/icon-192.png',
];

self.addEventListener('install', (e) => {
  e.waitUntil(
    caches.open(CACHE).then((c) => c.addAll(CORE)).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

// 静态资源走缓存优先（stale-while-revalidate），API 请求始终走网络
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (url.pathname.startsWith('/api/')) return; // API 不缓存
  if (e.request.method !== 'GET') return;

  e.respondWith(
    caches.match(e.request).then((cached) => {
      const network = fetch(e.request).then((res) => {
        if (res && res.status === 200 && url.origin === location.origin) {
          const clone = res.clone();
          caches.open(CACHE).then((c) => c.put(e.request, clone));
        }
        return res;
      }).catch(() => cached);
      return cached || network;
    })
  );
});

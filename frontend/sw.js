// Service Worker - 米奇学习大闯关
// 缓存静态资源，HTTPS 下自动生效（当前 HTTP 访问不注册，不影响使用）
//
// 设计要点（2026-12 改造）：
// 1. 资源引用带 `?v=YYYYMMDD` 查询串（手工维护的缓存击穿版本号），
//    所以匹配缓存时必须 ignoreSearch，否则每次改版本号都会 miss 并产生重复缓存项。
// 2. 写缓存时用归一化后的 URL（剥离 search），避免同一文件存多份。
// 3. 网络失败且无缓存时必须返回兜底响应，不能 resolve undefined（旧版会抛
//    "Failed to convert value to 'Response'"）。
const CACHE = 'miqi-v58';

/** 预缓存清单：必须与仓库实际存在的文件保持一致，任一 404 会导致 install 整体失败 */
const CORE = [
  '/',
  '/index.html',
  '/manifest.webmanifest',
  '/icons/icon-192.png',

  // 样式（12 个，全部纳入，否则离线时页面裸奔）
  '/css/base.css',
  '/css/components.css',
  '/css/daily-practice.css',
  '/css/habits.css',
  '/css/parent-dashboard.css',
  '/css/review.css',
  '/css/question-manage.css',
  '/css/points.css',
  '/css/points-deduct.css',
  '/css/pet.css',
  '/css/reminders.css',
  '/css/tasks.css',
  '/css/theme-flat.css',
  '/css/theme-quest.css',
  '/css/week-grid.css',
  '/css/wrong-questions.css',

  // 公共脚本
  '/js/utils/helpers.js',
  '/js/utils/api.js',
  '/js/utils/auth.js',
  '/js/utils/ui.js',
  '/js/utils/theme.js',
  '/js/utils/roleCopy.js',
  '/js/utils/subjects.js',
  '/js/utils/pwa.js',
  '/js/components/nav.js',
  '/js/components/pet-sprite.js',
  '/js/components/sortable-list.js',

  // 插画（F2 视觉升级新增，全部本地 SVG，无外部依赖）
  '/img/clouds.svg',
  '/img/hills.svg',
  '/img/empty-cloud.svg',
  '/img/error-cloud.svg',
  '/img/subject-chinese.svg',
  '/img/subject-math.svg',
  '/img/subject-english.svg',
  '/img/subject-science.svg',
  '/img/subject-general.svg',
];

/** 归一化：剥离查询串，让 `?v=20261205b` 与无版本号指向同一个缓存键 */
function normalizeUrl(url) {
  const u = new URL(url);
  u.search = '';
  return u.toString();
}

self.addEventListener('install', (e) => {
  e.waitUntil(
    caches.open(CACHE)
      // 单个资源失败不应让整个 install 失败（例如新增了图标但还没上传）
      .then((c) => Promise.all(
        CORE.map((path) => c.add(path).catch((err) => console.warn('[sw] 预缓存失败:', path, err.message)))
      ))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

// 静态资源走缓存优先（stale-while-revalidate），API 请求始终走网络
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (url.pathname.startsWith('/api/')) return; // API 不缓存
  if (e.request.method !== 'GET') return;
  if (url.origin !== self.location.origin) return; // 第三方资源不接管

  const cacheKey = normalizeUrl(e.request.url);

  e.respondWith(
    caches.match(cacheKey).then((cached) => {
      // 后台更新：无论是否命中缓存都拉一次网络，成功后回写
      const network = fetch(e.request)
        .then((res) => {
          if (res && res.status === 200) {
            const clone = res.clone();
            caches.open(CACHE).then((c) => c.put(cacheKey, clone)).catch(() => {});
          }
          return res;
        })
        .catch(() => cached || new Response('离线且该资源未缓存', {
          status: 503,
          statusText: 'Offline',
          headers: { 'Content-Type': 'text/plain; charset=utf-8' },
        }));

      return cached || network;
    })
  );
});

/**
 * PWA Service Worker 注册 pwa.js
 * 米奇学习大闯关
 *
 * 原先 8 个页面 + 登录页各自内联一段 <script>；抽成文件后 CSP 才能去掉
 * script-src 的 'unsafe-inline'。HTTPS 下生效，HTTP 访问自动跳过。
 */
if ('serviceWorker' in navigator && location.protocol === 'https:') {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => {});
  });
}

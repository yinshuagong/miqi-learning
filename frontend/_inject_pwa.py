# 批量注入 PWA 声明到所有页面
import os, re

ROOT = r"D:\miqi\frontend"
PAGES = [
    os.path.join(ROOT, "index.html"),
] + [os.path.join(ROOT, "pages", f) for f in [
    "daily-practice.html", "tasks.html", "habits.html",
    "wrong-questions.html", "pet.html", "parent-dashboard.html",
    "question-manage.html",
]]

PWA_HEAD = '''    <!-- PWA: 添加到主屏幕后全屏打开 -->
    <link rel="manifest" href="/manifest.webmanifest">
    <meta name="theme-color" content="#4A90D9">
    <link rel="apple-touch-icon" href="/icons/apple-touch-icon.png">
    <meta name="apple-mobile-web-app-capable" content="yes">
    <meta name="apple-mobile-web-app-status-bar-style" content="default">
'''

PWA_SW = '''  <script>
    // PWA Service Worker（HTTPS 下生效；HTTP 访问自动跳过，不影响使用）
    if ('serviceWorker' in navigator && location.protocol === 'https:') {
      window.addEventListener('load', () => {
        navigator.serviceWorker.register('/sw.js').catch(() => {});
      });
    }
  </script>
'''

for p in PAGES:
    with open(p, "r", encoding="utf-8") as f:
        html = f.read()
    orig = html
    # 幂等：已注入则跳过
    if 'manifest.webmanifest' in html:
        print(f"SKIP(已注入) {p}")
        continue
    html = html.replace("</head>", PWA_HEAD + "</head>", 1)
    html = html.replace("</body>", PWA_SW + "</body>", 1)
    if html == orig:
        print(f"WARN 未找到插入点 {p}")
        continue
    with open(p, "w", encoding="utf-8") as f:
        f.write(html)
    print(f"OK {p}")

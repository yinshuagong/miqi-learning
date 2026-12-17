/**
 * CSP 响应头测试（不依赖数据库与浏览器）
 *
 * 2026-12-18 CSP 收紧：script-src / script-src-attr 移除 'unsafe-inline'。
 * 这里直接起 Express 应用（只请求静态文件与 404，不会触发会员/DB 查询），
 * 断言响应头；浏览器侧的真实加载与交互验证见 test/e2e/csp-smoke.mjs。
 *
 * 运行：node backend/test/csp.test.mjs
 */

import assert from 'node:assert/strict';
import http from 'node:http';
import app from '../src/app.js';

const results = [];
const check = (name, fn) => {
  try {
    fn();
    results.push(`PASS ${name}`);
  } catch (err) {
    results.push(`FAIL ${name}\n     ${err.message}`);
  }
};

const server = http.createServer(app);
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const { port } = server.address();
const base = `http://127.0.0.1:${port}`;

try {
  const pageRes = await fetch(`${base}/index.html`);
  const csp = pageRes.headers.get('content-security-policy') || '';
  const directives = Object.fromEntries(
    csp.split(';').map((s) => s.trim()).filter(Boolean).map((part) => {
      const [name, ...rest] = part.split(/\s+/);
      return [name.toLowerCase(), rest.join(' ')];
    })
  );

  check('CSP：script-src 为 self 且不含 unsafe-inline', () => {
    assert.ok(directives['script-src'] !== undefined, '缺少 script-src 指令');
    assert.match(directives['script-src'], /'self'/);
    assert.ok(!directives['script-src'].includes("'unsafe-inline'"), `script-src 仍含 unsafe-inline: ${directives['script-src']}`);
    assert.ok(!directives['script-src'].includes("'unsafe-eval'"), 'script-src 不应含 unsafe-eval');
  });

  check('CSP：script-src-attr 为 none（内联事件处理器被禁）', () => {
    assert.equal(directives['script-src-attr'], "'none'");
  });

  check('CSP：script-src-elem 若存在也不含 unsafe-inline', () => {
    if (directives['script-src-elem'] !== undefined) {
      assert.ok(!directives['script-src-elem'].includes("'unsafe-inline'"));
    }
  });

  check('CSP：style-src 仍允许内联样式（页面有 <style> 与 style=""）', () => {
    assert.ok(directives['style-src'] && directives['style-src'].includes("'unsafe-inline'"), `style-src 意外收紧: ${directives['style-src']}`);
  });

  for (const asset of ['/js/pages/login.js', '/js/utils/pwa.js', '/js/utils/subjects.js']) {
    const res = await fetch(base + asset);
    check(`静态资源可访问：${asset}`, () => {
      assert.equal(res.status, 200);
      const ct = res.headers.get('content-type') || '';
      assert.match(ct, /javascript/);
    });
  }

  const notFound = await fetch(`${base}/__does_not_exist__`);
  check('404 响应也带收紧后的 CSP（不泄露绕过入口）', () => {
    const h = notFound.headers.get('content-security-policy') || '';
    assert.match(h, /script-src 'self'/);
    assert.ok(!/script-src [^;]*unsafe-inline/.test(h));
  });
} finally {
  await new Promise((resolve) => server.close(resolve));
}

const failed = results.filter((r) => r.startsWith('FAIL'));
console.log(results.join('\n'));
console.log(`\n${results.length - failed.length}/${results.length} 通过`);
if (failed.length > 0) process.exit(1);

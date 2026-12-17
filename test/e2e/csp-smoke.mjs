/**
 * CSP 收紧后的浏览器冒烟测试（真实响应头 + 真实页面交互）
 *
 * 直接起 Express app（自带 helmet CSP 头：script-src 'self'、script-src-attr 'none'），
 * 用 Playwright 加载全部产品页面并操作原先依赖内联事件的入口：
 *   - index.html：Tab 切换、角色选择、忘记密码弹窗、登录提交
 *   - 11 个产品页面：无 CSP 违规、无 JS 异常、导航已渲染（说明外链脚本真的执行了）
 *   - habits.html：徽章管理/编辑/删除入口、习惯添加弹窗的图标点选
 * API 全部用 route mock，不依赖真实数据库。
 *
 * 运行：node test/e2e/csp-smoke.mjs（已接入 npm run test:csp / npm run check）
 */

import assert from 'node:assert/strict';
import http from 'node:http';
import { chromium } from 'playwright-core';
import app from '../../backend/src/app.js';

const server = http.createServer(app);
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const { port } = server.address();
const base = `http://127.0.0.1:${port}`;
const browser = await chromium.launch({ channel: 'msedge', headless: true });
let passed = 0;

function pass(name, detail = '') {
  passed += 1;
  console.log(`PASS ${name}${detail ? ` — ${detail}` : ''}`);
}

function defaultApi(path, role) {
  if (path.endsWith('/auth/me')) return { user: { id: 1, username: 'ui-test', nickname: '测试用户', role, points: 20 } };
  if (path.endsWith('/auth/children')) return { children: [{ id: 1, name: '米奇', grade: 1, username: 'ui-test', bind_code: 'TEST' }] };
  if (path.endsWith('/audit-logs')) return { logs: [] };
  if (path.includes('/reports/daily')) return { report: { study_time: 20, question_count: 10, correct_rate: 90, points: 8, total_points: 30 } };
  if (path.includes('/reports/weekly')) return { report: { points_summary: { total: 8, by_source: {} }, daily_stats: [] } };
  if (path.endsWith('/questions/topics')) return { topics: [] };
  if (path.endsWith('/questions')) return { questions: [], total: 0 };
  if (path.endsWith('/points/deduct-records')) return { records: [] };
  if (path.endsWith('/notifications/unread-count')) return { count: 0 };
  if (path.endsWith('/notifications')) return { notifications: [] };
  return {};
}

async function open({ role = null } = {}) {
  const ctx = await browser.newContext({
    viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: 'block',
  });
  const page = await ctx.newPage();
  const cspViolations = [];
  const pageErrors = [];
  page.on('pageerror', (e) => pageErrors.push(e.message));
  page.on('console', (msg) => {
    const text = msg.text();
    if (/Content Security Policy|Refused to (execute|apply|load) .*inline/i.test(text)) {
      cspViolations.push(text.slice(0, 240));
    }
  });
  if (role) {
    await page.addInitScript((r) => {
      localStorage.setItem('miqi_token', 'csp-smoke-token');
      localStorage.setItem('miqi_user', JSON.stringify({ id: 1, username: 'ui-test', nickname: '测试用户', role: r, points: 20 }));
    }, role);
  }
  await page.route('**/api/**', async (route) => {
    const req = route.request();
    const path = new URL(req.url()).pathname;
    const method = req.method();

    if (path.endsWith('/auth/login') && method === 'POST') {
      return route.fulfill({
        status: 200, contentType: 'application/json',
        body: JSON.stringify({ success: true, data: { token: 'csp-login-token', user: { id: 1, username: 'csp', nickname: '测试', role: 'child', points: 0 } } }),
      });
    }
    if (path.endsWith('/badges') && method === 'GET') {
      return route.fulfill({
        status: 200, contentType: 'application/json',
        body: JSON.stringify({ success: true, data: { badges: [{ id: 3, name: '测试徽章', description: '连续早起', requirement_type: 'habit_streak', requirement_value: 1, points_reward: 5, icon: '🏅', custom: true }] } }),
      });
    }
    await route.fulfill({
      status: 200, contentType: 'application/json',
      body: JSON.stringify(defaultApi(path, role)),
    });
  });
  return { ctx, page, cspViolations, pageErrors };
}

try {
  // ---------- 1. 登录页：脚本执行 + 原内联事件全部可用 ----------
  {
    const { ctx, page, cspViolations, pageErrors } = await open();
    await page.goto(base + '/index.html', { waitUntil: 'networkidle' });

    await page.locator('#tabRegister').click();
    assert.equal(await page.locator('#registerPanel').evaluate((el) => el.classList.contains('active')), true);
    await page.locator('#roleParent').click();
    assert.equal(await page.locator('#roleParent').getAttribute('aria-pressed'), 'true');

    await page.locator('#tabLogin').click();
    assert.equal(await page.locator('#loginPanel').evaluate((el) => el.classList.contains('active')), true);

    await page.locator('[data-switch-form="register"]').click();
    assert.equal(await page.locator('#registerPanel').evaluate((el) => el.classList.contains('active')), true);
    await page.locator('[data-switch-form="login"]').click();
    assert.equal(await page.locator('#loginPanel').evaluate((el) => el.classList.contains('active')), true);

    await page.locator('#btnForgotPassword').click();
    await page.locator('.modal-title', { hasText: '找回密码' }).waitFor();
    await page.keyboard.press('Escape');
    await page.waitForTimeout(200);

    let loginCalled = false;
    page.on('request', (req) => { if (req.url().includes('/api/auth/login')) loginCalled = true; });
    await page.fill('#loginUsername', 'csp');
    await page.fill('#loginPassword', 'secret12');
    await page.click('#loginBtn');
    await page.waitForFunction(() => localStorage.getItem('miqi_token') === 'csp-login-token', null, { timeout: 5000 });
    assert.equal(loginCalled, true);

    assert.deepEqual(cspViolations, [], `CSP 违规: ${cspViolations.join(' | ')}`);
    assert.deepEqual(pageErrors, [], `JS 异常: ${pageErrors.join(' | ')}`);
    pass('登录页：CSP 下 Tab / 角色 / 忘记密码 / 提交登录全部可用');
    await ctx.close();
  }

  // ---------- 2. 11 个产品页面：CSP 下无违规、外链脚本都执行 ----------
  const productPages = [
    ['child', '/pages/daily-practice.html'],
    ['child', '/pages/tasks.html'],
    ['child', '/pages/habits.html'],
    ['child', '/pages/wrong-questions.html'],
    ['child', '/pages/pet.html'],
    ['child', '/pages/points.html'],
    ['parent', '/pages/review.html'],
    ['parent', '/pages/parent-dashboard.html'],
    ['parent', '/pages/reminders.html'],
    ['parent', '/pages/question-manage.html'],
    ['parent', '/pages/points-deduct.html'],
  ];
  for (const [role, path] of productPages) {
    const { ctx, page, cspViolations, pageErrors } = await open({ role });
    await page.goto(base + path, { waitUntil: 'networkidle' });
    await page.waitForTimeout(250);
    assert.deepEqual(cspViolations, [], `${path} CSP 违规: ${cspViolations.join(' | ')}`);
    assert.deepEqual(pageErrors, [], `${path} JS 异常: ${pageErrors.join(' | ')}`);
    const navItems = await page.locator('.navbar-nav .nav-item').count();
    assert.ok(navItems > 0, `${path} 导航未渲染（脚本可能被 CSP 拦截）`);
    pass(`CSP 页面加载：${path}`, `${role}，导航 ${navItems} 项`);
    await ctx.close();
  }

  // ---------- 3. 习惯页：原内联 onclick（徽章管理/编辑/删除、图标点选）在 CSP 下可用 ----------
  {
    const { ctx, page, cspViolations, pageErrors } = await open({ role: 'parent' });
    await page.goto(base + '/pages/habits.html', { waitUntil: 'networkidle' });

    await page.locator('#btnManageBadges').click();
    await page.locator('[data-badge-edit="3"]').waitFor();
    await page.locator('[data-badge-edit="3"]').click();
    await page.locator('.modal-title', { hasText: '编辑徽章' }).waitFor();

    const badgeIconBtn = page.locator('#bdgIconPresets button[data-bicon]').first();
    const bicon = await badgeIconBtn.getAttribute('data-bicon');
    await badgeIconBtn.click();
    assert.equal(await page.locator('#bdgIcon').inputValue(), bicon);
    await page.keyboard.press('Escape');
    await page.waitForTimeout(200);

    await page.locator('#btnManageBadges').click();
    await page.locator('[data-badge-del="3"]').click();
    await page.locator('.modal-title', { hasText: '删除徽章' }).waitFor();
    await page.keyboard.press('Escape');
    await page.waitForTimeout(200);

    await page.locator('#btnAddHabit').click();
    await page.locator('.modal-title', { hasText: '添加习惯' }).waitFor();
    const habitIconBtn = page.locator('#habitIconPresets button[data-icon]').first();
    const hic = await habitIconBtn.getAttribute('data-icon');
    await habitIconBtn.click();
    assert.equal(await page.locator('#habitIcon').inputValue(), hic);

    assert.deepEqual(cspViolations, [], `CSP 违规: ${cspViolations.join(' | ')}`);
    assert.deepEqual(pageErrors, [], `JS 异常: ${pageErrors.join(' | ')}`);
    pass('习惯页：徽章管理/编辑/删除入口与习惯图标点选在 CSP 下正常', `badgeIcon=${bicon} habitIcon=${hic}`);
    await ctx.close();
  }
} finally {
  await browser.close();
  await new Promise((resolve) => server.close(resolve));
}

console.log(`\nCSP smoke: ${passed}/${passed} passed`);

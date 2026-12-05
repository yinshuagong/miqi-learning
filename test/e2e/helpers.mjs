// 端到端测试公共工具 helpers.mjs
import { chromium } from 'playwright-core';

export const BASE_URL = process.env.UI_BASE_URL || 'http://127.0.0.1:3000/';
export const results = [];
export let browser = null;

// 启动浏览器（使用系统 Edge）
export async function startBrowser() {
  browser = await chromium.launch({ channel: 'msedge', headless: true });
  return browser;
}

export async function stopBrowser() {
  if (browser) await browser.close();
}

// 记录测试结果
export function record(name, passed, detail = '') {
  results.push({ name, passed, detail });
  const icon = passed ? '✅' : '❌';
  console.log(`${icon} ${name}${detail ? ' — ' + detail : ''}`);
}

// 打开页面并收集控制台错误
export async function openPage(url) {
  const page = await browser.newPage();
  const errors = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(msg.text());
  });
  page.on('pageerror', (err) => errors.push(err.message));
  await page.goto(url, { waitUntil: 'networkidle', timeout: 15000 });
  // 清空 localStorage，避免上一个测试的登录态影响本页
  await page.evaluate(() => localStorage.clear());
  await page.reload({ waitUntil: 'networkidle', timeout: 15000 });
  // 过滤无害的 favicon 404
  const realErrors = errors.filter((e) => !e.includes('favicon.ico'));
  return { page, errors: realErrors };
}

// 登录并跳转
export async function login(page, username, password) {
  await page.fill('#loginUsername', username);
  await page.fill('#loginPassword', password);
  await page.click('#loginBtn');
  await page.waitForTimeout(2000);
}

// 判断当前 URL
export function urlOf(page) {
  return page.url();
}

// 输出汇总报告
export function printReport() {
  const passed = results.filter((r) => r.passed).length;
  console.log(`\n========== 测试汇总: ${passed}/${results.length} 通过 ==========`);
  results.forEach((r) => {
    console.log(`${r.passed ? '✅' : '❌'} ${r.name}${r.detail ? ' — ' + r.detail : ''}`);
  });
  return passed === results.length;
}

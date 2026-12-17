/**
 * 科目接口测试（不依赖真实 PostgreSQL）
 *
 * P1 #7 科目命名统一：新增 GET /api/subjects，前端科目中文名以数据库为准。
 * 这里校验控制器返回结构与排序字段，防止以后有人把接口改回硬编码或漏掉 sort_order。
 *
 * 运行：node backend/test/subjects.test.mjs
 */

import assert from 'node:assert/strict';
import { pool } from '../src/config/database.js';
import { listSubjects } from '../src/controllers/subjectController.js';

const results = [];
const check = (name, fn) => {
  try {
    fn();
    results.push(`PASS ${name}`);
  } catch (err) {
    results.push(`FAIL ${name}\n     ${err.message}`);
  }
};

async function withPoolQuery(handler, fn) {
  const original = pool.query;
  pool.query = async (sql, params = []) => handler(String(sql), params);
  try {
    return await fn();
  } finally {
    pool.query = original;
  }
}

async function invoke(handler, req) {
  const captured = { payloads: [], errors: [], statusCode: 200 };
  const res = {
    status(code) { captured.statusCode = code; return this; },
    json(payload) { captured.payloads.push(payload); return this; },
  };
  await handler(req, res, (err) => { if (err) captured.errors.push(err); });
  captured.payload = captured.payloads[0];
  return captured;
}

{
  const rows = [
    { id: 1, name: '数学', icon: 'math', sort_order: 1 },
    { id: 2, name: '语文', icon: 'chinese', sort_order: 2 },
    { id: 3, name: '英语', icon: 'english', sort_order: 3 },
    { id: 4, name: '科学', icon: 'science', sort_order: 4 },
    { id: 5, name: '思维训练', icon: 'thinking', sort_order: 5 },
  ];
  let capturedSql = '';
  const r = await withPoolQuery(
    (sql) => { capturedSql = sql; return { rows }; },
    () => invoke(listSubjects, { user: { id: 1, role: 'parent' } })
  );

  check('返回 success + data.subjects', () => {
    assert.equal(r.errors.length, 0);
    assert.equal(r.payload.success, true);
    assert.equal(r.payload.data.subjects.length, 5);
  });
  check('科目字段包含 id/name/icon/sort_order', () => {
    assert.deepEqual(Object.keys(r.payload.data.subjects[0]).sort(), ['icon', 'id', 'name', 'sort_order']);
  });
  check('SQL 按 sort_order, id 排序', () => {
    assert.match(capturedSql, /ORDER BY sort_order ASC, id ASC/i);
  });

  // 兜底：前端 subjects.js 的 FALLBACK 必须与 seeds 新短名一致（防两处漂移）
  const seeds = await import('node:fs').then((fs) => fs.readFileSync(
    new URL('../db/seeds/01_subjects.sql', import.meta.url), 'utf8'
  ));
  check('种子科目名为短名（数学/语文/英语/科学/思维训练）', () => {
    for (const name of ['数学', '语文', '英语', '科学', '思维训练']) {
      assert.ok(seeds.includes(`'${name}'`), `seeds 缺少 ${name}`);
    }
    assert.ok(!seeds.includes('常识'), 'seeds 不应再有「常识」');
  });
}

const failed = results.filter((r) => r.startsWith('FAIL'));
console.log(results.join('\n'));
console.log(`\n${results.length - failed.length}/${results.length} 通过`);
if (failed.length > 0) process.exit(1);

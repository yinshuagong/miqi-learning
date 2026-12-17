// 种子导入脚本：文件顺序、已初始化跳过、事务提交与回滚
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { listSeedFiles, runSeed } from '../backend/src/seed.js';

const SEED_DIR = fileURLToPath(new URL('../backend/db/seeds/', import.meta.url));

test('题库种子只包含每日一练可答题型（单选 / 判断 / 填空）', async () => {
  const allowed = new Set(['single_choice', 'true_false', 'fill_blank']);
  const files = ['02_questions.sql', '02b_questions_grade1.sql'];
  let total = 0;
  for (const file of files) {
    const sql = await readFile(SEED_DIR + file, 'utf8');
    const types = [...sql.matchAll(/(?:'basic'|'challenge'),\s*'([a-z_]+)'/g)].map((m) => m[1]);
    assert.ok(types.length > 0, `${file} 应包含题目`);
    const bad = [...new Set(types.filter((t) => !allowed.has(t)))];
    assert.deepEqual(bad, [], `${file} 出现无法作答的题型：${bad.join(', ')}`);
    total += types.length;
  }
  assert.ok(total >= 200, `题目总量应包含 80 道基础题 + 147 道一年级题，实际 ${total}`);
});

test('种子文件按文件名排序，单元先于题目、测试账号在基础数据之后', async () => {
  const files = await listSeedFiles();
  assert.ok(files.length >= 10);
  assert.equal(files[0], '01_subjects.sql');
  assert.ok(files.indexOf('01b_topics.sql') > files.indexOf('01_subjects.sql'));
  assert.ok(files.indexOf('01b_topics.sql') < files.indexOf('02_questions.sql'));
  assert.ok(files.indexOf('02b_questions_grade1.sql') > files.indexOf('02_questions.sql'));
  assert.equal(files.at(-1), '08_rewards.sql');
  assert.deepEqual(files, [...files].sort());
});

test('subjects 非空时跳过导入（幂等）', async () => {
  let connected = false;
  const conn = {
    async query() { return { rows: [{ count: 5 }] }; },
    async connect() { connected = true; return { query: async () => ({ rows: [] }), release() {} }; },
  };
  const result = await runSeed({ conn, log: () => {} });
  assert.equal(result.skipped, true);
  assert.deepEqual(result.files, []);
  assert.equal(connected, false);
});

test('首次初始化：单事务内按顺序导入全部种子', async () => {
  const statements = [];
  const client = {
    async query(sql) { statements.push(sql.trim()); return { rows: [], rowCount: 0 }; },
    release() { statements.push('RELEASE'); },
  };
  const conn = {
    async query() { return { rows: [{ count: 0 }] }; },
    async connect() { return client; },
  };

  const result = await runSeed({ conn, log: () => {} });
  assert.equal(result.skipped, false);
  assert.equal(statements[0], 'BEGIN');
  assert.equal(statements.at(-2), 'COMMIT');
  assert.equal(statements.at(-1), 'RELEASE');
  const body = statements.slice(1, -2);
  assert.ok(body[0].includes('INSERT INTO subjects'));
  assert.ok(body.some((sql) => sql.includes('INSERT INTO topics')));
  assert.ok(body.some((sql) => sql.includes('INSERT INTO reward_items')));
  assert.ok(body.findIndex((sql) => sql.includes('INSERT INTO topics')) < body.findIndex((sql) => sql.includes('INSERT INTO questions') && sql.includes('topic_id')));
});

test('任一文件失败：整体回滚并抛出带文件名的错误', async () => {
  const statements = [];
  const client = {
    async query(sql) {
      const text = sql.trim();
      statements.push(text);
      if (text.includes('INSERT INTO tasks')) throw new Error('模拟任务种子失败');
      return { rows: [], rowCount: 0 };
    },
    release() { statements.push('RELEASE'); },
  };
  const conn = {
    async query() { return { rows: [{ count: 0 }] }; },
    async connect() { return client; },
  };

  await assert.rejects(
    () => runSeed({ conn, log: () => {} }),
    /种子文件执行失败: 03_tasks\.sql: 模拟任务种子失败/,
  );
  assert.equal(statements.at(-2), 'ROLLBACK');
  assert.equal(statements.at(-1), 'RELEASE');
  assert.equal(statements.includes('COMMIT'), false);
});

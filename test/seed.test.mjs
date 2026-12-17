// 种子导入脚本：文件顺序、已初始化跳过、事务提交与回滚
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { listSeedFiles, runSeed } from '../backend/src/seed.js';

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

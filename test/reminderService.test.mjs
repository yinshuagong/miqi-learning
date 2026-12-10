import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { pool } from '../backend/src/config/database.js';
import reminderController from '../backend/src/controllers/reminderController.js';
import { runNotificationHook } from '../backend/src/services/notificationService.js';
import {
  buildReviewBatchMessage,
  buildReviewResultBatchMessage,
  cancelSourceReminders,
  createReviewReminder,
  createReviewResultReminder,
  generateDailyInstances,
  processDueInstances,
  restoreSourceReminders,
  runReminderHook,
  zonedDateTimeToUtc,
} from '../backend/src/services/reminderService.js';

const originalConnect = pool.connect;
const originalQuery = pool.query;
const originalFetch = globalThis.fetch;
const envKeys = [
  'REMINDER_ENABLED',
  'REMINDER_WEBHOOK_URL',
  'REMINDER_WEBHOOK_TOKEN',
  'REMINDER_HTTP_TIMEOUT_MS',
];
const originalEnv = Object.fromEntries(envKeys.map((key) => [key, process.env[key]]));

const fakeClient = (handler) => ({
  async query(sql, params) {
    return handler(sql, params) || { rows: [], rowCount: 0 };
  },
  release() {},
});

afterEach(() => {
  pool.connect = originalConnect;
  pool.query = originalQuery;
  globalThis.fetch = originalFetch;
  for (const key of envKeys) {
    if (originalEnv[key] === undefined) delete process.env[key];
    else process.env[key] = originalEnv[key];
  }
});

test('上海时间转换接受 PostgreSQL TIME 返回的秒数', () => {
  assert.equal(
    zonedDateTimeToUtc('2026-11-25', '19:00:00').toISOString(),
    '2026-11-25T11:00:00.000Z',
  );
});

test('重复日期位值按周日到周六匹配，仅选周日可生成提醒', async () => {
  const cases = [
    ['2026-11-29', 1],
    ['2026-11-30', 2],
    ['2026-12-01', 4],
    ['2026-12-02', 8],
    ['2026-12-03', 16],
    ['2026-12-04', 32],
    ['2026-12-05', 64],
  ];

  for (const [businessDate, daysOfWeek] of cases) {
    const inserts = [];
    const rule = {
      id: 30, parent_id: 1, child_id: 2, kind: 'custom', source_id: null,
      title: '周日提醒', message_template: '测试内容', time_of_day: '19:00', days_of_week: daysOfWeek,
      speaker_target: 'play', quiet_start: '23:00', quiet_end: '06:00',
      starts_on: null, ends_on: null, enabled: true,
    };
    pool.connect = async () => fakeClient((sql, params) => {
      if (sql.includes('SELECT * FROM reminder_rules')) {
        return { rows: (rule.days_of_week & params[1]) !== 0 ? [rule] : [] };
      }
      if (sql.includes('SELECT nickname FROM users')) return { rows: [{ nickname: '米奇' }] };
      if (sql.includes('INSERT INTO reminder_instances')) {
        inserts.push(params);
        return { rows: [], rowCount: 1 };
      }
      return { rows: [], rowCount: 1 };
    });

    const result = await generateDailyInstances(new Date(`${businessDate}T04:00:00.000Z`));
    assert.deepEqual(result, { businessDate, rules: 1 }, businessDate);
    assert.equal(inserts.length, 1, businessDate);
    assert.equal(inserts[0][7], 'pending', businessDate);
  }
});

test('每日生成习惯提醒不因已打卡取消，任务提醒仍按完成状态取消', async () => {
  const statements = [];
  const inserts = [];
  const rules = [
    {
      id: 20, parent_id: 1, child_id: 2, kind: 'habit', source_id: 14,
      title: '刷牙洗脸', message_template: null, time_of_day: '21:40', days_of_week: 127,
      speaker_target: 'play', quiet_start: '00:00', quiet_end: '00:00',
      starts_on: null, ends_on: null, enabled: true,
    },
    {
      id: 21, parent_id: 1, child_id: 2, kind: 'task', source_id: 5,
      title: '阅读', message_template: null, time_of_day: '21:40', days_of_week: 127,
      speaker_target: 'play', quiet_start: '00:00', quiet_end: '00:00',
      starts_on: null, ends_on: null, enabled: true,
    },
  ];
  pool.connect = async () => fakeClient((sql, params) => {
    statements.push({ sql, params });
    if (sql.includes('SELECT * FROM reminder_rules')) return { rows: rules };
    if (sql.includes('SELECT nickname FROM users')) return { rows: [{ nickname: '米奇' }] };
    if (sql.includes('FOR SHARE OF h')) return { rows: [{ name: '刷牙洗脸', is_active: true }] };
    if (sql.includes('FROM tasks t')) {
      return { rows: [{ title: '阅读', is_active: true, scheduled_date: null, end_date: null }] };
    }
    if (sql.includes('FROM task_completions')) return { rows: [{ id: 41 }] };
    if (sql.includes('INSERT INTO reminder_instances')) {
      inserts.push({ sql, params });
      return { rows: [], rowCount: 1 };
    }
    return { rows: [], rowCount: 1 };
  });

  const result = await generateDailyInstances(new Date('2026-11-26T12:00:00.000Z'));
  assert.equal(result.businessDate, '2026-11-26');
  const habitInsert = inserts.find(({ params }) => params[3] === 'habit');
  const taskInsert = inserts.find(({ params }) => params[3] === 'task');
  assert.equal(habitInsert.params[7], 'pending');
  assert.equal(taskInsert.params[7], 'cancelled');
  assert.equal(statements.some(({ sql }) => sql.includes('FROM habit_checkins')), false);
});

test('多设备日常提醒按音箱分别生成实例', async () => {
  const inserts = [];
  const rule = {
    id: 22, parent_id: 1, child_id: 2, kind: 'custom', source_id: null,
    title: '双音箱提醒', message_template: null, time_of_day: '21:00', days_of_week: 127,
    speaker_target: 'play', speaker_targets: ['play', 'touchscreen'],
    quiet_start: '00:00', quiet_end: '00:00', starts_on: null, ends_on: null, enabled: true,
  };
  pool.connect = async () => fakeClient((sql, params) => {
    if (sql.includes('SELECT * FROM reminder_rules')) return { rows: [rule] };
    if (sql.includes('SELECT nickname FROM users')) return { rows: [{ nickname: '米奇' }] };
    if (sql.includes('INSERT INTO reminder_instances')) {
      inserts.push(params);
      return { rows: [], rowCount: 1 };
    }
    return { rows: [], rowCount: 1 };
  });

  await generateDailyInstances(new Date('2026-11-26T12:00:00.000Z'));
  assert.equal(inserts.length, 2);
  assert.deepEqual(inserts.map((params) => params[9]), ['play', 'touchscreen']);
  assert.equal(new Set(inserts.map((params) => params[10])).size, 2);
  assert.ok(inserts.every((params) => params[10].startsWith('rule:22:2026-11-26:')));
});

test('提醒与通知钩子使用保存点，失败不会中止主事务', async () => {
  process.env.REMINDER_ENABLED = 'true';
  for (const hook of [runReminderHook, runNotificationHook]) {
    const statements = [];
    const client = fakeClient((sql) => statements.push(sql));
    await hook(client, async () => {
      throw new Error('simulated failure');
    });
    assert.deepEqual(statements, [
      hook === runReminderHook ? 'SAVEPOINT miqi_reminder' : 'SAVEPOINT miqi_notification',
      hook === runReminderHook ? 'ROLLBACK TO SAVEPOINT miqi_reminder' : 'ROLLBACK TO SAVEPOINT miqi_notification',
      hook === runReminderHook ? 'RELEASE SAVEPOINT miqi_reminder' : 'RELEASE SAVEPOINT miqi_notification',
    ]);
  }
});

test('新建提醒未指定静默时间时使用 23:00 到 06:00', async () => {
  let insertedParams;
  pool.query = async () => ({ rows: [] });
  pool.connect = async () => fakeClient((sql, params) => {
    if (sql.includes('SELECT id FROM parent_children')) return { rows: [{ id: 1 }] };
    if (sql.includes('INSERT INTO reminder_rules')) {
      insertedParams = params;
      return { rows: [{ id: 1, ...Object.fromEntries(['child_id', 'kind', 'source_id', 'title', 'message_template', 'time_of_day', 'days_of_week', 'delay_minutes', 'speaker_target', 'quiet_start', 'quiet_end', 'starts_on', 'ends_on', 'enabled'].map((key, index) => [key, params[index + 1]])) }] };
    }
    return { rows: [] };
  });
  let response;
  await reminderController.createRule(
    { body: { child_id: 2, kind: 'custom', title: '测试提醒' }, user: { id: 1, nickname: '家长' } },
    { status() { return this; }, json(value) { response = value; } },
    (error) => { throw error; }
  );
  assert.equal(insertedParams[10], '23:00');
  assert.equal(insertedParams[11], '06:00');
  assert.equal(response.data.rule.quiet_start, '23:00');
  assert.equal(response.data.rule.quiet_end, '06:00');
});

test('新建提醒可以保存多个播报设备', async () => {
  let insertedParams;
  pool.query = async () => ({ rows: [] });
  pool.connect = async () => fakeClient((sql, params) => {
    if (sql.includes('SELECT id FROM parent_children')) return { rows: [{ id: 1 }] };
    if (sql.includes('INSERT INTO reminder_rules')) {
      insertedParams = params;
      return { rows: [{ id: 1, speaker_target: params[9], speaker_targets: params[15] }] };
    }
    return { rows: [] };
  });
  let response;
  await reminderController.createRule(
    {
      body: {
        child_id: 2,
        kind: 'custom',
        title: '双音箱提醒',
        speaker_targets: ['play', 'touchscreen'],
      },
      user: { id: 1, nickname: '家长' },
    },
    { status() { return this; }, json(value) { response = value; } },
    (error) => { throw error; },
  );
  assert.equal(insertedParams[9], 'play');
  assert.deepEqual(insertedParams[15], ['play', 'touchscreen']);
  assert.deepEqual(response.data.rule.speaker_targets, ['play', 'touchscreen']);
});

test('审核提醒遵守生效日期，撤销后可重新生成', async () => {
  const statements = [];
  const client = fakeClient((sql, params) => {
    statements.push({ sql, params });
    if (sql.includes("kind = 'review'")) {
      return {
        rows: [{
          id: 7,
          parent_id: 2,
          delay_minutes: 5,
          message_template: null,
          title: '审核提醒',
          quiet_start: '21:00',
          quiet_end: '08:00',
          speaker_target: 'touchscreen',
        }],
      };
    }
    if (sql.includes('INSERT INTO reminder_instances')) return { rows: [{ id: 11 }] };
    return { rows: [] };
  });

  const id = await createReviewReminder(client, {
    childId: 3,
    kind: 'task',
    sourceId: 9,
    childName: '米奇',
    sourceName: '阅读',
  });
  assert.deepEqual(id, { id: 11 });
  const ruleQuery = statements.find(({ sql }) => sql.includes("kind = 'review'"));
  assert.match(ruleQuery.sql, /starts_on <= \$2::date/);
  assert.match(ruleQuery.sql, /ends_on >= \$2::date/);
  const insert = statements.find(({ sql }) => sql.includes('INSERT INTO reminder_instances'));
  assert.match(insert.params.at(-1), /^review:task:9:\d{4}-\d{2}-\d{2}$/);
  assert.match(insert.sql, /'cancelled', 'failed', 'accepted'/);
  assert.match(insert.sql, /attempts = 0/);
  assert.match(insert.sql, /delivery_key = md5/);
});

test('审核提交提醒按所选音箱分别生成', async () => {
  const inserts = [];
  const client = fakeClient((sql, params) => {
    if (sql.includes("kind = 'review'")) {
      return { rows: [{
        id: 7, parent_id: 2, delay_minutes: 0, message_template: null,
        title: '审核提醒', quiet_start: '00:00', quiet_end: '00:00',
        speaker_target: 'play', speaker_targets: ['play', 'touchscreen'],
      }] };
    }
    if (sql.includes('INSERT INTO reminder_instances')) {
      inserts.push(params);
      return { rows: [{ id: inserts.length }] };
    }
    return { rows: [] };
  });

  const result = await createReviewReminder(client, {
    childId: 3, kind: 'task', sourceId: 9, childName: '米奇', sourceName: '阅读',
  });
  assert.deepEqual(result, { id: 1 });
  assert.equal(inserts.length, 2);
  assert.deepEqual(inserts.map((params) => params[7]), ['play', 'touchscreen']);
  assert.equal(new Set(inserts.map((params) => params[8])).size, 2);
});

test('审核结果立即进入两分钟窗口，不叠加提交延迟且不使用家长提醒文案', async () => {
  const statements = [];
  const before = Date.now();
  const client = fakeClient((sql, params) => {
    statements.push({ sql, params });
    if (sql.includes("kind = 'review'")) {
      return {
        rows: [{
          id: 7,
          parent_id: 2,
          delay_minutes: 90,
          message_template: '请家长审核 {source}',
          title: '家长审核提醒',
          quiet_start: '00:00',
          quiet_end: '00:00',
          speaker_target: 'play',
        }],
      };
    }
    if (sql.includes('INSERT INTO reminder_instances')) return { rows: [{ id: 12 }] };
    return { rows: [] };
  });

  const id = await createReviewResultReminder(client, {
    childId: 3,
    kind: 'task',
    sourceId: 9,
    childName: '米奇',
    sourceName: '阅读',
    reviewStatus: 'approved',
    pointsEarned: 6,
    pointsBalance: 16,
  });
  assert.deepEqual(id, { id: 12 });
  const insert = statements.find(({ sql }) => sql.includes('INSERT INTO reminder_instances'));
  assert.equal(insert.params[6], '米奇，任务「阅读」审核通过，本次一共获得 6 积分，总共剩余 16 积分');
  assert.equal(insert.params[7], 'play');
  assert.equal(insert.params[8], 'approved');
  assert.match(insert.params[9], /^review_result:task:9:\d{4}-\d{2}-\d{2}$/);
  assert.equal(insert.params[10], 6);
  assert.equal(insert.params[11], 16);
  const scheduledAt = insert.params[5];
  assert.ok(scheduledAt instanceof Date);
  assert.ok(scheduledAt.getTime() >= before);
  assert.ok(scheduledAt.getTime() - before < 5000);
  assert.match(insert.sql, /delivery_batch_key = NULL/);
});

test('审核结果提醒按所选音箱分别生成且保留积分信息', async () => {
  const inserts = [];
  const client = fakeClient((sql, params) => {
    if (sql.includes("kind = 'review'")) {
      return { rows: [{
        id: 7, parent_id: 2, delay_minutes: 0, message_template: null,
        title: '审核提醒', quiet_start: '00:00', quiet_end: '00:00',
        speaker_target: 'play', speaker_targets: ['play', 'touchscreen'],
      }] };
    }
    if (sql.includes('INSERT INTO reminder_instances')) {
      inserts.push(params);
      return { rows: [{ id: inserts.length }] };
    }
    return { rows: [] };
  });

  await createReviewResultReminder(client, {
    childId: 3, kind: 'task', sourceId: 9, childName: '米奇', sourceName: '阅读',
    reviewStatus: 'approved', pointsEarned: 6, pointsBalance: 16,
  });
  assert.equal(inserts.length, 2);
  assert.deepEqual(inserts.map((params) => params[7]), ['play', 'touchscreen']);
  assert.ok(inserts.every((params) => params[10] === 6 && params[11] === 16));
  assert.equal(new Set(inserts.map((params) => params[9])).size, 2);
});

test('审核结果合并播报区分通过和未通过', () => {
  const instances = [
    { message: '米奇，任务「阅读」审核通过', child_name: '米奇', review_status: 'approved' },
    { message: '米奇，习惯「饭前洗手」审核未通过', child_name: '米奇', review_status: 'rejected' },
    { message: '米奇，任务「口算」审核通过', child_name: '米奇', review_status: 'approved' },
  ];
  assert.equal(
    buildReviewResultBatchMessage(instances),
    '米奇有 3 条审核结果，2 条通过，1 条未通过，请查看详情',
  );
  assert.equal(buildReviewResultBatchMessage(instances.slice(0, 1)), instances[0].message);
});

test('审核结果合并播报汇总本次积分和最终余额', () => {
  const instances = [
    { message: '米奇，任务「阅读」审核通过', child_name: '米奇', review_status: 'approved', points_earned: 6, points_balance: 16 },
    { message: '米奇，习惯「饭前洗手」审核通过', child_name: '米奇', review_status: 'approved', points_earned: 4, points_balance: 20 },
    { message: '米奇，任务「口算」审核未通过', child_name: '米奇', review_status: 'rejected' },
  ];
  assert.equal(
    buildReviewResultBatchMessage(instances),
    '米奇有 3 条审核结果，2 条通过，1 条未通过；本次一共获得 10 积分，总共剩余 20 积分，请查看详情',
  );
});

test('拒绝后恢复当天日常提醒，并生成新的投递标识', async () => {
  const updates = [];
  const selects = [];
  const client = fakeClient((sql) => {
    if (sql.includes('SELECT s.is_active')) {
      selects.push(sql);
      return { rows: [{ is_active: true, scheduled_date: null, end_date: null, has_active_record: false }] };
    }
    if (sql.includes('FROM reminder_instances i')) {
      return { rows: [{ id: 12, quiet_start: '21:00', quiet_end: '08:00', starts_on: null, ends_on: null }] };
    }
    if (sql.includes('UPDATE reminder_instances')) {
      updates.push(sql);
      return { rows: [], rowCount: 1 };
    }
    return { rows: [], rowCount: 0 };
  });

  const restored = await restoreSourceReminders(client, {
    childId: 3,
    sourceId: 9,
    businessDate: '2026-11-25',
  });
  assert.equal(restored, 1);
  assert.equal(updates.length, 1);
  assert.match(selects[0], /FOR SHARE OF s/);
  assert.match(selects[0], /has_active_record/);
  assert.match(updates[0], /attempts = 0/);
  assert.match(updates[0], /delivery_key = md5/);
  assert.match(updates[0], /accepted_at = NULL/);
});

test('当天仍有待审核或已通过任务记录时不恢复日常提醒', async () => {
  let updateCalled = false;
  const client = fakeClient((sql) => {
    if (sql.includes('SELECT s.is_active')) {
      return { rows: [{ is_active: true, has_active_record: true }] };
    }
    if (sql.includes('UPDATE reminder_instances')) updateCalled = true;
    return { rows: [], rowCount: 0 };
  });
  const restored = await restoreSourceReminders(client, {
    childId: 3,
    sourceId: 9,
    businessDate: '2026-11-25',
  });
  assert.equal(restored, 0);
  assert.equal(updateCalled, false);
});

test('编辑规则只取消待投递实例，不打断已在途投递', async () => {
  const current = {
    id: 4,
    parent_id: 1,
    child_id: 2,
    kind: 'custom',
    source_id: null,
    title: '测试',
    message_template: null,
    time_of_day: '19:00',
    days_of_week: 127,
    delay_minutes: 0,
    speaker_target: 'touchscreen',
    quiet_start: '21:00',
    quiet_end: '08:00',
    starts_on: null,
    ends_on: null,
    enabled: true,
  };
  let cancellationSql = '';
  pool.query = async () => ({ rows: [] });
  pool.connect = async () => fakeClient((sql) => {
    if (sql.includes('SELECT * FROM reminder_rules')) return { rows: [current] };
    if (sql.includes('SELECT id FROM parent_children')) return { rows: [{ id: 1 }] };
    if (sql.includes('UPDATE reminder_rules SET')) return { rows: [{ ...current, enabled: false }] };
    if (sql.includes('UPDATE reminder_instances')) cancellationSql = sql;
    return { rows: [] };
  });
  let response;
  await reminderController.updateRule(
    { params: { id: '4' }, body: { enabled: false }, user: { id: 1, nickname: '家长' } },
    { json(value) { response = value; } },
    (error) => { throw error; }
  );
  assert.equal(response.data.rule.enabled, false);
  assert.match(cancellationSql, /status = 'pending'/);
  assert.doesNotMatch(cancellationSql, /processing/);
});

test('审核合并播报最多列出五项并统计全部记录', () => {
  const instances = Array.from({ length: 7 }, (_, index) => ({
    message: `第 ${index + 1} 条`,
    child_name: '米奇',
    source_name: `事项${index + 1}`,
  }));
  assert.equal(
    buildReviewBatchMessage(instances),
    '米奇有 7 条记录待审核：事项1、事项2、事项3、事项4、事项5等，请及时审核',
  );
});

test('审核提醒等待2分钟后合并投递，重试沿用同一合并标识', async () => {
  process.env.REMINDER_ENABLED = 'true';
  process.env.REMINDER_WEBHOOK_URL = 'https://ha.example.test/api/webhook/miqi';
  process.env.REMINDER_WEBHOOK_TOKEN = 'test-token';
  let ready = false;
  let groupSql = '';
  let groupParams;
  const states = new Map([
    [31, { id: 31, attempts: 0, status: 'pending', delivery_key: 'review-key-31', kind: 'review', child_id: 3, parent_id: 1, source_id: 101, message: '米奇提交了任务「阅读」，请审核', speaker_target: 'play', scheduled_at: new Date(), child_name: '米奇', source_name: '阅读' }],
    [32, { id: 32, attempts: 0, status: 'pending', delivery_key: 'review-key-32', kind: 'review', child_id: 3, parent_id: 1, source_id: 102, message: '米奇打卡了习惯「饭前洗手」，请审核', speaker_target: 'play', scheduled_at: new Date(), child_name: '米奇', source_name: '饭前洗手' }],
  ]);
  const deliveryParams = [];

  pool.connect = async () => fakeClient((sql, params) => {
    if (sql.includes('GROUP BY i.parent_id, i.child_id, i.speaker_target, i.kind')) {
      groupSql = sql;
      groupParams = params;
      return { rows: ready ? [{ parent_id: 1, child_id: 3, speaker_target: 'play', kind: 'review', oldest_due: new Date() }] : [] };
    }
    if (sql.includes('SELECT i.*, u.nickname AS child_name')) {
      return { rows: ready ? [...states.values()] : [] };
    }
    if (sql.includes("SET status = 'processing'") && sql.includes('delivery_batch_key')) {
      const instance = states.get(params[0]);
      instance.attempts += 1;
      instance.status = 'processing';
      instance.delivery_batch_key = params[1];
      return { rows: [instance] };
    }
    if (sql.includes('INSERT INTO reminder_deliveries')) {
      deliveryParams.push(params);
      return { rows: [], rowCount: 1 };
    }
    if (sql.includes("SET status = 'accepted'")) {
      states.get(params[0]).status = 'accepted';
      return { rows: [], rowCount: 1 };
    }
    if (sql.includes("SET status = 'pending', next_attempt_at = NOW() + $2")) {
      states.get(params[0]).status = 'pending';
      return { rows: [], rowCount: 1 };
    }
    return { rows: [], rowCount: 1 };
  });

  const payloads = [];
  const statuses = [500, 200];
  globalThis.fetch = async (_url, options) => {
    payloads.push(JSON.parse(options.body));
    const status = statuses.shift();
    return { ok: status === 200, status, text: async () => (status === 200 ? 'accepted' : 'failed') };
  };

  assert.deepEqual(await processDueInstances(), { configured: true, processed: 0, accepted: 0, failed: 0 });
  assert.equal(payloads.length, 0);

  ready = true;
  assert.deepEqual(await processDueInstances(), { configured: true, processed: 2, accepted: 0, failed: 2 });
  assert.deepEqual(await processDueInstances(), { configured: true, processed: 2, accepted: 2, failed: 0 });
  assert.equal(payloads.length, 2);
  assert.equal(groupParams[1], 120000);
  assert.match(groupSql, /MIN\(i\.next_attempt_at\) <= NOW\(\)/);
  assert.equal(payloads[0].delivery_key, payloads[1].delivery_key);
  assert.deepEqual(payloads[0].reminder_ids, [31, 32]);
  assert.equal(payloads[0].reminder_count, 2);
  assert.equal(payloads[0].message, '米奇有 2 条记录待审核：阅读、饭前洗手，请及时审核');
  assert.equal(deliveryParams.length, 4);
  assert.ok(deliveryParams.every((params) => params[1] === payloads[0].delivery_key));
  assert.deepEqual(deliveryParams.map((params) => [params[0], params[2]]), [[31, 1], [32, 1], [31, 2], [32, 2]]);
});

test('审核提交提醒和审核结果使用独立合并批次', async () => {
  process.env.REMINDER_ENABLED = 'true';
  process.env.REMINDER_WEBHOOK_URL = 'https://ha.example.test/api/webhook/miqi';
  const states = new Map([
    [51, { id: 51, attempts: 0, status: 'pending', delivery_key: 'review-51', kind: 'review', parent_id: 1, child_id: 3, speaker_target: 'play', source_id: 101, message: '米奇提交了任务「阅读」，请审核', scheduled_at: new Date(), child_name: '米奇', source_name: '阅读' }],
    [52, { id: 52, attempts: 0, status: 'pending', delivery_key: 'result-52', kind: 'review_result', parent_id: 1, child_id: 3, speaker_target: 'play', source_id: 102, message: '米奇，任务「阅读」审核通过', review_status: 'approved', scheduled_at: new Date(), child_name: '米奇', source_name: '阅读' }],
    [53, { id: 53, attempts: 0, status: 'pending', delivery_key: 'result-53', kind: 'review_result', parent_id: 1, child_id: 3, speaker_target: 'play', source_id: 103, message: '米奇，习惯「饭前洗手」审核未通过', review_status: 'rejected', scheduled_at: new Date(), child_name: '米奇', source_name: '饭前洗手' }],
  ]);

  pool.connect = async () => fakeClient((sql, params) => {
    if (sql.includes('GROUP BY i.parent_id, i.child_id, i.speaker_target, i.kind')) {
      return { rows: [
        { parent_id: 1, child_id: 3, speaker_target: 'play', kind: 'review' },
        { parent_id: 1, child_id: 3, speaker_target: 'play', kind: 'review_result' },
      ] };
    }
    if (sql.includes('SELECT i.*, u.nickname AS child_name')) {
      return { rows: [...states.values()].filter((item) => item.kind === params[3]) };
    }
    if (sql.includes("SET status = 'processing'") && sql.includes('delivery_batch_key')) {
      const instance = states.get(params[0]);
      instance.attempts += 1;
      instance.status = 'processing';
      instance.delivery_batch_key = params[1];
      return { rows: [instance] };
    }
    if (sql.includes("SET status = 'accepted'")) {
      states.get(params[0]).status = 'accepted';
      return { rows: [], rowCount: 1 };
    }
    return { rows: [], rowCount: 1 };
  });

  const payloads = [];
  globalThis.fetch = async (_url, options) => {
    payloads.push(JSON.parse(options.body));
    return { ok: true, status: 200, text: async () => 'accepted' };
  };

  assert.deepEqual(await processDueInstances(), { configured: true, processed: 3, accepted: 3, failed: 0 });
  assert.equal(payloads.length, 2);
  const review = payloads.find((item) => item.kind === 'review');
  const result = payloads.find((item) => item.kind === 'review_result');
  assert.equal(review.source_id, 101);
  assert.equal(review.reminder_count, undefined);
  assert.deepEqual(result.reminder_ids, [52, 53]);
  assert.equal(result.review_status, 'approved');
  assert.equal(result.message, '米奇有 2 条审核结果，1 条通过，1 条未通过，请查看详情');
  assert.notEqual(review.delivery_key, result.delivery_key);
});

test('审核批次进入静默时段后顺延且不发送 Webhook', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: new Date('2026-11-26T15:00:10.000Z') });
  process.env.REMINDER_ENABLED = 'true';
  process.env.REMINDER_WEBHOOK_URL = 'https://ha.example.test/api/webhook/miqi';
  let deferred;
  let selected = false;
  let fetchCalls = 0;

  pool.connect = async () => fakeClient((sql, params) => {
    if (sql.includes('GROUP BY i.parent_id, i.child_id, i.speaker_target, i.kind')) {
      return { rows: [{ parent_id: 1, child_id: 3, speaker_target: 'play', kind: 'review_result', quiet_start: '23:00', quiet_end: '06:00' }] };
    }
    if (sql.includes('UPDATE reminder_instances i')) {
      deferred = { sql, params };
      return { rows: [], rowCount: 1 };
    }
    if (sql.includes('SELECT i.*, u.nickname AS child_name')) selected = true;
    return { rows: [], rowCount: 0 };
  });
  globalThis.fetch = async () => {
    fetchCalls += 1;
    throw new Error('静默时段不应发送 Webhook');
  };

  assert.deepEqual(await processDueInstances(), { configured: true, processed: 0, accepted: 0, failed: 0 });
  assert.equal(fetchCalls, 0);
  assert.equal(selected, false);
  assert.match(deferred.sql, /next_attempt_at = \$5/);
  assert.equal(deferred.params[4].toISOString(), '2026-11-26T22:00:00.000Z');
});

test('租约过期且已尝试三次的实例直接失败，不再发起第四次投递', async () => {
  process.env.REMINDER_ENABLED = 'true';
  process.env.REMINDER_WEBHOOK_URL = 'https://ha.example.test/api/webhook/miqi';
  const instance = {
    id: 71,
    attempts: 3,
    status: 'processing',
    lease_until: new Date(Date.now() - 1000),
    delivery_key: 'exhausted-delivery-key',
    kind: 'custom',
    child_id: 3,
    source_id: null,
    message: '达到重试上限的提醒',
    speaker_target: 'touchscreen',
    scheduled_at: new Date(),
  };
  let exhaustedUpdate;
  let recoveryUpdate;
  let fetchCalls = 0;

  pool.connect = async () => fakeClient((sql, params) => {
    if (sql.includes('attempts >= $2')) {
      exhaustedUpdate = { sql, params };
      instance.status = 'failed';
      instance.lease_until = null;
      return { rows: [], rowCount: 1 };
    }
    if (sql.includes("SET status = 'pending', next_attempt_at = NOW(), lease_until = NULL")) {
      recoveryUpdate = { sql, params };
      return { rows: [], rowCount: 0 };
    }
    if (sql.includes('GROUP BY i.parent_id, i.child_id, i.speaker_target, i.kind')) {
      return { rows: [], rowCount: 0 };
    }
    if (sql.includes('SELECT * FROM reminder_instances')) {
      return { rows: [], rowCount: 0 };
    }
    return { rows: [], rowCount: 0 };
  });
  globalThis.fetch = async () => {
    fetchCalls += 1;
    throw new Error('不应发起第四次投递');
  };

  assert.deepEqual(await processDueInstances(), { configured: true, processed: 0, accepted: 0, failed: 0 });
  assert.equal(fetchCalls, 0);
  assert.equal(instance.status, 'failed');
  assert.equal(instance.lease_until, null);
  assert.deepEqual(exhaustedUpdate.params, [[], 3]);
  assert.match(exhaustedUpdate.sql, /last_error = COALESCE/);
  assert.deepEqual(recoveryUpdate.params, [[], 3]);
  assert.match(recoveryUpdate.sql, /attempts < \$2/);
});

test('第三次 Webhook 超时后正确标记失败并写入错误原因', async () => {
  process.env.REMINDER_ENABLED = 'true';
  process.env.REMINDER_WEBHOOK_URL = 'https://ha.example.test/api/webhook/miqi';
  process.env.REMINDER_HTTP_TIMEOUT_MS = '1';
  const instance = {
    id: 61,
    attempts: 0,
    status: 'pending',
    delivery_key: 'timeout-delivery-key',
    kind: 'custom',
    child_id: 3,
    source_id: null,
    message: '超时测试提醒',
    speaker_target: 'touchscreen',
    scheduled_at: new Date(),
  };
  const deliveryParams = [];
  const retryUpdates = [];
  let failedUpdate;
  let fetchCalls = 0;

  pool.connect = async () => fakeClient((sql, params) => {
    if (sql.includes('attempts >= $2')) {
      if (instance.status === 'processing' && instance.attempts >= 3) {
        failedUpdate = { sql, params };
        instance.status = 'failed';
        instance.lease_until = null;
        return { rows: [], rowCount: 1 };
      }
      return { rows: [], rowCount: 0 };
    }
    if (sql.includes("SET status = 'pending', next_attempt_at = NOW(), lease_until = NULL")) {
      return { rows: [], rowCount: 0 };
    }
    if (sql.includes('SELECT * FROM reminder_instances')) {
      return { rows: instance.status === 'pending' ? [instance] : [], rowCount: instance.status === 'pending' ? 1 : 0 };
    }
    if (sql.includes("SET status = 'processing'") && sql.includes('RETURNING *')) {
      instance.attempts += 1;
      instance.status = 'processing';
      return { rows: [instance], rowCount: 1 };
    }
    if (sql.includes('INSERT INTO reminder_deliveries')) {
      deliveryParams.push(params);
      return { rows: [], rowCount: 1 };
    }
    if (sql.includes("SET status = 'pending', next_attempt_at = NOW() +")) {
      retryUpdates.push({ sql, params });
      instance.status = 'pending';
      return { rows: [], rowCount: 1 };
    }
    if (sql.includes("SET status = 'failed'")) {
      failedUpdate = { sql, params };
      instance.status = 'failed';
      return { rows: [], rowCount: 1 };
    }
    return { rows: [], rowCount: 0 };
  });
  globalThis.fetch = async () => {
    fetchCalls += 1;
    const error = new Error('aborted');
    error.name = 'AbortError';
    throw error;
  };

  assert.deepEqual(await processDueInstances(), { configured: true, processed: 1, accepted: 0, failed: 1 });
  assert.deepEqual(await processDueInstances(), { configured: true, processed: 1, accepted: 0, failed: 1 });
  assert.deepEqual(await processDueInstances(), { configured: true, processed: 1, accepted: 0, failed: 1 });
  assert.equal(fetchCalls, 3);
  assert.equal(instance.status, 'failed');
  assert.equal(instance.attempts, 3);
  assert.deepEqual(deliveryParams.map((params) => [params[0], params[2], params[3]]), [
    [61, 1, 'failed'],
    [61, 2, 'failed'],
    [61, 3, 'failed'],
  ]);
  assert.match(failedUpdate.sql, /last_error = \$2/);
  assert.match(failedUpdate.sql, /attempts = \$3/);
  assert.deepEqual(failedUpdate.params, [61, 'Webhook 请求超时', 3]);
  assert.equal(retryUpdates.length, 2);
  assert.match(retryUpdates[0].sql, /attempts = \$4/);
  assert.deepEqual(retryUpdates.map(({ params }) => [params[1], params[3]]), [[1, 1], [5, 2]]);
});

test('HA 已受理但结果落库失败时只重试落库，不重复请求 Webhook', async () => {
  process.env.REMINDER_ENABLED = 'true';
  process.env.REMINDER_WEBHOOK_URL = 'https://ha.example.test/api/webhook/miqi';
  process.env.REMINDER_WEBHOOK_TOKEN = 'test-token';
  let dueSelected = false;
  let deliveryInserts = 0;
  const deliveryParams = [];
  let fetchCalls = 0;
  let payload;
  const leaseUpdates = [];

  pool.connect = async () => fakeClient((sql, params) => {
    if (sql.includes("SET status = 'skipped'") || sql.includes("SET status = 'pending', next_attempt_at = NOW()")) {
      leaseUpdates.push(sql);
    }
    if (sql.includes('SELECT * FROM reminder_instances')) {
      if (dueSelected) return { rows: [] };
      dueSelected = true;
      return {
        rows: [{
          id: 21,
          attempts: 0,
          status: 'pending',
          delivery_key: 'stable-delivery-key',
          kind: 'custom',
          child_id: 3,
          source_id: null,
          message: '测试提醒',
          speaker_target: 'touchscreen',
          scheduled_at: new Date(),
        }],
      };
    }
    if (sql.includes("SET status = 'processing'") && sql.includes('RETURNING *')) {
      return {
        rows: [{
          id: 21,
          attempts: 1,
          status: 'processing',
          delivery_key: 'stable-delivery-key',
          kind: 'custom',
          child_id: 3,
          source_id: null,
          message: '测试提醒',
          speaker_target: 'touchscreen',
          scheduled_at: new Date(),
        }],
      };
    }
    if (sql.includes('INSERT INTO reminder_deliveries')) {
      deliveryInserts += 1;
      deliveryParams.push(params);
      assert.match(sql, /ON CONFLICT \(instance_id, delivery_key, attempt_no\)/);
      if (deliveryInserts <= 2) throw new Error('simulated database failure');
    }
    return { rows: [], rowCount: 1 };
  });

  globalThis.fetch = async (_url, options) => {
    fetchCalls += 1;
    payload = JSON.parse(options.body);
    return { ok: true, status: 200, text: async () => 'accepted' };
  };

  const first = await processDueInstances();
  assert.equal(first.accepted, 1);
  assert.equal(fetchCalls, 1);
  assert.equal(payload.delivery_key, 'stable-delivery-key');

  const second = await processDueInstances();
  assert.equal(second.processed, 0);
  assert.equal(fetchCalls, 1);
  assert.equal(deliveryInserts, 2);

  const third = await processDueInstances();
  assert.equal(third.processed, 0);
  assert.equal(fetchCalls, 1);
  assert.equal(deliveryInserts, 3);
  assert.ok(deliveryParams.every((params) => params[1] === 'stable-delivery-key'));
  assert.ok(leaseUpdates.length >= 4);
  assert.ok(leaseUpdates.every((sql) => sql.includes('id <> ALL($1::int[])')));
  assert.ok(leaseUpdates.some((sql) => sql.includes("SET status = 'pending', next_attempt_at = NOW()")));
});

test('家长撤销不会取消 HA 已受理但尚未落库的审核结果提醒', async () => {
  process.env.REMINDER_ENABLED = 'true';
  process.env.REMINDER_WEBHOOK_URL = 'https://ha.example.test/api/webhook/miqi';
  const instance = {
    id: 22,
    attempts: 0,
    status: 'pending',
    delivery_key: 'result-delivery-key',
    kind: 'review_result',
    review_status: 'approved',
    parent_id: 1,
    child_id: 3,
    speaker_target: 'play',
    source_id: 102,
    message: '米奇，任务「阅读」审核通过',
    scheduled_at: new Date(),
    child_name: '米奇',
    source_name: '阅读',
  };
  let deliveryInserts = 0;
  let fetchCalls = 0;
  let cancellationParams;
  let acceptedUpdateSql = '';

  const handleQuery = async (sql, params) => {
    if (sql.includes('GROUP BY i.parent_id, i.child_id, i.speaker_target, i.kind')) {
      return { rows: instance.status === 'pending' ? [{ parent_id: 1, child_id: 3, speaker_target: 'play', kind: 'review_result', quiet_start: '00:00', quiet_end: '00:00' }] : [] };
    }
    if (sql.includes('SELECT i.*, u.nickname AS child_name')) {
      return { rows: instance.status === 'pending' ? [instance] : [] };
    }
    if (sql.includes("SET status = 'processing'") && sql.includes('delivery_batch_key')) {
      instance.attempts += 1;
      instance.status = 'processing';
      instance.delivery_batch_key = params[1];
      return { rows: [instance] };
    }
    if (sql.includes('INSERT INTO reminder_deliveries')) {
      deliveryInserts += 1;
      if (deliveryInserts === 1) throw new Error('simulated database failure');
      return { rows: [], rowCount: 1 };
    }
    if (sql.includes("SET status = 'accepted'")) {
      acceptedUpdateSql = sql;
      instance.status = 'accepted';
      instance.accepted_at = new Date();
      return { rows: [], rowCount: 1 };
    }
    if (sql.includes("SET status = 'cancelled'") && params[1] === 'review_result') {
      cancellationParams = params;
      if (!params[3]?.includes(instance.id)) instance.status = 'cancelled';
      return { rows: [], rowCount: 1 };
    }
    return { rows: [], rowCount: 0 };
  };
  pool.connect = async () => fakeClient(handleQuery);
  globalThis.fetch = async () => {
    fetchCalls += 1;
    return { ok: true, status: 200, text: async () => 'accepted' };
  };

  assert.equal((await processDueInstances()).accepted, 1);
  assert.equal(instance.status, 'processing');
  await cancelSourceReminders(fakeClient(handleQuery), { childId: 3, kind: 'review_result', sourceId: 102 });
  assert.deepEqual(cancellationParams, [3, 'review_result', 102, [22]]);
  assert.equal(instance.status, 'processing');

  assert.deepEqual(await processDueInstances(), { configured: true, processed: 0, accepted: 0, failed: 0 });
  assert.equal(fetchCalls, 1);
  assert.equal(deliveryInserts, 2);
  assert.equal(instance.status, 'accepted');
  assert.ok(instance.accepted_at);
  assert.match(acceptedUpdateSql, /status IN \('processing', 'cancelled'\)/);
});

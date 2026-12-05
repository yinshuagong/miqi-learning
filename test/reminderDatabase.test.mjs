import assert from 'node:assert/strict';
import http from 'node:http';
import { createRequire } from 'node:module';
import test from 'node:test';
import { formatBusinessDate } from '../backend/src/utils/businessDate.js';

const backendRequire = createRequire(new URL('../backend/package.json', import.meta.url));
backendRequire('dotenv').config({ path: new URL('../backend/.env', import.meta.url) });

const shanghaiParts = (date) => {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(date);
  const get = (type) => parts.find((part) => part.type === type).value;
  return { date: `${get('year')}-${get('month')}-${get('day')}`, time: `${get('hour')}:${get('minute')}` };
};

const callController = async (controller, req) => {
  let result;
  const res = {
    statusCode: 200,
    status(code) { this.statusCode = code; return this; },
    json(value) { result = value; return this; },
  };
  await controller(req, res, (error) => { throw error; });
  return { statusCode: res.statusCode, body: result };
};

test('真实 PostgreSQL 提醒 CRUD、重试与 Webhook 链路', { skip: process.env.REMINDER_DB_TEST !== 'true' }, async (t) => {
  const requests = [];
  const responseStatuses = [500, 200, 200, 200, 200];
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (chunk) => { body += chunk; });
    req.on('end', () => {
      const payload = JSON.parse(body);
      requests.push({ payload, auth: req.headers.authorization });
      const status = responseStatuses.shift() ?? 200;
      res.writeHead(status, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ accepted: status === 200 }));
    });
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  process.env.REMINDER_ENABLED = 'true';
  process.env.REMINDER_WEBHOOK_TOKEN = 'db-check-token';
  process.env.REMINDER_WEBHOOK_URL = `http://127.0.0.1:${server.address().port}/hook`;

  const { pool } = await import('../backend/src/config/database.js');
  const {
    generateDailyInstances, processDueInstances, cancelSourceReminders,
    restoreSourceReminders, createReviewReminder, createReviewResultReminder,
  } = await import('../backend/src/services/reminderService.js');
  const { createRule, updateRule, listRules, listInstances, deleteRule } = await import('../backend/src/controllers/reminderController.js');
  const suffix = `${Date.now()}_${Math.random().toString(16).slice(2, 8)}`;
  const parentUsername = `db_check_parent_${suffix}`;
  const childUsername = `db_check_child_${suffix}`;

  try {
    const parent = await pool.query('INSERT INTO users (username,password_hash,role,nickname) VALUES ($1,$2,$3,$4) RETURNING id', [parentUsername, 'unused', 'parent', '数据库校验家长']);
    const child = await pool.query('INSERT INTO users (username,password_hash,role,nickname) VALUES ($1,$2,$3,$4) RETURNING id', [childUsername, 'unused', 'child', '数据库校验孩子']);
    const parentId = parent.rows[0].id;
    const childId = child.rows[0].id;
    await pool.query('INSERT INTO parent_children (parent_id,child_id) VALUES ($1,$2)', [parentId, childId]);
    const task = await pool.query("INSERT INTO tasks (parent_id,title,points,repeat_type) VALUES ($1,'数据库校验任务',5,'daily') RETURNING id", [parentId]);
    const sourceId = task.rows[0].id;
    const oneMinuteAgo = shanghaiParts(new Date(Date.now() - 60000));
    const todayWeekdayBit = 1 << new Date(`${formatBusinessDate()}T00:00:00Z`).getUTCDay();
    const req = { user: { id: parentId, username: parentUsername, nickname: '数据库校验家长' }, body: {
      child_id: childId, kind: 'custom', title: '数据库校验提醒', message_template: '数据库校验内容',
      time_of_day: `${oneMinuteAgo.time}:00`, days_of_week: todayWeekdayBit, quiet_start: '00:00', quiet_end: '00:01',
      speaker_target: 'touchscreen', enabled: true,
    } };
    const created = await callController(createRule, req);
    assert.equal(created.statusCode, 201);
    assert.equal(created.body.data.rule.days_of_week, todayWeekdayBit);
    const ruleId = created.body.data.rule.id;

    const habit = await pool.query("INSERT INTO habits (parent_id, name, category, points) VALUES ($1, '数据库校验习惯', 'life', 5) RETURNING id", [parentId]);
    const checkin = await pool.query("INSERT INTO habit_checkins (habit_id, child_id, checkin_date, status) VALUES ($1, $2, $3::date, 'pending') RETURNING id", [habit.rows[0].id, childId, formatBusinessDate()]);
    const futureTime = shanghaiParts(new Date(Date.now() + 60 * 60 * 1000)).time;
    const habitRule = await callController(createRule, { user: req.user, body: {
      child_id: childId, kind: 'habit', source_id: habit.rows[0].id, title: '习惯定时提醒',
      time_of_day: futureTime, quiet_start: '00:00', quiet_end: '00:00',
    } });
    assert.equal(habitRule.statusCode, 201);

    await generateDailyInstances();
    const habitInstance = await pool.query('SELECT status FROM reminder_instances WHERE rule_id=$1', [habitRule.body.data.rule.id]);
    assert.equal(habitInstance.rows[0].status, 'pending');
    assert.deepEqual(await processDueInstances(), { configured: true, processed: 1, accepted: 0, failed: 1 });
    let row = await pool.query('SELECT * FROM reminder_instances WHERE rule_id=$1', [ruleId]);
    assert.equal(row.rows[0].status, 'pending');
    assert.equal(row.rows[0].attempts, 1);
    const deliveryKey = row.rows[0].delivery_key;
    assert.equal(deliveryKey.length, 32);
    await pool.query('UPDATE reminder_instances SET next_attempt_at=NOW() WHERE rule_id=$1', [ruleId]);
    assert.deepEqual(await processDueInstances(), { configured: true, processed: 1, accepted: 1, failed: 0 });
    row = await pool.query('SELECT * FROM reminder_instances WHERE rule_id=$1', [ruleId]);
    assert.equal(row.rows[0].status, 'accepted');
    assert.equal(row.rows[0].attempts, 2);
    assert.equal(row.rows[0].delivery_key, deliveryKey);
    assert.equal(requests[0].payload.delivery_key, requests[1].payload.delivery_key);
    assert.equal(requests[0].auth, 'Bearer db-check-token');
    assert.equal((await processDueInstances()).processed, 0);
    const deliveries = await pool.query('SELECT attempt_no,status FROM reminder_deliveries WHERE instance_id=$1 ORDER BY attempt_no', [row.rows[0].id]);
    assert.deepEqual(deliveries.rows, [{ attempt_no: 1, status: 'failed' }, { attempt_no: 2, status: 'accepted' }]);

    const updated = await callController(updateRule, { ...req, params: { id: String(ruleId) }, body: { title: '已编辑提醒' } });
    assert.equal(updated.body.data.rule.title, '已编辑提醒');
    const listed = await callController(listRules, { user: req.user, query: { child_id: String(childId) } });
    assert.equal(listed.body.data.rules.find((rule) => rule.id === ruleId).id, ruleId);
    const instances = await callController(listInstances, { user: req.user, query: { child_id: String(childId), kind: 'custom' } });
    assert.equal(instances.body.data.instances.length, 1);
    assert.equal(instances.body.data.instances[0].business_date, formatBusinessDate());

    const taskRule = await callController(createRule, { user: req.user, body: {
      child_id: childId, kind: 'task', source_id: sourceId, title: '任务提醒',
      time_of_day: `${oneMinuteAgo.time}:00`, quiet_start: '00:00', quiet_end: '00:01',
    } });
    await generateDailyInstances();
    const client = await pool.connect();
    try {
      await cancelSourceReminders(client, { childId, kind: 'task', sourceId, businessDate: formatBusinessDate() });
    } finally { client.release(); }
    row = await pool.query('SELECT status FROM reminder_instances WHERE rule_id=$1', [taskRule.body.data.rule.id]);
    assert.equal(row.rows[0].status, 'cancelled');
    const restoreClient = await pool.connect();
    try {
      assert.equal(await restoreSourceReminders(restoreClient, { childId, sourceId, businessDate: formatBusinessDate() }), 1);
    } finally { restoreClient.release(); }
    assert.equal((await processDueInstances()).accepted, 1);

    const firstCompletion = await pool.query("INSERT INTO task_completions (task_id, child_id, completed_date, points_earned, status) VALUES ($1, $2, $3::date, 5, 'pending') RETURNING id", [sourceId, childId, formatBusinessDate()]);
    const reviewRule = await callController(createRule, { user: req.user, body: {
      child_id: childId, kind: 'review', title: '审核提醒', delay_minutes: 0,
    } });
    const reviewClient = await pool.connect();
    try {
      await reviewClient.query('BEGIN');
      const review = await createReviewReminder(reviewClient, { childId, kind: 'task', sourceId: firstCompletion.rows[0].id, childName: '数据库校验孩子', sourceName: '数据库校验任务' });
      await reviewClient.query('COMMIT');
      assert.ok(review.id);
    } finally { reviewClient.release(); }
    assert.equal((await processDueInstances()).accepted, 0);
    await pool.query("UPDATE reminder_instances SET next_attempt_at = NOW() - INTERVAL '2 minutes' WHERE rule_id = $1 AND status = 'pending'", [reviewRule.body.data.rule.id]);
    assert.equal((await processDueInstances()).accepted, 1);
    row = await pool.query('SELECT id,status FROM reminder_instances WHERE rule_id=$1', [reviewRule.body.data.rule.id]);
    assert.equal(row.rows[0].status, 'accepted');
    const firstReview = row.rows[0];
    const repeatClient = await pool.connect();
    try {
      await repeatClient.query('BEGIN');
      const repeated = await createReviewReminder(repeatClient, { childId, kind: 'task', sourceId: firstCompletion.rows[0].id, childName: '数据库校验孩子', sourceName: '数据库校验任务' });
      await repeatClient.query('COMMIT');
      assert.equal(repeated.id, firstReview.id);
    } finally { repeatClient.release(); }
    assert.equal((await processDueInstances()).accepted, 0);
    await pool.query("UPDATE reminder_instances SET next_attempt_at = NOW() - INTERVAL '2 minutes' WHERE rule_id = $1 AND status = 'pending'", [reviewRule.body.data.rule.id]);
    assert.equal((await processDueInstances()).accepted, 1);
    const reviewDeliveries = await pool.query('SELECT delivery_key FROM reminder_deliveries WHERE instance_id=$1 ORDER BY id', [firstReview.id]);
    assert.equal(reviewDeliveries.rows.length, 2);
    assert.equal(new Set(reviewDeliveries.rows.map((item) => item.delivery_key)).size, 2);

    const completion = await pool.query("INSERT INTO task_completions (task_id, child_id, completed_date, points_earned, status) VALUES ($1, $2, $3::date, 5, 'pending') RETURNING id", [sourceId, childId, formatBusinessDate()]);
    const batchClient = await pool.connect();
    try {
      await batchClient.query('BEGIN');
      await createReviewReminder(batchClient, { childId, kind: 'task', sourceId: completion.rows[0].id, childName: '数据库校验孩子', sourceName: '数据库校验任务' });
      await createReviewReminder(batchClient, { childId, kind: 'habit', sourceId: checkin.rows[0].id, childName: '数据库校验孩子', sourceName: '数据库校验习惯' });
      await batchClient.query('COMMIT');
    } finally {
      batchClient.release();
    }
    await pool.query("UPDATE reminder_instances SET next_attempt_at = NOW() - INTERVAL '2 minutes' WHERE rule_id = $1 AND status = 'pending'", [reviewRule.body.data.rule.id]);
    const requestCount = requests.length;
    assert.deepEqual(await processDueInstances(), { configured: true, processed: 2, accepted: 2, failed: 0 });
    assert.equal(requests.length, requestCount + 1);
    assert.equal(requests.at(-1).payload.message, '数据库校验孩子有 2 条记录待审核：数据库校验任务、数据库校验习惯，请及时审核');
    const batchInstances = await pool.query("SELECT id, status FROM reminder_instances WHERE rule_id = $1 AND status = 'accepted' ORDER BY id DESC LIMIT 2", [reviewRule.body.data.rule.id]);
    assert.equal(batchInstances.rows.length, 2);
    const batchDeliveries = await pool.query('SELECT instance_id, delivery_key FROM reminder_deliveries WHERE instance_id = ANY($1::int[])', [batchInstances.rows.map((item) => item.id)]);
    assert.equal(batchDeliveries.rows.length, 2);
    assert.equal(new Set(batchDeliveries.rows.map((item) => item.delivery_key)).size, 1);

    const thirdCompletion = await pool.query("INSERT INTO task_completions (task_id, child_id, completed_date, points_earned, status) VALUES ($1, $2, $3::date, 5, 'pending') RETURNING id", [sourceId, childId, formatBusinessDate()]);
    const mixedBatchClient = await pool.connect();
    try {
      await mixedBatchClient.query('BEGIN');
      await createReviewResultReminder(mixedBatchClient, { childId, kind: 'task', sourceId: completion.rows[0].id, childName: '数据库校验孩子', sourceName: '数据库校验任务', reviewStatus: 'approved', pointsEarned: 5, pointsBalance: 25 });
      await createReviewResultReminder(mixedBatchClient, { childId, kind: 'habit', sourceId: checkin.rows[0].id, childName: '数据库校验孩子', sourceName: '饭前洗手', reviewStatus: 'rejected' });
      await createReviewReminder(mixedBatchClient, { childId, kind: 'task', sourceId: thirdCompletion.rows[0].id, childName: '数据库校验孩子', sourceName: '数据库校验任务' });
      await mixedBatchClient.query('COMMIT');
    } finally {
      mixedBatchClient.release();
    }
    await pool.query("UPDATE reminder_instances SET next_attempt_at = NOW() - INTERVAL '2 minutes' WHERE rule_id = $1 AND status = 'pending'", [reviewRule.body.data.rule.id]);
    const mixedRequestCount = requests.length;
    assert.deepEqual(await processDueInstances(), { configured: true, processed: 3, accepted: 3, failed: 0 });
    assert.equal(requests.length, mixedRequestCount + 2);
    const mixedPayloads = requests.slice(mixedRequestCount).map((item) => item.payload);
    const mixedReview = mixedPayloads.find((item) => item.kind === 'review');
    const mixedResult = mixedPayloads.find((item) => item.kind === 'review_result');
    assert.equal(mixedReview.source_id, thirdCompletion.rows[0].id);
    assert.equal(mixedReview.reminder_count, undefined);
    assert.equal(mixedResult.reminder_count, 2);
    assert.equal(mixedResult.message, '数据库校验孩子有 2 条审核结果，1 条通过，1 条未通过；本次一共获得 5 积分，总共剩余 25 积分，请查看详情');
    assert.notEqual(mixedReview.delivery_key, mixedResult.delivery_key);
    const resultInstances = await callController(listInstances, { user: req.user, query: { child_id: String(childId), kind: 'review_result' } });
    assert.equal(resultInstances.body.data.instances.length, 2);
    assert.deepEqual(resultInstances.body.data.instances.map((item) => item.review_status).sort(), ['approved', 'rejected']);
    const approvedInstance = resultInstances.body.data.instances.find((item) => item.review_status === 'approved');
    assert.equal(approvedInstance.points_earned, 5);
    assert.equal(approvedInstance.points_balance, 25);

    const quietCompletion = await pool.query("INSERT INTO task_completions (task_id, child_id, completed_date, points_earned, status) VALUES ($1, $2, $3::date, 5, 'pending') RETURNING id", [sourceId, childId, formatBusinessDate()]);
    const quietClient = await pool.connect();
    try {
      await quietClient.query('BEGIN');
      await createReviewResultReminder(quietClient, { childId, kind: 'task', sourceId: quietCompletion.rows[0].id, childName: '数据库校验孩子', sourceName: '数据库校验任务', reviewStatus: 'approved' });
      await quietClient.query('COMMIT');
    } finally {
      quietClient.release();
    }
    const quietClock = shanghaiParts(new Date()).time;
    const [quietHour, quietMinute] = quietClock.split(':').map(Number);
    const quietEndMinutes = (quietHour * 60 + quietMinute + 60) % (24 * 60);
    const quietEnd = `${String(Math.floor(quietEndMinutes / 60)).padStart(2, '0')}:${String(quietEndMinutes % 60).padStart(2, '0')}`;
    const quietDedupeKey = `review_result:task:${quietCompletion.rows[0].id}:${formatBusinessDate()}`;
    await pool.query('UPDATE reminder_rules SET quiet_start=$1, quiet_end=$2 WHERE id=$3', [quietClock, quietEnd, reviewRule.body.data.rule.id]);
    await pool.query("UPDATE reminder_instances SET next_attempt_at = NOW() - INTERVAL '2 minutes' WHERE dedupe_key = $1 AND status = 'pending'", [quietDedupeKey]);
    const quietRequestCount = requests.length;
    assert.deepEqual(await processDueInstances(), { configured: true, processed: 0, accepted: 0, failed: 0 });
    assert.equal(requests.length, quietRequestCount);
    const quietInstance = await pool.query('SELECT next_attempt_at FROM reminder_instances WHERE dedupe_key=$1', [quietDedupeKey]);
    assert.ok(quietInstance.rows[0].next_attempt_at > new Date());

    const multiRule = await callController(createRule, { user: req.user, body: {
      child_id: childId, kind: 'custom', title: '双音箱数据库校验', message_template: '双音箱投递内容',
      time_of_day: `${oneMinuteAgo.time}:00`, days_of_week: 127,
      quiet_start: '00:00', quiet_end: '00:00', speaker_targets: ['play', 'touchscreen'], enabled: true,
    } });
    assert.equal(multiRule.statusCode, 201);
    assert.deepEqual(multiRule.body.data.rule.speaker_targets, ['play', 'touchscreen']);
    const storedTargets = await pool.query('SELECT speaker_targets FROM reminder_rules WHERE id=$1', [multiRule.body.data.rule.id]);
    assert.deepEqual(storedTargets.rows[0].speaker_targets, ['play', 'touchscreen']);
    await generateDailyInstances();
    const multiInstances = await pool.query(
      'SELECT id, speaker_target, dedupe_key FROM reminder_instances WHERE rule_id=$1 ORDER BY speaker_target',
      [multiRule.body.data.rule.id],
    );
    assert.deepEqual(multiInstances.rows.map((item) => item.speaker_target), ['play', 'touchscreen']);
    assert.equal(new Set(multiInstances.rows.map((item) => item.dedupe_key)).size, 2);
    const multiRequestCount = requests.length;
    assert.deepEqual(await processDueInstances(), { configured: true, processed: 2, accepted: 2, failed: 0 });
    const multiPayloads = requests.slice(multiRequestCount).map((item) => item.payload);
    assert.deepEqual(multiPayloads.map((item) => item.target).sort(), ['play', 'touchscreen']);
    assert.equal(new Set(multiPayloads.map((item) => item.delivery_key)).size, 2);
    assert.ok(multiPayloads.every((item) => item.message === '双音箱投递内容'));

    await callController(deleteRule, { user: req.user, params: { id: String(ruleId) } });
    assert.equal((await pool.query('SELECT COUNT(*)::int AS count FROM reminder_rules WHERE id=$1', [ruleId])).rows[0].count, 0);
    t.diagnostic(JSON.stringify({ crud: true, retry: true, stableDeliveryKey: true, authenticatedWebhook: true, cancelRestore: true, reviewReminder: true, repeatedReviewAudit: true, reviewBatch: true, reviewResultBatch: true, independentReviewGroups: true, quietDeferral: true, multiSpeakerRules: true, independentSpeakerDelivery: true, legacySingleSpeaker: true }));
  } finally {
    await pool.query('DELETE FROM users WHERE username = ANY($1::text[])', [[parentUsername, childUsername]]);
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
    await pool.end();
  }
});

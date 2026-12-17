/**
 * 兑换扣分/退回流水关联测试（不依赖真实 PostgreSQL）
 *
 * P1 #9：point_ledger 新增 redemption_id（迁移 028）。
 * 覆盖：
 *   1. 审核通过扣分：point_ledger 写入 redemption_id
 *   2. 拒绝/取消退回：优先按 redemption_id 精确查找扣分流水，revert 流水也写 redemption_id
 *   3. 旧记录（迁移前 redeemed_at）：允许 LIKE 标题兜底，且只匹配 redemption_id IS NULL 的流水
 *   4. 新记录不走 LIKE 兜底（即使存在同名旧扣分，也不会误退）
 *   5. 无扣分流水时不退、不写 revert
 *
 * 运行：node backend/test/rewardRefundLedger.test.mjs
 */

import assert from 'node:assert/strict';
import { pool } from '../src/config/database.js';
import { approveRedemption, rejectRedemption, completeRedemption } from '../src/controllers/rewardController.js';
import { deductPoints } from '../src/services/pointService.js';

const RID = 99;
const CHILD = 5;
const TITLE = '乐高小积木';
const POINTS = 12;

const results = [];
const check = (name, fn) => {
  try {
    fn();
    results.push(`PASS ${name}`);
  } catch (err) {
    results.push(`FAIL ${name}\n     ${err.message}`);
  }
};

function makeClient({ recStatus = 'pending', redeemedAt = '2026-12-19T10:00:00+08:00', deductionRows = [{ id: 77 }] } = {}) {
  const log = [];
  const client = {
    async query(sql, params = []) {
      const text = String(sql).replace(/\s+/g, ' ').trim();
      log.push({ text, params });

      if (/^BEGIN|^COMMIT|^ROLLBACK/i.test(text)) return { rows: [], rowCount: 0 };
      if (/FROM reward_redemptions rr/i.test(text)) {
        return {
          rows: [{
            id: RID, child_id: CHILD, points_spent: POINTS, status: recStatus,
            reward_id: 3, title: TITLE, icon: '🧱', redeemed_at: new Date(redeemedAt),
          }],
          rowCount: 1,
        };
      }
      if (/SELECT pl\.id FROM point_ledger pl/i.test(text)) {
        return { rows: deductionRows, rowCount: deductionRows.length };
      }
      if (/SELECT points FROM users WHERE id = \$1 AND role = \$2 FOR UPDATE/i.test(text)) {
        return { rows: [{ points: 100 }], rowCount: 1 };
      }
      if (/SELECT points FROM users WHERE id = \$1 FOR UPDATE/i.test(text)) {
        return { rows: [{ points: 88 }], rowCount: 1 };
      }
      if (/UPDATE users SET points/i.test(text)) return { rows: [], rowCount: 1 };
      if (/INSERT INTO point_ledger/i.test(text)) return { rows: [], rowCount: 1 };
      if (/UPDATE reward_redemptions/i.test(text)) {
        // params: [status, redemptionId, reviewerId]
        return { rows: [{ id: RID, status: params[0] }], rowCount: 1 };
      }
      if (/INSERT INTO notifications/i.test(text)) return { rows: [], rowCount: 1 };
      return { rows: [], rowCount: 0 };
    },
    release() {},
  };
  return { client, log };
}

async function run(handler, req, opts = {}) {
  const { client, log } = makeClient(opts);
  const origConnect = pool.connect;
  const origQuery = pool.query;
  pool.connect = async () => client;
  pool.query = async (sql, params = []) => {
    const text = String(sql).replace(/\s+/g, ' ').trim();
    if (/SELECT points FROM users WHERE id = \$1 AND role = \$2/i.test(text)) return { rows: [{ points: 100 }], rowCount: 1 };
    log.push({ text, params, viaPool: true });
    return { rows: [], rowCount: 0 };
  };
  const captured = { payloads: [], errors: [] };
  const res = {
    status() { return this; },
    json(p) { captured.payloads.push(p); return this; },
  };
  try {
    await handler(req, res, (err) => { if (err) captured.errors.push(err); });
  } finally {
    pool.connect = origConnect;
    pool.query = origQuery;
  }
  return { ...captured, payload: captured.payloads[0], log };
}

const REQ = (body = {}) => ({ params: { id: String(RID) }, body, user: { id: 1, role: 'parent', nickname: '妈妈' } });

// ---------- 1. 审核通过：扣分流水带 redemption_id ----------
{
  const r = await run(approveRedemption, REQ());
  const ledger = r.log.find((q) => /INSERT INTO point_ledger/i.test(q.text));
  check('approve：扣分流水 INSERT 含 redemption_id 列', () => {
    assert.equal(r.errors.length, 0, r.errors[0]?.message);
    assert.ok(ledger, '未写积分流水');
    assert.match(ledger.text, /redemption_id/);
  });
  check('approve：redemption_id = 兑换记录 id，金额为负', () => {
    assert.equal(ledger.params[1], -POINTS);
    assert.equal(ledger.params[3], 'reward');
    assert.equal(ledger.params[5], RID);
  });
}

// ---------- 2. 拒绝：新记录走 redemption_id，精确参数 ----------
{
  const r = await run(rejectRedemption, REQ());
  const find = r.log.find((q) => /SELECT pl\.id FROM point_ledger pl/i.test(q.text));
  const revert = r.log.find((q) => /INSERT INTO point_ledger/i.test(q.text) && /'revert'/.test(q.text));
  check('reject：查询含 redemption_id 精确匹配分支', () => {
    assert.equal(r.errors.length, 0, r.errors[0]?.message);
    assert.ok(find, '未查询扣分流水');
    assert.match(find.text, /pl\.redemption_id = \$3/);
    assert.match(find.text, /pl\.redemption_id IS NULL AND pl\.description LIKE/);
    assert.match(find.text, /\$4::boolean/);
  });
  check('reject：新记录 allowLegacy=false（不走 LIKE 兜底）', () => {
    assert.deepEqual(find.params, [CHILD, TITLE, RID, false]);
  });
  check('reject：退回流水写 revert 且带 redemption_id', () => {
    assert.ok(revert, '未写退回流水');
    assert.match(revert.text, /redemption_id/);
    assert.equal(revert.params[1], POINTS);
    assert.equal(revert.params[3], `兑换拒绝退回: ${TITLE}`);
    assert.equal(revert.params[4], RID);
  });
  check('reject：响应 refunded 与退回余额正确', () => {
    assert.equal(r.payload.data.refunded, POINTS);
    const upd = r.log.find((q) => /UPDATE users SET points/i.test(q.text));
    assert.equal(upd.params[0], 88 + POINTS);
  });
}

// ---------- 3. 拒绝：旧记录（迁移前 redeemed_at）允许 LIKE 兜底 ----------
{
  const r = await run(rejectRedemption, REQ(), { redeemedAt: '2026-08-14T10:00:00+08:00' });
  const find = r.log.find((q) => /SELECT pl\.id FROM point_ledger pl/i.test(q.text));
  check('reject：旧记录 allowLegacy=true', () => {
    assert.equal(r.errors.length, 0, r.errors[0]?.message);
    assert.equal(find.params[3], true);
    assert.equal(r.payload.data.refunded, POINTS);
  });
}

// ---------- 4. 拒绝：新记录即使匹配不到也绝不退旧流水的分 ----------
{
  const r = await run(rejectRedemption, REQ(), { deductionRows: [] });
  check('reject：无扣分流水时不退分、不写 revert', () => {
    assert.equal(r.errors.length, 0, r.errors[0]?.message);
    assert.equal(r.payload.data.refunded, 0);
    assert.equal(r.log.some((q) => /INSERT INTO point_ledger/i.test(q.text)), false);
  });
}

// ---------- 5. 取消（completeRedemption status=cancelled）：新记录精确退回 ----------
{
  const r = await run(completeRedemption, REQ({ status: 'cancelled' }), { recStatus: 'approved' });
  const find = r.log.find((q) => /SELECT pl\.id FROM point_ledger pl/i.test(q.text));
  const revert = r.log.find((q) => /INSERT INTO point_ledger/i.test(q.text) && /'revert'/.test(q.text));
  check('cancel：按 redemption_id 查找，revert 带 redemption_id', () => {
    assert.equal(r.errors.length, 0, r.errors[0]?.message);
    assert.ok(find && revert);
    assert.match(find.text, /pl\.redemption_id = \$3/);
    assert.equal(find.params[3], false);
    assert.equal(revert.params[4], RID);
    assert.equal(revert.params[3], `兑换取消退回: ${TITLE}`);
    assert.equal(r.payload.data.refunded, POINTS);
  });
  check('cancel：旧式退回（redemption_id IS NULL）仍在重复退防护内', () => {
    assert.match(find.text, /pl2\.redemption_id = \$3/);
    assert.match(find.text, /pl2\.redemption_id IS NULL AND \(pl2\.description LIKE '兑换拒绝退回: ' \|\| \$2 OR pl2\.description LIKE '兑换取消退回: ' \|\| \$2\)/);
  });
}

// ---------- 5b. completeRedemption 状态机收紧 ----------
{
  const r = await run(completeRedemption, REQ({ status: 'done' }), { recStatus: 'approved', deductionRows: [] });
  check('complete：approved → done 允许，且不触发退回', () => {
    assert.equal(r.errors.length, 0, r.errors[0]?.message);
    assert.equal(r.payload.data.status, 'done');
    assert.equal(r.payload.data.refunded, 0);
    assert.equal(r.log.some((q) => /INSERT INTO point_ledger/i.test(q.text)), false);
  });
}

{
  const r = await run(completeRedemption, REQ({ status: 'done' }), { recStatus: 'pending' });
  check('complete：pending → done 被拒（须先审核通过扣分）', () => {
    assert.equal(r.errors[0]?.code, 'INVALID_STATUS_TRANSITION');
    assert.match(r.errors[0].message, /待审核.*已兑现/);
    assert.equal(r.log.some((q) => /UPDATE reward_redemptions/i.test(q.text)), false);
  });
}

for (const from of ['rejected', 'done', 'cancelled']) {
  const r = await run(completeRedemption, REQ({ status: 'cancelled' }), { recStatus: from });
  check(`complete：${from} → cancelled 被拒（终态不可再改）`, () => {
    assert.equal(r.errors[0]?.code, 'INVALID_STATUS_TRANSITION');
    assert.equal(r.log.some((q) => /INSERT INTO point_ledger/i.test(q.text)), false);
    assert.equal(r.log.some((q) => /UPDATE reward_redemptions/i.test(q.text)), false);
  });
}

{
  const r = await run(completeRedemption, REQ({ status: 'cancelled' }), { recStatus: 'pending', deductionRows: [] });
  check('complete：pending → cancelled 允许（撤回申请、不退分）', () => {
    assert.equal(r.errors.length, 0, r.errors[0]?.message);
    assert.equal(r.payload.data.status, 'cancelled');
    assert.equal(r.payload.data.refunded, 0);
  });
}

// ---------- 6. deductPoints 第 6 参默认 null（不传不影响宠物/家长扣除） ----------
{
  const { client, log } = makeClient();
  await deductPoints(CHILD, 3, client, '家长扣除', 'deduct');
  const ins = log.find((q) => /INSERT INTO point_ledger/i.test(q.text));
  check('deductPoints：不传 redemptionId 时为 null', () => {
    assert.match(ins.text, /redemption_id/);
    assert.equal(ins.params[3], 'deduct');
    assert.equal(ins.params[4], '家长扣除');
    assert.equal(ins.params[5], null);
  });
}

const failed = results.filter((r) => r.startsWith('FAIL'));
console.log(results.join('\n'));
console.log(`\n${results.length - failed.length}/${results.length} 通过`);
if (failed.length > 0) process.exit(1);

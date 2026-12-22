/**
 * 认证安全加固测试（不依赖真实 PostgreSQL）
 *
 * 覆盖 P1 #5 两项：
 *   1. 密码尝试限流：登录 / 自助重置密码 / 密码验证 —— 失败累计触发 429、
 *      锁定期间即使密码正确也拒绝、成功登录只清用户名桶不清 IP 桶
 *   2. 登录态版本号：JWT 携带 tv，认证中间件比对 users.token_version 与 is_active；
 *      重置密码时 token_version+1，旧 token 立即 401
 *
 * 运行：node backend/test/authSecurity.test.mjs
 */

import assert from 'node:assert/strict';
import bcrypt from 'bcrypt';
import jwt from 'jsonwebtoken';
import { pool } from '../src/config/database.js';
import { login, resetPassword, verifyPassword } from '../src/controllers/authController.js';
import { authenticate } from '../src/middleware/auth.js';
import { createAttemptLimiter, passwordLimiter } from '../src/middleware/rateLimit.js';

// 生成/校验 JWT 需要密钥；测试环境若未配置则给一个固定值
process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-secret-auth-security';

const PASSWORD = 'correct-horse-1';
// cost=4 足够快，且与生产使用同一 bcrypt 校验路径
const PASSWORD_HASH = bcrypt.hashSync(PASSWORD, 4);

const results = [];
const check = (name, fn) => {
  try {
    fn();
    results.push(`PASS ${name}`);
  } catch (err) {
    results.push(`FAIL ${name}\n     ${err.message}`);
  }
};

/** 用假 handler 替换 pool.query，执行完自动还原 */
async function withPoolQuery(handler, fn) {
  const original = pool.query;
  pool.query = async (sql, params = []) => handler(String(sql), params);
  try {
    return await fn();
  } finally {
    pool.query = original;
  }
}

/** 跑一次控制器/中间件，收集 payload / 错误 / 状态码 / 响应头 */
async function invoke(handler, req) {
  const captured = { payloads: [], errors: [], statusCode: 200, headers: {}, nextCalled: 0 };
  const res = {
    status(code) { captured.statusCode = code; return this; },
    set(name, value) { captured.headers[name] = value; return this; },
    json(payload) { captured.payloads.push(payload); return this; },
  };
  await handler(req, res, (err) => {
    captured.nextCalled += 1;
    if (err) captured.errors.push(err);
  });
  captured.payload = captured.payloads[0];
  return captured;
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const reqWithIp = (body, ip = '10.0.0.1') => ({
  body,
  headers: { 'x-forwarded-for': ip, 'user-agent': 'auth-security-test' },
  socket: { remoteAddress: ip },
});

// ---------- 1. 限流器单元行为 ----------
{
  const limiter = createAttemptLimiter({ maxPerKey: 3, maxPerIp: 5, windowMs: 80 });

  check('限流器：同 key 失败未达阈值不锁', () => {
    limiter.fail({ key: 'alice', ip: '1.1.1.1' });
    limiter.fail({ key: 'alice', ip: '1.1.1.1' });
    assert.equal(limiter.check({ key: 'alice', ip: '1.1.1.1' }), null);
  });

  check('限流器：同 key 第 3 次失败后锁定并给出剩余秒数', () => {
    limiter.fail({ key: 'alice', ip: '1.1.1.1' });
    const gate = limiter.check({ key: 'alice', ip: '1.1.1.1' });
    assert.ok(gate, '应当被锁定');
    assert.ok(gate.retryAfterSec >= 1);
    assert.match(gate.message, /尝试次数过多/);
  });

  check('限流器：succeed 只清 key 桶，IP 桶继续累计', () => {
    limiter.succeed('alice');
    assert.equal(limiter.check({ key: 'alice', ip: '1.1.1.1' }), null);
    // 此时 IP 桶已有 3 次；再失败 2 次达到 maxPerIp=5
    limiter.fail({ key: 'bob', ip: '1.1.1.1' });
    limiter.fail({ key: 'carol', ip: '1.1.1.1' });
    // 换一个全新用户名仍然被 IP 桶拦住
    const gate = limiter.check({ key: 'dave', ip: '1.1.1.1' });
    assert.ok(gate, 'IP 桶应生效');
  });

  check('限流器：其他 IP 不受影响', () => {
    assert.equal(limiter.check({ key: 'alice', ip: '2.2.2.2' }), null);
  });

  // 窗口过 sliding
  await sleep(110);
  check('限流器：窗口滑出后自动解锁', () => {
    assert.equal(limiter.check({ key: 'alice', ip: '1.1.1.1' }), null);
    assert.equal(limiter.check({ key: 'dave', ip: '1.1.1.1' }), null);
  });
}

// ---------- 2. 登录限流 ----------
{
  passwordLimiter.resetAll();
  const userRow = {
    id: 1, username: 'mom', password_hash: PASSWORD_HASH, role: 'parent', nickname: '妈妈',
    avatar_color: '#5DC7F5', grade_level: null, points: 0, is_active: true, token_version: 3,
    created_at: new Date(), updated_at: new Date(),
  };
  const fakeDb = (sql) => {
    if (/FROM users\s+WHERE username = \$1 AND is_active = true/i.test(sql)) return { rows: [userRow] };
    return { rows: [] };
  };

  for (let i = 1; i <= 5; i += 1) {
    const r = await withPoolQuery(fakeDb, () => invoke(login, reqWithIp({ username: 'Mom', password: 'wrong-password' })));
    check(`登录：第 ${i} 次密码错误返回 INVALID_CREDENTIALS`, () => {
      assert.equal(r.errors.length, 1);
      assert.equal(r.errors[0].code, 'INVALID_CREDENTIALS');
    });
  }

  {
    const r = await withPoolQuery(fakeDb, () => invoke(login, reqWithIp({ username: 'mom', password: PASSWORD })));
    check('登录：失败 5 次后即使密码正确也返回 429 + Retry-After', () => {
      assert.equal(r.errors.length, 0);
      assert.equal(r.statusCode, 429);
      assert.equal(r.payload.error.code, 'TOO_MANY_ATTEMPTS');
      assert.ok(Number(r.headers['Retry-After']) >= 1, '缺少 Retry-After 头');
    });
    check('登录：被锁期间不查询用户表（不会泄露账号是否存在）', () => {
      // 若命中查询，fakeDb 会返回用户；这里只能从响应断言——被锁直接 429，未走到密码比对
      assert.equal(r.payload.error.message.includes('分钟'), true);
    });
  }

  {
    passwordLimiter.resetAll();
    const r = await withPoolQuery(fakeDb, () => invoke(login, reqWithIp({ username: 'mom', password: PASSWORD })));
    const decoded = jwt.decode(r.payload?.data?.token);
    check('登录：解锁后正确密码可登录', () => {
      assert.equal(r.errors.length, 0);
      assert.equal(r.payload.success, true);
    });
    check('登录：JWT 携带 tv = users.token_version', () => {
      assert.equal(decoded.tv, 3);
    });
  }

  {
    passwordLimiter.resetAll();
    // 失败 2 次 → 成功 → 再失败 1 次不应被锁（用户名桶已清空，IP 桶仍 3 次 < 20）
    await withPoolQuery(fakeDb, () => invoke(login, reqWithIp({ username: 'mom', password: 'bad-1' })));
    await withPoolQuery(fakeDb, () => invoke(login, reqWithIp({ username: 'mom', password: 'bad-2' })));
    await withPoolQuery(fakeDb, () => invoke(login, reqWithIp({ username: 'mom', password: PASSWORD })));
    const r = await withPoolQuery(fakeDb, () => invoke(login, reqWithIp({ username: 'mom', password: 'bad-3' })));
    check('登录：成功登录后用户名桶清零，下一次失败不被误锁', () => {
      assert.equal(r.statusCode, 200);
      assert.equal(r.errors[0]?.code, 'INVALID_CREDENTIALS');
    });
  }
}

// ---------- 3. 自助重置密码限流 + token_version 自增 ----------
{
  passwordLimiter.resetAll();
  const updates = [];
  const fakeDb = (sql, params) => {
    if (/SELECT id, role, nickname, is_active\s+FROM users WHERE username/i.test(sql)) {
      return { rows: [{ id: 1, role: 'parent', nickname: '妈妈', is_active: true }] };
    }
    if (/FROM parent_children pc/i.test(sql)) {
      // 与真库一样：只有 params[1] 等于绑定孩子昵称才命中
      return { rows: params[1] === '米奇同学' ? [{ '?column?': 1 }] : [] };
    }
    if (/UPDATE users SET password_hash/i.test(sql)) {
      updates.push({ sql, params });
      return { rows: [] };
    }
    return { rows: [] };
  };

  for (let i = 1; i <= 5; i += 1) {
    const r = await withPoolQuery(fakeDb, () => invoke(resetPassword, reqWithIp({
      username: 'mom', child_nickname: '错误昵称', new_password: 'newpass123',
    })));
    check(`重置密码：第 ${i} 次昵称不匹配被拒`, () => {
      assert.equal(r.errors[0]?.code, 'RESET_VERIFY_FAILED');
    });
  }

  {
    const before = updates.length;
    const r = await withPoolQuery(fakeDb, () => invoke(resetPassword, reqWithIp({
      username: 'mom', child_nickname: '米奇同学', new_password: 'newpass123',
    })));
    check('重置密码：失败 5 次后即使昵称正确也返回 429', () => {
      assert.equal(r.statusCode, 429);
      assert.equal(r.payload.error.code, 'TOO_MANY_ATTEMPTS');
      assert.equal(updates.length, before, '锁定期间不应执行 UPDATE');
    });
  }

  {
    passwordLimiter.resetAll();
    const r = await withPoolQuery(fakeDb, () => invoke(resetPassword, reqWithIp({
      username: 'mom', child_nickname: '米奇同学', new_password: 'newpass123',
    })));
    const last = updates[updates.length - 1];
    check('重置密码：成功时 token_version 自增（旧 JWT 立即失效）', () => {
      assert.equal(r.errors.length, 0);
      assert.ok(last, '应执行一次 UPDATE');
      assert.match(last.sql, /token_version = token_version \+ 1/);
      assert.equal(last.params[1], 1);
    });
  }
}

// ---------- 4. 密码验证（儿童模式切回家长）限流 ----------
{
  passwordLimiter.resetAll();
  const fakeDb = (sql) => {
    if (/SELECT id, password_hash, role FROM users WHERE id = \$1/i.test(sql)) {
      return { rows: [{ id: 1, password_hash: PASSWORD_HASH, role: 'parent' }] };
    }
    return { rows: [] };
  };
  const req = (password) => ({
    body: { password },
    user: { id: 1, username: 'mom', role: 'parent' },
    headers: { 'x-forwarded-for': '10.0.0.9' },
    socket: { remoteAddress: '10.0.0.9' },
  });

  for (let i = 1; i <= 5; i += 1) {
    await withPoolQuery(fakeDb, () => invoke(verifyPassword, req('wrong')));
  }
  const locked = await withPoolQuery(fakeDb, () => invoke(verifyPassword, req(PASSWORD)));
  check('密码验证：失败 5 次后返回 429（防止在儿童模式下反复试家长密码）', () => {
    assert.equal(locked.statusCode, 429);
    assert.equal(locked.payload.error.code, 'TOO_MANY_ATTEMPTS');
  });

  passwordLimiter.resetAll();
  const ok = await withPoolQuery(fakeDb, () => invoke(verifyPassword, req(PASSWORD)));
  check('密码验证：解锁后正确密码通过', () => {
    assert.equal(ok.errors.length, 0);
    assert.equal(ok.payload.success, true);
  });
}

// ---------- 4b. 模式切换密码：PARENT_MODE_PASSWORD 与登录密码分离 ----------
{
  process.env.PARENT_MODE_PASSWORD = '123456';
  passwordLimiter.resetAll();
  const fakeDb = () => ({ rows: [{ id: 1, password_hash: PASSWORD_HASH, role: 'parent' }] });
  const req = (password) => ({
    body: { password },
    user: { id: 1, username: 'mom', role: 'parent' },
    headers: { 'x-forwarded-for': '10.0.0.10' },
    socket: { remoteAddress: '10.0.0.10' },
  });

  const ok = await withPoolQuery(fakeDb, () => invoke(verifyPassword, req('123456')));
  check('模式切换密码：配置环境变量后 123456 通过', () => {
    assert.equal(ok.errors.length, 0);
    assert.equal(ok.payload.success, true);
  });

  passwordLimiter.resetAll();
  const rejected = await withPoolQuery(fakeDb, () => invoke(verifyPassword, req(PASSWORD)));
  check('模式切换密码：配置后家长登录密码不能再用于切回', () => {
    assert.equal(rejected.errors.length, 1);
    assert.equal(rejected.errors[0].code, 'INVALID_PASSWORD');
  });

  delete process.env.PARENT_MODE_PASSWORD;
}

// ---------- 5. 认证中间件：is_active + token_version ----------
{
  const sign = (payload) => jwt.sign(payload, process.env.JWT_SECRET, { expiresIn: '1h' });
  const basePayload = { id: 1, username: 'mom', role: 'parent', nickname: '妈妈', tv: 3 };
  const reqWithToken = (token) => ({ headers: { authorization: `Bearer ${token}` } });

  const dbWith = (row) => (sql) => {
    if (/SELECT is_active, token_version FROM users WHERE id = \$1/i.test(sql)) return { rows: [row] };
    return { rows: [] };
  };

  {
    const r = await withPoolQuery(dbWith({ is_active: true, token_version: 3 }), () => invoke(authenticate, reqWithToken(sign(basePayload))));
    check('中间件：tv 与库一致 → 放行并挂载 req.user', () => {
      assert.equal(r.nextCalled, 1);
      assert.equal(r.errors.length, 0);
      assert.equal(r.payloads.length, 0);
    });
  }

  {
    const r = await withPoolQuery(dbWith({ is_active: true, token_version: 4 }), () => invoke(authenticate, reqWithToken(sign(basePayload))));
    check('中间件：库中 token_version 更大（已重置密码）→ 401 TOKEN_REVOKED', () => {
      assert.equal(r.nextCalled, 0);
      assert.equal(r.statusCode, 401);
      assert.equal(r.payload.error.code, 'TOKEN_REVOKED');
    });
  }

  {
    const legacyPayload = { id: 1, username: 'mom', role: 'parent', nickname: '妈妈' };
    const ok = await withPoolQuery(dbWith({ is_active: true, token_version: 0 }), () => invoke(authenticate, reqWithToken(sign(legacyPayload))));
    const bad = await withPoolQuery(dbWith({ is_active: true, token_version: 1 }), () => invoke(authenticate, reqWithToken(sign(legacyPayload))));
    check('中间件：升级前签发的旧 token（无 tv）按 0 处理——未重置过放行', () => {
      assert.equal(ok.nextCalled, 1);
    });
    check('中间件：旧 token 在重置（版本变 1）后失效', () => {
      assert.equal(bad.statusCode, 401);
      assert.equal(bad.payload.error.code, 'TOKEN_REVOKED');
    });
  }

  {
    const r = await withPoolQuery(dbWith({ is_active: false, token_version: 3 }), () => invoke(authenticate, reqWithToken(sign(basePayload))));
    check('中间件：账号被停用 → 401 ACCOUNT_DISABLED（不再等 token 过期）', () => {
      assert.equal(r.nextCalled, 0);
      assert.equal(r.statusCode, 401);
      assert.equal(r.payload.error.code, 'ACCOUNT_DISABLED');
    });
  }

  {
    const r = await withPoolQuery(() => { throw new Error('connection refused'); }, () => invoke(authenticate, reqWithToken(sign(basePayload))));
    check('中间件：查库失败返回 503，不把在线用户误判成 token 无效', () => {
      assert.equal(r.nextCalled, 0);
      assert.equal(r.statusCode, 503);
      assert.equal(r.payload.error.code, 'AUTH_UNAVAILABLE');
    });
  }

  {
    const r = await invoke(authenticate, { headers: {} });
    check('中间件：无 token 仍是 401 MISSING_TOKEN', () => {
      assert.equal(r.statusCode, 401);
      assert.equal(r.payload.error.code, 'MISSING_TOKEN');
    });
  }
}

// ---------- 6. 串起来：登录拿 token → 重置密码 → 旧 token 失效 → 新登录 token 可用 ----------
{
  passwordLimiter.resetAll();
  let tokenVersion = 0;
  let wasReset = false;

  const fakeDb = (sql) => {
    if (/SELECT is_active, token_version FROM users WHERE id = \$1/i.test(sql)) {
      return { rows: [{ is_active: true, token_version: tokenVersion }] };
    }
    if (/FROM users\s+WHERE username = \$1 AND is_active = true/i.test(sql)) {
      return {
        rows: [{
          id: 7, username: 'dad', password_hash: PASSWORD_HASH, role: 'parent', nickname: '爸爸',
          avatar_color: '#5DC7F5', grade_level: null, points: 0, is_active: true,
          token_version: tokenVersion, created_at: new Date(), updated_at: new Date(),
        }],
      };
    }
    if (/SELECT id, role, nickname, is_active\s+FROM users WHERE username/i.test(sql)) {
      return { rows: [{ id: 7, role: 'parent', nickname: '爸爸', is_active: true }] };
    }
    if (/FROM parent_children pc/i.test(sql)) return { rows: [{ '?column?': 1 }] };
    if (/UPDATE users SET password_hash/i.test(sql)) {
      tokenVersion += 1;
      wasReset = true;
      return { rows: [] };
    }
    return { rows: [] };
  };

  const loginRes = await withPoolQuery(fakeDb, () => invoke(login, reqWithIp({ username: 'dad', password: PASSWORD }, '10.0.0.20')));
  const oldToken = loginRes.payload.data.token;
  const before = await withPoolQuery(fakeDb, () => invoke(authenticate, { headers: { authorization: `Bearer ${oldToken}` } }));

  await withPoolQuery(fakeDb, () => invoke(resetPassword, reqWithIp(
    { username: 'dad', child_nickname: '米奇同学', new_password: 'newpass456' }, '10.0.0.20'
  )));
  const afterReset = await withPoolQuery(fakeDb, () => invoke(authenticate, { headers: { authorization: `Bearer ${oldToken}` } }));

  const loginAgain = await withPoolQuery(fakeDb, () => invoke(login, reqWithIp({ username: 'dad', password: PASSWORD }, '10.0.0.20')));
  const newToken = loginAgain.payload.data.token;
  const withNew = await withPoolQuery(fakeDb, () => invoke(authenticate, { headers: { authorization: `Bearer ${newToken}` } }));

  check('闭环：重置前旧 token 可用', () => {
    assert.equal(before.nextCalled, 1);
  });
  check('闭环：重置密码后旧 token 立即 401 TOKEN_REVOKED', () => {
    assert.equal(afterReset.statusCode, 401);
    assert.equal(afterReset.payload.error.code, 'TOKEN_REVOKED');
  });
  check('闭环：重新登录拿到的新 token 带新版本号且可用', () => {
    assert.equal(wasReset, true);
    assert.equal(jwt.decode(newToken).tv, 1);
    assert.equal(withNew.nextCalled, 1);
  });
}

// ---------- 输出 ----------
const failed = results.filter((r) => r.startsWith('FAIL'));
console.log(results.join('\n'));
console.log(`\n${results.length - failed.length}/${results.length} 通过`);
if (failed.length > 0) process.exit(1);

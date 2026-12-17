// 密码尝试限流（登录 / 自助重置密码 / 密码验证 / 小程序绑定）
//
// 背景：这三个入口此前没有任何频率限制，可被无限次尝试密码；
// 自助重置只需要「用户名 + 孩子昵称」，而昵称在页面上可见，更易被撞库。
//
// 方案：进程内滑动窗口，不引入新依赖、不加表。
//   - 按用户名：15 分钟内失败 5 次 → 锁定，直到最早一次失败滑出窗口
//   - 按 IP：   15 分钟内失败 20 次 → 锁定（防换用户名扫同一台机器）
// 为什么不用 audit_logs 计数：单进程 pm2（fork）下内存计数足够且零查询开销；
// 重启后计数清零是可接受的（攻击者无法触发重启）。若将来改 pm2 cluster，
// 这里需要换成共享存储（Redis / PG）。
//
// 用法（控制器里）：
//   1. 入口先 check({ key, ip })，被锁直接 sendLocked(res, gate) 返回 429
//   2. 校验失败处 fail({ key, ip }) 记一次
//   3. 校验成功处 succeed(key) 清掉该用户名的失败记录

const DEFAULT_WINDOW_MS = 15 * 60 * 1000;
const DEFAULT_MAX_PER_KEY = 5;
const DEFAULT_MAX_PER_IP = 20;

/** 用户名归一键：去首尾空白、转小写（登录查询本身区分大小写，但限流不能靠大小写绕过） */
export const normalizeKey = (username) => String(username || '').trim().toLowerCase();

/** 取客户端 IP（与 authController.clientInfo 同口径：nginx 后取 X-Forwarded-For 首段） */
export const clientIp = (req) => String(req?.headers?.['x-forwarded-for'] || '').split(',')[0].trim()
  || req?.socket?.remoteAddress
  || req?.ip
  || '';

/**
 * 创建一个密码尝试限流器（滑动窗口）
 * @param {Object} [options]
 * @param {number} [options.windowMs] 统计窗口
 * @param {number} [options.maxPerKey] 同一 key（用户名/用户ID）窗口内允许的失败次数
 * @param {number} [options.maxPerIp] 同一 IP 窗口内允许的失败次数
 */
export function createAttemptLimiter({
  windowMs = DEFAULT_WINDOW_MS,
  maxPerKey = DEFAULT_MAX_PER_KEY,
  maxPerIp = DEFAULT_MAX_PER_IP,
} = {}) {
  /** @type {Map<string, number[]>} key → 失败时间戳列表（升序） */
  const hits = new Map();

  const prune = (bucketKey, now) => {
    const arr = hits.get(bucketKey);
    if (!arr) return [];
    const kept = arr.filter((ts) => now - ts < windowMs);
    if (kept.length > 0) hits.set(bucketKey, kept);
    else hits.delete(bucketKey);
    return kept;
  };

  // 防止被随机用户名灌爆内存：超过阈值时清一遍过期条目
  const sweep = (now) => {
    if (hits.size < 1000) return;
    for (const bucketKey of [...hits.keys()]) prune(bucketKey, now);
  };

  const blockedUntil = (bucketKey, limit, now) => {
    const kept = prune(bucketKey, now);
    if (kept.length < limit) return 0;
    // 最早一次失败 + 窗口 = 解锁时刻
    return Math.max(1, Math.ceil((kept[0] + windowMs - now) / 1000));
  };

  return {
    /**
     * 检查是否已被锁定
     * @returns {{ retryAfterSec: number, message: string } | null} 未锁返回 null
     */
    check({ key, ip } = {}) {
      const now = Date.now();
      const byKey = key ? blockedUntil(`u:${key}`, maxPerKey, now) : 0;
      const byIp = ip ? blockedUntil(`ip:${ip}`, maxPerIp, now) : 0;
      const retryAfterSec = Math.max(byKey, byIp);
      if (!retryAfterSec) return null;
      const minutes = Math.ceil(retryAfterSec / 60);
      return {
        retryAfterSec,
        message: `尝试次数过多，请 ${minutes} 分钟后再试`,
      };
    },

    /** 记一次失败（同时计入用户名桶与 IP 桶） */
    fail({ key, ip } = {}) {
      const now = Date.now();
      sweep(now);
      const push = (bucketKey) => {
        if (!bucketKey) return;
        const arr = hits.get(bucketKey) || [];
        arr.push(now);
        hits.set(bucketKey, arr);
      };
      if (key) push(`u:${key}`);
      if (ip) push(`ip:${ip}`);
    },

    /** 成功后清掉该用户名/用户的失败记录（IP 桶不清，避免换号撞库被一键清零） */
    succeed(key) {
      if (key) hits.delete(`u:${key}`);
    },

    /** 重置全部计数（测试与运维用） */
    resetAll() {
      hits.clear();
    },
  };
}

/** 登录 / 重置密码 / 密码验证 / 微信绑定 共用的密码尝试限流器 */
export const passwordLimiter = createAttemptLimiter();

/**
 * 返回 429 + Retry-After
 * @param {import('express').Response} res
 * @param {{ retryAfterSec: number, message: string }} gate
 */
export function sendLocked(res, gate) {
  const seconds = String(gate.retryAfterSec);
  if (typeof res.set === 'function') res.set('Retry-After', seconds);
  else if (typeof res.setHeader === 'function') res.setHeader('Retry-After', seconds);
  return res.status(429).json({
    success: false,
    error: {
      code: 'TOO_MANY_ATTEMPTS',
      message: gate.message,
    },
  });
}

export default { createAttemptLimiter, passwordLimiter, sendLocked, clientIp, normalizeKey };

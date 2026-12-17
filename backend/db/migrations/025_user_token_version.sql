-- 登录态版本号：密码重置 / 其他失效场景后旧 JWT 立即作废
--
-- 背景：此前修改密码后旧 token 仍可用到 7 天过期（JWT 无状态、中间件不查库）。
-- 做法：JWT payload 带 tv（签发时的 token_version），认证中间件每次比对；
--       自助重置密码时 token_version + 1，旧 token 立即 401 TOKEN_REVOKED。
-- 旧 token 没有 tv 字段，按 0 处理：现有用户默认 0，升级后不会把在线用户踢下线。
ALTER TABLE users ADD COLUMN IF NOT EXISTS token_version INT NOT NULL DEFAULT 0;

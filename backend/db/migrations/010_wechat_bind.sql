-- 010_wechat_bind.sql
-- 微信小程序登录：用户账号与微信 openid 的绑定关系
-- 约束：一个账号最多绑定一个微信（user_id 唯一）；一个微信最多绑定一个账号（openid 唯一）
-- 部署：上线前先在服务器手动执行（psql -f），再走 update.sh（项目铁律）

CREATE TABLE IF NOT EXISTS user_wechat (
    id         SERIAL PRIMARY KEY,
    user_id    INT NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
    openid     VARCHAR(64) NOT NULL UNIQUE,
    unionid    VARCHAR(64),
    created_at TIMESTAMP DEFAULT NOW()
);

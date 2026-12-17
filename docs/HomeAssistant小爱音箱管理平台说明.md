# Home Assistant 小爱音箱管理平台说明

> 更新日期：2026-12-01  
> 适用项目：米奇学习大闯关  
> 本文只记录非敏感配置和操作方法，不包含密码、Token、Cookie、小米账号、Webhook 完整路径或密钥。

---

## 1. 管理平台是什么

本项目的小爱音箱提醒不是直接调用小米云服务，而是通过家庭内网的 **Home Assistant OS** 进行转发和播报。

整体链路：

```text
米奇 Node.js 后端
    │
    │ HTTPS 公网业务 / Tailscale 私网 Webhook
    ▼
腾讯云生产服务器（Tailscale：miqi-prod）
    │
    │ Tailscale 私网
    ▼
家庭 CentOS 宿主机（Tailscale：courseware-box）
    │
    │ Nginx 精确路径反向代理
    ▼
Home Assistant OS 虚拟机（haos）
    │
    │ Webhook 自动化：miqi.reminder
    ▼
小米官方 Home Assistant 集成 XiaoMi/ha_xiaomi_home
    │
    ▼
小爱音箱 Play / 其他已接入的 media_player 实体
```

平台边界：

- Home Assistant 是家庭内网管理平台，不暴露到公网。
- 小米账号凭据由用户在 Home Assistant 界面中手动登录。
- 米奇后端不保存小米密码、验证码或小米 Token。
- 米奇后端只保存 HA Webhook 地址和 Webhook Token。
- Webhook 返回成功只代表 HA 已受理，不代表音箱已经实际出声。

---

## 2. 实际部署信息

### 2.1 Home Assistant 虚拟机

| 项 | 值 |
|---|---|
| 虚拟化 | KVM / libvirt |
| 虚拟机名称 | `haos` |
| 系统 | Home Assistant OS |
| CPU | 2 vCPU |
| 自动启动 | 已启用 |
| 虚拟机内网地址 | `你的HA虚拟机地址` |
| HA 内部 Web 端口 | `80` |
| 管理界面 | Home Assistant 前端 |

HA 的 `8123` 管理端口不直接暴露到公网。项目实际通过虚拟机内部 `80` 端口接收 Nginx 转发。

### 2.2 家庭宿主机

| 项 | 值 |
|---|---|
| 系统 | CentOS 7 |
| 局域网地址 | `你的家庭主机内网地址` |
| SSH | `ssh -p 你的家庭主机SSH端口 root@你的家庭主机内网地址` |
| Tailscale 设备名 | `courseware-box` |
| Tailscale IPv4 | `你的Tailscale地址` |
| Webhook 转发端口 | `18123` |
| 反向代理 | Nginx |

宿主机 Nginx 监听：

- `你的家庭主机内网地址:18123`
- `你的Tailscale地址:18123`

仅允许精确 Webhook 路径的 `POST` 请求，并转发到：

```text
http://你的HA虚拟机地址:80
```

Nginx 关键限制：

- 精确路径匹配，不接受任意路径。
- 非 `POST` 方法拒绝。
- 连接超时 5 秒。
- 读取超时 15 秒。
- Webhook 访问日志关闭，避免记录敏感路径。

### 2.3 腾讯云生产服务器

| 项 | 值 |
|---|---|
| Tailscale 设备名 | `miqi-prod` |
| Tailscale IPv4 | `100.77.172.30` |
| 代码目录 | `/opt/miqi` |
| 后端目录 | `/opt/miqi/backend` |
| pm2 进程 | `miqi` |
| 提醒 Webhook 目标 | `http://你的Tailscale地址:18123/api/webhook/<webhook-id>` |

完整 Webhook 路径只保存在生产环境变量 `REMINDER_WEBHOOK_URL` 中，不写入仓库和本文档。

---

## 3. 安全访问 Home Assistant

### 3.1 推荐访问方式：SSH 隧道

由于 HA 虚拟机位于 libvirt NAT 内网，Windows 本机不能直接访问 `你的HA虚拟机地址`。推荐在 Git Bash 中建立本地隧道：

```bash
ssh -N \
  -L 8123:你的HA虚拟机地址:80 \
  -p 你的家庭主机SSH端口 \
  root@你的家庭主机内网地址
```

然后在本机浏览器打开：

```text
http://127.0.0.1:8123
```

该方式具有以下优点：

- 不把 HA 管理端口暴露到公网。
- 不修改 Windows hosts。
- 不使用公网 IP 直接访问 HA。
- 关闭 SSH 会话后隧道自动关闭。

### 3.2 登录与凭据

- HA 账号密码只在真实浏览器中手动输入。
- 小米账号也只在 HA 的小米集成页面中手动授权。
- 不在聊天、文档、脚本或仓库中保存密码、验证码、Token、Cookie。
- 不通过页面脚本读取浏览器存储或凭据字段。

---

## 4. 小米音箱集成

### 4.1 集成方式

项目使用小米官方 Home Assistant 集成仓库中的：

```text
XiaoMi/ha_xiaomi_home
```

集成负责：

- 使用用户在 HA 中完成的小米账号授权。
- 将小爱音箱暴露为 Home Assistant 的 `media_player` 实体。
- 接收 HA 的媒体播放 / TTS 播报动作。
- 处理设备在线状态和实际播放能力。

### 4.2 设备接入检查

在 Home Assistant 中依次进入：

```text
设置 → 设备与服务 → 实体
```

检查：

1. 小米集成是否加载成功。
2. 小爱音箱是否出现在 `media_player.*` 实体中。
3. 实体是否在线。
4. 实体是否支持播放媒体或 TTS。
5. 在 HA 开发者工具中手动播放一条短文本，确认实际出声。

### 4.3 当前设备范围

| 后端目标值 | 含义 | 当前说明 |
|---|---|---|
| `play` | 小爱音箱 Play | 已完成真实出声验证，是当前核心验收设备 |
| `touchscreen` | 触屏小爱音箱 | 代码和数据库支持，是否可用以 HA 实际接入状态为准 |
| `media_player.<entity_id>` | 自定义 HA 媒体实体 | 直接使用 HA 中的完整实体 ID |

注意：

- 米奇页面显示“触屏小爱音箱”只代表后端支持该目标，不代表设备已接入或在线。
- 生产数据库存在 `touchscreen` 投递记录，不代表触屏音箱当前一定在线。
- 新设备必须先在 HA 中接入并验证出声，再配置到米奇提醒规则。

### 4.4 播报前柔和提示

**目的**：孩子听到的不是突然响起的人声，而是一段轻提示后再进入正文，避免吓一跳。

**结论先行**：小爱音箱 Play 这类只支持文字播报的设备，提示音只能作为 TTS 的一部分来实现（方案 A）；只有支持 `media_player.play_media` 的设备才能播放真实音频（方案 B）。两条路径都由 HA 自动化实现，**不修改米奇后端提醒规则、数据库或生产业务代码**。

#### 方案 A：TTS 拼接（Play 适用，默认方案）

TTS 前缀不是只有“叮咚”一种写法。可以分两层调：**换词**（改听感）和**换结构**（更接近真正的提示音）。

##### A-1 单段式（一行改动，最稳）—— **当前生产采用**

把提示词与正文拼进**同一次** TTS 请求：

```yaml
- action: notify.send_message
  target:
    entity_id: <播放文本通知实体>
  data:
    message: '{{ ["叮——咚——" ~ trigger.json.message] | to_json }}'
```

优点：一次请求，顺序绝对稳定，不会出现提示音被正文插队或误点成歌曲。

> **2026-12-01 已应用到生产**：`automation.mi_qi_ti_xing_tou_di`（米奇提醒投递）第 1 个动作的 `message` 模板已改为 `叮——咚——`。经真机验证，小米 TTS 会把破折号读成延音与停顿，听感为“叮——”“咚——”两段拉长的音，随后正常接正文。

##### 候选前缀（同一个动作只换引号里的两个字）

| 前缀写法 | 听感 | 状态 |
|---|---|---|
| `叮——咚——` | 两个延音，最接近音效 | **当前采用**（2026-12-01 真机验证通过） |
| `叮咚，` | 门铃感，中性清晰 | 可用，但两句连读较生硬 |
| `叮咚。` | 句号制造短停顿 | 可用，停顿比破折号短 |
| `叮咚～` | 尾音上扬 | 波浪号可能被引擎忽略，实际听感接近 `叮咚，` |
| `叮—咚—` | 单破折号 | 停顿较短，觉得双破折号拖拉时改用这个 |
| `叮铃，` | 更轻快，铃声感 | 适合早晨起床类提醒 |
| `小提醒，` | 完全口语，不像门铃 | 觉得拟声词太机械时用 |
| `注意啦，` | 有人味、亲切 | 需要更强注意力时用 |

注意：**不要用孩子名字做前缀**。后端播报正文本身已经以名字开头（例如“米奇提交了习惯「刷牙」，请审核”），再加名字会变成“米奇，米奇提交了…”。

注意：**试听前缀时不要走自动化**。自动化本身会加前缀，若测试报文里也带前缀，会听到两份。试听应直接调用播放文本实体（`notify.<音箱>_play_text_*`），或用不带前缀的 `message` 走自动化。

##### A-2 两段式（听感最接近“提示音 + 正文”）

先单独播一句提示词，停顿约 0.8–1.2 秒，再播正文：

```yaml
- action: notify.send_message
  target:
    entity_id: <播放文本通知实体>
  data:
    message: '{{ ["叮咚"] | to_json }}'
- delay: "00:00:00.800"
- action: notify.send_message
  target:
    entity_id: <播放文本通知实体>
  data:
    message: '{{ [trigger.json.message] | to_json }}'
```

这是 TTS 条件下最接近“提示音”的效果：字数极少、独立成句、中间有明显停顿。

风险（必须真机验证）：

- 两次请求都走小米云端 TTS，**第二次可能顶掉第一次**，导致只剩正文。
- 停顿太短会连成“叮咚米奇提交了…”，太长会让播报拖沓。
- 若发现提示音偶发丢失，退回 A-1；A-1 的顺序永远稳定。

##### 选型建议

| 你的诉求 | 选 |
|---|---|
| 只想稳，别出问题 | A-1 + `叮咚，` |
| 觉得“叮咚”生硬 | A-1 + `叮咚～` 或 `小提醒，` |
| 坚持要“像提示音” | A-2，并连续测 3 次确认不丢 |
| 要真实音效 | 方案 B，且设备必须支持 `play_media` |

##### 试听对比方法

HA → 开发者工具 → 动作 → 选 `notify.send_message`，实体填播放文本通知实体，`message` 依次换成上表各写法逐个执行，每个听两遍。**同一个音箱、同一音量下对比**，5 分钟能定下来。

#### 方案 B：先播音效再播正文（仅支持播放音频的设备）

```yaml
- action: media_player.play_media
  target:
    entity_id: <支持播放的 media_player 实体>
  data:
    media_content_id: "http://你的libvirt网关地址:18123/miqi/soft-chime.mp3"
    media_content_type: "music"
- delay: "00:00:01.0"
- action: notify.send_message
  target:
    entity_id: <播放文本通知实体>
  data:
    message: '{{ [trigger.json.message] | to_json }}'
```

注意：

- URL 必须使用 **`你的libvirt网关地址:18123`**（HA 虚拟机看宿主机的 libvirt 网关地址）。写 `你的家庭主机内网地址` 在 HA 内不可达。
- 小爱音箱 Play 不支持通过普通 `media_player.play_media` 播放任意音频，该动作会失败或被解析成音乐点播，**因此不要用于 Play**。
- 更换提示音文件后必须同时确认 URL 可访问、真机可播放，再上线。

#### 提示音文件与分发（2026-12-01 已部署验证）

| 项 | 值 |
|---|---|
| 本地源文件 | `assets/home-assistant/miqi-soft-chime.mp3`（另有 `.wav` 母版） |
| 音频参数 | 单声道 22.05kHz，时长 0.9 秒，峰值约 19% FS，单调衰减 |
| 宿主机路径 | `/etc/nginx/miqi-assets/miqi-soft-chime.mp3` |
| 对外路径 | `http://你的libvirt网关地址:18123/miqi/soft-chime.mp3`（HA 视角） |
| 访问限制 | 仅精确 GET 路径，POST 等其它方法返回 403 |
| 校验值 | `sha256=27b15c89ecc69dae70a676215c261a4a7247ae2ee98e4fab293be4d0181648e3` |

宿主机 Nginx 在原有 webhook 端口上同时监听三个地址，仅用于内网访问：

```text
你的家庭主机内网地址:18123   家庭局域网
你的Tailscale地址:18123   Tailscale
你的libvirt网关地址:18123   libvirt 网关（HA 虚拟机专用）
```

验证命令（宿主机执行）：

```bash
curl -sI http://你的libvirt网关地址:18123/miqi/soft-chime.mp3
# 期望 HTTP/1.1 200 OK，Content-Type: audio/mpeg，Content-Length: 11956
```

#### 真机验收

1. 先确认方案与设备匹配：Play 只能用方案 A，不要用 B。
2. 在 HA 开发者工具 → 动作中手动执行一次该播报动作。
3. 应听到：先一段提示，紧接着正文，**中间没有音乐、没有报歌名、没有中断**。
4. 若顺序错乱，方案 B 可把 `delay` 从 1 秒加到 1.5 秒，但不要超过 3 秒。

---

## 5. Webhook 自动化说明

### 5.1 自动化标识

米奇后端发送的 Webhook 动作标识为：

```text
miqi.reminder
```

HA 侧对应 Webhook 自动化应完成：

1. 接收 POST JSON。
2. 校验请求来源和 Token。
3. 解析 `target`。
4. 将 `target` 映射到实际 `media_player` 实体。
5. 播放播报前提示（方案 A：把提示词拼进正文；方案 B：先播音效、等待 1 秒）。
6. 调用 HA 的 TTS 或文字通知服务播报正文。
7. 更新 `delivery_key` 去重历史并返回成功响应。

### 5.2 请求头

米奇后端会发送：

```text
Content-Type: application/json
Authorization: Bearer <REMINDER_WEBHOOK_TOKEN>
```

Token 只保存在生产 `backend/.env` 的 `REMINDER_WEBHOOK_TOKEN` 中。重建 Webhook 时，必须同步更新 HA 侧校验配置和生产环境变量。

### 5.3 请求体字段

| 字段 | 说明 |
|---|---|
| `action` | 固定为 `miqi.reminder` |
| `reminder_id` | 当前实例 ID |
| `reminder_ids` | 合并播报时的实例 ID 列表 |
| `reminder_count` | 合并播报条数 |
| `delivery_key` | 投递幂等标识 |
| `kind` | `task`、`habit`、`review`、`review_result`、`custom` |
| `child_id` | 孩子用户 ID |
| `source_id` | 关联任务完成或习惯打卡记录 ID |
| `review_status` | 审核结果类型：`approved` 或 `rejected` |
| `message` | 最终播报文字 |
| `target` | `play`、`touchscreen` 或 `media_player.<entity_id>` |
| `scheduled_at` | 计划投递时间 |

### 5.4 目标映射建议

HA 自动化中建议维护明确映射：

```text
play        -> 小爱音箱 Play 的实际 media_player 实体
touchscreen -> 触屏小爱音箱的实际 media_player 实体
media_player.* -> 直接使用该实体 ID
```

具体实体 ID 不在米奇仓库中维护，应在 HA 的“设置 → 设备与服务 → 实体”中查询并记录到安全运维笔记。

### 5.5 幂等与重复播报

- `delivery_key` 是米奇后端的投递幂等标识。
- 审核提交和审核结果使用不同合并批次。
- HA 自动化应尽量使用 `reminder_ids` 或 `delivery_key` 做去重。
- 如果 HA 已受理但米奇落库失败，米奇会重试落库，不应重复请求 Webhook。
- 真机出现重复播报时，优先检查 HA 自动化是否按 `delivery_key` 去重。

**当前生产自动化的两个硬性条件**（排查“请求 200 但没声音”时必看）：

1. `trigger.json.delivery_key | length == 32`。手工构造测试报文时，`delivery_key` 必须是 32 位十六进制；写成 `audition-1` 这类短字符串会被条件直接过滤，Webhook 仍返回 200，但不会有任何播报。
2. `delivery_key` 不能出现在 `input_text.mi_qi_tou_di_biao_shi_li_shi` 的最近 7 条历史里，否则视为重复而跳过。测试时每次都要用新值。

历史上限只有 7 条，连续测试超过 7 次后旧 key 会被挤出，之前的 key 可能再次通过——这是当前去重机制的已知局限。

---

## 6. 生产提醒配置

生产 `backend/.env` 中相关配置：

| 变量 | 当前值/状态 |
|---|---|
| `REMINDER_ENABLED` | `true` |
| `REMINDER_WEBHOOK_URL` | 已配置，Tailscale 私网地址 |
| `REMINDER_WEBHOOK_TOKEN` | 已配置，不展示 |
| `REMINDER_POLL_INTERVAL_MS` | `60000` |
| `REMINDER_HTTP_TIMEOUT_MS` | `10000` |
| `REMINDER_DEFAULT_TARGET` | `play` |

业务规则：

- worker 启动后立即扫描一次，之后每 60 秒扫描。
- 普通提醒超过计划时间 30 分钟不再补播。
- Webhook 最多尝试 3 次，重试间隔为 1、5、15 分钟。
- 审核提交和审核结果分别等待 2 分钟合并。
- 默认静默时间为 23:00 到次日 06:00。

---

## 7. 日常运维命令

### 7.1 家庭宿主机

```bash
# 查看 HA 虚拟机
virsh list --all
virsh domstate haos
virsh domifaddr haos

# 查看 Tailscale
tailscale status
tailscale ip -4

# 查看 Nginx
nginx -t
systemctl status nginx
ss -ltnp | grep 18123

# 重载 Nginx（仅在修改配置后）
systemctl reload nginx

# 检查播报前提示音文件（HA 虚拟机视角）
curl -sI http://你的libvirt网关地址:18123/miqi/soft-chime.mp3
# 家庭局域网内也可用 你的家庭主机内网地址:18123 访问同一路径
```

### 7.2 腾讯云生产服务器

```bash
# 查看米奇服务
pm2 status miqi
pm2 logs miqi --lines 100

# 重启米奇（后端或环境变量变更后）
pm2 restart miqi

# 健康检查
curl -fsS https://ax365.top/api/health
```

### 7.3 数据库检查

```bash
# 查看最近提醒实例
runuser -u postgres -- psql -d miqi_learning -c \
  "SELECT id, kind, status, speaker_target, attempts, last_error, created_at
   FROM reminder_instances
   ORDER BY id DESC
   LIMIT 20;"
```

重点关注：

- `failed`：投递最终失败。
- 长时间 `processing`：租约或落库异常。
- `accepted`：HA 已受理，需结合 HA 日志和真机声音判断。

---

## 8. 排障流程

### 8.1 米奇页面显示失败

按顺序检查：

1. `REMINDER_ENABLED` 是否为 `true`。
2. `REMINDER_WEBHOOK_URL` 是否配置。
3. 生产服务器 Tailscale 是否在线。
4. 家庭宿主机 Tailscale 是否在线。
5. Nginx 18123 端口是否监听。
6. HA 虚拟机是否运行。
7. HA Webhook 自动化是否启用。
8. `reminder_instances.last_error` 中的具体错误。

**2026-12-15 实际踩过：重启后 nginx 自己 failed，18123 没起来**

宿主机重启后出现 `Webhook 请求失败 (ECONNREFUSED)`，HA 虚拟机 `haos` 正常。
原因是开机顺序：nginx 在网卡拿到 `你的家庭主机内网地址` 之前就去 bind 了，报
`bind() to 你的家庭主机内网地址:18123 failed (99: Cannot assign requested address)` 后整个 failed。
注意此时 Tailscale 通、`tailscale ping` 有回应，不要被"机器在线"误导。

排查命令（在家庭宿主机上）：
```bash
systemctl is-active nginx                 # failed 就是它
grep "Cannot assign requested address" /var/log/nginx/error.log
ip -4 addr show | grep -E "你的家庭主机内网地址|你的Tailscale地址"
systemctl start nginx && ss -ltnp | grep 18123
```

宿主机 SSH 是 **你的家庭主机SSH端口** 端口（不是 22）。从生产服务器可作跳板：
```bash
ssh -p 你的家庭主机SSH端口 root@你的Tailscale地址            # 本机 id_ed25519 已在双方的 authorized_keys
ssh -o ProxyJump=root@你的生产服务器IP:你的SSH端口 -p 你的家庭主机SSH端口 root@你的Tailscale地址   # 本机经生产跳板
```

已做的持久修复：`/etc/systemd/system/nginx.service.d/wait-network.conf`
—— ExecStartPre 等三个 listen 地址（你的家庭主机内网地址 / 你的Tailscale地址 / 你的libvirt网关地址）都出现后再启动，
并加 `Restart=on-failure`、`RestartSec=15` 兜底。

**验证记录（2026-12-15 22:15）**：加完 drop-in 后做了真实重启验证 —— 22:15:50 开机，22:16:11 nginx 自动启动（无需手动），三个 listen 全在；22:19:09 临时测试提醒一次投递成功（accepted, 200）。测试规则已删。

**顺带注意**：失败实例在超过计划时间 30 分钟前会被每日生成逻辑重新排队（attempts 清零），
所以宿主机恢复后 30 分钟内仍有补发机会（本次 21:40 的提醒 22:06 补发成功）；超过 30 分钟标 `skipped` 放弃。

### 8.2 HA 已受理但没有声音

按以下顺序检查（**第 1 条最容易漏，2026-12-01 实际踩过**）：

0. **音箱是否被静音**。查 `media_player.<音箱>` 的状态属性 `is_volume_muted`。若为 `true`，所有 TTS 都不会出声，但自动化会正常记录 `last_triggered`，看起来像“投递成功却没声音”。同时确认 `volume_level` 不是接近 0。
1. Webhook 自动化是否执行成功（看自动化实体的 `last_triggered` 是否更新到刚才的时间）。
2. `target` 映射到的 `media_player` 实体是否正确。
3. 设备是否在线。
4. 小米集成是否掉线或需要重新授权。
5. TTS / 媒体播放服务是否报错。
6. 在 HA 开发者工具中手动播放是否成功。

排查命令示例（本地有隧道时）：

```bash
curl -s -H "Authorization: Bearer <令牌>" \
  http://127.0.0.1:8123/api/states/media_player.<音箱实体> \
  | grep -o '"is_volume_muted":[^,]*'
```

### 8.2.1 没有提示音或提示音与文字顺序异常

1. 先确认设备与方案匹配：Play 只能用方案 A（TTS 拼接），方案 B 只适用于支持 `play_media` 的设备。
2. 在家庭宿主机执行 `curl -sI http://你的libvirt网关地址:18123/miqi/soft-chime.mp3`，确认返回 `200` 和 `audio/mpeg`。
3. 方案 A：在 HA 开发者工具中手动执行一次播报动作，确认先听到提示、紧接着正文。
4. 方案 B：手动执行 `play_media` 动作，确认设备真的播放了这段 0.9 秒音频，而不是跳到音乐或报错。
5. 检查自动化动作顺序：一个提示动作、必要时的延迟、一个正文播报动作。
6. 方案 B 的音频 URL 必须使用 HA 视角的 `你的libvirt网关地址:18123`，不要写 `你的家庭主机内网地址` 或生产服务器地址。
7. 若文字抢先或提示音被打断，适当增加延迟，但不要超过 3 秒。
8. 更换提示音文件后确认 Nginx 返回新文件（比对 sha256），并执行一次真机测试。

### 8.3 Webhook 404

- 检查生产 `REMINDER_WEBHOOK_URL` 路径是否与 HA Webhook ID 一致。
- 检查 Nginx 精确路径是否同步修改。
- 不要通过开放任意路径来规避 404。

### 8.4 Webhook 401 / 403

- 检查请求方法是否为 POST。
- 检查 `Authorization: Bearer ...` 是否配置。
- 检查 HA 侧 Token 校验是否与生产环境变量一致。
- 修改 Token 后重启 `miqi`。

### 8.5 超时

- 检查 Tailscale 链路。
- 检查 Nginx 到 HA 的连接。
- 检查 HA 是否卡死或自动化执行时间过长。
- 生产默认 Webhook 超时为 10 秒，Nginx 读取超时为 15 秒。

### 8.6 重复播报

- 检查 HA 自动化是否按 `delivery_key` 或 `reminder_ids` 去重。
- 检查是否手动重复触发了同一 Webhook。
- 检查米奇是否出现“HA 已受理但落库失败”的日志。

---

## 9. 新增音箱或更换设备

1. 在 Home Assistant 中接入设备。
2. 在实体列表确认 `media_player.*` 实体 ID。
3. 在 HA 开发者工具中手动播放文本，确认实际出声。
4. 更新 HA 的 `miqi.reminder` 目标映射。
5. 在米奇提醒规则中选择该设备，或使用自定义 `media_player.<entity_id>`。
6. 创建一条测试提醒，确认米奇实例状态和真机声音。
7. 验证静默时段、合并播报和失败重试是否正常。

如果是新增固定别名，例如新增 `bedroom`，需要同步修改：

- 后端目标校验白名单。
- Web / 小程序表单选项。
- HA 自动化目标映射。
- 相关测试。

---

## 10. 安全规范

- 不把 HA 管理端口暴露到公网。
- 不使用公网 IP 直接访问 HA。
- 不把 Webhook 完整路径、Token、小米账号密码写入 Git。
- 不在米奇后端保存小米账号凭据。
- 小米授权由用户在真实浏览器中手动完成。
- 不通过修改 hosts、提权或混淆方式绕过网络边界。
- Webhook 路径和 Token 需要同时保管，任一项泄露都应及时轮换。
- 轮换 Token 时同步更新 HA 自动化和生产 `backend/.env`，然后重启 `miqi`。

---

## 11. 当前状态与待确认事项

- 小爱音箱 Play 已完成真实出声验证。
- 播报前提示音**已最终落地**（2026-12-01）：生产自动化 `automation.mi_qi_ti_xing_tou_di` 使用 TTS 前缀 `叮——咚——`，真机验证听感为两段延音后接正文。
- **Play 设备确认无法播放自定义音频**：实体 `supported_features = 87101`，不包含 `PLAY_MEDIA`；调用 `media_player.play_media` 返回 400 `does not support action`。因此方案 B 在 Play 上不可用，仅保留给将来支持播放的设备。
- 提示音文件与分发链路已部署并验证：宿主机 `/etc/nginx/miqi-assets/`，HA 视角 `http://你的libvirt网关地址:18123/miqi/soft-chime.mp3` 返回 200 / `audio/mpeg`（当前无设备使用，保留备用）。
- 自动化当前只有一个播报目标：`input_text.mi_qi_playyin_xiang_tong_zhi_shi_ti` → `notify.<音箱>_play_text_*`（播放文本），不是 `execute_text_directive`。
- 自动化实际使用 `mode: queued`、`max: 10`，动作共 3 个：播报、写去重历史、写最近投递标识。
- 生产提醒 worker 已启用，Tailscale 私网 Webhook 链路可用。
- 设备音量当前为 50%，静音已解除；日后若听不到播报，先查 `is_volume_muted`。
- 触屏音箱是否在线、是否已完整接入，以 HA 设备与实体页面为准。
- HA 和 Tailscale 的具体版本以各管理界面为准，本文不写死版本号。
- 更换家庭网络、重装 HA 或轮换 Webhook 后，必须重新执行端到端真机测试。

---

## 12. 相关文档

- [项目交接文档](项目交接文档.md)
- [服务器访问卡片](服务器访问卡片.md)
- [服务器部署信息](server-deploy-info.md)
- [小爱触屏音箱当打卡终端](小爱触屏音箱当打卡终端.md)

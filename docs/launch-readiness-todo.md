# 上线前注意事项与代办清单

更新时间：2026-07-09

本文记录当前项目上线前必须确认的外部配置、平台验收和工程风险。重点结论：当前群排行/群挑战闭环已改为自建服务方案，不依赖云函数；但真实微信群能力必须使用正式小游戏 AppID、AppSecret、HTTPS 后端和真机微信群卡片完成验收。

## P0：上线阻塞项

### 1. 微信 AppID 与 AppSecret 必须一致

代办：

- 确认 `project.config.json` 中的 `appid` 是正式“小游戏 AppID”。
- 确认自建服务环境变量 `WECHAT_APPID` 与 `project.config.json` 的 `appid` 完全一致。
- 确认自建服务环境变量 `WECHAT_APP_SECRET` 已配置正式小游戏密钥。
- 生产环境不要依赖 client fallback 登录；没有 `WECHAT_APP_SECRET` 时，服务端无法拿到真实 `session_key`，群入口解密会返回 `session_key_unavailable`，群挑战奖励闭环无法成立。

影响：

- `wx.getGroupEnterInfo` 返回的 `encryptedData/iv` 需要使用当前用户登录态的 `session_key` 解密。
- 如果 `WECHAT_APPID` 与微信加密数据 watermark 中的 appid 不一致，服务端会返回 `appid_mismatch`。
- 如果没有 `WECHAT_APP_SECRET`，普通开发登录可继续兜底，但群榜奖励、真实用户归属和防刷可信度都会失效。

建议加固：

- 增加生产环境启动保护：当 `GAME_SERVER_DEFAULT_ENV=release` 或 `NODE_ENV=production` 时，如果缺少 `WECHAT_APPID` / `WECHAT_APP_SECRET`，服务端应直接启动失败，而不是进入 client fallback。

### 2. API_BASE_URL 必须在构建时注入

代办：

- 在构建小游戏前配置 `API_BASE_URL` 或 `GAME_SERVER_URL`，指向正式 HTTPS 后端。
- 在微信公众平台配置 request 合法域名，域名必须与 `API_BASE_URL` 一致。
- 构建后用微信开发者工具确认主域请求命中正式服务。

影响：

- `scripts/build.mjs` 会把 `API_BASE_URL` 编译为 `__API_BASE_URL__`。
- 如果构建时没有服务地址，客户端会跳过自建服务调用，只保留本地最佳成绩和开放数据域托管分；金币、车辆存档、群奖励都不会完整工作。

环境变量读取顺序：

- 构建脚本读取 `.env`、`cloudfunctions/.env`、`server/.env`，后面的文件会覆盖前面的同名变量；进程环境变量优先级最高。
- 服务端启动时先读 `server/.env`，再读 `cloudfunctions/.env`；已有进程环境变量不会被覆盖。

注意：

- 当前本地存在 `cloudfunctions/.env`。虽然该文件未被 git 追踪，但仍可能影响构建或服务端启动；上线前需要确认里面没有旧域名、旧 AppID 或旧密钥。

### 3. 真机微信群入口验收

代办：

- 使用正式或体验版小游戏，从结果页分享到微信群。
- 从微信群卡片进入小游戏，确认客户端能拿到 `shareTicket`。
- 跑一局并提交成绩，确认服务端 `/api/groups/resolve` 能生成 `groupIdHash`。
- 打开“排行 -> 群榜”，确认开放数据域能通过 `wx.getGroupCloudStorage` 展示群同玩成绩。
- 结算页确认显示“今日群榜第 N”或“今日群挑战已记录”。
- 若进入前三名，确认“领群奖”按钮出现，首次领取发金币，重复领取不重复发放。

验收口径：

- 非群入口点击“群榜”时，应提示“分享到微信群后，从群卡片进入即可查看群榜”，不能阻塞好友榜。
- 群排行展示由开放数据域负责，主域不直接读取或渲染群成员关系链数据。
- 群奖励结算由自建服务按 `groupIdHash + openid + dateKey + gameMode` 幂等处理。

### 4. 开放数据域授权与排行榜能力

代办：

- 真机确认好友榜和群榜都能触发 `scope.WxFriendInteraction` 授权流程。
- 用户拒绝授权时，开放数据域应显示失败提示，不影响继续游玩。
- 确认 `game.json` 保留 `openDataContext: "open-data"`。
- 确认基础库版本满足群能力要求；当前 `project.config.json` 为 `libVersion: 3.8.8`。

### 5. 自建服务数据持久化

代办：

- 生产环境配置 `GAME_SERVER_DATA_FILE` 到持久化磁盘目录。
- 配置定时备份，至少覆盖 `players`、`runs`、`groupDailyScores`、`groupRankRewards`、`coinLedger`。
- 若有多实例部署计划，需要先迁移到数据库；当前 JSON 文件存储适合单实例，不适合多实例并发写。

影响：

- 当前服务使用 `fs.writeFileSync + rename` 写 JSON 文件，单实例可用，但没有跨进程锁。
- 多实例或容器无持久卷会导致金币、车辆、群奖励丢失或互相覆盖。

## P1：上线前建议处理

### 1. 生产环境安全策略

代办：

- 给自建服务加 HTTPS 反向代理、访问日志、错误日志和请求限流。
- 根据部署方式收紧 CORS；当前服务返回 `Access-Control-Allow-Origin: *`，便于开发，但生产环境建议只允许小游戏相关请求域名或通过网关控制。
- 对 `/api/login`、`/api/scores/submit`、`/api/groups/rank-rewards/claim` 增加网关层频控。

### 2. 微信开发者工具上传配置

代办：

- `project.config.json` 当前 `urlCheck: false`，上线前需要用已配置合法域名的环境验证请求检查。
- `project.config.json` 当前 `uploadWithSourceMap: true`，上线前确认是否符合发布策略。
- `project.private.config.json` 是个人开发配置，已被 git 追踪；上线前确认其中的测试 query 不影响团队调试流程。

### 3. 历史云函数目录

代办：

- 当前 `cloudfunctions/` 已标记为历史迁移参考，主域不再调用 `wx.cloud.callFunction`。
- 如果团队不再维护云函数，建议后续移除 `project.config.json` 的 `cloudfunctionRoot`，或把 `cloudfunctions/` 移入归档目录，避免误部署旧逻辑。
- 如果保留历史目录，需要明确“不参与生产链路”，并避免 `cloudfunctions/.env` 影响新构建。

### 4. 文档同步

代办：

- `README.md` 需要保持当前状态：好友榜 + 群榜 + 自建服务。
- `server/README.md` 需要列出群相关接口。
- `docs/wechat-group-leaderboard-feasibility.md` 仍偏向云函数/CloudID 方案；后续应追加“当前实现采用自建服务解密 encryptedData/iv”的说明。

### 5. 商业化能力

代办：

- 申请微信小游戏激励视频广告位，并在构建前配置 `REWARDED_VIDEO_AD_UNIT_ID`、`WECHAT_REWARDED_VIDEO_AD_UNIT_ID`、`MINIGAME_REWARDED_VIDEO_AD_UNIT_ID` 或 `AD_UNIT_ID`。
- 用真机验证 `wx.createRewardedVideoAd` 完整观看、主动关闭、加载失败和无广告填充四类回调。
- 确认未完整观看不会触发额外复活，也不会调用本局金币翻倍接口。
- 无广告位配置时，复活、普通金币、每日任务、车辆存档和排行榜流程必须保持可用。

## 已完成的本地验证

- `npm run typecheck` 通过。
- `npm run build` 通过。
- `node --check server/app.js` 通过。
- `node --check open-data/index.js` 通过。
- 本地 API 冒烟：登录、开局、提交成绩、群解析降级、无效群领奖降级通过。
- 服务端群奖励冒烟：预置群成员后提交群成绩，返回群第 1、可领 300 金币；首次领取成功，重复领取返回 `already_claimed`。
- 群 ID 解密冒烟：本地模拟微信 AES 加密数据，`/api/groups/resolve` 成功生成 `groupIdHash` 并保存群成员关系。

## 仍需真机验证

- `wx.getGroupEnterInfo` 在微信群卡片入口返回有效 `encryptedData/iv`。
- `wx.getGroupCloudStorage` 在开放数据域中返回群同玩成员托管成绩。
- 好友/群排行榜授权弹窗和拒绝授权后的降级提示。
- 体验版/正式版环境下 `envVersion` 与排行榜 key 隔离是否符合预期。
- 微信后台 request 合法域名、分享、开放数据域和排行榜相关能力配置。

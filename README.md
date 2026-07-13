# 竞速小汽车微信小游戏

这是按照 `business.md` 和 `docs/` 方案实现的微信小游戏 MVP。

## 开发

```bash
npm install
npm run build
```

然后用微信开发者工具打开本目录，项目类型选择小游戏。

如果启动时报“未找到 app.json”，说明开发者工具把目录按“小程序”而不是“小游戏”加载了。请关闭当前项目后重新导入本目录，并确认项目配置中的 `compileType` 是 `game`；小游戏入口文件是 `game.js` 和 `game.json`，不是 `app.json`。

## 目录

- `src/`：TypeScript 游戏源码。
- `game.js`：构建后的小游戏入口文件。
- `open-data/`：微信开放数据域好友榜和群榜。
- `server/`：自建 Node.js 后端服务，承接登录、成绩、金币和车辆逻辑。
- `cloudfunctions/`：历史云函数实现，仅作迁移参考。
- `docs/`：产品、UI 和落地评审文档。

常用开发参考：

- `docs/vehicle-skill-speed-reference.md`：车辆速度、技能次数、技能范围和无尽/竞速速度规则速查。
- `docs/launch-readiness-todo.md`：上线前配置、真机验收和服务端部署注意事项。
- `docs/ux-ui-polish-implementation-plan.md`：体验师/UI 设计师视角的提质方案、验收项和本地评分。

## 微信能力

当前版本按好友/群排行榜 + 自建后端实现：

- 好友同玩展示：开放数据域读取 `race_best_time` / `endless_best_distance`。
- 群同玩展示：群分享入口下，开放数据域通过 `wx.getGroupCloudStorage` 读取群同玩成员成绩。
- 群挑战奖励：小游戏主域把群入口加密数据交给自建后端解析 `groupIdHash`，由 `server/` 结算群每日成绩和群榜奖励。
- 商业化与运营：配置激励视频广告位后，支持生命耗尽广告复活、本局金币广告翻倍；自建后端支持每日技能强化券和每日挑战任务奖励。
- 后端存档：小游戏主域通过 `.env` 注入的服务地址调用 `server/` HTTP API。
- 环境隔离：同一服务按 `develop` / `trial` / `release` 分数据命名空间，非正式版好友榜 key 自动加环境前缀。
- 微信云函数链路已从主域调用中移除。

上线前需要在微信开发者工具中把 `project.config.json` 的 `appid` 替换成真实“小游戏 AppID”。自建后端需要配置微信 `WECHAT_APP_SECRET`，否则服务会使用开发期客户端 ID 兜底登录。

激励视频广告位可通过 `.env` / `server/.env` / `cloudfunctions/.env` 中的 `REWARDED_VIDEO_AD_UNIT_ID` 等价变量注入；未配置时广告复活和金币翻倍入口不会显示，普通游戏流程不受影响。

上线检查清单见 `docs/launch-readiness-todo.md`。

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
- `open-data/`：微信开放数据域好友排行榜。
- `server/`：自建 Node.js 后端服务，承接登录、成绩、金币和车辆逻辑。
- `cloudfunctions/`：历史云函数实现，仅作迁移参考。
- `docs/`：产品、UI 和落地评审文档。

## 微信能力

当前版本按好友排行榜 + 自建后端实现：

- 好友同玩展示：开放数据域读取 `race_best_time` / `endless_best_distance`。
- 后端存档：小游戏主域通过 `.env` 注入的服务地址调用 `server/` HTTP API。
- 环境隔离：同一服务按 `develop` / `trial` / `release` 分数据命名空间，非正式版好友榜 key 自动加环境前缀。
- 微信云函数链路已从主域调用中移除。

上线前需要在微信开发者工具中把 `project.config.json` 的 `appid` 替换成真实“小游戏 AppID”。自建后端需要配置微信 `WECHAT_APP_SECRET`，否则服务会使用开发期客户端 ID 兜底登录。

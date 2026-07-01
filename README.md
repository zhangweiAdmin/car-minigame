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
- `open-data/`：微信开放数据域群排行榜。
- `cloudfunctions/`：微信云开发 CloudBase 云函数。
- `docs/`：产品、UI 和落地评审文档。

## 微信能力

首版按双轨群排行榜实现：

- 群同玩展示：开放数据域读取 `race_best_time`。
- 云端存档：云函数写入 `players`、`runs`、`group_scores`、`group_sessions`。

上线前需要在微信开发者工具中把 `project.config.json` 的 `appid` 替换成真实“小游戏 AppID”，并开通云开发环境。不要使用“小程序 AppID”，否则开发者工具会自动切换到小程序模式并寻找 `app.json`。

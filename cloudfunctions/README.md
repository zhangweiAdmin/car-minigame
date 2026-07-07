# 历史云函数说明

这些函数是迁移到自建服务前的微信云开发 CloudBase 普通云函数实现，当前小游戏主域不再通过 `wx.cloud.callFunction` 调用它们。新的后端实现位于 `server/`。

上线前请在云开发控制台创建以下集合：

- `players`
- `runs`
- `group_scores`
- `group_sessions`

车辆定制与金币经济进入实现阶段后，还需要新增：

- `coin_ledger`
- `group_daily_scores`
- `group_rank_rewards`

推荐权限：

- 客户端不可直接写入 `runs`、`group_scores`、`group_sessions`。
- 客户端不可直接写入 `players.coinBalance`、`coin_ledger`、`group_daily_scores`、`group_rank_rewards`。
- 关键成绩只允许云函数写入。
- 金币增加、扣减和车辆兑换只允许云函数写入。

如需回溯旧链路，可参考这些函数中的业务规则；新部署请使用 `server/`。

车辆定制与金币经济相关云函数：

- `getProfile`
- `claimDailyCheckIn`
- `purchaseVehicle`
- `equipVehicle`
- `claimGroupRankReward`（好友榜版本不再使用群榜奖励）

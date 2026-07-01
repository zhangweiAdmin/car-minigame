# 云函数说明

这些函数使用微信云开发 CloudBase 普通云函数。

上线前请在云开发控制台创建以下集合：

- `players`
- `runs`
- `group_scores`
- `group_sessions`

推荐权限：

- 客户端不可直接写入 `runs`、`group_scores`、`group_sessions`。
- 关键成绩只允许云函数写入。

部署后，小游戏主域会通过 `wx.cloud.callFunction` 调用这些函数。

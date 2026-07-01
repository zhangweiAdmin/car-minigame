# 微信小游戏群排行榜落地评审

## 1. 结论

群排行榜可以落地，推荐采用“微信开放数据域 + 微信云开发云函数”的双轨方案：

1. 微信开放数据域负责展示合规的群同玩排行榜。
2. 微信云开发云函数负责保存、查询和运营我们自己的群赛成绩。

需要注意的是，主域不能随意读取和渲染微信群成员关系链数据。微信把好友、群同玩成员等关系链数据限制在开放数据域中使用，因此群排行榜不能按普通 Web 后端思路完全由主域和云函数托管展示。

## 2. 官方能力核对

### 2.1 获取群标识

可落地。

微信小游戏现在推荐使用 `wx.getGroupEnterInfo` 获取微信群聊场景下的启动信息。该接口可用于获取当前群的 `opengid`，适用于群聊小程序消息卡片、群待办、群工具等入口。

关键限制：

- 必须是微信群聊相关入口启动，普通单人启动拿不到群标识。
- 返回的是敏感数据，包含 `encryptedData`、`iv`、`cloudID`。
- 开通云开发后，可通过云函数使用 `cloudID` 获取开放数据。
- `wx.getShareInfo` 仍存在，但官方文档标注从基础库 `2.17.3` 开始停止维护，建议改用 `wx.getGroupEnterInfo`。

### 2.2 群同玩排行榜

可落地，但必须在开放数据域中完成。

`wx.getGroupCloudStorage` 可获取群同玩成员的托管游戏数据，支持通过 `shareTicket` 或 `groupid/opengid` 拉取 `keyList` 对应数据。

关键限制：

- 只在开放数据域下可用。
- 需要用户授权 `scope.WxFriendInteraction`。
- 小游戏通过群分享卡片打开时才可以调用。
- 基础库 `3.8.8` 起建议传 `groupid`，也就是 `opengid`。

### 2.3 成绩写入托管数据

可落地。

玩家成绩可通过 `wx.setUserCloudStorage` 写入微信托管数据，再由开放数据域读取并排序。

关键限制：

- 每个用户在每个游戏上最多 128 个 key-value。
- 每个 key + value 长度不能超过 1024 字节。
- 每个 key 长度不能超过 128 字节。
- 适合存放精简成绩，例如最佳用时、最高阶段、完成时间戳。

### 2.4 腾讯云函数 / 微信云开发

可落地，建议使用微信云开发 CloudBase 云函数，而不是独立腾讯云 SCF 作为首选。

原因：

- 微信云开发原生打通微信开放能力。
- 云函数内可免登录鉴权识别小程序端用户信息。
- `cloudID` 可在云函数中换取开放数据，避免前端处理 `session_key`。
- 云数据库可保存群赛成绩、排行榜快照、反作弊辅助数据。

如果改用独立腾讯云 SCF，也可以做，但需要额外维护 `appid/appsecret`、`code2Session`、`session_key`、开放数据解密、安全存储与调用链路，首版成本更高。

## 3. 推荐架构

### 3.1 前端主域

职责：

- 游戏运行与结算。
- 调用 `wx.getGroupEnterInfo` 获取 `cloudID`。
- 调用云函数提交成绩。
- 通过开放数据域画布展示群排行榜。
- 调用 `wx.setUserCloudStorage` 写入托管成绩。

### 3.2 开放数据域

职责：

- 调用 `wx.getGroupCloudStorage` 读取群同玩成员成绩。
- 对成绩排序。
- 绘制群排行榜到 `sharedCanvas`。
- 可调用 `wx.getGroupInfo` 获取群名称。

### 3.3 云函数

建议拆分为：

- `login`：获取用户 `_openid`，建立或刷新玩家记录。
- `startRun`：创建一局比赛记录，返回 `runId`、`nonce`、`serverStartAt`。
- `submitScore`：校验局记录，写入玩家个人成绩和群赛成绩。
- `resolveGroup`：用 `cloudID` 换取 `opengid`，返回脱敏后的 `groupIdHash`。
- `getGroupRank`：查询当前群内后端排行榜。

### 3.4 云数据库集合

建议集合：

- `players`
- `runs`
- `group_scores`
- `group_sessions`

`group_scores` 推荐字段：

```ts
type GroupScore = {
  _id: string
  groupIdHash: string
  openid: string
  bestTimeMs: number
  stageReached: number
  finished: boolean
  reviveUsed: number
  updatedAt: number
  runId: string
}
```

## 4. 两种排行榜的边界

### 4.1 微信托管群同玩排行榜

优点：

- 合规展示群同玩用户信息。
- 可用微信开放数据域处理昵称、头像和关系链数据。
- 适合“群里大家谁最快”的前台展示。

限制：

- 只能在开放数据域调用。
- 主域拿不到完整成员数据。
- 展示和交互自由度受 `sharedCanvas` 限制。

### 4.2 自有云函数群赛排行榜

优点：

- 数据结构可控。
- 可按赛季、活动、群、日期做运营。
- 可做反作弊、历史记录、复盘和后台管理。

限制：

- 不能自动拿群成员昵称和头像。
- 必须从群入口拿到 `opengid` 后才能归属到群。
- 用户展示名需要用户授权或使用匿名昵称。

## 5. 推荐首版方案

首版做以下功能最稳：

1. 游戏结算后调用 `wx.setUserCloudStorage` 写入 `race_best_time`。
2. 群分享入口进入时调用 `wx.getGroupEnterInfo` 获取 `opengid`。
3. 云函数把 `opengid` 转成 `groupIdHash` 后保存成绩。
4. 排行榜弹窗优先展示开放数据域排行榜。
5. 后端排行榜作为备用和运营数据源，先展示匿名榜或“我 + 名次 + 用时”。

首版不建议承诺：

- 普通入口也能展示群榜。
- 主域能直接渲染所有群成员头像和昵称。
- 后端能自动获取群名称、群成员列表或群内昵称。

## 6. 反作弊建议

小游戏客户端成绩天然可被篡改，首版至少做轻量校验：

- 开局调用 `startRun`，服务端记录开始时间和随机 `nonce`。
- 结算调用 `submitScore`，带 `runId`、用时、阶段、复活次数。
- 服务端校验用时区间，例如不能小于理论最短通关时间。
- 每个用户每个群只保留最佳成绩，重复提交按更优成绩覆盖。
- 异常成绩写入 `runs`，但不进入正式排行榜。

## 7. 需要的微信能力配置

上线前需要确认：

- 小游戏已开通微信云开发。
- 开放数据域目录已配置。
- 分享菜单开启 `withShareTicket: true` 或使用支持群入口的 `wx.getGroupEnterInfo` 链路。
- 排行榜功能申请并处理 `scope.WxFriendInteraction` 授权。
- 云函数和云数据库权限规则限制为服务端写入关键成绩。

## 8. 官方文档参考

- `wx.getGroupEnterInfo`：https://developers.weixin.qq.com/minigame/dev/api/open-api/group/wx.getGroupEnterInfo.html
- `wx.getGroupCloudStorage`：https://developers.weixin.qq.com/minigame/dev/api/open-api/data/wx.getGroupCloudStorage.html
- `wx.setUserCloudStorage`：https://developers.weixin.qq.com/minigame/dev/api/open-api/data/wx.setUserCloudStorage.html
- `wx.getGroupInfo`：https://developers.weixin.qq.com/minigame/dev/api/open-api/data/wx.getGroupInfo.html
- 转发与 `withShareTicket`：https://developers.weixin.qq.com/minigame/dev/guide/open-ability/share/share.html
- 开放数据校验与云调用：https://developers.weixin.qq.com/minigame/dev/guide/open-ability/signature.html
- 微信云开发：https://developers.weixin.qq.com/minigame/dev/wxcloud/
- CloudBase 云函数：https://docs.cloudbase.net/cloud-function/introduce

## 9. 最终判断

群排行榜可以作为微信首版目标落地，但实现口径要明确：

- “群同玩排行榜展示”走微信开放数据域。
- “群赛成绩存档与运营榜”走微信云开发云函数和云数据库。
- 群标识通过 `wx.getGroupEnterInfo` 获取，旧的 `wx.getShareInfo` 只做兼容降级。

这个方案风险可控，适合进入微信小游戏编码阶段。

# 我的页面、车辆定制与金币经济落地方案

## 1. 目标与范围

本方案用于在当前微信小游戏版本中增加“我的”页面、车辆品牌定制、颜色选择、金币兑换和金币奖励闭环。目标是在不破坏现有竞速核心玩法、三阶段难度、群排行榜和云函数成绩链路的前提下，增加一条长期养成线。

本轮只做方案文档，不进入编码。确认后再按本文档实现。

## 2. 可落地结论

该需求可以完整落地，推荐按以下边界实现：

- 车辆品牌、颜色、已拥有车辆、当前使用车辆、金币余额全部由腾讯云函数维护，客户端只做展示与操作入口。
- 车辆车速加成可以完整接入现有速度系统，但只影响巡航速度、加速初始速度和各阶段最高加速速度，不影响减速下限，避免减速避让规则被破坏。
- 每日签到、每局比赛金币、群榜名次金币都可以由云函数幂等发放，避免重复领取和客户端伪造。
- 群排行奖励中的“人数”推荐解释为“当日该群榜有效参赛人数”，而不是微信群真实总人数。微信小游戏无法直接获取完整群成员数，用榜单有效参赛人数判断可以完整落地。
- 真实汽车 Logo 存在商标和审核风险。技术上可以显示车标，但正式上线推荐使用“文字徽章/抽象徽章”作为默认实现；如果后续取得品牌授权，再替换为真实 Logo 图片资源。

## 3. 用户体验设计

### 3.1 页面入口

在主菜单增加“我的”按钮：

- 主菜单：开始游戏、群排行、我的、玩法说明。
- 结果页：保留再来一局、群排行、分享，可增加“换车”入口。
- 游戏中暂停页：可只展示当前车辆，不允许切换，避免局内变更速度。

### 3.2 我的页面结构

“我的”页面采用 Canvas 内绘制，保持当前小游戏的轻量结构：

```text
+--------------------------------+
| 我的车辆                    金币 |
|  12,360                       |
+--------------------------------+
| 当前车辆预览                   |
| 品牌：奥迪   加成：+15%        |
| 颜色：[当前色]                  |
+--------------------------------+
| 颜色选择                       |
| [青][红][黄][白][黑][银]...    |
+--------------------------------+
| 品牌车库                       |
| 五菱宏光 已装备                |
| 比亚迪   已拥有   [使用]       |
| 大众     已拥有   [使用]       |
| 领克     1200金币 [兑换]       |
| ...                            |
+--------------------------------+
| [返回]                         |
+--------------------------------+
```

### 3.3 车辆卡片状态

每个品牌卡片有三种状态：

- 已装备：当前正在游戏中使用，按钮显示“已装备”。
- 已拥有：已经兑换，按钮显示“使用”。
- 未拥有：显示金币价格，按钮显示“兑换”；金币不足时置灰并提示“金币不足”。

### 3.4 操作反馈

- 兑换成功：金币余额扣减，车辆进入已拥有状态，并弹出“兑换成功，是否立即使用？”。
- 使用成功：当前车辆预览刷新，主菜单和游戏内玩家车同步刷新。
- 颜色切换：拥有任意车辆即可免费切换颜色，颜色立即预览并保存。

## 4. 车辆品牌层级

基础车辆品牌为五菱宏光，所有新玩家默认拥有并装备。其余车辆通过金币逐级兑换。推荐逐级解锁，原因是能保证养成节奏稳定，不会让玩家攒币直接跳到最高层导致前中期目标消失。

| 层级 | 品牌 | 默认徽章文本 | 速度倍率 | 本层解锁金币 | 累计金币 | 状态 |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| 1 | 五菱宏光 | 五菱 | 1.00 | 0 | 0 | 默认拥有 |
| 2 | 比亚迪 | BYD | 1.03 | 300 | 300 | 金币兑换 |
| 3 | 大众 | VW | 1.06 | 600 | 900 | 金币兑换 |
| 4 | 领克 | LYNK | 1.09 | 1000 | 1900 | 金币兑换 |
| 5 | 凯迪拉克 | CAD | 1.12 | 1500 | 3400 | 金币兑换 |
| 6 | 奥迪 | AUDI | 1.15 | 2400 | 5800 | 金币兑换 |
| 7 | 宝马 | BMW | 1.18 | 3600 | 9400 | 金币兑换 |
| 8 | 奔驰 | BENZ | 1.21 | 5200 | 14600 | 金币兑换 |
| 9 | 保时捷 | POR | 1.25 | 7200 | 21800 | 金币兑换 |
| 10 | 布加迪 | BUG | 1.30 | 9800 | 31600 | 金币兑换 |

### 4.1 速度加成规则

推荐公式：

```ts
effectiveCruiseSpeed = baseCruiseSpeed * vehicle.speedMultiplier
effectiveBoostBaseSpeed = baseBoostSpeed * vehicle.speedMultiplier
effectiveMaxBoostSpeed = stageMaxBoostSpeed * vehicle.speedMultiplier
effectiveSlowSpeed = currentStageEnemyMinSpeed
```

说明：

- 巡航速度随车辆层级提升，让高阶车在不按加速时也更快。
- 加速初始速度和最高速度随车辆层级提升，让高阶车在冲榜中有明确价值。
- 减速速度不乘车辆倍率，仍等于当前阶段 NPC 最小速度，保证长按减速时不会因为高阶车太快而追尾。
- NPC 速度不跟随玩家车辆品牌变化，车辆品牌只增强玩家，不改变阶段难度曲线。
- 成绩提交时记录 `vehicleId`、`vehicleTier`、`speedMultiplier` 快照，方便风控和后续数据分析。

### 4.2 对现有三阶段速度的影响

以布加迪 1.30 倍为例：

| 阶段 | 基础最高加速 | 布加迪最高加速 |
| :--- | :--- | :--- |
| 阶段一 | 220 | 286 |
| 阶段二 | 280 | 364 |
| 阶段三 | 360 | 468 |

因此现有云函数中固定的 `finished && elapsedMs < 90000` 风控阈值需要改成动态阈值。推荐云端按车辆倍率计算理论最短时间，再加容错，而不是写死 90 秒。

## 5. 车标与颜色

### 5.1 车标实现

推荐两级实现：

- 首版默认：用文字徽章或抽象几何徽章绘制在车头/车顶，例如“五菱”“BYD”“VW”“BMW”。
- 授权版本：如果后续具备品牌授权，把徽章资源替换为 `assets/brands/{brandId}.png`，渲染逻辑保持不变。

首版不建议直接放入真实汽车 Logo 图片，以免上线审核和商标授权存在不确定性。

### 5.2 颜色选择

颜色作为个性化基础能力，首版推荐免费开放，降低“我的页面”的使用门槛。

推荐颜色：

| 颜色ID | 名称 | 色值 |
| :--- | :--- | :--- |
| cyan | 电光青 | `#27f5d1` |
| red | 赛道红 | `#ff4d6d` |
| yellow | 拉力黄 | `#ffd95e` |
| blue | 极光蓝 | `#4ec5ff` |
| green | 荧光绿 | `#53d86a` |
| orange | 橘焰 | `#ff9f43` |
| white | 珍珠白 | `#f4f7fb` |
| black | 碳黑 | `#151b24` |
| silver | 银灰 | `#b8c4d0` |
| pink | 霓虹粉 | `#ff7ac8` |

后续如果需要商业化，可以新增稀有喷漆，但不建议首版把颜色也做成付费，避免系统过重。

## 6. 金币经济设计

### 6.1 金币原则

- 金币只能由云函数增加或扣减，客户端不能直接写余额。
- 所有金币变动必须写入流水，流水带唯一业务键，保证重复请求不会重复发奖。
- 本地可以缓存金币余额用于页面展示，但最终以云端为准。

### 6.2 每日签到奖励

按自然日发放，日期口径使用 Asia/Shanghai。

| 连续签到天数 | 金币 |
| :--- | :--- |
| 第1天 | 100 |
| 第2天 | 120 |
| 第3天 | 140 |
| 第4天 | 160 |
| 第5天 | 180 |
| 第6天 | 220 |
| 第7天 | 300 |

第7天后循环回第1天。如果中断签到，连续天数重置为1。

### 6.3 比赛完成奖励

每个 `runId` 只能发放一次比赛金币。推荐只给“有效比赛”发金币，避免玩家开局立刻撞车刷金币。

有效比赛定义：

- `submitScore` 被云函数接受，且没有被判定为 suspicious。
- 满足以下任一条件：已通关、到达阶段2及以上、局内用时不少于30秒。

奖励规则：

| 结果 | 金币 |
| :--- | :--- |
| 未通关，最高阶段1 | 20 |
| 未通关，最高阶段2 | 45 |
| 未通关，最高阶段3 | 70 |
| 通关基础奖励 | 120 |
| 通关且0次复活 | 额外40 |
| 通关且1次复活 | 额外20 |
| 通关且2次复活 | 额外0 |
| 通关用时小于等于180秒 | 额外30 |
| 通关用时小于等于150秒 | 额外60，替代180秒奖励 |

每日比赛金币推荐上限：

- 每日最多奖励前20局有效比赛。
- 或每日比赛金币上限1800。
- 达到上限后仍记录成绩和排行榜，但不再发比赛金币。

### 6.4 群排行榜奖励

群榜金币为每日奖励，每个玩家在每个群每天最多领取一次，但如果领取后名次提升，可以补发差额。

#### 6.4.1 排名口径

群榜奖励使用云数据库中的当日群榜数据，而不是开放数据域画面本身。开放数据域用于展示群成员昵称/头像，云函数用于可靠发奖。

推荐排名分数：

```ts
rankScoreMs = elapsedMs + reviveUsed * 10000
```

排序规则：

1. 通关成绩优先于未通关成绩。
2. 通关成绩按 `rankScoreMs` 从小到大排序。
3. `rankScoreMs` 相同，则 `elapsedMs` 更短者靠前。
4. 仍相同，则 `updatedAt` 更早者靠前。

说明：

- 每使用1次复活，等价于增加10秒排名惩罚。
- 这满足“根据用时、复活次数总和评估”的要求，且规则简单透明。

#### 6.4.2 人数和奖励规则

“人数”按当日该群有效参赛人数计算，即当天在该群提交过合法成绩的唯一玩家数。

| 当日有效参赛人数 | 奖励名次 | 金币 |
| :--- | :--- | :--- |
| 1-5人 | 第1名 | 160 |
| 大于5人 | 第1名 | 300 |
| 大于5人 | 第2名 | 200 |
| 大于5人 | 第3名 | 120 |

限制：

- 群榜奖励只对通关成绩发放。未通关成绩可以展示，但不领取群榜金币。
- 玩家必须从微信群入口进入并解析到 `groupIdHash`，否则无法领取该群奖励。
- 同一玩家同一天同一群只按当前可领奖金额领取一次；如果先领了第3名120金币，之后提升到第1名300金币，只补发180金币。

## 7. 云端数据结构

### 7.1 players

现有 `players` 集合扩展字段：

```ts
type PlayerDoc = {
  openid: string
  coinBalance: number
  ownedVehicleIds: string[]
  equippedVehicleId: string
  selectedColorId: string
  lastCheckInDateKey?: string
  checkInStreak: number
  runRewardDateKey?: string
  runRewardCountToday: number
  runRewardCoinsToday: number
  bestFinished: boolean
  bestTimeMs: number | null
  bestStageReached: number
  createdAt: number
  updatedAt: number
}
```

新玩家默认：

```json
{
  "coinBalance": 0,
  "ownedVehicleIds": ["wuling"],
  "equippedVehicleId": "wuling",
  "selectedColorId": "cyan",
  "checkInStreak": 0
}
```

### 7.2 coin_ledger

所有金币变化写入流水。

```ts
type CoinLedgerDoc = {
  openid: string
  type:
    | 'daily_check_in'
    | 'run_reward'
    | 'group_rank_reward'
    | 'vehicle_purchase'
  amount: number
  balanceAfter: number
  uniqueKey: string
  refId?: string
  groupIdHash?: string
  dateKey?: string
  createdAt: number
}
```

唯一键示例：

- 签到：`checkin:{openid}:{dateKey}`
- 比赛：`run:{openid}:{runId}`
- 群榜：`groupReward:{openid}:{groupIdHash}:{dateKey}:{claimableAmount}`，支持名次提升后补发差额
- 车辆兑换：`purchase:{openid}:{vehicleId}`

### 7.3 runs

现有 `runs` 集合在创建时记录车辆快照：

```ts
type RunVehicleSnapshot = {
  vehicleId: string
  vehicleTier: number
  speedMultiplier: number
  colorId: string
}
```

`startRun` 写入该快照，`submitScore` 只相信 run 内快照，不相信客户端提交的车辆参数。

### 7.4 group_daily_scores

新增每日群榜成绩集合：

```ts
type GroupDailyScoreDoc = {
  groupIdHash: string
  dateKey: string
  openid: string
  runId: string
  finished: boolean
  elapsedMs: number
  reviveUsed: number
  rankScoreMs: number
  stageReached: number
  vehicleId: string
  updatedAt: number
}
```

同一玩家同一天同一群只保留最好成绩。

### 7.5 group_rank_rewards

可以单独建集合，也可以用 `coin_ledger` 表达。推荐单独建集合，方便补发差额。

```ts
type GroupRankRewardDoc = {
  openid: string
  groupIdHash: string
  dateKey: string
  claimedAmount: number
  bestClaimedRank: number
  participantCount: number
  updatedAt: number
}
```

## 8. 云函数设计

### 8.1 getProfile

用途：

- 获取玩家金币、已拥有车辆、当前车辆、当前颜色、签到状态。
- 如果玩家不存在，则创建默认玩家。

返回：

```ts
{
  coinBalance: number
  ownedVehicleIds: string[]
  equippedVehicleId: string
  selectedColorId: string
  canCheckInToday: boolean
  checkInStreak: number
  catalog: VehicleBrand[]
  colors: CarColor[]
}
```

### 8.2 claimDailyCheckIn

用途：

- 每日签到发金币。
- 使用 `checkin:{openid}:{dateKey}` 防重复领取。

返回：

```ts
{
  accepted: boolean
  amount: number
  coinBalance: number
  checkInStreak: number
  alreadyClaimed?: boolean
}
```

### 8.3 purchaseVehicle

用途：

- 兑换车辆。
- 校验金币余额、是否已拥有、是否满足逐级解锁条件。
- 扣金币并写 `coin_ledger`。

请求：

```ts
{
  vehicleId: string
}
```

返回：

```ts
{
  accepted: boolean
  coinBalance: number
  ownedVehicleIds: string[]
  reason?: 'not_enough_coins' | 'already_owned' | 'previous_tier_required'
}
```

### 8.4 equipVehicle

用途：

- 装备已拥有车辆。
- 保存颜色选择。

请求：

```ts
{
  vehicleId: string
  colorId?: string
}
```

返回：

```ts
{
  accepted: boolean
  equippedVehicleId: string
  selectedColorId: string
}
```

### 8.5 submitScore 扩展

现有 `submitScore` 需要增加：

1. 读取 `runs` 中的车辆快照。
2. 按车辆倍率计算动态反作弊最短时间。
3. 成绩有效时发放比赛金币。
4. 若存在 `groupIdHash`，更新 `group_daily_scores`。
5. 返回本局金币奖励和余额。

返回扩展：

```ts
{
  accepted: boolean
  suspicious: boolean
  runReward?: {
    amount: number
    coinBalance: number
    capped: boolean
  }
}
```

### 8.6 claimGroupRankReward

用途：

- 领取当前群当日排行金币。
- 计算当日群有效参赛人数。
- 计算当前玩家排名。
- 按人数规则计算可领奖励。
- 已领取过低档奖励时补发差额。

请求：

```ts
{
  groupIdHash: string
}
```

返回：

```ts
{
  accepted: boolean
  amount: number
  coinBalance: number
  rank?: number
  participantCount?: number
  reason?:
    | 'missing_group'
    | 'not_ranked'
    | 'not_finished'
    | 'rank_not_rewarded'
    | 'already_claimed'
}
```

### 8.7 getGroupRank 扩展

现有 `getGroupRank` 排序需要调整为：

- 优先通关。
- 通关按 `rankScoreMs = elapsedMs + reviveUsed * 10000` 排序。
- 返回 `participantCount`、`rewardRanks`、`myRank`、`myRewardClaimableAmount`。

开放数据域仍可继续展示微信群同玩榜；主域可以通过云函数拿到奖励状态，用于显示“可领取群榜奖励”。

## 9. 客户端实现点

### 9.1 配置

在 `src/core/config/gameConfig.ts` 增加：

```ts
vehicleBrands: VehicleBrand[]
carColors: CarColor[]
economy: {
  revivePenaltyMsForRank: 10000
  runRewardDailyLimit: 20
  runRewardDailyCoinCap: 1800
}
```

### 9.2 类型

在 `src/game/types.ts` 增加：

```ts
type VehicleBrand = {
  id: string
  tier: number
  name: string
  badgeText: string
  speedMultiplier: number
  unlockCost: number
}

type CarColor = {
  id: string
  name: string
  hex: string
}

type PlayerProfile = {
  coinBalance: number
  ownedVehicleIds: string[]
  equippedVehicleId: string
  selectedColorId: string
  canCheckInToday: boolean
  checkInStreak: number
}
```

### 9.3 场景模式

`SceneMode` 增加：

```ts
'profile'
```

或命名为：

```ts
'garage'
```

推荐使用 `profile`，因为页面未来还可能放签到、金币流水、成就等内容，不只是车库。

### 9.4 游戏速度接入

`currentPlayerSpeed()` 从当前装备车辆读取倍率：

- `slow`：返回当前阶段 NPC 最小速度。
- `cruise`：返回基础巡航速度乘车辆倍率。
- `boost`：返回当前加速速度，当前加速速度的上限为阶段最高速度乘车辆倍率。

`updateBoost()` 的 `maxBoostSpeed` 使用车辆倍率后的上限。

### 9.5 玩家车绘制

`drawPlayer()` 增加：

- 使用 `selectedColorId` 替换当前固定玩家车颜色。
- 在车头或车顶绘制品牌徽章。
- 徽章首版使用文字绘制，后续支持图片资源。

### 9.6 我的页面绘制

新增：

- `drawProfilePanel()`
- `drawVehiclePreview()`
- `drawColorPicker()`
- `drawVehicleList()`
- `handleProfileAction()`

按钮：

- 返回
- 签到
- 颜色
- 兑换
- 使用

### 9.7 WechatAdapter 扩展

新增方法：

```ts
getProfile(): Promise<PlayerProfilePayload | null>
claimDailyCheckIn(): Promise<CheckInResult | null>
purchaseVehicle(vehicleId: string): Promise<PurchaseVehicleResult | null>
equipVehicle(vehicleId: string, colorId?: string): Promise<EquipVehicleResult | null>
claimGroupRankReward(groupIdHash: string): Promise<GroupRewardResult | null>
```

## 10. 反作弊与一致性

### 10.1 车辆参数以云端为准

- `startRun` 时云端读取玩家当前装备车辆，写入 run 快照。
- 客户端可以本地显示车辆，但成绩风控和奖励发放只相信 run 快照。
- `submitScore` 不接受客户端直接传入的 `speedMultiplier`。

### 10.2 金币幂等

所有金币变更都先检查 `uniqueKey` 是否已存在：

- 已存在：直接返回已发放/已扣减结果。
- 不存在：执行余额变更并写流水。

### 10.3 动态最短时间

现有固定最短通关时间需要改为动态计算：

```ts
theoreticalFastestMs = stageDistances.reduce((sum, distance, index) => {
  const maxSpeed = stageDifficulty[index].maxBoostSpeed * speedMultiplier
  return sum + (distance / maxSpeed) * 1000
}, 0)

minAllowedMs = Math.max(45000, theoreticalFastestMs * 0.78 - 6000)
```

说明：

- 这里给 22% 容错并额外扣除6秒，是因为弹跳前进、阶段速度切换和未来调参会让理论值有误差。
- 该阈值只用于识别极端异常，不应该卡正常高手成绩。

## 11. 实施顺序

推荐按以下顺序实现，风险最小：

1. 增加车辆品牌、颜色和金币配置。
2. 增加云端玩家档案字段与 `getProfile`。
3. 增加“我的”页面，只展示默认五菱宏光和颜色切换。
4. 接入车辆颜色和车标绘制。
5. 接入车辆速度倍率。
6. 增加签到云函数和 UI。
7. 增加兑换、装备云函数和 UI。
8. 扩展 `startRun` 和 `submitScore`，让比赛奖励和车辆快照闭环。
9. 增加 `group_daily_scores` 和群榜奖励领取。
10. 调整开放数据域/云函数群榜排序，显示复活次数与综合成绩。

## 12. 验收标准

### 12.1 我的页面

- 新玩家默认拥有五菱宏光。
- 可以切换车辆颜色，重启后颜色仍保留。
- 未拥有车辆不能装备。
- 金币足够时可以兑换下一层车辆。
- 兑换后可以装备并在游戏中看到对应颜色和徽章。

### 12.2 速度加成

- 高阶车辆巡航速度和加速上限明显高于五菱宏光。
- 长按减速时仍等于当前阶段 NPC 最小速度，避免因为品牌加成导致追尾。
- 成绩提交记录车辆快照。

### 12.3 金币

- 每日签到一天只能领取一次。
- 每个 runId 只能领取一次比赛奖励。
- 达到每日比赛奖励上限后不再发比赛金币。
- 金币不足时不能兑换车辆。
- 金币流水能追溯每次增减。

### 12.4 群榜奖励

- 当日群有效参赛人数小于等于5时，只奖励第1名。
- 当日群有效参赛人数大于5时，奖励第1、2、3名。
- 排名使用 `用时 + 复活次数 * 10秒`。
- 同一天同一群同一玩家重复领取不会重复发金币。
- 领取后名次提升时可以补发差额。

## 13. 需要确认的产品点

本文档推荐的默认方案如下：

- 车辆按层级逐级解锁。
- 颜色首版免费开放。
- 车标首版使用文字/抽象徽章，授权后再换真实 Logo。
- 群榜人数按当日有效参赛人数计算。
- 群榜奖励按日领取，支持名次提升补差额。
- 复活惩罚按每次10秒计入群榜综合成绩。

如果以上口径确认无误，即可进入编码实现。

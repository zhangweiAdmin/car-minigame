# 竞速小汽车实施方案

## 1. 项目目标

基于 `business.md` 中的产品定义，先交付一个可运行、可调参、可上线微信小游戏的 MVP 版本。MVP 目标是验证核心乐趣闭环：

开始游戏 -> 变道/控速/弹跳 -> 躲避车流 -> 阶段推进 -> 碰撞复活 -> 限时冲线 -> 结算成绩

## 2. 实施原则

1. 优先完成单局玩法闭环，再接入微信分享、广告、排行榜。
2. 核心逻辑与微信 API 解耦，保证游戏规则代码可测试、可调参。
3. 所有关键数值可配置，避免后期只能通过改代码调手感。
4. UI 层与游戏逻辑分离，保证后续美术替换和平台迁移成本可控。

## 3. 技术方案

### 3.1 推荐技术栈

- 目标平台：微信小游戏
- 语言：TypeScript 编译到微信小游戏 JavaScript
- 渲染：微信小游戏 Canvas 2D
- UI：Canvas 内绘制游戏 HUD + 微信原生弹窗/按钮能力辅助
- 后端：微信云开发 CloudBase 云函数（腾讯云函数）+ 云数据库
- 本地持久化：`wx.setStorageSync`
- 云端持久化：云函数写入云数据库，排行榜公开展示使用开放数据域

### 3.2 选择原因

- 玩法是俯视角 2D 车道游戏，Canvas 2D 足够支撑，体量轻，适合小游戏包体控制。
- 原生微信小游戏工程更贴近最终上线环境，方便处理开放数据域、云函数和分享入口。
- TypeScript 仍用于提升状态机、车辆系统和云函数接口的可维护性。

## 4. MVP 范围

### 4.1 本阶段必须完成

- 7 车道滚动公路
- 玩家车辆初始位于中间车道
- 左变道 / 右变道
- 加速 / 减速（支持按住持续生效）
- 敌车随机生成、分车道运行、同车道防追尾
- 三阶段进度推进
- 弹跳技能解锁与次数管理（3 次 -> 5 次）
- 碰撞检测
- 3 条总生命，最多免费复活 2 次
- 240 秒计时
- 终局结算页
- 本地最好成绩和局内状态保存

### 4.2 本阶段接入微信能力

- 微信分享卡片
- 微信群入口识别
- 微信开放数据域群同玩排行榜
- 微信云开发云函数成绩提交
- 云数据库群赛成绩存档

### 4.3 本阶段只预留接口，不强行实装

- 激励视频复活
- 皮肤商城
- 我的页面、车辆品牌、金币兑换与群榜金币奖励。完整落地方案见 [vehicle-customization-economy-plan.md](/Users/zhangwei/workspace/codex/car-minigame/docs/vehicle-customization-economy-plan.md)。

### 4.4 下一阶段扩展：我的页面与车辆经济

确认进入下一阶段后，推荐增加：

- “我的”页面：金币余额、每日签到、当前车辆预览、颜色选择、品牌车库。
- 10层车辆品牌：五菱宏光、比亚迪、大众、领克、凯迪拉克、奥迪、宝马、奔驰、保时捷、布加迪。
- 车辆速度倍率：只影响巡航、加速初始速度和阶段最高加速速度，不影响减速下限。
- 金币云端钱包：每日签到、比赛完成奖励、群榜排名奖励、车辆兑换扣款都通过云函数幂等处理。
- 群榜奖励：按当日群榜有效参赛人数判断，小于等于5人只奖励第1名，大于5人奖励前3名；排名使用“用时 + 复活次数 * 10秒”。
- 合规口径：真实车标需品牌授权；首版使用文字或抽象徽章，后续可替换为授权 Logo 资源。

## 5. 核心玩法拆解

### 5.1 世界模型

- 游戏为纵向前进的伪俯视赛道。
- 玩家车视觉上固定在屏幕下方 65% 附近。
- 公路、标线、敌车根据相对速度向下滚动，制造前进感。
- 车道总数固定 7 条，玩家仅能处于离散车道中心线上。

### 5.2 玩家控制

- 左右变道：每次移动 1 条车道，执行时有 120ms 到 180ms 的平滑横移。
- 加速：按住后进入加速状态，松开恢复巡航速度。
- 减速：按住后进入减速状态，松开恢复巡航速度。
- 弹跳：仅在剩余次数大于 0 且不处于跳跃冷却时可用。

### 5.3 阶段系统

阶段配置建议抽象为数组：

```ts
[
  { id: 1, distance: 10000, jumpUnlock: 0, jumpResetTo: 0 },
  { id: 2, distance: 10000, jumpUnlock: 3, jumpResetTo: 3 },
  { id: 3, distance: 10000, jumpUnlock: 0, jumpResetTo: 5 },
]
```

运行时规则：

- 阶段 1 不可使用弹跳。
- 路面上显示横向白色目的地线和阶段目的地标识。
- 冲过阶段 1 终点后暂停游戏并弹窗，点击继续后弹跳次数设置为 3。
- 冲过阶段 2 终点后暂停游戏并弹窗，点击继续后弹跳次数重置为 5。
- 阶段切换不再清理附近车辆，避免画面突兀消失。

### 5.4 敌车系统

敌车包含以下属性：

- `lane`
- `worldY`
- `speed`
- `colorVariant`
- `length`
- `width`
- `active`

生成规则：

1. 按生成节拍检查是否需要刷车。
2. 随机选择目标车道。
3. 检查该车道前方最近一辆车与生成点的安全距离。
4. 若不安全，则换车道或延迟本次生成。
5. 同车道车辆运行中若距离过近，后车主动减速，避免追尾。

#### 5.4.1 阶段难度曲线

难度递增通过阶段配置驱动，避免把参数散落在生成、速度和碰撞逻辑里。编码时建议增加 `stageDifficulty` 配置，并通过当前 `run.stageIndex` 读取当前阶段参数。

```ts
type StageDifficultyConfig = {
  id: 1 | 2 | 3
  name: string
  maxBoostSpeed: number
  enemySpeed: { min: number; max: number }
  spawnMs: { min: number; max: number }
  safeDistanceUnits: number
  slowBlockerChance: number
  fastCarChance: number
  blendDistanceUnits: number
}

const stageDifficulty: StageDifficultyConfig[] = [
  {
    id: 1,
    name: '普通驾驶',
    maxBoostSpeed: 220,
    enemySpeed: { min: 42, max: 96 },
    spawnMs: { min: 650, max: 1050 },
    safeDistanceUnits: 220,
    slowBlockerChance: 0.12,
    fastCarChance: 0.08,
    blendDistanceUnits: 0,
  },
  {
    id: 2,
    name: '高速适应',
    maxBoostSpeed: 280,
    enemySpeed: { min: 62, max: 175 },
    spawnMs: { min: 440, max: 740 },
    safeDistanceUnits: 175,
    slowBlockerChance: 0.22,
    fastCarChance: 0.2,
    blendDistanceUnits: 600,
  },
  {
    id: 3,
    name: '极速冲刺',
    maxBoostSpeed: 360,
    enemySpeed: { min: 90, max: 300 },
    spawnMs: { min: 240, max: 420 },
    safeDistanceUnits: 120,
    slowBlockerChance: 0.38,
    fastCarChance: 0.36,
    blendDistanceUnits: 600,
  },
]
```

落地规则：

1. `randomEnemySpeed()` 改为读取当前阶段 `enemySpeed`，并用 `slowBlockerChance` / `fastCarChance` 微调慢车和快车出现概率。
2. `nextSpawnMs` 改为读取当前阶段 `spawnMs`，阶段越高刷车越频繁。
3. `resolveTrafficSpacing()` 和生成安全检查改为读取当前阶段 `safeDistanceUnits`。
4. `maxBoostSpeed` 按阶段读取，阶段二提升到280，阶段三提升到360。
5. `spawnVehicle()` 不再保留固定空车道，7条车道都允许生成NPC；只保留同车道安全距离检查。
6. 初始车流按7条车道生成，保证每条车道都有NPC车辆参与画面节奏。
7. 阶段切换不立即重置已有车辆速度；新参数只影响后续刷车。阶段2、3可在前 `blendDistanceUnits` 内线性过渡到新参数，避免难度突变。

这套方案不改变总里程、计时、排行榜成绩、生命和碰撞规则，只改变局内车流生成与调度。

### 5.5 碰撞与复活

- 碰撞盒采用 AABB。
- 玩家处于弹跳窗口时暂停车辆碰撞判定，确保视觉上能完整越过前车；落地后立即恢复碰撞。
- 碰撞后暂停主循环，弹出复活弹窗。
- 总生命数为 3，初始可免费复活 2 次。
- 复活后推荐回退到最近安全进度点，而不是整段起点。

推荐安全复活策略：

- 记录最近一次安全快照（每 80 米或每 2 秒刷新一次）。
- 复活时回滚到该安全快照。
- 清空玩家前后 250 像素范围内敌车。
- 恢复 1 秒保护时间，避免复活贴脸再撞。

### 5.6 计时与结算

- 局内总时长上限 240 秒。
- 完成终点时按实际时间结算。
- 超时则强制结算为失败，成绩记为 240 秒。
- 结果页展示：是否通关、总用时、最高阶段、剩余复活、最好成绩。

## 6. 系统架构

### 6.1 目录建议

```text
src/
  core/
    config/
    engine/
    math/
  game/
    entities/
    systems/
    scenes/
    state/
  platform/
    wechat/
  ui/
    hud/
    panels/
  assets/
open-data/
  index.js
cloudfunctions/
  login/
  startRun/
  submitScore/
  resolveGroup/
  getGroupRank/
```

### 6.2 模块职责

- `GameEngine`：统一驱动 update / render / pause / resume。
- `GameState`：管理阶段、时间、距离、复活、技能次数、结算状态。
- `PlayerController`：接收输入并驱动车辆状态。
- `LaneTrafficSystem`：负责敌车生成、回收、防追尾和速度调节。
- `CollisionSystem`：处理玩家与敌车碰撞。
- `ProgressSystem`：处理里程推进、阶段切换、终点判断。
- `UIBinder`：把游戏状态映射到 HUD、弹窗和按钮状态。
- `WechatAdapter`：封装存储、分享、开放数据域、云函数调用和广告接口。

## 7. 数据结构设计

### 7.1 玩家状态

```ts
type PlayerState = {
  laneIndex: number
  x: number
  y: number
  speed: number
  speedMode: 'slow' | 'cruise' | 'boost'
  isJumping: boolean
  jumpCharges: number
  reviveCountLeft: number
  reviveUsed: number
  crashCount: number
  invincibleMs: number
}
```

### 7.2 局内状态

```ts
type RunState = {
  elapsedMs: number
  totalDistance: number
  stageIndex: number
  stageDistance: number
  isPaused: boolean
  isGameOver: boolean
  result: 'win' | 'timeout' | 'crash' | null
}
```

### 7.3 平台适配接口

```ts
type WechatAdapter = {
  save(data: unknown): void
  load<T>(): T | null
  shareResult(payload: SharePayload): Promise<void>
  showRewardedRevive(): Promise<boolean>
  submitScore(payload: ScorePayload): Promise<void>
  resolveGroup(): Promise<GroupContext | null>
  showGroupRank(group: GroupContext): void
}
```

## 8. 数值建议

以下数值先作为首版调参起点：

- 减速速度：42 进度单位/秒，与 NPC 最小速度一致，确保长按减速时不再追尾前车
- 巡航速度：88 进度单位/秒
- 加速速度：132 进度单位/秒
- 长按加速会持续累积速度，最高 220 进度单位/秒
- 视觉速度倍率：1.55，仅增强路面和背景滚动速度，不影响里程、阶段和排行榜成绩
- NPC 车辆速度、刷车节拍、安全距离以阶段难度配置为准
- 阶段难度：阶段1 最高速度220 / NPC 42-96 / 650-1050ms / 安全距离220；阶段2 最高速度280 / NPC 62-175 / 440-740ms / 安全距离175；阶段3 最高速度360 / NPC 90-300 / 240-420ms / 安全距离120
- 变道时间：150ms
- 弹跳总时长：720ms
- 弹跳视觉高度：104px
- 弹跳越车辅助：仅前方 180 进度单位内有车时触发，落点越过前车 105 进度单位
- 阶段难度实现前，当前全局 42-118 / 450-900ms / 安全距离190 可作为兼容回退值；实现后不再作为主配置
- 碰撞盒：绘制车身与实际碰撞盒分离，玩家普通宽度 78%，变道宽度 64%，敌车宽度 82%，纵向判定约 86%-88%
- 碰撞复活保护：1000ms

说明：

- 这些数值的目标不是拟真，而是先建立“可躲、可追、可反应”的节奏。
- 240 秒上限匹配 30000 米总路程，熟练玩家可通过持续加速把成绩明显压缩。
- 后续应基于试玩数据单独做一轮手感调优。

## 9. 开发顺序

### 9.1 第一阶段：跑通基础引擎

- 初始化项目
- 搭建 Canvas 渲染循环
- 搭建 Canvas HUD 与触控层
- 跑通 7 车道布局与滚动背景

### 9.2 第二阶段：完成单局闭环

- 玩家变道、控速
- 敌车生成与对象池
- 碰撞检测
- 计时、里程与终点判定
- 结算页

### 9.3 第三阶段：补齐玩法特性

- 三阶段切换
- 弹跳技能
- 复活流程
- 存档恢复

### 9.4 第四阶段：接入微信云能力

- 微信分享入口
- `wx.getGroupEnterInfo` 群入口识别
- 云函数提交成绩
- 开放数据域排行榜绘制
- 激励视频占位

## 10. 验收标准

### 10.1 可玩性验收

- 单手可以稳定完成左/右变道与控速操作
- 同车道敌车不会出现明显追尾
- 阶段切换提示清晰
- 弹跳可感知且不会误伤碰撞判断
- 复活后不会连续贴脸撞车

### 10.2 技术验收

- 主循环稳定，无明显卡顿
- 不同手机屏幕尺寸下布局不破坏
- 重新进入小游戏后可恢复存档或最好成绩
- 逻辑代码与平台代码分层明确

## 11. 非功能要求

- 移动端优先，竖屏体验优先
- 兼容微信开发者工具和真机调试
- 代码中所有关键数值集中在配置文件
- 不把微信 API 直接写死在游戏逻辑层

## 12. 本方案结论

当前需求完全可以先以“微信小游戏原生 Canvas + 微信云开发”的方式落地。核心难点不在渲染，而在于：

- 车流生成的稳定性
- 三阶段节奏是否合理
- 移动端按压控件的手感
- 复活点策略是否足够友好

只要先按 MVP 范围控制住范围，这款小游戏适合立即开工。

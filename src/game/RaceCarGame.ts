import { GAME_CONFIG } from '../core/config/gameConfig'
import {
  clamp,
  easeOutCubic,
  formatResultTime,
  formatTime,
  intersects,
  lerp,
  randomBetween,
  type Rect,
} from '../core/math'
import { WechatAdapter } from '../platform/wechat/WechatAdapter'
import type {
  BestScore,
  Button,
  ButtonId,
  PlayerState,
  RunResult,
  RunState,
  SafeSnapshot,
  SceneMode,
  SpeedMode,
  Vehicle,
} from './types'

type Layout = {
  width: number
  height: number
  dpr: number
  safeTop: number
  safeBottom: number
  hudTop: number
  controlsTop: number
  roadX: number
  roadY: number
  roadWidth: number
  roadHeight: number
  laneWidth: number
  playerY: number
}

const INITIAL_LAYOUT: Layout = {
  width: 390,
  height: 844,
  dpr: 1,
  safeTop: 12,
  safeBottom: 0,
  hudTop: 12,
  controlsTop: 660,
  roadX: 24,
  roadY: 0,
  roadWidth: 342,
  roadHeight: 844,
  laneWidth: 48,
  playerY: 540,
}

export class RaceCarGame {
  private readonly canvas: WechatMinigame.Canvas
  private readonly ctx: CanvasRenderingContext2D
  private readonly adapter: WechatAdapter
  private readonly buttons = new Map<ButtonId, Button>()

  private layout: Layout = INITIAL_LAYOUT
  private mode: SceneMode = 'menu'
  private player: PlayerState
  private run: RunState
  private vehicles: Vehicle[] = []
  private bestScore: BestScore | null = null
  private safeSnapshot: SafeSnapshot | null = null
  private activeHold: SpeedMode | null = null
  private activeHoldTouchId: number | null = null
  private lastFrameMs = 0
  private nextVehicleId = 1
  private spawnTimerMs = 0
  private nextSpawnMs = 650
  private roadOffset = 0
  private noticeText = ''
  private noticeTimerMs = 0
  private stageBannerTitle = ''
  private stageBannerSubtitle = ''
  private stageBannerTimerMs = 0
  private pendingStageIndex: number | null = null
  private pendingJumpCharges = 0
  private pendingStageTitle = ''
  private pendingStageSubtitle = ''
  private flashMs = 0
  private shakeMs = 0
  private lastSnapshotDistance = 0
  private lastSnapshotMs = 0
  private rankOpened = false
  private rankReturnMode: SceneMode = 'menu'

  constructor() {
    if (typeof wx === 'undefined' || !wx) {
      throw new Error('RaceCarGame must run inside WeChat Mini Game runtime.')
    }

    this.canvas = wx.createCanvas()
    this.ctx = this.canvas.getContext('2d')
    this.adapter = new WechatAdapter(this.canvas)
    this.bestScore = this.adapter.loadBestScore()
    this.player = this.createInitialPlayer()
    this.run = this.createInitialRun()
    this.resize()
    this.bindTouchEvents()
  }

  start(): void {
    this.lastFrameMs = Date.now()
    this.loop(this.lastFrameMs)
  }

  private createInitialPlayer(): PlayerState {
    return {
      laneIndex: 3,
      x: this.laneCenterX(3),
      y: this.layout.playerY,
      speedMode: 'cruise',
      boostSpeed: GAME_CONFIG.speedUnitsPerSecond.boost,
      isJumping: false,
      jumpTimerMs: 0,
      jumpInvincibleMs: 0,
      jumpAdvanceRemaining: 0,
      jumpCharges: 0,
      jumpIgnoredVehicleId: null,
      reviveCountLeft: 3,
      invincibleMs: 0,
      laneChangeMs: 0,
    }
  }

  private createInitialRun(): RunState {
    return {
      elapsedMs: 0,
      totalDistance: 0,
      stageIndex: 0,
      stageDistance: 0,
      isPaused: false,
      isGameOver: false,
      result: null,
      runId: null,
      highestStageReached: 1,
    }
  }

  private bindTouchEvents(): void {
    wx?.onTouchStart((event) => {
      for (const touch of event.changedTouches) {
        this.handleTouchStart(touch.clientX, touch.clientY, this.touchId(touch))
      }
    })

    wx?.onTouchEnd((event) => {
      for (const touch of event.changedTouches) {
        this.releaseHoldButton(this.touchId(touch))
      }
    })

    wx?.onTouchCancel((event) => {
      for (const touch of event.changedTouches) {
        this.releaseHoldButton(this.touchId(touch))
      }
    })
  }

  private loop = (timestampMs: number): void => {
    const now = timestampMs || Date.now()
    const dtMs = clamp(now - this.lastFrameMs, 0, 48)
    this.lastFrameMs = now

    this.update(dtMs)
    this.render()

    const requestAnimationFrame =
      this.canvas.requestAnimationFrame?.bind(this.canvas) ??
      ((callback: (time: number) => void) => setTimeout(() => callback(Date.now()), 16))
    requestAnimationFrame(this.loop)
  }

  private resize(): void {
    const info = wx?.getSystemInfoSync()
    const dpr = info?.pixelRatio || 1
    const width = info?.windowWidth || 390
    const height = info?.windowHeight || 844
    const safeTop = Math.max(12, info?.safeArea?.top ?? info?.statusBarHeight ?? 12)
    const safeBottom = Math.max(0, height - (info?.safeArea?.bottom ?? height))
    const roadWidth = Math.min(width * 0.88, 430)
    const roadX = (width - roadWidth) / 2
    const controlsTop = Math.max(height - safeBottom - 190, height * 0.72)
    const playerY = Math.min(height * 0.66, controlsTop - 82)

    this.layout = {
      width,
      height,
      dpr,
      safeTop,
      safeBottom,
      hudTop: safeTop + 6,
      controlsTop,
      roadX,
      roadY: 0,
      roadWidth,
      roadHeight: height,
      laneWidth: roadWidth / GAME_CONFIG.lanes,
      playerY,
    }

    this.canvas.width = Math.floor(width * dpr)
    this.canvas.height = Math.floor(height * dpr)
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    this.player.y = playerY
    this.player.x = this.laneCenterX(this.player.laneIndex)
    this.vehicles = this.vehicles.map((vehicle) => ({
      ...vehicle,
      width: this.layout.laneWidth * GAME_CONFIG.enemyCar.widthRatio,
      height: GAME_CONFIG.enemyCar.height,
    }))
  }

  private update(dtMs: number): void {
    if (this.noticeTimerMs > 0) this.noticeTimerMs -= dtMs
    if (this.stageBannerTimerMs > 0) this.stageBannerTimerMs -= dtMs
    if (this.flashMs > 0) this.flashMs -= dtMs
    if (this.shakeMs > 0) this.shakeMs -= dtMs

    if (this.mode === 'playing') {
      this.updatePlaying(dtMs)
    } else if (this.mode === 'menu') {
      this.roadOffset += dtMs * 0.06
    }
  }

  private updatePlaying(dtMs: number): void {
    const dt = dtMs / 1000
    this.run.elapsedMs += dtMs
    this.roadOffset += this.currentPlayerSpeed() * dt * GAME_CONFIG.worldToPx
    this.player.invincibleMs = Math.max(0, this.player.invincibleMs - dtMs)

    this.updateBoost(dt)
    this.updateJump(dtMs)
    if (this.mode !== 'playing') return
    this.updateLaneChange(dtMs)
    this.updateProgress(dt)
    if (this.mode !== 'playing') return
    this.updateVehicles(dt, dtMs)
    this.updateSafeSnapshot()

    if (this.run.elapsedMs >= GAME_CONFIG.maxRunMs) {
      this.finishRun('timeout')
      return
    }

    this.checkCollision()
  }

  private updateProgress(dt: number): void {
    const distanceDelta = this.currentPlayerSpeed() * dt
    this.advanceRunDistance(distanceDelta)
  }

  private advanceRunDistance(distanceDelta: number, syncRoad = false): void {
    if (distanceDelta <= 0) return

    this.run.totalDistance += distanceDelta
    this.run.stageDistance += distanceDelta
    if (syncRoad) this.roadOffset += distanceDelta * GAME_CONFIG.worldToPx

    while (this.run.stageIndex < GAME_CONFIG.stageDistances.length) {
      const target = GAME_CONFIG.stageDistances[this.run.stageIndex]
      if (this.run.stageDistance < target) return

      this.run.stageDistance -= target

      if (this.run.stageIndex === GAME_CONFIG.stageDistances.length - 1) {
        this.run.stageDistance = target
        this.finishRun('win')
        return
      }

      this.prepareStageComplete(this.run.stageIndex + 1)
      return
    }
  }

  private updateBoost(dt: number): void {
    if (this.player.speedMode === 'boost') {
      this.player.boostSpeed = Math.min(
        GAME_CONFIG.maxBoostSpeed,
        this.player.boostSpeed + GAME_CONFIG.boostAccelerationPerSecond * dt,
      )
      return
    }

    this.player.boostSpeed = GAME_CONFIG.speedUnitsPerSecond.boost
  }

  private updateJump(dtMs: number): void {
    if (!this.player.isJumping) return

    const remainingMs = Math.max(1, this.player.jumpTimerMs)
    const consumedRatio = Math.min(1, dtMs / remainingMs)
    this.player.jumpTimerMs -= dtMs
    this.player.jumpInvincibleMs = Math.max(0, this.player.jumpInvincibleMs - dtMs)

    if (this.player.jumpAdvanceRemaining > 0) {
      const frameAdvance = Math.min(
        this.player.jumpAdvanceRemaining,
        this.player.jumpAdvanceRemaining * consumedRatio,
      )
      this.player.jumpAdvanceRemaining -= frameAdvance
      this.advanceRunDistance(frameAdvance, true)
      if (this.mode !== 'playing') return
    }

    if (this.player.jumpTimerMs <= 0) {
      this.endJump()
    }
  }

  private endJump(): void {
    this.player.isJumping = false
    this.player.jumpTimerMs = 0
    this.player.jumpInvincibleMs = 0
    this.player.jumpAdvanceRemaining = 0
    this.player.jumpIgnoredVehicleId = null
  }

  private updateLaneChange(dtMs: number): void {
    this.player.laneChangeMs = Math.max(0, this.player.laneChangeMs - dtMs)
    const targetX = this.laneCenterX(this.player.laneIndex)
    const amount = this.player.laneChangeMs > 0 ? 0.32 : 0.45
    this.player.x = Math.abs(this.player.x - targetX) < 0.5 ? targetX : lerp(this.player.x, targetX, amount)
  }

  private updateVehicles(dt: number, dtMs: number): void {
    this.spawnTimerMs += dtMs
    if (this.spawnTimerMs >= this.nextSpawnMs) {
      this.spawnTimerMs = 0
      this.nextSpawnMs = randomBetween(GAME_CONFIG.spawnMs.min, GAME_CONFIG.spawnMs.max)
      this.spawnVehicle()
    }

    for (const vehicle of this.vehicles) {
      vehicle.worldY += vehicle.speed * dt
    }

    this.resolveTrafficSpacing()

    this.vehicles = this.vehicles.filter((vehicle) => {
      const y = this.vehicleScreenY(vehicle)
      return y < this.layout.height + 180 && y > -260
    })
  }

  private resolveTrafficSpacing(): void {
    for (let lane = 0; lane < GAME_CONFIG.lanes; lane += 1) {
      const laneCars = this.vehicles
        .filter((vehicle) => vehicle.laneIndex === lane)
        .sort((a, b) => a.worldY - b.worldY)

      for (let index = 1; index < laneCars.length; index += 1) {
        const back = laneCars[index - 1]
        const front = laneCars[index]
        const distance = front.worldY - back.worldY
        if (distance < GAME_CONFIG.safeDistanceUnits && back.speed > front.speed) {
          back.speed = Math.max(GAME_CONFIG.enemySpeedUnitsPerSecond.min, front.speed - 3)
        }
      }
    }
  }

  private updateSafeSnapshot(): void {
    const distanceDelta = Math.abs(this.run.totalDistance - this.lastSnapshotDistance)
    const timeDelta = this.run.elapsedMs - this.lastSnapshotMs

    if (distanceDelta < GAME_CONFIG.safeSnapshotDistance && timeDelta < GAME_CONFIG.safeSnapshotMs) {
      return
    }

    this.safeSnapshot = {
      elapsedMs: this.run.elapsedMs,
      totalDistance: this.run.totalDistance,
      stageIndex: this.run.stageIndex,
      stageDistance: this.run.stageDistance,
      highestStageReached: this.run.highestStageReached,
    }
    this.lastSnapshotDistance = this.run.totalDistance
    this.lastSnapshotMs = this.run.elapsedMs
  }

  private spawnVehicle(): void {
    const spawnScreenY = randomBetween(-170, -70)
    const spawnWorldY = this.worldYFromScreenY(spawnScreenY)
    const lanes = Array.from({ length: GAME_CONFIG.lanes }, (_, index) => index).sort(() => Math.random() - 0.5)

    for (const laneIndex of lanes) {
      const safe = this.vehicles.every((vehicle) => {
        if (vehicle.laneIndex !== laneIndex) return true
        return Math.abs(vehicle.worldY - spawnWorldY) > GAME_CONFIG.safeDistanceUnits
      })

      if (!safe) continue

      this.vehicles.push({
        id: this.nextVehicleId,
        laneIndex,
        worldY: spawnWorldY,
        speed: this.randomEnemySpeed(),
        color: GAME_CONFIG.colors.enemy[this.nextVehicleId % GAME_CONFIG.colors.enemy.length],
        width: this.layout.laneWidth * GAME_CONFIG.enemyCar.widthRatio,
        height: GAME_CONFIG.enemyCar.height,
      })
      this.nextVehicleId += 1
      return
    }
  }

  private seedInitialTraffic(): void {
    const rows = 5
    const minY = -120
    const maxY = Math.max(80, this.player.y - 220)
    const spacing = (maxY - minY) / rows
    const lanes = Array.from({ length: GAME_CONFIG.lanes }, (_, index) => index).sort(() => Math.random() - 0.5)

    for (let row = 0; row < rows; row += 1) {
      const laneIndex = lanes[row]
      const screenY = minY + spacing * row + randomBetween(-18, 18)

      if (screenY > this.player.y - 230 && laneIndex === this.player.laneIndex) {
        continue
      }

      this.vehicles.push({
        id: this.nextVehicleId,
        laneIndex,
        worldY: this.worldYFromScreenY(screenY),
        speed: this.randomEnemySpeed(),
        color: GAME_CONFIG.colors.enemy[this.nextVehicleId % GAME_CONFIG.colors.enemy.length],
        width: this.layout.laneWidth * GAME_CONFIG.enemyCar.widthRatio,
        height: GAME_CONFIG.enemyCar.height,
      })
      this.nextVehicleId += 1
    }
  }

  private checkCollision(): void {
    if (this.player.invincibleMs > 0) return
    if (this.player.jumpInvincibleMs > 0) return

    const playerRect = this.playerCollisionRect()
    for (const vehicle of this.vehicles) {
      if (vehicle.id === this.player.jumpIgnoredVehicleId && this.player.jumpInvincibleMs > 0) {
        continue
      }

      if (intersects(playerRect, this.vehicleRect(vehicle))) {
        this.handleCrash()
        return
      }
    }
  }

  private handleCrash(): void {
    this.flashMs = 150
    this.shakeMs = 220
    this.releaseHoldButton()

    if (this.player.reviveCountLeft > 0) {
      this.mode = 'revive'
      this.showNotice('碰撞了！')
      return
    }

    this.finishRun('crash')
  }

  private prepareStageComplete(nextStageIndex: number): void {
    this.releaseHoldButton()
    this.endJump()
    this.mode = 'stageComplete'
    this.pendingStageIndex = nextStageIndex
    this.pendingJumpCharges = nextStageIndex === 1 ? 3 : 5
    this.pendingStageTitle = `阶段 ${nextStageIndex} 完成`
    this.pendingStageSubtitle = nextStageIndex === 1 ? '弹跳功能解锁 x3' : '弹跳次数重置 x5'
  }

  private continueStage(): void {
    if (this.pendingStageIndex === null) return

    this.run.stageIndex = this.pendingStageIndex
    this.run.highestStageReached = Math.max(this.run.highestStageReached, this.run.stageIndex + 1)
    this.player.jumpCharges = this.pendingJumpCharges
    this.player.invincibleMs = Math.max(this.player.invincibleMs, 1400)
    this.showStageBanner(this.pendingStageTitle, this.pendingStageSubtitle)
    this.pendingStageIndex = null
    this.pendingJumpCharges = 0
    this.pendingStageTitle = ''
    this.pendingStageSubtitle = ''
    this.mode = 'playing'
  }

  private revive(): void {
    if (this.player.reviveCountLeft <= 0) {
      this.finishRun('crash')
      return
    }

    this.player.reviveCountLeft -= 1
    if (this.safeSnapshot) {
      this.run.elapsedMs = this.safeSnapshot.elapsedMs
      this.run.totalDistance = this.safeSnapshot.totalDistance
      this.run.stageIndex = this.safeSnapshot.stageIndex
      this.run.stageDistance = this.safeSnapshot.stageDistance
      this.run.highestStageReached = this.safeSnapshot.highestStageReached
    } else {
      this.run.totalDistance = Math.max(0, this.run.totalDistance - 50)
      this.run.stageDistance = Math.max(0, this.run.stageDistance - 50)
    }

    this.player.invincibleMs = GAME_CONFIG.reviveInvincibleMs
    this.player.speedMode = 'cruise'
    this.endJump()
    this.clearDangerAroundPlayer()
    this.mode = 'playing'
    this.showNotice(`复活成功，还剩 ${this.player.reviveCountLeft} 次`)
  }

  private finishRun(result: RunResult): void {
    if (this.run.isGameOver) return

    this.releaseHoldButton()
    this.endJump()
    this.run.isGameOver = true
    this.run.result = result
    this.mode = 'result'

    const elapsedMs = result === 'timeout' ? GAME_CONFIG.maxRunMs : this.run.elapsedMs
    const finished = result === 'win'
    const score: BestScore = {
      bestTimeMs: elapsedMs,
      finished,
      stageReached: this.run.highestStageReached,
      updatedAt: Date.now(),
    }

    if (finished && (!this.bestScore?.finished || elapsedMs < this.bestScore.bestTimeMs)) {
      this.bestScore = score
      this.adapter.saveBestScore(score)
    } else if (!this.bestScore && !finished) {
      this.bestScore = score
      this.adapter.saveBestScore(score)
    }

    void this.adapter.submitScore({
      runId: this.run.runId,
      elapsedMs,
      bestTimeMs: this.bestScore?.bestTimeMs ?? elapsedMs,
      stageReached: this.run.highestStageReached,
      finished,
      reviveUsed: 3 - this.player.reviveCountLeft,
      result,
      groupIdHash: this.adapter.getGroupContext()?.groupIdHash,
    })
  }

  private async startRun(): Promise<void> {
    this.mode = 'playing'
    this.rankOpened = false
    this.player = this.createInitialPlayer()
    this.run = this.createInitialRun()
    this.vehicles = []
    this.safeSnapshot = null
    this.spawnTimerMs = 0
    this.nextSpawnMs = 420
    this.noticeText = ''
    this.noticeTimerMs = 0
    this.lastSnapshotDistance = 0
    this.lastSnapshotMs = 0
    this.showNotice('冲刺开始！')
    this.seedInitialTraffic()

    const runId = await this.adapter.startRun()
    if (this.mode === 'playing') {
      this.run.runId = runId
    }
  }

  private openRank(): void {
    this.rankReturnMode = this.mode
    this.mode = 'rank'
    this.rankOpened = true
    this.adapter.showGroupRank(this.layout.width, this.layout.height, this.layout.dpr)
  }

  private closeRank(): void {
    this.adapter.clearGroupRank()
    this.rankOpened = false
    this.mode = this.rankReturnMode === 'rank' ? 'menu' : this.rankReturnMode
  }

  private clearDangerAroundPlayer(): void {
    this.vehicles = this.vehicles.filter((vehicle) => {
      const y = this.vehicleScreenY(vehicle)
      return Math.abs(y - this.player.y) > 260
    })
  }

  private currentPlayerSpeed(): number {
    if (this.player.speedMode === 'boost') return this.player.boostSpeed
    return GAME_CONFIG.speedUnitsPerSecond[this.player.speedMode]
  }

  private laneCenterX(laneIndex: number): number {
    return this.layout.roadX + this.layout.laneWidth * (laneIndex + 0.5)
  }

  private vehicleScreenY(vehicle: Vehicle): number {
    return this.player.y - (vehicle.worldY - this.run.totalDistance) * GAME_CONFIG.worldToPx
  }

  private worldYFromScreenY(screenY: number): number {
    return this.run.totalDistance + (this.player.y - screenY) / GAME_CONFIG.worldToPx
  }

  private randomEnemySpeed(): number {
    return randomBetween(GAME_CONFIG.enemySpeedUnitsPerSecond.min, GAME_CONFIG.enemySpeedUnitsPerSecond.max)
  }

  private playerVisualRect(): Rect {
    const width = this.layout.laneWidth * GAME_CONFIG.playerCar.widthRatio
    const height = GAME_CONFIG.playerCar.height
    return {
      x: this.player.x - width / 2,
      y: this.player.y - height / 2,
      width,
      height,
    }
  }

  private playerCollisionRect(): Rect {
    const widthRatio = this.isLaneChanging()
      ? GAME_CONFIG.collision.playerLaneChangeWidthRatio
      : GAME_CONFIG.collision.playerWidthRatio
    return this.scaleRect(this.playerVisualRect(), widthRatio, GAME_CONFIG.collision.playerHeightRatio)
  }

  private vehicleVisualRect(vehicle: Vehicle): Rect {
    return {
      x: this.laneCenterX(vehicle.laneIndex) - vehicle.width / 2,
      y: this.vehicleScreenY(vehicle) - vehicle.height / 2,
      width: vehicle.width,
      height: vehicle.height,
    }
  }

  private vehicleRect(vehicle: Vehicle): Rect {
    return this.scaleRect(
      this.vehicleVisualRect(vehicle),
      GAME_CONFIG.collision.enemyWidthRatio,
      GAME_CONFIG.collision.enemyHeightRatio,
    )
  }

  private scaleRect(rect: Rect, widthRatio: number, heightRatio: number): Rect {
    const width = rect.width * widthRatio
    const height = rect.height * heightRatio
    return {
      x: rect.x + (rect.width - width) / 2,
      y: rect.y + (rect.height - height) / 2,
      width,
      height,
    }
  }

  private isLaneChanging(): boolean {
    return this.player.laneChangeMs > 0 || Math.abs(this.player.x - this.laneCenterX(this.player.laneIndex)) > 1
  }

  private moveLane(delta: -1 | 1): void {
    const nextLane = clamp(this.player.laneIndex + delta, 0, GAME_CONFIG.lanes - 1)
    if (nextLane === this.player.laneIndex) return
    this.player.laneIndex = nextLane
    this.player.laneChangeMs = GAME_CONFIG.laneChangeMs
  }

  private jump(): void {
    if (this.player.jumpCharges <= 0 || this.player.isJumping) return

    const nearest = this.vehicles
      .filter((vehicle) => vehicle.laneIndex === this.player.laneIndex && vehicle.worldY > this.run.totalDistance)
      .sort((a, b) => a.worldY - b.worldY)[0]

    this.player.jumpCharges -= 1
    this.player.isJumping = true
    this.player.jumpTimerMs = GAME_CONFIG.jumpDurationMs
    this.player.jumpInvincibleMs = GAME_CONFIG.jumpInvincibleMs
    this.player.jumpIgnoredVehicleId = nearest?.id ?? null

    if (nearest && nearest.worldY - this.run.totalDistance <= GAME_CONFIG.jumpAssistRangeUnits) {
      const targetDistance = nearest.worldY + GAME_CONFIG.jumpAdvanceUnits
      this.player.jumpAdvanceRemaining = Math.max(0, targetDistance - this.run.totalDistance)
      this.showNotice('弹跳越车！')
    } else {
      this.player.jumpAdvanceRemaining = 0
      this.showNotice('弹跳！')
    }
  }

  private handleTouchStart(x: number, y: number, touchId: number): void {
    const button = this.hitButton(x, y)
    if (!button || button.disabled) return

    switch (button.id) {
      case 'start':
      case 'restart':
        void this.startRun()
        break
      case 'help':
        this.mode = 'help'
        break
      case 'back':
      case 'menu':
        this.mode = 'menu'
        break
      case 'rank':
        this.openRank()
        break
      case 'closeRank':
        this.closeRank()
        break
      case 'pause':
        if (this.mode === 'playing') this.mode = 'paused'
        break
      case 'resume':
        if (this.mode === 'stageComplete') {
          this.continueStage()
        } else {
          this.mode = 'playing'
        }
        break
      case 'left':
        this.moveLane(-1)
        break
      case 'right':
        this.moveLane(1)
        break
      case 'jump':
        this.jump()
        break
      case 'slow':
        this.player.speedMode = 'slow'
        this.activeHold = 'slow'
        this.activeHoldTouchId = touchId
        break
      case 'boost':
        this.player.speedMode = 'boost'
        this.activeHold = 'boost'
        this.activeHoldTouchId = touchId
        break
      case 'revive':
        this.revive()
        break
      case 'endRun':
        this.finishRun('crash')
        break
      case 'share':
        void this.adapter.shareResult({
          title: this.shareTitle(),
          query: 'from=result',
        })
        break
    }
  }

  private releaseHoldButton(touchId?: number): void {
    if (!this.activeHold) return
    if (touchId !== undefined && this.activeHoldTouchId !== null && touchId !== this.activeHoldTouchId) return
    this.activeHold = null
    this.activeHoldTouchId = null
    this.player.speedMode = 'cruise'
  }

  private touchId(touch: WechatMinigame.Touch): number {
    return typeof touch.identifier === 'number' ? touch.identifier : 0
  }

  private hitButton(x: number, y: number): Button | null {
    for (const button of Array.from(this.buttons.values()).reverse()) {
      if (x >= button.x && x <= button.x + button.width && y >= button.y && y <= button.y + button.height) {
        return button
      }
    }
    return null
  }

  private showNotice(text: string): void {
    this.noticeText = text
    this.noticeTimerMs = 1600
  }

  private showStageBanner(title: string, subtitle: string): void {
    this.stageBannerTitle = title
    this.stageBannerSubtitle = subtitle
    this.stageBannerTimerMs = 1900
  }

  private render(): void {
    this.buttons.clear()
    this.drawBackground()

    const shakeX = this.shakeMs > 0 ? Math.sin(this.shakeMs * 0.14) * 4 : 0
    const shakeY = this.shakeMs > 0 ? Math.cos(this.shakeMs * 0.16) * 3 : 0
    this.ctx.save()
    this.ctx.translate(shakeX, shakeY)
    this.drawRoad()
    this.drawVehicles()
    if (this.mode !== 'menu' && this.mode !== 'help') this.drawPlayer()
    this.ctx.restore()

    if (this.mode === 'menu') this.drawMenu()
    if (this.mode === 'help') this.drawHelp()
    if (this.mode === 'playing') {
      this.drawHud()
      this.drawControls()
    }
    if (this.mode === 'paused') {
      this.drawHud()
      this.drawPausePanel()
    }
    if (this.mode === 'revive') {
      this.drawHud()
      this.drawRevivePanel()
    }
    if (this.mode === 'stageComplete') {
      this.drawHud()
      this.drawStageCompletePanel()
    }
    if (this.mode === 'result') this.drawResultPanel()
    if (this.mode === 'rank') this.drawRankPanel()

    this.drawNotice()
    this.drawStageBanner()
    this.drawFlash()
  }

  private drawBackground(): void {
    const { width, height } = this.layout
    const gradient = this.ctx.createLinearGradient(0, 0, 0, height)
    gradient.addColorStop(0, GAME_CONFIG.colors.bgTop)
    gradient.addColorStop(1, GAME_CONFIG.colors.bgBottom)
    this.ctx.fillStyle = gradient
    this.ctx.fillRect(0, 0, width, height)

    this.ctx.save()
    this.ctx.globalAlpha = 0.28
    for (let i = 0; i < 14; i += 1) {
      const x = ((i * 73 + this.roadOffset * 0.08) % (width + 120)) - 60
      const y = (i * 97) % height
      this.ctx.fillStyle = i % 2 === 0 ? '#4ec5ff' : '#ff9f43'
      this.roundRect(x, y, 44, 8, 4)
      this.ctx.fill()
    }
    this.ctx.restore()
  }

  private drawRoad(): void {
    const { roadX, roadWidth, height, laneWidth } = this.layout
    this.ctx.fillStyle = GAME_CONFIG.colors.road
    this.ctx.fillRect(roadX, 0, roadWidth, height)

    this.ctx.save()
    this.ctx.globalAlpha = 0.85
    this.ctx.fillStyle = GAME_CONFIG.colors.roadEdge
    this.ctx.fillRect(roadX - 4, 0, 4, height)
    this.ctx.fillRect(roadX + roadWidth, 0, 4, height)
    this.ctx.restore()

    const dashHeight = 38
    const gap = 34
    const cycle = dashHeight + gap
    const offset = this.roadOffset % cycle

    this.ctx.save()
    this.ctx.globalAlpha = 0.72
    this.ctx.fillStyle = GAME_CONFIG.colors.laneLine
    for (let lane = 1; lane < GAME_CONFIG.lanes; lane += 1) {
      const x = roadX + laneWidth * lane - 1
      for (let y = -cycle; y < height + cycle; y += cycle) {
        this.roundRect(x, y + offset, 2, dashHeight, 1)
        this.ctx.fill()
      }
    }
    this.ctx.restore()

    this.ctx.save()
    this.ctx.globalAlpha = 0.14
    this.ctx.fillStyle = '#ffffff'
    this.ctx.fillRect(roadX + roadWidth * 0.5 - 1, 0, 2, height)
    this.ctx.restore()

    this.drawStageGoalLine()
  }

  private drawStageGoalLine(): void {
    if (this.mode !== 'playing' && this.mode !== 'stageComplete') return
    if (this.run.stageIndex >= GAME_CONFIG.stageDistances.length) return

    const target = GAME_CONFIG.stageDistances[this.run.stageIndex]
    const distanceToGoal = target - this.run.stageDistance
    const y = this.player.y - distanceToGoal * GAME_CONFIG.worldToPx

    if (y < -120 || y > this.layout.height + 120) return

    const { roadX, roadWidth } = this.layout
    this.ctx.save()
    this.ctx.fillStyle = 'rgba(255, 255, 255, 0.92)'
    this.ctx.fillRect(roadX + 4, y - 5, roadWidth - 8, 10)
    this.ctx.fillStyle = 'rgba(9, 18, 31, 0.82)'
    this.roundRect(roadX + roadWidth / 2 - 72, y - 34, 144, 26, 6)
    this.ctx.fill()
    this.ctx.strokeStyle = 'rgba(255, 255, 255, 0.34)'
    this.ctx.stroke()
    this.ctx.fillStyle = '#f3fbff'
    this.ctx.font = '800 13px "Noto Sans SC", sans-serif'
    this.ctx.textAlign = 'center'
    const label = this.run.stageIndex === GAME_CONFIG.stageDistances.length - 1 ? '终点' : `阶段 ${this.run.stageIndex + 1} 目的地`
    this.ctx.fillText(label, roadX + roadWidth / 2, y - 16)
    this.ctx.restore()
  }

  private drawVehicles(): void {
    for (const vehicle of this.vehicles) {
      const rect = this.vehicleVisualRect(vehicle)
      if (rect.y > this.layout.height || rect.y + rect.height < -40) continue
      this.drawCar(rect.x, rect.y, rect.width, rect.height, vehicle.color, false, 0)
    }
  }

  private drawPlayer(): void {
    const rect = this.playerVisualRect()
    const jumpProgress = this.player.isJumping
      ? 1 - this.player.jumpTimerMs / GAME_CONFIG.jumpDurationMs
      : 0
    const jumpLift = Math.sin(clamp(jumpProgress, 0, 1) * Math.PI) * GAME_CONFIG.jumpLiftPx
    const scale = this.player.isJumping ? 1 + Math.sin(jumpProgress * Math.PI) * 0.1 : 1
    const alpha = this.player.invincibleMs > 0 && Math.floor(this.player.invincibleMs / 100) % 2 === 0 ? 0.58 : 1

    this.ctx.save()
    this.ctx.globalAlpha = alpha
    this.ctx.translate(rect.x + rect.width / 2, rect.y + rect.height / 2 - jumpLift)
    this.ctx.scale(scale, scale)
    this.drawCar(
      -rect.width / 2,
      -rect.height / 2,
      rect.width,
      rect.height,
      GAME_CONFIG.colors.playerCar,
      true,
      jumpLift,
    )
    this.ctx.restore()
  }

  private drawCar(
    x: number,
    y: number,
    width: number,
    height: number,
    color: string,
    isPlayer: boolean,
    lift: number,
  ): void {
    this.ctx.save()
    this.ctx.shadowColor = isPlayer ? 'rgba(39, 245, 209, 0.48)' : 'rgba(0, 0, 0, 0.36)'
    this.ctx.shadowBlur = isPlayer ? 18 : 8
    this.ctx.shadowOffsetY = isPlayer ? 10 + lift * 0.18 : 8

    this.ctx.fillStyle = 'rgba(0, 0, 0, 0.32)'
    this.roundRect(x + width * 0.12, y + height - 8, width * 0.76, 16, 8)
    this.ctx.fill()

    this.ctx.shadowBlur = isPlayer ? 12 : 4
    this.ctx.shadowOffsetY = 2
    this.ctx.fillStyle = color
    this.roundRect(x, y, width, height, Math.max(8, width * 0.18))
    this.ctx.fill()

    this.ctx.shadowBlur = 0
    this.ctx.fillStyle = isPlayer ? 'rgba(6, 17, 31, 0.7)' : 'rgba(6, 17, 31, 0.5)'
    this.roundRect(x + width * 0.18, y + height * 0.18, width * 0.64, height * 0.28, 7)
    this.ctx.fill()
    this.ctx.fillStyle = 'rgba(255, 255, 255, 0.42)'
    this.roundRect(x + width * 0.25, y + height * 0.24, width * 0.18, height * 0.08, 4)
    this.ctx.fill()

    this.ctx.fillStyle = 'rgba(255, 255, 255, 0.72)'
    this.roundRect(x + width * 0.14, y + 5, width * 0.22, 5, 3)
    this.roundRect(x + width * 0.64, y + 5, width * 0.22, 5, 3)
    this.ctx.fill()
    this.ctx.restore()
  }

  private drawHud(): void {
    const { width, hudTop } = this.layout
    this.drawButton({
      id: 'rank',
      x: 12,
      y: hudTop,
      width: 58,
      height: 42,
      label: '排行',
      variant: 'ghost',
    })
    this.drawButton({
      id: 'pause',
      x: width - 62,
      y: hudTop,
      width: 50,
      height: 42,
      label: '暂停',
      variant: 'ghost',
    })

    const centerX = width / 2
    const panelWidth = Math.min(width - 156, 230)
    this.ctx.fillStyle = GAME_CONFIG.colors.panel
    this.roundRect(centerX - panelWidth / 2, hudTop, panelWidth, 56, 8)
    this.ctx.fill()
    this.ctx.strokeStyle = GAME_CONFIG.colors.panelBorder
    this.ctx.stroke()

    this.ctx.fillStyle = GAME_CONFIG.colors.textMain
    this.ctx.font = '700 18px "Trebuchet MS", sans-serif'
    this.ctx.textAlign = 'center'
    this.ctx.fillText(formatTime(GAME_CONFIG.maxRunMs - this.run.elapsedMs), centerX, hudTop + 22)

    const progress = this.run.stageDistance / GAME_CONFIG.stageDistances[this.run.stageIndex]
    const barX = centerX - panelWidth / 2 + 14
    const barY = hudTop + 34
    const barW = panelWidth - 28
    this.ctx.fillStyle = 'rgba(255, 255, 255, 0.12)'
    this.roundRect(barX, barY, barW, 8, 4)
    this.ctx.fill()
    this.ctx.fillStyle = this.run.stageIndex === 2 ? GAME_CONFIG.colors.accent : GAME_CONFIG.colors.success
    this.roundRect(barX, barY, barW * clamp(progress, 0, 1), 8, 4)
    this.ctx.fill()

    this.ctx.fillStyle = GAME_CONFIG.colors.textSub
    this.ctx.font = '600 12px "Noto Sans SC", sans-serif'
    this.ctx.fillText(
      `阶段 ${this.run.stageIndex + 1}/3  ·  速度 ${Math.round(this.currentPlayerSpeed())}  ·  弹跳 ${this.player.jumpCharges}`,
      centerX,
      hudTop + 53,
    )
  }

  private drawControls(): void {
    const { width, controlsTop, safeBottom } = this.layout
    const margin = 14
    const gap = 12
    const sideWidth = Math.min(138, (width - margin * 2 - gap * 2) * 0.38)
    const middleWidth = width - margin * 2 - gap * 2 - sideWidth * 2
    const buttonHeight = clamp(width * 0.14, 54, 64)
    const row1 = controlsTop + 12
    const row2 = row1 + buttonHeight + 12
    const leftX = margin
    const middleX = leftX + sideWidth + gap
    const rightX = middleX + middleWidth + gap

    this.drawButton({
      id: 'left',
      x: leftX,
      y: row1,
      width: sideWidth,
      height: buttonHeight,
      label: '← 变道',
      variant: 'blue',
      disabled: this.player.laneIndex === 0,
    })
    this.drawButton({
      id: 'right',
      x: leftX,
      y: row2,
      width: sideWidth,
      height: buttonHeight,
      label: '变道 →',
      variant: 'blue',
      disabled: this.player.laneIndex === GAME_CONFIG.lanes - 1,
    })
    this.drawButton({
      id: 'jump',
      x: middleX,
      y: row1,
      width: middleWidth,
      height: buttonHeight * 2 + 12,
      label: `弹跳\n${this.player.jumpCharges}`,
      variant: 'gold',
      disabled: this.player.jumpCharges <= 0 || this.player.isJumping,
    })
    this.drawButton({
      id: 'boost',
      x: rightX,
      y: row1,
      width: sideWidth,
      height: buttonHeight,
      label: '加速',
      variant: 'orange',
    })
    this.drawButton({
      id: 'slow',
      x: rightX,
      y: row2,
      width: sideWidth,
      height: buttonHeight,
      label: '减速',
      variant: 'cyan',
    })

    this.ctx.fillStyle = 'rgba(6, 17, 31, 0.52)'
    this.ctx.fillRect(0, row2 + buttonHeight + 8, width, safeBottom + 16)
  }

  private drawStatusPill(x: number, y: number, width: number, height: number): void {
    const label =
      this.player.speedMode === 'boost'
        ? `加速 ${Math.round(this.player.boostSpeed)}`
        : this.player.speedMode === 'slow'
          ? '减速中'
          : '巡航'
    this.ctx.fillStyle = 'rgba(9, 18, 31, 0.62)'
    this.roundRect(x, y, width, height, 8)
    this.ctx.fill()
    this.ctx.strokeStyle = GAME_CONFIG.colors.panelBorder
    this.ctx.stroke()
    this.ctx.fillStyle = GAME_CONFIG.colors.textMain
    this.ctx.font = '700 16px "Noto Sans SC", sans-serif'
    this.ctx.textAlign = 'center'
    this.ctx.textBaseline = 'middle'
    this.ctx.fillText(label, x + width / 2, y + height / 2)
    this.ctx.textBaseline = 'alphabetic'
  }

  private drawMenu(): void {
    const { width, height, safeTop } = this.layout
    this.ctx.fillStyle = 'rgba(6, 17, 31, 0.22)'
    this.ctx.fillRect(0, 0, width, height)

    this.ctx.textAlign = 'center'
    this.ctx.fillStyle = GAME_CONFIG.colors.textMain
    this.ctx.font = '900 38px "Trebuchet MS", "Arial Black", sans-serif'
    this.ctx.fillText('竞速小汽车', width / 2, safeTop + 76)
    this.ctx.fillStyle = GAME_CONFIG.colors.textSub
    this.ctx.font = '600 15px "Noto Sans SC", sans-serif'
    this.ctx.fillText('3 万米三段冲刺，240 秒抵达终点', width / 2, safeTop + 104)

    const cardW = Math.min(width - 42, 320)
    const cardX = (width - cardW) / 2
    const cardY = safeTop + 132
    this.ctx.fillStyle = GAME_CONFIG.colors.panel
    this.roundRect(cardX, cardY, cardW, 132, 8)
    this.ctx.fill()
    this.ctx.strokeStyle = GAME_CONFIG.colors.panelBorder
    this.ctx.stroke()

    this.ctx.fillStyle = GAME_CONFIG.colors.textSub
    this.ctx.font = '600 13px "Noto Sans SC", sans-serif'
    this.ctx.fillText('最佳成绩', width / 2, cardY + 34)
    this.ctx.fillStyle = GAME_CONFIG.colors.skill
    this.ctx.font = '900 30px "Trebuchet MS", sans-serif'
    this.ctx.fillText(this.bestScore?.finished ? formatResultTime(this.bestScore.bestTimeMs) : '--', width / 2, cardY + 76)
    this.ctx.fillStyle = GAME_CONFIG.colors.textSub
    this.ctx.font = '600 12px "Noto Sans SC", sans-serif'
    this.ctx.fillText('阶段目标：10000m / 10000m / 10000m', width / 2, cardY + 106)

    const buttonY = height - this.layout.safeBottom - 192
    this.drawButton({
      id: 'start',
      x: 34,
      y: buttonY,
      width: width - 68,
      height: 62,
      label: '开始竞速',
      variant: 'success',
    })
    this.drawButton({
      id: 'rank',
      x: 34,
      y: buttonY + 76,
      width: (width - 78) / 2,
      height: 54,
      label: '群排行',
      variant: 'ghost',
    })
    this.drawButton({
      id: 'help',
      x: 44 + (width - 78) / 2,
      y: buttonY + 76,
      width: (width - 78) / 2,
      height: 54,
      label: '玩法',
      variant: 'ghost',
    })
  }

  private drawHelp(): void {
    this.drawOverlayPanel('玩法说明', [
      '左右变道躲开车流。',
      '长按加速超车，长按减速避让。',
      '阶段 1 结束解锁 3 次弹跳。',
      '阶段 2 结束弹跳重置为 5 次。',
      '碰撞后有 3 次免费复活。',
    ])
    this.drawButton({
      id: 'back',
      x: 36,
      y: this.layout.height - this.layout.safeBottom - 86,
      width: this.layout.width - 72,
      height: 56,
      label: '返回',
      variant: 'ghost',
    })
  }

  private drawPausePanel(): void {
    this.drawOverlayPanel('已暂停', ['休息一下，赛道不会跑掉。'])
    const y = this.layout.height / 2 + 48
    this.drawButton({
      id: 'resume',
      x: 36,
      y,
      width: this.layout.width - 72,
      height: 56,
      label: '继续',
      variant: 'success',
    })
    this.drawButton({
      id: 'restart',
      x: 36,
      y: y + 70,
      width: this.layout.width - 72,
      height: 54,
      label: '重新开始',
      variant: 'ghost',
    })
  }

  private drawRevivePanel(): void {
    this.drawOverlayPanel('碰撞了', [
      `还剩 ${this.player.reviveCountLeft} 次免费复活`,
      '复活后会回到最近安全位置。',
    ])
    const y = this.layout.height / 2 + 48
    this.drawButton({
      id: 'revive',
      x: 36,
      y,
      width: this.layout.width - 72,
      height: 56,
      label: '立即复活',
      variant: 'success',
    })
    this.drawButton({
      id: 'endRun',
      x: 36,
      y: y + 70,
      width: this.layout.width - 72,
      height: 54,
      label: '结束本局',
      variant: 'danger',
    })
  }

  private drawStageCompletePanel(): void {
    const title = this.pendingStageTitle || '阶段完成'
    const subtitle = this.pendingStageSubtitle || '继续冲刺'
    this.drawOverlayPanel(title, [
      subtitle,
      '点击继续后进入下一阶段。',
    ])

    const y = this.layout.height / 2 + 56
    this.drawButton({
      id: 'resume',
      x: 36,
      y,
      width: this.layout.width - 72,
      height: 58,
      label: '继续',
      variant: 'success',
    })
  }

  private drawResultPanel(): void {
    const result = this.run.result
    const finished = result === 'win'
    const title = finished ? '冲线成功' : result === 'timeout' ? '时间到' : '本局结束'
    const elapsedMs = result === 'timeout' ? GAME_CONFIG.maxRunMs : this.run.elapsedMs

    this.drawOverlayPanel(title, [
      `用时 ${formatResultTime(elapsedMs)}`,
      `最高阶段 ${this.run.highestStageReached}/3`,
      `复活使用 ${3 - this.player.reviveCountLeft} 次`,
      this.bestScore?.finished ? `最佳 ${formatResultTime(this.bestScore.bestTimeMs)}` : '还没有通关成绩',
    ])

    const y = this.layout.height / 2 + 72
    this.drawButton({
      id: 'restart',
      x: 34,
      y,
      width: this.layout.width - 68,
      height: 56,
      label: '再来一局',
      variant: 'success',
    })
    this.drawButton({
      id: 'share',
      x: 34,
      y: y + 70,
      width: (this.layout.width - 78) / 2,
      height: 52,
      label: '分享',
      variant: 'orange',
    })
    this.drawButton({
      id: 'rank',
      x: 44 + (this.layout.width - 78) / 2,
      y: y + 70,
      width: (this.layout.width - 78) / 2,
      height: 52,
      label: '群排行',
      variant: 'ghost',
    })
  }

  private drawRankPanel(): void {
    const sharedCanvas = this.adapter.getSharedCanvas()
    this.ctx.fillStyle = 'rgba(3, 9, 18, 0.76)'
    this.ctx.fillRect(0, 0, this.layout.width, this.layout.height)

    if (sharedCanvas && this.rankOpened) {
      try {
        this.ctx.drawImage(sharedCanvas as unknown as CanvasImageSource, 0, 0, this.layout.width, this.layout.height)
      } catch {
        this.drawOverlayPanel('群排行榜', ['排行榜正在加载。'])
      }
    } else {
      this.drawOverlayPanel('群排行榜', ['请从微信群分享卡片进入后查看群榜。'])
    }

    this.drawButton({
      id: 'closeRank',
      x: 28,
      y: this.layout.height - this.layout.safeBottom - 82,
      width: this.layout.width - 56,
      height: 54,
      label: '关闭',
      variant: 'ghost',
    })
  }

  private drawOverlayPanel(title: string, lines: string[]): void {
    const { width, height } = this.layout
    this.ctx.fillStyle = 'rgba(3, 9, 18, 0.52)'
    this.ctx.fillRect(0, 0, width, height)

    const panelW = Math.min(width - 44, 340)
    const panelH = Math.max(170, 96 + lines.length * 27)
    const x = (width - panelW) / 2
    const y = height / 2 - panelH / 2 - 24
    this.ctx.fillStyle = GAME_CONFIG.colors.panelStrong
    this.roundRect(x, y, panelW, panelH, 8)
    this.ctx.fill()
    this.ctx.strokeStyle = GAME_CONFIG.colors.panelBorder
    this.ctx.stroke()

    this.ctx.textAlign = 'center'
    this.ctx.fillStyle = GAME_CONFIG.colors.textMain
    this.ctx.font = '900 26px "Trebuchet MS", "Noto Sans SC", sans-serif'
    this.ctx.fillText(title, width / 2, y + 46)
    this.ctx.fillStyle = GAME_CONFIG.colors.textSub
    this.ctx.font = '600 15px "Noto Sans SC", sans-serif'
    lines.forEach((line, index) => {
      this.ctx.fillText(line, width / 2, y + 84 + index * 27)
    })
  }

  private drawNotice(): void {
    if (this.noticeTimerMs <= 0 || !this.noticeText) return

    const t = this.noticeTimerMs / 1600
    const alpha = clamp(t * 1.4, 0, 1)
    const scale = 0.96 + easeOutCubic(1 - t) * 0.04
    const y = this.layout.height * 0.34 - (1 - t) * 18
    const width = Math.min(this.layout.width - 44, 310)
    const x = (this.layout.width - width) / 2

    this.ctx.save()
    this.ctx.globalAlpha = alpha
    this.ctx.translate(this.layout.width / 2, y)
    this.ctx.scale(scale, scale)
    this.ctx.fillStyle = 'rgba(5, 12, 22, 0.82)'
    this.roundRect(-width / 2, -28, width, 56, 8)
    this.ctx.fill()
    this.ctx.strokeStyle = GAME_CONFIG.colors.panelBorder
    this.ctx.stroke()
    this.ctx.fillStyle = GAME_CONFIG.colors.textMain
    this.ctx.font = '800 18px "Noto Sans SC", sans-serif'
    this.ctx.textAlign = 'center'
    this.ctx.textBaseline = 'middle'
    this.ctx.fillText(this.noticeText, 0, 0)
    this.ctx.restore()
    this.ctx.textBaseline = 'alphabetic'
  }

  private drawStageBanner(): void {
    if (this.stageBannerTimerMs <= 0 || !this.stageBannerTitle) return

    const totalMs = 1900
    const progress = 1 - this.stageBannerTimerMs / totalMs
    const alpha = this.stageBannerTimerMs < 360 ? this.stageBannerTimerMs / 360 : 1
    const y = this.layout.height * 0.25 - Math.sin(progress * Math.PI) * 12
    const width = Math.min(this.layout.width - 36, 340)
    const x = (this.layout.width - width) / 2

    this.ctx.save()
    this.ctx.globalAlpha = clamp(alpha, 0, 1)
    this.ctx.fillStyle = 'rgba(9, 18, 31, 0.92)'
    this.roundRect(x, y, width, 96, 8)
    this.ctx.fill()
    this.ctx.strokeStyle = 'rgba(255, 217, 94, 0.72)'
    this.ctx.lineWidth = 2
    this.ctx.stroke()

    this.ctx.textAlign = 'center'
    this.ctx.fillStyle = GAME_CONFIG.colors.skill
    this.ctx.font = '900 25px "Trebuchet MS", "Noto Sans SC", sans-serif'
    this.ctx.fillText(this.stageBannerTitle, this.layout.width / 2, y + 39)
    this.ctx.fillStyle = GAME_CONFIG.colors.textMain
    this.ctx.font = '800 17px "Noto Sans SC", sans-serif'
    this.ctx.fillText(this.stageBannerSubtitle, this.layout.width / 2, y + 69)
    this.ctx.restore()
  }

  private drawFlash(): void {
    if (this.flashMs <= 0) return
    this.ctx.save()
    this.ctx.globalAlpha = clamp(this.flashMs / 150, 0, 1) * 0.35
    this.ctx.fillStyle = GAME_CONFIG.colors.danger
    this.ctx.fillRect(0, 0, this.layout.width, this.layout.height)
    this.ctx.restore()
  }

  private drawButton(button: Button): void {
    this.buttons.set(button.id, button)
    const palette = this.buttonPalette(button)
    this.ctx.save()
    this.ctx.globalAlpha = button.disabled ? 0.42 : 1
    this.ctx.fillStyle = palette.fill
    this.roundRect(button.x, button.y, button.width, button.height, 8)
    this.ctx.fill()
    this.ctx.strokeStyle = palette.stroke
    this.ctx.lineWidth = 1.5
    this.ctx.stroke()

    this.ctx.fillStyle = palette.text
    this.ctx.font = `800 ${button.width < 70 ? 13 : 16}px "Noto Sans SC", "Trebuchet MS", sans-serif`
    this.ctx.textAlign = 'center'
    this.ctx.textBaseline = 'middle'
    const lines = button.label.split('\n')
    const lineHeight = 18
    const firstLineY = button.y + button.height / 2 - ((lines.length - 1) * lineHeight) / 2
    lines.forEach((line, index) => {
      this.ctx.fillText(line, button.x + button.width / 2, firstLineY + index * lineHeight)
    })
    this.ctx.restore()
    this.ctx.textBaseline = 'alphabetic'
  }

  private buttonPalette(button: Button): { fill: string; stroke: string; text: string } {
    switch (button.variant) {
      case 'orange':
        return { fill: 'rgba(255, 159, 67, 0.88)', stroke: 'rgba(255, 232, 190, 0.54)', text: '#09121f' }
      case 'cyan':
        return { fill: 'rgba(39, 245, 209, 0.76)', stroke: 'rgba(222, 255, 249, 0.52)', text: '#06111f' }
      case 'gold':
        return { fill: 'rgba(255, 217, 94, 0.9)', stroke: 'rgba(255, 245, 190, 0.65)', text: '#111827' }
      case 'danger':
        return { fill: 'rgba(255, 77, 109, 0.82)', stroke: 'rgba(255, 210, 220, 0.45)', text: '#fff7fb' }
      case 'success':
        return { fill: 'rgba(83, 216, 106, 0.88)', stroke: 'rgba(218, 255, 224, 0.55)', text: '#06111f' }
      case 'ghost':
        return { fill: 'rgba(9, 18, 31, 0.68)', stroke: GAME_CONFIG.colors.panelBorder, text: GAME_CONFIG.colors.textMain }
      case 'blue':
      default:
        return { fill: 'rgba(78, 197, 255, 0.82)', stroke: 'rgba(210, 242, 255, 0.5)', text: '#06111f' }
    }
  }

  private roundRect(x: number, y: number, width: number, height: number, radius: number): void {
    const r = Math.min(radius, width / 2, height / 2)
    this.ctx.beginPath()
    this.ctx.moveTo(x + r, y)
    this.ctx.arcTo(x + width, y, x + width, y + height, r)
    this.ctx.arcTo(x + width, y + height, x, y + height, r)
    this.ctx.arcTo(x, y + height, x, y, r)
    this.ctx.arcTo(x, y, x + width, y, r)
    this.ctx.closePath()
  }

  private shareTitle(): string {
    const result = this.run.result === 'win' ? formatResultTime(this.run.elapsedMs) : `阶段 ${this.run.highestStageReached}`
    return `我在竞速小汽车跑到 ${result}，来挑战！`
  }
}

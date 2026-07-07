import { GAME_CONFIG } from '../core/config/gameConfig'
import {
  clamp,
  easeOutCubic,
  formatDistance,
  formatResultTime,
  formatTime,
  intersects,
  lerp,
  randomBetween,
  type Rect,
} from '../core/math'
import { AudioManager } from '../platform/wechat/AudioManager'
import { WechatAdapter } from '../platform/wechat/WechatAdapter'
import type {
  AbilityKind,
  BestScore,
  Button,
  ButtonId,
  CarColor,
  PlayerState,
  PlayerProfile,
  RunRewardResult,
  RunMode,
  RunResult,
  RunState,
  SafeSnapshot,
  SceneMode,
  SpeedMode,
  VehicleBrand,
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

type StageDifficultyConfig = (typeof GAME_CONFIG.stageDifficulty)[number]
type EffectiveStageDifficulty = Omit<
  StageDifficultyConfig,
  'enemySpeed' | 'spawnMs' | 'safeDistanceUnits' | 'maxBoostSpeed'
> & {
  enemySpeed: { min: number; max: number }
  spawnMs: { min: number; max: number }
  safeDistanceUnits: number
  maxBoostSpeed: number
}

type HelpSection = {
  title: string
  items: string[]
}

type RunRewardSettlementState =
  | 'idle'
  | 'pending'
  | 'settled'
  | 'rejected'
  | 'failed'
  | 'skipped'

type HelpRow = {
  kind: 'title' | 'item' | 'gap'
  text: string
  height: number
  indent: number
}

type NpcCarSprite = {
  canvas: WechatMinigame.Canvas
  logicalWidth: number
  logicalHeight: number
  padding: number
}

type VisualEffect = {
  x: number
  worldY: number
  radius: number
  durationMs: number
  remainingMs: number
  color: string
}

type HammerEffect = {
  startX: number
  startWorldY: number
  targetX: number
  targetWorldY: number
  durationMs: number
  remainingMs: number
}

type BulletEffect = {
  startX: number
  startWorldY: number
  targetX: number
  targetWorldY: number
  durationMs: number
  remainingMs: number
}

type CannonEffect = {
  startX: number
  startWorldY: number
  targetX: number
  targetWorldY: number
  durationMs: number
  remainingMs: number
}

const ROAD_OFFSET_WRAP_PX = 4096
const MAX_VISUAL_EFFECTS = 28
const MAX_HAMMER_EFFECTS = 6
const MAX_BULLET_EFFECTS = 8
const MAX_CANNON_EFFECTS = 4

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
  private readonly audio: AudioManager
  private readonly buttons: Button[] = []
  private readonly trafficLaneBuckets: Vehicle[][] = Array.from({ length: GAME_CONFIG.lanes }, () => [])
  private readonly npcCarSpriteCache = new Map<string, NpcCarSprite>()

  private layout: Layout = INITIAL_LAYOUT
  private mode: SceneMode = 'menu'
  private player: PlayerState
  private run: RunState
  private profile: PlayerProfile
  private vehicles: Vehicle[] = []
  private bestScore: BestScore | null = null
  private bestEndlessScore: BestScore | null = null
  private selectedRunMode: RunMode = 'race'
  private rankRunMode: RunMode = 'race'
  private previewVehicleId: string | null = null
  private safeSnapshot: SafeSnapshot | null = null
  private profileLoading: Promise<void> | null = null
  private profileLoaded = false
  private isStartingRun = false
  private lastRunReward: RunRewardResult | null = null
  private runRewardSettlement: RunRewardSettlementState = 'idle'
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
  private pendingAbilityCharges = 0
  private pendingStageTitle = ''
  private pendingStageSubtitle = ''
  private flashMs = 0
  private shakeMs = 0
  private lastSnapshotDistance = 0
  private lastSnapshotMs = 0
  private rankOpened = false
  private rankReturnMode: SceneMode = 'menu'
  private helpScrollY = 0
  private helpScrollMax = 0
  private helpScrollTouchId: number | null = null
  private helpScrollLastY = 0
  private visualEffects: VisualEffect[] = []
  private hammerEffects: HammerEffect[] = []
  private bulletEffects: BulletEffect[] = []
  private cannonEffects: CannonEffect[] = []
  private debugVehicleBrand: VehicleBrand | null = null
  private backgroundGradient: CanvasGradient | null = null
  private backgroundGradientHeight = 0

  constructor() {
    if (typeof wx === 'undefined' || !wx) {
      throw new Error('RaceCarGame must run inside WeChat Mini Game runtime.')
    }

    this.canvas = wx.createCanvas()
    this.ctx = this.canvas.getContext('2d')
    this.adapter = new WechatAdapter(this.canvas)
    this.audio = new AudioManager()
    this.bestScore = this.adapter.loadBestScore('race')
    this.bestEndlessScore = this.adapter.loadBestScore('endless')
    this.debugVehicleBrand = this.resolveDebugVehicleBrand()
    this.profile = this.createFallbackProfile()
    this.player = this.createInitialPlayer()
    this.run = this.createInitialRun()
    this.resize()
    this.bindTouchEvents()
    this.bindLifecycleEvents()
    void this.refreshProfile()
  }

  start(): void {
    this.lastFrameMs = Date.now()
    this.loop(this.lastFrameMs)
  }

  private createInitialPlayer(): PlayerState {
    const speedMultiplier = this.vehicleSpeedMultiplier()
    const brand = this.currentVehicleBrand()
    return {
      laneIndex: 3,
      x: this.laneCenterX(3),
      y: this.layout.playerY,
      speedMode: 'cruise',
      boostSpeed: GAME_CONFIG.speedUnitsPerSecond.boost * speedMultiplier,
      abilityType: brand.ability,
      abilityCharges: brand.abilityCharges,
      isAbilityActive: false,
      abilityTimerMs: 0,
      abilityInvincibleMs: 0,
      abilityAdvanceRemaining: 0,
      abilityIgnoredVehicleId: null,
      laserMs: 0,
      laserLaneIndex: 3,
      reviveCountLeft: GAME_CONFIG.totalLives - 1,
      reviveUsed: 0,
      crashCount: 0,
      invincibleMs: 0,
      laneChangeMs: 0,
    }
  }

  private createFallbackProfile(): PlayerProfile {
    return {
      coinBalance: 0,
      ownedVehicleIds: [GAME_CONFIG.vehicleBrands[0].id],
      equippedVehicleId: GAME_CONFIG.vehicleBrands[0].id,
      selectedColorId: GAME_CONFIG.carColors[0].id,
      canCheckInToday: false,
      checkInStreak: 0,
    }
  }

  private createInitialRun(gameMode: RunMode = this.selectedRunMode): RunState {
    return {
      gameMode,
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

  private async refreshProfile(): Promise<void> {
    if (this.profileLoading) return this.profileLoading

    this.profileLoading = this.adapter.getProfile().then((profile) => {
      if (profile) {
        this.profile = profile
        this.profileLoaded = true
      }
    }).finally(() => {
      this.profileLoading = null
    })

    return this.profileLoading
  }

  private async ensureProfileLoaded(): Promise<void> {
    if (this.profileLoaded) return
    await this.refreshProfile()
  }

  private currentVehicleBrand(): VehicleBrand {
    if (this.debugVehicleBrand) return this.debugVehicleBrand
    return (
      GAME_CONFIG.vehicleBrands.find((vehicle) => vehicle.id === this.profile.equippedVehicleId) ??
      GAME_CONFIG.vehicleBrands[0]
    )
  }

  private resolveDebugVehicleBrand(): VehicleBrand | null {
    const envVersion = typeof __wxConfig === 'undefined' ? undefined : __wxConfig?.envVersion
    if (envVersion === 'release') return null

    const query = wx?.getEnterOptionsSync?.()?.query
    const rawValue = query?.debugVehicle ?? query?.testVehicle ?? query?.vehicle ?? query?.car
    if (!rawValue) return null

    return this.findVehicleBrandForDebug(rawValue)
  }

  private findVehicleBrandForDebug(value: string): VehicleBrand | null {
    const normalized = value.trim().toLowerCase()
    if (!normalized) return null

    const aliases: Record<string, string> = {
      五菱: 'wuling',
      五菱宏光: 'wuling',
      鸣笛: 'wuling',
      比亚迪: 'byd',
      弹跳: 'byd',
      大众: 'volkswagen',
      铁锤: 'volkswagen',
      领克: 'lynkco',
      机枪: 'lynkco',
      凯迪拉克: 'cadillac',
      大炮: 'cadillac',
      奥迪: 'audi',
      炸弹: 'audi',
      宝马: 'bmw',
      导弹: 'bmw',
      奔驰: 'benz',
      激光: 'benz',
    }
    const aliasId = aliases[normalized]

    return (
      GAME_CONFIG.vehicleBrands.find((vehicle) => (
        vehicle.id.toLowerCase() === normalized ||
        vehicle.name.toLowerCase() === normalized ||
        vehicle.badgeText.toLowerCase() === normalized ||
        vehicle.abilityName.toLowerCase() === normalized ||
        vehicle.id === aliasId
      )) ?? null
    )
  }

  private currentCarColor(): CarColor {
    return (
      GAME_CONFIG.carColors.find((color) => color.id === this.profile.selectedColorId) ??
      GAME_CONFIG.carColors[0]
    )
  }

  private vehicleSpeedMultiplier(): number {
    return this.currentVehicleBrand().speedMultiplier
  }

  private vehicleBrakeMultiplier(): number {
    const brand = this.currentVehicleBrand()
    const maxTier = GAME_CONFIG.vehicleBrands[GAME_CONFIG.vehicleBrands.length - 1]?.tier ?? brand.tier
    const tierProgress = maxTier > 1 ? clamp((brand.tier - 1) / (maxTier - 1), 0, 1) : 0
    return lerp(GAME_CONFIG.brakeTierMultiplier.min, GAME_CONFIG.brakeTierMultiplier.max, tierProgress)
  }

  private bindTouchEvents(): void {
    wx?.onTouchStart((event) => {
      for (const touch of event.changedTouches) {
        this.handleTouchStart(touch.clientX, touch.clientY, this.touchId(touch))
      }
    })

    wx?.onTouchMove((event) => {
      for (const touch of event.changedTouches) {
        this.handleTouchMove(touch.clientX, touch.clientY, this.touchId(touch))
      }
    })

    wx?.onTouchEnd((event) => {
      for (const touch of event.changedTouches) {
        this.endHelpScroll(this.touchId(touch))
        this.releaseHoldButton(this.touchId(touch))
      }
    })

    wx?.onTouchCancel((event) => {
      for (const touch of event.changedTouches) {
        this.endHelpScroll(this.touchId(touch))
        this.releaseHoldButton(this.touchId(touch))
      }
    })
  }

  private bindLifecycleEvents(): void {
    wx?.onHide?.(() => {
      this.audio.pauseAll()
      if (this.mode !== 'playing') return
      this.releaseHoldButton()
      this.mode = 'paused'
      this.run.isPaused = true
      this.showNotice('已自动暂停')
    })

    wx?.onShow?.(() => {
      this.lastFrameMs = Date.now()
      this.resize()
      if (this.mode === 'rank' && this.rankOpened) {
        this.adapter.showFriendRank(this.layout.width, this.layout.height, this.layout.dpr, this.rankRunMode)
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
    this.npcCarSpriteCache.clear()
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
      this.addRoadOffset(dtMs * 0.06)
    }
    this.updateVisualEffects(dtMs)

    this.syncAudio()
  }

  private updatePlaying(dtMs: number): void {
    const dt = dtMs / 1000
    this.run.elapsedMs += dtMs
    this.addRoadOffset(this.distanceToVisualPx(this.currentPlayerSpeed() * dt))
    this.player.invincibleMs = Math.max(0, this.player.invincibleMs - dtMs)

    this.updateBoost(dt)
    this.updateAbility(dtMs)
    this.updateTimedEffects(dtMs)
    if (this.mode !== 'playing') return
    this.updateLaneChange(dtMs)
    this.updateProgress(dt)
    if (this.mode !== 'playing') return
    this.updateVehicles(dt, dtMs)
    this.updateSafeSnapshot()

    if (!this.isEndlessRun() && this.run.elapsedMs >= GAME_CONFIG.maxRunMs) {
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
    if (syncRoad) this.addRoadOffset(this.distanceToVisualPx(distanceDelta))

    if (this.isEndlessRun()) {
      this.updateEndlessDifficultyProgress()
      return
    }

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

  private updateEndlessDifficultyProgress(): void {
    const stageDistance = GAME_CONFIG.stageDistances[0] || 10000
    const rawStageIndex = Math.floor(this.run.totalDistance / stageDistance)
    const stageIndex = clamp(rawStageIndex, 0, GAME_CONFIG.stageDifficulty.length - 1)
    this.run.stageIndex = stageIndex
    this.run.stageDistance = this.run.totalDistance - stageIndex * stageDistance
    this.run.highestStageReached = Math.max(this.run.highestStageReached, stageIndex + 1)
  }

  private updateBoost(dt: number): void {
    const cruiseSpeed = GAME_CONFIG.speedUnitsPerSecond.cruise * this.vehicleSpeedMultiplier()
    const maxBoostSpeed = this.currentStageDifficulty().maxBoostSpeed * this.vehicleSpeedMultiplier()
    if (this.player.speedMode === 'boost') {
      // Accelerate upward while throttle held
      this.player.boostSpeed = Math.min(
        maxBoostSpeed,
        this.player.boostSpeed + GAME_CONFIG.boostAccelerationPerSecond * dt,
      )
      return
    }
    if (this.player.speedMode === 'slow') {
      // Decelerate only the player car toward its own brake speed.
      const slowSpeed = GAME_CONFIG.speedUnitsPerSecond.slow
      const brakeRate = GAME_CONFIG.boostAccelerationPerSecond * 1.6 * this.vehicleBrakeMultiplier()
      this.player.boostSpeed = Math.max(
        slowSpeed,
        this.player.boostSpeed - brakeRate * dt,
      )
      return
    }
    // Cruise: gradually decelerate back to cruise speed (realistic coast-down)
    if (this.player.boostSpeed > cruiseSpeed) {
      const decelRate = GAME_CONFIG.boostAccelerationPerSecond * 0.8
      this.player.boostSpeed = Math.max(cruiseSpeed, this.player.boostSpeed - decelRate * dt)
    } else {
      // Accelerate back to cruise from below (e.g. after brake)
      const accelRate = GAME_CONFIG.boostAccelerationPerSecond * 0.6
      this.player.boostSpeed = Math.min(cruiseSpeed, this.player.boostSpeed + accelRate * dt)
    }
  }

  private updateAbility(dtMs: number): void {
    if (!this.player.isAbilityActive) return

    const remainingMs = Math.max(1, this.player.abilityTimerMs)
    const consumedRatio = Math.min(1, dtMs / remainingMs)
    this.player.abilityTimerMs -= dtMs
    this.player.abilityInvincibleMs = Math.max(0, this.player.abilityInvincibleMs - dtMs)

    if (this.player.abilityAdvanceRemaining > 0) {
      const frameAdvance = Math.min(
        this.player.abilityAdvanceRemaining,
        this.player.abilityAdvanceRemaining * consumedRatio,
      )
      this.player.abilityAdvanceRemaining -= frameAdvance
      this.advanceRunDistance(frameAdvance, true)
      if (this.mode !== 'playing') return
    }

    if (this.player.abilityTimerMs <= 0) {
      this.endAbility()
    }
  }

  private endAbility(): void {
    this.player.isAbilityActive = false
    this.player.abilityTimerMs = 0
    this.player.abilityInvincibleMs = 0
    this.player.abilityAdvanceRemaining = 0
    this.player.abilityIgnoredVehicleId = null
  }

  private updateTimedEffects(dtMs: number): void {
    if (this.player.laserMs > 0) {
      this.player.laserMs = Math.max(0, this.player.laserMs - dtMs)
      const destroyRange = this.visibleWorldRange()
      const laserLaneIndex = this.player.laneIndex
      const laserStartWorldY = this.playerLaserStartWorldY()
      let hitCount = 0
      this.player.laserLaneIndex = laserLaneIndex
      this.vehicles = this.vehicles.filter((v) => {
        if (v.laneIndex === laserLaneIndex && v.worldY > laserStartWorldY && v.worldY < destroyRange.max) {
          hitCount += 1
          this.spawnVehicleBurst(v, GAME_CONFIG.colors.blue)
          return false
        }
        return true
      })
      if (hitCount > 0) this.audio.playExplosion()
      if (this.player.laserMs <= 0) this.showNotice('激光结束')
    }
  }

  private updateVisualEffects(dtMs: number): void {
    this.compactTimedEffects(this.visualEffects, dtMs)
    this.compactTimedEffects(this.hammerEffects, dtMs)
    this.compactTimedEffects(this.bulletEffects, dtMs)
    this.compactTimedEffects(this.cannonEffects, dtMs)
  }

  private compactTimedEffects<T extends { remainingMs: number }>(effects: T[], dtMs: number): void {
    let activeCount = 0
    for (const effect of effects) {
      effect.remainingMs -= dtMs
      if (effect.remainingMs > 0) {
        effects[activeCount] = effect
        activeCount += 1
      }
    }
    effects.length = activeCount
  }

  private visibleWorldRange(): { min: number; max: number } {
    const screenWorldUnits = this.layout.height / GAME_CONFIG.worldToPx
    return {
      min: this.run.totalDistance,
      max: this.run.totalDistance + screenWorldUnits * 1.2,
    }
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
      this.nextSpawnMs = this.nextSpawnDelayMs()
      this.spawnVehicle()
    }

    for (const vehicle of this.vehicles) {
      vehicle.worldY += vehicle.speed * dt
      // Smooth lane-change interpolation for horn-pushed vehicles
      if (vehicle.laneChangeMs > 0) {
        vehicle.laneChangeMs = Math.max(0, vehicle.laneChangeMs - dtMs)
        const targetX = this.laneCenterX(vehicle.laneIndex)
        const amount = vehicle.laneChangeMs > 0 ? 0.32 : 0.45
        vehicle.x = Math.abs(vehicle.x - targetX) < 0.5
          ? targetX
          : lerp(vehicle.x, targetX, amount)
      }
    }

    this.resolveTrafficSpacing()

    let activeVehicleCount = 0
    for (const vehicle of this.vehicles) {
      const y = this.vehicleScreenY(vehicle)
      if (y < this.layout.height + 180 && y > -260) {
        this.vehicles[activeVehicleCount] = vehicle
        activeVehicleCount += 1
      }
    }
    this.vehicles.length = activeVehicleCount
  }

  private resolveTrafficSpacing(): void {
    const difficulty = this.currentStageDifficulty()
    const minPhysicalGap = this.minimumNpcGapUnits()
    const safeDistance = Math.max(difficulty.safeDistanceUnits, minPhysicalGap)
    const laneBuckets = this.trafficLaneBuckets

    for (let lane = 0; lane < GAME_CONFIG.lanes; lane += 1) {
      laneBuckets[lane].length = 0
    }

    for (const vehicle of this.vehicles) {
      if (vehicle.laneIndex >= 0 && vehicle.laneIndex < GAME_CONFIG.lanes) {
        laneBuckets[vehicle.laneIndex].push(vehicle)
      }
    }

    for (let lane = 0; lane < GAME_CONFIG.lanes; lane += 1) {
      const laneCars = laneBuckets[lane]
      if (laneCars.length < 2) continue

      laneCars.sort((a, b) => a.worldY - b.worldY)

      for (let index = 1; index < laneCars.length; index += 1) {
        const back = laneCars[index - 1]
        const front = laneCars[index]
        let distance = front.worldY - back.worldY

        if (distance < minPhysicalGap) {
          front.worldY = back.worldY + minPhysicalGap
          distance = minPhysicalGap
        }

        if (distance < safeDistance) {
          back.speed = Math.min(back.speed, Math.max(difficulty.enemySpeed.min, front.speed - 3))
          if (back.speed >= front.speed && front.speed < difficulty.enemySpeed.max) {
            front.speed = Math.min(difficulty.enemySpeed.max, back.speed + 3)
          }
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
    const difficulty = this.currentStageDifficulty()
    const safeDistance = this.trafficSafeDistanceUnits(difficulty)
    const spawnScreenY = randomBetween(-170, -70)
    const spawnWorldY = this.worldYFromScreenY(spawnScreenY)
    const lanes = Array.from({ length: GAME_CONFIG.lanes }, (_, index) => index).sort(() => Math.random() - 0.5)

    for (const laneIndex of lanes) {
      if (!this.isLaneClear(laneIndex, spawnWorldY, safeDistance)) continue

      this.vehicles.push({
        id: this.nextVehicleId,
        laneIndex,
        worldY: spawnWorldY,
        speed: this.randomEnemySpeed(difficulty),
        color: GAME_CONFIG.colors.enemy[this.nextVehicleId % GAME_CONFIG.colors.enemy.length],
        width: this.layout.laneWidth * GAME_CONFIG.enemyCar.widthRatio,
        height: GAME_CONFIG.enemyCar.height,
        x: this.laneCenterX(laneIndex),
        laneChangeMs: 0,
      })
      this.nextVehicleId += 1
      return
    }
  }

  private seedInitialTraffic(): void {
    const difficulty = this.currentStageDifficulty()
    const rows = GAME_CONFIG.lanes
    const minY = -150
    const maxY = Math.max(80, this.player.y - 280)
    const spacing = (maxY - minY) / Math.max(1, rows)
    const lanes = Array.from({ length: GAME_CONFIG.lanes }, (_, index) => index).sort(() => Math.random() - 0.5)

    for (let row = 0; row < rows && row < lanes.length; row += 1) {
      const laneIndex = lanes[row]
      const screenY = minY + spacing * row + randomBetween(-18, 18)

      this.vehicles.push({
        id: this.nextVehicleId,
        laneIndex,
        worldY: this.worldYFromScreenY(screenY),
        speed: this.randomEnemySpeed(difficulty),
        color: GAME_CONFIG.colors.enemy[this.nextVehicleId % GAME_CONFIG.colors.enemy.length],
        width: this.layout.laneWidth * GAME_CONFIG.enemyCar.widthRatio,
        height: GAME_CONFIG.enemyCar.height,
        x: this.laneCenterX(laneIndex),
        laneChangeMs: 0,
      })
      this.nextVehicleId += 1
    }
  }

  private checkCollision(): void {
    if (this.player.invincibleMs > 0) return
    if (this.player.abilityInvincibleMs > 0) return

    const playerRect = this.playerCollisionRect()
    for (const vehicle of this.vehicles) {
      if (vehicle.id === this.player.abilityIgnoredVehicleId && this.player.abilityInvincibleMs > 0) {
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
    this.audio.playCrash()
    this.releaseHoldButton()
    this.player.crashCount += 1

    if (this.player.reviveCountLeft > 0) {
      this.mode = 'revive'
      this.showNotice('碰撞了！')
      return
    }

    this.finishRun('crash')
  }

  private prepareStageComplete(nextStageIndex: number): void {
    this.releaseHoldButton()
    this.endAbility()
    this.mode = 'stageComplete'
    this.pendingStageIndex = nextStageIndex
    this.pendingStageTitle = `阶段 ${nextStageIndex} 完成`
    const brand = this.currentVehicleBrand()
    this.pendingAbilityCharges = brand.abilityCharges
    this.pendingStageSubtitle = nextStageIndex === 1
      ? `${brand.abilityIcon} ${brand.abilityName} x${this.pendingAbilityCharges}`
      : `${brand.abilityIcon} ${brand.abilityName} 重置 x${this.pendingAbilityCharges}`
  }

  private continueStage(): void {
    if (this.pendingStageIndex === null) return

    this.run.stageIndex = this.pendingStageIndex
    this.run.highestStageReached = Math.max(this.run.highestStageReached, this.run.stageIndex + 1)
    this.player.abilityCharges = this.pendingAbilityCharges
    this.player.invincibleMs = Math.max(this.player.invincibleMs, 1400)
    this.showStageBanner(this.pendingStageTitle, this.pendingStageSubtitle)
    this.pendingStageIndex = null
    this.pendingAbilityCharges = 0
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
    this.player.reviveUsed += 1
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
    this.endAbility()
    this.clearDangerAroundPlayer()
    this.mode = 'playing'
    this.showNotice(`复活成功，还可复活 ${this.player.reviveCountLeft} 次`)
  }

  private reviveUsedCount(): number {
    return Math.min(this.player.reviveUsed, GAME_CONFIG.totalLives - 1)
  }

  private finishRun(result: RunResult): void {
    if (this.run.isGameOver) return

    this.releaseHoldButton()
    this.endAbility()
    this.run.isGameOver = true
    this.run.result = result
    this.mode = 'result'

    const elapsedMs = result === 'timeout' ? GAME_CONFIG.maxRunMs : this.run.elapsedMs
    const isEndless = this.isEndlessRun()
    const finished = isEndless || result === 'win'
    const distance = this.run.totalDistance
    const score: BestScore = {
      gameMode: this.run.gameMode,
      bestTimeMs: elapsedMs,
      bestDistance: distance,
      finished,
      stageReached: this.run.highestStageReached,
      updatedAt: Date.now(),
    }

    if (this.debugVehicleBrand) {
      this.runRewardSettlement = 'skipped'
      this.showNotice('测试局不提交成绩')
      return
    }

    if (isEndless) {
      if (!this.bestEndlessScore || distance > (this.bestEndlessScore.bestDistance ?? 0)) {
        this.bestEndlessScore = score
        this.adapter.saveBestScore(score)
      }
    } else if (finished && (!this.bestScore?.finished || elapsedMs < this.bestScore.bestTimeMs)) {
      this.bestScore = score
      this.adapter.saveBestScore(score)
    } else if (!this.bestScore && !finished) {
      this.bestScore = score
      this.adapter.saveBestScore(score)
    }

    const bestForMode = isEndless ? this.bestEndlessScore : this.bestScore
    this.runRewardSettlement = 'pending'
    void this.adapter.submitScore({
      gameMode: this.run.gameMode,
      runId: this.run.runId,
      elapsedMs,
      bestTimeMs: bestForMode?.bestTimeMs ?? elapsedMs,
      distance,
      bestDistance: bestForMode?.bestDistance ?? distance,
      stageReached: this.run.highestStageReached,
      finished,
      reviveUsed: this.reviveUsedCount(),
      result,
    }).then((response) => {
      if (!response) {
        this.runRewardSettlement = 'failed'
        return
      }

      if (!response.runReward) {
        this.runRewardSettlement = response.accepted
          ? 'settled'
          : response.suspicious || response.reason === 'suspicious_score'
            ? 'rejected'
            : 'failed'
        return
      }

      this.runRewardSettlement = 'settled'
      this.lastRunReward = response.runReward
      this.profile = {
        ...this.profile,
        coinBalance: response.runReward.coinBalance,
      }
      if (response.runReward.amount > 0) {
        this.showNotice(`比赛金币 +${response.runReward.amount}`)
      }
    }).catch(() => {
      this.runRewardSettlement = 'failed'
    })
  }

  private async startRun(gameMode: RunMode = this.selectedRunMode): Promise<void> {
    if (this.isStartingRun) return
    this.isStartingRun = true
    this.selectedRunMode = gameMode
    this.audio.unlock()
    this.showNotice('加载车辆...')
    await this.ensureProfileLoaded()

    this.mode = 'playing'
    this.rankOpened = false
    this.lastRunReward = null
    this.runRewardSettlement = 'idle'
    this.player = this.createInitialPlayer()
    this.run = this.createInitialRun(gameMode)
    this.vehicles = []
    this.safeSnapshot = null
    this.spawnTimerMs = 0
    this.nextSpawnMs = this.nextSpawnDelayMs()
    this.noticeText = ''
    this.noticeTimerMs = 0
    this.lastSnapshotDistance = 0
    this.lastSnapshotMs = 0
    this.showNotice(this.debugVehicleBrand ? `测试车型：${this.debugVehicleBrand.name}` : gameMode === 'endless' ? '无尽开始！' : '冲刺开始！')
    this.seedInitialTraffic()
    this.syncAudio()

    if (this.debugVehicleBrand) {
      this.run.runId = null
      this.isStartingRun = false
      return
    }

    const runId = await this.adapter.startRun(gameMode)
    if (this.mode === 'playing') {
      this.run.runId = runId
    }
    this.isStartingRun = false
  }

  private openRank(): void {
    this.rankReturnMode = this.mode
    this.rankRunMode = this.selectedRunMode
    this.mode = 'rank'
    this.rankOpened = true
    this.adapter.showFriendRank(this.layout.width, this.layout.height, this.layout.dpr, this.rankRunMode)
  }

  private switchRankMode(gameMode: RunMode): void {
    if (this.rankRunMode === gameMode) return
    this.rankRunMode = gameMode
    this.adapter.showFriendRank(this.layout.width, this.layout.height, this.layout.dpr, this.rankRunMode)
  }

  private closeRank(): void {
    this.adapter.clearFriendRank()
    this.rankOpened = false
    this.mode = this.rankReturnMode === 'rank' ? 'menu' : this.rankReturnMode
  }

  private clearDangerAroundPlayer(): void {
    this.vehicles = this.vehicles.filter((vehicle) => {
      const y = this.vehicleScreenY(vehicle)
      return Math.abs(y - this.player.y) > 260
    })
  }

  private isEndlessRun(): boolean {
    return this.run.gameMode === 'endless'
  }

  private currentPlayerSpeed(): number {
    return this.player.boostSpeed
  }

  private syncAudio(): void {
    this.audio.update({
      isPlaying: this.mode === 'playing',
      speedMode: this.player.speedMode,
      speed: this.currentPlayerSpeed(),
      maxBoostSpeed: this.currentStageDifficulty().maxBoostSpeed * this.vehicleSpeedMultiplier(),
    })
  }

  private stageDifficultyAt(stageIndex: number): StageDifficultyConfig {
    const index = clamp(stageIndex, 0, GAME_CONFIG.stageDifficulty.length - 1)
    return GAME_CONFIG.stageDifficulty[index]
  }

  private currentStageDifficulty(): EffectiveStageDifficulty {
    const stage = this.stageDifficultyAt(this.run.stageIndex)
    const previous = this.stageDifficultyAt(Math.max(0, this.run.stageIndex - 1))
    const blendDistance = stage.blendDistanceUnits
    const blend = blendDistance > 0 ? clamp(this.run.stageDistance / blendDistance, 0, 1) : 1

    return {
      ...stage,
      maxBoostSpeed: lerp(previous.maxBoostSpeed, stage.maxBoostSpeed, blend),
      enemySpeed: {
        min: lerp(previous.enemySpeed.min, stage.enemySpeed.min, blend),
        max: lerp(previous.enemySpeed.max, stage.enemySpeed.max, blend),
      },
      spawnMs: {
        min: lerp(previous.spawnMs.min, stage.spawnMs.min, blend),
        max: lerp(previous.spawnMs.max, stage.spawnMs.max, blend),
      },
      safeDistanceUnits: lerp(previous.safeDistanceUnits, stage.safeDistanceUnits, blend),
    }
  }

  private nextSpawnDelayMs(): number {
    const { spawnMs } = this.currentStageDifficulty()
    return randomBetween(spawnMs.min, spawnMs.max)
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

  private playerFrontScreenY(): number {
    return this.playerVisualRect().y
  }

  private playerLaserStartWorldY(): number {
    return this.worldYFromScreenY(this.playerFrontScreenY())
  }

  private randomEnemySpeed(difficulty = this.currentStageDifficulty()): number {
    const { min, max } = difficulty.enemySpeed
    const span = max - min
    const roll = Math.random()

    if (roll < difficulty.slowBlockerChance) {
      return randomBetween(min, min + span * 0.28)
    }

    if (roll > 1 - difficulty.fastCarChance) {
      return randomBetween(min + span * 0.72, max)
    }

    return randomBetween(min + span * 0.25, min + span * 0.78)
  }

  private npcCarLengthUnits(): number {
    return GAME_CONFIG.enemyCar.height / GAME_CONFIG.worldToPx
  }

  private abilityRangeUnits(brand = this.currentVehicleBrand()): number | null {
    if (typeof brand.abilityRangeCarLengths !== 'number') return null
    return this.npcCarLengthUnits() * brand.abilityRangeCarLengths
  }

  private abilityTargetCount(fallback: number, brand = this.currentVehicleBrand()): number {
    if (typeof brand.abilityTargetCount !== 'number') return fallback
    return Math.max(1, Math.floor(brand.abilityTargetCount))
  }

  private isWithinAbilityRange(vehicle: Vehicle, brand = this.currentVehicleBrand()): boolean {
    const range = this.abilityRangeUnits(brand)
    return range === null || vehicle.worldY - this.run.totalDistance <= range
  }

  private vehicleDistanceFromPlayerUnits(vehicle: Vehicle): number {
    const dx = (vehicle.x - this.player.x) / GAME_CONFIG.worldToPx
    const dy = vehicle.worldY - this.run.totalDistance
    return Math.sqrt(dx * dx + dy * dy)
  }

  private isWithinAbilityDistance(vehicle: Vehicle, brand = this.currentVehicleBrand()): boolean {
    const range = this.abilityRangeUnits(brand)
    return range === null || this.vehicleDistanceFromPlayerUnits(vehicle) <= range
  }

  private minimumNpcGapUnits(): number {
    return this.npcCarLengthUnits() * 1.12
  }

  private trafficSafeDistanceUnits(difficulty = this.currentStageDifficulty()): number {
    return Math.max(difficulty.safeDistanceUnits, this.minimumNpcGapUnits())
  }

  private hornLaneClearanceUnits(): number {
    return Math.max(this.minimumNpcGapUnits(), this.npcCarLengthUnits() * 1.25)
  }

  private distanceToVisualPx(distance: number): number {
    return distance * GAME_CONFIG.worldToPx * GAME_CONFIG.visualSpeedMultiplier
  }

  private addRoadOffset(deltaPx: number): void {
    this.roadOffset = (this.roadOffset + deltaPx) % ROAD_OFFSET_WRAP_PX
    if (this.roadOffset < 0) this.roadOffset += ROAD_OFFSET_WRAP_PX
  }

  private snapPx(value: number): number {
    return Math.round(value * this.layout.dpr) / this.layout.dpr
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
      x: vehicle.x - vehicle.width / 2,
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

  private activateAbility(): void {
    if (this.player.abilityCharges <= 0 || this.player.isAbilityActive) return
    if (this.player.laserMs > 0) return

    const brand = this.currentVehicleBrand()
    switch (brand.ability) {
      case 'horn': return this.hornAbility()
      case 'jump': return this.jumpAbility()
      case 'hammer': return this.hammerAbility()
      case 'gun': return this.gunAbility()
      case 'cannon': return this.cannonAbility()
      case 'bomb': return this.bombAbility()
      case 'missile': return this.missileAbility()
      case 'laser': return this.laserAbility()
    }
  }

  /** 鸣笛：让前方最近车辆变道让路（需要空间 + 足够接近） */
  private hornAbility(): void {
    const brand = this.currentVehicleBrand()
    const nearest = this.nearestVehicleInLane(this.player.laneIndex)
    if (!nearest) {
      this.showNotice('前方无车')
      return
    }

    if (!this.isWithinAbilityRange(nearest, brand)) {
      this.showNotice('距离太远，鸣笛无效')
      return
    }

    // 变道空间检查：左右任一侧有足够空间即可让路。
    const leftLane = this.player.laneIndex - 1
    const rightLane = this.player.laneIndex + 1
    const candidateLanes = [leftLane, rightLane].filter(
      (lane) => this.isLaneClearForHorn(lane, nearest.worldY, nearest.id),
    )

    if (candidateLanes.length === 0) {
      this.showNotice('两侧均有车')
      return
    }

    this.audio.playHorn()
    this.player.abilityCharges -= 1
    nearest.laneIndex = candidateLanes[Math.floor(Math.random() * candidateLanes.length)]
    nearest.laneChangeMs = GAME_CONFIG.laneChangeMs
    this.resolveTrafficSpacing()
    this.showNotice('鸣笛让路！')
  }

  /** 弹跳：越过前方一辆车 */
  private jumpAbility(): void {
    const nearest = this.nearestVehicleInLane(this.player.laneIndex)
    this.player.abilityCharges -= 1
    this.audio.playPowerup()
    this.player.isAbilityActive = true
    this.player.abilityTimerMs = GAME_CONFIG.jumpDurationMs
    this.player.abilityInvincibleMs = GAME_CONFIG.jumpInvincibleMs
    this.player.abilityIgnoredVehicleId = nearest?.id ?? null

    if (nearest && nearest.worldY - this.run.totalDistance <= GAME_CONFIG.jumpAssistRangeUnits) {
      const targetDistance = nearest.worldY + GAME_CONFIG.jumpAdvanceUnits
      this.player.abilityAdvanceRemaining = Math.max(0, targetDistance - this.run.totalDistance)
      this.showNotice('弹跳越车！')
    } else {
      this.player.abilityAdvanceRemaining = 0
      this.showNotice('弹跳！')
    }
  }

  /** 铁锤：击飞当前车道前方一辆车 */
  private hammerAbility(): void {
    const brand = this.currentVehicleBrand()
    const nearest = this.nearestVehicleInLane(this.player.laneIndex)
    if (!nearest) {
      this.showNotice('前方无车')
      return
    }

    if (!this.isWithinAbilityRange(nearest, brand)) {
      this.showNotice('距离太远，铁锤无效')
      return
    }

    this.player.abilityCharges -= 1
    this.audio.playHammer()
    this.spawnHammerEffect(nearest)
    this.destroyVehicle(nearest)
    this.showNotice('铁锤击飞！')
  }

  /** 机枪：击爆前方 2 辆车 */
  private gunAbility(): void {
    const brand = this.currentVehicleBrand()
    const candidates = this.vehiclesAheadByPlayerDistance()
      .filter((vehicle) => this.isInGunTargetLane(vehicle))
    const targets = candidates
      .filter((vehicle) => this.isWithinAbilityDistance(vehicle, brand))
      .slice(0, this.abilityTargetCount(2, brand))
    if (targets.length === 0) {
      this.showNotice(candidates.length > 0 ? '距离太远，机枪无效' : '可攻击车道无车')
      return
    }
    this.player.abilityCharges -= 1
    this.audio.playBulletHit()
    targets.forEach((vehicle, index) => {
      this.spawnBulletEffect(vehicle, index)
      this.destroyVehicle(vehicle)
    })
    this.showNotice(`机枪命中 ${targets.length} 辆！`)
  }

  /** 大炮：四车身内炮弹击中当前车道前方车辆 */
  private cannonAbility(): void {
    const brand = this.currentVehicleBrand()
    const targets = this.vehiclesInLane(this.player.laneIndex, this.abilityTargetCount(3, brand))
    if (targets.length === 0) {
      this.showNotice('前方无车')
      return
    }

    const leadTarget = targets[0]
    if (!this.isWithinAbilityRange(leadTarget, brand)) {
      this.showNotice('距离太远，大炮无效')
      return
    }

    this.player.abilityCharges -= 1
    this.audio.playCannonHit()
    this.spawnCannonEffect(leadTarget)
    targets.forEach((target) => this.destroyVehicle(target))
    this.showNotice(`大炮击毁 ${targets.length} 辆！`)
  }

  /** 炸弹：圆形范围内所有车辆爆炸 */
  private bombAbility(): void {
    const brand = this.currentVehicleBrand()
    const radius = this.abilityRangeUnits(brand) ?? this.layout.roadWidth / GAME_CONFIG.worldToPx / 2
    const cy = this.run.totalDistance
    const targets = this.vehicles.filter((v) => {
      const dx = (v.x - this.player.x) / GAME_CONFIG.worldToPx
      const dy = v.worldY - cy
      return Math.sqrt(dx * dx + dy * dy) <= radius
    })
    if (targets.length === 0) {
      this.showNotice('范围内无车')
      return
    }
    this.player.abilityCharges -= 1
    this.audio.playExplosion()
    targets.forEach((v) => this.destroyVehicle(v))
    this.showNotice(`炸弹炸毁 ${targets.length} 辆！`)
  }

  /** 导弹：锁定近距离目标后击爆可视区域车辆 */
  private missileAbility(): void {
    const brand = this.currentVehicleBrand()
    const range = this.visibleWorldRange()
    const targets = this.vehicles.filter((v) => v.worldY > this.run.totalDistance && v.worldY < range.max)
    if (targets.length === 0) {
      this.showNotice('可视区域无车')
      return
    }

    if (!targets.some((target) => this.isWithinAbilityRange(target, brand))) {
      this.showNotice('距离太远，导弹无效')
      return
    }
    this.player.abilityCharges -= 1
    this.audio.playExplosion()
    targets.forEach((v) => this.destroyVehicle(v))
    this.showNotice(`导弹清除 ${targets.length} 辆！`)
  }

  /** 激光：当前车道持续生效，车辆进入即毁 */
  private laserAbility(): void {
    this.player.abilityCharges -= 1
    this.audio.playPowerup()
    this.player.laserMs = this.currentVehicleBrand().abilityDurationMs ?? 5000
    this.player.laserLaneIndex = this.player.laneIndex
    this.showNotice('激光启动！')
  }

  // ---- helpers ----

  private nearestVehicleInLane(lane: number): Vehicle | undefined {
    return this.vehicles
      .filter((v) => v.laneIndex === lane && v.worldY > this.run.totalDistance)
      .sort((a, b) => a.worldY - b.worldY)[0]
  }

  private isInGunTargetLane(vehicle: Vehicle): boolean {
    return Math.abs(vehicle.laneIndex - this.player.laneIndex) <= 1
  }

  private vehiclesAheadByPlayerDistance(count?: number): Vehicle[] {
    const vehicles = this.vehicles
      .filter((v) => v.worldY > this.run.totalDistance)
      .sort((a, b) => (
        this.vehicleDistanceFromPlayerUnits(a) - this.vehicleDistanceFromPlayerUnits(b) ||
        a.worldY - b.worldY
      ))
    return typeof count === 'number' ? vehicles.slice(0, count) : vehicles
  }

  private vehiclesInLane(lane: number, count: number): Vehicle[] {
    return this.vehicles
      .filter((v) => v.laneIndex === lane && v.worldY > this.run.totalDistance)
      .sort((a, b) => a.worldY - b.worldY)
      .slice(0, count)
  }

  private isLaneClear(lane: number, worldY: number, minGap = this.trafficSafeDistanceUnits(), ignoreVehicleId?: number): boolean {
    if (lane < 0 || lane >= GAME_CONFIG.lanes) return false
    return !this.vehicles.some(
      (v) => v.id !== ignoreVehicleId && v.laneIndex === lane && Math.abs(v.worldY - worldY) < minGap,
    )
  }

  private isLaneClearForHorn(lane: number, worldY: number, ignoreVehicleId: number): boolean {
    return this.isLaneClear(lane, worldY, this.hornLaneClearanceUnits(), ignoreVehicleId)
  }

  private nearestGapInLane(lane: number, worldY: number): number {
    if (lane < 0 || lane >= GAME_CONFIG.lanes) return 0
    const vehicles = this.vehicles.filter((v) => v.laneIndex === lane)
    if (vehicles.length === 0) return 9999
    return Math.min(...vehicles.map((v) => Math.abs(v.worldY - worldY)))
  }

  private pickRandomSideLane(): number {
    const left = this.player.laneIndex - 1
    const right = this.player.laneIndex + 1
    if (left >= 0 && right < GAME_CONFIG.lanes) return Math.random() < 0.5 ? left : right
    if (left >= 0) return left
    if (right < GAME_CONFIG.lanes) return right
    return -1
  }

  private destroyVehicle(vehicle: Vehicle): void {
    this.spawnVehicleBurst(vehicle, GAME_CONFIG.colors.accent)
    this.vehicles = this.vehicles.filter((v) => v.id !== vehicle.id)
  }

  private spawnVehicleBurst(vehicle: Vehicle, color: string): void {
    this.visualEffects.push({
      x: vehicle.x,
      worldY: vehicle.worldY,
      radius: Math.max(vehicle.width, vehicle.height) * 0.42,
      durationMs: 420,
      remainingMs: 420,
      color,
    })

    if (this.visualEffects.length > MAX_VISUAL_EFFECTS) {
      this.visualEffects.splice(0, this.visualEffects.length - MAX_VISUAL_EFFECTS)
    }
  }

  private spawnHammerEffect(target: Vehicle): void {
    this.hammerEffects.push({
      startX: this.player.x,
      startWorldY: this.run.totalDistance,
      targetX: target.x,
      targetWorldY: target.worldY,
      durationMs: 260,
      remainingMs: 260,
    })

    if (this.hammerEffects.length > MAX_HAMMER_EFFECTS) {
      this.hammerEffects.splice(0, this.hammerEffects.length - MAX_HAMMER_EFFECTS)
    }
  }

  private spawnBulletEffect(target: Vehicle, index: number): void {
    const sideOffset = (index % 2 === 0 ? -1 : 1) * this.layout.laneWidth * 0.08
    this.bulletEffects.push({
      startX: this.player.x + sideOffset,
      startWorldY: this.run.totalDistance,
      targetX: target.x,
      targetWorldY: target.worldY,
      durationMs: 170,
      remainingMs: 170,
    })

    if (this.bulletEffects.length > MAX_BULLET_EFFECTS) {
      this.bulletEffects.splice(0, this.bulletEffects.length - MAX_BULLET_EFFECTS)
    }
  }

  private spawnCannonEffect(target: Vehicle): void {
    this.cannonEffects.push({
      startX: this.player.x,
      startWorldY: this.run.totalDistance,
      targetX: target.x,
      targetWorldY: target.worldY,
      durationMs: 310,
      remainingMs: 310,
    })

    if (this.cannonEffects.length > MAX_CANNON_EFFECTS) {
      this.cannonEffects.splice(0, this.cannonEffects.length - MAX_CANNON_EFFECTS)
    }
  }

  private async claimDailyCheckIn(): Promise<void> {
    const result = await this.adapter.claimDailyCheckIn()
    if (!result) {
      this.showNotice('签到暂不可用')
      return
    }

    this.profile = {
      ...this.profile,
      coinBalance: result.coinBalance,
      checkInStreak: result.checkInStreak,
      canCheckInToday: false,
    }
    this.showNotice(result.amount > 0 ? `签到金币 +${result.amount}` : '今天已签到')
  }

  private async selectVehicle(vehicleId: string): Promise<void> {
    const vehicle = GAME_CONFIG.vehicleBrands.find((item) => item.id === vehicleId)
    if (!vehicle) return

    const owned = this.profile.ownedVehicleIds.includes(vehicleId)
    const wasPreviewing = this.previewVehicleId === vehicleId
    this.previewVehicleId = vehicleId
    if (owned) {
      const result = await this.adapter.equipVehicle(vehicleId, this.profile.selectedColorId)
      if (!result || !result.accepted) {
        this.showNotice(result ? '车辆暂不可用' : '车辆保存失败')
        return
      }

      this.profile = {
        ...this.profile,
        equippedVehicleId: result.equippedVehicleId,
        selectedColorId: result.selectedColorId,
      }
      this.player.boostSpeed = GAME_CONFIG.speedUnitsPerSecond.boost * this.vehicleSpeedMultiplier()
      this.showNotice(`已使用${vehicle.name}`)
      return
    }

    const previous = GAME_CONFIG.vehicleBrands.find((item) => item.tier === vehicle.tier - 1)
    const lockedByTier = previous ? !this.profile.ownedVehicleIds.includes(previous.id) : false
    if (lockedByTier) {
      this.showNotice(`${vehicle.name} ${vehicle.unlockCost}金币，需先解锁上一层`)
      return
    }

    if (!wasPreviewing) {
      this.showNotice(`${vehicle.name} ${vehicle.unlockCost}金币`)
      return
    }

    const purchase = await this.adapter.purchaseVehicle(vehicleId)
    if (!purchase) {
      this.showNotice('兑换暂不可用')
      return
    }

    if (!purchase.accepted) {
      const messageByReason: Record<string, string> = {
        not_enough_coins: '金币不足',
        previous_tier_required: '请先兑换上一层车辆',
        already_owned: '已经拥有这辆车',
        unknown_vehicle: '车辆不存在',
      }
      this.showNotice(messageByReason[purchase.reason ?? ''] ?? '兑换失败')
      return
    }

    this.profile = {
      ...this.profile,
      coinBalance: purchase.coinBalance,
      ownedVehicleIds: purchase.ownedVehicleIds,
    }

    const equipped = await this.adapter.equipVehicle(vehicleId, this.profile.selectedColorId)
    if (!equipped || !equipped.accepted) {
      this.showNotice('兑换成功，使用失败')
      return
    }

    this.profile = {
      ...this.profile,
      equippedVehicleId: equipped.equippedVehicleId,
      selectedColorId: equipped.selectedColorId,
    }
    this.showNotice(`兑换并使用${vehicle.name}`)
  }

  private async selectColor(colorId: string): Promise<void> {
    const color = GAME_CONFIG.carColors.find((item) => item.id === colorId)
    if (!color) return

    const previousColorId = this.profile.selectedColorId
    this.profile = {
      ...this.profile,
      selectedColorId: colorId,
    }

    const result = await this.adapter.equipVehicle(this.profile.equippedVehicleId, colorId)
    if (!result || !result.accepted) {
      this.profile = {
        ...this.profile,
        selectedColorId: previousColorId,
      }
      this.showNotice(result ? '颜色保存失败' : '颜色暂不可用')
      return
    }

    this.profile = {
      ...this.profile,
      selectedColorId: result.selectedColorId,
    }
    this.showNotice(`已切换${color.name}`)
  }

  private handleTouchStart(x: number, y: number, touchId: number): void {
    const button = this.hitButton(x, y)
    if ((!button || button.disabled) && this.beginHelpScroll(x, y, touchId)) return
    if (!button || button.disabled) return
    this.audio.unlock()

    switch (button.id) {
      case 'start':
        void this.startRun(button.payload === 'endless' ? 'endless' : 'race')
        break
      case 'restart':
        if (this.mode === 'result') {
          this.mode = 'menu'
          this.showNotice('请选择游戏模式')
          break
        }
        void this.startRun()
        break
      case 'help':
        this.helpScrollY = 0
        this.mode = 'help'
        break
      case 'profile':
        this.mode = 'profile'
        void this.refreshProfile()
        break
      case 'back':
      case 'menu':
        this.mode = 'menu'
        break
      case 'rank':
        this.openRank()
        break
      case 'checkIn':
        void this.claimDailyCheckIn()
        break
      case 'vehicle':
        if (button.payload) void this.selectVehicle(button.payload)
        break
      case 'color':
        if (button.payload) void this.selectColor(button.payload)
        break
      case 'rankRace':
        this.switchRankMode('race')
        break
      case 'rankEndless':
        this.switchRankMode('endless')
        break
      case 'closeRank':
        this.closeRank()
        break
      case 'pause':
        if (this.mode === 'playing') {
          this.mode = 'paused'
          this.run.isPaused = true
          this.releaseHoldButton()
        }
        break
      case 'resume':
        if (this.mode === 'stageComplete') {
          this.continueStage()
        } else {
          this.run.isPaused = false
          this.mode = 'playing'
        }
        break
      case 'left':
        this.moveLane(-1)
        break
      case 'right':
        this.moveLane(1)
        break
      case 'ability':
        this.activateAbility()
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

    this.syncAudio()
  }

  private handleTouchMove(_x: number, y: number, touchId: number): void {
    if (this.mode !== 'help') return
    if (this.helpScrollTouchId !== touchId) return

    const deltaY = y - this.helpScrollLastY
    this.helpScrollLastY = y
    this.helpScrollY = clamp(this.helpScrollY - deltaY, 0, this.helpScrollMax)
  }

  private beginHelpScroll(x: number, y: number, touchId: number): boolean {
    if (this.mode !== 'help') return false
    if (this.helpScrollMax <= 0) return false
    const rect = this.helpContentRect()
    if (x < rect.x || x > rect.x + rect.width || y < rect.y || y > rect.y + rect.height) return false
    this.helpScrollTouchId = touchId
    this.helpScrollLastY = y
    return true
  }

  private endHelpScroll(touchId?: number): void {
    if (touchId !== undefined && this.helpScrollTouchId !== null && touchId !== this.helpScrollTouchId) return
    this.helpScrollTouchId = null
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
    for (const button of [...this.buttons].reverse()) {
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
    this.buttons.length = 0
    this.drawBackground()

    const shakeX = this.shakeMs > 0 ? Math.sin(this.shakeMs * 0.14) * 4 : 0
    const shakeY = this.shakeMs > 0 ? Math.cos(this.shakeMs * 0.16) * 3 : 0
    this.ctx.save()
    this.ctx.translate(shakeX, shakeY)
    this.drawRoad()
    this.drawActiveAbilityEffects()
    this.drawVehicles()
    this.drawBulletEffects()
    this.drawHammerEffects()
    this.drawCannonEffects()
    this.drawVisualEffects()
    if (this.mode !== 'menu' && this.mode !== 'help' && this.mode !== 'profile') this.drawPlayer()
    this.ctx.restore()

    if (this.mode === 'menu') this.drawMenu()
    if (this.mode === 'help') this.drawHelp()
    if (this.mode === 'profile') this.drawProfile()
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
    if (!this.backgroundGradient || this.backgroundGradientHeight !== height) {
      this.backgroundGradient = this.ctx.createLinearGradient(0, 0, 0, height)
      this.backgroundGradient.addColorStop(0, GAME_CONFIG.colors.bgTop)
      this.backgroundGradient.addColorStop(1, GAME_CONFIG.colors.bgBottom)
      this.backgroundGradientHeight = height
    }
    this.ctx.fillStyle = this.backgroundGradient
    this.ctx.fillRect(0, 0, width, height)

    this.ctx.save()
    this.ctx.globalAlpha = 0.28
    for (let i = 0; i < 14; i += 1) {
      const x = this.snapPx(((i * 73 + this.roadOffset * 0.08) % (width + 120)) - 60)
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
    const offset = this.snapPx(this.roadOffset % cycle)

    this.ctx.save()
    this.ctx.globalAlpha = 0.72
    this.ctx.fillStyle = GAME_CONFIG.colors.laneLine
    for (let lane = 1; lane < GAME_CONFIG.lanes; lane += 1) {
      const x = this.snapPx(roadX + laneWidth * lane - 1)
      for (let y = -cycle; y < height + cycle; y += cycle) {
        this.roundRect(x, this.snapPx(y + offset), 2, dashHeight, 1)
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

  private drawActiveAbilityEffects(): void {
    if (this.player.laserMs <= 0) return

    const playerRect = this.playerVisualRect()
    const x = this.snapPx(this.player.x)
    const emitterY = this.snapPx(playerRect.y + playerRect.height * 0.08)
    const flareY = this.snapPx(playerRect.y - 2)
    const { laneWidth } = this.layout
    const pulse = 0.75 + Math.sin(this.run.elapsedMs * 0.035) * 0.25
    const beamEndY = -20

    this.ctx.save()
    this.ctx.globalAlpha = 0.24 + pulse * 0.12
    this.ctx.strokeStyle = GAME_CONFIG.colors.blue
    this.ctx.lineWidth = laneWidth * 0.36
    this.ctx.lineCap = 'round'
    this.ctx.beginPath()
    this.ctx.moveTo(x, emitterY)
    this.ctx.lineTo(x, beamEndY)
    this.ctx.stroke()

    this.ctx.globalAlpha = 0.74
    this.ctx.strokeStyle = 'rgba(255, 255, 255, 0.92)'
    this.ctx.lineWidth = Math.max(3, laneWidth * 0.07)
    this.ctx.beginPath()
    this.ctx.moveTo(x, emitterY)
    this.ctx.lineTo(x, beamEndY)
    this.ctx.stroke()

    this.ctx.globalAlpha = 0.82
    this.ctx.fillStyle = 'rgba(255, 255, 255, 0.92)'
    this.ctx.shadowColor = GAME_CONFIG.colors.blue
    this.ctx.shadowBlur = Math.max(10, laneWidth * 0.28)
    this.ctx.beginPath()
    this.ctx.arc(x, flareY, Math.max(4, laneWidth * 0.09), 0, Math.PI * 2)
    this.ctx.fill()
    this.ctx.restore()
  }

  private drawVisualEffects(): void {
    for (const effect of this.visualEffects) {
      const progress = 1 - effect.remainingMs / effect.durationMs
      const alpha = clamp(1 - progress, 0, 1)
      const x = this.snapPx(effect.x)
      const y = this.snapPx(this.player.y - (effect.worldY - this.run.totalDistance) * GAME_CONFIG.worldToPx)
      const radius = effect.radius * (0.55 + progress * 1.15)

      if (y < -80 || y > this.layout.height + 80) continue

      this.ctx.save()
      this.ctx.globalAlpha = alpha
      this.ctx.strokeStyle = effect.color
      this.ctx.lineWidth = Math.max(1, 4 * alpha)
      this.ctx.beginPath()
      this.ctx.arc(x, y, radius, 0, Math.PI * 2)
      this.ctx.stroke()

      this.ctx.fillStyle = 'rgba(255, 245, 190, 0.92)'
      for (let index = 0; index < 6; index += 1) {
        const angle = index * Math.PI / 3 + progress * 1.8
        const sparkDistance = radius * (0.45 + progress * 0.85)
        const sx = x + Math.cos(angle) * sparkDistance
        const sy = y + Math.sin(angle) * sparkDistance
        this.ctx.beginPath()
        this.ctx.arc(sx, sy, Math.max(1.2, 3 * alpha), 0, Math.PI * 2)
        this.ctx.fill()
      }
      this.ctx.restore()
    }
  }

  private drawHammerEffects(): void {
    for (const effect of this.hammerEffects) {
      const progress = clamp(1 - effect.remainingMs / effect.durationMs, 0, 1)
      const travel = easeOutCubic(progress)
      const x = this.snapPx(lerp(effect.startX, effect.targetX, travel))
      const worldY = lerp(effect.startWorldY, effect.targetWorldY, travel)
      const y = this.snapPx(this.player.y - (worldY - this.run.totalDistance) * GAME_CONFIG.worldToPx)
      const size = this.layout.laneWidth * (0.56 + Math.sin(progress * Math.PI) * 0.10)

      this.ctx.save()
      this.ctx.translate(x, y)
      this.ctx.rotate(-0.72 + progress * 2.2)
      this.ctx.globalAlpha = clamp(effect.remainingMs / 80, 0, 1)
      this.drawHammerIcon(size)
      this.ctx.restore()
    }
  }

  private drawBulletEffects(): void {
    for (const effect of this.bulletEffects) {
      const progress = clamp(1 - effect.remainingMs / effect.durationMs, 0, 1)
      const travel = easeOutCubic(progress)
      const x = this.snapPx(lerp(effect.startX, effect.targetX, travel))
      const worldY = lerp(effect.startWorldY, effect.targetWorldY, travel)
      const y = this.snapPx(this.player.y - (worldY - this.run.totalDistance) * GAME_CONFIG.worldToPx)
      const tailWorldY = lerp(effect.startWorldY, effect.targetWorldY, Math.max(0, travel - 0.12))
      const tailY = this.snapPx(this.player.y - (tailWorldY - this.run.totalDistance) * GAME_CONFIG.worldToPx)

      this.ctx.save()
      this.ctx.globalAlpha = clamp(effect.remainingMs / 45, 0, 1)
      this.ctx.strokeStyle = 'rgba(255, 226, 92, 0.96)'
      this.ctx.lineWidth = 3
      this.ctx.lineCap = 'round'
      this.ctx.beginPath()
      this.ctx.moveTo(x, tailY)
      this.ctx.lineTo(x, y)
      this.ctx.stroke()
      this.ctx.fillStyle = 'rgba(255, 250, 190, 0.98)'
      this.ctx.beginPath()
      this.ctx.arc(x, y, 3, 0, Math.PI * 2)
      this.ctx.fill()
      this.ctx.restore()
    }
  }

  private drawCannonEffects(): void {
    for (const effect of this.cannonEffects) {
      const progress = clamp(1 - effect.remainingMs / effect.durationMs, 0, 1)
      const travel = easeOutCubic(progress)
      const x = this.snapPx(lerp(effect.startX, effect.targetX, travel))
      const worldY = lerp(effect.startWorldY, effect.targetWorldY, travel)
      const y = this.snapPx(this.player.y - (worldY - this.run.totalDistance) * GAME_CONFIG.worldToPx)
      const tailWorldY = lerp(effect.startWorldY, effect.targetWorldY, Math.max(0, travel - 0.16))
      const tailY = this.snapPx(this.player.y - (tailWorldY - this.run.totalDistance) * GAME_CONFIG.worldToPx)

      this.ctx.save()
      this.ctx.globalAlpha = clamp(effect.remainingMs / 70, 0, 1)
      this.ctx.strokeStyle = 'rgba(255, 159, 67, 0.85)'
      this.ctx.lineWidth = 6
      this.ctx.lineCap = 'round'
      this.ctx.beginPath()
      this.ctx.moveTo(x, tailY)
      this.ctx.lineTo(x, y)
      this.ctx.stroke()

      this.ctx.fillStyle = 'rgba(28, 32, 38, 0.96)'
      this.ctx.strokeStyle = 'rgba(255, 245, 190, 0.82)'
      this.ctx.lineWidth = 1.5
      this.ctx.beginPath()
      this.ctx.arc(x, y, Math.max(5, this.layout.laneWidth * 0.11), 0, Math.PI * 2)
      this.ctx.fill()
      this.ctx.stroke()
      this.ctx.restore()
    }
  }

  private drawHammerIcon(size: number): void {
    const ctx = this.ctx
    ctx.save()
    ctx.shadowColor = 'rgba(0, 0, 0, 0.32)'
    ctx.shadowBlur = 4
    ctx.shadowOffsetY = 2

    ctx.fillStyle = '#8b5a36'
    this.roundRect(-size * 0.055, -size * 0.08, size * 0.11, size * 0.58, 2)
    ctx.fill()
    ctx.fillStyle = '#cfd6df'
    this.roundRect(-size * 0.36, -size * 0.26, size * 0.72, size * 0.20, 3)
    ctx.fill()
    ctx.fillStyle = '#8f99a6'
    this.roundRect(-size * 0.30, -size * 0.22, size * 0.60, size * 0.06, 2)
    ctx.fill()
    ctx.restore()
  }

  private drawStageGoalLine(): void {
    if (this.isEndlessRun()) return
    if (this.mode !== 'playing' && this.mode !== 'stageComplete') return
    if (this.run.stageIndex >= GAME_CONFIG.stageDistances.length) return

    const target = GAME_CONFIG.stageDistances[this.run.stageIndex]
    const distanceToGoal = target - this.run.stageDistance
    const y = this.snapPx(this.player.y - distanceToGoal * GAME_CONFIG.worldToPx)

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
      const y = this.vehicleScreenY(vehicle) - vehicle.height / 2
      if (y > this.layout.height || y + vehicle.height < -40) continue
      const x = vehicle.x - vehicle.width / 2
      this.drawNpcCar(this.snapPx(x), this.snapPx(y), vehicle.width, vehicle.height, vehicle.color)
    }
  }

  private drawPlayer(): void {
    const rect = this.playerVisualRect()
    const abilityProgress = this.player.isAbilityActive
      ? 1 - this.player.abilityTimerMs / GAME_CONFIG.jumpDurationMs
      : 0
    const jumpLift = this.player.abilityType === 'jump'
      ? Math.sin(clamp(abilityProgress, 0, 1) * Math.PI) * GAME_CONFIG.jumpLiftPx
      : 0
    const scale = this.player.isAbilityActive && this.player.abilityType === 'jump'
      ? 1 + Math.sin(abilityProgress * Math.PI) * 0.1
      : 1
    let alpha = this.player.invincibleMs > 0 && Math.floor(this.player.invincibleMs / 100) % 2 === 0 ? 0.58 : 1

    this.ctx.save()
    this.ctx.translate(
      this.snapPx(rect.x + rect.width / 2),
      this.snapPx(rect.y + rect.height / 2 - jumpLift),
    )
    this.ctx.globalAlpha = alpha
    this.ctx.scale(scale, scale)
    this.drawCar(
      -rect.width / 2,
      -rect.height / 2,
      rect.width,
      rect.height,
      this.currentCarColor().hex,
      true,
      jumpLift,
      this.currentVehicleBrand(),
    )
    this.ctx.restore()
  }

  /** NPC car: realistic top-down sedan with readable details at small size */
  private drawNpcCar(
    x: number,
    y: number,
    width: number,
    height: number,
    color: string,
  ): void {
    const sprite = this.npcCarSprite(color, width, height)
    if (sprite) {
      this.ctx.drawImage(
        sprite.canvas as unknown as CanvasImageSource,
        x - sprite.padding,
        y - sprite.padding,
        sprite.logicalWidth,
        sprite.logicalHeight,
      )
      return
    }

    this.drawNpcCarShape(this.ctx, x, y, width, height, color)
  }

  private npcCarSprite(color: string, width: number, height: number): NpcCarSprite | null {
    if (typeof wx === 'undefined' || !wx.createCanvas) return null

    const dpr = this.layout.dpr || 1
    const roundedWidth = Math.round(width * dpr)
    const roundedHeight = Math.round(height * dpr)
    const key = `${color}:${roundedWidth}x${roundedHeight}@${dpr}`
    const cached = this.npcCarSpriteCache.get(key)
    if (cached) return cached

    const padding = Math.ceil(Math.max(width * 0.28, 12))
    const logicalWidth = Math.ceil(width + padding * 2)
    const logicalHeight = Math.ceil(height + padding * 2)
    const canvas = wx.createCanvas()
    canvas.width = Math.ceil(logicalWidth * dpr)
    canvas.height = Math.ceil(logicalHeight * dpr)

    const ctx = canvas.getContext('2d')
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    ctx.clearRect(0, 0, logicalWidth, logicalHeight)
    this.drawNpcCarShape(ctx, padding, padding, width, height, color)

    const sprite = { canvas, logicalWidth, logicalHeight, padding }
    this.npcCarSpriteCache.set(key, sprite)
    return sprite
  }

  private drawNpcCarShape(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    width: number,
    height: number,
    color: string,
  ): void {
    ctx.save()
    ctx.shadowColor = 'rgba(0, 0, 0, 0.34)'
    ctx.shadowBlur = 7
    ctx.shadowOffsetY = 5

    // Ground shadow.
    ctx.fillStyle = 'rgba(0, 0, 0, 0.24)'
    ctx.beginPath()
    ctx.ellipse(x + width / 2, y + height * 0.96, width * 0.50, height * 0.10, 0, 0, Math.PI * 2)
    ctx.fill()

    // Tires are drawn first so the body sits over them.
    const tireW = Math.max(3, width * 0.18)
    const tireH = Math.max(8, height * 0.18)
    ctx.fillStyle = 'rgba(3, 7, 12, 0.92)'
    this.roundRectOn(ctx, x - tireW * 0.42, y + height * 0.18, tireW, tireH, tireW * 0.32); ctx.fill()
    this.roundRectOn(ctx, x + width - tireW * 0.58, y + height * 0.18, tireW, tireH, tireW * 0.32); ctx.fill()
    this.roundRectOn(ctx, x - tireW * 0.42, y + height * 0.66, tireW, tireH, tireW * 0.32); ctx.fill()
    this.roundRectOn(ctx, x + width - tireW * 0.58, y + height * 0.66, tireW, tireH, tireW * 0.32); ctx.fill()
    ctx.fillStyle = 'rgba(36, 44, 54, 0.95)'
    this.roundRectOn(ctx, x - tireW * 0.18, y + height * 0.22, tireW * 0.34, tireH * 0.54, 1); ctx.fill()
    this.roundRectOn(ctx, x + width - tireW * 0.16, y + height * 0.22, tireW * 0.34, tireH * 0.54, 1); ctx.fill()
    this.roundRectOn(ctx, x - tireW * 0.18, y + height * 0.70, tireW * 0.34, tireH * 0.54, 1); ctx.fill()
    this.roundRectOn(ctx, x + width - tireW * 0.16, y + height * 0.70, tireW * 0.34, tireH * 0.54, 1); ctx.fill()

    // Main body with a flatter nose and squared rear.
    ctx.shadowBlur = 4
    ctx.shadowOffsetY = 2
    ctx.fillStyle = color
    ctx.beginPath()
    ctx.moveTo(x + width * 0.28, y + height * 0.02)
    ctx.bezierCurveTo(
      x + width * 0.39, y,
      x + width * 0.61, y,
      x + width * 0.72, y + height * 0.02,
    )
    ctx.bezierCurveTo(
      x + width * 0.91, y + height * 0.06,
      x + width * 0.96, y + height * 0.19,
      x + width * 0.91, y + height * 0.34,
    )
    ctx.lineTo(x + width * 0.86, y + height * 0.78)
    ctx.quadraticCurveTo(x + width * 0.83, y + height * 0.96, x + width * 0.66, y + height * 0.98)
    ctx.lineTo(x + width * 0.34, y + height * 0.98)
    ctx.quadraticCurveTo(x + width * 0.17, y + height * 0.96, x + width * 0.14, y + height * 0.78)
    ctx.lineTo(x + width * 0.09, y + height * 0.34)
    ctx.bezierCurveTo(
      x + width * 0.04, y + height * 0.19,
      x + width * 0.09, y + height * 0.06,
      x + width * 0.28, y + height * 0.02,
    )
    ctx.closePath()
    ctx.fill()

    // Body contour and center highlight.
    ctx.shadowBlur = 0
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.30)'
    ctx.lineWidth = Math.max(1, width * 0.035)
    ctx.stroke()
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.20)'
    ctx.lineWidth = Math.max(0.8, width * 0.025)
    ctx.beginPath()
    ctx.moveTo(x + width * 0.50, y + height * 0.12)
    ctx.lineTo(x + width * 0.50, y + height * 0.86)
    ctx.stroke()

    // Front bumper and grille.
    ctx.fillStyle = 'rgba(12, 16, 22, 0.70)'
    this.roundRectOn(ctx, x + width * 0.26, y + height * 0.045, width * 0.48, height * 0.04, 2); ctx.fill()
    ctx.fillStyle = 'rgba(210, 220, 230, 0.55)'
    this.roundRectOn(ctx, x + width * 0.34, y + height * 0.055, width * 0.32, height * 0.014, 1); ctx.fill()

    // Hood panel.
    ctx.strokeStyle = 'rgba(9, 18, 31, 0.26)'
    ctx.lineWidth = Math.max(0.8, width * 0.025)
    ctx.beginPath()
    ctx.moveTo(x + width * 0.25, y + height * 0.16)
    ctx.quadraticCurveTo(x + width * 0.50, y + height * 0.11, x + width * 0.75, y + height * 0.16)
    ctx.stroke()

    // Headlights.
    ctx.fillStyle = 'rgba(255, 245, 205, 0.96)'
    ctx.shadowColor = 'rgba(255, 243, 190, 0.58)'
    ctx.shadowBlur = 4
    this.roundRectOn(ctx, x + width * 0.14, y + height * 0.085, width * 0.24, height * 0.055, 2); ctx.fill()
    this.roundRectOn(ctx, x + width * 0.62, y + height * 0.085, width * 0.24, height * 0.055, 2); ctx.fill()
    ctx.shadowBlur = 0

    // Glass cabin: windshield, side windows, roof and rear window.
    ctx.fillStyle = 'rgba(8, 20, 36, 0.70)'
    ctx.beginPath()
    ctx.moveTo(x + width * 0.27, y + height * 0.28)
    ctx.quadraticCurveTo(x + width * 0.50, y + height * 0.23, x + width * 0.73, y + height * 0.28)
    ctx.lineTo(x + width * 0.66, y + height * 0.40)
    ctx.quadraticCurveTo(x + width * 0.50, y + height * 0.43, x + width * 0.34, y + height * 0.40)
    ctx.closePath()
    ctx.fill()

    ctx.fillStyle = 'rgba(11, 26, 43, 0.74)'
    this.roundRectOn(ctx, x + width * 0.30, y + height * 0.41, width * 0.40, height * 0.18, Math.max(2, width * 0.08)); ctx.fill()
    ctx.fillStyle = 'rgba(5, 15, 27, 0.56)'
    this.roundRectOn(ctx, x + width * 0.16, y + height * 0.43, width * 0.12, height * 0.19, 2); ctx.fill()
    this.roundRectOn(ctx, x + width * 0.72, y + height * 0.43, width * 0.12, height * 0.19, 2); ctx.fill()

    ctx.fillStyle = 'rgba(8, 20, 36, 0.58)'
    ctx.beginPath()
    ctx.moveTo(x + width * 0.33, y + height * 0.62)
    ctx.lineTo(x + width * 0.67, y + height * 0.62)
    ctx.quadraticCurveTo(x + width * 0.65, y + height * 0.71, x + width * 0.50, y + height * 0.74)
    ctx.quadraticCurveTo(x + width * 0.35, y + height * 0.71, x + width * 0.33, y + height * 0.62)
    ctx.closePath()
    ctx.fill()

    ctx.fillStyle = 'rgba(255, 255, 255, 0.22)'
    ctx.beginPath()
    ctx.moveTo(x + width * 0.36, y + height * 0.30)
    ctx.lineTo(x + width * 0.48, y + height * 0.29)
    ctx.lineTo(x + width * 0.43, y + height * 0.38)
    ctx.lineTo(x + width * 0.33, y + height * 0.39)
    ctx.closePath()
    ctx.fill()

    // Mirrors.
    ctx.fillStyle = 'rgba(9, 18, 31, 0.72)'
    this.roundRectOn(ctx, x - width * 0.04, y + height * 0.32, width * 0.12, height * 0.055, 2); ctx.fill()
    this.roundRectOn(ctx, x + width * 0.92, y + height * 0.32, width * 0.12, height * 0.055, 2); ctx.fill()

    // Rear bumper and tail lights.
    ctx.fillStyle = 'rgba(10, 14, 20, 0.58)'
    this.roundRectOn(ctx, x + width * 0.24, y + height * 0.935, width * 0.52, height * 0.035, 2); ctx.fill()
    ctx.fillStyle = 'rgba(228, 32, 32, 0.96)'
    ctx.shadowColor = 'rgba(228, 32, 32, 0.68)'
    ctx.shadowBlur = 3
    this.roundRectOn(ctx, x + width * 0.15, y + height * 0.905, width * 0.14, height * 0.04, 2); ctx.fill()
    this.roundRectOn(ctx, x + width * 0.71, y + height * 0.905, width * 0.14, height * 0.04, 2); ctx.fill()
    ctx.shadowBlur = 0
    ctx.fillStyle = 'rgba(255, 120, 86, 0.74)'
    this.roundRectOn(ctx, x + width * 0.17, y + height * 0.916, width * 0.10, height * 0.015, 1); ctx.fill()
    this.roundRectOn(ctx, x + width * 0.73, y + height * 0.916, width * 0.10, height * 0.015, 1); ctx.fill()

    ctx.restore()
  }

  private drawCar(
    x: number,
    y: number,
    width: number,
    height: number,
    color: string,
    isPlayer: boolean,
    lift: number,
    brand: VehicleBrand,
  ): void {
    const ctx = this.ctx
    const vs = brand.visualStyle
    ctx.save()
    const glowBase = vs.glowColor ?? (isPlayer ? 'rgba(39, 245, 209, 0.48)' : 'rgba(0, 0, 0, 0.36)')
    ctx.shadowColor = glowBase
    ctx.shadowBlur = isPlayer ? 10 + vs.gloss * 16 : 8
    ctx.shadowOffsetY = isPlayer ? 10 + lift * 0.18 : 8

    // --- Ground shadow ---
    ctx.fillStyle = isPlayer ? 'rgba(0, 0, 0, 0.18)' : 'rgba(0, 0, 0, 0.28)'
    ctx.beginPath()
    ctx.ellipse(
      x + width / 2,
      y + height + (isPlayer ? 0 : 2),
      width * (isPlayer ? 0.32 : 0.44),
      isPlayer ? 5 : 9,
      0,
      0,
      Math.PI * 2,
    )
    ctx.fill()

    // --- Wheel arches (dark cutouts on both sides) ---
    ctx.fillStyle = isPlayer ? 'rgba(2, 6, 12, 0.58)' : 'rgba(0, 0, 0, 0.30)'
    const archW = width * (isPlayer ? 0.10 : 0.16)
    const archH = height * (isPlayer ? 0.085 : 0.12)
    const archOffset = isPlayer ? 0.1 : 0.3
    ctx.beginPath(); ctx.ellipse(x - archW * archOffset, y + height * 0.30, archW, archH, 0, 0, Math.PI * 2); ctx.fill()
    ctx.beginPath(); ctx.ellipse(x + width + archW * archOffset, y + height * 0.30, archW, archH, 0, 0, Math.PI * 2); ctx.fill()
    ctx.beginPath(); ctx.ellipse(x - archW * archOffset, y + height * 0.70, archW, archH, 0, 0, Math.PI * 2); ctx.fill()
    ctx.beginPath(); ctx.ellipse(x + width + archW * archOffset, y + height * 0.70, archW, archH, 0, 0, Math.PI * 2); ctx.fill()

    // --- Main body: pointed front, tapered rear ---
    ctx.shadowBlur = isPlayer ? 10 + vs.gloss * 8 : 4
    ctx.shadowOffsetY = 2
    ctx.fillStyle = color
    this.drawCarBodyPath(ctx, x, y, width, height, vs.bodyShape)
    ctx.fill()

    // --- Body edge highlight / contour line ---
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.35)'
    ctx.lineWidth = Math.max(1, width * 0.03)
    ctx.stroke()

    // --- Center accent racing stripe ---
    // Racing stripes (tier-dependent count).
    if (vs.racingStripes > 0) {
      ctx.shadowBlur = 0
      ctx.fillStyle = 'rgba(255, 255, 255, 0.22)'
      const stripeW = width * 0.05
      const gap = vs.racingStripes >= 2 ? width * 0.04 : 0
      const center = x + width * 0.5
      for (let i = 0; i < vs.racingStripes; i++) {
        const sx = center - gap / 2 - stripeW + i * (stripeW + gap)
        ctx.beginPath()
        ctx.moveTo(sx, y + height * 0.30)
        ctx.lineTo(sx + stripeW, y + height * 0.30)
        ctx.lineTo(sx + stripeW * 0.95, y + height * 0.80)
        ctx.lineTo(sx - stripeW * 0.05, y + height * 0.80)
        ctx.closePath()
        ctx.fill()
      }
    } else {
      ctx.shadowBlur = 0
      ctx.fillStyle = 'rgba(255, 255, 255, 0.22)'
      ctx.beginPath()
      ctx.moveTo(x + width * 0.45, y + height * 0.30)
      ctx.lineTo(x + width * 0.55, y + height * 0.30)
      ctx.lineTo(x + width * 0.54, y + height * 0.80)
      ctx.lineTo(x + width * 0.46, y + height * 0.80)
      ctx.closePath()
      ctx.fill()
    }

    // --- Windshield / front window ---
    ctx.fillStyle = isPlayer ? 'rgba(8, 20, 36, 0.78)' : 'rgba(8, 20, 36, 0.58)'
    ctx.beginPath()
    ctx.moveTo(x + width * 0.26, y + height * 0.28)
    ctx.quadraticCurveTo(x + width * 0.5, y + height * 0.24, x + width * 0.74, y + height * 0.28)
    ctx.lineTo(x + width * 0.70, y + height * 0.40)
    ctx.quadraticCurveTo(x + width * 0.5, y + height * 0.43, x + width * 0.30, y + height * 0.40)
    ctx.closePath()
    ctx.fill()
    // Windshield reflection glint
    ctx.fillStyle = 'rgba(255, 255, 255, 0.32)'
    ctx.beginPath()
    ctx.moveTo(x + width * 0.34, y + height * 0.30)
    ctx.lineTo(x + width * 0.44, y + height * 0.30)
    ctx.lineTo(x + width * 0.42, y + height * 0.38)
    ctx.lineTo(x + width * 0.32, y + height * 0.38)
    ctx.closePath()
    ctx.fill()

    // --- Rear window ---
    ctx.fillStyle = isPlayer ? 'rgba(8, 20, 36, 0.65)' : 'rgba(8, 20, 36, 0.45)'
    ctx.beginPath()
    ctx.moveTo(x + width * 0.30, y + height * 0.58)
    ctx.lineTo(x + width * 0.70, y + height * 0.58)
    ctx.quadraticCurveTo(x + width * 0.68, y + height * 0.67, x + width * 0.5, y + height * 0.69)
    ctx.quadraticCurveTo(x + width * 0.32, y + height * 0.67, x + width * 0.30, y + height * 0.58)
    ctx.closePath()
    ctx.fill()

    // --- Side rearview mirrors ---
    ctx.fillStyle = color
    this.roundRect(x - width * 0.04, y + height * 0.31, width * 0.08, height * 0.06, 2); ctx.fill()
    this.roundRect(x + width * 0.96, y + height * 0.31, width * 0.08, height * 0.06, 2); ctx.fill()
    // Mirror shine
    ctx.fillStyle = 'rgba(255, 255, 255, 0.35)'
    this.roundRect(x - width * 0.03, y + height * 0.32, width * 0.06, height * 0.03, 1); ctx.fill()
    this.roundRect(x + width * 0.97, y + height * 0.32, width * 0.04, height * 0.03, 1); ctx.fill()

    // --- Headlights (front) ---
    ctx.fillStyle = 'rgba(255, 252, 225, 0.95)'
    ctx.shadowColor = 'rgba(255, 250, 200, 0.6)'
    ctx.shadowBlur = 4
    ctx.beginPath(); ctx.ellipse(x + width * 0.22, y + height * 0.08, width * 0.10, height * 0.045, 0, 0, Math.PI * 2); ctx.fill()
    ctx.beginPath(); ctx.ellipse(x + width * 0.78, y + height * 0.08, width * 0.10, height * 0.045, 0, 0, Math.PI * 2); ctx.fill()
    ctx.shadowBlur = 0

    // --- Tail lights (rear) — red ---
    ctx.fillStyle = 'rgba(220, 30, 30, 0.95)'
    ctx.shadowColor = 'rgba(220, 30, 30, 0.6)'
    ctx.shadowBlur = 3
    this.roundRect(x + width * 0.14, y + height * 0.912, width * 0.15, height * 0.035, 2); ctx.fill()
    this.roundRect(x + width * 0.71, y + height * 0.912, width * 0.15, height * 0.035, 2); ctx.fill()
    ctx.shadowBlur = 0
    // Tail light inner glow
    ctx.fillStyle = 'rgba(255, 90, 60, 0.7)'
    this.roundRect(x + width * 0.165, y + height * 0.921, width * 0.10, height * 0.014, 1); ctx.fill()
    this.roundRect(x + width * 0.735, y + height * 0.921, width * 0.10, height * 0.014, 1); ctx.fill()

    // --- Badge text (player only) ---
    if (isPlayer && brand.badgeText) {
      ctx.fillStyle = 'rgba(6, 17, 31, 0.74)'
      this.roundRect(x + width * 0.16, y + height * 0.50, width * 0.68, height * 0.10, 4)
      ctx.fill()
      ctx.fillStyle = '#f3fbff'
      ctx.font = `900 ${Math.max(8, Math.min(11, width * 0.22))}px "Trebuchet MS", "Noto Sans SC", sans-serif`
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      ctx.fillText(brand.badgeText, x + width / 2, y + height * 0.55)
      ctx.textBaseline = 'alphabetic'
    }
    this.drawCarExtras(x, y, width, height, color, isPlayer, brand)
    ctx.restore()
  }

  /** Draws the car body silhouette based on shape tier. */
  private drawCarBodyPath(
    ctx: CanvasRenderingContext2D,
    x: number, y: number, width: number, height: number,
    shape: string,
  ): void {
    ctx.beginPath()
    switch (shape) {
      case 'box': {
        const nx = width * 0.18
        ctx.moveTo(x + nx, y + height * 0.04)
        ctx.lineTo(x + width - nx, y + height * 0.04)
        ctx.lineTo(x + width * 0.92, y + height * 0.12)
        ctx.lineTo(x + width * 0.92, y + height * 0.88)
        ctx.quadraticCurveTo(x + width * 0.90, y + height * 0.96, x + width * 0.78, y + height * 0.96)
        ctx.lineTo(x + width * 0.22, y + height * 0.96)
        ctx.quadraticCurveTo(x + width * 0.10, y + height * 0.96, x + width * 0.08, y + height * 0.88)
        ctx.lineTo(x + width * 0.08, y + height * 0.12)
        ctx.closePath()
        break
      }
      case 'sedan': {
        ctx.moveTo(x + width * 0.5, y)
        ctx.bezierCurveTo(
          x + width * 0.78, y + height * 0.02,
          x + width * 0.92, y + height * 0.16,
          x + width * 0.88, y + height * 0.32,
        )
        ctx.lineTo(x + width * 0.80, y + height * 0.72)
        ctx.quadraticCurveTo(x + width * 0.78, y + height * 0.94, x + width * 0.66, y + height * 0.96)
        ctx.lineTo(x + width * 0.34, y + height * 0.96)
        ctx.quadraticCurveTo(x + width * 0.22, y + height * 0.94, x + width * 0.20, y + height * 0.72)
        ctx.lineTo(x + width * 0.12, y + height * 0.32)
        ctx.bezierCurveTo(
          x + width * 0.08, y + height * 0.16,
          x + width * 0.22, y + height * 0.02,
          x + width * 0.5, y,
        )
        ctx.closePath()
        break
      }
      case 'sport': {
        ctx.moveTo(x + width * 0.5, y)
        ctx.bezierCurveTo(
          x + width * 0.85, y + height * 0.03,
          x + width * 0.97, y + height * 0.20,
          x + width * 0.94, y + height * 0.36,
        )
        ctx.lineTo(x + width * 0.86, y + height * 0.68)
        ctx.quadraticCurveTo(x + width * 0.84, y + height * 0.92, x + width * 0.70, y + height * 0.96)
        ctx.lineTo(x + width * 0.30, y + height * 0.96)
        ctx.quadraticCurveTo(x + width * 0.16, y + height * 0.92, x + width * 0.14, y + height * 0.68)
        ctx.lineTo(x + width * 0.06, y + height * 0.36)
        ctx.bezierCurveTo(
          x + width * 0.03, y + height * 0.20,
          x + width * 0.15, y + height * 0.03,
          x + width * 0.5, y,
        )
        ctx.closePath()
        break
      }
      case 'super': {
        ctx.moveTo(x + width * 0.5, y)
        ctx.bezierCurveTo(
          x + width * 0.88, y + height * 0.04,
          x + width * 0.98, y + height * 0.22,
          x + width * 0.95, y + height * 0.38,
        )
        ctx.lineTo(x + width * 0.88, y + height * 0.64)
        ctx.quadraticCurveTo(x + width * 0.86, y + height * 0.88, x + width * 0.72, y + height * 0.96)
        ctx.lineTo(x + width * 0.28, y + height * 0.96)
        ctx.quadraticCurveTo(x + width * 0.14, y + height * 0.88, x + width * 0.12, y + height * 0.64)
        ctx.lineTo(x + width * 0.05, y + height * 0.38)
        ctx.bezierCurveTo(
          x + width * 0.02, y + height * 0.22,
          x + width * 0.12, y + height * 0.04,
          x + width * 0.5, y,
        )
        ctx.closePath()
        break
      }
      case 'hyper': {
        ctx.moveTo(x + width * 0.5, y)
        ctx.bezierCurveTo(
          x + width * 0.90, y + height * 0.05,
          x + width * 0.98, y + height * 0.24,
          x + width * 0.95, y + height * 0.40,
        )
        ctx.lineTo(x + width * 0.90, y + height * 0.60)
        ctx.quadraticCurveTo(x + width * 0.88, y + height * 0.86, x + width * 0.74, y + height * 0.96)
        ctx.lineTo(x + width * 0.26, y + height * 0.96)
        ctx.quadraticCurveTo(x + width * 0.12, y + height * 0.86, x + width * 0.10, y + height * 0.60)
        ctx.lineTo(x + width * 0.05, y + height * 0.40)
        ctx.bezierCurveTo(
          x + width * 0.02, y + height * 0.24,
          x + width * 0.10, y + height * 0.05,
          x + width * 0.5, y,
        )
        ctx.closePath()
        break
      }
    }
  }

  /** Tier-specific decorations: spoiler, light bar, trim, hood scoop, underglow, neon. */
  private drawCarExtras(
    x: number, y: number, width: number, height: number,
    color: string, isPlayer: boolean, brand: VehicleBrand,
  ): void {
    const ctx = this.ctx
    const vs = brand.visualStyle

    // --- Underglow (premium tiers) ---
    if (vs.underglow && vs.glowColor) {
      ctx.save()
      ctx.globalAlpha = 0.32
      ctx.fillStyle = vs.glowColor
      ctx.shadowColor = vs.glowColor
      ctx.shadowBlur = 18
      ctx.beginPath()
      ctx.ellipse(x + width / 2, y + height + 6, width * 0.55, 6, 0, 0, Math.PI * 2)
      ctx.fill()
      ctx.restore()
    }

    // --- Spoiler (sport+) ---
    if (vs.spoiler) {
      const spoilerW = width * 0.72
      const spoilerH = Math.max(2, height * 0.035)
      const sx = x + (width - spoilerW) / 2
      const sy = y + height * 0.94
      ctx.fillStyle = vs.trimLevel >= 2 ? 'rgba(20, 24, 30, 0.92)' : 'rgba(40, 48, 58, 0.88)'
      this.roundRect(sx, sy, spoilerW, spoilerH, spoilerH * 0.4)
      ctx.fill()
      // Spoiler stands
      const standW = Math.max(1.5, width * 0.03)
      const standH = Math.max(3, height * 0.05)
      ctx.fillStyle = vs.trimLevel >= 2 ? 'rgba(160, 170, 180, 0.7)' : 'rgba(80, 90, 100, 0.6)'
      ctx.fillRect(sx + spoilerW * 0.2, sy + spoilerH, standW, standH)
      ctx.fillRect(sx + spoilerW * 0.78, sy + spoilerH, standW, standH)
      // Lip on top of spoiler for high tiers
      if (vs.trimLevel >= 3) {
        ctx.fillStyle = 'rgba(255, 217, 94, 0.6)'
        this.roundRect(sx + spoilerW * 0.1, sy - 1, spoilerW * 0.8, 1.5, 1)
        ctx.fill()
      }
    }

    // --- Hood scoop (sport+ with scoop) ---
    if (vs.hoodScoop) {
      const scoopW = width * 0.12
      const scoopH = height * 0.08
      const sx = x + (width - scoopW) / 2
      const sy = y + height * 0.18
      ctx.fillStyle = 'rgba(8, 12, 18, 0.6)'
      this.roundRect(sx, sy, scoopW, scoopH, 2)
      ctx.fill()
      ctx.fillStyle = 'rgba(0, 0, 0, 0.4)'
      ctx.fillRect(sx + scoopW * 0.3, sy + scoopH * 0.3, scoopW * 0.4, scoopH * 0.4)
    }

    // --- LED light bar across rear (premium tiers) ---
    if (vs.lightBar && vs.glowColor) {
      ctx.save()
      ctx.shadowColor = vs.glowColor
      ctx.shadowBlur = 6
      ctx.fillStyle = vs.glowColor
      this.roundRect(x + width * 0.18, y + height * 0.92, width * 0.64, height * 0.018, 2)
      ctx.fill()
      ctx.restore()
    }

    // --- Trim accents (chrome / carbon / gold) ---
    if (vs.trimLevel >= 1) {
      const trimColor = vs.trimLevel === 3
        ? 'rgba(255, 217, 94, 0.55)'
        : vs.trimLevel === 2
          ? 'rgba(30, 36, 44, 0.7)'
          : 'rgba(220, 230, 240, 0.45)'
      // Side character line
      ctx.strokeStyle = trimColor
      ctx.lineWidth = Math.max(1, width * 0.018)
      ctx.beginPath()
      ctx.moveTo(x + width * 0.08, y + height * 0.46)
      ctx.lineTo(x + width * 0.92, y + height * 0.46)
      ctx.stroke()
      ctx.beginPath()
      ctx.moveTo(x + width * 0.08, y + height * 0.52)
      ctx.lineTo(x + width * 0.92, y + height * 0.52)
      ctx.stroke()
    }

    // --- Neon accent glow on body sides (top tiers) ---
    if (vs.neonAccent && vs.glowColor) {
      ctx.save()
      ctx.globalAlpha = 0.5
      ctx.strokeStyle = vs.glowColor
      ctx.shadowColor = vs.glowColor
      ctx.shadowBlur = 8
      ctx.lineWidth = Math.max(1, width * 0.02)
      ctx.beginPath()
      ctx.moveTo(x + width * 0.06, y + height * 0.35)
      ctx.lineTo(x + width * 0.06, y + height * 0.68)
      ctx.stroke()
      ctx.beginPath()
      ctx.moveTo(x + width * 0.94, y + height * 0.35)
      ctx.lineTo(x + width * 0.94, y + height * 0.68)
      ctx.stroke()
      ctx.restore()
    }

    // --- Gloss highlight overlay (higher tiers get more shine) ---
    if (vs.gloss > 0.4) {
      ctx.save()
      ctx.globalAlpha = (vs.gloss - 0.4) * 0.5
      const grad = ctx.createLinearGradient(x, y, x + width, y + height)
      grad.addColorStop(0, 'rgba(255, 255, 255, 0.28)')
      grad.addColorStop(0.4, 'rgba(255, 255, 255, 0.04)')
      grad.addColorStop(0.6, 'rgba(255, 255, 255, 0.04)')
      grad.addColorStop(1, 'rgba(255, 255, 255, 0.18)')
      ctx.fillStyle = grad
      this.drawCarBodyPath(ctx, x, y, width, height, vs.bodyShape)
      ctx.fill()
      ctx.restore()
    }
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
    this.ctx.fillText(
      this.isEndlessRun()
        ? formatDistance(this.run.totalDistance)
        : formatTime(GAME_CONFIG.maxRunMs - this.run.elapsedMs),
      centerX,
      hudTop + 22,
    )

    const progress = this.isEndlessRun()
      ? (this.run.totalDistance % GAME_CONFIG.stageDistances[0]) / GAME_CONFIG.stageDistances[0]
      : this.run.stageDistance / GAME_CONFIG.stageDistances[this.run.stageIndex]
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
      this.isEndlessRun()
        ? `无尽 · ${formatTime(this.run.elapsedMs)} · 速 ${Math.round(this.currentPlayerSpeed())} · ${this.currentVehicleBrand().abilityIcon}${this.player.abilityCharges}`
        : `${this.run.stageIndex + 1}/3 ${this.currentStageDifficulty().name}  ·  速 ${Math.round(this.currentPlayerSpeed())}  ·  ${this.currentVehicleBrand().abilityIcon}${this.player.abilityCharges}`,
      centerX,
      hudTop + 53,
    )

    // Active effect indicators
    const effects: string[] = []
    if (this.player.laserMs > 0) effects.push(`⚡ ${Math.ceil(this.player.laserMs / 1000)}s`)
    if (effects.length > 0) {
      this.ctx.fillStyle = GAME_CONFIG.colors.skill
      this.ctx.font = '700 12px "Noto Sans SC", sans-serif'
      this.ctx.fillText(effects.join('  '), centerX, hudTop + 68)
    }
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
    const abilityBrand = this.currentVehicleBrand()
    const abilityDisabled = this.player.abilityCharges <= 0
      || this.player.isAbilityActive
      || this.player.laserMs > 0
    this.drawButton({
      id: 'ability',
      x: middleX,
      y: row1,
      width: middleWidth,
      height: buttonHeight * 2 + 12,
      label: `${abilityBrand.abilityName}\n${this.player.abilityCharges}`,
      variant: 'gold',
      disabled: abilityDisabled,
      payload: abilityBrand.ability,
    })
    this.drawButton({
      id: 'boost',
      x: rightX,
      y: row1,
      width: sideWidth,
      height: buttonHeight,
      label: '油门',
      variant: 'orange',
    })
    this.drawPedalIcon(rightX, row1, sideWidth, buttonHeight, 'gas')
    this.drawButton({
      id: 'slow',
      x: rightX,
      y: row2,
      width: sideWidth,
      height: buttonHeight,
      label: '刹车',
      variant: 'cyan',
    })
    this.drawPedalIcon(rightX, row2, sideWidth, buttonHeight, 'brake')

    this.ctx.fillStyle = 'rgba(6, 17, 31, 0.52)'
    this.ctx.fillRect(0, row2 + buttonHeight + 8, width, safeBottom + 16)
  }

  private drawPedalIcon(x: number, y: number, w: number, h: number, kind: 'gas' | 'brake'): void {
    const cx = x + w / 2
    const cy = y + h / 2
    const size = Math.min(w, h) * 0.28
    this.ctx.save()
    this.ctx.fillStyle = '#09121f'
    this.ctx.strokeStyle = '#09121f'
    this.ctx.lineWidth = 2
    this.ctx.lineJoin = 'round'
    if (kind === 'gas') {
      // Gas pedal: upward chevron (accelerate / go faster)
      this.ctx.beginPath()
      this.ctx.moveTo(cx - size, cy + size * 0.7)
      this.ctx.lineTo(cx, cy - size * 0.7)
      this.ctx.lineTo(cx + size, cy + size * 0.7)
      this.ctx.closePath()
      this.ctx.fill()
    } else {
      // Brake: downward chevron (slow down / stop)
      this.ctx.beginPath()
      this.ctx.moveTo(cx - size, cy - size * 0.7)
      this.ctx.lineTo(cx, cy + size * 0.7)
      this.ctx.lineTo(cx + size, cy - size * 0.7)
      this.ctx.closePath()
      this.ctx.fill()
    }
    this.ctx.restore()
  }

  private drawStatusPill(x: number, y: number, width: number, height: number): void {
    const label =
      this.player.speedMode === 'boost'
        ? `油门 ${Math.round(this.player.boostSpeed)}`
        : this.player.speedMode === 'slow'
          ? '刹车中'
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
    this.ctx.fillText('竞速比用时，无尽比路程', width / 2, safeTop + 104)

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
    this.ctx.fillText('最佳成绩', width / 2, cardY + 30)
    this.ctx.fillStyle = GAME_CONFIG.colors.skill
    this.ctx.font = '900 23px "Trebuchet MS", sans-serif'
    this.ctx.fillText(
      `竞速 ${this.bestScore?.finished ? formatResultTime(this.bestScore.bestTimeMs) : '--'}`,
      width / 2,
      cardY + 66,
    )
    this.ctx.fillStyle = GAME_CONFIG.colors.textSub
    this.ctx.font = '600 12px "Noto Sans SC", sans-serif'
    this.ctx.fillText(
      `无尽 ${this.bestEndlessScore?.bestDistance ? formatDistance(this.bestEndlessScore.bestDistance) : '--'}`,
      width / 2,
      cardY + 98,
    )

    const buttonY = height - this.layout.safeBottom - 222
    const startGap = 10
    const startW = (width - 68 - startGap) / 2
    this.ctx.fillStyle = GAME_CONFIG.colors.textSub
    this.ctx.font = '800 13px "Noto Sans SC", sans-serif'
    this.ctx.fillText('选择游戏模式', width / 2, buttonY - 14)
    this.drawButton({
      id: 'start',
      x: 34,
      y: buttonY,
      width: startW,
      height: 62,
      label: '竞速模式\n比用时',
      variant: 'success',
      payload: 'race',
    })
    this.drawButton({
      id: 'start',
      x: 34 + startW + startGap,
      y: buttonY,
      width: startW,
      height: 62,
      label: '无尽模式\n比路程',
      variant: 'gold',
      payload: 'endless',
    })
    const smallGap = 8
    const smallW = (width - 68 - smallGap * 2) / 3
    this.drawButton({
      id: 'rank',
      x: 34,
      y: buttonY + 76,
      width: smallW,
      height: 54,
      label: '好友榜',
      variant: 'ghost',
    })
    this.drawButton({
      id: 'profile',
      x: 34 + smallW + smallGap,
      y: buttonY + 76,
      width: smallW,
      height: 54,
      label: '我的',
      variant: 'gold',
    })
    this.drawButton({
      id: 'help',
      x: 34 + (smallW + smallGap) * 2,
      y: buttonY + 76,
      width: smallW,
      height: 54,
      label: '玩法',
      variant: 'ghost',
    })
  }

  private drawProfile(): void {
    const { width, height, safeTop, safeBottom } = this.layout
    this.ctx.fillStyle = 'rgba(3, 9, 18, 0.9)'
    this.ctx.fillRect(0, 0, width, height)

    this.ctx.textAlign = 'left'
    this.ctx.fillStyle = GAME_CONFIG.colors.textMain
    this.ctx.font = '900 28px "Trebuchet MS", "Noto Sans SC", sans-serif'
    this.ctx.fillText('我的车辆', 24, safeTop + 36)

    this.ctx.textAlign = 'right'
    this.ctx.fillStyle = GAME_CONFIG.colors.skill
    this.ctx.font = '900 20px "Trebuchet MS", sans-serif'
    this.ctx.fillText(`${Math.floor(this.profile.coinBalance)} 金币`, width - 24, safeTop + 34)

    this.drawButton({
      id: 'checkIn',
      x: width - 118,
      y: safeTop + 48,
      width: 94,
      height: 36,
      label: this.profile.canCheckInToday ? '签到' : '已签到',
      variant: this.profile.canCheckInToday ? 'success' : 'ghost',
      disabled: !this.profile.canCheckInToday,
    })

    const vehicle = GAME_CONFIG.vehicleBrands.find((item) => item.id === this.previewVehicleId) ?? this.currentVehicleBrand()
    const color = this.currentCarColor()
    const owned = this.profile.ownedVehicleIds.includes(vehicle.id)
    const equipped = this.profile.equippedVehicleId === vehicle.id
    const previous = GAME_CONFIG.vehicleBrands.find((item) => item.tier === vehicle.tier - 1)
    const lockedByTier = previous ? !this.profile.ownedVehicleIds.includes(previous.id) : false
    const unlockText = vehicle.unlockCost > 0 ? `${vehicle.unlockCost}金币` : '免费'
    const vehicleState = equipped ? '已装备' : owned ? '已拥有' : lockedByTier ? '需上一层' : '可兑换'
    const topSpeed = Math.round(GAME_CONFIG.stageDifficulty[GAME_CONFIG.stageDifficulty.length - 1].maxBoostSpeed * vehicle.speedMultiplier)
    const previewX = 22
    const previewY = safeTop + 94
    const previewW = width - 44
    const previewH = 126
    this.ctx.fillStyle = 'rgba(9, 18, 31, 0.86)'
    this.roundRect(previewX, previewY, previewW, previewH, 10)
    this.ctx.fill()
    this.ctx.strokeStyle = GAME_CONFIG.colors.panelBorder
    this.ctx.stroke()

    this.ctx.save()
    this.ctx.translate(previewX + 58, previewY + 26)
    this.drawCar(0, 0, 48, 78, color.hex, true, 0, vehicle)
    this.ctx.restore()

    this.ctx.textAlign = 'left'
    this.ctx.fillStyle = GAME_CONFIG.colors.textMain
    this.ctx.font = '900 20px "Noto Sans SC", sans-serif'
    this.ctx.fillText(vehicle.name, previewX + 126, previewY + 42)
    this.ctx.fillStyle = GAME_CONFIG.colors.textSub
    this.ctx.font = '700 13px "Noto Sans SC", sans-serif'
    this.ctx.fillText(`层级 ${vehicle.tier}/${GAME_CONFIG.vehicleBrands.length}  ·  极速 ${topSpeed}`, previewX + 126, previewY + 68)
    this.drawAbilityIconBadge(vehicle.ability, previewX + 134, previewY + 88, 24)
    this.ctx.fillStyle = GAME_CONFIG.colors.textSub
    this.ctx.font = '700 13px "Noto Sans SC", sans-serif'
    this.ctx.textAlign = 'left'
    this.ctx.fillText(
      this.fitText(`${vehicle.abilityName} · ${vehicle.abilityDesc}`, previewW - 158),
      previewX + 150,
      previewY + 92,
    )
    this.ctx.fillText(
      this.fitText(
        this.profileLoading ? '正在同步云端档案...' : `${vehicleState} · 解锁 ${unlockText} · ${color.name}`,
        previewW - 134,
      ),
      previewX + 126,
      previewY + 116,
    )

    this.drawColorPicker(safeTop + 238)
    this.drawVehicleGarage(safeTop + 304)

    this.drawButton({
      id: 'back',
      x: 28,
      y: height - safeBottom - 72,
      width: width - 56,
      height: 48,
      label: '返回',
      variant: 'ghost',
    })
  }

  private drawColorPicker(y: number): void {
    const { width } = this.layout
    this.ctx.textAlign = 'left'
    this.ctx.fillStyle = GAME_CONFIG.colors.textSub
    this.ctx.font = '800 13px "Noto Sans SC", sans-serif'
    this.ctx.fillText('颜色选择', 24, y - 10)

    const size = Math.min(30, (width - 48 - 9 * 7) / 10)
    const gap = (width - 48 - size * GAME_CONFIG.carColors.length) / (GAME_CONFIG.carColors.length - 1)
    GAME_CONFIG.carColors.forEach((color, index) => {
      const x = 24 + index * (size + gap)
      const selected = color.id === this.profile.selectedColorId
      this.buttons.push({
        id: 'color',
        x,
        y,
        width: size,
        height: size,
        label: '',
        payload: color.id,
      })
      this.ctx.fillStyle = color.hex
      this.roundRect(x, y, size, size, size / 2)
      this.ctx.fill()
      this.ctx.strokeStyle = selected ? GAME_CONFIG.colors.skill : 'rgba(255, 255, 255, 0.22)'
      this.ctx.lineWidth = selected ? 3 : 1.5
      this.ctx.stroke()
    })
    this.ctx.lineWidth = 1
  }

  private drawVehicleGarage(y: number): void {
    const { width, height, safeBottom } = this.layout
    this.ctx.textAlign = 'left'
    this.ctx.fillStyle = GAME_CONFIG.colors.textSub
    this.ctx.font = '800 13px "Noto Sans SC", sans-serif'
    this.ctx.fillText('品牌车库', 24, y - 10)

    const gap = 8
    const cardW = (width - 48 - gap) / 2
    const availableH = Math.max(240, height - safeBottom - y - 90)
    const cardH = Math.min(52, (availableH - gap * 4) / 5)

    GAME_CONFIG.vehicleBrands.forEach((vehicle, index) => {
      const col = index % 2
      const row = Math.floor(index / 2)
      const x = 24 + col * (cardW + gap)
      const cardY = y + row * (cardH + gap)
      const owned = this.profile.ownedVehicleIds.includes(vehicle.id)
      const equipped = this.profile.equippedVehicleId === vehicle.id
      const previewing = (this.previewVehicleId ?? this.profile.equippedVehicleId) === vehicle.id
      const previous = GAME_CONFIG.vehicleBrands.find((item) => item.tier === vehicle.tier - 1)
      const lockedByTier = previous ? !this.profile.ownedVehicleIds.includes(previous.id) : false

      this.buttons.push({
        id: 'vehicle',
        x,
        y: cardY,
        width: cardW,
        height: cardH,
        label: '',
        payload: vehicle.id,
      })

      this.ctx.fillStyle = equipped
        ? 'rgba(255, 217, 94, 0.22)'
        : owned
          ? 'rgba(39, 245, 209, 0.13)'
          : 'rgba(255, 255, 255, 0.07)'
      this.roundRect(x, cardY, cardW, cardH, 8)
      this.ctx.fill()
      this.ctx.strokeStyle = equipped
        ? 'rgba(255, 217, 94, 0.72)'
        : previewing
          ? 'rgba(78, 197, 255, 0.62)'
          : GAME_CONFIG.colors.panelBorder
      this.ctx.lineWidth = previewing || equipped ? 2 : 1
      this.ctx.stroke()
      this.ctx.lineWidth = 1

      this.ctx.fillStyle = GAME_CONFIG.colors.textMain
      this.ctx.font = '900 14px "Noto Sans SC", sans-serif'
      this.ctx.textAlign = 'left'
      this.drawAbilityIconBadge(vehicle.ability, x + 19, cardY + 20, 22)
      this.ctx.fillStyle = GAME_CONFIG.colors.textMain
      this.ctx.font = '900 14px "Noto Sans SC", sans-serif'
      this.ctx.fillText(vehicle.name, x + 34, cardY + 20)

      const priceText = vehicle.unlockCost > 0 ? `${vehicle.unlockCost}金币` : '免费'
      this.ctx.fillStyle = owned ? GAME_CONFIG.colors.textSub : GAME_CONFIG.colors.skill
      this.ctx.font = '800 11px "Noto Sans SC", sans-serif'
      this.ctx.textAlign = 'right'
      this.ctx.fillText(priceText, x + cardW - 10, cardY + 20)

      const status = equipped
          ? '已装备'
          : owned
            ? '使用'
            : lockedByTier
              ? '需上一层解锁'
              : previewing
                ? '再次点击兑换'
                : '可兑换'
      this.ctx.fillStyle = equipped ? GAME_CONFIG.colors.skill : owned ? GAME_CONFIG.colors.success : GAME_CONFIG.colors.textSub
      this.ctx.font = '700 11px "Noto Sans SC", sans-serif'
      this.ctx.textAlign = 'left'
      this.ctx.fillText(`+${Math.round((vehicle.speedMultiplier - 1) * 100)}% · ${status}`, x + 10, cardY + cardH - 12)
    })
  }

  private drawHelp(): void {
    const { width, height, safeTop, safeBottom } = this.layout
    this.ctx.fillStyle = 'rgba(3, 9, 18, 0.52)'
    this.ctx.fillRect(0, 0, width, height)

    const panelX = 22
    const panelW = width - 44
    const panelY = safeTop + 54
    const backY = height - safeBottom - 72
    const panelBottom = backY - 14
    const panelH = Math.max(220, panelBottom - panelY)

    this.ctx.fillStyle = GAME_CONFIG.colors.panelStrong
    this.roundRect(panelX, panelY, panelW, panelH, 8)
    this.ctx.fill()
    this.ctx.strokeStyle = GAME_CONFIG.colors.panelBorder
    this.ctx.stroke()

    this.ctx.textAlign = 'center'
    this.ctx.fillStyle = GAME_CONFIG.colors.textMain
    this.ctx.font = '900 24px "Trebuchet MS", "Noto Sans SC", sans-serif'
    this.ctx.fillText('玩法说明', width / 2, panelY + 38)

    const contentRect = this.helpContentRect()
    const rows = this.buildHelpRows(contentRect.width - 8)
    const contentHeight = rows.reduce((total, row) => total + row.height, 0)
    this.helpScrollMax = Math.max(0, contentHeight - contentRect.height)
    this.helpScrollY = clamp(this.helpScrollY, 0, this.helpScrollMax)

    this.ctx.save()
    this.ctx.beginPath()
    this.ctx.rect(contentRect.x, contentRect.y, contentRect.width, contentRect.height)
    this.ctx.clip()
    this.ctx.textAlign = 'left'
    this.ctx.textBaseline = 'top'

    let cursorY = contentRect.y - this.helpScrollY
    for (const row of rows) {
      if (row.kind === 'gap') {
        cursorY += row.height
        continue
      }

      this.ctx.fillStyle = row.kind === 'title' ? GAME_CONFIG.colors.skill : GAME_CONFIG.colors.textMain
      this.ctx.font = row.kind === 'title'
        ? '800 15px "Noto Sans SC", sans-serif'
        : '500 13px "Noto Sans SC", sans-serif'
      this.ctx.fillText(row.text, contentRect.x + row.indent, cursorY + 2)
      cursorY += row.height
    }
    this.ctx.restore()
    this.drawHelpScrollBar(contentRect)

    this.ctx.textBaseline = 'alphabetic'
    this.drawButton({
      id: 'back',
      x: 36,
      y: backY,
      width: width - 72,
      height: 48,
      label: '返回',
      variant: 'ghost',
    })
  }

  private helpContentRect(): Rect {
    const { width, height, safeTop, safeBottom } = this.layout
    const panelY = safeTop + 54
    const backY = height - safeBottom - 72
    const contentY = panelY + 64
    const contentBottom = backY - 28
    return {
      x: 38,
      y: contentY,
      width: width - 76,
      height: Math.max(120, contentBottom - contentY),
    }
  }

  private helpSections(): HelpSection[] {
    return [
      {
        title: '目标',
        items: [
          '竞速模式为三段赛道共 30000 米，限时内抵达终点，比谁用时更少。',
          '无尽模式不限制距离、不分阶段，比谁行驶路程更远。',
          '竞速模式每完成一段都会进入更高难度，并补充当前车辆技能次数。',
        ],
      },
      {
        title: '驾驶',
        items: [
          '左/右按钮切换相邻车道。',
          '按住油门持续提速，按住刹车降速拉开距离。',
          '观察同车道前车速度，提前变道或减速。',
        ],
      },
      {
        title: '技能',
        items: [
          '每辆车拥有不同技能，次数显示在中间按钮。',
          '技能次数、距离和范围由当前车型决定。',
          '超出作用距离时技能无效，不会消耗次数。',
          '弹跳、攻击和激光等技能用于处理密集车流。',
        ],
      },
      {
        title: '生命',
        items: [
          '撞车会消耗生命并进入复活流程。',
          '共 3 条命，可免费复活 2 次，第 3 次撞击后本局结束。',
        ],
      },
      {
        title: '车辆与金币',
        items: [
          '完成比赛和每日签到可获得金币。',
          '金币逐级解锁车辆，高阶车辆速度更高且技能不同。',
          '已拥有车辆可在我的车辆中切换颜色和装备。',
        ],
      },
    ]
  }

  private buildHelpRows(maxWidth: number): HelpRow[] {
    const itemFont = '500 13px "Noto Sans SC", sans-serif'
    const rows: HelpRow[] = []

    this.helpSections().forEach((section, sectionIndex) => {
      if (sectionIndex > 0) rows.push({ kind: 'gap', text: '', height: 8, indent: 0 })
      rows.push({ kind: 'title', text: section.title, height: 26, indent: 0 })

      for (const item of section.items) {
        const wrapped = this.wrapHelpText(item, maxWidth - 18, itemFont)
        wrapped.forEach((line, lineIndex) => {
          rows.push({
            kind: 'item',
            text: `${lineIndex === 0 ? '- ' : '  '}${line}`,
            height: 22,
            indent: 8,
          })
        })
      }
    })

    return rows
  }

  private wrapHelpText(text: string, maxWidth: number, font: string): string[] {
    this.ctx.font = font
    const lines: string[] = []
    let line = ''

    for (const char of Array.from(text)) {
      const next = line + char
      if (line && this.ctx.measureText(next).width > maxWidth) {
        lines.push(line)
        line = char
      } else {
        line = next
      }
    }

    if (line) lines.push(line)
    return lines.length > 0 ? lines : ['']
  }

  private drawHelpScrollBar(rect: Rect): void {
    if (this.helpScrollMax <= 0) return

    const trackX = rect.x + rect.width + 5
    const trackY = rect.y
    const trackH = rect.height
    const thumbH = Math.max(28, trackH * (trackH / (trackH + this.helpScrollMax)))
    const thumbY = trackY + (trackH - thumbH) * (this.helpScrollY / this.helpScrollMax)

    this.ctx.fillStyle = 'rgba(255, 255, 255, 0.12)'
    this.roundRect(trackX, trackY, 3, trackH, 2)
    this.ctx.fill()
    this.ctx.fillStyle = 'rgba(255, 217, 94, 0.78)'
    this.roundRect(trackX, thumbY, 3, thumbH, 2)
    this.ctx.fill()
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
      `碰撞 ${this.player.crashCount}/${GAME_CONFIG.totalLives} 次`,
      `还可复活 ${this.player.reviveCountLeft} 次`,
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
    const isEndless = this.isEndlessRun()
    const finished = !isEndless && result === 'win'
    const title = isEndless ? '无尽结束' : finished ? '冲线成功' : result === 'timeout' ? '时间到' : '本局结束'
    const elapsedMs = result === 'timeout' ? GAME_CONFIG.maxRunMs : this.run.elapsedMs

    const rewardLine = this.runRewardLine()

    const lines = isEndless
      ? [
          `路程 ${formatDistance(this.run.totalDistance)}`,
          `用时 ${formatResultTime(elapsedMs)}`,
          `碰撞 ${this.player.crashCount}/${GAME_CONFIG.totalLives} 次`,
          `复活使用 ${this.reviveUsedCount()}/${GAME_CONFIG.totalLives - 1} 次`,
          rewardLine,
          this.bestEndlessScore?.bestDistance ? `最远 ${formatDistance(this.bestEndlessScore.bestDistance)}` : '还没有无尽成绩',
        ]
      : [
          `用时 ${formatResultTime(elapsedMs)}`,
          `最高阶段 ${this.run.highestStageReached}/3`,
          `碰撞 ${this.player.crashCount}/${GAME_CONFIG.totalLives} 次`,
          `复活使用 ${this.reviveUsedCount()}/${GAME_CONFIG.totalLives - 1} 次`,
          rewardLine,
          this.bestScore?.finished ? `最佳 ${formatResultTime(this.bestScore.bestTimeMs)}` : '还没有通关成绩',
        ]

    this.drawOverlayPanel(title, lines)

    const y = this.layout.height / 2 + 92
    this.drawButton({
      id: 'restart',
      x: 34,
      y,
      width: this.layout.width - 68,
      height: 56,
      label: '再来一局',
      variant: 'success',
    })
    const smallW = (this.layout.width - 88) / 3
    this.drawButton({
      id: 'share',
      x: 34,
      y: y + 70,
      width: smallW,
      height: 52,
      label: '分享',
      variant: 'orange',
    })
    this.drawButton({
      id: 'rank',
      x: 44 + smallW,
      y: y + 70,
      width: smallW,
      height: 52,
      label: '好友榜',
      variant: 'ghost',
    })
    this.drawButton({
      id: 'profile',
      x: 54 + smallW * 2,
      y: y + 70,
      width: smallW,
      height: 52,
      label: '我的',
      variant: 'gold',
    })
  }

  private runRewardLine(): string {
    if (this.runRewardSettlement === 'skipped') return '测试局不结算金币'
    if (this.runRewardSettlement === 'rejected') return '成绩异常，金币未发放'
    if (this.runRewardSettlement === 'failed') return '金币结算失败，请稍后再试'

    if (!this.lastRunReward) {
      return this.runRewardSettlement === 'settled' ? '本局暂无金币奖励' : '金币结算中...'
    }

    if (this.lastRunReward.amount > 0) return `本局金币 +${this.lastRunReward.amount}`
    if (this.lastRunReward.alreadyClaimed) return '本局金币已领取'
    if (this.lastRunReward.capped) return '本局金币已达今日上限'
    return '本局暂无金币奖励'
  }

  private drawRankPanel(): void {
    const sharedCanvas = this.adapter.getSharedCanvas()
    const title = this.rankRunMode === 'endless' ? '无尽好友排行榜' : '竞速好友排行榜'
    this.ctx.fillStyle = 'rgba(3, 9, 18, 0.76)'
    this.ctx.fillRect(0, 0, this.layout.width, this.layout.height)

    if (sharedCanvas && this.rankOpened) {
      try {
        this.ctx.save()
        try {
          this.ctx.setTransform(1, 0, 0, 1, 0, 0)
          this.ctx.drawImage(sharedCanvas as unknown as CanvasImageSource, 0, 0, this.canvas.width, this.canvas.height)
        } finally {
          this.ctx.restore()
        }
      } catch {
        this.drawOverlayPanel(title, ['排行榜正在加载。'])
      }
    } else {
      this.drawOverlayPanel(title, ['好友榜正在加载。'])
    }

    const tabGap = 10
    const tabWidth = (this.layout.width - 56 - tabGap) / 2
    const tabY = this.layout.height - this.layout.safeBottom - 202
    this.drawButton({
      id: 'rankRace',
      x: 28,
      y: tabY,
      width: tabWidth,
      height: 44,
      label: '竞速榜',
      variant: this.rankRunMode === 'race' ? 'success' : 'ghost',
    })
    this.drawButton({
      id: 'rankEndless',
      x: 28 + tabWidth + tabGap,
      y: tabY,
      width: tabWidth,
      height: 44,
      label: '无尽榜',
      variant: this.rankRunMode === 'endless' ? 'success' : 'ghost',
    })

    this.drawButton({
      id: 'closeRank',
      x: 28,
      y: this.layout.height - this.layout.safeBottom - 134,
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
    this.buttons.push(button)
    const palette = this.buttonPalette(button)
    this.ctx.save()
    this.ctx.globalAlpha = button.disabled ? 0.42 : 1
    this.ctx.fillStyle = palette.fill
    this.roundRect(button.x, button.y, button.width, button.height, 8)
    this.ctx.fill()
    this.ctx.strokeStyle = palette.stroke
    this.ctx.lineWidth = 1.5
    this.ctx.stroke()

    if (button.id === 'ability' && button.payload) {
      this.drawAbilityButtonContent(button, palette.text, button.payload as AbilityKind)
      this.ctx.restore()
      this.ctx.textBaseline = 'alphabetic'
      return
    }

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

  private fitText(text: string, maxWidth: number): string {
    if (this.ctx.measureText(text).width <= maxWidth) return text
    let result = text
    while (result.length > 1 && this.ctx.measureText(`${result}...`).width > maxWidth) {
      result = result.slice(0, -1)
    }
    return `${result}...`
  }

  private drawAbilityButtonContent(button: Button, textColor: string, ability: AbilityKind): void {
    const centerX = button.x + button.width / 2
    const iconSize = Math.min(button.width * 0.56, button.height * 0.34, 46)
    const iconY = button.y + button.height * 0.31
    const lines = button.label.split('\n')
    const name = lines[0] ?? ''
    const charges = lines[1] ?? ''

    this.drawAbilityIcon(ability, centerX, iconY, iconSize)

    this.ctx.fillStyle = textColor
    this.ctx.textAlign = 'center'
    this.ctx.textBaseline = 'middle'
    this.ctx.font = `900 ${button.width < 82 ? 13 : 15}px "Noto Sans SC", sans-serif`
    this.ctx.fillText(name, centerX, button.y + button.height * 0.62)
    this.ctx.font = '900 24px "Trebuchet MS", sans-serif'
    this.ctx.fillText(charges, centerX, button.y + button.height * 0.82)
  }

  private drawAbilityIcon(ability: AbilityKind, x: number, y: number, size: number): void {
    this.ctx.save()
    this.ctx.translate(x, y)
    switch (ability) {
      case 'horn':
        this.drawHornIcon(size)
        break
      case 'jump':
        this.drawJumpIcon(size)
        break
      case 'hammer':
        this.drawHammerSkillIcon(size)
        break
      case 'gun':
        this.drawMachineGunIcon(size)
        break
      case 'cannon':
        this.drawCannonSkillIcon(size)
        break
      case 'bomb':
        this.drawBombIcon(size)
        break
      case 'missile':
        this.drawMissileIcon(size)
        break
      case 'laser':
        this.drawLaserIcon(size)
        break
    }
    this.ctx.restore()
  }

  private drawAbilityIconBadge(ability: AbilityKind, x: number, y: number, size: number): void {
    this.ctx.save()
    this.ctx.fillStyle = 'rgba(255, 217, 94, 0.18)'
    this.ctx.strokeStyle = 'rgba(255, 245, 190, 0.34)'
    this.ctx.lineWidth = 1
    this.ctx.beginPath()
    this.ctx.arc(x, y, size * 0.54, 0, Math.PI * 2)
    this.ctx.fill()
    this.ctx.stroke()
    this.ctx.restore()
    this.drawAbilityIcon(ability, x, y, size * 0.72)
  }

  private drawHornIcon(size: number): void {
    const s = size
    this.ctx.fillStyle = '#7a4b14'
    this.roundRect(-s * 0.42, -s * 0.09, s * 0.30, s * 0.18, 3)
    this.ctx.fill()
    this.ctx.fillStyle = '#d79028'
    this.ctx.beginPath()
    this.ctx.moveTo(-s * 0.12, -s * 0.16)
    this.ctx.lineTo(s * 0.30, -s * 0.34)
    this.ctx.quadraticCurveTo(s * 0.48, 0, s * 0.30, s * 0.34)
    this.ctx.lineTo(-s * 0.12, s * 0.16)
    this.ctx.closePath()
    this.ctx.fill()
    this.ctx.strokeStyle = '#4d2f0c'
    this.ctx.lineWidth = Math.max(1.5, s * 0.045)
    this.ctx.stroke()
    this.ctx.strokeStyle = 'rgba(17, 24, 39, 0.72)'
    this.ctx.lineWidth = Math.max(1.2, s * 0.032)
    for (let i = 0; i < 2; i += 1) {
      this.ctx.beginPath()
      this.ctx.arc(s * (0.46 + i * 0.15), 0, s * (0.20 + i * 0.08), -0.55, 0.55)
      this.ctx.stroke()
    }
  }

  private drawJumpIcon(size: number): void {
    const s = size
    this.ctx.strokeStyle = '#111827'
    this.ctx.lineWidth = Math.max(2, s * 0.07)
    this.ctx.lineCap = 'round'
    this.ctx.beginPath()
    for (let i = 0; i < 5; i += 1) {
      const px = -s * 0.30 + i * s * 0.15
      const py = s * 0.24 - (i % 2) * s * 0.22
      if (i === 0) this.ctx.moveTo(px, py)
      else this.ctx.lineTo(px, py)
    }
    this.ctx.stroke()
    this.ctx.strokeStyle = '#2563eb'
    this.ctx.lineWidth = Math.max(2, s * 0.06)
    this.ctx.beginPath()
    this.ctx.arc(s * 0.04, s * 0.04, s * 0.34, Math.PI * 0.95, Math.PI * 1.82)
    this.ctx.stroke()
    this.ctx.fillStyle = '#2563eb'
    this.ctx.beginPath()
    this.ctx.moveTo(s * 0.34, -s * 0.30)
    this.ctx.lineTo(s * 0.48, -s * 0.03)
    this.ctx.lineTo(s * 0.18, -s * 0.08)
    this.ctx.closePath()
    this.ctx.fill()
  }

  private drawHammerSkillIcon(size: number): void {
    this.ctx.save()
    this.ctx.rotate(-0.55)
    this.drawHammerIcon(size * 0.95)
    this.ctx.restore()
  }

  private drawMachineGunIcon(size: number): void {
    const s = size
    this.ctx.fillStyle = '#1f2937'
    this.roundRect(-s * 0.42, -s * 0.10, s * 0.52, s * 0.18, 3)
    this.ctx.fill()
    this.ctx.fillStyle = '#374151'
    this.roundRect(s * 0.06, -s * 0.06, s * 0.36, s * 0.08, 2)
    this.ctx.fill()
    this.ctx.fillStyle = '#111827'
    this.roundRect(-s * 0.04, s * 0.05, s * 0.13, s * 0.30, 2)
    this.ctx.fill()
    this.ctx.fillStyle = '#4b5563'
    this.roundRect(-s * 0.34, s * 0.07, s * 0.22, s * 0.13, 2)
    this.ctx.fill()
    this.ctx.strokeStyle = '#111827'
    this.ctx.lineWidth = Math.max(1.4, s * 0.035)
    this.ctx.beginPath()
    this.ctx.moveTo(-s * 0.08, s * 0.10)
    this.ctx.quadraticCurveTo(-s * 0.02, s * 0.24, s * 0.10, s * 0.16)
    this.ctx.stroke()
    this.ctx.fillStyle = '#f59e0b'
    this.ctx.beginPath()
    this.ctx.moveTo(s * 0.47, -s * 0.02)
    this.ctx.lineTo(s * 0.64, -s * 0.12)
    this.ctx.lineTo(s * 0.58, s * 0.02)
    this.ctx.lineTo(s * 0.66, s * 0.12)
    this.ctx.lineTo(s * 0.48, s * 0.07)
    this.ctx.closePath()
    this.ctx.fill()
  }

  private drawCannonSkillIcon(size: number): void {
    const s = size
    this.ctx.save()
    this.ctx.rotate(-0.18)
    this.ctx.fillStyle = '#374151'
    this.roundRect(-s * 0.38, -s * 0.12, s * 0.62, s * 0.24, 4)
    this.ctx.fill()
    this.ctx.fillStyle = '#111827'
    this.roundRect(s * 0.18, -s * 0.16, s * 0.25, s * 0.32, 4)
    this.ctx.fill()
    this.ctx.restore()
    this.ctx.fillStyle = '#111827'
    this.ctx.beginPath()
    this.ctx.arc(-s * 0.24, s * 0.24, s * 0.13, 0, Math.PI * 2)
    this.ctx.arc(s * 0.10, s * 0.24, s * 0.13, 0, Math.PI * 2)
    this.ctx.fill()
    this.ctx.fillStyle = '#f59e0b'
    this.ctx.beginPath()
    this.ctx.arc(s * 0.54, -s * 0.08, s * 0.10, 0, Math.PI * 2)
    this.ctx.fill()
  }

  private drawBombIcon(size: number): void {
    const s = size
    this.ctx.fillStyle = '#111827'
    this.ctx.beginPath()
    this.ctx.arc(-s * 0.04, s * 0.08, s * 0.34, 0, Math.PI * 2)
    this.ctx.fill()
    this.ctx.fillStyle = '#f8fafc'
    this.ctx.globalAlpha *= 0.55
    this.ctx.beginPath()
    this.ctx.arc(-s * 0.16, -s * 0.03, s * 0.08, 0, Math.PI * 2)
    this.ctx.fill()
    this.ctx.globalAlpha /= 0.55
    this.ctx.strokeStyle = '#374151'
    this.ctx.lineWidth = Math.max(2, s * 0.055)
    this.ctx.beginPath()
    this.ctx.moveTo(s * 0.16, -s * 0.18)
    this.ctx.quadraticCurveTo(s * 0.30, -s * 0.36, s * 0.48, -s * 0.25)
    this.ctx.stroke()
    this.ctx.fillStyle = '#f59e0b'
    this.ctx.beginPath()
    this.ctx.moveTo(s * 0.52, -s * 0.34)
    this.ctx.lineTo(s * 0.61, -s * 0.18)
    this.ctx.lineTo(s * 0.42, -s * 0.20)
    this.ctx.closePath()
    this.ctx.fill()
  }

  private drawMissileIcon(size: number): void {
    const s = size
    this.ctx.save()
    this.ctx.rotate(-0.72)
    this.ctx.fillStyle = '#e5e7eb'
    this.roundRect(-s * 0.12, -s * 0.38, s * 0.24, s * 0.68, 6)
    this.ctx.fill()
    this.ctx.fillStyle = '#ef4444'
    this.ctx.beginPath()
    this.ctx.moveTo(-s * 0.12, -s * 0.38)
    this.ctx.quadraticCurveTo(0, -s * 0.58, s * 0.12, -s * 0.38)
    this.ctx.closePath()
    this.ctx.fill()
    this.ctx.fillStyle = '#2563eb'
    this.ctx.beginPath()
    this.ctx.moveTo(-s * 0.12, s * 0.12)
    this.ctx.lineTo(-s * 0.30, s * 0.32)
    this.ctx.lineTo(-s * 0.10, s * 0.28)
    this.ctx.closePath()
    this.ctx.fill()
    this.ctx.beginPath()
    this.ctx.moveTo(s * 0.12, s * 0.12)
    this.ctx.lineTo(s * 0.30, s * 0.32)
    this.ctx.lineTo(s * 0.10, s * 0.28)
    this.ctx.closePath()
    this.ctx.fill()
    this.ctx.fillStyle = '#f97316'
    this.ctx.beginPath()
    this.ctx.moveTo(-s * 0.09, s * 0.30)
    this.ctx.lineTo(0, s * 0.56)
    this.ctx.lineTo(s * 0.09, s * 0.30)
    this.ctx.closePath()
    this.ctx.fill()
    this.ctx.restore()
  }

  private drawLaserIcon(size: number): void {
    const s = size
    this.ctx.fillStyle = '#111827'
    this.roundRect(-s * 0.42, -s * 0.16, s * 0.36, s * 0.32, 4)
    this.ctx.fill()
    this.ctx.fillStyle = '#38bdf8'
    this.ctx.beginPath()
    this.ctx.arc(-s * 0.06, 0, s * 0.16, 0, Math.PI * 2)
    this.ctx.fill()
    const gradient = this.ctx.createLinearGradient(0, 0, s * 0.58, 0)
    gradient.addColorStop(0, 'rgba(56, 189, 248, 0.95)')
    gradient.addColorStop(1, 'rgba(56, 189, 248, 0.08)')
    this.ctx.fillStyle = gradient
    this.ctx.beginPath()
    this.ctx.moveTo(s * 0.02, -s * 0.10)
    this.ctx.lineTo(s * 0.62, -s * 0.20)
    this.ctx.lineTo(s * 0.62, s * 0.20)
    this.ctx.lineTo(s * 0.02, s * 0.10)
    this.ctx.closePath()
    this.ctx.fill()
    this.ctx.strokeStyle = '#0ea5e9'
    this.ctx.lineWidth = Math.max(1.2, s * 0.035)
    this.ctx.beginPath()
    this.ctx.moveTo(s * 0.04, 0)
    this.ctx.lineTo(s * 0.60, 0)
    this.ctx.stroke()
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
    this.roundRectOn(this.ctx, x, y, width, height, radius)
  }

  private roundRectOn(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    width: number,
    height: number,
    radius: number,
  ): void {
    const r = Math.min(radius, width / 2, height / 2)
    ctx.beginPath()
    ctx.moveTo(x + r, y)
    ctx.arcTo(x + width, y, x + width, y + height, r)
    ctx.arcTo(x + width, y + height, x, y + height, r)
    ctx.arcTo(x, y + height, x, y, r)
    ctx.arcTo(x, y, x + width, y, r)
    ctx.closePath()
  }

  private shareTitle(): string {
    if (this.isEndlessRun()) {
      return `我在竞速小汽车无尽模式跑了 ${formatDistance(this.run.totalDistance)}，来挑战！`
    }
    const result = this.run.result === 'win' ? formatResultTime(this.run.elapsedMs) : `阶段 ${this.run.highestStageReached}`
    return `我在竞速小汽车跑到 ${result}，来挑战！`
  }
}

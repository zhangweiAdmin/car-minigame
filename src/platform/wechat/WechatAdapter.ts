import { GAME_CONFIG, SCORE_STORAGE_KEY, USER_CLOUD_SCORE_KEY } from '../../core/config/gameConfig'
import type {
  BestScore,
  CheckInResult,
  EquipVehicleResult,
  GroupContext,
  GroupRewardResult,
  PlayerProfile,
  PurchaseVehicleResult,
  ScorePayload,
  SubmitScoreResult,
} from '../../game/types'

type CloudFunctionResult<T> = {
  result?: T
}

export class WechatAdapter {
  private cloudReady = false
  private openDataContext: WechatMinigame.OpenDataContext | null = null
  private groupContext: GroupContext | null = null

  constructor(private readonly canvas: WechatMinigame.Canvas) {
    this.initCloud()
    this.initOpenData()
    this.setupShare()
    this.refreshGroupContext()
  }

  getGroupContext(): GroupContext | null {
    return this.groupContext
  }

  getSharedCanvas(): WechatMinigame.Canvas | null {
    return this.openDataContext?.canvas ?? null
  }

  loadBestScore(): BestScore | null {
    try {
      return (wx?.getStorageSync<BestScore>(SCORE_STORAGE_KEY) ?? null) || null
    } catch {
      return null
    }
  }

  saveBestScore(score: BestScore): void {
    try {
      wx?.setStorageSync(SCORE_STORAGE_KEY, score)
    } catch {
      // Storage failure should not break a finished run.
    }
  }

  async startRun(): Promise<string | null> {
    const result = await this.callCloudFunction<{ runId?: string }>('startRun', {
      clientStartedAt: Date.now(),
    })
    return result?.runId ?? null
  }

  async submitScore(payload: ScorePayload): Promise<SubmitScoreResult | null> {
    this.writeUserCloudScore(payload)
    return this.callCloudFunction<SubmitScoreResult>('submitScore', {
      ...payload,
      clientSubmittedAt: Date.now(),
    })
  }

  async getProfile(): Promise<PlayerProfile | null> {
    const result = await this.callCloudFunction<PlayerProfile>('getProfile', {})
    return result ? this.normalizeProfile(result) : null
  }

  async claimDailyCheckIn(): Promise<CheckInResult | null> {
    return this.callCloudFunction<CheckInResult>('claimDailyCheckIn', {})
  }

  async purchaseVehicle(vehicleId: string): Promise<PurchaseVehicleResult | null> {
    return this.callCloudFunction<PurchaseVehicleResult>('purchaseVehicle', { vehicleId })
  }

  async equipVehicle(vehicleId: string, colorId?: string): Promise<EquipVehicleResult | null> {
    return this.callCloudFunction<EquipVehicleResult>('equipVehicle', { vehicleId, colorId })
  }

  async claimGroupRankReward(): Promise<GroupRewardResult | null> {
    const groupIdHash = this.groupContext?.groupIdHash
    if (!groupIdHash) {
      return {
        accepted: false,
        amount: 0,
        coinBalance: 0,
        reason: 'missing_group',
      }
    }

    return this.callCloudFunction<GroupRewardResult>('claimGroupRankReward', { groupIdHash })
  }

  async shareResult(payload: { title: string; imageUrl?: string; query?: string }): Promise<void> {
    if (!wx?.shareAppMessage) return
    wx.shareAppMessage(payload)
  }

  showGroupRank(width: number, height: number, dpr: number): void {
    const context = this.openDataContext
    if (!context) return
    context.postMessage({
      type: 'renderGroupRank',
      key: USER_CLOUD_SCORE_KEY,
      width,
      height,
      dpr,
      shareTicket: this.groupContext?.shareTicket,
      groupIdHash: this.groupContext?.groupIdHash,
    })
  }

  clearGroupRank(): void {
    this.openDataContext?.postMessage({ type: 'clear' })
  }

  private initCloud(): void {
    if (!wx?.cloud) return
    try {
      wx.cloud.init({
        traceUser: true,
      })
      this.cloudReady = true
      void this.callCloudFunction('login', {})
    } catch {
      this.cloudReady = false
    }
  }

  private initOpenData(): void {
    if (!wx?.getOpenDataContext) return
    try {
      this.openDataContext = wx.getOpenDataContext()
    } catch {
      this.openDataContext = null
    }
  }

  private setupShare(): void {
    try {
      wx?.showShareMenu?.({ withShareTicket: true })
      wx?.updateShareMenu?.({ withShareTicket: true })
      wx?.onShareAppMessage?.(() => ({
        title: '我在竞速小汽车跑出了好成绩，来群里挑战我！',
        query: 'from=share',
      }))
    } catch {
      // Share APIs are unavailable in some simulator contexts.
    }
  }

  private refreshGroupContext(): void {
    const enterOptions = wx?.getEnterOptionsSync?.()
    this.groupContext = {
      shareTicket: enterOptions?.shareTicket,
      scene: enterOptions?.scene,
    }

    wx?.onShow?.((options) => {
      const shareTicket = typeof options.shareTicket === 'string' ? options.shareTicket : undefined
      this.groupContext = {
        ...this.groupContext,
        shareTicket: shareTicket ?? this.groupContext?.shareTicket,
        scene: typeof options.scene === 'number' ? options.scene : this.groupContext?.scene,
      }
      void this.resolveGroup()
    })

    void this.resolveGroup()
  }

  private async resolveGroup(): Promise<void> {
    if (!wx?.getGroupEnterInfo) return

    const info = await new Promise<Record<string, unknown> | null>((resolve) => {
      try {
        wx.getGroupEnterInfo?.({
          success: (res) => resolve(res),
          fail: () => resolve(null),
        })
      } catch {
        resolve(null)
      }
    })

    if (!info) return

    const cloudID = typeof info.cloudID === 'string' ? info.cloudID : undefined
    const groupData = cloudID && wx?.cloud?.CloudID ? wx.cloud.CloudID(cloudID) : undefined
    const result = await this.callCloudFunction<{ groupIdHash?: string }>('resolveGroup', {
      groupData,
      encryptedData: info.encryptedData,
      iv: info.iv,
    })

    this.groupContext = {
      ...this.groupContext,
      groupIdHash: result?.groupIdHash ?? this.groupContext?.groupIdHash,
    }
  }

  private writeUserCloudScore(payload: ScorePayload): void {
    if (!wx?.setUserCloudStorage) return

    const rankScoreMs = payload.elapsedMs + payload.reviveUsed * GAME_CONFIG.economy.revivePenaltyMsForRank
    const value = JSON.stringify({
      bestTimeMs: payload.bestTimeMs,
      elapsedMs: payload.elapsedMs,
      stageReached: payload.stageReached,
      finished: payload.finished,
      reviveUsed: payload.reviveUsed,
      rankScoreMs,
      result: payload.result,
      updatedAt: Date.now(),
    })

    try {
      wx.setUserCloudStorage({
        KVDataList: [{ key: USER_CLOUD_SCORE_KEY, value }],
      })
    } catch {
      // The cloud score is a social enhancement; local result remains valid.
    }
  }

  private async callCloudFunction<T>(name: string, data: Record<string, unknown>): Promise<T | null> {
    if (!this.cloudReady || !wx?.cloud?.callFunction) return null

    try {
      const response = (await wx.cloud.callFunction({
        name,
        data,
      })) as CloudFunctionResult<T>
      return response.result ?? null
    } catch {
      return null
    }
  }

  private normalizeProfile(profile: PlayerProfile): PlayerProfile {
    const vehicleIds: string[] = GAME_CONFIG.vehicleBrands.map((vehicle) => vehicle.id)
    const ownedVehicleIds = Array.isArray(profile.ownedVehicleIds)
      ? profile.ownedVehicleIds.filter((id, index, list) => vehicleIds.includes(id) && list.indexOf(id) === index)
      : []
    if (ownedVehicleIds.length === 0) ownedVehicleIds.push(GAME_CONFIG.vehicleBrands[0].id)
    if (!ownedVehicleIds.includes(GAME_CONFIG.vehicleBrands[0].id)) ownedVehicleIds.unshift(GAME_CONFIG.vehicleBrands[0].id)
    const equippedVehicleId = GAME_CONFIG.vehicleBrands.some((vehicle) => vehicle.id === profile.equippedVehicleId)
      && ownedVehicleIds.includes(profile.equippedVehicleId)
        ? profile.equippedVehicleId
        : ownedVehicleIds[0]
    const selectedColorId = GAME_CONFIG.carColors.some((color) => color.id === profile.selectedColorId)
      ? profile.selectedColorId
      : GAME_CONFIG.carColors[0].id

    return {
      coinBalance: Number(profile.coinBalance || 0),
      ownedVehicleIds,
      equippedVehicleId,
      selectedColorId,
      canCheckInToday: Boolean(profile.canCheckInToday),
      checkInStreak: Number(profile.checkInStreak || 0),
    }
  }
}

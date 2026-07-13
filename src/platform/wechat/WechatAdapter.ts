import {
  ENDLESS_SCORE_STORAGE_KEY,
  GAME_CONFIG,
  SCORE_STORAGE_KEY,
  USER_CLOUD_ENDLESS_SCORE_KEY,
  USER_CLOUD_SCORE_KEY,
} from '../../core/config/gameConfig'
import type {
  BestScore,
  AdCoinClaimResult,
  CheckInResult,
  DailyTaskClaimResult,
  DailyTaskSummary,
  EquipVehicleResult,
  GroupContext,
  GroupRewardResult,
  PlayerProfile,
  PurchaseVehicleResult,
  RunRewardDoubleResult,
  RunMode,
  ScorePayload,
  SkillBoostClaimResult,
  StartRunResult,
  SubmitScoreResult,
} from '../../game/types'

const API_TOKEN_STORAGE_KEY = 'race_car_api_token'
const CLIENT_ID_STORAGE_KEY = 'race_car_client_id'
const RANK_PLAYER_TAG_STORAGE_KEY = 'race_car_rank_player_tag'

type RankOpenDataLayout = {
  contentTop: number
  contentBottom: number
  hideTitle?: boolean
}

type LoginResponse = {
  token?: string
  authMode?: 'wechat' | 'client'
  profile?: PlayerProfile
}

type GroupResolveResponse = {
  resolved?: boolean
  groupIdHash?: string | null
  shareTicket?: string
  reason?: string
}

type ApiError = Error & {
  status?: number
}

export type RewardedVideoWatchResult = {
  completed: boolean
  reason?: 'unavailable' | 'cancelled' | 'failed'
}

export class WechatAdapter {
  private openDataContext: WechatMinigame.OpenDataContext | null = null
  private loginPromise: Promise<boolean> | null = null
  private groupContext: GroupContext | null = null
  private groupResolvePromise: Promise<GroupContext | null> | null = null
  private currentShareTicket = ''
  private rewardedVideoAd: WechatMinigame.RewardedVideoAd | null = null
  private readonly apiBaseUrl: string
  private readonly envVersion: 'develop' | 'trial' | 'release'
  private readonly rewardedVideoAdUnitId: string
  private readonly rankPlayerTag: string

  constructor(private readonly canvas: WechatMinigame.Canvas) {
    this.apiBaseUrl = this.normalizeApiBaseUrl(typeof __API_BASE_URL__ === 'string' ? __API_BASE_URL__ : '')
    this.envVersion = this.normalizeEnvVersion(typeof __wxConfig !== 'undefined' ? __wxConfig?.envVersion : undefined)
    this.rewardedVideoAdUnitId = typeof __REWARDED_VIDEO_AD_UNIT_ID__ === 'string' ? __REWARDED_VIDEO_AD_UNIT_ID__ : ''
    this.rankPlayerTag = this.getOrCreateRankPlayerTag()
    this.initOpenData()
    this.setupEntryTracking()
    this.setupShare()
    void this.ensureApiSession()
  }

  getSharedCanvas(): WechatMinigame.Canvas | null {
    return this.openDataContext?.canvas ?? null
  }

  loadBestScore(gameMode: RunMode = 'race'): BestScore | null {
    try {
      return (wx?.getStorageSync<BestScore>(this.scoreStorageKey(gameMode)) ?? null) || null
    } catch {
      return null
    }
  }

  saveBestScore(score: BestScore): void {
    try {
      wx?.setStorageSync(this.scoreStorageKey(score.gameMode ?? 'race'), score)
    } catch {
      // Storage failure should not break a finished run.
    }
  }

  async startRun(gameMode: RunMode): Promise<StartRunResult | null> {
    const groupContext = await this.resolveGroupContext()
    const result = await this.callApi<StartRunResult>('POST', '/api/runs/start', {
      clientStartedAt: Date.now(),
      gameMode,
      groupIdHash: groupContext?.groupIdHash ?? null,
    })
    return result
  }

  async submitScore(payload: ScorePayload): Promise<SubmitScoreResult | null> {
    this.writeUserCloudScore(payload)
    const groupContext = await this.resolveGroupContext()
    const groupIdHash = payload.groupIdHash ?? groupContext?.groupIdHash ?? null
    return this.callApi<SubmitScoreResult>('POST', '/api/scores/submit', {
      ...payload,
      groupIdHash,
      clientSubmittedAt: Date.now(),
    })
  }

  async getProfile(): Promise<PlayerProfile | null> {
    const result = await this.callApi<PlayerProfile>('GET', '/api/profile')
    return result ? this.normalizeProfile(result) : null
  }

  async claimDailyCheckIn(): Promise<CheckInResult | null> {
    return this.callApi<CheckInResult>('POST', '/api/check-in', {})
  }

  async claimDailyCheckInDouble(): Promise<CheckInResult | null> {
    return this.callApi<CheckInResult>('POST', '/api/check-in/double', {})
  }

  async claimRunRewardDouble(runId: string | null): Promise<RunRewardDoubleResult | null> {
    return this.callApi<RunRewardDoubleResult>('POST', '/api/runs/rewards/double', { runId })
  }

  async claimAdCoins(): Promise<AdCoinClaimResult | null> {
    return this.callApi<AdCoinClaimResult>('POST', '/api/ad/coins/claim', {})
  }

  async getDailyTasks(): Promise<DailyTaskSummary | null> {
    return this.callApi<DailyTaskSummary>('GET', '/api/daily-tasks')
  }

  async claimDailyTasks(): Promise<DailyTaskClaimResult | null> {
    return this.callApi<DailyTaskClaimResult>('POST', '/api/daily-tasks/claim', {})
  }

  async claimDailyTasksDouble(): Promise<DailyTaskClaimResult | null> {
    return this.callApi<DailyTaskClaimResult>('POST', '/api/daily-tasks/double', {})
  }

  async claimDailySkillBoost(): Promise<SkillBoostClaimResult | null> {
    return this.callApi<SkillBoostClaimResult>('POST', '/api/daily-skill-boost/claim', {})
  }

  async claimDailySkillBoostAd(): Promise<SkillBoostClaimResult | null> {
    return this.callApi<SkillBoostClaimResult>('POST', '/api/daily-skill-boost/ad-claim', {})
  }

  async claimGroupRankReward(gameMode: RunMode): Promise<GroupRewardResult | null> {
    const groupContext = await this.resolveGroupContext()
    if (!groupContext?.groupIdHash) {
      return {
        accepted: false,
        amount: 0,
        coinBalance: 0,
        reason: 'no_group',
      }
    }

    return this.callApi<GroupRewardResult>('POST', '/api/groups/rank-rewards/claim', {
      groupIdHash: groupContext.groupIdHash,
      gameMode,
    })
  }

  async purchaseVehicle(vehicleId: string): Promise<PurchaseVehicleResult | null> {
    return this.callApi<PurchaseVehicleResult>('POST', '/api/vehicles/purchase', { vehicleId })
  }

  async equipVehicle(vehicleId: string, colorId?: string): Promise<EquipVehicleResult | null> {
    return this.callApi<EquipVehicleResult>('POST', '/api/vehicles/equip', { vehicleId, colorId })
  }

  async shareResult(payload: { title: string; imageUrl?: string; query?: string }): Promise<void> {
    if (!wx?.shareAppMessage) return
    wx.shareAppMessage(payload)
  }

  vibrateCrash(): void {
    try {
      wx?.vibrateShort?.({ type: 'heavy' })
    } catch {
      // Haptics are best-effort and should never interrupt gameplay.
    }
  }

  isRewardedVideoAvailable(): boolean {
    return Boolean(this.rewardedVideoAdUnitId && wx?.createRewardedVideoAd)
  }

  async showRewardedVideo(): Promise<RewardedVideoWatchResult> {
    const ad = this.rewardedVideo()
    if (!ad) return { completed: false, reason: 'unavailable' }

    return new Promise((resolve) => {
      let settled = false
      const settle = (result: RewardedVideoWatchResult): void => {
        if (settled) return
        settled = true
        ad.offClose?.(onClose)
        ad.offError?.(onError)
        resolve(result)
      }
      const onClose = (res?: WechatMinigame.RewardedVideoAdCloseResult): void => {
        settle(res === undefined || res.isEnded ? { completed: true } : { completed: false, reason: 'cancelled' })
      }
      const onError = (): void => {
        settle({ completed: false, reason: 'failed' })
      }
      const show = (): void => {
        ad.show().catch(() => {
          const reload = ad.load?.()
          if (!reload) {
            onError()
            return
          }
          reload
            .then(() => ad.show())
            .catch(onError)
        })
      }

      ad.onClose(onClose)
      ad.onError(onError)

      const loaded = ad.load?.()
      if (loaded) {
        loaded.then(show).catch(show)
      } else {
        show()
      }
    })
  }

  showFriendRank(width: number, height: number, dpr: number, gameMode: RunMode, layout?: RankOpenDataLayout): void {
    const context = this.openDataContext
    if (!context) return
    context.postMessage({
      type: 'renderFriendRank',
      key: this.userCloudScoreKey(gameMode),
      gameMode,
      layout,
      playerTag: this.rankPlayerTag,
      width,
      height,
      dpr,
    })
  }

  showGroupRank(width: number, height: number, dpr: number, gameMode: RunMode, layout?: RankOpenDataLayout): void {
    const context = this.openDataContext
    if (!context) return
    context.postMessage({
      type: 'renderGroupRank',
      key: this.userCloudScoreKey(gameMode),
      gameMode,
      layout,
      playerTag: this.rankPlayerTag,
      shareTicket: this.currentShareTicket || this.groupContext?.shareTicket || '',
      width,
      height,
      dpr,
    })
    void this.resolveGroupContext()
  }

  clearFriendRank(): void {
    this.openDataContext?.postMessage({ type: 'clear' })
  }

  getGroupContext(): GroupContext | null {
    if (this.groupContext) return this.groupContext
    if (!this.currentShareTicket) return null
    return {
      shareTicket: this.currentShareTicket,
      groupIdHash: null,
      resolved: false,
      reason: 'pending',
    }
  }

  hasGroupRankContext(): boolean {
    return Boolean(this.currentShareTicket || this.groupContext?.shareTicket)
  }

  async resolveGroupContext(): Promise<GroupContext | null> {
    if (!this.currentShareTicket && !this.groupContext?.shareTicket) return null
    if (this.groupContext?.resolved && this.groupContext.groupIdHash) return this.groupContext
    if (this.groupResolvePromise) return this.groupResolvePromise

    this.groupResolvePromise = this.resolveGroupContextOnce().finally(() => {
      this.groupResolvePromise = null
    })
    return this.groupResolvePromise
  }

  private initOpenData(): void {
    if (!wx?.getOpenDataContext) return
    try {
      this.openDataContext = wx.getOpenDataContext()
    } catch {
      this.openDataContext = null
    }
  }

  private rewardedVideo(): WechatMinigame.RewardedVideoAd | null {
    if (!this.isRewardedVideoAvailable()) return null
    if (this.rewardedVideoAd) return this.rewardedVideoAd

    try {
      this.rewardedVideoAd = wx?.createRewardedVideoAd?.({ adUnitId: this.rewardedVideoAdUnitId, multiton: false }) ?? null
    } catch {
      this.rewardedVideoAd = null
    }
    return this.rewardedVideoAd
  }

  private setupShare(): void {
    try {
      wx?.showShareMenu?.({ withShareTicket: true })
      wx?.updateShareMenu?.({ withShareTicket: true })
      wx?.onShareAppMessage?.(() => ({
        title: '技能飙车冲榜，来群里挑战我的成绩！',
        query: 'from=share&challenge=daily&rankScope=group',
      }))
    } catch {
      // Share APIs are unavailable in some simulator contexts.
    }
  }

  private setupEntryTracking(): void {
    this.captureEntryOptions(wx?.getEnterOptionsSync?.())
    try {
      wx?.onShow?.((options) => {
        this.captureEntryOptions(options)
        void this.resolveGroupContext()
      })
    } catch {
      // Lifecycle APIs can be unavailable in stripped simulator contexts.
    }
  }

  private captureEntryOptions(options?: WechatMinigame.EnterOptions): void {
    const shareTicket = typeof options?.shareTicket === 'string' ? options.shareTicket : ''
    if (!shareTicket || shareTicket === this.currentShareTicket) return

    this.currentShareTicket = shareTicket
    this.groupContext = {
      shareTicket,
      groupIdHash: null,
      resolved: false,
      reason: 'pending',
    }
    this.groupResolvePromise = null
  }

  private async resolveGroupContextOnce(): Promise<GroupContext | null> {
    const shareTicket = this.currentShareTicket || this.groupContext?.shareTicket || ''
    if (!shareTicket) return null

    const fallback = (reason: string): GroupContext => {
      this.groupContext = {
        shareTicket,
        groupIdHash: null,
        resolved: false,
        reason,
      }
      return this.groupContext
    }

    const encrypted = await this.getGroupEnterPayload(shareTicket)
    if (!encrypted?.encryptedData || !encrypted.iv) return fallback('group_enter_unavailable')

    const result = await this.callApi<GroupResolveResponse>('POST', '/api/groups/resolve', {
      shareTicket,
      encryptedData: encrypted.encryptedData,
      iv: encrypted.iv,
    })

    if (!result?.resolved || !result.groupIdHash) {
      return fallback(result?.reason || 'group_resolve_failed')
    }

    this.groupContext = {
      shareTicket,
      groupIdHash: result.groupIdHash,
      resolved: true,
    }
    return this.groupContext
  }

  private async getGroupEnterPayload(shareTicket: string): Promise<WechatMinigame.GroupEnterInfoResult | null> {
    const viaGroupEnter = await this.getGroupEnterInfo()
    if (viaGroupEnter?.encryptedData && viaGroupEnter.iv) return viaGroupEnter
    return this.getShareInfo(shareTicket)
  }

  private getGroupEnterInfo(): Promise<WechatMinigame.GroupEnterInfoResult | null> {
    if (!wx?.getGroupEnterInfo) return Promise.resolve(null)
    return new Promise((resolve) => {
      try {
        wx.getGroupEnterInfo?.({
          success: (res) => resolve(res),
          fail: () => resolve(null),
        })
      } catch {
        resolve(null)
      }
    })
  }

  private getShareInfo(shareTicket: string): Promise<WechatMinigame.GroupEnterInfoResult | null> {
    if (!shareTicket || !wx?.getShareInfo) return Promise.resolve(null)
    return new Promise((resolve) => {
      try {
        wx.getShareInfo?.({
          shareTicket,
          timeout: 8000,
          success: (res) => resolve(res),
          fail: () => resolve(null),
        })
      } catch {
        resolve(null)
      }
    })
  }

  private writeUserCloudScore(payload: ScorePayload): void {
    if (!wx?.setUserCloudStorage) return

    const gameMode = payload.gameMode
    const bestScore = this.loadBestScore(gameMode)
    const rankScoreMs = payload.elapsedMs + payload.reviveUsed * GAME_CONFIG.economy.revivePenaltyMsForRank
    const value = JSON.stringify({
      gameMode,
      playerTag: this.rankPlayerTag,
      ...this.friendRankScorePayload(payload, bestScore, rankScoreMs),
      result: payload.result,
      updatedAt: Date.now(),
    })

    try {
      wx.setUserCloudStorage({
        KVDataList: [{ key: this.userCloudScoreKey(gameMode), value }],
      })
    } catch {
      // The cloud score is a social enhancement; local result remains valid.
    }
  }

  private friendRankScorePayload(payload: ScorePayload, bestScore: BestScore | null, rankScoreMs: number): Record<string, unknown> {
    if (payload.gameMode === 'endless') {
      const bestDistance = Math.max(
        Number(bestScore?.bestDistance || 0),
        Number(payload.bestDistance || 0),
        Number(payload.distance || 0),
      )

      return {
        bestTimeMs: payload.bestTimeMs,
        elapsedMs: payload.elapsedMs,
        distance: bestDistance,
        bestDistance,
        stageReached: payload.stageReached,
        finished: bestDistance > 0,
        reviveUsed: payload.reviveUsed,
        rankScoreMs: -bestDistance,
      }
    }

    const hasFinishedBest = Boolean(bestScore?.finished || payload.finished)
    const bestTimeMs = hasFinishedBest
      ? Number(bestScore?.bestTimeMs || payload.bestTimeMs || payload.elapsedMs)
      : Number(payload.bestTimeMs || payload.elapsedMs)
    const elapsedMs = hasFinishedBest ? bestTimeMs : payload.elapsedMs

    return {
      bestTimeMs,
      elapsedMs,
      distance: payload.distance,
      bestDistance: payload.bestDistance,
      stageReached: hasFinishedBest ? 3 : payload.stageReached,
      finished: hasFinishedBest,
      reviveUsed: payload.finished && payload.elapsedMs === elapsedMs ? payload.reviveUsed : 0,
      rankScoreMs: hasFinishedBest ? bestTimeMs : rankScoreMs,
    }
  }

  private scoreStorageKey(gameMode: RunMode): string {
    const key = gameMode === 'endless' ? ENDLESS_SCORE_STORAGE_KEY : SCORE_STORAGE_KEY
    return this.envScopedStorageKey(key)
  }

  private userCloudScoreKey(gameMode: RunMode): string {
    const key = gameMode === 'endless' ? USER_CLOUD_ENDLESS_SCORE_KEY : USER_CLOUD_SCORE_KEY
    return this.envScopedCloudKey(key)
  }

  private getOrCreateRankPlayerTag(): string {
    try {
      const existing = wx?.getStorageSync<string>(RANK_PLAYER_TAG_STORAGE_KEY)
      if (existing) return existing

      const random = Math.random().toString(36).slice(2, 10)
      const tag = `p_${Date.now().toString(36)}_${random}`
      wx?.setStorageSync(RANK_PLAYER_TAG_STORAGE_KEY, tag)
      return tag
    } catch {
      return `p_${Date.now().toString(36)}`
    }
  }

  private async callApi<T>(
    method: WechatMinigame.RequestMethod,
    path: string,
    data?: Record<string, unknown>,
    retry = true,
  ): Promise<T | null> {
    if (!this.apiBaseUrl || !wx?.request) return null
    const ready = await this.ensureApiSession()
    if (!ready) return null

    try {
      return await this.request<T>(method, path, data, this.getStoredToken())
    } catch (error) {
      const apiError = error as ApiError
      if (retry && apiError.status === 401) {
        this.clearStoredToken()
        this.loginPromise = null
        const refreshed = await this.ensureApiSession()
        if (refreshed) return this.callApi<T>(method, path, data, false)
      }
      return null
    }
  }

  private async ensureApiSession(): Promise<boolean> {
    if (!this.apiBaseUrl || !wx?.request) return false
    if (this.getStoredToken()) return true
    if (!this.loginPromise) {
      this.loginPromise = this.login()
    }
    return this.loginPromise
  }

  private async login(): Promise<boolean> {
    const code = await this.wxLoginCode()
    const clientId = this.getClientId()
    try {
      const result = await this.request<LoginResponse>('POST', '/api/login', { code, clientId, envVersion: this.envVersion })
      if (!result?.token) return false
      this.storeToken(result.token)
      return true
    } catch {
      return false
    }
  }

  private wxLoginCode(): Promise<string> {
    if (!wx?.login) return Promise.resolve('')
    return new Promise((resolve) => {
      try {
        wx.login?.({
          timeout: 8000,
          success: (res) => resolve(typeof res.code === 'string' ? res.code : ''),
          fail: () => resolve(''),
        })
      } catch {
        resolve('')
      }
    })
  }

  private request<T>(
    method: WechatMinigame.RequestMethod,
    path: string,
    data?: Record<string, unknown>,
    token?: string,
  ): Promise<T> {
    const url = `${this.apiBaseUrl}${path}`
    const header: Record<string, string> = {
      'Content-Type': 'application/json',
      'X-Game-Env': this.envVersion,
    }
    if (token) header.Authorization = `Bearer ${token}`

    return new Promise((resolve, reject) => {
      try {
        wx?.request?.<T | { error?: string }>({
          url,
          method,
          data,
          header,
          timeout: 10000,
          success: (res) => {
            const status = Number(res.statusCode || 0)
            if (status >= 200 && status < 300) {
              resolve(res.data as T)
              return
            }
            const error = new Error(
              res.data && typeof res.data === 'object' && 'error' in res.data
                ? String(res.data.error)
                : `HTTP ${status}`,
            ) as ApiError
            error.status = status
            reject(error)
          },
          fail: (error) => reject(error),
        })
      } catch (error) {
        reject(error)
      }
    })
  }

  private getStoredToken(): string {
    try {
      const token = wx?.getStorageSync<string>(this.envScopedStorageKey(API_TOKEN_STORAGE_KEY))
      return typeof token === 'string' ? token : ''
    } catch {
      return ''
    }
  }

  private storeToken(token: string): void {
    try {
      wx?.setStorageSync(this.envScopedStorageKey(API_TOKEN_STORAGE_KEY), token)
    } catch {
      // API will retry login on the next request.
    }
  }

  private clearStoredToken(): void {
    try {
      wx?.removeStorageSync?.(this.envScopedStorageKey(API_TOKEN_STORAGE_KEY))
    } catch {
      // Nothing else to clear.
    }
  }

  private getClientId(): string {
    try {
      const existing = wx?.getStorageSync<string>(CLIENT_ID_STORAGE_KEY)
      if (typeof existing === 'string' && existing) return existing
      const clientId = `${Date.now().toString(36)}_${Math.random().toString(36).slice(2)}`
      wx?.setStorageSync(CLIENT_ID_STORAGE_KEY, clientId)
      return clientId
    } catch {
      return `${Date.now().toString(36)}_${Math.random().toString(36).slice(2)}`
    }
  }

  private normalizeApiBaseUrl(value: string): string {
    return value.replace(/\/+$/, '')
  }

  private normalizeEnvVersion(value: string | undefined): 'develop' | 'trial' | 'release' {
    if (value === 'release') return 'release'
    if (value === 'trial') return 'trial'
    return 'develop'
  }

  private envScopedStorageKey(key: string): string {
    return this.envVersion === 'release' ? key : `${key}_${this.envVersion}`
  }

  private envScopedCloudKey(key: string): string {
    return this.envVersion === 'release' ? key : `${this.envVersion}_${key}`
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
      dailyTasks: this.normalizeDailyTasks(profile.dailyTasks),
      canClaimSkillBoost: Boolean(profile.canClaimSkillBoost),
      canClaimSkillBoostAd: Boolean(profile.canClaimSkillBoostAd),
      skillBoostAvailable: Boolean(profile.skillBoostAvailable),
      skillBoostCharges: Math.max(0, Number(profile.skillBoostCharges || (profile.skillBoostAvailable ? 1 : 0))),
      adCoinAmount: Math.max(0, Number(profile.adCoinAmount || 40)),
      adCoinClaimsToday: Math.max(0, Number(profile.adCoinClaimsToday || 0)),
      adCoinDailyLimit: Math.max(0, Number(profile.adCoinDailyLimit || 5)),
    }
  }

  private normalizeDailyTasks(summary: DailyTaskSummary | undefined): DailyTaskSummary {
    const tasks = Array.isArray(summary?.tasks)
      ? summary.tasks.map((task) => ({
          id: String(task.id || ''),
          title: String(task.title || ''),
          reward: Number(task.reward || 0),
          completed: Boolean(task.completed),
          claimed: Boolean(task.claimed),
        })).filter((task) => task.id && task.title)
      : []

    return {
      dateKey: String(summary?.dateKey || ''),
      completedCount: Number(summary?.completedCount || 0),
      claimedCount: Number(summary?.claimedCount || 0),
      claimableAmount: Number(summary?.claimableAmount || 0),
      tasks,
    }
  }
}

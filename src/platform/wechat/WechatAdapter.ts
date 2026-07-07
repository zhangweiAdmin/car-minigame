import {
  ENDLESS_SCORE_STORAGE_KEY,
  GAME_CONFIG,
  SCORE_STORAGE_KEY,
  USER_CLOUD_ENDLESS_SCORE_KEY,
  USER_CLOUD_SCORE_KEY,
} from '../../core/config/gameConfig'
import type {
  BestScore,
  CheckInResult,
  EquipVehicleResult,
  PlayerProfile,
  PurchaseVehicleResult,
  RunMode,
  ScorePayload,
  SubmitScoreResult,
} from '../../game/types'

const API_TOKEN_STORAGE_KEY = 'race_car_api_token'
const CLIENT_ID_STORAGE_KEY = 'race_car_client_id'

type LoginResponse = {
  token?: string
  authMode?: 'wechat' | 'client'
  profile?: PlayerProfile
}

type ApiError = Error & {
  status?: number
}

export class WechatAdapter {
  private openDataContext: WechatMinigame.OpenDataContext | null = null
  private loginPromise: Promise<boolean> | null = null
  private readonly apiBaseUrl: string
  private readonly envVersion: 'develop' | 'trial' | 'release'

  constructor(private readonly canvas: WechatMinigame.Canvas) {
    this.apiBaseUrl = this.normalizeApiBaseUrl(typeof __API_BASE_URL__ === 'string' ? __API_BASE_URL__ : '')
    this.envVersion = this.normalizeEnvVersion(typeof __wxConfig !== 'undefined' ? __wxConfig?.envVersion : undefined)
    this.initOpenData()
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

  async startRun(gameMode: RunMode): Promise<string | null> {
    const result = await this.callApi<{ runId?: string }>('POST', '/api/runs/start', {
      clientStartedAt: Date.now(),
      gameMode,
    })
    return result?.runId ?? null
  }

  async submitScore(payload: ScorePayload): Promise<SubmitScoreResult | null> {
    this.writeUserCloudScore(payload)
    return this.callApi<SubmitScoreResult>('POST', '/api/scores/submit', {
      ...payload,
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

  showFriendRank(width: number, height: number, dpr: number, gameMode: RunMode): void {
    const context = this.openDataContext
    if (!context) return
    context.postMessage({
      type: 'renderFriendRank',
      key: this.userCloudScoreKey(gameMode),
      gameMode,
      width,
      height,
      dpr,
    })
  }

  clearFriendRank(): void {
    this.openDataContext?.postMessage({ type: 'clear' })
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
      wx?.showShareMenu?.({})
      wx?.updateShareMenu?.({})
      wx?.onShareAppMessage?.(() => ({
        title: '我在竞速小汽车跑出了好成绩，快来挑战我！',
        query: 'from=share',
      }))
    } catch {
      // Share APIs are unavailable in some simulator contexts.
    }
  }

  private writeUserCloudScore(payload: ScorePayload): void {
    if (!wx?.setUserCloudStorage) return

    const gameMode = payload.gameMode
    const bestScore = this.loadBestScore(gameMode)
    const rankScoreMs = payload.elapsedMs + payload.reviveUsed * GAME_CONFIG.economy.revivePenaltyMsForRank
    const value = JSON.stringify({
      gameMode,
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
    }
  }
}

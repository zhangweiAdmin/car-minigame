import { SCORE_STORAGE_KEY, USER_CLOUD_SCORE_KEY } from '../../core/config/gameConfig'
import type { BestScore, GroupContext, ScorePayload } from '../../game/types'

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

  async submitScore(payload: ScorePayload): Promise<void> {
    this.writeUserCloudScore(payload)
    await this.callCloudFunction('submitScore', {
      ...payload,
      clientSubmittedAt: Date.now(),
    })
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

    const value = JSON.stringify({
      bestTimeMs: payload.bestTimeMs,
      elapsedMs: payload.elapsedMs,
      stageReached: payload.stageReached,
      finished: payload.finished,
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
}

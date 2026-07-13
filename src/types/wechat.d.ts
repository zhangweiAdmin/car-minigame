declare const wx: WechatMinigame.Wx | undefined
declare const __wxConfig: { envVersion?: string } | undefined
declare const __API_BASE_URL__: string | undefined
declare const __REWARDED_VIDEO_AD_UNIT_ID__: string | undefined

declare namespace WechatMinigame {
  type Callback<T = unknown> = (res: T) => void

  type Touch = {
    identifier?: number
    clientX: number
    clientY: number
    pageX?: number
    pageY?: number
  }

  type TouchEvent = {
    touches: Touch[]
    changedTouches: Touch[]
  }

  type Canvas = {
    width: number
    height: number
    getContext(type: '2d'): CanvasRenderingContext2D
    requestAnimationFrame?(callback: (time: number) => void): number
    cancelAnimationFrame?(id: number): void
    toTempFilePath?(options: Record<string, unknown>): void
  }

  type SystemInfo = {
    windowWidth: number
    windowHeight: number
    pixelRatio: number
    safeArea?: {
      top: number
      bottom: number
      left: number
      right: number
      width: number
      height: number
    }
    statusBarHeight?: number
  }

  type SharePayload = {
    title: string
    imageUrl?: string
    query?: string
  }

  type EnterOptions = {
    scene?: number
    query?: Record<string, string>
    shareTicket?: string
    referrerInfo?: Record<string, unknown>
  }

  type GroupEnterInfoResult = {
    errMsg?: string
    encryptedData?: string
    iv?: string
    cloudID?: string
  }

  type OpenDataContext = {
    canvas: Canvas
    postMessage(message: Record<string, unknown>): void
  }

  type RequestMethod = 'GET' | 'POST' | 'PUT' | 'DELETE'

  type RewardedVideoAdCloseResult = {
    isEnded?: boolean
  }

  type RewardedVideoAd = {
    load?(): Promise<void>
    show(): Promise<void>
    onClose(callback: Callback<RewardedVideoAdCloseResult | undefined>): void
    offClose?(callback: Callback<RewardedVideoAdCloseResult | undefined>): void
    onError(callback: Callback<{ errMsg?: string; errCode?: number }>): void
    offError?(callback: Callback<{ errMsg?: string; errCode?: number }>): void
    destroy?(): void
  }

  type RequestResult<T = unknown> = {
    data: T
    statusCode: number
    header?: Record<string, string>
    errMsg?: string
  }

  type InnerAudioContext = {
    src: string
    loop: boolean
    volume: number
    obeyMuteSwitch?: boolean
    playbackRate?: number
    play(): void
    pause(): void
    stop(): void
    destroy?(): void
  }

  type Wx = {
    env?: { USER_DATA_PATH?: string }
    createCanvas(): Canvas
    createInnerAudioContext?(): InnerAudioContext
    createRewardedVideoAd?(options: { adUnitId: string; multiton?: boolean }): RewardedVideoAd
    getSystemInfoSync(): SystemInfo
    onTouchStart(callback: Callback<TouchEvent>): void
    onTouchMove(callback: Callback<TouchEvent>): void
    onTouchEnd(callback: Callback<TouchEvent>): void
    onTouchCancel(callback: Callback<TouchEvent>): void
    onShow?(callback: Callback<EnterOptions>): void
    onHide?(callback: Callback<Record<string, unknown>>): void
    getEnterOptionsSync?(): EnterOptions
    showShareMenu?(options?: Record<string, unknown>): void
    updateShareMenu?(options?: Record<string, unknown>): void
    onShareAppMessage?(callback: () => SharePayload): void
    shareAppMessage?(payload: SharePayload): void
    vibrateShort?(options?: {
      type?: 'light' | 'medium' | 'heavy'
      success?: Callback
      fail?: Callback
      complete?: Callback
    }): void
    getGroupEnterInfo?(options: {
      allowSingleChat?: boolean
      needGroupOpenID?: boolean
      success?: Callback<GroupEnterInfoResult>
      fail?: Callback
      complete?: Callback
    }): void
    getShareInfo?(options: {
      shareTicket: string
      timeout?: number
      success?: Callback<GroupEnterInfoResult>
      fail?: Callback
      complete?: Callback
    }): void
    login?(options: {
      timeout?: number
      success?: Callback<{ code: string; errMsg?: string }>
      fail?: Callback
      complete?: Callback
    }): void
    request?<T = unknown>(options: {
      url: string
      data?: unknown
      method?: RequestMethod
      header?: Record<string, string>
      timeout?: number
      success?: Callback<RequestResult<T>>
      fail?: Callback
      complete?: Callback
    }): void
    setStorageSync(key: string, data: unknown): void
    getStorageSync<T = unknown>(key: string): T
    removeStorageSync?(key: string): void
    getOpenDataContext?(): OpenDataContext
    setUserCloudStorage?(options: {
      KVDataList: Array<{ key: string; value: string }>
      success?: Callback
      fail?: Callback
      complete?: Callback
    }): void
    showToast?(options: { title: string; icon?: 'success' | 'error' | 'none'; duration?: number }): void
    showModal?(options: {
      title: string
      content: string
      showCancel?: boolean
      success?: Callback<{ confirm: boolean; cancel: boolean }>
    }): void
  }
}

declare const wx: WechatMinigame.Wx | undefined
declare const __wxConfig: { envVersion?: string } | undefined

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

  type OpenDataContext = {
    canvas: Canvas
    postMessage(message: Record<string, unknown>): void
  }

  type Cloud = {
    init(options?: Record<string, unknown>): void
    callFunction(options: {
      name: string
      data?: Record<string, unknown>
      success?: Callback
      fail?: Callback
      complete?: Callback
    }): Promise<{ result?: unknown }>
    CloudID?(cloudId: string): unknown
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
    cloud?: Cloud
    createCanvas(): Canvas
    createInnerAudioContext?(): InnerAudioContext
    getSystemInfoSync(): SystemInfo
    onTouchStart(callback: Callback<TouchEvent>): void
    onTouchMove(callback: Callback<TouchEvent>): void
    onTouchEnd(callback: Callback<TouchEvent>): void
    onTouchCancel(callback: Callback<TouchEvent>): void
    onShow?(callback: Callback<Record<string, unknown>>): void
    onHide?(callback: Callback<Record<string, unknown>>): void
    getEnterOptionsSync?(): { shareTicket?: string; scene?: number; query?: Record<string, string> }
    showShareMenu?(options?: Record<string, unknown>): void
    updateShareMenu?(options?: Record<string, unknown>): void
    onShareAppMessage?(callback: () => SharePayload): void
    shareAppMessage?(payload: SharePayload): void
    setStorageSync(key: string, data: unknown): void
    getStorageSync<T = unknown>(key: string): T
    removeStorageSync?(key: string): void
    getOpenDataContext?(): OpenDataContext
    getGroupEnterInfo?(options: {
      allowSingleChat?: boolean
      needGroupOpenID?: boolean
      success?: Callback<Record<string, unknown>>
      fail?: Callback
      complete?: Callback
    }): void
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

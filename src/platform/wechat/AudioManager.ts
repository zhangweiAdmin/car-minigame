import { GAME_CONFIG } from '../../core/config/gameConfig'
import { clamp } from '../../core/math'
import type { SpeedMode } from '../../game/types'

type TrackName = 'engine' | 'boost'

type DrivingAudioState = {
  isPlaying: boolean
  speedMode: SpeedMode
  speed: number
  maxBoostSpeed: number
}

export class AudioManager {
  private readonly engine: WechatMinigame.InnerAudioContext | null
  private readonly boost: WechatMinigame.InnerAudioContext | null
  private unlocked = false
  private enginePlaying = false
  private boostPlaying = false

  constructor() {
    this.engine = this.createLoop('assets/audio/engine_loop.wav', 0)
    this.boost = this.createLoop('assets/audio/boost_loop.wav', 0)
  }

  unlock(): void {
    this.unlocked = true
  }

  update(state: DrivingAudioState): void {
    if (!this.unlocked || !state.isPlaying) {
      this.pauseAll()
      return
    }

    const maxSpeed = Math.max(GAME_CONFIG.speedUnitsPerSecond.cruise, state.maxBoostSpeed)
    const speedRatio = clamp(
      (state.speed - GAME_CONFIG.speedUnitsPerSecond.slow) /
        (maxSpeed - GAME_CONFIG.speedUnitsPerSecond.slow),
      0,
      1,
    )
    const isBoosting = state.speedMode === 'boost'
    const boostRatio = isBoosting ? speedRatio : 0
    const engineVolume = isBoosting ? 0.46 + speedRatio * 0.2 : 0.4 + speedRatio * 0.26
    const boostVolume = isBoosting ? 0.1 + boostRatio * 0.58 : 0

    this.setVolume(this.engine, engineVolume)
    this.ensurePlaying('engine')
    this.setPlaybackRate(this.engine, 0.86 + speedRatio * 0.22)

    this.setVolume(this.boost, boostVolume)
    if (isBoosting) {
      this.ensurePlaying('boost')
      this.setPlaybackRate(this.boost, 0.98 + boostRatio * 0.26)
    } else {
      this.pauseTrack('boost')
    }
  }

  pauseAll(): void {
    this.pauseTrack('engine')
    this.pauseTrack('boost')
  }

  stopAll(): void {
    this.stopTrack('engine')
    this.stopTrack('boost')
  }

  destroy(): void {
    this.engine?.destroy?.()
    this.boost?.destroy?.()
  }

  private createLoop(src: string, volume: number): WechatMinigame.InnerAudioContext | null {
    if (typeof wx === 'undefined' || !wx.createInnerAudioContext) return null

    const audio = wx.createInnerAudioContext()
    audio.src = src
    audio.loop = true
    audio.volume = volume
    audio.obeyMuteSwitch = true
    return audio
  }

  private ensurePlaying(trackName: TrackName): void {
    const audio = this.track(trackName)
    if (!audio || this.isPlaying(trackName)) return

    try {
      audio.play()
      this.markPlaying(trackName, true)
    } catch {
      this.markPlaying(trackName, false)
    }
  }

  private pauseTrack(trackName: TrackName): void {
    const audio = this.track(trackName)
    if (!audio || !this.isPlaying(trackName)) return

    try {
      audio.pause()
    } finally {
      this.markPlaying(trackName, false)
    }
  }

  private stopTrack(trackName: TrackName): void {
    const audio = this.track(trackName)
    if (!audio) return

    try {
      audio.stop()
    } finally {
      this.markPlaying(trackName, false)
    }
  }

  private track(trackName: TrackName): WechatMinigame.InnerAudioContext | null {
    return trackName === 'engine' ? this.engine : this.boost
  }

  private isPlaying(trackName: TrackName): boolean {
    return trackName === 'engine' ? this.enginePlaying : this.boostPlaying
  }

  private markPlaying(trackName: TrackName, value: boolean): void {
    if (trackName === 'engine') {
      this.enginePlaying = value
      return
    }

    this.boostPlaying = value
  }

  private setVolume(audio: WechatMinigame.InnerAudioContext | null, volume: number): void {
    if (!audio) return
    audio.volume = clamp(volume, 0, 1)
  }

  private setPlaybackRate(audio: WechatMinigame.InnerAudioContext | null, playbackRate: number): void {
    if (!audio) return
    audio.playbackRate = clamp(playbackRate, 0.5, 2)
  }
}

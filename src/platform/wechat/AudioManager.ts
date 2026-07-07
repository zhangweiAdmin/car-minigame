import { GAME_CONFIG } from '../../core/config/gameConfig'
import { clamp } from '../../core/math'
import type { SpeedMode } from '../../game/types'

type TrackName = 'engine' | 'boost'
const HORN_SRC = 'assets/audio/horn.wav'
const CRASH_SRC = 'assets/audio/crash.wav'
const EXPLOSION_SRC = 'assets/audio/explosion.wav'
const POWERUP_SRC = 'assets/audio/powerup.wav'
const HAMMER_SRC = 'assets/audio/hammer.wav'
const BULLET_HIT_SRC = 'assets/audio/bullet_hit.wav'
const CANNON_HIT_SRC = 'assets/audio/cannon_hit.wav'

type DrivingAudioState = {
  isPlaying: boolean
  speedMode: SpeedMode
  speed: number
  maxBoostSpeed: number
}

export class AudioManager {
  private readonly engine: WechatMinigame.InnerAudioContext | null
  private readonly boost: WechatMinigame.InnerAudioContext | null
  private readonly horn: WechatMinigame.InnerAudioContext | null
  private readonly crash: WechatMinigame.InnerAudioContext | null
  private readonly explosion: WechatMinigame.InnerAudioContext | null
  private readonly powerup: WechatMinigame.InnerAudioContext | null
  private readonly hammer: WechatMinigame.InnerAudioContext | null
  private readonly bulletHit: WechatMinigame.InnerAudioContext | null
  private readonly cannonHit: WechatMinigame.InnerAudioContext | null
  private unlocked = false
  private enginePlaying = false
  private boostPlaying = false

  constructor() {
    this.configureInnerAudioOption()
    this.engine = this.createLoop('assets/audio/engine_loop.wav', 0)
    this.boost = this.createLoop('assets/audio/boost_loop.wav', 0)
    this.horn = this.createOneShot(HORN_SRC, 1.0)
    this.crash = this.createOneShot(CRASH_SRC, 1.0)
    this.explosion = this.createOneShot(EXPLOSION_SRC, 1.0)
    this.powerup = this.createOneShot(POWERUP_SRC, 0.95)
    this.hammer = this.createOneShot(HAMMER_SRC, 1.0)
    this.bulletHit = this.createOneShot(BULLET_HIT_SRC, 0.95)
    this.cannonHit = this.createOneShot(CANNON_HIT_SRC, 1.0)
  }

  unlock(): void {
    this.configureInnerAudioOption()
    this.unlocked = true
  }

  private configureInnerAudioOption(): void {
    if (typeof wx === 'undefined') return
    const setInnerAudioOption = (wx as unknown as {
      setInnerAudioOption?: (opts: Record<string, boolean>) => void
    }).setInnerAudioOption
    if (!setInnerAudioOption) return

    try {
      setInnerAudioOption.call(wx, { obeyMuteSwitch: false, speakerOn: true })
    } catch {
      // ignore
    }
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
    const engineVolume = isBoosting ? 0.9 + speedRatio * 0.1 : 0.78 + speedRatio * 0.18
    const enginePlaybackRate = isBoosting ? 0.98 + speedRatio * 0.22 : 0.92 + speedRatio * 0.12
    const boostVolume = isBoosting ? 0.18 + boostRatio * 0.28 : 0

    this.setVolume(this.engine, engineVolume)
    this.ensurePlaying('engine')
    this.setPlaybackRate(this.engine, enginePlaybackRate)

    this.setVolume(this.boost, boostVolume)
    if (isBoosting) {
      this.ensurePlaying('boost')
      this.setPlaybackRate(this.boost, 0.92 + boostRatio * 0.18)
    } else {
      this.pauseTrack('boost')
    }
  }

  playHorn(): void {
    this.playOneShot(this.horn)
  }

  playCrash(): void {
    this.playOneShot(this.crash)
  }

  playExplosion(): void {
    this.playOneShot(this.explosion)
  }

  playPowerup(): void {
    this.playOneShot(this.powerup)
  }

  playHammer(): void {
    this.playOneShot(this.hammer)
  }

  playBulletHit(): void {
    this.playOneShot(this.bulletHit)
  }

  playCannonHit(): void {
    this.playOneShot(this.cannonHit)
  }

  private playOneShot(audio: WechatMinigame.InnerAudioContext | null): void {
    if (!this.unlocked) return
    if (!audio) return
    try {
      audio.stop()
      audio.play()
    } catch {
      // ignore playback errors
    }
  }

  private createOneShot(src: string, volume: number): WechatMinigame.InnerAudioContext | null {
    if (typeof wx === 'undefined' || !wx.createInnerAudioContext) return null
    const audio = wx.createInnerAudioContext()
    audio.src = src
    audio.loop = false
    audio.volume = volume
    audio.obeyMuteSwitch = false
    ;(audio as unknown as Record<string, unknown>).webAudio = false
    return audio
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
    this.horn?.destroy?.()
    this.crash?.destroy?.()
    this.explosion?.destroy?.()
    this.powerup?.destroy?.()
    this.hammer?.destroy?.()
    this.bulletHit?.destroy?.()
    this.cannonHit?.destroy?.()
  }

  private createLoop(src: string, volume: number): WechatMinigame.InnerAudioContext | null {
    if (typeof wx === 'undefined' || !wx.createInnerAudioContext) return null

    const audio = wx.createInnerAudioContext()
    audio.src = src
    audio.loop = true
    audio.volume = volume
    audio.obeyMuteSwitch = false
    ;(audio as unknown as Record<string, unknown>).webAudio = false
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

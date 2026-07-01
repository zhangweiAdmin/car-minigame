import type { Rect } from '../core/math'

export type SpeedMode = 'slow' | 'cruise' | 'boost'
export type SceneMode = 'menu' | 'playing' | 'paused' | 'revive' | 'stageComplete' | 'result' | 'rank' | 'help'
export type RunResult = 'win' | 'timeout' | 'crash'

export type PlayerState = {
  laneIndex: number
  x: number
  y: number
  speedMode: SpeedMode
  boostSpeed: number
  isJumping: boolean
  jumpTimerMs: number
  jumpInvincibleMs: number
  jumpAdvanceRemaining: number
  jumpCharges: number
  jumpIgnoredVehicleId: number | null
  reviveCountLeft: number
  invincibleMs: number
  laneChangeMs: number
}

export type RunState = {
  elapsedMs: number
  totalDistance: number
  stageIndex: number
  stageDistance: number
  isPaused: boolean
  isGameOver: boolean
  result: RunResult | null
  runId: string | null
  highestStageReached: number
}

export type Vehicle = {
  id: number
  laneIndex: number
  worldY: number
  speed: number
  color: string
  width: number
  height: number
}

export type SafeSnapshot = {
  elapsedMs: number
  totalDistance: number
  stageIndex: number
  stageDistance: number
  highestStageReached: number
}

export type ButtonId =
  | 'start'
  | 'help'
  | 'rank'
  | 'pause'
  | 'resume'
  | 'restart'
  | 'menu'
  | 'left'
  | 'right'
  | 'jump'
  | 'slow'
  | 'boost'
  | 'revive'
  | 'endRun'
  | 'share'
  | 'closeRank'
  | 'back'

export type Button = Rect & {
  id: ButtonId
  label: string
  disabled?: boolean
  variant?: 'blue' | 'orange' | 'cyan' | 'gold' | 'danger' | 'ghost' | 'success'
}

export type ScorePayload = {
  runId: string | null
  elapsedMs: number
  bestTimeMs: number
  stageReached: number
  finished: boolean
  reviveUsed: number
  result: RunResult
  groupIdHash?: string
}

export type BestScore = {
  bestTimeMs: number
  finished: boolean
  stageReached: number
  updatedAt: number
}

export type GroupContext = {
  groupIdHash?: string
  shareTicket?: string
  scene?: number
}

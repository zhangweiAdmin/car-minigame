import type { Rect } from '../core/math'

export type SpeedMode = 'slow' | 'cruise' | 'boost'
export type SceneMode =
  | 'menu'
  | 'playing'
  | 'paused'
  | 'revive'
  | 'stageComplete'
  | 'result'
  | 'rank'
  | 'help'
  | 'profile'
export type RunResult = 'win' | 'timeout' | 'crash'

export type AbilityKind =
  | 'horn'
  | 'jump'
  | 'hammer'
  | 'gun'
  | 'cannon'
  | 'bomb'
  | 'missile'
  | 'laser'

export type AbilityScope =
  | 'frontVehicles'
  | 'none'
  | 'circle'
  | 'visibleArea'
  | 'currentLaneDuration'

export type PlayerState = {
  laneIndex: number
  x: number
  y: number
  speedMode: SpeedMode
  boostSpeed: number
  // Ability system (replaces universal jump)
  abilityType: AbilityKind
  abilityCharges: number
  isAbilityActive: boolean
  abilityTimerMs: number
  abilityInvincibleMs: number
  abilityAdvanceRemaining: number
  abilityIgnoredVehicleId: number | null
  // Timed effects
  laserMs: number
  laserLaneIndex: number
  // Revival
  reviveCountLeft: number
  reviveUsed: number
  crashCount: number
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
  x: number
  laneChangeMs: number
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
  | 'profile'
  | 'rank'
  | 'pause'
  | 'resume'
  | 'restart'
  | 'menu'
  | 'left'
  | 'right'
  | 'ability'
  | 'slow'
  | 'boost'
  | 'revive'
  | 'endRun'
  | 'share'
  | 'closeRank'
  | 'back'
  | 'checkIn'
  | 'vehicle'
  | 'color'
  | 'claimGroupReward'

export type Button = Rect & {
  id: ButtonId
  label: string
  disabled?: boolean
  variant?: 'blue' | 'orange' | 'cyan' | 'gold' | 'danger' | 'ghost' | 'success'
  payload?: string
}

export type VehicleBrand = {
  id: string
  tier: number
  name: string
  badgeText: string
  speedMultiplier: number
  unlockCost: number
  ability: AbilityKind
  abilityName: string
  abilityIcon: string
  abilityDesc: string
  abilityCharges: number
  abilityScope: AbilityScope
  abilityRangeCarLengths?: number
  abilityTargetCount?: number
  abilityDurationMs?: number
}

export type CarColor = {
  id: string
  name: string
  hex: string
}

export type PlayerProfile = {
  coinBalance: number
  ownedVehicleIds: string[]
  equippedVehicleId: string
  selectedColorId: string
  canCheckInToday: boolean
  checkInStreak: number
}

export type RunRewardResult = {
  amount: number
  coinBalance: number
  capped: boolean
  alreadyClaimed?: boolean
}

export type SubmitScoreResult = {
  accepted: boolean
  suspicious: boolean
  runReward?: RunRewardResult
}

export type CheckInResult = {
  accepted: boolean
  amount: number
  coinBalance: number
  checkInStreak: number
  alreadyClaimed?: boolean
}

export type PurchaseVehicleResult = {
  accepted: boolean
  coinBalance: number
  ownedVehicleIds: string[]
  reason?: 'not_enough_coins' | 'already_owned' | 'previous_tier_required' | 'unknown_vehicle'
}

export type EquipVehicleResult = {
  accepted: boolean
  equippedVehicleId: string
  selectedColorId: string
  reason?: 'not_owned' | 'unknown_vehicle' | 'unknown_color'
}

export type GroupRewardResult = {
  accepted: boolean
  amount: number
  coinBalance: number
  rank?: number
  participantCount?: number
  reason?:
    | 'missing_group'
    | 'not_ranked'
    | 'not_finished'
    | 'rank_not_rewarded'
    | 'already_claimed'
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

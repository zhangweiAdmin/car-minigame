import type { Rect } from '../core/math'

export type SpeedMode = 'slow' | 'cruise' | 'boost'
export type RunMode = 'race' | 'endless'
export type RankScope = 'friend' | 'group'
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
  gameMode: RunMode
  elapsedMs: number
  totalDistance: number
  stageIndex: number
  stageDistance: number
  isPaused: boolean
  isGameOver: boolean
  result: RunResult | null
  runId: string | null
  highestStageReached: number
  abilityHits: number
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
  | 'rankRace'
  | 'rankEndless'
  | 'rankFriend'
  | 'rankGroup'
  | 'claimGroupReward'
  | 'adRevive'
  | 'doubleCoins'
  | 'doubleCheckIn'
  | 'doubleDailyTasks'
  | 'adCoins'
  | 'adSkillBoost'
  | 'trialVehicle'
  | 'claimDailyTasks'
  | 'claimSkillBoost'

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
  visualStyle: VehicleVisualStyle
}

export type BodyShape = 'box' | 'sedan' | 'sport' | 'super' | 'hyper'

export type VehicleVisualStyle = {
  bodyShape: BodyShape
  trimLevel: number
  gloss: number
  spoiler: boolean
  racingStripes: number
  hoodScoop: boolean
  lightBar: boolean
  glowColor: string | null
  underglow: boolean
  neonAccent: boolean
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
  dailyTasks: DailyTaskSummary
  canClaimSkillBoost: boolean
  canClaimSkillBoostAd: boolean
  skillBoostAvailable: boolean
  skillBoostCharges: number
  adCoinAmount: number
  adCoinClaimsToday: number
  adCoinDailyLimit: number
}

export type RunRewardResult = {
  amount: number
  coinBalance: number
  capped: boolean
  alreadyClaimed?: boolean
}

export type RunRewardDoubleResult = {
  accepted: boolean
  amount: number
  coinBalance: number
  alreadyClaimed?: boolean
  reason?: 'missing_run_id' | 'invalid_run' | 'run_not_finished' | 'no_run_reward' | 'already_claimed'
}

export type DailyTask = {
  id: string
  title: string
  reward: number
  completed: boolean
  claimed: boolean
}

export type DailyTaskSummary = {
  dateKey: string
  completedCount: number
  claimedCount: number
  claimableAmount: number
  tasks: DailyTask[]
}

export type DailyTaskClaimResult = {
  accepted: boolean
  amount: number
  coinBalance: number
  summary: DailyTaskSummary
  alreadyClaimed?: boolean
  reason?: 'already_claimed' | 'no_daily_task_reward'
}

export type SkillBoostClaimResult = {
  accepted: boolean
  coinBalance: number
  canClaimSkillBoost: boolean
  canClaimSkillBoostAd: boolean
  skillBoostAvailable: boolean
  skillBoostCharges: number
  alreadyClaimed?: boolean
  reason?: 'already_claimed'
}

export type StartRunResult = {
  runId: string | null
  skillBoostActive?: boolean
  skillBoostBonusCharges?: number
}

export type AdCoinClaimResult = {
  accepted: boolean
  amount: number
  coinBalance: number
  adCoinClaimsToday: number
  adCoinDailyLimit: number
  reason?: 'daily_limit'
}

export type GroupContext = {
  shareTicket: string
  groupIdHash: string | null
  resolved: boolean
  reason?: string
}

export type GroupRankSummary = {
  groupIdHash: string
  dateKey: string
  gameMode: RunMode
  participantCount: number
  myRank: number | null
  rewardAmount: number
  rewardClaimedAmount: number
  rewardClaimableAmount: number
}

export type GroupRewardResult = {
  accepted: boolean
  amount: number
  coinBalance: number
  rank?: number | null
  participantCount?: number
  rewardClaimedAmount?: number
  rewardClaimableAmount?: number
  alreadyClaimed?: boolean
  reason?: 'no_group' | 'not_ranked' | 'rank_not_rewarded' | 'already_claimed' | 'invalid_group'
}

export type SubmitScoreResult = {
  accepted: boolean
  suspicious: boolean
  runReward?: RunRewardResult
  groupRank?: GroupRankSummary | null
  dailyTasks?: DailyTaskSummary
  reason?: string
}

export type CheckInResult = {
  accepted: boolean
  amount: number
  coinBalance: number
  checkInStreak: number
  alreadyClaimed?: boolean
  reason?: 'already_claimed' | 'no_check_in'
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

export type ScorePayload = {
  gameMode: RunMode
  runId: string | null
  groupIdHash?: string | null
  elapsedMs: number
  bestTimeMs: number
  distance: number
  bestDistance: number
  stageReached: number
  finished: boolean
  reviveUsed: number
  abilityHits: number
  result: RunResult
}

export type BestScore = {
  gameMode?: RunMode
  bestTimeMs: number
  bestDistance?: number
  finished: boolean
  stageReached: number
  updatedAt: number
}

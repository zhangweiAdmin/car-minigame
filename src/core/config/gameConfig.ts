const NPC_MIN_SPEED = 42
const NPC_MAX_SPEED = 118

export const GAME_CONFIG = {
  lanes: 7,
  maxRunMs: 240_000,
  stageDistances: [10000, 10000, 10000],
  speedUnitsPerSecond: {
    slow: NPC_MIN_SPEED,
    cruise: 88,
    boost: 132,
  },
  boostAccelerationPerSecond: 34,
  maxBoostSpeed: 220,
  enemySpeedUnitsPerSecond: {
    min: NPC_MIN_SPEED,
    max: NPC_MAX_SPEED,
  },
  laneChangeMs: 150,
  jumpDurationMs: 720,
  jumpAdvanceUnits: 105,
  jumpAssistRangeUnits: 180,
  jumpInvincibleMs: 860,
  jumpLiftPx: 104,
  reviveInvincibleMs: 1000,
  spawnMs: {
    min: 450,
    max: 900,
  },
  worldToPx: 0.85,
  safeDistanceUnits: 190,
  safeSnapshotDistance: 80,
  safeSnapshotMs: 2000,
  playerCar: {
    widthRatio: 0.56,
    height: 72,
  },
  enemyCar: {
    widthRatio: 0.58,
    height: 74,
  },
  collision: {
    playerWidthRatio: 0.78,
    playerLaneChangeWidthRatio: 0.64,
    playerHeightRatio: 0.86,
    enemyWidthRatio: 0.82,
    enemyHeightRatio: 0.88,
  },
  colors: {
    bgTop: '#11213a',
    bgBottom: '#06111f',
    road: '#243447',
    roadEdge: '#4ec5ff',
    laneLine: '#ffd95e',
    playerCar: '#27f5d1',
    enemy: ['#ff6b6b', '#ffd166', '#57a5ff', '#f4f7fb'],
    danger: '#ff4d6d',
    success: '#53d86a',
    panel: 'rgba(9, 18, 31, 0.78)',
    panelStrong: 'rgba(5, 12, 22, 0.92)',
    panelBorder: 'rgba(255, 255, 255, 0.14)',
    textMain: '#f3fbff',
    textSub: '#a9bfd3',
    accent: '#ff9f43',
    skill: '#ffd95e',
    blue: '#4ec5ff',
  },
} as const

export const SCORE_STORAGE_KEY = 'race_car_best_score'
export const SAVE_STORAGE_KEY = 'race_car_run_save'
export const USER_CLOUD_SCORE_KEY = 'race_best_time'

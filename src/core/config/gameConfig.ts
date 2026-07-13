import type { AbilityKind, AbilityScope } from '../../game/types'

const NPC_MIN_SPEED = 42
const NPC_MAX_SPEED = 118

export const GAME_CONFIG = {
  lanes: 7,
  totalLives: 3,
  maxRunMs: 240_000,
  stageDistances: [10000, 10000, 10000],
  speedUnitsPerSecond: {
    slow: NPC_MIN_SPEED,
    cruise: 88,
    boost: 132,
  },
  boostAccelerationPerSecond: 34,
  brakeTierMultiplier: {
    min: 1,
    max: 1.45,
  },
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
  visualSpeedMultiplier: 1.55,
  safeDistanceUnits: 190,
  safeSnapshotDistance: 80,
  safeSnapshotMs: 2000,
  stageDifficulty: [
    {
      id: 1,
      name: '普通驾驶',
      maxBoostSpeed: 220,
      enemySpeed: { min: 42, max: 96 },
      spawnMs: { min: 650, max: 1050 },
      safeDistanceUnits: 220,
      slowBlockerChance: 0.12,
      fastCarChance: 0.08,
      blendDistanceUnits: 0,
    },
    {
      id: 2,
      name: '高速适应',
      maxBoostSpeed: 280,
      enemySpeed: { min: 62, max: 175 },
      spawnMs: { min: 440, max: 740 },
      safeDistanceUnits: 175,
      slowBlockerChance: 0.22,
      fastCarChance: 0.2,
      blendDistanceUnits: 600,
    },
    {
      id: 3,
      name: '极速冲刺',
      maxBoostSpeed: 360,
      enemySpeed: { min: 90, max: 300 },
      spawnMs: { min: 240, max: 420 },
      safeDistanceUnits: 120,
      slowBlockerChance: 0.38,
      fastCarChance: 0.36,
      blendDistanceUnits: 600,
    },
  ],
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
  vehicleBrands: [
    {
      id: 'wuling', tier: 1, name: '川岳', badgeText: '川岳',
      speedMultiplier: 1, unlockCost: 0,
      ability: 'horn', abilityName: '鸣笛', abilityIcon: '📯', abilityDesc: '三车身内让前方 1 辆车变道让路',
      abilityCharges: 3, abilityScope: 'frontVehicles', abilityRangeCarLengths: 3, abilityTargetCount: 1,
      visualStyle: {
        bodyShape: 'box', trimLevel: 0, gloss: 0.2,
        spoiler: false, racingStripes: 0, hoodScoop: false,
        lightBar: false, glowColor: null, underglow: false, neonAccent: false,
      },
    },
    {
      id: 'byd', tier: 2, name: '星辙', badgeText: '星辙',
      speedMultiplier: 1.05, unlockCost: 300,
      ability: 'jump', abilityName: '弹跳', abilityIcon: '🦘', abilityDesc: '无距离限制，弹跳越过前方车辆',
      abilityCharges: 5, abilityScope: 'none',
      visualStyle: {
        bodyShape: 'sedan', trimLevel: 0, gloss: 0.36,
        spoiler: false, racingStripes: 0, hoodScoop: false,
        lightBar: false, glowColor: null, underglow: false, neonAccent: false,
      },
    },
    {
      id: 'volkswagen', tier: 3, name: '诺驰', badgeText: '诺驰',
      speedMultiplier: 1.1, unlockCost: 600,
      ability: 'hammer', abilityName: '铁锤', abilityIcon: '🔨', abilityDesc: '三车身内击飞前方 1 辆车',
      abilityCharges: 5, abilityScope: 'frontVehicles', abilityRangeCarLengths: 3, abilityTargetCount: 1,
      visualStyle: {
        bodyShape: 'sedan', trimLevel: 1, gloss: 0.42,
        spoiler: false, racingStripes: 0, hoodScoop: false,
        lightBar: false, glowColor: null, underglow: false, neonAccent: false,
      },
    },
    {
      id: 'lynkco', tier: 4, name: '凌拓', badgeText: '凌拓',
      speedMultiplier: 1.16, unlockCost: 1000,
      ability: 'gun', abilityName: '机枪', abilityIcon: '︻╦', abilityDesc: '三车身内射击当前和相邻车道前方 2 辆',
      abilityCharges: 5, abilityScope: 'frontVehicles', abilityRangeCarLengths: 3, abilityTargetCount: 2,
      visualStyle: {
        bodyShape: 'sport', trimLevel: 1, gloss: 0.58,
        spoiler: true, racingStripes: 0, hoodScoop: false,
        lightBar: false, glowColor: '#27f5d1', underglow: false, neonAccent: false,
      },
    },
    {
      id: 'cadillac', tier: 5, name: '曜锋', badgeText: '曜锋',
      speedMultiplier: 1.22, unlockCost: 1500,
      ability: 'cannon', abilityName: '大炮', abilityIcon: '◉━', abilityDesc: '四车身内命中前车，击毁当前车道连续 3 辆',
      abilityCharges: 4, abilityScope: 'frontVehicles', abilityRangeCarLengths: 4, abilityTargetCount: 3,
      visualStyle: {
        bodyShape: 'sport', trimLevel: 2, gloss: 0.65,
        spoiler: false, racingStripes: 0, hoodScoop: false,
        lightBar: false, glowColor: '#ff9f43', underglow: false, neonAccent: false,
      },
    },
    {
      id: 'audi', tier: 6, name: '维霆', badgeText: '维霆',
      speedMultiplier: 1.29, unlockCost: 2400,
      ability: 'bomb', abilityName: '炸弹', abilityIcon: '💥', abilityDesc: '四车身半径内方圆一圈车辆全爆',
      abilityCharges: 3, abilityScope: 'circle', abilityRangeCarLengths: 4,
      visualStyle: {
        bodyShape: 'super', trimLevel: 2, gloss: 0.75,
        spoiler: false, racingStripes: 0, hoodScoop: false,
        lightBar: false, glowColor: '#4ec5ff', underglow: true, neonAccent: false,
      },
    },
    {
      id: 'bmw', tier: 7, name: '擎霄', badgeText: '擎霄',
      speedMultiplier: 1.37, unlockCost: 3600,
      ability: 'missile', abilityName: '导弹', abilityIcon: '🚀', abilityDesc: '五车身内锁定目标，击爆可视区域车辆',
      abilityCharges: 3, abilityScope: 'visibleArea', abilityRangeCarLengths: 5,
      visualStyle: {
        bodyShape: 'super', trimLevel: 3, gloss: 0.85,
        spoiler: false, racingStripes: 0, hoodScoop: false,
        lightBar: false, glowColor: '#4ec5ff', underglow: true, neonAccent: false,
      },
    },
    {
      id: 'benz', tier: 8, name: '宸曜', badgeText: '宸曜',
      speedMultiplier: 1.46, unlockCost: 5200,
      ability: 'laser', abilityName: '激光', abilityIcon: '⚡', abilityDesc: '当前车道前方车辆，激光持续 3s',
      abilityCharges: 3, abilityScope: 'currentLaneDuration', abilityDurationMs: 3000,
      visualStyle: {
        bodyShape: 'hyper', trimLevel: 3, gloss: 0.95,
        spoiler: false, racingStripes: 0, hoodScoop: false,
        lightBar: false, glowColor: '#ffd95e', underglow: true, neonAccent: true,
      },
    },
  ] as const satisfies ReadonlyArray<{
    id: string; tier: number; name: string; badgeText: string;
    speedMultiplier: number; unlockCost: number;
    ability: AbilityKind; abilityName: string; abilityIcon: string;
    abilityDesc: string; abilityCharges: number; abilityScope: AbilityScope;
    abilityRangeCarLengths?: number; abilityTargetCount?: number; abilityDurationMs?: number;
    visualStyle: {
      bodyShape: 'box' | 'sedan' | 'sport' | 'super' | 'hyper';
      trimLevel: number; gloss: number;
      spoiler: boolean; racingStripes: number; hoodScoop: boolean;
      lightBar: boolean; glowColor: string | null; underglow: boolean; neonAccent: boolean;
    };
  }>,
  carColors: [
    { id: 'cyan', name: '电光青', hex: '#27f5d1' },
    { id: 'red', name: '赛道红', hex: '#ff4d6d' },
    { id: 'yellow', name: '拉力黄', hex: '#ffd95e' },
    { id: 'blue', name: '极光蓝', hex: '#4ec5ff' },
    { id: 'green', name: '荧光绿', hex: '#53d86a' },
    { id: 'orange', name: '橘焰', hex: '#ff9f43' },
    { id: 'white', name: '珍珠白', hex: '#f4f7fb' },
    { id: 'black', name: '碳黑', hex: '#151b24' },
    { id: 'silver', name: '银灰', hex: '#b8c4d0' },
    { id: 'pink', name: '霓虹粉', hex: '#ff7ac8' },
  ],
  economy: {
    revivePenaltyMsForRank: 10_000,
    runRewardDailyLimit: 20,
    runRewardDailyCoinCap: 1800,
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
export const ENDLESS_SCORE_STORAGE_KEY = 'race_car_endless_best_score'
export const SAVE_STORAGE_KEY = 'race_car_run_save'
export const USER_CLOUD_SCORE_KEY = 'race_best_time'
export const USER_CLOUD_ENDLESS_SCORE_KEY = 'endless_best_distance'

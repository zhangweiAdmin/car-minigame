const crypto = require('node:crypto')
const fs = require('node:fs')
const http = require('node:http')
const path = require('node:path')
const { URL } = require('node:url')

loadEnv(path.join(__dirname, '.env'))
loadEnv(path.join(__dirname, '..', 'cloudfunctions', '.env'))

const MAX_RUN_MS = 240000
const MAX_ENDLESS_MS = 3600000
const MAX_ENDLESS_DISTANCE = 1000000000
const MAX_REVIVE_USED = 3
const REVIVE_PENALTY_MS = 10000
const RUN_REWARD_DAILY_LIMIT = 20
const RUN_REWARD_DAILY_COIN_CAP = 1800
const AD_COIN_REWARD_AMOUNT = 40
const AD_COIN_DAILY_LIMIT = 5
const SKILL_BOOST_DAILY_MAX_CHARGES = 2
const GROUP_RANK_LIMIT = 100
const ENDLESS_DISTANCE_TOLERANCE_MULTIPLIER = 1.35
const ENDLESS_DISTANCE_FLAT_TOLERANCE = 5000
const GROUP_RANK_REWARDS = [
  { rank: 1, amount: 300 },
  { rank: 2, amount: 200 },
  { rank: 3, amount: 120 },
]
const CHECK_IN_REWARDS = [100, 120, 140, 160, 180, 220, 300]
const DAILY_TASKS = [
  { id: 'zero_revive', title: '0复活冲线', reward: 80 },
  { id: 'skill_hits', title: '技能命中3辆', reward: 60 },
  { id: 'stage_breakthrough', title: '突破第3阶段', reward: 60 },
  { id: 'endless_distance', title: '无尽跑到5000米', reward: 80 },
]
const STAGE_DISTANCES = [10000, 10000, 10000]
const STAGE_DIFFICULTY = [
  { maxBoostSpeed: 220 },
  { maxBoostSpeed: 280 },
  { maxBoostSpeed: 360 },
]
const VEHICLE_BRANDS = [
  { id: 'wuling', tier: 1, name: '川岳', badgeText: '川岳', speedMultiplier: 1, unlockCost: 0 },
  { id: 'byd', tier: 2, name: '星辙', badgeText: '星辙', speedMultiplier: 1.05, unlockCost: 300 },
  { id: 'volkswagen', tier: 3, name: '诺驰', badgeText: '诺驰', speedMultiplier: 1.1, unlockCost: 600 },
  { id: 'lynkco', tier: 4, name: '凌拓', badgeText: '凌拓', speedMultiplier: 1.16, unlockCost: 1000 },
  { id: 'cadillac', tier: 5, name: '曜锋', badgeText: '曜锋', speedMultiplier: 1.22, unlockCost: 1500 },
  { id: 'audi', tier: 6, name: '维霆', badgeText: '维霆', speedMultiplier: 1.29, unlockCost: 2400 },
  { id: 'bmw', tier: 7, name: '擎霄', badgeText: '擎霄', speedMultiplier: 1.37, unlockCost: 3600 },
  { id: 'benz', tier: 8, name: '宸曜', badgeText: '宸曜', speedMultiplier: 1.46, unlockCost: 5200 },
]
const CAR_COLORS = [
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
]
const VEHICLE_IDS = VEHICLE_BRANDS.map((vehicle) => vehicle.id)
const COLOR_IDS = CAR_COLORS.map((color) => color.id)

const PORT = numberFromEnv(['GAME_SERVER_PORT', 'API_PORT', 'PORT'], 3100)
const DATA_FILE = process.env.GAME_SERVER_DATA_FILE || path.join(__dirname, 'data', 'db.json')
const WECHAT_APPID = process.env.WECHAT_APPID || process.env.APPID || process.env.MINIGAME_APPID || ''
const WECHAT_APP_SECRET = process.env.WECHAT_APP_SECRET || process.env.WECHAT_SECRET || process.env.APPSECRET || ''
const ALLOW_CLIENT_AUTH = process.env.ALLOW_CLIENT_AUTH === '1' || !WECHAT_APP_SECRET
const DEFAULT_ENV_VERSION = normalizeEnvVersion(process.env.GAME_SERVER_DEFAULT_ENV || 'develop')

let rootDb = loadDb()

function loadEnv(filePath) {
  if (!fs.existsSync(filePath)) return
  const lines = fs.readFileSync(filePath, 'utf8').split(/\r?\n/)
  for (const line of lines) {
    const trimmed = line.trim()
    if (!trimmed || trimmed.startsWith('#') || !trimmed.includes('=')) continue
    const index = trimmed.indexOf('=')
    const key = trimmed.slice(0, index).trim()
    let value = trimmed.slice(index + 1).trim()
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1)
    }
    if (!process.env[key]) process.env[key] = value
  }
}

function numberFromEnv(keys, fallback) {
  for (const key of keys) {
    const value = Number(process.env[key])
    if (Number.isFinite(value) && value > 0) return value
  }
  return fallback
}

function loadDb() {
  try {
    if (fs.existsSync(DATA_FILE)) {
      return normalizeRootDb(JSON.parse(fs.readFileSync(DATA_FILE, 'utf8')))
    }
  } catch (error) {
    console.error('Failed to load db:', error)
  }
  return normalizeRootDb({})
}

function normalizeRootDb(value) {
  if (value.envs && typeof value.envs === 'object') {
    const envs = {}
    for (const [envVersion, envDb] of Object.entries(value.envs)) {
      envs[normalizeEnvVersion(envVersion)] = normalizeDb(envDb || {})
    }
    return { envs }
  }

  const legacyDb = normalizeDb(value)
  const hasLegacyData =
    Object.keys(legacyDb.players).length > 0 ||
    Object.keys(legacyDb.runs).length > 0 ||
    Object.keys(legacyDb.sessions).length > 0 ||
    legacyDb.coinLedger.length > 0 ||
    legacyDb.groupScores.length > 0 ||
    legacyDb.groupDailyScores.length > 0 ||
    legacyDb.groupRankRewards.length > 0 ||
    Object.keys(legacyDb.groupSessions).length > 0
  return {
    envs: hasLegacyData ? { develop: legacyDb } : {},
  }
}

function normalizeDb(value) {
  return {
    players: value.players && typeof value.players === 'object' ? value.players : {},
    runs: value.runs && typeof value.runs === 'object' ? value.runs : {},
    sessions: value.sessions && typeof value.sessions === 'object' ? value.sessions : {},
    coinLedger: Array.isArray(value.coinLedger) ? value.coinLedger : [],
    groupSessions: value.groupSessions && typeof value.groupSessions === 'object' ? value.groupSessions : {},
    groupScores: Array.isArray(value.groupScores) ? value.groupScores : [],
    groupDailyScores: Array.isArray(value.groupDailyScores) ? value.groupDailyScores : [],
    groupRankRewards: Array.isArray(value.groupRankRewards) ? value.groupRankRewards : [],
  }
}

function saveDb() {
  fs.mkdirSync(path.dirname(DATA_FILE), { recursive: true })
  const tempFile = `${DATA_FILE}.${process.pid}.tmp`
  fs.writeFileSync(tempFile, JSON.stringify(rootDb, null, 2))
  fs.renameSync(tempFile, DATA_FILE)
}

function normalizeEnvVersion(value) {
  if (value === 'release') return 'release'
  if (value === 'trial') return 'trial'
  return 'develop'
}

function envDb(envVersion) {
  const key = normalizeEnvVersion(envVersion)
  if (!rootDb.envs[key]) rootDb.envs[key] = normalizeDb({})
  return rootDb.envs[key]
}

function requestEnv(req, body = {}) {
  const headerValue = Array.isArray(req.headers['x-game-env'])
    ? req.headers['x-game-env'][0]
    : req.headers['x-game-env']
  return normalizeEnvVersion(body.envVersion || headerValue || DEFAULT_ENV_VERSION)
}

function dateKey(timestamp = Date.now()) {
  return new Date(timestamp + 8 * 60 * 60 * 1000).toISOString().slice(0, 10)
}

function randomId(prefix) {
  return `${prefix}_${Date.now().toString(36)}_${crypto.randomBytes(8).toString('hex')}`
}

function hash(value) {
  return crypto.createHash('sha256').update(String(value)).digest('hex')
}

function numberInRange(value, min, max, fallback) {
  const num = Number(value)
  if (!Number.isFinite(num)) return fallback
  return Math.max(min, Math.min(max, num))
}

function hasLedger(store, uniqueKey) {
  return store.coinLedger.some((item) => item.uniqueKey === uniqueKey)
}

function adCoinClaimsForDate(store, openid, targetDateKey) {
  return store.coinLedger.filter((item) => (
    item.openid === openid &&
    item.type === 'ad_coin' &&
    item.dateKey === targetDateKey
  )).length
}

function normalizeOwnedVehicleIds(ids) {
  const owned = Array.isArray(ids)
    ? ids.filter((id, index, list) => VEHICLE_IDS.includes(id) && list.indexOf(id) === index)
    : []
  if (owned.length === 0) return ['wuling']
  return owned.includes('wuling') ? owned : ['wuling', ...owned]
}

function defaultPlayer(openid, now) {
  return {
    _id: openid,
    openid,
    createdAt: now,
    lastLoginAt: now,
    updatedAt: now,
    bestFinished: false,
    bestTimeMs: null,
    bestStageReached: 1,
    coinBalance: 0,
    ownedVehicleIds: ['wuling'],
    equippedVehicleId: 'wuling',
    selectedColorId: 'cyan',
    checkInStreak: 0,
    runRewardDateKey: dateKey(now),
    runRewardCountToday: 0,
    runRewardCoinsToday: 0,
    skillBoostDateKey: '',
    skillBoostAvailable: false,
    skillBoostCharges: 0,
    skillBoostRunId: '',
  }
}

function ensurePlayer(store, openid, now = Date.now()) {
  if (!store.players[openid]) {
    store.players[openid] = defaultPlayer(openid, now)
  }

  const player = store.players[openid]
  const ownedVehicleIds = normalizeOwnedVehicleIds(player.ownedVehicleIds)
  player.lastLoginAt = now
  player.updatedAt = now
  player.coinBalance = Number.isFinite(Number(player.coinBalance)) ? Number(player.coinBalance) : 0
  player.ownedVehicleIds = ownedVehicleIds
  if (!ownedVehicleIds.includes(player.equippedVehicleId)) player.equippedVehicleId = 'wuling'
  if (!COLOR_IDS.includes(player.selectedColorId)) player.selectedColorId = 'cyan'
  if (!Number.isFinite(Number(player.checkInStreak))) player.checkInStreak = 0
  if (!Number.isFinite(Number(player.runRewardCountToday))) player.runRewardCountToday = 0
  if (!Number.isFinite(Number(player.runRewardCoinsToday))) player.runRewardCoinsToday = 0
  if (typeof player.skillBoostDateKey !== 'string') player.skillBoostDateKey = ''
  const today = dateKey(now)
  const rawSkillBoostCharges = Number.isFinite(Number(player.skillBoostCharges))
    ? Number(player.skillBoostCharges)
    : player.skillBoostAvailable
      ? 1
      : 0
  player.skillBoostCharges = player.skillBoostDateKey === today
    ? numberInRange(rawSkillBoostCharges, 0, SKILL_BOOST_DAILY_MAX_CHARGES, 0)
    : 0
  player.skillBoostAvailable = player.skillBoostCharges > 0
  if (typeof player.skillBoostRunId !== 'string') player.skillBoostRunId = ''
  return player
}

function publicProfile(store, player, now = Date.now()) {
  const today = dateKey(now)
  const adCoinClaimsToday = adCoinClaimsForDate(store, player.openid, today)
  const skillBoostCharges = numberInRange(player.skillBoostCharges, 0, SKILL_BOOST_DAILY_MAX_CHARGES, 0)
  return {
    coinBalance: Number(player.coinBalance || 0),
    ownedVehicleIds: normalizeOwnedVehicleIds(player.ownedVehicleIds),
    equippedVehicleId: player.equippedVehicleId || 'wuling',
    selectedColorId: player.selectedColorId || 'cyan',
    canCheckInToday: player.lastCheckInDateKey !== dateKey(now),
    checkInStreak: Number(player.checkInStreak || 0),
    dailyTasks: dailyTaskSummary(store, player.openid, now),
    canClaimSkillBoost: player.skillBoostDateKey !== today,
    canClaimSkillBoostAd: !hasLedger(store, `skillBoostAd:${player.openid}:${today}`) && skillBoostCharges < SKILL_BOOST_DAILY_MAX_CHARGES,
    skillBoostAvailable: skillBoostCharges > 0,
    skillBoostCharges,
    adCoinAmount: AD_COIN_REWARD_AMOUNT,
    adCoinClaimsToday,
    adCoinDailyLimit: AD_COIN_DAILY_LIMIT,
    catalog: VEHICLE_BRANDS,
    colors: CAR_COLORS,
  }
}

function vehicleSnapshot(player) {
  const ownedVehicleIds = normalizeOwnedVehicleIds(player.ownedVehicleIds)
  const equippedVehicleId = ownedVehicleIds.includes(player.equippedVehicleId) ? player.equippedVehicleId : 'wuling'
  const vehicle = VEHICLE_BRANDS.find((item) => item.id === equippedVehicleId) || VEHICLE_BRANDS[0]

  return {
    vehicleId: vehicle.id,
    vehicleTier: vehicle.tier,
    speedMultiplier: vehicle.speedMultiplier,
    colorId: player.selectedColorId || 'cyan',
  }
}

function scoreRankMs(score) {
  if (score.gameMode === 'endless') return -Number(score.distance || score.bestDistance || 0)
  if (score.finished) {
    return Number(score.bestTimeMs || score.elapsedMs || MAX_RUN_MS) + Number(score.reviveUsed || 0) * REVIVE_PENALTY_MS
  }
  return MAX_RUN_MS + (3 - Number(score.stageReached || 1)) * 60000 + Number(score.reviveUsed || 0) * REVIVE_PENALTY_MS
}

function shouldReplaceScore(oldScore, nextScore) {
  if (!oldScore) return true
  if (nextScore.gameMode === 'endless') {
    const nextDistance = Number(nextScore.distance || nextScore.bestDistance || 0)
    const oldDistance = Number(oldScore.distance || oldScore.bestDistance || 0)
    if (nextDistance !== oldDistance) return nextDistance > oldDistance
    return Number(nextScore.elapsedMs || MAX_ENDLESS_MS) < Number(oldScore.elapsedMs || MAX_ENDLESS_MS)
  }
  if (nextScore.finished && !oldScore.finished) return true
  if (!nextScore.finished && oldScore.finished) return false
  if (nextScore.finished && oldScore.finished) return scoreRankMs(nextScore) < scoreRankMs(oldScore)
  if (nextScore.stageReached !== oldScore.stageReached) return nextScore.stageReached > oldScore.stageReached
  return scoreRankMs(nextScore) < scoreRankMs(oldScore)
}

function dynamicMinAllowedMs(speedMultiplier) {
  const multiplier = Math.max(1, Number(speedMultiplier || 1))
  const theoretical = STAGE_DISTANCES.reduce((sum, distance, index) => {
    const maxSpeed = STAGE_DIFFICULTY[index].maxBoostSpeed * multiplier
    return sum + (distance / maxSpeed) * 1000
  }, 0)

  return Math.max(45000, theoretical * 0.78 - 6000)
}

function vehicleTopBoostSpeed(speedMultiplier) {
  const multiplier = Math.max(1, Number(speedMultiplier || 1))
  const topStage = STAGE_DIFFICULTY[STAGE_DIFFICULTY.length - 1] || STAGE_DIFFICULTY[0]
  return Number(topStage.maxBoostSpeed || 360) * multiplier
}

function maxAllowedEndlessDistance(elapsedMs, speedMultiplier) {
  const elapsedSeconds = Math.max(0, Number(elapsedMs || 0) / 1000)
  return vehicleTopBoostSpeed(speedMultiplier) * elapsedSeconds * ENDLESS_DISTANCE_TOLERANCE_MULTIPLIER + ENDLESS_DISTANCE_FLAT_TOLERANCE
}

function upsertPlayerBest(store, openid, nextScore, now) {
  const player = ensurePlayer(store, openid, now)
  const oldScore = nextScore.gameMode === 'endless'
    ? {
        gameMode: 'endless',
        distance: Number(player.bestEndlessDistance || 0),
        bestDistance: Number(player.bestEndlessDistance || 0),
        elapsedMs: Number(player.bestEndlessElapsedMs || MAX_ENDLESS_MS),
        reviveUsed: Number(player.bestEndlessReviveUsed || 0),
        finished: true,
      }
    : {
        gameMode: 'race',
        finished: Boolean(player.bestFinished),
        bestTimeMs: Number(player.bestTimeMs || MAX_RUN_MS),
        stageReached: Number(player.bestStageReached || 1),
        reviveUsed: Number(player.bestReviveUsed || 0),
      }

  player.lastScoreAt = now
  player.updatedAt = now
  player.bestStageReached = Math.max(Number(player.bestStageReached || 1), nextScore.stageReached)

  if (shouldReplaceScore(oldScore, nextScore)) {
    if (nextScore.gameMode === 'endless') {
      player.bestEndlessDistance = nextScore.distance
      player.bestEndlessElapsedMs = nextScore.elapsedMs
      player.bestEndlessReviveUsed = nextScore.reviveUsed
      player.bestEndlessRankScore = nextScore.rankScoreMs
    } else {
      player.bestFinished = nextScore.finished
      player.bestTimeMs = nextScore.bestTimeMs
      player.bestStageReached = nextScore.stageReached
      player.bestReviveUsed = nextScore.reviveUsed
      player.bestRankScoreMs = nextScore.rankScoreMs
    }
  }

  return player
}

function runRewardAmount(score) {
  if (score.gameMode === 'endless') {
    const distance = Number(score.distance || 0)
    if (distance < 1000) return 0
    if (distance >= 20000) return 120
    if (distance >= 10000) return 90
    if (distance >= 5000) return 60
    return 30
  }

  if (!score.finished && score.stageReached < 2 && score.elapsedMs < 30000) return 0
  if (!score.finished) {
    if (score.stageReached >= 3) return 70
    if (score.stageReached >= 2) return 45
    return 20
  }

  let amount = 120
  if (score.reviveUsed === 0) amount += 40
  if (score.reviveUsed === 1) amount += 20
  if (score.elapsedMs <= 150000) amount += 60
  else if (score.elapsedMs <= 180000) amount += 30
  return amount
}

function grantRunReward(store, player, openid, runId, score, now) {
  const today = dateKey(now)
  const uniqueKey = `run:${openid}:${runId}`
  const currentBalance = Number(player.coinBalance || 0)

  if (store.coinLedger.some((item) => item.uniqueKey === uniqueKey)) {
    return {
      amount: 0,
      coinBalance: currentBalance,
      capped: false,
      alreadyClaimed: true,
    }
  }

  const rawAmount = runRewardAmount(score)
  if (rawAmount <= 0) {
    return {
      amount: 0,
      coinBalance: currentBalance,
      capped: false,
    }
  }

  const isSameRewardDay = player.runRewardDateKey === today
  const rewardCountToday = isSameRewardDay ? Number(player.runRewardCountToday || 0) : 0
  const rewardCoinsToday = isSameRewardDay ? Number(player.runRewardCoinsToday || 0) : 0

  if (rewardCountToday >= RUN_REWARD_DAILY_LIMIT || rewardCoinsToday >= RUN_REWARD_DAILY_COIN_CAP) {
    return {
      amount: 0,
      coinBalance: currentBalance,
      capped: true,
    }
  }

  const amount = Math.min(rawAmount, RUN_REWARD_DAILY_COIN_CAP - rewardCoinsToday)
  const balanceAfter = currentBalance + amount
  player.coinBalance = balanceAfter
  player.runRewardDateKey = today
  player.runRewardCountToday = rewardCountToday + 1
  player.runRewardCoinsToday = rewardCoinsToday + amount
  player.updatedAt = now

  store.coinLedger.push({
    openid,
    type: 'run_reward',
    amount,
    balanceAfter,
    uniqueKey,
    refId: runId,
    dateKey: today,
    createdAt: now,
  })

  return {
    amount,
    coinBalance: balanceAfter,
    capped: amount < rawAmount,
  }
}

function grantRunRewardDouble(store, openid, event) {
  const now = Date.now()
  const runId = typeof event.runId === 'string' ? event.runId : ''
  const player = ensurePlayer(store, openid, now)
  const currentBalance = Number(player.coinBalance || 0)

  if (!runId) {
    return { accepted: false, amount: 0, coinBalance: currentBalance, reason: 'missing_run_id' }
  }

  const run = store.runs[runId]
  if (!run || run.openid !== openid) {
    return { accepted: false, amount: 0, coinBalance: currentBalance, reason: 'invalid_run' }
  }

  if (run.status !== 'finished' || run.suspicious) {
    return { accepted: false, amount: 0, coinBalance: currentBalance, reason: 'run_not_finished' }
  }

  const uniqueKey = `runDouble:${openid}:${runId}`
  if (store.coinLedger.some((item) => item.uniqueKey === uniqueKey)) {
    return { accepted: false, amount: 0, coinBalance: currentBalance, alreadyClaimed: true, reason: 'already_claimed' }
  }

  const rewardLedger = store.coinLedger.find((item) => item.uniqueKey === `run:${openid}:${runId}` && item.type === 'run_reward')
  const amount = Number(rewardLedger?.amount || 0)
  if (amount <= 0) {
    return { accepted: false, amount: 0, coinBalance: currentBalance, reason: 'no_run_reward' }
  }

  const balanceAfter = currentBalance + amount
  player.coinBalance = balanceAfter
  player.updatedAt = now

  store.coinLedger.push({
    openid,
    type: 'run_reward_double',
    amount,
    balanceAfter,
    uniqueKey,
    refId: runId,
    dateKey: dateKey(now),
    createdAt: now,
  })

  saveDb()
  return { accepted: true, amount, coinBalance: balanceAfter }
}

function grantCheckInDouble(store, openid) {
  const now = Date.now()
  const today = dateKey(now)
  const player = ensurePlayer(store, openid, now)
  const currentBalance = Number(player.coinBalance || 0)
  const uniqueKey = `checkinDouble:${openid}:${today}`
  if (hasLedger(store, uniqueKey)) {
    return { accepted: false, amount: 0, coinBalance: currentBalance, alreadyClaimed: true, reason: 'already_claimed' }
  }

  const checkInLedger = store.coinLedger.find((item) => item.openid === openid && item.type === 'daily_check_in' && item.dateKey === today)
  const amount = Number(checkInLedger?.amount || 0)
  if (amount <= 0) {
    return { accepted: false, amount: 0, coinBalance: currentBalance, reason: 'no_check_in' }
  }

  const balanceAfter = currentBalance + amount
  player.coinBalance = balanceAfter
  player.updatedAt = now
  store.coinLedger.push({
    openid,
    type: 'daily_check_in_double',
    amount,
    balanceAfter,
    uniqueKey,
    refId: checkInLedger.uniqueKey,
    dateKey: today,
    createdAt: now,
  })
  saveDb()
  return { accepted: true, amount, coinBalance: balanceAfter, checkInStreak: Number(player.checkInStreak || 0) }
}

function grantDailyTasksDouble(store, openid) {
  const now = Date.now()
  const today = dateKey(now)
  const player = ensurePlayer(store, openid, now)
  const currentBalance = Number(player.coinBalance || 0)
  const uniqueKey = `dailyTaskDouble:${openid}:${today}`
  const summary = dailyTaskSummary(store, openid, now)
  if (hasLedger(store, uniqueKey)) {
    return { accepted: false, amount: 0, coinBalance: currentBalance, summary, alreadyClaimed: true, reason: 'already_claimed' }
  }

  const claimedTaskLedgers = store.coinLedger.filter((item) => item.openid === openid && item.type === 'daily_task' && item.dateKey === today)
  const amount = claimedTaskLedgers.reduce((sum, item) => sum + Number(item.amount || 0), 0)
  if (amount <= 0) {
    return { accepted: false, amount: 0, coinBalance: currentBalance, summary, reason: 'no_daily_task_reward' }
  }

  const balanceAfter = currentBalance + amount
  player.coinBalance = balanceAfter
  player.updatedAt = now
  store.coinLedger.push({
    openid,
    type: 'daily_task_double',
    amount,
    balanceAfter,
    uniqueKey,
    dateKey: today,
    createdAt: now,
  })
  saveDb()
  return { accepted: true, amount, coinBalance: balanceAfter, summary: dailyTaskSummary(store, openid, now) }
}

function validRunsForDate(store, openid, targetDateKey) {
  return Object.values(store.runs).filter((run) => (
    run &&
    run.openid === openid &&
    run.status === 'finished' &&
    !run.suspicious &&
    run.submittedAt &&
    dateKey(run.submittedAt) === targetDateKey
  ))
}

function completedDailyTaskIds(store, openid, targetDateKey) {
  const runs = validRunsForDate(store, openid, targetDateKey)
  const completed = new Set()

  if (runs.some((run) => run.gameMode === 'race' && run.finished && Number(run.reviveUsed || 0) === 0)) {
    completed.add('zero_revive')
  }
  if (runs.some((run) => Number(run.abilityHits || 0) >= 3)) {
    completed.add('skill_hits')
  }
  if (runs.some((run) => run.gameMode === 'race' && Number(run.stageReached || 1) >= 3)) {
    completed.add('stage_breakthrough')
  }
  if (runs.some((run) => run.gameMode === 'endless' && Number(run.distance || 0) >= 5000)) {
    completed.add('endless_distance')
  }

  return completed
}

function claimedDailyTaskIds(store, openid, targetDateKey) {
  return new Set(store.coinLedger
    .filter((item) => item.openid === openid && item.type === 'daily_task' && item.dateKey === targetDateKey && item.taskId)
    .map((item) => item.taskId))
}

function dailyTaskSummary(store, openid, now = Date.now()) {
  const today = dateKey(now)
  const completed = completedDailyTaskIds(store, openid, today)
  const claimed = claimedDailyTaskIds(store, openid, today)
  const tasks = DAILY_TASKS.map((task) => ({
    ...task,
    completed: completed.has(task.id),
    claimed: claimed.has(task.id),
  }))

  return {
    dateKey: today,
    completedCount: tasks.filter((task) => task.completed).length,
    claimedCount: tasks.filter((task) => task.claimed).length,
    claimableAmount: tasks
      .filter((task) => task.completed && !task.claimed)
      .reduce((sum, task) => sum + task.reward, 0),
    tasks,
  }
}

function claimDailyTasks(store, openid) {
  const now = Date.now()
  const today = dateKey(now)
  const player = ensurePlayer(store, openid, now)
  const summary = dailyTaskSummary(store, openid, now)
  const claimableTasks = summary.tasks.filter((task) => task.completed && !task.claimed)

  if (claimableTasks.length === 0) {
    return {
      accepted: false,
      amount: 0,
      coinBalance: Number(player.coinBalance || 0),
      summary,
      alreadyClaimed: summary.completedCount > 0 && summary.claimedCount >= summary.completedCount,
    }
  }

  let balance = Number(player.coinBalance || 0)
  let amount = 0
  for (const task of claimableTasks) {
    const uniqueKey = `dailyTask:${openid}:${today}:${task.id}`
    if (store.coinLedger.some((item) => item.uniqueKey === uniqueKey)) continue

    amount += task.reward
    balance += task.reward
    store.coinLedger.push({
      openid,
      type: 'daily_task',
      amount: task.reward,
      balanceAfter: balance,
      uniqueKey,
      taskId: task.id,
      dateKey: today,
      createdAt: now,
    })
  }

  player.coinBalance = balance
  player.updatedAt = now
  saveDb()

  return {
    accepted: amount > 0,
    amount,
    coinBalance: balance,
    summary: dailyTaskSummary(store, openid, now),
  }
}

function claimDailySkillBoost(store, openid) {
  const now = Date.now()
  const today = dateKey(now)
  const player = ensurePlayer(store, openid, now)

  if (player.skillBoostDateKey === today) {
    const skillBoostCharges = numberInRange(player.skillBoostCharges, 0, SKILL_BOOST_DAILY_MAX_CHARGES, 0)
    return {
      accepted: false,
      coinBalance: Number(player.coinBalance || 0),
      canClaimSkillBoost: false,
      canClaimSkillBoostAd: !hasLedger(store, `skillBoostAd:${openid}:${today}`) && skillBoostCharges < SKILL_BOOST_DAILY_MAX_CHARGES,
      skillBoostAvailable: Boolean(player.skillBoostAvailable),
      skillBoostCharges,
      reason: 'already_claimed',
    }
  }

  player.skillBoostDateKey = today
  player.skillBoostAvailable = true
  player.skillBoostCharges = Math.max(1, Number(player.skillBoostCharges || 0))
  player.skillBoostRunId = ''
  player.updatedAt = now
  saveDb()

  return {
    accepted: true,
    coinBalance: Number(player.coinBalance || 0),
    canClaimSkillBoost: false,
    canClaimSkillBoostAd: !hasLedger(store, `skillBoostAd:${openid}:${today}`) && Number(player.skillBoostCharges || 0) < SKILL_BOOST_DAILY_MAX_CHARGES,
    skillBoostAvailable: true,
    skillBoostCharges: Number(player.skillBoostCharges || 1),
  }
}

function claimDailySkillBoostAd(store, openid) {
  const now = Date.now()
  const today = dateKey(now)
  const player = ensurePlayer(store, openid, now)
  const uniqueKey = `skillBoostAd:${openid}:${today}`
  const currentCharges = numberInRange(player.skillBoostCharges, 0, SKILL_BOOST_DAILY_MAX_CHARGES, 0)

  if (hasLedger(store, uniqueKey) || currentCharges >= SKILL_BOOST_DAILY_MAX_CHARGES) {
    return {
      accepted: false,
      coinBalance: Number(player.coinBalance || 0),
      canClaimSkillBoost: player.skillBoostDateKey !== today,
      canClaimSkillBoostAd: false,
      skillBoostAvailable: currentCharges > 0,
      skillBoostCharges: currentCharges,
      reason: 'already_claimed',
    }
  }

  const nextCharges = Math.min(SKILL_BOOST_DAILY_MAX_CHARGES, currentCharges + 1)
  player.skillBoostDateKey = today
  player.skillBoostAvailable = nextCharges > 0
  player.skillBoostCharges = nextCharges
  player.updatedAt = now
  store.coinLedger.push({
    openid,
    type: 'skill_boost_ad',
    amount: 0,
    balanceAfter: Number(player.coinBalance || 0),
    uniqueKey,
    dateKey: today,
    createdAt: now,
  })
  saveDb()

  return {
    accepted: true,
    coinBalance: Number(player.coinBalance || 0),
    canClaimSkillBoost: false,
    canClaimSkillBoostAd: nextCharges < SKILL_BOOST_DAILY_MAX_CHARGES,
    skillBoostAvailable: true,
    skillBoostCharges: nextCharges,
  }
}

function claimAdCoins(store, openid) {
  const now = Date.now()
  const today = dateKey(now)
  const player = ensurePlayer(store, openid, now)
  const claimedCount = adCoinClaimsForDate(store, openid, today)
  const currentBalance = Number(player.coinBalance || 0)
  if (claimedCount >= AD_COIN_DAILY_LIMIT) {
    return {
      accepted: false,
      amount: 0,
      coinBalance: currentBalance,
      adCoinClaimsToday: claimedCount,
      adCoinDailyLimit: AD_COIN_DAILY_LIMIT,
      reason: 'daily_limit',
    }
  }

  const amount = AD_COIN_REWARD_AMOUNT
  const balanceAfter = currentBalance + amount
  const nextClaimedCount = claimedCount + 1
  player.coinBalance = balanceAfter
  player.updatedAt = now
  store.coinLedger.push({
    openid,
    type: 'ad_coin',
    amount,
    balanceAfter,
    uniqueKey: `adCoins:${openid}:${today}:${nextClaimedCount}`,
    dateKey: today,
    createdAt: now,
  })
  saveDb()

  return {
    accepted: true,
    amount,
    coinBalance: balanceAfter,
    adCoinClaimsToday: nextClaimedCount,
    adCoinDailyLimit: AD_COIN_DAILY_LIMIT,
  }
}

function normalizeGroupIdHash(value) {
  const text = typeof value === 'string' ? value.trim().toLowerCase() : ''
  return /^[a-f0-9]{32,128}$/.test(text) ? text : ''
}

function groupHash(opengid) {
  return hash(`${WECHAT_APPID || 'minigame'}:${opengid}`)
}

function decryptWechatData(sessionKey, encryptedData, iv) {
  const key = Buffer.from(sessionKey, 'base64')
  const ivBuffer = Buffer.from(iv, 'base64')
  if (key.length !== 16 || ivBuffer.length !== 16) throw httpError(400, 'invalid_encrypted_group_data')

  const decipher = crypto.createDecipheriv('aes-128-cbc', key, ivBuffer)
  decipher.setAutoPadding(true)
  const decoded = Buffer.concat([
    decipher.update(Buffer.from(encryptedData, 'base64')),
    decipher.final(),
  ]).toString('utf8')
  return JSON.parse(decoded)
}

function markGroupSession(store, groupIdHash, openid, now, meta = {}) {
  const existing = store.groupSessions[groupIdHash] || {
    groupIdHash,
    createdAt: now,
    members: {},
  }
  const members = existing.members && typeof existing.members === 'object' ? existing.members : {}
  members[openid] = now
  store.groupSessions[groupIdHash] = {
    ...existing,
    groupIdHash,
    members,
    lastSeenAt: now,
    chatType: meta.chatType ?? existing.chatType ?? null,
  }
}

function hasGroupMembership(store, groupIdHash, openid) {
  const group = store.groupSessions[groupIdHash]
  return Boolean(group?.members && group.members[openid])
}

function resolveGroup(store, session, event) {
  const now = Date.now()
  const encryptedData = typeof event.encryptedData === 'string' ? event.encryptedData : ''
  const iv = typeof event.iv === 'string' ? event.iv : ''

  if (!session.sessionKey) return { resolved: false, groupIdHash: null, reason: 'session_key_unavailable' }
  if (!encryptedData || !iv) return { resolved: false, groupIdHash: null, reason: 'missing_group_payload' }

  let decoded
  try {
    decoded = decryptWechatData(session.sessionKey, encryptedData, iv)
  } catch {
    return { resolved: false, groupIdHash: null, reason: 'decrypt_failed' }
  }

  const watermarkAppid = decoded?.watermark?.appid
  if (WECHAT_APPID && watermarkAppid && watermarkAppid !== WECHAT_APPID) {
    return { resolved: false, groupIdHash: null, reason: 'appid_mismatch' }
  }

  const opengid = typeof decoded?.opengid === 'string'
    ? decoded.opengid
    : typeof decoded?.open_single_roomid === 'string'
      ? decoded.open_single_roomid
      : ''
  if (!opengid) return { resolved: false, groupIdHash: null, reason: 'missing_opengid' }

  const groupIdHash = groupHash(opengid)
  markGroupSession(store, groupIdHash, session.openid, now, { chatType: decoded.chat_type })
  saveDb()
  return {
    resolved: true,
    groupIdHash,
    shareTicket: typeof event.shareTicket === 'string' ? event.shareTicket : '',
  }
}

function groupRewardAmountForRank(rank) {
  const item = GROUP_RANK_REWARDS.find((reward) => reward.rank === rank)
  return item ? item.amount : 0
}

function compareScores(a, b) {
  if (a.gameMode === 'endless' || b.gameMode === 'endless') {
    const distanceDiff = Number(b.distance || b.bestDistance || 0) - Number(a.distance || a.bestDistance || 0)
    if (distanceDiff !== 0) return distanceDiff
    return Number(a.elapsedMs || MAX_ENDLESS_MS) - Number(b.elapsedMs || MAX_ENDLESS_MS)
  }

  if (Boolean(a.finished) !== Boolean(b.finished)) return a.finished ? -1 : 1
  if (a.finished && b.finished) {
    const rankDiff = scoreRankMs(a) - scoreRankMs(b)
    if (rankDiff !== 0) return rankDiff
    return Number(a.elapsedMs || MAX_RUN_MS) - Number(b.elapsedMs || MAX_RUN_MS)
  }
  const stageDiff = Number(b.stageReached || 1) - Number(a.stageReached || 1)
  if (stageDiff !== 0) return stageDiff
  return scoreRankMs(a) - scoreRankMs(b)
}

function groupScoreDoc(groupIdHash, openid, score, now, runId, vehicle) {
  return {
    groupIdHash,
    openid,
    gameMode: score.gameMode,
    bestTimeMs: score.bestTimeMs,
    elapsedMs: score.elapsedMs,
    distance: score.distance,
    bestDistance: score.bestDistance,
    stageReached: score.stageReached,
    finished: score.finished,
    reviveUsed: score.reviveUsed,
    rankScoreMs: score.rankScoreMs,
    runId,
    vehicleId: vehicle.vehicleId || 'wuling',
    vehicleTier: Number(vehicle.vehicleTier || 1),
    updatedAt: now,
  }
}

function upsertGroupScore(store, groupIdHash, openid, score, now, runId, vehicle) {
  const index = store.groupScores.findIndex((item) => (
    item.groupIdHash === groupIdHash &&
    item.openid === openid &&
    item.gameMode === score.gameMode
  ))
  const next = groupScoreDoc(groupIdHash, openid, score, now, runId, vehicle)

  if (index < 0) {
    store.groupScores.push({ ...next, _id: randomId('group_score'), createdAt: now })
    return
  }

  const old = store.groupScores[index]
  if (shouldReplaceScore(old, next)) {
    store.groupScores[index] = { ...old, ...next }
  } else {
    old.lastSubmittedAt = now
  }
}

function upsertGroupDailyScore(store, groupIdHash, openid, score, now, runId, vehicle) {
  const today = dateKey(now)
  const index = store.groupDailyScores.findIndex((item) => (
    item.groupIdHash === groupIdHash &&
    item.dateKey === today &&
    item.openid === openid &&
    item.gameMode === score.gameMode
  ))
  const next = {
    ...groupScoreDoc(groupIdHash, openid, score, now, runId, vehicle),
    dateKey: today,
  }

  if (index < 0) {
    store.groupDailyScores.push({ ...next, _id: randomId('group_daily'), createdAt: now })
    return
  }

  const old = store.groupDailyScores[index]
  if (shouldReplaceScore(old, next)) {
    store.groupDailyScores[index] = { ...old, ...next }
  } else {
    old.lastSubmittedAt = now
  }
}

function groupRankSummary(store, groupIdHash, openid, gameMode, now = Date.now()) {
  const today = dateKey(now)
  const scores = store.groupDailyScores
    .filter((item) => item.groupIdHash === groupIdHash && item.dateKey === today && item.gameMode === gameMode)
    .sort(compareScores)
    .slice(0, GROUP_RANK_LIMIT)
  const rankIndex = scores.findIndex((item) => item.openid === openid)
  const myRank = rankIndex >= 0 ? rankIndex + 1 : null
  const rewardAmount = groupRewardAmountForRank(myRank)
  const rewardDoc = store.groupRankRewards.find((item) => (
    item.groupIdHash === groupIdHash &&
    item.openid === openid &&
    item.dateKey === today &&
    item.gameMode === gameMode
  ))
  const rewardClaimedAmount = Number(rewardDoc?.claimedAmount || 0)

  return {
    groupIdHash,
    dateKey: today,
    gameMode,
    participantCount: scores.length,
    myRank,
    rewardAmount,
    rewardClaimedAmount,
    rewardClaimableAmount: Math.max(0, rewardAmount - rewardClaimedAmount),
  }
}

function claimGroupRankReward(store, openid, event) {
  const now = Date.now()
  const groupIdHash = normalizeGroupIdHash(event.groupIdHash)
  const gameMode = event.gameMode === 'endless' ? 'endless' : 'race'
  const player = ensurePlayer(store, openid, now)

  if (!groupIdHash || !hasGroupMembership(store, groupIdHash, openid)) {
    return {
      accepted: false,
      amount: 0,
      coinBalance: Number(player.coinBalance || 0),
      reason: 'invalid_group',
    }
  }

  const summary = groupRankSummary(store, groupIdHash, openid, gameMode, now)
  if (!summary.myRank) {
    return {
      accepted: false,
      amount: 0,
      coinBalance: Number(player.coinBalance || 0),
      rank: null,
      participantCount: summary.participantCount,
      reason: 'not_ranked',
    }
  }

  if (summary.rewardAmount <= 0) {
    return {
      accepted: false,
      amount: 0,
      coinBalance: Number(player.coinBalance || 0),
      rank: summary.myRank,
      participantCount: summary.participantCount,
      reason: 'rank_not_rewarded',
    }
  }

  if (summary.rewardClaimableAmount <= 0) {
    return {
      accepted: false,
      amount: 0,
      coinBalance: Number(player.coinBalance || 0),
      rank: summary.myRank,
      participantCount: summary.participantCount,
      rewardClaimedAmount: summary.rewardClaimedAmount,
      rewardClaimableAmount: 0,
      alreadyClaimed: true,
      reason: 'already_claimed',
    }
  }

  const today = summary.dateKey
  const amount = summary.rewardClaimableAmount
  const balanceAfter = Number(player.coinBalance || 0) + amount
  player.coinBalance = balanceAfter
  player.updatedAt = now

  const rewardIndex = store.groupRankRewards.findIndex((item) => (
    item.groupIdHash === groupIdHash &&
    item.openid === openid &&
    item.dateKey === today &&
    item.gameMode === gameMode
  ))
  const nextClaimedAmount = summary.rewardClaimedAmount + amount
  if (rewardIndex >= 0) {
    store.groupRankRewards[rewardIndex] = {
      ...store.groupRankRewards[rewardIndex],
      claimedAmount: nextClaimedAmount,
      bestClaimedRank: Math.min(Number(store.groupRankRewards[rewardIndex].bestClaimedRank || summary.myRank), summary.myRank),
      updatedAt: now,
    }
  } else {
    store.groupRankRewards.push({
      _id: randomId('group_reward'),
      groupIdHash,
      openid,
      dateKey: today,
      gameMode,
      claimedAmount: nextClaimedAmount,
      bestClaimedRank: summary.myRank,
      createdAt: now,
      updatedAt: now,
    })
  }

  store.coinLedger.push({
    openid,
    type: 'group_rank_reward',
    amount,
    balanceAfter,
    uniqueKey: `groupReward:${openid}:${groupIdHash}:${today}:${gameMode}:${nextClaimedAmount}`,
    groupIdHash,
    rank: summary.myRank,
    dateKey: today,
    gameMode,
    createdAt: now,
  })

  saveDb()
  return {
    accepted: true,
    amount,
    coinBalance: balanceAfter,
    rank: summary.myRank,
    participantCount: summary.participantCount,
    rewardClaimedAmount: nextClaimedAmount,
    rewardClaimableAmount: 0,
  }
}

async function resolveOpenid(body, remoteAddress) {
  const code = typeof body.code === 'string' ? body.code : ''
  if (code && WECHAT_APPID && WECHAT_APP_SECRET) {
    const url = new URL('https://api.weixin.qq.com/sns/jscode2session')
    url.searchParams.set('appid', WECHAT_APPID)
    url.searchParams.set('secret', WECHAT_APP_SECRET)
    url.searchParams.set('js_code', code)
    url.searchParams.set('grant_type', 'authorization_code')
    const response = await fetch(url)
    const data = await response.json()
    if (data.openid) {
      return {
        openid: data.openid,
        sessionKey: data.session_key || '',
        authMode: 'wechat',
      }
    }
    throw httpError(401, data.errmsg || 'wechat_login_failed')
  }

  if (!ALLOW_CLIENT_AUTH) throw httpError(503, 'wechat_secret_not_configured')
  const clientId = typeof body.clientId === 'string' && body.clientId ? body.clientId : `${remoteAddress}:${code || 'anonymous'}`
  return {
    openid: `client_${hash(clientId).slice(0, 32)}`,
    sessionKey: '',
    authMode: 'client',
  }
}

function httpError(status, message) {
  const error = new Error(message)
  error.status = status
  return error
}

function sendJson(res, status, data) {
  const body = JSON.stringify(data)
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Game-Env',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  })
  res.end(body)
}

function readJson(req) {
  return new Promise((resolve, reject) => {
    let body = ''
    req.on('data', (chunk) => {
      body += chunk
      if (body.length > 1024 * 1024) {
        reject(httpError(413, 'payload_too_large'))
        req.destroy()
      }
    })
    req.on('end', () => {
      if (!body) {
        resolve({})
        return
      }
      try {
        resolve(JSON.parse(body))
      } catch {
        reject(httpError(400, 'invalid_json'))
      }
    })
    req.on('error', reject)
  })
}

function authenticate(store, req) {
  const header = req.headers.authorization || ''
  const match = /^Bearer\s+(.+)$/i.exec(header)
  if (!match) throw httpError(401, 'missing_token')
  const session = store.sessions[match[1]]
  if (!session) throw httpError(401, 'invalid_token')
  session.updatedAt = Date.now()
  return session
}

async function route(req, res) {
  if (req.method === 'OPTIONS') {
    sendJson(res, 204, {})
    return
  }

  const requestUrl = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`)
  if (req.method === 'GET' && requestUrl.pathname === '/health') {
    sendJson(res, 200, {
      ok: true,
      auth: WECHAT_APP_SECRET ? 'wechat' : 'client-fallback',
      envs: Object.keys(rootDb.envs),
      time: Date.now(),
    })
    return
  }

  if (req.method === 'POST' && requestUrl.pathname === '/api/login') {
    const body = await readJson(req)
    const envVersion = requestEnv(req, body)
    const store = envDb(envVersion)
    const resolved = await resolveOpenid(body, req.socket.remoteAddress || '')
    const now = Date.now()
    const player = ensurePlayer(store, resolved.openid, now)
    const token = crypto.randomBytes(32).toString('hex')
    store.sessions[token] = {
      openid: resolved.openid,
      sessionKey: resolved.sessionKey,
      authMode: resolved.authMode,
      envVersion,
      createdAt: now,
      updatedAt: now,
    }
    saveDb()
    sendJson(res, 200, {
      token,
      authMode: resolved.authMode,
      envVersion,
      profile: publicProfile(store, player, now),
    })
    return
  }

  const body = req.method === 'POST' ? await readJson(req) : {}
  const envVersion = requestEnv(req, body)
  const store = envDb(envVersion)
  const session = authenticate(store, req)
  const openid = session.openid

  if (req.method === 'GET' && requestUrl.pathname === '/api/profile') {
    const now = Date.now()
    const player = ensurePlayer(store, openid, now)
    saveDb()
    sendJson(res, 200, publicProfile(store, player, now))
    return
  }

  if (req.method === 'GET' && requestUrl.pathname === '/api/daily-tasks') {
    sendJson(res, 200, dailyTaskSummary(store, openid))
    return
  }

  if (req.method === 'POST' && requestUrl.pathname === '/api/groups/resolve') {
    sendJson(res, 200, resolveGroup(store, session, body))
    return
  }

  if (req.method === 'GET' && requestUrl.pathname === '/api/groups/rank') {
    const groupIdHash = normalizeGroupIdHash(requestUrl.searchParams.get('groupIdHash'))
    const gameMode = requestUrl.searchParams.get('gameMode') === 'endless' ? 'endless' : 'race'
    if (!groupIdHash || !hasGroupMembership(store, groupIdHash, openid)) throw httpError(403, 'invalid_group')
    sendJson(res, 200, groupRankSummary(store, groupIdHash, openid, gameMode))
    return
  }

  if (req.method === 'POST' && requestUrl.pathname === '/api/runs/start') {
    const now = Date.now()
    const player = ensurePlayer(store, openid, now)
    const runId = randomId('run')
    const gameMode = body.gameMode === 'endless' ? 'endless' : 'race'
    const groupIdHash = normalizeGroupIdHash(body.groupIdHash)
    const runGroupIdHash = groupIdHash && hasGroupMembership(store, groupIdHash, openid) ? groupIdHash : null
    const vehicle = vehicleSnapshot(player)
    const today = dateKey(now)
    const skillBoostBonusCharges = player.skillBoostDateKey === today
      ? numberInRange(player.skillBoostCharges, 0, SKILL_BOOST_DAILY_MAX_CHARGES, 0)
      : 0
    const skillBoostActive = skillBoostBonusCharges > 0
    if (skillBoostActive) {
      player.skillBoostAvailable = false
      player.skillBoostCharges = 0
      player.skillBoostRunId = runId
      player.updatedAt = now
    }
    const nonce = crypto.randomBytes(12).toString('hex')
    store.runs[runId] = {
      _id: runId,
      openid,
      envVersion,
      status: 'running',
      gameMode,
      groupIdHash: runGroupIdHash,
      nonce,
      vehicle,
      skillBoostActive,
      skillBoostBonusCharges,
      serverStartAt: now,
      clientStartedAt: Number(body.clientStartedAt) || null,
      createdAt: now,
      updatedAt: now,
    }
    saveDb()
    sendJson(res, 200, { runId, nonce, serverStartAt: now, gameMode, vehicle, skillBoostActive, skillBoostBonusCharges })
    return
  }

  if (req.method === 'POST' && requestUrl.pathname === '/api/scores/submit') {
    sendJson(res, 200, submitScore(store, openid, body))
    return
  }

  if (req.method === 'POST' && requestUrl.pathname === '/api/runs/rewards/double') {
    sendJson(res, 200, grantRunRewardDouble(store, openid, body))
    return
  }

  if (req.method === 'POST' && requestUrl.pathname === '/api/ad/coins/claim') {
    sendJson(res, 200, claimAdCoins(store, openid))
    return
  }

  if (req.method === 'POST' && requestUrl.pathname === '/api/check-in') {
    sendJson(res, 200, claimDailyCheckIn(store, openid))
    return
  }

  if (req.method === 'POST' && requestUrl.pathname === '/api/check-in/double') {
    sendJson(res, 200, grantCheckInDouble(store, openid))
    return
  }

  if (req.method === 'POST' && requestUrl.pathname === '/api/daily-tasks/claim') {
    sendJson(res, 200, claimDailyTasks(store, openid))
    return
  }

  if (req.method === 'POST' && requestUrl.pathname === '/api/daily-tasks/double') {
    sendJson(res, 200, grantDailyTasksDouble(store, openid))
    return
  }

  if (req.method === 'POST' && requestUrl.pathname === '/api/daily-skill-boost/claim') {
    sendJson(res, 200, claimDailySkillBoost(store, openid))
    return
  }

  if (req.method === 'POST' && requestUrl.pathname === '/api/daily-skill-boost/ad-claim') {
    sendJson(res, 200, claimDailySkillBoostAd(store, openid))
    return
  }

  if (req.method === 'POST' && requestUrl.pathname === '/api/groups/rank-rewards/claim') {
    sendJson(res, 200, claimGroupRankReward(store, openid, body))
    return
  }

  if (req.method === 'POST' && requestUrl.pathname === '/api/vehicles/purchase') {
    sendJson(res, 200, purchaseVehicle(store, openid, body))
    return
  }

  if (req.method === 'POST' && requestUrl.pathname === '/api/vehicles/equip') {
    sendJson(res, 200, equipVehicle(store, openid, body))
    return
  }

  throw httpError(404, 'not_found')
}

function submitScore(store, openid, event) {
  const now = Date.now()
  const runId = typeof event.runId === 'string' ? event.runId : ''
  if (!runId) return { accepted: false, reason: 'missing_run_id' }

  const run = store.runs[runId]
  if (!run || run.openid !== openid) return { accepted: false, reason: 'invalid_run' }

  const eventGameMode = event.gameMode === 'endless' ? 'endless' : 'race'
  const gameMode = run.gameMode === 'endless' || run.gameMode === 'race' ? run.gameMode : eventGameMode
  const elapsedMs = gameMode === 'endless'
    ? numberInRange(event.elapsedMs, 0, MAX_ENDLESS_MS, 0)
    : numberInRange(event.elapsedMs, 0, MAX_RUN_MS, MAX_RUN_MS)
  const distance = numberInRange(event.distance, 0, MAX_ENDLESS_DISTANCE, 0)
  const bestDistance = numberInRange(event.bestDistance, 0, MAX_ENDLESS_DISTANCE, distance)
  const stageReached = numberInRange(event.stageReached, 1, 3, 1)
  const reviveUsed = numberInRange(event.reviveUsed, 0, MAX_REVIVE_USED, 0)
  const abilityHits = numberInRange(event.abilityHits, 0, 999, 0)
  const finished = gameMode === 'endless' ? distance > 0 : Boolean(event.finished)
  const result = typeof event.result === 'string' ? event.result : finished ? 'win' : 'crash'
  const vehicle = run.vehicle || { vehicleId: 'wuling', vehicleTier: 1, speedMultiplier: 1, colorId: 'cyan' }
  const eventGroupIdHash = normalizeGroupIdHash(event.groupIdHash)
  const runGroupIdHash = normalizeGroupIdHash(run.groupIdHash)
  const groupIdHash = eventGroupIdHash && hasGroupMembership(store, eventGroupIdHash, openid)
    ? eventGroupIdHash
    : runGroupIdHash && hasGroupMembership(store, runGroupIdHash, openid)
      ? runGroupIdHash
      : ''
  const minAllowedMs = dynamicMinAllowedMs(vehicle.speedMultiplier)
  const maxEndlessDistance = maxAllowedEndlessDistance(elapsedMs, vehicle.speedMultiplier)

  const suspicious =
    (gameMode === 'race' && finished && elapsedMs < minAllowedMs) ||
    (gameMode === 'race' && elapsedMs > MAX_RUN_MS + 1000) ||
    (gameMode === 'endless' && (elapsedMs <= 0 || distance <= 0 || distance > maxEndlessDistance)) ||
    stageReached < 1 ||
    stageReached > 3 ||
    reviveUsed < 0 ||
    reviveUsed > MAX_REVIVE_USED

  const score = {
    gameMode,
    bestTimeMs: gameMode === 'endless' ? elapsedMs : finished ? elapsedMs : MAX_RUN_MS,
    elapsedMs,
    distance,
    bestDistance,
    stageReached,
    finished,
    reviveUsed,
    abilityHits,
    rankScoreMs: gameMode === 'endless'
      ? -distance
      : finished
        ? elapsedMs + reviveUsed * REVIVE_PENALTY_MS
        : MAX_RUN_MS + (3 - stageReached) * 60000 + reviveUsed * REVIVE_PENALTY_MS,
  }

  Object.assign(run, {
    status: suspicious ? 'rejected' : 'finished',
    gameMode,
    result,
    elapsedMs,
    distance,
    bestDistance,
    stageReached,
    finished,
    reviveUsed,
    abilityHits,
    suspicious,
    minAllowedMs,
    maxEndlessDistance: gameMode === 'endless' ? maxEndlessDistance : null,
    vehicle,
    groupIdHash: groupIdHash || null,
    submittedAt: now,
    updatedAt: now,
  })

  if (suspicious) {
    saveDb()
    return { accepted: false, reason: 'suspicious_score', suspicious: true }
  }

  const player = upsertPlayerBest(store, openid, score, now)
  const runReward = grantRunReward(store, player, openid, runId, score, now)
  let groupRank = null
  if (groupIdHash) {
    upsertGroupScore(store, groupIdHash, openid, score, now, runId, vehicle)
    upsertGroupDailyScore(store, groupIdHash, openid, score, now, runId, vehicle)
    groupRank = groupRankSummary(store, groupIdHash, openid, gameMode, now)
  }
  const dailyTasks = dailyTaskSummary(store, openid, now)
  saveDb()
  return { accepted: true, suspicious: false, runReward, groupRank, dailyTasks }
}

function claimDailyCheckIn(store, openid) {
  const now = Date.now()
  const today = dateKey(now)
  const yesterday = dateKey(now - 24 * 60 * 60 * 1000)
  const uniqueKey = `checkin:${openid}:${today}`
  const player = ensurePlayer(store, openid, now)

  if (player.lastCheckInDateKey === today || store.coinLedger.some((item) => item.uniqueKey === uniqueKey)) {
    return {
      accepted: false,
      amount: 0,
      coinBalance: Number(player.coinBalance || 0),
      checkInStreak: Number(player.checkInStreak || 0),
      alreadyClaimed: true,
    }
  }

  const nextStreak = player.lastCheckInDateKey === yesterday ? Number(player.checkInStreak || 0) + 1 : 1
  const amount = CHECK_IN_REWARDS[(nextStreak - 1) % CHECK_IN_REWARDS.length]
  const balanceAfter = Number(player.coinBalance || 0) + amount
  player.coinBalance = balanceAfter
  player.lastCheckInDateKey = today
  player.checkInStreak = nextStreak
  player.updatedAt = now

  store.coinLedger.push({
    openid,
    type: 'daily_check_in',
    amount,
    balanceAfter,
    uniqueKey,
    dateKey: today,
    createdAt: now,
  })

  saveDb()
  return {
    accepted: true,
    amount,
    coinBalance: balanceAfter,
    checkInStreak: nextStreak,
  }
}

function purchaseVehicle(store, openid, event) {
  const now = Date.now()
  const vehicleId = typeof event.vehicleId === 'string' ? event.vehicleId : ''
  const vehicle = VEHICLE_BRANDS.find((item) => item.id === vehicleId)
  const player = ensurePlayer(store, openid, now)
  const ownedVehicleIds = normalizeOwnedVehicleIds(player.ownedVehicleIds)

  if (!vehicle) {
    return {
      accepted: false,
      coinBalance: Number(player.coinBalance || 0),
      ownedVehicleIds,
      reason: 'unknown_vehicle',
    }
  }

  if (ownedVehicleIds.includes(vehicle.id)) {
    return {
      accepted: false,
      coinBalance: Number(player.coinBalance || 0),
      ownedVehicleIds,
      reason: 'already_owned',
    }
  }

  const previous = VEHICLE_BRANDS.find((item) => item.tier === vehicle.tier - 1)
  if (previous && !ownedVehicleIds.includes(previous.id)) {
    return {
      accepted: false,
      coinBalance: Number(player.coinBalance || 0),
      ownedVehicleIds,
      reason: 'previous_tier_required',
    }
  }

  const coinBalance = Number(player.coinBalance || 0)
  if (coinBalance < vehicle.unlockCost) {
    return {
      accepted: false,
      coinBalance,
      ownedVehicleIds,
      reason: 'not_enough_coins',
    }
  }

  const uniqueKey = `purchase:${openid}:${vehicle.id}`
  if (store.coinLedger.some((item) => item.uniqueKey === uniqueKey)) {
    return {
      accepted: false,
      coinBalance,
      ownedVehicleIds,
      reason: 'already_owned',
    }
  }

  const nextOwnedVehicleIds = [...ownedVehicleIds, vehicle.id]
  const balanceAfter = coinBalance - vehicle.unlockCost
  player.coinBalance = balanceAfter
  player.ownedVehicleIds = nextOwnedVehicleIds
  player.equippedVehicleId = ownedVehicleIds.includes(player.equippedVehicleId) ? player.equippedVehicleId : 'wuling'
  player.updatedAt = now

  store.coinLedger.push({
    openid,
    type: 'vehicle_purchase',
    amount: -vehicle.unlockCost,
    balanceAfter,
    uniqueKey,
    refId: vehicle.id,
    createdAt: now,
  })

  saveDb()
  return {
    accepted: true,
    coinBalance: balanceAfter,
    ownedVehicleIds: nextOwnedVehicleIds,
  }
}

function equipVehicle(store, openid, event) {
  const now = Date.now()
  const player = ensurePlayer(store, openid, now)
  const ownedVehicleIds = normalizeOwnedVehicleIds(player.ownedVehicleIds)
  const fallbackVehicleId = ownedVehicleIds.includes(player.equippedVehicleId) ? player.equippedVehicleId : 'wuling'
  const vehicleId = typeof event.vehicleId === 'string' ? event.vehicleId : fallbackVehicleId
  const colorId = typeof event.colorId === 'string' ? event.colorId : player.selectedColorId || 'cyan'

  if (!VEHICLE_IDS.includes(vehicleId)) {
    return {
      accepted: false,
      equippedVehicleId: fallbackVehicleId,
      selectedColorId: player.selectedColorId || 'cyan',
      reason: 'unknown_vehicle',
    }
  }

  if (!ownedVehicleIds.includes(vehicleId)) {
    return {
      accepted: false,
      equippedVehicleId: fallbackVehicleId,
      selectedColorId: player.selectedColorId || 'cyan',
      reason: 'not_owned',
    }
  }

  if (!COLOR_IDS.includes(colorId)) {
    return {
      accepted: false,
      equippedVehicleId: fallbackVehicleId,
      selectedColorId: player.selectedColorId || 'cyan',
      reason: 'unknown_color',
    }
  }

  player.equippedVehicleId = vehicleId
  player.selectedColorId = colorId
  player.ownedVehicleIds = ownedVehicleIds
  player.updatedAt = now
  saveDb()

  return {
    accepted: true,
    equippedVehicleId: vehicleId,
    selectedColorId: colorId,
  }
}

const server = http.createServer((req, res) => {
  route(req, res).catch((error) => {
    const status = Number(error.status || 500)
    if (status >= 500) console.error(error)
    sendJson(res, status, {
      error: error.message || 'server_error',
    })
  })
})

server.listen(PORT, '0.0.0.0', () => {
  console.log(`car-minigame-server listening on ${PORT}`)
  if (!WECHAT_APP_SECRET) {
    console.warn('WECHAT_APP_SECRET is not configured; client-id auth fallback is enabled.')
  }
})

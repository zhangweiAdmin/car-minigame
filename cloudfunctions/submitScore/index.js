const cloud = require('wx-server-sdk')

const MAX_RUN_MS = 240000
const MAX_ENDLESS_MS = 3600000
const MAX_ENDLESS_DISTANCE = 1000000000
const MAX_REVIVE_USED = 3
const REVIVE_PENALTY_MS = 10000
const RUN_REWARD_DAILY_LIMIT = 20
const RUN_REWARD_DAILY_COIN_CAP = 1800
const STAGE_DISTANCES = [10000, 10000, 10000]
const STAGE_DIFFICULTY = [
  { maxBoostSpeed: 220 },
  { maxBoostSpeed: 280 },
  { maxBoostSpeed: 360 },
]

cloud.init({
  env: cloud.DYNAMIC_CURRENT_ENV,
})

function numberInRange(value, min, max, fallback) {
  const num = Number(value)
  if (!Number.isFinite(num)) return fallback
  return Math.max(min, Math.min(max, num))
}

function dateKey(timestamp = Date.now()) {
  return new Date(timestamp + 8 * 60 * 60 * 1000).toISOString().slice(0, 10)
}

function defaultPlayer(openid, now) {
  return {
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
  }
}

async function ensurePlayer(db, openid, now) {
  const existing = await db.collection('players').where({ openid }).limit(1).get()
  if (existing.data.length > 0) return existing.data[0]

  const data = defaultPlayer(openid, now)
  const created = await db.collection('players').add({ data })
  return { _id: created._id, ...data }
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

async function upsertPlayer(db, openid, nextScore, now) {
  const player = await ensurePlayer(db, openid, now)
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
  const shouldUpdateBest = shouldReplaceScore(oldScore, nextScore)
  const data = {
    lastScoreAt: now,
    updatedAt: now,
    bestStageReached: Math.max(Number(player.bestStageReached || 1), nextScore.stageReached),
  }

  if (!Number.isFinite(Number(player.coinBalance))) data.coinBalance = 0
  if (!Array.isArray(player.ownedVehicleIds) || player.ownedVehicleIds.length === 0) {
    data.ownedVehicleIds = ['wuling']
  }
  if (!player.equippedVehicleId) data.equippedVehicleId = 'wuling'
  if (!player.selectedColorId) data.selectedColorId = 'cyan'
  if (!Number.isFinite(Number(player.checkInStreak))) data.checkInStreak = 0

  if (shouldUpdateBest) {
    if (nextScore.gameMode === 'endless') {
      data.bestEndlessDistance = nextScore.distance
      data.bestEndlessElapsedMs = nextScore.elapsedMs
      data.bestEndlessReviveUsed = nextScore.reviveUsed
      data.bestEndlessRankScore = nextScore.rankScoreMs
    } else {
      data.bestFinished = nextScore.finished
      data.bestTimeMs = nextScore.bestTimeMs
      data.bestStageReached = nextScore.stageReached
      data.bestReviveUsed = nextScore.reviveUsed
      data.bestRankScoreMs = nextScore.rankScoreMs
    }
  }

  await db.collection('players').doc(player._id).update({ data })
  return { ...player, ...data }
}

async function upsertGroupScore(db, groupIdHash, openid, nextScore, now, runId) {
  if (!groupIdHash) return

  const existing = await db.collection('group_scores').where({ groupIdHash, openid, gameMode: nextScore.gameMode }).limit(1).get()
  const old = existing.data[0]
  const oldScore = old
    ? {
        finished: Boolean(old.finished),
        gameMode: old.gameMode || 'race',
        bestTimeMs: Number(old.bestTimeMs || MAX_RUN_MS),
        elapsedMs: Number(old.elapsedMs || old.bestTimeMs || MAX_RUN_MS),
        distance: Number(old.distance || 0),
        bestDistance: Number(old.bestDistance || old.distance || 0),
        stageReached: Number(old.stageReached || 1),
        reviveUsed: Number(old.reviveUsed || 0),
      }
    : null

  if (!shouldReplaceScore(oldScore, nextScore)) return

  const data = {
    groupIdHash,
    openid,
    gameMode: nextScore.gameMode,
    bestTimeMs: nextScore.bestTimeMs,
    elapsedMs: nextScore.elapsedMs,
    distance: nextScore.distance,
    bestDistance: nextScore.bestDistance,
    stageReached: nextScore.stageReached,
    finished: nextScore.finished,
    reviveUsed: nextScore.reviveUsed,
    rankScoreMs: nextScore.rankScoreMs,
    updatedAt: now,
    runId,
  }

  if (old) {
    await db.collection('group_scores').doc(old._id).update({ data })
  } else {
    await db.collection('group_scores').add({ data })
  }
}

async function upsertGroupDailyScore(db, groupIdHash, openid, nextScore, now, runId, vehicleId) {
  if (!groupIdHash) return

  const today = dateKey(now)
  const existing = await db.collection('group_daily_scores').where({ groupIdHash, dateKey: today, openid, gameMode: nextScore.gameMode }).limit(1).get()
  const old = existing.data[0]
  const oldScore = old
    ? {
        finished: Boolean(old.finished),
        gameMode: old.gameMode || 'race',
        bestTimeMs: Number(old.elapsedMs || MAX_RUN_MS),
        elapsedMs: Number(old.elapsedMs || MAX_RUN_MS),
        distance: Number(old.distance || 0),
        bestDistance: Number(old.bestDistance || old.distance || 0),
        stageReached: Number(old.stageReached || 1),
        reviveUsed: Number(old.reviveUsed || 0),
      }
    : null

  if (!shouldReplaceScore(oldScore, nextScore)) return

  const data = {
    groupIdHash,
    dateKey: today,
    openid,
    runId,
    gameMode: nextScore.gameMode,
    finished: nextScore.finished,
    elapsedMs: nextScore.elapsedMs,
    distance: nextScore.distance,
    bestDistance: nextScore.bestDistance,
    reviveUsed: nextScore.reviveUsed,
    rankScoreMs: nextScore.rankScoreMs,
    stageReached: nextScore.stageReached,
    vehicleId,
    updatedAt: now,
  }

  if (old) {
    await db.collection('group_daily_scores').doc(old._id).update({ data })
  } else {
    await db.collection('group_daily_scores').add({ data })
  }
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

async function grantRunReward(db, player, openid, runId, score, now) {
  const today = dateKey(now)
  const uniqueKey = `run:${openid}:${runId}`
  const existingLedger = await db.collection('coin_ledger').where({ uniqueKey }).limit(1).get()
  const currentBalance = Number(player.coinBalance || 0)

  if (existingLedger.data.length > 0) {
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

  await db.collection('players').doc(player._id).update({
    data: {
      coinBalance: balanceAfter,
      runRewardDateKey: today,
      runRewardCountToday: rewardCountToday + 1,
      runRewardCoinsToday: rewardCoinsToday + amount,
      updatedAt: now,
    },
  })

  await db.collection('coin_ledger').add({
    data: {
      openid,
      type: 'run_reward',
      amount,
      balanceAfter,
      uniqueKey,
      refId: runId,
      dateKey: today,
      createdAt: now,
    },
  })

  return {
    amount,
    coinBalance: balanceAfter,
    capped: amount < rawAmount,
  }
}

exports.main = async (event = {}) => {
  const db = cloud.database()
  const wxContext = cloud.getWXContext()
  const openid = wxContext.OPENID
  const now = Date.now()

  const runId = typeof event.runId === 'string' ? event.runId : ''
  if (!runId) {
    return {
      accepted: false,
      reason: 'missing_run_id',
    }
  }

  const runResult = await db.collection('runs').doc(runId).get().catch(() => null)
  const run = runResult && runResult.data
  if (!run || run.openid !== openid) {
    return {
      accepted: false,
      reason: 'invalid_run',
    }
  }

  const eventGameMode = event.gameMode === 'endless' ? 'endless' : 'race'
  const gameMode = run.gameMode === 'endless' || run.gameMode === 'race' ? run.gameMode : eventGameMode
  const elapsedMs = gameMode === 'endless'
    ? numberInRange(event.elapsedMs, 0, MAX_ENDLESS_MS, 0)
    : numberInRange(event.elapsedMs, 0, MAX_RUN_MS, MAX_RUN_MS)
  const distance = numberInRange(event.distance, 0, MAX_ENDLESS_DISTANCE, 0)
  const bestDistance = numberInRange(event.bestDistance, 0, MAX_ENDLESS_DISTANCE, distance)
  const stageReached = numberInRange(event.stageReached, 1, 3, 1)
  const reviveUsed = numberInRange(event.reviveUsed, 0, MAX_REVIVE_USED, 0)
  const finished = gameMode === 'endless' ? distance > 0 : Boolean(event.finished)
  const result = typeof event.result === 'string' ? event.result : finished ? 'win' : 'crash'
  const groupIdHash = typeof event.groupIdHash === 'string' ? event.groupIdHash : ''
  const vehicle = run.vehicle || { vehicleId: 'wuling', vehicleTier: 1, speedMultiplier: 1, colorId: 'cyan' }
  const minAllowedMs = dynamicMinAllowedMs(vehicle.speedMultiplier)

  const suspicious =
    (gameMode === 'race' && finished && elapsedMs < minAllowedMs) ||
    (gameMode === 'race' && elapsedMs > MAX_RUN_MS + 1000) ||
    (gameMode === 'endless' && (elapsedMs <= 0 || distance <= 0)) ||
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
    rankScoreMs: gameMode === 'endless'
      ? -distance
      : finished
        ? elapsedMs + reviveUsed * REVIVE_PENALTY_MS
        : MAX_RUN_MS + (3 - stageReached) * 60000 + reviveUsed * REVIVE_PENALTY_MS,
  }

  await db.collection('runs').doc(runId).update({
    data: {
      status: suspicious ? 'rejected' : 'finished',
      gameMode,
      result,
      elapsedMs,
      distance,
      bestDistance,
      stageReached,
      finished,
      reviveUsed,
      groupIdHash: groupIdHash || null,
      suspicious,
      minAllowedMs,
      vehicle,
      submittedAt: now,
      updatedAt: now,
    },
  })

  if (suspicious) {
    return {
      accepted: false,
      reason: 'suspicious_score',
      suspicious: true,
    }
  }

  const player = await upsertPlayer(db, openid, score, now)
  await upsertGroupScore(db, groupIdHash, openid, score, now, runId)
  await upsertGroupDailyScore(db, groupIdHash, openid, score, now, runId, vehicle.vehicleId)
  const runReward = await grantRunReward(db, player, openid, runId, score, now)

  return {
    accepted: true,
    suspicious: false,
    runReward,
  }
}

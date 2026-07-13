const cloud = require('wx-server-sdk')

cloud.init({
  env: cloud.DYNAMIC_CURRENT_ENV,
})

const MAX_RUN_MS = 240000
const REVIVE_PENALTY_MS = 10000

function dateKey(timestamp = Date.now()) {
  return new Date(timestamp + 8 * 60 * 60 * 1000).toISOString().slice(0, 10)
}

function rankScore(score) {
  if (score.gameMode === 'endless') return -Number(score.distance || score.bestDistance || 0)
  if (score.finished) return Number(score.elapsedMs || score.bestTimeMs || MAX_RUN_MS) + Number(score.reviveUsed || 0) * REVIVE_PENALTY_MS
  return MAX_RUN_MS + (3 - Number(score.stageReached || 1)) * 60000 + Number(score.reviveUsed || 0) * REVIVE_PENALTY_MS
}

function sortScores(a, b) {
  if ((a.gameMode || 'race') === 'endless' || (b.gameMode || 'race') === 'endless') {
    const distanceDiff = Number(b.distance || b.bestDistance || 0) - Number(a.distance || a.bestDistance || 0)
    if (distanceDiff !== 0) return distanceDiff
    return Number(a.elapsedMs || MAX_RUN_MS) - Number(b.elapsedMs || MAX_RUN_MS)
  }
  if (Boolean(a.finished) !== Boolean(b.finished)) return a.finished ? -1 : 1
  if (rankScore(a) !== rankScore(b)) return rankScore(a) - rankScore(b)
  if (Number(a.elapsedMs || a.bestTimeMs || MAX_RUN_MS) !== Number(b.elapsedMs || b.bestTimeMs || MAX_RUN_MS)) {
    return Number(a.elapsedMs || a.bestTimeMs || MAX_RUN_MS) - Number(b.elapsedMs || b.bestTimeMs || MAX_RUN_MS)
  }
  return Number(a.updatedAt || 0) - Number(b.updatedAt || 0)
}

function rewardForRank(rank, participantCount) {
  if (participantCount <= 5) return rank === 1 ? 160 : 0
  if (rank === 1) return 300
  if (rank === 2) return 200
  if (rank === 3) return 120
  return 0
}

async function ensurePlayer(db, openid, now, env) {
  const existing = await db.collection('players').where({ openid }).limit(1).get()
  if (existing.data.length > 0) return existing.data[0]

  const data = {
    openid,
    createdAt: now,
    lastLoginAt: now,
    updatedAt: now,
    env,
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
  const created = await db.collection('players').add({ data })
  return { _id: created._id, ...data }
}

exports.main = async (event = {}) => {
  const db = cloud.database()
  const wxContext = cloud.getWXContext()
  const openid = wxContext.OPENID
  const now = Date.now()
  const today = dateKey(now)
  const groupIdHash = typeof event.groupIdHash === 'string' ? event.groupIdHash : ''
  const gameMode = event.gameMode === 'endless' ? 'endless' : 'race'

  if (!groupIdHash) {
    return {
      accepted: false,
      amount: 0,
      coinBalance: 0,
      reason: 'missing_group',
    }
  }

  const player = await ensurePlayer(db, openid, now, wxContext.ENV)
  const result = await db.collection('group_daily_scores').where({ groupIdHash, dateKey: today, gameMode }).limit(100).get()
  const scores = result.data.sort(sortScores)
  const participantCount = scores.length
  const myIndex = scores.findIndex((score) => score.openid === openid)

  if (myIndex < 0) {
    return {
      accepted: false,
      amount: 0,
      coinBalance: Number(player.coinBalance || 0),
      participantCount,
      reason: 'not_ranked',
    }
  }

  const myScore = scores[myIndex]
  const rank = myIndex + 1

  if (gameMode !== 'endless' && !myScore.finished) {
    return {
      accepted: false,
      amount: 0,
      coinBalance: Number(player.coinBalance || 0),
      rank,
      participantCount,
      reason: 'not_finished',
    }
  }

  const claimableAmount = rewardForRank(rank, participantCount)
  if (claimableAmount <= 0) {
    return {
      accepted: false,
      amount: 0,
      coinBalance: Number(player.coinBalance || 0),
      rank,
      participantCount,
      reason: 'rank_not_rewarded',
    }
  }

  const existingReward = await db
    .collection('group_rank_rewards')
    .where({ openid, groupIdHash, dateKey: today, gameMode })
    .limit(1)
    .get()
  const claimedAmount = Number(existingReward.data[0]?.claimedAmount || 0)
  const amount = Math.max(0, claimableAmount - claimedAmount)

  if (amount <= 0) {
    return {
      accepted: false,
      amount: 0,
      coinBalance: Number(player.coinBalance || 0),
      rank,
      participantCount,
      reason: 'already_claimed',
    }
  }

  const balanceAfter = Number(player.coinBalance || 0) + amount
  await db.collection('players').doc(player._id).update({
    data: {
      coinBalance: balanceAfter,
      updatedAt: now,
    },
  })

  if (existingReward.data.length > 0) {
    await db.collection('group_rank_rewards').doc(existingReward.data[0]._id).update({
      data: {
        claimedAmount: claimableAmount,
        bestClaimedRank: Math.min(Number(existingReward.data[0].bestClaimedRank || rank), rank),
        participantCount,
        updatedAt: now,
      },
    })
  } else {
    await db.collection('group_rank_rewards').add({
      data: {
        openid,
        groupIdHash,
        dateKey: today,
        gameMode,
        claimedAmount: claimableAmount,
        bestClaimedRank: rank,
        participantCount,
        updatedAt: now,
      },
    })
  }

  await db.collection('coin_ledger').add({
    data: {
      openid,
      type: 'group_rank_reward',
      amount,
      balanceAfter,
      uniqueKey: `groupReward:${openid}:${groupIdHash}:${today}:${gameMode}:${claimableAmount}`,
      groupIdHash,
      dateKey: today,
      gameMode,
      refId: myScore.runId,
      createdAt: now,
    },
  })

  return {
    accepted: true,
    amount,
    coinBalance: balanceAfter,
    rank,
    participantCount,
  }
}

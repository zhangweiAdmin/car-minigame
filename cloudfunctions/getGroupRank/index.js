const cloud = require('wx-server-sdk')
const MAX_RUN_MS = 240000
const REVIVE_PENALTY_MS = 10000

cloud.init({
  env: cloud.DYNAMIC_CURRENT_ENV,
})

function dateKey(timestamp = Date.now()) {
  return new Date(timestamp + 8 * 60 * 60 * 1000).toISOString().slice(0, 10)
}

function scoreRankMs(score) {
  if (score.gameMode === 'endless') return -Number(score.distance || score.bestDistance || 0)

  if (score.finished) {
    return Number(score.elapsedMs || score.bestTimeMs || MAX_RUN_MS) + Number(score.reviveUsed || 0) * REVIVE_PENALTY_MS
  }

  return MAX_RUN_MS + (3 - Number(score.stageReached || 1)) * 60000 + Number(score.reviveUsed || 0) * REVIVE_PENALTY_MS
}

function sortScores(a, b) {
  if ((a.gameMode || 'race') === 'endless' || (b.gameMode || 'race') === 'endless') {
    const distanceDiff = Number(b.distance || b.bestDistance || 0) - Number(a.distance || a.bestDistance || 0)
    if (distanceDiff !== 0) return distanceDiff
    return Number(a.elapsedMs || MAX_RUN_MS) - Number(b.elapsedMs || MAX_RUN_MS)
  }

  if (Boolean(a.finished) !== Boolean(b.finished)) return a.finished ? -1 : 1
  if (scoreRankMs(a) !== scoreRankMs(b)) return scoreRankMs(a) - scoreRankMs(b)
  if (Number(a.elapsedMs || a.bestTimeMs || MAX_RUN_MS) !== Number(b.elapsedMs || b.bestTimeMs || MAX_RUN_MS)) {
    return Number(a.elapsedMs || a.bestTimeMs || MAX_RUN_MS) - Number(b.elapsedMs || b.bestTimeMs || MAX_RUN_MS)
  }
  if (Number(a.stageReached || 1) !== Number(b.stageReached || 1)) return Number(b.stageReached || 1) - Number(a.stageReached || 1)
  return Number(a.updatedAt || 0) - Number(b.updatedAt || 0)
}

function rewardForRank(rank, participantCount) {
  if (participantCount <= 5) return rank === 1 ? 160 : 0
  if (rank === 1) return 300
  if (rank === 2) return 200
  if (rank === 3) return 120
  return 0
}

exports.main = async (event = {}) => {
  const db = cloud.database()
  const wxContext = cloud.getWXContext()
  const openid = wxContext.OPENID
  const groupIdHash = typeof event.groupIdHash === 'string' ? event.groupIdHash : ''
  const today = typeof event.dateKey === 'string' ? event.dateKey : dateKey()
  const gameMode = event.gameMode === 'endless' ? 'endless' : 'race'

  if (!groupIdHash) {
    return {
      items: [],
      participantCount: 0,
      rewardRanks: [],
      reason: 'missing_group',
    }
  }

  const daily = await db.collection('group_daily_scores').where({ groupIdHash, dateKey: today, gameMode }).limit(100).get()
  const source = daily.data.length > 0
    ? daily.data
    : (await db.collection('group_scores').where({ groupIdHash, gameMode }).limit(100).get()).data
  const scores = source.sort(sortScores)
  const participantCount = scores.length
  const rewardRanks = participantCount <= 5 ? [1] : [1, 2, 3]
  const myIndex = scores.findIndex((item) => item.openid === openid)
  const myRank = myIndex >= 0 ? myIndex + 1 : null
  const myRewardAmount = myRank ? rewardForRank(myRank, participantCount) : 0
  let alreadyClaimedAmount = 0

  if (myRank) {
    const reward = await db
      .collection('group_rank_rewards')
      .where({ openid, groupIdHash, dateKey: today, gameMode })
      .limit(1)
      .get()
    alreadyClaimedAmount = Number(reward.data[0]?.claimedAmount || 0)
  }

  const items = scores.slice(0, 50).map((item, index) => ({
    rank: index + 1,
    name: `玩家${index + 1}`,
    gameMode: item.gameMode || 'race',
    bestTimeMs: Number(item.bestTimeMs || item.elapsedMs || MAX_RUN_MS),
    elapsedMs: Number(item.elapsedMs || item.bestTimeMs || MAX_RUN_MS),
    distance: Number(item.distance || item.bestDistance || 0),
    bestDistance: Number(item.bestDistance || item.distance || 0),
    rankScoreMs: scoreRankMs(item),
    stageReached: Number(item.stageReached || 1),
    finished: Boolean(item.finished),
    reviveUsed: Number(item.reviveUsed || 0),
    updatedAt: Number(item.updatedAt || 0),
  }))

  return {
    items,
    participantCount,
    rewardRanks,
    myRank,
    myRewardClaimableAmount: Math.max(0, myRewardAmount - alreadyClaimedAmount),
  }
}

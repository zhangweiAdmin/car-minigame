const cloud = require('wx-server-sdk')
const MAX_RUN_MS = 240000

cloud.init({
  env: cloud.DYNAMIC_CURRENT_ENV,
})

function sortScores(a, b) {
  if (Boolean(a.finished) !== Boolean(b.finished)) return a.finished ? -1 : 1
  if (a.finished && b.finished) return Number(a.bestTimeMs) - Number(b.bestTimeMs)
  if (Number(a.stageReached) !== Number(b.stageReached)) return Number(b.stageReached) - Number(a.stageReached)
  return Number(a.updatedAt) - Number(b.updatedAt)
}

exports.main = async (event = {}) => {
  const db = cloud.database()
  const groupIdHash = typeof event.groupIdHash === 'string' ? event.groupIdHash : ''

  if (!groupIdHash) {
    return {
      items: [],
      reason: 'missing_group',
    }
  }

  const result = await db.collection('group_scores').where({ groupIdHash }).limit(100).get()
  const items = result.data.sort(sortScores).slice(0, 50).map((item, index) => ({
    rank: index + 1,
    name: `玩家${index + 1}`,
    bestTimeMs: Number(item.bestTimeMs || MAX_RUN_MS),
    stageReached: Number(item.stageReached || 1),
    finished: Boolean(item.finished),
    reviveUsed: Number(item.reviveUsed || 0),
    updatedAt: Number(item.updatedAt || 0),
  }))

  return {
    items,
  }
}

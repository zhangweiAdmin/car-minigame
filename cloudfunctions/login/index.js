const cloud = require('wx-server-sdk')

cloud.init({
  env: cloud.DYNAMIC_CURRENT_ENV,
})

function dateKey(timestamp = Date.now()) {
  return new Date(timestamp + 8 * 60 * 60 * 1000).toISOString().slice(0, 10)
}

exports.main = async () => {
  const db = cloud.database()
  const wxContext = cloud.getWXContext()
  const openid = wxContext.OPENID
  const now = Date.now()

  const existing = await db.collection('players').where({ openid }).limit(1).get()

  if (existing.data.length > 0) {
    const player = existing.data[0]
    const patch = {
      lastLoginAt: now,
      updatedAt: now,
      env: wxContext.ENV,
    }

    if (!Number.isFinite(Number(player.coinBalance))) patch.coinBalance = 0
    if (!Array.isArray(player.ownedVehicleIds) || player.ownedVehicleIds.length === 0) {
      patch.ownedVehicleIds = ['wuling']
    }
    if (!player.equippedVehicleId) patch.equippedVehicleId = 'wuling'
    if (!player.selectedColorId) patch.selectedColorId = 'cyan'
    if (!Number.isFinite(Number(player.checkInStreak))) patch.checkInStreak = 0
    if (!player.runRewardDateKey) patch.runRewardDateKey = dateKey(now)
    if (!Number.isFinite(Number(player.runRewardCountToday))) patch.runRewardCountToday = 0
    if (!Number.isFinite(Number(player.runRewardCoinsToday))) patch.runRewardCoinsToday = 0

    await db.collection('players').doc(existing.data[0]._id).update({
      data: patch,
    })
  } else {
    await db.collection('players').add({
      data: {
        openid,
        createdAt: now,
        lastLoginAt: now,
        updatedAt: now,
        env: wxContext.ENV,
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
      },
    })
  }

  return {
    openid,
    env: wxContext.ENV,
  }
}

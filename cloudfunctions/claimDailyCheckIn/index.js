const cloud = require('wx-server-sdk')

cloud.init({
  env: cloud.DYNAMIC_CURRENT_ENV,
})

const CHECK_IN_REWARDS = [100, 120, 140, 160, 180, 220, 300]

function dateKey(timestamp = Date.now()) {
  return new Date(timestamp + 8 * 60 * 60 * 1000).toISOString().slice(0, 10)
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

exports.main = async () => {
  const db = cloud.database()
  const wxContext = cloud.getWXContext()
  const openid = wxContext.OPENID
  const now = Date.now()
  const today = dateKey(now)
  const yesterday = dateKey(now - 24 * 60 * 60 * 1000)
  const uniqueKey = `checkin:${openid}:${today}`
  const existingLedger = await db.collection('coin_ledger').where({ uniqueKey }).limit(1).get()
  const player = await ensurePlayer(db, openid, now, wxContext.ENV)

  if (player.lastCheckInDateKey === today || existingLedger.data.length > 0) {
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

  await db.collection('players').doc(player._id).update({
    data: {
      coinBalance: balanceAfter,
      lastCheckInDateKey: today,
      checkInStreak: nextStreak,
      updatedAt: now,
    },
  })

  await db.collection('coin_ledger').add({
    data: {
      openid,
      type: 'daily_check_in',
      amount,
      balanceAfter,
      uniqueKey,
      dateKey: today,
      createdAt: now,
    },
  })

  return {
    accepted: true,
    amount,
    coinBalance: balanceAfter,
    checkInStreak: nextStreak,
  }
}

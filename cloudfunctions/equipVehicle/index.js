const cloud = require('wx-server-sdk')

cloud.init({
  env: cloud.DYNAMIC_CURRENT_ENV,
})

const VEHICLE_IDS = ['wuling', 'byd', 'volkswagen', 'lynkco', 'cadillac', 'audi', 'bmw', 'benz', 'porsche', 'bugatti']
const COLOR_IDS = ['cyan', 'red', 'yellow', 'blue', 'green', 'orange', 'white', 'black', 'silver', 'pink']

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

exports.main = async (event = {}) => {
  const db = cloud.database()
  const wxContext = cloud.getWXContext()
  const openid = wxContext.OPENID
  const now = Date.now()
  const player = await ensurePlayer(db, openid, now, wxContext.ENV)
  const vehicleId = typeof event.vehicleId === 'string' ? event.vehicleId : player.equippedVehicleId || 'wuling'
  const colorId = typeof event.colorId === 'string' ? event.colorId : player.selectedColorId || 'cyan'
  const ownedVehicleIds = Array.isArray(player.ownedVehicleIds) && player.ownedVehicleIds.length > 0
    ? player.ownedVehicleIds
    : ['wuling']

  if (!VEHICLE_IDS.includes(vehicleId)) {
    return {
      accepted: false,
      equippedVehicleId: player.equippedVehicleId || 'wuling',
      selectedColorId: player.selectedColorId || 'cyan',
      reason: 'unknown_vehicle',
    }
  }

  if (!ownedVehicleIds.includes(vehicleId)) {
    return {
      accepted: false,
      equippedVehicleId: player.equippedVehicleId || 'wuling',
      selectedColorId: player.selectedColorId || 'cyan',
      reason: 'not_owned',
    }
  }

  if (!COLOR_IDS.includes(colorId)) {
    return {
      accepted: false,
      equippedVehicleId: player.equippedVehicleId || 'wuling',
      selectedColorId: player.selectedColorId || 'cyan',
      reason: 'unknown_color',
    }
  }

  await db.collection('players').doc(player._id).update({
    data: {
      equippedVehicleId: vehicleId,
      selectedColorId: colorId,
      updatedAt: now,
    },
  })

  return {
    accepted: true,
    equippedVehicleId: vehicleId,
    selectedColorId: colorId,
  }
}

const cloud = require('wx-server-sdk')

cloud.init({
  env: cloud.DYNAMIC_CURRENT_ENV,
})

const VEHICLE_IDS = ['wuling', 'byd', 'volkswagen', 'lynkco', 'cadillac', 'audi', 'bmw', 'benz']
const COLOR_IDS = ['cyan', 'red', 'yellow', 'blue', 'green', 'orange', 'white', 'black', 'silver', 'pink']

function dateKey(timestamp = Date.now()) {
  return new Date(timestamp + 8 * 60 * 60 * 1000).toISOString().slice(0, 10)
}

function normalizeOwnedVehicleIds(ids) {
  const owned = Array.isArray(ids)
    ? ids.filter((id, index, list) => VEHICLE_IDS.includes(id) && list.indexOf(id) === index)
    : []
  if (owned.length === 0) return ['wuling']
  return owned.includes('wuling') ? owned : ['wuling', ...owned]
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

  await db.collection('players').doc(player._id).update({
    data: {
      equippedVehicleId: vehicleId,
      selectedColorId: colorId,
      ownedVehicleIds,
      updatedAt: now,
    },
  })

  return {
    accepted: true,
    equippedVehicleId: vehicleId,
    selectedColorId: colorId,
  }
}

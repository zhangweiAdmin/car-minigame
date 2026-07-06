const cloud = require('wx-server-sdk')

cloud.init({
  env: cloud.DYNAMIC_CURRENT_ENV,
})

const VEHICLE_BRANDS = [
  { id: 'wuling', tier: 1, name: '五菱宏光', badgeText: '五菱', speedMultiplier: 1, unlockCost: 0 },
  { id: 'byd', tier: 2, name: '比亚迪', badgeText: 'BYD', speedMultiplier: 1.03, unlockCost: 300 },
  { id: 'volkswagen', tier: 3, name: '大众', badgeText: 'VW', speedMultiplier: 1.06, unlockCost: 600 },
  { id: 'lynkco', tier: 4, name: '领克', badgeText: 'LYNK', speedMultiplier: 1.09, unlockCost: 1000 },
  { id: 'cadillac', tier: 5, name: '凯迪拉克', badgeText: 'CAD', speedMultiplier: 1.12, unlockCost: 1500 },
  { id: 'audi', tier: 6, name: '奥迪', badgeText: 'AUDI', speedMultiplier: 1.15, unlockCost: 2400 },
  { id: 'bmw', tier: 7, name: '宝马', badgeText: 'BMW', speedMultiplier: 1.18, unlockCost: 3600 },
  { id: 'benz', tier: 8, name: '奔驰', badgeText: 'BENZ', speedMultiplier: 1.21, unlockCost: 5200 },
]
const VEHICLE_IDS = VEHICLE_BRANDS.map((vehicle) => vehicle.id)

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
  const vehicleId = typeof event.vehicleId === 'string' ? event.vehicleId : ''
  const vehicle = VEHICLE_BRANDS.find((item) => item.id === vehicleId)
  const player = await ensurePlayer(db, openid, now, wxContext.ENV)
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
  const existingLedger = await db.collection('coin_ledger').where({ uniqueKey }).limit(1).get()
  if (existingLedger.data.length > 0) {
    return {
      accepted: false,
      coinBalance,
      ownedVehicleIds,
      reason: 'already_owned',
    }
  }

  const nextOwnedVehicleIds = [...ownedVehicleIds, vehicle.id]
  const balanceAfter = coinBalance - vehicle.unlockCost
  await db.collection('players').doc(player._id).update({
    data: {
      coinBalance: balanceAfter,
      ownedVehicleIds: nextOwnedVehicleIds,
      equippedVehicleId: ownedVehicleIds.includes(player.equippedVehicleId) ? player.equippedVehicleId : 'wuling',
      updatedAt: now,
    },
  })

  await db.collection('coin_ledger').add({
    data: {
      openid,
      type: 'vehicle_purchase',
      amount: -vehicle.unlockCost,
      balanceAfter,
      uniqueKey,
      refId: vehicle.id,
      createdAt: now,
    },
  })

  return {
    accepted: true,
    coinBalance: balanceAfter,
    ownedVehicleIds: nextOwnedVehicleIds,
  }
}

const cloud = require('wx-server-sdk')
const crypto = require('crypto')

cloud.init({
  env: cloud.DYNAMIC_CURRENT_ENV,
})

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

exports.main = async (event = {}) => {
  const db = cloud.database()
  const wxContext = cloud.getWXContext()
  const openid = wxContext.OPENID
  const now = Date.now()
  const nonce = crypto.randomBytes(12).toString('hex')
  const gameMode = event.gameMode === 'endless' ? 'endless' : 'race'
  const player = await ensurePlayer(db, openid, now, wxContext.ENV)
  const vehicle = vehicleSnapshot(player)

  const created = await db.collection('runs').add({
    data: {
      openid,
      status: 'running',
      gameMode,
      nonce,
      vehicle,
      serverStartAt: now,
      clientStartedAt: Number(event.clientStartedAt) || null,
      createdAt: now,
      updatedAt: now,
    },
  })

  return {
    runId: created._id,
    nonce,
    serverStartAt: now,
    gameMode,
    vehicle,
  }
}

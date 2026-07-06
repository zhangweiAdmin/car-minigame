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

const CAR_COLORS = [
  { id: 'cyan', name: '电光青', hex: '#27f5d1' },
  { id: 'red', name: '赛道红', hex: '#ff4d6d' },
  { id: 'yellow', name: '拉力黄', hex: '#ffd95e' },
  { id: 'blue', name: '极光蓝', hex: '#4ec5ff' },
  { id: 'green', name: '荧光绿', hex: '#53d86a' },
  { id: 'orange', name: '橘焰', hex: '#ff9f43' },
  { id: 'white', name: '珍珠白', hex: '#f4f7fb' },
  { id: 'black', name: '碳黑', hex: '#151b24' },
  { id: 'silver', name: '银灰', hex: '#b8c4d0' },
  { id: 'pink', name: '霓虹粉', hex: '#ff7ac8' },
]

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

function defaultProfile(openid, now, env) {
  return {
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
}

async function ensurePlayer(db, wxContext, now) {
  const openid = wxContext.OPENID
  const existing = await db.collection('players').where({ openid }).limit(1).get()

  if (existing.data.length === 0) {
    const data = defaultProfile(openid, now, wxContext.ENV)
    const created = await db.collection('players').add({ data })
    return { _id: created._id, ...data }
  }

  const player = existing.data[0]
  const patch = {
    lastLoginAt: now,
    updatedAt: now,
    env: wxContext.ENV,
  }
  const ownedVehicleIds = normalizeOwnedVehicleIds(player.ownedVehicleIds)

  if (!Number.isFinite(Number(player.coinBalance))) patch.coinBalance = 0
  patch.ownedVehicleIds = ownedVehicleIds
  if (!ownedVehicleIds.includes(player.equippedVehicleId)) {
    patch.equippedVehicleId = 'wuling'
  }
  if (!CAR_COLORS.some((color) => color.id === player.selectedColorId)) {
    patch.selectedColorId = 'cyan'
  }
  if (!Number.isFinite(Number(player.checkInStreak))) patch.checkInStreak = 0
  if (!Number.isFinite(Number(player.runRewardCountToday))) patch.runRewardCountToday = 0
  if (!Number.isFinite(Number(player.runRewardCoinsToday))) patch.runRewardCoinsToday = 0

  await db.collection('players').doc(player._id).update({ data: patch })
  return { ...player, ...patch }
}

exports.main = async () => {
  const db = cloud.database()
  const wxContext = cloud.getWXContext()
  const now = Date.now()
  const player = await ensurePlayer(db, wxContext, now)
  const today = dateKey(now)

  return {
    coinBalance: Number(player.coinBalance || 0),
    ownedVehicleIds: normalizeOwnedVehicleIds(player.ownedVehicleIds),
    equippedVehicleId: player.equippedVehicleId || 'wuling',
    selectedColorId: player.selectedColorId || 'cyan',
    canCheckInToday: player.lastCheckInDateKey !== today,
    checkInStreak: Number(player.checkInStreak || 0),
    catalog: VEHICLE_BRANDS,
    colors: CAR_COLORS,
  }
}

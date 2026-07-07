const crypto = require('node:crypto')
const fs = require('node:fs')
const http = require('node:http')
const path = require('node:path')
const { URL } = require('node:url')

loadEnv(path.join(__dirname, '.env'))
loadEnv(path.join(__dirname, '..', 'cloudfunctions', '.env'))

const MAX_RUN_MS = 240000
const MAX_ENDLESS_MS = 3600000
const MAX_ENDLESS_DISTANCE = 1000000
const MAX_REVIVE_USED = 2
const REVIVE_PENALTY_MS = 10000
const RUN_REWARD_DAILY_LIMIT = 20
const RUN_REWARD_DAILY_COIN_CAP = 1800
const CHECK_IN_REWARDS = [100, 120, 140, 160, 180, 220, 300]
const STAGE_DISTANCES = [10000, 10000, 10000]
const STAGE_DIFFICULTY = [
  { maxBoostSpeed: 220 },
  { maxBoostSpeed: 280 },
  { maxBoostSpeed: 360 },
]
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
const VEHICLE_IDS = VEHICLE_BRANDS.map((vehicle) => vehicle.id)
const COLOR_IDS = CAR_COLORS.map((color) => color.id)

const PORT = numberFromEnv(['GAME_SERVER_PORT', 'API_PORT', 'PORT'], 3100)
const DATA_FILE = process.env.GAME_SERVER_DATA_FILE || path.join(__dirname, 'data', 'db.json')
const WECHAT_APPID = process.env.WECHAT_APPID || process.env.APPID || process.env.MINIGAME_APPID || ''
const WECHAT_APP_SECRET = process.env.WECHAT_APP_SECRET || process.env.WECHAT_SECRET || process.env.APPSECRET || ''
const ALLOW_CLIENT_AUTH = process.env.ALLOW_CLIENT_AUTH === '1' || !WECHAT_APP_SECRET
const DEFAULT_ENV_VERSION = normalizeEnvVersion(process.env.GAME_SERVER_DEFAULT_ENV || 'develop')

let rootDb = loadDb()

function loadEnv(filePath) {
  if (!fs.existsSync(filePath)) return
  const lines = fs.readFileSync(filePath, 'utf8').split(/\r?\n/)
  for (const line of lines) {
    const trimmed = line.trim()
    if (!trimmed || trimmed.startsWith('#') || !trimmed.includes('=')) continue
    const index = trimmed.indexOf('=')
    const key = trimmed.slice(0, index).trim()
    let value = trimmed.slice(index + 1).trim()
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1)
    }
    if (!process.env[key]) process.env[key] = value
  }
}

function numberFromEnv(keys, fallback) {
  for (const key of keys) {
    const value = Number(process.env[key])
    if (Number.isFinite(value) && value > 0) return value
  }
  return fallback
}

function loadDb() {
  try {
    if (fs.existsSync(DATA_FILE)) {
      return normalizeRootDb(JSON.parse(fs.readFileSync(DATA_FILE, 'utf8')))
    }
  } catch (error) {
    console.error('Failed to load db:', error)
  }
  return normalizeRootDb({})
}

function normalizeRootDb(value) {
  if (value.envs && typeof value.envs === 'object') {
    const envs = {}
    for (const [envVersion, envDb] of Object.entries(value.envs)) {
      envs[normalizeEnvVersion(envVersion)] = normalizeDb(envDb || {})
    }
    return { envs }
  }

  const legacyDb = normalizeDb(value)
  const hasLegacyData =
    Object.keys(legacyDb.players).length > 0 ||
    Object.keys(legacyDb.runs).length > 0 ||
    Object.keys(legacyDb.sessions).length > 0 ||
    legacyDb.coinLedger.length > 0
  return {
    envs: hasLegacyData ? { develop: legacyDb } : {},
  }
}

function normalizeDb(value) {
  return {
    players: value.players && typeof value.players === 'object' ? value.players : {},
    runs: value.runs && typeof value.runs === 'object' ? value.runs : {},
    sessions: value.sessions && typeof value.sessions === 'object' ? value.sessions : {},
    coinLedger: Array.isArray(value.coinLedger) ? value.coinLedger : [],
  }
}

function saveDb() {
  fs.mkdirSync(path.dirname(DATA_FILE), { recursive: true })
  const tempFile = `${DATA_FILE}.${process.pid}.tmp`
  fs.writeFileSync(tempFile, JSON.stringify(rootDb, null, 2))
  fs.renameSync(tempFile, DATA_FILE)
}

function normalizeEnvVersion(value) {
  if (value === 'release') return 'release'
  if (value === 'trial') return 'trial'
  return 'develop'
}

function envDb(envVersion) {
  const key = normalizeEnvVersion(envVersion)
  if (!rootDb.envs[key]) rootDb.envs[key] = normalizeDb({})
  return rootDb.envs[key]
}

function requestEnv(req, body = {}) {
  const headerValue = Array.isArray(req.headers['x-game-env'])
    ? req.headers['x-game-env'][0]
    : req.headers['x-game-env']
  return normalizeEnvVersion(body.envVersion || headerValue || DEFAULT_ENV_VERSION)
}

function dateKey(timestamp = Date.now()) {
  return new Date(timestamp + 8 * 60 * 60 * 1000).toISOString().slice(0, 10)
}

function randomId(prefix) {
  return `${prefix}_${Date.now().toString(36)}_${crypto.randomBytes(8).toString('hex')}`
}

function hash(value) {
  return crypto.createHash('sha256').update(String(value)).digest('hex')
}

function numberInRange(value, min, max, fallback) {
  const num = Number(value)
  if (!Number.isFinite(num)) return fallback
  return Math.max(min, Math.min(max, num))
}

function normalizeOwnedVehicleIds(ids) {
  const owned = Array.isArray(ids)
    ? ids.filter((id, index, list) => VEHICLE_IDS.includes(id) && list.indexOf(id) === index)
    : []
  if (owned.length === 0) return ['wuling']
  return owned.includes('wuling') ? owned : ['wuling', ...owned]
}

function defaultPlayer(openid, now) {
  return {
    _id: openid,
    openid,
    createdAt: now,
    lastLoginAt: now,
    updatedAt: now,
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

function ensurePlayer(store, openid, now = Date.now()) {
  if (!store.players[openid]) {
    store.players[openid] = defaultPlayer(openid, now)
  }

  const player = store.players[openid]
  const ownedVehicleIds = normalizeOwnedVehicleIds(player.ownedVehicleIds)
  player.lastLoginAt = now
  player.updatedAt = now
  player.coinBalance = Number.isFinite(Number(player.coinBalance)) ? Number(player.coinBalance) : 0
  player.ownedVehicleIds = ownedVehicleIds
  if (!ownedVehicleIds.includes(player.equippedVehicleId)) player.equippedVehicleId = 'wuling'
  if (!COLOR_IDS.includes(player.selectedColorId)) player.selectedColorId = 'cyan'
  if (!Number.isFinite(Number(player.checkInStreak))) player.checkInStreak = 0
  if (!Number.isFinite(Number(player.runRewardCountToday))) player.runRewardCountToday = 0
  if (!Number.isFinite(Number(player.runRewardCoinsToday))) player.runRewardCoinsToday = 0
  return player
}

function publicProfile(player, now = Date.now()) {
  return {
    coinBalance: Number(player.coinBalance || 0),
    ownedVehicleIds: normalizeOwnedVehicleIds(player.ownedVehicleIds),
    equippedVehicleId: player.equippedVehicleId || 'wuling',
    selectedColorId: player.selectedColorId || 'cyan',
    canCheckInToday: player.lastCheckInDateKey !== dateKey(now),
    checkInStreak: Number(player.checkInStreak || 0),
    catalog: VEHICLE_BRANDS,
    colors: CAR_COLORS,
  }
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

function scoreRankMs(score) {
  if (score.gameMode === 'endless') return -Number(score.distance || score.bestDistance || 0)
  if (score.finished) {
    return Number(score.bestTimeMs || score.elapsedMs || MAX_RUN_MS) + Number(score.reviveUsed || 0) * REVIVE_PENALTY_MS
  }
  return MAX_RUN_MS + (3 - Number(score.stageReached || 1)) * 60000 + Number(score.reviveUsed || 0) * REVIVE_PENALTY_MS
}

function shouldReplaceScore(oldScore, nextScore) {
  if (!oldScore) return true
  if (nextScore.gameMode === 'endless') {
    const nextDistance = Number(nextScore.distance || nextScore.bestDistance || 0)
    const oldDistance = Number(oldScore.distance || oldScore.bestDistance || 0)
    if (nextDistance !== oldDistance) return nextDistance > oldDistance
    return Number(nextScore.elapsedMs || MAX_ENDLESS_MS) < Number(oldScore.elapsedMs || MAX_ENDLESS_MS)
  }
  if (nextScore.finished && !oldScore.finished) return true
  if (!nextScore.finished && oldScore.finished) return false
  if (nextScore.finished && oldScore.finished) return scoreRankMs(nextScore) < scoreRankMs(oldScore)
  if (nextScore.stageReached !== oldScore.stageReached) return nextScore.stageReached > oldScore.stageReached
  return scoreRankMs(nextScore) < scoreRankMs(oldScore)
}

function dynamicMinAllowedMs(speedMultiplier) {
  const multiplier = Math.max(1, Number(speedMultiplier || 1))
  const theoretical = STAGE_DISTANCES.reduce((sum, distance, index) => {
    const maxSpeed = STAGE_DIFFICULTY[index].maxBoostSpeed * multiplier
    return sum + (distance / maxSpeed) * 1000
  }, 0)

  return Math.max(45000, theoretical * 0.78 - 6000)
}

function upsertPlayerBest(store, openid, nextScore, now) {
  const player = ensurePlayer(store, openid, now)
  const oldScore = nextScore.gameMode === 'endless'
    ? {
        gameMode: 'endless',
        distance: Number(player.bestEndlessDistance || 0),
        bestDistance: Number(player.bestEndlessDistance || 0),
        elapsedMs: Number(player.bestEndlessElapsedMs || MAX_ENDLESS_MS),
        reviveUsed: Number(player.bestEndlessReviveUsed || 0),
        finished: true,
      }
    : {
        gameMode: 'race',
        finished: Boolean(player.bestFinished),
        bestTimeMs: Number(player.bestTimeMs || MAX_RUN_MS),
        stageReached: Number(player.bestStageReached || 1),
        reviveUsed: Number(player.bestReviveUsed || 0),
      }

  player.lastScoreAt = now
  player.updatedAt = now
  player.bestStageReached = Math.max(Number(player.bestStageReached || 1), nextScore.stageReached)

  if (shouldReplaceScore(oldScore, nextScore)) {
    if (nextScore.gameMode === 'endless') {
      player.bestEndlessDistance = nextScore.distance
      player.bestEndlessElapsedMs = nextScore.elapsedMs
      player.bestEndlessReviveUsed = nextScore.reviveUsed
      player.bestEndlessRankScore = nextScore.rankScoreMs
    } else {
      player.bestFinished = nextScore.finished
      player.bestTimeMs = nextScore.bestTimeMs
      player.bestStageReached = nextScore.stageReached
      player.bestReviveUsed = nextScore.reviveUsed
      player.bestRankScoreMs = nextScore.rankScoreMs
    }
  }

  return player
}

function runRewardAmount(score) {
  if (score.gameMode === 'endless') {
    const distance = Number(score.distance || 0)
    if (distance < 1000) return 0
    if (distance >= 20000) return 120
    if (distance >= 10000) return 90
    if (distance >= 5000) return 60
    return 30
  }

  if (!score.finished && score.stageReached < 2 && score.elapsedMs < 30000) return 0
  if (!score.finished) {
    if (score.stageReached >= 3) return 70
    if (score.stageReached >= 2) return 45
    return 20
  }

  let amount = 120
  if (score.reviveUsed === 0) amount += 40
  if (score.reviveUsed === 1) amount += 20
  if (score.elapsedMs <= 150000) amount += 60
  else if (score.elapsedMs <= 180000) amount += 30
  return amount
}

function grantRunReward(store, player, openid, runId, score, now) {
  const today = dateKey(now)
  const uniqueKey = `run:${openid}:${runId}`
  const currentBalance = Number(player.coinBalance || 0)

  if (store.coinLedger.some((item) => item.uniqueKey === uniqueKey)) {
    return {
      amount: 0,
      coinBalance: currentBalance,
      capped: false,
      alreadyClaimed: true,
    }
  }

  const rawAmount = runRewardAmount(score)
  if (rawAmount <= 0) {
    return {
      amount: 0,
      coinBalance: currentBalance,
      capped: false,
    }
  }

  const isSameRewardDay = player.runRewardDateKey === today
  const rewardCountToday = isSameRewardDay ? Number(player.runRewardCountToday || 0) : 0
  const rewardCoinsToday = isSameRewardDay ? Number(player.runRewardCoinsToday || 0) : 0

  if (rewardCountToday >= RUN_REWARD_DAILY_LIMIT || rewardCoinsToday >= RUN_REWARD_DAILY_COIN_CAP) {
    return {
      amount: 0,
      coinBalance: currentBalance,
      capped: true,
    }
  }

  const amount = Math.min(rawAmount, RUN_REWARD_DAILY_COIN_CAP - rewardCoinsToday)
  const balanceAfter = currentBalance + amount
  player.coinBalance = balanceAfter
  player.runRewardDateKey = today
  player.runRewardCountToday = rewardCountToday + 1
  player.runRewardCoinsToday = rewardCoinsToday + amount
  player.updatedAt = now

  store.coinLedger.push({
    openid,
    type: 'run_reward',
    amount,
    balanceAfter,
    uniqueKey,
    refId: runId,
    dateKey: today,
    createdAt: now,
  })

  return {
    amount,
    coinBalance: balanceAfter,
    capped: amount < rawAmount,
  }
}

async function resolveOpenid(body, remoteAddress) {
  const code = typeof body.code === 'string' ? body.code : ''
  if (code && WECHAT_APPID && WECHAT_APP_SECRET) {
    const url = new URL('https://api.weixin.qq.com/sns/jscode2session')
    url.searchParams.set('appid', WECHAT_APPID)
    url.searchParams.set('secret', WECHAT_APP_SECRET)
    url.searchParams.set('js_code', code)
    url.searchParams.set('grant_type', 'authorization_code')
    const response = await fetch(url)
    const data = await response.json()
    if (data.openid) {
      return {
        openid: data.openid,
        sessionKey: data.session_key || '',
        authMode: 'wechat',
      }
    }
    throw httpError(401, data.errmsg || 'wechat_login_failed')
  }

  if (!ALLOW_CLIENT_AUTH) throw httpError(503, 'wechat_secret_not_configured')
  const clientId = typeof body.clientId === 'string' && body.clientId ? body.clientId : `${remoteAddress}:${code || 'anonymous'}`
  return {
    openid: `client_${hash(clientId).slice(0, 32)}`,
    sessionKey: '',
    authMode: 'client',
  }
}

function httpError(status, message) {
  const error = new Error(message)
  error.status = status
  return error
}

function sendJson(res, status, data) {
  const body = JSON.stringify(data)
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Game-Env',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  })
  res.end(body)
}

function readJson(req) {
  return new Promise((resolve, reject) => {
    let body = ''
    req.on('data', (chunk) => {
      body += chunk
      if (body.length > 1024 * 1024) {
        reject(httpError(413, 'payload_too_large'))
        req.destroy()
      }
    })
    req.on('end', () => {
      if (!body) {
        resolve({})
        return
      }
      try {
        resolve(JSON.parse(body))
      } catch {
        reject(httpError(400, 'invalid_json'))
      }
    })
    req.on('error', reject)
  })
}

function authenticate(store, req) {
  const header = req.headers.authorization || ''
  const match = /^Bearer\s+(.+)$/i.exec(header)
  if (!match) throw httpError(401, 'missing_token')
  const session = store.sessions[match[1]]
  if (!session) throw httpError(401, 'invalid_token')
  session.updatedAt = Date.now()
  return session
}

async function route(req, res) {
  if (req.method === 'OPTIONS') {
    sendJson(res, 204, {})
    return
  }

  const requestUrl = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`)
  if (req.method === 'GET' && requestUrl.pathname === '/health') {
    sendJson(res, 200, {
      ok: true,
      auth: WECHAT_APP_SECRET ? 'wechat' : 'client-fallback',
      envs: Object.keys(rootDb.envs),
      time: Date.now(),
    })
    return
  }

  if (req.method === 'POST' && requestUrl.pathname === '/api/login') {
    const body = await readJson(req)
    const envVersion = requestEnv(req, body)
    const store = envDb(envVersion)
    const resolved = await resolveOpenid(body, req.socket.remoteAddress || '')
    const now = Date.now()
    const player = ensurePlayer(store, resolved.openid, now)
    const token = crypto.randomBytes(32).toString('hex')
    store.sessions[token] = {
      openid: resolved.openid,
      sessionKey: resolved.sessionKey,
      authMode: resolved.authMode,
      envVersion,
      createdAt: now,
      updatedAt: now,
    }
    saveDb()
    sendJson(res, 200, {
      token,
      authMode: resolved.authMode,
      envVersion,
      profile: publicProfile(player, now),
    })
    return
  }

  const body = req.method === 'POST' ? await readJson(req) : {}
  const envVersion = requestEnv(req, body)
  const store = envDb(envVersion)
  const session = authenticate(store, req)
  const openid = session.openid

  if (req.method === 'GET' && requestUrl.pathname === '/api/profile') {
    const now = Date.now()
    const player = ensurePlayer(store, openid, now)
    saveDb()
    sendJson(res, 200, publicProfile(player, now))
    return
  }

  if (req.method === 'POST' && requestUrl.pathname === '/api/runs/start') {
    const now = Date.now()
    const player = ensurePlayer(store, openid, now)
    const runId = randomId('run')
    const gameMode = body.gameMode === 'endless' ? 'endless' : 'race'
    const vehicle = vehicleSnapshot(player)
    const nonce = crypto.randomBytes(12).toString('hex')
    store.runs[runId] = {
      _id: runId,
      openid,
      envVersion,
      status: 'running',
      gameMode,
      nonce,
      vehicle,
      serverStartAt: now,
      clientStartedAt: Number(body.clientStartedAt) || null,
      createdAt: now,
      updatedAt: now,
    }
    saveDb()
    sendJson(res, 200, { runId, nonce, serverStartAt: now, gameMode, vehicle })
    return
  }

  if (req.method === 'POST' && requestUrl.pathname === '/api/scores/submit') {
    sendJson(res, 200, submitScore(store, openid, body))
    return
  }

  if (req.method === 'POST' && requestUrl.pathname === '/api/check-in') {
    sendJson(res, 200, claimDailyCheckIn(store, openid))
    return
  }

  if (req.method === 'POST' && requestUrl.pathname === '/api/vehicles/purchase') {
    sendJson(res, 200, purchaseVehicle(store, openid, body))
    return
  }

  if (req.method === 'POST' && requestUrl.pathname === '/api/vehicles/equip') {
    sendJson(res, 200, equipVehicle(store, openid, body))
    return
  }

  throw httpError(404, 'not_found')
}

function submitScore(store, openid, event) {
  const now = Date.now()
  const runId = typeof event.runId === 'string' ? event.runId : ''
  if (!runId) return { accepted: false, reason: 'missing_run_id' }

  const run = store.runs[runId]
  if (!run || run.openid !== openid) return { accepted: false, reason: 'invalid_run' }

  const eventGameMode = event.gameMode === 'endless' ? 'endless' : 'race'
  const gameMode = run.gameMode === 'endless' || run.gameMode === 'race' ? run.gameMode : eventGameMode
  const elapsedMs = gameMode === 'endless'
    ? numberInRange(event.elapsedMs, 0, MAX_ENDLESS_MS, 0)
    : numberInRange(event.elapsedMs, 0, MAX_RUN_MS, MAX_RUN_MS)
  const distance = numberInRange(event.distance, 0, MAX_ENDLESS_DISTANCE, 0)
  const bestDistance = numberInRange(event.bestDistance, 0, MAX_ENDLESS_DISTANCE, distance)
  const stageReached = numberInRange(event.stageReached, 1, 3, 1)
  const reviveUsed = numberInRange(event.reviveUsed, 0, MAX_REVIVE_USED, 0)
  const finished = gameMode === 'endless' ? distance > 0 : Boolean(event.finished)
  const result = typeof event.result === 'string' ? event.result : finished ? 'win' : 'crash'
  const vehicle = run.vehicle || { vehicleId: 'wuling', vehicleTier: 1, speedMultiplier: 1, colorId: 'cyan' }
  const minAllowedMs = dynamicMinAllowedMs(vehicle.speedMultiplier)
  const maxEndlessDistance = (elapsedMs / 1000) * STAGE_DIFFICULTY[2].maxBoostSpeed * Number(vehicle.speedMultiplier || 1) * 1.8 + 5000

  const suspicious =
    (gameMode === 'race' && finished && elapsedMs < minAllowedMs) ||
    (gameMode === 'race' && elapsedMs > MAX_RUN_MS + 1000) ||
    (gameMode === 'endless' && (elapsedMs <= 0 || distance <= 0 || distance > maxEndlessDistance)) ||
    stageReached < 1 ||
    stageReached > 3 ||
    reviveUsed < 0 ||
    reviveUsed > MAX_REVIVE_USED

  const score = {
    gameMode,
    bestTimeMs: gameMode === 'endless' ? elapsedMs : finished ? elapsedMs : MAX_RUN_MS,
    elapsedMs,
    distance,
    bestDistance,
    stageReached,
    finished,
    reviveUsed,
    rankScoreMs: gameMode === 'endless'
      ? -distance
      : finished
        ? elapsedMs + reviveUsed * REVIVE_PENALTY_MS
        : MAX_RUN_MS + (3 - stageReached) * 60000 + reviveUsed * REVIVE_PENALTY_MS,
  }

  Object.assign(run, {
    status: suspicious ? 'rejected' : 'finished',
    gameMode,
    result,
    elapsedMs,
    distance,
    bestDistance,
    stageReached,
    finished,
    reviveUsed,
    suspicious,
    minAllowedMs,
    maxEndlessDistance,
    vehicle,
    submittedAt: now,
    updatedAt: now,
  })

  if (suspicious) {
    saveDb()
    return { accepted: false, reason: 'suspicious_score', suspicious: true }
  }

  const player = upsertPlayerBest(store, openid, score, now)
  const runReward = grantRunReward(store, player, openid, runId, score, now)
  saveDb()
  return { accepted: true, suspicious: false, runReward }
}

function claimDailyCheckIn(store, openid) {
  const now = Date.now()
  const today = dateKey(now)
  const yesterday = dateKey(now - 24 * 60 * 60 * 1000)
  const uniqueKey = `checkin:${openid}:${today}`
  const player = ensurePlayer(store, openid, now)

  if (player.lastCheckInDateKey === today || store.coinLedger.some((item) => item.uniqueKey === uniqueKey)) {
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
  player.coinBalance = balanceAfter
  player.lastCheckInDateKey = today
  player.checkInStreak = nextStreak
  player.updatedAt = now

  store.coinLedger.push({
    openid,
    type: 'daily_check_in',
    amount,
    balanceAfter,
    uniqueKey,
    dateKey: today,
    createdAt: now,
  })

  saveDb()
  return {
    accepted: true,
    amount,
    coinBalance: balanceAfter,
    checkInStreak: nextStreak,
  }
}

function purchaseVehicle(store, openid, event) {
  const now = Date.now()
  const vehicleId = typeof event.vehicleId === 'string' ? event.vehicleId : ''
  const vehicle = VEHICLE_BRANDS.find((item) => item.id === vehicleId)
  const player = ensurePlayer(store, openid, now)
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
  if (store.coinLedger.some((item) => item.uniqueKey === uniqueKey)) {
    return {
      accepted: false,
      coinBalance,
      ownedVehicleIds,
      reason: 'already_owned',
    }
  }

  const nextOwnedVehicleIds = [...ownedVehicleIds, vehicle.id]
  const balanceAfter = coinBalance - vehicle.unlockCost
  player.coinBalance = balanceAfter
  player.ownedVehicleIds = nextOwnedVehicleIds
  player.equippedVehicleId = ownedVehicleIds.includes(player.equippedVehicleId) ? player.equippedVehicleId : 'wuling'
  player.updatedAt = now

  store.coinLedger.push({
    openid,
    type: 'vehicle_purchase',
    amount: -vehicle.unlockCost,
    balanceAfter,
    uniqueKey,
    refId: vehicle.id,
    createdAt: now,
  })

  saveDb()
  return {
    accepted: true,
    coinBalance: balanceAfter,
    ownedVehicleIds: nextOwnedVehicleIds,
  }
}

function equipVehicle(store, openid, event) {
  const now = Date.now()
  const player = ensurePlayer(store, openid, now)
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

  player.equippedVehicleId = vehicleId
  player.selectedColorId = colorId
  player.ownedVehicleIds = ownedVehicleIds
  player.updatedAt = now
  saveDb()

  return {
    accepted: true,
    equippedVehicleId: vehicleId,
    selectedColorId: colorId,
  }
}

const server = http.createServer((req, res) => {
  route(req, res).catch((error) => {
    const status = Number(error.status || 500)
    if (status >= 500) console.error(error)
    sendJson(res, status, {
      error: error.message || 'server_error',
    })
  })
})

server.listen(PORT, '0.0.0.0', () => {
  console.log(`car-minigame-server listening on ${PORT}`)
  if (!WECHAT_APP_SECRET) {
    console.warn('WECHAT_APP_SECRET is not configured; client-id auth fallback is enabled.')
  }
})

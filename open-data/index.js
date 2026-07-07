const SCORE_KEY = 'race_best_time'
const ENDLESS_SCORE_KEY = 'endless_best_distance'
const MAX_RUN_MS = 240000
const REVIVE_PENALTY_MS = 10000

const canvas = sharedCanvas
const ctx = canvas.getContext('2d')

let logicalWidth = 390
let logicalHeight = 844
let dpr = 1

function resize(message) {
  logicalWidth = Number(message.width) || 390
  logicalHeight = Number(message.height) || 844
  dpr = 1
  canvas.width = Math.floor(logicalWidth)
  canvas.height = Math.floor(logicalHeight)
  ctx.setTransform(1, 0, 0, 1, 0, 0)
}

function clear() {
  ctx.clearRect(0, 0, logicalWidth, logicalHeight)
}

function roundRect(x, y, width, height, radius) {
  const r = Math.min(radius, width / 2, height / 2)
  ctx.beginPath()
  ctx.moveTo(x + r, y)
  ctx.arcTo(x + width, y, x + width, y + height, r)
  ctx.arcTo(x + width, y + height, x, y + height, r)
  ctx.arcTo(x, y + height, x, y, r)
  ctx.arcTo(x, y, x + width, y, r)
  ctx.closePath()
}

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value))
}

function ellipsisText(text, maxChars) {
  const value = String(text || '')
  return value.length > maxChars ? `${value.slice(0, Math.max(1, maxChars - 1))}…` : value
}

function wrapText(text, maxWidth) {
  const chars = Array.from(String(text || ''))
  const lines = []
  let current = ''

  chars.forEach((char) => {
    const next = `${current}${char}`
    if (current && ctx.measureText(next).width > maxWidth) {
      lines.push(current)
      current = char
      return
    }
    current = next
  })

  if (current) lines.push(current)
  return lines.length ? lines : ['']
}

function normalizeLines(message, maxWidth) {
  const source = Array.isArray(message) ? message : [message]
  const lines = []
  source.forEach((line) => {
    wrapText(line, maxWidth).forEach((wrappedLine) => lines.push(wrappedLine))
  })
  return lines
}

function drawShell(title) {
  clear()
  ctx.fillStyle = 'rgba(3, 9, 18, 0.82)'
  ctx.fillRect(0, 0, logicalWidth, logicalHeight)

  const panelWidth = Math.min(logicalWidth - 36, 356)
  const panelX = (logicalWidth - panelWidth) / 2
  const panelY = Math.max(38, logicalHeight * 0.08)
  const bottomReserve = clamp(logicalHeight * 0.13, 88, 124)
  const panelHeight = Math.max(260, Math.min(560, logicalHeight - panelY - bottomReserve))

  ctx.fillStyle = 'rgba(9, 18, 31, 0.94)'
  roundRect(panelX, panelY, panelWidth, panelHeight, 8)
  ctx.fill()
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.14)'
  ctx.stroke()

  ctx.fillStyle = '#f3fbff'
  ctx.textAlign = 'center'
  ctx.font = '900 26px sans-serif'
  ctx.fillText(title, logicalWidth / 2, panelY + 46)

  return { x: panelX, y: panelY, width: panelWidth, height: panelHeight }
}

function drawMessage(title, message) {
  const panel = drawShell(title)
  const maxTextWidth = panel.width - 52
  ctx.font = '700 15px sans-serif'
  const lines = normalizeLines(message, maxTextWidth)
  const startY = panel.y + 104 - Math.max(0, lines.length - 1) * 11

  ctx.fillStyle = '#a9bfd3'
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  lines.forEach((line, index) => {
    ctx.fillText(line, logicalWidth / 2, startY + index * 24)
  })

  ctx.textBaseline = 'alphabetic'
}

function parseScore(user, key) {
  const list = Array.isArray(user.KVDataList) ? user.KVDataList : []
  const kv = list.find((item) => item.key === key)
  if (!kv || typeof kv.value !== 'string') return null

  try {
    const value = JSON.parse(kv.value)
    return {
      nickname: user.nickname || user.nickName || '玩家',
      avatarUrl: user.avatarUrl || '',
      gameMode: value.gameMode === 'endless' || key === ENDLESS_SCORE_KEY ? 'endless' : 'race',
      bestTimeMs: Number(value.bestTimeMs || value.elapsedMs || MAX_RUN_MS),
      elapsedMs: Number(value.elapsedMs || value.bestTimeMs || MAX_RUN_MS),
      distance: Number(value.distance || value.bestDistance || 0),
      bestDistance: Number(value.bestDistance || value.distance || 0),
      reviveUsed: Number(value.reviveUsed || 0),
      rankScoreMs: Number(value.rankScoreMs || 0),
      stageReached: Number(value.stageReached || 1),
      finished: Boolean(value.finished),
      updatedAt: Number(value.updatedAt || 0),
    }
  } catch {
    return null
  }
}

function scoreRankMs(score) {
  if (score.gameMode === 'endless') return -Number(score.distance || score.bestDistance || 0)

  if (score.finished) {
    return score.rankScoreMs || score.elapsedMs + score.reviveUsed * REVIVE_PENALTY_MS
  }

  return MAX_RUN_MS + (3 - score.stageReached) * 60000 + score.reviveUsed * REVIVE_PENALTY_MS
}

function sortScores(a, b) {
  if (a.gameMode === 'endless' || b.gameMode === 'endless') {
    const distanceDiff = Number(b.distance || b.bestDistance || 0) - Number(a.distance || a.bestDistance || 0)
    if (distanceDiff !== 0) return distanceDiff
    return a.elapsedMs - b.elapsedMs
  }

  if (a.finished !== b.finished) return a.finished ? -1 : 1
  if (a.finished && b.finished) {
    const rankDiff = scoreRankMs(a) - scoreRankMs(b)
    if (rankDiff !== 0) return rankDiff
    return a.elapsedMs - b.elapsedMs
  }
  if (a.stageReached !== b.stageReached) return b.stageReached - a.stageReached
  return a.elapsedMs - b.elapsedMs
}

function formatTime(ms) {
  if (!Number.isFinite(ms)) return '--'
  return `${(ms / 1000).toFixed(2)}s`
}

function formatDistance(distance) {
  const meters = Math.max(0, Math.floor(Number(distance) || 0))
  return meters >= 1000 ? `${(meters / 1000).toFixed(2)}km` : `${meters}m`
}

function rankTitle(gameMode) {
  return gameMode === 'endless' ? '无尽好友排行榜' : '竞速好友排行榜'
}

function drawRankList(scores, gameMode) {
  const panel = drawShell(rankTitle(gameMode))
  const listX = panel.x + 18
  const headerY = panel.y + 82

  ctx.textAlign = 'left'
  ctx.font = '700 12px sans-serif'
  ctx.fillStyle = '#a9bfd3'
  ctx.fillText('名次', listX, headerY)
  ctx.fillText('玩家', listX + 54, headerY)
  ctx.textAlign = 'right'
  ctx.fillText('成绩', panel.x + panel.width - 18, headerY)

  const rowHeight = 42
  const rowGap = 8
  const rowTop = headerY + 18
  const rowBottom = panel.y + panel.height - 18
  const availableHeight = Math.max(rowHeight, rowBottom - rowTop)
  const visibleCount = Math.max(1, Math.min(10, Math.floor((availableHeight + rowGap) / (rowHeight + rowGap))))
  const visible = scores.slice(0, visibleCount)

  ctx.save()
  roundRect(panel.x + 8, rowTop - 6, panel.width - 16, availableHeight + 12, 8)
  ctx.clip()

  visible.forEach((score, index) => {
    const rowY = rowTop + index * (rowHeight + rowGap)

    ctx.fillStyle = index < 3 ? 'rgba(255, 217, 94, 0.14)' : 'rgba(255, 255, 255, 0.06)'
    roundRect(listX - 6, rowY, panel.width - 24, rowHeight, 8)
    ctx.fill()

    ctx.fillStyle = index === 0 ? '#ffd95e' : '#f3fbff'
    ctx.textAlign = 'left'
    ctx.font = '900 17px sans-serif'
    ctx.fillText(`#${index + 1}`, listX, rowY + 27)

    ctx.fillStyle = '#f3fbff'
    ctx.font = '700 15px sans-serif'
    const name = ellipsisText(score.nickname, logicalWidth < 360 ? 6 : 8)
    ctx.fillText(name, listX + 54, rowY + 26)

    ctx.textAlign = 'right'
    ctx.fillStyle = score.finished || score.gameMode === 'endless' ? '#53d86a' : '#a9bfd3'
    ctx.font = '800 14px sans-serif'
    const resultText = score.gameMode === 'endless'
      ? `${formatDistance(score.distance || score.bestDistance)} ${formatTime(score.elapsedMs)}`
      : score.finished
      ? `${formatTime(score.elapsedMs)} 复${score.reviveUsed}`
      : `阶段 ${score.stageReached}`
    ctx.fillText(resultText, panel.x + panel.width - 18, rowY + 26)
  })

  ctx.restore()

  if (visible.length === 0) {
    ctx.textAlign = 'center'
    ctx.fillStyle = '#a9bfd3'
    ctx.textBaseline = 'middle'
    ctx.font = '600 15px sans-serif'
    normalizeLines('还没有好友成绩，先跑一局吧。', panel.width - 52).forEach((line, index) => {
      ctx.fillText(line, logicalWidth / 2, panel.y + 132 + index * 24)
    })
    ctx.textBaseline = 'alphabetic'
  }
}

function renderFriendRank(message) {
  resize(message)
  const gameMode = message.gameMode === 'endless' ? 'endless' : 'race'
  const baseKey = gameMode === 'endless' ? ENDLESS_SCORE_KEY : SCORE_KEY
  const key = typeof message.key === 'string' ? message.key : baseKey
  const title = rankTitle(gameMode)

  if (!key || !wx.getFriendCloudStorage) {
    drawMessage(title, ['好友榜暂不可用', '请稍后再试。'])
    return
  }

  drawMessage(title, '正在加载好友成绩...')

  wx.getFriendCloudStorage({
    keyList: [key],
    success(res) {
      const data = Array.isArray(res.data) ? res.data : []
      const scores = data
        .map((user) => parseScore(user, key))
        .filter(Boolean)
        .sort(sortScores)
      drawRankList(scores, gameMode)
    },
    fail() {
      drawMessage(title, ['好友成绩读取失败', '请稍后再试。'])
    },
  })
}

wx.onMessage((message) => {
  if (!message || typeof message.type !== 'string') return

  if (message.type === 'clear') {
    clear()
    return
  }

  if (message.type === 'renderFriendRank') {
    renderFriendRank(message)
  }
})

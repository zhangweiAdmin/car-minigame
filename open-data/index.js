const SCORE_KEY = 'race_best_time'
const ENDLESS_SCORE_KEY = 'endless_best_distance'
const MAX_RUN_MS = 240000
const REVIVE_PENALTY_MS = 10000

const canvas = sharedCanvas
const ctx = canvas.getContext('2d')
const avatarCache = new Map()

let logicalWidth = 390
let logicalHeight = 844
let dpr = 1
let lastRankRender = null

function resize(message) {
  logicalWidth = Number(message.width) || 390
  logicalHeight = Number(message.height) || 844
  dpr = 1
  canvas.width = Math.floor(logicalWidth)
  canvas.height = Math.floor(logicalHeight)
  ctx.setTransform(1, 0, 0, 1, 0, 0)
  ctx.imageSmoothingEnabled = true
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

function font(weight, size) {
  return `${weight} ${size}px "PingFang SC", "Noto Sans SC", "Helvetica Neue", Arial, sans-serif`
}

function sharpText(text, x, y, strokeWidth) {
  const drawX = Math.round(x)
  const drawY = Math.round(y)
  if (strokeWidth > 0) {
    ctx.save()
    ctx.lineJoin = 'round'
    ctx.lineWidth = strokeWidth
    ctx.strokeStyle = 'rgba(3, 9, 18, 0.86)'
    ctx.strokeText(text, drawX, drawY)
    ctx.restore()
  }
  ctx.fillText(text, drawX, drawY)
}

function ellipsisText(text, maxChars) {
  const value = String(text || '')
  return value.length > maxChars ? `${value.slice(0, Math.max(1, maxChars - 1))}…` : value
}

function fitText(text, maxWidth) {
  const value = String(text || '')
  if (ctx.measureText(value).width <= maxWidth) return value

  let fitted = value
  while (fitted.length > 1 && ctx.measureText(`${fitted}…`).width > maxWidth) {
    fitted = fitted.slice(0, -1)
  }
  return `${fitted || value.slice(0, 1)}…`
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

function readRankLayout(message) {
  const layout = message && typeof message.layout === 'object' ? message.layout : null
  const contentTop = Number(layout && layout.contentTop)
  const contentBottom = Number(layout && layout.contentBottom)
  const hideTitle = Boolean(layout && layout.hideTitle)
  const hasContentArea = Number.isFinite(contentTop) && Number.isFinite(contentBottom) && contentBottom > contentTop

  if (hasContentArea) {
    const safeContentTop = clamp(contentTop, 24, logicalHeight - 120)
    return {
      contentTop: safeContentTop,
      contentBottom: clamp(contentBottom, safeContentTop + 140, logicalHeight - 24),
      hideTitle,
      externalChrome: true,
    }
  }

  const panelY = Math.max(38, logicalHeight * 0.08)
  const bottomReserve = clamp(logicalHeight * 0.13, 88, 124)
  return {
    contentTop: panelY,
    contentBottom: Math.max(panelY + 260, Math.min(panelY + 560, logicalHeight - bottomReserve)),
    hideTitle: false,
    externalChrome: false,
  }
}

function drawShell(title, message) {
  clear()
  const layout = readRankLayout(message)

  if (!layout.externalChrome) {
    ctx.fillStyle = 'rgba(3, 9, 18, 0.82)'
    ctx.fillRect(0, 0, logicalWidth, logicalHeight)
  }

  const panelWidth = Math.min(logicalWidth - 36, 356)
  const panelX = (logicalWidth - panelWidth) / 2
  const panelY = layout.contentTop
  const panelHeight = Math.max(160, layout.contentBottom - layout.contentTop)

  ctx.fillStyle = 'rgba(9, 18, 31, 0.94)'
  roundRect(panelX, panelY, panelWidth, panelHeight, 8)
  ctx.fill()
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.14)'
  ctx.stroke()

  if (!layout.hideTitle) {
	    ctx.fillStyle = '#f3fbff'
	    ctx.textAlign = 'center'
	    ctx.font = font(900, 26)
	    sharpText(title, logicalWidth / 2, panelY + 46, 3)
	  }

  return { x: panelX, y: panelY, width: panelWidth, height: panelHeight, hideTitle: layout.hideTitle }
}

function drawMessage(title, message, sourceMessage) {
  const panel = drawShell(title, sourceMessage)
  const maxTextWidth = panel.width - 52
  ctx.font = font(700, 16)
  const lines = normalizeLines(message, maxTextWidth)
  const centerY = panel.y + panel.height / 2
  const titleOffset = panel.hideTitle ? 0 : 30
  const startY = centerY + titleOffset - Math.max(0, lines.length - 1) * 11

  ctx.fillStyle = '#a9bfd3'
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  lines.forEach((line, index) => {
    sharpText(line, logicalWidth / 2, startY + index * 24, 2)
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
      playerTag: typeof value.playerTag === 'string' ? value.playerTag : '',
      isSelf: Boolean(user.isSelf),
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

function rankTitle(gameMode, scope) {
  const prefix = gameMode === 'endless' ? '无尽' : '竞速'
  return `${prefix}${scope === 'group' ? '群排行榜' : '好友排行榜'}`
}

function isSelfScore(score, playerTag) {
  return Boolean(score.isSelf || (playerTag && score.playerTag && score.playerTag === playerTag))
}

function avatarImage(url) {
  if (!url) return null
  const cached = avatarCache.get(url)
  if (cached && cached.loaded) return cached.image
  if (cached) return null

  const image = typeof wx.createImage === 'function' ? wx.createImage() : null
  if (!image) return null

  avatarCache.set(url, { image, loaded: false, failed: false })
  image.onload = () => {
    const next = avatarCache.get(url)
    if (next) next.loaded = true
    if (lastRankRender) drawRankList(lastRankRender.scores, lastRankRender.gameMode, lastRankRender.scope, lastRankRender.message)
  }
  image.onerror = () => {
    const next = avatarCache.get(url)
    if (next) next.failed = true
  }
  image.src = url
  return null
}

function drawAvatar(score, x, y, size) {
  const image = avatarImage(score.avatarUrl)

  ctx.save()
  ctx.beginPath()
  ctx.arc(x + size / 2, y + size / 2, size / 2, 0, Math.PI * 2)
  ctx.clip()

  if (image) {
    ctx.drawImage(image, x, y, size, size)
  } else {
    ctx.fillStyle = '#1f9cf0'
    ctx.fillRect(x, y, size, size)
    ctx.fillStyle = '#f3fbff'
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.font = font(800, Math.max(14, size * 0.46))
    sharpText(String(score.nickname || '玩').slice(0, 1), x + size / 2, y + size / 2 + 1, 2)
    ctx.textBaseline = 'alphabetic'
  }

  ctx.restore()
}

function scoreMainText(score) {
  if (score.gameMode === 'endless') return formatDistance(score.distance || score.bestDistance)
  if (score.finished) return formatTime(score.elapsedMs)
  return `阶段 ${score.stageReached}`
}

function scoreSubText(score) {
  if (score.gameMode === 'endless') return `坚持 ${formatTime(score.elapsedMs)}`
  if (score.finished) return Number(score.reviveUsed || 0) > 0 ? `复活 ${score.reviveUsed} 次` : '无复活'
  return '尚未冲线'
}

function rankGapText(scores, index, score) {
  if (index <= 0) return '当前榜首'
  const previous = scores[index - 1]
  if (!previous) return ''

  if (score.gameMode === 'endless') {
    const gap = Number(previous.distance || previous.bestDistance || 0) - Number(score.distance || score.bestDistance || 0)
    return gap > 0 ? `距上一名 ${formatDistance(gap)}` : '与上一名并列'
  }

  if (score.finished && previous.finished) {
    const gap = scoreRankMs(score) - scoreRankMs(previous)
    return gap > 0 ? `距上一名 ${formatTime(gap)}` : '与上一名并列'
  }

  if (!score.finished && previous.stageReached > score.stageReached) {
    return `再冲到阶段 ${previous.stageReached}`
  }

  return `追赶 #${index}`
}

function drawRankRow(score, rankIndex, rowY, panel, options) {
  const rowHeight = options.rowHeight
  const rowX = panel.x + 10
  const rowW = panel.width - 20
  const isTopThree = rankIndex < 3
  const isSelf = Boolean(options.isSelf)

  ctx.fillStyle = isSelf
    ? 'rgba(83, 216, 106, 0.20)'
    : isTopThree
    ? 'rgba(255, 217, 94, 0.14)'
    : 'rgba(255, 255, 255, 0.06)'
  roundRect(rowX, rowY, rowW, rowHeight, 8)
  ctx.fill()
  ctx.strokeStyle = isSelf ? 'rgba(83, 216, 106, 0.82)' : 'rgba(255, 255, 255, 0.08)'
  ctx.lineWidth = isSelf ? 1.6 : 1
  ctx.stroke()

  const rankColor = rankIndex === 0 ? '#ffd95e' : isSelf ? '#53d86a' : '#f3fbff'
  ctx.fillStyle = rankColor
  ctx.textAlign = 'left'
  ctx.font = font(900, options.compact ? 15 : 16)
  sharpText(`#${rankIndex + 1}`, rowX + 9, rowY + (options.compact ? 28 : 30), 2)

  const avatarSize = options.compact ? 26 : 28
  const avatarX = rowX + 48
  const avatarY = rowY + (rowHeight - avatarSize) / 2
  drawAvatar(score, avatarX, avatarY, avatarSize)

  const resultX = rowX + rowW - 10
  const nameX = avatarX + avatarSize + 9
  const resultColumnW = score.gameMode === 'endless' ? 86 : 74
  const nameMaxW = Math.max(62, resultX - resultColumnW - nameX - 10)
  ctx.fillStyle = '#f3fbff'
  ctx.font = font(800, options.compact ? 13 : 14)
  ctx.textAlign = 'left'
  const name = fitText(`${score.nickname || '玩家'}${isSelf ? ' · 我' : ''}`, nameMaxW)
  sharpText(name, nameX, rowY + (options.compact ? 19 : 21), 2)
  ctx.fillStyle = isSelf ? '#b8ffc2' : '#b8c7d5'
  ctx.font = font(600, 11)
  sharpText(options.subtitle || scoreSubText(score), nameX, rowY + (options.compact ? 35 : 38), 1.4)

  ctx.textAlign = 'right'
  ctx.fillStyle = score.finished || score.gameMode === 'endless' ? '#53d86a' : '#a9bfd3'
  ctx.font = font(900, options.compact ? 14 : 15)
  sharpText(scoreMainText(score), resultX, rowY + (options.compact ? 20 : 22), 2)
  ctx.fillStyle = '#b8c7d5'
  ctx.font = font(600, 11)
  sharpText(scoreSubText(score), resultX, rowY + (options.compact ? 36 : 39), 1.4)
}

function drawRankList(scores, gameMode, scope, message) {
  lastRankRender = { scores, gameMode, scope, message }
  const playerTag = message && typeof message.playerTag === 'string' ? message.playerTag : ''
  const panel = drawShell(rankTitle(gameMode, scope), message)
  const listX = panel.x + 18
  const headerY = panel.y + (panel.hideTitle ? 28 : 82)

  ctx.textAlign = 'left'
  ctx.font = font(800, 13)
  ctx.fillStyle = '#a9bfd3'
  sharpText('名次', listX, headerY, 1.4)
  sharpText('玩家', listX + 78, headerY, 1.4)
  ctx.textAlign = 'right'
  sharpText('成绩', panel.x + panel.width - 18, headerY, 1.4)

  const rowHeight = logicalHeight < 700 ? 44 : 48
  const rowGap = logicalHeight < 700 ? 6 : 7
  const selfIndex = scores.findIndex((score) => isSelfScore(score, playerTag))
  const rowTop = headerY + 14
  const fullRowBottom = panel.y + panel.height - 16
  const fullAvailableHeight = Math.max(rowHeight, fullRowBottom - rowTop)
  const fullVisibleCount = Math.max(1, Math.min(10, Math.floor((fullAvailableHeight + rowGap) / (rowHeight + rowGap))))
  const stickySelf = fullAvailableHeight >= rowHeight * 5.5 && selfIndex >= fullVisibleCount ? scores[selfIndex] : null
  const stickyReserve = stickySelf ? rowHeight + 16 : 0
  const rowBottom = fullRowBottom - stickyReserve
  const availableHeight = Math.max(rowHeight, rowBottom - rowTop)
  const visibleCount = Math.max(1, Math.min(10, Math.floor((availableHeight + rowGap) / (rowHeight + rowGap))))
  const visible = scores.slice(0, stickySelf ? visibleCount : Math.max(visibleCount, selfIndex + 1))

  ctx.save()
  roundRect(panel.x + 8, rowTop - 5, panel.width - 16, availableHeight + 10, 8)
  ctx.clip()

  visible.forEach((score, index) => {
    const rowY = rowTop + index * (rowHeight + rowGap)
    drawRankRow(score, index, rowY, panel, {
      rowHeight,
      compact: logicalHeight < 700,
      isSelf: isSelfScore(score, playerTag),
    })
  })

  ctx.restore()

  if (stickySelf) {
    const stickyY = panel.y + panel.height - rowHeight - 12
    ctx.fillStyle = 'rgba(255, 255, 255, 0.12)'
    ctx.fillRect(panel.x + 16, stickyY - 9, panel.width - 32, 1)
    drawRankRow(stickySelf, selfIndex, stickyY, panel, {
      rowHeight,
      compact: logicalHeight < 700,
      isSelf: true,
      subtitle: rankGapText(scores, selfIndex, stickySelf),
    })
  }

  if (visible.length === 0) {
    ctx.textAlign = 'center'
    ctx.fillStyle = '#a9bfd3'
    ctx.textBaseline = 'middle'
    ctx.font = font(600, 16)
    const emptyText = scope === 'group' ? '群里还没有成绩，先跑一局吧。' : '还没有好友成绩，先跑一局吧。'
    normalizeLines(emptyText, panel.width - 52).forEach((line, index) => {
      sharpText(line, logicalWidth / 2, panel.y + panel.height / 2 + index * 24, 2)
    })
    ctx.textBaseline = 'alphabetic'
  }
}

function renderFriendRank(message) {
  resize(message)
  const gameMode = message.gameMode === 'endless' ? 'endless' : 'race'
  const baseKey = gameMode === 'endless' ? ENDLESS_SCORE_KEY : SCORE_KEY
  const key = typeof message.key === 'string' ? message.key : baseKey
  const title = rankTitle(gameMode, 'friend')

  if (!key || !wx.getFriendCloudStorage) {
    drawMessage(title, ['好友榜暂不可用', '请稍后再试。'], message)
    return
  }

  drawMessage(title, '正在加载好友成绩...', message)

  wx.getFriendCloudStorage({
    keyList: [key],
    success(res) {
      const data = Array.isArray(res.data) ? res.data : []
      const scores = data
        .map((user) => parseScore(user, key))
        .filter(Boolean)
        .sort(sortScores)
      drawRankList(scores, gameMode, 'friend', message)
    },
    fail() {
      drawMessage(title, ['好友成绩读取失败', '请稍后再试。'], message)
    },
  })
}

function renderGroupRank(message) {
  resize(message)
  const gameMode = message.gameMode === 'endless' ? 'endless' : 'race'
  const baseKey = gameMode === 'endless' ? ENDLESS_SCORE_KEY : SCORE_KEY
  const key = typeof message.key === 'string' ? message.key : baseKey
  const title = rankTitle(gameMode, 'group')
  const shareTicket = typeof message.shareTicket === 'string' ? message.shareTicket : ''
  const groupid = typeof message.groupid === 'string' ? message.groupid : ''

  if (!key || !wx.getGroupCloudStorage) {
    drawMessage(title, ['群榜暂不可用', '请稍后再试。'], message)
    return
  }

  if (!shareTicket && !groupid) {
    drawMessage(title, ['发群挑战今日榜', '从群卡片进入即可查看群榜。'], message)
    return
  }

  drawMessage(title, '正在加载群成绩...', message)

  const options = {
    keyList: [key],
    success(res) {
      const data = Array.isArray(res.data) ? res.data : []
      const scores = data
        .map((user) => parseScore(user, key))
        .filter(Boolean)
        .sort(sortScores)
      drawRankList(scores, gameMode, 'group', message)
    },
    fail() {
      drawMessage(title, ['群成绩读取失败', '请从群卡片重新进入。'], message)
    },
  }

  if (groupid) options.groupid = groupid
  else options.shareTicket = shareTicket
  wx.getGroupCloudStorage(options)
}

wx.onMessage((message) => {
  if (!message || typeof message.type !== 'string') return

  if (message.type === 'clear') {
    lastRankRender = null
    clear()
    return
  }

  if (message.type === 'renderFriendRank') {
    renderFriendRank(message)
    return
  }

  if (message.type === 'renderGroupRank') {
    renderGroupRank(message)
  }
})

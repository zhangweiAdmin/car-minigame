const SCORE_KEY = 'race_best_time'
const MAX_RUN_MS = 240000

const canvas = sharedCanvas
const ctx = canvas.getContext('2d')

let logicalWidth = 390
let logicalHeight = 844
let dpr = 1

function resize(message) {
  logicalWidth = Number(message.width) || 390
  logicalHeight = Number(message.height) || 844
  dpr = Number(message.dpr) || 1
  canvas.width = Math.floor(logicalWidth * dpr)
  canvas.height = Math.floor(logicalHeight * dpr)
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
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

function drawShell(title) {
  clear()
  ctx.fillStyle = 'rgba(3, 9, 18, 0.82)'
  ctx.fillRect(0, 0, logicalWidth, logicalHeight)

  const panelWidth = Math.min(logicalWidth - 36, 356)
  const panelX = (logicalWidth - panelWidth) / 2
  const panelY = Math.max(46, logicalHeight * 0.1)
  const panelHeight = Math.min(560, logicalHeight - panelY - 124)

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
  ctx.fillStyle = '#a9bfd3'
  ctx.textAlign = 'center'
  ctx.font = '600 15px sans-serif'
  ctx.fillText(message, logicalWidth / 2, panel.y + 100)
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
      bestTimeMs: Number(value.bestTimeMs || value.elapsedMs || MAX_RUN_MS),
      elapsedMs: Number(value.elapsedMs || value.bestTimeMs || MAX_RUN_MS),
      stageReached: Number(value.stageReached || 1),
      finished: Boolean(value.finished),
      updatedAt: Number(value.updatedAt || 0),
    }
  } catch {
    return null
  }
}

function sortScores(a, b) {
  if (a.finished !== b.finished) return a.finished ? -1 : 1
  if (a.finished && b.finished) return a.bestTimeMs - b.bestTimeMs
  if (a.stageReached !== b.stageReached) return b.stageReached - a.stageReached
  return a.elapsedMs - b.elapsedMs
}

function formatTime(ms) {
  if (!Number.isFinite(ms)) return '--'
  return `${(ms / 1000).toFixed(2)}s`
}

function drawRankList(scores) {
  const panel = drawShell('群排行榜')
  const listX = panel.x + 18
  let y = panel.y + 82

  ctx.textAlign = 'left'
  ctx.font = '700 12px sans-serif'
  ctx.fillStyle = '#a9bfd3'
  ctx.fillText('名次', listX, y)
  ctx.fillText('玩家', listX + 54, y)
  ctx.textAlign = 'right'
  ctx.fillText('成绩', panel.x + panel.width - 18, y)

  y += 18
  const visible = scores.slice(0, 10)

  visible.forEach((score, index) => {
    const rowHeight = 42
    const rowY = y + index * (rowHeight + 8)

    ctx.fillStyle = index < 3 ? 'rgba(255, 217, 94, 0.14)' : 'rgba(255, 255, 255, 0.06)'
    roundRect(listX - 6, rowY, panel.width - 24, rowHeight, 8)
    ctx.fill()

    ctx.fillStyle = index === 0 ? '#ffd95e' : '#f3fbff'
    ctx.textAlign = 'left'
    ctx.font = '900 17px sans-serif'
    ctx.fillText(`#${index + 1}`, listX, rowY + 27)

    ctx.fillStyle = '#f3fbff'
    ctx.font = '700 15px sans-serif'
    const name = String(score.nickname).slice(0, 8)
    ctx.fillText(name, listX + 54, rowY + 26)

    ctx.textAlign = 'right'
    ctx.fillStyle = score.finished ? '#53d86a' : '#a9bfd3'
    ctx.font = '800 14px sans-serif'
    ctx.fillText(score.finished ? formatTime(score.bestTimeMs) : `阶段 ${score.stageReached}`, panel.x + panel.width - 18, rowY + 26)
  })

  if (visible.length === 0) {
    ctx.textAlign = 'center'
    ctx.fillStyle = '#a9bfd3'
    ctx.font = '600 15px sans-serif'
    ctx.fillText('群里还没有成绩，先跑一局吧。', logicalWidth / 2, panel.y + 132)
  }
}

function renderGroupRank(message) {
  resize(message)
  const key = typeof message.key === 'string' ? message.key : SCORE_KEY
  const shareTicket = typeof message.shareTicket === 'string' ? message.shareTicket : undefined
  const groupid = typeof message.groupid === 'string' ? message.groupid : undefined

  if (!shareTicket && !groupid) {
    drawMessage('群排行榜', '请从微信群分享卡片进入后查看群榜。')
    return
  }

  drawMessage('群排行榜', '正在加载群成绩...')

  wx.getGroupCloudStorage({
    shareTicket,
    groupid,
    keyList: [key],
    success(res) {
      const data = Array.isArray(res.data) ? res.data : []
      const scores = data
        .map((user) => parseScore(user, key))
        .filter(Boolean)
        .sort(sortScores)
      drawRankList(scores)
    },
    fail() {
      drawMessage('群排行榜', '群成绩读取失败，请稍后再试。')
    },
  })
}

wx.onMessage((message) => {
  if (!message || typeof message.type !== 'string') return

  if (message.type === 'clear') {
    clear()
    return
  }

  if (message.type === 'renderGroupRank') {
    renderGroupRank(message)
  }
})

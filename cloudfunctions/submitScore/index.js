const cloud = require('wx-server-sdk')
const MAX_RUN_MS = 240000

cloud.init({
  env: cloud.DYNAMIC_CURRENT_ENV,
})

function numberInRange(value, min, max, fallback) {
  const num = Number(value)
  if (!Number.isFinite(num)) return fallback
  return Math.max(min, Math.min(max, num))
}

function shouldReplaceScore(oldScore, nextScore) {
  if (!oldScore) return true
  if (nextScore.finished && !oldScore.finished) return true
  if (!nextScore.finished && oldScore.finished) return false
  if (nextScore.finished && oldScore.finished) return nextScore.bestTimeMs < oldScore.bestTimeMs
  if (nextScore.stageReached !== oldScore.stageReached) return nextScore.stageReached > oldScore.stageReached
  return nextScore.bestTimeMs < oldScore.bestTimeMs
}

async function upsertPlayer(db, openid, nextScore, now) {
  const existing = await db.collection('players').where({ openid }).limit(1).get()
  const old = existing.data[0]
  const shouldUpdateBest = shouldReplaceScore(
    old
      ? {
          finished: Boolean(old.bestFinished),
          bestTimeMs: Number(old.bestTimeMs || MAX_RUN_MS),
          stageReached: Number(old.bestStageReached || 1),
        }
      : null,
    nextScore,
  )

  const data = {
    lastScoreAt: now,
    bestStageReached: Math.max(Number(old?.bestStageReached || 1), nextScore.stageReached),
  }

  if (shouldUpdateBest) {
    data.bestFinished = nextScore.finished
    data.bestTimeMs = nextScore.bestTimeMs
    data.bestStageReached = nextScore.stageReached
  }

  if (old) {
    await db.collection('players').doc(old._id).update({ data })
  } else {
    await db.collection('players').add({
      data: {
        openid,
        createdAt: now,
        lastLoginAt: now,
        ...data,
      },
    })
  }
}

async function upsertGroupScore(db, groupIdHash, openid, nextScore, now, runId) {
  if (!groupIdHash) return

  const existing = await db.collection('group_scores').where({ groupIdHash, openid }).limit(1).get()
  const old = existing.data[0]

  if (!shouldReplaceScore(old, nextScore)) return

  const data = {
    groupIdHash,
    openid,
    bestTimeMs: nextScore.bestTimeMs,
    stageReached: nextScore.stageReached,
    finished: nextScore.finished,
    reviveUsed: nextScore.reviveUsed,
    updatedAt: now,
    runId,
  }

  if (old) {
    await db.collection('group_scores').doc(old._id).update({ data })
  } else {
    await db.collection('group_scores').add({ data })
  }
}

exports.main = async (event = {}) => {
  const db = cloud.database()
  const wxContext = cloud.getWXContext()
  const openid = wxContext.OPENID
  const now = Date.now()

  const runId = typeof event.runId === 'string' ? event.runId : ''
  if (!runId) {
    return {
      accepted: false,
      reason: 'missing_run_id',
    }
  }

  const runResult = await db.collection('runs').doc(runId).get().catch(() => null)
  const run = runResult && runResult.data
  if (!run || run.openid !== openid) {
    return {
      accepted: false,
      reason: 'invalid_run',
    }
  }

  const elapsedMs = numberInRange(event.elapsedMs, 0, MAX_RUN_MS, MAX_RUN_MS)
  const stageReached = numberInRange(event.stageReached, 1, 3, 1)
  const reviveUsed = numberInRange(event.reviveUsed, 0, 3, 0)
  const finished = Boolean(event.finished)
  const result = typeof event.result === 'string' ? event.result : finished ? 'win' : 'crash'
  const groupIdHash = typeof event.groupIdHash === 'string' ? event.groupIdHash : ''

  const suspicious =
    (finished && elapsedMs < 90000) ||
    elapsedMs > MAX_RUN_MS + 1000 ||
    stageReached < 1 ||
    stageReached > 3 ||
    reviveUsed < 0 ||
    reviveUsed > 3

  const score = {
    bestTimeMs: finished ? elapsedMs : MAX_RUN_MS,
    stageReached,
    finished,
    reviveUsed,
  }

  await db.collection('runs').doc(runId).update({
    data: {
      status: suspicious ? 'rejected' : 'finished',
      result,
      elapsedMs,
      stageReached,
      finished,
      reviveUsed,
      groupIdHash: groupIdHash || null,
      suspicious,
      submittedAt: now,
      updatedAt: now,
    },
  })

  if (suspicious) {
    return {
      accepted: false,
      reason: 'suspicious_score',
      suspicious: true,
    }
  }

  await upsertPlayer(db, openid, score, now)
  await upsertGroupScore(db, groupIdHash, openid, score, now, runId)

  return {
    accepted: true,
    suspicious: false,
  }
}

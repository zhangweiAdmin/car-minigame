const cloud = require('wx-server-sdk')

cloud.init({
  env: cloud.DYNAMIC_CURRENT_ENV,
})

exports.main = async () => {
  const db = cloud.database()
  const wxContext = cloud.getWXContext()
  const openid = wxContext.OPENID
  const now = Date.now()

  const existing = await db.collection('players').where({ openid }).limit(1).get()

  if (existing.data.length > 0) {
    await db.collection('players').doc(existing.data[0]._id).update({
      data: {
        lastLoginAt: now,
        env: wxContext.ENV,
      },
    })
  } else {
    await db.collection('players').add({
      data: {
        openid,
        createdAt: now,
        lastLoginAt: now,
        env: wxContext.ENV,
        bestFinished: false,
        bestTimeMs: null,
        bestStageReached: 1,
      },
    })
  }

  return {
    openid,
    env: wxContext.ENV,
  }
}

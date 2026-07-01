const cloud = require('wx-server-sdk')
const crypto = require('crypto')

cloud.init({
  env: cloud.DYNAMIC_CURRENT_ENV,
})

exports.main = async (event = {}) => {
  const db = cloud.database()
  const wxContext = cloud.getWXContext()
  const openid = wxContext.OPENID
  const now = Date.now()
  const nonce = crypto.randomBytes(12).toString('hex')

  const created = await db.collection('runs').add({
    data: {
      openid,
      status: 'running',
      nonce,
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
  }
}

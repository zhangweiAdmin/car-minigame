const cloud = require('wx-server-sdk')
const crypto = require('crypto')

cloud.init({
  env: cloud.DYNAMIC_CURRENT_ENV,
})

function getOpenGid(groupData) {
  if (!groupData || typeof groupData !== 'object') return null
  return groupData.opengid || groupData.openGId || groupData.openGid || groupData.open_gid || null
}

function hashGroupId(appid, opengid) {
  return crypto.createHash('sha256').update(`${appid || 'wx'}:${opengid}`).digest('hex')
}

exports.main = async (event = {}) => {
  const db = cloud.database()
  const wxContext = cloud.getWXContext()
  const now = Date.now()
  const groupData = event.groupData

  if (groupData && groupData.errCode) {
    return {
      groupIdHash: null,
      reason: groupData.errMsg || 'cloud_id_error',
    }
  }

  const opengid = getOpenGid(groupData)
  if (!opengid) {
    return {
      groupIdHash: null,
      reason: 'no_group',
    }
  }

  const groupIdHash = hashGroupId(wxContext.APPID, opengid)
  const existing = await db.collection('group_sessions').where({ groupIdHash }).limit(1).get()

  if (existing.data.length > 0) {
    await db.collection('group_sessions').doc(existing.data[0]._id).update({
      data: {
        updatedAt: now,
        lastOpenid: wxContext.OPENID,
      },
    })
  } else {
    await db.collection('group_sessions').add({
      data: {
        groupIdHash,
        createdAt: now,
        updatedAt: now,
        lastOpenid: wxContext.OPENID,
      },
    })
  }

  return {
    groupIdHash,
  }
}

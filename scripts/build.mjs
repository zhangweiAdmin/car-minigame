import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { build } from 'esbuild'

function readEnvFile(path) {
  if (!existsSync(path)) return {}
  const env = {}
  const lines = readFileSync(path, 'utf8').split(/\r?\n/)

  for (const line of lines) {
    const trimmed = line.trim()
    if (!trimmed || trimmed.startsWith('#') || !trimmed.includes('=')) continue
    const index = trimmed.indexOf('=')
    const key = trimmed.slice(0, index).trim()
    let value = trimmed.slice(index + 1).trim()
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1)
    }
    env[key] = value
  }

  return env
}

function firstValue(env, keys) {
  for (const key of keys) {
    if (process.env[key]) return process.env[key]
    if (env[key]) return env[key]
  }
  return ''
}

function normalizeApiBaseUrl(env) {
  const explicit = firstValue(env, [
    'API_BASE_URL',
    'api_base_url',
    'GAME_SERVER_URL',
    'game_server_url',
    'apiUrl',
    'api_url',
  ])
  if (explicit) return explicit.replace(/\/+$/, '')

  const rawHost = firstValue(env, ['api_domain', 'API_DOMAIN', 'domain', 'DOMAIN', 'ip', 'IP'])
  if (!rawHost) return ''
  if (/^https?:\/\//i.test(rawHost)) return rawHost.replace(/\/+$/, '')

  const protocol = firstValue(env, ['api_protocol', 'API_PROTOCOL', 'protocol', 'PROTOCOL']) || 'http'
  const apiPort = firstValue(env, ['api_port', 'API_PORT', 'GAME_SERVER_PORT', 'game_server_port']) || '3100'
  const host = rawHost.replace(/\/+$/, '')
  const hasPort = /:\d+$/.test(host)
  return `${protocol}://${host}${hasPort || !apiPort ? '' : `:${apiPort}`}`
}

const env = {
  ...readEnvFile(resolve('.env')),
  ...readEnvFile(resolve('cloudfunctions/.env')),
  ...readEnvFile(resolve('server/.env')),
}
const apiBaseUrl = normalizeApiBaseUrl(env)
const rewardedVideoAdUnitId = firstValue(env, [
  'REWARDED_VIDEO_AD_UNIT_ID',
  'WECHAT_REWARDED_VIDEO_AD_UNIT_ID',
  'MINIGAME_REWARDED_VIDEO_AD_UNIT_ID',
  'AD_UNIT_ID',
])

await build({
  entryPoints: ['src/main.ts'],
  bundle: true,
  format: 'iife',
  target: 'es2018',
  outfile: 'game.js',
  legalComments: 'none',
  define: {
    __API_BASE_URL__: JSON.stringify(apiBaseUrl),
    __REWARDED_VIDEO_AD_UNIT_ID__: JSON.stringify(rewardedVideoAdUnitId),
  },
})

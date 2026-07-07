# Car Minigame Server

Self-hosted backend for the WeChat mini game. It replaces the previous
CloudBase function calls with HTTP endpoints.

## Environment

Create `server/.env` on the server:

```ini
GAME_SERVER_PORT=3100
WECHAT_APPID=your_minigame_appid
WECHAT_APP_SECRET=your_minigame_secret
GAME_SERVER_DATA_FILE=/opt/car-minigame-server/data/db.json
GAME_SERVER_DEFAULT_ENV=develop
```

If `WECHAT_APP_SECRET` is not configured, the server falls back to a
persistent client id so development can continue. Configure the WeChat
secret before production launch.

## Environment Isolation

The service uses one deployment and one data file, but separates data by the
WeChat runtime environment:

- `develop` for developer builds and local tooling
- `trial` for experience builds
- `release` for production

Clients send `X-Game-Env` and `envVersion` on login. Tokens are scoped to the
same environment, so a developer token cannot read or write production data.
If no environment is provided, the server defaults to `develop` to avoid
accidentally polluting production.

## Endpoints

- `GET /health`
- `POST /api/login`
- `GET /api/profile`
- `POST /api/runs/start`
- `POST /api/scores/submit`
- `POST /api/check-in`
- `POST /api/vehicles/purchase`
- `POST /api/vehicles/equip`

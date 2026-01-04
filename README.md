# Orbit Realtime (Vite + React + TS)

This repo ships a Vite frontend and a minimal Socket.IO signaling server used for voice, screen share, and shared music state. The server stores voice state in memory and is not a database.

## Env

Create `.env` from `.env.example` and set values:

- `VITE_BACKEND_MODE` - `mock` or `prod`
- `VITE_SIGNALING_URL` - URL to the signaling server (Socket.IO)
- `VITE_API_URL` - URL to REST API (defaults to signaling URL)
- `VITE_STUN_URLS` - comma-separated STUN URLs
- `VITE_TURN_URL`, `VITE_TURN_USER`, `VITE_TURN_PASS` - TURN config (required for real production)
- `CLIENT_ORIGIN` - allowed origin(s) for CORS on the server (comma-separated)
- `PORT` - signaling server port
- `USERS_FILE` - optional path for JSON persistence (e.g. `server/data/users.json`)
- `SERVERS_FILE` - optional path for server/channel persistence (e.g. `server/data/servers.json`)
- `MESSAGES_FILE` - optional path for channel messages (e.g. `server/data/messages.json`)
- `SHOP_STATE_FILE` - optional path for shop state (e.g. `server/data/shop.json`)

## Local dev

Frontend:

```
npm install
npm run dev
```

Backend (in another terminal):

```
cd server
npm install
npm run dev
```

Health check:

```
curl http://localhost:3001/health
```

## Production

- Set `VITE_BACKEND_MODE=prod` and point `VITE_SIGNALING_URL` to your signaling server URL.
- TURN is required for reliable cross-network WebRTC (use coturn or a managed TURN).
- Use HTTPS in production. TLS termination at Nginx is fine.

## Notes

- Accounts and friends are stored on the server in memory; set `USERS_FILE` to persist to disk.

## Docker

```
docker compose up --build
```

The frontend is served by Nginx and proxies `/socket.io/` to the backend. The Nginx config is in `nginx.conf`.

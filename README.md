# Orbit2

## DEV Stats

Enable dev stats in backend env:

```bash
DEV_STATS_ENABLED=true
DEV_ADMIN_TOKEN=dev-change-me
STATS_DB_FILE=/data/stats.sqlite
```

Frontend token (Vite):

```bash
VITE_DEV_ADMIN_TOKEN=dev-change-me
```

Example curl checks:

```bash
curl -H "x-dev-admin-token: dev-change-me" http://localhost:3001/api/dev/stats/now
curl -H "x-dev-admin-token: dev-change-me" "http://localhost:3001/api/dev/stats/daily?from=2024-01-01&to=2024-01-07"
curl -H "x-dev-admin-token: dev-change-me" http://localhost:3001/api/dev/stats/summary
```

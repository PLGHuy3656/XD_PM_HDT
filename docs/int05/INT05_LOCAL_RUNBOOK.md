# INT05 Local Stack — Runbook

Canonical entrypoint: `docker-compose.int05.yml` (repo root), Docker project `swiftletcare-int05-rebaseline`.
All commands run from the INT05 worktree root (`D:\Development\Projects\XD_PM_HDT_int05_local`).

## 1. One-time local configuration

1. `copy .env.int05.example .env.int05` and fill in local-only values. `.env.int05` is git-ignored — never commit it.
2. For an **existing** data volume, the Postgres role passwords in `.env.int05` must equal the values the volume
   was initialised with (they are only applied on a fresh volume by `infrastructure/postgres/01_init_all.sh`).
3. Put `external_attraction.mp3` and `internal_attraction.mp3` in a local folder and set `INT05_AUDIO_DIR`
   (redistribution rights are unconfirmed: the files stay out of Git and out of the image).

PowerShell helper used below:

```powershell
function dc { docker compose -p swiftletcare-int05-rebaseline --env-file .env.int05 -f docker-compose.int05.yml @args }
```

## 2. Start / status / stop

| Action | Command |
|---|---|
| Validate config | `dc config --quiet` |
| Start (build if needed) | `dc up -d --build` |
| Status | `dc ps` (13 services; `esp32-simulator` and `nifi` have no healthcheck) |
| Logs of one service | `dc logs --tail 100 notification-service` |
| Restart one service | `dc restart notification-service` |
| Rebuild one service | `dc up -d --build --no-deps gateway` |
| Stop (keep data) | `dc stop` |
| Remove containers, keep volumes | `dc down` |

**Never** use `down -v`, `docker volume prune` or `docker system prune --volumes`: they delete the INT05 data
(PostgreSQL 5 DBs, RabbitMQ, Redis, NiFi flows).

## 3. Endpoints (127.0.0.1 only)

Web `http://localhost:59080` · Gateway `http://localhost:59000` (Swagger `/docs`) · NiFi `https://localhost:59443/nifi`
(self-signed) · RabbitMQ UI `http://localhost:59672` · Postgres `127.0.0.1:59432` · MQTT `127.0.0.1:59883`.

## 4. NiFi flows (only on an empty NiFi volume)

Flows live in the `r3_nifi_*` volumes and survive restarts. To provision on a fresh NiFi volume:

```powershell
docker cp infrastructure/nifi/provision_int04_flows.py swiftletcare-int05-rebaseline-management-service-1:/tmp/provision.py
docker exec -e NIFI_API_URL=https://nifi:8443/nifi-api -e NIFI_USERNAME=<.env.int05> -e NIFI_PASSWORD=<.env.int05> `
  -e INTERNAL_SERVICE_TOKEN=<.env.int05> swiftletcare-int05-rebaseline-management-service-1 python /tmp/provision.py
```

## 5. Recovery

| Symptom | Action |
|---|---|
| A service is `unhealthy` | `dc logs --tail 200 <svc>`, then `dc restart <svc>` |
| Notification/AI lost RabbitMQ after a RabbitMQ restart | They reconnect automatically (5 s backoff); `docker exec swiftletcare-int05-rebaseline-rabbitmq-1 rabbitmqctl list_queues name consumers` must show 1 consumer on `swiftletcare.notifications` |
| No camera video after an ai-service restart | Camera sessions are in-memory: press **Start** again on `/owner/swiftlets` |
| Simulator left in MANUAL after a relay test | `dc restart esp32-simulator` (boots in AUTO) |
| NiFi UI login fails | Use `NIFI_USERNAME` / `NIFI_PASSWORD` from `.env.int05`; NiFi needs ~1–2 min after start |
| `required variable ... is missing` | A value is missing in `.env.int05` (compose fails fast by design) |
| `/audio/*.mp3` returns 404 | `INT05_AUDIO_DIR` does not point to the folder with both MP3s |

## 6. Notes

- Postgres init scripts run only when `rebaseline_pg_data` is empty. Schema changes on an existing volume are applied
  by service migrations or by re-running the idempotent `database/schema.sql` of the service.
- Ports bind to `127.0.0.1`. Other projects (`swiftletcare-int04-*`, `swiftletcare-int05-staging-*`) use other ports
  and volumes and are not touched by this stack.

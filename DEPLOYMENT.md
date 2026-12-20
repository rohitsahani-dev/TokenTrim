# Deployment Guide — TokenTrim (Cloud Run / Node 22 Container)

## Prerequisites

1. **Rotate any previously exposed key first:**
   If the old key that previously appeared in `.env.example` was ever valid in your Supabase project, **rotate `SUPABASE_SERVICE_ROLE_KEY` immediately** in Supabase Dashboard → Project Settings → API, and purge it from Git history if previously committed.
2. **Apply Database Migrations (in order) in Supabase SQL Editor:**
   - `supabase/schema.sql` (`public.leads`, `public.public_reports`)
   - `supabase/migrations/002_hybrid_usage_intelligence.sql` (workspaces, memberships, encrypted vault, sync runs mutex, usage/cost/balance buckets, multi-instance rate limits & atomic AI budget RPCs, strict RLS)
3. **Generate Secrets (store ONLY in Secret Manager — never commit):**
   - `TOKENTRIM_ENCRYPTION_KEY`: 32 random bytes base64-encoded (`openssl rand -base64 32`)
   - `TOKENTRIM_ENCRYPTION_KEY_VERSION`: e.g. `v1`
   - `INTERNAL_SYNC_SECRET`: 32+ random bytes (`openssl rand -hex 32`)

## Environment Variables Matrix

| Variable | Secret? | Build-Time / Runtime | Required |
|---|---|---|---|
| `NODE_ENV` | No | Runtime (`production`) | Yes |
| `PORT` | No | Runtime (`3000` or Cloud Run `$PORT`) | Yes |
| `SUPABASE_URL` | No | Runtime | Yes (prod) |
| `SUPABASE_SERVICE_ROLE_KEY` | **YES** | Runtime (Secret Manager) | Yes (prod) |
| `VITE_SUPABASE_URL` | No (public) | Build-time (`vite build`) | For workspace sign-in |
| `VITE_SUPABASE_ANON_KEY` | No (public anon) | Build-time (`vite build`) | For workspace sign-in |
| `GEMINI_API_KEY` | **YES** | Runtime (Secret Manager) | Optional (AI intake) |
| `AI_DAILY_BUDGET_USD` | No | Runtime (default `5.00`) | Optional |
| `TOKENTRIM_ENCRYPTION_KEY` | **YES** | Runtime (Secret Manager) | Required for saving provider keys |
| `TOKENTRIM_ENCRYPTION_KEY_VERSION` | No | Runtime (default `v1`) | Optional |
| `TOKENTRIM_PREVIOUS_ENCRYPTION_KEYS` | **YES** | Runtime (Secret Manager) | Only during key rotation |
| `INTERNAL_SYNC_SECRET` | **YES** | Runtime (Secret Manager) | For scheduled sync cron |
| `ALLOWED_ORIGINS` | No | Runtime (comma-separated exact origins) | Recommended |

## Container Build & Run

```bash
# Build image locally (pass public VITE_* args only — never server secrets!)
docker build \
  --build-arg VITE_SUPABASE_URL="https://YOUR_PROJECT.supabase.co" \
  --build-arg VITE_SUPABASE_ANON_KEY="YOUR_PUBLIC_ANON_KEY" \
  -t tokentrim:latest .

# Verify locally with env file (never commit .env)
docker run --rm -p 3000:3000 --env-file .env tokentrim:latest
```

## Health, Readiness & Graceful Shutdown

- **Liveness probe:** `GET /api/health` -> `200 OK`
- **Readiness probe:** `GET /api/ready` -> `200 OK` in production only when `storageMode === 'supabase'` and DB query succeeds (`503` otherwise)
- **Shutdown:** Sends `SIGTERM`; Express stops accepting connections and drains up to `10s` before exit.

## Scheduled Background Sync (Cloud Scheduler)

Configure a Cloud Scheduler HTTP `POST` job every 6 hours to:
- URL: `https://<your-cloud-run-url>/api/internal/sync-tick`
- Header: `Authorization: Bearer <INTERNAL_SYNC_SECRET>`

## Key Rotation Procedure

1. Generate a new 32-byte key (`v2`).
2. Move old `v1` key to `TOKENTRIM_PREVIOUS_ENCRYPTION_KEYS="v1:<OLD_BASE64>"`.
3. Set `TOKENTRIM_ENCRYPTION_KEY="<NEW_BASE64>"` and `TOKENTRIM_ENCRYPTION_KEY_VERSION="v2"`.
4. New connections use `v2` immediately; existing `v1` rows continue decrypting seamlessly and can be re-wrapped via `rewrapEnvelopeDek()` without exposing plaintext.

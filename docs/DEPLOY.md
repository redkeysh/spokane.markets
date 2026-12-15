# Production Deployment Guide

Step-by-step runbook for deploying Spokane Markets with Docker, Caddy, and GitHub Actions.

## Read This First

This guide is written for one production server and one domain.

- Recommended domain/host: `spokane.markets`
- Deploy path on server: `/opt/spokane.markets`
- Deploy user on server: `deploy`

### Command execution contexts

Every command in this guide is tagged with where to run it:

- **[LOCAL]** your laptop/workstation
- **[SERVER-ROOT]** server shell as `root` (or a sudo-capable admin user)
- **[SERVER-DEPLOY]** server shell as `deploy`
- **[GITHUB-UI]** GitHub website settings pages

If you run a command in the wrong place, deployment will fail.

## Architecture Summary

- App image: `ghcr.io/spknmh/spokane.markets:latest`
- Init image: `ghcr.io/spknmh/spokane.markets:init`
- CI flow: push to `main` -> lint/test -> build/push images labeled with the commit -> the server's `spokane-markets-autodeploy.timer` pulls and deploys them (section 4). CI never connects to the server.
- Runtime: `init` runs migrations and upload-dir prep, then exits; `web` starts after init succeeds
- **Caddy** is operated **outside this repo** at `/opt/caddy` on the server. It is a host-owned, host-versioned Compose project shared by every site on the box (markets, beer, umami, etc.). Markets CI deliberately does NOT touch Caddy. The markets `web` service joins the external `webapp` network with the alias `spokane-markets-web`; Caddy's standalone Caddyfile reverse-proxies to that alias.
- This repo's contract with Caddy is limited to: (a) attaching `web` to `webapp`, (b) declaring a unique alias on `webapp`, (c) communicating that alias to the Caddy operator. See `docker-compose.yml` for the alias declaration.

## 1) Choose and lock hostnames

Pick one SSH host value and use it consistently.

Recommended:

- `SERVER_HOST=spokane.markets`

You can use an internal hostname or IP instead, but then `SERVER_HOST_KEY` must match that exact value.

## 2) Server bootstrap

### 2.1 Install Docker

**Run on [SERVER-ROOT]:**

```bash
curl -fsSL https://get.docker.com | sh
sudo usermod -aG docker $USER
```

Log out/in once so your group membership refreshes.

### 2.2 Create deploy user and directories

**Run on [SERVER-ROOT]:**

```bash
sudo adduser --disabled-password --gecos "" deploy
sudo usermod -aG docker deploy
sudo install -d -m 700 -o deploy -g deploy /home/deploy/.ssh
sudo mkdir -p /opt/spokane.markets
sudo chown -R deploy:deploy /opt/spokane.markets
docker network create webapp || true
```

The external network **`webapp`** is shared by the app `web` container, the **`caddy/`** Compose stack, and other backends you attach (e.g. Umami) so Caddy can resolve `web`, `umami`, etc.

`--disabled-password` is expected and recommended. This user authenticates by SSH key only.

### 2.3 Clone repo

**Run on [SERVER-DEPLOY]:**

```bash
git clone https://github.com/spknmh/spokane.markets.git /opt/spokane.markets
cd /opt/spokane.markets
```

## 3) GHCR login on the server

The images on GHCR are private, so the server pulls them with a stored login.

**Run on [SERVER-ROOT]** with a PAT that has `read:packages` (see 7.1):

```bash
docker login ghcr.io -u <github-user>
```

The credential is stored in `/root/.docker/config.json` and is used by the auto-deploy timer. If the PAT expires, pulls fail and `journalctl -u spokane-markets-autodeploy` shows `denied`.

## 4) Auto-deploy timer

The server deploys itself. Every 5 minutes `spokane-markets-autodeploy.timer` runs [`deploy/spokane-markets-autodeploy`](../deploy/spokane-markets-autodeploy), which:

1. pulls `:latest` (web) and `:init` (migrations, cron);
2. waits until both images carry the same `org.opencontainers.image.revision` label, because CI pushes the web image minutes before the init image;
3. runs the migrations with `compose run --rm init` while the old `web` keeps serving;
4. swaps `web` and `cron` with `compose up -d --no-deps web cron` and waits up to 3 minutes for `web` to be healthy;
5. if `web` does not become healthy, puts the previous images back and marks the build failed, so it is not retried until a newer build is pushed;
6. keeps the last healthy images tagged `:rollback` and `:init-rollback`.

A build whose migrations fail is never swapped in: the old `web` keeps serving.

### 4.1 Install or update

**Run on [LOCAL]** from the repo root:

```bash
scp deploy/spokane-markets-autodeploy root@<server>:/usr/local/sbin/
scp deploy/spokane-markets-autodeploy.service deploy/spokane-markets-autodeploy.timer root@<server>:/etc/systemd/system/
```

**Run on [SERVER-ROOT]:**

```bash
chmod 755 /usr/local/sbin/spokane-markets-autodeploy
systemctl daemon-reload
systemctl enable --now spokane-markets-autodeploy.timer
```

### 4.2 Operate

**Run on [SERVER-ROOT]:**

```bash
journalctl -u spokane-markets-autodeploy -n 50            # what it did
systemctl list-timers spokane-markets-autodeploy.timer    # when it runs next
spokane-markets-autodeploy                                # check and deploy now
spokane-markets-autodeploy --force                        # retry a failed or rolled-back build, or an unhealthy web
spokane-markets-autodeploy --rollback                     # go back to the images live before the last deploy
systemctl disable --now spokane-markets-autodeploy.timer  # pause auto-deploys
```

A failed deploy leaves the unit failed (`systemctl --failed`) until a newer build deploys. After `--rollback`, the timer skips the build that was rolled back from until a newer one is pushed.

Do not deploy with a plain `docker compose ... up -d`: it recreates `web` before the migrations run, so a failed migration takes the site down. After every run the script points the local `:latest`/`:init` tags at the running images, so a plain `up -d` only restarts the current build.

## 5) Server runtime `.env.local`

**Run on [SERVER-DEPLOY]:**

```bash
cd /opt/spokane.markets
cp .env.example .env.local
nano .env.local
```

Required runtime values:

| Variable | Example |
|---|---|
| `DATABASE_URL` | `postgresql://postgres:YOUR_PASSWORD@db:5432/spokane_markets?schema=public` |
| `POSTGRES_PASSWORD` | strong password |
| `BETTER_AUTH_SECRET` | `openssl rand -base64 32` |
| `BETTER_AUTH_URL` | `https://spokane.markets` |
| `NEXT_PUBLIC_APP_URL` | `https://spokane.markets` |
| `NEXT_SERVER_ACTIONS_ENCRYPTION_KEY` | `openssl rand -base64 32` |

Important:

- `BETTER_AUTH_URL` and `NEXT_PUBLIC_APP_URL` should match.
- `NEXT_SERVER_ACTIONS_ENCRYPTION_KEY` must match the GitHub secret value used for CI builds.

## 6) Caddy and firewall

### 6.1 Caddyfile

**Run on [SERVER-DEPLOY]:**

- Set your email in `Caddyfile` (repo root; shared by the Caddy container).
- Ensure site domain blocks match your production domain.

### 6.2 Caddy Compose (isolated edge)

Caddy runs in its **own** Compose project under `caddy/` so you can restart or redeploy the app without stopping TLS or port 80/443.

**Run on [SERVER-DEPLOY]** (production ports):

```bash
cd /opt/spokane.markets
docker compose -f caddy/docker-compose.yml -f caddy/docker-compose.prod.yml up -d --remove-orphans
```

- Mounts the repo-root `Caddyfile` read-only (`../Caddyfile` from `caddy/`).
- Joins **`webapp`** (same external network as `web`).
- Expects the app uploads volume (default name `spokanemarkets_uploads_data`); override with `UPLOADS_VOLUME_NAME` in `caddy/.env` if yours differs (`docker volume ls`).
- Reuses TLS/config volume names `spokanemarkets_caddy_data` and `spokanemarkets_caddy_config` so existing certificates survive moving Caddy out of the app compose.
- **Upgrading** from integrated Caddy: see [MIGRATION-CADDY.md](MIGRATION-CADDY.md).

**Local dev** (host ports 8080/8443): `docker compose -f caddy/docker-compose.yml up -d`

### 6.3 Firewall

**Run on [SERVER-ROOT]:**

```bash
sudo ufw allow 80/tcp
sudo ufw allow 443/tcp
sudo ufw allow 443/udp
sudo ufw allow 22/tcp
sudo ufw enable
```

If SSH uses non-22, allow that port instead.

## 7) GitHub secrets

### 7.1 Create GHCR token

**Run on [GITHUB-UI]:**

Create a PAT (fine-grained or classic) with package read access for the server's `docker login` (section 3).

- required: `read:packages`
- for private repos: also repo read access

### 7.2 Set Actions secrets

**Run on [GITHUB-UI]** in repo secrets (and environment `spokane.market` if used):

| Secret | Value |
|---|---|
| `NEXT_SERVER_ACTIONS_ENCRYPTION_KEY` | same value as server `.env.local` |
| `NEXT_PUBLIC_APP_URL` | `https://spokane.markets` |

CI pushes images with the built-in `GITHUB_TOKEN` and needs no server or GHCR secrets.

Optional build-time secrets:

- `NEXT_PUBLIC_GTM_ID`
- `NEXT_PUBLIC_UMAMI_WEBSITE_ID`
- `NEXT_PUBLIC_UMAMI_SCRIPT_URL`
- `NEXT_PUBLIC_MAPBOX_ACCESS_TOKEN`

## 8) First deployment

### Option A (recommended): push to `main`

**Run on [LOCAL]:**

```bash
git push origin main
```

CI runs lint and tests, then builds and pushes `:latest` and `:init` (plus `:<sha>` and `:init-<sha>`), labeled with the commit. The auto-deploy timer (section 4) deploys them within about 5 minutes of the init image being pushed.

### Option B: deploy now from the server

**Run on [SERVER-ROOT]:**

```bash
spokane-markets-autodeploy
```

## 9) Post-deploy checks

**Run on [SERVER-DEPLOY]:**

```bash
cd /opt/spokane.markets
docker compose -f docker-compose.yml -f docker-compose.prod.yml ps
journalctl -u spokane-markets-autodeploy -n 100
docker compose -f docker-compose.yml -f docker-compose.prod.yml logs --tail=100 web
docker compose -f caddy/docker-compose.yml -f caddy/docker-compose.prod.yml logs --tail=80 caddy
```

Verify in browser:

- app loads on `https://spokane.markets`
- admin can sign in
- upload URLs serve from `/uploads/...`

Admin guide: [ADMIN-GUIDE.md](ADMIN-GUIDE.md)

## 10) Seed and cron operations

### Seed (manual)

Seed does not run automatically during deploy.

**Run on [SERVER-DEPLOY]:**

```bash
cd /opt/spokane.markets
docker compose -f docker-compose.yml -f docker-compose.prod.yml run --rm init npx prisma db seed
```

### Cron jobs in production

The `cron` service runs:

- weekly digest (Mon 09:00): `scripts/weekly-digest.ts`
- filter alerts (daily 08:00): `scripts/filter-alerts.ts`
- DB backup (daily 02:00): `scripts/pg-backup.sh`

## 11) Troubleshooting

### Site down (emergency triage)

**Run on [SERVER-DEPLOY]:**

```bash
cd /opt/spokane.markets
docker compose -f docker-compose.yml -f docker-compose.prod.yml ps -a
journalctl -u spokane-markets-autodeploy -n 200
docker compose -f docker-compose.yml -f docker-compose.prod.yml logs web --tail=200
docker compose -f caddy/docker-compose.yml -f caddy/docker-compose.prod.yml logs caddy --tail=80
```

Interpret quickly:

- **Migrations failed**: the timer keeps the old `web` serving and marks the build failed; `journalctl -u spokane-markets-autodeploy` shows the migration output. Fix the cause (for a failed Prisma migration, `prisma migrate resolve`), then push a new build or run `spokane-markets-autodeploy --force`.
- **`web` restarting or exited** — read `logs web` for Node errors, OOM, or missing env (e.g. `DATABASE_URL`).
- **`web` running but unhealthy** — often **Next bound only to the container hostname**, not `127.0.0.1`, because Docker sets `HOSTNAME`. The compose file sets `HOSTNAME=0.0.0.0` for `web` so `localhost:3000` works for healthchecks and Caddy. After fixing, `docker compose ... exec web wget -qO- http://127.0.0.1:3000/api/health/live` should return JSON.
- **Caddy 502** — usually `web` not listening; confirm `web` is `Up` and port 3000 responds inside the container as above.

**Redeploy or roll back (after fixing the underlying error):**

```bash
spokane-markets-autodeploy --force      # redeploy the newest build
spokane-markets-autodeploy --rollback   # or go back to the previous healthy images
```

| Issue | Check |
|---|---|
| 502/Bad gateway | `docker compose ... ps` and `docker compose ... logs web` |
| Migrations fail | `journalctl -u spokane-markets-autodeploy -n 200`, DB readiness (`pg_isready`) |
| Upload 404 | volume mounts for `uploads_data` in `web` + `caddy` |
| Upload EACCES | init container ownership/chmod step |
| Auth redirects wrong | `BETTER_AUTH_URL` and `NEXT_PUBLIC_APP_URL` mismatch |
| New build not deployed | `journalctl -u spokane-markets-autodeploy -n 50`: revision labels differ, build marked failed, or GHCR login expired |
| GHCR pull denied | server `docker login ghcr.io` (section 3), PAT has `read:packages` |

### Failed to find Server Action

Usually client/server build mismatch (encrypted action IDs in the JS bundle do not match the running server).

1. Keep `NEXT_SERVER_ACTIONS_ENCRYPTION_KEY` **identical** in server `.env.local`, the GitHub Actions secret used at **Docker build** time, and the value passed as a **build secret** in CI (see `Dockerfile` / deploy workflow).
2. Rebuild and redeploy the **web** image after any key change; restart alone is not enough.
3. Hard refresh or clear site data for the browser (stale tab can keep old client chunks).
4. Avoid serving mixed builds (only one `web` container revision should handle requests behind Caddy).

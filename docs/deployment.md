# Deploying iSearch

iSearch has only been run locally so far. This guide describes how to put it on a single server and what to check first. It has **not been tested on a real host**, so treat the commands as a starting point and expect to adjust them.

## What runs where

```
Browser ──https──> reverse proxy (Caddy or nginx)
                     ├── /api/*  ──> API   (node dist/server.js, port 4000)
                     └── /*      ──> static files from web/dist
Worker (node dist/worker.js)  ──>  PostgreSQL  <──  API
```

Three long-running pieces: the **API**, the **worker** (scheduled fetching, alerts, digests, reminders), and **PostgreSQL**. The web app is just static files.

**The web app and the API must share one address.** The browser app calls the API at the relative path `/api/v1`, and login is a `SameSite=Lax` cookie. So serve both from the same domain and have the proxy send `/api/*` to the API, as in the examples below. Putting the API on a different domain will not work without code changes.

## 1. Before you start

- A server or container host with Node 24 and a PostgreSQL 17 database (a managed one is the easiest way to get backups).
- A domain with HTTPS. Login cookies are marked `Secure` in production, so plain `http` will not log anyone in.
- A Brevo account with a **verified sender** (and ideally your domain's SPF and DKIM set up through Brevo) so alerts do not land in spam. Brevo's free plan has a daily sending cap (about 300 emails a day when this was written; check the current limit). Instant alerts batch per person, but a large user base can hit it. The code does not queue around the cap: emails that fail stay pending and retry on the next run for up to 3 days, then are dropped.

## 2. Configure

Create `api/.env` on the server (or set the same variables in your process manager). The full list is in the README. A production file looks like this:

```
NODE_ENV=production
PORT=4000
DATABASE_URL=postgres://isearch:<password>@<db-host>:5432/isearch
JWT_SECRET=<output of: openssl rand -hex 32>
WEB_ORIGIN=https://isearch.example.com
SMTP_HOST=smtp-relay.brevo.com
SMTP_PORT=587
SMTP_USER=<brevo login>
SMTP_PASS=<brevo smtp key>
MAIL_FROM="iSearch <verified-sender@example.com>"
CRAWLER_USER_AGENT=iSearchBot/0.1 (+https://isearch.example.com; contact: you@example.com)
TRUST_PROXY=1
```

With `NODE_ENV=production` the API **refuses to start** if `JWT_SECRET` is short or looks like a placeholder, if `WEB_ORIGIN` is not `https://`, or if `SMTP_HOST` is `log` or `localhost`. That is deliberate.

`TRUST_PROXY=1` tells the API there is one reverse proxy in front of it, so rate limits count the real visitor and not the proxy. Leave it `0` if the API is exposed directly. Setting it higher than the real number of proxies lets visitors fake their address.

Put a real contact address in `CRAWLER_USER_AGENT`. Site owners use it to reach you if the crawler bothers them.

Keep `.env` out of git (it is already ignored), readable only by the service user (`chmod 600`), and never paste its contents into chat or tickets.

## 3. Build and prepare

```bash
cd api
npm ci
npm run build                 # compiles to api/dist
npx node-pg-migrate up -m migrations      # needs DATABASE_URL in the environment
node dist/scripts/seedCompanies.js        # load the company list (safe to re-run)
```

`npm run migrate:up` also works but reads `.env` from the current folder. Run migrations again after every update.

```bash
cd ../web
npm ci
npm run build                 # static site in web/dist
```

Do **not** run `seed:demo` on a real deployment. Those `[DEMO]` jobs are fake and would be shown to everyone. If they were loaded by mistake: `node dist/scripts/seedDemoJobs.js --clear`.

## 4. Run the API and worker

Run each as a service that restarts on failure. Example systemd units (adjust the user and paths):

```ini
# /etc/systemd/system/isearch-api.service
[Unit]
Description=iSearch API
After=network.target

[Service]
User=isearch
WorkingDirectory=/srv/isearch/api
EnvironmentFile=/srv/isearch/api/.env
ExecStart=/usr/bin/node dist/server.js
Restart=on-failure

[Install]
WantedBy=multi-user.target
```

```ini
# /etc/systemd/system/isearch-worker.service  (same as above, but:)
Description=iSearch worker
ExecStart=/usr/bin/node dist/worker.js
```

```bash
sudo systemctl enable --now isearch-api isearch-worker
```

Check the API: `curl http://127.0.0.1:4000/api/v1/health` should print `{"status":"ok","db":"up"}`. Run **one** worker (more are safe, the schedule is claimed in the database, but not needed).

There is no Dockerfile yet. If you want containers, the two processes above are what to package.

## 5. Reverse proxy and HTTPS

Caddy (gets and renews certificates by itself):

```
isearch.example.com {
    encode gzip
    handle /api/* {
        reverse_proxy 127.0.0.1:4000
    }
    handle {
        root * /srv/isearch/web/dist
        try_files {path} /index.html
        file_server
    }
}
```

nginx (certificates via certbot):

```nginx
server {
    server_name isearch.example.com;
    root /srv/isearch/web/dist;

    location /api/ {
        proxy_pass http://127.0.0.1:4000;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-For $remote_addr;   # overwrite, so visitors cannot supply their own
        proxy_set_header X-Forwarded-Proto $scheme;
    }
    location / {
        try_files $uri /index.html;                      # the app handles its own routes
    }
}
```

The `try_files` fallback matters: links like `/jobs/12` and the password-reset link in emails must load the app instead of a 404.

If you add a Content-Security-Policy to the static site, allow `fonts.googleapis.com` and `fonts.gstatic.com` for styles and fonts, or self-host the Inter font and remove those two lines from `web/index.html`.

## 6. First-time setup on the live site

1. Register your own account on the site, then make it an admin on the server:
   `node dist/scripts/makeAdmin.js you@example.com`
2. Open **Admin > Companies**. About 30 entries are hidden because they look like banks, campuses or call centres, and all are unverified. Review, verify, and hide or show as appropriate.
3. For each company you want jobs from, use **Find sources** or add a source by hand, then **Fetch now** on the Sources tab. Only add sources you are comfortable fetching: the crawler obeys `robots.txt`, but you should also read a site's terms. The unattended schedule then keeps them fresh every 6 hours.
4. Sign up a second test account, fill a profile, and confirm an alert email really arrives (and is not in spam) before inviting anyone.
5. Check **Admin > Overview** shows no demo jobs and no failing sources.

## 7. Backups and restore

Everything lives in PostgreSQL. Take daily dumps and keep some off the server:

```bash
pg_dump --format=custom "$DATABASE_URL" > isearch-$(date +%F).dump
pg_restore --clean --if-exists --dbname "$DATABASE_URL" isearch-2026-01-01.dump
```

Practice a restore into an empty database once before you need one. With a managed database, switch on its automatic backups instead.

## 8. Updating

```bash
git pull
cd api && npm ci && npm run build && npx node-pg-migrate up -m migrations
cd ../web && npm ci && npm run build
sudo systemctl restart isearch-api isearch-worker
```

Migrations are plain SQL files in `api/migrations/`, applied in order. Back up before running new ones.

## 9. Watching it

- `GET /api/v1/health` for a basic liveness check (it also tests the database).
- **Admin > Overview** shows failing and disabled sources and when the last fetch ran. If "Last fetch" is older than about 7 hours, the worker is not running.
- API logs are one line per request (method, path, status, time), with no query strings or bodies. Errors print a stack trace. Use `journalctl -u isearch-api -f`.
- Nothing pages you automatically. If you need alerts, point an uptime checker at the health URL.

## 10. People's data

iSearch stores email addresses, hashed passwords, profile details (name, university, preferences) and each person's tracked applications and notes. Before inviting real users:

- Publish a short privacy notice saying what is kept and who to contact.
- There is **no self-service account deletion** yet. To honour a deletion request, remove the person on the server, which also removes their profile, notifications and applications:
  `psql "$DATABASE_URL" -c "delete from users where email = 'person@example.com'"`
- Every alert email has an unsubscribe link, and email can be switched off in the profile.
- **Email addresses are not verified.** Until verification is added, anyone can sign up with someone else's address, and that person will receive alerts. Consider adding verification before a public launch.

## Pre-launch checklist

- [ ] HTTPS works and the site loads on a deep link such as `/jobs/1` after a refresh
- [ ] `NODE_ENV=production`, long random `JWT_SECRET`, `TRUST_PROXY` matches your proxy
- [ ] API and worker restart by themselves after a reboot
- [ ] Brevo sender verified; a real alert email arrived in an inbox
- [ ] Demo jobs removed; at least some real sources fetching successfully
- [ ] You are admin; nobody else is (`select email from users where is_admin`)
- [ ] A backup exists and a restore has been tried
- [ ] Privacy notice and a way to request deletion are in place
